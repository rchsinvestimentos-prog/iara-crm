import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { importarContatos } from '@/lib/contatos'

// POST /api/contatos/importar — Importar lista de contatos (CSV ou texto colado)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const body = await request.json()
        const { contatos } = body as { contatos: { nome: string; telefone: string }[] }

        if (!Array.isArray(contatos) || contatos.length === 0) {
            return NextResponse.json({ error: 'Lista de contatos vazia' }, { status: 400 })
        }

        return NextResponse.json({ ok: true, ...await importarContatos(prisma, clinicaId, contatos) })
    } catch (err) {
        console.error('Erro POST /api/contatos/importar:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
