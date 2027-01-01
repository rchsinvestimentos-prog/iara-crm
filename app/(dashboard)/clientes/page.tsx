'use client'

import { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import SomentePro from '@/components/SomentePro'
import { AnamneseTrancada, CadastroDaCliente, useBasico } from '@/components/Basico'
import { useT } from '@/components/IdiomaProvider'
import Faixa from '@/components/Faixa'
import { alergiasDa } from '@/lib/alergia'
import { frasesDaConta, type Conta } from '@/lib/agenda/conta'
import AnotacaoDela, { FaixaDeAlergia } from '@/components/AnotacaoDela'
import { ficouNaFicha } from '@/components/PendenciasDaAgenda'
import { confirmar } from '@/lib/dentro'
import { HorariosDaCliente, PessoaDaAgenda, telefoneLegivel, type HorarioDela } from '@/components/HorariosDaCliente'
import { 
    Users, Search, Filter, ClipboardList, Stethoscope, 
    MessageSquare, Clock, ShieldCheck, User, Calendar, Plus, 
    Trash2, Edit, Save, X, ArrowRight, Loader2, Play, Pause,
    Activity, FileText, Send, CheckCircle2, ChevronRight, MessageCircle, AlertCircle, Image as ImageIcon,
    ToggleLeft, ToggleRight, Sliders, Upload, Layers, History, FileCheck, Heart, Download
} from 'lucide-react'
import ImageAnnotator from '@/components/ImageAnnotator'
import CertificadoAssinatura from '@/components/CertificadoAssinatura'
import MidiaNaConversa, { type MidiaNaConversaProps } from '@/components/MidiaNaConversa'
import QuadroTriagem from '@/components/triagem/QuadroTriagem'
import { BotaoTraduzir, EscolhaDeIdioma } from '@/components/IdiomaDaPaciente'
import { linguaEscolhida, type Lingua } from '@/lib/lingua'
import { fusoValido } from '@/lib/agenda/calculo'
import type { DaAgenda } from '@/lib/contatos'
import type { PerguntaDaAgenda } from '@/lib/agenda/gravar-perguntando'
import { ddiDaClinica, simboloMoeda } from '@/lib/paises-endereco'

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
    ultimoContato: string | null
    createdAt?: string
    retornoData: string | null
    retornoMensagem: string | null
    retornoEnviado: boolean | null
    iaPausada: boolean
    resumoClinico: string | null
    emTriagem?: boolean
    idioma?: string | null
}

interface TimelineEvent {
    /** Anotado na ficha depois de feito: a hora gravada não quer dizer nada. */
    semHora?: boolean
    id: string
    tipo: 'procedimento' | 'documento'
    titulo: string
    data: string
    hora?: string
    valor: number | null
    conta?: Conta
    semLer?: boolean
    status: string
    detalhes: string
    icone: string
    documento?: any
}

type Aba = 'horarios' | 'prontuario' | 'galeria' | 'documentos' | 'chat' | 'financeiro'

interface ModeloAnamnese {
    id: string
    titulo: string
}

interface ChatMessage {
    id: number
    role: 'user' | 'assistant' | 'nota'
    content: string
    pushName: string | null
    audioUrl?: string | null
    midia?: MidiaNaConversaProps | null
    data: string
}

// As colunas do CRM. A clínica pode ter as dela: a tela troca por essas quando carrega.
const ETAPAS = [
    { slug: 'novo', nome: 'Novo' }, { slug: 'em_conversa', nome: 'Em conversa' }, { slug: 'interessada', nome: 'Interessada' },
    { slug: 'agendada', nome: 'Agendada' }, { slug: 'atendida', nome: 'Atendida' }, { slug: 'retorno', nome: 'Retorno' },
]

