// A entrada pelos painéis da Maison (30/12/2026): a IARA é uma só, com duas portas. Quem assina só a IARA entra por
// app.iara.click com e-mail e senha, como sempre. No painel da cliente, o menu IARA abre esta mesma IARA num quadro, já
// logada na clínica que a EQUIPE ligou à conta dela (o número da clínica vem na ficha; nunca o e-mail decide sozinho:
// e-mail a pessoa pode digitar, o vínculo só a equipe faz).
//
// Como: o servidor do painel assina uma ficha curta (número da clínica, cliente, número único, 1 minuto de vida) com um
// segredo que só os dois servidores conhecem (MAISON_IARA_SSO_SECRET). A ficha vai no fragmento do endereço
// (/entrar-maison#maisonToken=...&destino=...); a página entrega ao next-auth, que confere aqui.
//
// Formato: base64url(JSON) + "." + base64url(HMAC-SHA256(corpo, chave)), com
//   chave = HMAC-SHA256(segredo, "maison-ficha-v1")
// JSON: iss "maison", aud "iara", clinica (inteiro), cid, email, nome, jti (16+ letras), iat, exp (até 60 s depois) e,
// opcionais: cores {escuro, medio, destaque, fundo} (as quatro, só #RRGGBB); quem "cliente" | "admin"; noMenu, a lista de telas
// que o menu de quem abre já tem (só a tela usa: lerNoMenu, em lib/dentro-script.ts); acesso "basico" | "completo" (ausente =
// completo; ver lib/basico.ts); tela, uma das de TELAS_DO_PAINEL, para abrir direto nela.
//
// O pedido de conta (POST /api/maison/conta) é o mesmo envelope com OUTRA chave derivada ("maison-conta-v1") e outro aud
// ("iara-conta"): um não serve no lugar do outro. JSON: iss "maison", aud, cid (o número da assinante na Maison), nome (do
// estúdio), jti, iat, exp. Ver lib/conta-maison.ts.
//
// Regras que não afrouxam: sem segredo (ou curto) nada passa; ficha vencida, do futuro, com vida longa, com cor torta ou
// já usada é recusada; a assinatura é conferida em tempo constante.
import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { lerCores, type CoresDaClinica } from '@/lib/cores-dentro'
import { SO_AGENDA, type Acesso } from '@/lib/basico'
import { ehTelaNoMenu, type TelaNoMenu } from '@/lib/dentro-script'

export const EMISSOR_DA_FICHA = 'maison'
export const DESTINO_DA_FICHA = 'iara'
export const DESTINO_DA_CONTA = 'iara-conta'
/** A ficha vale no máximo 1 minuto desde que foi assinada. */
export const VIDA_MAXIMA_S = 60
/** Relógios dos dois servidores podem diferir um pouco. */
const FOLGA_DO_RELOGIO_S = 30
const SEGREDO_MINIMO = 32

export type QuemEntra = 'cliente' | 'admin'
export type FichaDaMaison = {
    clinicaId: number; clienteId: string; email: string; nome: string | null; jti: string; iat: number; exp: number
    cores: CoresDaClinica | null; quem: QuemEntra; acesso: Acesso; tela: TelaNoMenu | null
}
/** Por que a entrada pelo painel não abriu. O código chega à tela (app/entrar-maison); o detalhe fica no registro. */
export class RecusaDaMaison extends Error {
    constructor(codigo: 'maison-ficha' | 'maison-parada' | 'maison-sem-conta') { super(codigo) }
}

export type LeituraDaFicha = { ok: true; ficha: FichaDaMaison } | Recusado

export function segredoDaMaison(valor: string | undefined = process.env.MAISON_IARA_SSO_SECRET): string | null {
    const s = (valor ?? '').trim()
    return s.length >= SEGREDO_MINIMO ? s : null
}

type Uso = 'maison-ficha-v1' | 'maison-conta-v1'
const assinar = (corpo: string, segredo: string, uso: Uso) =>
    createHmac('sha256', createHmac('sha256', segredo).update(uso).digest()).update(corpo).digest('base64url')

/** Igual em tempo constante, mesmo com tamanhos diferentes (compara os resumos). */
function iguaisSemVazar(a: string, b: string): boolean {
    const ha = createHash('sha256').update(a).digest()
    const hb = createHash('sha256').update(b).digest()
    return timingSafeEqual(ha, hb)
}

// Números únicos já usados, com a hora em que vencem. No globalThis para sobreviver ao recarregar do código no
// desenvolvimento. Só nesta instância do servidor: com uma réplica (o caso de hoje) fecha o reuso; com várias, o reuso
// fica limitado ao 1 minuto de vida da ficha.
const lugar = globalThis as unknown as { __fichasDaMaisonUsadas?: Map<string, number> }
const usadas = (lugar.__fichasDaMaisonUsadas ??= new Map<string, number>())
function marcarUsada(jti: string, venceEm: number, agoraS: number): boolean {
    for (const [k, v] of usadas) if (v < agoraS) usadas.delete(k)
    if (usadas.has(jti)) return false
    usadas.set(jti, venceEm)
    return true
}

type Opcoes = { agoraMs?: number; segredo?: string | null; /** false só para teste: não marca o número como usado */ consumir?: boolean }
type Recusado = { ok: false; motivo: string; /** o erro é nosso (segredo), não da pessoa */ defeito?: true }

