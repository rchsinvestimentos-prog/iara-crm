// ============================================================================
// Os endereços em que a IARA atende.
//
// O principal é o de NEXTAUTH_URL, e é o único cadastrado no Google e na Meta: a volta deles cai sempre nele. Os outros
// ficam em IARA_OUTROS_ENDERECOS (separados por espaço ou vírgula, ex.: "https://iara.exemplo.com.br"). Vazia = só o
// principal, e nada aqui muda nada.
//
// A sessão é de cada endereço. Por isso quem saiu de um dos outros é levado de volta a ele antes de terminar: o "state"
// assinado leva a origem e a volta repassa o pedido uma vez. Ninguém é mandado para fora desta lista.
// ============================================================================

const LOCAL = /^(localhost|127\.0\.0\.1)$/
let ultimaListaRuim = ''

/** "https://nome[:porta]" bem escrito, ou null. http só nesta máquina. */
function lerEndereco(texto: string): string | null {
    if (!URL.canParse(texto)) return null
    const u = new URL(texto)
    const segura = u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL.test(u.hostname))
    const soEndereco = u.pathname === '/' && !u.search && !u.hash && !u.username && !u.password && !u.hostname.includes('*')
    return segura && soEndereco ? u.origin : null
}

export function enderecoPrincipal(): string {
    const url = process.env.NEXTAUTH_URL || ''
    if (URL.canParse(url)) return new URL(url).origin
    return process.env.NODE_ENV === 'production' ? 'https://app.iara.click' : 'http://localhost:3000'
}

/** Todos os endereços da IARA, o principal primeiro. Lido a cada pedido: trocar a variável e reiniciar basta. */
export function enderecosDaIara(): string[] {
    const lista = process.env.IARA_OUTROS_ENDERECOS ?? ''
    const pedidos = lista.split(/[\s,;]+/).filter(Boolean)
    const ruins = pedidos.filter(p => !lerEndereco(p))
    if (ruins.length && ultimaListaRuim !== lista) {
        ultimaListaRuim = lista
        console.error('[Endereços] IARA_OUTROS_ENDERECOS tem endereço que não entendi e ficou de fora:', ruins.join(' '))
    }
    return [...new Set([enderecoPrincipal(), ...pedidos.map(lerEndereco).filter(e => e !== null)])]
}

const nomeDoPedido = (cabecalhos: Headers) => (cabecalhos.get('x-forwarded-host') ?? cabecalhos.get('host') ?? '').split(',')[0].trim().toLowerCase()
const comEsteNome = (nome: string) => enderecosDaIara().find(e => new URL(e).host === nome)

/** O endereço da IARA em que a pessoa está. Nome que não está na lista vale como o principal. */
export function enderecoDoPedido(cabecalhos: Headers): string {
    return comEsteNome(nomeDoPedido(cabecalhos)) ?? enderecoPrincipal()
}

/** O que o state leva da origem: nada, se a pessoa está no endereço principal. */
export function origemParaOState(cabecalhos: Headers): { origem?: string } {
    const nome = nomeDoPedido(cabecalhos)
    if (enderecosDaIara().length > 1 && !comEsteNome(nome)) {
        console.warn('[Endereços] a conexão começou num nome que não está na lista; a volta vai terminar no principal, e lá pode não haver sessão:', JSON.stringify(nome.slice(0, 100)))
    }
    const aqui = enderecoDoPedido(cabecalhos)
    return aqui === enderecoPrincipal() ? {} : { origem: aqui }
}

/** Para onde o next-auth manda depois de entrar ou sair (callbacks.redirect): fica onde a pessoa está, nunca fora da lista. */
export function depoisDeEntrarOuSair(url: string, aqui: string): string {
    if (url.startsWith('/')) return `${aqui}${url}`
    return URL.canParse(url) && enderecosDaIara().includes(new URL(url).origin) ? url : aqui
}

// ---------------------------------------------------------------------------
// A volta do Google e da Meta
// ---------------------------------------------------------------------------

// Cada state com origem é repassado uma vez e termina uma vez. Na memória deste processo; o code também só vale uma vez
// no Google e na Meta. O globalThis é porque cada rota tem a sua cópia deste arquivo.
const usados: Map<string, number> = ((globalThis as any).__iaraStatesUsados ??= new Map())
function primeiraVez(chave: string): boolean {
    const agora = Date.now()
    for (const [c, ate] of usados) if (ate < agora) usados.delete(c)
    if (usados.has(chave)) return false
    usados.set(chave, agora + 31 * 60 * 1000) // um pouco mais que a validade do state
    return true
}

export type Volta = {
    /** Onde terminar: o endereço de onde a pessoa saiu. */
    casa: string
    /** Preenchido = a volta caiu no outro endereço; só redirecionar para cá. */
    repasse: string | null
    /** Chamar antes de trocar o code. false = este state já foi usado. */
    valeAinda: () => boolean
}

/** `dados` é o state JÁ conferido (assinatura e validade), ou null: sem ele a pessoa fica onde está. */
export function lerVolta(pedido: Request, state: string | null, dados: { origem?: string } | null): Volta {
    const aqui = enderecoDoPedido(pedido.headers)
    if (!dados) return { casa: aqui, repasse: null, valeAinda: () => false }
    if (!dados.origem) return { casa: enderecoPrincipal(), repasse: null, valeAinda: () => true }

    // Assinada por nós, mas a lista pode ter mudado de lá para cá.
    const naLista = enderecosDaIara().includes(dados.origem)
    if (!naLista) console.warn('[Endereços] a conexão começou num endereço que saiu de IARA_OUTROS_ENDERECOS, termina no principal:', JSON.stringify(dados.origem.slice(0, 100)))
    const casa = naLista ? dados.origem : enderecoPrincipal()
    const chave = (state || '').split('.')[0] // só a parte assinada: a assinatura pode ser escrita de mais de um jeito
    const valeAinda = () => primeiraVez(`fim:${chave}`)
    const url = new URL(pedido.url)
    // Já repassado e ainda não é a casa (nome trocado no caminho): termina aqui mesmo, sem laço.
    if (casa === aqui || url.searchParams.has('repassado')) return { casa, repasse: null, valeAinda }
    // Repetida: volta para casa com o erro, sem levar code nem state.
    if (!primeiraVez(`repasse:${chave}`)) {
        console.warn('[Endereços] volta repetida: já tinha sido repassada para', casa)
        return { casa, repasse: null, valeAinda: () => false }
    }

    const levar = new URLSearchParams({ state: state!, repassado: '1' })
    const code = url.searchParams.get('code')
    if (code) levar.set('code', code)
    if (url.searchParams.has('error')) levar.set('error', 'cancelled')
    return { casa, repasse: `${casa}${url.pathname}?${levar}`, valeAinda }
}
