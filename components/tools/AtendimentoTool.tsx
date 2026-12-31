'use client'

import { useState, useEffect, useCallback } from 'react'
import { MessageCircle, Plus, Trash2, Save, Sparkles, Shield, ToggleLeft, ToggleRight, Loader2, Check, Bot, Clock, Ban, Cake, MessageSquareText, Pencil, X } from 'lucide-react'
import VozTool from './VozTool'
import { useT } from '@/components/IdiomaProvider'
import { comCampo, doCampo, TextoEmIdiomas, soOCampo, velhasDoCampo } from '@/components/IdiomaDaPaciente'
import { LINGUAS, traducoesDe, type Lingua, type Traducoes } from '@/lib/lingua'

// Funcionalidades que a IARA pode fazer — a Dra liga/desliga
// hidden = true → sempre ativo mas não aparece para o cliente
const funcionalidadesDefault = [
    { id: 'responder_texto', label: 'Responder mensagens de texto', desc: 'IARA responde automaticamente mensagens de texto das clientes', ativo: true },
    { id: 'responder_audio', label: 'Responder com áudio', desc: 'IARA gera áudio de resposta além do texto', ativo: true },
    { id: 'transcrever_audio', label: 'Transcrever áudios recebidos', desc: 'IARA transcreve áudios das clientes e responde', ativo: true, hidden: true },
    { id: 'vendas_7_passos', label: 'Vendas com 7 passos', desc: 'IARA usa a técnica de vendas de 7 etapas (sondagem, solução, fechamento...)', ativo: true, hidden: true },
    { id: 'dar_desconto', label: 'Oferecer descontos', desc: 'IARA pode oferecer desconto quando a cliente resiste ao preço', ativo: true },
    { id: 'google_calendar', label: 'Agendamento via Google Calendar', desc: 'IARA consulta e agenda automaticamente no Google Calendar', ativo: true },
    { id: 'lembrete_24h', label: 'Lembrete 24h antes', desc: 'IARA envia lembrete automático 24 horas antes do agendamento', ativo: true },
    { id: 'lembrete_2h', label: 'Lembrete 2h antes', desc: 'IARA envia lembrete 2 horas antes do agendamento', ativo: true },
    { id: 'followup_abandono', label: 'Recuperar leads abandonados', desc: 'IARA manda mensagem para clientes que pararam de responder há 24h', ativo: true },
    { id: 'horario_ponto', label: '"Batendo ponto" (entrada/saída)', desc: 'IARA manda mensagem humanizada de chegada e saída do trabalho', ativo: false },
    { id: 'enviar_endereco', label: 'Enviar endereço da clínica', desc: 'IARA envia localização quando confirma agendamento', ativo: true },
    { id: 'parcelamento', label: 'Oferecer parcelamento', desc: 'IARA menciona opções de parcelamento ao falar de preço', ativo: true },
    { id: 'encaminhar_foto', label: 'Encaminhar fotos para a Dra', desc: 'Quando cliente envia foto, IARA avisa e encaminha para o WhatsApp pessoal da Dra', ativo: true, hidden: true },
]

