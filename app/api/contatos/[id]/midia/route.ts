import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(
    req: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const params = await context.params
        const session = await getServerSession(authOptions)
        // A paciente tem que ser da clínica logada: antes qualquer clínica lia e
        // gravava fotos de pacientes de outras só trocando o número no endereço.
        const clinicaId = await getClinicaId(session)
        if (!session?.user || !clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        
        const contatoId = parseInt(params.id)
        if (isNaN(contatoId)) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

        const contato = await prisma.contato.findFirst({
            where: { id: contatoId, clinicaId: Number(clinicaId) }
        })

        if (!contato) return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })
        
        const midias = await prisma.midiaContato.findMany({
            where: { contatoId: contatoId },
            orderBy: { createdAt: 'desc' }
        })

        return NextResponse.json({ midias })
    } catch (error) {
        console.error('Erro ao buscar mídias:', error)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

export async function POST(
    req: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const params = await context.params
        const session = await getServerSession(authOptions)
        // A paciente tem que ser da clínica logada: antes qualquer clínica lia e
        // gravava fotos de pacientes de outras só trocando o número no endereço.
        const clinicaId = await getClinicaId(session)
        if (!session?.user || !clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        
        const contatoId = parseInt(params.id)
        if (isNaN(contatoId)) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

        const contato = await prisma.contato.findFirst({
            where: { id: contatoId, clinicaId: Number(clinicaId) }
        })

        if (!contato || !contato.clinicaId) return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })

        const body = await req.json()
        const { url, tipo, titulo, anotacoes } = body

        if (!url) return NextResponse.json({ error: 'URL/Base64 da mídia é obrigatória' }, { status: 400 })

        const novaMidia = await prisma.midiaContato.create({
            data: {
                contatoId,
                clinicaId: contato.clinicaId,
                url,
                tipo: tipo || 'imagem',
                titulo: titulo || null,
                anotacoes: anotacoes || null
            }
        })

        return NextResponse.json({ midia: novaMidia }, { status: 201 })
    } catch (error) {
        console.error('Erro ao salvar mídia:', error)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
