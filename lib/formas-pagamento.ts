/**
 * Formas de pagamento por país (coluna users.formas_pagamento, JSON).
 *
 * Antes a lista era fixa do Brasil (PIX, cartão, dinheiro) e a IARA pedia PIX
 * para paciente da Espanha, onde PIX não existe. Agora a tela mostra as formas
 * do país da clínica e a IARA só fala as que valem lá.
 *
 * Também corrige: a chave PIX digitada aqui não chegava ao sinal (a regra do
 * sinal lia outro campo), e "cartão" e "observações" eram ignorados.
 */
import type { CodigoPais } from '@/lib/paises-endereco'

export type ChaveForma = 'pix' | 'bizum' | 'mbway' | 'zelle' | 'cartao' | 'dinheiro' | 'transferencia'

export type FormasPagamento = {
    pix?: boolean; chavePix?: string
    bizum?: boolean; bizumNumero?: string
    mbway?: boolean; mbwayNumero?: string
    zelle?: boolean; zelleDado?: string
    cartao?: boolean
    dinheiro?: boolean
    transferencia?: boolean; dadosTransferencia?: string
    observacoes?: string
    // Campos antigos que a IARA já lia
    credito?: boolean; debito?: boolean; parcelasMax?: number; outros?: string
}

type Forma = {
    chave: ChaveForma
    nome: string                // como a IARA fala
    rotulo: string              // texto da tela (passa por t())
    campoDado?: keyof FormasPagamento
    exemploDado?: string        // placeholder (passa por t())
}

const PIX: Forma = { chave: 'pix', nome: 'PIX', rotulo: '💠 PIX', campoDado: 'chavePix', exemploDado: 'Chave PIX (CPF, CNPJ, email ou telefone)' }
const BIZUM: Forma = { chave: 'bizum', nome: 'Bizum', rotulo: '📲 Bizum', campoDado: 'bizumNumero', exemploDado: 'Número do Bizum (ex.: 612 345 678)' }
const MBWAY: Forma = { chave: 'mbway', nome: 'MB WAY', rotulo: '📲 MB WAY', campoDado: 'mbwayNumero', exemploDado: 'Número do MB WAY (ex.: 912 345 678)' }
const ZELLE: Forma = { chave: 'zelle', nome: 'Zelle', rotulo: '📲 Zelle', campoDado: 'zelleDado', exemploDado: 'E-mail ou telefone do Zelle' }
const CARTAO: Forma = { chave: 'cartao', nome: 'cartão', rotulo: '💳 Cartão' }
const DINHEIRO: Forma = { chave: 'dinheiro', nome: 'dinheiro', rotulo: '💵 Dinheiro' }
const TRANSFERENCIA: Forma = { chave: 'transferencia', nome: 'transferência bancária', rotulo: '🏦 Transferência', campoDado: 'dadosTransferencia', exemploDado: 'IBAN e nome do titular' }

const POR_PAIS: Partial<Record<CodigoPais, Forma[]>> = {
    BR: [PIX, CARTAO, DINHEIRO, { ...TRANSFERENCIA, exemploDado: 'Banco, agência, conta e titular' }],
    ES: [BIZUM, CARTAO, DINHEIRO, TRANSFERENCIA],
    PT: [MBWAY, CARTAO, DINHEIRO, TRANSFERENCIA],
    US: [ZELLE, CARTAO, DINHEIRO, { ...TRANSFERENCIA, exemploDado: 'Banco, routing e account number' }],
}
const PADRAO: Forma[] = [CARTAO, DINHEIRO, TRANSFERENCIA]

/** Formas que valem no país da clínica, na ordem em que aparecem na tela. */
export function formasDoPais(pais: string | null | undefined): Forma[] {
    return POR_PAIS[(pais || 'BR').toUpperCase() as CodigoPais] ?? PADRAO
}

