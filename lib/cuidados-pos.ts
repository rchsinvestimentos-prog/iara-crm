/**
 * Orientações pós-procedimento (coluna users.cuidados_pos, JSON em texto).
 *
 * Antes cada orientação era um PRODUTO (nome, como usar, quem não pode),
 * o que parecia receita de remédio. Agora o centro são os CUIDADOS: o que a
 * cliente faz ou evita e por quanto tempo ("Não pegar sol — 15 dias"). Produto
 * (pomada, creme) é opcional e só vale com o termo aceito pela profissional,
 * com data.
 *
 * O formato antigo continua sendo lido: vira um produto já autorizado, porque
 * a profissional aceitou o termo para cadastrá-lo.
 */

export type CuidadoItem = { oQue: string; tempo: string }
export type ProdutoPos = { nome: string; comoUsar: string; autorizadoEm: string | null }
export type OrientacaoPos = { procedimentoNome: string; cuidados: CuidadoItem[]; produto: ProdutoPos | null }

const texto = (v: unknown) => (typeof v === 'string' ? v : '')

/** Lê o que está gravado (formato novo ou antigo) e devolve sempre o formato novo. */
export function lerOrientacoes(gravado: unknown, autorizacaoGeral?: string | Date | null): OrientacaoPos[] {
    let lista: unknown = gravado
    if (typeof gravado === 'string') {
        try { lista = JSON.parse(gravado) } catch { return [] }
    }
    if (!Array.isArray(lista)) return []
    const dataGeral = autorizacaoGeral ? new Date(autorizacaoGeral) : null
    const autorizadoAntes = dataGeral && !isNaN(dataGeral.getTime()) ? dataGeral.toISOString() : null
    type Bruto = Record<string, unknown>
    return lista.map((cru: unknown): OrientacaoPos => {
        const item = (cru && typeof cru === 'object' ? cru : {}) as Bruto
        if (Array.isArray(item.cuidados) || 'produto' in item) {
            const p = (item.produto && typeof item.produto === 'object' ? item.produto : null) as Bruto | null
            return {
                procedimentoNome: texto(item.procedimentoNome),
                cuidados: ((item.cuidados as unknown[]) || []).map(c => {
                    const cc = (c && typeof c === 'object' ? c : {}) as Bruto
                    return { oQue: texto(cc.oQue), tempo: texto(cc.tempo) }
                }),
                produto: p ? { nome: texto(p.nome), comoUsar: texto(p.comoUsar), autorizadoEm: p.autorizadoEm ? String(p.autorizadoEm) : null } : null,
            }
        }
        // Formato antigo: { procedimentoNome, nome, comoUsar, quemNaoPode }
        const nome = texto(item.nome)
        const comoUsar = [texto(item.comoUsar), texto(item.quemNaoPode) ? `Não usar: ${texto(item.quemNaoPode)}` : '']
            .filter(Boolean).join('. ')
        return {
            procedimentoNome: texto(item.procedimentoNome),
            cuidados: [],
            produto: nome || comoUsar ? { nome, comoUsar, autorizadoEm: autorizadoAntes } : null,
        }
    })
}

/** Produto autorizado com nome ou instrução de uso (cadastro antigo podia ter só a instrução). */
const temProduto = (o: OrientacaoPos) =>
    !!o.produto?.autorizadoEm && !!(o.produto.nome.trim() || o.produto.comoUsar.trim())

/** Texto que entra no prompt da IARA. Vazio quando não há nada cadastrado. */
export function orientacoesParaIARA(gravado: unknown, autorizacaoGeral?: string | Date | null): string {
    const lista = lerOrientacoes(gravado, autorizacaoGeral)
        .filter(o => o.cuidados.some(c => c.oQue.trim()) || temProduto(o))
    if (lista.length === 0) return ''
    const linhas = lista.map(o => {
        const partes: string[] = []
        const cuidados = o.cuidados.filter(c => c.oQue.trim())
        if (cuidados.length) partes.push(cuidados.map(c => `  • ${c.oQue.trim()}${c.tempo.trim() ? ` — por ${c.tempo.trim()}` : ''}`).join('\n'))
        if (temProduto(o)) {
            const nome = o.produto!.nome.trim() || 'orientação de uso'
            partes.push(`  • Produto indicado pela profissional: ${nome}${o.produto!.comoUsar.trim() ? ` — ${o.produto!.comoUsar.trim()}` : ''}`)
        }
        return `- ${o.procedimentoNome || 'Todos os procedimentos'}:\n${partes.join('\n')}`
    })
    return `CUIDADOS PÓS-PROCEDIMENTO (cadastrados pela profissional; passe exatamente estes, com o tempo de cada um):
${linhas.join('\n')}
- Só indique produto que esteja nesta lista. NUNCA indique remédio, dose ou produto que não esteja aqui; se a cliente perguntar, diga que a profissional orienta pessoalmente.`
}
