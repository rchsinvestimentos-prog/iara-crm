import { configDoAplicativo } from '@/lib/aplicativo'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { guardarEnviados, podeEnviarSozinho } from '@/lib/envio-automatico'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { hojeNaClinica } from '@/lib/ferias'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { lembreteVespera, diaPorExtenso, horaCurta } from '@/lib/mensagens-paciente'

const CRON_SECRET = process.env.CRON_SECRET || ''
const EVOLUTION_API_URL = process.env.EVOLUTION_API_URL || ''
const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY || ''

/**
 * GET /api/cron/lembrete?secret=XXX
 *
 * Lembrete pré-consulta — envia WhatsApp 24h antes do agendamento.
 *
 * Lia os agendamentos de configuracoes.agendamentos[], gravado pelo N8N na
 * época em que a IARA rodava lá. Ninguém escreve nesse campo desde a
 * migração: o cron encontrava lista vazia, pulava todas as clínicas e
 * respondia sucesso. Ficava verde no painel sem ter mandado nada.
 *
 * Agora lê a tabela agendamentos_v2, a mesma que o lembrete de 2h usa.
 *
 * Frequência: 1x por dia às 08:00
 * URL: https://app.iara.click/api/cron/lembrete?secret=SEU_SECRET
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {

        // Buscar clínicas ativas (se o WhatsApp está conectado, checamos uma a uma)
        const clinicas = await prisma.clinica.findMany({
            where: { status: 'ativo', evolutionInstance: { not: null } },
            select: {
                id: true,
                nomeClinica: true,
                nomeAssistente: true,
                evolutionInstance: true,
                evolutionApikey: true,
                linkMaps: true,
                configuracoes: true,
                funcionalidades: true,
                idioma: true,
                timezone: true,
                blacklist: true,
            },
        })

        let enviados = 0
        let pulados = 0
        let erros = 0

        for (const clinica of clinicas) {
            // Erro numa clínica não pode deixar as seguintes sem envio
            try {
                const config = (clinica.configuracoes as any) || {}

                // Toggle lembrete_24h desligado? Pular
                let funcsLembrete: Record<string, boolean> = {}
                try {
                    funcsLembrete = typeof (clinica as any).funcionalidades === 'string'
                        ? JSON.parse((clinica as any).funcionalidades)
                        : ((clinica as any).funcionalidades || {})
                } catch { /* default */ }
                if (funcsLembrete.lembrete_24h === false) { pulados++; continue }

                const lembretes: string[] = config.lembretes || []

                // O agendamento guarda o dia à meia-noite e a hora em outro campo.
                // Procurar "daqui a 20–28h" nunca achava a consulta de amanhã.
                const hoje = hojeNaClinica(clinica.timezone)
                const amanhaInicio = new Date(new Date(`${hoje}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000)
                const amanhaFim = new Date(amanhaInicio.getTime() + 24 * 60 * 60 * 1000)
                const amanha = amanhaInicio.toISOString().slice(0, 10)

                // Agendamentos desta clínica na janela de amanhã. 'pendente' entra
                // junto de 'confirmado': quem marcou e ainda não confirmou é
                // justamente quem mais precisa do lembrete.
                const agendamentos = await prisma.agendamento.findMany({
                    where: {
                        origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                        clinicaId: clinica.id,
                        status: { in: ['confirmado', 'pendente'] },
                        data: { gte: amanhaInicio, lt: amanhaFim },
                    },
                    select: { id: true, horario: true, telefone: true, nomePaciente: true, origem: true, status: true },
                })

                // Pedido do aplicativo que a clínica ainda não aprovou não é consulta marcada.
                const aprova = configDoAplicativo(clinica.configuracoes).aprovar
                const pendentes = agendamentos.filter(ag => ag.telefone && !(aprova && ag.origem === 'link_publico' && ag.status === 'pendente') && !lembretes.includes(ag.id) && !numeroBloqueado(clinica, ag.telefone))
                if (pendentes.length === 0) { pulados++; continue }
                if (!(await podeEnviarSozinho('LEMBRETE', clinica.id, clinica.evolutionInstance))) { pulados++; continue }

                const nomeIA = clinica.nomeAssistente || 'IARA'
                const nomeClinica = clinica.nomeClinica || 'Clínica'
                const instanceName = clinica.evolutionInstance!
                const apiKey = clinica.evolutionApikey || EVOLUTION_API_KEY
                const linkMaps = clinica.linkMaps || ''
                const novoLembretes = [...lembretes]

                for (const agend of pendentes) {
                    // Idioma em que a paciente conversa (espanhol, inglês...), senão o da clínica
                    const idioma = await idiomaDaPaciente(clinica.id, agend.telefone, clinica.idioma)
                    const primeiroNome = (agend.nomePaciente || 'Cliente').split(' ')[0]
                    const dataAgend = new Date(`${amanha}T${agend.horario.trim().padStart(5, '0')}:00`)
                    if (isNaN(dataAgend.getTime())) {
                        erros++
                        console.error(`[LEMBRETE] agendamento ${agend.id} com horário inválido: "${agend.horario}"`)
                        continue
                    }
                    const hora = horaCurta(dataAgend, idioma)
                    const dia = diaPorExtenso(dataAgend, idioma)

                    const mensagem = lembreteVespera({ idioma, nome: primeiroNome, nomeIA, nomeClinica, dia, hora, linkMaps, semApresentar: agend.origem === 'link_publico' })

                    try {
                        const res = await fetch(`${EVOLUTION_API_URL}/message/sendText/${instanceName}`, {
                            method: 'POST',
                            signal: AbortSignal.timeout(30_000), // WhatsApp travado não segura as outras clínicas
                            headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
                            body: JSON.stringify({ number: agend.telefone.replace(/\D/g, ''), text: mensagem }),
                        })
                        if (!res.ok) {
                            erros++
                            console.error(`[LEMBRETE] agendamento ${agend.id}: WhatsApp respondeu ${res.status}`)
                            continue
                        }
                        enviados++
                        novoLembretes.push(agend.id)
                        await guardarEnviados(clinica.id, 'lembretes', novoLembretes.slice(-1000))
                    } catch (e) {
                        erros++
                        console.error(`[LEMBRETE] Falha no agendamento ${agend.id}:`, e)
                    }
                }

            } catch (e) {
                erros++
                console.error(`[LEMBRETE] Erro na clínica ${clinica.id}:`, e)
            }
        }

        console.log(`[LEMBRETE] ✅ ${enviados} enviados | ${pulados} pulados | ${erros} erros`)
        return NextResponse.json({ ok: true, enviados, pulados, erros })
    } catch (err: any) {
        console.error('[LEMBRETE] ❌ Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
