'use client'
// O que só aparece quando a IARA está dentro do quadro de um painel (ou numa aba aberta por ele). Ver lib/dentro.ts.
import { useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Lock } from 'lucide-react'
import { avisarAbas, avisarPainel, quemMostra, useTrocaDeTela, voltouDeUmQuadro, type Janelinha } from '@/lib/dentro'
import type { MotivoDaTrava } from '@/lib/moldura'
import { useBasico } from './Basico'
import { useT } from './IdiomaProvider'

const botaoCheio = { background: 'var(--active-bg)', color: 'var(--active-text)' }
const botaoVazio = { border: '1px solid var(--border-default)', color: 'var(--text-primary)' }
const CLASSE_BOTAO = 'px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px]'

export const FRASES: Record<MotivoDaTrava, string> = {
    'outra-clinica': 'Outra clínica foi aberta neste navegador, em outra aba. Para não gravar no lugar errado, esta tela parou.',
    'saiu': 'A entrada desta tela venceu.',
    'sem-ficha': 'Esta tela precisa ser aberta pelo menu do painel.',
}

/** Pede ao painel uma entrada nova. */
export function BotaoReabrir({ motivo }: { motivo: Parameters<typeof avisarPainel>[1] }) {
    const { t } = useT()
    const [pediu, setPediu] = useState(false)
    // Se o painel atender, o quadro recarrega antes disto. Se não, a pessoa precisa saber o que fazer.
    const [semResposta, setSemResposta] = useState(false)
    useEffect(() => {
        if (!pediu) return
        const r = setTimeout(() => { setSemResposta(true); setPediu(false) }, 5000)
        return () => clearTimeout(r)
    }, [pediu])
    return (
        <>
            <button type="button" disabled={pediu} className={CLASSE_BOTAO} style={{ ...botaoCheio, opacity: pediu ? 0.6 : 1 }}
                onClick={() => { setSemResposta(false); setPediu(true); avisarPainel('reabrir', motivo) }}>
                {pediu ? t('Abrindo...') : t('Abrir de novo')}
            </button>
            {semResposta && <p className="text-sm mt-4" style={{ color: 'var(--text-secondary)' }}>{t('Não abriu? Atualize a página do painel e toque em IARA no menu.')}</p>}
        </>
    )
}

export function TelaTravada({ motivo }: { motivo: MotivoDaTrava }) {
    const { t } = useT()
    return (
        <main data-pele="maison" data-travada={motivo} role="alert" className="min-h-screen grid place-items-center p-6 text-center">
            <div className="max-w-md">
                <Lock size={28} className="mx-auto mb-4" style={{ color: 'var(--destaque-texto)' }} />
                <h1 className="text-xl mb-3" style={{ color: 'var(--text-primary)' }}>{t('Abra a IARA de novo')}</h1>
                <p className="text-sm leading-relaxed mb-5" style={{ color: 'var(--text-secondary)' }}>{t(FRASES[motivo])}</p>
                <BotaoReabrir motivo={motivo} />
            </div>
        </main>
    )
}

/** Troca de tela pedida pelo menu do painel. Não desenha nada. */
export function TrocaDeTela() {
    const router = useRouter()
    useTrocaDeTela(usePathname() ?? '', useSearchParams().get('de'), !!useBasico(), para => router.replace(para))
    return null
}

/** As janelinhas de aviso, pergunta e copiar: dentro do quadro o Safari não mostra as do navegador. */
export function Janelinhas() {
    const { t } = useT()
    const [fila, setFila] = useState<Janelinha[]>([])
    const atual = fila[0]

    useEffect(() => {
        const entrar = (j: Janelinha) => setFila(f => [...f, j])
        const avisoDoNavegador = window.alert, copiarDoNavegador = window.prompt
        quemMostra(entrar)
        window.alert = texto => entrar({ tipo: 'aviso', texto: String(texto ?? ''), responder: () => { } })
        window.prompt = (texto, valor) => { entrar({ tipo: 'copiar', texto: String(texto ?? ''), valor: String(valor ?? ''), responder: () => { } }); return null }
        return () => { quemMostra(null); window.alert = avisoDoNavegador; window.prompt = copiarDoNavegador }
    }, [])

    if (!atual) return null
    const responder = (sim: boolean) => { atual.responder(sim); setFila(f => f.slice(1)) }
    return (
        <div data-pele="maison" data-janelinha={atual.tipo} role="alertdialog" aria-modal="true" aria-labelledby="janelinha-texto"
            className="fixed inset-0 z-[10000] grid place-items-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}
            onKeyDown={e => { if (e.key === 'Escape') responder(false) }}>
            <div className="w-full max-w-sm rounded-2xl p-6" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxShadow: 'var(--shadow-hover)' }}>
                <p id="janelinha-texto" className="text-sm leading-relaxed whitespace-pre-line break-words max-h-[60vh] overflow-y-auto">{t(atual.texto)}</p>
                {atual.tipo === 'copiar' && <input readOnly value={atual.valor} onFocus={e => e.target.select()} className="w-full mt-3 px-3 py-2 rounded-lg text-sm" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-input)' }} />}
                <div className="flex flex-wrap justify-end gap-2 mt-5">
                    {atual.tipo === 'pergunta' && <button type="button" className={CLASSE_BOTAO} style={botaoVazio} onClick={() => responder(false)}>{t(atual.botoes?.nao ?? 'Cancelar')}</button>}
                    <button key={fila.length} type="button" autoFocus className={CLASSE_BOTAO} style={botaoCheio} onClick={() => responder(true)}>{atual.tipo === 'pergunta' ? t(atual.botoes?.sim ?? 'Confirmar') : t('Entendi')}</button>
                </div>
            </div>
        </div>
    )
}

/** Na aba que o quadro abriu para o Google ou a Meta: o resultado aparece na tela; aqui, como voltar. */
export function AvisoDaAba() {
    const { t } = useT()
    const [veio, setVeio] = useState(false)
    useEffect(() => {
        if (!voltouDeUmQuadro()) return
        setVeio(true)
        avisarAbas('conectei')
    }, [])
    if (!veio) return null
    return (
        <div data-aviso-aba role="status" className="fixed bottom-4 left-4 right-4 z-[10000] mx-auto max-w-lg rounded-2xl p-4 flex flex-wrap items-center gap-3"
            style={{ background: 'var(--active-bg)', color: 'var(--active-text)', boxShadow: 'var(--shadow-hover)' }}>
            <p className="flex-1 min-w-[180px] text-sm">{t('Esta aba foi aberta pelo seu painel. Veja o resultado aqui, feche a aba e continue lá.')}</p>
            <button type="button" className={CLASSE_BOTAO} style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }} onClick={() => window.close()}>{t('Fechar esta aba')}</button>
        </div>
    )
}
