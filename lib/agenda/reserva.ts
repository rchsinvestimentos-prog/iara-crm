// ============================================
// AGENDA — marcar e remarcar, com a vaga conferida na hora
// ============================================
// Duas pacientes abrem a página às 14:00 e as duas veem 15:30 livre. Quem
// confirmar primeiro leva; a segunda recebe outros horários. A trava é por
// profissional e vale entre servidores: enquanto uma reserva confere e grava,
// a outra da mesma profissional espera.

import type { Agendamento, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { diaDeTrabalho, diaNoFuso, minutosDaHora, motivoParaNaoMarcar, horaDosMinutos, instante, dataExiste, pedeConfirmacao, type Duvida, type Motivo, type Ocupacao } from './calculo'
import { carregarAgenda, livresNoPeriodo, ocupacoesDeFora, ocupacoesInternas, type AgendaDaProfissional, type AgendaDeFora, type Marcada } from './horarios'

/**
 * pagina   — a paciente sozinha: valem todas as regras.
 * conversa — a IARA: valem todas, menos horário de trabalho em branco, que
 *            sempre deixou marcar.
 * painel   — a própria clínica: só não pode em cima de outra consulta. Na tela
 *            (`aceitas`), isso também vira pergunta, com o nome de quem já está lá.
 */
export type Porta = 'pagina' | 'conversa' | 'painel'

export type Sugestao = { data: string; horarios: string[] }
/** O que o painel responde antes de gravar. `chave` volta em `aceitas` quando ela diz que é isso mesmo. */
export type Pergunta = { chave: string; motivo: Duvida | 'ocupado'; com?: Marcada }
/** 'mudou' = outra pessoa mexeu nela enquanto esta tela estava aberta. `perguntas` = só falta ela confirmar. */
export type Recusa = { ok: false; motivo: Motivo | 'profissional' | 'mudou'; sugestoes: Sugestao[]; perguntas?: Pergunta[] }
export type Aceite = { ok: true; agendamento: Agendamento; repetido: boolean; agendaDeForaFalhou: boolean; /** Na mudança: como estava gravada antes, lida já com a trava. */ antes?: Agendamento }

function recusado(porta: Porta, motivo: Motivo | null): Motivo | null {
    if (motivo === null || motivo === 'invalido' || motivo === 'ocupado') return motivo
    if (porta === 'painel') return null
    if (porta === 'conversa' && motivo === 'sem_expediente') return null
    return motivo
}

const doDia = (duvidas: Duvida[]): Pergunta[] => duvidas.map(motivo => ({ chave: motivo, motivo }))

/** Com quem este horário bate na agenda da profissional. Encostar (uma termina às 13:00, a outra começa às 13:00) não é bater. */
function quemBate(fuso: string, marcadas: Marcada[], data: string, hora: string, duracao: number): Pergunta[] {
    const ini = instante(data, minutosDaHora(hora)!, fuso), fim = ini + duracao * 60_000
    return marcadas.filter(m => ini < m.fim && fim > m.ini).map(com => ({ chave: `ocupado:${com.id}`, motivo: 'ocupado', com }))
}

/** Outro horário ajuda sempre, menos no que já passou: ali ela está anotando o que já foi. */
const outroHorario = (perguntas?: Pergunta[]) => !perguntas || !perguntas.some(p => p.motivo === 'passado')

/** O que ela ainda não respondeu. Alguém entrou no horário enquanto ela lia a pergunta: pergunta de novo, com o nome novo. */
const falta = (perguntas: Pergunta[], aceitas: string[]) => perguntas.some(p => !aceitas.includes(p.chave)) ? perguntas : null

function conferir(a: AgendaDaProfissional, porta: Porta, ocupacoes: Ocupacao[], data: string, hora: string, duracao: number): Motivo | null {
    const agora = Date.now()
    if (porta === 'painel') {
        // A clínica pode marcar fora do expediente e sem intervalo. Só não em cima de outra consulta.
        const livre = { ...a.regras, intervalo: 0, antecedencia: 0, ausencias: [], diasFechados: [], feriados: undefined, semana: null, atendeSabado: true, sabado: null, atendeDomingo: true, domingo: null }
        return recusado(porta, motivoParaNaoMarcar({ regras: livre, ocupacoes, data, hora, duracao, agora: 0 }))
    }
    return recusado(porta, motivoParaNaoMarcar({ regras: a.regras, ocupacoes, data, hora, duracao, agora }))
}

/** No painel o compromisso pessoal do Google não impede: a clínica está vendo a própria agenda. */
async function deFora(a: AgendaDaProfissional, porta: Porta, data: string): Promise<AgendaDeFora> {
    return porta === 'painel' ? { ocupacoes: [], falhou: false } : ocupacoesDeFora(a, data, data)
}

/**
 * O primeiro horário livre daquele dia, para a janela de marcar já abrir nele. `hora` null = não há, e `porque` diz:
 * a clínica não atende no dia, não cabe mais ninguém, o dia já passou, ou o horário de atendimento ainda não foi escrito. Como em toda marcação do painel, não olha o Google nem a Apple, nem a antecedência.
 */
export async function primeiroLivre(clinicaId: number, profissionalId: string, data: string, duracao: number): Promise<{ hora: string | null; porque?: 'fechado' | 'cheio' | 'passou' | 'semExpediente' }> {
    const a = await carregarAgenda(profissionalId)
    if (!a || a.clinicaId !== clinicaId || !dataExiste(data)) return { hora: null, porque: 'semExpediente' }
    const regras = { ...a.regras, antecedencia: 0 }, dia = diaDeTrabalho(regras, data)
    if (data < diaNoFuso(Date.now(), regras.fuso)) return { hora: null, porque: 'passou' }
    if (!dia.aberto) return { hora: null, porque: dia.motivo === 'sem_expediente' ? 'semExpediente' : 'fechado' }
    const { dias } = await livresNoPeriodo({ ...a, regras }, data, 1, duracao, { soDaqui: true })
    const hora = dias[0].horarios[0]
    return hora ? { hora } : { hora: null, porque: 'cheio' }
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
    /** Só na tela da clínica: o que for estranho (passado, folga, fora do horário, em cima de outra) volta como pergunta, menos o que já está aqui. */
    aceitas?: string[]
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
    const duvidas = n.aceitas ? doDia(pedeConfirmacao(a.regras, n.data, horario, duracao, Date.now())) : []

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
        const perguntas = n.aceitas && falta([...duvidas, ...quemBate(a.regras.fuso, dentro, n.data, horario, duracao)], n.aceitas)
        if (perguntas) return { motivo: perguntas[0].motivo, perguntas }
        const motivo = n.aceitas ? null : conferir(a, n.porta, [...dentro, ...fora.ocupacoes], n.data, horario, duracao)
        if (motivo) return { motivo, perguntas: undefined }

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
        return { ok: false, motivo: feito.motivo!, perguntas: feito.perguntas, sugestoes: outroHorario(feito.perguntas) ? await sugerir(a, n.data, horario, duracao, substitui, n.soDaqui) : [] }
    }
    return { ok: true, agendamento: feito.agendamento, repetido: feito.repetido, agendaDeForaFalhou: fora.falhou }
}

