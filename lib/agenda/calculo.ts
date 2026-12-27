// ============================================
// AGENDA — a conta dos horários, uma só para todo mundo
// ============================================
// A conversa da IARA, a página da paciente e o painel usavam três contas
// diferentes, e a mesma tarde aparecia livre em um lugar e ocupada em outro.
// Aqui só tem conta: nada de banco nem de internet (ver horarios.ts).
//
// Todo horário escrito ("14:30") é o do relógio da clínica. As comparações são
// em milissegundos, já com o fuso dela no dia da consulta (horário de verão).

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
    /** Descanso entre um atendimento e outro, em minutos. */
    intervalo: number
    /** Com quanta antecedência a paciente pode marcar, em minutos. */
    antecedencia: number
    /** Folgas e férias, dias inteiros (AAAA-MM-DD), fim incluso. */
    ausencias: { inicio: string; fim: string }[]
}

export interface Ocupacao { ini: number; fim: number } // epoch ms

export type Motivo =
    | 'invalido'         // data ou hora que não existe
    | 'passado'
    | 'antecedencia'
    | 'ausente'
    | 'fechado'          // dia em que não atende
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
        [true, r.semana, r.almocoSemana]
    if (!atende) return { aberto: false, motivo: 'fechado' }
    const expediente = lerFaixa(texto)
    if (!expediente) return { aberto: false, motivo: 'sem_expediente' }
    return { aberto: true, expediente, almoco: lerFaixa(almoco) }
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
