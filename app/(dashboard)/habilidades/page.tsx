'use client'

import { useEffect, useState } from 'react'
import {
    MessageSquare,
    Mic,
    Calendar,
    UserCheck,
    Instagram,
    FileText,
    Camera,
    Paintbrush,
    Lock,
    Check,
    Loader2,
    ArrowUpRight,
    Sparkles,
} from 'lucide-react'
import Link from 'next/link'
import { PLANO_UNICO } from '@/lib/planos'

interface Skill {
    nome: string
    descricao: string
    icon: React.ReactNode
    nivel: number
    slug?: string
}

// Plano único desde 10/11/2026: todas as habilidades fazem parte dele.
// A voz clonada saiu daqui porque é pacote à parte (lib/planos.ts).
const habilidades: { titulo: string; nivel: number; preco: string; cor: string; skills: Skill[] }[] = [
    {
        titulo: PLANO_UNICO.nome,
        nivel: 1,
        preco: `R$ ${PLANO_UNICO.precos.brl}/mês — tudo incluído`,
        cor: 'var(--destaque-texto)',
        skills: [
            { nome: 'Atendimento por Texto', descricao: 'Responde clientes via WhatsApp automaticamente', icon: <MessageSquare size={20} />, nivel: 1, slug: 'atendimento' },
            { nome: 'Atendimento por Áudio', descricao: 'Transcreve e responde áudios com IA', icon: <Mic size={20} />, nivel: 1, slug: 'audio' },
            { nome: 'Agendamento Automático', descricao: 'Agenda direto no Google Calendar', icon: <Calendar size={20} />, nivel: 1, slug: 'agendamento' },
            { nome: 'Acompanhamento', descricao: 'Lembrete 24h e 2h antes da consulta', icon: <UserCheck size={20} />, nivel: 1, slug: 'followup' },
            { nome: 'Mensagens do Instagram', descricao: 'Atende clientes pelo Instagram automaticamente', icon: <Instagram size={20} />, nivel: 1, slug: 'instagram' },
            { nome: '4 Idiomas', descricao: 'Atende em PT-BR, PT-PT, EN e ES', icon: <FileText size={20} />, nivel: 1 },
            { nome: 'Equipe / Multi-profissional', descricao: 'Cadastre profissionais com agendas próprias', icon: <Camera size={20} />, nivel: 1 },
            { nome: 'Multi-clínica', descricao: 'Gerencie múltiplas clínicas', icon: <Paintbrush size={20} />, nivel: 1 },
        ],
    },
]