interface NovoHorario {
    data: string
    horario: string
    duracao?: number
    /** Outra profissional da mesma clínica. */
    profissionalId?: string
    /** Como em NovoAgendamento. */
    aceitas?: string[]
    soDaqui?: boolean
}

/** O que a clínica vê no cartão. Mudou qualquer um destes = é outra consulta para quem está com a tela aberta. */
export const impressao = (ag: Agendamento) => ({
    status: ag.status, data: ag.data, horario: ag.horario, duracao: ag.duracao, profissionalId: ag.profissionalId, procedimento: ag.procedimento, observacao: ag.observacao,
})
const igualA = (x: Agendamento, y: Agendamento) => JSON.stringify(impressao(x)) === JSON.stringify(impressao(y))

/** O lembrete que já saiu falava do dia antigo: a consulta volta para a fila dos lembretes, qualquer que seja o número (`id@número`, lib/listas-de-envio.ts). */
async function esquecerLembretes(tx: Prisma.TransactionClient, clinicaId: number, id: string): Promise<void> {
    for (const chave of ['lembretes', 'lembretes_2h', 'lembretesDia']) await tx.$executeRaw`
        UPDATE users SET configuracoes = jsonb_set(configuracoes, ARRAY[${chave}]::text[], (
            SELECT COALESCE(jsonb_agg(x ORDER BY n), '[]'::jsonb) FROM jsonb_array_elements_text(configuracoes -> ${chave}::text) WITH ORDINALITY AS t(x, n)
            WHERE split_part(x, '@', 1) <> ${id}::text))
        WHERE id = ${clinicaId} AND jsonb_typeof(configuracoes -> ${chave}::text) = 'array' AND strpos((configuracoes -> ${chave}::text)::text, ${id}::text) > 0`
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
    // Só a duração mudou: o dia já era aquele; o que pode ter mudado é até que horas vai.
    const mesmoLugar = !outroDia && a.profissionalId === atual.profissionalId
    const duvidas = novo.aceitas ? doDia(pedeConfirmacao(a.regras, novo.data, horario, duracao, Date.now())
        .filter(d => !mesmoLugar || (duracao > atual.duracao && (d === 'fora_expediente' || d === 'almoco')))) : []
    const fora = await deFora(a, porta, novo.data)

    const feito = await comATrava([atual.profissionalId, a.profissionalId], async tx => {
        // Desmarcada ou mudada em outro aparelho enquanto esta tela estava aberta: vale o que está gravado.
        // FOR UPDATE: um desmarcar que chegue agora espera esta troca terminar.
        await tx.$queryRaw`SELECT id FROM agendamentos_v2 WHERE id = ${id} FOR UPDATE`
        const linha = await tx.agendamento.findUnique({ where: { id } })
        if (!linha || !igualA(linha, atual)) return { motivo: 'mudou' as const, perguntas: undefined }
        const dentro = await ocupacoesInternas(tx, a, novo.data, novo.data, [id])
        const perguntas = novo.aceitas && falta([...duvidas, ...quemBate(a.regras.fuso, dentro, novo.data, horario, duracao)], novo.aceitas)
        if (perguntas) return { motivo: perguntas[0].motivo, perguntas }
        const motivo = novo.aceitas ? null : conferir(a, porta, [...dentro, ...fora.ocupacoes], novo.data, horario, duracao)
        if (motivo) return { motivo, perguntas: undefined }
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
    if ('motivo' in feito) return { ok: false, motivo: feito.motivo!, perguntas: feito.perguntas, sugestoes: feito.motivo === 'mudou' || !outroHorario(feito.perguntas) ? [] : await sugerir(a, novo.data, horario, duracao, [id], novo.soDaqui) }
    return { ok: true, agendamento: feito.agendamento, repetido: false, agendaDeForaFalhou: fora.falhou, antes: feito.antes }
}

/**
 * Muda a situação de uma consulta sem mexer no horário dela. Ao confirmar, olha
 * antes, com a trava, se ela está em cima de outra da mesma profissional.
 */
export async function gravarSituacao(
    vista: Agendamento, outros: Prisma.AgendamentoUncheckedUpdateInput, aceitas: string[] | null,
): Promise<{ ok: true } | Recusa> {
    const data = vista.data.toISOString().slice(0, 10)
    return comATrava([vista.profissionalId], async tx => {
        await tx.$queryRaw`SELECT id FROM agendamentos_v2 WHERE id = ${vista.id} FOR UPDATE`
        const linha = await tx.agendamento.findUnique({ where: { id: vista.id } })
        if (!linha || !igualA(linha, vista)) return { ok: false, motivo: 'mudou', sugestoes: [] }
        if (aceitas && minutosDaHora(vista.horario) !== null) {
            const fuso = 'UTC' // as duas pontas no mesmo relógio: para saber se batem, tanto faz qual
            const dentro = await ocupacoesInternas(tx, { profissionalId: vista.profissionalId, regras: { fuso } }, data, data, [vista.id])
            const perguntas = falta(quemBate(fuso, dentro, data, vista.horario, vista.duracao || 30), aceitas)
            if (perguntas) return { ok: false, motivo: 'ocupado', perguntas, sugestoes: [] }
        }
        await tx.agendamento.update({ where: { id: vista.id }, data: outros })
        return { ok: true }
    })
}
