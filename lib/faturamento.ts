// Quanto os horários marcados valem, na moeda da clínica. Usado pelo Início e pelos resumos que a clínica recebe.
import type { Prisma } from '@prisma/client'
import { NAO_OCUPA, SO_ANOTADO } from './agenda/horarios'
import { fazEsteProcedimento } from './aplicativo'
import { mesmoNome } from './nomes'
import { prisma } from './prisma'

type Horario = { valor: unknown; procedimento: string; profissionalId: string }
type Procedimento = { nome: string | null; valor: unknown; ativo: boolean | null; profissionalId: string | null; profissionalIds: unknown }

/** O preço deste horário, ou null se ninguém o escreveu. */
export function precoDoHorario(h: Horario, procedimentos: Procedimento[]): number | null {
    if (h.valor !== null && h.valor !== undefined) return Number(h.valor)
    // O que ainda está à venda vale antes do desligado de mesmo nome; e o da profissional, antes do das outras.
    const iguais = procedimentos.filter(p => Number(p.valor) > 0 && mesmoNome(p.nome, h.procedimento)).sort((a, b) => Number(a.ativo === false) - Number(b.ativo === false))
    const p = iguais.find(x => fazEsteProcedimento(x, h.profissionalId)) ?? iguais[0]
    return p ? Number(p.valor) : null
}

/**
 * O valor gravado no horário; sem ele, o preço do procedimento com o mesmo nome. O que não tem preço conhecido não vira
 * zero em silêncio: vem contado em `semPreco`, para a tela dizer.
 */
export function somarFaturamento(horarios: Horario[], procedimentos: Procedimento[]): { soma: number; semPreco: number } {
    let soma = 0, semPreco = 0
    for (const h of horarios) {
        const preco = precoDoHorario(h, procedimentos)
        if (preco === null) semPreco++
        else soma += preco
    }
    return { soma, semPreco }
}

/** Os horários marcados no mês de `hoje`. O procedimento anotado depois de feito conta no mês em que foi feito, e não no dia em que foi digitado. */
export function marcadosNoMes(hoje: Date): Prisma.AgendamentoWhereInput {
    const ano = hoje.getFullYear(), mes = hoje.getMonth()
    return { OR: [
        { createdAt: { gte: new Date(ano, mes, 1) }, NOT: SO_ANOTADO },
        { ...SO_ANOTADO, data: { gte: new Date(Date.UTC(ano, mes, 1)), lt: new Date(Date.UTC(ano, mes + 1, 1)) } },
    ] }
}

/**
 * Ficam de fora os desmarcados, os recusados, as faltas e o horário antigo de uma remarcação (o novo já conta).
 * `soDaIara` = só o que entrou pela conversa ou pelo link: o que a clínica digitou na agenda não foi a IARA que fez.
 */
export async function faturamentoDosHorarios(clinicaId: number, periodo: Pick<Prisma.AgendamentoWhereInput, 'data' | 'OR'>, soDaIara = false) {
    const [horarios, procedimentos] = await Promise.all([
        prisma.agendamento.findMany({
            where: { clinicaId, ...periodo, status: { notIn: NAO_OCUPA }, origem: soDaIara ? { notIn: ['simulador', 'painel'] } : { not: 'simulador' } },
            select: { valor: true, procedimento: true, profissionalId: true },
        }),
        prisma.procedimento.findMany({ where: { clinicaId }, select: { nome: true, valor: true, ativo: true, profissionalId: true, profissionalIds: true } }),
    ])
    return { horarios: horarios.length, ...somarFaturamento(horarios, procedimentos) }
}
