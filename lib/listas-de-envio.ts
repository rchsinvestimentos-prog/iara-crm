// Quem já recebeu cada mensagem automática, em users.configuracoes. Aqui só entra ou sai UM id: regravar a lista inteira
// desfazia o que outro envio, ou a troca de horário (lib/agenda/reserva.ts), tivesse mudado no meio.
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'

/** Onde a lista mora: ['lembretesDia'] ou ['retornosEnviados', 'retorno_30d']. */
export type Lista = [string] | [string, string]

export const JSON_DA_CLINICA = Prisma.sql`(CASE WHEN jsonb_typeof(configuracoes::jsonb) = 'object' THEN configuracoes::jsonb ELSE '{}'::jsonb END)`
const ler = ([chave, dentro]: Lista) => {
    const valor = dentro ? Prisma.sql`${JSON_DA_CLINICA} -> ${chave}::text -> ${dentro}::text` : Prisma.sql`${JSON_DA_CLINICA} -> ${chave}::text`
    return Prisma.sql`(CASE WHEN jsonb_typeof(${valor}) = 'array' THEN ${valor} ELSE '[]'::jsonb END)`
}
const por = (base: Prisma.Sql, [chave, dentro]: Lista, lista: Prisma.Sql) => {
    const grupo = Prisma.sql`${JSON_DA_CLINICA} -> ${chave}::text`
    return Prisma.sql`jsonb_set(${base}, ARRAY[${chave}]::text[], ${dentro
        ? Prisma.sql`(CASE WHEN jsonb_typeof(${grupo}) = 'object' THEN ${grupo} ELSE '{}'::jsonb END) || jsonb_build_object(${dentro}::text, ${lista})`
        : lista}, true)`
}
/** Com o id no fim. Passou de 2.000, sai o mais velho: esta lista mora no JSON que toda tela da clínica lê. */
const comMais = (id: string, l: Lista) => Prisma.sql`(CASE WHEN jsonb_array_length(${ler(l)}) >= 2000 THEN ${ler(l)} - 0 ELSE ${ler(l)} END) || to_jsonb(${id}::text)`
const jaTem = (id: string, l: Lista) => Prisma.sql`jsonb_exists(${ler(l)}, ${id}::text)`

/**
 * Marca o horário como enviado ANTES de enviar. false = não é para enviar: ele já está em uma destas listas, ou mudou de
 * dia, de hora, de telefone ou de situação depois que a varredura o leu. Lança se não gravar: sem a marca, a mensagem repetiria.
 */
export async function reservarEnvio(clinicaId: number, ag: { id: string; data: Date; horario: string; status: string; telefone: string }, listas: Lista[]): Promise<boolean> {
    return await prisma.$executeRaw`
        UPDATE users SET configuracoes = ${listas.reduce((base, l) => por(base, l, comMais(ag.id, l)), JSON_DA_CLINICA)}
        WHERE id = ${clinicaId} AND NOT (${Prisma.join(listas.map(l => jaTem(ag.id, l)), ' OR ')})
          AND EXISTS (SELECT 1 FROM agendamentos_v2 a WHERE a.id = ${ag.id} AND a.clinica_id = ${clinicaId}
                      AND a.data::date = ${ag.data.toISOString().slice(0, 10)}::date AND a.horario = ${ag.horario} AND a.status = ${ag.status} AND a.telefone = ${ag.telefone})` > 0
}

/** O WhatsApp recusou: a mensagem não saiu, e a próxima varredura tenta de novo. */
export async function desfazerEnvio(clinicaId: number, id: string, listas: Lista[]): Promise<void> {
    await prisma.$executeRaw`
        UPDATE users SET configuracoes = ${listas.reduce((base, l) => por(base, l, Prisma.sql`${ler(l)} - ${id}::text`), JSON_DA_CLINICA)}
        WHERE id = ${clinicaId}`
}

/**
 * O lembrete saiu para um número que não era o dela: some a marca, e ele sai para o certo. Fica anotado `id@número`, quem já
 * recebeu: se o telefone voltar a ser aquele, a marca volta, e ela não recebe duas vezes. Entra na transação de quem chama.
 */
export const trocarNumeroDoEnvio = (db: Pick<Prisma.TransactionClient, '$executeRaw'>, clinicaId: number, id: string, chave: string, de: string, para: string) => {
    const l: Lista = [chave], antes = `${id}@${de}`, agora = `${id}@${para}`
    const se = (tem: string, entra: string) => Prisma.sql`(CASE WHEN ${jaTem(tem, l)} THEN to_jsonb(ARRAY[${entra}]::text[]) ELSE '[]'::jsonb END)`
    return db.$executeRaw`
        UPDATE users SET configuracoes = ${por(JSON_DA_CLINICA, l, Prisma.sql`(${ler(l)} - ${id}::text - ${agora}::text) || ${se(id, antes)} || ${se(agora, id)}`)}
        WHERE id = ${clinicaId} AND (${jaTem(id, l)} OR ${jaTem(agora, l)})`
}

/** Põe um id no fim da lista e guarda só os 2.000 mais novos. */
export async function acrescentarEnviado(clinicaId: number, chave: string, id: string): Promise<void> {
    await prisma.$executeRaw`
        UPDATE users SET configuracoes = ${por(JSON_DA_CLINICA, [chave], Prisma.sql`(
            SELECT jsonb_agg(x ORDER BY n) FROM (
                SELECT x, n FROM jsonb_array_elements((${ler([chave])} - ${id}::text) || to_jsonb(${id}::text)) WITH ORDINALITY AS t(x, n) ORDER BY n DESC LIMIT 2000
            ) novos)`)}
        WHERE id = ${clinicaId}`
}
