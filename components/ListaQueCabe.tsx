'use client'
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/** O que fica preso no pé da tela (o botão "Marcar em", a faixa de aviso) não pode cobrir a última opção. */
const PE_PX = 76, TOPO_PX = 8, MINIMO_PX = 132

/**
 * A lista que abre embaixo de um botão. Não cabendo embaixo, abre para cima; não cabendo em nenhum dos dois, fica do lado
 * maior e rola por dentro. Dentro do quadro do painel a conta é com a altura do quadro. Fica dentro de um pai `relative`.
 */
export default function ListaQueCabe({ children, className = '', style, ...dados }: { children: ReactNode; className?: string; style?: CSSProperties; role?: string } & { [dado: `data-${string}`]: string | boolean }) {
    const no = useRef<HTMLDivElement>(null)
    const [onde, setOnde] = useState<{ cima: boolean; altura: number } | null>(null)
    useLayoutEffect(() => {
        const el = no.current, pai = el?.offsetParent
        if (!el || !pai) return
        const p = pai.getBoundingClientRect(), embaixo = window.innerHeight - p.bottom - PE_PX, emCima = p.top - TOPO_PX
        const cima = el.scrollHeight > embaixo && emCima > embaixo
        setOnde({ cima, altura: Math.max(MINIMO_PX, cima ? emCima : embaixo) })
    }, [children]) // a lista de nomes cresce e encolhe enquanto ela escreve
    return <div ref={no} {...dados} data-abre={onde?.cima ? 'cima' : 'baixo'} className={`absolute z-50 overflow-y-auto ${onde?.cima ? 'bottom-full mb-1' : 'top-full mt-1'} ${className}`} style={{ ...style, maxHeight: onde?.altura }}>{children}</div>
}
