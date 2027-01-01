// ============================================
// AGENDA — buscar as regras e o que já está marcado
// ============================================
// Junta a agenda da IARA com a do Google ou da Apple e entrega para a conta
// (calculo.ts). Conversa, página da paciente e painel passam por aqui.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { lerAgendaGoogle } from '@/lib/google-calendar'
import { lerAgendaApple } from '@/lib/apple-calendar'
import { dataDeRetorno } from '@/lib/ferias'
import { regrasDeFeriado } from '@/lib/feriados'
import { ocupacoesDoIcs } from './ics'
import {
    comoAtende, diaNoFuso, fusoValido, horariosLivres, instante, janelasLivres, lerAntecedencia, lerFaixa, minutosDaHora, somarDias,
    type Ocupacao, type RegrasDaAgenda,
} from './calculo'

/** Estes não seguram o horário de ninguém. */
export const NAO_OCUPA = ['cancelado', 'reagendado', 'rejeitado', 'noshow']
/** Anotado na ficha depois de feito, sem hora nem duração. */
export const SO_ANOTADO = { status: 'realizado', duracao: 0 }
export const soAnotado = (ag: { status: string; duracao: number }) => ag.status === SO_ANOTADO.status && ag.duracao === SO_ANOTADO.duracao

export interface AgendaDaProfissional {
    profissionalId: string
    clinicaId: number
    regras: RegrasDaAgenda
    apple: { email: string; appPassword: string; calendarUrl?: string } | null
}

/** null = profissional não existe ou está desligada. */
export async function carregarAgenda(profissionalId: string): Promise<AgendaDaProfissional | null> {
    const horarios = {
        horarioSemana: true, almocoSemana: true, atendeSabado: true, horarioSabado: true, almocoSabado: true,
        atendeDomingo: true, horarioDomingo: true, almocoDomingo: true, intervaloAtendimento: true,
        calendarProvider: true, appleCalendarEmail: true, appleCalendarPassword: true, appleCalendarUrl: true,
    } as const
    const p = await prisma.profissional.findFirst({
        where: { id: profissionalId, ativo: true },
        select: {
            id: true, clinicaId: true, ausencias: true, googleCalendarToken: true, ...horarios,
            clinica: { select: { ...horarios, timezone: true, antecedenciaMinima: true, configuracoes: true, status: true, pais: true, endereco: true, whatsappClinica: true, atendeFeriado: true, horarioFeriado: true, almocoFeriado: true } },
        },
    })
    if (!p) return null
    const c = p.clinica

    const ausencias = (Array.isArray(p.ausencias) ? p.ausencias as Record<string, unknown>[] : [])
        .filter(a => typeof a?.inicio === 'string' && a.inicio)
        .map(a => ({
            inicio: String(a.inicio).slice(0, 10),
            fim: typeof a.fim === 'string' && a.fim ? a.fim.slice(0, 10) : '9999-12-31',
        }))
    // Clínica de férias: volta no dia do retorno.
    const retorno = c.status === 'pausado' ? dataDeRetorno(c.configuracoes) : null
    if (retorno) ausencias.push({ inicio: '0000-01-01', fim: somarDias(retorno, -1) })

    // A Apple da profissional vale primeiro; a da clínica só se ela não tiver agenda própria.
    const dona = p.appleCalendarEmail && p.calendarProvider === 'apple' ? p
        : !p.googleCalendarToken && c.calendarProvider === 'apple' ? c : null

    for (const texto of [p.horarioSemana || c.horarioSemana, p.horarioSabado || c.horarioSabado, p.horarioDomingo || c.horarioDomingo, p.almocoSemana || c.almocoSemana]) {
        if (texto?.trim() && !lerFaixa(texto)) console.error(`[Agenda] horário que não dá para ler na clínica ${p.clinicaId}, profissional ${p.id}: "${texto}"`)
    }

    return {
        profissionalId: p.id,
        clinicaId: p.clinicaId,
        apple: dona?.appleCalendarEmail && dona.appleCalendarPassword
            ? { email: dona.appleCalendarEmail, appPassword: dona.appleCalendarPassword, calendarUrl: dona.appleCalendarUrl || undefined }
            : null,
        regras: {
            fuso: fusoValido(c.timezone),
            ...comoAtende(p, c),
            almocoSemana: p.almocoSemana || c.almocoSemana,
            almocoSabado: p.almocoSabado || c.almocoSabado,
            almocoDomingo: p.almocoDomingo || c.almocoDomingo,
            intervalo: Math.max(0, p.intervaloAtendimento ?? c.intervaloAtendimento ?? 15),
            antecedencia: lerAntecedencia(c.antecedenciaMinima),
            ausencias,
            feriados: regrasDeFeriado(c),
        },
    }
}

/** Quem está em um horário da IARA: o painel diz o nome e a hora quando outro bate com ele. */
export interface Marcada extends Ocupacao { id: string; nome: string; data: string; horario: string; duracao: number }

