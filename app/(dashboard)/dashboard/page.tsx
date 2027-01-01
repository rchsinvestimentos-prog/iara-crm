'use client'

import { useEffect, useState } from 'react'
import { MessageSquare, Users, Calendar, TrendingUp, ArrowUpRight, Sparkles, Loader2, Clock, DollarSign, UserPlus, Target, WifiOff, Wifi, UserX, Star } from 'lucide-react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useT } from '@/components/IdiomaProvider'
import { useMoedaClinica } from '@/lib/moeda-clinica'
import { useDentro } from '@/lib/dentro'
import OnboardingChecklist, { type OnboardingStatus } from '@/components/OnboardingChecklist'
import AReceber from '@/components/AReceber'

const PausarIARA = dynamic(() => import('@/components/PausarIARA'), { ssr: false })
const UpsellBanner = dynamic(() => import('@/components/UpsellBanner'), { ssr: false })

interface ROI {
    tempoEconomizadoHoras: number | null
    /** null = o servidor não conseguiu calcular */
    faturamentoEstimado: number | null
    /** Horários que não entraram na conta: o procedimento não tem preço no cadastro. */
    semPreco?: number
    contatosMes: number | null
    mensagensMes: number | null
    agendamentosMes: number | null
    /** o mês inteiro, com o que a clínica marcou à mão */
    mesTodo?: { horarios: number; soma: number; semPreco: number } | null
    creditosUsados: number
    creditosMensais: number
    percentualCreditos: number
}

interface Stats {
    mensagensHoje: number | null
    agendamentosHoje: number | null
    totalConversas: number | null
    totalContatos?: number | null
    creditosRestantes: number
    plano: number
    nomeClinica: string
    nomeIA: string
    conversasRecentes: { telefone: string; nome: string; ultimaMensagem: string; ultimaData: string }[] | null
    fonte: string
    roi?: ROI
    clientesSumidos?: number | null
    npsMedio?: number | null
    totalAvaliacoes?: number | null
}

interface AgendamentoReal {
    id: number
    nome_paciente: string
    telefone: string
    procedimento: string
    data_agendamento: string
    horario: string
    status: string
}

