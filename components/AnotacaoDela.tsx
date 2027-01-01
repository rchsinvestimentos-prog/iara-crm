'use client'
// A alergia e a observação de quem está só na agenda (lib/agenda/anotacoes.ts): na janela dela e, se foi juntada, na ficha.

import { useState } from 'react'
import { Edit, Loader2, Save } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'

/** A mesma faixa em todo lugar onde a alergia aparece. */
export function FaixaDeAlergia({ alergias, className = '' }: { alergias: string[]; className?: string }) {
    const { t } = useT()
    return alergias.length > 0 && <div data-alergia role="note" className={`text-left text-[14px] ${className}`} style={{ backgroundColor: '#B42318', color: '#FFF' }}>
        <b className="text-[15px]">{t('ALERGIA')}</b>
        {alergias.map(a => <p key={a}>{a}</p>)}
    </div>
}

/** `notas` null = não deu para ler o que já existe: sem saber, não deixa escrever por cima. */
export default function AnotacaoDela({ agendamentoId, nome, notas, onSalvo }: { agendamentoId: string; nome: string; notas: string | null; onSalvo: (notas: string) => void }) {
    const { t } = useT()
    const [texto, setTexto] = useState<string | null>(null), [erro, setErro] = useState(''), [salvando, setSalvando] = useState(false), [salvo, setSalvo] = useState(false)
    const salvar = async () => {
        setSalvando(true); setErro('')
        try {
            const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agendamentoId, notasDela: texto, antes: notas }) })
            const d = await r.json().catch(() => ({}))
            if (!r.ok || d.ok !== true) throw new Error(d.error || '')
            setTexto(null); setSalvo(true); onSalvo(d.notas)
        } catch (err) {
            console.error('[Clientes] anotação de quem está só na agenda:', err)
            setErro(err instanceof TypeError || !(err as Error).message ? 'Não consegui salvar a anotação. Tente de novo.' : (err as Error).message)
        }
        setSalvando(false)
    }
    return (
        <section data-anotacao-dela className="rounded-xl px-3 py-3 text-left text-[14px] space-y-2" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
            <h3 className="font-bold">{t('Alergias e anotações de {nome}', { nome })}</h3>
            {notas === null ? <p role="alert">{t('Não consegui ler as anotações de {nome}. Pode haver uma alergia escrita. Atualize a página.', { nome })}</p>
                : texto === null ? <>
                    <p className="whitespace-pre-wrap" style={notas ? undefined : { color: 'var(--text-secondary)' }}>{notas || t('Nada anotado ainda.')}</p>
                    {salvo && <p role="status" style={{ color: 'var(--text-secondary)' }}>{t('Anotação salva.')}</p>}
                    <button type="button" data-anotar onClick={() => { setTexto(notas); setSalvo(false) }} className="min-h-[44px] px-4 rounded-xl font-semibold cursor-pointer inline-flex items-center gap-2" style={{ border: '1px solid var(--border-default)' }}><Edit size={16} /> {t(notas ? 'Mudar a anotação' : 'Anotar alergia ou observação')}</button>
                </> : <>
                    <textarea autoFocus value={texto} onChange={e => setTexto(e.target.value)} rows={4} maxLength={5000} aria-label={t('Alergias e anotações de {nome}', { nome })} placeholder={t('Exemplo: alergia a lidocaína')} className="input-field w-full text-[16px]" />
                    <p style={{ color: 'var(--text-secondary)' }}>{t('A frase com a palavra "alergia" aparece em vermelho aqui e no horário dela.')}</p>
                    {erro && <p role="alert" style={{ color: '#B42318' }}>{t(erro)}</p>}
                    <div className="flex flex-wrap gap-2">
                        <button type="button" data-salvar-anotacao disabled={salvando} onClick={salvar} className="min-h-[44px] px-4 rounded-xl font-semibold cursor-pointer inline-flex items-center gap-2" style={{ background: 'var(--destaque-fundo)', color: '#FFF' }}>{salvando ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} {t('Salvar')}</button>
                        <button type="button" disabled={salvando} onClick={() => { setTexto(null); setErro('') }} className="min-h-[44px] px-4 rounded-xl font-semibold cursor-pointer" style={{ border: '1px solid var(--border-default)' }}>{t('Cancelar')}</button>
                    </div>
                </>}
        </section>
    )
}
