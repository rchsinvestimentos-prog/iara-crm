import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { feriadosSemResposta, mudarFeriado, proximosFeriados, regrasDeFeriado, type ClinicaDosFeriados } from '@/lib/feriados'
import { abreNoDia, dataExiste, diaNoFuso, fusoValido, somarDias } from '@/lib/agenda/calculo'
import { juntarConfiguracoes } from '@/lib/juntar-configuracoes'

const CAMPOS = {
    timezone: true, pais: true, endereco: true, whatsappClinica: true, configuracoes: true, atendeFeriado: true, horarioFeriado: true, almocoFeriado: true,
    atendeSabado: true, atendeDomingo: true,
} as const
const hojeDela = (c: { timezone: string | null }) => diaNoFuso(Date.now(), fusoValido(c.timezone))
const resposta = (c: ClinicaDosFeriados & { timezone: string | null; atendeSabado: boolean | null; atendeDomingo: boolean | null }) => {
    const p = proximosFeriados(c, hojeDela(c))
    // Domingo que ela já não abre: o feriado não muda nada.
    // O WhatsApp está lá e não diz de que país é: a tela pergunta, e nada fecha sozinho.
    return { ...p, perguntarPais: !p.pais && /\d/.test(c.whatsappClinica || ''), hoje: hojeDela(c), dias: p.dias.map(d => ({ ...d, semanaFechada: !abreNoDia(c, new Date(`${d.data}T00:00:00Z`).getUTCDay()) })) }
}

const naAgenda = { status: { in: ['pendente', 'confirmado'] }, origem: { not: 'simulador' } }
/** As perguntas das próximas semanas, com quantos já estão marcados em cada dia (null = não deu para contar). */
async function comPerguntas(clinicaId: number, r: ReturnType<typeof resposta>) {
    const dias = feriadosSemResposta(r.dias, r.hoje)
    const contas = dias.length === 0 ? [] : await prisma.agendamento.groupBy({ by: ['data'], where: { clinicaId, data: { in: dias.map(d => new Date(`${d.data}T00:00:00Z`)) }, ...naAgenda }, _count: { _all: true } })
        .catch(err => { console.error('[Feriados] não contei os marcados', err); return null })
    return { ...r, perguntas: dias.map(d => ({ data: d.data, nome: d.nome, marcados: contas && (contas.find(c => c.data.toISOString().slice(0, 10) === d.data)?._count._all ?? 0) })) }
}

// GET /api/calendario/feriados — os próximos feriados e o que acontece em cada um
export async function GET() {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        return NextResponse.json(await comPerguntas(clinicaId, resposta(await prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: CAMPOS }))))
    } catch (err) {
        console.error('[Feriados GET]', err)
        return NextResponse.json({ error: 'Não consegui carregar os feriados agora.' }, { status: 500 })
    }
}

// PUT /api/calendario/feriados { data, abre, nome? } — "neste eu trabalho", ou fechar um dia
export async function PUT(request: Request) {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        const b = await request.json().catch(() => null)
        const data = String(b?.data ?? ''), nome = typeof b?.nome === 'string' ? b.nome.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
        if (!dataExiste(data) || typeof b?.abre !== 'boolean') return NextResponse.json({ error: 'Escolha o dia.' }, { status: 400 })

        const r = await prisma.$transaction(async tx => {
            // Dois toques seguidos: o segundo espera, e não grava por cima do primeiro.
            await tx.$queryRaw`SELECT id FROM users WHERE id = ${clinicaId} FOR UPDATE`
            const c = await tx.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: CAMPOS }), hoje = hojeDela(c)
            if (data < hoje || data > somarDias(hoje, 730)) return null
            const feriados = mudarFeriado(regrasDeFeriado(c), hoje, { data, abre: b.abre, nome })
            await juntarConfiguracoes(clinicaId, { feriados }, undefined, undefined, tx)
            return resposta({ ...c, configuracoes: { ...(c.configuracoes as object | null), feriados } })
        })
        if (!r) return NextResponse.json({ error: 'Escolha um dia de hoje para a frente.' }, { status: 400 })
        // Quem já está marcado continua: ela precisa saber para avisar.
        const marcados = b.abre ? 0 : await prisma.agendamento.count({ where: { clinicaId, data: new Date(`${data}T00:00:00Z`), ...naAgenda } })
            .catch(err => { console.error('[Feriados PUT] fechei o dia, mas não contei os marcados', err); return -1 })
        return NextResponse.json({ ...await comPerguntas(clinicaId, r), marcados })
    } catch (err) {
        console.error('[Feriados PUT]', err)
        return NextResponse.json({ error: 'Não consegui guardar agora. Tente de novo.' }, { status: 500 })
    }
}
