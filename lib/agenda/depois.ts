// ============================================
// AGENDA — o que acontece depois que o horário foi gravado
// ============================================
// O horário já é da paciente quando chegamos aqui. Falha no Google, na Apple
// ou no WhatsApp não desfaz a reserva, mas também não some: vira alerta para a
// clínica (na mensagem dela ou na resposta do painel).

import type { Agendamento } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
    createCalendarEventForProfissional, deleteCalendarEventForProfissional, getCalendarTokensForProfissional, updateCalendarEventForProfissional,
} from '@/lib/google-calendar'
import { createAppleCalendarEvent, deleteAppleCalendarEvent } from '@/lib/apple-calendar'
import { acharProcedimento, configDoAplicativo, contaDoSinal, dinheiro, valorDoSinal } from '@/lib/aplicativo'
import { dadoParaSinal, formasDoSinal, type FormasPagamento } from '@/lib/formas-pagamento'
import { idiomaDaPaciente, linguaDaFicha, localeDoIdioma } from '@/lib/engine/idioma'
import { idiomaDaLingua, linguaDoIdioma, linkNaLingua, naLingua, type Lingua } from '@/lib/lingua'
import { sendText, sendTextComDestino } from '@/lib/engine/sender'
import { saveToHistory } from '@/lib/engine/memory'
import { whatsappConectado } from '@/lib/envio-automatico'
import { ehInstanciaOficial } from '@/lib/whatsapp-oficial'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { entraNaFicha } from '@/lib/nomes'
import { mesmoNumero, numeroParaWhatsapp, variantesDoNumero } from '@/lib/telefone'
import { carregarAgenda } from './horarios'
import { horaDosMinutos, minutosDaHora, somarDias } from './calculo'
import { SO_AGENDA } from '@/lib/basico'
import { alertas, paraClinica, paraPaciente, pedidoPerdido, type Acontecido } from './mensagens'
import { acompanhar, anotar, jaDisseQueEAMesma, ligarPelaResposta, perguntarDeQuemE, quemE, type Falta } from './pendencias'

export const diaDo = (ag: { data: Date }) => ag.data.toISOString().slice(0, 10)

// ─── Google e Apple ─────────────────────────────────────────────────────────

/** 'sem_agenda' = ela não ligou nenhuma: não é falha. */
export type LaFora = 'ok' | 'sem_agenda' | 'falhou'

function inicioEFim(ag: Agendamento) {
    const data = diaDo(ag)
    const ini = minutosDaHora(ag.horario) ?? 0
    const fim = ini + (ag.duracao || 30)
    return { data, hora: horaDosMinutos(ini), dataFim: somarDias(data, Math.floor(fim / 1440)), horaFim: horaDosMinutos(fim % 1440) }
}

function textosDoCompromisso(ag: Agendamento) {
    return {
        titulo: `${ag.procedimento} — ${ag.nomePaciente}`,
        descricao: [
            ag.origem === 'whatsapp' ? 'Agendado pela IARA via WhatsApp.' : ag.origem === 'link_publico' ? 'Agendado pela paciente no aplicativo.' : 'Agendado no painel.',
            `Paciente: ${ag.nomePaciente}`, `Telefone: ${ag.telefone}`, `Procedimento: ${ag.procedimento}`, `Duração: ${ag.duracao} min`,
        ].join('\n'),
    }
}

