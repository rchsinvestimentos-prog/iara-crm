'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useT } from '@/components/IdiomaProvider'

export const ONDE_CADASTRA = '/configuracoes?aba=avancado#formas-de-pagamento'

/** Os procedimentos que pedem sinal sem a clínica ter dito como pagar. `falhou` = não deu para conferir; o acesso só de agenda não cobra sinal. */
export function useSinalSemPagamento(ligado = true): { falta: string[]; falhou: boolean; leu: boolean } {
    const [r, setR] = useState({ falta: [] as string[], falhou: false, leu: false })
    useEffect(() => {
        if (!ligado) return
        fetch('/api/calendario/sinal').then(async x => {
            if (x.status === 403) { setR(antes => ({ ...antes, leu: true })); return }
            const lido = await x.json()
            if (!x.ok || !Array.isArray(lido.falta)) throw new Error(`respondeu ${x.status}`)
            setR({ falta: lido.falta, falhou: false, leu: true })
        }).catch(err => { console.error('[Sinal] não consegui conferir as formas de pagamento:', err); setR({ falta: [], falhou: true, leu: true }) })
    }, [ligado])
    return r
}

/** O recado, o mesmo em todo lugar. Com `aoIr`, quem chama leva até o campo. */
export function AvisoDoSinal({ falta, aoIr, rotulo }: { falta: string[]; aoIr?: () => void; rotulo?: string }) {
    const { t } = useT()
    if (!falta.length) return null
    return (
        <div data-sinal-sem-pagamento role="status" className="flex flex-wrap items-center gap-3 py-3 text-[13px]" style={{ color: 'var(--text-primary)' }}>
            <div className="flex-1 min-w-[220px]">
                <b>{t('Você pede sinal, mas a cliente não vê como pagar.')}</b>
                <p>{t('Falta cadastrar a forma de pagamento. Pedem sinal: {nomes}.', { nomes: falta.slice(0, 4).join(', ') + (falta.length > 4 ? '…' : '') })}</p>
            </div>
            {aoIr ? <button type="button" className="btn-primary" onClick={aoIr}>{t(rotulo || 'Cadastrar a forma de pagamento')}</button>
                : <Link className="btn-primary" href={ONDE_CADASTRA}>{t('Cadastrar a forma de pagamento')}</Link>}
        </div>
    )
}
