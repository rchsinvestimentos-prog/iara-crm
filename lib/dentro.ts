'use client'
// A IARA dentro do quadro de um painel (iframe), do lado do navegador. Aberta direto, tudo aqui devolve "não estou em
// quadro" e a IARA segue igual. A conferência da clínica é do servidor (lib/moldura.ts); aqui é só o que se vê.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { CoresDaClinica } from './cores-dentro'
import type { MotivoDaTrava } from './moldura'
import type { Acesso } from './basico'
import { CAMINHO_DA_TELA, GUARDADO_DENTRO, telaDoCaminho, type TelaDoRecado, type TelaNoMenu } from './dentro-script'

export type Dentro = { clinica: number; cores: CoresDaClinica | null; noMenu: TelaNoMenu[]; /** só para desenhar antes de a sessão carregar */ acesso: Acesso | null; motivo: MotivoDaTrava | null; travar: (m: MotivoDaTrava) => void }
declare global { interface Window { __iaraDentro?: Dentro } }

export const lerDentro = (): Dentro | null => (typeof window === 'undefined' ? null : window.__iaraDentro ?? null)

const nada = () => () => { }
/** O quadro em que a página está, ou null se foi aberta direto. */
export const useDentro = (): Dentro | null => useSyncExternalStore(nada, lerDentro, () => null)

const ouvirTrava = (cb: () => void) => { window.addEventListener('iara-trava', cb); return () => window.removeEventListener('iara-trava', cb) }
export const useMotivoDaTrava = (): MotivoDaTrava | null => useSyncExternalStore(ouvirTrava, () => lerDentro()?.motivo ?? null, () => null)

/** Guarda a clínica deste quadro. Lança se o navegador não deixar: sem isso o quadro não sabe em quem mexe. */
export function guardarDentro(clinica: number, cores: CoresDaClinica | null, noMenu: TelaNoMenu[], acesso: Acesso | null) {
    sessionStorage.setItem(GUARDADO_DENTRO, JSON.stringify({ clinica, cores, noMenu, acesso }))
}

export function esquecerDentro() {
    sessionStorage.removeItem(GUARDADO_DENTRO)
}

// ─── Recados ───────────────────────────────────────────────────────────────

/** Para o painel que abriu o quadro. De dado da clínica, só o link do aplicativo da paciente, que já é público (conferir). */
export function avisarPainel(iara: 'pronta' | 'travada' | 'reabrir' | 'encerrada', motivo?: MotivoDaTrava | 'erro' | 'ficha' | 'parada' | 'sem-conta', slug?: string) {
    if (window.parent !== window) window.parent.postMessage({ iara, ...(motivo ? { motivo } : {}), ...(slug === undefined ? {} : { slug }) }, '*')
}

/**
 * O menu do painel troca de tela sem recarregar o quadro: ele manda { maison:'ir', tela } e recebe { iara:'tela', tela }
 * depois de cada troca, pedida ou por clique aqui dentro, e uma vez ao abrir. `ir` é o router.replace da página.
 */
export function useTrocaDeTela(caminho: string, de: string | null, basico: boolean, ir: (para: string) => void) {
    const dentro = useDentro()
    const agora = useRef({ caminho, de, basico, ir })
    useEffect(() => { agora.current = { caminho, de, basico, ir } })
    const contar = (tela: TelaDoRecado) => { if (window.parent !== window) window.parent.postMessage({ iara: 'tela', tela }, '*') }

    useEffect(() => {
        if (!dentro) return
        const ouvir = (e: MessageEvent) => {
            if (e.source !== window.parent || window.parent === window || e.data?.maison !== 'ir' || lerDentro()?.motivo) return
            const tela = e.data.tela as TelaDoRecado
            if (!Object.hasOwn(CAMINHO_DA_TELA, tela)) return
            const a = agora.current, destino = CAMINHO_DA_TELA[tela]
            const para = a.basico && (tela === 'painel' || tela === 'anamnese') ? `/trancada?de=${tela}` : destino
            if (para === (a.caminho === '/trancada' ? `/trancada?de=${a.de}` : a.caminho)) contar(tela)
            else a.ir(para)
        }
        window.addEventListener('message', ouvir)
        return () => window.removeEventListener('message', ouvir)
    }, [dentro])

    // Na fila: na abertura o `pronta` (app/(dashboard)/layout.tsx) tem de sair antes.
    useEffect(() => { if (dentro) queueMicrotask(() => contar(telaDoCaminho(caminho, de))) }, [dentro, caminho, de])
}

