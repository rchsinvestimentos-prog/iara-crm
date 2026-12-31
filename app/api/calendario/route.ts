import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { dataExiste, minutosDaHora } from '@/lib/agenda/calculo'
import { NAO_OCUPA } from '@/lib/agenda/horarios'
import { acharProcedimento } from '@/lib/aplicativo'
import { avisarRespostaDaClinica, diaDo, espelharLaFora, trocarDeAgenda } from '@/lib/agenda/depois'
import { anotar, quemE } from '@/lib/agenda/pendencias'
import { impressao, marcar, remarcar, type Recusa } from '@/lib/agenda/reserva'
import { numeroParaGravar } from '@/lib/telefone'
import { ehBasico } from '@/lib/basico'
import { contatoDoHorario } from '@/lib/contatos'

const NAO_ESPELHOU = 'Salvei aqui, mas não consegui atualizar o Google/Apple Agenda. Confira por lá.'
const FICOU_NA_ANTIGA = 'Salvei, mas o compromisso continua no Google/Apple Agenda da profissional anterior. Apague por lá.'
const NAO_AVISOU = 'Salvei, mas não consegui avisar a paciente pelo WhatsApp. Avise você, por favor.'
// No acesso básico (lib/basico.ts) a agenda não fala com o Google, a Apple nem o WhatsApp.
const NAO_FOI_LA = 'Salvei aqui. O Google/Apple Agenda não acompanha neste plano: confira por lá.'
const SEM_AVISO = 'Salvei. A paciente não foi avisada: avise você, por favor.'
const SEM_FICHA = 'Marquei, mas não consegui abrir a ficha dela em Clientes. Cadastre por lá, por favor.'
const BLOQUEADA = 'Salvei. Esta paciente está na sua lista de números bloqueados, então não mandei mensagem para ela.'
const profissionalResumo = { select: { id: true, nome: true, especialidade: true } }
const STATUS = ['pendente', 'confirmado', 'realizado', 'cancelado', 'reagendado', 'noshow']

const MUDOU = 'Este agendamento mudou com a tela aberta. Atualizei a lista: confira antes de responder.'
const TELEFONE = 'Confira o WhatsApp: falta algum número ou o DDD não existe. Fora do Brasil, escolha o país.'
const PERGUNTAS: Partial<Record<Recusa['motivo'], string>> = {
    passado: 'Este horário já passou. Quer gravar assim mesmo?',
    fechado: 'A profissional não atende neste dia. Quer gravar assim mesmo?',
    ausente: 'A profissional está de folga ou de férias neste dia. Quer gravar assim mesmo?',
}

/** Vazio = usa o padrão. Zero, negativo ou texto não vira 30 minutos em silêncio. */
const duracaoErrada = (d: unknown) => d !== undefined && d !== null && d !== '' && !(Number(d) >= 1 && Number(d) <= 1440)

