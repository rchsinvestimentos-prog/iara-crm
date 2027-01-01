'use client'

import TextoComEtiquetas from '@/components/TextoComEtiquetas'
import { useState, useEffect, useCallback, useRef } from 'react'
import {
    Users, Plus, Search, Pencil, Trash2, X, Cake, Brain, Phone, Mail,
    FileText, Save, Loader2, ToggleLeft, ToggleRight, Percent, Gift,
    Calendar, Bell, Clock, ChevronDown, ChevronUp, Import, Crown, UserX, Send
} from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'
import { useTheme } from '@/components/ThemeProvider'
import { confirmar, irAoGoogle, lerDentro, useVolta } from '@/lib/dentro'
import { numeroParaGravar, pareceBrasileiroSemCodigo } from '@/lib/telefone'

interface Contato {
    id: number
    nome: string | null
    telefone: string
    cpf: string | null
    email: string | null
    dataNascimento: string | null
    memoriaIA: string | null
    origem: string | null
    etapa: string | null
    tags: string[]
    notas: string | null
    createdAt: string | null
}

interface AnivConfig {
    avisoMensal: boolean
    parabensDia: boolean
    descontoAtivo: boolean
    descontoPct: number
    descontoValidade: number
    cupomAtivo: boolean
    cupomPrefixo: string
    comboAtivo: boolean
    comboDescricao: string
    lembretePos7: boolean
    lembretePos15: boolean
    ultimoAviso25: boolean
    listaVipMensal: boolean
    mensagemParabens: string
    mensagemDesconto: string
}

const DEFAULT_ANIV: AnivConfig = {
    avisoMensal: true,
    parabensDia: true,
    descontoAtivo: true,
    descontoPct: 10,
    descontoValidade: 30,
    cupomAtivo: false,
    cupomPrefixo: 'ANIV',
    comboAtivo: false,
    comboDescricao: '',
    lembretePos7: true,
    lembretePos15: false,
    ultimoAviso25: true,
    listaVipMensal: true,
    mensagemParabens: '🎂 Parabéns, {nome}!!! 🎉\n\nAqui é da {clinica}! Que esse dia seja tão especial quanto você! 💜✨\n\nComo presente, preparamos algo especial pra você! 🎁',
    mensagemDesconto: '💜 {nome}, temos um presente de aniversário especial!\n\nVocê ganhou {desconto}% de desconto válido por {validade} dias! 🎁\n\nAproveite para agendar aquele procedimento que você ama! ✨',
}

const ETAPAS = [
    { value: 'novo', label: 'Novo', cor: 'var(--segunda-texto)' },
    { value: 'agendado', label: 'Agendado', cor: '#f59e0b' },
    { value: 'atendido', label: 'Atendido', cor: '#10b981' },
    { value: 'inativo', label: 'Inativo', cor: 'var(--text-muted)' },
    { value: 'vip', label: 'VIP', cor: 'var(--quarta-texto)' },
]

