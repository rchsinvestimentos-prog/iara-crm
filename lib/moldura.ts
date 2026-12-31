// Regras do quadro (iframe) do painel, do lado do servidor. Usado só pelo middleware.ts, que roda em edge: nada de
// 'crypto' nem Prisma aqui.
//
// 1. QUEM pode pôr a IARA num quadro: a lista IARA_PODE_ABRIR_EM, lida a cada pedido (trocar a variável e reiniciar
//    basta; não precisa montar de novo). Ex.: "https://painel.exemplo.com.br https://*.exemplo.com.br". Vazia = ninguém.
// 2. EM QUE CLÍNICA o quadro mexe: a IARA tem uma sessão por navegador, então a aba do lado pode trocar a clínica. Todo
//    pedido feito de dentro do quadro diz qual clínica ele abriu (x-iara-dentro, posto por lib/dentro-script.ts). A sessão
//    vem no mesmo pedido, então não há intervalo entre conferir e gravar.

export const CABECALHO_DENTRO = 'x-iara-dentro'
export const CABECALHO_TRAVA = 'x-iara-trava'
export type MotivoDaTrava = 'saiu' | 'outra-clinica' | 'sem-ficha'

const ORIGEM = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i
const ORIGEM_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i
let ultimaListaRuim = ''
let aviseiVazia = false

/** O valor de frame-ancestors para as telas que podem abrir em quadro. */
export function quemPodeAbrir(lista: string | undefined = process.env.IARA_PODE_ABRIR_EM): string {
    const pedidas = (lista ?? '').split(/[\s,;]+/).filter(Boolean)
    if (!pedidas.length && !aviseiVazia) {
        aviseiVazia = true
        console.warn('[Quadro] IARA_PODE_ABRIR_EM está vazia: a IARA não abre dentro de nenhum painel')
    }
    const boas = pedidas.filter(o => ORIGEM.test(o) || ORIGEM_LOCAL.test(o))
    if (boas.length < pedidas.length && ultimaListaRuim !== lista) {
        ultimaListaRuim = lista ?? ''
        console.error('[Quadro] IARA_PODE_ABRIR_EM tem endereço que não entendi e ficou de fora:', pedidas.filter(o => !boas.includes(o)).join(' '))
    }
    return boas.length ? boas.join(' ') : "'none'"
}

/** Por que este pedido, feito de dentro do quadro, não pode seguir; null se pode. */
export function motivoDaTrava(pedida: string, token: Record<string, unknown> | null, clinicaAtiva: string | undefined): MotivoDaTrava | null {
    if (!token) return 'saiu'
    const clinica = /^\d{1,15}$/.test(pedida) ? Number(pedida) : 0
    if (!clinica) return 'sem-ficha'
    if (Number(token.clinicaIdReal) !== clinica) return 'outra-clinica'
    // O cookie da "clínica ativa" manda na gravação (getClinicaId em lib/auth.ts), menos para quem é da equipe.
    if (clinicaAtiva && token.userType !== 'profissional' && Number(clinicaAtiva) !== clinica) return 'outra-clinica'
    return null
}
