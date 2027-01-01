'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useT } from './IdiomaProvider'

const ID = 'faixas'
/** O canto das faixas, no pé da tela. Mais de uma ao mesmo tempo ficam empilhadas. */
function canto(): HTMLElement {
    const ja = document.getElementById(ID)
    if (ja) return ja
    const novo = document.createElement('div')
    novo.id = ID
    novo.dataset.pele = 'maison'
    novo.className = 'fixed bottom-4 left-4 right-4 z-[60] mx-auto max-w-lg flex flex-col gap-2 pointer-events-none !bg-transparent'
    document.body.appendChild(novo)
    return novo
}

/**
 * O aviso que aparece depois de um toque. Fica por cima, no pé da tela, e não empurra nada do que está na página. O bom some
 * sozinho; o ruim, e o que tem botão (`fica`), ficam até ela fechar.
 */
export default function Faixa({ children, ruim = false, fica = ruim, aoFechar, ...dados }: { children: ReactNode; ruim?: boolean; fica?: boolean; aoFechar: () => void } & { [dado: `data-${string}`]: string | boolean }) {
    const { t } = useT()
    const [onde, setOnde] = useState<HTMLElement | null>(null)
    const fechar = useRef(aoFechar)
    useEffect(() => { fechar.current = aoFechar })
    useEffect(() => { setOnde(canto()) }, [])
    useEffect(() => {
        if (fica) return
        const x = setTimeout(() => fechar.current(), 7000)
        return () => clearTimeout(x)
    }, [fica, children])
    if (!onde) return null
    return createPortal(
        <div data-faixa {...dados} role={ruim ? 'alert' : 'status'} className="pointer-events-auto flex items-start gap-2 rounded-2xl pl-4 pr-2 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card-solid, var(--bg-secondary))', color: 'var(--text-primary)', border: `1px solid ${ruim ? '#E0665A' : '#4FA77B'}`, boxShadow: '0 10px 30px rgba(0,0,0,0.25)' }}>
            <div className="flex-1 min-w-0 py-2 space-y-2 whitespace-pre-line max-h-[45vh] overflow-y-auto">{children}</div>
            <button type="button" aria-label={t('Fechar aviso')} onClick={aoFechar} className="w-11 h-11 shrink-0 grid place-items-center rounded-lg cursor-pointer"><X size={17} /></button>
        </div>, onde)
}

/** Guarda a maior altura que já teve: o que encolhe depois de um toque deixa o espaço, e o que vem embaixo não sobe. */
export function AlturaFirme({ children, className }: { children: ReactNode; className?: string }) {
    const no = useRef<HTMLDivElement>(null)
    useLayoutEffect(() => {
        const el = no.current
        if (!el) return
        const largura = el.offsetWidth
        // Girou o celular, ou mudou a janela: a altura de antes não vale mais.
        if (el.dataset.largura !== String(largura)) { el.style.minHeight = ''; el.dataset.largura = String(largura) }
        el.style.minHeight = `${el.offsetHeight}px`
    })
    return <div ref={no} className={className}>{children}</div>
}

/** Lista em que ninguém anda: quem sai deixa o lugar, com `pronto` escrito nele, até a tela ser aberta de novo. */
export function LugaresGuardados({ itens, pronto, vazio }: { itens: { chave: string; item: ReactNode }[]; pronto: ReactNode; /** só quando nunca houve item: surgindo depois do último, empurraria o resto */ vazio?: ReactNode }) {
    const [ordem, setOrdem] = useState<string[]>([])
    const novos = itens.filter(i => !ordem.includes(i.chave)).map(i => i.chave)
    if (novos.length) setOrdem([...ordem, ...novos])
    if (!ordem.length && !novos.length) return <>{vazio}</>
    return <>{[...ordem, ...novos].map(chave => {
        const i = itens.find(x => x.chave === chave)
        return <AlturaFirme key={chave}>{i ? i.item : <p data-lugar-guardado className="py-3 text-sm" style={{ color: 'var(--text-muted)' }}>{pronto}</p>}</AlturaFirme>
    })}</>
}
