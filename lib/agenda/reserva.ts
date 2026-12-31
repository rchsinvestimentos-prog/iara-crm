// ============================================
// AGENDA — marcar e remarcar, com a vaga conferida na hora
// ============================================
// Duas pacientes abrem a página às 14:00 e as duas veem 15:30 livre. Quem
// confirmar primeiro leva; a segunda recebe outros horários. A trava é por
// profissional e vale entre servidores: enquanto uma reserva confere e grava,
// a outra da mesma profissional espera.

import type { Agendamento, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { diaNoFuso, minutosDaHora, motivoParaNaoMarcar, horaDosMinutos, dataExiste, pedeConfirmacao, type Motivo, type Ocupacao } from './calculo'
import { carregarAgenda, livresNoPeriodo, ocupacoesDeFora, ocupacoesInternas, type AgendaDaProfissional, type AgendaDeFora } from './horarios'

/**
 * pagina   — a paciente sozinha: valem todas as regras.
 * conversa — a IARA: valem todas, menos horário de trabalho em branco, que
 *            sempre deixou marcar.
 * painel   — a própria clínica: só não pode em cima de outra consulta.
 */
export type Porta = 'pagina' | 'conversa' | 'painel'

export type Sugestao = { data: string; horarios: string[] }
/** 'mudou' = outra pessoa mexeu nela enquanto esta tela estava aberta. */
export type Recusa = { ok: false; motivo: Motivo | 'profissional' | 'mudou'; sugestoes: Sugestao[]; precisaConfirmar?: true }
export type Aceite = { ok: true; agendamento: Agendamento; repetido: boolean; agendaDeForaFalhou: boolean; /** Na mudança: como estava gravada antes, lida já com a trava. */ antes?: Agendamento }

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
export async function sugerir(a: AgendaDaProfissional, data: string, hora: string, duracao: number, ignorarIds?: string[], soDaqui?: boolean): Promise<Sugestao[]> {
    const hoje = diaNoFuso(Date.now(), a.regras.fuso)
    const de = dataExiste(data) && data > hoje ? data : hoje
    const { dias } = await livresNoPeriodo(a, de, 14, duracao, { ignorarIds, soDaqui })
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
async function comATrava<T>(profissionais: string[], fazer: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return prisma.$transaction(async tx => {
        // Sempre na mesma ordem: duas trocas cruzadas não ficam uma esperando a outra.
        for (const p of [...new Set(profissionais)].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'agenda:' + p}))`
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
    /** Só no painel: data no passado ou dia fechado volta pedindo confirmação. */
    perguntar?: boolean
    /** Acesso básico: nem as sugestões leem o Google ou a Apple. */
    soDaqui?: boolean
}

export async function marcar(n: NovoAgendamento): Promise<Aceite | Recusa> {
    const a = await carregarAgenda(n.profissionalId)
    if (!a) return { ok: false, motivo: 'profissional', sugestoes: [] }
    const min = minutosDaHora(n.horario)
    if (min === null || !dataExiste(n.data)) return { ok: false, motivo: 'invalido', sugestoes: [] }
    const horario = horaDosMinutos(min)
    const duracao = Math.round(n.duracao) > 0 ? Math.round(n.duracao) : 30
    const substitui = n.substitui || []
    const duvida = n.perguntar ? pedeConfirmacao(a.regras, n.data, horario, Date.now()) : null
    if (duvida) return { ok: false, motivo: duvida, sugestoes: [], precisaConfirmar: true }

    // A agenda de fora é lida antes da trava: internet lenta não pode segurar a fila.
    const fora = await deFora(a, n.porta, n.data)

    const feito = await comATrava([n.profissionalId], async tx => {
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
        return { ok: false, motivo: feito.motivo!, sugestoes: await sugerir(a, n.data, horario, duracao, substitui, n.soDaqui) }
    }
    return { ok: true, agendamento: feito.agendamento, repetido: feito.repetido, agendaDeForaFalhou: fora.falhou }
}

interface NovoHorario {
    data: string
    horario: string
    duracao?: number
    /** Outra profissional da mesma clínica. */
    profissionalId?: string
    /** Só no painel: data no passado ou dia fechado volta pedindo confirmação. */
    perguntar?: boolean
    soDaqui?: boolean
}

/** O que a clínica vê no cartão. Mudou qualquer um destes = é outra consulta para quem está com a tela aberta. */
export const impressao = (ag: Agendamento) => ({
    status: ag.status, data: ag.data, horario: ag.horario, duracao: ag.duracao, profissionalId: ag.profissionalId, procedimento: ag.procedimento, observacao: ag.observacao,
})
const igualA = (x: Agendamento, y: Agendamento) => JSON.stringify(impressao(x)) === JSON.stringify(impressao(y))

/** O lembrete que já saiu falava do dia antigo: a consulta volta para a fila dos lembretes. */
async function esquecerLembretes(tx: Prisma.TransactionClient, clinicaId: number, id: string): Promise<void> {
    for (const chave of ['lembretes', 'lembretes_2h', 'lembretesDia']) await tx.$executeRaw`
        UPDATE users SET configuracoes = jsonb_set(configuracoes, ARRAY[${chave}]::text[], (configuracoes -> ${chave}::text) - ${id}::text)
        WHERE id = ${clinicaId} AND jsonb_typeof(configuracoes -> ${chave}::text) = 'array' AND jsonb_exists(configuracoes -> ${chave}::text, ${id}::text)`
}

/**
 * Muda a data, a hora, a duração ou a profissional de uma consulta que já
 * existe, com a mesma conferência. `vista` = como ela estava quando quem está
 * mexendo a leu: se mudou de lá para cá, volta 'mudou' e nada é gravado.
 */
export async function remarcar(
    porta: Porta, id: string, novo: NovoHorario, outros: Prisma.AgendamentoUncheckedUpdateInput = {}, vista?: Agendamento,
): Promise<Aceite | Recusa> {
    const atual = vista || await prisma.agendamento.findUnique({ where: { id } })
    const profissionalId = novo.profissionalId || atual?.profissionalId
    const a = profissionalId && await carregarAgenda(profissionalId)
    if (!atual || !a || a.clinicaId !== atual.clinicaId) return { ok: false, motivo: 'profissional', sugestoes: [] }
    const min = minutosDaHora(novo.horario)
    if (min === null || !dataExiste(novo.data)) return { ok: false, motivo: 'invalido', sugestoes: [] }
    const horario = horaDosMinutos(min)
    const duracao = novo.duracao && novo.duracao > 0 ? Math.round(novo.duracao) : atual.duracao
    const outroDia = novo.data !== atual.data.toISOString().slice(0, 10) || horario !== atual.horario
    const duvida = novo.perguntar && (outroDia || a.profissionalId !== atual.profissionalId) ? pedeConfirmacao(a.regras, novo.data, horario, Date.now()) : null
    if (duvida) return { ok: false, motivo: duvida, sugestoes: [], precisaConfirmar: true }
    const fora = await deFora(a, porta, novo.data)

    const feito = await comATrava([atual.profissionalId, a.profissionalId], async tx => {
        // Desmarcada ou mudada em outro aparelho enquanto esta tela estava aberta: vale o que está gravado.
        // FOR UPDATE: um desmarcar que chegue agora espera esta troca terminar.
        await tx.$queryRaw`SELECT id FROM agendamentos_v2 WHERE id = ${id} FOR UPDATE`
        const linha = await tx.agendamento.findUnique({ where: { id } })
        if (!linha || !igualA(linha, atual)) return { motivo: 'mudou' as const }
        const dentro = await ocupacoesInternas(tx, a, novo.data, novo.data, [id])
        const motivo = conferir(a, porta, [...dentro, ...fora.ocupacoes], novo.data, horario, duracao)
        if (motivo) return { motivo }
        const agendamento = await tx.agendamento.update({
            where: { id },
            data: {
                ...outros, data: new Date(`${novo.data}T00:00:00Z`), horario, duracao, profissionalId: a.profissionalId,
                // O compromisso do Google/Apple está na agenda da outra: quem chamou troca de lugar (trocarDeAgenda).
                ...(a.profissionalId !== linha.profissionalId ? { googleEventId: null } : {}),
            },
        })
        if (outroDia) await esquecerLembretes(tx, atual.clinicaId, id)
        return { agendamento, antes: linha }
    })
    if ('motivo' in feito) return { ok: false, motivo: feito.motivo!, sugestoes: feito.motivo === 'mudou' ? [] : await sugerir(a, novo.data, horario, duracao, [id], novo.soDaqui) }
    return { ok: true, agendamento: feito.agendamento, repetido: false, agendaDeForaFalhou: fora.falhou, antes: feito.antes }
}
