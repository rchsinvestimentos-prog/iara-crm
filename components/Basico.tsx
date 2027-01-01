'use client'
// O que muda na tela para quem tem só a Agenda e os Clientes (lib/basico.ts). Quem tranca é o servidor; aqui é o que se vê.
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut, useSession } from 'next-auth/react'
import { Calendar, Loader2, Lock, LogOut, UserCheck, X } from 'lucide-react'
import { ehBasico, FRASE_ANAMNESE, TELEFONE_RUIM } from '@/lib/basico'
import { mesmoNumero, numeroParaGravar, numeroParaWhatsapp } from '@/lib/telefone'
import { useDentro } from '@/lib/dentro'
import { useFaixaRolante } from '@/lib/faixa'
import CampoWhatsapp from './CampoWhatsapp'
import { useT } from './IdiomaProvider'

/** Precisa do SessionProvider em volta. Enquanto a sessão carrega vale o que o quadro guardou; fora dele, null. */
export function useBasico(): boolean | null {
    const { data, status } = useSession()
    const dentro = useDentro()
    if (status === 'loading') return dentro ? dentro.acesso === 'basico' : null
    return ehBasico(data)
}

const TELAS = [
    { tela: 'agenda', rotulo: 'Agenda', Icone: Calendar },
    { tela: 'clientes', rotulo: 'Clientes', Icone: UserCheck },
] as const

/** No lugar do menu da IARA. No quadro some o que o menu do painel já tem; sobrando nada, não aparece. */
export function MenuBasico() {
    const { t } = useT()
    const pathname = usePathname()
    const dentro = useDentro()
    const telas = TELAS.filter(({ tela }) => !dentro?.noMenu.includes(tela))
    const faixa = useRef<HTMLElement>(null)
    useFaixaRolante(faixa, telas.length > 0, pathname)
    if (dentro && telas.length === 0) return null
    return (
        <aside className="faixa-dentro" data-menu-basico>
            <nav ref={faixa} className="menu-maison" aria-label={t('Menu')}>
                {telas.map(({ tela, rotulo, Icone }) => (
                    <Link key={tela} href={`/${tela}`} className={`item-menu ${pathname === `/${tela}` ? 'item-menu-ativo ' : ''}flex items-center rounded-xl font-medium`}>
                        <Icone strokeWidth={1.8} /><span>{t(rotulo)}</span>
                    </Link>
                ))}
            </nav>
            {!dentro && (
                <button type="button" onClick={() => signOut({ callbackUrl: '/login' })} className="flex items-center gap-2 px-3 min-h-[40px] text-[13px] cursor-pointer" style={{ color: 'var(--text-primary)' }}>
                    <LogOut size={16} /> {t('Sair')}
                </button>
            )}
        </aside>
    )
}

/** No lugar da parte de Anamnese dentro da ficha da cliente. Não diz se ela tem ficha: a tela nem fica sabendo. */
export function AnamneseTrancada() {
    const { t } = useT()
    return (
        <div data-anamnese-trancada className="p-4 rounded-2xl border flex items-start gap-3 text-left" style={{ borderColor: 'var(--border-default)', background: 'var(--bg-subtle)' }}>
            <Lock size={18} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--destaque-texto)' }} />
            <div>
                <h3 className="font-bold text-xs" style={{ color: 'var(--text-primary)' }}>{t('Ficha de Anamnese')}</h3>
                <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{t(FRASE_ANAMNESE)}</p>
            </div>
        </div>
    )
}

type Cliente = { id: number; nome: string | null; telefone: string; email: string | null; dataNascimento: string | null }
const CAMPOS = [
    { campo: 'nome', rotulo: 'Nome', tipo: 'text', obrigatorio: true },
    { campo: 'telefone', rotulo: 'WhatsApp', tipo: 'tel', obrigatorio: true },
    { campo: 'email', rotulo: 'E-mail', tipo: 'email', obrigatorio: false },
    { campo: 'dataNascimento', rotulo: 'Data de nascimento', tipo: 'date', obrigatorio: false },
] as const

