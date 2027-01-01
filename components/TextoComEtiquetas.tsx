'use client'

import { useRef, type CSSProperties } from 'react'
import { useT } from '@/components/IdiomaProvider'
import { etiqueta, paraGravar, paraTela } from '@/lib/etiquetas'

/** Texto de mensagem com as partes que a IARA preenche escritas como gente lê: [nome da cliente]. Os botões põem a etiqueta onde está o cursor. */
export default function TextoComEtiquetas({ valor, codigos, aoMudar, rows = 4, className, style, disabled, rotulo }: {
    valor: string; codigos: readonly string[]; aoMudar: (texto: string) => void; rows?: number; className?: string; style?: CSSProperties; disabled?: boolean; rotulo?: string
}) {
    const { t } = useT()
    const caixa = useRef<HTMLTextAreaElement>(null)
    const por = (codigo: string) => {
        const c = caixa.current
        if (!c) return
        const e = etiqueta(codigo, t), de = c.selectionStart, ate = c.selectionEnd
        aoMudar(paraGravar(c.value.slice(0, de) + e + c.value.slice(ate), codigos, t))
        requestAnimationFrame(() => { c.focus(); c.setSelectionRange(de + e.length, de + e.length) })
    }
    return <div>
        <textarea ref={caixa} rows={rows} aria-label={rotulo} disabled={disabled} className={className} style={style} value={paraTela(valor, codigos, t)} onChange={e => aoMudar(paraGravar(e.target.value, codigos, t))} />
        <div data-etiquetas className="flex flex-wrap items-center gap-2 mt-2">
            <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{t('A IARA preenche na hora. Toque para colocar no texto:')}</span>
            {codigos.map(c => <button key={c} type="button" disabled={disabled} data-etiqueta={c.slice(1, -1)} onClick={() => por(c)} className="px-3 min-h-[36px] rounded-full text-[12px] font-semibold cursor-pointer"
                style={{ border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>+ {etiqueta(c, t).slice(1, -1)}</button>)}
        </div>
    </div>
}
