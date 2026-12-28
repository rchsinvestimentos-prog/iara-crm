'use client'

import type { CSSProperties } from 'react'
import { useT } from '@/components/IdiomaProvider'
import { faixaCerta, pontasDaFaixa } from '@/lib/agenda/calculo'

/**
 * Começo e fim de um horário, em dois campos de relógio.
 *
 * Grava sempre "08:00 às 18:00", o formato que a agenda e a IARA leem. O que
 * estava escrito à mão ("9h às 18h") aparece nos campos quando dá para ler;
 * quando não dá, o texto antigo fica à vista, com o aviso.
 */
export default function CampoFaixa({ rotulo, value, onChange, inputClassName, style }: {
    rotulo: string
    value: string
    onChange: (valor: string) => void
    inputClassName?: string
    style?: CSSProperties
}) {
    const { t } = useT()
    const texto = (value || '').trim()
    // Um dos lados ainda vazio enquanto a pessoa preenche.
    const parte = / às |^às | às$/.test(texto) ? /^(\d{2}:\d{2})?\s*às\s*(\d{2}:\d{2})?$/.exec(texto) : null
    const pontas = parte ? { de: parte[1] || '', ate: parte[2] || '' } : pontasDaFaixa(texto)
    const { de, ate } = pontas || { de: '', ate: '' }

    const mudar = (novoDe: string, novoAte: string) => onChange(novoDe || novoAte ? `${novoDe} às ${novoAte}` : '')
    const erro = !texto || faixaCerta(texto) ? ''
        : !pontas ? t('Está escrito "{texto}" e a agenda pode não entender. Escolha o começo e o fim.', { texto })
        : !de || !ate ? t('Preencha o começo e o fim')
        : faixaCerta(`${de} às ${ate}`) ? '' : t('O fim precisa ser depois do começo. Para fechar à meia-noite, use 00:00.')

    return (
        <div role="group" aria-label={rotulo}>
            <div className="flex items-center gap-2">
                <input type="time" aria-label={t('Começo')} value={de} onChange={e => mudar(e.target.value, ate)} className={inputClassName} style={style} />
                <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                <input type="time" aria-label={t('Fim')} value={ate} onChange={e => mudar(de, e.target.value)} className={inputClassName} style={style} />
            </div>
            {erro && <p role="alert" className="text-[11px] text-red-400 mt-1">{erro}</p>}
        </div>
    )
}