/** O que está marcado na IARA, entre os dias `de` e `ate` (inclusos). */
export async function ocupacoesInternas(
    db: Prisma.TransactionClient | typeof prisma, a: { profissionalId: string; regras: { fuso: string } }, de: string, ate: string, ignorarIds: string[] = [],
): Promise<Marcada[]> {
    const linhas = await db.agendamento.findMany({
        where: {
            profissionalId: a.profissionalId,
            data: { gte: new Date(`${somarDias(de, -1)}T00:00:00Z`), lt: new Date(`${somarDias(ate, 1)}T00:00:00Z`) },
            status: { notIn: NAO_OCUPA },
            origem: { not: 'simulador' },
            ...(ignorarIds.length ? { id: { notIn: ignorarIds } } : {}),
        },
        select: { id: true, data: true, horario: true, duracao: true, nomePaciente: true, status: true },
    })
    return linhas.flatMap(l => {
        // Procedimento já feito, anotado na ficha (api/contatos/[id]/procedimentos): a hora dele é só um lugar na lista.
        if (soAnotado(l)) return []
        const min = minutosDaHora(l.horario)
        if (min === null) {
            console.error(`[Agenda] agendamento ${l.id} com horário ilegível ("${l.horario}"): não bloqueia a agenda`)
            return []
        }
        const data = l.data.toISOString().slice(0, 10), duracao = l.duracao || 30, ini = instante(data, min, a.regras.fuso)
        return [{ ini, fim: ini + duracao * 60_000, id: l.id, nome: l.nomePaciente, data, horario: l.horario, duracao }]
    })
}

export interface AgendaDeFora { ocupacoes: Ocupacao[]; falhou: boolean }

/**
 * Compromissos do Google ou da Apple. Quando a agenda de fora não responde,
 * `falhou` vem ligado: dá para marcar, mas a clínica precisa ser avisada.
 */
export async function ocupacoesDeFora(a: AgendaDaProfissional, de: string, ate: string): Promise<AgendaDeFora> {
    const { fuso } = a.regras
    const inicio = instante(de, 0, fuso)
    const fim = instante(somarDias(ate, 1), 0, fuso)
    try {
        let eventos: (Ocupacao & { id: string })[]
        if (a.apple) {
            const arquivos = await lerAgendaApple(a.apple, new Date(inicio), new Date(fim))
            eventos = arquivos.flatMap(ics => ocupacoesDoIcs(ics, de, ate, fuso))
        } else {
            const itens = await lerAgendaGoogle(a.profissionalId, new Date(inicio).toISOString(), new Date(fim).toISOString())
            eventos = (itens || []).flatMap(ev => {
                if (ev.status === 'cancelled' || ev.transparency === 'transparent' || ev.eventType === 'workingLocation') return []
                if (ev.attendees?.some((x: any) => x.self && x.responseStatus === 'declined')) return []
                const ponta = (x: any) => x?.dateTime ? Date.parse(x.dateTime) : x?.date ? instante(x.date, 0, fuso) : NaN
                const ini = ponta(ev.start), f = ponta(ev.end)
                return ini < f ? [{ id: String(ev.id || ''), ini, fim: f }] : []
            })
        }
        // Consulta marcada pela IARA também aparece na agenda de fora. Quem manda
        // nela é a tabela da IARA: aqui sairia dobrada, e a de uma profissional
        // bloquearia a outra quando as duas usam a agenda da clínica.
        const ids = [...new Set(eventos.map(e => e.id).filter(Boolean))]
        const nossos = ids.length ? await prisma.agendamento.findMany({
            where: { clinicaId: a.clinicaId, googleEventId: { in: ids } }, select: { googleEventId: true },
        }) : []
        const deles = new Set(nossos.map(n => n.googleEventId))
        return { ocupacoes: eventos.filter(e => !deles.has(e.id)).map(({ ini, fim }) => ({ ini, fim })), falhou: false }
    } catch (err) {
        console.error(`[Agenda] agenda de fora da profissional ${a.profissionalId} não respondeu:`, err)
        return { ocupacoes: [], falhou: true }
    }
}

/** IARA + agenda de fora, entre os dias `de` e `ate`. */
export async function tudoOcupado(a: AgendaDaProfissional, de: string, ate: string, ignorarIds?: string[]) {
    const [dentro, fora] = await Promise.all([ocupacoesInternas(prisma, a, de, ate, ignorarIds), ocupacoesDeFora(a, de, ate)])
    return { ocupacoes: [...dentro, ...fora.ocupacoes], falhou: fora.falhou }
}

/** Horários para a paciente escolher, dia por dia. */
export async function livresNoPeriodo(
    a: AgendaDaProfissional, de: string, dias: number, duracao: number,
    { ignorarIds, agora = Date.now(), soDaqui }: { ignorarIds?: string[]; agora?: number; /** não lê o Google nem a Apple */ soDaqui?: boolean } = {},
): Promise<{ dias: { data: string; horarios: string[] }[]; agendaDeForaFalhou: boolean }> {
    const ate = somarDias(de, dias - 1)
    const { ocupacoes, falhou } = soDaqui
        ? { ocupacoes: await ocupacoesInternas(prisma, a, de, ate, ignorarIds), falhou: false }
        : await tudoOcupado(a, de, ate, ignorarIds)
    return {
        agendaDeForaFalhou: falhou,
        dias: Array.from({ length: dias }, (_, i) => {
            const data = somarDias(de, i)
            return { data, horarios: horariosLivres({ regras: a.regras, ocupacoes, data, duracao, agora }) }
        }),
    }
}

/** Pedaços livres dos próximos dias, para a IARA ler antes de responder. */
export async function janelasNoPeriodo(a: AgendaDaProfissional, dias: number, agora = Date.now()) {
    const de = diaNoFuso(agora, a.regras.fuso)
    const { ocupacoes, falhou } = await tudoOcupado(a, de, somarDias(de, dias - 1))
    return {
        agendaDeForaFalhou: falhou,
        dias: Array.from({ length: dias }, (_, i) => {
            const data = somarDias(de, i)
            return { data, janelas: janelasLivres({ regras: a.regras, ocupacoes, data, agora }) }
        }),
    }
}
