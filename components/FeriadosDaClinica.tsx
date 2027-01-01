'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useBasico } from '@/components/Basico'
import { useT } from '@/components/IdiomaProvider'
import Faixa, { AlturaFirme, LugaresGuardados } from '@/components/Faixa'
import type { ProximosFeriados } from '@/lib/feriados'

type Dia = ProximosFeriados['dias'][number] & { semanaFechada: boolean }
type Lido = Omit<ProximosFeriados, 'dias'> & { hoje: string; dias: Dia[]; marcados?: number }
const nomeDoPais = (pais: string, locale: string) => new Intl.DisplayNames(locale, { type: 'region' }).of(pais) || pais
/** Avisa as outras partes da tela de que um feriado mudou. */
export const MUDOU = 'feriados-mudaram'
type T = ReturnType<typeof useT>['t']
const porExtenso = (d: string, locale: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const maiuscula = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
/** O que aconteceu, e quem já estava marcado. */
const oQueFicou = (t: T, dia: string, abre: boolean, marcados?: number) => [t(abre ? 'Salvo. Em {dia} a agenda fica aberta.' : 'Salvo. Em {dia} a agenda fica fechada.', { dia }),
    marcados === -1 ? t('Confira na agenda se já há alguém marcado neste dia.')
        : marcados ? t(marcados === 1 ? 'Já há um horário marcado neste dia, e ele continua. Combine com a cliente.' : 'Já há {n} horários marcados neste dia, e eles continuam. Combine com as clientes.', { n: marcados }) : ''].filter(Boolean).join(' ')
const caixa = { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }

/**
 * Os próximos feriados e o que a agenda faz em cada um. Grava na hora, sem o "Salvar" da tela: é uma decisão de um dia só.
 * `versao` muda quando "Atende feriados" é salvo, para a lista acompanhar.
 */
export default function FeriadosDaClinica({ versao, aoCarregar }: { versao?: unknown; /** a tela em volta só se mostra inteira: nada chega depois empurrando */ aoCarregar?: () => void }) {
    const { t, locale } = useT()
    const basico = useBasico() // quem tem só a agenda não abre Configurar IARA
    const [l, setL] = useState<Lido | null>(null), [erro, setErro] = useState(''), [dito, setDito] = useState(''), [ocupado, setOcupado] = useState(false)
    const [todos, setTodos] = useState(false), [data, setData] = useState(''), [nome, setNome] = useState('')

    const pronto = useRef(aoCarregar)
    useEffect(() => { pronto.current = aoCarregar })

    const pedir = useCallback(async (corpo?: object): Promise<Lido | null> => {
        setErro('')
        try {
            const r = await fetch('/api/calendario/feriados', corpo ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : undefined)
            const lido = await r.json()
            if (!r.ok || !Array.isArray(lido.dias)) { setErro(lido.error || 'Não consegui carregar os feriados agora.'); return null }
            setL(lido); return lido
        } catch { setErro('Sem conexão. Confira a internet e tente de novo.'); return null }
    }, [])
    useEffect(() => { pedir().then(() => pronto.current?.()) }, [pedir, versao])
    // A pergunta do alto da Agenda foi respondida: a lista acompanha.
    useEffect(() => { const ler = () => { pedir() }; window.addEventListener(MUDOU, ler); return () => window.removeEventListener(MUDOU, ler) }, [pedir])

    const mudar = async (d: string, abre: boolean, comNome = '') => {
        setOcupado(true); setDito('')
        const r = await pedir({ data: d, abre, nome: comNome })
        setOcupado(false)
        if (!r) return
        setDito(oQueFicou(t, porExtenso(d, locale), abre, r.marcados)); window.dispatchEvent(new Event(MUDOU))
        if (!abre) { setData(''); setNome('') }
    }

    return (
        <div data-feriados className="space-y-2">
            <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Próximos feriados')}</p>
            <AlturaFirme className="space-y-2">{l && !l.pais && <p data-sem-pais role="status" className="text-[12px]" style={{ color: 'var(--aviso-vermelho)' }}>{t('Não sei em que país fica a clínica, e por isso nenhum feriado fecha a agenda sozinho.')} {basico ? t('Peça para quem cuida do seu painel corrigir.') : <Link className="underline" href="/configuracoes?aba=clinica">{t('Preencher o endereço com o país')}</Link>}</p>}
            {l?.pais && !l.temLista && <p role="status" className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{t('Ainda não tenho os feriados deste país. Feche aqui embaixo os dias em que a clínica não abre.')}</p>}
            {l?.pais && l.temLista && <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{t('País da clínica: {pais}.', { pais: nomeDoPais(l.pais, locale) })} {!basico && <><Link className="underline" href="/configuracoes?aba=clinica">{t('Não é este?')}</Link> </>}{t('Nos dias fechados, a cliente não vê vaga e a IARA não oferece horário. Os feriados da sua cidade ou região você marca aqui embaixo.')}</p>}
            {l?.dias.some(d => d.pergunta) && <p data-sem-decisao role="status" className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Você ainda não disse se atende nos feriados, e por isso a agenda continua aberta neles. Responda dia por dia aqui, ou salve o horário com "Atende feriados" desligado para fechar todos.')}</p>}</AlturaFirme>
            {l && <div className="flex flex-wrap items-end gap-2">
                <label className="text-[12px] flex-1 min-w-[150px]" style={{ color: 'var(--text-secondary)' }}>{t('Fechar outro dia')}
                    <input type="date" min={l.hoje} value={data} onChange={e => setData(e.target.value)} className="block w-full mt-1 min-h-[44px] px-3 rounded-xl text-[14px]" style={caixa} /></label>
                <label className="text-[12px] flex-1 min-w-[150px]" style={{ color: 'var(--text-secondary)' }}>{t('Motivo (opcional)')}
                    <input value={nome} maxLength={60} onChange={e => setNome(e.target.value)} placeholder={t('Ex.: feriado da cidade')} className="block w-full mt-1 min-h-[44px] px-3 rounded-xl text-[14px]" style={caixa} /></label>
                <button type="button" data-fechar-dia className="min-h-[44px] px-4 rounded-xl text-[13px] font-semibold disabled:opacity-50" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }} disabled={ocupado || !data} onClick={() => mudar(data, false, nome)}>{t('Fechar este dia')}</button>
            </div>}
            {(todos ? l?.dias : l?.dias.slice(0, 4))?.map(d => (
                <AlturaFirme key={d.data}><div data-feriado={d.data} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2" style={caixa}>
                    <span className="flex-1 min-w-[180px] text-[13px]"><b className="first-letter:uppercase inline-block">{porExtenso(d.data, locale)}</b><br />
                        {(d.nacional ? t(d.nome) : d.nome) || t('Dia fechado por você')}. {d.semanaFechada ? t('A clínica já não abre neste dia da semana.') : t(d.pergunta ? 'Agenda aberta até você responder.' : d.abre ? 'Agenda aberta.' : 'Agenda fechada.')}</span>
                    {/* Os dois botões ficam sempre no mesmo lugar, e o escolhido fica marcado. */}
                    {(!d.semanaFechada || !d.nacional) && ([true, false] as const).map(abre => {
                        const escolhido = !d.pergunta && d.abre === abre
                        return <button key={String(abre)} type="button" aria-pressed={escolhido} className="min-h-[44px] px-4 rounded-xl text-[13px] font-semibold" style={escolhido ? { border: '1px solid var(--destaque-fundo)', backgroundColor: 'var(--destaque-fundo)', color: '#FFF' } : { border: '1px solid var(--border-default)' }}
                            disabled={ocupado} onClick={() => { if (!escolhido) mudar(d.data, abre) }}>{t(abre ? (d.nacional ? 'Neste eu trabalho' : 'Abrir de novo') : 'Fechar neste dia')}</button>
                    })}
                </div></AlturaFirme>
            ))}
            {!todos && (l?.dias.length ?? 0) > 4 && <button type="button" className="underline min-h-[44px] text-[13px]" style={{ color: 'var(--text-primary)' }} onClick={() => setTodos(true)}>{t('Ver todos ({n})', { n: l!.dias.length })}</button>}
            {dito && <Faixa data-feriado-salvo aoFechar={() => setDito('')}>✓ {dito}</Faixa>}
            {erro && <Faixa ruim aoFechar={() => setErro('')}>{t(erro)} <button type="button" className="underline min-h-[44px]" onClick={() => pedir()}>{t('Tentar de novo')}</button></Faixa>}
        </div>
    )
}

