// A conta só de agenda de quem assina a Maison (31/12/2026). Nasce na primeira vez que ela abre Agenda ou Clientes, a
// pedido do servidor da Maison (app/api/maison/conta). Não manda boas-vindas, não liga robô, não conecta WhatsApp e não
// cobra: é só a linha da clínica, com a dona como profissional, para ter onde marcar.
//
// Quem é quem fica na tabela contas_maison (número da assinante → clínica), criada no boot (lib/banco/setup-db.js). O
// e-mail nunca entra na conta: se a assinante já tem uma IARA com o e-mail dela, esta nasce separada e só o admin liga a
// outra. O endereço gravado aqui é inventado, único e não recebe nada (.invalid é reservado para isso); existe porque
// partes da IARA procuram a clínica pelo e-mail da sessão.
import { randomUUID } from 'crypto'
import { prisma } from '@/lib/prisma'
import { SO_AGENDA } from '@/lib/basico'
import { PLANO_UNICO, PLANO_UNICO_CHAVE } from '@/lib/planos'

const FIM_DO_EMAIL = '@maison.invalid'
export const emailInventado = (email: string | null | undefined): boolean => !!email?.toLowerCase().endsWith(FIM_DO_EMAIL)

/** A clínica desta assinante; cria se ainda não há. Dois pedidos juntos: o segundo espera e recebe a mesma. */
export async function contaDaMaison(clienteId: string, nome: string): Promise<{ clinica: number; nova: boolean }> {
    return prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'conta-maison:' + clienteId}))`
        const [ja] = await tx.$queryRaw<{ clinica_id: number }[]>`SELECT clinica_id FROM contas_maison WHERE cid = ${clienteId}`
        if (ja) return { clinica: ja.clinica_id, nova: false }

        const { id } = await tx.clinica.create({
            data: {
                nome, nomeClinica: nome, email: `conta-${randomUUID()}${FIM_DO_EMAIL}`, senha: null, role: 'cliente',
                // Nível e plano iguais aos de todos: quem limita é o acesso da sessão. Sem crédito, sem renovação.
                nivel: PLANO_UNICO.nivel, plano: PLANO_UNICO_CHAVE, status: SO_AGENDA,
                creditosMensais: 0, creditosDisponiveis: 0, proximaRenovacao: null,
                profissionais: { create: { nome, isDono: true } },
            },
            select: { id: true },
        })
        await tx.$executeRaw`INSERT INTO contas_maison (cid, clinica_id) VALUES (${clienteId}, ${id})`
        return { clinica: id, nova: true }
    }, { maxWait: 10_000, timeout: 15_000 })
}
