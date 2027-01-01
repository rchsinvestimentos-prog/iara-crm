'use client'
import { useEffect, type RefObject } from 'react'

/** A largura da seta das pontas, em globals.css, com o vão. */
const SETA = 28

/**
 * A faixa de seções no alto (.faixa-dentro em globals.css). No celular ela rola para o lado: o item aberto fica sempre
 * inteiro à vista e `data-mais` diz em que ponta ainda há seções. Os itens mudam de largura quando a letra carrega e
 * entram outros quando o plano chega, por isso não basta acertar uma vez.
 */
export function useFaixaRolante(faixa: RefObject<HTMLElement | null>, ligada: boolean, tela: string | null) {
    useEffect(() => {
        const nav = faixa.current
        if (!ligada || !nav) return
        // Espaço a mais no fim da faixa (--folga em globals.css), para os últimos itens também poderem começar depois da seta.
        let folga = 0
        const folgar = (px: number) => { folga = px; nav.style.setProperty('--folga', `${px}px`) }
        const pontas = () => {
            const sobra = nav.scrollWidth - nav.clientWidth - folga
            nav.dataset.mais = [nav.scrollLeft > 4 && 'antes', nav.scrollLeft < sobra - 4 && 'depois'].filter(Boolean).join(' ')
        }
        const mostrar = () => {
            const aberto = nav.querySelector<HTMLElement>('.item-menu-ativo')
            if (aberto) {
                folgar(0)
                // A faixa para no começo de um item, logo depois da seta: no meio, o anterior aparecia cortado ("nversas").
                const inicio = (i: Element) => nav.scrollLeft + i.getBoundingClientRect().left - nav.getBoundingClientRect().left - SETA
                const fim = nav.scrollWidth - nav.clientWidth, para = Math.min(inicio(aberto), fim)
                const ate = Math.max(0, ...[...nav.querySelectorAll('.item-menu')].map(inicio).filter(x => x <= para + 1))
                const cabe = inicio(aberto) + SETA + aberto.offsetWidth <= ate + nav.clientWidth - (ate < fim - 4 ? SETA : 0)
                // No fim da faixa não dava para rolar até o começo de um item, e o anterior ficava cortado ("ompanhamento").
                const proximo = Math.min(...[...nav.querySelectorAll('.item-menu')].map(inicio).filter(x => x >= fim))
                if (!cabe && para === fim && Number.isFinite(proximo)) folgar(Math.ceil(proximo - fim))
                nav.scrollLeft = cabe ? ate : para + folga
            }
            pontas()
        }
        const tamanhos = new ResizeObserver(mostrar)
        const olhar = () => { tamanhos.disconnect(); tamanhos.observe(nav); nav.querySelectorAll('.item-menu').forEach(i => tamanhos.observe(i)) }
        const itens = new MutationObserver(olhar)
        itens.observe(nav, { childList: true, subtree: true })
        olhar()
        nav.addEventListener('scroll', pontas, { passive: true })
        return () => { tamanhos.disconnect(); itens.disconnect(); nav.removeEventListener('scroll', pontas) }
    }, [faixa, ligada, tela])
}
