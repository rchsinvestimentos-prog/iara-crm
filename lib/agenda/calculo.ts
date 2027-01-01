// ============================================
// AGENDA — a conta dos horários, uma só para todo mundo
// ============================================
// A conversa da IARA, a página da paciente e o painel usavam três contas
// diferentes, e a mesma tarde aparecia livre em um lugar e ocupada em outro.
// Aqui só tem conta: nada de banco nem de internet (ver horarios.ts).
//
// Todo horário escrito ("14:30") é o do relógio da clínica. As comparações são
// em milissegundos, já com o fuso dela no dia da consulta (horário de verão).

import { feriadoDoDia, type RegrasDeFeriado } from '@/lib/feriados'

export interface FaixaDoDia { ini: number; fim: number } // minutos desde 00:00

export interface RegrasDaAgenda {
    fuso: string
    semana: string | null
    almocoSemana: string | null
    atendeSabado: boolean
    sabado: string | null
    almocoSabado: string | null
    atendeDomingo: boolean
    domingo: string | null
    almocoDomingo: string | null
    /** Dias de semana em que a clínica não abre (1 = segunda … 5 = sexta). Sem nada, abre de segunda a sexta. */
    diasFechados?: number[]
    /** Descanso entre um atendimento e outro, em minutos. */
    intervalo: number
    /** Com quanta antecedência a paciente pode marcar, em minutos. */
    antecedencia: number
    /** Folgas e férias, dias inteiros (AAAA-MM-DD), fim incluso. */
    ausencias: { inicio: string; fim: string }[]
    /** Sem isto, nenhum dia é feriado. */
    feriados?: RegrasDeFeriado
}

export interface Ocupacao { ini: number; fim: number } // epoch ms

export type Motivo =
    | 'invalido'         // data ou hora que não existe
    | 'passado'
    | 'antecedencia'
    | 'ausente'
    | 'fechado'          // dia em que não atende
    | 'feriado'          // feriado, ou dia que a clínica fechou
    | 'sem_expediente'   // a clínica não preencheu o horário
    | 'fora_expediente'
    | 'almoco'
    | 'ocupado'

const DIA = 24 * 60
const MIN = 60_000
/** De quanto em quanto tempo a página oferece um horário. */
export const PASSO_PADRAO = 30

/** "08:00 às 18:00", "8h - 18h", "9:30 até 12" → minutos. null se não der para ler. */
export function lerFaixa(texto: string | null | undefined): FaixaDoDia | null {
    if (!texto) return null
    const m = texto.match(/(\d{1,2})\s*(?:[:h]\s*(\d{2})?)?\s*h?\s*(?:às|ás|as|até|ate|a|to|-|–)\s*(\d{1,2})\s*(?:[:h]\s*(\d{2})?)?/i)
    if (!m) return null
    const ini = Number(m[1]) * 60 + Number(m[2] || 0)
    let fim = Number(m[3]) * 60 + Number(m[4] || 0)
    if (ini >= DIA || fim > DIA || Number(m[2] || 0) > 59 || Number(m[4] || 0) > 59) return null
    if (fim <= ini) fim = DIA // vira a noite: vai até a meia-noite
    return { ini, fim }
}

/**
 * Os dias de segunda a sexta que a clínica fechou, guardados em configuracoes.diasFechados (1 = segunda … 5 = sexta).
 * Sábado e domingo têm coluna própria. Quem nunca mexeu, ou guardou algo que não dá para ler, abre de segunda a sexta.
 */
export function lerDiasFechados(configuracoes: unknown): number[] {
    const lista = (configuracoes as { diasFechados?: unknown } | null | undefined)?.diasFechados
    return Array.isArray(lista) ? [1, 2, 3, 4, 5].filter(d => lista.includes(d)) : []
}

/** O que a tela manda ao salvar: só o que mudou nela. Uma tela aberta antes reabria o dia que foi fechado pelo celular. */
export const diasParaGravar = (naTela: number[] | null | undefined, carregados: number[] | null | undefined) =>
    naTela && carregados && naTela.join() !== carregados.join() ? { diasFechados: naTela } : {}

/** A clínica abre neste dia da semana (0 = domingo)? Uma resposta só para a IARA, o ponto e a agenda. */
export const abreNoDia = (c: { atendeSabado?: boolean | null; atendeDomingo?: boolean | null; configuracoes?: unknown }, dia: number) =>
    dia === 0 ? !!c.atendeDomingo : dia === 6 ? !!c.atendeSabado : !lerDiasFechados(c.configuracoes).includes(dia)