export default function ClientesPage() {
    // Só Agenda e Clientes (lib/basico.ts): sem IA, conversa nem anamnese; em troca, o cadastro é feito aqui.
    const basico = useBasico()
    const { t } = useT()
    const [cadastro, setCadastro] = useState<'nova' | 'esta' | null>(null)
    const [contatos, setContatos] = useState<Contato[]>([])
    // Quem tem horário e não tem ficha própria: a filha marcada com o WhatsApp da mãe.
    const [daAgenda, setDaAgenda] = useState<DaAgenda[]>([])
    const [listaCortada, setListaCortada] = useState(false)
    const [pessoa, setPessoa] = useState<DaAgenda | null>(null)
    // "É a mesma pessoa", dito na ficha de quem só está na agenda. `ruim` = não deu.
    const [junto, setJunto] = useState<{ texto: string; ruim?: boolean; id?: number; nome?: string; outro?: string } | null>(null), [juntando, setJuntando] = useState(false)
    const [horarios, setHorarios] = useState<HorarioDela[]>([])
    // O que foi anotado para ela na agenda, antes de estar nesta ficha. null = não deu para ler.
    const [naAgenda, setNaAgenda] = useState<{ agendamentoId: string; nome: string; notas: string }[] | null>([])
    const [recado, setRecado] = useState('')
    const [erroLista, setErroLista] = useState(false)
    // Enquanto a moeda não chega (ou se não chegar), o valor sai sem símbolo: nunca R$ de chute.
    const [casa, setCasa] = useState({ moeda: '', fuso: 'America/Sao_Paulo', ddi: '55' })
    useEffect(() => {
        fetch('/api/clinica').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
            .then(c => setCasa({ moeda: c.moeda || 'BRL', fuso: fusoValido(c.timezone), ddi: ddiDaClinica(c) }))
            .catch(err => console.error('[Clientes] moeda e fuso da clínica:', err))
    }, [])
    const moeda = casa.moeda ? simboloMoeda(casa.moeda) : ''
    const dinheiro = (v: number) => v.toLocaleString('pt-BR', casa.moeda ? { style: 'currency', currency: casa.moeda } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const [modelos, setModelos] = useState<ModeloAnamnese[]>([])
    const [busca, setBusca] = useState('')
    const [etapaFiltro, setEtapaFiltro] = useState('')
    const [loading, setLoading] = useState(true)

    // CRM details drawer/modal
    const [activeContato, setActiveContato] = useState<Contato | null>(null)
    const [timeline, setTimeline] = useState<TimelineEvent[]>([])
    const [fichas, setFichas] = useState<any[]>([])
    const [midias, setMidias] = useState<any[]>([])
    // Fotos da leva que espera a doutora no quadro de triagem (todas, não só a última)
    const [midiasTriagem, setMidiasTriagem] = useState<any[]>([])
    const [midiasTriagemIncompleta, setMidiasTriagemIncompleta] = useState(false)
    // Muda a cada ação da doutora: a atualização automática que começou antes
    // de uma ação descarta a resposta (senão reabria o quadro recém-fechado)
    const versaoTriagemRef = useRef(0)
    // Fotos que a doutora tem na tela: a decisão vale só para elas. Foto que
    // chegou depois continua na lista (e nos lembretes de 15 min).
    const idsNaTela = () => midiasTriagem.map(m => m.id)
    const avisarRestantes = (n?: number | null) => {
        if (n && n > 0) alert(n === 1
            ? 'Ainda falta 1 foto para você avaliar. Ela continua no quadro e eu continuo te lembrando a cada 15 minutos.'
            : `Ainda faltam ${n} fotos para você avaliar. Elas continuam no quadro e eu continuo te lembrando a cada 15 minutos.`)
    }
    const [detailLoading, setDetailLoading] = useState(false)
    const [activeTab, setActiveTab] = useState<Aba>('horarios')

    // Modals
    const [showImageAnnotator, setShowImageAnnotator] = useState(false)
    const [selectedFicha, setSelectedFicha] = useState<any>(null)

    // Mapeamento Estético (Face/Body Map)
    const [selectedMarcacao, setSelectedMarcacao] = useState<any>(null)
    const [isNewMarcacao, setIsNewMarcacao] = useState(false)
    const [newMarcacaoPontos, setNewMarcacaoPontos] = useState<any[]>([])
    const [newMarcacaoModelo, setNewMarcacaoModelo] = useState<'face' | 'corpo_frente' | 'corpo_verso'>('face')
    const [newMarcacaoTitulo, setNewMarcacaoTitulo] = useState('')
    const [activePin, setActivePin] = useState<number | null>(null)
    
    // Pin editor temp fields
    const [pinTipo, setPinTipo] = useState<'toxina' | 'preenchedor' | 'fio' | 'outro'>('toxina')
    const [pinQuantidade, setPinQuantidade] = useState('4 U')
    const [pinNotas, setPinNotas] = useState('')

    // Saved markings list loaded from contact details
    const [marcacoes, setMarcacoes] = useState<any[]>([])
    const [savingMarcacao, setSavingMarcacao] = useState(false)

    // Galeria & Comparador
    const [antesFoto, setAntesFoto] = useState<string>('')
    const [depoisFoto, setDepoisFoto] = useState<string>('')
    const [showComparador, setShowComparador] = useState(false)

    // Documentos & Termos manual upload
    const [comprovanteTitulo, setComprovanteTitulo] = useState('')
    const [uploadingComprovante, setUploadingComprovante] = useState(false)

    // Financeiro & Controle de Pacotes
    const [pacotes, setPacotes] = useState<any[]>([])
    const [novoPacoteNome, setNovoPacoteNome] = useState('')
    const [novoPacoteSessoes, setNovoPacoteSessoes] = useState(5)
    const [novoPacoteValor, setNovoPacoteValor] = useState('')
    const [showAddPacote, setShowAddPacote] = useState(false)
    const [savingPacote, setSavingPacote] = useState(false)

    // Add manual procedure form
    const [showAddProc, setShowAddProc] = useState(false)
    const [procNome, setProcNome] = useState('')
    const [procValor, setProcValor] = useState('')
    const [procData, setProcData] = useState(new Date().toISOString().split('T')[0])
    const [procObs, setProcObs] = useState('')
    const [addingProc, setAddingProc] = useState(false)

    // Chat box state
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
    const [chatInput, setChatInput] = useState('')
    const [chatLoading, setChatLoading] = useState(false)
    const [sendingMsg, setSendingMsg] = useState(false)
    const messagesEndRef = useRef<HTMLDivElement>(null)
    // Caixa do chat: rola só ela. O scrollIntoView antigo rolava a tela inteira
    // e, com a atualização a cada 15 s, puxava a doutora para baixo no meio da digitação.
    const chatBoxRef = useRef<HTMLDivElement>(null)
    const qtdMensagensRef = useRef(0)
    const fileInputDirectRef = useRef<HTMLInputElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)

    // Schedule message state
    const [showScheduler, setShowScheduler] = useState(false)
    const [schedDate, setSchedDate] = useState('')
    const [schedMsg, setSchedMsg] = useState('')
    const [scheduling, setScheduling] = useState(false)
    const [erroSched, setErroSched] = useState('')

    // AI Memory edit state
    const [editingNotes, setEditingNotes] = useState(false)
    const [tempNotes, setTempNotes] = useState('')
    const [savingNotes, setSavingNotes] = useState(false)

    // Triage state
    const [triageInput, setTriageInput] = useState('')
    const [triageLoading, setTriageLoading] = useState(false)
    // Rascunho do agendamento que a doutora confere antes de liberar a IARA.
    const [aprovacao, setAprovacao] = useState<{
        procedimento: string; data: string; hora: string; duracao: string
    } | null>(null)
    const [buscandoSugestao, setBuscandoSugestao] = useState(false)

    // Load list
    const loadContatos = async () => {
        setLoading(true)
        try {
            let url = `/api/contatos`
            const params = etapaFiltro ? [] : ['agenda=1'] // quem está só na agenda não tem etapa
            if (busca) params.push(`busca=${encodeURIComponent(busca)}`)
            if (etapaFiltro) params.push(`etapa=${encodeURIComponent(etapaFiltro)}`)
            if (params.length > 0) url += `?${params.join('&')}`

            const res = await fetch(url)
            const data = await res.json()
            if (!res.ok || !data.contatos) throw new Error(data.error || `HTTP ${res.status}`)
            setContatos(data.contatos)
            setDaAgenda(data.daAgenda || [])
            setListaCortada(!!data.cortou)
            setErroLista(false)
        } catch (err) {
            console.error('Erro ao carregar contatos:', err)
            setErroLista(true)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => { loadContatos() }, [etapaFiltro])

    const [etapas, setEtapas] = useState(ETAPAS)
    useEffect(() => {
        if (basico !== false) return
        fetch('/api/crm-colunas').then(r => r.json()).then(d => { if (d.colunas?.length) setEtapas(d.colunas) })
            .catch(err => console.error('Erro ao carregar as etapas:', err))
    }, [basico])

    // Load templates of anamnese
    useEffect(() => {
        if (basico !== false) return
        fetch('/api/anamnese')
            .then(r => r.json())
            .then(data => {
                if (data.modelos) setModelos(data.modelos)
            })
            .catch(() => { })
    }, [basico])

    // Delay busca search
    useEffect(() => {
        const timer = setTimeout(() => {
            loadContatos()
        }, 300)
        return () => clearTimeout(timer)
    }, [busca])

    // Load single contact timeline & history details
    /** true = a ficha abriu, com os dados dela. */
    const loadContatoDetails = async (c: Contato, initialTab?: Aba): Promise<boolean> => {
        setActiveContato(c)
        setDetailLoading(true)
        setActiveTab(initialTab || 'horarios')
        setRecado('')
        setShowAddProc(false)
        setShowScheduler(false)
        try {
            const res = await fetch(`/api/contatos/${c.id}/detalhes`)
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
            if (data.timeline) setTimeline(data.timeline)
            setHorarios(data.agendamentos || [])
            setNaAgenda(data.daAgenda ?? null)
            setFichas(data.fichas || [])
            if (data.midias) setMidias(data.midias)
            setMidiasTriagem(Array.isArray(data.midiasTriagem) ? data.midiasTriagem : [])
            setMidiasTriagemIncompleta(!!data.midiasTriagemIncompleta)
            if (data.marcacoes) setMarcacoes(data.marcacoes)
            else setMarcacoes([])
            
            if (data.contato) {
                const fetchedContato = {
                    ...data.contato,
                    emTriagem: data.emTriagem
                }
                setActiveContato(fetchedContato)
                setPacotes(Array.isArray(fetchedContato.pacotes) ? fetchedContato.pacotes : [])
            } else {
                setPacotes([])
            }

            // Reset Sub-states
            setSelectedMarcacao(null)
            setIsNewMarcacao(false)
            setNewMarcacaoPontos([])
            setActivePin(null)
            setAntesFoto('')
            setDepoisFoto('')
            setShowComparador(false)
            setComprovanteTitulo('')
            setShowAddPacote(false)
            return !!data.contato
        } catch (err) {
            console.error('Erro ao carregar detalhes do paciente:', err)
            // Fecha a ficha: aberta, ela mostrava o histórico e as fotos da cliente anterior embaixo do nome desta, e salvar
            // um pacote por cima apagaria os que ela já tem.
            setActiveContato(atual => (atual?.id === c.id ? null : atual))
            alert('Não consegui abrir a ficha desta cliente agora. Toque nela de novo.')
            return false
        } finally {
            setDetailLoading(false)
        }
    }

    const naPendencia = async (corpo: object) => {
        const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }), d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || '')
        return d
    }
    const juntarPessoa = async (p: DaAgenda) => {
        const dona = p.ficha
        if (!dona || !p.horarios[0] || !(await confirmar(t('{nome} e {outro} são a mesma pessoa? Os horários de {nome} passam para a ficha de {outro}.', { nome: p.nome, outro: dona.nome || '' }), { sim: 'Sim, são a mesma pessoa', nao: 'Voltar' }))) return
        setJuntando(true)
        try {
            const d = await naPendencia({ agendamentoId: p.horarios[0].id, mesmaPessoa: true })
            setJunto({ texto: t('Pronto: os horários de {nome} estão na ficha de {outro}.', { nome: p.nome, outro: dona.nome || '' }), id: d.id, nome: p.nome, outro: dona.nome || '' })
            setPessoa(null); loadContatos()
            loadContatoDetails(contatos.find(c => c.id === dona.id) ?? { ...dona, tags: [] } as unknown as Contato)
        } catch (err) { console.error('[Clientes] juntar:', err); setJunto({ texto: (err as Error).message || 'Não consegui juntar agora. Tente de novo.', ruim: true }) }
        setJuntando(false)
    }
    const separarPessoa = async (id: number, nomes: { nome: string; outro: string }) => {
        setJuntando(true)
        try { const d = await naPendencia({ id, desfazer: true }); setActiveContato(null); setJunto({ texto: [t('Desfeito: voltaram a ser duas pessoas.'), ...ficouNaFicha(t, d, nomes)].join(' ') }); loadContatos() }
        catch (err) { console.error('[Clientes] separar:', err); setJunto({ texto: (err as Error).message || 'Não consegui desfazer agora. Tente de novo.', ruim: true, id, ...nomes }) }
        setJuntando(false)
    }

    const handleSvgClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!isNewMarcacao || !containerRef.current) return
        const rect = containerRef.current.getBoundingClientRect()
        const x = ((e.clientX - rect.left) / rect.width) * 100
        const y = ((e.clientY - rect.top) / rect.height) * 100
        
        const novoPonto = {
            x: Number(x.toFixed(2)),
            y: Number(y.toFixed(2)),
            tipo: pinTipo,
            quantidade: pinQuantidade,
            notas: ''
        }
        
        setNewMarcacaoPontos(prev => {
            const next = [...prev, novoPonto]
            setActivePin(next.length - 1)
            return next
        })
    }

    const handleSaveMarcacao = async () => {
        if (!activeContato) return
        if (newMarcacaoPontos.length === 0) return alert('Por favor, marque pelo menos um ponto de aplicação.')
        
        setSavingMarcacao(true)
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/marcacoes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    titulo: newMarcacaoTitulo || `Marcação - ${new Date().toLocaleDateString('pt-BR')}`,
                    pontos: newMarcacaoPontos,
                    modelo: newMarcacaoModelo
                })
            })
            if (res.ok) {
                alert(t('Marcação salva.'))
                await loadContatoDetails(activeContato, 'prontuario')
            } else {
                const err = await res.json()
                alert(err.error || t('Não consegui salvar a marcação. Tente de novo.'))
            }
        } catch {
            alert(t('Não salvei: sem conexão. Confira a internet e tente de novo.'))
        } finally {
            setSavingMarcacao(false)
        }
    }

    const handleSavePacotes = async (updatedPacotes: any[]) => {
        if (!activeContato) return
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pacotes: updatedPacotes })
            })
            if (res.ok) {
                setPacotes(updatedPacotes)
                setActiveContato(prev => prev ? { ...prev, pacotes: updatedPacotes } : null)
                setContatos(prev => prev.map(c => c.id === activeContato.id ? { ...c, pacotes: updatedPacotes } : c))
            } else {
                alert('Erro ao atualizar pacotes no banco de dados.')
            }
        } catch {
            alert('Erro de conexão ao salvar pacotes.')
        }
    }

    const handleAddPacote = async () => {
        if (!novoPacoteNome.trim()) return alert('Digite o nome do pacote.')
        if (novoPacoteSessoes <= 0) return alert('O número de sessões deve ser maior que zero.')
        
        setSavingPacote(true)
        const novo = {
            id: Date.now().toString(),
            nome: novoPacoteNome,
            totalSessoes: Number(novoPacoteSessoes),
            sessoesConcluidas: 0,
            valor: Number(novoPacoteValor) || 0,
            dataCompra: new Date().toISOString(),
            status: 'ativo'
        }
        
        const updated = [...pacotes, novo]
        await handleSavePacotes(updated)
        
        setNovoPacoteNome('')
        setNovoPacoteSessoes(5)
        setNovoPacoteValor('')
        setShowAddPacote(false)
        setSavingPacote(false)
    }

    const handleDarBaixaSessao = async (pacoteId: string) => {
        const updated = pacotes.map(p => {
            if (p.id === pacoteId) {
                const sessoesConcluidas = p.sessoesConcluidas + 1
                const status = sessoesConcluidas >= p.totalSessoes ? 'concluido' : p.status
                return { ...p, sessoesConcluidas, status }
            }
            return p
        })
        await handleSavePacotes(updated)
    }

    const handleDirectPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file || !activeContato) return
        
        const reader = new FileReader()
        reader.onload = async (event) => {
            const base64 = event.target?.result as string
            try {
                const res = await fetch(`/api/contatos/${activeContato.id}/midia`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        url: base64,
                        tipo: 'imagem',
                        titulo: file.name.split('.')[0] || 'Foto do Paciente',
                        anotacoes: 'Foto enviada diretamente para a galeria evolutiva.'
                    })
                })
                if (res.ok) {
                    const data = await res.json()
                    setMidias(prev => [data.midia, ...prev])
                    alert('Foto adicionada com sucesso!')
                } else {
                    alert('Erro ao fazer upload da foto.')
                }
            } catch {
                alert('Erro de conexão ao enviar foto.')
            }
        }
        reader.readAsDataURL(file)
    }

    const handleUploadDocumento = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file || !activeContato) return
        
        setUploadingComprovante(true)
        const reader = new FileReader()
        reader.onload = async (event) => {
            const base64 = event.target?.result as string
            try {
                const res = await fetch(`/api/contatos/${activeContato.id}/midia`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        url: base64,
                        tipo: 'comprovante',
                        titulo: comprovanteTitulo || file.name.split('.')[0],
                        anotacoes: 'Documento/comprovante anexado manualmente pelo profissional.'
                    })
                })
                if (res.ok) {
                    const data = await res.json()
                    setMidias(prev => [data.midia, ...prev])
                    setComprovanteTitulo('')
                    alert('Documento anexado com sucesso!')
                } else {
                    alert('Erro ao anexar documento.')
                }
            } catch (err) {
                console.error(err)
                alert('Erro de conexão ao anexar.')
            } finally {
                setUploadingComprovante(false)
            }
        }
        reader.readAsDataURL(file)
    }

    // Auto-open contact from URL params (triage link)
    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        const contatoIdParam = params.get('contatoId')
        const triageParam = params.get('triage')
        if (contatoIdParam) {
            const cId = Number(contatoIdParam)
            loadContatoDetails({ id: cId } as Contato, triageParam === 'true' ? 'chat' : 'prontuario')
                .then(abriu => { if (abriu && params.get('corrigir') === '1') setCadastro('esta') }) // veio do lápis da Agenda
        }
        setPedida(params.get('pessoa') || '')
    }, [])

    // Veio do lápis da Agenda, num horário de quem só está na agenda: abre a janela dela.
    const [pedida, setPedida] = useState('')
    useEffect(() => {
        if (!pedida || loading || erroLista) return
        setPedida('')
        window.history.replaceState(window.history.state, '', window.location.pathname)
        const p = daAgenda.find(x => x.horarios.some(h => h.id === pedida))
        if (p) setPessoa(p)
        else setJunto({ texto: 'Não achei a cliente deste horário na lista. Procure pelo nome dela na busca.', ruim: true })
    }, [pedida, loading, erroLista, daAgenda])

    // Handler for triage actions
    const handleTriageAction = async (action: 'responder' | 'lembrar' | 'assumir' | 'nada', minutos?: number) => {
        if (!activeContato) return
        if (action === 'responder' && !triageInput.trim()) return alert('Digite a instrução para a IARA responder.')

        setTriageLoading(true)
        versaoTriagemRef.current++
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/triagem`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action,
                    mensagem: triageInput,
                    minutos,
                    midiaIds: idsNaTela(),
                })
            })
            if (res.ok) {
                const resultado = await res.clone().json().catch(() => ({}))
                if (action === 'responder') {
                    setTriageInput('')
                    alert('Resposta enviada com sucesso!')
                    avisarRestantes(resultado.restantes)
                    loadChatHistory(activeContato.telefone)
                    loadContatoDetails(activeContato, 'chat')
                } else if (action === 'lembrar') {
                    const partes = [
                        resultado.clienteAvisada === false
                            ? 'NÃO consegui avisar a cliente que você está ocupada.'
                            : 'A cliente foi avisada de que você está em atendimento e logo volta a falar com ela.',
                        resultado.lembreteAgendado === false
                            ? 'NÃO consegui agendar o lembrete — volte aqui por conta própria.'
                            : 'Em 30 minutos você recebe um lembrete no WhatsApp.',
                    ]
                    alert(partes.join('\n\n'))
                    setActiveContato(null)
                } else if (action === 'nada') {
                    if (resultado.restantes > 0) {
                        avisarRestantes(resultado.restantes)
                        loadContatoDetails(activeContato, 'chat')
                    } else {
                        setActiveContato(prev => prev ? { ...prev, emTriagem: false } : null)
                        setMidiasTriagem([])
                    }
                } else if (action === 'assumir') {
                    alert(resultado.clienteAvisada === false
                        ? 'Você assumiu o atendimento e a IARA ficou pausada por 3 horas. NÃO consegui avisar a cliente — fale com ela agora.'
                        : 'A cliente foi avisada de que você vai assumir. A IARA ficou pausada por 3 horas.')
                    avisarRestantes(resultado.restantes)
                    setActiveContato(prev => prev ? { ...prev, iaPausada: true } : null)
                    loadContatoDetails(activeContato, 'chat')
                }
            } else {
                const err = await res.json()
                alert(err.error || 'Erro ao realizar ação de triagem.')
            }
        } catch {
            alert('Erro de conexão ao realizar ação.')
        } finally {
            setTriageLoading(false)
        }
    }

    // "Pode agendar": a IARA relê a conversa e propõe o horário que já foi
    // combinado com a cliente, pra doutora só conferir em vez de redigitar.
    const abrirAprovacao = async () => {
        if (!activeContato) return
        setBuscandoSugestao(true)
        setAprovacao({ procedimento: '', data: '', hora: '', duracao: '' })
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/triagem`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'sugerir-agendamento' })
            })
            const data = await res.json()
            const s = data?.sugestao
            if (s) {
                setAprovacao({
                    procedimento: s.procedimento || '',
                    data: s.data || '',
                    hora: s.hora || '',
                    duracao: s.duracao ? String(s.duracao) : ''
                })
            }
        } catch {
            // Sem sugestão a doutora preenche na mão — o formulário já está aberto.
        } finally {
            setBuscandoSugestao(false)
        }
    }

    // O tempo escrito é menor do que o procedimento leva: ela escolhe antes de a IARA avisar a cliente.
    const [tempoCurto, setTempoCurto] = useState<PerguntaDaAgenda | null>(null)
    useEffect(() => setTempoCurto(null), [aprovacao?.procedimento, aprovacao?.duracao, aprovacao === null]) // mudou ou fechou: a pergunta era de outro tempo
    const confirmarAgendamento = async (tempo: { reservar?: number; manter?: string } = {}) => {
        if (!activeContato || !aprovacao) return
        if (!aprovacao.procedimento.trim() || !aprovacao.data || !aprovacao.hora) {
            return alert('Preencha procedimento, data e horário.')
        }

        setTempoCurto(null)
        setTriageLoading(true)
        versaoTriagemRef.current++
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/triagem`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    midiaIds: idsNaTela(),
                    action: 'aprovar-agendamento',
                    procedimento: aprovacao.procedimento.trim(),
                    data: aprovacao.data,
                    hora: aprovacao.hora,
                    duracao: tempo.reservar ?? (Number(aprovacao.duracao) || undefined),
                    confirmado: tempo.manter ? [tempo.manter] : []
                })
            })
            const data = await res.json()
            if (res.ok) {
                setAprovacao(null)
                alert('Agendamento confirmado! A IARA já avisou a cliente.')
                avisarRestantes(data.restantes)
                loadChatHistory(activeContato.telefone)
                loadContatoDetails(activeContato, 'chat')
            } else if (data.perguntas?.[0]?.reservar) {
                setTempoCurto(data.perguntas[0])
            } else {
                alert(data.error || 'Erro ao confirmar o agendamento.')
            }
        } catch {
            alert('Erro de conexão ao confirmar o agendamento.')
        } finally {
            versaoTriagemRef.current++
            setTriageLoading(false)
        }
    }

    // Load real-time chat history
    const loadChatHistory = async (telefone: string, silencioso = false) => {
        if (!silencioso) setChatLoading(true)
        try {
            const res = await fetch(`/api/conversas?telefone=${telefone}`)
            const data = await res.json()
            if (!res.ok) console.warn(`[Clientes] Histórico de ${telefone} não carregou: HTTP ${res.status}`, data?.detalhe || data?.error)
            if (data.mensagens) {
                // Na atualização automática, só desce se chegou mensagem nova
                // e a doutora já estava no fim do chat (não estava lendo lá em cima)
                const chegouNova = data.mensagens.length !== qtdMensagensRef.current
                const caixa = chatBoxRef.current
                const estavaNoFim = !caixa || caixa.scrollHeight - caixa.scrollTop - caixa.clientHeight < 80
                qtdMensagensRef.current = data.mensagens.length
                setChatMessages(data.mensagens)
                if (!silencioso || (chegouNova && estavaNoFim)) {
                    setTimeout(() => {
                        const c = chatBoxRef.current
                        if (c) c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' })
                    }, 100)
                }
            }
        } catch (err) {
            console.error('Erro ao carregar histórico de chat:', err)
        } finally {
            setChatLoading(false)
        }
    }

    // Depende só do id/telefone: a atualização automática abaixo troca o objeto
    // do contato a cada 15 s e não pode piscar o "Buscando histórico..."
    const contatoAbertoId = activeContato?.id
    const contatoAbertoTel = activeContato?.telefone
    useEffect(() => {
        if (contatoAbertoTel && activeTab === 'chat') {
            loadChatHistory(contatoAbertoTel)
        }
    }, [contatoAbertoId, contatoAbertoTel, activeTab])

    // Com o chat aberto, a cada 15 s traz as mensagens e fotos novas da cliente
    // e atualiza o quadro de triagem, sem a doutora precisar recarregar.
    useEffect(() => {
        if (!contatoAbertoId || !contatoAbertoTel || activeTab !== 'chat') return
        const timer = setInterval(async () => {
            const versao = versaoTriagemRef.current
            loadChatHistory(contatoAbertoTel, true)
            try {
                const res = await fetch(`/api/contatos/${contatoAbertoId}/detalhes`)
                if (!res.ok) {
                    console.warn(`[Clientes] Atualização automática do contato ${contatoAbertoId} falhou: HTTP ${res.status}`)
                    return
                }
                const data = await res.json()
                // A doutora agiu enquanto a resposta vinha: o estado dela vale mais
                if (versao !== versaoTriagemRef.current) return
                if (data.midias) setMidias(data.midias)
                setMidiasTriagem(Array.isArray(data.midiasTriagem) ? data.midiasTriagem : [])
                setMidiasTriagemIncompleta(!!data.midiasTriagemIncompleta)
                setActiveContato(prev => prev && prev.id === contatoAbertoId ? { ...prev, emTriagem: data.emTriagem } : prev)
            } catch (err) {
                console.warn(`[Clientes] Atualização automática do contato ${contatoAbertoId} falhou:`, err)
            }
        }, 15000)
        return () => clearInterval(timer)
    }, [contatoAbertoId, contatoAbertoTel, activeTab])

    // Toggle AI Paused
    const handleToggleIAPause = async () => {
        if (!activeContato) return
        const newVal = !activeContato.iaPausada
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ iaPausada: newVal })
            })
            if (res.ok) {
                setActiveContato(prev => prev ? { ...prev, iaPausada: newVal } : null)
                // Atualizar lista principal síncronamente
                setContatos(prev => prev.map(c => c.id === activeContato.id ? { ...c, iaPausada: newVal } : c))
            }
        } catch (err) {
            console.error('Erro ao alternar status da IA:', err)
        }
    }

    // Add manual procedure done
    const handleAddProcedure = async () => {
        if (!activeContato) return
        if (!procNome.trim()) return alert('Insira o nome do procedimento.')

        setAddingProc(true)
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/procedimentos`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    procedimento: procNome,
                    valor: procValor.trim() ? Number(procValor) || 0 : undefined, // em branco não é de graça
                    data: procData,
                    observacao: procObs
                })
            })
            if (res.ok) {
                setShowAddProc(false)
                setProcNome('')
                setProcValor('')
                setProcObs('')
                // Recarregar prontuário
                loadContatoDetails(activeContato)
            } else {
                const err = await res.json()
                alert(err.error || 'Erro ao registrar procedimento.')
            }
        } catch {
            alert('Erro de conexão ao salvar.')
        } finally {
            setAddingProc(false)
        }
    }

    // Idioma do que vai sair agora; começa no da ficha e não muda a ficha.
    const [idiomaEnvio, setIdiomaEnvio] = useState<Lingua | null>(null)
    const [erroIdioma, setErroIdioma] = useState('')
    const idiomaDaFicha = activeContato?.idioma
    const idAberto = activeContato?.id
    useEffect(() => {
        setIdiomaEnvio(linguaEscolhida(idiomaDaFicha))
        setErroIdioma('')
    }, [idAberto, idiomaDaFicha])

    const guardarIdioma = async (idioma: Lingua | null) => {
        if (!activeContato) return
        const { id, idioma: antes } = activeContato
        const marcar = (valor: string | null | undefined) => {
            setActiveContato(prev => prev && prev.id === id ? { ...prev, idioma: valor } : prev)
            setContatos(prev => prev.map(c => c.id === id ? { ...c, idioma: valor } : c))
        }
        setErroIdioma('')
        marcar(idioma)
        try {
            const res = await fetch(`/api/contatos/${id}`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idioma }),
            })
            if (res.ok) return
        } catch { /* cai no aviso abaixo */ }
        marcar(antes)
        setErroIdioma('Não consegui salvar o idioma. Tente de novo.')
    }

    // Send immediate WhatsApp
    const handleSendImmediateMessage = async () => {
        if (!activeContato || !chatInput.trim()) return
        setSendingMsg(true)
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/enviar-mensagem`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mensagem: chatInput })
            })
            if (res.ok) {
                setChatInput('')
                const resultado = await res.json().catch(() => ({}))
                if (resultado.pausaAplicada === false) {
                    alert('Mensagem enviada, mas a IARA NÃO foi pausada. Ela pode responder esta cliente. Se quiser, use o botão de pausar a IARA no topo da ficha.')
                }
                // Recarregar chat
                loadChatHistory(activeContato.telefone)
            } else {
                const err = await res.json()
                alert(err.error || 'Erro ao disparar mensagem.')
            }
        } catch {
            alert('Erro de conexão ao disparar.')
        } finally {
            setSendingMsg(false)
        }
    }

    // Schedule message
    const handleScheduleMessage = async () => {
        if (!activeContato || !schedMsg.trim() || !schedDate) return
        setScheduling(true)
        setErroSched('')
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/mensagem-agendada`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ data: new Date(schedDate).toISOString(), mensagem: schedMsg })
            })
            if (!res.ok) {
                const d = await res.json().catch(() => ({}))
                setErroSched(d.error || 'Não consegui programar. Tente de novo.')
                return
            }
            setShowScheduler(false)
            setSchedMsg('')
            setSchedDate('')
            alert('Mensagem programada com sucesso!')
            // Recarregar detalhes
            loadContatoDetails(activeContato)
        } catch {
            setErroSched('Erro de conexão ao programar.')
        } finally {
            setScheduling(false)
        }
    }

    // Save notes/tags modifications
    const handleSaveProfileNotes = async () => {
        if (!activeContato) return
        setSavingNotes(true)
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ notas: tempNotes })
            })
            if (res.ok) {
                setActiveContato(prev => prev ? { ...prev, notas: tempNotes } : null)
                setEditingNotes(false)
            } else {
                const err = await res.json().catch(() => null)
                alert(err?.error || 'Não consegui salvar a anotação. Tente de novo.')
            }
        } catch {
            alert('Erro de conexão ao salvar.')
        } finally {
            setSavingNotes(false)
        }
    }

    const handleGenerateAnamneseLink = async (modeloId: string) => {
        if (!activeContato) return
        const pedido: Promise<string> = fetch('/api/anamnese/link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ modeloId, contatoId: activeContato.id, idioma: idiomaEnvio }),
        }).then(async r => {
            const d = await r.json().catch(() => ({}))
            if (!r.ok || !d.link) throw new Error(d.error || 'Não consegui criar o link agora. Tente de novo.')
            return d.link
        })
        try {
            // O Safari só deixa copiar se a cópia começar no próprio clique,
            // por isso ela recebe o pedido em andamento.
            if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
                await navigator.clipboard.write([new ClipboardItem({
                    'text/plain': pedido.then(l => new Blob([l], { type: 'text/plain' })),
                })])
            } else {
                await navigator.clipboard.writeText(await pedido)
            }
            alert('Link copiado! Ele é só desta paciente, vale 30 dias e serve para uma assinatura.')
        } catch (errCopia) {
            try {
                const link = await pedido
                console.warn('[Anamnese] Cópia automática falhou:', errCopia)
                window.prompt('Copie o link da ficha:', link)
            } catch (err) {
                alert(err instanceof Error ? err.message : 'Não consegui criar o link agora. Tente de novo.')
            }
        }
    }

    const handleSaveMedia = async (base64Image: string, mediaTitle?: string, mediaNotes?: string) => {
        if (!activeContato) return
        try {
            const res = await fetch(`/api/contatos/${activeContato.id}/midia`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: base64Image,
                    tipo: 'imagem',
                    titulo: mediaTitle,
                    anotacoes: mediaNotes
                })
            })
            if (res.ok) {
                const data = await res.json()
                setMidias(prev => [data.midia, ...prev])
                setShowImageAnnotator(false)
            } else {
                alert('Não consegui salvar a foto na ficha. Tente de novo.')
            }
        } catch (err) {
            console.error(err)
            alert('Erro de conexão ao salvar mídia.')
        }
    }

    return (
        <SomentePro
            nomeFeature="Ficha da Paciente"
            descricao="Histórico completo de cada paciente: procedimentos, fotos de antes e depois, anotações e marcações na imagem."
            beneficios={[
                "Histórico de procedimentos por paciente",
                "Fotos de antes e depois",
                "Marcação na foto para planejar",
                "Anotações clínicas",
                "Anamneses assinadas no mesmo lugar",
            ]}
        >
        <div className="space-y-8 max-w-6xl mx-auto animate-fade-in text-[11px] relative">
            
            {/* Main CRM Header */}
            <div>
                <h1 className="text-2xl font-bold tracking-tight text-principal dark:text-white flex items-center gap-2">
                    <Users className="text-destaque-texto" />
                    Clientes
                </h1>
                <p className="text-xs text-secundario mt-1">
                    {basico
                        ? 'Cadastro, histórico, fotos e procedimentos das suas clientes.'
                        : 'Os horários, a ficha, as fotos e a conversa de cada cliente.'}
                </p>
            </div>

            {/* List and search bar */}
            <div className="glass-card p-5 space-y-4">
                <div className="flex flex-col md:flex-row gap-3">
                    {/* Search box */}
                    <div className="flex-1 relative">
                        <Search size={14} className="absolute left-3.5 top-3 text-apagado" />
                        <input
                            type="text"
                            value={busca}
                            onChange={(e) => setBusca(e.target.value)}
                            placeholder="Nome, e-mail ou WhatsApp"
                            aria-label="Buscar cliente"
                            className="input-field py-2 text-[13px]" style={{ paddingLeft: 36 }}
                        />
                    </div>

                    {/* Filter by stage */}
                    <div className="flex gap-2">
                        <div className="relative flex items-center">
                            <Filter size={13} className="absolute left-3.5 text-apagado" />
                            <select
                                value={etapaFiltro}
                                onChange={(e) => setEtapaFiltro(e.target.value)}
                                style={{ paddingLeft: 34 }}
                                className="input-field pr-6 py-2 text-[11px] bg-white dark:bg-white/5 cursor-pointer w-40"
                            >
                                <option value="">{t('Em que ponto ela está: todas')}</option>
                                {etapas.map(et => (
                                    <option key={et.slug} value={et.slug}>{et.nome}</option>
                                ))}
                            </select>
                        </div>
                        {basico && (
                            <button type="button" data-nova-cliente onClick={() => setCadastro('nova')} className="btn-primary px-4 py-2 text-[11px] flex items-center gap-1.5 whitespace-nowrap">
                                <Plus size={13} /> Nova cliente
                            </button>
                        )}
                    </div>
                </div>

                {/* Contacts grid list */}
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-16">
                        <div className="w-10 h-10 border-4 border-destaque border-t-transparent rounded-full animate-spin mb-4" />
                        <p className="text-xs text-secundario">Carregando carteira de clientes...</p>
                    </div>
                ) : erroLista ? (
                    <div role="alert" className="text-center py-12 text-[13px] space-y-3" style={{ color: 'var(--text-primary)' }}>
                        <p>Não consegui carregar as clientes agora.</p>
                        <button type="button" onClick={loadContatos} className="btn-primary px-4 min-h-[44px]">Tentar de novo</button>
                    </div>
                ) : contatos.length + daAgenda.length === 0 ? (
                    <div className="text-center py-12">
                        <AlertCircle size={24} className="text-apagado mx-auto mb-2" />
                        <p className="text-xs text-secundario">{t(busca || etapaFiltro ? 'Ninguém com esse nome ou nessa situação.' : 'Nenhuma cliente ainda. Elas aparecem aqui quando marcam um horário ou escrevem no WhatsApp.')}</p>
                    </div>
                ) : (<>
                    {listaCortada && <p role="status" data-lista-cortada className="mb-4 text-[13px]" style={{ color: 'var(--text-primary)' }}>Nem todas cabem nesta lista. Para achar quem falta, escreva mais do nome ou do telefone na busca.</p>}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {daAgenda.map(p => (
                            <button type="button" data-so-na-agenda key={`${p.telefone} ${p.nome}`} onClick={() => setPessoa(p)}
                                className="glass-card p-4 text-left cursor-pointer flex flex-col justify-between gap-3 min-h-36">
                                <span className="flex items-center gap-2 min-w-0">
                                    <span className="w-8 h-8 rounded-full bg-gradient-to-br from-destaque-fundo to-forte flex items-center justify-center flex-shrink-0 text-[10px] font-bold text-white">{p.nome.slice(0, 1).toUpperCase()}</span>
                                    <span className="min-w-0">
                                        <span className="block font-bold text-[13px] text-principal dark:text-white">{p.nome}</span>
                                        <span className="block text-[12px] text-secundario">{p.ficha ? `mesmo WhatsApp de ${p.ficha.nome || 'outra cliente'}` : telefoneLegivel(p.telefone)}</span>
                                    </span>
                                </span>
                                <span className="text-[12px] text-secundario pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>{p.horarios.length === 1 ? '1 horário na agenda' : `${p.horarios.length} horários na agenda`}</span>
                            </button>
                        ))}
                        {contatos.map(c => (
                            <div 
                                key={c.id} 
                                onClick={() => loadContatoDetails(c)}
                                className="glass-card p-4 transition-all hover:scale-[1.01] cursor-pointer flex flex-col justify-between h-36"
                            >
                                <div className="space-y-2">
                                    <div className="flex justify-between items-start">
                                        <div className="flex items-center gap-2 max-w-[70%]">
                                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-destaque-fundo to-forte flex items-center justify-center flex-shrink-0">
                                                <span className="text-[10px] font-bold text-white">{(c.nome || 'P').slice(0, 1).toUpperCase()}</span>
                                            </div>
                                            <div className="truncate">
                                                <h3 className="font-bold text-principal dark:text-white truncate">{c.nome || 'Paciente'}</h3>
                                                <p className="text-[12px] text-secundario">{telefoneLegivel(c.telefone)}</p>
                                            </div>
                                        </div>
                                        
                                        {/* Status badge */}
                                        <span className="badge bg-forte/10 text-principal dark:text-destaque-texto dark:bg-destaque/10 text-[9px] py-0.5 uppercase font-bold">
                                            {etapas.find(e => e.slug === (c.etapa || 'novo'))?.nome || c.etapa}
                                        </span>
                                    </div>

                                    {/* AI paused badge */}
                                    {!basico && c.iaPausada && (
                                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 text-[9px] font-bold">
                                            <Pause size={8} /> IA Pausada
                                        </div>
                                    )}
                                </div>

                                <div className="flex justify-between items-center pt-3 border-t text-[10px]" style={{ borderColor: 'var(--border-subtle)' }}>
                                    <span className="text-apagado">{basico ? 'Cadastrada em:' : 'Último contato:'}</span>
                                    <span className="font-semibold text-principal dark:text-gray-300">
                                        {basico
                                            ? (c.createdAt ? new Date(c.createdAt).toLocaleDateString('pt-BR') : 'Sem dados')
                                            : c.ultimoContato ? new Date(c.ultimoContato).toLocaleDateString('pt-BR') : 'Sem dados'}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </>)}
            </div>
             {/* ====== CENTRAL DO CLIENTE PREMIUM (CENTRAL MODAL) ====== */}
            {/* Fora do <main>: lá dentro o menu da esquerda cobria a ficha. */}
            {activeContato && createPortal(
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 md:p-6 animate-fade-in text-[11px]">
                    {/* Backdrop closer */}
                    <div className="absolute inset-0 cursor-default" onClick={() => setActiveContato(null)} />

                    {/* Modal container */}
                    <div 
                        className="relative w-full max-w-6xl h-[90vh] flex flex-col shadow-2xl rounded-3xl overflow-hidden border animate-scale-in"
                        style={{ 
                            backgroundColor: 'var(--bg-primary)', 
                            borderColor: 'var(--border-default)' 
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Modal Header */}
                        <div className="p-5 border-b flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white/5" style={{ borderColor: 'var(--border-default)' }}>
                            <div className="flex items-center gap-3">
                                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-destaque-fundo to-forte flex items-center justify-center flex-shrink-0 shadow-md">
                                    <span className="text-sm font-bold text-white">{(activeContato.nome || 'P').slice(0, 1).toUpperCase()}</span>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h2 className="font-bold text-sm text-principal dark:text-white">{activeContato.nome || 'Paciente'}</h2>
                                        <span className="badge bg-forte/10 text-principal dark:text-destaque-texto dark:bg-destaque/10 text-[9px] py-0.5 uppercase font-bold">
                                            {etapas.find(e => e.slug === (activeContato.etapa || 'novo'))?.nome || activeContato.etapa}
                                        </span>
                                    </div>
                                    <p className="text-[12px] text-secundario mt-0.5">{telefoneLegivel(activeContato.telefone)}</p>
                                </div>
                            </div>
                            
                            {/* Actions Right Side */}
                            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-between md:justify-end">
                                
                                <button type="button" data-corrigir-cadastro onClick={() => setCadastro('esta')} disabled={detailLoading} className="btn-secondary px-3 min-h-[40px] text-[12px] flex items-center gap-1.5 whitespace-nowrap">
                                    <Edit size={14} className="shrink-0" /> Corrigir nome e WhatsApp
                                </button>
                                {/* IA Paused Glowing Toggle */}
                                {!basico && <div 
                                    onClick={handleToggleIAPause}
                                    className={`px-3 py-1.5 rounded-2xl border flex items-center gap-3 cursor-pointer transition-all ${
                                        activeContato.iaPausada 
                                            ? 'bg-amber-500/10 border-amber-500/30' 
                                            : 'bg-green-500/10 border-green-500/30'
                                    }`}
                                >
                                    <div className="flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full animate-ping ${activeContato.iaPausada ? 'bg-amber-500' : 'bg-green-500'}`} />
                                        <div className="text-left">
                                            <p className="font-bold text-[9px] uppercase tracking-wider" style={{ color: activeContato.iaPausada ? '#F59E0B' : '#10B981' }}>
                                                {activeContato.iaPausada ? 'Humano Ativo' : 'IARA Ativa'}
                                            </p>
                                        </div>
                                    </div>
                                    <button className="focus:outline-none cursor-pointer">
                                        {activeContato.iaPausada ? (
                                            <ToggleRight size={22} className="text-amber-500" />
                                        ) : (
                                            <ToggleLeft size={22} className="text-green-500" />
                                        )}
                                    </button>
                                </div>}

                                <button aria-label={t('Fechar')} onClick={() => setActiveContato(null)} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-white/5 dark:hover:bg-white/10 text-gray-500 hover:text-gray-700 dark:text-gray-300 transition-all cursor-pointer">
                                    <X size={18} />
                                </button>
                            </div>
                        </div>

                        {/* Tabs Navigation (Horizontal) */}
                        <div className="px-5 py-2.5 border-b bg-white/5 dark:bg-black/10 flex gap-2 overflow-x-auto" style={{ borderColor: 'var(--border-default)' }}>
                            {[
                                { id: 'horarios', label: t('Horários'), icon: Calendar },
                                { id: 'prontuario', label: t('Histórico e mapa do rosto'), icon: Stethoscope },
                                { id: 'galeria', label: t('Fotos'), icon: ImageIcon },
                                { id: 'documentos', label: t('Documentos e termos'), icon: FileText },
                                { id: 'chat', label: t('Conversa do WhatsApp'), icon: MessageCircle },
                                { id: 'financeiro', label: t('Pagamentos e pacotes'), icon: ClipboardList }
                            ].filter(tab => !basico || tab.id !== 'chat').map(tab => {
                                const Icon = tab.icon
                                const isActive = activeTab === tab.id
                                return (
                                    <button
                                        key={tab.id}
                                        onClick={() => setActiveTab(tab.id as any)}
                                        className={`flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl font-bold text-[14px] cursor-pointer transition-all whitespace-nowrap ${
                                            isActive
                                                ? 'bg-forte text-white dark:bg-destaque-fundo dark:text-sobre-destaque shadow-md scale-[1.02]'
                                                : 'text-apagado hover:text-gray-200 bg-white/5 hover:bg-white/10'
                                        }`}
                                    >
                                        <Icon size={16} />
                                        {tab.label}
                                    </button>
                                )
                            })}
                        </div>

                        {/* A alergia vem antes de tudo, em qualquer aba. Embaixo das abas: chega com a ficha, e não empurra botão nenhum. */}
                        {!detailLoading && (() => {
                            const alergias = alergiasDa({ ...activeContato, notas: [activeContato.notas, ...(naAgenda ?? []).map(a => a.notas)].filter(Boolean).join('\n') }, fichas)
                            return <FaixaDeAlergia alergias={alergias} className="px-5 py-3 max-h-[30%] overflow-y-auto shrink-0" />
                        })()}

                        {/* Modal Content */}
                        <div className="flex-1 overflow-hidden p-5 flex flex-col justify-between">
                            {detailLoading ? (
                                <div className="flex flex-col items-center justify-center h-full my-auto">
                                    <div className="w-8 h-8 border-3 border-destaque border-t-transparent rounded-full animate-spin mb-3" />
                                    <p className="text-[10px] text-secundario font-mono">{t('Abrindo a ficha...')}</p>
                                </div>
                            ) : (
                                <div className="flex-1 overflow-y-auto h-full">
                                    {recado && <p role="status" data-recado className="mb-4 rounded-xl px-3 py-2.5 text-[13px] text-left" style={{ border: '1px solid #4FA77B', color: 'var(--text-primary)' }}>{recado}</p>}
                                    {naAgenda === null && <p role="alert" className="mb-4 rounded-xl px-3 py-2.5 text-[14px] text-left" style={{ border: '1px solid #F59E0B', color: 'var(--text-primary)' }}>{t('Não consegui ler o que foi anotado na agenda para esta cliente. Pode haver uma alergia escrita. Atualize a página.')}</p>}
                                    {activeTab === 'horarios' && <div className="space-y-5">
                                        {naAgenda?.map(a => <AnotacaoDela key={a.agendamentoId} {...a} onSalvo={notas => setNaAgenda(l => l && l.map(x => x.agendamentoId === a.agendamentoId ? { ...x, notas } : x))} />)}
                                        <HorariosDaCliente lista={horarios} fuso={casa.fuso} de={activeContato.nome} moeda={casa.moeda} />
                                    </div>}
                                    {/* TABA: PRONTUÁRIO & MAPA */}
                                    {activeTab === 'prontuario' && (
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full min-h-[50vh] animate-fade-in">
                                            {/* Left Column - SVGs & Mapeamentos List */}
                                            <div className="lg:col-span-7 flex flex-col space-y-4">
                                                <div className="flex justify-between items-center bg-white/5 p-3 rounded-2xl border dark:border-white/10">
                                                    <span className="font-bold text-principal dark:text-gray-200">{t('Mapa do rosto e do corpo')}</span>
                                                    {!isNewMarcacao ? (
                                                        <button
                                                            onClick={() => {
                                                                setIsNewMarcacao(true)
                                                                setSelectedMarcacao(null)
                                                                setNewMarcacaoPontos([])
                                                                setNewMarcacaoModelo('face')
                                                                setNewMarcacaoTitulo(`Marcação - ${new Date().toLocaleDateString('pt-BR')}`)
                                                                setActivePin(null)
                                                            }}
                                                            className="px-2.5 py-1 rounded-xl bg-destaque-fundo hover:bg-destaque-escuro text-white font-bold text-[10px] flex items-center gap-1 transition-all cursor-pointer"
                                                        >
                                                            <Plus size={11} /> {t('Nova marcação')}
                                                        </button>
                                                    ) : (
                                                        <span className="badge bg-amber-500/10 text-amber-500 text-[9px] uppercase font-bold py-0.5 animate-pulse">Modo Edição Ativo</span>
                                                    )}
                                                </div>

                                                {/* SVG Interactive Canvas */}
                                                {(isNewMarcacao || selectedMarcacao) ? (
                                                    <div className="flex-1 flex flex-col items-center justify-center p-4 bg-gray-50 dark:bg-escuro/60 rounded-3xl border dark:border-white/10 relative min-h-[360px]">
                                                        
                                                        {/* SVG Template Container */}
                                                        <div 
                                                            ref={containerRef}
                                                            onClick={handleSvgClick}
                                                            className={`relative cursor-crosshair select-none bg-white dark:bg-black/10 rounded-2xl shadow border dark:border-white/5 p-2 ${
                                                                (isNewMarcacao ? newMarcacaoModelo : selectedMarcacao.modelo) === 'face' 
                                                                    ? 'w-full max-w-[300px] aspect-[4/5]' 
                                                                    : 'w-full max-w-[260px] aspect-[2/3]'
                                                            }`}
                                                        >
                                                            {renderSvgTemplate(isNewMarcacao ? newMarcacaoModelo : selectedMarcacao.modelo)}

                                                            {/* Render Pins */}
                                                            {(isNewMarcacao ? newMarcacaoPontos : (selectedMarcacao?.pontos || [])).map((p: any, idx: number) => {
                                                                let pinColor = 'bg-destaque-fundo'
                                                                if (p.tipo === 'preenchedor') pinColor = 'bg-forte'
                                                                if (p.tipo === 'fio') pinColor = 'bg-segunda-fundo'
                                                                if (p.tipo === 'outro') pinColor = 'bg-gray-500'
                                                                
                                                                const isActive = activePin === idx
                                                                
                                                                return (
                                                                    <button
                                                                        key={idx}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation()
                                                                            setActivePin(idx)
                                                                            if (isNewMarcacao) {
                                                                                setPinTipo(p.tipo)
                                                                                setPinQuantidade(p.quantidade)
                                                                                setPinNotas(p.notes || p.notas || '')
                                                                            }
                                                                        }}
                                                                        className={`absolute w-5 h-5 rounded-full ${pinColor} text-white font-bold text-[9px] flex items-center justify-center -translate-x-1/2 -translate-y-1/2 border-2 border-white shadow-md transition-all ${
                                                                            isActive ? 'scale-125 ring-2 ring-amber-500 z-30 shadow-lg' : 'hover:scale-110 z-20'
                                                                        }`}
                                                                        style={{ left: `${p.x}%`, top: `${p.y}%` }}
                                                                    >
                                                                        {idx + 1}
                                                                    </button>
                                                                )
                                                            })}
                                                        </div>

                                                        <p className="text-[9px] text-apagado mt-2 text-center">
                                                            {isNewMarcacao ? 'Clique no template para adicionar um ponto de aplicação.' : 'Clique nos pontos numerados para ver detalhes.'}
                                                        </p>
                                                    </div>
                                                ) : (
                                                    /* Saved Markings History List */
                                                    <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-3xl border dark:border-white/10 space-y-3">
                                                        <h4 className="font-bold text-xs text-principal dark:text-gray-300 flex items-center gap-1.5 uppercase">
                                                            <History size={12} className="text-destaque-texto" /> Histórico de Marcações
                                                        </h4>
                                                        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                                                            {marcacoes.length === 0 ? (
                                                                <p className="text-apagado italic py-4 text-center">{t('Aqui você marca no desenho onde aplicou e quanto. Nada marcado ainda para esta cliente.')}</p>
                                                            ) : (
                                                                marcacoes.map(m => (
                                                                    <div 
                                                                        key={m.id} 
                                                                        onClick={() => {
                                                                            setSelectedMarcacao(m)
                                                                            setIsNewMarcacao(false)
                                                                            setActivePin(null)
                                                                        }}
                                                                        className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 hover:border-destaque transition-all cursor-pointer flex justify-between items-center"
                                                                    >
                                                                        <div className="flex items-center gap-3">
                                                                            <div className="p-2 bg-gradient-to-br from-destaque-fundo to-forte rounded-xl text-white">
                                                                                <Heart size={14} />
                                                                            </div>
                                                                            <div>
                                                                                <p className="font-bold text-principal dark:text-gray-200">{m.titulo || t('Marcação')}</p>
                                                                                <p className="text-[9px] text-apagado mt-0.5 text-left">
                                                                                    Modelo: <span className="uppercase">{m.modelo}</span> | Salvo em {new Date(m.createdAt).toLocaleDateString('pt-BR')}
                                                                                </p>
                                                                            </div>
                                                                        </div>
                                                                        <ChevronRight size={14} className="text-apagado" />
                                                                    </div>
                                                                ))
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Right Column - Evolução & Pin Details & Forms */}
                                            <div className="lg:col-span-5 flex flex-col space-y-4">
                                                
                                                {/* If plotting a new marking */}
                                                {isNewMarcacao && (
                                                    <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-3xl border dark:border-white/10 space-y-4 animate-fade-in">
                                                        <h3 className="font-bold text-xs text-principal dark:text-white uppercase text-left">{t('Nova marcação')}</h3>
                                                        
                                                        <div className="space-y-3 text-left">
                                                            <div>
                                                                <label className="block text-apagado mb-1">Título da Sessão:</label>
                                                                <input 
                                                                    type="text"
                                                                    value={newMarcacaoTitulo}
                                                                    onChange={e => setNewMarcacaoTitulo(e.target.value)}
                                                                    className="input-field py-1.5 text-[10px]"
                                                                    placeholder="Ex: Aplicação Toxina Glabela"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-apagado mb-1">Anatomia do Template:</label>
                                                                <select 
                                                                    value={newMarcacaoModelo}
                                                                    onChange={e => {
                                                                        setNewMarcacaoModelo(e.target.value as any)
                                                                        setNewMarcacaoPontos([])
                                                                        setActivePin(null)
                                                                    }}
                                                                    className="input-field py-1.5 text-[10px] bg-white dark:bg-white/5 cursor-pointer"
                                                                >
                                                                    <option value="face">Rosto (Face)</option>
                                                                    <option value="corpo_frente">Corpo (Frente)</option>
                                                                    <option value="corpo_verso">Corpo (Costas)</option>
                                                                </select>
                                                            </div>
                                                        </div>

                                                        {/* Active Pin Info / Customizer */}
                                                        {activePin !== null && newMarcacaoPontos[activePin] ? (
                                                            <div className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 space-y-3 animate-fade-in text-left">
                                                                <div className="flex justify-between items-center border-b dark:border-white/10 pb-1.5">
                                                                    <span className="font-bold text-principal dark:text-gray-200">Configurar Ponto #{activePin + 1}</span>
                                                                    <button 
                                                                        onClick={() => {
                                                                            const updated = [...newMarcacaoPontos]
                                                                            updated.splice(activePin, 1)
                                                                            setNewMarcacaoPontos(updated)
                                                                            setActivePin(null)
                                                                        }}
                                                                        className="text-[9px] font-bold text-red-500 hover:underline flex items-center gap-0.5"
                                                                    >
                                                                        <Trash2 size={10} /> Excluir Ponto
                                                                    </button>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <div>
                                                                        <label className="block text-apagado mb-1">Tipo de Aplicação:</label>
                                                                        <div className="grid grid-cols-2 gap-1.5">
                                                                            {(['toxina', 'preenchedor', 'fio', 'outro'] as const).map(t => (
                                                                                <button
                                                                                    key={t}
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        setPinTipo(t)
                                                                                        const updated = [...newMarcacaoPontos]
                                                                                        updated[activePin].tipo = t
                                                                                        setNewMarcacaoPontos(updated)
                                                                                    }}
                                                                                    className={`py-1 rounded-lg font-bold text-[9px] border transition-all ${
                                                                                        pinTipo === t 
                                                                                            ? 'bg-forte text-white border-forte' 
                                                                                            : 'bg-transparent text-apagado border-gray-200 dark:border-white/10'
                                                                                    }`}
                                                                                >
                                                                                    {t === 'toxina' ? 'Toxina' : t === 'preenchedor' ? 'Preenchimento' : t === 'fio' ? 'Fios' : 'Outro'}
                                                                                </button>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                    <div>
                                                                        <label className="block text-apagado mb-1">Quantidade / Dose:</label>
                                                                        <input 
                                                                            type="text"
                                                                            value={pinQuantidade}
                                                                            onChange={e => {
                                                                                setPinQuantidade(e.target.value)
                                                                                const updated = [...newMarcacaoPontos]
                                                                                updated[activePin].quantidade = e.target.value
                                                                                setNewMarcacaoPontos(updated)
                                                                            }}
                                                                            className="input-field py-1 text-[10px]"
                                                                            placeholder="Ex: 4 U, 1 ml, 4 fios"
                                                                        />
                                                                    </div>
                                                                    <div>
                                                                        <label className="block text-apagado mb-1">Observação do Ponto:</label>
                                                                        <textarea 
                                                                            value={pinNotas}
                                                                            onChange={e => {
                                                                                setPinNotas(e.target.value)
                                                                                const updated = [...newMarcacaoPontos]
                                                                                updated[activePin].notas = e.target.value
                                                                                setNewMarcacaoPontos(updated)
                                                                            }}
                                                                            rows={2}
                                                                            className="input-field text-[10px] resize-none"
                                                                            placeholder="Região da testa, rugas..."
                                                                        />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="p-4 text-center bg-white/5 rounded-2xl border border-dashed dark:border-white/10 text-apagado">
                                                                Clique em qualquer lugar no template do mapa ao lado para colocar o seu primeiro ponto e configurar o procedimento.
                                                            </div>
                                                        )}

                                                        <div className="flex gap-2 justify-end pt-2 border-t dark:border-white/10">
                                                            <button 
                                                                onClick={() => {
                                                                    setIsNewMarcacao(false)
                                                                    setNewMarcacaoPontos([])
                                                                    setActivePin(null)
                                                                }}
                                                                className="btn-secondary py-1 px-3 text-[10px]"
                                                            >
                                                                Cancelar
                                                            </button>
                                                            <button 
                                                                onClick={handleSaveMarcacao}
                                                                disabled={savingMarcacao || newMarcacaoPontos.length === 0}
                                                                className="btn-primary py-1 px-3 text-[10px] flex items-center gap-1"
                                                            >
                                                                {savingMarcacao ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />} {t('Salvar marcação')}
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* If viewing a saved marking */}
                                                {selectedMarcacao && (
                                                    <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-3xl border dark:border-white/10 space-y-4 animate-fade-in text-left">
                                                        <div className="flex justify-between items-center">
                                                            <h3 className="font-bold text-xs text-principal dark:text-white uppercase truncate max-w-[70%]">{selectedMarcacao.titulo}</h3>
                                                            <button 
                                                                onClick={() => {
                                                                    setSelectedMarcacao(null)
                                                                    setActivePin(null)
                                                                }}
                                                                className="text-[9px] font-bold text-destaque-texto hover:underline"
                                                            >
                                                                Voltar
                                                            </button>
                                                        </div>

                                                        <div className="text-[10px] text-apagado font-mono">
                                                            Data: {new Date(selectedMarcacao.createdAt).toLocaleDateString('pt-BR')} {new Date(selectedMarcacao.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                                        </div>

                                                        {activePin !== null && selectedMarcacao.pontos[activePin] ? (
                                                            <div className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 space-y-2 animate-fade-in">
                                                                <p className="font-bold text-principal dark:text-gray-200">Detalhe do Ponto #{activePin + 1}</p>
                                                                <div className="space-y-1.5 text-[10px]">
                                                                    <p>
                                                                        <span className="font-semibold text-apagado">Tipo de Aplicação:</span>{' '}
                                                                        <span className="badge bg-forte/10 text-principal dark:text-destaque-texto dark:bg-destaque/10 uppercase font-bold text-[9px] ml-1">
                                                                            {selectedMarcacao.pontos[activePin].tipo === 'toxina' ? 'Toxina' : selectedMarcacao.pontos[activePin].tipo === 'preenchedor' ? 'Preenchimento' : selectedMarcacao.pontos[activePin].tipo === 'fio' ? 'Fios' : 'Outro'}
                                                                        </span>
                                                                    </p>
                                                                    <p><span className="font-semibold text-apagado">Dosagem:</span> <span className="font-bold">{selectedMarcacao.pontos[activePin].quantidade}</span></p>
                                                                    <p><span className="font-semibold text-apagado">Anotações Clínicas:</span></p>
                                                                    <p className="text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-black/20 p-2 rounded-lg leading-relaxed italic border dark:border-white/5">
                                                                        {selectedMarcacao.pontos[activePin].notes || selectedMarcacao.pontos[activePin].notas || 'Sem observações adicionais.'}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="space-y-2">
                                                                <p className="font-bold text-[10px] uppercase text-apagado">Resumo dos Pontos da Sessão</p>
                                                                <div className="space-y-1.5 max-h-[160px] overflow-y-auto pr-1">
                                                                    {selectedMarcacao.pontos.map((p: any, idx: number) => (
                                                                        <div 
                                                                            key={idx}
                                                                            onClick={() => setActivePin(idx)}
                                                                            className="p-1.5 rounded-lg border border-white/5 hover:border-linha dark:hover:border-white/15 bg-white/5 flex justify-between items-center cursor-pointer text-[9px]"
                                                                        >
                                                                            <span className="font-bold text-left">Ponto #{idx + 1} - {p.tipo.toUpperCase()}</span>
                                                                            <span className="font-semibold text-destaque-texto">{p.quantidade}</span>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {/* If neither (shows patient notes and anamnese builder) */}
                                                {!isNewMarcacao && !selectedMarcacao && (
                                                    <div className="space-y-4">
                                                        {/* Clinical summary */}
                                                        {!basico && <>
                                                        <div className="p-4 rounded-3xl bg-forte/5 dark:bg-destaque/5 border border-dashed" style={{ borderColor: 'var(--border-hover)' }}>
                                                            <h4 className="font-bold text-principal dark:text-destaque-texto flex items-center gap-1.5 mb-2 text-[10px] uppercase tracking-wider">
                                                                <Activity size={12} className="text-destaque-texto" /> Resumo Clínico Inteligente IARA
                                                            </h4>
                                                            <p className="text-[10px] text-secundario leading-relaxed italic text-left">
                                                                {activeContato.resumoClinico || activeContato.memoriaIA || '"Paciente em triagem inicial. Ainda sem histórico de procedimentos mapeado pela IA."'}
                                                            </p>
                                                        </div>

                                                        <div className="text-left">
                                                            <EscolhaDeIdioma valor={activeContato.idioma} onChange={guardarIdioma} />
                                                            <p className="text-[9px] text-gray-500 dark:text-gray-400 mt-1 leading-snug">
                                                                A IARA e as mensagens automáticas usam este idioma. Se ela escrever em outra língua, a IARA responde na língua dela.
                                                            </p>
                                                            {erroIdioma && <p role="alert" className="text-[10px] text-red-500 mt-1">{erroIdioma}</p>}
                                                        </div>
                                                        </>}

                                                        {/* Evolução clínica text */}
                                                        <div className="space-y-2 text-left">
                                                            <div className="flex justify-between items-center">
                                                                <h3 className="font-bold text-principal dark:text-white text-xs">Evolução Clínica & Anotações</h3>
                                                                <button 
                                                                    onClick={() => {
                                                                        if (editingNotes) handleSaveProfileNotes()
                                                                        else {
                                                                            setTempNotes(activeContato.notas || '')
                                                                            setEditingNotes(true)
                                                                        }
                                                                    }}
                                                                    disabled={savingNotes}
                                                                    data-editar-anotacoes className="btn-secondary px-4 min-h-[44px] text-[14px] font-bold cursor-pointer flex items-center gap-1.5"
                                                                >
                                                                    {savingNotes ? <Loader2 size={16} className="animate-spin" /> : editingNotes ? <Save size={16} /> : <Edit size={16} />}
                                                                    {editingNotes ? 'Salvar' : 'Editar'}
                                                                </button>
                                                            </div>

                                                            {editingNotes ? (
                                                                <textarea
                                                                    value={tempNotes}
                                                                    onChange={(e) => setTempNotes(e.target.value)}
                                                                    rows={4}
                                                                    className="input-field text-[10px]"
                                                                    placeholder="Digite anotações ou observações médicas sobre esta cliente..."
                                                                />
                                                            ) : (
                                                                <div className="p-3.5 bg-gray-50 dark:bg-white/5 rounded-2xl border" style={{ borderColor: 'var(--border-default)' }}>
                                                                    <p className="text-secundario whitespace-pre-wrap leading-relaxed text-left">
                                                                        {activeContato.notas || 'Nenhuma anotação médica registrada ainda. Clique em Editar para inserir.'}
                                                                    </p>
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* Generate Link */}
                                                        {basico ? <AnamneseTrancada /> : <div className="space-y-2 text-left">
                                                            <h3 className="font-bold text-principal dark:text-white text-xs">Compartilhar Ficha de Anamnese</h3>
                                                            <div className="p-3 bg-gray-50 dark:bg-white/5 rounded-2xl border space-y-2" style={{ borderColor: 'var(--border-default)' }}>
                                                                {modelos.length > 0 && <EscolhaDeIdioma valor={idiomaEnvio} onChange={setIdiomaEnvio} rotulo="Idioma do link" />}
                                                                {modelos.length === 0 ? (
                                                                    <p className="text-secundario italic">Sem modelos de fichas cadastrados.</p>
                                                                ) : (
                                                                    modelos.map(m => (
                                                                        <div key={m.id} className="flex items-center justify-between gap-3 pb-2 border-b last:border-b-0 last:pb-0" style={{ borderColor: 'var(--border-subtle)' }}>
                                                                            <span className="font-semibold text-principal dark:text-gray-300 truncate max-w-[60%]">{m.titulo}</span>
                                                                            <button
                                                                                onClick={() => handleGenerateAnamneseLink(m.id)}
                                                                                className="px-2 py-0.5 rounded bg-destaque/10 hover:bg-destaque/20 text-destaque-texto font-bold text-[8px] flex items-center gap-0.5 transition-all"
                                                                            >
                                                                                Copiar Link <ChevronRight size={8} />
                                                                            </button>
                                                                        </div>
                                                                    ))
                                                                )}
                                                            </div>
                                                        </div>}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* TABA: GALERIA EVOLUTIVA */}
                                    {activeTab === 'galeria' && (
                                        <div className="space-y-6 animate-fade-in h-full overflow-y-auto pr-1 text-[11px]">
                                            {/* Antes / Depois Comparer Trigger Panel */}
                                            {midias.filter(m => m.tipo === 'imagem').length >= 2 && (
                                                <div className="bg-white/5 p-4 rounded-3xl border dark:border-white/10 flex flex-col md:flex-row gap-4 justify-between items-center">
                                                    <div className="text-left">
                                                        <h4 className="font-bold text-xs text-principal dark:text-white">Comparador de Evolução Antes & Depois 📸</h4>
                                                        <p className="text-[10px] text-apagado mt-1">Selecione duas fotos da paciente para visualizar a transição e comparar o resultado clínico.</p>
                                                    </div>
                                                    <div className="flex gap-2 w-full md:w-auto">
                                                        <select 
                                                            value={antesFoto}
                                                            onChange={e => setAntesFoto(e.target.value)}
                                                            className="input-field py-1.5 text-[10px] bg-white dark:bg-white/5 cursor-pointer max-w-[150px]"
                                                        >
                                                            <option value="">Antes...</option>
                                                            {midias.filter(m => m.tipo === 'imagem').map(p => (
                                                                <option key={p.id} value={p.url}>{p.titulo || new Date(p.createdAt).toLocaleDateString('pt-BR')}</option>
                                                            ))}
                                                        </select>
                                                        <select 
                                                            value={depoisFoto}
                                                            onChange={e => setDepoisFoto(e.target.value)}
                                                            className="input-field py-1.5 text-[10px] bg-white dark:bg-white/5 cursor-pointer max-w-[150px]"
                                                        >
                                                            <option value="">Depois...</option>
                                                            {midias.filter(m => m.tipo === 'imagem').map(p => (
                                                                <option key={p.id} value={p.url}>{p.titulo || new Date(p.createdAt).toLocaleDateString('pt-BR')}</option>
                                                            ))}
                                                        </select>
                                                        <button 
                                                            onClick={() => {
                                                                if (!antesFoto || !depoisFoto) return alert('Por favor, selecione as fotos do Antes e Depois.')
                                                                setShowComparador(true)
                                                            }}
                                                            className="px-3 py-1.5 rounded-xl bg-destaque-fundo hover:bg-destaque-escuro text-white font-bold text-[10px] flex items-center gap-1 transition-all disabled:opacity-50 cursor-pointer"
                                                            disabled={!antesFoto || !depoisFoto}
                                                        >
                                                            <Sliders size={12} /> Comparar
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Upload Buttons */}
                                            <div className="flex justify-between items-center">
                                                <h3 className="font-bold text-principal dark:text-white text-xs">Galeria de Mídias e Fotos</h3>
                                                <div className="flex gap-2">
                                                    <input 
                                                        type="file" 
                                                        accept="image/*" 
                                                        className="hidden" 
                                                        ref={fileInputDirectRef} 
                                                        onChange={handleDirectPhotoUpload} 
                                                    />
                                                    <button
                                                        onClick={() => fileInputDirectRef.current?.click()}
                                                        className="px-2.5 py-1.5 rounded-xl bg-white/5 border hover:bg-white/10 text-apagado font-bold text-[10px] flex items-center gap-1 transition-all cursor-pointer"
                                                    >
                                                        <Upload size={11} /> Upload Foto Direto
                                                    </button>
                                                    <button
                                                        onClick={() => setShowImageAnnotator(true)}
                                                        className="px-2.5 py-1.5 rounded-xl bg-forte hover:bg-forte-claro text-white font-bold text-[10px] flex items-center gap-1 transition-all cursor-pointer"
                                                    >
                                                        <ImageIcon size={11} /> Nova Foto c/ Anotação
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Media List grouped by Session Date */}
                                            {midias.filter(m => m.tipo === 'imagem').length === 0 ? (
                                                <div className="p-12 text-center bg-gray-50 dark:bg-white/5 rounded-3xl border">
                                                    <ImageIcon size={32} className="mx-auto text-apagado mb-2 opacity-40" />
                                                    <p className="text-apagado">Nenhuma foto ou anotação registrada ainda para este paciente.</p>
                                                </div>
                                            ) : (
                                                <div className="space-y-6">
                                                    {Object.entries(
                                                        midias.filter(m => m.tipo === 'imagem').reduce((acc: Record<string, any[]>, midia) => {
                                                            const dateStr = new Date(midia.createdAt).toLocaleDateString('pt-BR')
                                                            if (!acc[dateStr]) acc[dateStr] = []
                                                            acc[dateStr].push(midia)
                                                            return acc
                                                        }, {})
                                                    ).map(([dateStr, sessionMidias]: any) => (
                                                        <div key={dateStr} className="space-y-2 text-left">
                                                            <h4 className="font-bold text-[10px] uppercase text-apagado border-b dark:border-white/5 pb-1">Sessão: {dateStr}</h4>
                                                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                                                {sessionMidias.map((midia: any) => (
                                                                    <div key={midia.id} className="relative group rounded-2xl overflow-hidden border dark:border-white/10 aspect-square bg-gray-100 dark:bg-escuro">
                                                                        <img 
                                                                            src={midia.url} 
                                                                            alt={midia.titulo || 'Mídia do paciente'} 
                                                                            className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                                                        />
                                                                        <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/90 to-transparent flex flex-col justify-end text-left">
                                                                            <p className="text-white font-bold text-[9px] truncate">{midia.titulo || 'Sem título'}</p>
                                                                            {midia.anotacoes && (
                                                                                <p className="text-white/60 text-[7px] truncate italic mt-0.5">{midia.anotacoes}</p>
                                                                            )}
                                                                            <div className="flex gap-2 mt-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                                                                <button 
                                                                                    onClick={() => setAntesFoto(midia.url)}
                                                                                    className="text-[8px] bg-white text-black font-bold px-1.5 py-0.5 rounded hover:bg-suave-2"
                                                                                >
                                                                                    Antes
                                                                                </button>
                                                                                <button 
                                                                                    onClick={() => setDepoisFoto(midia.url)}
                                                                                    className="text-[8px] bg-destaque-fundo text-white font-bold px-1.5 py-0.5 rounded hover:bg-destaque-escuro"
                                                                                >
                                                                                    Depois
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* TABA: DOCUMENTOS & TERMOS */}
                                    {activeTab === 'documentos' && (
                                        <div className="space-y-6 animate-fade-in h-full overflow-y-auto pr-1 text-[11px]">
                                            {/* Upload manual receipts form */}
                                            <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-3xl border dark:border-white/10 space-y-4">
                                                <h4 className="font-bold text-xs text-principal dark:text-white uppercase text-left">Anexar Comprovante ou Documento Manual</h4>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end text-left">
                                                    <div>
                                                        <label className="block text-apagado mb-1">Título do Documento:</label>
                                                        <input 
                                                            type="text"
                                                            value={comprovanteTitulo}
                                                            onChange={e => setComprovanteTitulo(e.target.value)}
                                                            placeholder="Ex: Comprovante Pix Procedimento X"
                                                            className="input-field py-1.5 text-[10px]"
                                                        />
                                                    </div>
                                                    <div className="flex gap-2">
                                                        <label className="flex-1">
                                                            <input 
                                                                type="file" 
                                                                accept=".pdf,image/*" 
                                                                className="hidden" 
                                                                onChange={handleUploadDocumento}
                                                            />
                                                            <div className="w-full btn-secondary py-2 text-[10px] text-center flex items-center justify-center gap-1.5 cursor-pointer">
                                                                <Upload size={12} /> {uploadingComprovante ? 'Processando...' : 'Selecionar e Enviar'}
                                                            </div>
                                                        </label>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Fichas de Anamnese Assinadas (Digital Terms) */}
                                            {basico ? <AnamneseTrancada /> : <div className="space-y-3">
                                                <h3 className="font-bold text-principal dark:text-white text-xs flex items-center gap-1 text-left">
                                                    <FileCheck size={14} className="text-green-500" /> Fichas e Termos Jurídicos Assinados Digitalmente
                                                </h3>
                                                
                                                {fichas.length === 0 ? (
                                                    <div className="p-8 text-center bg-gray-50 dark:bg-white/5 rounded-3xl border">
                                                        <FileText size={24} className="mx-auto text-apagado mb-2 opacity-40" />
                                                        <p className="text-apagado">Nenhum termo de consentimento assinado digitalmente.</p>
                                                    </div>
                                                ) : (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                        {fichas.map(ficha => (
                                                            <div 
                                                                key={ficha.id} 
                                                                className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 flex items-center justify-between hover:border-destaque transition-all cursor-pointer"
                                                                onClick={() => setSelectedFicha(ficha)}
                                                            >
                                                                <div className="flex items-center gap-3">
                                                                    <div className="p-2 bg-green-500/10 rounded-xl text-green-500">
                                                                        <ShieldCheck size={16} />
                                                                    </div>
                                                                    <div className="text-left">
                                                                        <h4 className="font-bold text-principal dark:text-gray-200 text-xs">{ficha.titulo}</h4>
                                                                        <p className="text-[9px] text-apagado mt-0.5 font-mono">Assinado em {new Date(ficha.dataAssinatura).toLocaleDateString('pt-BR')}</p>
                                                                    </div>
                                                                </div>
                                                                <ChevronRight size={14} className="text-apagado" />
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>}

                                            {/* Comprovantes e Documentos Manuais */}
                                            <div className="space-y-3 pt-4 border-t dark:border-white/5">
                                                <h3 className="font-bold text-principal dark:text-white text-xs flex items-center gap-1 text-left">
                                                    <FileText size={14} className="text-destaque-texto" /> Comprovantes de Pagamento e Documentos Manuais
                                                </h3>
                                                
                                                {midias.filter(m => m.tipo === 'comprovante' || m.tipo === 'documento').length === 0 ? (
                                                    <div className="p-8 text-center bg-gray-50 dark:bg-white/5 rounded-3xl border">
                                                        <FileText size={24} className="mx-auto text-apagado mb-2 opacity-40" />
                                                        <p className="text-apagado">Nenhum comprovante ou documento anexado manualmente.</p>
                                                    </div>
                                                ) : (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                        {midias.filter(m => m.tipo === 'comprovante' || m.tipo === 'documento').map(midia => (
                                                            <div 
                                                                key={midia.id} 
                                                                className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 flex items-center justify-between hover:border-destaque transition-all cursor-pointer"
                                                                onClick={() => window.open(midia.url, '_blank')}
                                                            >
                                                                <div className="flex items-center gap-3">
                                                                    <div className="p-2 bg-destaque/10 rounded-xl text-destaque-texto">
                                                                        <FileText size={16} />
                                                                    </div>
                                                                    <div className="text-left">
                                                                        <h4 className="font-bold text-principal dark:text-gray-200 text-xs truncate max-w-[180px]">{midia.titulo || 'Comprovante/Anexo'}</h4>
                                                                        <p className="text-[9px] text-apagado mt-0.5">Enviado em {new Date(midia.createdAt).toLocaleDateString('pt-BR')}</p>
                                                                    </div>
                                                                </div>
                                                                <Download size={14} className="text-apagado hover:text-destaque-texto" />
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* TABA: CHAT WHATSAPP */}
                                    {activeTab === 'chat' && (
                                        <div className={`space-y-4 animate-fade-in flex flex-col text-[11px] ${activeContato?.emTriagem ? 'max-h-[80vh] overflow-y-auto pr-1' : 'h-[60vh] overflow-hidden'}`}>
                                            {/* Triage card */}
                                            {activeContato?.emTriagem && (
                                                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3 flex-shrink-0 text-left">
                                                    <div className="flex justify-between items-start">
                                                        <h4 className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 text-[10px] uppercase tracking-wider">
                                                            <AlertCircle size={12} /> Aguardando Ação da Dona (Triagem de Mídia)
                                                        </h4>
                                                    </div>
                                                    
                                                    <p className="text-[10px] text-gray-600 dark:text-gray-400 leading-snug">
                                                        Enquanto você não decidir, a IARA continua atendendo a cliente, mas sobre as fotos só diz que você está analisando.
                                                        Você recebe um lembrete a cada 15 minutos, no horário da clínica.
                                                    </p>
                                                    {midiasTriagemIncompleta && (
                                                        <p className="text-[10px] text-amber-700 dark:text-amber-400">
                                                            Não consegui carregar as fotos desta triagem agora. Veja na aba Galeria Evolutiva.
                                                        </p>
                                                    )}
                                                    {midiasTriagem.length > 0 && activeContato && (
                                                        <QuadroTriagem
                                                            key={activeContato.id}
                                                            contatoId={activeContato.id}
                                                            nomeCliente={activeContato.nome || ''}
                                                            midias={midiasTriagem}
                                                            marcarAcao={() => { versaoTriagemRef.current++ }}
                                                            aoEnviar={(r) => {
                                                                avisarRestantes(r.restantes)
                                                                loadChatHistory(activeContato.telefone)
                                                                loadContatoDetails(activeContato, 'chat')
                                                            }}
                                                        />
                                                    )}

                                                    {aprovacao && (
                                                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                                                            <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                                                <Calendar size={10} /> Confirme o horário combinado
                                                            </p>
                                                            <p className="text-[9px] text-apagado leading-relaxed">
                                                                A IARA leu a conversa e preencheu o que a cliente pediu. Confira e ajuste se precisar —
                                                                ao confirmar, o horário entra na agenda e a cliente recebe a confirmação.
                                                            </p>
                                                            <input
                                                                value={aprovacao.procedimento}
                                                                onChange={(e) => setAprovacao({ ...aprovacao, procedimento: e.target.value })}
                                                                placeholder="Procedimento"
                                                                className="input-field text-[11px] py-1"
                                                            />
                                                            <div className="grid grid-cols-3 gap-2">
                                                                <div>
                                                                    <input
                                                                        type="date"
                                                                        value={aprovacao.data}
                                                                        onChange={(e) => setAprovacao({ ...aprovacao, data: e.target.value })}
                                                                        className="input-field text-[11px] py-1 w-full"
                                                                    />
                                                                    {/* O dia da semana por extenso: se a IARA errar a data,
                                                                        é aqui que a doutora percebe antes de confirmar. */}
                                                                    {aprovacao.data && (
                                                                        <p className="text-[9px] mt-0.5 text-apagado capitalize">
                                                                            {new Date(aprovacao.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' })}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                                <input
                                                                    type="time"
                                                                    value={aprovacao.hora}
                                                                    onChange={(e) => setAprovacao({ ...aprovacao, hora: e.target.value })}
                                                                    className="input-field text-[11px] py-1"
                                                                />
                                                                <input
                                                                    type="number"
                                                                    value={aprovacao.duracao}
                                                                    onChange={(e) => setAprovacao({ ...aprovacao, duracao: e.target.value })}
                                                                    placeholder="min"
                                                                    className="input-field text-[11px] py-1"
                                                                />
                                                            </div>
                                                            {tempoCurto && (
                                                                <div role="alertdialog" data-pergunta-tempo aria-label="Tempo do procedimento" className="rounded-xl p-3 space-y-2" style={{ border: '1px solid #F59E0B88', backgroundColor: '#F59E0B1A', color: 'var(--text-primary)' }}>
                                                                    <p className="text-[13px]">Este procedimento leva {tempoCurto.valores?.leva}. Reservar {tempoCurto.valores?.leva}?</p>
                                                                    <button type="button" autoFocus onClick={() => { setAprovacao({ ...aprovacao, duracao: String(tempoCurto.reservar) }); confirmarAgendamento({ reservar: tempoCurto.reservar }) }}
                                                                        className="w-full min-h-[44px] rounded-xl text-[13px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#FFF' }}>Reservar {tempoCurto.valores?.leva}</button>
                                                                    <button type="button" onClick={() => confirmarAgendamento({ manter: tempoCurto.chave })}
                                                                        className="w-full min-h-[44px] rounded-xl text-[13px] font-semibold cursor-pointer" style={{ border: '1px solid var(--border-default)' }}>Manter {tempoCurto.valores?.fica}</button>
                                                                </div>
                                                            )}
                                                            <div className="flex gap-2 justify-end">
                                                                <button
                                                                    onClick={() => setAprovacao(null)}
                                                                    disabled={triageLoading}
                                                                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-apagado font-bold text-[9px] transition-all cursor-pointer"
                                                                >
                                                                    Cancelar
                                                                </button>
                                                                <button
                                                                    onClick={() => confirmarAgendamento()}
                                                                    disabled={triageLoading}
                                                                    className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-[9px] flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50"
                                                                >
                                                                    {triageLoading
                                                                        ? <Loader2 size={10} className="animate-spin" />
                                                                        : <CheckCircle2 size={10} />} Confirmar e avisar a cliente
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Sem fotos na lista (documento antigo, falha ao carregar): instrução por texto, como antes */}
                                                    {midiasTriagem.length === 0 && (
                                                        <div className="space-y-2">
                                                            <textarea
                                                                value={triageInput}
                                                                onChange={(e) => setTriageInput(e.target.value)}
                                                                placeholder="Escreva a resposta ou instrução (ex: 'Diz que tá ótimo e que pode agendar o retorno'). A IARA vai formatar de forma carinhosa no tom da clínica."
                                                                className="input-field text-[11px] h-12 w-full"
                                                            />
                                                            <div className="flex justify-end">
                                                                <button
                                                                    onClick={() => handleTriageAction('responder')}
                                                                    disabled={triageLoading || !triageInput.trim()}
                                                                    className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-[9px] flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50"
                                                                >
                                                                    {triageLoading ? <Loader2 size={10} className="animate-spin" /> : <Send size={10} />} Enviar via IARA
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Outras saídas — cada uma explica o que acontece (pedido do Rafael, 03/10) */}
                                                    <div className="pt-2 border-t border-amber-500/20 space-y-1">
                                                        <p className="text-[9px] font-bold uppercase tracking-wider text-apagado">Ou escolha uma destas opções</p>
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                            <OpcaoTriagem
                                                                onClick={() => handleTriageAction('lembrar', 30)}
                                                                disabled={triageLoading}
                                                                icone={<Clock size={10} />}
                                                                titulo="Me lembre em 30 min"
                                                                explicacao="A cliente recebe: 'a Doutora está em atendimento agora, mas logo volta a falar com você'. Você recebe outro lembrete no WhatsApp em 30 minutos. A IARA segue atendendo, sem falar da foto."
                                                            />
                                                            <OpcaoTriagem
                                                                onClick={() => handleTriageAction('nada')}
                                                                disabled={triageLoading}
                                                                icone={<X size={10} />}
                                                                titulo="Não fazer nada"
                                                                explicacao="Nada é enviado à cliente. As fotos saem da lista e os lembretes param."
                                                            />
                                                            <OpcaoTriagem
                                                                onClick={() => handleTriageAction('assumir')}
                                                                disabled={triageLoading}
                                                                icone={<User size={10} />}
                                                                titulo="Deixa que eu assumo"
                                                                explicacao="A cliente recebe: 'a Doutora vai assumir o seu atendimento'. A IARA pausa e você fica responsável. Se a cliente mandar qualquer coisa nas próximas 3 horas, a IARA não responde."
                                                            />
                                                            <OpcaoTriagem
                                                                onClick={abrirAprovacao}
                                                                disabled={triageLoading || buscandoSugestao}
                                                                carregando={buscandoSugestao}
                                                                icone={<CheckCircle2 size={10} />}
                                                                titulo='Pode agendar ("exclusivo para comprovante de pagamento")'
                                                                explicacao="Use só quando a foto for o comprovante do sinal. A IARA sugere o horário combinado, você confere e ela confirma com a cliente."
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Chat messaging window */}
                                            <div ref={chatBoxRef} className={`overflow-y-auto p-4 bg-gray-50 dark:bg-escuro/50 rounded-2xl border space-y-3 flex flex-col min-h-[200px] ${activeContato?.emTriagem ? 'h-[45vh] flex-shrink-0' : 'flex-1'}`}>
                                                {chatLoading ? (
                                                    <div className="flex flex-col items-center justify-center h-full">
                                                        <Loader2 size={16} className="animate-spin text-destaque-texto mb-2" />
                                                        <p className="text-[9px] text-apagado font-mono">Buscando histórico...</p>
                                                    </div>
                                                ) : chatMessages.length === 0 ? (
                                                    <div className="text-center py-12 flex-1 flex flex-col justify-center">
                                                        <MessageCircle size={20} className="text-apagado mx-auto mb-2 opacity-50" />
                                                        <p className="text-[10px] text-apagado">Nenhuma conversa registrada com esta cliente ainda.</p>
                                                    </div>
                                                ) : (
                                                    chatMessages.map(m => {
                                                        const isUser = m.role === 'user'
                                                        // Avaliação da doutora: só a clínica vê, a cliente não recebeu
                                                        if (m.role === 'nota') {
                                                            return (
                                                                <div key={m.id} className="self-center max-w-[90%] p-2.5 rounded-xl text-[10px] leading-relaxed bg-amber-500/10 border border-dashed border-amber-500/40 text-amber-800 dark:text-amber-300">
                                                                    <p className="font-bold mb-0.5">📝 Nota interna da Doutora (a cliente não vê)</p>
                                                                    <p className="whitespace-pre-wrap">{m.content.replace(/^\[NOTA INTERNA[^\]]*\]\n?/, '')}</p>
                                                                </div>
                                                            )
                                                        }
                                                        return (
                                                            <div 
                                                                key={m.id}
                                                                className={`max-w-[80%] p-3 rounded-2xl text-[11px] leading-relaxed ${
                                                                    isUser
                                                                        ? 'bg-white dark:bg-white/5 text-principal dark:text-white border self-start'
                                                                        : 'bg-destaque-fundo text-white self-end font-medium shadow-sm'
                                                                }`}
                                                            >
                                                                {m.midia && <MidiaNaConversa {...m.midia} />}
                                                                {m.content && <p className="text-left">{m.content}</p>}
                                                                {m.audioUrl && (
                                                                    <audio controls src={m.audioUrl} className="mt-2 max-w-full h-8 outline-none" />
                                                                )}
                                                                <p className="text-[8px] text-right mt-1 opacity-70 font-mono">
                                                                    {new Date(m.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                                                </p>
                                                            </div>
                                                        )
                                                    })
                                                )}
                                                <div ref={messagesEndRef} />
                                            </div>

                                            {/* Chat send box */}
                                            <div className="space-y-2 flex-shrink-0 text-left">
                                                <div className="flex gap-2">
                                                    <input 
                                                        type="text" 
                                                        value={chatInput}
                                                        onChange={(e) => setChatInput(e.target.value)}
                                                        onKeyDown={(e) => e.key === 'Enter' && handleSendImmediateMessage()}
                                                        placeholder="Digite uma mensagem para disparar agora no WhatsApp..."
                                                        className="input-field flex-1 py-2 text-[11px]"
                                                    />
                                                    <button 
                                                        onClick={handleSendImmediateMessage}
                                                        disabled={sendingMsg}
                                                        className="p-2.5 rounded-xl bg-forte hover:bg-forte-claro text-white transition-all disabled:opacity-50 cursor-pointer"
                                                    >
                                                        {sendingMsg ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                                                    </button>
                                                </div>

                                                <EscolhaDeIdioma valor={idiomaEnvio} onChange={setIdiomaEnvio} rotulo="Idioma da mensagem" className="max-w-xs" />
                                                <BotaoTraduzir texto={chatInput} para={idiomaEnvio} onTexto={setChatInput} />

                                                {/* Button to show scheduler */}
                                                <p className="text-[9px] text-gray-500 dark:text-gray-400 leading-snug">
                                                    (Ao mandar por aqui, a IARA pausa o atendimento desta cliente por 3 horas, porque houve intervenção humana.)
                                                </p>

                                                <button 
                                                    onClick={() => setShowScheduler(!showScheduler)}
                                                    className="text-[10px] text-destaque-texto hover:underline font-bold flex items-center gap-1"
                                                >
                                                    <Clock size={11} /> Programar Mensagem Futura
                                                </button>

                                                {showScheduler && (
                                                    <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-2xl border space-y-3 animate-fade-in" style={{ borderColor: 'var(--border-default)' }}>
                                                        <h4 className="font-bold text-[10px] text-principal dark:text-white uppercase">Programar Lembrete / Mensagem</h4>
                                                        <p className="text-[9px] text-gray-500 dark:text-gray-400 leading-snug">
                                                            (Quando a mensagem programada sair, a IARA pausa o atendimento desta cliente por 3 horas, porque houve intervenção humana.)
                                                        </p>
                                                        <div className="grid grid-cols-1 gap-2">
                                                            <div>
                                                                <label className="block text-apagado mb-1">Data e Hora de Disparo:</label>
                                                                <input 
                                                                    type="datetime-local" 
                                                                    value={schedDate}
                                                                    onChange={(e) => setSchedDate(e.target.value)}
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-apagado mb-1">Mensagem WhatsApp:</label>
                                                                <textarea 
                                                                    value={schedMsg}
                                                                    onChange={(e) => setSchedMsg(e.target.value)}
                                                                    rows={2}
                                                                    className="input-field text-[10px]"
                                                                    placeholder="Mensagem agendada..."
                                                                />
                                                                <div className="mt-1.5 space-y-1.5">
                                                                    <EscolhaDeIdioma valor={idiomaEnvio} onChange={setIdiomaEnvio} rotulo="Idioma da mensagem" />
                                                                    <BotaoTraduzir texto={schedMsg} para={idiomaEnvio} onTexto={setSchedMsg} />
                                                                </div>
                                                            </div>
                                                        </div>
                                                        {erroSched && <p role="alert" className="text-[10px] text-red-500">{erroSched}</p>}
                                                        <div className="flex justify-end gap-2">
                                                            <button onClick={() => setShowScheduler(false)} className="btn-secondary py-1 px-3 text-[10px]">
                                                                Cancelar
                                                            </button>
                                                            <button 
                                                                onClick={handleScheduleMessage}
                                                                disabled={scheduling}
                                                                className="btn-primary py-1 px-3 text-[10px] flex items-center gap-1"
                                                            >
                                                                {scheduling ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />} Programar
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* TABA: FINANCEIRO & PACÔTES */}
                                    {activeTab === 'financeiro' && (
                                        <div className="space-y-6 animate-fade-in h-full overflow-y-auto pr-1 text-[11px]">
                                            {/* Pacotes Tracker Section */}
                                            <div className="p-4 bg-destaque/5 rounded-3xl border border-destaque/20 space-y-4 text-left">
                                                <div className="flex justify-between items-center">
                                                    <h3 className="font-bold text-principal dark:text-destaque-texto text-xs flex items-center gap-1.5 uppercase tracking-wider">
                                                        <Layers size={14} className="text-destaque-texto" /> Controle de Pacotes (Sessões)
                                                    </h3>
                                                    <button
                                                        onClick={() => setShowAddPacote(!showAddPacote)}
                                                        className="px-2.5 py-1 rounded-xl bg-destaque/10 hover:bg-destaque/20 text-destaque-texto font-bold text-[9px] flex items-center gap-1 transition-all cursor-pointer"
                                                    >
                                                        <Plus size={10} /> {showAddPacote ? 'Fechar Form' : 'Contratar Pacote'}
                                                    </button>
                                                </div>

                                                {showAddPacote && (
                                                    <div className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 space-y-3 animate-fade-in text-left">
                                                        <h4 className="font-bold text-[9px] uppercase text-apagado">Adicionar Pacote Contratado</h4>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                            <div>
                                                                <label className="block text-apagado mb-1">Nome do Pacote:</label>
                                                                <input 
                                                                    type="text"
                                                                    value={novoPacoteNome}
                                                                    onChange={e => setNovoPacoteNome(e.target.value)}
                                                                    placeholder="Ex: Pacote de Micropigmentação 5x"
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-apagado mb-1">Total de Sessões:</label>
                                                                <input 
                                                                    type="number"
                                                                    value={novoPacoteSessoes}
                                                                    onChange={e => setNovoPacoteSessoes(Number(e.target.value))}
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-apagado mb-1">Valor do Pacote{moeda && ` (${moeda})`}:</label>
                                                                <input 
                                                                    type="number"
                                                                    value={novoPacoteValor}
                                                                    onChange={e => setNovoPacoteValor(e.target.value)}
                                                                    placeholder="Ex: 1500.00"
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="flex justify-end gap-2">
                                                            <button onClick={() => setShowAddPacote(false)} className="btn-secondary py-1 px-3 text-[10px]">
                                                                Cancelar
                                                            </button>
                                                            <button 
                                                                onClick={handleAddPacote}
                                                                disabled={savingPacote || !novoPacoteNome.trim()}
                                                                className="btn-primary py-1 px-3 text-[10px] flex items-center gap-1"
                                                            >
                                                                {savingPacote ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />} Adicionar Pacote
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* List active packages */}
                                                {pacotes.length === 0 ? (
                                                    <p className="text-apagado italic text-center py-2">Nenhum pacote contratado no momento.</p>
                                                ) : (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        {pacotes.map((p: any) => {
                                                            const progressPercent = Math.min((p.sessoesConcluidas / p.totalSessoes) * 100, 100)
                                                            const isConcluido = p.status === 'concluido' || p.sessoesConcluidas >= p.totalSessoes
                                                            
                                                            return (
                                                                <div 
                                                                    key={p.id} 
                                                                    className="p-3 bg-white dark:bg-white/5 rounded-2xl border dark:border-white/10 flex flex-col justify-between space-y-3"
                                                                >
                                                                    <div className="flex justify-between items-start">
                                                                        <div className="text-left">
                                                                            <h4 className="font-bold text-principal dark:text-gray-200 text-xs">{p.nome}</h4>
                                                                            <p className="text-[9px] text-apagado mt-0.5">Adquirido em {new Date(p.dataCompra).toLocaleDateString('pt-BR')} por {dinheiro(Number(p.valor || 0))}</p>
                                                                        </div>
                                                                        <span className={`badge text-[8px] px-1.5 py-0.5 uppercase font-bold ${
                                                                            isConcluido 
                                                                                ? 'bg-green-500/10 text-green-500' 
                                                                                : 'bg-destaque/10 text-destaque-texto'
                                                                        }`}>
                                                                            {isConcluido ? 'Concluído' : 'Ativo'}
                                                                        </span>
                                                                    </div>

                                                                    <div className="space-y-1 text-left">
                                                                        <div className="flex justify-between text-[9px] font-semibold text-apagado">
                                                                            <span>Progresso: {p.sessoesConcluidas} de {p.totalSessoes} sessões</span>
                                                                            <span>{Math.round(progressPercent)}%</span>
                                                                        </div>
                                                                        <div className="w-full h-1.5 bg-gray-100 dark:bg-white/5 rounded-full overflow-hidden">
                                                                            <div 
                                                                                className="h-full bg-gradient-to-r from-destaque-fundo to-destaque-escuro rounded-full transition-all duration-300"
                                                                                style={{ width: `${progressPercent}%` }}
                                                                            />
                                                                        </div>
                                                                    </div>

                                                                    {!isConcluido && (
                                                                        <button
                                                                            onClick={() => handleDarBaixaSessao(p.id)}
                                                                            className="w-full py-1.5 rounded-xl bg-destaque-fundo hover:bg-destaque-escuro text-white font-bold text-[9px] flex items-center justify-center gap-1 transition-all cursor-pointer active:scale-95"
                                                                        >
                                                                            <CheckCircle2 size={11} /> Realizar Baixa em 1 Sessão
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )
                                                        })}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Procedures Histórico and Manual Logging */}
                                            <div className="space-y-4 pt-2 text-left">
                                                <div className="flex justify-between items-center">
                                                    <h3 className="font-bold text-principal dark:text-white text-xs">Procedimentos e Pagamentos Mapeados</h3>
                                                    <button
                                                        onClick={() => setShowAddProc(!showAddProc)}
                                                        className="px-2.5 py-1 rounded-xl bg-forte hover:bg-forte-claro text-white font-bold text-[9px] flex items-center gap-1 transition-all cursor-pointer"
                                                    >
                                                        <Plus size={10} /> Registrar Procedimento Concluído
                                                    </button>
                                                </div>

                                                {showAddProc && (
                                                    <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-2xl border space-y-3 animate-fade-in" style={{ borderColor: 'var(--border-default)' }}>
                                                        <h4 className="font-bold text-principal dark:text-white text-[10px] uppercase">{t('Anotar um procedimento feito')}</h4>
                                                        <div className="grid grid-cols-2 gap-3">
                                                            <div>
                                                                <label className="block text-apagado mb-1">Procedimento:</label>
                                                                <input 
                                                                    type="text"
                                                                    value={procNome}
                                                                    onChange={(e) => setProcNome(e.target.value)}
                                                                    placeholder="Ex: Micropigmentação"
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-apagado mb-1">Valor{moeda && ` (${moeda})`}:</label>
                                                                <input 
                                                                    type="number"
                                                                    value={procValor}
                                                                    onChange={(e) => setProcValor(e.target.value)}
                                                                    placeholder="450.00"
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-3">
                                                            <div>
                                                                <label className="block text-apagado mb-1">Data:</label>
                                                                <input 
                                                                    type="date"
                                                                    value={procData}
                                                                    onChange={(e) => setProcData(e.target.value)}
                                                                    className="input-field py-1 text-[10px]"
                                                                />
                                                            </div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-apagado mb-1">Observações Médicas:</label>
                                                            <textarea 
                                                                value={procObs}
                                                                onChange={(e) => setProcObs(e.target.value)}
                                                                rows={2}
                                                                className="input-field text-[10px]"
                                                                placeholder="Anotações de cicatrização, pigmento usado..."
                                                            />
                                                        </div>
                                                        <div className="flex justify-end gap-2 pt-2">
                                                            <button onClick={() => setShowAddProc(false)} className="btn-secondary py-1 px-3 text-[10px]">
                                                                Cancelar
                                                            </button>
                                                            <button 
                                                                onClick={handleAddProcedure}
                                                                disabled={addingProc}
                                                                className="btn-primary py-1 px-3 text-[10px] flex items-center gap-1"
                                                            >
                                                                {addingProc ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />} Gravar
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Render Timeline Procedures */}
                                                {timeline.filter(e => e.tipo === 'procedimento').length === 0 ? (
                                                    <div className="p-8 text-center bg-gray-50 dark:bg-white/5 rounded-2xl border">
                                                        <p className="text-apagado">{t('Nenhum procedimento anotado para esta cliente.')}</p>
                                                    </div>
                                                ) : (
                                                    <div className="relative pl-6 space-y-6 max-h-[300px] overflow-y-auto pr-1">
                                                        <div className="absolute left-2.5 top-2 bottom-2 w-0.5 bg-gray-200 dark:bg-white/10" />

                                                        {timeline.filter(e => e.tipo === 'procedimento').map(event => {
                                                            const dateFormatted = new Date(event.data).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', ...(event.hora ? { timeZone: 'UTC' } : {}) }) + (event.hora && !event.semHora ? `, às ${event.hora}` : '')
                                                            
                                                            return (
                                                                <div key={event.id} className="relative space-y-1 text-left">
                                                                    <div className="absolute -left-6 top-1.5 w-5 h-5 rounded-full flex items-center justify-center border shadow bg-forte border-forte text-white text-[9px]">
                                                                        <Calendar size={10} />
                                                                    </div>

                                                                    <div className="flex justify-between items-start">
                                                                        <h4 className="font-bold text-principal dark:text-white text-xs">{event.titulo}</h4>
                                                                        <span className="text-[9px] text-apagado font-mono">{dateFormatted}</span>
                                                                    </div>
                                                                    <p className="text-[10px] text-secundario leading-relaxed">{event.detalhes}</p>
                                                                    {frasesDaConta(t, dinheiro, { ...event, gravado: event.valor }).map(linha => <p key={linha} data-conta className="text-[14px] font-bold text-destaque-texto">{linha}</p>)}
                                                                </div>
                                                            )
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            , document.body)}

            {showComparador && createPortal(
                <PhotoComparer 
                    antes={antesFoto}
                    depois={depoisFoto}
                    onClose={() => {
                        setShowComparador(false)
                        setAntesFoto('')
                        setDepoisFoto('')
                    }}
                />
            , document.body)}

            {/* MODALS */}
            {cadastro && createPortal(
                <CadastroDaCliente
                    cliente={cadastro === 'esta' ? activeContato : null}
                    ddi={casa.ddi}
                    onFechar={() => setCadastro(null)}
                    onSalvo={(mudou, { horarios: foram, ficam, calendarioFicou, anotacaoFicou }) => {
                        if (cadastro === 'esta') {
                            setActiveContato(a => (a ? { ...a, ...mudou } : a))
                            setRecado(['Cadastro corrigido.',
                                foram && (foram === 1 ? 'O próximo horário dela passou para o número novo.' : `Os ${foram} próximos horários dela passaram para o número novo.`),
                                ficam?.length && `O número antigo continua nos horários de ${ficam.join(', ')}.`,
                                calendarioFicou && 'O Google/Apple Agenda não atualizou: troque o telefone por lá.',
                                anotacaoFicou && t('Salvei o número, mas as anotações da agenda não acompanharam. Confira a alergia dela.')].filter(Boolean).join(' '))
                        }
                        setCadastro(null)
                        loadContatos()
                    }}
                />
            , document.body)}
            {junto && <Faixa key={junto.texto} ruim={junto.ruim} fica data-junto aoFechar={() => setJunto(null)}>
                <p>{t(junto.texto)}</p>
                {junto.id && <button type="button" data-desfazer-juntou className="underline min-h-[44px] font-semibold cursor-pointer" disabled={juntando} onClick={() => separarPessoa(junto.id!, { nome: junto.nome || '', outro: junto.outro || '' })}>{t('Desfazer')}</button>}
            </Faixa>}
            {pessoa && <PessoaDaAgenda pessoa={pessoa} fuso={casa.fuso} moeda={casa.moeda} juntando={juntando} onJuntar={() => juntarPessoa(pessoa)} onFechar={() => setPessoa(null)} onAbrirFicha={id => {
                const dona = contatos.find(c => c.id === id)
                setPessoa(null)
                loadContatoDetails(dona ?? { ...pessoa.ficha, tags: [] } as unknown as Contato)
            }} onAnotou={notas => {
                // Fechou enquanto salvava: não abre de novo.
                setPessoa(p => p && p.horarios[0]?.id === pessoa.horarios[0].id ? { ...p, notas } : p)
                setDaAgenda(l => l.map(p => p.horarios[0]?.id === pessoa.horarios[0].id ? { ...p, notas } : p))
            }} />}
            {showImageAnnotator && createPortal(
                <ImageAnnotator 
                    onClose={() => setShowImageAnnotator(false)}
                    onSave={handleSaveMedia}
                />
            , document.body)}

            {selectedFicha && createPortal(
                <CertificadoAssinatura 
                    ficha={selectedFicha}
                    onClose={() => setSelectedFicha(null)}
                />
            , document.body)}
        </div></SomentePro>
    )
}

function PhotoComparer({ antes, depois, onClose }: { antes: string; depois: string; onClose: () => void }) {
    const [sliderPos, setSliderPos] = useState(50)
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 text-[11px]">
            <div className="relative w-full max-w-4xl bg-gray-950 rounded-3xl overflow-hidden border border-white/10 flex flex-col shadow-2xl animate-scale-in">
                <div className="p-4 border-b border-white/10 flex justify-between items-center text-white">
                    <h3 className="font-bold text-sm">Comparador Antes & Depois 📸</h3>
                    <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10 text-apagado hover:text-white transition-all cursor-pointer">
                        <X size={18} />
                    </button>
                </div>
                
                {/* Drag / Slide Area */}
                <div className="relative flex-1 aspect-video md:aspect-[16/10] bg-black select-none overflow-hidden max-h-[70vh]">
                    {/* Before Image (Left / Base) */}
                    <img 
                        src={antes} 
                        alt="Antes" 
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    />
                    <div className="absolute top-4 left-4 bg-black/60 text-white font-bold px-2 py-1 rounded-lg z-20 text-[9px] uppercase tracking-wider">
                        Antes
                    </div>

                    {/* After Image (Right / Sliding overlay) */}
                    <div 
                        className="absolute inset-y-0 right-0 left-0 pointer-events-none overflow-hidden"
                        style={{ clipPath: `inset(0 0 0 ${sliderPos}%)` }}
                    >
                        <img 
                            src={depois} 
                            alt="Depois" 
                            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                            style={{ width: '100%', height: '100%' }}
                        />
                    </div>
                    <div className="absolute top-4 right-4 bg-destaque/90 text-white font-bold px-2 py-1 rounded-lg z-20 text-[9px] uppercase tracking-wider">
                        Depois
                    </div>

                    {/* Drag Line / Bar */}
                    <div 
                        className="absolute inset-y-0 w-0.5 bg-white cursor-ew-resize z-30 shadow-[0_0_10px_rgba(255,255,255,0.8)]"
                        style={{ left: `${sliderPos}%` }}
                    >
                        <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-cartao text-black flex items-center justify-center shadow-lg border border-linha font-bold text-xs select-none">
                            ↔
                        </div>
                    </div>

                    {/* Invisible Input Range Slider covering the image for easy drag logic */}
                    <input 
                        type="range" 
                        min="0" 
                        max="100" 
                        value={sliderPos}
                        onChange={(e) => setSliderPos(Number(e.target.value))}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-40"
                    />
                </div>
                
                <div className="p-3 bg-white/5 text-center text-apagado text-[10px]">
                    Arraste a barra central para comparar o resultado do procedimento.
                </div>
            </div>
        </div>
    )
}

function renderSvgTemplate(modelo: 'face' | 'corpo_frente' | 'corpo_verso') {
    switch (modelo) {
        case 'face':
            return (
                <svg viewBox="0 0 400 500" className="w-full h-full text-slate-400 dark:text-slate-600 stroke-current fill-slate-100 dark:fill-slate-900/20 stroke-[1.5]" xmlns="http://www.w3.org/2000/svg">
                    <path d="M200 50 C290 50 330 140 330 250 C330 360 280 430 200 450 C120 430 70 360 70 250 C70 140 110 50 200 50 Z" />
                    <path d="M110 95 C140 90 200 100 200 100 C200 100 260 90 290 95" />
                    <path d="M125 180 Q150 160 175 180" />
                    <path d="M135 195 Q150 185 165 195 Q150 200 135 195 Z" fill="currentColor" fillOpacity="0.1" />
                    <circle cx="150" cy="195" r="3" fill="currentColor" />
                    <path d="M225 180 Q250 160 275 180" />
                    <path d="M235 195 Q250 185 265 195 Q250 200 235 195 Z" fill="currentColor" fill-opacity="0.1" />
                    <circle cx="250" cy="195" r="3" fill="currentColor" />
                    <path d="M200 180 L200 270 Q200 280 210 280 M190 280 Q200 280 200 270" />
                    <path d="M160 330 Q200 320 240 330 Q200 350 160 330 Z" fill="currentColor" fillOpacity="0.1" />
                    <path d="M160 330 Q200 315 240 330" />
                    <path d="M175 342 Q200 355 225 342" />
                    <path d="M90 260 C90 310 120 380 200 410 C280 380 310 310 310 260" strokeDasharray="4,4" />
                    <path d="M70 200 C55 200 55 260 70 270" />
                    <path d="M330 200 C345 200 345 260 330 270" />
                </svg>
            )
        case 'corpo_frente':
            return (
                <svg viewBox="0 0 400 600" className="w-full h-full text-slate-400 dark:text-slate-600 stroke-current fill-slate-100 dark:fill-slate-900/20 stroke-[1.5]" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="200" cy="50" r="25" />
                    <path d="M190 75 L190 100 M210 75 L210 100" />
                    <path d="M140 105 C160 100 240 100 260 105 C290 110 300 130 290 180 C285 210 270 280 275 330 C270 330 250 330 250 330 C250 330 245 260 200 260 C155 260 150 330 150 330 H125 C130 280 115 210 110 180 C100 130 110 110 140 105 Z" fill="currentColor" fillOpacity="0.05" />
                    <path d="M165 170 C175 185 195 185 200 170 C205 185 225 185 235 170" />
                    <circle cx="200" cy="225" r="2" fill="currentColor" />
                    <path d="M120 110 L90 230 C85 250 90 260 95 260 C100 260 105 250 110 230 L125 150" />
                    <path d="M280 110 L310 230 C315 250 310 260 305 260 C300 260 295 250 290 230 L275 150" />
                    <path d="M150 330 C155 420 160 520 165 580 C165 590 175 590 175 580 C180 520 190 410 198 340" />
                    <path d="M250 330 C245 420 240 520 235 580 C235 590 225 590 225 580 C220 520 210 410 202 340" />
                </svg>
            )
        case 'corpo_verso':
            return (
                <svg viewBox="0 0 400 600" className="w-full h-full text-slate-400 dark:text-slate-600 stroke-current fill-slate-100 dark:fill-slate-900/20 stroke-[1.5]" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="200" cy="50" r="25" />
                    <path d="M190 75 L190 100 M210 75 L210 100" />
                    <path d="M140 105 C160 100 240 100 260 105 C290 110 300 130 290 180 C285 210 270 280 275 330 C270 330 250 330 250 330 C250 330 245 260 200 260 C155 260 150 330 150 330 H125 C130 280 115 210 110 180 C100 130 110 110 140 105 Z" fill="currentColor" fillOpacity="0.05" />
                    <path d="M200 100 L200 310" strokeDasharray="3,3" />
                    <path d="M150 130 C160 140 170 140 175 130" />
                    <path d="M250 130 C240 140 230 140 225 130" />
                    <path d="M165 330 Q200 350 200 330 Q200 350 235 330" />
                    <path d="M120 110 L90 230 C85 250 90 260 95 260 C100 260 105 250 110 230 L125 150" />
                    <path d="M280 110 L310 230 C315 250 310 260 305 260 C300 260 295 250 290 230 L275 150" />
                    <path d="M150 330 C155 420 160 520 165 580 C165 590 175 590 175 580 C180 520 190 410 198 340" />
                    <path d="M250 330 C245 420 240 520 235 580 C235 590 225 590 225 580 C220 520 210 410 202 340" />
                </svg>
            )
    }
}

// Botão de saída da triagem com a frase que explica o que acontece depois
function OpcaoTriagem({ onClick, disabled, carregando, icone, titulo, explicacao }: {
    onClick: () => void
    disabled?: boolean
    carregando?: boolean
    icone: React.ReactNode
    titulo: string
    explicacao: string
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="text-left p-2 rounded-lg border border-gray-300 dark:border-white/10 bg-white/40 dark:bg-white/5 hover:bg-white/70 dark:hover:bg-white/10 transition-all cursor-pointer disabled:opacity-50"
        >
            <span className="flex items-center gap-1 font-bold text-[10px] text-principal dark:text-white">
                {carregando ? <Loader2 size={10} className="animate-spin" /> : icone} {titulo}
            </span>
            <span className="block text-[9px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">{explicacao}</span>
        </button>
    )
}
