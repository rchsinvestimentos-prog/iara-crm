'use client'
// Toda troca de tela começa no alto. O Next não subia quando a tela nova nascia curta, ainda carregando: ela abria no meio.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

/** Sobe a tela. Dentro do painel, a página dele também pode estar rolada: trazer o alto do quadro para a vista leva as duas. */
export function irAoTopo() {
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (window.parent !== window) document.getElementById('alto-da-tela')?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}

export default function ComecaNoTopo() {
    const tela = usePathname(), antes = useRef(tela)
    useLayoutEffect(() => {
        if (antes.current === tela) return
        antes.current = tela
        // Endereço com # ou com um horário marcado leva a um lugar certo da tela: ela mesma rola até lá.
        if (!window.location.hash) irAoTopo()
    }, [tela])
    // O navegador e o Next rolam por conta própria logo depois da troca. Encostou na tela, quem manda é a pessoa.
    useEffect(() => {
        if (window.location.hash || window.location.search) return
        let mexeu = false
        const parar = () => { mexeu = true }, gestos = ['pointerdown', 'wheel', 'touchstart', 'keydown']
        gestos.forEach(g => window.addEventListener(g, parar, { passive: true }))
        const esperas = [0, 100].map(ms => setTimeout(() => { if (!mexeu) irAoTopo() }, ms))
        return () => { esperas.forEach(clearTimeout); gestos.forEach(g => window.removeEventListener(g, parar)) }
    }, [tela])
    return <span id="alto-da-tela" aria-hidden className="absolute top-0 left-0 w-px h-px pointer-events-none" />
}
