// Gravar em users.configuracoes só as chaves que mudaram, num comando só. Ler o JSON, mexer e regravar inteiro desfazia o
// que um envio, um pagamento ou outra tela tivesse gravado no meio.
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { JSON_DA_CLINICA } from './listas-de-envio'

/**
 * Junta `novas` ao que está no banco, chave por chave. `naGaveta` junta do mesmo jeito dentro de outra chave: "configuracoes",
 * que Contatos e Satisfação dividem, ou a que vier em `gaveta`. Não filtra as chaves protegidas: a rota da clínica passa antes por semProtegidas. Serve
 * também dentro de um prisma.$transaction([...]).
 */
export function juntarConfiguracoes(clinicaId: number, novas: Record<string, unknown>, naGaveta?: Record<string, unknown>, gaveta = 'configuracoes', banco: Pick<Prisma.TransactionClient, '$executeRaw'> = prisma) {
    const atual = Prisma.sql`${JSON_DA_CLINICA} -> ${gaveta}::text`
    return banco.$executeRaw`
        UPDATE users SET configuracoes = ${JSON_DA_CLINICA} || ${JSON.stringify(novas)}::jsonb${naGaveta
            ? Prisma.sql` || jsonb_build_object(${gaveta}::text, (CASE WHEN jsonb_typeof(${atual}) = 'object' THEN ${atual} ELSE '{}'::jsonb END) || ${JSON.stringify(naGaveta)}::jsonb)`
            : Prisma.empty}, updated_at = NOW()
        WHERE id = ${clinicaId}`
}
