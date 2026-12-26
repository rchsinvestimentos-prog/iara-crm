import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { conferirFicha } from '@/lib/anamnese-prova'

// GET /api/anamnese/fichas/[id]/conferir
// Refaz a conta do código da ficha e diz se ela continua como foi assinada.
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    try {
        const clinicaId = Number(await getClinicaId(await getServerSession(authOptions)))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const { id } = await context.params
        const ficha = await prisma.fichaPreenchida.findFirst({ where: { id, clinicaId } })
        if (!ficha) return NextResponse.json({ error: 'Ficha não encontrada' }, { status: 404 })

        const modelos = await prisma.modeloAnamnese.findMany({ where: { clinicaId }, select: { perguntas: true } })
        return NextResponse.json({ resultado: conferirFicha(ficha, modelos.map(m => m.perguntas)) })
    } catch (err) {
        console.error('[GET /api/anamnese/fichas/[id]/conferir] Erro:', err)
        return NextResponse.json({ error: 'Não consegui conferir agora' }, { status: 500 })
    }
}