/** A parte igual nos dois envelopes: segredo, assinatura, de quem para quem e horário. */
function abrirEnvelope(token: string | null | undefined, uso: Uso, aud: string, opcoes: Opcoes): { ok: true; dados: Record<string, unknown>; jti: string; iat: number; exp: number; consumir: () => boolean } | Recusado {
    const segredo = opcoes.segredo === undefined ? segredoDaMaison() : opcoes.segredo
    if (!segredo) return { ok: false, motivo: 'MAISON_IARA_SSO_SECRET ausente ou curto: a entrada pela Maison está fechada', defeito: true }
    const t = (token ?? '').trim()
    const partes = t.split('.')
    if (partes.length !== 2 || !partes[0] || !partes[1] || t.length > 2000) return { ok: false, motivo: 'ficha torta' }
    const [corpo, assinatura] = partes
    if (!iguaisSemVazar(assinar(corpo, segredo, uso), assinatura)) return { ok: false, motivo: 'assinatura não confere', defeito: true }
    let dados: unknown
    try {
        dados = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'))
    } catch {
        return { ok: false, motivo: 'corpo da ficha ilegível' }
    }
    if (!dados || typeof dados !== 'object') return { ok: false, motivo: 'corpo da ficha ilegível' }
    const agoraS = Math.floor((opcoes.agoraMs ?? Date.now()) / 1000)
    const d = dados as Record<string, unknown>
    const { iss, jti, iat, exp } = d
    if (iss !== EMISSOR_DA_FICHA || d.aud !== aud) return { ok: false, motivo: 'ficha não é da Maison para a IARA' }
    if (typeof jti !== 'string' || jti.length < 16) return { ok: false, motivo: 'ficha sem número único' }
    if (typeof iat !== 'number' || typeof exp !== 'number' || !Number.isFinite(iat) || !Number.isFinite(exp)) return { ok: false, motivo: 'ficha sem horário' }
    if (exp - iat > VIDA_MAXIMA_S || exp <= iat) return { ok: false, motivo: 'ficha com vida longa demais' }
    if (iat > agoraS + FOLGA_DO_RELOGIO_S) return { ok: false, motivo: 'ficha do futuro' }
    if (exp < agoraS) return { ok: false, motivo: 'ficha vencida' }
    // Só depois de conferir o resto: ficha torta não gasta o número.
    const consumir = () => opcoes.consumir === false || marcarUsada(`${uso}:${jti}`, exp + FOLGA_DO_RELOGIO_S, agoraS)
    return { ok: true, dados: d, jti, iat, exp, consumir }
}

/** Lê e confere a ficha de entrada. */
export function lerFichaDaMaison(token: string | null | undefined, opcoes: Opcoes = {}): LeituraDaFicha {
    const e = abrirEnvelope(token, 'maison-ficha-v1', DESTINO_DA_FICHA, opcoes)
    if (!e.ok) return e
    const { clinica, cid, email, nome, cores, quem, acesso, tela } = e.dados
    if (typeof clinica !== 'number' || !Number.isSafeInteger(clinica) || clinica <= 0) return { ok: false, motivo: 'ficha sem clínica' }
    if (typeof cid !== 'string' || !cid) return { ok: false, motivo: 'ficha sem cliente' }
    if (typeof email !== 'string' || email.length > 320) return { ok: false, motivo: 'ficha sem e-mail' }
    if (nome !== undefined && nome !== null && (typeof nome !== 'string' || nome.length > 200)) return { ok: false, motivo: 'nome da clínica torto' }
    const paleta = cores === undefined || cores === null ? null : lerCores(cores)
    if (cores !== undefined && cores !== null && !paleta) return { ok: false, motivo: 'cor da clínica torta (as quatro, só #RRGGBB)' }
    if (quem !== undefined && quem !== 'cliente' && quem !== 'admin') return { ok: false, motivo: 'ficha não diz quem entra' }
    if (acesso !== undefined && acesso !== 'basico' && acesso !== 'completo') return { ok: false, motivo: 'ficha não diz o que pode abrir' }
    if (tela !== undefined && !ehTelaNoMenu(tela)) return { ok: false, motivo: 'a tela pedida não existe' }
    if (!e.consumir()) return { ok: false, motivo: 'ficha já usada' }
    return {
        ok: true,
        ficha: {
            clinicaId: clinica, clienteId: cid, email, nome: typeof nome === 'string' ? nome : null, jti: e.jti, iat: e.iat, exp: e.exp, cores: paleta,
            quem: quem === 'admin' ? 'admin' : 'cliente', acesso: acesso === 'basico' ? 'basico' : 'completo', tela: tela ?? null,
        },
    }
}

export type LeituraDoPedido = { ok: true; clienteId: string; nome: string } | Recusado
/** Lê e confere o pedido de conta que o servidor da Maison manda. */
export function lerPedidoDeConta(pedido: unknown, opcoes: Opcoes = {}): LeituraDoPedido {
    const e = abrirEnvelope(typeof pedido === 'string' ? pedido : null, 'maison-conta-v1', DESTINO_DA_CONTA, opcoes)
    if (!e.ok) return e
    const { cid } = e.dados
    const nome = typeof e.dados.nome === 'string' ? e.dados.nome.trim() : ''
    if (typeof cid !== 'string' || !cid || cid.length > 200 || cid !== cid.trim() || cid.includes('\0')) return { ok: false, motivo: 'pedido sem o número da assinante' }
    if (!nome || nome.length > 120 || nome.includes('\0')) return { ok: false, motivo: 'pedido sem o nome do estúdio' }
    if (!e.consumir()) return { ok: false, motivo: 'pedido já usado' }
    return { ok: true, clienteId: cid, nome }
}

/** A clínica pode abrir pelo painel? 'ativo', o mesmo que o atendimento exige (lib/engine/catraca.ts), ou a conta só de agenda. */
export const clinicaAbre = (status: string | null | undefined): boolean => status === 'ativo' || status === SO_AGENDA
