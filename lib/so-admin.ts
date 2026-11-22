/**
 * Tranca das rotas que mexem no banco ou vazam a estrutura dele: só o admin
 * (quem entrou pelo login de admin, userType 'admin'). O papel/role da clínica
 * NÃO vale — até 10/11/2026 a própria clínica conseguia gravar role='admin'.
 *
 * O middleware já barra /api/admin e /api/debug, mas estas ficam fora desses
 * prefixos e respondiam a qualquer clínica logada (e /api/setup-db à internet
 * inteira, por estar na lista de rotas públicas). Agora cada uma confere aqui.
 *
 * Uso, como PRIMEIRA linha do método:
 *   const barrado = await soAdmin(); if (barrado) return barrado
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function soAdmin(): Promise<NextResponse | null> {
    const session = await getServerSession(authOptions)
    const userType = (session?.user as { userType?: string } | undefined)?.userType
    // 404, igual ao /api/admin e /api/debug do middleware: não confirma que a rota existe.
    if (userType !== 'admin') return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return null
}
