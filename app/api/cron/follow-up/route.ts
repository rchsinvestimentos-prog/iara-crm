import { NextRequest, NextResponse } from 'next/server'
import { criarLinkDaAnamnese } from '@/lib/anamnese-prova'
import { conviteAutomatico, preencherConvite } from '@/lib/anamnese-convite'
import { idiomaDaPaciente, linguaDaFicha } from '@/lib/engine/idioma'
import { detectarLingua, linguaDoIdioma, traducaoEmDia, traducoesDe } from '@/lib/lingua'
import { prisma } from '@/lib/prisma'
import { acompanhamentoRodou, estreiaDoAcompanhamento, minutosAteConsulta, podeEnviarSozinho } from '@/lib/envio-automatico'
import { foiRecusado, mandarUmaVez } from '@/lib/envio-unico'
import { jaTemAFicha } from '@/lib/ficha-do-horario'
import { fusoDoEnvio } from '@/lib/fuso-do-pais'
import { diaDaConsulta, diasParaProcurar, estaNaHora, horaDeGente, lerPrazos, prazoDoAtendimento, venceuAntes } from '@/lib/acompanhamento-hora'
import { comDiaCerto, comLink, comOsLinks, diasAntes, FICHA_DA_AGENDA, linkCerto, linkDoMapa, NOSSA_CLINICA, prontoNaLingua } from '@/lib/acompanhamento'
import { variantesDoNumero } from '@/lib/telefone'
import { anotarUmaVez, fichaSaiu, jaDisseQueEAMesma, jaDisseQueNaoE, quemE } from '@/lib/agenda/pendencias'
import { lerFuncionalidades } from '@/lib/aplicativo'
import { hojeNaClinica } from '@/lib/ferias'
import { reservarEnvio, type Lista } from '@/lib/listas-de-envio'
import { mesmaPessoa, mesmoNome, nomeGenerico } from '@/lib/nomes'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { juntas, ritmo, seDerTempo } from '@/lib/ritmo'
import type { Agendamento } from '@prisma/client'

const CRON_SECRET = process.env.CRON_SECRET || ''
// Duas varreduras juntas mandariam a mesma mensagem duas vezes (um servidor só atende a IARA)
let varrendo = false

// GET /api/cron/follow-up?secret=XXX
// Motor de agendamento e disparos Next.js centralizado. Chamar a cada 15 minutos; 30 é o máximo, senão quem é atendida
// muito cedo fica sem o lembrete. Com muita mensagem, a varredura passa do que o serviço de fora espera: ele recebe
// `continua: true`, e ela segue até o fim. O resultado fica no registro do servidor.
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if (varrendo) {
        console.warn('[Acompanhamento] a varredura anterior ainda não terminou: esta não rodou')
        return NextResponse.json({ ok: true, ocupado: true, enviados: 0, erros: 0 })
    }
    varrendo = true
    return (await seDerTempo(varrer())) ?? NextResponse.json({ ok: true, continua: true }, { status: 202 })
}

