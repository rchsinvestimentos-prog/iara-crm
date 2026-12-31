// Roda no <head>, antes de qualquer pedido da página (app/layout.tsx), e só faz algo dentro de um quadro (iframe).
// Guarda em window.__iaraDentro qual clínica este quadro abriu e carimba esse número em TODO pedido ao servidor. O
// número é lido uma vez, ao carregar, e não muda: se a aba do lado trocar a sessão, o servidor vê a diferença e recusa
// (lib/moldura.ts). Sem clínica guardada (quadro aberto sem ficha) vai 0, que o servidor sempre recusa.
//
// O sessionStorage é de cada aba: dois painéis abertos em duas abas não se misturam.
export const GUARDADO_DENTRO = 'iara-dentro'

/** Telas que o menu de quem abre pode já ter. As que vierem em `noMenu`, na ficha, saem da faixa. */
export const TELAS_NO_MENU = ['agenda', 'clientes', 'anamnese', 'aplicativo'] as const
export type TelaNoMenu = (typeof TELAS_NO_MENU)[number]
export const ehTelaNoMenu = (v: unknown): v is TelaNoMenu => (TELAS_NO_MENU as readonly unknown[]).includes(v)
/** O que não for uma dessas telas é ignorado: aqui só se decide o que aparece, nunca o que pode. */
export const lerNoMenu = (v: unknown): TelaNoMenu[] => (Array.isArray(v) ? TELAS_NO_MENU.filter(t => v.includes(t)) : [])

/** As telas que o menu do painel troca por recado, sem recarregar o quadro (lib/dentro.ts, useTrocaDeTela). */
export type TelaDoRecado = 'painel' | 'agenda' | 'clientes' | 'anamnese'
export const CAMINHO_DA_TELA: Record<TelaDoRecado, string> = { painel: '/dashboard', agenda: '/agenda', clientes: '/clientes', anamnese: '/anamnese' }
/** Em qual delas a página está. O que não for uma das três conta como painel. */
export function telaDoCaminho(caminho: string, de: string | null): TelaDoRecado {
    if (caminho === '/agenda' || caminho === '/clientes' || caminho === '/anamnese') return caminho.slice(1) as TelaDoRecado
    return caminho === '/trancada' && de === 'anamnese' ? 'anamnese' : 'painel'
}

export const SCRIPT_DENTRO = `(function(){
  try { if (window.self === window.top) return } catch (e) {}
  var g = null
  try { g = JSON.parse(sessionStorage.getItem('${GUARDADO_DENTRO}') || 'null') } catch (e) { console.warn('[Quadro] não li a clínica deste quadro', e) }
  var clinica = g && typeof g.clinica === 'number' && g.clinica > 0 ? g.clinica : 0
  var d = window.__iaraDentro = { clinica: clinica, cores: (g && g.cores) || null, noMenu: (g && g.noMenu) || [], acesso: (g && g.acesso) || null, motivo: clinica ? null : 'sem-ficha' }
  d.travar = function (motivo) {
    if (d.motivo) return
    d.motivo = motivo
    window.dispatchEvent(new Event('iara-trava'))
  }
  var buscar = window.fetch
  window.fetch = function (alvo, opcoes) {
    var url
    try { url = new URL(alvo instanceof Request ? alvo.url : String(alvo), location.href) } catch (e) { return buscar.apply(window, arguments) }
    if (url.origin !== location.origin) return buscar.apply(window, arguments)
    var cab = new Headers((opcoes && opcoes.headers) || (alvo instanceof Request ? alvo.headers : undefined))
    cab.set('x-iara-dentro', String(clinica))
    return buscar.call(window, alvo, Object.assign({}, opcoes, { headers: cab })).then(function (r) {
      var motivo = r.headers.get('x-iara-trava')
      if (motivo) d.travar(motivo)
      return r
    })
  }
})()`
