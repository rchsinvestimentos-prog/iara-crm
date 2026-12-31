'use client'

import { useState, useEffect, Suspense } from 'react'
import { signIn, signOut } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { Sparkles, ArrowRight, Eye, EyeOff, AlertCircle } from 'lucide-react'
import { IdiomaProvider, useT } from '@/components/IdiomaProvider'

const ADMIN_HOSTS = ['adm.iara.click', 'admin.iara.click']
function isAdminDomain() {
    if (typeof window === 'undefined') return false
    return ADMIN_HOSTS.some(h => window.location.hostname === h)
}

function LoginContent() {
    const { t } = useT()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [showPassword, setShowPassword] = useState(false)
    const [error, setError] = useState('')
    const [resetMode, setResetMode] = useState(false)
    const [resetEmail, setResetEmail] = useState('')
    const [resetSent, setResetSent] = useState(false)
    const [resetLoading, setResetLoading] = useState(false)
    const searchParams = useSearchParams()

    // Auto-login por token (impersonação ou magic link de reset/profissional)
    useEffect(() => {
        const impersonateToken = searchParams.get('impersonateToken')
        const magicToken = searchParams.get('magicToken')
        if (!impersonateToken && !magicToken) return

        setLoading(true)
        // Primeiro faz logout da sessão atual, depois loga com o token
        signOut({ redirect: false }).then(() => {
            signIn('credentials', {
                ...(impersonateToken ? { impersonateToken } : {}),
                ...(magicToken ? { magicToken } : {}),
                redirect: false,
            }).then((result) => {
                if (result?.ok) {
                    // Magic link → pede nova senha após login
                    const dest = isAdminDomain() ? '/admin' : '/dashboard'
                    window.location.href = (magicToken || impersonateToken)
                        ? `${dest}?trocarSenha=1`
                        : dest
                } else {
                    setError('Link inválido ou expirado. Solicite um novo.')
                    setLoading(false)
                }
            })
        })
    }, [searchParams])

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        setError('')

        try {
            const result = await signIn('credentials', {
                email,
                password,
                redirect: false,
            })

            if (result?.error) {
                setError('E-mail ou senha incorretos')
                setLoading(false)
                return
            }

            // Login bem-sucedido — redirecionar
            window.location.href = isAdminDomain() ? '/admin' : '/dashboard'
        } catch {
            setError('Erro ao conectar. Tente novamente.')
            setLoading(false)
        }
    }

    return (
        <div data-pele="maison" className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
            {/* Noise overlay */}
            <div className="noise-overlay" />

            {/* Animated gradient orbs */}
            <div className="fixed top-[-20%] right-[-10%] w-[600px] h-[600px] bg-destaque/8 rounded-full blur-[160px] animate-float" />
            <div className="fixed bottom-[-20%] left-[-10%] w-[500px] h-[500px] bg-forte/12 rounded-full blur-[140px] animate-float" style={{ animationDelay: '-2s' }} />
            <div className="fixed top-[40%] left-[30%] w-[300px] h-[300px] bg-segunda/5 rounded-full blur-[120px] animate-float" style={{ animationDelay: '-4s' }} />

            {/* Grid pattern */}
            <div className="fixed inset-0 opacity-[0.015]" style={{
                backgroundImage: `linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)`,
                backgroundSize: '60px 60px'
            }} />

            <div className="w-full max-w-md relative z-10 animate-fade-in">
                {/* Logo */}
                <div className="text-center mb-8">
                    <div className="relative inline-block">
                        <div className="w-24 h-24 rounded-2xl mx-auto mb-5 overflow-hidden shadow-2xl shadow-destaque/20 border border-white/10">
                            <img src="/iara-avatar.png" alt="IARA" className="w-full h-full object-cover" />
                        </div>
                        <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-green-400 border-2 border-cartao shadow-[0_0_10px_rgba(74,222,128,0.5)]" />
                    </div>
                    <h1 className="text-3xl font-bold text-principal tracking-tight mb-2">
                        {t('Bem-vinda à')} <span className="font-serif font-bold" style={{ background: 'linear-gradient(135deg, var(--destaque-texto), var(--destaque))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>IARA</span>
                    </h1>
                    <p className="text-sm text-apagado">
                        {t('Acesse o painel da sua clínica')}
                    </p>
                </div>

                {/* Card */}
                <div className="bg-[var(--bg-card)] backdrop-blur-xl rounded-2xl border border-linha p-8 shadow-[var(--shadow-glass)]">
                    <form onSubmit={handleLogin} className="space-y-5">
                        <div>
                            <label className="text-sm font-medium text-apagado mb-2 block">
                                {t('E-mail')}
                            </label>
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder={t('seu@email.com')}
                                className="input-field"
                                required
                            />
                        </div>

                        <div>
                            <label className="text-sm font-medium text-apagado mb-2 block">
                                {t('Senha')}
                            </label>
                            <div className="relative">
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="input-field pr-10"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-secundario hover:text-apagado transition-colors"
                                >
                                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                </button>
                            </div>
                            <div className="text-right mt-1">
                                <button
                                    type="button"
                                    onClick={() => { setResetMode(true); setResetEmail(email); setResetSent(false) }}
                                    className="text-xs text-apagado hover:text-destaque-texto transition-colors"
                                >
                                    {t('Esqueci minha senha')}
                                </button>
                            </div>
                        </div>

                        {error && (
                            <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-red-400 text-sm">
                                <AlertCircle size={16} className="shrink-0" />
                                {t(error)}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-destaque-fundo to-destaque-escuro text-white font-semibold py-3.5 rounded-xl transition-all duration-300 hover:shadow-[0_8px_30px_color-mix(in_srgb,var(--destaque)_30%,transparent)] hover:-translate-y-0.5 disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
                        >
                            {loading ? (
                                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            ) : (
                                <>
                                    {t('Entrar')}
                                    <ArrowRight size={16} />
                                </>
                            )}
                        </button>
                    </form>
                </div>

                {/* Reset Password Modal */}
                {resetMode && (
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setResetMode(false)}>
                        <div className="w-full max-w-sm bg-cartao border border-linha rounded-2xl p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
                            {resetSent ? (
                                <div className="text-center">
                                    <p className="text-3xl mb-3">📧</p>
                                    <h3 className="text-lg font-bold text-principal mb-2">{t('Email enviado!')}</h3>
                                    <p className="text-sm text-apagado mb-4">
                                        {t('Se o email estiver cadastrado, você receberá uma nova senha em instantes.')}
                                    </p>
                                    <button
                                        onClick={() => { setResetMode(false); setResetSent(false) }}
                                        className="w-full py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-destaque-fundo to-destaque-escuro text-white"
                                    >
                                        {t('Voltar ao login')}
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <h3 className="text-lg font-bold text-principal mb-1">{t('Esqueceu a senha?')} 🔑</h3>
                                    <p className="text-sm text-apagado mb-4">
                                        {t('Digite seu email e enviaremos uma nova senha.')}
                                    </p>
                                    <input
                                        type="email"
                                        value={resetEmail}
                                        onChange={e => setResetEmail(e.target.value)}
                                        placeholder={t('seu@email.com')}
                                        className="input-field mb-4"
                                    />
                                    <button
                                        onClick={async () => {
                                            if (!resetEmail.trim()) return
                                            setResetLoading(true)
                                            try {
                                                await fetch('/api/auth/reset-password', {
                                                    method: 'POST',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({ email: resetEmail }),
                                                })
                                                setResetSent(true)
                                            } catch { /* */ }
                                            finally { setResetLoading(false) }
                                        }}
                                        disabled={resetLoading || !resetEmail.trim()}
                                        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-destaque-fundo to-destaque-escuro text-white disabled:opacity-50"
                                    >
                                        {resetLoading ? (
                                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                        ) : t('Enviar nova senha')}
                                    </button>
                                    <button
                                        onClick={() => setResetMode(false)}
                                        className="w-full mt-2 py-2 text-xs text-apagado hover:text-principal transition-colors"
                                    >
                                        {t('Voltar ao login')}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* Footer */}
                <p className="text-center text-xs text-secundario mt-6">
                    {t('Precisa de ajuda?')}{' '}
                    <a href="#" className="text-destaque-texto font-medium hover:text-destaque-claro transition-colors">
                        {t('Fale com o suporte')}
                    </a>
                </p>
                <p className="text-center text-[11px] text-apagado mt-3">
                    <a href="/privacidade" className="hover:text-apagado transition-colors underline">{t('Política de Privacidade')}</a>
                    {' · '}
                    <a href="/termos" className="hover:text-apagado transition-colors underline">{t('Termos de Serviço')}</a>
                </p>
            </div>
        </div>
    )
}

export default function LoginPage() {
    return (
        <Suspense fallback={<div data-pele="maison" className="min-h-screen flex items-center justify-center"><div className="w-8 h-8 border-2 border-destaque border-t-transparent rounded-full animate-spin" /></div>}>
            {/* O login fica fora do layout do painel: precisa do próprio provedor de idioma. */}
            <IdiomaProvider>
                <LoginContent />
            </IdiomaProvider>
        </Suspense>
    )
}
