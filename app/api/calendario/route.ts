import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { avisarRespostaDaClinica, diaDo, espelharLaFora } from '@/lib/agenda/depois'
import { anotar, quemE } from '@/lib/agenda/pendencias'
import { marcar, remarcar, type Recusa } from '@/lib/agenda/reserva'

const NAO_ESPELHOU = 'Salvei aqui, mas não consegui atualizar o Google/Apple Agenda. Confira por lá.'
const NAO_AVISOU = 'Salvei, mas não consegui avisar a paciente pelo WhatsApp. Avise você, por favor.'
const BLOQUEADA = 'Salvei. Esta paciente está na sua lista de números bloqueados, então não mandei mensagem para ela.'
const profissionalResumo = { select: { id: true, nome: true, especialidade: true } }
const STATUS = ['pendente', 'confirmado', 'realizado', 'cancelado', 'reagendado', 'noshow']

function recusou(r: Recusa) {
    const error = r.motivo === 'ocupado' ? 'Já existe outra consulta neste horário'
        : r.motivo === 'profissional' ? 'Profissional não encontrada ou desligada' : 'Confira a data e o horário'
    return NextResponse.json({ error, motivo: r.motivo, sugestoes: r.sugestoes }, { status: 409 })
}

// GET /api/calendario — Lista agendamentos com filtros
export async function GET(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { searchParams } = new URL(request.url)
        const profissionalId = searchParams.get('profissionalId')
        const status = searchParams.get('status')
        const dataInicio = searchParams.get('dataInicio')
        const dataFim = searchParams.get('dataFim')
        const data = searchParams.get('data') // dia específico

        // Monta filtros dinâmicos
        const where: Record<string, unknown> = { clinicaId }

        if (profissionalId) where.profissionalId = profissionalId
        if (status) where.status = status

        if (data) {
            // Dia específico
            const dia = new Date(data)
            const proximoDia = new Date(dia)
            proximoDia.setDate(proximoDia.getDate() + 1)
            where.data = { gte: dia, lt: proximoDia }
        } else if (dataInicio || dataFim) {
            const filtroData: Record<string, Date> = {}
            if (dataInicio) filtroData.gte = new Date(dataInicio)
            if (dataFim) filtroData.lte = new Date(dataFim)
            where.data = filtroData
        }

        const agendamentos = await prisma.agendamento.findMany({
            where,
            include: {
                profissional: {
                    select: { id: true, nome: true, especialidade: true, fotoUrl: true }
                }
            },
            orderBy: [{ data: 'asc' }, { horario: 'asc' }]
        })

        return NextResponse.json(agendamentos)
    } catch (error) {
        console.error('Erro em GET /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao buscar agendamentos' }, { status: 500 })
    }
}

// POST /api/calendario — a clínica marca pelo painel
export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { profissionalId, nomePaciente, telefone, procedimento, data, horario, duracao, valor, observacao, contatoId } = await request.json()
        if (!profissionalId || !nomePaciente || !telefone || !procedimento || !data || !horario) {
            return NextResponse.json({ error: 'Preencha profissional, nome, telefone, procedimento, data e horário' }, { status: 400 })
        }
        const daqui = await prisma.profissional.findFirst({ where: { id: profissionalId, clinicaId }, select: { id: true } })
        if (!daqui) return NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })

        if (contatoId && !(await prisma.contato.findFirst({ where: { id: Number(contatoId), clinicaId }, select: { id: true } }))) {
            return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })
        }

        const r = await marcar({
            porta: 'painel', profissionalId, nomePaciente, telefone, procedimento, data: String(data).slice(0, 10), horario,
            duracao: Number(duracao) || 30, valor: valor || null, observacao: observacao || null, contatoId: contatoId || null,
            origem: 'painel', status: 'pendente',
        })
        if (!r.ok) return recusou(r)
        const fora = r.repetido ? 'ok' : await espelharLaFora(r.agendamento)
        if (fora === 'falhou') await anotar(quemE(r.agendamento), ['naoGravei'])
        const agendamento = await prisma.agendamento.findUniqueOrThrow({ where: { id: r.agendamento.id }, include: { profissional: profissionalResumo } })
        return NextResponse.json({ ...agendamento, ...(fora === 'falhou' ? { aviso: NAO_ESPELHOU } : {}) }, { status: 201 })
    } catch (error) {
        console.error('Erro em POST /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao criar agendamento' }, { status: 500 })
    }
}

const MUDOU = 'Este agendamento mudou com a tela aberta. Atualizei a lista: confira antes de responder.'

