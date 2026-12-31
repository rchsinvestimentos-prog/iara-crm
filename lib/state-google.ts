// ============================================================================
// Volta do login do Google (Agenda e Contatos).
//
// O "state" vai para o Google e volta. Antes era só o número da clínica em
// base64: dava para trocar o número e ligar uma conta Google à clínica de
// outra pessoa. Agora vai assinado, vale 30 minutos, serve só para o pedido em
// que nasceu (Agenda não vale em Contatos) e a volta ainda confere quem está
// logada (ver os dois callbacks). Mesma ideia do Instagram, em lib/meta.ts.
// ============================================================================
import { createHmac, randomBytes, timingSafeEqual } from 'crypto'

const VALIDADE_MS = 30 * 60 * 1000
type Para = 'agenda' | 'contatos'
/** `origem`: o endereço da IARA de onde a pessoa saiu, quando não é o principal (ver lib/enderecos.ts). */
export type DadosDoState = { clinicaId: number; profissionalId?: string; origem?: string }

function assinatura(para: Para, corpo: string): Buffer {
    const segredo = process.env.NEXTAUTH_SECRET || ''
    if (!segredo) throw new Error('NEXTAUTH_SECRET não configurado: sem ele não dá para assinar a volta do Google')
    return createHmac('sha256', segredo).update(`google-${para}.${corpo}`).digest()
}

export function assinarStateGoogle(para: Para, dados: DadosDoState): string {
    const corpo = Buffer.from(JSON.stringify({ ...dados, exp: Date.now() + VALIDADE_MS, n: randomBytes(8).toString('hex') })).toString('base64url')
    return `${corpo}.${assinatura(para, corpo).toString('base64url')}`
}

/** Os dados do state, ou null se a assinatura não bate, venceu ou é de outro pedido. */
export function lerStateGoogle(para: Para, state: string | null): DadosDoState | null {
    const [corpo, veio] = (state || '').split('.')
    if (!corpo || !veio) return null
    const a = Buffer.from(veio, 'base64url'), b = assinatura(para, corpo)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    try {
        const d = JSON.parse(Buffer.from(corpo, 'base64url').toString())
        const clinicaId = Number(d.clinicaId)
        if (typeof d.exp !== 'number' || d.exp < Date.now() || !Number.isInteger(clinicaId) || clinicaId <= 0) return null
        return {
            clinicaId,
            profissionalId: typeof d.profissionalId === 'string' ? d.profissionalId : undefined,
            origem: typeof d.origem === 'string' ? d.origem : undefined,
        }
    } catch {
        return null
    }
}
