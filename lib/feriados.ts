// ============================================
// FERIADOS — a mesma resposta para o link da cliente, a agenda e a IARA
// ============================================
// Só os feriados nacionais, sem banco nem internet: os móveis saem da data da Páscoa. Os da cidade e do estado a clínica
// marca. O que ela decide dia a dia mora em configuracoes.feriados, e só PUT /api/calendario/feriados muda.
import { paisProvavel } from './fuso-do-pais'

export type PaisComFeriado = 'BR' | 'ES' | 'PT' | 'CH' | 'US'
export interface Feriado { data: string; nome: string }

export interface RegrasDeFeriado {
    /** null = não sabemos o país, ou não temos a lista dele: nenhum feriado nacional fecha a agenda. */
    pais: PaisComFeriado | null
    atende: boolean
    horario: string | null
    almoco: string | null
    /** Feriados nacionais em que ela disse "neste eu trabalho". */
    trabalho: string[]
    /** Dias que ela fechou: feriado da cidade, ponte, ou um nacional em que costuma abrir. */
    fechados: Feriado[]
    /**
     * Ela já salvou o horário com "Atende feriados" à vista. O campo nasce desligado no banco, e sozinho não prova escolha:
     * sem isto o feriado nacional continua aberto, e a tela pergunta dia por dia.
     */
    decidiu: boolean
}

const dia = (ano: number, mes: number, d: number) => new Date(Date.UTC(ano, mes - 1, d)).toISOString().slice(0, 10)
/** O n-ésimo dia da semana do mês (1 = segunda). Negativo conta do fim. */
function enesimo(ano: number, mes: number, semana: number, n: number): string {
    if (n > 0) return dia(ano, mes, 1 + (semana - new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay() + 7) % 7 + (n - 1) * 7)
    const ultimo = new Date(Date.UTC(ano, mes, 0))
    return dia(ano, mes, ultimo.getUTCDate() - (ultimo.getUTCDay() - semana + 7) % 7)
}
/** Domingo de Páscoa (calendário gregoriano), somado de `mais` dias. */
function pascoa(ano: number, mais = 0): string {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100
    const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7
    const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114
    return dia(ano, Math.floor(n / 31), n % 31 + 1 + mais)
}

const NACIONAIS: Record<PaisComFeriado, (ano: number) => [data: string, nome: string][]> = {
    BR: a => [
        [dia(a, 1, 1), 'Ano Novo'], [pascoa(a, -2), 'Sexta-feira Santa'], [dia(a, 4, 21), 'Tiradentes'], [dia(a, 5, 1), 'Dia do Trabalho'], [dia(a, 9, 7), 'Independência'],
        [dia(a, 10, 12), 'Nossa Senhora Aparecida'], [dia(a, 11, 2), 'Finados'], [dia(a, 11, 15), 'Proclamação da República'], [dia(a, 11, 20), 'Consciência Negra'], [dia(a, 12, 25), 'Natal'],
    ],
    ES: a => [
        [dia(a, 1, 1), 'Ano Novo'], [dia(a, 1, 6), 'Dia de Reis'], [pascoa(a, -2), 'Sexta-feira Santa'], [dia(a, 5, 1), 'Dia do Trabalho'], [dia(a, 8, 15), 'Assunção de Nossa Senhora'],
        [dia(a, 10, 12), 'Festa Nacional da Espanha'], [dia(a, 11, 1), 'Todos os Santos'], [dia(a, 12, 6), 'Dia da Constituição'], [dia(a, 12, 8), 'Imaculada Conceição'], [dia(a, 12, 25), 'Natal'],
    ],
    PT: a => [
        [dia(a, 1, 1), 'Ano Novo'], [pascoa(a, -2), 'Sexta-feira Santa'], [pascoa(a), 'Páscoa'], [dia(a, 4, 25), 'Dia da Liberdade'], [dia(a, 5, 1), 'Dia do Trabalho'],
        [pascoa(a, 60), 'Corpo de Deus'], [dia(a, 6, 10), 'Dia de Portugal'], [dia(a, 8, 15), 'Assunção de Nossa Senhora'], [dia(a, 10, 5), 'Implantação da República'],
        [dia(a, 11, 1), 'Todos os Santos'], [dia(a, 12, 1), 'Restauração da Independência'], [dia(a, 12, 8), 'Imaculada Conceição'], [dia(a, 12, 25), 'Natal'],
    ],
    // Nacional por lei é só 1º de agosto; estes quatro valem em todos os cantões. O resto muda de cantão para cantão: ela marca.
    CH: a => [[dia(a, 1, 1), 'Ano Novo'], [pascoa(a, 39), 'Ascensão'], [dia(a, 8, 1), 'Dia Nacional da Suíça'], [dia(a, 12, 25), 'Natal']],
    US: a => [
        [dia(a, 1, 1), 'Ano Novo'], [enesimo(a, 1, 1, 3), 'Dia de Martin Luther King'], [enesimo(a, 2, 1, 3), 'Dia dos Presidentes'], [enesimo(a, 5, 1, -1), 'Memorial Day'], [dia(a, 6, 19), 'Juneteenth'],
        [dia(a, 7, 4), 'Independência'], [enesimo(a, 9, 1, 1), 'Labor Day'], [enesimo(a, 10, 1, 2), 'Columbus Day'], [dia(a, 11, 11), 'Dia dos Veteranos'], [enesimo(a, 11, 4, 4), 'Ação de Graças'], [dia(a, 12, 25), 'Natal'],
    ],
}
const guardados = new Map<string, Map<string, string>>()
/** Os feriados nacionais do ano, por data. */
export function feriadosDoAno(pais: PaisComFeriado, ano: number): Map<string, string> {
    const chave = `${pais}${ano}`
    return guardados.get(chave) ?? guardados.set(chave, new Map(NACIONAIS[pais](ano).sort((x, y) => x[0].localeCompare(y[0])))).get(chave)!
}