async function criarLaFora(ag: Agendamento, a: NonNullable<Awaited<ReturnType<typeof carregarAgenda>>>): Promise<LaFora> {
    const q = inicioEFim(ag)
    const { titulo, descricao } = textosDoCompromisso(ag)

    let id: string | null = null
    if (a.apple) {
        const { endereco } = await prisma.clinica.findUniqueOrThrow({ where: { id: ag.clinicaId }, select: { endereco: true } })
        const r = await createAppleCalendarEvent(a.apple, {
            uid: `iara-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            title: titulo, description: descricao, location: endereco || '',
            startDate: q.data, startTime: q.hora, endDate: q.dataFim, endTime: q.horaFim, timezone: a.regras.fuso,
        })
        id = r.success ? r.eventId || null : null
    } else {
        if (!(await getCalendarTokensForProfissional(ag.profissionalId))) return 'sem_agenda'
        const ev = await createCalendarEventForProfissional(ag.profissionalId, {
            summary: titulo, description: descricao, timeZone: a.regras.fuso,
            startDateTime: `${q.data}T${q.hora}:00`, endDateTime: `${q.dataFim}T${q.horaFim}:00`,
        })
        id = ev?.id || null
    }
    if (!id) return 'falhou'
    // Enquanto a internet respondia, a paciente pode ter mudado ou desmarcado: só fica o compromisso que vale.
    const agora = await prisma.agendamento.findUnique({ where: { id: ag.id } })
    const vale = !!agora && !FORA.includes(agora.status) && diaDo(agora) === diaDo(ag) && agora.horario === ag.horario && agora.profissionalId === ag.profissionalId
    const sobra = !vale ? id : agora.googleEventId !== ag.googleEventId ? agora.googleEventId : null
    if (vale) await prisma.agendamento.update({ where: { id: ag.id }, data: { googleEventId: id } })
    if (sobra && !(await apagarCompromisso(a, ag.profissionalId, sobra))) return 'falhou'
    if (!vale) return 'ok'
    // Desmarcada entre a leitura e a gravação: quem desmarcou não viu este compromisso.
    const { count } = await prisma.agendamento.updateMany({ where: { id: ag.id, status: { in: FORA }, googleEventId: id }, data: { googleEventId: null } })
    return count && !(await apagarCompromisso(a, ag.profissionalId, id)) ? 'falhou' : 'ok'
}

const FORA = ['cancelado', 'reagendado', 'rejeitado']

async function apagarCompromisso(a: Awaited<ReturnType<typeof carregarAgenda>>, profissionalId: string, eventId: string): Promise<boolean> {
    return a?.apple ? deleteAppleCalendarEvent(a.apple, eventId) : deleteCalendarEventForProfissional(profissionalId, eventId)
}

async function apagarLaFora(ag: Agendamento): Promise<LaFora> {
    if (!ag.googleEventId) return 'sem_agenda'
    const a = await carregarAgenda(ag.profissionalId)
    if (!(await apagarCompromisso(a, ag.profissionalId, ag.googleEventId))) return 'falhou'
    // Já apagado por outro caminho? updateMany não reclama se a linha não existir mais.
    await prisma.agendamento.updateMany({ where: { id: ag.id }, data: { googleEventId: null } })
    return 'ok'
}

/** Deixa a agenda do Google ou da Apple igual ao que está gravado na IARA. */
export async function espelharLaFora(ag: Agendamento): Promise<LaFora> {
    try {
        if (ag.origem === 'simulador') return 'sem_agenda'
        if (FORA.includes(ag.status)) return await apagarLaFora(ag)
        const a = await carregarAgenda(ag.profissionalId)
        if (!a) return 'sem_agenda'
        if (!ag.googleEventId) return await criarLaFora(ag, a)
        if (a.apple) {
            // A Apple não tem "mudar": cria o novo antes de tirar o velho, para nunca ficar sem nenhum.
            const velho = ag.googleEventId
            const criou = await criarLaFora(ag, a)
            if (criou === 'ok' && !(await deleteAppleCalendarEvent(a.apple, velho))) return 'falhou'
            return criou
        }
        const q = inicioEFim(ag)
        const { titulo, descricao } = textosDoCompromisso(ag)
        const ev = await updateCalendarEventForProfissional(ag.profissionalId, ag.googleEventId, {
            summary: titulo, description: descricao, timeZone: a.regras.fuso,
            startDateTime: `${q.data}T${q.hora}:00`, endDateTime: `${q.dataFim}T${q.horaFim}:00`,
        })
        return ev ? 'ok' : 'falhou'
    } catch (err) {
        console.error(`[Agenda] agenda de fora não recebeu o agendamento ${ag.id}:`, err)
        return 'falhou'
    }
}

/**
 * A consulta foi para outra profissional: põe na agenda dela e tira da agenda
 * de quem atendia antes. `sobrou` = o compromisso antigo continua lá, e só dá
 * para apagar à mão.
 */
export async function trocarDeAgenda(antes: Agendamento, ag: Agendamento): Promise<{ fora: LaFora; sobrou: boolean }> {
    const fora = await espelharLaFora(ag)
    const evento = antes.googleEventId
    if (!evento || antes.origem === 'simulador') return { fora, sobrou: false }
    const tirou = await carregarAgenda(antes.profissionalId)
        .then(a => apagarCompromisso(a, antes.profissionalId, evento))
        .catch(err => { console.error(`[Agenda] erro ao tirar o agendamento ${ag.id} da agenda antiga:`, err); return false })
    if (!tirou) console.error(`[Agenda] agendamento ${ag.id}: o compromisso ${evento} ficou na agenda da profissional ${antes.profissionalId}`)
    return { fora, sobrou: !tirou }
}

// ─── Contato (CRM) ──────────────────────────────────────────────────────────

export async function acharContato(clinicaId: number, telefone: string) {
    return prisma.contato.findFirst({ where: { clinicaId, telefone: { in: variantesDoNumero(telefone) } }, orderBy: { ultimoContato: { sort: 'desc', nulls: 'last' } }, select: { id: true, nome: true, telefone: true } })
}

/** Põe a paciente na coluna "agendada", criando a ficha dela se for a primeira vez. */
async function contatoAgendado(ag: Agendamento, numero: string, iaContinua: boolean, lingua?: Lingua | null): Promise<void> {
    const achado = await acharContato(ag.clinicaId, ag.telefone)
    const contato = achado
        ? await prisma.contato.update({ where: { id: achado.id }, data: { etapa: 'agendada', updatedAt: new Date() }, select: { id: true } })
        : await prisma.contato.upsert({
            where: { clinicaId_telefone: { clinicaId: ag.clinicaId, telefone: numero } },
            create: {
                clinicaId: ag.clinicaId, telefone: numero, nome: ag.nomePaciente, origem: 'aplicativo', etapa: 'agendada',
                iaPausada: !iaContinua, ultimoContato: new Date(),
                // Ficha nova: ela só leu a página nesta língua. Ficha que já existe fica como a clínica deixou.
                ...(lingua ? { idioma: lingua } : {}),
            },
            update: { etapa: 'agendada', updatedAt: new Date() },
            select: { id: true },
        })
    // A filha que marca com o WhatsApp da mãe não entra na ficha da mãe: o horário fica só na agenda, e a clínica diz quem é.
    if (achado && !entraNaFicha(ag.nomePaciente, achado)) {
        if (await jaDisseQueEAMesma(ag.clinicaId, ag.nomePaciente, ag.telefone)) await ligarPelaResposta(ag, achado.id)
        else if (!ag.contatoId) await perguntarDeQuemE(quemE(ag))
        return
    }
    if (ag.contatoId !== contato.id) await prisma.agendamento.updateMany({ where: { id: ag.id }, data: { contatoId: contato.id } })
}

// ─── Mensagens ──────────────────────────────────────────────────────────────

/** Tudo que as mensagens e a tela precisam saber deste agendamento. */
export async function detalhesDoAgendamento(ag: Agendamento) {
    const [clinica, prof, proc] = await Promise.all([
        prisma.clinica.findUniqueOrThrow({
            where: { id: ag.clinicaId },
            select: {
                id: true, evolutionInstance: true, evolutionApikey: true, whatsappClinica: true, whatsappDoutora: true, idioma: true, pais: true,
                moeda: true, endereco: true, linkMaps: true, configuracoes: true, blacklist: true, cobrarParaAgendar: true, valorSinalPadrao: true,
                linkPagamentoSinal: true, formasPagamento: true, status: true,
            },
        }),
        prisma.profissional.findUnique({
            where: { id: ag.profissionalId },
            select: { nome: true, tratamento: true, whatsapp: true, linkConfig: true, linkAgendamento: true },
        }),
        acharProcedimento(ag.clinicaId, { nome: ag.procedimento }),
    ])
    const cfg = configDoAplicativo(clinica.configuracoes)
    // Consulta já confirmada pela clínica não cobra de novo.
    const sinal = ag.pixPago || ag.status === 'confirmado' ? 0 : valorDoSinal(proc, clinica)
    const slug = (prof?.linkConfig as { slug?: string } | null)?.slug || prof?.linkAgendamento || null
    const base = (process.env.NEXTAUTH_URL || 'https://app.iara.click').replace(/\/$/, '')
    const chaveAntiga = (clinica.configuracoes as { chave_pix?: string } | null)?.chave_pix
    return {
        clinica, prof, proc, cfg, sinal,
        nomeProfissional: prof ? [prof.tratamento, prof.nome].filter(Boolean).join(' ') : '',
        comoPagar: clinica.linkPagamentoSinal?.trim() || dadoParaSinal(clinica.formasPagamento as FormasPagamento | null, clinica.pais, chaveAntiga) || '',
        formas: formasDoSinal(clinica),
        linkMudar: slug && cfg.mudarHoras >= 0 ? `${base}/a/${slug}/agendamento/${ag.id}` : null,
    }
}

type Detalhes = Awaited<ReturnType<typeof detalhesDoAgendamento>>

export async function podeMandar(d: Detalhes): Promise<boolean> {
    // Conta só de agenda não manda mensagem, mesmo com um WhatsApp que ficou conectado de antes.
    if (d.clinica.status === SO_AGENDA) return false
    const i = d.clinica.evolutionInstance
    // No número oficial a Meta decide se aceita (janela de 24 h); no comum, só se estiver conectado.
    return !!i && (ehInstanciaOficial(i) || await whatsappConectado(d.clinica.id, i))
}

/** 'bloqueada' = está na lista de números para quem a clínica mandou não escrever. */
export type Aviso = 'enviada' | 'bloqueada' | 'falhou'

/** O texto que a paciente recebe: na língua da ficha; senão na da página que ela usou agora; senão na que ela escreve. */
async function textoParaPaciente(tipo: Acontecido, ag: Agendamento, d: Detalhes, lingua?: Lingua | null): Promise<string> {
    const { clinica } = d
    const daPagina = lingua && !(await linguaDaFicha(clinica.id, ag.telefone))
    const idioma = daPagina ? idiomaDaLingua(lingua, clinica.idioma) : await idiomaDaPaciente(clinica.id, ag.telefone, clinica.idioma)
    const doProc = (campo: 'nome' | 'cuidadosAntes', original: string) => d.proc ? naLingua(clinica, idioma, `procedimento:${d.proc.id}`, campo, original) : original
    const conta = contaDoSinal(d.sinal, d.proc, clinica, d.cfg.mostrar.precos, localeDoIdioma(idioma))
    const outraLingua = linguaDoIdioma(idioma) !== linguaDoIdioma(clinica.idioma)
    return paraPaciente(tipo, {
        idioma, nome: ag.nomePaciente, procedimento: doProc('nome', ag.procedimento), data: diaDo(ag), horario: ag.horario, duracao: ag.duracao,
        profissional: d.nomeProfissional, cuidados: doProc('cuidadosAntes', d.proc?.cuidadosAntes || ''), endereco: clinica.endereco, linkMaps: clinica.linkMaps,
        sinal: conta?.agora ?? '', noDia: conta?.noDia, total: conta?.total, comoPagar: d.comoPagar,
        linkMudar: d.linkMudar && linkNaLingua(d.linkMudar, outraLingua ? linguaDoIdioma(idioma) : null),
    })
}

/** Manda para a paciente e guarda na conversa, para a IARA continuar dali. */
async function avisarPaciente(tipo: Acontecido, ag: Agendamento, d: Detalhes, lingua?: Lingua | null): Promise<Aviso> {
    const { clinica } = d
    if (numeroBloqueado(clinica, numeroParaWhatsapp(ag.telefone))) return 'bloqueada'
    const contato = await acharContato(ag.clinicaId, ag.telefone)
    let numero = contato?.telefone || numeroParaWhatsapp(ag.telefone)
    let enviou = false
    // A mensagem que não sai não pode deixar o horário sem ficha: a falha vira "não avisei", e a ligação segue.
    try { if (await podeMandar(d)) {
        const texto = await textoParaPaciente(tipo, ag, d, lingua)
        const r = await sendTextComDestino(
            { instancia: clinica.evolutionInstance!, telefone: numeroParaWhatsapp(numero.startsWith('+') ? numero : ag.telefone), apikey: clinica.evolutionApikey || undefined }, texto,
        )
        enviou = r.ok
        if (enviou) {
            if (!contato && r.destino) numero = r.destino
            // Ela já recebeu: falha daqui para baixo não pode virar "não avisei" (receberia duas vezes).
            await saveToHistory(clinica.id, numero, 'assistant', texto).catch(err => console.error(`[Agenda] conversa sem a mensagem do agendamento ${ag.id}:`, err))
        }
    } } catch (err) { console.error(`[Agenda] mensagem do agendamento ${ag.id} para a paciente falhou:`, err) }
    if (tipo !== 'cancelado' && tipo !== 'recusado') {
        await contatoAgendado(ag, numero, d.cfg.iaContinua, lingua).catch(async err => {
            console.error(`[Agenda] ficha da paciente do agendamento ${ag.id} não atualizou:`, err)
            await anotar(quemE(ag), ['semLigar'])
        })
    }
    return enviou ? 'enviada' : 'falhou'
}

interface Extras {
    antes?: { data: string; horario: string } | null
    motivo?: string | null
    /** A língua em que ela estava lendo a página. */
    lingua?: Lingua | null
    /** A leitura do Google/Apple falhou na hora de conferir. */
    naoLeuAgendaDeFora?: boolean
}

/**
 * Depois que a PACIENTE marcou, mudou ou desmarcou sozinha: agenda de fora,
 * mensagem para ela e aviso para a clínica com o que ficou por fazer.
 */
export async function depoisDaPaciente(tipo: Acontecido, ag: Agendamento, extra: Extras = {}): Promise<void> {
    await acompanhar(ag, async () => {
        const d = await detalhesDoAgendamento(ag)
        const [fora, avisou] = await Promise.all([
            espelharLaFora(ag),
            avisarPaciente(tipo, ag, d, extra.lingua).catch((err): Aviso => { console.error(`[Agenda] mensagem do agendamento ${ag.id} para a paciente falhou:`, err); return 'falhou' }),
        ])
        const faltas: Falta[] = []
        if (extra.naoLeuAgendaDeFora) faltas.push('naoLi')
        if (fora === 'falhou') faltas.push('naoGravei')
        if (avisou === 'falhou') faltas.push('naoAvisei')
        const soube = await avisarClinica(tipo, ag, d, { antes: extra.antes, motivo: extra.motivo }, frasesDe(faltas, d))
        if (!soube && ['mudou', 'mudou_pedido', 'cancelado'].includes(tipo)) faltas.push('clinicaNaoSoube')
        return faltas
    })
}

const frasesDe = (faltas: Falta[], d: Detalhes): string[] => {
    const frases: Partial<Record<Falta, string>> = alertas(d.clinica.idioma)
    return faltas.map(f => frases[f]).filter((x): x is string => !!x)
}

/** Clínica e, se ela quiser, quem vai atender. Números iguais recebem uma vez só. Devolve se chegou em todos. */
async function avisarClinica(
    tipo: Acontecido | 'conversa', ag: Agendamento, d: Detalhes, extra: Pick<Extras, 'antes' | 'motivo'>, avisos: string[],
): Promise<boolean> {
    const { clinica, prof, cfg } = d
    const quemRecebe = [cfg.avisoWhatsapp || clinica.whatsappClinica || clinica.whatsappDoutora, cfg.avisarProfissional ? prof?.whatsapp : null]
        .filter((n): n is string => !!n?.trim())
        .filter((n, i, todos) => todos.findIndex(x => mesmoNumero(x, n)) === i)
    if (!quemRecebe.length || !(await podeMandar(d))) {
        console.warn(`[Agenda] clínica ${clinica.id}: agendamento ${ag.id} sem aviso por WhatsApp (${quemRecebe.length ? 'WhatsApp desconectado' : 'nenhum número cadastrado'})`)
        return false
    }
    const cobra = !!d.sinal && ['confirmado', 'mudou', 'pedido', 'mudou_pedido'].includes(tipo)
    const texto = paraClinica(tipo, {
        idioma: clinica.idioma, nomePaciente: ag.nomePaciente, telefone: ag.telefone, procedimento: ag.procedimento,
        data: diaDo(ag), horario: ag.horario, profissional: d.nomeProfissional, ...extra,
        sinal: cobra ? dinheiro(d.sinal, clinica.moeda, localeDoIdioma(clinica.idioma)) : '', alertas: avisos,
    })
    const foram = await Promise.all(quemRecebe.map(telefone => sendText({ instancia: clinica.evolutionInstance!, telefone, apikey: clinica.evolutionApikey || undefined }, texto)))
    if (foram.includes(false)) console.error(`[Agenda] clínica ${clinica.id}: o aviso do agendamento ${ag.id} não chegou em todos os números`)
    return !foram.includes(false)
}

/** A clínica respondeu a um pedido do aplicativo no painel. */
export async function avisarRespostaDaClinica(aprovou: boolean, ag: Agendamento): Promise<Aviso> {
    try {
        const d = await detalhesDoAgendamento(ag)
        // Aprovou o pedido, falta o sinal. Sem a aprovação ligada, o que estava pendente era o próprio sinal: já foi.
        const sinal = aprovou && d.cfg.aprovar && !ag.pixPago ? valorDoSinal(d.proc, d.clinica) : 0
        return await avisarPaciente(aprovou ? 'confirmado' : 'recusado', ag, { ...d, sinal })
    } catch (err) {
        console.error(`[Agenda] resposta do pedido ${ag.id} não chegou na paciente:`, err)
        return 'falhou'
    }
}

/**
 * Depois que a IARA marcou na conversa. A resposta dela já é a confirmação da
 * paciente; a clínica só recebe mensagem se algo precisar da mão dela.
 */
export async function depoisDaConversa(
    ag: Agendamento, substituidos: Agendamento[], o: { comAgendaDeFora: boolean; naoLeuAgendaDeFora: boolean; outras?: boolean; deduzi?: boolean },
): Promise<void> {
    await acompanhar(ag, async () => {
        // Ficha com problema não pode impedir o horário de ir para a agenda de fora, logo abaixo.
        await acharContato(ag.clinicaId, ag.telefone)
            .then(c => c && prisma.contato.update({ where: { id: c.id }, data: { etapa: 'agendada', updatedAt: new Date() }, select: { id: true } }))
            .catch(err => console.error(`[Agenda] ficha da paciente do agendamento ${ag.id} não atualizou:`, err))

        const falhas: LaFora[] = []
        // O horário antigo sai do Google/Apple mesmo com a chave desligada: quem marcou lá foi outro caminho.
        for (const velho of substituidos) falhas.push(await espelharLaFora({ ...velho, status: 'reagendado' }))
        if (o.comAgendaDeFora) falhas.push(await espelharLaFora(ag))
        const faltas: Falta[] = []
        if (o.naoLeuAgendaDeFora) faltas.push('naoLi')
        if (falhas.includes('falhou')) faltas.push('naoGravei')
        if (o.outras) faltas.push('outras')
        if (o.deduzi) faltas.push('trocou')

        const pedido = ag.status === 'pendente' && ag.origem === 'link_publico'
        if (faltas.length || pedido) {
            const d = await detalhesDoAgendamento(ag)
            const antes = substituidos[0] && { data: diaDo(substituidos[0]), horario: substituidos[0].horario }
            const soube = await avisarClinica(pedido ? (d.cfg.aprovar || !d.sinal ? 'mudou_pedido' : 'mudou') : 'conversa', ag, d, { antes }, frasesDe(faltas, d))
            if (pedido && !soube) faltas.push('clinicaNaoSoube')
        }
        return faltas
    })
}

/** Pedido do aplicativo que ainda espera a clínica ou o sinal: o que a IARA diz no lugar do "confirmado". */
export async function textoDoPedido(ag: Agendamento, mudou: boolean): Promise<string> {
    const d = await detalhesDoAgendamento(ag)
    return textoParaPaciente(d.cfg.aprovar || !d.sinal ? (mudou ? 'mudou_pedido' : 'pedido') : mudou ? 'mudou' : 'confirmado', ag, d)
}

/** A IARA combinou e não conseguiu gravar. Ela prometeu que a clínica responde: a clínica precisa saber. */
export async function avisarPedidoPerdido(
    clinicaId: number, p: { nome: string; telefone: string; procedimento: string; data: string; horario: string },
): Promise<void> {
    await anotar({ clinicaId, agendamentoId: null, ...p }, ['naoMarquei'])
    try {
        const c = await prisma.clinica.findUniqueOrThrow({
            where: { id: clinicaId },
            select: { id: true, idioma: true, configuracoes: true, whatsappClinica: true, whatsappDoutora: true, evolutionInstance: true, evolutionApikey: true },
        })
        const telefone = configDoAplicativo(c.configuracoes).avisoWhatsapp || c.whatsappClinica || c.whatsappDoutora
        const i = c.evolutionInstance
        if (!telefone || !i || !(ehInstanciaOficial(i) || await whatsappConectado(c.id, i))) return
        if (!(await sendText({ instancia: i, telefone, apikey: c.evolutionApikey || undefined }, pedidoPerdido(c.idioma, p)))) {
            console.error(`[Agenda] clínica ${clinicaId}: aviso do pedido não gravado não saiu no WhatsApp (está no painel)`)
        }
    } catch (err) {
        console.error(`[Agenda] clínica ${clinicaId}: aviso do pedido não gravado falhou (está no painel):`, err)
    }
}