function recusou(r: Recusa) {
    if (r.precisaConfirmar) return NextResponse.json({ error: PERGUNTAS[r.motivo], motivo: r.motivo, precisaConfirmar: true }, { status: 409 })
    if (r.motivo === 'mudou') return NextResponse.json({ error: MUDOU, motivo: r.motivo }, { status: 409 })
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

        const { profissionalId, nomePaciente, telefone, procedimento, data, horario, duracao, valor, observacao, contatoId, confirmado } = await request.json()
        if (!profissionalId || !nomePaciente || !telefone || !procedimento || !data || !horario) {
            return NextResponse.json({ error: 'Preencha profissional, nome, telefone, procedimento, data e horário' }, { status: 400 })
        }
        const numero = numeroParaGravar(telefone)
        if (!numero) return NextResponse.json({ error: TELEFONE }, { status: 400 })
        if (duracaoErrada(duracao)) return NextResponse.json({ error: 'Confira a duração' }, { status: 400 })
        const daqui = await prisma.profissional.findFirst({
            where: { id: profissionalId, clinicaId },
            select: { id: true, googleCalendarToken: true, appleCalendarEmail: true, clinica: { select: { googleCalendarToken: true, appleCalendarEmail: true } } },
        })
        if (!daqui) return NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })

        const basico = ehBasico(session)
        if (contatoId && !(await prisma.contato.findFirst({ where: { id: Number(contatoId), clinicaId }, select: { id: true } }))) {
            return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })
        }

        const r = await marcar({
            porta: 'painel', profissionalId, nomePaciente, telefone: numero, procedimento, data: String(data).slice(0, 10), horario,
            duracao: Number(duracao) || 30, valor: valor || null, observacao: observacao || null, contatoId: contatoId || null,
            origem: 'painel', status: 'pendente', perguntar: confirmado !== true, soDaqui: basico,
        })
        if (!r.ok) return recusou(r)
        // Sem a IARA ninguém cadastra a cliente sozinho: quem marca pela agenda já ganha a ficha em Clientes.
        const ficha = !basico || r.agendamento.contatoId ? 'ok' : await contatoDoHorario(prisma, r.agendamento)
        // Só quem já teve a IARA completa pode ter ligado o Google ou a Apple: sem o aviso, acharia que foi para lá.
        const temOutraAgenda = [daqui, daqui.clinica].some(x => x.googleCalendarToken || x.appleCalendarEmail)
        const fora = r.repetido || basico ? 'ok' : await espelharLaFora(r.agendamento)
        if (fora === 'falhou') await anotar(quemE(r.agendamento), ['naoGravei'])
        const agendamento = await prisma.agendamento.findUniqueOrThrow({ where: { id: r.agendamento.id }, include: { profissional: profissionalResumo } })
        const avisos = [fora === 'falhou' && NAO_ESPELHOU, ficha === 'falhou' && SEM_FICHA, basico && temOutraAgenda && NAO_FOI_LA].filter(Boolean)
        return NextResponse.json({ ...agendamento, ...(avisos.length ? { aviso: avisos.join(' ') } : {}) }, { status: 201 })
    } catch (error) {
        console.error('Erro em POST /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao criar agendamento' }, { status: 500 })
    }
}

