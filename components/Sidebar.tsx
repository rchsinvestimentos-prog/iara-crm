'use client'

import { nomeDoNivel } from '@/lib/planos'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut, useSession } from 'next-auth/react'
import {
  LayoutDashboard,
  MessageCircle,
  Calendar,
  Instagram,
  Settings,
  CreditCard,
  LogOut,
  ChevronDown,
  Sun,
  Moon,
  Smartphone,
  Menu,
  X,
  Building2,
  Users,
  UsersRound,
  User,
  Tag,
  Palmtree,
  Stethoscope,
  BookOpen,
  Package,
  Link2,
  Clock,
  UserCheck,
  ChevronUp,
  LayoutGrid,
} from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { useTheme } from './ThemeProvider'
import SeletorIdioma from './SeletorIdioma'
import { useT } from './IdiomaProvider'
import dynamic from 'next/dynamic'
import UserMenuDropdown from './UserMenuDropdown'
import TrocarSenhaModal from './TrocarSenhaModal'
import FotoPerfilModal from './FotoPerfilModal'
import { useDentro } from '@/lib/dentro'
import { useFaixaRolante } from '@/lib/faixa'
import type { TelaNoMenu } from '@/lib/dentro-script'

interface ClinicaItem {
  id: number
  nomeClinica: string | null
  nome: string | null
  endereco: string | null
}

