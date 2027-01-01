import { configDoAplicativo } from '@/lib/aplicativo'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { minutosAteConsulta, podeEnviarSozinho } from '@/lib/envio-automatico'
import { horaDeGente } from '@/lib/acompanhamento-hora'
import { mandarUmaVez, recusadosNoFim } from '@/lib/envio-unico'
import { fusoDoEnvio } from '@/lib/fuso-do-pais'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { lembreteDuasHoras } from '@/lib/mensagens-paciente'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { juntas, seDerTempo } from '@/lib/ritmo'
import { SO_AGENDA } from '@/lib/basico'

const CRON_SECRET = process.env.CRON_SECRET || ''

/**
 * GET /api/cron/lembrete-2h?secret=XXX
 *
 * Lembrete pré-consulta — envia WhatsApp 2h antes do agendamento.
 *
 * Frequência: a cada 30 min. Com muitos lembretes ele passa do que o serviço de fora espera: responde `continua: true` e
 * segue até o fim.
 * URL: https://app.iara.click/api/cron/lembrete-2h?secret=SEU_SECRET
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    return (await seDerTempo(lembrar())) ?? NextResponse.json({ ok: true, continua: true }, { status: 202 })
}

/** Nunca rejeita: pode terminar sem ninguém esperando. */
async function lembrar(): Promise<NextResponse> {
    try {
        // De ontem a depois de amanhã em UTC: cobre o "hoje" de qualquer fuso.
        // A janela de 1,5h a 2,5h é conferida abaixo, no relógio da clínica.
        const hojeUtc = new Date(new Date().toISOString().split('T')[0]).getTime()
        const umDia = 24 * 60 * 60 * 1000

        const agendamentos = await prisma.agendamento.findMany({
            where: {
                    origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                status: { in: ['confirmado', 'pendente'] },
                // Conta só de agenda não manda mensagem. Escrito assim porque `not` sozinho pula quem tem status vazio.
                clinica: { OR: [{ status: null }, { status: { not: SO_AGENDA } }] },
                data: { gte: new Date(hojeUtc - umDia), lte: new Date(hojeUtc + 2 * umDia) },
            },
            include: {
                clinica: {
                    select: {
                        id: true,
                        nomeClinica: true,
                        nomeAssistente: true,
                        evolutionInstance: true,
                        evolutionApikey: true,
                        linkMaps: true,
                        funcionalidades: true,
                        configuracoes: true,
                        idioma: true,
                        timezone: true,
                        pais: true,
                        endereco: true,
                        whatsappClinica: true,
                        blacklist: true,
                    },
                },
            },
        })

        let enviados = 0
        let pulados = 0
        let erros = 0

        const porClinica = new Map<number, typeof agendamentos>()
        for (const ag of agendamentos.sort((a, b) => a.data.getTime() - b.data.getTime() || a.horario.localeCompare(b.horario))) porClinica.set(ag.clinica.id, [...(porClinica.get(ag.clinica.id) || []), ag])

        await juntas([...porClinica.values()], async daClinica => {
          let pode: boolean | undefined, travou = false
          const { fuso, duvida } = fusoDoEnvio(daClinica[0].clinica)
          for (const ag of recusadosNoFim(daClinica)) try {
            // A hora é lida de novo a cada envio: entre o primeiro e o último passam minutos.
            const faltam = () => minutosAteConsulta(ag.data, ag.horario, fuso)
            if (isNaN(faltam())) {
                erros++
                console.error(`[LEMBRETE-2H] agendamento ${ag.id} com horário inválido: "${ag.horario}"`)
                continue
            }

            // Está na janela de 2h? (1.5h a 2.5h antes). Com dúvida no fuso, em nenhum dos relógios possíveis ela pode ter passado, e em todos é hora de gente acordada.
            const serve = (minimo: number) => faltam() >= minimo && faltam() <= 150 && duvida.every(f => horaDeGente(f) && minutosAteConsulta(ag.data, ag.horario, f) > 0)
            if (!serve(90)) { pulados++; continue }

            // Verificar toggle lembrete_2h
            let funcs: Record<string, boolean> = {}
            try {
                funcs = typeof ag.clinica.funcionalidades === 'string'
                    ? JSON.parse(ag.clinica.funcionalidades)
                    : (ag.clinica.funcionalidades || {})
            } catch { /* default */ }
            if (funcs.lembrete_2h === false) { pulados++; continue }

            // Verificar se já enviou lembrete 2h (via campo no agendamento)
            const jaForam = (ag.clinica.configuracoes as any)?.lembretes_2h
            if (Array.isArray(jaForam) && jaForam.includes(ag.id)) { pulados++; continue }

            // Pedido do aplicativo que a clínica ainda não aprovou não é consulta marcada.
            if (ag.origem === 'link_publico' && ag.status === 'pendente' && configDoAplicativo(ag.clinica.configuracoes).aprovar) { pulados++; continue }

            if (!ag.clinica.evolutionInstance || !ag.telefone || numeroBloqueado(ag.clinica, ag.telefone)) { pulados++; continue }
            pode ??= await podeEnviarSozinho('LEMBRETE-2H', ag.clinica.id, ag.clinica.evolutionInstance)
            if (!pode || travou) { pulados++; continue }

            const nomeIA = ag.clinica.nomeAssistente || 'IARA'
            const nomeClinica = ag.clinica.nomeClinica || 'Clínica'
            const idioma = await idiomaDaPaciente(ag.clinica.id, ag.telefone, ag.clinica.idioma)
            const primeiroNome = (ag.nomePaciente || 'Cliente').split(' ')[0]
            const hora = ag.horario

            const mensagem = lembreteDuasHoras({ idioma, nome: primeiroNome, nomeIA, nomeClinica, hora, linkMaps: ag.clinica.linkMaps, semApresentar: ag.origem === 'link_publico' })

            const r = await mandarUmaVez({
                rotulo: 'LEMBRETE-2H', instancia: ag.clinica.evolutionInstance, apikey: ag.clinica.evolutionApikey || undefined, ag,
                listas: [['lembretes_2h']], texto: mensagem, aindaServe: () => serve(60), // quem passou dos 90 minutos esperando a vez ainda recebe
            })
            if (r === 'saiu') enviados++
            else if (r === 'nao') pulados++
            else { erros++; travou = r === 'incerta' }
          } catch (e) {
            erros++
            console.error(`[LEMBRETE-2H] Falha no agendamento ${ag.id}:`, e)
          }
        })

        console.warn(`[LEMBRETE-2H] ✅ ${enviados} enviados | ${pulados} pulados | ${erros} erros`)
        // Nenhum saiu e houve erro: quem lê a resposta sabe. Continua 200, senão o serviço de fora desliga a tarefa.
        return NextResponse.json({ ok: enviados > 0 || erros === 0, enviados, pulados, erros })
    } catch (err: any) {
        console.error('[LEMBRETE-2H] ❌ Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
