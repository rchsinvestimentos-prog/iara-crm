'use client'

import { Check } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'

/** "Ter a sex", "Seg, qua e sex": os dias de semana em que a clínica abre de verdade, para o rótulo do horário. */
export function diasQueAbrem(fechados: number[], locale: string, t: (texto: string, v?: Record<string, string>) => string, tamanho: 'short' | 'long' = 'short'): string {
    const abertos = [1, 2, 3, 4, 5].filter(d => !fechados.includes(d))
    if (!abertos.length) return t('nenhum dia de semana')
    const nomes = abertos.map(d => new Date(2023, 0, 1 + d).toLocaleDateString(locale, { weekday: tamanho }).replace('-feira', '').replace('.', ''))
    const seguidos = abertos.length > 2 && abertos[abertos.length - 1] - abertos[0] === abertos.length - 1
    const texto = seguidos ? t('{a} a {b}', { a: nomes[0], b: nomes[nomes.length - 1] }) : new Intl.ListFormat(locale, { type: 'conjunction' }).format(nomes)
    return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/**
 * De segunda a sexta, em que dias a clínica abre. Guarda os fechados (1 = segunda … 5 = sexta), que é o que a agenda, o
 * link da cliente e a IARA leem (lerDiasFechados). A mesma peça nas três telas que mexem no horário.
 */
export default function DiasDaSemana({ fechados, onChange, iaraCala = false }: { fechados: number[]; onChange: (fechados: number[]) => void; /** calaNoDiaFechado */ iaraCala?: boolean }) {
    const { t, locale } = useT()
    return (
        <div role="group" aria-label={t('Dias de semana em que a clínica abre')} data-dias-da-semana>
            <p className="text-[12px] mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t('Dias de semana em que a clínica abre')}</p>
            <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map(d => {
                    const abre = !fechados.includes(d)
                    // 1/1/2023 foi domingo
                    const nome = new Date(2023, 0, 1 + d).toLocaleDateString(locale, { weekday: 'long' }).replace('-feira', '')
                    return (
                        <button key={d} type="button" role="checkbox" aria-checked={abre} onClick={() => onChange(abre ? [...fechados, d].sort() : fechados.filter(x => x !== d))}
                            className="min-h-[44px] px-3 rounded-xl text-[13px] font-medium capitalize flex items-center gap-1.5 cursor-pointer"
                            style={abre ? { backgroundColor: 'var(--destaque-fundo)', border: '1px solid var(--destaque-fundo)', color: '#FFF' } : { border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                            {abre && <Check size={14} aria-hidden />}{nome}
                        </button>
                    )
                })}
            </div>
            {fechados.length > 0 && <p role="status" className="text-[12px] mt-1.5" style={{ color: 'var(--text-secondary)' }}>{t('Nos dias desmarcados a cliente não vê vaga e a IARA não oferece horário.')}{iaraCala && ` ${t('Nesses dias ela também não responde às mensagens, porque a opção de ficar sempre ligada está desligada.')}`}</p>}
        </div>
    )
}
