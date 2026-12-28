import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { criarLinkDaAnamnese } from '@/lib/anamnese-prova'
import { linguaEscolhida } from '@/lib/lingua'

// POST /api/anamnese/link { modeloId, contatoId, idioma? } → link da ficha só daquela paciente
export async function POST(request: NextRequest) {
    try {
        const clinicaId = Number(await getClinicaId(await getServerSession(authOptions)))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const { modeloId, contatoId, idioma } = await request.json()
        if (typeof modeloId !== 'string' || !Number.isInteger(contatoId)) {
            return NextResponse.json({ error: 'Escolha a ficha e a paciente.' }, { status: 400 })
        }

        const [modelo, contato] = await Promise.all([
            prisma.modeloAnamnese.findFirst({ where: { id: modeloId, clinicaId, ativo: true }, select: { id: true } }),
            prisma.contato.findFirst({ where: { id: contatoId, clinicaId }, select: { id: true } }),
        ])
        if (!modelo) return NextResponse.json({ error: 'Esta ficha não existe ou está desativada.' }, { status: 404 })
        if (!contato) return NextResponse.json({ error: 'Paciente não encontrada.' }, { status: 404 })

        return NextResponse.json({ link: criarLinkDaAnamnese(modelo.id, contato.id, linguaEscolhida(idioma)) })
    } catch (err) {
        console.error('[POST /api/anamnese/link] Erro:', err)
        return NextResponse.json({ error: 'Não consegui criar o link agora. Tente de novo.' }, { status: 500 })
    }
}
