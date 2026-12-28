import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { criarLinkDaAnamnese } from '@/lib/anamnese-prova'
import { conviteDaAnamnese, preencherConvite } from '@/lib/anamnese-convite'
import { fichaDoTelefone } from '@/lib/contatos'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { linguaDoIdioma, linguaEscolhida, traducaoEmDia, traducoesDe } from '@/lib/lingua'
import { numeroParaGravar, numeroParaWhatsapp } from '@/lib/telefone'

export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)
        const body = await request.json()
        const { modeloId, contatoId, nome, telefone, mensagemCustomizada } = body

        if (!modeloId || !telefone) {
            return NextResponse.json({ error: 'Campos obrigatórios ausentes' }, { status: 400 })
        }

        // 1. Validar modelo
        const modelo = await prisma.modeloAnamnese.findFirst({
            where: { id: modeloId, clinicaId: cid }
        })
        if (!modelo) {
            return NextResponse.json({ error: 'Modelo de anamnese não encontrado' }, { status: 404 })
        }

        // 2. O número vem com o código do país ("+34…"); sem ele, vale a regra de lib/telefone.ts
        const destino = numeroParaWhatsapp(String(telefone))
        if (destino.length < 8) {
            return NextResponse.json({ error: 'Número de WhatsApp inválido' }, { status: 400 })
        }
        const escolhida = linguaEscolhida(body.idioma)
        const clinica = await prisma.clinica.findUnique({
            where: { id: cid },
            select: { evolutionInstance: true, evolutionApikey: true, idioma: true, configuracoes: true }
        })

        // 3. Buscar ou criar contato no CRM
        let contato = contatoId
            ? await prisma.contato.findFirst({ where: { id: Number(contatoId), clinicaId: cid } })
            : null
        contato ??= await fichaDoTelefone(prisma, cid, String(telefone))

        if (!contato) {
            const paraGravar = numeroParaGravar(String(telefone))
            if (!paraGravar) return NextResponse.json({ error: 'Número de WhatsApp inválido' }, { status: 400 })
            contato = await prisma.contato.create({
                data: {
                    clinicaId: cid,
                    nome: nome?.trim() || 'Paciente',
                    telefone: paraGravar,
                    origem: 'painel_anamnese',
                    etapa: 'novo',
                    idioma: escolhida,
                }
            })
        } else if (nome && nome.trim() && contato.nome === 'Paciente') {
            // Atualizar o nome se o anterior era apenas o genérico
            contato = await prisma.contato.update({
                where: { id: contato.id },
                data: { nome: nome.trim() }
            })
        }

        // 4. Língua: a escolhida agora; senão a da ficha; senão a que a paciente usa
        const lingua = escolhida || linguaDoIdioma(await idiomaDaPaciente(cid, contato.telefone, clinica?.idioma))
        const linkAnamnese = criarLinkDaAnamnese(modelo.id, contato.id, lingua)

        // 5. Preparar mensagem
        const traducao = traducaoEmDia(traducoesDe(clinica?.configuracoes, `anamnese:${modelo.id}`)[lingua], 'mensagemEnvio', modelo.mensagemEnvio)
        const textoMensagem = preencherConvite(
            (typeof mensagemCustomizada === 'string' && mensagemCustomizada.trim()) || conviteDaAnamnese(modelo.mensagemEnvio, traducao, clinica?.idioma, lingua),
            contato.nome && contato.nome !== 'Paciente' ? contato.nome : '',
            linkAnamnese,
        )

        // 6. Tentar enviar via Evolution API (WhatsApp IARA) se a clínica estiver conectada
        let enviadoIA = false
        let erroIA = null

        if (clinica?.evolutionInstance && process.env.EVOLUTION_API_URL) {
            try {
                const apiKey = clinica.evolutionApikey || process.env.EVOLUTION_API_KEY || ''
                
                const evoRes = await fetch(`${process.env.EVOLUTION_API_URL}/message/sendText/${clinica.evolutionInstance}`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'apikey': apiKey
                    },
                    body: JSON.stringify({
                        number: destino,
                        text: textoMensagem
                    })
                })

                if (evoRes.ok) {
                    enviadoIA = true
                } else {
                    const txt = await evoRes.text()
                    console.error('[Evolution API Anamnese Send] Erro:', txt)
                    if (txt.includes('Connection Closed') || txt.includes('closed') || txt.includes('disconnected') || txt.includes('not connected')) {
                        erroIA = 'O WhatsApp (Iara) da clínica está desconectado. Por favor, acesse o menu "WhatsApp" na barra lateral e reconecte seu número para realizar disparos automáticos.'
                    } else {
                        erroIA = `Instância respondeu com erro: ${txt.slice(0, 100)}`
                    }
                }
            } catch (err: any) {
                console.error('[Evolution API Anamnese Send] Falha de conexão:', err)
                erroIA = err.message || 'Erro de conexão com servidor WhatsApp.'
            }
        } else {
            erroIA = 'WhatsApp (Iara) não configurado ou desconectado para esta clínica.'
        }

        return NextResponse.json({
            ok: true,
            linkAnamnese,
            mensagemFormatada: textoMensagem,
            enviadoIA,
            erroIA,
            numero: destino,
            lingua,
            contatoId: contato.id
        })
    } catch (err: any) {
        console.error('[POST /api/anamnese/enviar] Erro:', err)
        return NextResponse.json({ error: `Erro interno ao processar envio: ${err.message || String(err)}` }, { status: 500 })
    }
}
