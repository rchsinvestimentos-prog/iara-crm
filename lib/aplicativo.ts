// ============================================
// APLICATIVO DA PACIENTE — o que a clínica escolhe no painel
// ============================================
// Guardado em users.configuracoes, na gaveta "aplicativo". A antecedência
// mínima fica fora daqui de propósito: é a mesma da IARA (antecedenciaMinima).

import { prisma } from '@/lib/prisma'

export interface ConfigAplicativo {
    /** A clínica olha cada pedido antes de confirmar. */
    aprovar: boolean
    /** Até quantos dias para a frente a paciente enxerga. */
    ateDias: number
    /** Com quantas horas de antecedência ela muda ou desmarca sozinha. -1 = só falando com a clínica. */
    mudarHoras: number
    /** Quem recebe o aviso. Vazio = WhatsApp da clínica. */
    avisoWhatsapp: string
    avisarProfissional: boolean
    /** A IARA continua a conversa se a paciente responder. */
    iaContinua: boolean
    mostrar: { equipe: boolean; fotos: boolean; precos: boolean; marcar: boolean; cuidados: boolean }
    capa: string
    frase: string
}

export const APLICATIVO_PADRAO: ConfigAplicativo = {
    aprovar: false, ateDias: 30, mudarHoras: 24, avisoWhatsapp: '', avisarProfissional: true, iaContinua: true,
    mostrar: { equipe: true, fotos: true, precos: true, marcar: true, cuidados: true },
    capa: '', frase: '',
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Lê da gaveta ou do corpo do pedido. Valor estranho vira o padrão. */
export function lerConfigAplicativo(bruto: unknown): ConfigAplicativo {
    const c = ehObjeto(bruto) ? bruto : {}
    const p = APLICATIVO_PADRAO
    const sim = (v: unknown, padrao: boolean) => typeof v === 'boolean' ? v : padrao
    const texto = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : ''
    const um = (v: unknown, opcoes: number[], padrao: number) => opcoes.includes(Number(v)) && v !== null && v !== '' ? Number(v) : padrao
    const m = ehObjeto(c.mostrar) ? c.mostrar : {}
    return {
        aprovar: sim(c.aprovar, p.aprovar),
        ateDias: um(c.ateDias, [15, 30, 60], p.ateDias),
        mudarHoras: um(c.mudarHoras, [-1, 2, 24, 48], p.mudarHoras),
        avisoWhatsapp: texto(c.avisoWhatsapp, 30),
        avisarProfissional: sim(c.avisarProfissional, p.avisarProfissional),
        iaContinua: sim(c.iaContinua, p.iaContinua),
        mostrar: {
            equipe: sim(m.equipe, true), fotos: sim(m.fotos, true), precos: sim(m.precos, true),
            marcar: sim(m.marcar, true), cuidados: sim(m.cuidados, true),
        },
        capa: texto(c.capa, 500),
        frase: texto(c.frase, 160),
    }
}

export function configDoAplicativo(configuracoes: unknown): ConfigAplicativo {
    return lerConfigAplicativo(ehObjeto(configuracoes) ? configuracoes.aplicativo : null)
}

/** Mexe só na gaveta do aplicativo, sem regravar o resto das configurações. */
export async function guardarConfigAplicativo(clinicaId: number, c: ConfigAplicativo): Promise<void> {
    await prisma.$executeRaw`
        UPDATE users
        SET configuracoes = jsonb_set(COALESCE(configuracoes::jsonb, '{}'::jsonb), '{aplicativo}', ${JSON.stringify(c)}::jsonb, true)
        WHERE id = ${clinicaId}`
}

/** A cor que a profissional escolheu em "Link de agendamento". Só cor de verdade: ela vai para o estilo da página. */
export function corDoAplicativo(linkConfig: unknown): string {
    const cor = ehObjeto(linkConfig) ? linkConfig.cor1 : null
    return typeof cor === 'string' && /^#[0-9a-f]{6}$/i.test(cor) ? cor : '#D99773'
}

// ─── Procedimentos ──────────────────────────────────────────────────────────

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** "Limpeza de Pele" × "limpeza de pele profunda": a IARA escreve o nome com variações. */
export const mesmoNome = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && semAcento(a) === semAcento(b)

export function mesmoProcedimento(a: string | null | undefined, b: string | null | undefined): boolean {
    const x = semAcento(a || ''), y = semAcento(b || '')
    return !!x && !!y && (x === y || x.includes(y) || y.includes(x))
}

type ComProfissional = { profissionalId: string | null; profissionalIds: unknown }

/** Sem profissional marcada, qualquer uma da clínica faz. */
export function fazEsteProcedimento(p: ComProfissional, profissionalId: string): boolean {
    const varias = Array.isArray(p.profissionalIds) ? p.profissionalIds.map(String).filter(Boolean) : []
    if (varias.length) return varias.includes(profissionalId)
    return !p.profissionalId || p.profissionalId === profissionalId
}

/** O procedimento do cadastro. Nome igual ganha de nome parecido. null = não existe na clínica. */
export async function acharProcedimento(clinicaId: number, quem: { id?: number | null; nome?: string | null }) {
    // `ativo` vazio (cadastro antigo) conta como ligado.
    const lista = (await prisma.procedimento.findMany({ where: { clinicaId } })).filter(p => p.ativo !== false)
    if (quem.id) return lista.find(p => p.id === quem.id) ?? null
    const nome = semAcento(quem.nome || '')
    if (!nome) return null
    return lista.find(p => semAcento(p.nome || '') === nome)
        ?? lista.filter(p => mesmoProcedimento(p.nome, nome)).sort((a, b) => Math.abs((a.nome || '').length - nome.length) - Math.abs((b.nome || '').length - nome.length))[0]
        ?? null
}

/** Sinal deste procedimento: o dele manda; sem ele, a cobrança geral da clínica. 0 = não cobra. */
export function valorDoSinal(
    p: { exigeSinal?: boolean | null; valorSinal?: unknown } | null,
    c: { cobrarParaAgendar?: boolean | null; valorSinalPadrao?: unknown },
): number {
    if (p?.exigeSinal && Number(p.valorSinal) > 0) return Number(p.valorSinal)
    return c.cobrarParaAgendar && Number(c.valorSinalPadrao) > 0 ? Number(c.valorSinalPadrao) : 0
}

/** "R$ 180" / "180 €". Moeda desconhecida sai escrita ao lado. */
export function dinheiro(valor: number, moeda: string | null | undefined, locale: string): string {
    try {
        return valor.toLocaleString(locale, { style: 'currency', currency: moeda || 'BRL', maximumFractionDigits: valor % 1 ? 2 : 0 })
    } catch {
        return `${moeda || 'R$'} ${valor}`
    }
}
