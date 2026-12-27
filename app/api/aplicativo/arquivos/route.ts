import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { mkdir, unlink, writeFile } from 'fs/promises'
import { resolve } from 'path'
import sharp from 'sharp'
import { prisma } from '@/lib/prisma'
import { configDoAplicativo, guardarConfigAplicativo } from '@/lib/aplicativo'
import { arquivoDoAplicativo, enderecoDoArquivo, MAX_BYTES_TRABALHO, MAX_LEGENDA, MAX_TRABALHOS, normalizarTrabalhos, type Trabalho } from '@/lib/aplicativo-trabalhos'
import { donaDaClinica } from '@/lib/aplicativo-painel'

// Fotos, vídeos e PDFs que a clínica escolhe mostrar. Ficam em
// UPLOADS_DIR/<clinica>/aplicativo/, pasta ABERTA: por isso a paciente que
// aparece precisa ter autorizado.

const UPLOADS_DIR = resolve(process.env.UPLOADS_DIR || '/app/uploads')

class Recusa extends Error { }

/** Confere o conteúdo, não o nome, e devolve o caminho relativo gravado. */
async function gravar(clinicaId: number, arquivo: File, aceita: 'imagem' | 'tudo'): Promise<{ caminho: string; tipo: 'foto' | 'video' | 'pdf' }> {
    if (!arquivo.size) throw new Recusa('Arquivo vazio.')
    if (arquivo.size > MAX_BYTES_TRABALHO) throw new Recusa(`Arquivo muito grande. Máximo ${MAX_BYTES_TRABALHO / 1024 / 1024} MB.`)
    let dados: Buffer = Buffer.from(await arquivo.arrayBuffer())
    let ext = '', tipo: 'foto' | 'video' | 'pdf' = 'foto'
    if (dados.subarray(0, 5).toString('latin1') === '%PDF-') { ext = 'pdf'; tipo = 'pdf' }
    else if (dados.subarray(4, 8).toString('latin1') === 'ftyp' && /^(isom|iso\d|mp4\d|avc1|M4V |MSNV|dash)/.test(dados.subarray(8, 12).toString('latin1'))) { ext = 'mp4'; tipo = 'video' }
    else {
        try {
            // Refaz a imagem: endireita, diminui e joga fora o local onde a foto foi tirada.
            dados = await sharp(dados).rotate().resize(1600, 2000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer()
            ext = 'jpg'
        } catch { throw new Recusa('Formato não aceito. Use foto (JPG, PNG, WEBP), vídeo MP4 ou PDF.') }
    }
    if (aceita === 'imagem' && tipo !== 'foto') throw new Recusa('Aqui entra só foto (JPG, PNG ou WEBP).')
    const pasta = resolve(UPLOADS_DIR, String(clinicaId), 'aplicativo'), nome = `${randomBytes(12).toString('hex')}.${ext}`
    await mkdir(pasta, { recursive: true })
    await writeFile(resolve(pasta, nome), dados)
    return { caminho: `${clinicaId}/aplicativo/${nome}`, tipo }
}

async function apagar(clinicaId: number, caminhos: (string | undefined)[]) {
    for (const c of caminhos) {
        if (!arquivoDoAplicativo(c) || !c.startsWith(`${clinicaId}/`)) continue
        await unlink(resolve(UPLOADS_DIR, c)).catch(e => { if (e.code !== 'ENOENT') console.error('[Aplicativo] arquivo ficou no disco:', c, e) })
    }
}

/** Só um pedido por vez mexe na lista: dois envios juntos não apagam um ao outro. */
async function mexerNosTrabalhos(clinicaId: number, id: number, mudar: (l: Trabalho[]) => Trabalho[]): Promise<Trabalho[] | null> {
    return prisma.$transaction(async tx => {
        const [linha] = await tx.$queryRaw<{ trabalhos: unknown }[]>`SELECT trabalhos FROM procedimentos WHERE id = ${id} AND user_id = ${clinicaId} FOR UPDATE`
        if (!linha) return null
        const novos = mudar(normalizarTrabalhos(linha.trabalhos))
        await tx.$executeRaw`UPDATE procedimentos SET trabalhos = ${JSON.stringify(novos)}::jsonb WHERE id = ${id} AND user_id = ${clinicaId}`
        return novos
    })
}

/** multipart: destino = capa | profissional | procedimento */
export async function POST(request: NextRequest) {
    const gravados: string[] = []
    let clinicaId = 0
    try {
        const quem = await donaDaClinica()
        if ('erro' in quem) return quem.erro
        clinicaId = quem.clinicaId
        const form = await request.formData()
        const destino = form.get('destino'), arquivo = form.get('arquivo'), antes = form.get('antes')
        if (!(arquivo instanceof File)) throw new Recusa('Escolha um arquivo.')

        if (destino === 'capa' || destino === 'profissional') {
            const { caminho } = await gravar(clinicaId, arquivo, 'imagem')
            gravados.push(caminho)
            const url = enderecoDoArquivo(caminho)
            if (destino === 'profissional') {
                const r = await prisma.profissional.updateMany({ where: { id: String(form.get('id')), clinicaId }, data: { fotoUrl: url } })
                if (!r.count) throw new Recusa('Profissional não encontrada.')
            } else {
                const c = await prisma.clinica.findUnique({ where: { id: clinicaId }, select: { configuracoes: true } })
                const config = configDoAplicativo(c?.configuracoes), velha = config.capa
                await guardarConfigAplicativo(clinicaId, { ...config, capa: url })
                await apagar(clinicaId, [velha.replace('/api/uploads/', '')])
            }
            return NextResponse.json({ ok: true, url })
        }

        if (destino === 'procedimento') {
            const id = Number(form.get('id'))
            if (!Number.isInteger(id) || !(await prisma.procedimento.count({ where: { id, clinicaId } }))) throw new Recusa('Procedimento não encontrado.')
            if (form.get('autorizou') !== 'sim') throw new Recusa('Confirme que a paciente autorizou mostrar.')
            const par = antes instanceof File && antes.size > 0
            const principal = await gravar(clinicaId, arquivo, par ? 'imagem' : 'tudo')
            gravados.push(principal.caminho)
            const primeira = par ? await gravar(clinicaId, antes as File, 'imagem') : null
            if (primeira) gravados.push(primeira.caminho)
            const profissionalId = String(form.get('profissionalId') || '')
            const novo: Trabalho = {
                id: randomBytes(5).toString('hex'), tipo: primeira ? 'antes_depois' : principal.tipo, arquivo: principal.caminho, ...(primeira ? { antes: primeira.caminho } : {}),
                legenda: String(form.get('legenda') || '').trim().slice(0, MAX_LEGENDA),
                profissionalId: profissionalId && await prisma.profissional.count({ where: { id: profissionalId, clinicaId } }) ? profissionalId : null,
            }
            const trabalhos = await mexerNosTrabalhos(clinicaId, id, l => {
                if (l.length >= MAX_TRABALHOS) throw new Recusa(`Cada procedimento mostra até ${MAX_TRABALHOS} fotos e vídeos.`)
                return [...l, novo]
            })
            if (!trabalhos) throw new Recusa('Procedimento não encontrado.')
            return NextResponse.json({ ok: true, trabalhos }, { status: 201 })
        }
        throw new Recusa('Pedido inválido.')
    } catch (err) {
        await apagar(clinicaId, gravados)
        if (err instanceof Recusa) return NextResponse.json({ error: err.message }, { status: 400 })
        console.error('[Aplicativo arquivos POST]', err)
        return NextResponse.json({ error: 'Não consegui guardar o arquivo agora. Tente de novo.' }, { status: 500 })
    }
}

export async function DELETE(request: NextRequest) {
    try {
        const quem = await donaDaClinica()
        if ('erro' in quem) return quem.erro
        const q = request.nextUrl.searchParams, id = Number(q.get('procedimentoId')), trabalho = q.get('id')
        if (!Number.isInteger(id) || !trabalho) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })
        let fora: Trabalho | undefined
        const trabalhos = await mexerNosTrabalhos(quem.clinicaId, id, l => { fora = l.find(t => t.id === trabalho); return l.filter(t => t.id !== trabalho) })
        if (!trabalhos) return NextResponse.json({ error: 'Procedimento não encontrado' }, { status: 404 })
        await apagar(quem.clinicaId, [fora?.arquivo, fora?.antes])
        return NextResponse.json({ ok: true, trabalhos })
    } catch (err) {
        console.error('[Aplicativo arquivos DELETE]', err)
        return NextResponse.json({ error: 'Não consegui apagar agora. Tente de novo.' }, { status: 500 })
    }
}
