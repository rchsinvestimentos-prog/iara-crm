import { configDoAplicativo } from '@/lib/aplicativo'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { minutosAteConsulta, podeEnviarSozinho } from '@/lib/envio-automatico'
import { mandarUmaVez, recusadosNoFim } from '@/lib/envio-unico'
import { ficaVazio, tomaOLugarDaVespera } from '@/lib/acompanhamento'
import { juntas, seDerTempo } from '@/lib/ritmo'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { hojeNaClinica } from '@/lib/ferias'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { lembreteVespera, diaPorExtenso, horaCurta } from '@/lib/mensagens-paciente'

const CRON_SECRET = process.env.CRON_SECRET || ''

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
 * Frequência: 1x por dia às 08:00. Com muitos lembretes ele passa do que o serviço de fora espera, por causa da pausa entre
 * mensagens: responde `continua: true` e segue até o fim.
 * URL: https://app.iara.click/api/cron/lembrete?secret=SEU_SECRET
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

        // Buscar clínicas ativas (se o WhatsApp está conectado, checamos uma a uma)
        const clinicas = await prisma.clinica.findMany({
            where: { status: 'ativo', evolutionInstance: { not: null } },
            select: {
                id: true,
                nivel: true,
                nomeClinica: true,
                nomeAssistente: true,
                evolutionInstance: true,
                evolutionApikey: true,
                linkMaps: true,
                endereco: true,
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

        // O Acompanhamento manda dias antes? Então o lembrete dele toma o lugar deste, menos para horário ainda não confirmado, que ele não avisa.
        const doAcompanhamento = new Map((await prisma.followUpConfig.findMany({ where: { tipo: 'lembrete_dia', ativo: true } })).filter(tomaOLugarDaVespera).map(c => [c.clinicaId, c.mensagem]))

        await juntas(clinicas, async clinica => {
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
                if (funcsLembrete.lembrete_24h === false) { pulados++; return }
                // Só se ele rodou nesta clínica nas últimas 24 horas e o texto dele não fica vazio: senão ela ficaria sem nenhum.
                const textoDele = doAcompanhamento.get(clinica.id)
                const soPendente = textoDele !== undefined && (clinica.nivel ?? 1) >= 2 && !ficaVazio(textoDele, clinica)
                    && Date.now() - Date.parse(config.acompanhamentoUltima) < 24 * 60 * 60 * 1000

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
                })

                // Pedido do aplicativo que a clínica ainda não aprovou não é consulta marcada.
                const aprova = configDoAplicativo(clinica.configuracoes).aprovar
                const pendentes = agendamentos.filter(ag => ag.telefone && !(soPendente && ag.status === 'confirmado') && !(aprova && ag.origem === 'link_publico' && ag.status === 'pendente') && !lembretes.includes(ag.id) && !numeroBloqueado(clinica, ag.telefone))
                if (pendentes.length === 0) { pulados++; return }
                if (!(await podeEnviarSozinho('LEMBRETE', clinica.id, clinica.evolutionInstance))) { pulados++; return }

                const nomeIA = clinica.nomeAssistente || 'IARA'
                const nomeClinica = clinica.nomeClinica || 'Clínica'
                const instanceName = clinica.evolutionInstance!
                const linkMaps = clinica.linkMaps || ''

                for (const agend of recusadosNoFim(pendentes)) {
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
                        // Espera a vez do número, como as outras mensagens automáticas, e sai uma vez só.
                        const r = await mandarUmaVez({
                            rotulo: 'LEMBRETE', instancia: instanceName, apikey: clinica.evolutionApikey || undefined, ag: agend,
                            listas: [['lembretes']], texto: mensagem, aindaServe: () => minutosAteConsulta(agend.data, agend.horario, clinica.timezone) > 0,
                        })
                        if (r === 'saiu') enviados++
                        else if (r === 'nao') pulados++
                        else erros++
                        if (r === 'incerta') return // WhatsApp que não responde: senão cada cliente da fila ficaria marcada sem receber
                    } catch (e) {
                        erros++
                        console.error(`[LEMBRETE] Falha no agendamento ${agend.id}:`, e)
                    }
                }

            } catch (e) {
                erros++
                console.error(`[LEMBRETE] Erro na clínica ${clinica.id}:`, e)
            }
        })

        console.warn(`[LEMBRETE] ✅ ${enviados} enviados | ${pulados} pulados | ${erros} erros`)
        // Nenhum saiu e houve erro: quem lê a resposta sabe. Continua 200, senão o serviço de fora desliga a tarefa.
        return NextResponse.json({ ok: enviados > 0 || erros === 0, enviados, pulados, erros })
    } catch (err: any) {
        console.error('[LEMBRETE] ❌ Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