/** Entre as abas da IARA neste navegador. */
type Recado = 'entrei' | 'conectei'
const CANAL = 'iara-dentro'
export function avisarAbas(recado: Recado) {
    if (typeof BroadcastChannel === 'undefined') return
    const c = new BroadcastChannel(CANAL)
    c.postMessage(recado)
    c.close()
}
function ouvirAbas(cb: (r: Recado) => void) {
    if (typeof BroadcastChannel === 'undefined') return () => { }
    const c = new BroadcastChannel(CANAL)
    c.onmessage = e => cb(e.data)
    return () => c.close()
}

// ─── Conferência ───────────────────────────────────────────────────────────

let conferencia = 0
/**
 * Pergunta ao servidor se a clínica da sessão ainda é a deste quadro. Se não for, a resposta já trava a tela. Se for,
 * vem junto o link do aplicativo da paciente, e o painel recebe outro `pronta`, agora com ele. Quem muda esse link chama
 * de novo depois de guardar. Fora do quadro não faz nada.
 */
export async function conferir() {
    if (!lerDentro() || lerDentro()?.motivo) return
    const esta = ++conferencia
    try {
        const r = await fetch('/api/dentro', { cache: 'no-store' })
        if (!r.ok) {
            if (r.status !== 409) console.warn('[Quadro] a conferência da clínica respondeu', r.status)
            return
        }
        const { slug } = await r.json()
        if (esta === conferencia && typeof slug === 'string' && !lerDentro()?.motivo) avisarPainel('pronta', undefined, slug)
    } catch (e) {
        console.warn('[Quadro] não consegui conferir a clínica agora; a próxima gravação confere', e)
    }
}

export function useConferirClinica(tela: string | null) {
    const dentro = useDentro()
    useEffect(() => { if (dentro) conferir() }, [dentro, tela])
    useEffect(() => {
        if (!dentro) return
        const seVisivel = () => { if (document.visibilityState === 'visible') conferir() }
        window.addEventListener('focus', conferir)
        window.addEventListener('pageshow', conferir)
        document.addEventListener('visibilitychange', seVisivel)
        const parar = ouvirAbas(r => { if (r === 'entrei') conferir() })
        return () => {
            window.removeEventListener('focus', conferir)
            window.removeEventListener('pageshow', conferir)
            document.removeEventListener('visibilitychange', seVisivel)
            parar()
        }
    }, [dentro])
}

// ─── Saídas (Google, Meta, pagamento) ──────────────────────────────────────
// Essas páginas não abrem em quadro. Aqui elas vão para uma aba própria, aberta já no clique: depois de esperar o
// servidor, o Safari barraria a janela.

const SAIU = 'iara-saiu'
let saiuAgora = false

/** A pessoa foi para outra aba pagar ou conectar: na volta, a tela confere de novo (useVolta). */
export function marcarSaida() {
    if (!lerDentro()) return
    saiuAgora = true
    try { localStorage.setItem(SAIU, String(Date.now())) } catch (e) { console.warn('[Quadro] a aba nova não vai saber que veio do painel', e) }
}

export type Saida = { ir: (url: string) => void; cancelar: () => void }