export default function Sidebar() {
  const pathname = usePathname()
  const { t } = useT()
  const { theme, toggleTheme } = useTheme()
  const { data: session } = useSession()
  const isAdmin = (session?.user as any)?.userType === 'admin'
  const isProfissional = (session?.user as any)?.userType === 'profissional'
  const isTester = (session?.user as any)?.role === 'tester'
  const profissionalNome = isProfissional ? (session?.user as any)?.name || t('Profissional') : ''
  const [mobileOpen, setMobileOpen] = useState(false)
  const [planoAtual, setPlanoAtual] = useState(1)
  const [nomeClinica, setNomeClinica] = useState('')
  const [nomePlano, setNomePlano] = useState<string>(nomeDoNivel(null))
  const [clinicas, setClinicas] = useState<ClinicaItem[]>([])
  // Com uma clínica só, o botão da conta e o seletor de clínica mostravam o
  // mesmo nome. Viram um botão só: nome da clínica + plano, abrindo o menu da
  // conta. Quem tem várias clínicas continua com o seletor para trocar.
  const contaEClinicaJuntas = !isProfissional && clinicas.length <= 1
  const [clinicaAtiva, setClinicaAtiva] = useState<number | null>(null)
  const [showClinicaDropdown, setShowClinicaDropdown] = useState(false)
  const [showUserMenu, setShowUserMenu] = useState(false)
  const [showTrocarSenha, setShowTrocarSenha] = useState(false)
  const [showFotoPerfil, setShowFotoPerfil] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const isDark = theme === 'dark'
  // No quadro do painel o menu lateral é o do painel: este mesmo menu vira uma faixa no alto (.faixa-dentro em
  // globals.css), com todas as seções e sem Sair.
  const dentro = useDentro()
  /** O menu de quem abriu o quadro já tem esta tela? Então ela não se repete na faixa. */
  const repetida = (tela: TelaNoMenu) => !!dentro?.noMenu.includes(tela)
  const secoes = useRef<HTMLElement>(null)
  useFaixaRolante(secoes, !!dentro, pathname)

  // Buscar plano da clínica
  useEffect(() => {
    fetch('/api/clinica')
      .then(r => r.json())
      .then(data => {
        if (data?.nivel) setPlanoAtual(Math.min(3, Number(data.nivel)))
        if (data?.nome_clinica || data?.nomeClinica) setNomeClinica(data.nome_clinica || data.nomeClinica)
        setNomePlano(nomeDoNivel(Number(data?.nivel)))
        if (data?.id) setClinicaAtiva(Number(data.id))
        if (data?.configuracoes?.foto_url) setAvatarUrl(data.configuracoes.foto_url)
      })
      .catch(() => { })
  }, [])

  // Buscar lista de clínicas do usuário
  useEffect(() => {
    // No quadro de quem só tem a agenda este menu existe por um instante, até a página saber disso.
    if (window.__iaraDentro?.acesso === 'basico') return
    fetch('/api/clinicas')
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data) && data.length > 0) setClinicas(data)
      })
      .catch(() => { })
  }, [])

  // Trocar clínica ativa
  const switchClinica = async (id: number) => {
    try {
      const res = await fetch('/api/clinicas/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinicaId: id }),
      })
      if (res.ok) {
        setShowClinicaDropdown(false)
        window.location.reload()
      }
    } catch { }
  }

  // Close sidebar on route change (mobile)
  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  // Prevent body scroll when mobile sidebar is open
  useEffect(() => {
    if (mobileOpen && !dentro) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen, dentro])

  const linkClass = (href: string) =>
    `item-menu ${pathname === href ? 'item-menu-ativo ' : ''}flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-300`

  return (
    <>
      {/* Mobile Header Bar */}
      {!dentro && <div
        className="fixed top-0 left-0 right-0 h-14 flex items-center justify-between px-4 z-50 lg:hidden"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-secondary) 95%, transparent)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.06)' : 'color-mix(in srgb, var(--forte) 8%, transparent)'}`,
        }}
      >
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="w-10 h-10 rounded-xl flex items-center justify-center transition-all"
            style={{
              backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'color-mix(in srgb, var(--forte) 6%, transparent)',
              color: isDark ? 'var(--destaque-texto)' : 'var(--text-primary)',
            }}
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg overflow-hidden shadow-lg shadow-destaque/20 border border-white/10">
            <img src="/iara-avatar.png" alt="IARA" className="w-full h-full object-cover" />
          </div>
          <h1 className="text-[14px] font-bold tracking-tight" style={{ color: isDark ? '#FFFFFF' : 'var(--text-primary)' }}>IARA</h1>
        </div>

        <button
          onClick={toggleTheme}
          className="w-10 h-10 rounded-xl flex items-center justify-center transition-all"
          style={{
            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'color-mix(in srgb, var(--forte) 6%, transparent)',
            color: isDark ? 'var(--destaque-texto)' : 'var(--text-primary)',
          }}
        >
          {isDark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>}

      {/* Mobile Overlay */}
      {mobileOpen && !dentro && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={dentro ? `faixa-dentro ${mobileOpen ? 'faixa-aberta' : ''}` : `
          fixed left-0 top-0 h-screen w-[280px] lg:w-[260px] backdrop-blur-2xl flex flex-col z-50
          transition-all duration-300 ease-in-out
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
          lg:translate-x-0
        `}
        style={dentro ? undefined : {
          background: 'var(--menu-fundo)',
          borderRight: '1px solid rgba(255,240,226,0.22)',
        }}
      >
        {!dentro && <>
        {/* Gradient accent on left edge */}
        <div className="absolute left-0 top-0 bottom-0 w-[1px] bg-gradient-to-b from-destaque/20 via-transparent to-forte/20" />

        {/* Logo */}
        <div className="menu-maison px-5 pt-5 pb-3 lg:px-6 lg:pt-6 lg:pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-xl overflow-hidden shadow-lg shadow-destaque/20 border border-white/10">
                  <img src="/iara-avatar.png" alt="IARA" className="w-full h-full object-cover" />
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-green-400 border-2" style={{ borderColor: 'var(--menu-solto)' }} />
              </div>
              <div>
                <h1 className="text-[15px] font-bold tracking-tight" style={{ color: isDark ? '#FFFFFF' : 'var(--text-primary)' }}>IARA</h1>
                <p className="text-[10px] font-medium uppercase tracking-wider" style={{ color: isDark ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                  {isAdmin ? (
                    <span className="flex items-center gap-1">
                      <span>👑</span>
                      <span style={{ color: 'var(--destaque-texto)' }}>Boss Manager</span>
                    </span>
                  ) : isProfissional ? (
                    <span className="flex items-center gap-1">
                      <span>👩‍⚕️</span>
                      <span style={{ color: 'var(--destaque-texto)' }}>{profissionalNome}</span>
                    </span>
                  ) : t('Painel')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={toggleTheme}
                className="hidden lg:flex w-8 h-8 rounded-lg items-center justify-center transition-all duration-300 hover:scale-110"
                style={{
                  backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'color-mix(in srgb, var(--forte) 6%, transparent)',
                  color: isDark ? 'var(--destaque-texto)' : 'var(--text-primary)',
                }}
                title={isDark ? t('Modo claro') : t('Modo escuro')}
              >
                {isDark ? <Sun size={15} /> : <Moon size={15} />}
              </button>

              <button
                onClick={() => setMobileOpen(false)}
                className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center transition-all"
                style={{
                  backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'color-mix(in srgb, var(--forte) 6%, transparent)',
                  color: 'var(--text-muted)',
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

        </div>
        </>}

        {/* Nav */}
        <nav ref={secoes} aria-label={dentro ? t('Seções da IARA') : undefined} className={dentro ? 'menu-maison' : 'menu-maison flex-1 px-3 overflow-y-auto'}>

          {/* ─── PROFISSIONAL: sidebar simplificada ─── */}
          {isProfissional ? (
            <>
              <div className="mb-1">
                <Link href="/dashboard" className={linkClass('/dashboard')}>
                  <LayoutDashboard size={17} strokeWidth={1.8} />
                  <span>{t('Resumo')}</span>
                </Link>
              </div>

              <div className="flex items-center gap-2 px-3 mb-2 mt-4">
                <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: isDark ? 'var(--text-primary)' : 'var(--text-muted)' }}>{t('Meu Painel')}</span>
                <div className="flex-1 h-px" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 8%, transparent)' }} />
              </div>

              <Link href="/habilidades/agendamento" className={linkClass('/habilidades/agendamento')}>
                <Calendar size={17} strokeWidth={1.8} />
                <span>{t('Minha Agenda')}</span>
              </Link>
              <Link href="/meu-perfil" className={linkClass('/meu-perfil')}>
                <User size={17} strokeWidth={1.8} />
                <span>{t('Meu Perfil')}</span>
              </Link>
              <Link href="/link-agendamento" className={linkClass('/link-agendamento')}>
                <Link2 size={17} strokeWidth={1.8} />
                <span>{t('Link de Agendamento')}</span>
              </Link>

              <div className="flex items-center gap-2 px-3 mb-2 mt-4">
                <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: isDark ? 'var(--text-primary)' : 'var(--text-muted)' }}>{t('Serviços')}</span>
                <div className="flex-1 h-px" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 8%, transparent)' }} />
              </div>

              <Link href="/meus-procedimentos" className={linkClass('/meus-procedimentos')}>
                <Stethoscope size={17} strokeWidth={1.8} />
                <span>{t('Procedimentos')}</span>
              </Link>
              <Link href="/meus-cursos" className={linkClass('/meus-cursos')}>
                <BookOpen size={17} strokeWidth={1.8} />
                <span>{t('Cursos')}</span>
              </Link>
              <Link href="/meus-combos" className={linkClass('/meus-combos')}>
                <Package size={17} strokeWidth={1.8} />
                <span>{t('Combos')}</span>
              </Link>
              <Link href="/minhas-promocoes" className={linkClass('/minhas-promocoes')}>
                <Tag size={17} strokeWidth={1.8} />
                <span>{t('Promoções')}</span>
              </Link>

              <div className="flex items-center gap-2 px-3 mb-2 mt-4">
                <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: isDark ? 'var(--text-primary)' : 'var(--text-muted)' }}>{t('Status')}</span>
                <div className="flex-1 h-px" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 8%, transparent)' }} />
              </div>

              <Link href="/ferias" className={linkClass('/ferias')}>
                <Palmtree size={17} strokeWidth={1.8} />
                <span>{t('Modo Férias')}</span>
              </Link>
              <Link href="/meu-perfil" className={linkClass('/meu-perfil')}>
                <Settings size={17} strokeWidth={1.8} />
                <span>{t('Configurações')}</span>
              </Link>
            </>
          ) : (
            /* ─── CLÍNICA / ADMIN: sidebar simplificada v2 ─── */
            <>
              {/* Menu Principal */}
              <div className="space-y-0.5 mb-4">
                <Link href="/dashboard" className={linkClass('/dashboard')}>
                  <LayoutDashboard size={17} strokeWidth={1.8} />
                  <span>{t('Resumo')}</span>
                </Link>
                <Link href="/conversas" className={linkClass('/conversas')}>
                  <MessageCircle size={17} strokeWidth={1.8} />
                  <span>{t('Conversas')}</span>
                </Link>
                {!repetida('agenda') && <Link href="/agenda" className={linkClass('/agenda')}>
                  <Calendar size={17} strokeWidth={1.8} />
                  <span>{t('Agenda')}</span>
                </Link>}
                <Link href="/crm" className={linkClass('/crm')}>
                  <Users size={17} strokeWidth={1.8} />
                  <span>{t('Andamento das clientes')}</span>
                </Link>

              </div>

              {/* Separator */}
              <div className="flex items-center gap-2 px-3 mb-2">
                <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: isDark ? 'var(--text-primary)' : 'var(--text-muted)' }}>{t('Conta')}</span>
                <div className="flex-1 h-px" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 8%, transparent)' }} />
              </div>

              <div className="space-y-0.5">
                <Link href="/equipe" className={linkClass('/equipe')}>
                  <UsersRound size={17} strokeWidth={1.8} />
                  <span>{t('Equipe')}</span>
                </Link>
                {!isProfissional && !repetida('aplicativo') && <Link href="/aplicativo" className={linkClass('/aplicativo')}>
                  <Link2 size={17} strokeWidth={1.8} />
                  <span>{t('Aplicativo')}</span>
                </Link>}
                <Link href="/configuracoes" className={linkClass('/configuracoes')}>
                  <Settings size={17} strokeWidth={1.8} />
                  <span>{t('Configurar IARA')}</span>
                </Link>
                <Link href="/instancias" className={linkClass('/instancias')}>
                  <Smartphone size={17} strokeWidth={1.8} />
                  <span>WhatsApp</span>
                </Link>
                {/* No painel quem cobra é o contrato ou a assinatura de lá: um segundo plano aqui só confunde. */}
                {!dentro && <Link href="/plano" className={linkClass('/plano')}>
                  <CreditCard size={17} strokeWidth={1.8} />
                  <span>{t('Meu Plano')}</span>
                </Link>}
                {/* Anamnese, Clientes, Acompanhamento e Integração de Agenda ficaram
                    meses só para contas de teste: as telas funcionavam, mas
                    nenhuma clínica tinha como chegar nelas. Agora entram a
                    partir do plano Pro. A conta de teste continua vendo tudo. */}
                {(isTester || planoAtual >= 2) && (
                  <>
                    <div className="flex items-center gap-2 px-3 mb-2 mt-4">
                      <span className="text-[10px] font-semibold uppercase tracking-widest text-destaque-texto">
                        {isTester && planoAtual < 2 ? <>{t('Novos Recursos')} 🧪</> : t('Recursos Pro')}
                      </span>
                      <div className="flex-1 h-px bg-white/5" />
                    </div>
                    {!repetida('anamnese') && <Link href="/anamnese" className={linkClass('/anamnese')}>
                      <Stethoscope size={17} strokeWidth={1.8} />
                      <span>{t('Ficha de Anamnese')}</span>
                    </Link>}
                    <Link href="/follow-up" className={linkClass('/follow-up')}>
                      <Clock size={17} strokeWidth={1.8} />
                      <span>{t('Acompanhamento')}</span>
                    </Link>
                    {!repetida('clientes') && <Link href="/clientes" className={linkClass('/clientes')}>
                      <UserCheck size={17} strokeWidth={1.8} />
                      <span>{t('Clientes')}</span>
                    </Link>}
                    {/* O link para /integracoes-agenda foi removido: a página nunca
                        existiu e dava 404. A conexão com Google e Apple Calendar
                        fica na tela de Conexões. */}
                  </>
                )}
              </div>
            </>
          )}
        </nav>

        {dentro && (
          <button type="button" className="faixa-todas menu-maison" aria-expanded={mobileOpen} aria-label={t('Ver todas as seções')} onClick={() => setMobileOpen(v => !v)}>
            {mobileOpen ? <X size={18} /> : <LayoutGrid size={18} />}
          </button>
        )}

        {/* Footer */}
        <div className={dentro ? 'faixa-conta menu-maison' : 'menu-maison px-3 pb-4 pt-2'} style={dentro ? undefined : { borderTop: `1px solid ${isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 6%, transparent)'}` }}>
          <SeletorIdioma />

          {/* ── Botão do usuário (abre menu) ── */}
          <div className="relative mb-2">
            <button
              id="user-menu-btn"
              onClick={() => setShowUserMenu(v => !v)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all group"
              style={{
                backgroundColor: showUserMenu
                  ? (isDark ? 'color-mix(in srgb, var(--destaque) 8%, transparent)' : 'color-mix(in srgb, var(--forte) 6%, transparent)')
                  : 'transparent',
                border: `1px solid ${showUserMenu
                  ? (isDark ? 'color-mix(in srgb, var(--destaque) 20%, transparent)' : 'color-mix(in srgb, var(--forte) 12%, transparent)')
                  : 'transparent'}`,
              }}
            >
              {/* Avatar */}
              <div
                className="w-8 h-8 rounded-lg overflow-hidden flex items-center justify-center font-bold text-white text-[11px] flex-shrink-0"
                style={{
                  background: 'linear-gradient(135deg, var(--destaque-fundo), var(--escuro))',
                  boxShadow: '0 2px 8px color-mix(in srgb, var(--destaque) 25%, transparent)',
                }}
              >
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                ) : contaEClinicaJuntas && nomeClinica ? (
                  <span>{nomeClinica.slice(0, 2).toUpperCase()}</span>
                ) : (
                  <User size={15} />
                )}
              </div>

              <div className="flex-1 min-w-0 text-left">
                <p className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {(contaEClinicaJuntas && nomeClinica) || (session?.user as any)?.name || session?.user?.email || t('Minha conta')}
                </p>
                <p className="text-[9px]" style={{ color: isDark ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                  {contaEClinicaJuntas && !dentro ? t('Plano {nome}', { nome: nomePlano }) : t('Configurações da conta')}
                </p>
              </div>

              <ChevronUp
                size={12}
                className={`transition-transform ${showUserMenu ? '' : 'rotate-180'}`}
                style={{ color: isDark ? 'var(--text-secondary)' : 'var(--text-muted)' }}
              />
            </button>

            {/* Dropdown do usuário */}
            {showUserMenu && (
              <UserMenuDropdown
                onClose={() => setShowUserMenu(false)}
                onOpenTrocarSenha={() => setShowTrocarSenha(true)}
                onOpenFotoPerfil={() => setShowFotoPerfil(true)}
                avatarUrl={avatarUrl}
              />
            )}
          </div>

          {/* Seletor de clínica — só para quem tem mais de uma (nunca para profissional) */}
          {!dentro && !isProfissional && !contaEClinicaJuntas && <div className="relative">
            <button
              onClick={() => clinicas.length > 1 && setShowClinicaDropdown(!showClinicaDropdown)}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl mb-2 transition-all ${clinicas.length > 1 ? 'cursor-pointer hover:opacity-80' : ''}`}
              style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'color-mix(in srgb, var(--forte) 3%, transparent)' }}
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-destaque-fundo to-escuro flex items-center justify-center shadow-lg shadow-destaque/10">
                <span className="text-[11px] font-bold text-white">{nomeClinica ? nomeClinica.slice(0, 2).toUpperCase() : 'IA'}</span>
              </div>
              <div className="flex-1 min-w-0 text-left">
                <p className="text-[12px] font-semibold truncate" style={{ color: isDark ? '#FFFFFF' : 'var(--text-primary)' }}>{nomeClinica || t('Minha Clínica')}</p>
                <p className="text-[10px]" style={{ color: isDark ? 'var(--text-primary)' : 'var(--text-muted)' }}>{t('Plano {nome}', { nome: nomePlano })}</p>
              </div>
              {clinicas.length > 1 && (
                <ChevronDown size={13} className={`transition-transform ${showClinicaDropdown ? 'rotate-180' : ''}`} style={{ color: isDark ? 'var(--text-secondary)' : 'var(--text-muted)' }} />
              )}
            </button>

            {/* Dropdown de clínicas */}
            {showClinicaDropdown && clinicas.length > 1 && (
              <div
                className="absolute bottom-full left-0 right-0 mb-1 rounded-xl py-1 shadow-xl z-50 border"
                style={{
                  backgroundColor: isDark ? 'var(--escuro)' : 'var(--bg-secondary)',
                  borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'color-mix(in srgb, var(--forte) 10%, transparent)',
                }}
              >
                {clinicas.map(c => (
                  <button
                    key={c.id}
                    onClick={() => switchClinica(c.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-all hover:opacity-80 ${clinicaAtiva === c.id ? 'bg-forte/10' : ''}`}
                  >
                    <Building2 size={13} style={{ color: clinicaAtiva === c.id ? 'var(--destaque-texto)' : isDark ? 'var(--text-secondary)' : 'var(--text-muted)' }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-medium truncate" style={{ color: clinicaAtiva === c.id ? 'var(--destaque-texto)' : isDark ? '#FFFFFF' : 'var(--text-primary)' }}>
                        {c.nomeClinica || c.nome || t('Clínica')}
                      </p>
                      {c.endereco && <p className="text-[9px] truncate" style={{ color: isDark ? 'var(--text-primary)' : 'var(--text-muted)' }}>{c.endereco}</p>}
                    </div>
                    {clinicaAtiva === c.id && <div className="w-1.5 h-1.5 rounded-full bg-destaque-fundo" />}
                  </button>
                ))}
              </div>
            )}
          </div>}

          {!dentro && <button onClick={() => signOut({ callbackUrl: '/login' })} className="flex items-center gap-3 px-3 py-2 rounded-xl text-[12px] w-full transition-all text-apagado hover:text-red-400 hover:bg-red-500/5">
            <LogOut size={15} strokeWidth={1.8} />
            <span>{t('Sair')}</span>
          </button>}
        </div>

        {/* ── Modais globais ── */}
        <TrocarSenhaModal
          isOpen={showTrocarSenha}
          onClose={() => setShowTrocarSenha(false)}
        />
      </aside>
      {/* fora do menu: dentro dele a janela ficava presa na largura do menu */}
      <FotoPerfilModal
          isOpen={showFotoPerfil}
          onClose={() => setShowFotoPerfil(false)}
          currentAvatarUrl={avatarUrl}
          onAvatarUpdated={(url) => setAvatarUrl(url || null)}
        />
    </>
  )
}
