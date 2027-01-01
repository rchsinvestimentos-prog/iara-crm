// Está na hora de mandar? Só no servidor: a tela usa lib/acompanhamento.ts.
import { cabe, DIAS_DE_ATRASO, diasAntes, horaDeSair, quantoTempo, TEMPOS, type Guardado } from './acompanhamento'
import { minutosAteConsulta } from './envio-automatico'
import type { Lingua } from './lingua'

const DIA = 24 * 60
// Disparo parado (servidor fora do ar, WhatsApp desconectado) ainda manda com até dois dias de atraso; depois disso a
// mensagem já não faz sentido.
const ATRASO = DIAS_DE_ATRASO * DIA

/** Com dúvida no fuso: nesse outro relógio também é hora de gente acordada? As mesmas horas das mensagens de antes e das de depois. */
export function horaDeGente(timezone: string, agora = new Date(), depois = false): boolean {
    const hora = Math.floor((-minutosAteConsulta(new Date(0), '00:00', timezone, agora) % DIA) / 60)
    return depois ? hora >= 8 && hora < 21 : hora >= 7 && hora < 22
}

/** Está na hora de mandar para esta consulta? null = o horário gravado não é um horário. */
export function estaNaHora(c: Guardado, ag: { data: Date; horario: string; duracao?: number | null }, timezone: string | null | undefined, agora = new Date()): boolean | null {
    const t = TEMPOS[c.tipo]
    if (!t) return false
    const n = quantoTempo(c)
    const faltam = minutosAteConsulta(ag.data, ag.horario, timezone, agora)
    if (Number.isNaN(faltam)) return null
    const relogio = -minutosAteConsulta(new Date(0), '00:00', timezone, agora) // minutos no relógio da clínica
    const hora = Math.floor((relogio % DIA) / 60)

    if (t.jeito === 'horas-antes') return hora >= 7 && hora < 22 && faltam >= 60 && faltam <= n * 60
    if (t.jeito === 'hora-do-dia') {
        const dias = Math.floor((relogio + faltam) / DIA) - Math.floor(relogio / DIA)
        // No próprio dia, quem é atendida antes da hora escolhida recebe duas horas antes, em vez de não receber.
        if (dias === 0) return faltam > 0 && hora >= 6 && (hora >= n || faltam <= 120)
        // Quem marcou depois do prazo também recebe, mais perto da consulta.
        return dias > 0 && dias <= diasAntes(c) && hora >= n && hora < 22
    }
    const sai = horaDeSair(c)
    if (hora < (sai ?? 8) || hora >= 21) return false
    if (t.jeito === 'horas-depois' && sai === null) {
        const passaram = -faltam - (ag.duracao || 0)
        return passaram >= n * 60 && passaram <= n * 60 + ATRASO
    }
    const dias = Math.floor(relogio / DIA) - Math.floor((relogio + faltam) / DIA)
    const prazo = t.jeito === 'horas-depois' ? n / 24 : n
    return dias >= prazo && dias <= prazo + ATRASO / DIA
}

/** O primeiro minuto acordado a partir de `m`: de madrugada a mensagem espera (as mesmas horas de `estaNaHora`). */
function acordado(m: number, de: number, ate: number): number {
    const doDia = ((m % DIA) + DIA) % DIA
    return doDia < de * 60 ? m - doDia + de * 60 : doDia >= ate * 60 ? m - doDia + DIA + de * 60 : m
}

const ehDepois = (tipo: string) => !!TEMPOS[tipo]?.jeito.endsWith('depois')

/** A mensagem de DEPOIS deste atendimento devia sair antes de `momento`? */
function venceAntesDe(c: Guardado, ag: { data: Date; horario: string; duracao?: number | null }, timezone: string | null | undefined, momento: Date): boolean {
    const faltam = minutosAteConsulta(ag.data, ag.horario, timezone, momento)
    if (Number.isNaN(faltam)) return false // `estaNaHora` já recusa
    const n = quantoTempo(c)
    const relogio = -minutosAteConsulta(new Date(0), '00:00', timezone, momento)
    const consulta = relogio + faltam
    const emHoras = TEMPOS[c.tipo].jeito === 'horas-depois', sai = horaDeSair(c)
    const vence = emHoras && sai === null ? acordado(consulta + (ag.duracao || 0) + n * 60, 8, 21) : Math.floor(consulta / DIA) * DIA + (emHoras ? n / 24 : n) * DIA + (sai ?? 8) * 60
    return vence < relogio
}

/**
 * Esta mensagem já devia ter saído antes de `desde`, a primeira varredura da clínica? Então não sai mais: senão, no dia em
 * que o disparo volta a funcionar, todos os atrasados iriam de uma vez. O que foi marcado depois de `desde` não é atraso.
 * Só vale para as mensagens de depois: enquanto a consulta não chegou, o lembrete e a ficha ainda servem.
 */
