import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { criarLinkDaAnamnese } from '@/lib/anamnese-prova'
import { conviteDaAnamnese, preencherConvite } from '@/lib/anamnese-convite'
import { fichaDoTelefone } from '@/lib/contatos'
import { eDeOutra } from '@/lib/nomes'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { linguaDoIdioma, linguaEscolhida, traducaoEmDia, traducoesDe } from '@/lib/lingua'
import { lembrarEnvio } from '@/lib/engine/sender'
import { mesmoNumero, numeroParaGravar, numeroParaWhatsapp } from '@/lib/telefone'

/** Quantos envios feitos à mão ficam guardados, do mais novo ao mais velho. */
const GUARDAR = 60

// PATCH /api/anamnese/enviar { modeloId, contatoId, modo } → guarda o que a clínica fez à mão: copiou o link ou abriu o
// WhatsApp. Não quer dizer que a ficha saiu, e por isso não conta como enviada para mais nada. Fica em configuracoes.
export async function PATCH(request: NextRequest) {
    try {
        const cid = Number(await getClinicaId(await getServerSession(authOptions)))
        if (!cid) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        const { modeloId, contatoId, modo } = await request.json()
        if (!['copiado', 'aberto', 'iara'].includes(modo) || typeof modeloId !== 'string' || !Number.isInteger(contatoId)) {
            return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 })
        }
        const [modelo, contato] = await Promise.all([
            prisma.modeloAnamnese.findFirst({ where: { id: modeloId, clinicaId: cid }, select: { id: true } }),
            prisma.contato.findFirst({ where: { id: contatoId, clinicaId: cid }, select: { id: true } }),
        ])
        if (!modelo || !contato) return NextResponse.json({ error: 'Ficha ou paciente não encontrada' }, { status: 404 })
        const novo = JSON.stringify([{ modeloId, contatoId, modo, quando: new Date().toISOString() }])
        // Numa instrução só: duas abas ao mesmo tempo não apagam o envio uma da outra.
        await prisma.$executeRaw`
            UPDATE users SET configuracoes = jsonb_set(
                CASE WHEN jsonb_typeof(configuracoes::jsonb) = 'object' THEN configuracoes::jsonb ELSE '{}'::jsonb END, '{fichasEnviadas}',
                (SELECT jsonb_agg(x ORDER BY n) FROM jsonb_array_elements(${novo}::jsonb || CASE WHEN jsonb_typeof(configuracoes::jsonb->'fichasEnviadas') = 'array'
                    THEN configuracoes::jsonb->'fichasEnviadas' ELSE '[]'::jsonb END) WITH ORDINALITY AS t(x, n) WHERE n <= ${GUARDAR}::int))
            WHERE id = ${cid}`
        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('[PATCH /api/anamnese/enviar] Erro:', err)
        return NextResponse.json({ error: 'Não consegui guardar este envio na lista.' }, { status: 500 })
    }
}

export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)
        const body = await request.json()
        const { modeloId, contatoId, telefone, mensagemCustomizada } = body
        const nome = typeof body.nome === 'string' ? body.nome : ''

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
            select: { evolutionInstance: true, evolutionApikey: true, idioma: true, configuracoes: true, nomeClinica: true }
        })

        // 3. Buscar ou criar contato no CRM
        let contato = contatoId
            ? await prisma.contato.findFirst({ where: { id: Number(contatoId), clinicaId: cid } })
            : null
        // A ficha escolhida e o número têm de ser da mesma pessoa: o link abre a ficha de uma paciente só.
        if (contato && !mesmoNumero(contato.telefone, String(telefone))) {
            return NextResponse.json({ error: `Este número não é o que está na ficha de ${contato.nome || 'quem você escolheu'}. Busque a paciente de novo ou confira o número.`, motivo: 'numero' }, { status: 409 })
        }
        contato ??= await fichaDoTelefone(prisma, cid, String(telefone))
        // Número dividido por duas pessoas: só segue se quem está na tela viu de quem é a ficha e confirmou.
        if (contato && eDeOutra(nome, contato) && Number(body.confirmarFichaId) !== contato.id) {
            return NextResponse.json({
                error: `Este número já está na ficha de ${contato.nome}. Nada foi enviado.`, motivo: 'outroNome',
                existente: { id: contato.id, nome: contato.nome, telefone: contato.telefone },
            }, { status: 409 })
        }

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
        let enviadoIA = false, registrado = false
        let erroIA = null

        // Só quem pediu o envio automático. "Copiar Link" e "WhatsApp Web" também passam por aqui, para montar o link e o texto.
        if (body.enviarAutomatico !== true) {
            // nada sai
        } else if (clinica?.evolutionInstance && process.env.EVOLUTION_API_URL) {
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
                    // Sem isto, o eco desta mensagem parece a doutora assumindo a conversa, e a IARA pausa com a paciente.
                    await lembrarEnvio(evoRes)
                    // Fica na conversa, como os envios que a IARA faz sozinha: a lista "Fichas enviadas" sai daí.
                    try {
                        await prisma.$executeRawUnsafe(`
                            INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, push_name, origem, created_at)
                            VALUES ($1, $2, 'assistant', $3, $4, 'whatsapp', NOW())
                        `, cid, contato.telefone, textoMensagem, clinica.nomeClinica || 'IARA')
                        registrado = true
                    } catch (err) {
                        console.error(`[Anamnese] A ficha do contato ${contato.id} saiu, mas não ficou na conversa:`, err)
                    }
                } else {
                    const txt = await evoRes.text()
                    console.error('[Evolution API Anamnese Send] Erro:', txt)
                    if (txt.includes('Connection Closed') || txt.includes('closed') || txt.includes('disconnected') || txt.includes('not connected')) {
                        erroIA = 'O WhatsApp da clínica está desconectado. Abra WhatsApp no menu e conecte de novo.'
                    } else {
                        erroIA = `Instância respondeu com erro: ${txt.slice(0, 100)}`
                    }
                }
            } catch (err: any) {
                console.error('[Evolution API Anamnese Send] Falha de conexão:', err)
                erroIA = err.message || 'Erro de conexão com servidor WhatsApp.'
            }
        } else {
            erroIA = 'O WhatsApp da clínica ainda não está conectado. Abra WhatsApp no menu e conecte.'
        }

        return NextResponse.json({
            ok: true,
            linkAnamnese,
            mensagemFormatada: textoMensagem,
            enviadoIA,
            registrado,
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
