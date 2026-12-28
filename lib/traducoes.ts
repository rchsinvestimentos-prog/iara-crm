import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { limparTraducoes, LINGUAS, traducoesDe, type Traducoes } from '@/lib/lingua'

/** Grava as traduções de UM texto (ex.: "procedimento:12"), sem regravar o resto de configuracoes. */
export async function guardarTraducoes(clinicaId: number, alvo: string, traducoes: Traducoes, banco: Prisma.TransactionClient = prisma): Promise<void> {
    // updated_at muda para o prompt da IARA ser montado de novo com o texto novo.
    await banco.$executeRaw`
        UPDATE users
        SET configuracoes = jsonb_set(
                CASE WHEN jsonb_typeof(configuracoes::jsonb) = 'object' THEN configuracoes::jsonb ELSE '{}'::jsonb END,
                '{traducoes}',
                COALESCE(configuracoes::jsonb -> 'traducoes', '{}'::jsonb) || jsonb_build_object(${alvo}::text, ${JSON.stringify(traducoes)}::jsonb), true),
            updated_at = NOW()
        WHERE id = ${clinicaId}
    `
}

/**
 * Junta o que a tela mandou com o que já estava gravado, campo por campo.
 * Uma tela (ou um botão Salvar) que não mostra um campo não apaga a tradução
 * dele; campo mandado vazio apaga.
 */
export async function juntarTraducoes(clinicaId: number, alvo: string, novas: unknown, campos: readonly string[], banco: Prisma.TransactionClient = prisma): Promise<void> {
    const clinica = await banco.clinica.findUnique({ where: { id: clinicaId }, select: { configuracoes: true } })
    const gravadas = traducoesDe(clinica?.configuracoes, alvo)
    const vindas = (novas && typeof novas === 'object' ? novas : {}) as Traducoes
    await guardarTraducoes(clinicaId, alvo, limparTraducoes(
        Object.fromEntries(LINGUAS.map(({ valor: l }) => {
            const antes = { ...gravadas[l] }
            // Texto novo sem a marca do original não herda a marca do texto velho.
            for (const c of campos) if (vindas[l]?.[c] !== undefined) delete antes[`${c}:de`]
            return [l, { ...antes, ...vindas[l] }]
        })), campos), banco)
}