// PATCH /api/calendario — a clínica muda, aprova ou desmarca
export async function PATCH(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { id, status, data, horario, observacao, nomePaciente, telefone, procedimento, duracao, profissionalId, resposta, visto, confirmado } = await request.json()
        const basico = ehBasico(session)
        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })
        if (status && !STATUS.includes(status)) return NextResponse.json({ error: 'Situação desconhecida' }, { status: 400 })

        const existente = await prisma.agendamento.findFirst({ where: { id, clinicaId } })
        if (!existente) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })

        // `visto` = o que estava na tela dela. Se a paciente mudou ou desmarcou nesse meio
        // tempo, a clínica olha de novo antes: senão confirma um horário que nunca viu.
        const mudou = () => NextResponse.json({ error: MUDOU }, { status: 409 })
        const agora: Record<string, unknown> = { ...impressao(existente), data: diaDo(existente) }
        if (visto && Object.keys(agora).some(k => visto[k] !== undefined && visto[k] !== agora[k])) return mudou()

        if ((data && !dataExiste(String(data).slice(0, 10))) || (horario && minutosDaHora(horario) === null)) {
            return NextResponse.json({ error: 'Confira a data e o horário' }, { status: 400 })
        }
        if (duracaoErrada(duracao)) return NextResponse.json({ error: 'Confira a duração' }, { status: 400 })
        const outraProf = !!profissionalId && profissionalId !== existente.profissionalId
        if (outraProf && !(await prisma.profissional.findFirst({ where: { id: profissionalId, clinicaId }, select: { id: true } }))) {
            return NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })
        }
        const outroTelefone = !!telefone && telefone !== existente.telefone
        const numero = outroTelefone ? numeroParaGravar(telefone) : null
        if (outroTelefone && !numero) return NextResponse.json({ error: TELEFONE }, { status: 400 })

        const outros: Prisma.AgendamentoUncheckedUpdateInput = { updatedAt: new Date() }
        if (status) outros.status = status
        if (observacao !== undefined) outros.observacao = observacao
        if (nomePaciente) outros.nomePaciente = nomePaciente
        if (numero) outros.telefone = numero
        if (procedimento) outros.procedimento = procedimento
        if (procedimento && procedimento !== existente.procedimento) {
            // O preço guardado era o do outro procedimento.
            const preco = Number((await acharProcedimento(clinicaId, { nome: procedimento }))?.valor)
            outros.valor = preco > 0 ? preco : null
        }

        // Aprovar ou recusar vale só enquanto o pedido espera: a paciente pode ter
        // desmarcado, ou outra pessoa da clínica ter respondido, com a lista aberta.
        if (resposta) {
            if (!['confirmado', 'cancelado'].includes(status)) return NextResponse.json({ error: 'Situação desconhecida' }, { status: 400 })
            const { count } = await prisma.agendamento.updateMany({ where: { id, clinicaId, status: 'pendente', data: existente.data, horario: existente.horario }, data: { status, updatedAt: new Date() } })
            if (!count) return mudou()
        }

        const vivos = ['pendente', 'confirmado']
        const novoStatus = status || existente.status
        const mudouHora = outraProf || (!!data && String(data).slice(0, 10) !== diaDo(existente))
            || (!!horario && minutosDaHora(horario) !== minutosDaHora(existente.horario)) || (!!duracao && Number(duracao) !== existente.duracao)
        // Consulta desmarcada que volta para a agenda também precisa achar o horário vazio.
        const voltou = !resposta && vivos.includes(novoStatus) && !vivos.includes(existente.status)
        let antes = existente
        if (resposta) {
            // Já gravado acima.
        } else if (!NAO_OCUPA.includes(novoStatus) && (mudouHora || voltou)) {
            const r = await remarcar('painel', id, {
                data: data ? String(data).slice(0, 10) : diaDo(existente), horario: horario || existente.horario, duracao: Number(duracao) || undefined,
                profissionalId: outraProf ? profissionalId : undefined, perguntar: confirmado !== true, soDaqui: basico,
            }, outros, existente)
            if (!r.ok) return recusou(r)
            antes = r.antes || existente
        } else {
            // Só chega aqui com horário novo a consulta que já saiu da agenda: quem quer remarcar traz de volta antes.
            if (mudouHora) return NextResponse.json({ error: 'Esta consulta está fora da agenda. Mude a situação dela antes de trocar o horário.' }, { status: 409 })
            const { count } = await prisma.agendamento.updateMany({ where: { id, clinicaId, ...impressao(existente) }, data: outros })
            if (!count) return mudou()
        }

        const salvo = await prisma.agendamento.findUniqueOrThrow({ where: { id } })
        const avisos: string[] = []
        const mudouLaFora = mudouHora || voltou || nomePaciente || numero || procedimento || ['cancelado', 'reagendado'].includes(novoStatus)
        if (mudouLaFora && basico) {
            if (antes.googleEventId) avisos.push(NAO_FOI_LA)
        } else if (mudouLaFora) {
            // Já está gravado: erro no Google/Apple vira aviso, não "não consegui".
            const { fora, sobrou } = await (outraProf ? trocarDeAgenda(antes, salvo) : espelharLaFora(salvo).then(fora => ({ fora, sobrou: false })))
                .catch(err => { console.error(`[Agenda] agendamento ${id} não chegou no Google/Apple:`, err); return { fora: 'falhou' as const, sobrou: false } })
            if (sobrou) { avisos.push(FICOU_NA_ANTIGA); await anotar(quemE(salvo), ['ficouNaAntiga']) }
            if (fora === 'falhou') { avisos.push(NAO_ESPELHOU); await anotar(quemE(salvo), ['naoGravei']) }
        }
        // Pedido que veio do aplicativo: a paciente está esperando a resposta da clínica.
        if (existente.origem === 'link_publico' && existente.status === 'pendente' && ['confirmado', 'cancelado'].includes(novoStatus)) {
            const avisou = basico ? 'nada' : await avisarRespostaDaClinica(novoStatus === 'confirmado', salvo)
            if (basico) avisos.push(SEM_AVISO)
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

        const basico = ehBasico(session)
        const fora = basico ? (existente.googleEventId ? 'falhou' : 'ok') : await espelharLaFora({ ...existente, status: 'cancelado' })
        await prisma.agendamento.delete({ where: { id } })
        return NextResponse.json({ ok: true, ...(fora === 'falhou' ? { aviso: 'Apaguei daqui, mas o compromisso continua no Google/Apple Agenda. Apague por lá.' } : {}) })
    } catch (error) {
        console.error('Erro em DELETE /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao remover agendamento' }, { status: 500 })
    }
}
