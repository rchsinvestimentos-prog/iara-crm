'use client'

import { useRef, useEffect } from 'react'
import { signOut, useSession } from 'next-auth/react'
import {
  Lock,
  Camera,
  LogOut,
  User,
  Sun,
  Moon,
  ChevronRight,
  X,
} from 'lucide-react'
import { useTheme } from './ThemeProvider'
import { useT } from './IdiomaProvider'
import { useDentro } from '@/lib/dentro'
import Image from 'next/image'

interface UserMenuDropdownProps {
  onClose: () => void
  onOpenTrocarSenha: () => void
  onOpenFotoPerfil: () => void
  avatarUrl?: string | null
}

export default function UserMenuDropdown({
  onClose,
  onOpenTrocarSenha,
  onOpenFotoPerfil,
  avatarUrl,
}: UserMenuDropdownProps) {
  const { data: session } = useSession()
  const { t } = useT()
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  // No quadro do painel o tema é o da clínica, e quem sai é o painel.
  const dentro = useDentro()
  // A equipe abrindo a clínica de alguém não troca a senha dela.
  const daEquipe = (session?.user as any)?.entrouPeloPainel === 'admin'
  const ref = useRef<HTMLDivElement>(null)

  const userName = (session?.user as any)?.name || session?.user?.email || t('Usuário')
  const userEmail = session?.user?.email || ''
  const userType = (session?.user as any)?.userType || ''
  const initials = userName
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase()

  const userTypeBadge: Record<string, { icone: string; label: string; color: string }> = {
    admin: { icone: '👑', label: 'Admin', color: 'var(--destaque-texto)' },
    profissional: { icone: '👩‍⚕️', label: 'Profissional', color: 'var(--aviso-verde)' },
  }
  const badge = userTypeBadge[userType]

  // Fechar ao clicar fora
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  const menuBg = 'var(--bg-secondary)'
  const menuBorder = isDark ? 'rgba(255,255,255,0.08)' : 'color-mix(in srgb, var(--forte) 10%, transparent)'
  const itemHoverBg = isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 4%, transparent)'
  const textPrimary = 'var(--text-primary)'
  const textMuted = 'var(--text-muted)'
  const dividerColor = isDark ? 'rgba(255,255,255,0.06)' : 'color-mix(in srgb, var(--forte) 8%, transparent)'

  return (
    <div
      ref={ref}
      className="absolute bottom-full left-0 right-0 mb-2 rounded-2xl shadow-2xl z-50 border overflow-hidden animate-fade-in"
      style={{
        backgroundColor: menuBg,
        borderColor: menuBorder,
        boxShadow: isDark
          ? '0 -8px 40px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.05)'
          : '0 -8px 40px color-mix(in srgb, var(--forte) 12%, transparent), 0 0 0 1px color-mix(in srgb, var(--forte) 6%, transparent)',
      }}
    >
      {/* Faixa de gradiente no topo */}
      <div
        className="h-[2px] w-full"
        style={{
          background: 'linear-gradient(90deg, var(--destaque-fundo), var(--forte))',
        }}
      />

      {/* Header: avatar + info */}
      <div className="px-4 py-4 flex items-center gap-3">
        <div className="relative flex-shrink-0">
          <div
            className="w-11 h-11 rounded-xl overflow-hidden flex items-center justify-center font-bold text-white text-[15px]"
            style={{
              background: 'linear-gradient(135deg, var(--destaque-fundo), var(--escuro))',
              boxShadow: '0 4px 12px color-mix(in srgb, var(--destaque) 30%, transparent)',
            }}
          >
            {avatarUrl ? (
              <Image
                src={avatarUrl}
                alt={userName}
                width={44}
                height={44}
                className="w-full h-full object-cover"
                unoptimized
              />
            ) : (
              <span>{initials || <User size={18} />}</span>
            )}
          </div>
          {/* Indicador online */}
          <div
            className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-green-400 border-2"
            style={{ borderColor: menuBg }}
          />
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold truncate" style={{ color: textPrimary }}>
            {userName}
          </p>
          <p className="text-[11px] truncate" style={{ color: textMuted }}>
            {userEmail}
          </p>
          {badge && (
            <span
              className="text-[10px] font-medium px-2 py-0.5 rounded-full mt-0.5 inline-block"
              style={{ color: badge.color, backgroundColor: `color-mix(in srgb, ${badge.color} 9.4%, transparent)` }}
            >
              {badge.icone} {t(badge.label)}
            </span>
          )}
        </div>

        <button
          onClick={onClose}
          className="w-7 h-7 flex items-center justify-center rounded-lg transition-all hover:scale-110"
          style={{ color: textMuted, backgroundColor: itemHoverBg }}
          title={t('Fechar')}
        >
          <X size={13} />
        </button>
      </div>

      {/* Divider */}
      <div style={{ height: '1px', backgroundColor: dividerColor, margin: '0 16px' }} />

      {/* Menu items */}
      <div className="py-2 px-2">
        {/* Foto de Perfil */}
        <MenuItem
          icon={<Camera size={15} />}
          label={t('Foto de Perfil')}
          description={t('Altere sua foto do painel')}
          onClick={() => { onOpenFotoPerfil(); onClose() }}
          accentColor="var(--destaque-texto)"
          isDark={isDark}
          hoverBg={itemHoverBg}
          textPrimary={textPrimary}
          textMuted={textMuted}
        />

        {/* Redefinir Senha */}
        {!daEquipe && <MenuItem
          icon={<Lock size={15} />}
          label={t('Trocar senha')}
          description={t('Senha atual e a nova, sem precisar de email')}
          onClick={() => { onOpenTrocarSenha(); onClose() }}
          accentColor="var(--text-primary)"
          isDark={isDark}
          hoverBg={itemHoverBg}
          textPrimary={textPrimary}
          textMuted={textMuted}
        />}

        {!dentro && <>
        {/* Divider */}
        <div style={{ height: '1px', backgroundColor: dividerColor, margin: '8px 8px' }} />

        {/* Tema */}
        <button
          onClick={toggleTheme}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all group"
          style={{ color: textPrimary }}
          onMouseEnter={e => (e.currentTarget.style.backgroundColor = itemHoverBg)}
          onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
        >
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors"
            style={{ backgroundColor: isDark ? 'rgba(251,191,36,0.15)' : 'color-mix(in srgb, var(--forte) 8%, transparent)', color: isDark ? '#FBBF24' : 'var(--text-primary)' }}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-medium">{isDark ? t('Modo Claro') : t('Modo Escuro')}</p>
            <p className="text-[10px]" style={{ color: textMuted }}>
              {isDark ? t('Mudar para tema claro') : t('Mudar para tema escuro')}
            </p>
          </div>
          <div
            className="w-9 h-5 rounded-full flex items-center px-0.5 transition-colors flex-shrink-0"
            style={{ backgroundColor: isDark ? 'var(--destaque-fundo)' : 'color-mix(in srgb, var(--forte) 15%, transparent)' }}
          >
            <div
              className="w-4 h-4 rounded-full bg-white shadow-sm transition-transform"
              style={{ transform: isDark ? 'translateX(16px)' : 'translateX(0)' }}
            />
          </div>
        </button>

        {/* Divider */}
        <div style={{ height: '1px', backgroundColor: dividerColor, margin: '8px 8px' }} />

        {/* Sair */}
        <button
          onClick={() => signOut({ callbackUrl: '/login' })}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all group"
          onMouseEnter={e => {
            e.currentTarget.style.backgroundColor = 'rgba(239,68,68,0.06)'
            e.currentTarget.style.color = '#EF4444'
          }}
          onMouseLeave={e => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = textMuted
          }}
          style={{ color: textMuted }}
        >
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{ backgroundColor: 'rgba(239,68,68,0.08)', color: 'var(--aviso-vermelho)' }}
          >
            <LogOut size={14} />
          </span>
          <p className="text-[12px] font-medium">{t('Sair da Conta')}</p>
        </button>
        </>}
      </div>
    </div>
  )
}

// Sub-componente de item de menu
function MenuItem({
  icon,
  label,
  description,
  onClick,
  accentColor,
  isDark,
  hoverBg,
  textPrimary,
  textMuted,
}: {
  icon: React.ReactNode
  label: string
  description: string
  onClick: () => void
  accentColor: string
  isDark: boolean
  hoverBg: string
  textPrimary: string
  textMuted: string
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all group"
      onMouseEnter={e => (e.currentTarget.style.backgroundColor = hoverBg)}
      onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
    >
      <span
        className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors"
        style={{ backgroundColor: `color-mix(in srgb, ${accentColor} 9.4%, transparent)`, color: accentColor }}
      >
        {icon}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-medium" style={{ color: textPrimary }}>{label}</p>
        <p className="text-[10px]" style={{ color: textMuted }}>{description}</p>
      </div>
      <ChevronRight size={12} style={{ color: textMuted }} className="group-hover:translate-x-0.5 transition-transform" />
    </button>
  )
}