/** Nunca rejeita: pode terminar sem ninguém esperando. */
async function varrer(): Promise<NextResponse> {
    try {
        // 1. Carregar clínicas ativas com WhatsApp conectado e nível de plano Pro/Premium (nivel >= 2)
        const clinicas = await prisma.clinica.findMany({
            where: {
                status: 'ativo',
                nivel: { gte: 2 },
                evolutionInstance: { not: null }
            },
        })

        let totalEnviados = 0
        let totalErros = 0
        let puladas = 0 // sem WhatsApp para enviar: a tela avisa
        let certas = 0, falhas = 0 // clínicas com mensagem ligada e WhatsApp: as que rodaram até o fim e as que não
        let ficaram = 0 // mensagens que saem na próxima varredura

        await juntas(clinicas, async clinica => { try {
            const agora = new Date(), comecou = agora.getTime()
            // Sem isto, a clínica que nunca salvou nada tinha a lista de quem já recebeu trocada a cada envio
            clinica.configuracoes ??= {}
            const cid = clinica.id
            const instance = clinica.evolutionInstance!
            const apikey = clinica.evolutionApikey || undefined

            // Buscar configurações de follow-up ativas para esta clínica
            const activeConfigs = await prisma.followUpConfig.findMany({
                where: { clinicaId: cid, ativo: true }
            })

            if (activeConfigs.length === 0) return
            if (!(await podeEnviarSozinho('Acompanhamento', cid, instance))) { puladas++; return }

            // Primeira varredura da clínica: o que já estava atrasado não sai, nem agora nem depois.
            const desde = await estreiaDoAcompanhamento(cid, agora).catch(err => { throw new Error(`não guardei a primeira varredura, nada foi enviado: ${err}`) })

            // Só quem está na hora escolhida pela clínica (lib/acompanhamento.ts), fora os números bloqueados.
            const prazos = lerPrazos((clinica.configuracoes as any).acompanhamentoPrazos)
            const { fuso, duvida } = fusoDoEnvio(clinica)
            let atrasadas = 0
            type Config = { tipo: string; horasDelay: number | null; diasDelay: number | null }
            /** Com dúvida no fuso, só sai se em todos os relógios possíveis for hora de gente acordada; a de antes, se em nenhum deles a consulta já começou. */
            const serve = (config: Config, ag: Agendamento, quando: Date) => {
                const sim = estaNaHora(prazoDoAtendimento(config, ag, fuso, prazos), ag, fuso, quando)
                const antes = ag.status === 'confirmado'
                return sim && duvida.every(f => horaDeGente(f, quando, !antes) && (!antes || minutosAteConsulta(ag.data, ag.horario, f, quando) > 0))
            }
            const naHora = (config: Config, lista: Agendamento[]) => lista.filter(ag => {
                if (!ag.telefone || numeroBloqueado(clinica, ag.telefone)) return false
                const agoraSim = serve(config, ag, agora)
                if (agoraSim === null) { totalErros++; console.error(`[Acompanhamento] agendamento ${ag.id} com horário inválido: "${ag.horario}"`) }
                if (agoraSim !== true) return false
                const atrasada = venceuAntes(prazoDoAtendimento(config, ag, fuso, prazos), ag, fuso, desde)
                if (atrasada) atrasadas++
                return !atrasada
            })

            // WhatsApp que não responde: esta clínica para por aqui, senão cada cliente da fila ficaria marcada sem receber.
            let travou = false, mandadas = 0
            const cheia = () => travou || mandadas >= ritmo.porVarredura || Date.now() - comecou >= ritmo.minutos * 60_000
            const tentar = async (config: Config, ag: Agendamento, fazer: (ag: Agendamento) => Promise<unknown>) => {
                try { await fazer(ag) } catch (err) {
                    totalErros++
                    console.error(`[Acompanhamento] clínica ${cid}, agendamento ${ag.id}, ${config.tipo}:`, err)
                }
            }
            /** Número que o WhatsApp já recusou: só depois de todas as mensagens dos outros. */
            const porUltimo: (() => Promise<void>)[] = []
            /** Quem está na hora, do horário mais próximo de vencer ao mais folgado. O erro de um horário não corta os outros. */
            const cada = async (config: Config, lista: Agendamento[], fazer: (ag: Agendamento) => Promise<unknown>) => {
                const quando = (ag: Agendamento) => ag.data.toISOString().slice(0, 10) + ag.horario.trim().padStart(5, '0')
                for (const ag of naHora(config, lista).sort((a, b) => quando(a).localeCompare(quando(b)))) {
                    if (foiRecusado(ag)) porUltimo.push(() => tentar(config, ag, fazer))
                    else await tentar(config, ag, fazer)
                }
            }

            const ehHoje = (ag: Agendamento) => ag.data.toISOString().slice(0, 10) === hojeNaClinica(fuso, agora)

            // O texto na língua da cliente quando é um dos nossos; o que a clínica escreveu vai como está. Nenhum código sai cru.
            const montar = async (mensagem: string, ag: Agendamento) => {
                const lingua = linguaDoIdioma(await idiomaDaPaciente(cid, ag.telefone, clinica.idioma))
                return trocarCodigos(prontoNaLingua(mensagem, lingua) ?? mensagem, ag)
            }
            const trocarCodigos = (texto: string, ag: Agendamento) => {
                const lingua = detectarLingua(texto) || linguaDoIdioma(clinica.idioma)
                // Marcou no mesmo dia: o "amanhã" que a clínica escreveu vira o dia certo.
                const doDia = ag.status === 'confirmado' && ehHoje(ag) ? comDiaCerto(texto, 0) : texto
                return comLink(comOsLinks(doDia, linkDoMapa(clinica), linkCerto(clinica.linkMaps)), '{link_anamnese}', '')
                    .replaceAll('{nome_cliente}', () => ag.nomePaciente.split(' ')[0])
                    .replaceAll('{dia}', () => diaDaConsulta(ag, fuso, lingua, agora))
                    .replaceAll('{horario}', () => ag.horario)
                    .replaceAll('{endereco_clinica}', () => clinica.endereco?.trim() || NOSSA_CLINICA[lingua])
            }

            /** Uma vez só. Passou do que cabe nesta varredura: fica para a próxima, sem marcar nada. */
            const mandar = async (config: Config, ag: Agendamento, listas: Lista[], msg: string): Promise<boolean> => {
                if (cheia()) { ficaram++; return false }
                mandadas++
                const r = await mandarUmaVez({ rotulo: 'Acompanhamento', instancia: instance, apikey, ag, listas, texto: msg, aindaServe: () => serve(config, ag, new Date()) === true })
                if (r === 'nao') { mandadas--; return false }
                if (r === 'saiu') {
                    totalEnviados++
                    await registrarHistoricoConversa(cid, ag.telefone, msg, clinica.nomeClinica || clinica.nome || 'IARA')
                    return true
                }
                totalErros++
                travou ||= r === 'incerta'
                return false
            }

            // Criar mapa rápido de configurações por tipo
            const configsMap = new Map(activeConfigs.map(c => [c.tipo, c]))

            // ==========================================
            // O lembrete vem primeiro: é o que tem a hora mais curta, e a varredura pode encher.
            // GATILHO B: Lembrete do Dia (lembrete_dia)
            // ==========================================
            const configLembreteDia = configsMap.get('lembrete_dia')
            if (configLembreteDia) {
                const agendamentosHoje = await prisma.agendamento.findMany({
                    where: {
                    origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                        clinicaId: cid,
                        status: 'confirmado',
                        data: diasParaProcurar(configLembreteDia, agora)
                    }
                })

                // A tela Aplicativo tem dois lembretes próprios. No dia sai um só: quem recebeu um não recebe o de duas horas antes. E o
                // daqui, dias antes, toma o lugar do de um dia antes (app/api/cron/lembrete): quem já recebeu aquele não recebe este.
                const duasHoras = lerFuncionalidades(clinica.funcionalidades)?.lembrete_2h !== false
                await cada(configLembreteDia, agendamentosHoje, async ag => {
                    const configClinica = clinica.configuracoes as any
                    if ((configClinica.lembretesDia ?? []).includes(ag.id)) return
                    const noDia = ehHoje(ag)
                    if (diasAntes(configLembreteDia) && (configClinica.lembretes ?? []).includes(ag.id)) return
                    if (noDia && (configClinica.lembretes_2h ?? []).includes(ag.id)) return
                    // Na hora do outro (app/api/cron/lembrete-2h), a vez é dele: os dois rodam no mesmo minuto. Se ele não mandar, este sai depois.
                    const faltam = minutosAteConsulta(ag.data, ag.horario, fuso, agora)
                    if (duasHoras && faltam >= 90 && faltam <= 150) return

                    const msg = await montar(configLembreteDia.mensagem, ag)
                    // Sem o link, o que sobrou da mensagem foi nada (era só o convite para tocar nele).
                    if (!msg.trim()) { console.warn(`[Acompanhamento] clínica ${cid}: lembrete_dia sem link e sem outro texto, não saiu`); return }
                    await mandar(configLembreteDia, ag, noDia ? [['lembretesDia'], ['lembretes_2h']] : [['lembretesDia'], ['lembretes']], msg)
                })
            }

            // ==========================================
            // GATILHO A: antes do Atendimento (Ficha Anamnese + Lembrete)
            // ==========================================
            const configAnamnese = configsMap.get('anamnese_24h')
            if (configAnamnese) {
                let procedimentos: { id: number; nome: string }[] | undefined
                // Buscar agendamentos marcados para amanhã pendentes de envio
                const agendamentosAmanha = await prisma.agendamento.findMany({
                    where: {
                    // Teste do simulador não recebe. Horário que a própria clínica marcou na agenda: FICHA_DA_AGENDA.
                    origem: FICHA_DA_AGENDA.ligada ? { not: 'simulador' } : { notIn: ['simulador', 'painel'] },
                        clinicaId: cid,
                        status: 'confirmado',
                        data: diasParaProcurar(configAnamnese, agora)
                    }
                })

                await cada(configAnamnese, agendamentosAmanha, async ag => {
                    if (((clinica.configuracoes as any).lembretesAnamnese ?? []).includes(ag.id)) return

                    const modelos = await prisma.modeloAnamnese.findMany({
                        where: { clinicaId: cid, ativo: true },
                        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], // com duas que servem, vale a mais recente
                    })
                    if (!modelos.length) return

                    // O link é de uma paciente só. Agendamento sem paciente ligada
                    // não tem para quem criar.
                    // Marcou pelo link com o número de outra pessoa: o horário não tem ficha ligada, e a pergunta logo abaixo diz de quem é o número.
                    const pessoa = await prisma.contato.findFirst({ where: { clinicaId: cid, ...(ag.contatoId ? { id: ag.contatoId } : { telefone: { in: variantesDoNumero(ag.telefone) } }) }, orderBy: { id: 'asc' }, select: { id: true, nome: true, telefone: true } })
                    if (!pessoa) {
                        console.warn(`[Cron Follow-up] Agendamento ${ag.id} (clínica ${cid}) sem paciente ligada: ficha de anamnese não enviada`)
                        totalErros++
                        return
                    }

                    // A ficha deste procedimento; senão, a geral, sem procedimento marcado. Quem só tem uma ficha usa ela para
                    // tudo. O vínculo é o número do cadastro ou o nome usado na agenda.
                    procedimentos ??= await prisma.procedimento.findMany({ where: { clinicaId: cid }, select: { id: true, nome: true } })
                    const vinculos = (m: { procedimentoIds: unknown }) => Array.isArray(m.procedimentoIds) ? m.procedimentoIds : []
                    const modelo = modelos.find(m => !!ag.procedimento && vinculos(m).some(x => mesmoNome(typeof x === 'string' ? x : procedimentos!.find(p => p.id === x)?.nome, ag.procedimento)))
                        || modelos.find(m => !vinculos(m).length)
                        || (modelos.length === 1 ? modelos[0] : undefined)
                    if (!modelo) { await anotarUmaVez(quemE(ag), 'semFicha'); return }

                    // Mãe e filha no mesmo número: a ficha é de quem tem o número, e a resposta de uma cairia na da outra.
                    if (!nomeGenerico(pessoa.nome, pessoa.telefone) && !nomeGenerico(ag.nomePaciente, ag.telefone) && !mesmaPessoa(ag.nomePaciente, pessoa.nome)
                        && !(await jaDisseQueEAMesma(cid, ag.nomePaciente, ag.telefone))) {
                        await anotarUmaVez(quemE(ag), await jaDisseQueNaoE(cid, ag.nomePaciente, ag.telefone) ? 'fichaNaoEla' : 'fichaDeQuem')
                        return
                    }

                    // A clínica já mandou, ou ela já respondeu: fica marcado como se tivesse saído.
                    if (await jaTemAFicha({ id: ag.id, clinicaId: cid, contatoId: ag.contatoId ?? pessoa.id }, modelo, fuso, agora)) {
                        await reservarEnvio(cid, ag, [['lembretesAnamnese']])
                        await fichaSaiu(cid, ag.id)
                        return
                    }

                    const escolhida = await linguaDaFicha(cid, ag.telefone)
                    const lingua = escolhida || linguaDoIdioma(await idiomaDaPaciente(cid, ag.telefone, clinica.idioma))
                    const traducao = traducaoEmDia(traducoesDe(clinica.configuracoes, `anamnese:${modelo.id}`)[lingua], 'mensagemEnvio', modelo.mensagemEnvio)
                    const pronto = prontoNaLingua(configAnamnese.mensagem, lingua)
                    const texto = pronto ? traducao || pronto : conviteAutomatico(configAnamnese.mensagem, traducao, clinica.idioma, escolhida, lingua)
                    // O link entra por último: os outros códigos são trocados antes dele.
                    const LINK = '\u0000'
                    const msg = preencherConvite(trocarCodigos(texto.replaceAll('{link_anamnese}', LINK), ag).replaceAll(LINK, '{link_anamnese}'), ag.nomePaciente.split(' ')[0], criarLinkDaAnamnese(modelo.id, ag.contatoId ?? pessoa.id, lingua))

                    if (await mandar(configAnamnese, ag, [['lembretesAnamnese']], msg)) await fichaSaiu(cid, ag.id)
                })
            }

            // ==========================================
            // GATILHO C: Pós-Procedimento (pos_24h)
            // ==========================================
            const configPos24 = configsMap.get('pos_24h')
            if (configPos24) {
                const agendamentosOntem = await prisma.agendamento.findMany({
                    where: {
                    origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                        clinicaId: cid,
                        status: 'realizado',
                        data: diasParaProcurar(configPos24, agora, prazos)
                    }
                })

                await cada(configPos24, agendamentosOntem, async ag => {
                    if (((clinica.configuracoes as any).lembretesPos ?? []).includes(ag.id)) return
                    const msg = await montar(configPos24.mensagem, ag)
                    // Sem o link, o que sobrou da mensagem foi nada (era só o convite para tocar nele).
                    if (!msg.trim()) { console.warn(`[Acompanhamento] clínica ${cid}: pos_24h sem link e sem outro texto, não saiu`); return }
                    await mandar(configPos24, ag, [['lembretesPos']], msg)
                })
            }

            // ==========================================
            // GATILHOS DE RETORNO (30 dias, 3 meses, 6 meses)
            // ==========================================
            const gatilhosRetorno = ['retorno_30d', 'pos_3meses', 'pos_6meses']
            for (const tipo of gatilhosRetorno) {
                const config = configsMap.get(tipo)
                if (!config) continue

                const agendamentosPassados = await prisma.agendamento.findMany({
                    where: {
                    origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                        clinicaId: cid,
                        status: 'realizado',
                        data: diasParaProcurar(config, agora, prazos)
                    }
                })

                await cada(config, agendamentosPassados, async ag => {
                    if (((clinica.configuracoes as any).retornosEnviados?.[tipo] ?? []).includes(ag.id)) return

                    // Para retorno_30d, filtrar apenas se o procedimento do agendamento estiver na lista selecionada
                    if (tipo === 'retorno_30d' && Array.isArray(config.procedimentoIds) && (config.procedimentoIds as any[]).length > 0) {
                        // Buscar procedimento
                        const proc = await prisma.procedimento.findFirst({
                            where: { nome: ag.procedimento, clinicaId: cid }
                        })
                        if (!proc || !(config.procedimentoIds as any[]).includes(proc.id)) {
                            return // Pular pois o procedimento não é elegível para retorno
                        }
                    }

                    const msg = await montar(config.mensagem, ag)
                    if (!msg.trim()) { console.warn(`[Acompanhamento] clínica ${cid}: ${tipo} sem link e sem outro texto, não saiu`); return }
                    await mandar(config, ag, [['retornosEnviados', tipo]], msg)
                })
            }

            for (const f of porUltimo) await f()

            if (atrasadas) console.warn(`[Acompanhamento] clínica ${cid}: ${atrasadas} mensagens não saem, porque já estavam atrasadas na primeira varredura`)
            // Só agora: com erro ou com o WhatsApp sem responder, o lembrete da véspera não pode contar com esta varredura.
            if (!travou) await acompanhamentoRodou(cid, agora)
            certas++
        } catch (err) {
            // Erro numa clínica não pode deixar as outras sem envio
            totalErros++
            falhas++
            console.error(`[Acompanhamento] clínica ${clinica.id}:`, err)
        } })

        // warn: o console.log sai do código em produção, e sem esta linha não dá para saber se alguém chama este disparo
        console.warn(`[Acompanhamento] varredura: ${totalEnviados} enviadas, ${totalErros} erros, ${ficaram} ficaram para a próxima, ${puladas} clínicas sem WhatsApp, ${falhas} de ${certas + falhas} clínicas com falha`)
        const resumo = { enviados: totalEnviados, erros: totalErros, puladas, ficaram, clinicas: certas + falhas, falhas }
        if (falhas && !certas) return NextResponse.json({ ok: false, error: `as ${falhas} clínicas com mensagem ligada falharam`, ...resumo }, { status: 500 })
        return NextResponse.json({ ok: true, ...resumo })
    } catch (err: any) {
        console.error('[Cron Follow-Up] Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    } finally {
        varrendo = false
    }
}

/**
 * Função utilitária para gravar envios automáticos no chat log da clínica
 */
async function registrarHistoricoConversa(clinicaId: number, telefone: string, content: string, pushName: string) {
    try {
        await prisma.$executeRawUnsafe(`
            INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, push_name, origem, created_at)
            VALUES ($1, $2, 'assistant', $3, $4, 'whatsapp', NOW())
        `, clinicaId, telefone, content, pushName)
    } catch (err) {
        console.error('[Cron Follow-Up - Registro Histórico] Erro:', err)
    }
}
