import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { editarContato } from '@/lib/contatos'
import { contatoQueChega, ehBasico, respostaBasica, TELEFONE_RUIM } from '@/lib/basico'
import { numeroParaGravar } from '@/lib/telefone'

// PATCH /api/contatos/[id] — Editar contato
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    try {
        const params = await context.params
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const corpo = await request.json()
        const basico = ehBasico(session)
        const dados: Record<string, any> = basico ? contatoQueChega(corpo ?? {}) : corpo
        if (basico && dados.telefone !== undefined && !(dados.telefone = numeroParaGravar(dados.telefone))) return NextResponse.json({ error: TELEFONE_RUIM }, { status: 400 })
        const r = await editarContato(prisma, clinicaId, parseInt(params.id), dados)
        return NextResponse.json(basico ? respostaBasica(r.corpo) : r.corpo, { status: r.status })
    } catch (err) {
        console.error('Erro PATCH /api/contatos/[id]:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// DELETE /api/contatos/[id] — Deletar contato
export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    try {
        const params = await context.params
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const result = await prisma.contato.deleteMany({
            where: { id: parseInt(params.id), clinicaId },
        })

        if (result.count === 0) {
            return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })
        }

        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('Erro DELETE /api/contatos/[id]:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
