'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Loader2, ChevronLeft, ChevronRight, Clock, Phone, Settings, CalendarDays, Link2, ExternalLink, CheckCircle2, XCircle, Plus, User, X, Filter, Pencil } from 'lucide-react'
import { useBasico } from '@/components/Basico'
import { useT } from '@/components/IdiomaProvider'
import PendenciasDaAgenda from '@/components/PendenciasDaAgenda'
import CampoFaixa from '@/components/CampoFaixa'
import CampoWhatsapp from '@/components/CampoWhatsapp'
import { andarNaAgenda, faixaCerta, lerFaixa, periodoDoMes, type ModoDaAgenda } from '@/lib/agenda/calculo'

interface ProcedimentoProf {
    id: number
    nome: string
    valor: number
    desconto: number
    parcelas: number
    duracao: number
    descricao: string
    posProcedimento: string
}

interface Profissional {
    id: string
    nome: string
    especialidade: string | null
    fotoUrl: string | null
    procedimentos?: ProcedimentoProf[]
}

interface Agendamento {
    id: string
    nomePaciente: string
    telefone: string
    procedimento: string
    data: string
    horario: string
    duracao: number
    status: string
    origem: string
    observacao: string | null
    profissional: Profissional
    profissionalId: string
}

interface AgendaConfig {
    horarioSemana: string
    almocoSemana: string
    atendeSabado: boolean
    horarioSabado: string
    almocoSabado: string
    atendeDomingo: boolean
    horarioDomingo: string
    almocoDomingo: string
    atendeFeriado: boolean
    horarioFeriado: string
    almocoFeriado: string
    intervaloAtendimento: number
    googleCalendarToken: string | null
    googleCalendarId: string | null
}

type ViewMode = ModoDaAgenda

const CAMPOS_DE_HORARIO = ['horarioSemana', 'almocoSemana', 'horarioSabado', 'almocoSabado', 'horarioDomingo', 'almocoDomingo', 'horarioFeriado', 'almocoFeriado'] as const

const STATUS_CORES: Record<string, string> = {
    confirmado: '#06D6A0',
    pendente: '#EAB308',
    cancelado: '#EF4444',
    realizado: '#3B82F6',
    reagendado: '#A855F7',
    noshow: '#6B7280',
}

const STATUS_LABELS: Record<string, string> = {
    pendente: 'Pendente',
    confirmado: 'Confirmado',
    realizado: 'Realizado',
    cancelado: 'Cancelado',
    reagendado: 'Reagendado',
    noshow: 'Não compareceu',
}

const cardStyle = { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }

/** AAAA-MM-DD no relógio do navegador (toISOString viraria o dia depois das 21h). */
const chaveDoDia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** 'AAAA-MM-DD' → meia-noite no relógio do navegador. */
const diaDaChave = (chave: string) => { const [a, m, d] = chave.slice(0, 10).split('-').map(Number); return new Date(a, m - 1, d) }

