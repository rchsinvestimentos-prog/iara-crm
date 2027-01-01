import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { juntarConfiguracoes } from '@/lib/juntar-configuracoes'
import { dataDeRetorno, feriasAcabaram, voltarDasFerias } from '@/lib/ferias'

// POST /api/iara/pausar — Pausar, retomar ou ativar modo férias
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const body = await request.json()
        const acao = body.acao // 'pausar' | 'retomar' | 'ferias'

        if (!['pausar', 'retomar', 'ferias'].includes(acao)) {
            return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })
        }

        const novoStatus = acao === 'retomar' ? 'ativo' : 'pausado'

        // Buscar o status atual
        const clinicaAtual = await prisma.clinica.findUnique({
            where: { id: clinicaId },
            select: { status: true },
        })
        // A clínica só pausa e retoma o que ELA pausou. Desligada ou cancelada (pagamento, admin) não volta a 'ativo'
        // por aqui — antes 'pausar' e depois 'retomar' reativava quem tinha parado de pagar.
        // status vazio vale ativo, como no GET desta rota
        const statusAtual = clinicaAtual?.status ?? 'ativo'
        if (acao === 'retomar' && statusAtual !== 'pausado') {
            return NextResponse.json({ error: statusAtual === 'ativo' ? 'A IARA já está ativa' : 'Sua conta está desligada. Fale com o suporte para reativar.' }, { status: 409 })
        }
        if (acao !== 'retomar' && statusAtual !== 'ativo' && statusAtual !== 'pausado') {
            return NextResponse.json({ error: 'Sua conta está desligada. Fale com o suporte para reativar.' }, { status: 409 })
        }

        // Retomar ou pausar sem data: férias antigas não podem religar a IARA sozinhas (vazio vale como sem férias)
        const ferias = acao === 'ferias'
            ? { feriasTe: body.dataRetorno || null, mensagemFerias: body.mensagemFerias || null }
            : { feriasTe: null, mensagemFerias: null }

        // 1. Atualizar as férias e o status, juntos: só essas chaves, para não desfazer o que outra parte gravou
        const [, clinica] = await prisma.$transaction([juntarConfiguracoes(clinicaId, ferias), prisma.clinica.update({
            where: { id: clinicaId },
            data: { status: novoStatus },
            select: {
                nome: true,
                nomeAssistente: true,
                whatsappDoutora: true,
                status: true,
                evolutionInstance: true,
                evolutionApikey: true,
            },
        })])

        const nomeIA = clinica.nomeAssistente || 'IARA'

        // (Saiu em 10/11/2026 o "atualizar no banco N8N também": era um UPDATE na MESMA tabela users casando por
        //  nome parecido OU WhatsApp igual — pausar uma clínica pausava ou reativava outras, e com WhatsApp vazio, todas.)

        // 3. Mensagem de aviso para a Dra
        let mensagemAviso = ''
        if (acao === 'ferias') {
            const retorno = body.dataRetorno
                ? new Date(body.dataRetorno + 'T12:00:00').toLocaleDateString('pt-BR')
                : 'data definida'
            mensagemAviso = `🌴 *Modo Férias Ativado*\n\n${nomeIA} está pausada até ${retorno}. Ela reativa automaticamente nessa data!\n\nMensagem que será enviada às clientes:\n"${body.mensagemFerias || ''}"`
        } else if (acao === 'pausar') {
            mensagemAviso = `⏸️ *Atendimento Pausado*\n\n${nomeIA} está pausada. As mensagens que chegarem não terão resposta automática até você retomar no painel.`
        } else {
            mensagemAviso = `▶️ *Atendimento Ativado*\n\n${nomeIA} voltou! Pronta para atender suas clientes automaticamente. 💜`
        }

        // 4. Enviar via Evolution API
        const instanceName = clinica.evolutionInstance
        const apiKey = clinica.evolutionApikey || process.env.EVOLUTION_API_KEY || ''
        const apiUrl = process.env.EVOLUTION_API_URL

        if (clinica.whatsappDoutora && instanceName && apiUrl) {
            try {
                await fetch(`${apiUrl}/message/sendText/${instanceName}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
                    body: JSON.stringify({ number: clinica.whatsappDoutora, text: mensagemAviso }),
                })
            } catch { /* not critical */ }
        }

        return NextResponse.json({ ok: true, status: novoStatus, nomeIA })
    } catch (err) {
        console.error('Erro em /api/iara/pausar:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// GET /api/iara/pausar — Verificar status atual + férias
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const clinica = await prisma.clinica.findUnique({
            where: { id: clinicaId },
            select: { status: true, nomeAssistente: true, configuracoes: true, timezone: true },
        })

        const config = (clinica?.configuracoes as any) || {}

        // Auto-retomar se a data de retorno chegou
        if (clinica?.status === 'pausado' && feriasAcabaram(config, clinica.timezone)) {
            if (await voltarDasFerias(clinicaId, dataDeRetorno(config)!)) {
                return NextResponse.json({
                    status: 'ativo', pausada: false,
                    nomeIA: clinica.nomeAssistente || 'IARA',
                })
            }
        }

        return NextResponse.json({
            status: clinica?.status || 'ativo',
            pausada: clinica?.status === 'pausado',
            nomeIA: clinica?.nomeAssistente || 'IARA',
            feriasTe: config.feriasTe || null,
            mensagemFerias: config.mensagemFerias || null,
        })
    } catch (err) {
        console.error('Erro em GET /api/iara/pausar:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
