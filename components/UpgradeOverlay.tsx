'use client'

import Link from 'next/link'
import { Lock, Crown, ArrowRight, Check } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'

interface UpgradeOverlayProps {
    planoAtual: number
    planoMinimo: number
    nomeFeature: string
    descricao?: string
    /** Lista de benefícios que a cliente ganha ao fazer upgrade */
    beneficios?: string[]
    children: React.ReactNode
    /** 'section' = bloqueia seção inteira com blur, 'inline' = overlay compacto */
    variante?: 'section' | 'inline'
}

const TUDO_LIBERADO = true

const PLANO_NOMES: Record<number, string> = {
    1: 'Essencial',
    2: 'Pro',
    3: 'Premium',
}

const PLANO_CORES: Record<number, string> = {
    2: 'var(--segunda-texto)',
    3: 'var(--destaque-texto)',
}

const PLANO_PRECOS: Record<number, string> = {
    2: 'R$ 197',
    3: 'R$ 297',
}

// Benefícios padrão por plano (usados se nenhum for passado)
const BENEFICIOS_PADRAO: Record<number, string[]> = {
    2: [
        '12 vozes ultra realistas (ElevenLabs)',
        'Até 3 profissionais na equipe',
        'Mensagens do Instagram com IA',
        'Atendimento em 4 idiomas',
        '3.000 mensagens/mês',
    ],
    3: [
        'Clone da sua própria voz',
        'Profissionais ilimitados',
        'Multi-clínica',
        '2 WhatsApps conectados',
        '5.000 mensagens/mês',
    ],
}

export default function UpgradeOverlay({
    planoAtual,
    planoMinimo,
    nomeFeature,
    descricao,
    beneficios,
    children,
    variante = 'section',
}: UpgradeOverlayProps) {
    // Antes do return de baixo: hook não pode ficar depois de um return.
    const { t } = useT()
    // Plano único desde 10/11/2026: não existe plano maior para oferecer,
    // então nada fica trancado por nível. O componente continua aqui para
    // não mexer nas telas que o usam; o bloqueio abaixo não roda mais.
    void planoAtual
    if (TUDO_LIBERADO || planoAtual >= planoMinimo) {
        return <>{children}</>
    }

    const nomePlano = t(PLANO_NOMES[planoMinimo] || 'Pro')
    const corPlano = PLANO_CORES[planoMinimo] || 'var(--segunda-texto)'
    const precoPlano = PLANO_PRECOS[planoMinimo] || ''
    const listaBeneficios = beneficios || BENEFICIOS_PADRAO[planoMinimo] || []

    if (variante === 'inline') {
        return (
            <div style={{ position: 'relative' }}>
                <div style={{ opacity: 0.4, pointerEvents: 'none', filter: 'grayscale(0.3)' }}>
                    {children}
                </div>
                <div
                    style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 10,
                    }}
                >
                    <Link
                        href="/plano"
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '8px 16px',
                            borderRadius: 10,
                            background: `linear-gradient(135deg, ${corPlano}, color-mix(in srgb, ${corPlano} 86.7%, transparent))`,
                            color: '#fff',
                            fontSize: 14,
                            fontWeight: 600,
                            textDecoration: 'none',
                            boxShadow: `0 4px 15px color-mix(in srgb, ${corPlano} 25.1%, transparent)`,
                            transition: 'transform 0.2s',
                        }}
                    >
                        <Lock size={12} />
                        {t('Plano {nome}', { nome: nomePlano })}
                        <ArrowRight size={12} />
                    </Link>
                </div>
            </div>
        )
    }

    // variante = 'section'
    return (
        <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden' }}>
            {/* Conteúdo com blur — visível mas intocável */}
            <div
                style={{
                    filter: 'blur(3px)',
                    opacity: 0.5,
                    pointerEvents: 'none',
                    userSelect: 'none',
                }}
            >
                {children}
            </div>

            {/* Overlay glassmorphism */}
            <div
                style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 20,
                    background: 'rgba(255,255,255,0.75)',
                    backdropFilter: 'blur(6px)',
                    WebkitBackdropFilter: 'blur(6px)',
                    borderRadius: 18,
                    padding: '28px 24px',
                    textAlign: 'center',
                }}
            >
                {/* Ícone */}
                <div
                    style={{
                        width: 52,
                        height: 52,
                        borderRadius: 14,
                        background: `linear-gradient(135deg, color-mix(in srgb, ${corPlano} 12.5%, transparent), color-mix(in srgb, ${corPlano} 6.3%, transparent))`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: 12,
                    }}
                >
                    <Crown size={22} style={{ color: corPlano }} />
                </div>

                {/* Título */}
                <h4 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {t(nomeFeature)}
                </h4>
                <p style={{ margin: '0 0 14px', fontSize: 14, color: 'var(--text-secondary)', maxWidth: 320, lineHeight: 1.5 }}>
                    {descricao ? t(descricao) : t('Disponível no plano {plano}. Faça upgrade para desbloquear!', { plano: nomePlano })}
                </p>

                {/* Lista de benefícios */}
                {listaBeneficios.length > 0 && (
                    <div
                        style={{
                            background: 'rgba(255,255,255,0.9)',
                            borderRadius: 14,
                            padding: '14px 18px',
                            marginBottom: 16,
                            border: `1px solid color-mix(in srgb, ${corPlano} 12.5%, transparent)`,
                            textAlign: 'left',
                            maxWidth: 320,
                            width: '100%',
                        }}
                    >
                        <p style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700, color: corPlano, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                            ✨ {t('O que você ganha no {plano}', { plano: nomePlano })}
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {listaBeneficios.map((b, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <div
                                        style={{
                                            width: 18,
                                            height: 18,
                                            borderRadius: 6,
                                            background: `color-mix(in srgb, ${corPlano} 8.2%, transparent)`,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                        }}
                                    >
                                        <Check size={11} style={{ color: corPlano }} strokeWidth={3} />
                                    </div>
                                    <span style={{ fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.3 }}>{t(b)}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Badge do plano atual + preço */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                        {t('Seu plano:')} <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t(PLANO_NOMES[planoAtual] || 'Essencial')}</span>
                    </span>
                    {precoPlano && (
                        <>
                            <span style={{ color: 'var(--separator-text)' }}>•</span>
                            <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                                {nomePlano}: <span style={{ fontWeight: 700, color: corPlano }}>{t('{preco}/mês', { preco: precoPlano })}</span>
                            </span>
                        </>
                    )}
                </div>

                {/* CTA */}
                <Link
                    href="/plano"
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '12px 28px',
                        borderRadius: 12,
                        background: `linear-gradient(135deg, ${corPlano}, color-mix(in srgb, ${corPlano} 80%, transparent))`,
                        color: '#fff',
                        fontSize: 14,
                        fontWeight: 700,
                        textDecoration: 'none',
                        boxShadow: `0 6px 20px color-mix(in srgb, ${corPlano} 20.8%, transparent)`,
                        transition: 'all 0.2s',
                    }}
                >
                    <Crown size={16} />
                    {t('Fazer Upgrade para {plano}', { plano: nomePlano })}
                    <ArrowRight size={16} />
                </Link>
            </div>
        </div>
    )
}
