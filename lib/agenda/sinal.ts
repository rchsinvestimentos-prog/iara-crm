// O sinal de cada horário, para a Agenda e para "Precisa de você".
import { prisma } from '@/lib/prisma'
import { acharNaLista, dinheiro, valorDoSinal } from '@/lib/aplicativo'
import { localeDoIdioma } from '@/lib/engine/idioma'
import { precoDoHorario } from '@/lib/faturamento'
import { tipoDoValor } from '@/lib/preco-procedimento'
import { diaNoFuso, fusoValido } from './calculo'
import type { Conta } from './conta'
import { confirmadosSemSinal } from './pendencias'

export const DO_SINAL = { cobrarParaAgendar: true, valorSinalPadrao: true, moeda: true, idioma: true } as const

const SEM_CONTA: Conta = { valor: null, entrou: null, falta: null }

/**
 * O cartão do horário diz se o sinal entrou: 'pago', 'pendente' ou nada. Confirmado só fica 'pendente' se a clínica disse que
 * confirmou sem receber: antes o painel não guardava o sinal, e cobrar quem já pagou é pior do que não dizer.
 */
export async function comSinal<T extends { id: string; status: string; pixPago: boolean | null; procedimento: string; valor?: unknown; profissionalId?: string }>(clinicaId: number, ags: T[]) {
    // O horário já está gravado (ou lido): sem saber do sinal, a resposta vai sem o selo, e não como erro.
    const ler = async () => Promise.all([prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: DO_SINAL }), prisma.procedimento.findMany({ where: { clinicaId } }),
        confirmadosSemSinal(clinicaId, ags.filter(ag => ag.status === 'confirmado' && !ag.pixPago).map(ag => ag.id))
            .catch(err => { console.error(`[Calendário] clínica ${clinicaId}: não li quem confirmou sem sinal:`, err); return new Set<string>() })])
    const lido = await ler().catch(err => { console.error(`[Calendário] clínica ${clinicaId}: não li o sinal dos horários:`, err); return null })
    if (!lido) return ags.map(ag => ({ ...ag, sinal: null, sinalValor: '', semLer: true, conta: ag.valor != null ? { ...SEM_CONTA, valor: Number(ag.valor) } : SEM_CONTA }))
    const [c, procs, semReceber] = lido
    return ags.map(ag => {
        const proc = acharNaLista(procs, ag.procedimento), valor = valorDoSinal(proc, c), vivo = ['pendente', 'confirmado'].includes(ag.status)
        const sinal = ag.pixPago && (valor || vivo) ? 'pago' : valor && (ag.status === 'pendente' || (ag.status === 'confirmado' && semReceber.has(ag.id))) ? 'pendente' : null
        const preco = precoDoHorario({ valor: ag.valor, procedimento: ag.procedimento, profissionalId: ag.profissionalId ?? '' }, procs), entrou = ag.pixPago ? valor || null : 0
        // "A partir de 300" grava 300 no horário. Se ela escreveu outro valor à mão, aí o preço já é certo.
        const minimo = !!preco && !!proc && tipoDoValor({ valor: Number(proc.valor), valorMin: Number(proc.valorMin), valorMax: Number(proc.valorMax) }) !== 'fixo' && [proc.valor, proc.valorMin].some(v => Number(v) === preco)
        const conta: Conta = { minimo, valor: preco, entrou, falta: preco === null || entrou === null ? null : Math.max(0, preco - entrou) }
        return { ...ag, sinal, sinalValor: sinal && valor ? dinheiro(valor, c.moeda, localeDoIdioma(c.idioma)) : '', semLer: false, conta }
    })
}

/** Só o que dá para somar: o resto vem contado em `semPreco` e `sinalSemValor`, para a tela dizer. */
export type AReceber = { horarios: number; entrou: number; falta: number; semPreco: number; sinalSemValor: number; minimo: number; moeda: string }

/**
 * O sinal que já entrou e o que falta receber dos horários marcados de hoje em diante. Desmarcado, falta e o que já foi
 * atendido não entram. Lança se não der para ler: zero aqui pareceria uma conta feita.
 */
export async function aReceber(clinicaId: number, profissionalId?: string | null): Promise<AReceber> {
    const c = await prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: { timezone: true, moeda: true } })
    const ags = await comSinal(clinicaId, await prisma.agendamento.findMany({
        where: { clinicaId, status: { in: ['pendente', 'confirmado'] }, origem: { not: 'simulador' }, data: { gte: new Date(diaNoFuso(Date.now(), fusoValido(c.timezone))) }, ...(profissionalId ? { profissionalId } : {}) },
        select: { id: true, status: true, pixPago: true, procedimento: true, valor: true, profissionalId: true },
    }))
    if (ags.some(ag => ag.semLer)) throw new Error('não li o sinal dos horários')
    const soma = (qual: 'entrou' | 'falta') => Math.round(ags.reduce((s, ag) => s + (ag.conta[qual] ?? 0), 0) * 100) / 100
    return { horarios: ags.length, entrou: soma('entrou'), falta: soma('falta'), moeda: c.moeda || 'BRL', minimo: ags.filter(ag => ag.conta.minimo).length, semPreco: ags.filter(ag => ag.conta.valor === null).length, sinalSemValor: ags.filter(ag => ag.conta.valor !== null && ag.conta.entrou === null).length }
}
