import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { valorDoSinal } from '@/lib/aplicativo'
import { formasDoSinal } from '@/lib/formas-pagamento'

// GET /api/calendario/sinal — { falta: nomes dos procedimentos que pedem sinal sem a clínica ter dito como pagar }
export async function GET() {
    try {
        const session = await getServerSession(authOptions), clinicaId = session && await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const c = await prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: { cobrarParaAgendar: true, valorSinalPadrao: true, linkPagamentoSinal: true, formasPagamento: true, pais: true, configuracoes: true } })
        if (formasDoSinal(c).length) return NextResponse.json({ falta: [] })
        const procs = await prisma.procedimento.findMany({ where: { clinicaId, OR: [{ ativo: true }, { ativo: null }] }, select: { nome: true, exigeSinal: true, valorSinal: true } })
        return NextResponse.json({ falta: procs.filter(p => valorDoSinal(p, c)).map(p => p.nome) })
    } catch (err) {
        console.error('[Sinal] não consegui conferir as formas de pagamento:', err)
        return NextResponse.json({ error: 'Não consegui conferir agora' }, { status: 500 })
    }
}
