/**
 * Como o preço de um procedimento é cadastrado. As duas telas que editam
 * procedimento (Configurar IARA → Serviços e Meus procedimentos) usam isto,
 * para nenhuma salvar um tipo e a outra mostrar outro.
 *
 * No banco:
 *  - fixo:       valor = preço, valorMin e valorMax vazios
 *  - a partir de: valor = valorMin = preço inicial, valorMax vazio
 *  - faixa:      valor = valorMin = "de", valorMax = "até"
 *  - avaliação:  tudo vazio (valor 0)
 * O "valor" continua preenchido com o inicial para combos e somas.
 */
export type TipoValor = 'fixo' | 'apartir' | 'faixa' | 'avaliacao'

type ComPreco = { valor?: number | string | null; valorMin?: number | string | null; valorMax?: number | string | null }

export function tipoDoValor(p: ComPreco): TipoValor {
    if (Number(p.valorMin) && Number(p.valorMax)) return 'faixa'
    if (Number(p.valorMin)) return 'apartir'
    if (Number(p.valor)) return 'fixo'
    return 'avaliacao'
}

/** O que mandar para a API a partir do que foi preenchido na tela. */
export function precoParaSalvar(tipo: TipoValor, valor: number | string | null | undefined, ate?: number | string | null) {
    const base = Number(valor) || 0
    if (tipo === 'avaliacao') return { valor: 0, valorMin: null, valorMax: null }
    if (tipo === 'apartir') return { valor: base, valorMin: base || null, valorMax: null }
    if (tipo === 'faixa') return { valor: base, valorMin: base || null, valorMax: Number(ate) || null }
    return { valor: base, valorMin: null, valorMax: null }
}

/** Valor que aparece no campo principal ao abrir o procedimento para editar. */
export function valorInicialDoForm(p: ComPreco): number {
    const tipo = tipoDoValor(p)
    return tipo === 'apartir' || tipo === 'faixa' ? Number(p.valorMin) : Number(p.valor) || 0
}

/** Problema no preenchimento, ou null se está tudo certo. Textos em português (passar por t()). */
export function erroNoPreco(tipo: TipoValor, valor: number | string | null | undefined, ate?: number | string | null): string | null {
    if ((tipo === 'apartir' || tipo === 'faixa') && !(Number(valor) > 0)) return 'Preencha o valor inicial do procedimento.'
    if (tipo === 'faixa' && !(Number(ate) > Number(valor))) return 'O valor "até" precisa ser maior que o valor "de".'
    return null
}

/** Texto curto do preço para listas: "€ 950", "a partir de € 950", "€ 500 – € 900". */
export function textoDoPreco(p: ComPreco, moeda: string, t: (s: string) => string = s => s): string {
    const tipo = tipoDoValor(p)
    if (tipo === 'faixa') return `${moeda} ${Number(p.valorMin)} – ${moeda} ${Number(p.valorMax)}`
    if (tipo === 'apartir') return `${t('a partir de')} ${moeda} ${Number(p.valorMin)}`
    if (tipo === 'avaliacao') return t('valor na avaliação')
    return `${moeda} ${Number(p.valor)}`
}