type TextosDeHorario = { horarioSemana?: string | null; atendeSabado?: boolean | null; horarioSabado?: string | null; atendeDomingo?: boolean | null; horarioDomingo?: string | null }

/** Os dias em que a profissional atende: o que é dela vale antes do que é da clínica. */
export const comoAtende = (p: TextosDeHorario, c: TextosDeHorario & { configuracoes?: unknown }) => ({
    diasFechados: lerDiasFechados(c.configuracoes), // a casa fechada vale para todas
    semana: p.horarioSemana || c.horarioSemana || null,
    atendeSabado: p.atendeSabado ?? c.atendeSabado ?? false, sabado: p.horarioSabado || c.horarioSabado || null,
    atendeDomingo: p.atendeDomingo ?? c.atendeDomingo ?? false, domingo: p.horarioDomingo || c.horarioDomingo || null,
})

/** Por que a paciente não vê vaga: horário em branco ou escrito de um jeito que a agenda não lê. */
export function faltaNoHorario(h: ReturnType<typeof comoAtende>): 'vazio' | 'ilegivel' | null {
    const textos = [h.diasFechados.length < 5 && h.semana, h.atendeSabado && h.sabado, h.atendeDomingo && h.domingo].filter(t => t && t.trim()) as string[]
    if (textos.some(t => !lerFaixa(t))) return 'ilegivel'
    return textos.length ? null : 'vazio'
}

/** Dois horários de relógio inteiros e na ordem ("08:00 às 18:00"). É assim que a tela grava. */
export function faixaCerta(texto: string | null | undefined): boolean {
    const m = /^(\d{2}:\d{2}) às (\d{2}:\d{2})$/.exec((texto || '').trim())
    const ini = m && minutosDaHora(m[1]), fim = m && minutosDaHora(m[2])
    // "às 00:00" é a meia-noite do fim do dia.
    return typeof ini === 'number' && typeof fim === 'number' && ini < (fim || DIA)
}

const NOME_DO_CAMPO: Record<string, string> = {
    horarioSemana: 'atendimento de segunda a sexta', almocoSemana: 'almoço de segunda a sexta',
    horarioSabado: 'atendimento do sábado', almocoSabado: 'almoço do sábado',
    horarioDomingo: 'atendimento do domingo', almocoDomingo: 'almoço do domingo',
    horarioFeriado: 'atendimento dos feriados', almocoFeriado: 'almoço dos feriados',
}

/**
 * Confere os horários que chegaram para gravar. Devolve a frase do primeiro
 * que não dá para entender, ou null. Vazio pode (é "não preenchido"), e texto
 * antigo que ninguém mexeu passa: quem salva outra coisa não fica travado.
 */
export function horarioQueNaoEntendi(novos: Record<string, unknown>, gravados: object | null): string | null {
    for (const [campo, nome] of Object.entries(NOME_DO_CAMPO)) {
        const v = novos[campo]
        if (v === undefined || v === null || v === '' || v === (gravados as Record<string, unknown> | null)?.[campo]) continue
        if (typeof v !== 'string' || !faixaCerta(v)) return `Não entendi o horário de ${nome}. Preencha o começo e o fim, por exemplo 08:00 às 18:00.`
    }
    return null
}

/** Texto gravado ("9h - 18h") → o que os dois campos de hora mostram. null se não der para ler inteiro. */
export function pontasDaFaixa(texto: string | null | undefined): { de: string; ate: string } | null {
    const t = (texto || '').trim()
    if (faixaCerta(t)) return { de: t.slice(0, 5), ate: t.slice(-5) }
    const m = /^(\d{1,2})(?:[:h](\d{2})?)?\s*(?:às|ás|as|até|ate|a|to|-|–)\s*(\d{1,2})(?:[:h](\d{2})?)?$/i.exec(t)
    const faixa = m && lerFaixa(t)
    // Só o que as duas leituras entendem igual: "9h às 12h e 14h às 18h" não cabe em dois campos.
    if (!faixa) return null
    const ate = Number(m[3]) * 60 + Number(m[4] || 0)
    return ate < DIA && ate > 0 && ate <= faixa.ini ? null : { de: horaDosMinutos(faixa.ini), ate: horaDosMinutos(faixa.fim % DIA) }
}

/** "24 horas", "2h", "1 dia", "30 min" → minutos. "Sem restrição" e texto livre → 0. */
export function lerAntecedencia(texto: string | null | undefined): number {
    const m = (texto || '').toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(min|h|d|sem)/)
    if (!m) return 0
    const n = Number(m[1].replace(',', '.'))
    const fator = m[2] === 'min' ? 1 : m[2] === 'h' ? 60 : m[2] === 'd' ? DIA : 7 * DIA
    return Math.round(n * fator)
}

