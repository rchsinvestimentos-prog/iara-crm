'use client'

import { useEffect } from 'react'

// O segundo toque da mesma dedada não pode cair em outra coisa. A janelinha fecha, o formulário some, a lista anda, e o que
// estava atrás ganhava o toque: "Já recebi" trocava o dia do calendário, "Criar Agendamento" abria "Editar" (01/01/2027).
// Aqui, um toque no mesmo ponto logo depois de outro só vale se for no mesmo botão, dizendo a mesma coisa.
// A janela pode levar segundos para fechar, enquanto o servidor grava: quando o botão tocado some, a espera recomeça dali, e
// segura um toque só. Quem queria mesmo o que apareceu toca de novo.

const ESPERA_MS = 1300, PERTO_PX = 24
const DEPOIS_DE_SUMIR_MS = 2000, OLHA_MS = 100, DESISTE_MS = 20000
// Menos que isto não é dedo: é o navegador passando o toque do rótulo para o campo.
const SOZINHO_MS = 30
const TOCAVEL = 'a,button,input,select,textarea,label,summary,[role="button"],[role="tab"],[role="switch"],[role="option"]'

type Toque = { x: number; y: number; em: number; alvo: Element; diz: string; /** quando o botão tocado saiu de debaixo do dedo */ sumiu?: number }
const alvoDe = (e: MouseEvent) => (e.target instanceof Element ? e.target.closest(TOCAVEL) ?? e.target : null)
const oQueDiz = (el: Element) => el.getAttribute('aria-label') || el.textContent || ''

export const ehSegundoToque = (antes: { x: number; y: number; em: number } | null, agora: { x: number; y: number; em: number }, mesmo: boolean) =>
    !!antes && !mesmo && agora.em - antes.em > SOZINHO_MS && agora.em - antes.em < ESPERA_MS && Math.hypot(agora.x - antes.x, agora.y - antes.y) <= PERTO_PX

/** O botão tocado sumiu há pouco: o que apareceu no lugar dele ainda não recebe este toque. */
export const caiuNoQueApareceu = (antes: { x: number; y: number; sumiu?: number } | null, agora: { x: number; y: number; em: number }, mesmo: boolean) =>
    antes?.sumiu !== undefined && !mesmo && agora.em - antes.sumiu < DEPOIS_DE_SUMIR_MS && Math.hypot(agora.x - antes.x, agora.y - antes.y) <= PERTO_PX

/** Não desenha nada. Vale para todas as telas. */
export default function ToqueFirme() {
    useEffect(() => {
        let antes: Toque | null = null
        let olha: ReturnType<typeof setInterval> | undefined
        const vigiar = (q: Toque) => {
            clearInterval(olha)
            olha = setInterval(() => {
                if (antes !== q || performance.now() - q.em > DESISTE_MS) return clearInterval(olha)
                if (q.alvo.isConnected && q.alvo.contains(document.elementFromPoint(q.x, q.y))) return
                q.sumiu = performance.now(); clearInterval(olha)
            }, OLHA_MS)
        }
        const sobrou = (e: MouseEvent): '' | 'logo' | 'tarde' => {
            const alvo = alvoDe(e), agora = { x: e.clientX, y: e.clientY, em: e.timeStamp }, mesmo = !!antes && !!alvo && alvo === antes.alvo && oQueDiz(alvo) === antes.diz
            return ehSegundoToque(antes, agora, mesmo) ? 'logo' : caiuNoQueApareceu(antes, agora, mesmo) ? 'tarde' : ''
        }
        // Pelo teclado (detail 0) não há dedo nem lugar: passa sempre.
        const apertar = (e: MouseEvent) => { if (sobrou(e)) { e.preventDefault(); e.stopPropagation() } }
        const clicar = (e: MouseEvent) => {
            if (!e.detail) return
            const sobra = sobrou(e)
            if (sobra) { e.preventDefault(); e.stopPropagation(); if (sobra === 'tarde') antes = null; return }
            const alvo = alvoDe(e)
            antes = alvo && alvo.matches(TOCAVEL) ? { x: e.clientX, y: e.clientY, em: e.timeStamp, alvo, diz: oQueDiz(alvo) } : null
            if (antes) vigiar(antes)
        }
        // Entre um e outro ela digitou ou rolou a tela: não é a mesma dedada, e o toque seguinte vale.
        const outraCoisa = () => { antes = null }
        const digitou = (e: Event) => { if (!(e.target instanceof HTMLInputElement && ['checkbox', 'radio'].includes(e.target.type)) && !(e.target instanceof HTMLSelectElement)) antes = null }
        window.addEventListener('mousedown', apertar, true)
        window.addEventListener('click', clicar, true)
        // O dedo treme: só conta como rolagem quando sai de perto do toque.
        const arrastou = (e: TouchEvent) => { const d = e.touches[0]; if (antes && d && Math.hypot(d.clientX - antes.x, d.clientY - antes.y) > PERTO_PX) antes = null }
        for (const e of ['keydown', 'wheel']) window.addEventListener(e, outraCoisa, { capture: true, passive: true })
        window.addEventListener('touchmove', arrastou, { capture: true, passive: true })
        window.addEventListener('input', digitou, true)
        // Rolar a tela com o mouse em cima de um campo de número mudava o valor (80 virava 79): o campo solta antes.
        const soltarNumero = (e: WheelEvent) => { const campo = document.activeElement; if (campo instanceof HTMLInputElement && campo.type === 'number' && campo === e.target) campo.blur() }
        window.addEventListener('wheel', soltarNumero, { capture: true, passive: true })
        return () => { clearInterval(olha); window.removeEventListener('wheel', soltarNumero, true); for (const e of ['keydown', 'wheel']) window.removeEventListener(e, outraCoisa, true); window.removeEventListener('touchmove', arrastou, true); window.removeEventListener('input', digitou, true); window.removeEventListener('mousedown', apertar, true); window.removeEventListener('click', clicar, true) }
    }, [])
    return null
}
