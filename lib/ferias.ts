import { prisma } from '@/lib/prisma'

/**
 * Férias da IARA: até quando vale e a volta sozinha.
 *
 * A tela promete que ela "reativa automaticamente" na data de retorno. Antes
 * isso só acontecia quando alguém abria o painel.
 */

/** Dia de hoje (AAAA-MM-DD) no fuso da clínica. */
export function hojeNaClinica(timezone: string | null | undefined, agora = new Date()): string {
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: timezone || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(agora)
    } catch {
        console.error(`[Ferias] fuso inválido "${timezone}" — usando o de São Paulo`)
        return hojeNaClinica('America/Sao_Paulo', agora)
    }
}

/** Data de retorno gravada nas férias, ou null se a pausa não é de férias. */
export function dataDeRetorno(configuracoes: unknown): string | null {
    const data = (configuracoes as Record<string, unknown> | null)?.feriasTe
    return typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : null
}

/** No dia do retorno ela já atende: a mensagem diz "retorno em <data>". */
export function feriasAcabaram(configuracoes: unknown, timezone: string | null | undefined, agora = new Date()): boolean {
    const retorno = dataDeRetorno(configuracoes)
    return retorno !== null && hojeNaClinica(timezone, agora) >= retorno
}

/**
 * Liga a clínica de volta. Só mexe em quem continua pausada pela MESMA data:
 * se a dona mudou as férias neste meio tempo, não faz nada.
 */
export async function voltarDasFerias(clinicaId: number, retorno: string): Promise<boolean> {
    const n = await prisma.$executeRaw`
        UPDATE users
        SET status = 'ativo',
            configuracoes = (configuracoes::jsonb - 'feriasTe') - 'mensagemFerias'
        WHERE id = ${clinicaId}
          AND status = 'pausado'
          AND configuracoes::jsonb ->> 'feriasTe' = ${retorno}
    `
    if (n > 0) console.log(`[Ferias] clínica ${clinicaId} voltou das férias (${retorno})`)
    return n > 0
}

/** Varre todas as clínicas de férias. Chamado pelo cron que roda a cada minuto. */
export async function voltarTodasDasFerias(): Promise<number> {
    const pausadas = await prisma.$queryRaw<{ id: number; timezone: string | null; retorno: string }[]>`
        SELECT id, timezone, configuracoes::jsonb ->> 'feriasTe' AS retorno
        FROM users
        WHERE status = 'pausado' AND configuracoes::jsonb ->> 'feriasTe' IS NOT NULL
    `
    let voltaram = 0
    for (const c of pausadas) {
        if (!feriasAcabaram({ feriasTe: c.retorno }, c.timezone)) continue
        if (await voltarDasFerias(c.id, c.retorno)) voltaram++
    }
    return voltaram
}