export type PerguntaDeFeriado = { data: string; nome: string; marcados: number | null }
/** Os feriados das próximas três semanas que esperam resposta. Sem resposta, o dia continua aberto. */
export function useFeriadosSemResposta(ligado = true) {
    const [perguntas, setPerguntas] = useState<PerguntaDeFeriado[]>([]), [falhou, setFalhou] = useState(false), [perguntarPais, setPais] = useState(false), [leu, setLeu] = useState(false)
    const ler = useCallback(async () => {
        try {
            const r = await fetch('/api/calendario/feriados'), l = await r.json()
            if (!r.ok || !Array.isArray(l.perguntas)) throw new Error(`respondeu ${r.status}`)
            setPerguntas(l.perguntas); setPais(l.perguntarPais === true); setFalhou(false)
        } catch (err) { console.error('[Feriados] não consegui ler as perguntas:', err); setFalhou(true) }
        setLeu(true)
    }, [])
    useEffect(() => {
        if (!ligado) return
        ler()
        window.addEventListener(MUDOU, ler)
        return () => window.removeEventListener(MUDOU, ler)
    }, [ligado, ler])
    return { perguntas, falhou, perguntarPais, leu: leu || !ligado }
}

/** "6 de janeiro é feriado. Você vai atender?", dentro de "Precisa de você". `aoResponder` recebe o que aconteceu, já na língua da tela. */
export function PerguntasDeFeriado({ perguntas, aoResponder }: { perguntas: PerguntaDeFeriado[]; aoResponder: (dito: string) => void }) {
    const { t, locale } = useT()
    const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('')
    const responder = async (d: PerguntaDeFeriado, abre: boolean) => {
        setOcupado(true); setErro('')
        try {
            const r = await fetch('/api/calendario/feriados', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: d.data, abre }) }), l = await r.json()
            if (!r.ok) throw new Error(`respondeu ${r.status}`)
            aoResponder(oQueFicou(t, porExtenso(d.data, locale), abre, l.marcados)); window.dispatchEvent(new Event(MUDOU))
        } catch (err) { console.error('[Feriados] não guardei a resposta:', err); setErro('Não consegui guardar agora. Tente de novo.') }
        setOcupado(false)
    }
    return <>
        <LugaresGuardados pronto={`✓ ${t('Respondido.')}`} itens={perguntas.map(d => ({ chave: d.data, item:
            <div data-pergunta-feriado={d.data} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <p className="flex-1 min-w-[220px]"><b>{t('{dia} é feriado ({nome}). Você vai atender?', { dia: maiuscula(porExtenso(d.data, locale)), nome: t(d.nome) })}</b>{' '}
                    {d.marcados === null ? t('Confira na agenda se já há alguém marcado neste dia.')
                        : d.marcados > 0 && t(d.marcados === 1 ? 'Já há um horário marcado neste dia: se você fechar, ele continua.' : 'Já há {n} horários marcados neste dia: se você fechar, eles continuam.', { n: d.marcados })}</p>
                <div className="flex gap-3">{[true, false].map(sim => <button key={String(sim)} type="button" data-atende={sim ? 'sim' : 'nao'} className="btn-primary" disabled={ocupado} onClick={() => responder(d, sim)}>{t(sim ? 'Sim' : 'Não')}</button>)}</div>
            </div>,
        }))} />
        {erro && <Faixa ruim aoFechar={() => setErro('')}>{t(erro)}</Faixa>}
    </>
}
