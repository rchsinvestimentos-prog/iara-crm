'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, ChevronDown, ChevronLeft, ChevronRight, Clock, Phone, Settings, CalendarDays, Link2, ExternalLink, CheckCircle2, XCircle, Plus, User, X, Filter, Pencil, Lock } from 'lucide-react'
import { useBasico } from '@/components/Basico'
import { useT } from '@/components/IdiomaProvider'
import FeriadosDaClinica, { MUDOU } from '@/components/FeriadosDaClinica'
import PendenciasDaAgenda, { ficouNaFicha } from '@/components/PendenciasDaAgenda'
import Faixa, { AlturaFirme } from '@/components/Faixa'
import { abrirLink, BotaoDoLink, LINK_CRIADO } from '@/components/LinkDaCliente'
import CampoFaixa from '@/components/CampoFaixa'
import { FaixaDeAlergia } from '@/components/AnotacaoDela'
import AReceber from '@/components/AReceber'
import ListaQueCabe from '@/components/ListaQueCabe'
import DiasDaSemana, { diasQueAbrem } from '@/components/DiasDaSemana'
import CampoWhatsapp from '@/components/CampoWhatsapp'
import { confirmar as perguntar, useAvisarAoSair } from '@/lib/dentro'
import { mudarAgendamento, textoDasPerguntas, type PerguntaDaAgenda } from '@/lib/agenda/gravar-perguntando'
import { numeroParaWhatsapp } from '@/lib/telefone'
import { useBuscaDePessoas, type Pessoa } from '@/lib/buscar-pessoas'
import { eDeOutra, mesmoNome } from '@/lib/nomes'
import { ddiDaClinica } from '@/lib/paises-endereco'
import { calaNoDiaFechado } from '@/lib/engine/horarios'
import { cadastrarOuAchar } from '@/lib/agenda/cadastrar-profissional'
import { andarNaAgenda, diaNoFuso, diasParaGravar, duracaoCurta, faixaCerta, fusoValido, lerFaixa, periodoDoMes, type ModoDaAgenda } from '@/lib/agenda/calculo'

interface ProcedimentoProf {
    id: number
    nome: string
    valor: number
    desconto: number
    parcelas: number
    duracao: number | null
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
    contatoId?: number | null
    sinal?: 'pago' | 'pendente' | null
    sinalValor?: string
    /** O que a ficha dela, ou a anotação de quem só está na agenda, diz de alergia. null = não deu para ler. */
    alergias?: string[] | null
    alergiaDe?: string[]
    aviso?: string
}

/** O que está escrito na janela de agendamento. */
interface Formulario {
    profissionalId: string
    nomePaciente: string
    telefone: string
    procedimento: string
    data: string
    horario: string
    duracao: number
    observacao: string
    contatoId?: number | null
}

interface AgendaConfig {
    horarioSemana: string
    almocoSemana: string
    diasFechados: number[]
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
/** `alergias` null = não deu para ler a ficha. */
type Juntou = { id: number; fichaId: number; nome: string; fichaDe: string; alergias: string[] | null }

const CAMPOS_DE_HORARIO = ['horarioSemana', 'almocoSemana', 'horarioSabado', 'almocoSabado', 'horarioDomingo', 'almocoDomingo', 'horarioFeriado', 'almocoFeriado'] as const

/** Por que o servidor não sugeriu hora nenhuma (lib/agenda/reserva.ts, primeiroLivre). */
const SEM_HORA: Record<string, string> = { fechado: 'A clínica não abre neste dia. Se vai atender mesmo assim, escolha a hora.', cheio: 'Não há mais horário livre neste dia. Troque o dia ou escolha a hora.', passou: 'Este dia já passou. Escreva a hora em que foi.', semExpediente: 'Você ainda não disse a que horas atende neste dia. Escolha a hora.' }
const SEM_PROFISSIONAIS = 'Não consegui carregar as profissionais. Atualize a página.'
type Feriado = { data: string; nome: string; nacional: boolean; abre: boolean; pergunta: boolean; semanaFechada: boolean }
type Busca = 'buscando' | 'falhou' | 'ok'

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

/** A cor da situação fica na borda e no fundo: escrito em amarelo ou verde claro, o nome não se lê. */
const corDaSituacao = (status: string) => {
    const cor = STATUS_CORES[status] || 'var(--destaque-fundo)'
    return { borderLeft: `3px solid ${cor}`, backgroundColor: `color-mix(in srgb, ${cor} 14%, transparent)`, color: 'var(--text-primary)' }
}

/** Fora do componente: escrita ali, rodaria a cada desenho da tela e puxaria a página de volta. */
/** Anotado na ficha depois de feito: não ocupa a agenda, e a hora gravada não quer dizer nada. */
const semHora = (ag: Agendamento) => ag.status === 'realizado' && ag.duracao === 0
const trazerParaATela = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })

/** Dia em que a clínica não abre. */
const RISCADO = 'repeating-linear-gradient(135deg, var(--border-subtle) 0 2px, transparent 2px 9px)'

/** A opção "Outro" da lista de procedimentos: nenhum nome de verdade tem este valor. */
const OUTRO = '__outro__'

const cardStyle = { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }

/** AAAA-MM-DD no relógio do navegador (toISOString viraria o dia depois das 21h). */
const chaveDoDia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** 'AAAA-MM-DD' → meia-noite no relógio do navegador. */
const diaDaChave = (chave: string) => { const [a, m, d] = chave.slice(0, 10).split('-').map(Number); return new Date(a, m - 1, d) }

/** O dia e a visão em que a pessoa estava, enquanto esta aba estiver aberta. Vale só no mesmo dia: amanhã a agenda abre em hoje. */
const ONDE = 'agenda-onde'
type Onde = { dia: string; modo: ViewMode; visto: string }
/** /agenda?dia=2027-01-05&horario=abc: veio do Início, direto para um horário. */
const veioDoLink = () => { const q = new URLSearchParams(window.location.search), dia = q.get('dia') || '', id = q.get('horario'); return id && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? { dia, id } : null }
function ondeParou(): Onde | null {
    try {
        const o = JSON.parse(sessionStorage.getItem(ONDE) || 'null')
        return o?.visto === chaveDoDia(new Date()) && /^\d{4}-\d{2}-\d{2}$/.test(o.dia) && ['mensal', 'semanal', 'diario'].includes(o.modo) ? o : null
    } catch { return null } // navegador que não deixa guardar: abre em hoje, como sempre
}

/** O servidor manda um aviso por linha: cada um é traduzido sozinho. */
const avisoInteiro = (t: (texto: string, v?: Record<string, string>) => string, d: { aviso?: string; fichaDe?: string }) =>
    (d.aviso || '').split('\n').filter(Boolean).map(a => t(a, { nome: d.fichaDe || '' })).join(' ')

