'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Circle, ChevronRight, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useT } from '@/components/IdiomaProvider'
import { abrirLink, LINK_CRIADO } from '@/components/LinkDaCliente'

interface ChecklistItem {
    id: string
    titulo: string
    descricao: string
    /** Vazio = abre a janela do link da cliente, sem sair da tela. */
    link: string
    linkLabel: string
}

const CHECKLIST_ITEMS: ChecklistItem[] = [
    {
        id: 'dados',
        titulo: 'Os dados da clínica',
        descricao: 'Endereço, serviços e horários de atendimento',
        link: '/configuracoes',
        linkLabel: 'Preencher',
    },
    {
        id: 'link',
        titulo: 'O link para a cliente marcar',
        descricao: 'Ela escolhe o dia e a hora sozinha',
        link: '',
        linkLabel: 'Ver o link',
    },
    {
        id: 'secretaria',
        titulo: 'O jeito de falar da IARA',
        descricao: 'Se é mais séria, mais alegre, mais próxima',
        link: '/habilidades/atendimento',
        linkLabel: 'Escolher',
    },
    {
        id: 'conexoes',
        titulo: 'O WhatsApp da clínica',
        descricao: 'É por ele que a IARA conversa com as clientes',
        link: '/instancias',
        linkLabel: 'Conectar',
    },
    {
        id: 'contatos',
        titulo: 'Suas clientes',
        descricao: 'Traga da agenda do Google ou escreva uma por uma',
        link: '/contatos',
        linkLabel: 'Trazer',
    },
]

export interface OnboardingStatus {
    dados: boolean
    horarios?: boolean
    servicos?: boolean
    link: boolean
    /** a etapa 1 está preenchida, mas não foi a clínica que salvou */
    conferir?: boolean
    secretaria: boolean
    conexoes: boolean
    contatos: boolean
}

/** Quem lê é a tela Resumo, junto com o resto: chegando depois, esta lista empurrava o que já dava para tocar. */
export default function OnboardingChecklist({ status: lido }: { status: OnboardingStatus | null }) {
    const { t } = useT()
    const [criado, setCriado] = useState(false)
    const [collapsed, setCollapsed] = useState(false)
    useEffect(() => {
        const ouvir = () => setCriado(true)
        window.addEventListener(LINK_CRIADO, ouvir)
        return () => window.removeEventListener(LINK_CRIADO, ouvir)
    }, [])

    if (!lido) return null
    const status = criado ? { ...lido, link: true } : lido

    const preenchidas = CHECKLIST_ITEMS.filter(item => status[item.id as keyof OnboardingStatus]).map(item => item.id)
    const completedIds = preenchidas.filter(id => id !== 'dados' || !status.conferir)
    const total = CHECKLIST_ITEMS.length
    const done = completedIds.length
    const pct = Math.round((done / total) * 100)
    // Clínica antiga que já faz tudo por conversa não volta a ver a lista só por não ter o link: ele fica à mão na Agenda.
    const isAllDone = CHECKLIST_ITEMS.every(item => item.id === 'link' || preenchidas.includes(item.id))

    // Quando todas as etapas estão concluídas, oculta o checklist
    if (isAllDone) return null

    return (
        <div className="backdrop-blur-xl rounded-2xl overflow-hidden animate-fade-in" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
            {/* Header */}
            <button
                onClick={() => setCollapsed(prev => !prev)}
                className="w-full flex items-center gap-3 p-4 text-left"
            >
                <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1.5">
                        <Sparkles size={15} className="text-destaque-texto" />
                        <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {t('Primeiros passos — {done}/{total} concluídos', { done, total })}
                        </span>
                    </div>
                    {/* Progress bar */}
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--destaque-fundo), var(--destaque-escuro))' }}
                        />
                    </div>
                </div>
                <ChevronRight size={16} className={`transition-transform duration-200 ${collapsed ? '' : 'rotate-90'}`} style={{ color: 'var(--text-muted)' }} />
            </button>

            {/* Items */}
            {!collapsed && (
                <div className="px-4 pb-4 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                    {CHECKLIST_ITEMS.map((item) => {
                        const isDone = completedIds.includes(item.id)
                        const classe = 'w-full text-left flex items-center gap-3 p-3 rounded-xl transition-all duration-200 cursor-pointer', fundo = { backgroundColor: isDone ? 'transparent' : 'var(--bg-subtle)' }
                        const miolo = <>
                                <div className="flex-shrink-0">
                                    {isDone
                                        ? <CheckCircle2 size={19} className="text-green-500" />
                                        : <Circle size={19} style={{ color: 'var(--text-muted)' }} />
                                    }
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className={`text-sm font-medium ${isDone ? 'line-through' : ''}`} style={{ color: isDone ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
                                        {t(item.titulo)}
                                    </p>
                                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{t(item.id === 'dados' && status.conferir ? 'Já veio preenchido. Confira se está certo e salve.' : item.descricao)}</p>
                                </div>
                                {(!isDone || item.id === 'link') && (
                                    <span className="text-[11px] font-semibold text-destaque-texto flex-shrink-0 flex items-center gap-0.5">
                                        {t(item.linkLabel)} <ChevronRight size={11} />
                                    </span>
                                )}
                        </>
                        // Os horários moram na Agenda e os serviços numa aba de Configurar IARA: enquanto a etapa não acaba, cada um tem o seu caminho.
                        if (item.id === 'dados' && !isDone) return (
                            <div key={item.id} className="rounded-xl" style={fundo}>
                                <Link href={item.link} data-etapa={item.id} className={classe}>{miolo}</Link>
                                <div className="flex flex-wrap gap-2 px-3 pb-3">
                                    {([['horarios', 'Meus horários', '/agenda#horario'], ['servicos', 'Meus serviços', '/configuracoes?aba=servicos']] as const).map(([id, nome, para]) => (
                                        <Link key={id} href={para} data-falta={status[id] === false ? id : undefined} className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-[14px] font-semibold" style={{ border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                                            {status[id] === false ? <Circle size={15} aria-hidden /> : <CheckCircle2 size={15} className="text-green-500" aria-hidden />} {t(nome)}{status[id] === false ? `: ${t('falta')}` : ''}
                                        </Link>
                                    ))}
                                </div>
                            </div>
                        )
                        return item.link
                            ? <Link key={item.id} href={item.link} data-etapa={item.id} className={classe} style={fundo}>{miolo}</Link>
                            : <button key={item.id} type="button" onClick={() => abrirLink()} data-etapa={item.id} className={classe} style={fundo}>{miolo}</button>
                    })}
                </div>
            )}
        </div>
    )
}