export const venceuAntes = (c: Guardado, ag: { data: Date; horario: string; duracao?: number | null; createdAt: Date }, timezone: string | null | undefined, desde: Date): boolean =>
    ehDepois(c.tipo) && ag.createdAt <= desde && venceAntesDe(c, ag, timezone, desde)

// ─── Quando o prazo muda ───────────────────────────────────────────────────

/** As trocas de prazo de cada mensagem de depois, da mais antiga para a mais nova: qual era e quando deixou de valer. */
export type Prazos = Record<string, { de: number; em: string }[]>

export function lerPrazos(bruto: unknown): Prazos {
    const p: Prazos = {}
    if (bruto && typeof bruto === 'object') for (const [tipo, l] of Object.entries(bruto)) {
        const boas = (Array.isArray(l) ? l : []).filter(x => TEMPOS[tipo] && cabe(TEMPOS[tipo], x?.de) && !Number.isNaN(Date.parse(x?.em)))
        if (boas.length) p[tipo] = boas
    }
    return p
}

const comTempo = <C extends Guardado>(c: C, n: number): C => ({ ...c, [TEMPOS[c.tipo].jeito === 'dias-depois' ? 'diasDelay' : 'horasDelay']: n })

/**
 * O prazo que vale para este atendimento. Com o novo, a mensagem já devia ter saído no dia da troca? Então ele fica no de
 * antes: de 30 para 7 dias, quem foi atendida há 20 não perde a mensagem, e a clínica não manda todas de uma vez.
 */
export function prazoDoAtendimento<C extends Guardado>(c: C, ag: { data: Date; horario: string; duracao?: number | null }, timezone: string | null | undefined, prazos: Prazos): C {
    if (!ehDepois(c.tipo)) return c
    let vale = c
    for (const { de, em } of [...(prazos[c.tipo] || [])].reverse()) {
        if (!venceAntesDe(vale, ag, timezone, new Date(em))) break
        vale = comTempo(c, de)
    }
    return vale
}

/** Anota as trocas que esta gravação faz. null = nenhum prazo mudou. Mensagem desligada não tinha ninguém esperando. */
export function anotarPrazos(bruto: unknown, antes: (Guardado & { ativo: boolean })[], depois: Guardado[], agora = new Date()): Prazos | null {
    const prazos = lerPrazos(bruto)
    let mudou = false
    for (const novo of depois) {
        const velho = antes.find(c => c.tipo === novo.tipo)
        if (!velho?.ativo || !ehDepois(novo.tipo) || quantoTempo(velho) === quantoTempo(novo)) continue
        const emDias = (n: number) => TEMPOS[novo.tipo].jeito === 'dias-depois' ? n : n / 24
        const lista = [...(prazos[novo.tipo] || []), { de: quantoTempo(velho), em: agora.toISOString() }]
        // A troca antiga que ninguém mais espera sai da lista.
        while (lista.length > 20 || Date.parse(lista[0].em) + (emDias(lista[0].de) + DIAS_DE_ATRASO + 2) * DIA * 60_000 < agora.getTime()) lista.shift()
        prazos[novo.tipo] = lista
        mudou = true
    }
    return mudou ? prazos : null
}

const PERTO: Record<Lingua, [string, string, string]> = { pt: ['pt-BR', 'hoje', 'amanhã'], es: ['es-ES', 'hoy', 'mañana'], en: ['en-US', 'today', 'tomorrow'] }

/** O que entra no lugar de {dia}: "hoje", "amanhã" ou "quinta-feira, 14 de janeiro", contado na hora de mandar. */
export function diaDaConsulta(ag: { data: Date }, timezone: string | null | undefined, lingua: Lingua, agora = new Date()): string {
    const [locale, ...perto] = PERTO[lingua]
    const relogio = -minutosAteConsulta(new Date(0), '00:00', timezone, agora)
    return perto[Math.floor(ag.data.getTime() / 60_000 / DIA) - Math.floor(relogio / DIA)]
        ?? ag.data.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/** Entre que dias procurar no banco, contando os prazos de antes. Folgado de propósito: quem decide é `estaNaHora`. */
export function diasParaProcurar(c: Guardado, agora = new Date(), prazos: Prazos = {}): { gte: Date; lte: Date } {
    const t = TEMPOS[c.tipo], n = quantoTempo(c), em = (d: number) => new Date(agora.getTime() + d * DIA * 60_000)
    if (t?.jeito === 'horas-antes') return { gte: em(-2), lte: em(n / 24 + 2) }
    if (ehDepois(c.tipo)) {
        const todos = [n, ...(prazos[c.tipo] || []).map(p => p.de)].map(x => t.jeito === 'dias-depois' ? x : x / 24)
        return { gte: em(-Math.max(...todos) - 5), lte: em(-Math.min(...todos) + 2) }
    }
    return { gte: em(-2), lte: em(diasAntes(c) + 2) }
}