/** Brasileiro aparece sem o 55; de outro país, com o + e o código. */
function telefoneNaTela(tel: string) {
    const d = tel.replace(/\D/g, '')
    if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return d.slice(2)
    // gravado sem o 55 (lista importada)
    return !tel.startsWith('+') && pareceBrasileiroSemCodigo(d) ? d : `+${d}`
}
function formatPhone(phone: string) {
    if (phone.length >= 12) return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 9)}-${phone.slice(9)}`
    return phone
}
function formatDate(dateStr: string | null, locale: string) {
    if (!dateStr) return '—'
    return new Date(dateStr).toLocaleDateString(locale)
}
function isAniversarioMes(dateStr: string | null) {
    if (!dateStr) return false
    return new Date(dateStr).getMonth() === new Date().getMonth()
}
function diasAteAniversario(dateStr: string | null) {
    if (!dateStr) return 999
    const d = new Date(dateStr)
    const hoje = new Date()
    const anivEsteAno = new Date(hoje.getFullYear(), d.getMonth(), d.getDate())
    if (anivEsteAno < hoje) anivEsteAno.setFullYear(hoje.getFullYear() + 1)
    return Math.ceil((anivEsteAno.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24))
}

export default function ContatosPage() {
    const { t, locale } = useT()
    const { theme } = useTheme()
    const isDark = theme === 'dark'

    const [contatos, setContatos] = useState<Contato[]>([])
    const [loading, setLoading] = useState(true)
    const [semLista, setSemLista] = useState(false)
    // Sem ler o que está gravado, salvar trocaria os textos dela pelos de fábrica.
    const [semConfig, setSemConfig] = useState(false)
    const [busca, setBusca] = useState('')
    const [filtroEtapa, setFiltroEtapa] = useState('')

    // Modal CRUD
    const [modalOpen, setModalOpen] = useState(false)
    const [editingId, setEditingId] = useState<number | null>(null)
    const [form, setForm] = useState({
        nome: '', telefone: '', cpf: '', email: '',
        dataNascimento: '', memoriaIA: '', notas: '', etapa: 'novo',
    })
    const [saving, setSaving] = useState(false)
    const [telOriginal, setTelOriginal] = useState('')
    const [erroForm, setErroForm] = useState('')
    // Ficha que já tem o telefone digitado: a pessoa decide o que fazer
    const [repetida, setRepetida] = useState<Contato | null>(null)

    // Aniversário Config
    const [anivOpen, setAnivOpen] = useState(false)
    const [anivConfig, setAnivConfig] = useState<AnivConfig>(DEFAULT_ANIV)
    const [anivSaving, setAnivSaving] = useState(false)
    const [anivLoaded, setAnivLoaded] = useState(false)

    // Google import
    const [googleLoading, setGoogleLoading] = useState(false)
    const [googleAviso, setGoogleAviso] = useState<{ ok: boolean; texto: string | [string, number][] } | null>(null)
    useEffect(() => {
        const p = new URLSearchParams(window.location.search)
        const erro = p.get('google_error'), n = p.get('google_imported')
        if (erro) {
            setGoogleAviso({
                ok: false,
                texto: erro === 'cancelled' ? 'A importação foi cancelada no Google.'
                    : erro === 'invalid_state' ? 'O link de conexão venceu ou é de outra conta. Clique em Importar do Google de novo.'
                        : erro === 'read_fail' ? 'O Google não liberou os contatos. Tente de novo e marque a permissão de contatos.'
                            : 'Não deu para importar os contatos do Google. Tente de novo.',
            })
        } else if (n !== null) {
            const sem = Number(p.get('sem_numero')) || 0, falharam = Number(p.get('falharam')) || 0
            setGoogleAviso({
                ok: !sem && !falharam,
                texto: [['Contatos trazidos do Google: {n}.', Number(n) || 0], ['Ficaram de fora por telefone incompleto: {n}. No Google, ponha + e o código do país e traga de novo.', sem], ['Não foram gravados por erro: {n}.', falharam]] as [string, number][],
            })
        }
    }, [])

    // Sumidos
    const [sumidosOpen, setSumidosOpen] = useState(false)
    const [sumidosCount, setSumidosCount] = useState(0)
    const [sumidosList, setSumidosList] = useState<any[]>([])
    const [sumidosLoading, setSumidosLoading] = useState(false)
    const [sumidosDias, setSumidosDias] = useState(30)
    const [reengajando, setReengajando] = useState(false)
    const [sumidosConfig, setSumidosConfig] = useState({
        sumidosAtivo: true,
        sumidosEnvioAutomatico: false,
        sumidosDias: 30,
        mensagemSumidos: 'Oi {nome}! \ud83d\ude0a Faz tempo que n\u00e3o nos vemos por aqui na {clinica}! Sentimos sua falta! \ud83d\udc9c\n\nQue tal agendar uma visita? Temos novidades te esperando! \u2728',
    })
    const [sumidosToast, setSumidosToast] = useState('')

    const cardBg = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.7)'
    const cardBorder = isDark ? '1px solid rgba(255,255,255,0.06)' : '1px solid color-mix(in srgb, var(--forte) 8%, transparent)'
    const inputStyle = {
        background: isDark ? 'rgba(255,255,255,0.04)' : 'color-mix(in srgb, var(--forte) 4%, transparent)',
        border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid color-mix(in srgb, var(--forte) 10%, transparent)',
        color: 'var(--text-primary)',
    }

    // Fetch contatos
    const pedida = useRef(0)
    const fetchContatos = useCallback(async () => {
        const esta = ++pedida.current
        try {
            const params = new URLSearchParams()
            if (busca) params.set('busca', busca)
            if (filtroEtapa) params.set('etapa', filtroEtapa)
            const res = await fetch(`/api/contatos?${params}`)
            if (!res.ok) throw new Error(`respondeu ${res.status}`)
            const data = await res.json()
            if (esta !== pedida.current) return // uma busca mais nova já saiu
            setContatos(data.contatos || []); setSemLista(false)
        } catch (err) {
            console.error('[Contatos] não li a lista:', err)
            if (esta === pedida.current) { setContatos([]); setSemLista(true) }
        } finally { setLoading(false) }
    }, [busca, filtroEtapa])

    // Fetch aniversário config
    useEffect(() => {
        (async () => {
            try {
                const res = await fetch('/api/configuracoes')
                if (!res.ok) throw new Error(`respondeu ${res.status}`)
                {
                    const data = await res.json()
                    const saved = data.aniversarioConfig
                    if (saved) setAnivConfig({ ...DEFAULT_ANIV, ...saved })
                    // Sumidos config
                    const sc = data.configuracoes || {}
                    setSumidosConfig(prev => ({
                        ...prev,
                        sumidosAtivo: sc.sumidosAtivo !== false,
                        sumidosEnvioAutomatico: sc.sumidosEnvioAutomatico === true,
                        sumidosDias: sc.sumidosDias || 30,
                        mensagemSumidos: sc.mensagemSumidos || prev.mensagemSumidos,
                    }))
                    setSumidosDias(sc.sumidosDias || 30)
                }
            } catch (err) { console.error('[Contatos] não li a configuração:', err); setSemConfig(true) }
            setAnivLoaded(true)
        })()
    }, [])

    // Fetch sumidos count from stats
    useEffect(() => {
        (async () => {
            try {
                const res = await fetch('/api/stats')
                if (res.ok) {
                    const data = await res.json()
                    setSumidosCount(data.clientesSumidos || 0)
                }
            } catch { }
        })()
    }, [])

    useEffect(() => { fetchContatos() }, [fetchContatos])
    useVolta(fetchContatos) // voltou da aba do Google (só dentro do quadro do painel)

    // CRUD handlers
    const openNew = () => {
        setEditingId(null)
        setErroForm(''); setRepetida(null)
        setForm({ nome: '', telefone: '', cpf: '', email: '', dataNascimento: '', memoriaIA: '', notas: '', etapa: 'novo' })
        setModalOpen(true)
    }
    const openEdit = (c: Contato) => {
        setEditingId(c.id)
        setErroForm(''); setRepetida(null)
        setTelOriginal(telefoneNaTela(c.telefone))
        setForm({
            nome: c.nome || '', telefone: telefoneNaTela(c.telefone),
            cpf: c.cpf || '', email: c.email || '',
            dataNascimento: c.dataNascimento ? c.dataNascimento.split('T')[0] : '',
            memoriaIA: c.memoriaIA || '', notas: c.notas || '', etapa: c.etapa || 'novo',
        })
        setModalOpen(true)
    }
    const handleSave = async (corrigirId?: number) => {
        if (!form.nome.trim() || !form.telefone.trim()) return
        const telMudou = !editingId || form.telefone !== telOriginal
        const telefone = telMudou ? numeroParaGravar(form.telefone) : undefined
        if (telefone === null) { setErroForm('Confira o telefone: DDD e número. De outro país, comece com + e o código do país.'); return }
        setSaving(true)
        setErroForm(''); setRepetida(null)
        try {
            const payload = {
                nome: form.nome.trim(),
                // Telefone que ninguém mexeu não é reenviado: assim um número antigo não é alterado sem querer.
                telefone,
                cpf: form.cpf.trim() || null, email: form.email.trim() || null,
                dataNascimento: form.dataNascimento || null, memoriaIA: form.memoriaIA.trim() || null,
                notas: form.notas.trim() || null, etapa: form.etapa,
            }
            const res = await fetch(editingId ? `/api/contatos/${editingId}` : '/api/contatos', {
                method: editingId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, corrigirId }),
            })
            if (!res.ok) {
                const d = await res.json().catch(() => ({}))
                if (d.existente && !editingId) setRepetida(d.existente)
                else setErroForm(d.error || 'Não deu para salvar. Tente de novo.')
                return
            }
            setModalOpen(false); fetchContatos()
        } catch { setErroForm('Sem conexão. Nada foi salvo.') }
        finally { setSaving(false) }
    }
    const handleDelete = async (id: number, nome: string) => {
        if (!(await confirmar(t('Excluir "{nome}"? Não dá para desfazer.', { nome }), { sim: t('Excluir'), nao: t('Voltar') }))) return
        try {
            const r = await fetch(`/api/contatos/${id}`, { method: 'DELETE' })
            if (!r.ok) throw new Error(`respondeu ${r.status}`)
        } catch (err) { console.error('[Contatos] não excluí:', err); alert(t('Não consegui excluir. Tente de novo.')) }
        fetchContatos()
    }

    // Save aniversário config
    const saveAnivConfig = async () => {
        setAnivSaving(true)
        try {
            const r = await fetch('/api/configuracoes', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ aniversarioConfig: anivConfig }),
            })
            if (!r.ok) throw new Error(`respondeu ${r.status}`)
            alert(t('Salvo.'))
        } catch (err) { console.error('[Contatos] não salvei o aniversário:', err); alert(t('Não consegui salvar. Tente de novo.')) }
        setAnivSaving(false)
    }

    // Google Contacts
    const handleGoogleImport = () => {
        // No quadro o Google abre em outra aba e o botão continua valendo aqui
        if (!lerDentro()) setGoogleLoading(true)
        irAoGoogle('/api/auth/google-contacts', url => { window.location.href = url })
    }

    const aniversariantes = contatos.filter(c => isAniversarioMes(c.dataNascimento))
    const proximosAniv = contatos
        .filter(c => c.dataNascimento && diasAteAniversario(c.dataNascimento) <= 30 && !isAniversarioMes(c.dataNascimento))
        .sort((a, b) => diasAteAniversario(a.dataNascimento) - diasAteAniversario(b.dataNascimento))

    const ToggleBtn = ({ on, onClick, label, desc }: { on: boolean, onClick: () => void, label: string, desc: string }) => (
        <div className="flex items-center justify-between py-3 px-1" style={{ borderBottom: cardBorder }}>
            <div className="flex-1 mr-3">
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{label}</p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{desc}</p>
            </div>
            <button onClick={onClick} className="shrink-0">
                {on ? <ToggleRight size={32} className="text-green-500" /> : <ToggleLeft size={32} style={{ color: 'var(--text-muted)' }} />}
            </button>
        </div>
    )

    return (
        <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
            {/* ──────── Header ──────── */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-2xl font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Users size={24} /> {t('Contatos')}
                    </h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        {t('{n} na lista • {a} fazem aniversário este mês', { n: contatos.length, a: aniversariantes.length })}
                    </p>
                </div>
                <div className="flex gap-2">
                    <button onClick={handleGoogleImport} disabled={googleLoading}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all hover:scale-105"
                        style={{ background: isDark ? 'rgba(255,255,255,0.06)' : 'var(--bg-secondary)', border: cardBorder, color: 'var(--text-primary)' }}>
                        {googleLoading ? <Loader2 size={14} className="animate-spin" /> : <Import size={14} />}
                        {t('Importar do Google')}
                    </button>
                    <button onClick={openNew}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:scale-105"
                        style={{ background: 'linear-gradient(135deg, var(--destaque-fundo), var(--destaque-escuro))', color: '#fff' }}>
                        <Plus size={16} /> {t('Novo contato')}
                    </button>
                </div>
            </div>

            {googleAviso && (
                <p role="status" className="text-sm rounded-xl px-4 py-3" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: `var(--aviso-${googleAviso.ok ? 'verde' : 'vermelho'})` }}>{typeof googleAviso.texto === 'string' ? t(googleAviso.texto) : googleAviso.texto.filter(([, n], i) => !i || n).map(([frase, n]) => t(frase, { n })).join(' ')}</p>
            )}

            {/* ──────── Aniversariantes do mês ──────── */}
            {aniversariantes.length > 0 && (
                <div className="rounded-2xl p-4" style={{ background: isDark ? 'color-mix(in srgb, var(--destaque) 8%, transparent)' : 'color-mix(in srgb, var(--destaque) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--destaque) 20%, transparent)' }}>
                    <h3 className="text-sm font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--destaque-texto)' }}>
                        <Cake size={16} /> {t('Aniversariante(s) do mês')}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                        {aniversariantes.map(c => (
                            <span key={c.id} className="text-xs px-3 py-1.5 rounded-full font-medium"
                                style={{ background: 'color-mix(in srgb, var(--destaque) 15%, transparent)', color: 'var(--destaque-texto)' }}>
                                🎂 {c.nome} — {formatDate(c.dataNascimento, locale)}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Próximos aniversariantes (próx 30d que não são do mês atual) */}
            {proximosAniv.length > 0 && (
                <div className="rounded-2xl p-4" style={{ background: isDark ? 'color-mix(in srgb, var(--segunda) 6%, transparent)' : 'color-mix(in srgb, var(--segunda) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--segunda) 15%, transparent)' }}>
                    <h3 className="text-xs font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--segunda-texto)' }}>
                        <Bell size={14} /> {t('Próximos aniversários (30 dias)')}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                        {proximosAniv.slice(0, 8).map(c => (
                            <span key={c.id} className="text-[11px] px-2 py-1 rounded-full"
                                style={{ background: 'color-mix(in srgb, var(--segunda) 10%, transparent)', color: 'var(--segunda-texto)' }}>
                                {c.nome} — {t('em {n} dias', { n: diasAteAniversario(c.dataNascimento) })}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* ──────── Clientes Sumidos ──────── */}
            {semConfig && <p role="alert" className="text-[13px]" style={{ color: 'var(--aviso-vermelho)' }}>{t('Não consegui ler o que está gravado. Atualize a página antes de mudar.')}</p>}
            {sumidosCount > 0 && (
                <div className="rounded-2xl overflow-hidden" style={{ background: isDark ? 'rgba(245,158,11,0.06)' : 'rgba(245,158,11,0.04)', border: '1px solid rgba(245,158,11,0.15)' }}>
                    <button
                        onClick={() => setSumidosOpen(!sumidosOpen)}
                        className="w-full flex items-center justify-between px-4 py-3 text-left"
                    >
                        <div className="flex items-center gap-2">
                            <UserX size={16} className="text-amber-400" />
                            <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {t('{n} clientes sumiram', { n: sumidosCount })}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400">
                                {t('mais de {n} dias sem falar com a clínica', { n: sumidosDias })}
                            </span>
                        </div>
                        {sumidosOpen ? <ChevronUp size={16} style={{ color: 'var(--text-muted)' }} /> : <ChevronDown size={16} style={{ color: 'var(--text-muted)' }} />}
                    </button>

                    {sumidosOpen && (
                        <div className="px-4 pb-4 space-y-3 animate-fade-in" style={{ borderTop: '1px solid rgba(245,158,11,0.1)' }}>
                            <p className="text-[11px] pt-3" style={{ color: 'var(--text-muted)' }}>
                                {t('Não escrevem há mais de {n} dias. Uma mensagem pode trazer de volta.', { n: sumidosDias })}
                            </p>

                            {/* Config: toggle + dias */}
                            <div className="flex flex-wrap items-center gap-3">
                                <div className="flex items-center gap-2">
                                    <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{t('Considerar sumido após:')}</span>
                                    {[30, 60, 90].map(d => (
                                        <button
                                            key={d}
                                            onClick={() => {
                                                setSumidosDias(d)
                                                setSumidosConfig(c => ({ ...c, sumidosDias: d }))
                                            }}
                                            className="px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all"
                                            style={{
                                                backgroundColor: sumidosDias === d ? '#F59E0B' : 'var(--bg-surface)',
                                                color: sumidosDias === d ? 'white' : 'var(--text-secondary)',
                                                border: `1px solid ${sumidosDias === d ? '#F59E0B' : 'var(--border-default)'}`,
                                            }}
                                        >
                                            {t('{n} dias', { n: d })}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    onClick={async () => {
                                        setReengajando(true)
                                        try {
                                            // Salvar config dos sumidos
                                            const res = await fetch('/api/configuracoes', {
                                                method: 'PATCH',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({
                                                    configuracoes: {
                                                        sumidosAtivo: sumidosConfig.sumidosAtivo,
                                                        sumidosEnvioAutomatico: sumidosConfig.sumidosEnvioAutomatico,
                                                        sumidosDias: sumidosDias,
                                                        mensagemSumidos: sumidosConfig.mensagemSumidos,
                                                    }
                                                }),
                                            })
                                            if (!res.ok) throw new Error(`salvar sumidos: ${res.status}`)
                                            setSumidosToast(t('Salvo.'))
                                            setTimeout(() => setSumidosToast(''), 3000)
                                        } catch {
                                            setSumidosToast(t('Não consegui salvar. Tente de novo.'))
                                            setTimeout(() => setSumidosToast(''), 3000)
                                        } finally {
                                            setReengajando(false)
                                        }
                                    }}
                                    disabled={reengajando || semConfig}
                                    className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium text-white disabled:opacity-50 transition-all"
                                    style={{ background: 'linear-gradient(135deg, #F59E0B, #D97706)' }}
                                >
                                    {reengajando ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                                    {t('Salvar')}
                                </button>
                            </div>

                            {/* Ligar o envio: desligado até a dona escolher */}
                            <label className="flex items-start gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={sumidosConfig.sumidosEnvioAutomatico}
                                    onChange={e => setSumidosConfig(c => ({ ...c, sumidosEnvioAutomatico: e.target.checked }))}
                                    className="mt-0.5 accent-amber-500"
                                />
                                <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('Enviar esta mensagem automaticamente')}
                                    <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                        {t('Até 10 clientes por dia, pelo WhatsApp. A mesma cliente só recebe de novo depois de 90 dias. Clique em Salvar para valer.')}
                                    </span>
                                </span>
                            </label>

                            {/* Mensagem customizável */}
                            <div>
                                <label className="text-[11px] font-medium block mb-1" style={{ color: 'var(--text-secondary)' }}>
                                    {t('Mensagem para chamar de volta')}
                                </label>
                                <TextoComEtiquetas valor={sumidosConfig.mensagemSumidos} codigos={['{nome}', '{clinica}']} rotulo={t('Mensagem para chamar de volta')} aoMudar={mensagemSumidos => setSumidosConfig(c => ({ ...c, mensagemSumidos }))} rows={4} className="w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none" style={inputStyle} />
                            </div>

                            {sumidosToast && (
                                <span className="text-[12px] font-medium text-green-400">{sumidosToast}</span>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* ──────── Busca & Filtro ──────── */}
            <div className="flex gap-3 flex-wrap">
                <div className="flex-1 min-w-[200px] flex items-center rounded-xl overflow-hidden" style={{ ...inputStyle, padding: 0 }}>
                    <span className="px-3"><Search size={16} style={{ color: 'var(--text-muted)' }} /></span>
                    <input value={busca} onChange={e => setBusca(e.target.value)}
                        placeholder={t('Buscar por nome, telefone, CPF ou email...')}
                        className="flex-1 bg-transparent border-none outline-none px-2 py-2.5 text-sm" style={{ color: 'var(--text-primary)' }} />
                    {busca && <button onClick={() => setBusca('')} className="px-2"><X size={14} style={{ color: 'var(--text-muted)' }} /></button>}
                </div>
                <select value={filtroEtapa} onChange={e => setFiltroEtapa(e.target.value)}
                    className="rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle}>
                    <option value="">{t('Todas')}</option>
                    {ETAPAS.map(e => <option key={e.value} value={e.value}>{t(e.label)}</option>)}
                </select>
            </div>

            {/* ──────── Tabela ──────── */}
            {loading ? (
                <div className="flex items-center justify-center py-20"><Loader2 size={32} className="animate-spin" style={{ color: 'var(--destaque-texto)' }} /></div>
            ) : semLista ? (
                <p role="alert" className="rounded-2xl p-6 text-sm" style={{ background: cardBg, border: cardBorder, color: 'var(--text-primary)' }}>{t('Não consegui carregar a lista. Atualize a página.')}</p>
            ) : contatos.length === 0 ? (
                <div className="text-center py-20 rounded-2xl" style={{ background: cardBg, border: cardBorder }}>
                    <Users size={48} className="mx-auto mb-4" style={{ color: 'var(--text-muted)', opacity: 0.4 }} />
                    <p className="text-lg font-medium" style={{ color: 'var(--text-primary)' }}>{t('Nenhum contato encontrado')}</p>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        {t(busca ? 'Tente outra busca' : 'Toque em Novo contato ou traga do Google')}
                    </p>
                </div>
            ) : (
                <div className="rounded-2xl overflow-hidden" style={{ background: cardBg, border: cardBorder }}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ borderBottom: cardBorder }}>
                                    {['Nome', 'Telefone', 'CPF', 'Nasc.', 'Em que ponto está', 'O que a IARA lembra', 'Ações'].map(h => (
                                        <th key={h} className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{t(h)}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {contatos.map(c => {
                                    const etapaInfo = ETAPAS.find(e => e.value === c.etapa)
                                    const niver = isAniversarioMes(c.dataNascimento)
                                    return (
                                        <tr key={c.id} className="transition-colors hover:bg-white/5" style={{ borderBottom: cardBorder }}>
                                            <td className="px-4 py-3">
                                                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{niver && '🎂 '}{c.nome || '—'}</div>
                                                {c.email && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{c.email}</div>}
                                            </td>
                                            <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--text-primary)' }}>{formatPhone(c.telefone)}</td>
                                            <td className="px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>{c.cpf || '—'}</td>
                                            <td className="px-4 py-3 text-xs" style={{ color: niver ? 'var(--destaque-texto)' : 'var(--text-muted)' }}>{formatDate(c.dataNascimento, locale)}</td>
                                            <td className="px-4 py-3">
                                                <span className="text-[10px] font-bold px-2 py-1 rounded-md"
                                                    style={{ background: `color-mix(in srgb, ${etapaInfo?.cor || 'var(--text-muted)'} 12.5%, transparent)`, color: etapaInfo?.cor || 'var(--text-muted)' }}>
                                                    {etapaInfo?.label || c.etapa}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                {c.memoriaIA ? (
                                                    <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--segunda-texto)' }}>
                                                        <Brain size={12} /> {c.memoriaIA.slice(0, 40)}{c.memoriaIA.length > 40 ? '...' : ''}
                                                    </span>
                                                ) : <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>—</span>}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex items-center gap-1">
                                                    <button onClick={() => openEdit(c)} className="p-1.5 rounded-lg transition-colors hover:bg-white/10" title={t('Editar')}>
                                                        <Pencil size={14} className="text-amber-400" />
                                                    </button>
                                                    <button onClick={() => handleDelete(c.id, c.nome || c.telefone)} className="p-1.5 rounded-lg transition-colors hover:bg-red-500/10" title={t('Excluir')} aria-label={t('Excluir {nome}', { nome: c.nome || c.telefone })}>
                                                        <Trash2 size={14} className="text-red-400" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════════════════════
                   AUTOMAÇÕES DE ANIVERSÁRIO
               ═══════════════════════════════════════════════════════════ */}
            {/* Só depois da lista: antes dela, andava quando a lista chegava. */}
            {anivLoaded && !loading && (
                <div className="rounded-2xl overflow-hidden" style={{ background: cardBg, border: cardBorder }}>
                    <button onClick={() => setAnivOpen(!anivOpen)}
                        className="w-full flex items-center justify-between px-5 py-4 transition-colors hover:bg-white/5">
                        <h2 className="text-base font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                            <Cake size={20} className="text-destaque-texto" /> {t('Mensagens de aniversário')}
                        </h2>
                        {anivOpen ? <ChevronUp size={18} style={{ color: 'var(--text-muted)' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-muted)' }} />}
                    </button>

                    {anivOpen && (
                        <div className="px-5 pb-5 space-y-5">
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                {t('Configure como a IARA cuida dos aniversariantes automaticamente. O nome da cliente, o da clínica, o desconto e a validade a IARA preenche sozinha.')}
                            </p>

                            {/* ── Fluxo de mensagens ── */}
                            <div className="rounded-xl p-4" style={{ background: isDark ? 'color-mix(in srgb, var(--segunda) 4%, transparent)' : 'color-mix(in srgb, var(--segunda) 3%, transparent)', border: '1px solid color-mix(in srgb, var(--segunda) 10%, transparent)' }}>
                                <h3 className="text-sm font-semibold mb-1 flex items-center gap-2" style={{ color: 'var(--segunda-texto)' }}>
                                    <Calendar size={14} /> {t('Quais saem')}
                                </h3>

                                <ToggleBtn on={anivConfig.avisoMensal}
                                    onClick={() => setAnivConfig(p => ({ ...p, avisoMensal: !p.avisoMensal }))}
                                    label={t('📅 Aviso mensal (dia 1)')}
                                    desc={t('No dia 1, a IARA escreve para quem faz aniversário no mês, com o desconto se você ligou')} />

                                <ToggleBtn on={anivConfig.parabensDia}
                                    onClick={() => setAnivConfig(p => ({ ...p, parabensDia: !p.parabensDia }))}
                                    label={t('🎂 Parabéns no dia')}
                                    desc={t('Mensagem especial de parabéns no dia do aniversário')} />

                                <ToggleBtn on={anivConfig.lembretePos7}
                                    onClick={() => setAnivConfig(p => ({ ...p, lembretePos7: !p.lembretePos7 }))}
                                    label={t('⏰ Lembrete 7 dias depois')}
                                    desc={t('7 dias após o aniversário, lembrar que o desconto ainda está disponível')} />

                                <ToggleBtn on={anivConfig.lembretePos15}
                                    onClick={() => setAnivConfig(p => ({ ...p, lembretePos15: !p.lembretePos15 }))}
                                    label={t('⏰ Lembrete 15 dias depois')}
                                    desc={t('15 dias após, segunda lembrança sobre o desconto')} />

                                <ToggleBtn on={anivConfig.ultimoAviso25}
                                    onClick={() => setAnivConfig(p => ({ ...p, ultimoAviso25: !p.ultimoAviso25 }))}
                                    label={t('🔔 Último aviso (25 dias)')}
                                    desc={t('Avisa que faltam 5 dias para o desconto de aniversário acabar')} />
                            </div>

                            {/* ── Desconto ── */}
                            <div className="rounded-xl p-4" style={{ background: isDark ? 'rgba(16,185,129,0.04)' : 'rgba(16,185,129,0.03)', border: '1px solid rgba(16,185,129,0.1)' }}>
                                <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--aviso-verde)' }}>
                                    <Percent size={14} /> {t('Desconto de Aniversário')}
                                </h3>

                                <ToggleBtn on={anivConfig.descontoAtivo}
                                    onClick={() => setAnivConfig(p => ({ ...p, descontoAtivo: !p.descontoAtivo }))}
                                    label={t('Ativar desconto para aniversariantes')}
                                    desc={t('A IARA menciona o desconto nas mensagens de aniversário')} />

                                {anivConfig.descontoAtivo && (
                                    <div className="grid grid-cols-2 gap-3 mt-3">
                                        <div>
                                            <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('% Desconto')}</label>
                                            <select value={anivConfig.descontoPct}
                                                onChange={e => setAnivConfig(p => ({ ...p, descontoPct: Number(e.target.value) }))}
                                                className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle}>
                                                {[5, 10, 15, 20, 25, 30].map(v => <option key={v} value={v}>{v}%</option>)}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Validade (dias)')}</label>
                                            <select value={anivConfig.descontoValidade}
                                                onChange={e => setAnivConfig(p => ({ ...p, descontoValidade: Number(e.target.value) }))}
                                                className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle}>
                                                {[15, 30, 45, 60].map(v => <option key={v} value={v}>{t('{n} dias', { n: v })}</option>)}
                                            </select>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ── Cupom ── */}
                            <div className="rounded-xl p-4" style={{ background: isDark ? 'rgba(249,115,22,0.04)' : 'rgba(249,115,22,0.03)', border: '1px solid rgba(249,115,22,0.1)' }}>
                                <ToggleBtn on={anivConfig.cupomAtivo}
                                    onClick={() => setAnivConfig(p => ({ ...p, cupomAtivo: !p.cupomAtivo }))}
                                    label={t('🎟️ Cupom personalizado')}
                                    desc={t('Gera e envia um código tipo ANIV-MARIA-2026 que a cliente mostra na clínica')} />

                                {anivConfig.cupomAtivo && (
                                    <div className="mt-3">
                                        <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Como o cupom começa')}</label>
                                        <input value={anivConfig.cupomPrefixo}
                                            onChange={e => setAnivConfig(p => ({ ...p, cupomPrefixo: e.target.value.toUpperCase() }))}
                                            className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle}
                                            placeholder="ANIV" maxLength={10} />
                                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                                            {t('Exemplo: {codigo}', { codigo: `${anivConfig.cupomPrefixo || 'ANIV'}-MARIA-2026` })}
                                        </p>
                                    </div>
                                )}
                            </div>

                            {/* ── Combo Aniversário ── */}
                            <div className="rounded-xl p-4" style={{ background: isDark ? 'rgba(236,72,153,0.04)' : 'rgba(236,72,153,0.03)', border: '1px solid rgba(236,72,153,0.1)' }}>
                                <ToggleBtn on={anivConfig.comboAtivo}
                                    onClick={() => setAnivConfig(p => ({ ...p, comboAtivo: !p.comboAtivo }))}
                                    label={t('🎁 Pacote de aniversário')}
                                    desc={t('Ofereça um pacote especial (ex: limpeza + peeling + hidratação) com preço de aniversariante')} />

                                {anivConfig.comboAtivo && (
                                    <div className="mt-3">
                                        <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('O que vem no pacote')}</label>
                                        <textarea value={anivConfig.comboDescricao}
                                            onChange={e => setAnivConfig(p => ({ ...p, comboDescricao: e.target.value }))}
                                            className="w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none" style={inputStyle} rows={3}
                                            placeholder={t('Ex: Limpeza de pele + Peeling + Hidratação com preço especial. Válido no mês do aniversário!')} />
                                    </div>
                                )}
                            </div>

                            {/* ── Lista VIP ── */}
                            <div className="rounded-xl p-4" style={{ background: isDark ? 'color-mix(in srgb, var(--destaque) 4%, transparent)' : 'color-mix(in srgb, var(--destaque) 3%, transparent)', border: '1px solid color-mix(in srgb, var(--destaque) 10%, transparent)' }}>
                                <ToggleBtn on={anivConfig.listaVipMensal}
                                    onClick={() => setAnivConfig(p => ({ ...p, listaVipMensal: !p.listaVipMensal }))}
                                    label={t('👑 Lista do mês para você')}
                                    desc={t('No dia 1 de cada mês, a IARA manda para você a lista de quem faz aniversário')} />
                            </div>

                            {/* ── Mensagens personalizadas ── */}
                            <div className="rounded-xl p-4" style={{ background: isDark ? 'rgba(255,255,255,0.02)' : 'color-mix(in srgb, var(--forte) 2%, transparent)', border: cardBorder }}>
                                <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                    ✍️ {t('O texto das mensagens')}
                                </h3>

                                <div className="space-y-3">
                                    <div>
                                        <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>
                                            {t('Mensagem de Parabéns')}
                                        </label>
                                        <TextoComEtiquetas valor={anivConfig.mensagemParabens} codigos={['{nome}', '{clinica}', '{desconto}', '{validade}']} rotulo={t('Mensagem de parabéns')} aoMudar={mensagemParabens => setAnivConfig(p => ({ ...p, mensagemParabens }))} rows={4} className="w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none" style={inputStyle} />
                                    </div>

                                    {anivConfig.descontoAtivo && (
                                        <div>
                                            <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>
                                                {t('Mensagem de Desconto')}
                                            </label>
                                            <TextoComEtiquetas valor={anivConfig.mensagemDesconto} codigos={['{nome}', '{clinica}', '{desconto}', '{validade}']} rotulo={t('Mensagem de desconto')} aoMudar={mensagemDesconto => setAnivConfig(p => ({ ...p, mensagemDesconto }))} rows={4} className="w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none" style={inputStyle} />
                                        </div>
                                    )}

                                </div>
                            </div>

                            {/* Salvar */}
                            <button onClick={saveAnivConfig} disabled={anivSaving || semConfig}
                                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-semibold text-sm transition-all hover:scale-[1.02]"
                                style={{ background: 'linear-gradient(135deg, var(--destaque-fundo), var(--destaque-escuro))', color: '#fff' }}>
                                {anivSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                                {t('Salvar configurações de aniversário')}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* ══════════ Modal CRUD ══════════ */}
            {modalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setModalOpen(false)}>
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
                    <div className="relative w-full max-w-lg rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
                        style={{ background: isDark ? 'var(--escuro)' : 'var(--bg-secondary)', border: cardBorder }}
                        onClick={e => e.stopPropagation()}>

                        <div className="flex items-center justify-between mb-5">
                            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                {t(editingId ? 'Editar contato' : 'Novo contato')}
                            </h2>
                            <button onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-white/10">
                                <X size={18} style={{ color: 'var(--text-muted)' }} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Nome *')}</label>
                                <input value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))}
                                    className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle} placeholder="Maria Silva" />
                            </div>
                            <div>
                                <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Telefone *')}</label>
                                <div className="flex items-center rounded-xl overflow-hidden" style={{ ...inputStyle, padding: 0 }}>
                                    <span className="px-3 py-2.5 text-xs font-semibold shrink-0" style={{ background: 'color-mix(in srgb, var(--segunda) 15%, transparent)', color: 'var(--segunda-texto)' }}>{form.telefone.startsWith('+') ? t('País') : '+55'}</span>
                                    <input value={form.telefone} onChange={e => { setRepetida(null); setForm(f => ({ ...f, telefone: (/^\D*\+/.test(e.target.value) ? '+' : '') + e.target.value.replace(/\D/g, '') })) }}
                                        className="flex-1 bg-transparent border-none outline-none px-3 py-2.5 text-sm" style={{ color: 'var(--text-primary)' }}
                                        placeholder="11999998888" maxLength={22} type="tel" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>CPF</label>
                                    <input value={form.cpf} onChange={e => setForm(f => ({ ...f, cpf: e.target.value }))}
                                        className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle} placeholder="000.000.000-00" />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('E-mail')}</label>
                                    <input value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                                        className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle} placeholder="maria@email.com" type="email" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-semibold mb-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                                        <Cake size={12} /> {t('Data de Nascimento')}
                                    </label>
                                    <input value={form.dataNascimento} onChange={e => setForm(f => ({ ...f, dataNascimento: e.target.value }))}
                                        className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle} type="date" />
                                </div>
                                <div>
                                    <label className="text-xs font-semibold mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Em que ponto ela está')}</label>
                                    <select value={form.etapa} onChange={e => setForm(f => ({ ...f, etapa: e.target.value }))}
                                        className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={inputStyle}>
                                        {ETAPAS.map(e => <option key={e.value} value={e.value}>{t(e.label)}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-semibold mb-1 flex items-center gap-1" style={{ color: 'var(--segunda-texto)' }}>
                                    <Brain size={12} /> {t('O que a IARA deve lembrar')}
                                </label>
                                <textarea value={form.memoriaIA} onChange={e => setForm(f => ({ ...f, memoriaIA: e.target.value }))}
                                    className="w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none" style={inputStyle} rows={3}
                                    placeholder={t('Ex: Gestante, prefere manhã, alérgica a látex...')} />
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                                    {t('A IARA lê isto antes de cada conversa com ela.')}
                                </p>
                            </div>
                            <div>
                                <label className="text-xs font-semibold mb-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                                    <FileText size={12} /> {t('Notas internas')}
                                </label>
                                <textarea value={form.notas} onChange={e => setForm(f => ({ ...f, notas: e.target.value }))}
                                    className="w-full rounded-xl px-3 py-2.5 text-sm outline-none resize-none" style={inputStyle} rows={2}
                                    placeholder={t('Só você vê. A IARA não lê.')} />
                            </div>
                        </div>

                        {erroForm && <p role="alert" className="text-xs text-red-500 mt-4">{t(erroForm)}</p>}
                        {repetida && (
                            <div role="alert" className="rounded-xl p-3 mt-4" style={{ border: '1px solid var(--destaque)' }}>
                                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>{t('Já existe {nome} com este telefone', { nome: repetida.nome || repetida.telefone })}</p>
                                <div className="flex flex-wrap gap-2 mt-3">
                                    <button onClick={() => openEdit(repetida)} className="px-4 py-2 rounded-xl text-sm font-semibold" style={{ background: 'var(--destaque-fundo)', color: '#fff' }}>{t('Usar a ficha que já existe')}</button>
                                    <button onClick={() => handleSave(repetida.id)} disabled={saving} className="px-4 py-2 rounded-xl text-sm font-medium" style={{ color: 'var(--text-primary)', border: cardBorder }}>{t('Corrigir o nome para {nome}', { nome: form.nome.trim() })}</button>
                                </div>
                            </div>
                        )}

                        <div className="flex justify-end gap-2 mt-6">
                            <button onClick={() => setModalOpen(false)}
                                className="px-4 py-2 rounded-xl text-sm font-medium transition-all hover:bg-white/10"
                                style={{ color: 'var(--text-muted)', border: cardBorder }}>{t('Cancelar')}</button>
                            <button onClick={() => handleSave()} disabled={saving || !!repetida || !form.nome.trim() || !form.telefone.trim()}
                                className="flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold transition-all hover:scale-105 disabled:opacity-50"
                                style={{ background: 'linear-gradient(135deg, var(--destaque-fundo), var(--destaque-escuro))', color: '#fff' }}>
                                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                {t(editingId ? 'Salvar' : 'Criar')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
