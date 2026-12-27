// ============================================
// AGENDA — marcar e remarcar, com a vaga conferida na hora
// ============================================
// Duas pacientes abrem a página às 14:00 e as duas veem 15:30 livre. Quem
// confirmar primeiro leva; a segunda recebe outros horários. A trava é por
// profissional e vale entre servidores: enquanto uma reserva confere e grava,
// a outra da mesma profissional espera.

import type { Agendamento, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { diaNoFuso, minutosDaHora, motivoParaNaoMarcar, horaDosMinutos, dataExiste, type Motivo, type Ocupacao } from './calculo'
import { carregarAgenda, livresNoPeriodo, ocupacoesDeFora, ocupacoesInternas, type AgendaDaProfissional, type AgendaDeFora } from './horarios'

/**
 * pagina   — a paciente sozinha: valem todas as regras.
 * conversa — a IARA: valem todas, menos horário de trabalho em branco, que
 *            sempre deixou marcar.
 * painel   — a própria clínica: só não pode em cima de outra consulta.
 */
export type Porta = 'pagina' | 'conversa' | 'painel'

export type Sugestao = { data: string; horarios: string[] }
export type Recusa = { ok: false; motivo: Motivo | 'profissional'; sugestoes: Sugestao[] }
export type Aceite = { ok: true; agendamento: Agendamento; repetido: boolean; agendaDeForaFalhou: boolean }

function recusado(porta: Porta, motivo: Motivo | null): Motivo | null {
    if (motivo === null || motivo === 'invalido' || motivo === 'ocupado') return motivo
    if (porta === 'painel') return null
    if (porta === 'conversa' && motivo === 'sem_expediente') return null
    return motivo
}

function conferir(a: AgendaDaProfissional, porta: Porta, ocupacoes: Ocupacao[], data: string, hora: string, duracao: number): Motivo | null {
    const agora = Date.now()
    if (porta === 'painel') {
        // A clínica pode marcar fora do expediente e sem intervalo. Só não em cima de outra consulta.
        const livre = { ...a.regras, intervalo: 0, antecedencia: 0, ausencias: [], semana: null, atendeSabado: true, sabado: null, atendeDomingo: true, domingo: null }
        return recusado(porta, motivoParaNaoMarcar({ regras: livre, ocupacoes, data, hora, duracao, agora: 0 }))
    }
    return recusado(porta, motivoParaNaoMarcar({ regras: a.regras, ocupacoes, data, hora, duracao, agora }))
}

/** No painel o compromisso pessoal do Google não impede: a clínica está vendo a própria agenda. */
async function deFora(a: AgendaDaProfissional, porta: Porta, data: string): Promise<AgendaDeFora> {
    return porta === 'painel' ? { ocupacoes: [], falhou: false } : ocupacoesDeFora(a, data, data)
}

/** Até 3 horários perto do que ela pediu: no mesmo dia primeiro, depois nos seguintes. */
export async function sugerir(a: AgendaDaProfissional, data: string, hora: string, duracao: number, ignorarIds?: string[]): Promise<Sugestao[]> {
    const hoje = diaNoFuso(Date.now(), a.regras.fuso)
    const de = dataExiste(data) && data > hoje ? data : hoje
    const { dias } = await livresNoPeriodo(a, de, 14, duracao, { ignorarIds })
    const alvo = minutosDaHora(hora) ?? 9 * 60
    let faltam = 3
    const saida: Sugestao[] = []
    for (const d of dias) {
        if (!faltam) break
        const perto = [...d.horarios]
            .sort((x, y) => Math.abs(minutosDaHora(x)! - alvo) - Math.abs(minutosDaHora(y)! - alvo))
            .slice(0, faltam).sort()
        if (!perto.length) continue
        saida.push({ data: d.data, horarios: perto })
        faltam -= perto.length
    }
    return saida
}

/** Quem marca nesta profissional espera a vez. Solta sozinha no fim da transação. */
async function comATrava<T>(profissionalId: string, fazer: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'agenda:' + profissionalId}))`
        return fazer(tx)
    }, { maxWait: 10_000, timeout: 15_000 })
}

interface NovoAgendamento {
    porta: Porta
    profissionalId: string
    data: string    // AAAA-MM-DD
    horario: string // HH:MM, no relógio da clínica
    duracao: number
    nomePaciente: string
    telefone: string
    procedimento: string
    origem: string
    status: 'pendente' | 'confirmado'
    valor?: number | null
    contatoId?: number | null
    observacao?: string | null
    pixPago?: boolean
    /** Consultas dela que esta substitui: não contam como ocupadas e saem da agenda junto. */
    substitui?: string[]
}

export async function marcar(n: NovoAgendamento): Promise<Aceite | Recusa> {
    const a = await carregarAgenda(n.profissionalId)
    if (!a) return { ok: false, motivo: 'profissional', sugestoes: [] }
    const min = minutosDaHora(n.horario)
    if (min === null || !dataExiste(n.data)) return { ok: false, motivo: 'invalido', sugestoes: [] }
    const horario = horaDosMinutos(min)
    const duracao = Math.round(n.duracao) > 0 ? Math.round(n.duracao) : 30
    const substitui = n.substitui || []

    // A agenda de fora é lida antes da trava: internet lenta não pode segurar a fila.
    const fora = await deFora(a, n.porta, n.data)

    const feito = await comATrava(n.profissionalId, async tx => {
        const dia = new Date(`${n.data}T00:00:00Z`)
        // Dois toques no botão: devolve a mesma consulta, não marca duas.
        const igual = await tx.agendamento.findFirst({
            where: {
                profissionalId: n.profissionalId, telefone: n.telefone, horario, procedimento: n.procedimento,
                data: { gte: dia, lt: new Date(dia.getTime() + 86_400_000) },
                status: { in: ['pendente', 'confirmado'] }, origem: n.origem, id: { notIn: substitui },
            },
        })
        if (igual) return { agendamento: igual, repetido: true }

        const dentro = await ocupacoesInternas(tx, a, n.data, n.data, substitui)
        const motivo = conferir(a, n.porta, [...dentro, ...fora.ocupacoes], n.data, horario, duracao)
        if (motivo) return { motivo }

        const agendamento = await tx.agendamento.create({
            data: {
                clinicaId: a.clinicaId, profissionalId: n.profissionalId, nomePaciente: n.nomePaciente, telefone: n.telefone,
                procedimento: n.procedimento, data: dia, horario, duracao, valor: n.valor ?? null, origem: n.origem,
                status: n.status, contatoId: n.contatoId ?? null, observacao: n.observacao ?? null, pixPago: n.pixPago ?? false,
            },
        })
        if (substitui.length) {
            await tx.agendamento.updateMany({
                where: { id: { in: substitui }, clinicaId: a.clinicaId, status: { in: ['pendente', 'confirmado'] } },
                data: { status: 'reagendado', updatedAt: new Date() },
            })
        }
        return { agendamento, repetido: false }
    })

    if ('motivo' in feito) {
        return { ok: false, motivo: feito.motivo!, sugestoes: await sugerir(a, n.data, horario, duracao, substitui) }
    }
    return { ok: true, agendamento: feito.agendamento, repetido: feito.repetido, agendaDeForaFalhou: fora.falhou }
}

/** Muda a data, a hora ou a duração de uma consulta que já existe, com a mesma conferência. */
export async function remarcar(
    porta: Porta, id: string, novo: { data: string; horario: string; duracao?: number }, outros: Prisma.AgendamentoUncheckedUpdateInput = {},
): Promise<Aceite | Recusa> {
    const atual = await prisma.agendamento.findUnique({ where: { id } })
    const a = atual && await carregarAgenda(atual.profissionalId)
    if (!atual || !a) return { ok: false, motivo: 'profissional', sugestoes: [] }
    const min = minutosDaHora(novo.horario)
    if (min === null || !dataExiste(novo.data)) return { ok: false, motivo: 'invalido', sugestoes: [] }
    const horario = horaDosMinutos(min)
    const duracao = novo.duracao && novo.duracao > 0 ? Math.round(novo.duracao) : atual.duracao
    const fora = await deFora(a, porta, novo.data)

    const feito = await comATrava(atual.profissionalId, async tx => {
        // Desmarcada em outro aparelho enquanto esta tela estava aberta: não volta à vida.
        // FOR UPDATE: um desmarcar que chegue agora espera esta troca terminar.
        const [linha] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM agendamentos_v2 WHERE id = ${id} FOR UPDATE`
        if (linha?.status !== atual.status) return { motivo: 'invalido' as const }
        const dentro = await ocupacoesInternas(tx, a, novo.data, novo.data, [id])
        const motivo = conferir(a, porta, [...dentro, ...fora.ocupacoes], novo.data, horario, duracao)
        if (motivo) return { motivo }
        const agendamento = await tx.agendamento.update({
            where: { id },
            data: { ...outros, data: new Date(`${novo.data}T00:00:00Z`), horario, duracao },
        })
        return { agendamento }
    })
    if ('motivo' in feito) return { ok: false, motivo: feito.motivo!, sugestoes: await sugerir(a, novo.data, horario, duracao, [id]) }
    return { ok: true, agendamento: feito.agendamento, repetido: false, agendaDeForaFalhou: fora.falhou }
}