export default function AtendimentoTool() {
    const { t } = useT()
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [savingBloco, setSavingBloco] = useState<string | null>(null)
    const [savedBloco, setSavedBloco] = useState<string | null>(null)

    // UI states
    const [simOpen, setSimOpen] = useState(false)

    // Tipo de usuário (clinica ou profissional)
    const [userType, setUserType] = useState<'clinica' | 'profissional'>('clinica')

    // Personalidade
    const [nomeIA, setNomeIA] = useState('')
    const [humor, setHumor] = useState('amigavel')
    const [tom, setTom] = useState('informal')
    const [emojis, setEmojis] = useState('moderado')
    const [fraseFavorita, setFraseFavorita] = useState('')
    const [funcionalidades, setFuncionalidades] = useState(funcionalidadesDefault)

    // Modo IA
    const [modoIA, setModoIA] = useState<'secretaria' | 'ia_pura'>('secretaria')

    // Horário de operação da IARA
    const [sempreLigada, setSempreLigada] = useState(true)
    // Agenda por dia da semana, com mais de uma faixa por dia. 0 = domingo.
    // Clínica que nunca mexeu aqui tem isso vazio e segue no horário único.
    const [agenda, setAgenda] = useState<Record<string, [string, string][]>>({
        '0': [], '1': [], '2': [], '3': [], '4': [], '5': [], '6': [],
    })
    const [mensagemForaHorario, setMensagemForaHorario] = useState('')

    // Blacklist
    const [blacklist, setBlacklist] = useState('')

    // Aniversário
    const [mensagemAniversario, setMensagemAniversario] = useState('')

    // Boas-vindas
    const [mensagemBoasVindas, setMensagemBoasVindas] = useState('')

    // Os mesmos textos nas outras línguas (abas PT/ES/EN)
    const [idiomaClinica, setIdiomaClinica] = useState<string | null>(null)
    const [traducoes, setTraducoes] = useState<Traducoes>({})
    const emIdiomas = (campo: 'mensagemBoasVindas' | 'fraseDespedida' | 'mensagemForaHorario', original: string) => ({
        idiomaClinica, original, style: inputStyle, traducoes: doCampo(traducoes, campo), velhas: velhasDoCampo(traducoes, campo, original),
        onMudar: (l: Lingua, texto: string) => setTraducoes(atual => comCampo(atual, l, campo, texto, original)),
    })
    /** Cada botão Salvar grava só a tradução do campo que está no bloco dele. */
    const traducaoDe = (campo: string) => soOCampo(traducoes, campo)

    // Feedbacks
    const [feedbacks, setFeedbacks] = useState<string[]>([])
    const [novoFeedback, setNovoFeedback] = useState('')

    // Carregar dados do banco
    const loadData = useCallback(async () => {
        try {
            const res = await fetch('/api/clinica')
            if (res.ok) {
                const data = await res.json()
                setNomeIA(data.nomeAssistente || data.nomeIA || 'IARA')
                if (data.userType) setUserType(data.userType)
                setHumor(data.humor || 'amigavel')
                setTom(data.tomAtendimento || 'informal')
                setEmojis(data.emojis || 'moderado')
                setIdiomaClinica(data.idioma || null)
                setTraducoes(traducoesDe(data.configuracoes, 'clinica'))
                setFraseFavorita(data.fraseDespedida || 'Qualquer coisa me chama! 💜')

                // Modo IA
                if (data.modoIA) setModoIA(data.modoIA)

                // Horário de operação IARA
                if (data.sempreLigada !== undefined && data.sempreLigada !== null) {
                    setSempreLigada(data.sempreLigada)
                }
                // Agenda por dia. Clínica que configurou antes tem só o par
                // início/fim e a lista de dias: convertemos aqui, senão ela
                // abriria a tela vazia e salvaria por cima do próprio horário.
                const vazia = (): Record<string, [string, string][]> =>
                    ({ '0': [], '1': [], '2': [], '3': [], '4': [], '5': [], '6': [] })

                let carregada: Record<string, [string, string][]> | null = null

                if (data.horariosIara) {
                    try {
                        const a = typeof data.horariosIara === 'string' ? JSON.parse(data.horariosIara) : data.horariosIara
                        const limpa = vazia()
                        let temAlgum = false
                        for (let d = 0; d <= 6; d++) {
                            if (Array.isArray(a?.[String(d)]) && a[String(d)].length > 0) {
                                limpa[String(d)] = a[String(d)]
                                temAlgum = true
                            }
                        }
                        if (temAlgum) carregada = limpa
                    } catch { /* configuração inválida: cai na conversão abaixo */ }
                }

                if (!carregada && data.horarioIaraInicio && data.horarioIaraFim) {
                    const convertida = vazia()
                    let dias: number[] = [1, 2, 3, 4, 5]
                    try {
                        const lista = typeof data.diasAtendimento === 'string'
                            ? JSON.parse(data.diasAtendimento) : data.diasAtendimento
                        if (Array.isArray(lista) && lista.length > 0) dias = lista.map(Number)
                    } catch { /* mantém seg-sex */ }
                    for (const d of dias) convertida[String(d)] = [[data.horarioIaraInicio, data.horarioIaraFim]]
                    carregada = convertida
                }

                if (carregada) setAgenda(carregada)

                if (data.mensagemForaHorario) setMensagemForaHorario(data.mensagemForaHorario)

                // Blacklist, Aniversário, Boas-vindas
                if (data.blacklist) setBlacklist(data.blacklist)
                if (data.mensagemAniversario) setMensagemAniversario(data.mensagemAniversario)
                if (data.mensagemBoasVindas) setMensagemBoasVindas(data.mensagemBoasVindas)

                // Funcionalidades
                if (data.funcionalidades) {
                    try {
                        const saved = typeof data.funcionalidades === 'string'
                            ? JSON.parse(data.funcionalidades)
                            : data.funcionalidades
                        setFuncionalidades(funcionalidadesDefault.map(f => ({
                            ...f,
                            ativo: saved[f.id] !== undefined ? saved[f.id] : f.ativo,
                        })))
                    } catch { /* usar defaults */ }
                }

                // Feedbacks
                if (data.feedbacks) {
                    try {
                        const fb = typeof data.feedbacks === 'string'
                            ? JSON.parse(data.feedbacks) : data.feedbacks
                        if (Array.isArray(fb)) setFeedbacks(fb)
                    } catch { /* usar vazio */ }
                }
            }
        } catch (err) {
            console.error('Erro ao carregar atendimento:', err)
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { loadData() }, [loadData])

    // Não salvou: diz na tela, embaixo do botão. Antes só ia para o console.
    const [erroSalvar, setErroSalvar] = useState<{ bloco: string; texto: string } | null>(null)
    const mostrarErro = async (bloco: string, res: Response) => {
        const corpo = await res.json().catch(() => null)
        console.error('Erro ao salvar:', bloco, res.status, corpo)
        setErroSalvar({ bloco, texto: t('Não foi possível salvar: {erro}', { erro: corpo?.error || String(res.status) }) })
    }

    // Salvar tudo no banco
    const salvar = async () => {
        setSaving(true)
        setSaved(false)
        setErroSalvar(null)
        try {
            const funcsObj: Record<string, boolean> = {}
            funcionalidades.forEach(f => { funcsObj[f.id] = f.ativo })

            // Auto-incluir feedback do input pendente se o usuário não clicou no botão de "+"
            let feedbacksAtualizados = [...feedbacks]
            if (novoFeedback.trim()) {
                feedbacksAtualizados.push(novoFeedback.trim())
                setFeedbacks(feedbacksAtualizados)
                setNovoFeedback('')
            }

            const res = await fetch('/api/clinica', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    nomeAssistente: nomeIA,
                    humor,
                    tomAtendimento: tom,
                    emojis,
                    fraseDespedida: fraseFavorita,
                    funcionalidades: JSON.stringify(funcsObj),
                    feedbacks: JSON.stringify(feedbacksAtualizados),
                    modoIA,
                    sempreLigada,
                    // horarioInicio/horarioFim nunca existiram na tabela e eram
                    // descartados em silêncio. A agenda por dia substitui os dois.
                    horariosIara: JSON.stringify(agenda),
                    mensagemForaHorario,
                    blacklist,
                    mensagemAniversario,
                    mensagemBoasVindas,
                    traducoes,
                }),
            })

            if (res.ok) {
                setSaved(true)
                setTimeout(() => setSaved(false), 3000)
            } else {
                await mostrarErro('geral', res)
            }
        } catch (err) {
            console.error('Erro ao salvar:', err)
            setErroSalvar({ bloco: 'geral', texto: t('Erro de conexão') })
        } finally {
            setSaving(false)
        }
    }

    const toggleFunc = (id: string) => {
        setFuncionalidades(prev =>
            prev.map(f => f.id === id ? { ...f, ativo: !f.ativo } : f)
        )
    }

    // Salvar apenas um bloco específico
    const salvarBloco = async (blocoId: string, dados: Record<string, unknown>) => {
        setSavingBloco(blocoId)
        setSavedBloco(null)
        setErroSalvar(null)
        try {
            let dadosParaEnviar = { ...dados }
            if (blocoId === 'feedbacks') {
                let feedbacksAtualizados = [...feedbacks]
                if (novoFeedback.trim()) {
                    feedbacksAtualizados.push(novoFeedback.trim())
                    setFeedbacks(feedbacksAtualizados)
                    setNovoFeedback('')
                }
                dadosParaEnviar = { feedbacks: JSON.stringify(feedbacksAtualizados) }
            }

            const res = await fetch('/api/clinica', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dadosParaEnviar),
            })
            if (res.ok) {
                setSavedBloco(blocoId)
                setTimeout(() => setSavedBloco(null), 3000)
            } else {
                await mostrarErro(blocoId, res)
            }
        } catch (err) {
            console.error('Erro ao salvar bloco:', err)
            setErroSalvar({ bloco: blocoId, texto: t('Erro de conexão') })
        } finally {
            setSavingBloco(null)
        }
    }

    // Componente de botão salvar por bloco
    const BotaoSalvarBloco = ({ blocoId, dados, label }: { blocoId: string; dados: Record<string, unknown>; label?: string }) => (<>
        <button
            onClick={() => salvarBloco(blocoId, dados)}
            disabled={savingBloco === blocoId}
            className="mt-4 w-full py-2.5 rounded-xl text-[12px] font-medium flex items-center justify-center gap-2 transition-all hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'color-mix(in srgb, var(--forte) 10%, transparent)', color: 'var(--text-primary)', border: '1px solid color-mix(in srgb, var(--forte) 20%, transparent)' }}
        >
            {savingBloco === blocoId ? (
                <><Loader2 size={14} className="animate-spin" /> {t('Salvando...')}</>
            ) : savedBloco === blocoId ? (
                <><Check size={14} /> {t('Salvo!')} ✅</>
            ) : (
                <><Save size={14} /> {label || t('Salvar')}</>
            )}
        </button>
        {erroSalvar?.bloco === blocoId && <p role="alert" className="mt-2 text-[12px]" style={{ color: '#DC2626' }}>{erroSalvar.texto}</p>}
    </>)

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <Loader2 size={24} className="animate-spin text-destaque-texto" />
                <span className="ml-3 text-sm" style={{ color: 'var(--text-muted)' }}>{t('Carregando configurações da secretária...')}</span>
            </div>
        )
    }

    const cardStyle = { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }
    const inputStyle = { backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }
    const inputClass = "w-full px-3 py-2 text-[13px] rounded-xl focus:outline-none transition-colors"

    return (
        <div className="space-y-6">

            {/* ============ MODO DA IA ============ */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    💬 {t('Como a {nome} se apresenta', { nome: nomeIA || 'IARA' })}
                </h3>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>
                    {t('A única diferença entre os dois é se ela diz o nome dela para a paciente.')}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                        onClick={() => setModoIA('secretaria')}
                        className="p-4 rounded-xl text-left transition-all"
                        style={{
                            backgroundColor: modoIA === 'secretaria' ? 'color-mix(in srgb, var(--destaque) 12%, transparent)' : 'var(--bg-subtle)',
                            border: `2px solid ${modoIA === 'secretaria' ? 'var(--destaque)' : 'var(--border-default)'}`,
                        }}
                    >
                        <div className="flex items-center gap-2 mb-2">
                            <span className="text-xl">💬</span>
                            <span className="text-[13px] font-bold" style={{ color: modoIA === 'secretaria' ? 'var(--destaque-texto)' : 'var(--text-primary)' }}>
                                {t('Ela se apresenta')}
                            </span>
                            {modoIA === 'secretaria' && <Check size={14} className="text-destaque-texto ml-auto" />}
                        </div>
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {t('Ela diz o nome dela e que cuida da agenda. A paciente sabe que está falando com a secretária da clínica.')}
                        </p>
                        <p className="text-[10px] mt-2 italic" style={{ color: 'var(--text-muted)' }}>
                            “{t('Oi! Sou a {nome}, secretária da clínica', { nome: nomeIA || 'IARA' })} 😊”
                        </p>
                    </button>

                    <button
                        onClick={() => setModoIA('ia_pura')}
                        className="p-4 rounded-xl text-left transition-all"
                        style={{
                            backgroundColor: modoIA === 'ia_pura' ? 'color-mix(in srgb, var(--segunda) 12%, transparent)' : 'var(--bg-subtle)',
                            border: `2px solid ${modoIA === 'ia_pura' ? 'var(--segunda)' : 'var(--border-default)'}`,
                        }}
                    >
                        <div className="flex items-center gap-2 mb-2">
                            <span className="text-xl">🤖</span>
                            <span className="text-[13px] font-bold" style={{ color: modoIA === 'ia_pura' ? 'var(--segunda-texto)' : 'var(--text-primary)' }}>
                                {t('Ela responde direto')}
                            </span>
                            {modoIA === 'ia_pura' && <Check size={14} className="text-segunda-texto ml-auto" />}
                        </div>
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {t('Ela não diz nome nem cargo. Responde como se você mesma estivesse digitando.')}
                        </p>
                        <p className="text-[10px] mt-2 italic" style={{ color: 'var(--text-muted)' }}>
                            “{t('Oi! Me conta, qual procedimento te interessa?')}”
                        </p>
                        <p className="text-[10px] mt-2 font-medium" style={{ color: 'var(--segunda-texto)' }}>
                            {t('Recomendado se você clonou a sua voz — assim o áudio na sua voz não diz que é outra pessoa falando.')}
                        </p>
                    </button>
                </div>
                <div className="mt-3 p-2.5 rounded-lg text-[10px] leading-relaxed" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                    {t('Nos dois casos, se a paciente perguntar direto se está falando com um robô, ela assume que é a assistente da clínica. Ela nunca finge ser humana — é isso que evita a paciente se sentir enganada depois.')}
                </div>
                <BotaoSalvarBloco blocoId="modo" dados={{ modoIA }} label={t('Salvar')} />
            </div>

            {/* ============ HORÁRIO DE OPERAÇÃO DA IARA ============ */}
            {/* Somente a dona da clínica pode ativar/desativar a IARA */}
            {userType !== 'profissional' && (
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    <Clock size={15} className="text-destaque-texto" />
                    {t('Horário de Operação da {nome}', { nome: nomeIA || 'IARA' })}
                </h3>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>
                    {t('Defina quando a {nome} responde automaticamente. Fora do horário, pode enviar uma mensagem automática.', { nome: nomeIA || 'IARA' })}
                </p>

                {/* Toggle Sempre Ligada */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                    <button
                        onClick={() => setSempreLigada(true)}
                        className="p-3 rounded-xl text-left transition-all"
                        style={{
                            backgroundColor: sempreLigada ? 'rgba(6,214,160,0.1)' : 'var(--bg-subtle)',
                            border: `2px solid ${sempreLigada ? '#06D6A0' : 'var(--border-default)'}`,
                        }}
                    >
                        <div className="flex items-center gap-2">
                            <span className="text-lg">⚡</span>
                            <span className="text-[12px] font-bold" style={{ color: sempreLigada ? '#06D6A0' : 'var(--text-primary)' }}>
                                {t('Sempre Ligada (24/7)')}
                            </span>
                            {sempreLigada && <Check size={14} className="text-green-400 ml-auto" />}
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                            {t('A {nome} responde a qualquer hora, todos os dias.', { nome: nomeIA || 'IARA' })}
                        </p>
                    </button>

                    <button
                        onClick={() => setSempreLigada(false)}
                        className="p-3 rounded-xl text-left transition-all"
                        style={{
                            backgroundColor: !sempreLigada ? 'color-mix(in srgb, var(--destaque) 10%, transparent)' : 'var(--bg-subtle)',
                            border: `2px solid ${!sempreLigada ? 'var(--destaque)' : 'var(--border-default)'}`,
                        }}
                    >
                        <div className="flex items-center gap-2">
                            <span className="text-lg">🕐</span>
                            <span className="text-[12px] font-bold" style={{ color: !sempreLigada ? 'var(--destaque-texto)' : 'var(--text-primary)' }}>
                                {t('Horários Específicos')}
                            </span>
                            {!sempreLigada && <Check size={14} className="text-destaque-texto ml-auto" />}
                        </div>
                        <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                            {t('A {nome} atende somente nos horários e dias definidos.', { nome: nomeIA || 'IARA' })}
                        </p>
                    </button>
                </div>

                {/* Agenda por dia (só aparece se não for sempre ligada) */}
                {!sempreLigada && (
                    <div className="space-y-3 p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)' }}>
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {t('Marque os dias e os horários de cada um. Pode ter mais de um período no mesmo dia — atender cedo, parar, e voltar à noite.')}
                        </p>

                        {['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map((nomeDia, d) => {
                            const faixas = agenda[String(d)] || []
                            const atende = faixas.length > 0
                            const mudar = (novasFaixas: [string, string][]) =>
                                setAgenda(prev => ({ ...prev, [String(d)]: novasFaixas }))

                            return (
                                <div key={d} className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                    <div className="flex items-center justify-between">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={atende}
                                                onChange={e => mudar(e.target.checked ? [['08:00', '18:00']] : [])}
                                                className="rounded"
                                            />
                                            <span className="text-[12px] font-semibold" style={{ color: atende ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                                                {t(nomeDia)}
                                            </span>
                                        </label>
                                        {!atende && (
                                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t('não atende')}</span>
                                        )}
                                    </div>

                                    {atende && (
                                        <div className="mt-2 space-y-2">
                                            {faixas.map((faixa, i) => (
                                                <div key={i} className="flex items-center gap-2">
                                                    <input type="time" value={faixa[0]} className={inputClass} style={inputStyle}
                                                        onChange={e => mudar(faixas.map((f, j) => j === i ? [e.target.value, f[1]] as [string, string] : f))} />
                                                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('até')}</span>
                                                    <input type="time" value={faixa[1]} className={inputClass} style={inputStyle}
                                                        onChange={e => mudar(faixas.map((f, j) => j === i ? [f[0], e.target.value] as [string, string] : f))} />
                                                    {faixas.length > 1 && (
                                                        <button onClick={() => mudar(faixas.filter((_, j) => j !== i))}
                                                            aria-label={t('Remover período {n} de {dia}', { n: i + 1, dia: t(nomeDia) })}
                                                            className="text-[11px] px-2 py-1 rounded-lg" style={{ color: 'var(--text-muted)' }}>
                                                            ✕
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                            <div className="flex gap-3">
                                                {faixas.length < 3 && (
                                                    <button onClick={() => {
                                                        // Começa onde o período anterior terminou, senão o novo
                                                        // nasce igual ao que já existe e a clínica não percebe.
                                                        const ultimo = faixas[faixas.length - 1]
                                                        const [h] = (ultimo?.[1] || '18:00').split(':').map(Number)
                                                        const ini = `${String(Math.min(h, 21)).padStart(2, '0')}:00`
                                                        const fim = `${String(Math.min(h + 2, 23)).padStart(2, '0')}:00`
                                                        mudar([...faixas, [ini, fim]])
                                                    }}
                                                        className="text-[10px] font-medium" style={{ color: 'var(--destaque-texto)' }}>
                                                        + {t('outro período neste dia')}
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => setAgenda(prev => {
                                                        const copia = { ...prev }
                                                        for (let x = 0; x <= 6; x++) copia[String(x)] = faixas.map(f => [...f] as [string, string])
                                                        return copia
                                                    })}
                                                    className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                    {t('copiar para todos os dias')}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        })}

                        <div className="p-2.5 rounded-lg text-[10px] leading-relaxed" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                            {t('A {nome} pode atender em dia que a clínica está fechada — ela agenda para outro dia normalmente.', { nome: nomeIA || 'IARA' })}{' '}
                            {t('Período que vira a noite (22:00 até 02:00) é aceito.')}
                        </div>

                        <div>
                            <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>💬 {t('Mensagem fora do horário (opcional)')}</label>
                            <TextoEmIdiomas {...emIdiomas('mensagemForaHorario', mensagemForaHorario)} linhas={2} className={`w-full ${inputClass} resize-none`}>
                                <textarea value={mensagemForaHorario} onChange={e => setMensagemForaHorario(e.target.value)} rows={2}
                                    className={`w-full ${inputClass} resize-none`} style={inputStyle}
                                    placeholder={t('Deixe em branco para a IARA ficar em silêncio fora do horário.')} />
                            </TextoEmIdiomas>
                        </div>
                    </div>
                )}
                <BotaoSalvarBloco blocoId="horario" dados={{ sempreLigada, horariosIara: JSON.stringify(agenda), mensagemForaHorario, traducoes: traducaoDe('mensagemForaHorario') }} label={t('Salvar Horário')} />
            </div>
            )}

            {/* ============ PERSONALIDADE ============ */}
            {modoIA === 'secretaria' && (
                <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                    <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-4" style={{ color: 'var(--text-primary)' }}>
                        <Sparkles size={15} className="text-destaque-texto" />
                        {t('Personalidade da {nome}', { nome: nomeIA || 'IARA' })}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Nome da Assistente')}</label>
                            <input
                                className={inputClass}
                                style={inputStyle}
                                value={nomeIA} onChange={(e) => setNomeIA(e.target.value)}
                                placeholder={t('Ex: Sofia, Luna, Bella...')}
                            />
                            <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('As clientes vão conhecer a IA pelo nome:')} <strong>{nomeIA}</strong></p>
                        </div>
                        <div>
                            <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Humor / Personalidade')}</label>
                            <select className={inputClass} style={inputStyle} value={humor} onChange={(e) => setHumor(e.target.value)}>
                                <option value="amigavel">🎀 {t('Melhor Amiga (BFF) — alegre, próxima')}</option>
                                <option value="profissional">💼 {t('Profissional — direta e objetiva')}</option>
                                <option value="luxo">💎 {t('Elegante — sofisticada e premium')}</option>
                                <option value="acolhedora">🤗 {t('Acolhedora — carinhosa e empática')}</option>
                                <option value="energetica">⚡ {t('Energética — entusiasmada e motivada')}</option>
                            </select>
                        </div>
                        <div>
                            <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Tom de Conversa')}</label>
                            <select className={inputClass} style={inputStyle} value={tom} onChange={(e) => setTom(e.target.value)}>
                                <option value="informal">💬 {t('Informal — tipo WhatsApp com amiga')}</option>
                                <option value="semi_formal">📋 {t('Semi-formal — simpática mas profissional')}</option>
                                <option value="formal">🏥 {t('Formal — linguagem técnica e séria')}</option>
                            </select>
                        </div>
                        <div>
                            <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Uso de Emojis')}</label>
                            <select className={inputClass} style={inputStyle} value={emojis} onChange={(e) => setEmojis(e.target.value)}>
                                <option value="nenhum">🚫 {t('Nenhum emoji')}</option>
                                <option value="moderado">😊 {t('Moderado (1 por mensagem)')}</option>
                                <option value="bastante">😍🎉 {t('Bastante (2-3 por mensagem)')}</option>
                            </select>
                        </div>
                        <div className="md:col-span-2">
                            <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Frase de Despedida')}</label>
                            <TextoEmIdiomas {...emIdiomas('fraseDespedida', fraseFavorita)} className={inputClass}>
                                <input
                                    className={inputClass}
                                    style={inputStyle}
                                    value={fraseFavorita} onChange={(e) => setFraseFavorita(e.target.value)}
                                    placeholder={`${t('Ex: Qualquer coisa me chama!')} 💜`}
                                />
                            </TextoEmIdiomas>
                        </div>
                    </div>
                    <BotaoSalvarBloco blocoId="personalidade" dados={{ nomeAssistente: nomeIA, humor, tomAtendimento: tom, emojis, fraseDespedida: fraseFavorita, traducoes: traducaoDe('fraseDespedida') }} label={t('Salvar Personalidade')} />
                </div>
            )}

            {/* ============ MENSAGEM DE BOAS-VINDAS ============ */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    <MessageSquareText size={15} className="text-destaque-texto" />
                    {t('Mensagem de Boas-Vindas')}
                </h3>
                <p className="text-[10px] mb-3" style={{ color: 'var(--text-muted)' }}>
                    {t('Enviada automaticamente quando uma nova cliente conversa pela primeira vez. Deixe vazio para usar o padrão.')}
                </p>
                <TextoEmIdiomas {...emIdiomas('mensagemBoasVindas', mensagemBoasVindas)} linhas={3} className={`w-full ${inputClass} resize-none`}>
                    <textarea value={mensagemBoasVindas} onChange={e => setMensagemBoasVindas(e.target.value)} rows={3}
                        className={`w-full ${inputClass} resize-none`} style={inputStyle}
                        placeholder={`${t('Olá!')} 👋 ${t('Seja bem-vinda! Sou a IARA, assistente virtual da clínica...')}`} />
                </TextoEmIdiomas>
                <BotaoSalvarBloco blocoId="boasvindas" dados={{ mensagemBoasVindas, traducoes: traducaoDe('mensagemBoasVindas') }} label={t('Salvar Mensagem')} />
            </div>

            {/* ============ FUNCIONALIDADES (toggles) ============ */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    <Shield size={15} className="text-destaque-texto" />
                    {t('O que a {nome} pode fazer', { nome: nomeIA || 'IARA' })}
                </h3>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>
                    {t('Ative ou desative funcionalidades. Alterações são salvas ao clicar em "Salvar".')}
                </p>
                <div className="space-y-1">
                    {funcionalidades.filter(f => !f.hidden).map((f) => (
                        <div
                            key={f.id}
                            className="flex items-center justify-between p-3 rounded-xl transition-colors"
                            style={{ backgroundColor: f.ativo ? 'rgba(34,197,94,0.08)' : 'var(--bg-subtle)' }}
                        >
                            <div className="flex-1 mr-4">
                                <p className="text-[12px] font-medium" style={{ color: f.ativo ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                                    {t(f.label)}
                                </p>
                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t(f.desc)}</p>
                            </div>
                            <button onClick={() => toggleFunc(f.id)} className="flex-shrink-0">
                                {f.ativo ? (
                                    <ToggleRight size={28} className="text-green-500" />
                                ) : (
                                    <ToggleLeft size={28} style={{ color: 'var(--text-muted)' }} />
                                )}
                            </button>
                        </div>
                    ))}
                </div>
                <BotaoSalvarBloco blocoId="funcionalidades" dados={{ funcionalidades: JSON.stringify(funcionalidades.reduce((acc: Record<string, boolean>, f) => ({ ...acc, [f.id]: f.ativo }), {})) }} label={t('Salvar Funcionalidades')} />
            </div>

            {/* ============ BLACKLIST ============ */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    <Ban size={15} className="text-red-400" />
                    {t('Números Bloqueados')}
                </h3>
                <p className="text-[10px] mb-3" style={{ color: 'var(--text-muted)' }}>{t('A {nome} ignora esses números completamente.', { nome: nomeIA || 'IARA' })}</p>

                {/* Input para adicionar novo número */}
                <div className="flex gap-2 mb-3">
                    <div className="flex-1 flex items-center rounded-xl overflow-hidden" style={{ ...inputStyle, padding: 0 }}>
                        <span className="px-3 py-2 text-[12px] font-semibold shrink-0" style={{ background: 'color-mix(in srgb, var(--segunda) 15%, transparent)', color: 'var(--segunda-texto)' }}>+55</span>
                        <input
                            id="blacklist-input"
                            type="tel"
                            className={`flex-1 bg-transparent border-none outline-none px-3 py-2 text-[12px]`}
                            style={{ color: 'var(--text-primary)' }}
                            placeholder="11999998888"
                            maxLength={11}
                            onKeyDown={e => {
                                if (e.key === 'Enter') {
                                    e.preventDefault()
                                    const inp = e.currentTarget
                                    const raw = inp.value.replace(/\D/g, '')
                                    if (raw.length < 10) return
                                    const full = '55' + raw
                                    const nums = blacklist.split('\n').filter(n => n.trim())
                                    if (!nums.includes(full)) {
                                        setBlacklist([...nums, full].join('\n'))
                                    }
                                    inp.value = ''
                                }
                            }}
                        />
                    </div>
                    <button
                        type="button"
                        className="px-3 rounded-xl text-[11px] font-medium transition-all hover:scale-105"
                        style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.2)' }}
                        onClick={() => {
                            const inp = document.getElementById('blacklist-input') as HTMLInputElement
                            if (!inp) return
                            const raw = inp.value.replace(/\D/g, '')
                            if (raw.length < 10) return
                            const full = '55' + raw
                            const nums = blacklist.split('\n').filter(n => n.trim())
                            if (!nums.includes(full)) {
                                setBlacklist([...nums, full].join('\n'))
                            }
                            inp.value = ''
                            inp.focus()
                        }}
                    >
                        <Plus size={14} />
                    </button>
                </div>

                {/* Lista de números bloqueados */}
                {blacklist.trim() && (
                    <div className="space-y-1.5">
                        {blacklist.split('\n').filter(n => n.trim()).map((num, idx) => {
                            const formatted = num.length >= 12
                                ? `+${num.slice(0,2)} (${num.slice(2,4)}) ${num.slice(4,9)}-${num.slice(9)}`
                                : num
                            return (
                                <div key={idx} className="flex items-center justify-between px-3 py-2 rounded-xl transition-colors"
                                    style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.12)' }}>
                                    <span className="text-[12px] font-mono tracking-wide" style={{ color: 'var(--text-primary)' }}>
                                        {formatted}
                                    </span>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            className="p-1 rounded-lg transition-colors hover:bg-red-500/20"
                                            title={t('Editar')}
                                            onClick={() => {
                                                const nums = blacklist.split('\n').filter(n => n.trim())
                                                const raw = nums[idx].startsWith('55') ? nums[idx].slice(2) : nums[idx]
                                                const inp = document.getElementById('blacklist-input') as HTMLInputElement
                                                if (inp) { inp.value = raw; inp.focus() }
                                                nums.splice(idx, 1)
                                                setBlacklist(nums.join('\n'))
                                            }}
                                        >
                                            <Pencil size={12} className="text-amber-400" />
                                        </button>
                                        <button
                                            type="button"
                                            className="p-1 rounded-lg transition-colors hover:bg-red-500/20"
                                            title={t('Excluir')}
                                            onClick={() => {
                                                const nums = blacklist.split('\n').filter(n => n.trim())
                                                nums.splice(idx, 1)
                                                setBlacklist(nums.join('\n'))
                                            }}
                                        >
                                            <X size={12} className="text-red-400" />
                                        </button>
                                    </div>
                                </div>
                            )
                        })}
                        <p className="text-[9px] mt-1" style={{ color: 'var(--text-muted)' }}>
                            {t('{n} número(s) bloqueado(s)', { n: blacklist.split('\n').filter(n => n.trim()).length })}
                        </p>
                    </div>
                )}
                <BotaoSalvarBloco blocoId="blacklist" dados={{ blacklist }} label={t('Salvar Blacklist')} />
            </div>

            {/* Aniversário movido para /contatos */}

            {/* ============ FEEDBACKS ============ */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    <MessageCircle size={15} className="text-destaque-texto" />
                    {t('Instruções para a {nome}', { nome: nomeIA || 'IARA' })}
                </h3>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>
                    {t('Ensine a {nome} como se comportar! Escreva suas próprias regras abaixo.', { nome: nomeIA || 'IARA' })}
                </p>

                {/* Lista de feedbacks existentes */}
                <div className="space-y-2 mb-4">
                    {feedbacks.length > 0 && feedbacks.map((fb, i) => (
                        <div key={i} className="flex items-start justify-between p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                            <p className="text-[12px] flex-1 leading-relaxed" style={{ color: 'var(--text-primary)' }}>&ldquo;{fb}&rdquo;</p>
                            <button
                                onClick={() => setFeedbacks(feedbacks.filter((_, j) => j !== i))}
                                className="p-1.5 rounded-lg hover:bg-red-500/10 transition-colors flex-shrink-0 ml-3"
                            >
                                <Trash2 size={13} className="text-red-400" />
                            </button>
                        </div>
                    ))}
                </div>

                {/* Input para feedback customizado */}
                <div className="flex gap-2">
                    <input
                        className={`flex-1 ${inputClass}`}
                        style={inputStyle}
                        value={novoFeedback}
                        onChange={(e) => setNovoFeedback(e.target.value)}
                        placeholder={t('Ex: Nunca falar preço, sempre puxar para avaliação...')}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && novoFeedback.trim()) {
                                setFeedbacks([...feedbacks, novoFeedback.trim()])
                                setNovoFeedback('')
                            }
                        }}
                    />
                    <button
                        onClick={() => {
                            if (novoFeedback.trim()) {
                                setFeedbacks([...feedbacks, novoFeedback.trim()])
                                setNovoFeedback('')
                            }
                        }}
                        className="text-[11px] font-medium px-3 py-2 bg-forte text-white rounded-lg flex items-center gap-1.5"
                    >
                        <Plus size={14} />
                    </button>
                </div>
                <BotaoSalvarBloco blocoId="feedbacks" dados={{ feedbacks: JSON.stringify(feedbacks) }} label={t('Salvar Instruções')} />
            </div>

            {/* Salvar Tudo */}
            <button
                onClick={salvar}
                disabled={saving}
                className="w-full py-3 bg-forte text-white rounded-xl text-[13px] font-medium flex items-center justify-center gap-2 hover:bg-forte/90 transition-colors disabled:opacity-50"
            >
                {saving ? (
                    <><Loader2 size={16} className="animate-spin" /> {t('Salvando...')}</>
                ) : saved ? (
                    <><Check size={16} /> {t('Salvo com sucesso!')} ✅</>
                ) : (
                    <><Save size={16} /> {t('Salvar Configurações da Secretária')}</>
                )}
            </button>
            {erroSalvar?.bloco === 'geral' && <p role="alert" className="mt-2 text-[12px] text-center" style={{ color: '#DC2626' }}>{erroSalvar.texto}</p>}

            {/* Separator / Início VozTool */}
            <div className="pt-8 pb-4">
                <div className="h-px w-full" style={{ backgroundColor: 'var(--border-default)' }} />
            </div>

            <VozTool />

            {/* O botão de testar saiu daqui: agora é o flutuante do layout, que
                aparece em qualquer tela. Os dois juntos ficavam empilhados no
                mesmo canto. O de fora usa a configuração salva, então é preciso
                salvar antes de ouvir o efeito de uma mudança. */}
        </div>
    )
}