// PATCH /api/calendario — a clínica muda, aprova ou desmarca
export async function PATCH(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { id, status, data, horario, observacao, nomePaciente, telefone, procedimento, duracao, resposta, visto } = await request.json()
        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })
        if (status && !STATUS.includes(status)) return NextResponse.json({ error: 'Situação desconhecida' }, { status: 400 })

        const existente = await prisma.agendamento.findFirst({ where: { id, clinicaId } })
        if (!existente) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })

        // `visto` = o que estava na tela dela. Se a paciente mudou ou desmarcou nesse meio
        // tempo, a clínica olha de novo antes: senão confirma um horário que nunca viu.
        const mudou = () => NextResponse.json({ error: MUDOU }, { status: 409 })
        if (visto && (visto.status !== existente.status || visto.data !== diaDo(existente) || visto.horario !== existente.horario)) return mudou()

        const outros: Prisma.AgendamentoUncheckedUpdateInput = { updatedAt: new Date() }
        if (status) outros.status = status
        if (observacao !== undefined) outros.observacao = observacao
        if (nomePaciente) outros.nomePaciente = nomePaciente
        if (telefone) outros.telefone = telefone
        if (procedimento) outros.procedimento = procedimento

        // Aprovar ou recusar vale só enquanto o pedido espera: a paciente pode ter
        // desmarcado, ou outra pessoa da clínica ter respondido, com a lista aberta.
        if (resposta) {
            if (!['confirmado', 'cancelado'].includes(status)) return NextResponse.json({ error: 'Situação desconhecida' }, { status: 400 })
            const { count } = await prisma.agendamento.updateMany({ where: { id, clinicaId, status: 'pendente', data: existente.data, horario: existente.horario }, data: { status, updatedAt: new Date() } })
            if (!count) return mudou()
        }

        const vivos = ['pendente', 'confirmado']
        const novoStatus = status || existente.status
        const mudouHora = !!(data || horario || duracao)
        // Consulta desmarcada que volta para a agenda também precisa achar o horário vazio.
        const voltou = !resposta && vivos.includes(novoStatus) && !vivos.includes(existente.status)
        if (resposta) {
            // Já gravado acima.
        } else if (vivos.includes(novoStatus) && (mudouHora || voltou)) {
            const r = await remarcar('painel', id, {
                data: data ? String(data).slice(0, 10) : diaDo(existente), horario: horario || existente.horario, duracao: Number(duracao) || undefined,
            }, outros)
            if (!r.ok) return recusou(r)
        } else {
            if (data) outros.data = new Date(`${String(data).slice(0, 10)}T00:00:00Z`)
            if (horario) outros.horario = horario
            if (duracao) outros.duracao = Number(duracao)
            const { count } = await prisma.agendamento.updateMany({ where: { id, status: existente.status, data: existente.data, horario: existente.horario }, data: outros })
            if (!count) return mudou()
        }

        const salvo = await prisma.agendamento.findUniqueOrThrow({ where: { id } })
        const avisos: string[] = []
        if (mudouHora || voltou || nomePaciente || procedimento || ['cancelado', 'reagendado'].includes(novoStatus)) {
            // Já está gravado: erro no Google/Apple vira aviso, não "não consegui".
            const fora = await espelharLaFora(salvo).catch(err => { console.error(`[Agenda] agendamento ${id} não chegou no Google/Apple:`, err); return 'falhou' as const })
            if (fora === 'falhou') { avisos.push(NAO_ESPELHOU); await anotar(quemE(salvo), ['naoGravei']) }
        }
        // Pedido que veio do aplicativo: a paciente está esperando a resposta da clínica.
        if (existente.origem === 'link_publico' && existente.status === 'pendente' && ['confirmado', 'cancelado'].includes(novoStatus)) {
            const avisou = await avisarRespostaDaClinica(novoStatus === 'confirmado', salvo)
            if (avisou === 'bloqueada') avisos.push(BLOQUEADA)
            if (avisou === 'falhou') { avisos.push(NAO_AVISOU); await anotar(quemE(salvo), ['naoAvisei']) }
        }

        const atualizado = await prisma.agendamento.findUniqueOrThrow({ where: { id }, include: { profissional: profissionalResumo } })
        return NextResponse.json({ ...atualizado, ...(avisos.length ? { aviso: avisos.join(' ') } : {}) })
    } catch (error) {
        console.error('Erro em PATCH /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao atualizar agendamento' }, { status: 500 })
    }
}

// DELETE /api/calendario — apagar da agenda (e do Google/Apple)
export async function DELETE(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        const id = new URL(request.url).searchParams.get('id')
        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })
        const existente = await prisma.agendamento.findFirst({ where: { id, clinicaId } })
        if (!existente) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })

        const fora = await espelharLaFora({ ...existente, status: 'cancelado' })
        await prisma.agendamento.delete({ where: { id } })
        return NextResponse.json({ ok: true, ...(fora === 'falhou' ? { aviso: 'Apaguei daqui, mas o compromisso continua no Google/Apple Agenda. Apague por lá.' } : {}) })
    } catch (error) {
        console.error('Erro em DELETE /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao remover agendamento' }, { status: 500 })
    }
}