export default function HabilidadesPage() {
    const [planoAtual, setPlanoAtual] = useState(1)
    const [nomeIA, setNomeIA] = useState('IARA')
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        fetch('/api/stats')
            .then(r => r.json())
            .then(data => {
                setPlanoAtual(data.plano || 1)
                setNomeIA(data.nomeIA || 'IARA')
            })
            .catch(console.error)
            .finally(() => setLoading(false))
    }, [])

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <Loader2 size={24} className="animate-spin text-destaque-texto" />
            </div>
        )
    }

    return (
        <div className="animate-fade-in max-w-5xl">
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                    Habilidades da {nomeIA}
                </h1>
                <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                    Tudo o que a {nomeIA} sabe fazer, incluído no seu plano. Ative cada habilidade abaixo.
                </p>
            </div>

            <div className="space-y-8">
                {habilidades.map((grupo) => {
                    const desbloqueado = planoAtual >= grupo.nivel
                    return (
                        <div key={grupo.nivel} className="animate-fade-in" style={{ animationDelay: `${(grupo.nivel - 1) * 0.1}s` }}>
                            {/* Cabeçalho do nível */}
                            <div className="flex items-center gap-3 mb-4">
                                <div
                                    className="w-10 h-10 rounded-2xl flex items-center justify-center text-white font-bold text-sm"
                                    style={{ backgroundColor: desbloqueado ? 'var(--destaque-fundo)' : 'var(--text-muted)', opacity: desbloqueado ? 1 : 0.4 }}
                                >
                                    {grupo.nivel}
                                </div>
                                <div>
                                    <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                        {nomeIA} {grupo.titulo}
                                    </h2>
                                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{grupo.preco}</p>
                                </div>
                                {desbloqueado ? (
                                    <span className="ml-auto text-[11px] font-semibold px-3 py-1 rounded-full" style={{ backgroundColor: `color-mix(in srgb, ${grupo.cor} 8.2%, transparent)`, color: grupo.cor }}>
                                        <Check size={12} className="inline mr-1" /> Ativo
                                    </span>
                                ) : (
                                    <Link
                                        href="/plano"
                                        className="ml-auto text-[11px] font-semibold px-4 py-2 rounded-xl text-white flex items-center gap-1.5 transition-all hover:-translate-y-0.5"
                                        style={{ background: `linear-gradient(135deg, ${grupo.cor}, color-mix(in srgb, ${grupo.cor} 80%, transparent))`, boxShadow: `0 4px 16px color-mix(in srgb, ${grupo.cor} 18.8%, transparent)` }}
                                    >
                                        <Sparkles size={12} /> Fazer Upgrade <ArrowUpRight size={11} />
                                    </Link>
                                )}
                            </div>

                            {/* Skills Grid */}
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                {grupo.skills.map((skill) => {
                                    const habilitada = planoAtual >= skill.nivel
                                    return (
                                        <Link
                                            key={skill.nome}
                                            href={habilitada && skill.slug ? `/habilidades/${skill.slug}` : '/plano'}
                                            className={`group relative backdrop-blur-xl rounded-2xl p-5 text-left transition-all duration-500 overflow-hidden ${habilitada
                                                ? 'hover:-translate-y-1 cursor-pointer'
                                                : 'opacity-60'
                                                }`}
                                            style={{
                                                backgroundColor: 'var(--bg-card)',
                                                border: habilitada ? `1px solid var(--border-default)` : '1px solid var(--border-subtle)',
                                            }}
                                        >
                                            {/* Glow on hover */}
                                            {habilitada && (
                                                <div className="absolute top-0 left-0 right-0 h-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-500" style={{ background: `linear-gradient(90deg, transparent, ${grupo.cor}, transparent)` }} />
                                            )}

                                            <div className="flex items-center gap-3 mb-2">
                                                <div
                                                    className="w-9 h-9 rounded-xl flex items-center justify-center"
                                                    style={{ backgroundColor: habilitada ? `color-mix(in srgb, ${grupo.cor} 8.2%, transparent)` : 'var(--bg-subtle)', color: habilitada ? grupo.cor : 'var(--text-muted)' }}
                                                >
                                                    {habilitada ? skill.icon : <Lock size={18} />}
                                                </div>
                                                <span className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{skill.nome}</span>
                                            </div>
                                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{skill.descricao}</p>

                                            {!habilitada && (
                                                <div className="mt-3 flex items-center gap-1.5">
                                                    <Lock size={10} style={{ color: 'var(--text-muted)' }} />
                                                    <span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                                                        Disponível no plano {grupo.titulo}
                                                    </span>
                                                </div>
                                            )}
                                        </Link>
                                    )
                                })}
                            </div>

                            {/* Upgrade CTA for locked levels */}
                            {!desbloqueado && (
                                <div className="mt-4 p-4 rounded-xl flex items-center justify-between" style={{ backgroundColor: `color-mix(in srgb, ${grupo.cor} 3.1%, transparent)`, border: `1px dashed color-mix(in srgb, ${grupo.cor} 18.8%, transparent)` }}>
                                    <div>
                                        <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                                            🔓 Desbloqueie {grupo.skills.length} habilidades com o plano {grupo.titulo}
                                        </p>
                                        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                                            {grupo.skills.map(s => s.nome).join(' • ')}
                                        </p>
                                    </div>
                                    <Link
                                        href="/plano"
                                        className="text-xs font-semibold px-4 py-2 rounded-lg text-white flex-shrink-0"
                                        style={{ backgroundColor: 'var(--destaque-fundo)' }}
                                    >
                                        Ver plano →
                                    </Link>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