/** Chamar no clique. `direto` é o que a tela já fazia fora do quadro. */
export function prepararSaida(direto: (url: string) => void): Saida {
    if (!lerDentro()) return { ir: direto, cancelar: () => { } }
    const aba = window.open('', '_blank')
    // A aba nasce vazia, no clique; se o endereço não vier, ela não pode ficar em branco para sempre.
    const prazo = aba ? setTimeout(() => {
        console.error('[Quadro] o endereço da aba nova não chegou a tempo')
        aba.close()
        window.alert('A outra página demorou demais para abrir. Tente de novo.')
    }, 30_000) : undefined
    return {
        ir: url => {
            clearTimeout(prazo)
            if (!aba) { window.alert('O navegador bloqueou a aba nova. Libere janelas para este site e toque de novo.'); return }
            marcarSaida()
            aba.opener = null
            aba.location.href = url
        },
        cancelar: () => { clearTimeout(prazo); aba?.close() },
    }
}

/** Uma rota nossa que leva ao Google. No quadro, leva junto a clínica, para não ligar a conta em outra. */
export function irAoGoogle(rota: string, direto: (url: string) => void) {
    const d = lerDentro()
    prepararSaida(direto).ir(d ? `${rota}${rota.includes('?') ? '&' : '?'}dentro=${d.clinica}` : rota)
}

// Vale para o carregamento inteiro: a página monta mais de uma vez, e a marca só pode ser lida uma.
let veioDoQuadro: boolean | undefined
/** Esta aba foi aberta por um quadro para falar com o Google ou a Meta? */
export function voltouDeUmQuadro(): boolean {
    if (veioDoQuadro !== undefined) return veioDoQuadro
    veioDoQuadro = false
    if (lerDentro() || !/[?&](calendar_|ig_|google_)[a-z]+=/.test(window.location.search)) return false
    try {
        veioDoQuadro = Number(localStorage.getItem(SAIU)) > Date.now() - 30 * 60 * 1000
        localStorage.removeItem(SAIU)
    } catch (e) { console.warn('[Quadro] não sei se esta aba veio do painel', e) }
    return veioDoQuadro
}

// O pagamento pode cair depois da volta: pergunta de novo algumas vezes.
const DE_NOVO_MS = [0, 8_000, 30_000, 90_000]

/** Roda `atualizar` quando a pessoa volta ao quadro depois de sair para o Google, a Meta ou o pagamento. */
export function useVolta(atualizar: () => void) {
    const dentro = useDentro()
    const fazer = useRef(atualizar)
    useEffect(() => { fazer.current = atualizar })
    useEffect(() => {
        if (!dentro) return
        let relogios: ReturnType<typeof setTimeout>[] = []
        const voltou = () => {
            if (!saiuAgora || document.visibilityState !== 'visible') return
            saiuAgora = false
            relogios.forEach(clearTimeout)
            relogios = DE_NOVO_MS.map(ms => setTimeout(() => fazer.current(), ms))
        }
        window.addEventListener('focus', voltou)
        document.addEventListener('visibilitychange', voltou)
        const parar = ouvirAbas(r => { if (r === 'conectei') fazer.current() })
        return () => {
            window.removeEventListener('focus', voltou)
            document.removeEventListener('visibilitychange', voltou)
            parar()
            relogios.forEach(clearTimeout)
        }
    }, [dentro])
}

// ─── Janelinhas ────────────────────────────────────────────────────────────
// O Safari não mostra alert/confirm/prompt dentro de um quadro de outro endereço: o confirm devolve "não" calado e o
// botão Excluir parece morto. No quadro, components/QuadroDoPainel.tsx desenha a janelinha.

export type Janelinha = { tipo: 'aviso' | 'pergunta' | 'copiar'; texto: string; valor?: string; responder: (sim: boolean) => void }
let mostrar: ((j: Janelinha) => void) | null = null
export const quemMostra = (f: ((j: Janelinha) => void) | null) => { mostrar = f }

/** Como window.confirm. Usar sempre com await. */
export function confirmar(texto: string): boolean | Promise<boolean> {
    if (!lerDentro() || !mostrar) return window.confirm(texto)
    const abrir = mostrar
    return new Promise(responder => abrir({ tipo: 'pergunta', texto, responder }))
}