export default function AgendaPage() {
    const { t, locale } = useT()
    const basico = useBasico()
    const [agendamentos, setAgendamentos] = useState<Agendamento[]>([])
    const [profissionais, setProfissionais] = useState<Profissional[]>([])
    /** Os da clínica: servem enquanto ninguém está cadastrado, ou para quem acabou de ser cadastrada aqui. */
    const [procsDaClinica, setProcsDaClinica] = useState<ProcedimentoProf[]>([])
    // Lista vazia só quer dizer "não há ninguém" depois que a busca deu certo.
    const [buscaProfs, setBuscaProfs] = useState<Busca>('buscando')
    const [loading, setLoading] = useState(true)
    const [leu, setLeu] = useState(false)
    // O mês e a semana na tela são sempre os do dia escolhido.
    const [parou] = useState(ondeParou)
    // O servidor não sabe o dia em que ela parou nem o de hoje aqui: o que tem data só se desenha no navegador (erro 418 do React).
    const [noNavegador, setNoNavegador] = useState(false)
    useEffect(() => { setNoNavegador(true) }, [])
    const [diaSelecionado, setDiaSelecionado] = useState(() => (parou ? diaDaChave(parou.dia) : new Date()))
    const [viewMode, setViewMode] = useState<ViewMode>(parou?.modo ?? 'mensal')
    const [filtroProf, setFiltroProf] = useState<string>('todos')
    const [configAberta, setConfigAberta] = useState(false)
    const [modalAberto, setModalAberto] = useState(false)
    const [editando, setEditando] = useState<Agendamento | null>(null)
    // Novo agendamento com os dados de um que já foi feito.
    const [copia, setCopia] = useState<Formulario | null>(null)
    const [config, setConfig] = useState<AgendaConfig>({
        horarioSemana: '',
        almocoSemana: '',
        diasFechados: [],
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
    const [savingConfig, setSavingConfig] = useState(false), [configFalhou, setConfigFalhou] = useState(false)
    const [aviso, setTextoDoAviso] = useState(''), [deuErrado, setDeuErrado] = useState(false)
    // Aviso novo fecha o "é a mesma pessoa" de antes: a alergia de uma não fica embaixo do aviso de outra.
    const setAviso = useCallback((texto: string, ruim = false) => { setTextoDoAviso(texto); setDeuErrado(ruim); setJuntou(null); setSinalDe(null) }, [])
    // O que ela acabou de marcar nasce Pendente, e lembrete só sai para Confirmado.
    // O sinal entrou e o horário passou a Confirmado: a faixa diz, com "Desfazer".
    const [sinalDe, setSinalDe] = useState<Agendamento | null>(null)
    const [recemMarcado, setRecemMarcado] = useState<Agendamento | null>(null)
    // "É a mesma pessoa": o horário entrou na ficha dela. Fica à vista com o que a ficha diz de alergia, e dá para desfazer.
    const [juntou, setJuntou] = useState<Juntou | null>(null), [desfazendo, setDesfazendo] = useState(false)
    // "Hoje" é o da clínica: quem abre o painel de outro país pode estar em outro dia.
    const [fuso, setFuso] = useState('')
    useEffect(() => {
        if (!fuso) return // antes de saber o dia da clínica, o que está na tela é só o do navegador
        try { sessionStorage.setItem(ONDE, JSON.stringify({ dia: chaveDoDia(diaSelecionado), modo: viewMode, visto: chaveDoDia(new Date()) } satisfies Onde)) } catch { /* sem guardar, a agenda abre em hoje */ }
    }, [diaSelecionado, viewMode, fuso])
    const [ddi, setDdi] = useState('55')
    // Os feriados e os dias que ela fechou, para o calendário mostrar. null = não deu para ler: nada é marcado.
    const [feriados, setFeriados] = useState<Feriado[] | null>(null), [leuFeriados, setLeuFeriados] = useState(false)
    useEffect(() => {
        const ler = () => fetch('/api/calendario/feriados').then(async r => { const l = await r.json(); if (!r.ok || !Array.isArray(l.dias)) throw new Error(`respondeu ${r.status}`); setFeriados(l.dias) })
            .catch(err => { console.error('[Agenda] feriados:', err); setFeriados(null) }).finally(() => setLeuFeriados(true))
        ler()
        window.addEventListener(MUDOU, ler)
        return () => window.removeEventListener(MUDOU, ler)
    }, [])
    const hoje = fuso ? diaNoFuso(Date.now(), fuso) : chaveDoDia(new Date())

    // Fetch profissionais (rota correta com procedimentos inclusos)
    const fetchProfissionais = useCallback(() => {
        setBuscaProfs('buscando')
        fetch('/api/clinica/profissionais')
            .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
            .then(data => {
                if (!Array.isArray(data?.profissionais)) throw new Error('resposta inesperada')
                setProfissionais(data.profissionais)
                setProcsDaClinica(data.procedimentos || [])
                setBuscaProfs('ok')
                setTextoDoAviso(a => (a === SEM_PROFISSIONAIS ? '' : a))
            })
            .catch(err => { console.error('[Agenda] profissionais:', err); setBuscaProfs('falhou'); setAviso(SEM_PROFISSIONAIS, true) })
    }, [setAviso])
    useEffect(() => { fetchProfissionais() }, [fetchProfissionais])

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
                if (busca === ultimaBusca.current) { setAgendamentos(data); setLeu(true) }
            })
            .catch(() => { if (busca === ultimaBusca.current) { setAgendamentos([]); setLeu(false); setAviso('Não consegui carregar a agenda. Atualize a página.', true) } })
            .finally(() => { if (busca === ultimaBusca.current) setLoading(false) })
    }, [de, ate, filtroProf, setAviso])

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
                    diasFechados: data.diasFechados || [],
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
                setIaraCala(calaNoDiaFechado(data))
                const daClinica = fusoValido(data.timezone)
                setFuso(daClinica)
                setDdi(ddiDaClinica(data))
                setMoeda(data.moeda || 'BRL')
                // A tela abriu no dia do navegador; se a pessoa ainda não escolheu outro, passa para o da clínica.
                if (!parou) setDiaSelecionado(d => (chaveDoDia(d) === chaveDoDia(new Date()) ? diaDaChave(diaNoFuso(Date.now(), daClinica)) : d))
            })
            .catch(err => { console.error('[Agenda] configuração:', err); setConfigFalhou(true); setAviso('Não consegui carregar o horário de atendimento. Atualize a página.', true) })
    }, [parou, setAviso])

    // A tela só aparece com tudo no lugar: o que chegava depois empurrava o botão que ela ia tocar. Passou de 5 segundos, mostra o que há.
    const [pendenciasLidas, setPendenciasLidas] = useState(false), [cansou, setCansou] = useState(false), [pronta, setPronta] = useState(false)
    useEffect(() => { const x = setTimeout(() => setCansou(true), 5000); return () => clearTimeout(x) }, [])
    if (!pronta && !loading && (cansou || (pendenciasLidas && leuFeriados && buscaProfs !== 'buscando' && (configSalva || configFalhou)))) setPronta(true)

    // Quem vem do aviso da tela Aplicativo (/agenda#horario) já encontra o horário aberto.
    const cartaoDoHorario = useRef<HTMLDivElement>(null), carregouHorario = !!configSalva && !loading, jaFoi = useRef(false), jaAbriu = useRef(false)
    // A partir do primeiro toque, tecla ou rolagem da pessoa, a tela não se move mais sozinha.
    useEffect(() => {
        const mexeu = () => { jaFoi.current = true }, mexer = ['pointerdown', 'wheel', 'touchstart', 'keydown']
        mexer.forEach(m => window.addEventListener(m, mexeu, { passive: true }))
        return () => mexer.forEach(m => window.removeEventListener(m, mexeu))
    }, [])
    useEffect(() => {
        if (!carregouHorario) return
        // Um botão desta mesma tela também traz para cá (o aviso do link da cliente).
        const pediu = () => { if (window.location.hash !== '#horario') return; setConfigAberta(true); setTimeout(() => cartaoDoHorario.current?.scrollIntoView({ block: 'start' }), 100) }
        window.addEventListener('hashchange', pediu)
        return () => window.removeEventListener('hashchange', pediu)
    }, [carregouHorario])
    useEffect(() => {
        if (!carregouHorario || !pronta || window.location.hash !== '#horario') return
        if (!jaAbriu.current) { jaAbriu.current = true; setConfigAberta(true) } // uma vez só: quem fechou e trocou de mês não o vê abrir de novo
        const ir = () => { if (!jaFoi.current) cartaoDoHorario.current?.scrollIntoView({ block: 'start' }) }
        const espera = setTimeout(ir, 100) // depois de abrir
        return () => clearTimeout(espera)
    }, [carregouHorario, pronta])

    // O que houve ao salvar.
    const [recado, setRecado] = useState<{ texto: string; ruim?: boolean } | null>(null)
    const mudarConfig = (parte: Partial<AgendaConfig>) => { setConfig(p => ({ ...p, ...parte })); setRecado(null) }
    const router = useRouter()
    const [moeda, setMoeda] = useState('BRL')
    const [iaraCala, setIaraCala] = useState(false)
    const [marcando, setMarcando] = useState(false)
    // O horário do link abre sozinho, uma vez. Sai do endereço junto: fechar e voltar não pode abrir de novo.
    const [doLink, setDoLink] = useState('')
    useEffect(() => {
        const link = veioDoLink()
        if (!link) return
        window.history.replaceState(window.history.state, '', window.location.pathname)
        setDiaSelecionado(diaDaChave(link.dia)); setViewMode('diario'); setDoLink(link.id)
    }, [])
    useEffect(() => {
        // Sem ter lido a agenda, "não achei" seria mentira: o aviso de que não carregou é que vale.
        if (loading || !leu || !doLink) return
        setDoLink('')
        const ag = agendamentos.find(a => a.id === doLink)
        if (!ag) setAviso('Não achei esse horário neste dia. Ele pode ter mudado de dia ou saído da agenda.', true)
        else if (['pendente', 'confirmado', 'realizado'].includes(ag.status)) setEditando(ag)
    }, [loading, leu, agendamentos, doLink, setAviso])
    const configMudou = !!configSalva && JSON.stringify(config) !== JSON.stringify(configSalva)
    useAvisarAoSair(marcando || configMudou, t(marcando ? 'O horário que você estava marcando ainda não foi gravado. Sair e perder o que preencheu?' : 'Você mudou o horário de atendimento e ainda não salvou. Sair e perder o que mudou?'), router.push)

    // Save config
    const salvarConfig = async () => {
        if (!configSalva) return
        setRecado(null)
        const falta = (texto: string) => setRecado({ texto: t(texto), ruim: true })
        const fecha = { horarioSabado: !config.atendeSabado, almocoSabado: !config.atendeSabado, horarioDomingo: !config.atendeDomingo, almocoDomingo: !config.atendeDomingo, horarioFeriado: !config.atendeFeriado, almocoFeriado: !config.atendeFeriado } as Partial<Record<(typeof CAMPOS_DE_HORARIO)[number], boolean>>
        if (CAMPOS_DE_HORARIO.some(c => !fecha[c] && config[c] && config[c] !== configSalva[c] && !faixaCerta(config[c]))) {
            return falta('Não salvei: há um horário incompleto. Confira o que está em vermelho.')
        }
        if (config.atendeSabado && !config.horarioSabado) return falta('Não salvei: falta o horário do sábado.')
        if (config.atendeDomingo && !config.horarioDomingo) return falta('Não salvei: falta o horário do domingo.')
        if (config.diasFechados.length === 5 && !config.atendeSabado && !config.atendeDomingo) return falta('Não salvei: marque pelo menos um dia em que a clínica abre.')
        if (!(config.intervaloAtendimento >= 0 && config.intervaloAtendimento <= 120)) return falta('Não salvei: o intervalo vai de 0 a 120 minutos.')
        // Ao salvar com "Atende feriados" desligado, os nacionais passam a fechar: ela vê a lista antes, e não depois.
        if (!config.atendeFeriado && !feriados && !(await perguntar('Não consegui conferir os feriados. Ao salvar, a agenda pode fechar nos feriados nacionais, e não consigo mostrar quais. Salvar mesmo assim?', { sim: 'Salvar', nao: 'Voltar' }))) return
        const vaoFechar = config.atendeFeriado ? [] : (feriados ?? []).filter(f => f.pergunta && !f.semanaFechada)
        if (vaoFechar.length && !(await perguntar([
            t('Ao salvar, a agenda fecha nestes feriados nacionais:'),
            vaoFechar.map(f => `• ${porExtenso(f.data)}: ${t(f.nome)}`).join('\n'),
            t('Vai trabalhar em algum? Salve e depois toque em "Neste eu trabalho", na lista de feriados. Quem já está marcado continua.'),
        ].join('\n\n'), { sim: 'Salvar e fechar nestes dias', nao: 'Voltar' }))) return
        setSavingConfig(true)
        try {
            const res = await fetch('/api/clinica', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    horarioSemana: config.horarioSemana,
                    almocoSemana: config.almocoSemana,
                    ...diasParaGravar(config.diasFechados, configSalva.diasFechados),
                    atendeSabado: config.atendeSabado,
                    horarioSabado: config.horarioSabado,
                    almocoSabado: config.almocoSabado,
                    atendeDomingo: config.atendeDomingo,
                    horarioDomingo: config.horarioDomingo,
                    almocoDomingo: config.almocoDomingo,
                    atendeFeriado: config.atendeFeriado,
                    feriadosAVista: true,
                    horarioFeriado: config.horarioFeriado,
                    almocoFeriado: config.almocoFeriado,
                    intervaloAtendimento: config.intervaloAtendimento,
                }),
            })
            if (res.ok) {
                // Fechou um dia em outra tela enquanto esta estava aberta? Passa a mostrar o que ficou gravado.
                const { diasFechados = config.diasFechados, feriadosFecham } = await res.json().catch(() => ({})) as Partial<AgendaConfig> & { feriadosFecham?: boolean }
                setConfigSalva({ ...config, diasFechados }); setConfig(p => ({ ...p, diasFechados })); setAviso('')
                setRecado(!config.horarioSemana && config.diasFechados.length < 5
                    ? { texto: t('Salvei, mas falta o horário de segunda a sexta: sem ele a cliente não vê vaga nesses dias.'), ruim: true }
                    : { texto: t(feriadosFecham ? 'Horário salvo. Agora a agenda fecha nos feriados nacionais. Quem já está marcado continua.' : 'Horário salvo.') })
                window.dispatchEvent(new Event(MUDOU))
                if (basico === false && config.horarioSemana) abrirLink(true)
            }
            else {
                const { error } = await res.json().catch(() => ({ error: '' }))
                // 400 = o servidor disse o que corrigir; tentar de novo não resolve.
                falta(res.status === 400 && error ? error : 'Não consegui salvar o horário de atendimento. Tente de novo.')
            }
        } catch { falta('Não salvei: sem conexão. Confira a internet e tente de novo.') }
        setSavingConfig(false)
    }

    // Mudar status do agendamento
    const mudarStatus = async (ag: Agendamento, novoStatus: string) => {
        const dia = String(ag.data).slice(0, 10)
        if (novoStatus === 'realizado' && dia > hoje
            && !(await perguntar(t('Este atendimento é só em {data}. Marcar como Realizado mesmo assim?', { data: porExtenso(dia) })))) return
        if (novoStatus === 'cancelado') {
            // Quem recebe mensagem é só quem pediu pelo aplicativo e ainda esperava a resposta (PATCH /api/calendario).
            const avisa = !basico && ag.origem === 'link_publico' && ag.status === 'pendente'
            const pergunta = [
                t('Cancelar o horário de {nome}, {data}, às {hora}?', { nome: ag.nomePaciente, data: diaDaChave(dia).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }), hora: ag.horario }),
                avisa ? t('Ela pediu pelo aplicativo: a IARA avisa pelo WhatsApp que o pedido não foi aceito.') : t('Ela não recebe mensagem: avise por sua conta.'),
                t('Para desfazer, toque em Cancelado no horário dela e escolha Pendente ou Confirmado.'),
            ].join('\n\n')
            if (!(await perguntar(pergunta, { sim: 'Cancelar o horário', nao: 'Deixar como está' }))) return
        }
        try {
            await guardarMudanca(ag, { status: novoStatus })
        } catch { setAviso('Erro de conexão', true) }
    }

    const guardarMudanca = async (ag: Agendamento, mudanca: { status?: string; duracao?: number; sinalPago?: boolean }) => {
        const r = await mudarAgendamento(t, { id: ag.id, ...mudanca, visto: { status: ag.status, data: String(ag.data).slice(0, 10), horario: ag.horario, duracao: ag.duracao } })
        if (!r) return null
        if (!r.ok) { if (r.status === 409) fetchAgendamentos(); setAviso(r.dados.error || 'Não consegui mudar o agendamento. Tente de novo.', true); return false }
        setAgendamentos(prev => prev.map(a => a.id === ag.id ? r.dados : a))
        setAviso([mudanca.status === 'cancelado' && t('Horário de {nome} cancelado. Para desfazer, toque em Cancelado no horário dela.', { nome: ag.nomePaciente }), avisoInteiro(t, r.dados)].filter(Boolean).join(' '))
        if (mudanca.status) setRecemMarcado(x => (x?.id === ag.id ? null : x))
        return r.dados as Agendamento & { aviso?: string }
    }

    /** O horário guarda menos tempo do que o procedimento leva: a hora seguinte aparece livre para a cliente. Só de hoje em diante. */
    const tempoCerto = (ag: Agendamento): number | null => {
        if (!['pendente', 'confirmado'].includes(ag.status) || String(ag.data).slice(0, 10) < hoje) return null
        const leva = (profissionais.find(p => p.id === ag.profissionalId)?.procedimentos ?? procsDaClinica).find(p => mesmoNome(p.nome, ag.procedimento))?.duracao
        return leva && leva > (ag.duracao || 30) ? leva : null
    }
    const corrigirTempo = async (ag: Agendamento, duracao: number) => {
        try { await guardarMudanca(ag, { duracao }) } catch { setAviso('Erro de conexão', true) }
    }

    const mudarSinal = async (ag: Agendamento) => {
        const pago = ag.sinal !== 'pago', valor = ag.sinalValor || '', confirma = pago && ag.status === 'pendente'
        if (!(await perguntar(pago ? [t('O sinal de {nome} já entrou? {valor}', { nome: ag.nomePaciente, valor }).trim(), confirma && t('O horário passa de Pendente para Confirmado.'), confirma && !basico && ag.origem === 'link_publico' && t('Ela pediu pelo aplicativo: a IARA manda a confirmação pelo WhatsApp.')].filter(Boolean).join('\n\n') : t('Voltar o sinal de {nome} para pendente?', { nome: ag.nomePaciente }), { sim: pago ? 'Já recebi' : 'Voltar para pendente', nao: 'Deixar como está' }))) return
        try {
            if (!confirma) { await guardarMudanca(ag, { sinalPago: pago }); return }
            const ficou = await guardarMudanca(ag, { status: 'confirmado', sinalPago: true })
            if (ficou) { setAviso([t('Sinal de {nome} recebido. O horário passou de Pendente para Confirmado.', { nome: ag.nomePaciente }), avisoInteiro(t, ficou)].filter(Boolean).join(' '), !!ficou.aviso); setSinalDe(ficou) }
            // Leu uma pergunta (outro horário em cima deste) e voltou atrás: o sinal entrou do mesmo jeito.
            else if (ficou === null && await guardarMudanca(ag, { sinalPago: true })) setAviso(t('Sinal de {nome} recebido. O horário continua Pendente.', { nome: ag.nomePaciente }))
        } catch { setAviso('Erro de conexão', true) }
    }
    const desfazerSinal = async (ag: Agendamento) => {
        setDesfazendo(true)
        try {
            if (await guardarMudanca(ag, { status: 'pendente', sinalPago: false })) setAviso([t('Desfeito: o horário de {nome} voltou a ser Pendente, com o sinal por receber.', { nome: ag.nomePaciente }),
                !basico && ag.origem === 'link_publico' && !ag.aviso && t('A mensagem de confirmação que ela recebeu não volta atrás.')].filter(Boolean).join(' '))
        } catch { setAviso('Erro de conexão', true) }
        setDesfazendo(false)
    }

    /** O nome do feriado, ou '' num dia da semana em que a clínica não abre. null = aberto. */
    const fechado = (d: Date): string | null => {
        const f = feriados?.find(x => x.data === chaveDoDia(d))
        if (f && !f.abre) return f.nome
        const s = d.getDay()
        return configSalva && (s === 0 ? !configSalva.atendeDomingo : s === 6 ? !configSalva.atendeSabado : configSalva.diasFechados.includes(s)) ? '' : null
    }
    const desfazer = async (j: Juntou) => {
        setDesfazendo(true)
        try {
            const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: j.id, desfazer: true }) })
            if (!r.ok) throw new Error(`respondeu ${r.status}`)
            setAviso([t('Desfeito. {nome} voltou a ficar separada de {outro}.', { nome: j.nome, outro: j.fichaDe }), ...ficouNaFicha(t, await r.json(), { nome: j.nome, outro: j.fichaDe })].join(' '))
            fetchAgendamentos()
        } catch (err) { console.error('[Agenda] desfazer:', err); setAviso('Não consegui desfazer agora. Tente de novo.', true); setJuntou(j) }
        setDesfazendo(false)
    }

    useEffect(() => { const ler = () => fetchProfissionais(); window.addEventListener(LINK_CRIADO, ler); return () => window.removeEventListener(LINK_CRIADO, ler) }, [fetchProfissionais])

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

    const isHoje = (dia: number) => chaveDoDia(new Date(ano, mes, dia)) === hoje
    const isDiaSel = (dia: number) => diaSelecionado.getFullYear() === ano && diaSelecionado.getMonth() === mes && diaSelecionado.getDate() === dia

    // Compara pela data escrita, sem converter fuso (evita virar o dia anterior no Brasil)
    const getAgendDia = (date: Date) => agendamentos.filter(a => String(a.data).slice(0, 10) === chaveDoDia(date))
    const getAgendDiaNum = (dia: number) => getAgendDia(new Date(ano, mes, dia))

    const andar = (sentido: number) => setDiaSelecionado(diaDaChave(andarNaAgenda(chaveDoDia(diaSelecionado), viewMode, sentido)))

    // O dia com gente marcada leva até a lista dele, que fica embaixo do calendário. 'nearest': se já dá para ver, nada anda.
    const listaDoDia = useRef<HTMLDivElement>(null)
    const mostrarDia = (d: Date) => {
        setDiaSelecionado(d)
        if (getAgendDia(d).length) setTimeout(() => listaDoDia.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50)
    }
    const selectDay = (dia: number) => mostrarDia(new Date(ano, mes, dia))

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
    const porExtenso = (chave: string) => diaDaChave(chave).toLocaleDateString(locale, { day: 'numeric', month: 'long' })
    const diaEMes = (d: Date) => d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
    const tituloDoPeriodo = viewMode === 'mensal' ? diaSelecionado.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
        : viewMode === 'semanal' ? `${diaEMes(semana[0])} – ${diaEMes(semana[6])}` : diaEMes(diaSelecionado)
    // Desmarcado e trocado de dia continuam no calendário, riscados, mas não são atendimento: não entram na conta.
    const naTela = (viewMode === 'diario' ? agendDiaSel : viewMode === 'semanal' ? semana.flatMap(getAgendDia)
        : agendamentos.filter(a => String(a.data).startsWith(chaveDoDia(diaSelecionado).slice(0, 7)))).filter(a => !['cancelado', 'reagendado'].includes(a.status))
    const esteAno = diaSelecionado.getFullYear() === diaDaChave(hoje).getFullYear()
    const ondeEstou = viewMode === 'mensal' ? t('em {mes}', { mes: diaSelecionado.toLocaleDateString(locale, { month: 'long', ...(esteAno ? {} : { year: 'numeric' }) }) })
        : viewMode === 'semanal' ? t('na semana de {dia}', { dia: porExtenso(chaveDoDia(semana[0])) }) : t('no dia {dia}', { dia: porExtenso(chaveDoDia(diaSelecionado)) })
    const horarioIlegivel = !!configSalva && [
        configSalva.horarioSemana, configSalva.almocoSemana, configSalva.atendeSabado && configSalva.horarioSabado,
        configSalva.atendeDomingo && configSalva.horarioDomingo, configSalva.atendeFeriado && configSalva.horarioFeriado,
    ].some(h => h && !lerFaixa(h))
    const diasDoHorario = diasQueAbrem(config.diasFechados, locale, t)
    const googleConectado = !!config.googleCalendarToken, fechaNoDia = fechado(diaSelecionado)
    const avisoDoDiaFechado = fechaNoDia !== null && <p data-dia-fechado className="text-[13px] mb-2" style={{ color: 'var(--text-primary)' }}>{fechaNoDia ? t('A clínica está fechada neste dia: {nome}.', { nome: t(fechaNoDia) }) : t('A clínica não abre neste dia da semana.')}</p>

    // Build calendar grid
    const cells: (number | null)[] = []
    for (let i = 0; i < primeiroDia; i++) cells.push(null)
    for (let d = 1; d <= totalDias; d++) cells.push(d)

    return (<>
        {!pronta && <div className="flex items-center justify-center h-96"><Loader2 size={24} className="animate-spin text-destaque-texto" /></div>}
        {noNavegador && <div data-agenda-pronta={pronta} hidden={!pronta} className="max-w-5xl animate-fade-in">
            {aviso && !recemMarcado && !juntou && <Faixa key={aviso} ruim={deuErrado} fica data-aviso-da-agenda aoFechar={() => setAviso('')}>
                <p>{t(aviso)}</p>
                {sinalDe && <button type="button" data-desfazer-sinal className="underline min-h-[44px] font-semibold cursor-pointer" disabled={desfazendo} onClick={() => desfazerSinal(sinalDe)}>{t('Desfazer')}</button>}
            </Faixa>}
            {juntou && <Faixa fica ruim={deuErrado} data-juntou aoFechar={() => setAviso('')}>
                <p>{t(aviso)}</p>
                {juntou.alergias === null ? <p className="font-semibold">{t('Não consegui ler as alergias na ficha. Abra e confira.')}</p>
                    : juntou.alergias.length > 0 && <p data-alergia className="font-semibold" style={{ color: 'var(--aviso-vermelho)' }}>{t('Alergia na ficha de {nome}: {lista}', { nome: juntou.fichaDe, lista: juntou.alergias.join('; ') })}</p>}
                <div className="flex flex-wrap gap-x-5">
                    <Link className="underline inline-flex items-center min-h-[44px] font-semibold" href={`/clientes?contatoId=${juntou.fichaId}`}>{t('Abrir a ficha')}</Link>
                    <button type="button" data-desfazer-juntou className="underline min-h-[44px] font-semibold cursor-pointer" disabled={desfazendo} onClick={() => desfazer(juntou)}>{t('Desfazer')}</button>
                </div>
            </Faixa>}
            <PendenciasDaAgenda aoCarregar={() => setPendenciasLidas(true)} />
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between mb-3 sm:mb-6 gap-2 sm:gap-3">
                <div className="w-full sm:w-auto sm:shrink-0 flex items-center justify-between gap-3">
                    <div>
                    <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>{t('Agenda')} 🗓</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        {t(naTela.length !== 1 ? '{n} agendamentos' : '{n} agendamento', { n: naTela.length })} {ondeEstou} {filtroProf !== 'todos' ? `• ${profissionais.find(p => p.id === filtroProf)?.nome}` : ''}
                    </p>
                    </div>
                    {/* O horário de atendimento mora no fim desta tela: daqui se chega direto. */}
                    <button type="button" data-meus-horarios onClick={() => { setConfigAberta(true); setTimeout(() => cartaoDoHorario.current?.scrollIntoView({ block: 'start' }), 100) }}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-[14px] font-semibold cursor-pointer" style={{ ...cardStyle, color: 'var(--text-primary)' }}><Clock size={14} /> {t('Meus horários')}</button>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {basico === false && <BotaoDoLink />}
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
                        <div className="flex items-center gap-1 px-2 sm:py-1 rounded-xl" style={cardStyle}>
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
                    <span className="text-[13px] font-semibold px-2 first-letter:uppercase w-[160px] text-center" style={{ color: 'var(--text-primary)' }}>{tituloDoPeriodo}</span>
                    <button onClick={() => andar(1)} aria-label={t('Próximo')} className="p-2 rounded-xl transition-all hover:opacity-70" style={cardStyle}>
                        <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <button data-hoje onClick={() => setDiaSelecionado(diaDaChave(hoje))} disabled={chaveDoDia(diaSelecionado) === hoje}
                        className="px-3 min-h-[36px] rounded-xl text-[12px] font-semibold cursor-pointer transition-all hover:opacity-70 disabled:opacity-50 disabled:cursor-default" style={{ ...cardStyle, color: 'var(--text-primary)' }}>
                        {t('Hoje')}
                    </button>
                </div>
            </div>

            {/* Trocou de mês: até chegar, nada no calendário nem na lista recebe toque, para ninguém acertar o que ainda vai mudar. */}
            <div inert={loading} className={`flex flex-col transition-opacity ${loading ? 'opacity-50' : ''}`}>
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
                            if (dia === null) return <div key={`empty-${i}`} className="min-h-[64px] sm:min-h-[100px]" style={{ borderBottom: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }} />
                            const agendDia = getAgendDiaNum(dia)
                            const sel = isDiaSel(dia), fecha = fechado(new Date(ano, mes, dia))
                            return (
                                <div
                                    key={dia}
                                    onClick={() => selectDay(dia)}
                                    role="button" tabIndex={0} aria-pressed={sel} aria-label={`${porExtenso(chaveDoDia(new Date(ano, mes, dia)))}: ${t(agendDia.length !== 1 ? '{n} agendamentos' : '{n} agendamento', { n: agendDia.length })}${fecha === null ? '' : `. ${[t('Fechado'), t(fecha)].filter(Boolean).join(': ')}`}`}
                                    data-dia={chaveDoDia(new Date(ano, mes, dia))} data-fechado={fecha !== null} title={fecha ? `${t('Fechado')}: ${t(fecha)}` : undefined}
                                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDay(dia) } }}
                                    className="min-h-[64px] sm:min-h-[100px] p-1.5 relative transition-all cursor-pointer hover:opacity-80"
                                    style={{
                                        borderBottom: '1px solid var(--border-subtle)',
                                        borderRight: '1px solid var(--border-subtle)',
                                        backgroundColor: sel ? 'color-mix(in srgb, var(--destaque) 12%, transparent)' : isHoje(dia) ? 'color-mix(in srgb, var(--destaque) 4%, transparent)' : 'transparent',
                                        ...(fecha !== null && { backgroundImage: RISCADO }),
                                    }}
                                >
                                    <p className={`text-[11px] font-medium mb-1 ${isHoje(dia) || sel ? 'text-destaque-texto font-bold' : ''}`}
                                        style={{ color: isHoje(dia) || sel ? 'var(--destaque-texto)' : 'var(--text-muted)' }}>
                                        {dia}
                                    </p>
                                    {/* No computador, com a página rolada, o botão de marcar ficava fora da vista: aqui ele está no dia tocado e não cobre outro. */}
                                    {sel && <button type="button" data-marcar-na-celula onClick={e => { e.stopPropagation(); setModalAberto(true) }} onKeyDown={e => e.stopPropagation()} aria-label={t('Marcar em {data}', { data: porExtenso(chaveDoDia(diaSelecionado)) })}
                                        className="hidden sm:inline-flex absolute top-1 right-1 min-h-[28px] px-2 rounded-lg items-center gap-1 text-[14px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}><Plus size={14} aria-hidden /><span className="hidden xl:inline">{t('Marcar')}</span></button>}
                                    {/* A palavra com letra legível não cabe na coluna do celular: lá fica o cadeado, explicado embaixo do calendário. */}
                                    {fecha !== null && <p className="leading-[1.15] mb-0.5" style={{ color: 'var(--text-secondary)' }}><Lock size={14} className="sm:hidden" aria-hidden /><span className="hidden sm:inline text-[14px]">{t('Fechado')}</span></p>}
                                    {agendDia.slice(0, 3).map(ag => (
                                        <div key={ag.id} data-na-celula className="mb-0.5 -mx-1 sm:mx-0 pl-1 sm:px-1.5 py-0.5 rounded-sm text-[10.5px] leading-[1.15] overflow-hidden whitespace-nowrap"
                                            style={{ ...corDaSituacao(ag.status), textDecoration: ag.status === 'cancelado' ? 'line-through' : undefined }}>
                                            <span className="font-semibold">{semHora(ag) ? '✓' : ag.horario}</span> <span className="block sm:inline">{ag.nomePaciente.split(' ')[0]}</span>
                                        </div>
                                    ))}
                                    {agendDia.length > 3 && (
                                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>{t('+{n} mais', { n: agendDia.length - 3 })}</p>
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
                            const isToday = chaveDoDia(d) === hoje, fecha = fechado(d)
                            return (
                                <div
                                    key={d.toISOString()}
                                    onClick={() => mostrarDia(d)}
                                    className="min-h-[120px] p-2 cursor-pointer transition-all hover:opacity-80"
                                    style={{
                                        borderRight: '1px solid var(--border-subtle)',
                                        backgroundColor: isSel ? 'color-mix(in srgb, var(--destaque) 12%, transparent)' : isToday ? 'color-mix(in srgb, var(--destaque) 4%, transparent)' : 'transparent',
                                        ...(fecha !== null && { backgroundImage: RISCADO }),
                                    }}
                                >
                                    <p className={`text-[10px] font-semibold mb-1 ${isSel || isToday ? 'text-destaque-texto' : ''}`}
                                        style={{ color: isSel || isToday ? 'var(--destaque-texto)' : 'var(--text-muted)' }}>
                                        {d.toLocaleDateString(locale, { weekday: 'short' })} {d.getDate()}
                                    </p>
                                    {fecha !== null && <p data-fechado className="text-[10.5px] mb-1" style={{ color: 'var(--text-secondary)' }}>{[t('Fechado'), t(fecha)].filter(Boolean).join(': ')}</p>}
                                    {dayAgend.map(ag => (
                                        <div key={ag.id} className="mb-1 px-1.5 py-1 rounded text-[10px]"
                                            style={corDaSituacao(ag.status)}>
                                            <span className="font-bold">{semHora(ag) ? '✓' : ag.horario}</span>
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
                        <h3 className="text-[15px] font-semibold first-letter:uppercase" style={{ color: 'var(--text-primary)' }}>
                            {diaSelecionado.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
                        </h3>
                        <button onClick={() => andar(1)} aria-label={t('Próximo')}
                            className="p-2 rounded-xl hover:opacity-70" style={cardStyle}>
                            <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                        </button>
                    </div>
                    {avisoDoDiaFechado}
                    {agendDiaSel.length === 0 ? (
                        <div className="text-center py-8">
                            <p className="text-2xl mb-1">☀️</p>
                            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{t('Nenhum agendamento neste dia')}</p>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {agendDiaSel.map(ag => (
                                <AlturaFirme key={ag.id}><AgendamentoCard ag={ag} leva={tempoCerto(ag)} onSinal={mudarSinal} onTempo={corrigirTempo} onStatus={mudarStatus} onEditar={setEditando} /></AlturaFirme>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* No celular fica à vista enquanto o calendário está na tela. No computador cobria dias do calendário: lá mora em cima dele. */}
            <div className="sticky sm:static bottom-4 z-20 mb-5 sm:w-fit sm:-order-1">
                <button data-marcar-no-dia onClick={() => setModalAberto(true)}
                    className="w-full min-h-[48px] px-5 rounded-xl text-[14px] font-semibold flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all hover:opacity-90"
                    style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>
                    <Plus size={17} /> {t('Marcar em {data}', { data: porExtenso(chaveDoDia(diaSelecionado)) })}
                </button>
            </div>
            {/* No celular, depois do calendário: em cima, empurrava o fim do mês para baixo do botão de marcar. */}
            <AReceber key={filtroProf} className="mb-6 sm:-order-2" profissionalId={filtroProf === 'todos' ? undefined : filtroProf} versao={agendamentos} />

            {recemMarcado && !juntou && (
                <Faixa fica data-falta-confirmar aoFechar={() => { setRecemMarcado(null); setAviso('') }}>
                    <p><strong>{t('{nome} ficou como Pendente.', { nome: recemMarcado.nomePaciente })}</strong> {t('As mensagens do Acompanhamento só saem depois de Confirmado.')}{aviso && <span role="alert" data-aviso-ao-marcar className="block mt-1.5">{t(aviso)}</span>}</p>
                    <div className="flex gap-2">
                        <button onClick={() => mudarStatus(recemMarcado, 'confirmado')} className="min-h-[44px] px-4 rounded-xl font-semibold cursor-pointer hover:opacity-90" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>{t('Confirmar agora')}</button>
                        <button onClick={() => { setRecemMarcado(null); setAviso('') }} className="min-h-[44px] px-3 rounded-xl font-semibold cursor-pointer hover:opacity-70" style={cardStyle}>{t('Depois')}</button>
                    </div>
                </Faixa>
            )}

            {/* Agendamentos do dia selecionado (for mensal/semanal views) */}
            {viewMode !== 'diario' && (
                <div ref={listaDoDia} data-lista-do-dia className="mb-6 scroll-mt-24 scroll-mb-4">
                    <h3 className="text-[14px] font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>
                        📋 {chaveDoDia(diaSelecionado) === hoje
                            ? t('Agendamentos de Hoje')
                            : t('Agendamentos — {data}', { data: diaSelecionado.toLocaleDateString(locale, { day: 'numeric', month: 'short' }) })
                        }
                    </h3>
                    {avisoDoDiaFechado}
                    <div className="space-y-2">
                        {agendDiaSel.length === 0 ? (
                            <div className="rounded-xl p-4 text-center" style={cardStyle}>
                                <p className="text-2xl mb-1">☀️</p>
                                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                                    {chaveDoDia(diaSelecionado) === hoje ? t('Nenhum agendamento para hoje') : t('Nenhum agendamento neste dia')}
                                </p>
                            </div>
                        ) : (
                            agendDiaSel.map(ag => <AlturaFirme key={ag.id}><AgendamentoCard ag={ag} leva={tempoCerto(ag)} onSinal={mudarSinal} onTempo={corrigirTempo} onStatus={mudarStatus} onEditar={setEditando} /></AlturaFirme>)
                        )}
                    </div>
                </div>
            )}

            </div>

            {/* Legenda de status */}
            <div className="flex flex-wrap gap-3 mb-6 px-1">
                {Object.entries(STATUS_LABELS).map(([key, label]) => (
                    <div key={key} className="flex items-center gap-1.5">
                        <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_CORES[key] }} />
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t(label)}</span>
                    </div>
                ))}
                {viewMode === 'mensal' && <p className="sm:hidden flex items-center gap-1.5 text-[14px]" style={{ color: 'var(--text-muted)' }}><Lock size={14} aria-hidden /> {t('Fechado')}</p>}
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
            <div ref={cartaoDoHorario} className="rounded-2xl overflow-hidden scroll-mt-24" style={cardStyle}>
                <button onClick={() => setConfigAberta(!configAberta)} className="w-full flex items-center gap-3 p-4 transition-all hover:opacity-80">
                    <Settings size={18} style={{ color: 'var(--destaque-texto)' }} />
                    <span className="text-[13px] font-semibold flex-1 text-left" style={{ color: 'var(--text-primary)' }}>{t('Configurações da Agenda')}</span>
                    <ChevronRight size={14} className={`transition-transform duration-300 ${configAberta ? 'rotate-90' : ''}`} style={{ color: 'var(--text-muted)' }} />
                </button>

                {horarioIlegivel && <p role="alert" className="px-4 pb-3 text-[12px] text-red-400">{t('Há um horário de atendimento que a agenda não entende. Abra aqui e corrija.')}</p>}
                {configAberta && (
                    <div className="p-4 pt-0 space-y-4">
                        <div className="h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

                        <DiasDaSemana fechados={config.diasFechados} onChange={diasFechados => mudarConfig({ diasFechados })} iaraCala={iaraCala} />

                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Horário de atendimento')} ({diasDoHorario})</label>
                            <CampoFaixa rotulo={`${t('Horário de atendimento')} (${diasDoHorario})`} value={config.horarioSemana} onChange={v => mudarConfig({ horarioSemana: v })}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
                        </div>

                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Horário de almoço')} ({diasDoHorario})</label>
                            <CampoFaixa rotulo={`${t('Horário de almoço')} (${diasDoHorario})`} value={config.almocoSemana} onChange={v => mudarConfig({ almocoSemana: v })}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
                        </div>

                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Intervalo entre atendimentos (min)')}</label>
                            <input type="number" value={config.intervaloAtendimento} onChange={e => mudarConfig({ intervaloAtendimento: Number(e.target.value) })}
                                className="w-24 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} min={0} max={120} />
                        </div>

                        <div className="h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={config.atendeSabado} onChange={e => mudarConfig({ atendeSabado: e.target.checked, ...(e.target.checked && !config.horarioSabado ? { horarioSabado: config.horarioSemana } : {}) })} className="rounded accent-destaque-fundo" />
                                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{t('Atende sábado')}</span>
                            </label>
                        </div>
                        {config.atendeSabado && (
                            <div className="ml-6"><CampoFaixa rotulo={t('Horário do sábado')} value={config.horarioSabado} onChange={v => mudarConfig({ horarioSabado: v })}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
                                <AlmocoDoDia rotulo={t('Almoço do sábado')} value={config.almocoSabado} onChange={v => mudarConfig({ almocoSabado: v })} /></div>
                        )}

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={config.atendeDomingo} onChange={e => mudarConfig({ atendeDomingo: e.target.checked, ...(e.target.checked && !config.horarioDomingo ? { horarioDomingo: config.horarioSemana } : {}) })} className="rounded accent-destaque-fundo" />
                                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{t('Atende domingo')}</span>
                            </label>
                        </div>
                        {config.atendeDomingo && (
                            <div className="ml-6"><CampoFaixa rotulo={t('Horário do domingo')} value={config.horarioDomingo} onChange={v => mudarConfig({ horarioDomingo: v })}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
                                <AlmocoDoDia rotulo={t('Almoço do domingo')} value={config.almocoDomingo} onChange={v => mudarConfig({ almocoDomingo: v })} /></div>
                        )}

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={config.atendeFeriado} onChange={e => mudarConfig({ atendeFeriado: e.target.checked, ...(e.target.checked && !config.horarioFeriado ? { horarioFeriado: config.horarioSemana } : {}) })} className="rounded accent-destaque-fundo" />
                                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{t('Atende feriados')}</span>
                            </label>
                        </div>
                        {config.atendeFeriado && (
                            <div className="ml-6"><CampoFaixa rotulo={t('Horário dos feriados')} value={config.horarioFeriado} onChange={v => mudarConfig({ horarioFeriado: v })}
                                inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} /></div>
                        )}
                        <FeriadosDaClinica versao={configSalva?.atendeFeriado} />

                        <div className="pt-2 flex flex-wrap items-center gap-3">
                            <button onClick={salvarConfig} disabled={savingConfig || !configSalva}
                                className="px-5 min-h-[44px] rounded-xl text-[12px] font-semibold transition-all hover:opacity-80 disabled:opacity-50"
                                style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>
                                {savingConfig ? t('Salvando...') : t('Salvar configurações')}
                            </button>
                            <p className="text-[13px] font-semibold flex-1 min-w-[180px] min-h-[20px]" style={{ color: 'var(--text-secondary)' }}>{configMudou && !recado && t('Você mudou o horário e ainda não salvou.')}</p>
                            {recado && <Faixa key={recado.texto} ruim={recado.ruim} data-recado-do-horario aoFechar={() => setRecado(null)}>{`${recado.ruim ? '' : '✓ '}${recado.texto}`}</Faixa>}
                        </div>
                    </div>
                )}
            </div>

            {/* Modal — novo agendamento ou mudança em um que já existe */}
            {(modalAberto || editando) && (
                <AgendamentoModal
                    key={editando?.id ?? (copia ? 'copia' : 'novo')}
                    ag={editando}
                    copia={editando ? null : copia}
                    profissionais={profissionais}
                    procsDaClinica={procsDaClinica}
                    buscaProfs={buscaProfs}
                    onBuscarProfs={fetchProfissionais}
                    onEquipe={setProfissionais}
                    podeCadastrar={!basico}
                    ddi={ddi}
                    moeda={moeda}
                    diaSelecionado={diaSelecionado}
                    onCopiar={dados => { setCopia(dados); setEditando(null); setModalAberto(true) }}
                    onMexeu={setMarcando}
                    onClose={() => { setModalAberto(false); setEditando(null); setCopia(null) }}
                    onSalvo={(avisoDoServidor, data, novo) => {
                        setModalAberto(false); setEditando(null); setCopia(null); setAviso(avisoDoServidor, !data)
                        setJuntou(novo?.juntou ?? null)
                        // No acesso básico não há IARA para mandar lembrete.
                        setRecemMarcado(!basico && novo?.status === 'pendente' ? novo : null)
                        fetchAgendamentos()
                        if (data) setDiaSelecionado(diaDaChave(data))
                    }}
                />
            )}
        </div>}
    </>)
}

/** O almoço da semana não vale no sábado nem no domingo: cada um tem o seu, e em branco a clínica atende direto. */
function AlmocoDoDia({ rotulo, value, onChange }: { rotulo: string; value: string; onChange: (v: string) => void }) {
    const { t } = useT()
    return (
        <div className="mt-2">
            <p className="text-[12px] font-medium mb-1" style={{ color: 'var(--text-primary)' }}>{rotulo}</p>
            <CampoFaixa rotulo={rotulo} value={value} onChange={onChange} inputClassName="flex-1 min-w-0 px-3 py-2 rounded-xl text-[13px]" style={{ ...cardStyle, color: 'var(--text-primary)' }} />
            {!value && <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>{t('Em branco, atende sem parar: o almoço da semana não vale neste dia.')}</p>}
        </div>
    )
}

// ==========================================
// Card de agendamento com botões de status
// ==========================================
function AgendamentoCard({ ag, leva, onSinal, onTempo, onStatus, onEditar }: { ag: Agendamento; /** quanto o procedimento leva, se o horário guarda menos */ leva: number | null; onSinal: (ag: Agendamento) => void; onTempo: (ag: Agendamento, duracao: number) => void; onStatus: (ag: Agendamento, status: string) => void; onEditar: (ag: Agendamento) => void }) {
    const { t } = useT()
    const [menuAberto, setMenuAberto] = useState(false)
    // Acabou de cancelar: quem explica como desfazer é a faixa. Escrito aqui na hora, empurraria os de baixo.
    const [jaCancelado] = useState(ag.status === 'cancelado')
    const cor = STATUS_CORES[ag.status] || 'var(--destaque-fundo)', apagado = { color: 'var(--text-secondary)' }
    const vivo = ['pendente', 'confirmado', 'realizado'].includes(ag.status)

    return (
        <div data-cartao className="rounded-xl p-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]" style={cardStyle}>
            {/* A alergia vem antes do nome, como na ficha. */}
            {ag.alergias === null && vivo ? <p data-alergia-sem-ler className="w-full rounded-lg px-3 py-2" style={{ border: '1px solid #B42318', color: 'var(--text-primary)' }}>{t('Não consegui ler as alergias desta cliente. Abra a ficha e confira.')}</p>
                : !!ag.alergias?.length && vivo && <FaixaDeAlergia alergias={ag.alergias} className="w-full rounded-lg px-3 py-2" />}
            {!!ag.alergiaDe?.length && vivo && <p data-alergia-de-perto className="w-full rounded-lg px-3 py-2 text-[14px] font-semibold" style={{ border: '1px solid #B42318', color: 'var(--text-primary)' }}>{t('Há alergia anotada para {nome} neste WhatsApp. Confira se é ela.', { nome: ag.alergiaDe.join(', ') })}</p>}
            <div className="w-1 h-12 rounded-full" style={{ backgroundColor: cor }} />
            <div className="flex-1 min-w-[60%] sm:min-w-0">
                <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{ag.nomePaciente}</p>
                <p style={apagado}>{ag.procedimento || t('Consulta')}{ag.origem === 'link_publico' && ` · ${t('pelo aplicativo')}`}</p>
                {ag.profissional && (
                    <div className="flex items-center gap-1 mt-0.5">
                        <User size={12} style={{ color: 'var(--destaque-texto)' }} />
                        <span className="font-medium" style={{ color: 'var(--destaque-texto)' }}>{ag.profissional.nome}</span>
                    </div>
                )}
                {ag.sinal && (
                    <button type="button" data-sinal={ag.sinal} onClick={() => onSinal(ag)} title={t('Mudar o sinal')} className="mt-1 min-h-[32px] px-2.5 rounded-lg font-semibold cursor-pointer hover:opacity-80"
                        style={ag.sinal === 'pago' ? { border: '1px solid #06D6A0', backgroundColor: '#06D6A01A', color: 'var(--text-primary)' } : { border: '1px solid #F59E0B', backgroundColor: '#F59E0B1A', color: 'var(--text-primary)' }}>
                        {ag.sinal === 'pago' ? `✓ ${t('Sinal pago')}` : t('Sinal pendente')}{ag.sinalValor ? ` · ${ag.sinalValor}` : ''}
                    </button>
                )}
                {jaCancelado && ag.status === 'cancelado' && <p className="mt-1" style={apagado}>{t('Para desfazer, toque em Cancelado.')}</p>}
            </div>
            {leva && (
                <div data-tempo-curto role="note" className="order-last w-full rounded-lg px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ border: '1px solid #F59E0B88', backgroundColor: '#F59E0B1A', color: 'var(--text-primary)' }}>
                    <span className="flex-1 min-w-[200px]">{t('Este procedimento leva {leva}; este horário reserva {reserva}.', { leva: duracaoCurta(leva), reserva: duracaoCurta(ag.duracao || 30) })}</span>
                    <button onClick={() => onTempo(ag, leva)} className="min-h-[40px] px-3 rounded-lg font-semibold cursor-pointer" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>{t('Reservar {leva}', { leva: duracaoCurta(leva) })}</button>
                </div>
            )}
            {/* No celular esta parte desce para uma linha só dela: com a letra legível, não cabe ao lado do nome. */}
            <div className="w-full sm:w-auto flex items-center justify-between gap-3">
                <div className="sm:text-right">
                    <div className="flex items-center sm:justify-end gap-1">
                        <Clock size={13} style={apagado} />
                        <span className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{semHora(ag) ? t('Anotado na ficha') : ag.horario}</span>
                    </div>
                    {ag.telefone && (
                        <div className="flex items-center gap-1 mt-0.5">
                            <Phone size={12} style={apagado} />
                            <span style={apagado}>{ag.telefone}</span>
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    {/* Situação: é um botão, e a seta diz isso */}
                    <div className="relative">
                        <button
                            onClick={() => setMenuAberto(!menuAberto)}
                            aria-expanded={menuAberto} title={t('Mudar a situação')}
                            className="h-10 min-w-[140px] px-3 rounded-lg font-semibold flex items-center justify-between gap-1.5 whitespace-nowrap cursor-pointer hover:opacity-80 transition-all"
                            style={{ backgroundColor: `color-mix(in srgb, ${cor} 14%, transparent)`, border: `1px solid ${cor}`, color: 'var(--text-primary)' }}
                        >
                            {STATUS_LABELS[ag.status] ? t(STATUS_LABELS[ag.status]) : ag.status}
                            <ChevronDown size={14} aria-hidden />
                        </button>
                        {menuAberto && (
                            <ListaQueCabe data-situacoes className="right-0 rounded-xl shadow-lg py-1 min-w-[170px]" style={{ backgroundColor: 'var(--bg-card-solid, var(--bg-secondary))', border: '1px solid var(--border-default)' }}>
                                {Object.entries(STATUS_LABELS).filter(([k]) => k !== ag.status).map(([key, label]) => (
                                    <button
                                        key={key}
                                        onClick={() => { onStatus(ag, key); setMenuAberto(false) }}
                                        className="w-full text-left px-3 min-h-[40px] cursor-pointer hover:opacity-70 transition-all flex items-center gap-2"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: STATUS_CORES[key] }} />
                                        {t(label)}
                                    </button>
                                ))}
                            </ListaQueCabe>
                        )}
                    </div>
                    {/* Por último, e guardando o lugar: a situação muda de tamanho e empurrava o lápis. */}
                    <button onClick={() => onEditar(ag)} aria-label={t('Editar agendamento de {nome}', { nome: ag.nomePaciente })} title={t('Editar')}
                        className={`w-10 h-10 grid place-items-center rounded-lg cursor-pointer hover:opacity-70 transition-all ${['pendente', 'confirmado', 'realizado'].includes(ag.status) ? '' : 'invisible'}`} style={cardStyle}>
                        <Pencil size={14} style={apagado} />
                    </button>
                </div>
            </div>
        </div>
    )
}

// ==========================================
// Modal — novo agendamento, ou mudança em um que já existe (`ag`)
// ==========================================
function AgendamentoModal({ ag, copia, profissionais, procsDaClinica, buscaProfs, onBuscarProfs, onEquipe, podeCadastrar, ddi, moeda, diaSelecionado, onCopiar, onMexeu, onClose, onSalvo }: {
    ag: Agendamento | null
    copia: Formulario | null
    profissionais: Profissional[]
    procsDaClinica: ProcedimentoProf[]
    buscaProfs: Busca
    onBuscarProfs: () => void
    onEquipe: (lista: Profissional[]) => void
    /** No acesso básico quem cadastra a equipe é o administrador do painel. */
    podeCadastrar: boolean
    /** O país da clínica, para o telefone começar nele. */
    ddi: string
    moeda: string
    diaSelecionado: Date
    /** O atendimento já foi feito e o que ela quer é outro: abre um novo com os mesmos dados. */
    onCopiar: (dados: Formulario) => void
    /** Há algo preenchido que se perde ao sair: a página pergunta antes. */
    onMexeu: (mexeu: boolean) => void
    onClose: () => void
    /** `data` = o dia em que a consulta ficou, para a agenda abrir nele. */
    onSalvo: (aviso: string, data?: string, novo?: Agendamento & { juntou?: Juntou }) => void
}) {
    const { t, locale } = useT()
    const [inicial] = useState<Formulario>(() => copia ?? {
        profissionalId: ag?.profissionalId || '',
        nomePaciente: ag?.nomePaciente || '',
        telefone: '',
        procedimento: ag?.procedimento || '',
        data: ag ? String(ag.data).slice(0, 10) : chaveDoDia(diaSelecionado),
        horario: ag?.horario || '', // o primeiro livre do dia, assim que o servidor disser
        duracao: ag?.duracao || 30,
        observacao: ag?.observacao || '',
    })
    const [form, setForm] = useState(inicial)
    const [salvando, setSalvando] = useState(false)
    const [erro, setErro] = useState('')
    // Dia fechado, fora do horário ou em cima de outra: o servidor pergunta antes de gravar.
    const [perguntas, setPerguntas] = useState<PerguntaDaAgenda[]>([])
    // "Outro": ela escreve um procedimento que não está no cadastro.
    const [escreve, setEscreve] = useState(false)
    // A duração que ela digitou vale sempre; sem isso, acompanha o procedimento.
    const [mexeuNaDuracao, setMexeuNaDuracao] = useState(false)
    // Os tempos curtos que ela já leu e escolheu manter.
    const [mantidas, setMantidas] = useState<string[]>([])
    const [sugestoes, setSugestoes] = useState<{ data: string; horarios: string[] }[]>([])
    const [novoProf, setNovoProf] = useState('')
    // Foi para outra tela com o horário pela metade e perdeu tudo (01/01/2027). Trocar só o dia ou a hora de um novo não conta.
    const mexeu = !!novoProf.trim() || (['nomePaciente', 'telefone', 'procedimento', 'observacao', ...(ag ? ['data', 'horario', 'duracao', 'profissionalId'] : [])] as (keyof Formulario)[]).some(c => form[c] !== inicial[c])
    useEffect(() => { onMexeu(mexeu) }, [mexeu, onMexeu])
    useEffect(() => () => onMexeu(false), [onMexeu])
    const fechar = async () => {
        if (!mexeu || await perguntar(t('O que você preencheu ainda não foi gravado. Fechar e perder?'), { sim: 'Fechar e perder', nao: 'Continuar preenchendo' })) onClose()
    }
    const cadastroEmDuvida = useRef(false)
    // "Este WhatsApp é da Sofía. É a mesma pessoa?" null = ninguém perguntou.
    const [mesmaPessoa, setMesmaPessoa] = useState<boolean | null>(null)
    // Mudar o dia de um atendimento já feito tira o registro de onde aconteceu: pergunta antes.
    const [jaFeito, setJaFeito] = useState<'' | 'perguntando' | 'pode mudar'>('')

    // A lista pode chegar com a janela já aberta: sem escolha, vale a primeira.
    const profissionalId = form.profissionalId || profissionais[0]?.id || ''
    const semProfissional = !ag && !profissionalId

    const procs = profissionais.find(p => String(p.id) === String(profissionalId))?.procedimentos ?? procsDaClinica
    const doCadastro = (nome: string) => procs.find(p => mesmoNome(p.nome, nome))
    const mudarProcedimento = (procedimento: string) => {
        const leva = doCadastro(procedimento)?.duracao
        mudar({ procedimento, ...(mexeuNaDuracao ? {} : leva ? { duracao: leva } : ag ? {} : { duracao: 30 }) })
    }

    /** O que o cadastro manda reservar, se for mais do que está no horário. */
    const maisTempo = () => { const leva = doCadastro(form.procedimento)?.duracao; return leva && leva > form.duracao ? { duracao: leva } : {} }
    // Um de 30 min, de antes desta conta, que muda de lugar passa a reservar o tempo certo. O que já foi feito fica como foi.
    const emAberto = !!ag && ['pendente', 'confirmado'].includes(ag.status)
    // A hora que ela escolheu vale sempre; sem isso, acompanha o dia, quem atende e a duração.
    const [mexeuNaHora, setMexeuNaHora] = useState(!!inicial.horario), [semHorario, setSemHorario] = useState(''), procurouEm = useRef('')
    useEffect(() => {
        if (mexeuNaHora || !profissionalId || !/^\d{4}-\d{2}-\d{2}$/.test(form.data)) return
        let vale = true
        // A hora do dia anterior não fica no campo enquanto a nova não chega: dava para marcar nela. Trocou só o serviço, fica.
        const onde = `${profissionalId} ${form.data}`
        if (procurouEm.current !== onde) { setForm(f => ({ ...f, horario: '' })); setSemHorario('Procurando o horário livre…') }
        procurouEm.current = onde
        const espera = setTimeout(() => {
            fetch(`/api/calendario?${new URLSearchParams({ livre: String(form.duracao || 30), profissionalId, data: form.data })}`)
                .then(r => { if (!r.ok) throw new Error(`respondeu ${r.status}`); return r.json() })
                .then((d: { hora: string | null; porque?: string }) => { if (vale) { setForm(f => ({ ...f, horario: d.hora ?? '' })); setSemHorario(d.hora ? 'Primeiro horário livre deste dia.' : SEM_HORA[d.porque ?? ''] ?? '') } })
                .catch(err => { console.error('[Agenda] primeiro horário livre:', err); if (vale) { setForm(f => ({ ...f, horario: '' })); setSemHorario('Não consegui procurar o horário livre. Escolha a hora.') } })
        }, 200)
        return () => { vale = false; clearTimeout(espera) }
    }, [mexeuNaHora, profissionalId, form.data, form.duracao])
    const mudarLugar = (parte: Partial<typeof form>) => { if ('horario' in parte) { setMexeuNaHora(true); setSemHorario('') } mudar({ ...(emAberto && !mexeuNaDuracao ? maisTempo() : {}), ...parte }) }

    // Mudou qualquer coisa: a resposta anterior do servidor não vale mais.
    const mudar = (parte: Partial<typeof form>) => { setForm(p => ({ ...p, ...parte, ...('nomePaciente' in parte || 'telefone' in parte ? { contatoId: undefined } : {}) })); setErro(''); setPerguntas([]); setSugestoes([]); setJaFeito(''); if ('nomePaciente' in parte || 'telefone' in parte) setMesmaPessoa(null) }

    // Quem já é cliente aparece enquanto ela escreve o nome, com o telefone: duas podem ter o mesmo nome.
    const [procurar, setProcurar] = useState('')
    const [escolhida, setEscolhida] = useState<Pessoa | null>(null)
    const { achadas, fim } = useBuscaDePessoas(procurar, 2)
    const telefoneDe = (p: Pessoa) => (numeroParaWhatsapp(p.telefone) ? `+${numeroParaWhatsapp(p.telefone)}` : '')
    const escolher = (p: Pessoa) => {
        setProcurar('')
        setEscolhida(p)
        mudar({ nomePaciente: p.nome || '', telefone: telefoneDe(p) })
        if (p.id) setForm(f => ({ ...f, contatoId: p.id }))
    }
    const mudarNome = (nomePaciente: string) => {
        setProcurar(nomePaciente)
        // Outro nome é outra pessoa: o telefone que veio da escolha não pode ficar com ela.
        mudar({ nomePaciente, ...(escolhida && form.telefone === telefoneDe(escolhida) ? { telefone: '' } : {}) })
        setEscolhida(null)
    }

    const antes = ag && {
        status: ag.status, data: String(ag.data).slice(0, 10), horario: ag.horario, duracao: ag.duracao || 30,
        profissionalId: ag.profissionalId, procedimento: ag.procedimento, observacao: ag.observacao,
    }
    const trocouHorario = !!antes && (form.data !== antes.data || form.horario !== antes.horario || profissionalId !== antes.profissionalId)
    // O campo de data segue o idioma do aparelho (12/01 ou 01/12): por extenso não há dúvida.
    const quando = /^\d{4}-\d{2}-\d{2}$/.test(form.data) && form.data >= '1900'
        ? [diaDaChave(form.data).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace('-feira', ''), form.horario].filter(Boolean).join(', ') : ''
    const quandoFoi = antes ? diaDaChave(antes.data).toLocaleDateString(locale, { day: 'numeric', month: 'long' }) : ''

    const deQuem = perguntas.find(p => p.chave === 'deQuem'), tempoCurto = deQuem ? undefined : perguntas.find(p => p.reservar)
    /** `tempo` = a resposta da pergunta do tempo curto: reservar mais, ou manter. `mesma` = se o WhatsApp é da mesma pessoa. */
    const salvar = async (mudarOJaFeito = jaFeito === 'pode mudar', tempo: { reservar?: number; manter?: string } = {}, mesma = mesmaPessoa) => {
        const duracao = tempo.reservar ?? form.duracao
        const aceitas = [...perguntas.filter(p => !p.reservar && p.chave !== 'deQuem').map(p => p.chave), ...mantidas, ...(tempo.manter ? [tempo.manter] : [])]
        const faltam = [
            !profissionalId && !novoProf.trim() && t('profissional'),
            !ag && !form.nomePaciente.trim() && t('nome da paciente'),
            !ag && !form.telefone && 'WhatsApp',
            !form.procedimento.trim() && t('procedimento'),
            !form.data && t('data'),
            !form.horario && t('horário'),
        ].filter(Boolean)
        if (faltam.length) { setErro(t('Falta preencher: {campos}.', { campos: faltam.join(', ') })); return }
        if (!(duracao >= 1)) { setErro('Confira a duração'); return }
        // Na mudança vai só o que mudou, com o que estava na tela: se outra pessoa mexeu antes, o servidor avisa.
        const mudancas = antes && {
            ...(profissionalId !== antes.profissionalId ? { profissionalId } : {}),
            ...(form.procedimento !== antes.procedimento ? { procedimento: form.procedimento } : {}),
            ...(form.data !== antes.data ? { data: form.data } : {}),
            ...(form.horario !== antes.horario ? { horario: form.horario } : {}),
            ...(duracao !== antes.duracao || (trocouHorario && emAberto) ? { duracao } : {}),
            ...(form.observacao !== (antes.observacao || '') ? { observacao: form.observacao || null } : {}),
        }
        if (mudancas && !Object.keys(mudancas).length) { onClose(); return }
        if (ag?.status === 'realizado' && trocouHorario && !mudarOJaFeito) { setErro(''); setJaFeito('perguntando'); return }
        setSalvando(true)
        setErro('')
        setSugestoes([])
        try {
            let quemAtende = profissionalId
            if (!quemAtende) {
                const r = await cadastrarOuAchar<Profissional>(novoProf, cadastroEmDuvida.current)
                cadastroEmDuvida.current = r.emDuvida
                // Se o horário não entrar, ela já fica escolhida na lista e não é cadastrada de novo.
                if (r.lista?.length || r.pessoa) onEquipe(r.lista ?? [r.pessoa!])
                if (!r.pessoa) {
                    const outras = r.lista?.length ? t('Escolha na lista quem vai atender.') : ''
                    setErro([t('Não consegui cadastrar {nome}. Nada foi marcado.', { nome: novoProf.trim() }), r.motivo, outras || (!r.motivo && t('Tente de novo.'))].filter(Boolean).join(' '))
                    setSalvando(false)
                    return
                }
                const { id } = r.pessoa
                quemAtende = id
                setForm(f => ({ ...f, profissionalId: id }))
            }
            const res = await fetch('/api/calendario', {
                method: ag ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...(ag ? { id: ag.id, visto: { ...antes, duracao: ag.duracao }, ...mudancas } : { ...form, duracao, profissionalId: quemAtende, ...(mesma === null ? {} : { mesmaPessoa: mesma }) }), procedimentoId: doCadastro(form.procedimento)?.id, confirmado: aceitas }),
            })
            const data = await res.json()
            if (res.ok) { onSalvo(avisoInteiro(t, data), form.data, ag ? undefined : data); return }
            // Sem motivo ou 'mudou' numa mudança: o que está neste formulário já não é o que está gravado.
            if (ag && res.status === 409 && (!data.motivo || data.motivo === 'mudou')) { onSalvo(data.error); return }
            setErro(data.perguntas ? textoDasPerguntas(t, data.perguntas) : data.error || (ag ? 'Não consegui mudar o agendamento. Tente de novo.' : 'Erro ao criar'))
            setPerguntas(data.perguntas || [])
            setSugestoes(data.sugestoes || [])
        } catch {
            setErro('Erro de conexão')
        }
        setSalvando(false)
    }

    const perguntando = jaFeito === 'perguntando' && !!antes
    const inputStyle = { ...cardStyle, color: 'var(--text-primary)' }
    const botaoVazio = { border: '1px solid var(--border-default)', color: 'var(--text-primary)' }

    return (
        <div data-marcando-horario className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
            <div className="w-full max-w-md rounded-2xl p-6 mx-4 max-h-[90dvh] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="ag-titulo" style={{ backgroundColor: 'var(--bg-card)' }}>
                <div className="flex items-center justify-between mb-4">
                    <h2 id="ag-titulo" className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>{ag ? t('Editar agendamento') : t('Novo Agendamento')}</h2>
                    <button onClick={fechar} aria-label={t('Fechar')} className="w-10 h-10 -mr-2 grid place-items-center rounded-lg hover:opacity-70"><X size={18} style={{ color: 'var(--text-muted)' }} /></button>
                </div>

                <div className="space-y-3">
                    {copia && <p className="text-[12px] rounded-xl px-3 py-2" style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 12%, transparent)', color: 'var(--text-primary)' }}>{t('É um agendamento novo. O que já foi feito continua na agenda.')}</p>}

                    {/* Profissional */}
                    <div>
                        <label htmlFor="ag-prof" className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }}>{t('Profissional')} *</label>
                        {semProfissional && buscaProfs === 'buscando' ? (
                            <p role="status" className="text-[13px] py-2" style={{ color: 'var(--text-muted)' }}>{t('Carregando...')}</p>
                        ) : semProfissional && buscaProfs === 'falhou' ? (
                            <div role="alert" className="text-[13px]" style={{ color: 'var(--text-primary)' }}>
                                <p>{t('Não consegui carregar as profissionais.')}</p>
                                <button type="button" onClick={onBuscarProfs} className="mt-2 min-h-[44px] px-4 rounded-xl text-[13px] font-semibold cursor-pointer" style={botaoVazio}>{t('Tentar de novo')}</button>
                            </div>
                        ) : semProfissional && !podeCadastrar ? (
                            <p role="alert" className="text-[13px]" style={{ color: 'var(--text-primary)' }}>{t('Ainda não há ninguém cadastrado para atender. Peça para quem cuida do seu painel cadastrar.')}</p>
                        ) : semProfissional ? <>
                            <p id="ag-prof-dica" className="text-[13px] mb-1.5" style={{ color: 'var(--text-primary)' }}>{t('Ainda não há ninguém cadastrado para atender. Escreva o nome de quem vai atender: pode ser o seu.')}</p>
                            <input id="ag-prof" type="text" value={novoProf} onChange={e => { setNovoProf(e.target.value); setErro('') }} aria-describedby="ag-prof-dica" autoComplete="off"
                                className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} placeholder={t('Ex: Maria Silva')} />
                            <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('O nome fica guardado na Equipe quando você criar o agendamento.')}</p>
                        </> : <select id="ag-prof" value={profissionalId} onChange={e => mudarLugar({ profissionalId: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle}>
                            {ag && !profissionais.some(p => p.id === ag.profissionalId) && <option value={ag.profissionalId}>{ag.profissional?.nome}</option>}
                            {profissionais.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
                        </select>}
                    </div>

                    {ag ? (
                        <div>
                            <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{ag.nomePaciente}{ag.telefone ? ` · ${ag.telefone}` : ''}</p>
                            <Link data-corrigir-nome href={ag.contatoId ? `/clientes?contatoId=${ag.contatoId}&corrigir=1` : `/clientes?pessoa=${ag.id}`} className="inline-flex items-center min-h-[40px] text-[13px] font-semibold underline" style={{ color: 'var(--destaque-texto)' }}>
                                {t(ag.contatoId ? 'Corrigir nome e WhatsApp' : 'Ver ou anotar alergia e observação dela')}
                            </Link>
                        </div>
                    ) : <>
                    {/* Nome */}
                    <div className="relative">
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-nome">{t('Nome da paciente')} *</label>
                        <input id="ag-nome" type="text" value={form.nomePaciente} onChange={e => mudarNome(e.target.value)} autoComplete="off"
                            className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} placeholder={t('Ex: Maria Silva')} />
                        {/* Por cima do WhatsApp, e não entre os dois: chega enquanto ela escreve, e empurrava o campo que ela ia tocar. */}
                        {achadas.length > 0 && (
                            <ListaQueCabe data-ja-clientes className="left-0 right-0 rounded-xl shadow-lg" style={{ border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-card-solid, var(--bg-secondary))' }}>
                                <div className="flex items-center justify-between pl-3">
                                    <p role="status" className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{t('Já é sua cliente? Toque no nome dela.')}</p>
                                    <button type="button" aria-label={t('Fechar a lista')} onClick={() => setProcurar('')} className="w-11 h-11 grid place-items-center cursor-pointer"><X size={15} /></button>
                                </div>
                                <div>
                                    {achadas.slice(0, 20).map(p => (
                                        <button key={p.id ?? `${p.telefone} ${p.nome}`} type="button" onClick={() => escolher(p)}
                                            className="w-full text-left px-3 py-2 min-h-[44px] cursor-pointer hover:opacity-70" style={{ borderTop: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
                                            <span className="block text-[13px] font-semibold">{p.nome || t('Sem nome')}</span>
                                            <span className="block text-[12px]" style={{ color: 'var(--text-secondary)' }}>{telefoneDe(p) || p.telefone}{p.id ? '' : ` · ${t('já teve horário')}`}</span>
                                        </button>
                                    ))}
                                </div>
                            </ListaQueCabe>
                        )}
                        {fim === 'falhou' && <p role="alert" className="text-[12px] mt-1" style={{ color: 'var(--text-primary)' }}>{t('Não consegui procurar se ela já é cliente. Preencha o telefone.')}</p>}
                    </div>

                    {/* Telefone */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-whatsapp">WhatsApp *</label>
                        <CampoWhatsapp id="ag-whatsapp" value={form.telefone} onChange={telefone => { mudar({ telefone }); setEscolhida(null) }} ddiInicial={ddi}
                            inputClassName="w-full min-w-0 px-3 py-2 rounded-xl text-[13px]" style={inputStyle} placeholder={t('Ex: 41 99520-7443')} />
                        {escolhida && <p data-escolhida role="status" className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>{escolhida.ficha && eDeOutra(form.nomePaciente, escolhida.ficha)
                            ? t('Este número está na ficha de {nome}.', { nome: escolhida.ficha.nome || '' })
                            : t('Dados de {nome}, que já é sua cliente. Para marcar para outra pessoa, troque o nome.', { nome: escolhida.nome || '' })}</p>}
                    </div>
                    </>}

                    {/* Procedimento — select dinâmico com procedimentos do profissional */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-proc">{t('Procedimento')} *</label>
                        {(() => {
                            const naLista = doCadastro(form.procedimento)
                            return <>
                                {procs.length > 0 && <select id="ag-proc" value={escreve ? OUTRO : naLista?.nome ?? form.procedimento} onChange={e => {
                                    setEscreve(e.target.value === OUTRO)
                                    mudarProcedimento(e.target.value === OUTRO ? '' : e.target.value)
                                }}
                                    className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle}>
                                    <option value="">{t('Selecione...')}</option>
                                    {form.procedimento && !escreve && !naLista && <option value={form.procedimento}>{form.procedimento}</option>}
                                    {procs.map(pp => <option key={pp.id} value={pp.nome}>{pp.nome}{Number(pp.valor) > 0 ? ` — ${Number(pp.valor).toLocaleString(locale, { style: 'currency', currency: moeda, maximumFractionDigits: 0 })}` : ''}{pp.duracao ? ` · ${duracaoCurta(pp.duracao)}` : ''}</option>)}
                                    <option value={OUTRO}>{t('Outro (escrever)')}</option>
                                </select>}
                                {(escreve || !procs.length) && <input id={procs.length ? 'ag-proc-outro' : 'ag-proc'} aria-label={t('Procedimento')} type="text" value={form.procedimento} onChange={e => mudarProcedimento(e.target.value)}
                                    className={`w-full px-3 py-2 rounded-xl text-[13px] ${procs.length ? 'mt-2' : ''}`} style={inputStyle} placeholder={t('Ex: Botox')} />}
                            </>
                        })()}
                    </div>

                    {/* Data + Horário */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-data">{t('Data')} *</label>
                            <input id="ag-data" type="date" value={form.data} onChange={e => mudarLugar({ data: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} />
                        </div>
                        <div>
                            <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-hora">{t('Horário')} *</label>
                            <input id="ag-hora" type="time" value={form.horario} onChange={e => mudarLugar({ horario: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl text-[13px]" style={inputStyle} />
                        </div>
                    </div>

                    {!ag && <p role="status" data-hora-livre className="text-[14px] min-h-[21px] !mt-1.5" style={{ color: 'var(--text-secondary)' }}>{semHorario && t(semHorario)}</p>}
                    {quando && <p data-por-extenso className="text-[13px] font-semibold !mt-1.5" style={{ color: 'var(--text-primary)' }}>{quando}</p>}

                    {/* Duração */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-duracao">{t('Duração (min)')}</label>
                        <input id="ag-duracao" type="number" value={form.duracao} onChange={e => { setMexeuNaDuracao(true); mudar({ duracao: Number(e.target.value) }) }}
                            className="w-24 px-3 py-2 rounded-xl text-[13px]" style={inputStyle} min={5} max={480} />
                    </div>

                    {/* Observação */}
                    <div>
                        <label className="text-[11px] font-semibold uppercase tracking-wider mb-1 block" style={{ color: 'var(--text-muted)' }} htmlFor="ag-obs">{t('Observação')}</label>
                        <textarea id="ag-obs" value={form.observacao} onChange={e => mudar({ observacao: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl text-[13px] min-h-[60px]" style={inputStyle} placeholder={t('Notas internas...')} />
                    </div>

                    {trocouHorario && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('A paciente não recebe mensagem desta mudança. Conte a ela o novo horário.')}</p>}
                    {/* A linha do erro já tem o lugar dela: aparecer não empurra o botão. */}
                    <p role="alert" className="text-[13px] min-h-[40px] text-red-400">{erro && !perguntas.length && t(erro)}</p>
                    <button onClick={() => salvar()} disabled={salvando}
                        className="w-full py-2.5 rounded-xl text-[13px] font-semibold transition-all hover:opacity-80 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>
                        {salvando ? t(ag ? 'Salvando...' : 'Criando...') : `✓ ${ag ? t('Salvar mudanças') : t('Criar Agendamento')}`}
                    </button>
                </div>
            </div>
            {/* A pergunta vem por cima: o formulário fica parado atrás. */}
            {(perguntando || deQuem || tempoCurto || (perguntas.length > 0 && !salvando)) && (
                <div className="absolute inset-0 z-10 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
                    <div data-pergunta className="w-full max-w-md rounded-2xl p-5 max-h-[90dvh] overflow-y-auto" style={{ backgroundColor: 'var(--bg-card-solid, var(--bg-secondary))', border: '1px solid #F59E0B88' }}>
                    {perguntando ? (
                        <div role="alertdialog" aria-labelledby="ag-feito" className="space-y-2">
                            <p id="ag-feito" className="text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>{t('Este atendimento já foi feito em {data}, às {hora}. Se você mudar, ele some de lá. Se {nome} vai voltar, marque um novo.', { data: quandoFoi, hora: antes!.horario, nome: ag!.nomePaciente })}</p>
                            <button type="button" autoFocus onClick={() => onCopiar({ ...form, ...maisTempo(), profissionalId, telefone: ag!.telefone ? `+${numeroParaWhatsapp(ag!.telefone)}` : '', contatoId: ag!.contatoId })}
                                className="w-full min-h-[44px] px-3 rounded-xl text-[13px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>{t('Marcar um novo, com os mesmos dados')}</button>
                            <button type="button" onClick={() => { setJaFeito('pode mudar'); salvar(true) }}
                                className="w-full min-h-[44px] px-3 rounded-xl text-[13px] font-semibold cursor-pointer" style={botaoVazio}>{t('Mudar o que já foi feito')}</button>
                            <button type="button" onClick={() => setJaFeito('')}
                                className="w-full min-h-[44px] px-3 text-[13px] cursor-pointer" style={{ color: 'var(--text-primary)' }}>{t('Voltar')}</button>
                        </div>
                    ) : deQuem ? (
                        <div role="alertdialog" aria-labelledby="ag-dequem" data-de-quem className="space-y-2">
                            <p id="ag-dequem" className="text-[14px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>{textoDasPerguntas(t, [deQuem])}</p>
                            {([true, false] as const).map(sim => <button key={String(sim)} type="button" data-mesma={sim ? 'sim' : 'nao'} onClick={() => { setMesmaPessoa(sim); setPerguntas([]); salvar(undefined, {}, sim) }}
                                className="w-full min-h-[48px] px-3 rounded-xl text-[13px] font-semibold cursor-pointer" style={sim ? { backgroundColor: 'var(--destaque-fundo)', color: '#FFF' } : botaoVazio}>{t(sim ? 'Sim, é a mesma pessoa' : 'Não, é outra pessoa')}</button>)}
                            <button type="button" onClick={() => setPerguntas([])} className="w-full min-h-[44px] px-3 text-[13px] cursor-pointer" style={{ color: 'var(--text-primary)' }}>{t('Voltar')}</button>
                        </div>
                    ) : tempoCurto ? (
                        <div role="alertdialog" aria-labelledby="ag-tempo" data-pergunta-tempo className="space-y-2">
                            <p id="ag-tempo" className="text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>{textoDasPerguntas(t, [tempoCurto])}</p>
                            <button type="button" autoFocus onClick={() => { const { reservar } = tempoCurto; setForm(f => ({ ...f, duracao: reservar! })); setPerguntas([]); salvar(undefined, { reservar }) }}
                                className="w-full min-h-[44px] px-3 rounded-xl text-[13px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>{t('Reservar {leva}', tempoCurto.valores)}</button>
                            <button type="button" onClick={() => { const { chave } = tempoCurto; setMantidas(m => [...m, chave]); setPerguntas([]); salvar(undefined, { manter: chave }) }}
                                className="w-full min-h-[44px] px-3 rounded-xl text-[13px] font-semibold cursor-pointer" style={botaoVazio}>{t('Manter {fica}', tempoCurto.valores)}</button>
                        </div>
                    ) : (
                        <div role="alertdialog" aria-labelledby="ag-pergunta" className="space-y-2">
                            <p id="ag-pergunta" role="alert" className="text-[13px] leading-relaxed whitespace-pre-line" style={{ color: 'var(--text-primary)' }}>{erro}</p>
                            {sugestoes.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="w-full text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Livres mais perto:')}</span>
                                    {sugestoes.flatMap(d => d.horarios.map(h => (
                                        <button key={d.data + h} type="button" onClick={() => mudarLugar({ data: d.data, horario: h })}
                                            data-livre className="px-3 min-h-[44px] rounded-xl text-[13px] font-semibold cursor-pointer" style={{ border: '1px solid var(--destaque-fundo)', color: 'var(--text-primary)' }}>
                                            {diaDaChave(d.data).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')}, {h}
                                        </button>
                                    )))}
                                </div>
                            )}
                            <button type="button" data-outro-horario onClick={() => { setPerguntas([]); setErro(''); const campo = document.getElementById('ag-hora') as HTMLInputElement | null; campo?.scrollIntoView({ block: 'center' }); campo?.focus() }}
                                className="w-full min-h-[48px] rounded-xl text-[14px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>{t('Escolher outro horário')}</button>
                            <button type="button" data-assim-mesmo onClick={() => salvar()} className="w-full min-h-[44px] text-[13px] underline cursor-pointer" style={{ color: 'var(--text-secondary)' }}>{t('Gravar assim mesmo')}</button>
                        </div>
                    )}
                    </div>
                </div>
            )}
        </div>
    )
}
