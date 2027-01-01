import { semProtegidas } from '@/lib/chaves-protegidas'
import { juntarConfiguracoes } from '@/lib/juntar-configuracoes'
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * GET /api/configuracoes
 * Retorna o campo configuracoes da clínica autenticada.
 * O front usa isso para carregar aniversarioConfig, features, etc.
 */
export async function GET() {
    const session = await getServerSession(authOptions)
    const clinicaId = await getClinicaId(session)

    if (!clinicaId) {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }

    const clinica = await prisma.clinica.findUnique({
        where: { id: clinicaId },
        select: { configuracoes: true },
    })

    const config = (clinica?.configuracoes as any) || {}
    return NextResponse.json(config)
}

/**
 * PATCH /api/configuracoes
 * Faz merge parcial no campo configuracoes da clínica.
 * Body: { aniversarioConfig: {...}, outraCampo: ... }
 */
export async function PATCH(request: NextRequest) {
    const session = await getServerSession(authOptions)
    const clinicaId = await getClinicaId(session)

    if (!clinicaId) {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }

    const body = await request.json().catch(() => null)

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return NextResponse.json({ error: 'corpo inválido' }, { status: 400 })
    }
    // Merge raso — cada chave do body sobreescreve a chave correspondente, MENOS as protegidas (pacotes pagos e o
    // "só o painel"): para essas vale o banco (lib/chaves-protegidas.ts). Antes a clínica ligava a voz clonada por aqui.
    // Contatos (clientes sumidas) e Satisfação gravam dentro da MESMA gaveta "configuracoes", cada uma só com as suas
    // chaves: a gaveta também é mesclada, senão salvar uma tela apagava o que a outra tinha gravado.
    // O banco junta: o que não veio no body nem é lido, e o envio que gravou no meio não se perde.
    const novas = semProtegidas(body as Record<string, unknown>)
    delete novas.feriados // só PUT /api/calendario/feriados muda
    const recusadas = Object.keys(body).filter((k) => !(k in novas))
    if (recusadas.length) console.warn('[api/configuracoes] PATCH não grava as chaves protegidas', clinicaId, recusadas.join(','))

    const { configuracoes: gaveta, ...resto } = novas
    const juntaGaveta = !!gaveta && typeof gaveta === 'object' && !Array.isArray(gaveta)
    const gravou = await juntarConfiguracoes(clinicaId, juntaGaveta ? resto : novas, juntaGaveta ? gaveta as Record<string, unknown> : undefined)
    if (!gravou) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

    return NextResponse.json({ ok: true })
}