/** "14:30" → 870. null se não existir no relógio. */
export function minutosDaHora(hora: string): number | null {
    const m = /^(\d{1,2}):(\d{2})$/.exec((hora || '').trim())
    if (!m) return null
    const h = Number(m[1]), min = Number(m[2])
    return h < 24 && min < 60 ? h * 60 + min : null
}

export function horaDosMinutos(total: number): string {
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** 90 → "1 h 30 min" */
export const duracaoCurta = (min: number) => min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`

export function dataExiste(data: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data || '')) return false
    const d = new Date(`${data}T00:00:00Z`)
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === data
}

export function somarDias(data: string, dias: number): string {
    const d = new Date(`${data}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + dias)
    return d.toISOString().slice(0, 10)
}

function relogio(epoch: number, fuso: string) {
    const p: Record<string, string> = {}
    for (const x of new Intl.DateTimeFormat('en-US', {
        timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(epoch)) p[x.type] = x.value
    return p
}

/** Dia (AAAA-MM-DD) que o relógio da clínica marca neste instante. */
export function diaNoFuso(epoch: number, fuso: string): string {
    const p = relogio(epoch, fuso)
    return `${p.year}-${p.month}-${p.day}`
}

/** A hora (HH:MM) no relógio da clínica. */
export function horaNoFuso(epoch: number, fuso: string): string {
    const p = relogio(epoch, fuso)
    return `${p.hour}:${p.minute}`
}

/** Quanto o relógio da clínica está à frente do UTC neste instante, em ms. */
function desvio(epoch: number, fuso: string): number {
    const p = relogio(epoch, fuso)
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(epoch / 1000) * 1000
}

/** Instante em que o relógio da clínica marca este dia e minuto. */
export function instante(data: string, minutos: number, fuso: string): number {
    const semFuso = Date.parse(`${data}T00:00:00Z`) + minutos * MIN
    // Duas voltas: a primeira usa o desvio de perto, a segunda acerta o dia da troca de horário.
    const primeiro = semFuso - desvio(semFuso, fuso)
    return semFuso - desvio(primeiro, fuso)
}

export function fusoValido(fuso: string | null | undefined): string {
    if (fuso) {
        try { new Intl.DateTimeFormat('en-US', { timeZone: fuso }); return fuso } catch {
            console.error(`[Agenda] fuso inválido "${fuso}": usando o de São Paulo`)
        }
    }
    return 'America/Sao_Paulo'
}

type Dia = { aberto: true; expediente: FaixaDoDia; almoco: FaixaDoDia | null } | { aberto: false; motivo: Motivo }

export function diaDeTrabalho(r: RegrasDaAgenda, data: string): Dia {
    if (r.ausencias.some(a => data >= a.inicio && data <= a.fim)) return { aberto: false, motivo: 'ausente' }
    const dia = new Date(`${data}T00:00:00Z`).getUTCDay()
    const [atende, texto, almoco] =
        dia === 0 ? [r.atendeDomingo, r.domingo, r.almocoDomingo] :
        dia === 6 ? [r.atendeSabado, r.sabado, r.almocoSabado] :
        [!r.diasFechados?.includes(dia), r.semana, r.almocoSemana]
    if (!atende) return { aberto: false, motivo: 'fechado' }
    const feriado = feriadoDoDia(r.feriados, data)
    if (feriado && !feriado.abre) return { aberto: false, motivo: 'feriado' }
    const expediente = lerFaixa((feriado && r.feriados?.horario) || texto)
    if (!expediente) return { aberto: false, motivo: 'sem_expediente' }
    return { aberto: true, expediente, almoco: lerFaixa((feriado && r.feriados?.almoco) || almoco) }
}

interface Pedido {
    regras: RegrasDaAgenda
    ocupacoes: Ocupacao[]
    data: string
    duracao: number
    agora: number
}

function bateComOcupado(ini: number, fim: number, r: RegrasDaAgenda, ocupacoes: Ocupacao[]): boolean {
    const folga = r.intervalo * MIN
    return ocupacoes.some(o => ini < o.fim + folga && fim + folga > o.ini)
}

/** Por que este horário não pode ser marcado. null = pode. */
export function motivoParaNaoMarcar(p: Pedido & { hora: string }): Motivo | null {
    const { regras: r, data, duracao, agora } = p
    const min = minutosDaHora(p.hora)
    if (!dataExiste(data) || min === null || !(duracao > 0)) return 'invalido'
    const ini = instante(data, min, r.fuso)
    const fim = ini + duracao * MIN
    if (ini <= agora) return 'passado'
    if (ini < agora + r.antecedencia * MIN) return 'antecedencia'
    const dia = diaDeTrabalho(r, data)
    if (!dia.aberto) {
        // Horário de trabalho em branco não pode esconder que já tem gente marcada.
        if (dia.motivo === 'sem_expediente' && bateComOcupado(ini, fim, r, p.ocupacoes)) return 'ocupado'
        return dia.motivo
    }
    if (min < dia.expediente.ini || min + duracao > dia.expediente.fim) return 'fora_expediente'
    if (dia.almoco && min < dia.almoco.fim && min + duracao > dia.almoco.ini) return 'almoco'
    return bateComOcupado(ini, fim, r, p.ocupacoes) ? 'ocupado' : null
}

export type Duvida = 'passado' | 'ausente' | 'fechado' | 'feriado' | 'fora_expediente' | 'almoco'

/** O que a própria clínica pode marcar, mas só depois de dizer que é isso mesmo. Vazio = nada a perguntar. */
export function pedeConfirmacao(regras: RegrasDaAgenda, data: string, hora: string, duracao: number, agora: number): Duvida[] {
    const motivo = (agora: number) => motivoParaNaoMarcar({ regras: { ...regras, antecedencia: 0 }, ocupacoes: [], data, hora, duracao, agora })
    const doDia = motivo(0)
    return [...(motivo(agora) === 'passado' ? ['passado' as const] : []),
        ...(doDia === 'ausente' || doDia === 'fechado' || doDia === 'feriado' || doDia === 'fora_expediente' || doDia === 'almoco' ? [doDia] : [])]
}

export type ModoDaAgenda = 'mensal' | 'semanal' | 'diario'

/** Seta da agenda: o mês anda 1 mês, a semana 7 dias, o dia 1 dia. */
export function andarNaAgenda(data: string, modo: ModoDaAgenda, sentido: number): string {
    if (modo !== 'mensal') return somarDias(data, modo === 'semanal' ? 7 * sentido : sentido)
    const [ano, mes, dia] = data.split('-').map(Number)
    const ultimo = new Date(Date.UTC(ano, mes - 1 + sentido + 1, 0))
    // 31 de janeiro + 1 mês = último dia de fevereiro.
    return `${ultimo.toISOString().slice(0, 8)}${String(Math.min(dia, ultimo.getUTCDate())).padStart(2, '0')}`
}

/** O que buscar para o mês do dia escolhido, com as semanas das pontas inteiras (domingo a sábado). */
export function periodoDoMes(data: string): { de: string; ate: string } {
    const primeiro = `${data.slice(0, 8)}01`
    const ultimo = somarDias(andarNaAgenda(primeiro, 'mensal', 1), -1)
    const semana = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()
    return { de: somarDias(primeiro, -semana(primeiro)), ate: somarDias(ultimo, 6 - semana(ultimo)) }
}

/** Os horários que a página oferece no dia. */
export function horariosLivres(p: Pedido & { passo?: number }): string[] {
    if (!dataExiste(p.data)) return []
    const dia = diaDeTrabalho(p.regras, p.data)
    if (!dia.aberto) return []
    const livres: string[] = []
    for (let m = dia.expediente.ini; m + p.duracao <= dia.expediente.fim; m += p.passo || PASSO_PADRAO) {
        const hora = horaDosMinutos(m)
        if (motivoParaNaoMarcar({ ...p, hora }) === null) livres.push(hora)
    }
    return livres
}

/**
 * Pedaços livres do dia ("09:00 às 11:45"), já descontados almoço, intervalo e
 * antecedência. É o que a IARA lê: ela encaixa a duração do procedimento aqui.
 */
export function janelasLivres(p: Omit<Pedido, 'duracao'>): { de: string; ate: string }[] {
    if (!dataExiste(p.data)) return []
    const dia = diaDeTrabalho(p.regras, p.data)
    if (!dia.aberto) return []
    const janelas: { de: string; ate: string }[] = []
    const BLOCO = 5
    let comeco: number | null = null
    for (let m = dia.expediente.ini; m <= dia.expediente.fim; m += BLOCO) {
        const livre = m + BLOCO <= dia.expediente.fim &&
            motivoParaNaoMarcar({ ...p, duracao: BLOCO, hora: horaDosMinutos(m) }) === null
        if (livre && comeco === null) comeco = m
        if (!livre && comeco !== null) {
            janelas.push({ de: horaDosMinutos(comeco), ate: horaDosMinutos(m) })
            comeco = null
        }
    }
    return janelas
}
