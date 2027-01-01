import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { respondidas } from '@/lib/agenda/pendencias'

// Os "É a mesma pessoa" dos últimos dias, para a clínica poder desfazer.
export async function GET() {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        return NextResponse.json(await respondidas(clinicaId))
    } catch (err) {
        console.error('[Pendências da agenda, respondidas GET]', err)
        return NextResponse.json({ error: 'Não consegui conferir as pendências da agenda' }, { status: 500 })
    }
}
