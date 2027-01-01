import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { linkNaLingua, type Lingua } from './lingua'

// ---------------------------------------------------------------------------
// Link da ficha: um por paciente, assinado, com vencimento e de um uso só.
//
// Antes o link levava ?contatoId=123 e bastava trocar o número para assinar uma
// ficha em nome de outra paciente da mesma clínica.
// ---------------------------------------------------------------------------
export const DIAS_DO_LINK = 30

function assinaturaDoLink(modeloId: string, corpo: string): string {
    const segredo = process.env.NEXTAUTH_SECRET || ''
    if (!segredo) throw new Error('NEXTAUTH_SECRET não configurado: sem ele não dá para assinar o link da anamnese')
    // Só hexadecimal: o WhatsApp corta "-" e "_" do fim dos links.
    return createHmac('sha256', segredo).update(`anamnese-link|${modeloId}|${corpo}`).digest('hex').slice(0, 40)
}

/** Código do link = contato . vencimento . sorteio . assinatura */
export function criarCodigoDoLink(modeloId: string, contatoId: number): string {
    if (!Number.isInteger(contatoId) || contatoId <= 0) throw new Error('Paciente inválido para o link da anamnese')
    const vence = Date.now() + DIAS_DO_LINK * 24 * 60 * 60 * 1000
    const corpo = `${contatoId}.${vence}.${randomBytes(8).toString('hex')}`
    return `${corpo}.${assinaturaDoLink(modeloId, corpo)}`
}

/** Com `lingua`, a ficha abre nela. Sem, vale o idioma da ficha da paciente e depois o da clínica. */
export function criarLinkDaAnamnese(modeloId: string, contatoId: number, lingua?: Lingua | null): string {
    const base = process.env.NEXTAUTH_URL || 'https://app.iara.click'
    return linkNaLingua(`${base}/anamnese/${modeloId}?c=${criarCodigoDoLink(modeloId, contatoId)}`, lingua)
}

/** "Ver como a cliente vê": abre as perguntas sem paciente nenhuma. Não serve para responder, e quem tem o link só vê a ficha em branco. */
export function criarLinkDePrevia(modeloId: string): string {
    const corpo = `previa.${Date.now() + DIAS_DO_LINK * 24 * 60 * 60 * 1000}`
    return `/anamnese/${modeloId}?previa=${corpo}.${assinaturaDoLink(modeloId, corpo)}`
}

export function previaValida(modeloId: string, codigo: unknown): boolean {
    if (typeof codigo !== 'string' || !/^previa\.\d{13}\.[0-9a-f]{40}$/.test(codigo)) return false
    const [previa, vence, assinatura] = codigo.split('.')
    return timingSafeEqual(Buffer.from(assinatura), Buffer.from(assinaturaDoLink(modeloId, `${previa}.${vence}`))) && Number(vence) > Date.now()
}

export type LeituraDoLink =
    | { ok: true; contatoId: number; fichaId: string }
    | { ok: false; motivo: 'invalido' | 'vencido' }

export function lerCodigoDoLink(modeloId: string, codigo: unknown): LeituraDoLink {
    if (typeof codigo !== 'string' || !/^[1-9]\d{0,9}\.\d{13}\.[0-9a-f]{16}\.[0-9a-f]{40}$/.test(codigo)) {
        return { ok: false, motivo: 'invalido' }
    }
    const [contato, vence, sorteio, assinatura] = codigo.split('.')
    const esperada = assinaturaDoLink(modeloId, `${contato}.${vence}.${sorteio}`)
    if (!timingSafeEqual(Buffer.from(assinatura), Buffer.from(esperada))) return { ok: false, motivo: 'invalido' }
    if (Number(vence) < Date.now()) return { ok: false, motivo: 'vencido' }
    return { ok: true, contatoId: Number(contato), fichaId: idDaFicha(modeloId, codigo) }
}

// O número da ficha sai do próprio link. Como ele é único no banco, o mesmo
// link nunca grava duas fichas, nem com dois envios ao mesmo tempo.
// É um UUID versão 8; as fichas antigas são versão 4 (sorteadas pelo banco).
function idDaFicha(modeloId: string, codigo: string): string {
    const h = createHash('sha256').update(`anamnese-ficha|${modeloId}|${codigo}`).digest('hex')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const ehFichaNova = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/.test(id)

// ---------------------------------------------------------------------------
// Selo: o código que muda se qualquer parte da ficha mudar.
// ---------------------------------------------------------------------------
export interface FichaParaSelo {
    id: string
    clinicaId: number
    contatoId: number
    titulo: string
    respostas: unknown
    assinaturaPng: string
    selfiePng?: string | null
    ipOrigem: string
    userAgent: string
    dataAssinatura: Date
}

// O banco guarda as respostas em JSONB, que troca a ordem dos campos. Sem pôr
// em ordem fixa, uma ficha intacta pareceria alterada.
function emOrdem(v: unknown): unknown {
    if (Array.isArray(v)) return ['lista', v.map(emOrdem)]
    if (v && typeof v === 'object') {
        return ['campos', Object.entries(v as Record<string, unknown>)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, x]) => [k, emOrdem(x)])]
    }
    return v
}

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex')

export function selarFicha(f: FichaParaSelo): string {
    // Passa por JSON antes, para selar exatamente o que o banco vai guardar.
    const respostas = emOrdem(JSON.parse(JSON.stringify(f.respostas)))
    return sha256(JSON.stringify([
        'anamnese-v2', f.id, f.clinicaId, f.contatoId, f.titulo, respostas,
        f.assinaturaPng, f.selfiePng || '', f.ipOrigem, f.userAgent, f.dataAssinatura.toISOString(),
    ]))
}

/** Selo das fichas antigas: dependia da ordem das perguntas e não incluía o título. */
function seloAntigo(f: FichaParaSelo, respostas: unknown): string {
    return sha256(JSON.stringify({
        contatoId: f.contatoId,
        respostas,
        assinaturaPng: f.assinaturaPng,
        selfiePng: f.selfiePng || '',
        ipOrigem: f.ipOrigem,
        userAgent: f.userAgent,
        dataAssinatura: f.dataAssinatura.toISOString(),
    }))
}

export type ResultadoDaConferencia = 'original' | 'alterada' | 'sem_conferencia'

/**
 * Recalcula o selo e compara com o que foi gravado na assinatura.
 *
 * Ficha antiga que não bate vira "sem_conferencia", nunca "alterada": o banco
 * perdeu a ordem original das respostas, e a clínica pode ter mudado as
 * perguntas depois. Não dá para acusar alteração sem prova.
 */
export function conferirFicha(
    f: FichaParaSelo & { hashIntegridade: string },
    perguntasDosModelos: unknown[] = [],
): ResultadoDaConferencia {
    if (ehFichaNova(f.id)) return selarFicha(f) === f.hashIntegridade ? 'original' : 'alterada'

    if (!f.respostas || typeof f.respostas !== 'object' || Array.isArray(f.respostas)) return 'sem_conferencia'
    const r = f.respostas as Record<string, unknown>
    const ordens = [Object.keys(r)]
    for (const perguntas of perguntasDosModelos) {
        if (!Array.isArray(perguntas)) continue
        const nomes = perguntas.map(p => p?.label).filter((l): l is string => typeof l === 'string' && l in r)
        if (new Set(nomes).size === ordens[0].length) ordens.push([...new Set(nomes)])
    }
    const bate = ordens.some(nomes => seloAntigo(f, Object.fromEntries(nomes.map(n => [n, r[n]]))) === f.hashIntegridade)
    return bate ? 'original' : 'sem_conferencia'
}