const ehData = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
type DecisaoDela = Pick<RegrasDeFeriado, 'trabalho' | 'fechados' | 'decidiu'>
/** Do banco: o que não dá para ler fica de fora. */
export function lerFeriados(configuracoes: unknown): DecisaoDela {
    const f = (configuracoes as { feriados?: { trabalho?: unknown; fechados?: unknown; decidiu?: unknown } } | null | undefined)?.feriados
    return {
        trabalho: Array.isArray(f?.trabalho) ? f.trabalho.filter(ehData) : [],
        fechados: Array.isArray(f?.fechados) ? f.fechados.filter(x => ehData(x?.data)).map(x => ({ data: x.data, nome: String(x.nome || '') })) : [],
        decidiu: f?.decidiu === true,
    }
}

export type ClinicaDosFeriados = Parameters<typeof paisProvavel>[0] & { configuracoes?: unknown; atendeFeriado?: boolean | null; horarioFeriado?: string | null; almocoFeriado?: string | null }
export function regrasDeFeriado(c: ClinicaDosFeriados): RegrasDeFeriado {
    const pais = paisProvavel(c)
    return {
        pais: pais && pais in NACIONAIS ? pais as PaisComFeriado : null, atende: !!c.atendeFeriado,
        horario: (c.atendeFeriado && c.horarioFeriado) || null, almoco: (c.atendeFeriado && c.almocoFeriado) || null, ...lerFeriados(c.configuracoes),
    }
}

/** Este dia é feriado, ou foi fechado por ela? `abre` = atende mesmo assim; `pergunta` = está aberto só porque ela ainda não disse. null = dia comum. */
export function feriadoDoDia(r: RegrasDeFeriado | undefined, data: string): { nome: string; nacional: boolean; abre: boolean; pergunta: boolean } | null {
    if (!r) return null
    const dela = r.fechados.find(f => f.data === data), nacional = r.pais && feriadosDoAno(r.pais, Number(data.slice(0, 4))).get(data)
    if (dela) return { nome: nacional || dela.nome, nacional: !!nacional, abre: false, pergunta: false }
    if (!nacional) return null
    const trabalha = r.atende || r.trabalho.includes(data)
    return { nome: nacional, nacional: true, abre: trabalha || !r.decidiu, pergunta: !trabalha && !r.decidiu }
}

/** O que ela tocou na tela: abrir ou fechar um dia. O que já passou sai da lista. */
export function mudarFeriado(r: RegrasDeFeriado, hoje: string, m: { data: string; abre: boolean; nome?: string }): DecisaoDela {
    const nacional = r.pais ? feriadosDoAno(r.pais, Number(m.data.slice(0, 4))).get(m.data) : undefined
    const trabalho = r.trabalho.filter(d => d >= hoje && d !== m.data), fechados = r.fechados.filter(f => f.data >= hoje && f.data !== m.data)
    // Nacional que já fecha sozinho não precisa de marca. Sem decisão, a resposta de um dia vale só para ele.
    if (m.abre) { if (nacional && !r.atende) trabalho.push(m.data) } else if (!nacional || r.atende || !r.decidiu) fechados.push({ data: m.data, nome: nacional || m.nome || '' })
    return { trabalho: trabalho.sort(), fechados: fechados.sort((x, y) => x.data.localeCompare(y.data)), decidiu: r.decidiu }
}

export interface ProximosFeriados { pais: string | null; temLista: boolean; dias: (Feriado & { nacional: boolean; abre: boolean; pergunta: boolean })[] }
/** O que a tela mostra: os do próximo ano, a partir de hoje, com os que ela fechou. */
export function proximosFeriados(c: ClinicaDosFeriados, hoje: string): ProximosFeriados {
    const r = regrasDeFeriado(c), ano = Number(hoje.slice(0, 4)), fim = `${ano + 1}${hoje.slice(4)}`
    const datas = [...(r.pais ? [ano, ano + 1].flatMap(a => [...feriadosDoAno(r.pais!, a).keys()]) : []).filter(d => d < fim), ...r.fechados.map(f => f.data)]
    return {
        pais: paisProvavel(c), temLista: !!r.pais,
        dias: [...new Set(datas)].filter(d => d >= hoje).sort().map(data => ({ data, ...feriadoDoDia(r, data)! })),
    }
}

/** Com quantos dias de antecedência a tela pergunta. */
const PERGUNTA_ANTES = 21
/** Os feriados que estão chegando sem resposta. O dia em que ela já não abre não precisa de pergunta. */
export function feriadosSemResposta<D extends { data: string; pergunta: boolean; semanaFechada: boolean }>(dias: D[], hoje: string): D[] {
    const ate = new Date(Date.parse(`${hoje}T00:00:00Z`) + PERGUNTA_ANTES * 864e5).toISOString().slice(0, 10)
    return dias.filter(d => d.pergunta && !d.semanaFechada && d.data >= hoje && d.data <= ate)
}
