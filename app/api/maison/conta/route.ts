import { NextResponse } from 'next/server'
import { contaDaMaison } from '@/lib/conta-maison'
import { lerPedidoDeConta, segredoDaMaison } from '@/lib/sso-maison'

// POST /api/maison/conta { pedido } — de servidor para servidor: a Maison pede o número da conta só de agenda da
// assinante (lib/conta-maison.ts). O pedido vem assinado (lib/sso-maison.ts), vale 1 minuto e serve uma vez.
export const dynamic = 'force-dynamic'
const TAMANHO_MAXIMO = 4000
const responder = (corpo: object, status = 200) => NextResponse.json(corpo, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
    if (!segredoDaMaison()) {
        console.error('[Conta da Maison] fechada: MAISON_IARA_SSO_SECRET ausente ou curto')
        return responder({ ok: false, erro: 'fechada' }, 503)
    }
    if (Number(request.headers.get('content-length')) > TAMANHO_MAXIMO) {
        console.warn('[Conta da Maison] pedido recusado: grande demais')
        return responder({ ok: false, erro: 'ficha' }, 401)
    }
    let pedido: unknown = null
    try {
        const texto = await request.text()
        if (texto.length <= TAMANHO_MAXIMO) pedido = (JSON.parse(texto) as { pedido?: unknown } | null)?.pedido
    } catch { /* corpo ilegível: segue sem pedido e é recusado logo abaixo, com registro */ }
    const lido = lerPedidoDeConta(pedido)
    if (!lido.ok) {
        // `defeito`: assinatura que não confere costuma ser segredo diferente nos dois servidores.
        console[lido.defeito ? 'error' : 'warn']('[Conta da Maison] pedido recusado:', lido.motivo)
        return responder({ ok: false, erro: 'ficha' }, 401)
    }
    try {
        const { clinica, nova } = await contaDaMaison(lido.clienteId, lido.nome)
        if (nova) console.log(`[Conta da Maison] conta só de agenda criada: clínica ${clinica}, assinante ${lido.clienteId}`)
        return responder({ ok: true, clinica, nova })
    } catch (e) {
        console.error('[Conta da Maison] não consegui achar nem criar a conta da assinante', lido.clienteId, e)
        return responder({ ok: false, erro: 'banco' }, 503)
    }
}