function timeAgo(dateStr: string, t: (texto: string) => string): string {
    const now = new Date()
    const date = new Date(dateStr)
    const diffMs = now.getTime() - date.getTime()
    const mins = Math.floor(diffMs / 60000)
    if (mins < 1) return t('agora')
    if (mins < 60) return `${mins} min`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h`
    return `${Math.floor(hrs / 24)}d`
}

function formatHora(dateStr: string, horario: string, locale: string): string {
    if (horario) return horario
    try {
        return new Date(dateStr).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    } catch {
        return '—'
    }
}

/** O dia vem gravado à meia-noite em UTC: lido no relógio do Brasil, virava a véspera. */
const diaGravado = (dateStr: string) => { const [a, m, d] = dateStr.slice(0, 10).split('-').map(Number); return new Date(a, m - 1, d) }
const isToday = (dateStr: string) => diaGravado(dateStr).toDateString() === new Date().toDateString()

export default function Dashboard() {
    const { t, locale } = useT()
    const { dinheiro } = useMoedaClinica(locale)
    const foraDaConta = (n: number) => n === 1 ? t('1 horário sem preço ficou de fora.') : t('{n} horários sem preço ficaram de fora.', { n })
    const [stats, setStats] = useState<Stats | null>(null)
    const [agendamentos, setAgendamentos] = useState<AgendamentoReal[] | null>(null)
    const [loading, setLoading] = useState(true)
    const [whatsappConectado, setWhatsappConectado] = useState<boolean | null>(null)
    const [passos, setPassos] = useState<OnboardingStatus | null>(null)
    /** undefined = ainda lendo; null = não deu para saber */
    const [pausada, setPausada] = useState<boolean | null | undefined>(undefined)
    const dentro = useDentro() // o plano dela é o do contrato: aqui não se fala de plano nem de créditos
    const onboardingDone = !!passos && passos.dados && passos.secretaria && passos.conexoes

    useEffect(() => {
        const ler = async (url: string) => {
            try {
                const r = await fetch(url)
                if (r.ok) return await r.json()
                console.error(`[Início] ${url} respondeu ${r.status}`)
            } catch (err) { console.error(`[Início] ${url} não abriu:`, err) }
            return null
        }
        // As quatro juntas, e a tela só aparece com todas: uma depois da outra demorava, e a última empurrava os botões.
        async function fetchData() {
            const [st, ag, wp, ob] = await Promise.all([ler('/api/stats'), ler('/api/agendamentos'), ler('/api/instancias'), ler('/api/onboarding')])
            if (st) setStats(st)
            if (ag) setAgendamentos(ag.agendamentos || [])
            const instancias = wp && (wp.instancias || wp)
            if (wp) setWhatsappConectado(Array.isArray(instancias) && instancias.some((i: any) => i.status_conexao === 'conectado' || i.status === 'open' || i.connectionStatus === 'open'))
            if (ob && !ob.error) setPassos(ob)
            setLoading(false)
        }

        fetchData()
    }, [])

    // Sem resposta do servidor, "—": zero diria que não houve nada.
    const kpis = [
        { label: 'Mensagens', valor: stats?.mensagensHoje ?? '—', sub: 'hoje', icon: MessageSquare, color: 'var(--destaque-texto)' },
        { label: 'Contatos', valor: stats?.totalContatos ?? '—', sub: 'total', icon: Users, color: 'var(--segunda-texto)' },
        { label: 'Agendamentos', valor: stats?.agendamentosHoje ?? '—', sub: 'próximos', icon: Calendar, color: 'var(--aviso-verde)' },
        ...(dentro ? [] : [{ label: 'Créditos', valor: stats?.creditosRestantes ?? '—', sub: 'restantes', icon: TrendingUp, color: 'var(--terceira-texto)' }]),
    ]

    const saudacao = () => {
        const h = new Date().getHours()
        if (h < 12) return t('Bom dia')
        if (h < 18) return t('Boa tarde')
        return t('Boa noite')
    }

    return (
        <div className="max-w-6xl space-y-6 relative">
            {/* Background orbs */}
            <div className="fixed top-20 -left-40 w-80 h-80 rounded-full blur-[120px] pointer-events-none" style={{ backgroundColor: 'var(--orb-1)' }} />
            <div className="fixed bottom-20 right-0 w-96 h-96 rounded-full blur-[120px] pointer-events-none" style={{ backgroundColor: 'var(--orb-2)' }} />
            <div className="fixed top-1/2 left-1/2 w-64 h-64 rounded-full blur-[100px] pointer-events-none" style={{ backgroundColor: 'var(--orb-3)' }} />

            {/* Header */}
            <div className="animate-fade-in">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-1">
                    <h1 className="text-lg sm:text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                        {loading ? t('Carregando...') : `${saudacao()}, ${stats?.nomeClinica || t('Dra.')}`}
                    </h1>
                    <span className="text-xl sm:text-2xl">👋</span>
                    <div className="ml-auto">
                        <PausarIARA aoSaber={setPausada} />
                    </div>
                </div>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                    {loading ? t('Buscando dados da sua clínica...') : <>{t('Aqui está o resumo da sua assistente')} <strong>{stats?.nomeIA || 'IARA'}</strong></>}
                </p>
            </div>

            {(loading || pausada === undefined) ? <div className="flex justify-center py-24"><Loader2 size={24} className="animate-spin text-destaque-texto" aria-label={t('Carregando...')} /></div> : <>
            {/* Primeiros passos */}
            <OnboardingChecklist status={passos} />

            <AReceber />

            {/* Banner WhatsApp desconectado */}
            {whatsappConectado === false && !loading && (
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl animate-fade-in"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
                    <WifiOff size={18} className="text-red-400 flex-shrink-0" />
                    <div className="flex-1">
                        <p className="text-[13px] font-medium text-red-400">{t('WhatsApp desconectado')}</p>
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('Sua IARA não está recebendo mensagens. Reconecte para continuar atendendo.')}</p>
                    </div>
                    <Link href="/instancias" className="px-3 py-1.5 rounded-lg text-[11px] font-medium bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all">
                        {t('Reconectar')}
                    </Link>
                </div>
            )}

            {whatsappConectado === true && !loading && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg animate-fade-in text-[11px]"
                    style={{ backgroundColor: 'rgba(6, 214, 160, 0.06)', border: '1px solid rgba(6, 214, 160, 0.12)', color: 'var(--aviso-verde)' }}>
                    <Wifi size={13} /> {t('WhatsApp conectado e ativo')}
                </div>
            )}

            {/* Upsell — aparece quando créditos atingem 80% */}
            {stats?.roi && <UpsellBanner percentual={stats.roi.percentualCreditos} plano={stats.plano || 1} />}

            {/* Empty State — clínica nova sem atividade (só mostra se onboarding completo) */}
            {!loading && onboardingDone && whatsappConectado !== null && stats && stats.mensagensHoje === 0 && stats.totalConversas === 0 && stats.agendamentosHoje === 0 && (
                <div className="rounded-2xl p-6 text-center animate-fade-in" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                    <p className="text-4xl mb-3">{whatsappConectado ? '🎉' : '🚀'}</p>
                    <h3 className="text-[16px] font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                        {whatsappConectado
                            ? t('Tudo pronto! Aguardando a primeira cliente.')
                            : t('Tudo pronto! Agora é só conectar o WhatsApp.')
                        }
                    </h3>
                    <p className="text-[12px] mb-4 max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
                        {whatsappConectado
                            ? t('Sua {nome} está conectada e pronta para atender. Quando uma cliente mandar uma mensagem, ela vai aparecer aqui automaticamente!', { nome: stats.nomeIA || 'IARA' })
                            : t('Sua {nome} está configurada e aguardando a conexão do WhatsApp. Conecte para começar a atender!', { nome: stats.nomeIA || 'IARA' })
                        }
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                        {!whatsappConectado && (
                            <Link href="/instancias" className="px-4 py-2 rounded-xl text-[12px] font-semibold text-white transition-all hover:scale-105" style={{ background: 'linear-gradient(135deg, #06D6A0, #059669)' }}>
                                📱 {t('Conectar WhatsApp')}
                            </Link>
                        )}
                        <Link href="/configuracoes" className="px-4 py-2 rounded-xl text-[12px] font-medium transition-all" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                            ⚙️ {t('Configurar Clínica')}
                        </Link>
                        <Link href="/cofre" className="px-4 py-2 rounded-xl text-[12px] font-medium transition-all" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                            🧠 {t('Personalizar IA')}
                        </Link>
                    </div>
                </div>
            )}

            {/* Alertas: Sumidos + NPS */}
            {!loading && stats && ((stats.clientesSumidos ?? 0) > 0 || (stats.totalAvaliacoes ?? 0) > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-fade-in">
                    {/* Card Clientes Sumidos */}
                    {(stats.clientesSumidos ?? 0) > 0 && (
                        <Link href="/contatos" className="group flex items-center gap-4 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
                            style={{ backgroundColor: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.15)' }}>
                            <div className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(245,158,11,0.15)' }}>
                                <UserX size={20} className="text-amber-400" />
                            </div>
                            <div className="flex-1">
                                <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {t('{n} clientes sumiram', { n: stats.clientesSumidos ?? 0 })}
                                </p>
                                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {t('Sem contato há mais de 30 dias • Clique para reengajar')}
                                </p>
                            </div>
                            <ArrowUpRight size={16} className="text-amber-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </Link>
                    )}

                    {/* Card NPS */}
                    {(stats.totalAvaliacoes ?? 0) > 0 && (
                        <Link href="/satisfacao" className="group flex items-center gap-4 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
                            style={{ backgroundColor: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.15)' }}>
                            <div className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(245,158,11,0.15)' }}>
                                <Star size={20} className="text-yellow-400" />
                            </div>
                            <div className="flex-1">
                                <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {t('Nota das clientes: {n} de 5', { n: (stats.npsMedio ?? 0).toLocaleString(locale) })}
                                </p>
                                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {t('{n} respostas • Ver o que elas disseram', { n: stats.totalAvaliacoes ?? 0 })}
                                </p>
                            </div>
                            <ArrowUpRight size={16} className="text-yellow-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </Link>
                    )}
                </div>
            )}


            {/* ROI Hero Section */}
            {stats?.roi && !loading && (stats.roi.contatosMes !== 0 || stats.roi.mensagensMes !== 0 || (stats.roi.mesTodo?.horarios ?? 0) > 0) && (
                <div className="relative rounded-2xl overflow-hidden animate-fade-in" style={{ animationDelay: '0.05s' }}>
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--destaque) 8%, transparent) 0%, color-mix(in srgb, var(--forte) 15%, transparent) 50%, color-mix(in srgb, var(--segunda) 8%, transparent) 100%)' }} />
                    <div className="absolute inset-0 backdrop-blur-xl" style={{ backgroundColor: 'var(--bg-card)', opacity: 0.85 }} />
                    <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: 'linear-gradient(90deg, transparent, var(--destaque-fundo), var(--segunda-fundo), transparent)' }} />

                    <div className="relative p-5 sm:p-6">
                        <div className="flex items-center gap-2 mb-4">
                            <div className="w-8 h-8 rounded-lg bg-destaque/20 flex items-center justify-center">
                                <Sparkles size={16} className="text-destaque-texto" />
                            </div>
                            <div>
                                <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {t('O que a {nome} fez por você este mês', { nome: stats.nomeIA })}
                                </h3>
                                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {t('Resultados em tempo real')}
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                            {/* Tempo economizado */}
                            <div className="text-center p-4 rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--destaque) 15%, transparent)' }}>
                                <Clock size={22} className="mx-auto mb-2 text-destaque-texto" strokeWidth={1.5} />
                                <p className="text-2xl font-bold" style={{ color: 'var(--destaque-texto)' }}>{stats.roi.tempoEconomizadoHoras === null ? '—' : `${stats.roi.tempoEconomizadoHoras}h`}</p>
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Tempo economizado')}</p>
                            </div>

                            {/* Faturamento estimado */}
                            <div className="text-center p-4 rounded-xl" style={{ backgroundColor: 'rgba(6,214,160,0.08)', border: '1px solid rgba(6,214,160,0.15)' }}>
                                <DollarSign size={22} className="mx-auto mb-2 text-[#06D6A0]" strokeWidth={1.5} />
                                <p className="text-2xl font-bold" style={{ color: 'var(--aviso-verde)' }}>{typeof stats.roi.faturamentoEstimado === 'number' ? dinheiro(stats.roi.faturamentoEstimado) : '—'}</p>
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Faturamento estimado')}</p>
                                {!!stats.roi.semPreco && <p data-sem-preco className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>{foraDaConta(stats.roi.semPreco)}</p>}
                            </div>

                            {/* Contatos novos */}
                            <div className="text-center p-4 rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--segunda) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--segunda) 15%, transparent)' }}>
                                <UserPlus size={22} className="mx-auto mb-2 text-segunda-texto" strokeWidth={1.5} />
                                <p className="text-2xl font-bold" style={{ color: 'var(--segunda-texto)' }}>{stats.roi.contatosMes ?? '—'}</p>
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Contatos captados')}</p>
                            </div>

                            {/* Agendamentos */}
                            <div className="text-center p-4 rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--terceira) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--terceira) 15%, transparent)' }}>
                                <Target size={22} className="mx-auto mb-2 text-terceira-texto" strokeWidth={1.5} />
                                <p className="text-2xl font-bold" style={{ color: 'var(--terceira-texto)' }}>{stats.roi.agendamentosMes ?? '—'}</p>
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Marcados pelo WhatsApp e pelo link')}</p>
                            </div>
                        </div>

                        {!!stats.roi.mesTodo && stats.roi.agendamentosMes !== null && stats.roi.mesTodo.horarios > stats.roi.agendamentosMes && (
                            <p data-mes-todo className="mt-3 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('Aqui em cima entra só o que chegou pelo WhatsApp e pelo link. Com os que você marcou na agenda, o mês tem {n} horários e {valor} estimados.', { n: stats.roi.mesTodo.horarios, valor: dinheiro(stats.roi.mesTodo.soma) })}
                                {!!stats.roi.mesTodo.semPreco && <> <span data-sem-preco-mes>{foraDaConta(stats.roi.mesTodo.semPreco)}</span></>}
                            </p>
                        )}

                        {/* Barra de créditos */}
                        {!dentro && <div className="mt-4 p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-surface)' }}>
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>{t('Créditos usados')}</span>
                                <span className="text-[11px] font-bold" style={{ color: 'var(--text-primary)' }}>
                                    {stats.roi.creditosUsados} / {stats.roi.creditosMensais}
                                </span>
                            </div>
                            <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-subtle)' }}>
                                <div
                                    className="h-full rounded-full transition-all duration-1000"
                                    style={{
                                        width: `${Math.min(stats.roi.percentualCreditos, 100)}%`,
                                        background: stats.roi.percentualCreditos > 80
                                            ? 'linear-gradient(90deg, #EF4444, #F97316)'
                                            : 'linear-gradient(90deg, var(--destaque-fundo), var(--segunda-fundo))',
                                    }}
                                />
                            </div>
                        </div>}
                    </div>
                </div>
            )}

            {/* KPIs */}
            <div className={`grid ${dentro ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4'} gap-3 animate-fade-in`} style={{ animationDelay: '0.1s' }}>
                {kpis.map((k, i) => (
                    <div
                        key={i}
                        className="group relative backdrop-blur-xl rounded-2xl p-5 transition-all duration-500 hover:-translate-y-1 overflow-hidden"
                        style={{
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--border-default)',
                        }}
                    >
                        {/* Glow line top */}
                        <div className="absolute top-0 left-0 right-0 h-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-500" style={{ background: `linear-gradient(90deg, transparent, ${k.color}, transparent)` }} />

                        <div className="relative">
                            <div className="flex items-center justify-between mb-4">
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `color-mix(in srgb, ${k.color} 8.2%, transparent)` }}>
                                    <k.icon size={18} style={{ color: k.color }} strokeWidth={1.8} />
                                </div>
                            </div>
                            {loading ? (
                                <div className="flex items-center gap-2">
                                    <Loader2 size={16} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
                                    <span className="text-sm" style={{ color: 'var(--text-muted)' }}>...</span>
                                </div>
                            ) : (
                                <>
                                    <p className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>{k.valor}</p>
                                    <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{t(k.label)} • {t(k.sub)}</p>
                                </>
                            )}
                        </div>
                    </div>
                ))}
            </div>

            {/* Grid principal */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 animate-fade-in" style={{ animationDelay: '0.2s' }}>
                {/* Agenda do dia */}
                <div className="col-span-1 lg:col-span-3 backdrop-blur-xl rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                    <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <h3 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                            <Calendar size={15} className="text-destaque-texto" strokeWidth={1.8} />
                            {t('Próximos Agendamentos')}
                        </h3>
                        <Link href="/agenda" className="text-[11px] hover:text-destaque-texto transition-colors flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                            {t('Ver agenda')} <ArrowUpRight size={11} />
                        </Link>
                    </div>
                    <div>
                        {loading ? (
                            <div className="flex items-center justify-center py-12">
                                <Loader2 size={20} className="animate-spin text-destaque-texto" />
                            </div>
                        ) : !agendamentos ? (
                            <p role="alert" className="px-5 py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>{t('Não consegui carregar os horários. Atualize a página.')}</p>
                        ) : agendamentos.length === 0 ? (
                            <div className="text-center py-12">
                                <Calendar size={32} className="mx-auto mb-3 opacity-30" style={{ color: 'var(--text-muted)' }} />
                                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Nenhum agendamento próximo')}</p>
                                <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{t('Sua IARA agenda automaticamente')} 💜</p>
                            </div>
                        ) : (
                            agendamentos.slice(0, 4).map((a, i) => (
                                <Link key={a.id || i} href={`/agenda?dia=${a.data_agendamento.slice(0, 10)}&horario=${a.id}`} data-proximo={a.id} className="flex items-center justify-between px-5 py-4 transition-all duration-300 hover:bg-destaque/5" style={{ borderBottom: i < Math.min(agendamentos.length - 1, 3) ? '1px solid var(--border-subtle)' : 'none' }}>
                                    <div className="flex items-center gap-4">
                                        <div className="text-center min-w-[48px]">
                                            <p className="text-lg font-bold leading-none" style={{ color: 'var(--text-primary)' }}>{formatHora(a.data_agendamento, a.horario, locale)}</p>
                                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{isToday(a.data_agendamento) ? t('Hoje') : diaGravado(a.data_agendamento).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}</p>
                                        </div>
                                        <div className="w-px h-8 bg-gradient-to-b from-destaque/30 to-transparent" />
                                        <div>
                                            <p className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>{a.nome_paciente}</p>
                                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{a.procedimento}</p>
                                        </div>
                                    </div>
                                    <span className={`text-[10px] font-medium px-2.5 py-1 rounded-lg ${a.status === 'confirmado' ? 'text-green-500 bg-green-500/10' : 'text-amber-500 bg-amber-500/10'}`}>
                                        {t(a.status || 'pendente')}
                                    </span>
                                </Link>
                            ))
                        )}
                    </div>
                </div>

                {/* Conversas recentes */}
                <div className="col-span-1 lg:col-span-2 backdrop-blur-xl rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                    <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <h3 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                            <MessageSquare size={15} className="text-destaque-texto" strokeWidth={1.8} />
                            {t('Conversas')}
                        </h3>
                        <Link href="/conversas" className="text-[11px] hover:text-destaque-texto transition-colors flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                            {t('Ver todas')} <ArrowUpRight size={11} />
                        </Link>
                    </div>
                    <div>
                        {loading ? (
                            <div className="flex items-center justify-center py-12">
                                <Loader2 size={20} className="animate-spin text-destaque-texto" />
                            </div>
                        ) : !stats?.conversasRecentes?.length ? (
                            <div className="text-center py-12">
                                <MessageSquare size={32} className="mx-auto mb-3 opacity-30" style={{ color: 'var(--text-muted)' }} />
                                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{stats?.conversasRecentes ? t('Nenhuma conversa ainda') : '—'}</p>
                                {stats?.conversasRecentes && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{t('Aparecerá aqui quando sua IARA começar a atender')}</p>}
                            </div>
                        ) : (
                            stats.conversasRecentes.map((c, i) => (
                                <div key={i} className="flex items-center gap-3 px-5 py-4 transition-all duration-300 cursor-pointer" style={{ borderBottom: i < stats.conversasRecentes!.length - 1 ? '1px solid var(--border-subtle)' : 'none' }}>
                                    <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 bg-destaque/15 border border-destaque/20">
                                        <span className="text-[10px] font-bold text-destaque-texto">
                                            {c.nome.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()}
                                        </span>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between">
                                            <p className="text-[12px] truncate font-semibold" style={{ color: 'var(--text-primary)' }}>{c.nome}</p>
                                            <span className="text-[10px] flex-shrink-0 ml-2" style={{ color: 'var(--text-muted)' }}>{timeAgo(c.ultimaData, t)}</span>
                                        </div>
                                        <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{c.ultimaMensagem}</p>
                                    </div>
                                    <div className="w-2 h-2 rounded-full bg-destaque-fundo flex-shrink-0 shadow-[0_0_8px_color-mix(in_srgb,var(--destaque)_50%,transparent)]" />
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {/* Só com o WhatsApp ligado: sem ele ela não responde ninguém, e dizer "está ativa" era mentira. */}
            {whatsappConectado === true && typeof pausada === 'boolean' && <div data-iara-ativa={pausada ? 'pausada' : 'ativa'} className="bg-escuro relative rounded-2xl overflow-hidden animate-fade-in" style={{ animationDelay: '0.3s' }}>
                <div className="absolute inset-0 bg-gradient-to-r from-escuro via-escuro/90 to-escuro animate-gradient" />
                <div className="absolute right-0 top-0 w-48 h-48 bg-destaque/10 rounded-full -translate-y-1/2 translate-x-1/4 blur-2xl" />
                <div className="absolute left-1/4 bottom-0 w-32 h-32 bg-segunda/10 rounded-full translate-y-1/2 blur-2xl" />

                <div className="relative p-4 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2.5 mb-2">
                            <div className="w-8 h-8 rounded-lg bg-destaque/20 flex items-center justify-center">
                                <Sparkles size={16} className="text-destaque-texto" />
                            </div>
                            <h3 className="text-[14px] font-semibold text-white">
                                {t(pausada ? '{nome} está pausada' : '{nome} está ativa', { nome: stats?.nomeIA || 'IARA' })}
                            </h3>
                            {!pausada && <div className="relative">
                                <div className="w-2 h-2 rounded-full bg-green-400" />
                                <div className="absolute inset-0 w-2 h-2 rounded-full bg-green-400 animate-ping opacity-75" />
                            </div>}
                        </div>
                        <p className="text-[12px] text-apagado ml-[42px]">{pausada ? t('Ela não responde ninguém até você tocar em Retomar.') : dentro ? t('Respondendo as clientes sozinha') : t('Respondendo automaticamente • Plano {n}', { n: stats?.plano ?? 1 })}</p>
                    </div>
                    <div className="flex items-center gap-4 sm:gap-8 ml-0 sm:ml-0">
                        {!pausada && <><div className="text-center">
                            <p className="text-xl font-bold text-white">24/7</p>
                            <p className="text-[10px] text-apagado mt-0.5">{t('Online')}</p>
                        </div>
                        <div className="w-px h-8 bg-white/10" /></>}
                        <div className="text-center">
                            <p className="text-xl font-bold text-white">{stats?.mensagensHoje ?? '—'}</p>
                            <p className="text-[10px] text-apagado mt-0.5">{t('Mensagens hoje')}</p>
                        </div>
                        {!dentro && <><div className="w-px h-8 bg-white/10" />
                        <div className="text-center">
                            <p className="text-xl font-bold text-[#06D6A0]">{stats?.creditosRestantes ?? '—'}</p>
                            <p className="text-[10px] text-apagado mt-0.5">{t('Créditos')}</p>
                        </div></>}
                    </div>
                </div>
            </div>}
            </>}
        </div>
    )
}
