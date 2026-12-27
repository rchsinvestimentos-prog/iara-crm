// ============================================
// APLICATIVO — quem pode mexer pelo painel
// ============================================

import { getServerSession } from 'next-auth'
import { NextResponse } from 'next/server'
import { authOptions, getClinicaId, isProfissional } from '@/lib/auth'

/** A dona da clínica. A profissional da equipe não muda o que a clínica mostra. */
export async function donaDaClinica(): Promise<{ clinicaId: number } | { erro: NextResponse }> {
    const session = await getServerSession(authOptions)
    const clinicaId = await getClinicaId(session)
    if (!clinicaId) return { erro: NextResponse.json({ error: 'Não autorizado' }, { status: 401 }) }
    if (isProfissional(session)) return { erro: NextResponse.json({ error: 'Só a dona da clínica muda o aplicativo' }, { status: 403 }) }
    return { clinicaId }
}

/** "Clínica Aurora" → "clinica-aurora" */
export const comoLink = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
