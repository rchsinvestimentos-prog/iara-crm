'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Building2, Bot, Clock, Sparkles, Star } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'
import { irAoTopo } from '@/components/ComecaNoTopo'
import { ONDE_CADASTRA } from '@/components/SinalSemPagamento'

const ConfiguracoesTool = dynamic(() => import('@/components/tools/ConfiguracoesTool'))
const AtendimentoTool = dynamic(() => import('@/components/tools/AtendimentoTool'))

const tabs = [
    { id: 'clinica', label: 'Clínica', icon: Building2, emoji: '🏥' },
    { id: 'horarios', label: 'Horários', icon: Clock, emoji: '🕐' },
    { id: 'secretaria', label: 'Secretária IA', icon: Bot, emoji: '🤖' },
    { id: 'servicos', label: 'Serviços', icon: Sparkles, emoji: '💅' },
    { id: 'avancado', label: 'Avançado', icon: Star, emoji: '⭐' },
] as const

type TabId = typeof tabs[number]['id']

export default function ConfiguracoesPage() {
    const { t } = useT()
    const [activeTab, setActiveTab] = useState<TabId>('clinica')
    // Quem vem de outra tela já cai na aba certa (/configuracoes?aba=servicos).
    useEffect(() => {
        const pedida = new URLSearchParams(window.location.search).get('aba')
        if (tabs.some(tab => tab.id === pedida)) setActiveTab(pedida as TabId)
    }, [])

    const abaAntes = useRef(activeTab)
    useLayoutEffect(() => { if (abaAntes.current !== activeTab && !window.location.hash) irAoTopo(); abaAntes.current = activeTab }, [activeTab])

    // O recado do sinal leva ao campo, na aba ao lado (components/SinalSemPagamento.tsx).
    const irParaPagamento = () => { window.history.replaceState(window.history.state, '', ONDE_CADASTRA); setActiveTab('avancado') }

    return (
        <div className="max-w-4xl">
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-principal tracking-tight">{t('Configurações')} ⚙️</h1>
                <p className="text-sm text-apagado mt-1">{t('Tudo em um só lugar — clínica, IARA, serviços e mais')}</p>
            </div>

            {/* ====== TABS ====== */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 mb-6 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)' }}>
                {tabs.map((tab) => {
                    const isActive = activeTab === tab.id
                    return (
                        <button
                            key={tab.id}
                            onClick={() => { if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname); setActiveTab(tab.id) }}
                            className="flex items-center gap-1.5 px-2 py-2.5 rounded-lg text-[13px] min-h-[44px] font-semibold whitespace-nowrap transition-all justify-center"
                            aria-pressed={isActive}
                            style={{
                                backgroundColor: isActive ? 'var(--destaque-fundo)' : 'transparent',
                                color: isActive ? '#fff' : 'var(--text-muted)',
                                boxShadow: isActive ? '0 2px 8px color-mix(in srgb, var(--destaque) 25%, transparent)' : 'none',
                            }}
                        >
                            <span className="text-sm">{tab.emoji}</span>
                            <span>{t(tab.label)}</span>
                        </button>
                    )
                })}
            </div>

            {/* ====== CONTEÚDO DAS TABS ====== */}
            {activeTab === 'clinica' && <ConfiguracoesTool section="clinica" />}
            {activeTab === 'horarios' && <ConfiguracoesTool section="horarios" />}
            {activeTab === 'secretaria' && <AtendimentoTool />}
            {activeTab === 'servicos' && <ConfiguracoesTool section="servicos" irParaPagamento={irParaPagamento} />}
            {activeTab === 'avancado' && <ConfiguracoesTool section="avancado" />}
        </div>
    )
}
