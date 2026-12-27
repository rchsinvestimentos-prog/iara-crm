import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { abertas, resolver } from '@/lib/agenda/pendencias'

// O que falhou depois de uma marcação e a clínica precisa resolver à mão.
export async function GET() {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        return NextResponse.json(await abertas(clinicaId))
    } catch (err) {
        console.error('[Pendências da agenda GET]', err)
        return NextResponse.json({ error: 'Não consegui conferir as pendências da agenda' }, { status: 500 })
    }
}

export async function POST(request: Request) {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        const id = Number((await request.json().catch(() => null))?.id)
        if (!Number.isInteger(id) || !(await resolver(clinicaId, id))) return NextResponse.json({ error: 'Pendência não encontrada' }, { status: 404 })
        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('[Pendências da agenda POST]', err)
        return NextResponse.json({ error: 'Não consegui guardar agora. Tente de novo.' }, { status: 500 })
    }
}