/** Cadastrar ou corrigir uma cliente, na lista e na ficha. `resposta` = quantos horários foram para o número novo e quem ficou no antigo. */
export function CadastroDaCliente({ cliente, ddi, onFechar, onSalvo }: { cliente: Cliente | null; /** o país da clínica, para o número começar nele */ ddi: string; onFechar: () => void; onSalvo: (mudou: Partial<Cliente>, resposta: { horarios?: number; ficam?: string[]; /** gravou aqui, mas o compromisso do Google ou da Apple ficou com o número antigo */ calendarioFicou?: boolean; /** o número mudou, mas as anotações feitas na agenda ficaram no antigo */ anotacaoFicou?: boolean }) => void }) {
    const { t } = useT()
    const [valores, setValores] = useState({
        nome: cliente?.nome ?? '', telefone: numeroParaWhatsapp(cliente?.telefone) ? `+${numeroParaWhatsapp(cliente?.telefone)}` : cliente?.telefone ?? '', email: cliente?.email ?? '', dataNascimento: cliente?.dataNascimento?.slice(0, 10) ?? '',
    })
    const [salvando, setSalvando] = useState(false)
    const [erro, setErro] = useState('')

    useEffect(() => {
        const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar() }
        window.addEventListener('keydown', tecla)
        return () => window.removeEventListener('keydown', tecla)
    }, [onFechar])

    async function salvar(e: React.FormEvent) {
        e.preventDefault()
        setErro('')
        const nome = valores.nome.trim(), digitado = valores.telefone.trim()
        if (!nome || !digitado) { setErro(t('Preencha o nome e o WhatsApp.')); return }
        // Mesmo formato da Agenda: "(11) 9..." gravado como foi digitado não era achado por lá e nascia uma segunda ficha.
        const telefone = cliente && mesmoNumero(digitado, cliente.telefone) ? cliente.telefone : numeroParaGravar(digitado)
        if (!telefone) { setErro(t(TELEFONE_RUIM)); return }
        setSalvando(true)
        try {
            const corpo = { nome, ...(telefone === cliente?.telefone ? {} : { telefone }), email: valores.email.trim() || null, dataNascimento: valores.dataNascimento || null }
            const r = await fetch(cliente ? `/api/contatos/${cliente.id}` : '/api/contatos', {
                method: cliente ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
            })
            const d = await r.json().catch(() => null)
            if (!r.ok) {
                setErro(d?.existente ? t('Este número já é de {nome}. Procure por ela na lista.', { nome: d.existente.nome || d.existente.telefone }) : t(d?.error || 'Não consegui salvar agora. Tente de novo.'))
                return
            }
            onSalvo(corpo, d ?? {})
        } catch (err) {
            console.error('[Clientes] cadastro não salvo:', err)
            setErro(t('Não consegui salvar agora. Tente de novo.'))
        } finally {
            setSalvando(false)
        }
    }

    return (
        <div data-pele="maison" className="fixed inset-0 z-[60] grid place-items-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }} onClick={onFechar}>
            <form data-cadastro onSubmit={salvar} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="cadastro-titulo"
                className="w-full max-w-sm rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxShadow: 'var(--shadow-hover)' }}>
                <div className="flex items-center justify-between">
                    <h2 id="cadastro-titulo" className="text-base font-bold">{cliente ? t('Corrigir cadastro') : t('Nova cliente')}</h2>
                    <button type="button" onClick={onFechar} aria-label={t('Fechar')} className="w-10 h-10 grid place-items-center cursor-pointer"><X size={18} /></button>
                </div>
                {CAMPOS.map(({ campo, rotulo, tipo, obrigatorio }, i) => campo === 'telefone' ? (
                    <div key={campo} className="text-xs font-semibold">
                        <label htmlFor="cadastro-telefone">{t(rotulo)}</label>
                        <div className="mt-1"><CampoWhatsapp id="cadastro-telefone" value={valores.telefone} ddiInicial={ddi} onChange={telefone => setValores(v => ({ ...v, telefone }))}
                            inputClassName="input-field min-w-0 py-2.5 text-sm font-normal" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }} placeholder="41 99520-7443" /></div>
                    </div>
                ) : (
                    <label key={campo} className="block text-xs font-semibold">
                        {t(rotulo)}
                        <input name={campo} type={tipo} required={obrigatorio} autoFocus={i === 0} value={valores[campo]} onChange={e => setValores(v => ({ ...v, [campo]: e.target.value }))}
                            className="input-field mt-1 py-2.5 text-sm font-normal" />
                    </label>
                ))}
                {erro && <p role="alert" className="text-xs text-red-500">{erro}</p>}
                <button type="submit" disabled={salvando} className="w-full rounded-xl min-h-[44px] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer" style={{ background: 'var(--active-bg)', color: 'var(--active-text)', opacity: salvando ? 0.6 : 1 }}>
                    {salvando && <Loader2 size={16} className="animate-spin" />} {t('Salvar')}
                </button>
            </form>
        </div>
    )
}