/** Texto "Formas de pagamento aceitas: …" para o prompt, só com as do país. */
export function formasParaIARA(fp: FormasPagamento | null | undefined, pais: string | null | undefined): string {
    if (!fp || typeof fp !== 'object') return ''
    const partes: string[] = []
    for (const f of formasDoPais(pais)) {
        const marcado = !!fp[f.chave] || (f.chave === 'cartao' && (fp.credito || fp.debito))
        if (!marcado) continue
        const dado = f.campoDado ? String(fp[f.campoDado] ?? '').trim() : ''
        let texto = f.nome
        if (f.chave === 'cartao' && fp.parcelasMax) texto += ` (até ${fp.parcelasMax}x)`
        if (dado) texto += ` (${f.chave === 'transferencia' ? 'dados' : 'número/chave'}: ${dado})`
        partes.push(texto)
    }
    if (fp.outros) partes.push(String(fp.outros))
    if (partes.length === 0 && !fp.observacoes) return ''
    let linha = partes.length ? `Formas de pagamento aceitas: ${partes.join(', ')}` : ''
    if (fp.observacoes?.trim()) linha += `${linha ? '. ' : ''}Observação da clínica sobre pagamento: ${fp.observacoes.trim()}`
    if ((pais || 'BR').toUpperCase() !== 'BR') linha += `. NUNCA ofereça PIX: não existe no país da clínica.`
    return linha
}

/** As formas que a clínica marcou, para o que se paga no dia. Vazio = ela não informou, e a página não inventa. */
export function formasNoDia(c: { formasPagamento?: unknown; pais?: string | null }): string[] {
    const fp = (c.formasPagamento || {}) as FormasPagamento
    return formasDoPais(c.pais).filter(f => !!fp[f.chave] || (f.chave === 'cartao' && (fp.credito || fp.debito))).map(f => f.nome)
}

export type FormaDoSinal = { nome: string; dado: string }

/** Tudo o que a clínica cadastrou e que serve para pagar o sinal de longe, na ordem da tela. Vazio = marcou cobrar e não disse como. */
export function formasDoSinal(c: { linkPagamentoSinal: string | null | undefined; formasPagamento: unknown; pais: string | null | undefined; configuracoes?: unknown }): FormaDoSinal[] {
    const fp = (c.formasPagamento || {}) as FormasPagamento, lista = formasDoPais(c.pais), saida: FormaDoSinal[] = []
    const por = (nome: string, dado: unknown) => { const d = String(dado ?? '').trim(); if (d && !saida.some(s => s.dado === d)) saida.push({ nome, dado: d }) }
    por('Link de pagamento', c.linkPagamentoSinal)
    // Brasil: como em dadoParaSinal, a chave antiga manda e a da lista vale mesmo sem a marca.
    const antiga = (c.configuracoes as { chave_pix?: string } | null)?.chave_pix
    if (lista.includes(PIX)) por(PIX.nome, antiga?.trim() || fp.chavePix)
    for (const f of [...lista.filter(f => f.chave !== 'pix' && f.chave !== 'transferencia'), ...lista.filter(f => f.chave === 'transferencia')]) {
        if (f.campoDado && fp[f.chave]) por(f.nome, fp[f.campoDado])
    }
    return saida
}

/**
 * Dado para a cliente pagar o sinal na hora (sem link): o primeiro meio
 * instantâneo do país que tiver o dado preenchido, senão a transferência.
 */
export function dadoParaSinal(fp: FormasPagamento | null | undefined, pais: string | null | undefined, chavePixAntiga?: string | null): string | null {
    // Brasil: a chave de cobrança do sinal (lugar antigo) continua mandando,
    // como antes; depois a chave PIX da lista; só então os outros meios.
    if ((pais || 'BR').toUpperCase() === 'BR') {
        if (chavePixAntiga?.trim()) return `PIX: ${chavePixAntiga.trim()}`
        if (String(fp?.chavePix ?? '').trim()) return `PIX: ${String(fp!.chavePix).trim()}`
    }
    const lista = formasDoPais(pais)
    const ordem = [...lista.filter(f => f.chave !== 'transferencia' && f.campoDado), ...lista.filter(f => f.chave === 'transferencia')]
    for (const f of ordem) {
        if (!f.campoDado) continue
        const dado = String(fp?.[f.campoDado] ?? '').trim()
        if (fp?.[f.chave] && dado) return `${f.nome}: ${dado}`
    }
    return null
}
