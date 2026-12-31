import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { criarContato } from '@/lib/contatos'
import { contatoBasico, contatoQueChega, ehBasico, respostaBasica, TELEFONE_RUIM } from '@/lib/basico'
import { numeroParaGravar } from '@/lib/telefone'

// GET /api/contatos — Lista contatos com filtros
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const { searchParams } = new URL(request.url)
        const etapa = searchParams.get('etapa')
        const busca = searchParams.get('busca')

        const where: Record<string, unknown> = { clinicaId }
        if (etapa) where.etapa = etapa
        if (busca) {
            where.OR = [
                { nome: { contains: busca, mode: 'insensitive' } },
                { telefone: { contains: busca } },
                { cpf: { contains: busca } },
                { email: { contains: busca, mode: 'insensitive' } },
            ]
        }

        const contatos = await prisma.contato.findMany({
            where: where as any,
            orderBy: { updatedAt: 'desc' },
            take: 500,
        })

        return NextResponse.json({ contatos: ehBasico(session) ? contatos.map(contatoBasico) : contatos })
    } catch (err) {
        console.error('Erro GET /api/contatos:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// POST /api/contatos — Criar contato manual (telefone que já tem ficha: 409 com a ficha)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const corpo = await request.json()
        const basico = ehBasico(session)
        const dados: Record<string, any> = basico ? contatoQueChega(corpo ?? {}) : corpo
        if (basico && dados.telefone !== undefined && !(dados.telefone = numeroParaGravar(dados.telefone))) return NextResponse.json({ error: TELEFONE_RUIM }, { status: 400 })
        const r = await criarContato(prisma, clinicaId, dados)
        return NextResponse.json(basico ? respostaBasica(r.corpo) : r.corpo, { status: r.status })
    } catch (err) {
        console.error('Erro POST /api/contatos:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
