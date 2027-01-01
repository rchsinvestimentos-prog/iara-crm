'use client'
// Quanto entrou de sinal e quanto falta receber dos horários marcados: no Resumo e no alto da Agenda.

import { useEffect, useState } from 'react'
import { Wallet } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'
import type { AReceber as Conta } from '@/lib/agenda/sinal'

/** `versao` muda quando a agenda muda, e a conta é feita de novo. A caixa já nasce do tamanho certo: o número chega sem empurrar nada. */
export default function AReceber({ profissionalId, versao, className = '' }: { profissionalId?: string; versao?: unknown; className?: string }) {
    const { t, locale } = useT()
    const [conta, setConta] = useState<Conta | null>(null), [falhou, setFalhou] = useState(false)
    useEffect(() => {
        let vale = true
        fetch(`/api/calendario?resumo=receber${profissionalId ? `&profissionalId=${encodeURIComponent(profissionalId)}` : ''}`)
            .then(r => { if (!r.ok) throw new Error(`respondeu ${r.status}`); return r.json() })
            .then(c => { if (vale) { setConta(c); setFalhou(false) } })
            .catch(err => { console.error('[A receber]', err); if (vale) setFalhou(true) })
        return () => { vale = false }
    }, [profissionalId, versao])
    const dinheiro = (v: number) => v.toLocaleString(locale, { style: 'currency', currency: conta?.moeda || 'BRL' })
    const fora = conta && [
        conta.semPreco > 0 && t(conta.semPreco === 1 ? '1 horário é de serviço sem preço e ficou fora da conta.' : '{n} horários são de serviços sem preço e ficaram fora da conta.', { n: String(conta.semPreco) }),
        conta.sinalSemValor > 0 && t(conta.sinalSemValor === 1 ? '1 sinal está pago sem valor cadastrado e ficou fora da conta.' : '{n} sinais estão pagos sem valor cadastrado e ficaram fora da conta.', { n: String(conta.sinalSemValor) }),
        conta.minimo > 0 && t(conta.minimo === 1 ? '1 horário é de serviço "a partir de": o total pode ser maior.' : '{n} horários são de serviços "a partir de": o total pode ser maior.', { n: String(conta.minimo) }),
        // Sempre escrito: se só aparecesse com o primeiro sinal pago, a agenda descia uma linha debaixo do dedo.
        t('O sinal conta pelo valor que está no cadastro hoje.'),
    ].filter(Boolean).join(' ')
    return (
        <section data-a-receber={falhou ? 'falhou' : conta ? 'lido' : 'lendo'} aria-label={t('A receber')} className={`rounded-2xl px-4 py-3 min-h-[168px] sm:min-h-[104px] text-[14px] ${className}`} style={{ border: '1px solid var(--border-default)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
            <h2 className="font-semibold flex items-center gap-2 mb-1"><Wallet size={16} className="text-destaque-texto" aria-hidden /> {t('A receber')}</h2>
            {falhou ? <p role="alert">{t('Não consegui somar o que falta receber. Atualize a página.')}</p> : conta && (conta.horarios === 0
                ? <p style={{ color: 'var(--text-secondary)' }}>{t('Nenhum horário marcado de hoje em diante.')}</p>
                : <>
                    <div className="flex flex-wrap gap-x-8 gap-y-1">
                        <p><b data-falta className="text-[20px]">{dinheiro(conta.falta)}</b> {t('falta receber')}</p>
                        <p><b data-entrou className="text-[20px]">{dinheiro(conta.entrou)}</b> {t('já entrou de sinal')}</p>
                    </div>
                    <p style={{ color: 'var(--text-secondary)' }}>{t(conta.horarios === 1 ? '1 horário marcado de hoje em diante.' : '{n} horários marcados de hoje em diante.', { n: String(conta.horarios) })} {fora}</p>
                </>)}
        </section>
    )
}
