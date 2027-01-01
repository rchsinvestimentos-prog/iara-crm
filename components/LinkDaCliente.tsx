'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, Copy, ExternalLink, Link2, Loader2, X } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'
import { conferir } from '@/lib/dentro'

// O link em que a cliente marca horário só existe depois de haver quem atende, e nada dizia isso: quem trabalha sozinha
// levou mais de vinte toques até ele (01/01/2027). Aqui é um toque, de qualquer tela.

const ABRIR = 'iara-link'
/** `sozinho` = terminou uma parte do cadastro: só aparece se o link ainda falta e o resto já está pronto. */
export const abrirLink = (sozinho = false) => window.dispatchEvent(new CustomEvent(ABRIR, { detail: { sozinho } }))

/** O botão que fica à mão: no alto da Agenda e nos primeiros passos. */
export function BotaoDoLink({ className = '' }: { className?: string }) {
    const { t } = useT()
    return <button type="button" data-botao-do-link onClick={() => abrirLink()} className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-[12px] font-semibold cursor-pointer ${className}`}
        style={{ border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}><Link2 size={14} /> {t('Link da cliente')}</button>
}

/** Copiar com largura fixa: a resposta aparece dentro do próprio botão, e "Abrir" não sai do lugar. */
export function CopiarEAbrir({ url }: { url: string }) {
    const { t } = useT()
    const [copiou, setCopiou] = useState<boolean | null>(null)
    useEffect(() => { setCopiou(null) }, [url])
    const copiar = async () => {
        try { await navigator.clipboard.writeText(url); setCopiou(true) } catch { setCopiou(false) }
    }
    const caixa = 'inline-flex items-center justify-center gap-2 px-3 min-h-[44px] rounded-xl text-sm cursor-pointer', borda = { border: '1px solid var(--border-default)' }
    return <>
        <div className="grid grid-cols-2 gap-2">
            <button type="button" data-copiar className={caixa} style={borda} onClick={copiar}>{copiou ? <Check size={15} /> : <Copy size={15} />}{t(copiou ? 'Copiado' : 'Copiar')}</button>
            <a className={caixa} style={borda} href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />{t('Abrir')}</a>
        </div>
        <p role="status" className="text-[13px] min-h-[38px]" style={{ color: 'var(--text-secondary)' }}>{copiou === false ? t('O navegador não deixou copiar. Segure o dedo no link e escolha Copiar.') : copiou ? t('Agora é só colar na conversa ou na bio do Instagram.') : ''}</p>
    </>
}

type Lido = { quemAtende: string; faltaHorario: string | null; profissionais: { nome: string; noAplicativo: boolean; link: string }[]; procedimentos: { noAplicativo: boolean }[] }

/** Mora no alto do painel, uma vez só. Quem chama é `abrirLink`. */
export default function LinkDaCliente() {
    const { t } = useT()
    const [aberto, setAberto] = useState(false), [d, setD] = useState<Lido | null>(null), [erro, setErro] = useState('')
    const [nome, setNome] = useState(''), [ocupado, setOcupado] = useState(false), [novo, setNovo] = useState(''), [origem, setOrigem] = useState('')

    const ler = useCallback(async (sozinho: boolean) => {
        try {
            const r = await fetch('/api/aplicativo'), l = await r.json().catch(() => null)
            if (!r.ok || !l) throw new Error(l?.error || '')
            const lido: Lido = l, pronta = !lido.faltaHorario && lido.procedimentos.some(p => p.noAplicativo), temLink = lido.profissionais.some(p => p.noAplicativo && p.link)
            if (sozinho && (!pronta || temLink)) return
            setD(lido); setNome(lido.quemAtende); setAberto(true)
        } catch (err) {
            console.error('[Link] não consegui ler o aplicativo:', err)
            // Ninguém pediu: fica quieto, e o botão do link continua na Agenda.
            if (!sozinho) setErro((err as Error).message || 'Não consegui abrir agora. Tente de novo.')
        }
    }, [])
    useEffect(() => {
        setOrigem(location.origin)
        const ouvir = (e: Event) => {
            const sozinho = (e as CustomEvent<{ sozinho: boolean }>).detail?.sozinho === true
            setD(null); setErro(''); setNovo('')
            if (!sozinho) setAberto(true)
            ler(sozinho)
        }
        window.addEventListener(ABRIR, ouvir)
        return () => window.removeEventListener(ABRIR, ouvir)
    }, [ler])
    useEffect(() => {
        if (!aberto) return
        const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
        window.addEventListener('keydown', tecla)
        return () => window.removeEventListener('keydown', tecla)
    }, [aberto])
    if (!aberto) return null

    const criar = async () => {
        setOcupado(true); setErro('')
        try {
            const r = await fetch('/api/aplicativo', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ euAtendo: { nome } }) }), l = await r.json().catch(() => ({}))
            if (!r.ok || !l.slug) setErro(l.error || 'Não consegui criar o link agora. Tente de novo.')
            else { setNovo(l.slug); window.dispatchEvent(new Event(LINK_CRIADO)); void conferir() }
        } catch (err) { console.error('[Link] criar:', err); setErro('Sem conexão. Confira a internet e tente de novo.') }
        setOcupado(false)
    }
    const slug = novo || d?.profissionais.find(p => p.noAplicativo && p.link)?.link || '', ninguem = d?.profissionais.length === 0
    const faltam = d && [d.faltaHorario && (['Preencher o horário de atendimento', '/agenda#horario'] as const), !d.procedimentos.some(p => p.noAplicativo) && (['Cadastrar um serviço', '/configuracoes?aba=servicos'] as const)].filter(f => !!f)
    const linha = { border: '1px solid var(--border-default)', color: 'var(--text-primary)' }
    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
            <div data-link-da-cliente role="dialog" aria-modal="true" aria-labelledby="link-titulo" className="w-full max-w-md rounded-2xl p-5 space-y-3 max-h-[90dvh] overflow-y-auto text-sm" style={{ backgroundColor: 'var(--bg-card-solid, var(--bg-secondary))', color: 'var(--text-primary)' }}>
                <div className="flex items-start justify-between gap-3">
                    <h2 id="link-titulo" className="text-base font-bold pt-2">{t(slug ? 'O link para a cliente marcar' : 'Criar o link para a cliente marcar')}</h2>
                    <button type="button" aria-label={t('Fechar')} onClick={() => setAberto(false)} className="w-11 h-11 -mr-2 grid place-items-center rounded-lg cursor-pointer"><X size={18} /></button>
                </div>
                {!d && !erro && <p role="status" className="py-6 flex justify-center"><Loader2 className="animate-spin" aria-label={t('Carregando')} /></p>}
                {slug ? <>
                    {novo && <p role="status" data-link-criado>✓ {t('Pronto. Você já aparece para a cliente marcar.')}</p>}
                    <code className="block break-all py-1 select-all">{origem}/a/{slug}</code>
                    <CopiarEAbrir url={`${origem}/a/${slug}`} />
                </> : d && <>
                    {ninguem ? <>
                        <p>{t('Falta dizer quem atende. Se é você, um toque resolve.')}</p>
                        <label className="block">{t('Seu nome, como a cliente vai ver')}<input data-nome-dela className="input-field mt-1" value={nome} maxLength={200} onChange={e => { setNome(e.target.value); setErro('') }} /></label>
                    </> : <p>{t('Já há quem atende: {nome}. Falta só criar o link.', { nome: d.profissionais.find(p => p.noAplicativo)?.nome || d.profissionais[0].nome })}</p>}
                    <p role="alert" className="min-h-[20px]" style={{ color: 'var(--aviso-vermelho)' }}>{erro && t(erro)}</p>
                    <button type="button" data-eu-atendo disabled={ocupado} onClick={criar} className="w-full min-h-[48px] px-4 rounded-xl font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>{t(ninguem ? 'Eu mesma atendo' : 'Criar o link')}</button>
                    {ninguem && <Link href="/equipe" onClick={() => setAberto(false)} className="w-full min-h-[44px] px-4 rounded-xl flex items-center justify-center" style={linha}>{t('Tenho equipe: cadastrar quem atende')}</Link>}
                </>}
                {!d && erro && <><p role="alert">{t(erro)}</p><button type="button" className="min-h-[44px] px-4 rounded-xl" style={linha} onClick={() => { setErro(''); ler(false) }}>{t('Tentar de novo')}</button></>}
                {!!faltam?.length && <div data-falta-para-o-link className="space-y-2 pt-3" style={{ borderTop: '1px solid var(--border-default)' }}>
                    <p>{t('Para ela conseguir marcar, ainda falta:')}</p>
                    {faltam.map(([rotulo, para]) => <Link key={para} href={para} onClick={() => setAberto(false)} className="w-full min-h-[44px] px-4 rounded-xl flex items-center" style={linha}>{t(rotulo)}</Link>)}
                </div>}
            </div>
        </div>
    )
}

/** Quem mostra a equipe ou o link relê quando ele nasce. */
export const LINK_CRIADO = 'iara-link-criado'
