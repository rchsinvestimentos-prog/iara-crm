import { prisma } from '@/lib/prisma'

/**
 * Mensagem automática que a cliente recebe UMA vez por período (clínica
 * fechada, férias, convite de volta).
 *
 * A linha entra no histórico ANTES do envio e é ela que impede a repetição;
 * se o envio falhar, a linha sai. Se o histórico não puder ser lido ou
 * gravado, não manda: melhor o silêncio que repetir a cada mensagem.
 */
export type TipoDeAviso = 'aviso_fechado' | 'aviso_ferias' | 'convite_sumida'

export type ResultadoDoAviso = 'enviado' | 'ja_avisada' | 'falhou'

export async function avisarUmaVez(p: {
    clinicaId: number
    telefone: string
    nome?: string | null
    tipo: TipoDeAviso
    texto: string
    /** Não repete dentro desta quantidade de horas. */
    horas: number
    enviar: () => Promise<boolean>
}): Promise<ResultadoDoAviso> {
    let id: number
    try {
        const linhas = await prisma.$transaction(async tx => {
            // Foto e texto juntos chegam ao mesmo tempo: um espera o outro aqui.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${p.clinicaId}|${p.telefone}|${p.tipo}`}))`
            return tx.$queryRaw<{ id: number }[]>`
            INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, push_name, origem, created_at)
            SELECT ${p.clinicaId}, ${p.telefone}, 'assistant', ${p.texto}, ${p.nome || null}, ${p.tipo}, NOW()
            WHERE NOT EXISTS (
                SELECT 1 FROM historico_conversas
                WHERE user_id = ${p.clinicaId}
                  AND telefone_cliente = ${p.telefone}
                  AND origem = ${p.tipo}
                  AND created_at > NOW() - ${p.horas}::int * INTERVAL '1 hour'
            )
            RETURNING id
        `
        })
        if (linhas.length === 0) return 'ja_avisada'
        id = linhas[0].id
    } catch (err) {
        console.error(`[Aviso] ❌ ${p.tipo} NÃO enviado para ${p.telefone}: histórico indisponível`, err)
        return 'falhou'
    }

    let ok = false
    try {
        ok = await p.enviar()
    } catch (err) {
        console.error(`[Aviso] ❌ erro ao enviar ${p.tipo} para ${p.telefone}`, err)
    }
    if (ok) return 'enviado'

    console.error(`[Aviso] ❌ ${p.tipo} não saiu para ${p.telefone}`)
    try {
        await prisma.$executeRaw`DELETE FROM historico_conversas WHERE id = ${id}`
    } catch (err) {
        console.error(`[Aviso] ❌ ${p.tipo} aparece no histórico de ${p.telefone} mas não foi enviado`, err)
    }
    return 'falhou'
}
