import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { lerDiasFechados } from '@/lib/agenda/calculo'

// GET /api/agendar?slug=dra-maria — Dados públicos do profissional
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const slug = searchParams.get('slug')
    const profissionalId = searchParams.get('profissionalId')
    const data = searchParams.get('data') // YYYY-MM-DD

    if (!slug && !profissionalId) {
      return NextResponse.json({ error: 'slug ou profissionalId obrigatório' }, { status: 400 })
    }

    // Busca profissional pelo slug ou ID
    const profissional = await prisma.profissional.findFirst({
      where: slug
        ? { linkAgendamento: slug, ativo: true }
        : { id: profissionalId!, ativo: true },
      select: {
        id: true,
        nome: true,
        bio: true,
        especialidade: true,
        fotoUrl: true,
        whatsapp: true,
        chavePix: true,
        linkPagamento: true,
        horarioSemana: true,
        almocoSemana: true,
        atendeSabado: true,
        horarioSabado: true,
        almocoSabado: true,
        atendeDomingo: true,
        horarioDomingo: true,
        almocoDomingo: true,
        intervaloAtendimento: true,
        clinicaId: true,
        clinica: {
          select: {
            nomeClinica: true,
            nome: true,
            avatarFotos: true,
            horarioSemana: true,
            almocoSemana: true,
            atendeSabado: true,
            horarioSabado: true,
            almocoSabado: true,
            atendeDomingo: true,
            horarioDomingo: true,
            almocoDomingo: true,
            intervaloAtendimento: true,
            configuracoes: true,
          }
        },
        procedimentos: {
          where: { ativo: true },
          select: {
            id: true,
            nome: true,
            valor: true,
            desconto: true,
            duracao: true,
            descricao: true,
          },
          orderBy: { nome: 'asc' }
        }
      }
    })

    if (!profissional) {
      return NextResponse.json({ error: 'Profissional não encontrado' }, { status: 404 })
    }

    // Se pediu uma data específica, retorna slots ocupados
    let slotsOcupados: string[] = []
    if (data) {
      const dia = new Date(data)
      const proximoDia = new Date(dia)
      proximoDia.setDate(proximoDia.getDate() + 1)

      const agendamentos = await prisma.agendamento.findMany({
        where: {
          profissionalId: profissional.id,
          data: { gte: dia, lt: proximoDia },
          status: { notIn: ['cancelado', 'reagendado'] }
        },
        select: { horario: true, duracao: true }
      })

      slotsOcupados = agendamentos.map(a => a.horario)
    }

    // Herda horários da clínica se profissional não tem
    const clinica = profissional.clinica
    const horarios = {
      horarioSemana: profissional.horarioSemana || clinica.horarioSemana || '08:00 às 18:00',
      almocoSemana: profissional.almocoSemana || clinica.almocoSemana || '12:00 às 13:00',
      atendeSabado: profissional.atendeSabado ?? clinica.atendeSabado ?? false,
      horarioSabado: profissional.horarioSabado || clinica.horarioSabado || '08:00 às 12:00',
      almocoSabado: profissional.almocoSabado || clinica.almocoSabado || '',
      atendeDomingo: profissional.atendeDomingo ?? clinica.atendeDomingo ?? false,
      horarioDomingo: profissional.horarioDomingo || clinica.horarioDomingo || '',
      almocoDomingo: profissional.almocoDomingo || clinica.almocoDomingo || '',
      diasFechados: lerDiasFechados(clinica.configuracoes),
      intervalo: profissional.intervaloAtendimento || clinica.intervaloAtendimento || 15,
    }

    return NextResponse.json({
      profissional: {
        id: profissional.id,
        nome: profissional.nome,
        bio: profissional.bio,
        especialidade: profissional.especialidade,
        fotoUrl: profissional.fotoUrl,
        chavePix: profissional.chavePix,
        linkPagamento: profissional.linkPagamento,
      },
      clinica: {
        nome: clinica.nomeClinica || clinica.nome,
        logo: Array.isArray(clinica.avatarFotos) && (clinica.avatarFotos as string[]).length > 0
          ? (clinica.avatarFotos as string[])[0]
          : null,
      },
      procedimentos: profissional.procedimentos,
      horarios,
      slotsOcupados,
    })
  } catch (error) {
    console.error('Erro em GET /api/agendar:', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

// POST /api/agendar — mesmo caminho do aplicativo da paciente
export { POST } from '../agendamento-publico/reservar/route'