export default function AgendaPage() {
    const { t, locale } = useT()
    const basico = useBasico()
    const [agendamentos, setAgendamentos] = useState<Agendamento[]>([])
    const [profissionais, setProfissionais] = useState<Profissional[]>([])
    const [loading, setLoading] = useState(true)
    // O mês e a semana na tela são sempre os do dia escolhido.
    const [diaSelecionado, setDiaSelecionado] = useState(new Date())
    const [viewMode, setViewMode] = useState<ViewMode>('mensal')
    const [filtroProf, setFiltroProf] = useState<string>('todos')
    const [configAberta, setConfigAberta] = useState(false)
    const [modalAberto, setModalAberto] = useState(false)
    const [editando, setEditando] = useState<Agendamento | null>(null)
    const [config, setConfig] = useState<AgendaConfig>({
        horarioSemana: '',
        almocoSemana: '',
        atendeSabado: false,
        horarioSabado: '',
        almocoSabado: '',
        atendeDomingo: false,
        horarioDomingo: '',
        almocoDomingo: '',
        atendeFeriado: false,
        horarioFeriado: '',
        almocoFeriado: '',
        intervaloAtendimento: 15,
        googleCalendarToken: null,
        googleCalendarId: null,
    })
    // O que está gravado. null = ainda não carregou, e aí não se salva por cima.
    const [configSalva, setConfigSalva] = useState<AgendaConfig | null>(null)
    const [savingConfig, setSavingConfig] = useState(false)
    const [aviso, setAviso] = useState('')

    // Fetch profissionais (rota correta com procedimentos inclusos)
    useEffect(() => {
        fetch('/api/clinica/profissionais')
            .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
            .then(data => setProfissionais(data.profissionais || data || []))
            .catch(err => { console.error('[Agenda] profissionais:', err); setAviso('Não consegui carregar as profissionais. Atualize a página.') })
    }, [])

    // O mês na tela, com as semanas das pontas inteiras (a visão semanal atravessa a virada do mês).
    const { de, ate } = periodoDoMes(chaveDoDia(diaSelecionado))
    const ultimaBusca = useRef(0)
    const fetchAgendamentos = useCallback(() => {
        const params = new URLSearchParams({ dataInicio: de, dataFim: ate })
        if (filtroProf !== 'todos') params.set('profissionalId', filtroProf)
        // Setas rápidas: a resposta de um mês que já saiu da tela não entra por cima.
        const busca = ++ultimaBusca.current

        fetch(`/api/calendario?${params}`)
            .then(r => r.json())
            .then(data => {
                if (!Array.isArray(data)) throw new Error('resposta inesperada')
                if (busca === ultimaBusca.current) setAgendamentos(data)
            })
            .catch(() => { if (busca === ultimaBusca.current) { setAgendamentos([]); setAviso('Não consegui carregar a agenda. Atualize a página.') } })
            .finally(() => { if (busca === ultimaBusca.current) setLoading(false) })
    }, [de, ate, filtroProf])

    useEffect(() => {
        setLoading(true)
        fetchAgendamentos()
    }, [fetchAgendamentos])

    // Fetch clinica config
    useEffect(() => {
        fetch('/api/clinica')
            .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
            .then(data => {
                const gravada: AgendaConfig = {
                    horarioSemana: data.horarioSemana || '',
                    almocoSemana: data.almocoSemana || '',
                    atendeSabado: !!data.atendeSabado,
                    horarioSabado: data.horarioSabado || '',
                    almocoSabado: data.almocoSabado || '',
                    atendeDomingo: !!data.atendeDomingo,
                    horarioDomingo: data.horarioDomingo || '',
                    almocoDomingo: data.almocoDomingo || '',
                    atendeFeriado: !!data.atendeFeriado,
                    horarioFeriado: data.horarioFeriado || '',
                    almocoFeriado: data.almocoFeriado || '',
                    intervaloAtendimento: data.intervaloAtendimento ?? 15,
                    googleCalendarToken: data.googleCalendarToken || null,
                    googleCalendarId: data.googleCalendarId || null,
                }
                setConfig(gravada)
                setConfigSalva(gravada)
            })
            .catch(err => { console.error('[Agenda] configuração:', err); setAviso('Não consegui carregar o horário de atendimento. Atualize a página.') })
    }, [])

    // Save config
    const salvarConfig = async () => {
        if (!configSalva) return
        if (CAMPOS_DE_HORARIO.some(c => config[c] && config[c] !== configSalva[c] && !faixaCerta(config[c]))) {
            setAviso(t('Há um horário incompleto. Confira o que está em vermelho.'))
            return
        }
        if ((config.atendeSabado && !config.horarioSabado) || (config.atendeDomingo && !config.horarioDomingo)) {
            setAviso(t('Preencha o horário dos dias em que a clínica atende.'))
            return
        }
        setSavingConfig(true)
        try {
            const res = await fetch('/api/clinica', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    horarioSemana: config.horarioSemana,
                    almocoSemana: config.almocoSemana,
                    atendeSabado: config.atendeSabado,
                    horarioSabado: config.horarioSabado,
                    almocoSabado: config.almocoSabado,
                    atendeDomingo: config.atendeDomingo,
                    horarioDomingo: config.horarioDomingo,
                    almocoDomingo: config.almocoDomingo,
                    atendeFeriado: config.atendeFeriado,
                    horarioFeriado: config.horarioFeriado,
                    almocoFeriado: config.almocoFeriado,
                    intervaloAtendimento: config.intervaloAtendimento,
                }),
            })
            if (res.ok) { setConfigSalva(config); setAviso('') }
            else {
                const { error } = await res.json().catch(() => ({ error: '' }))
                // 400 = o servidor disse o que corrigir; tentar de novo não resolve.
                setAviso(res.status === 400 && error ? error : 'Não consegui salvar o horário de atendimento. Tente de novo.')
            }
        } catch { setAviso('Erro de conexão') }
        setSavingConfig(false)
    }

    // Mudar status do agendamento
    const mudarStatus = async (ag: Agendamento, novoStatus: string) => {
        try {
            const res = await fetch('/api/calendario', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: ag.id, status: novoStatus, visto: { status: ag.status, data: String(ag.data).slice(0, 10), horario: ag.horario } })
            })
            const dados = await res.json()
            if (!res.ok) { if (res.status === 409) fetchAgendamentos(); setAviso(dados.error || 'Não consegui mudar o agendamento. Tente de novo.'); return }
            setAgendamentos(prev => prev.map(a => a.id === ag.id ? dados : a))
            setAviso(dados.aviso || '')
        } catch { setAviso('Erro de conexão') }
    }

    // Calendar helpers
    const ano = diaSelecionado.getFullYear()
    const mes = diaSelecionado.getMonth()
    const primeiroDia = new Date(ano, mes, 1).getDay()
    const totalDias = new Date(ano, mes + 1, 0).getDate()
    // Dom, Seg, ... no idioma do painel (1/1/2023 foi domingo)
    const diasSemana = Array.from({ length: 7 }, (_, i) => {
        const s = new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' }).replace('.', '').slice(0, 3)
        return s.charAt(0).toUpperCase() + s.slice(1)
    })

    const hoje = new Date()
    const isHoje = (dia: number) => hoje.getFullYear() === ano && hoje.getMonth() === mes && hoje.getDate() === dia
    const isDiaSel = (dia: number) => diaSelecionado.getFullYear() === ano && diaSelecionado.getMonth() === mes && diaSelecionado.getDate() === dia

    // Compara pela data escrita, sem converter fuso (evita virar o dia anterior no Brasil)
    const getAgendDia = (date: Date) => agendamentos.filter(a => String(a.data).slice(0, 10) === chaveDoDia(date))
    const getAgendDiaNum = (dia: number) => getAgendDia(new Date(ano, mes, dia))

    const andar = (sentido: number) => setDiaSelecionado(diaDaChave(andarNaAgenda(chaveDoDia(diaSelecionado), viewMode, sentido)))

    const selectDay = (dia: number) => {
        setDiaSelecionado(new Date(ano, mes, dia))
    }

    const getWeekDays = () => {
        const startOfWeek = new Date(diaSelecionado)
        startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay())
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(startOfWeek)
            d.setDate(d.getDate() + i)
            return d
        })
    }

    const agendDiaSel = getAgendDia(diaSelecionado)
    const semana = getWeekDays()
    const diaEMes = (d: Date) => d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
    const tituloDoPeriodo = viewMode === 'mensal' ? diaSelecionado.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
        : viewMode === 'semanal' ? `${diaEMes(semana[0])} – ${diaEMes(semana[6])}` : diaEMes(diaSelecionado)
    const naTela = viewMode === 'diario' ? agendDiaSel : viewMode === 'semanal' ? semana.flatMap(getAgendDia)
        : agendamentos.filter(a => String(a.data).startsWith(chaveDoDia(diaSelecionado).slice(0, 7)))
    const horarioIlegivel = !!configSalva && [
        configSalva.horarioSemana, configSalva.almocoSemana, configSalva.atendeSabado && configSalva.horarioSabado,
        configSalva.atendeDomingo && configSalva.horarioDomingo, configSalva.atendeFeriado && configSalva.horarioFeriado,
    ].some(h => h && !lerFaixa(h))
    const googleConectado = !!config.googleCalendarToken

    // Build calendar grid
    const cells: (number | null)[] = []
    for (let i = 0; i < primeiroDia; i++) cells.push(null)
    for (let d = 1; d <= totalDias; d++) cells.push(d)

    if (loading) {
        return <div className="flex items-center justify-center h-96"><Loader2 size={24} className="animate-spin text-destaque-texto" /></div>
    }

    return (
        <div className="max-w-5xl animate-fade-in">
            {aviso && (
                <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-[12px]" style={{ backgroundColor: '#F59E0B1A', color: 'var(--text-primary)', border: '1px solid #F59E0B55' }}>
                    <span>{t(aviso)}</span>
                    <button onClick={() => setAviso('')} aria-label={t('Fechar')}><X size={14} /></button>
                </div>
            )}
            <PendenciasDaAgenda />
            {/* Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-6 gap-3">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>{t('Agenda')} 🗓</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        {t(naTela.length !== 1 ? '{n} agendamentos' : '{n} agendamento', { n: naTela.length })} {filtroProf !== 'todos' ? `• ${profissionais.find(p => p.id === filtroProf)?.nome}` : ''}
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {/* Botão Novo Agendamento */}
                    <button
                        onClick={() => setModalAberto(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-all hover:opacity-80"
                        style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}
                    >
                        <Plus size={14} /> {t('Novo')}
                    </button>

                    {/* Filtro profissional */}
                    {profissionais.length > 0 && (
                        <div className="flex items-center gap-1 px-2 py-1 rounded-xl" style={cardStyle}>
                            <Filter size={12} style={{ color: 'var(--text-muted)' }} />
                            <select
                                value={filtroProf}
                                onChange={e => setFiltroProf(e.target.value)}
                                className="text-[11px] font-medium bg-transparent border-none outline-none cursor-pointer"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                <option value="todos">{t('Todos')}</option>
                                {profissionais.map(p => (
                                    <option key={p.id} value={p.id}>{p.nome}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {/* View mode buttons */}
                    <div className="flex rounded-xl overflow-hidden" style={cardStyle}>
                        {(['mensal', 'semanal', 'diario'] as ViewMode[]).map(mode => (
                            <button
                                key={mode}
                                onClick={() => setViewMode(mode)}
                                className="px-3 py-1.5 text-[11px] font-semibold transition-all capitalize"
                                style={{
                                    backgroundColor: viewMode === mode ? 'var(--destaque-fundo)' : 'transparent',
                                    color: viewMode === mode ? '#FFF' : 'var(--text-muted)',
                                }}
                            >
                                {mode === 'diario' ? t('Diário') : mode === 'mensal' ? t('Mensal') : t('Semanal')}
                            </button>
                        ))}
                    </div>
                    {/* Setas: andam um mês, uma semana ou um dia, conforme a visão */}
                    <button onClick={() => andar(-1)} aria-label={t('Anterior')} className="p-2 rounded-xl transition-all hover:opacity-70" style={cardStyle}>
                        <ChevronLeft size={16} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <span className="text-[13px] font-semibold px-2 capitalize min-w-[140px] text-center" style={{ color: 'var(--text-primary)' }}>{tituloDoPeriodo}</span>
                    <button onClick={() => andar(1)} aria-label={t('Próximo')} className="p-2 rounded-xl transition-all hover:opacity-70" style={cardStyle}>
                        <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                    </button>
                </div>
            </div>

            {/* Calendar Grid — Mensal */}
            {viewMode === 'mensal' && (
                <div className="rounded-2xl overflow-hidden mb-6" style={cardStyle}>
                    <div className="grid grid-cols-7">
                        {diasSemana.map(d => (
                            <div key={d} className="text-center py-2 text-[11px] font-semibold" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>
                                {d}
                            </div>
                        ))}
                    </div>
                    <div className="grid grid-cols-7">
                        {cells.map((dia, i) => {
                            if (dia === null) return <div key={`empty-${i}`} className="min-h-[80px]" style={{ borderBottom: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }} />
                            const agendDia = getAgendDiaNum(dia)
                            const sel = isDiaSel(dia)
                            return (
                                <div
                                    key={dia}
                                    onClick={() => selectDay(dia)}
                                    className="min-h-[80px] p-1.5 relative transition-all cursor-pointer hover:opacity-80"
                                    style={{
                                        borderBottom: '1px solid var(--border-subtle)',
                                        borderRight: '1px solid var(--border-subtle)',
                                        backgroundColor: sel ? 'color-mix(in srgb, var(--destaque) 12%, transparent)' : isHoje(dia) ? 'color-mix(in srgb, var(--destaque) 4%, transparent)' : 'transparent',
                                    }}
                                >
                                    <p className={`text-[11px] font-medium mb-1 ${isHoje(dia) || sel ? 'text-destaque-texto font-bold' : ''}`}
                                        style={{ color: isHoje(dia) || sel ? 'var(--destaque-texto)' : 'var(--text-muted)' }}>
                                        {dia}
                                    </p>
                                    {agendDia.slice(0, 3).map(ag => (
                                        <div key={ag.id} className="mb-0.5 -mx-1 sm:mx-0 px-0.5 sm:px-1.5 py-0.5 rounded text-[9px] truncate text-center sm:text-left"
                                            style={{ backgroundColor: `color-mix(in srgb, ${STATUS_CORES[ag.status] || 'var(--destaque-fundo)'} 8.2%, transparent)`, color: STATUS_CORES[ag.status] || 'var(--destaque-texto)' }}>
                                            <span className="font-medium">{ag.horario}</span><span className="hidden sm:inline"> {ag.nomePaciente.split(' ')[0]}</span>
                                        </div>
                                    ))}
                                    {agendDia.length > 3 && (
                                        <p className="text-[8px] px-1" style={{ color: 'var(--text-muted)' }}>{t('+{n} mais', { n: agendDia.length - 3 })}</p>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </div>
            )}

            {/* Calendar — Semanal */}
            {viewMode === 'semanal' && (
                <div className="rounded-2xl overflow-hidden mb-6" style={cardStyle}>
                    <div className="grid grid-cols-7 semana-empilhada">
                        {semana.map(d => {
                            const dayAgend = getAgendDia(d)
                            const isSel = d.toDateString() === diaSelecionado.toDateString()
                            const isToday = d.toDateString() === hoje.toDateString()
                            return (
                                <div
                                    key={d.toISOString()}
                                    onClick={() => setDiaSelecionado(d)}
                                    className="min-h-[120px] p-2 cursor-pointer transition-all hover:opacity-80"
                                    style={{
                                        borderRight: '1px solid var(--border-subtle)',
                                        backgroundColor: isSel ? 'color-mix(in srgb, var(--destaque) 12%, transparent)' : isToday ? 'color-mix(in srgb, var(--destaque) 4%, transparent)' : 'transparent',
                                    }}
                                >
                                    <p className={`text-[10px] font-semibold mb-1 ${isSel || isToday ? 'text-destaque-texto' : ''}`}
                                        style={{ color: isSel || isToday ? 'var(--destaque-texto)' : 'var(--text-muted)' }}>
                                        {d.toLocaleDateString(locale, { weekday: 'short' })} {d.getDate()}
                                    </p>
                                    {dayAgend.map(ag => (
                                        <div key={ag.id} className="mb-1 px-1.5 py-1 rounded text-[10px]"
                                            style={{ backgroundColor: `color-mix(in srgb, ${STATUS_CORES[ag.status] || 'var(--destaque-fundo)'} 8.2%, transparent)`, color: STATUS_CORES[ag.status] || 'var(--destaque-texto)' }}>
                                            <span className="font-bold">{ag.horario}</span>
                                            <br />{ag.nomePaciente.split(' ')[0]}
                                        </div>
                                    ))}
                                </div>
                            )
                        })}
                    </div>
                </div>
            )}

            {/* View — Diário */}
            {viewMode === 'diario' && (
                <div className="rounded-2xl p-4 mb-6" style={cardStyle}>
                    <div className="flex items-center justify-between mb-4">
                        <button onClick={() => andar(-1)} aria-label={t('Anterior')}
                            className="p-2 rounded-xl hover:opacity-70" style={cardStyle}>
                            <ChevronLeft size={16} style={{ color: 'var(--text-muted)' }} />
                        </button>
                        <h3 className="text-[15px] font-semibold capitalize" style={{ color: 'var(--text-primary)' }}>
                            {diaSelecionado.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
                        </h3>
                        <button onClick={() => andar(1)} aria-label={t('Próximo')}
                            className="p-2 rounded-xl hover:opacity-70" style={cardStyle}>
                            <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                        </button>
                    </div>
                    {agendDiaSel.length === 0 ? (
                        <div className="text-center py-8">
                            <p className="text-2xl mb-1">☀️</p>
                            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{t('Nenhum agendamento neste dia')}</p>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {agendDiaSel.map(ag => (
                                <AgendamentoCard key={ag.id} ag={ag} onStatus={mudarStatus} onEditar={setEditando} />
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Agendamentos do dia selecionado (for mensal/semanal views) */}
            {viewMode !== 'diario' && (
                <div className="mb-6">
                    <h3 className="text-[14px] font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>
                        📋 {diaSelecionado.toDateString() === hoje.toDateString()
                            ? t('Agendamentos de Hoje')
                            : t('Agendamentos — {data}', { data: diaSelecionado.toLocaleDateString(locale, { day: 'numeric', month: 'short' }) })
                        }
                    </h3>
                    <div className="space-y-2">
                        {agendDiaSel.length === 0 ? (
                            <div className="rounded-xl p-4 text-center" style={cardStyle}>
                                <p className="text-2xl mb-1">☀️</p>
                                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                                    {diaSelecionado.toDateString() === hoje.toDateString() ? t('Nenhum agendamento para hoje') : t('Nenhum agendamento neste dia')}
                                </p>
                            </div>
                        ) : (
                            agendDiaSel.map(ag => <AgendamentoCard key={ag.id} ag={ag} onStatus={mudarStatus} onEditar={setEditando} />)
                        )}
                    </div>
                </div>
            )}

            {/* Legenda de status */}
            <div className="flex flex-wrap gap-3 mb-6 px-1">
                {Object.entries(STATUS_LABELS).map(([key, label]) => (
                    <div key={key} className="flex items-center gap-1.5">
                        <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_CORES[key] }} />
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t(label)}</span>
                    </div>
                ))}
            </div>

            {/* Google Calendar Status: a conexão é da IARA completa */}
            {!basico && <div className="rounded-2xl p-4 mb-6" style={cardStyle}>
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: googleConectado ? 'rgba(6,214,160,0.1)' : 'rgba(239,68,68,0.1)' }}>
                        <CalendarDays size={20} style={{ color: googleConectado ? '#06D6A0' : '#EF4444' }} />
                    </div>
                    <div className="flex-1">
                        <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Google Calendar</p>
                        {googleConectado ? (
                            <div className="flex items-center gap-1.5">
                                <CheckCircle2 size={12} className="text-green-400" />
                                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {t('Vinculado • Sync ativada')}
                                </span>
                            </div>
                        ) : (
                            <div className="flex items-center gap-1.5">
                                <XCircle size={12} className="text-red-400" />
                                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {t('Não conectado — Agenda funciona independente')}
                                </span>
                            </div>
                        )}
                    </div>
                    {!googleConectado && (
                        <a href="/instancias" className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-all hover:opacity-80"
                            style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>
                            <Link2 size={12} /> {t('Conectar')}
                        </a>
                    )}
                    {googleConectado && (
                        <a href="/instancias" className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium transition-all hover:opacity-80" style={cardStyle}>
                            <ExternalLink size={12} style={{ color: 'var(--text-muted)' }} />
                            <span style={{ color: 'var(--text-muted)' }}>{t('Gerenciar')}</span>
                        </a>
                    )}
                </div>
            </div>}

            {/* Configurações da Agenda */}
            <div className="rounded-2xl overflow-hidden" style={cardStyle}>
                <button onClick={() => setConfigAberta(!configAberta)} className="w-full flex items-center gap-3 p-4 transition-all hover:opacity-80">
                    <Settings size={18} style={{ color: 'var(--destaque-texto)' }} />
                    <span className="text-[13px] font-semibold flex-1 text-left" style={{ color: 'var(--text-primary)' }}>{t('Configurações da Agenda')}</span>
                    <ChevronRight size={14} className={`transition-transform duration-300 ${configAberta ? 'rotate-90' : ''}`} style={{ color: 'var(--text-muted)' }} />
                </button>

                {horarioIlegivel && <p role="alert" className="px-4 pb-3 text-[12px] text-red-400">{t('Há um horário de atendimento que a agenda não entende. Abra aqui e corrija.')}</p>}
                {configAberta && (
                    <div className="p-4 pt-0 space-y-4">
                        <div className="h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Horário de atendimento (Seg-Sex)')}</label>
                            <CampoFaixa rotulo={t('Horário de atendimento (Seg-Sex)')} value={config.horarioSemana} onChange={v => setConfig(p => ({ ...p, horarioSemana: v }))}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
                        </div>

                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Horário de almoço (Seg-Sex)')}</label>
                            <CampoFaixa rotulo={t('Horário de almoço (Seg-Sex)')} value={config.almocoSemana} onChange={v => setConfig(p => ({ ...p, almocoSemana: v }))}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
                        </div>

                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Intervalo entre atendimentos (min)')}</label>
                            <input type="number" value={config.intervaloAtendimento} onChange={e => setConfig(p => ({ ...p, intervaloAtendimento: Number(e.target.value) }))}
                                className="w-24 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} min={0} max={120} />
                        </div>

                        <div className="h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={config.atendeSabado} onChange={e => setConfig(p => ({ ...p, atendeSabado: e.target.checked }))} className="rounded accent-destaque-fundo" />
                                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{t('Atende sábado')}</span>
                            </label>
                        </div>
                        {config.atendeSabado && (
                            <div className="ml-6"><CampoFaixa rotulo={t('Horário do sábado')} value={config.horarioSabado} onChange={v => setConfig(p => ({ ...p, horarioSabado: v }))}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} /></div>
                        )}

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={config.atendeDomingo} onChange={e => setConfig(p => ({ ...p, atendeDomingo: e.target.checked }))} className="rounded accent-destaque-fundo" />
                                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{t('Atende domingo')}</span>
                            </label>
                        </div>
                        {config.atendeDomingo && (
                            <div className="ml-6"><CampoFaixa rotulo={t('Horário do domingo')} value={config.horarioDomingo} onChange={v => setConfig(p => ({ ...p, horarioDomingo: v }))}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} /></div>
                        )}

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={config.atendeFeriado} onChange={e => setConfig(p => ({ ...p, atendeFeriado: e.target.checked }))} className="rounded accent-destaque-fundo" />
                                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{t('Atende feriados')}</span>
                            </label>
                        </div>
                        {config.atendeFeriado && (
                            <div className="ml-6"><CampoFaixa rotulo={t('Horário dos feriados')} value={config.horarioFeriado} onChange={v => setConfig(p => ({ ...p, horarioFeriado: v }))}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} /></div>
                        )}

                        <div className="pt-2">
                            <button onClick={salvarConfig} disabled={savingConfig || !configSalva}
                                className="px-5 py-2 rounded-xl text-[12px] font-semibold transition-all hover:opacity-80 disabled:opacity-50"
                                style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>
                                {savingConfig ? t('Salvando...') : t('Salvar configurações')}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Modal — novo agendamento ou mudança em um que já existe */}
            {(modalAberto || editando) && (
                <AgendamentoModal
                    ag={editando}
                    profissionais={profissionais}
                    diaSelecionado={diaSelecionado}
                    onClose={() => { setModalAberto(false); setEditando(null) }}
                    onSalvo={(avisoDoServidor, data) => {
                        setModalAberto(false); setEditando(null); setAviso(avisoDoServidor)
                        fetchAgendamentos()
                        if (data) setDiaSelecionado(diaDaChave(data))
                    }}
                />
            )}
        </div>
    )
}

// ==========================================
// Card de agendamento com botões de status
// ==========================================
function AgendamentoCard({ ag, onStatus, onEditar }: { ag: Agendamento; onStatus: (ag: Agendamento, status: string) => void; onEditar: (ag: Agendamento) => void }) {
    const { t } = useT()
    const [menuAberto, setMenuAberto] = useState(false)

    return (
        <div className="rounded-xl p-3 flex items-center gap-3" style={cardStyle}>
            <div className="w-1 h-12 rounded-full" style={{ backgroundColor: STATUS_CORES[ag.status] || 'var(--destaque-fundo)' }} />
            <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{ag.nomePaciente}</p>
                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{ag.procedimento || t('Consulta')}{ag.origem === 'link_publico' && ` · ${t('pelo aplicativo')}`}</p>
                {ag.profissional && (
                    <div className="flex items-center gap-1 mt-0.5">
                        <User size={9} style={{ color: 'var(--destaque-texto)' }} />
                        <span className="text-[9px] font-medium" style={{ color: 'var(--destaque-texto)' }}>{ag.profissional.nome}</span>
                    </div>
                )}
            </div>
            <div className="text-right">
                <div className="flex items-center gap-1">
                    <Clock size={11} style={{ color: 'var(--text-muted)' }} />
                    <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{ag.horario}</span>
                </div>
                {ag.telefone && (
                    <div className="flex items-center gap-1 mt-0.5">
                        <Phone size={9} style={{ color: 'var(--text-muted)' }} />
                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{ag.telefone}</span>
                    </div>
                )}
            </div>
            {['pendente', 'confirmado', 'realizado'].includes(ag.status) && (
                <button onClick={() => onEditar(ag)} aria-label={t('Editar agendamento de {nome}', { nome: ag.nomePaciente })} title={t('Editar')}
                    className="p-1.5 rounded-lg hover:opacity-70 transition-all" style={cardStyle}>
                    <Pencil size={13} style={{ color: 'var(--text-muted)' }} />
                </button>
            )}
            {/* Status badge + menu */}
            <div className="relative">
                <button
                    onClick={() => setMenuAberto(!menuAberto)}
                    className="px-2 py-0.5 rounded-full text-[9px] font-medium cursor-pointer hover:opacity-80 transition-all"
                    style={{ backgroundColor: `color-mix(in srgb, ${STATUS_CORES[ag.status] || 'var(--destaque-fundo)'} 8.2%, transparent)`, color: STATUS_CORES[ag.status] || 'var(--destaque-texto)' }}
                >
                    {STATUS_LABELS[ag.status] ? t(STATUS_LABELS[ag.status]) : ag.status}
                </button>
                {menuAberto && (
                    <div className="absolute right-0 top-6 z-50 rounded-xl shadow-lg py-1 min-w-[140px]" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                        {Object.entries(STATUS_LABELS).filter(([k]) => k !== ag.status).map(([key, label]) => (
                            <button
                                key={key}
                                onClick={() => { onStatus(ag, key); setMenuAberto(false) }}
                                className="w-full text-left px-3 py-1.5 text-[11px] hover:opacity-70 transition-all flex items-center gap-2"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: STATUS_CORES[key] }} />
                                {t(label)}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}

// ==========================================
// Modal — novo agendamento, ou mudança em um que já existe (`ag`)
// ==========================================
function AgendamentoModal({ ag, profissionais, diaSelecionado, onClose, onSalvo }: {
    ag: Agendamento | null
    profissionais: Profissional[]
    diaSelecionado: Date
    onClose: () => void
    /** `data` = o dia em que a consulta ficou, para a agenda abrir nele. */
    onSalvo: (aviso: string, data?: string) => void
}) {
    const { t } = useT()
    const [form, setForm] = useState({
        profissionalId: ag?.profissionalId || profissionais[0]?.id || '',
        nomePaciente: ag?.nomePaciente || '',
        telefone: '',
        procedimento: ag?.procedimento || '',
        data: ag ? String(ag.data).slice(0, 10) : chaveDoDia(diaSelecionado),
        horario: ag?.horario || '09:00',
        duracao: ag?.duracao || 30,
        observacao: ag?.observacao || '',
    })
    const [salvando, setSalvando] = useState(false)
    const [erro, setErro] = useState('')
    // Dia fechado ou horário que já passou: o servidor pergunta antes de gravar.
    const [confirmar, setConfirmar] = useState(false)
    const [sugestoes, setSugestoes] = useState<{ data: string; horarios: string[] }[]>([])

    // Mudou qualquer coisa: a resposta anterior do servidor não vale mais.
    const mudar = (parte: Partial<typeof form>) => { setForm(p => ({ ...p, ...parte })); setErro(''); setConfirmar(false); setSugestoes([]) }

    const antes = ag && {
        status: ag.status, data: String(ag.data).slice(0, 10), horario: ag.horario, duracao: ag.duracao,
        profissionalId: ag.profissionalId, procedimento: ag.procedimento, observacao: ag.observacao,
    }
    const trocouHorario = !!antes && (form.data !== antes.data || form.horario !== antes.horario || form.profissionalId !== antes.profissionalId)

    const salvar = async () => {
        if (!form.procedimento.trim() || (!ag && (!form.nomePaciente.trim() || !form.telefone))) {
            setErro(ag ? 'Preencha o procedimento' : 'Preencha nome, telefone e procedimento')
            return
        }
        if (!form.data || !form.horario) { setErro('Confira a data e o horário'); return }
        if (!(form.duracao >= 1)) { setErro('Confira a duração'); return }
        // Na mudança vai só o que mudou, com o que estava na tela: se outra pessoa mexeu antes, o servidor avisa.
        const mudancas = antes && {
            ...(form.profissionalId !== antes.profissionalId ? { profissionalId: form.profissionalId } : {}),
            ...(form.procedimento !== antes.procedimento ? { procedimento: form.procedimento } : {}),
            ...(form.data !== antes.data ? { data: form.data } : {}),
            ...(form.horario !== antes.horario ? { horario: form.horario } : {}),
            ...(form.duracao !== antes.duracao ? { duracao: form.duracao } : {}),
            ...(form.observacao !== (antes.observacao || '') ? { observacao: form.observacao || null } : {}),
        }
        if (mudancas && !Object.keys(mudancas).length) { onClose(); return }
        setSalvando(true)
        setErro('')
        setSugestoes([])
        try {
            const res = await fetch('/api/calendario', {
                method: ag ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...(ag ? { id: ag.id, visto: antes, ...mudancas } : form), confirmado: confirmar }),
            })
            const data = await res.json()
            if (res.ok) { onSalvo(data.aviso || '', form.data); return }
            // Sem motivo ou 'mudou' numa mudança: o que está neste formulário já não é o que está gravado.
            if (ag && res.status === 409 && (!data.motivo || data.motivo === 'mudou')) { onSalvo(data.error); return }
            setErro(data.error || (ag ? 'Não consegui mudar o agendamento. Tente de novo.' : 'Erro ao criar'))
            setConfirmar(!!data.precisaConfirmar)
            setSugestoes(data.sugestoes || [])
        } catch {
            setErro('Erro de conexão')
        }
        setSalvando(false)
    }

    const inputStyle = { ...cardStyle, color: 'var(--text-primary)' }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
            <div className="w-full max-w-md rounded-2xl p-6 mx-4 max-h-[90vh] overflow-y-auto" style={{ backgroundColor: 'var(--bg-card)' }}>
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>{ag ? t('Editar agendamento') : t('Novo Agendamento')}</h2>
                    <button onClick={onClose} aria-label={t('Fechar')} className="p-1 rounded-lg hover:opacity-70"><X size={18} style={{ color: 'var(--text-muted)' }} /></button>
                </div>

                <div className="space-y-3">
                    {/* Profissional */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Profissional')}</label>
                        <select value={form.profissionalId} onChange={e => mudar({ profissionalId: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle}>
                            {ag && !profissionais.some(p => p.id === ag.profissionalId) && <option value={ag.profissionalId}>{ag.profissional?.nome}</option>}
                            {profissionais.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
                        </select>
                    </div>

                    {ag ? (
                        <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{ag.nomePaciente}{ag.telefone ? ` · ${ag.telefone}` : ''}</p>
                    ) : <>
                    {/* Nome */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Nome da paciente')} *</label>
                        <input type="text" value={form.nomePaciente} onChange={e => mudar({ nomePaciente: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} placeholder={t('Ex: Maria Silva')} />
                    </div>

                    {/* Telefone */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>WhatsApp *</label>
                        <CampoWhatsapp value={form.telefone} onChange={telefone => mudar({ telefone })}
                            inputClassName="w-full min-w-0 px-3 py-2 rounded-xl text-[13px]" style={inputStyle} placeholder={t('Ex: 41 99520-7443')} />
                    </div>
                    </>}

                    {/* Procedimento — select dinâmico com procedimentos do profissional */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Procedimento')} *</label>
                        {(() => {
                            const profSel = profissionais.find(p => String(p.id) === String(form.profissionalId))
                            const procs = profSel?.procedimentos || []
                            return procs.length > 0 ? (
                                <select value={form.procedimento} onChange={e => {
                                    const nome = e.target.value
                                    const proc = procs.find(pp => pp.nome === nome)
                                    mudar({ procedimento: nome, duracao: proc?.duracao || form.duracao })
                                }}
                                    className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle}>
                                    <option value="">{t('Selecione...')}</option>
                                    {form.procedimento && !procs.some(pp => pp.nome === form.procedimento) && <option value={form.procedimento}>{form.procedimento}</option>}
                                    {procs.map(pp => <option key={pp.id} value={pp.nome}>{pp.nome} — R$ {Number(pp.valor).toFixed(0)}</option>)}
                                </select>
                            ) : (
                                <input type="text" value={form.procedimento} onChange={e => mudar({ procedimento: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} placeholder={t('Ex: Botox')} />
                            )
                        })()}
                    </div>

                    {/* Data + Horário */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Data')}</label>
                            <input type="date" value={form.data} onChange={e => mudar({ data: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} />
                        </div>
                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Horário')}</label>
                            <input type="time" value={form.horario} onChange={e => mudar({ horario: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} />
                        </div>
                    </div>

                    {/* Duração */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Duração (min)')}</label>
                        <input type="number" value={form.duracao} onChange={e => mudar({ duracao: Number(e.target.value) })}
                            className="w-24 px-3 py-2 rounded-xl text-[13px]" style={inputStyle} min={5} max={480} />
                    </div>

                    {/* Observação */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Observação')}</label>
                        <textarea value={form.observacao} onChange={e => mudar({ observacao: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl text-[13px] min-h-[60px]" style={inputStyle} placeholder={t('Notas internas...')} />
                    </div>

                    {trocouHorario && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('A paciente não recebe mensagem desta mudança. Avise você o novo horário.')}</p>}
                    {erro && <p role="alert" className="text-[11px] text-red-400">{t(erro)}</p>}
                    {sugestoes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('Livres mais perto:')}</span>
                            {sugestoes.flatMap(d => d.horarios.map(h => (
                                <button key={d.data + h} type="button" onClick={() => mudar({ data: d.data, horario: h })}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-medium" style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 12.5%, transparent)', color: 'var(--destaque-texto)' }}>
                                    {d.data.slice(8)}/{d.data.slice(5, 7)} {h}
                                </button>
                            )))}
                        </div>
                    )}

                    <button onClick={salvar} disabled={salvando}
                        className="w-full py-2.5 rounded-xl text-[13px] font-semibold transition-all hover:opacity-80 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>
                        {salvando ? t(ag ? 'Salvando...' : 'Criando...') : confirmar ? t('Gravar assim mesmo') : `✓ ${ag ? t('Salvar mudanças') : t('Criar Agendamento')}`}
                    </button>
                </div>
            </div>
        </div>
    )
}
