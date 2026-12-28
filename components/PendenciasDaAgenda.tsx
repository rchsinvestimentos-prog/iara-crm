'use client'

import { useCallback, useEffect, useState } from 'react'
import { useT } from '@/components/IdiomaProvider'
import type { Falta, Pendencia } from '@/lib/agenda/pendencias'

const FRASE: Record<Falta, string> = {
    incompleto: 'Os avisos deste horário pararam no meio. Confira com a paciente e no seu Google ou Apple Agenda.',
    naoAvisei: 'A paciente não recebeu a mensagem. Avise você, por favor.',
    ficouNaAntiga: 'Trocou de profissional, mas o compromisso continua no Google ou Apple Agenda da anterior. Apague lá.',
    naoGravei: 'Não entrou no seu Google ou Apple Agenda. Confira lá.',
    naoLi: 'O Google ou Apple Agenda não respondeu na hora de marcar. Confira se o horário está mesmo livre.',
    clinicaNaoSoube: 'A paciente mudou ou desmarcou, e o aviso não chegou no WhatsApp da clínica.',
    outras: 'Ela já tinha outros horários deste procedimento, e todos continuam marcados. Veja se algum deve sair.',
    trocou: 'A IARA entendeu como mudança de horário e tirou o anterior da agenda. Confira se era isso.',
    naoMarquei: 'A IARA combinou este horário e não conseguiu marcar. A paciente espera a sua resposta.',
}

/** O que falhou e a clínica resolve à mão. Sem nada pendente, não aparece. */
export default function PendenciasDaAgenda() {
    const { t, locale } = useT()
    const [lista, setLista] = useState<Pendencia[]>([]), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(0), [todas, setTodas] = useState(false)

    const buscar = useCallback(async () => {
        try {
            const r = await fetch('/api/calendario/pendencias')
            const dados = await r.json()
            if (!r.ok || !Array.isArray(dados)) throw new Error('resposta inesperada')
            setLista(dados); setErro('')
        } catch { setErro('Não consegui conferir as pendências da agenda. Atualize a página.') }
    }, [])
    useEffect(() => { buscar() }, [buscar])

    const resolvi = async (id: number) => {
        setOcupado(id)
        try {
            const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
            if (!r.ok && r.status !== 404) throw new Error('recusado')
            await buscar()
        } catch { setErro('Não consegui guardar agora. Tente de novo.') }
        setOcupado(0)
    }

    const quando = (p: Pendencia) => {
        const dia = new Date(`${p.data}T12:00:00Z`)
        return [isNaN(dia.getTime()) ? p.data : dia.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), p.horario].filter(Boolean).join(', ')
    }

    if (!lista.length && !erro) return null
    return (
        <section className="mb-4 rounded-2xl p-4 text-sm" style={{ border: '1px solid #E0665A', color: 'var(--text-primary)' }}>
            {lista.length > 0 && <h2 className="font-semibold text-base">{t('Precisa de você')} ({lista.length})</h2>}
            {erro && <p role="alert">{t(erro)}</p>}
            {(todas ? lista : lista.slice(0, 3)).map(p => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="flex-1 min-w-[220px]">
                        <b>{p.nome}</b>
                        <p style={{ color: 'var(--text-muted)' }}>{p.procedimento}. {quando(p)}</p>
                        {p.faltas.map(f => <p key={f}>{t(FRASE[f])}</p>)}
                    </div>
                    <a className="px-4 py-2.5 rounded-xl" style={{ border: '1px solid var(--border-default)' }} href={`https://wa.me/${p.telefone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">{t('Abrir WhatsApp')}</a>
                    <button className="btn-primary" disabled={!!ocupado} onClick={() => resolvi(p.id)}>{t('Já resolvi')}</button>
                </div>
            ))}
            {!todas && lista.length > 3 && <button className="underline py-2" onClick={() => setTodas(true)}>{t('Ver todas')}</button>}
        </section>
    )
}
