'use client'

import { dadoParaSinal, formasDoPais, formasDoSinal, type FormasPagamento as FormasPagamentoPais } from '@/lib/formas-pagamento'
import { lerOrientacoes, type CuidadoItem, type OrientacaoPos } from '@/lib/cuidados-pos'
import CampoWhatsapp, { separarNumero } from '@/components/CampoWhatsapp'
import { erroNoPreco, precoParaSalvar, textoDoPreco, tipoDoValor, valorInicialDoForm, type TipoValor } from '@/lib/preco-procedimento'
import { MOEDAS, PAISES_ENDERECO, simboloMoeda, buscarCidadePorCodigoPostal, codigoPostalCompleto, ddiDaClinica, localDoPais, montarEndereco, paisPorDdi, separarPaisDoEndereco, trocarPaisDoEndereco, type CodigoPais } from '@/lib/paises-endereco'
import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import AnexosProcedimento from './AnexosProcedimento'
import { useT } from '@/components/IdiomaProvider'
import DiasDaSemana, { diasQueAbrem } from '@/components/DiasDaSemana'
import FeriadosDaClinica from '@/components/FeriadosDaClinica'
import { abrirLink } from '@/components/LinkDaCliente'
import { confirmar } from '@/lib/dentro'
import NomeParaCliente from '@/components/NomeParaCliente'
import { AvisoDoSinal } from '@/components/SinalSemPagamento'
import { comCampo, doCampo, TextoEmIdiomas, soOCampo, velhasDoCampo } from '@/components/IdiomaDaPaciente'
import { traducoesDe, type Traducoes } from '@/lib/lingua'
import { calaNoDiaFechado } from '@/lib/engine/horarios'
import { diasParaGravar, pontasDaFaixa } from '@/lib/agenda/calculo'
import { Building2, Phone, Award, Save, Plus, Trash2, Edit3, QrCode, RefreshCw, Wifi, WifiOff, Loader2, Check, Clock, GraduationCap, Calendar, Tag, Package, MapPin, CreditCard, MessageSquare, Instagram, ShieldCheck, Heart, MessageSquareText, Bot } from 'lucide-react'

// ==================== Interfaces ====================

interface Procedimento {
    id: string
    nome: string
    valor: number
    desconto: number
    parcelas: string | null
    duracao: string | null
    descricao: string | null
    profissionalIds?: string[]
    profissionaisInfo?: { id: string; nome: string; tratamento: string | null }[]
    exigeSinal?: boolean
    valorSinal?: number | string | null
    valorMin?: number | null
    valorMax?: number | null
    // Só na tela: como o preço é mostrado. Vem de valor/valorMin/valorMax.
    tipoValor?: TipoValor
    valorAte?: number | string | null
    traducoes?: Traducoes
}


interface Profissional {
    id: string
    nome: string
    tratamento: string | null
    ativo: boolean
    isDono: boolean
}

interface Curso {
    id: string
    nome: string
    modalidade: string
    valor: number
    duracao: string | null
    vagas: number | null
    desconto: number
    parcelas: string | null
    descricao: string | null
    link: string | null
}

interface PromocaoProcedimento {
    procedimentoId: string
}

interface Promocao {
    id: string
    nome: string
    descricao: string | null
    instrucaoIara: string | null
    tipoDesconto: string
    valorDesconto: number
    dataInicio: string
    dataFim: string
    procedimentos: PromocaoProcedimento[]
}

interface ComboProcedimento {
    procedimentoId: string
}

interface Combo {
    id: string
    nome: string
    descricao: string | null
    valorOriginal: number
    valorCombo: number
    procedimentos: ComboProcedimento[]
}



type FormasPagamento = FormasPagamentoPais & { observacoes: string }

interface RedesSociais {
    instagram: string
    tiktok: string
    facebook: string
    site: string
}

const NAO_CARREGOU = 'Não consegui carregar o que já está gravado. Atualize a página.'

interface ClinicaData {
    configuracoes?: unknown
    sempreLigada?: boolean | null
    timezone?: string | null
    idioma?: string | null
    nome: string
    nomeClinica: string | null
    nomeAssistente: string | null
    estiloAtendimento: string | null
    whatsappClinica: string | null
    whatsappDoutora: string | null
    diferenciais: string | null
    whatsappStatus: string
    instanceName: string | null
    endereco: string | null
    // Horários
    horarioSemana: string | null
    almocoSemana: string | null
    diasFechados?: number[]
    atendeSabado: boolean | null
    horarioSabado: string | null
    almocoSabado: string | null
    atendeDomingo: boolean | null
    horarioDomingo: string | null
    almocoDomingo: string | null
    atendeFeriado: boolean | null
    horarioFeriado: string | null
    almocoFeriado: string | null
    intervaloAtendimento: number | null
    antecedenciaMinima: string | null
    daCursos: boolean | null
    // Google Calendar
    googleCalendarId: string | null
    googleCalendarToken: string | null
    // VIP
    faqPersonalizado: any[] | null
    cuidadosPos: string | null
    politicaCancelamento: string | null
    formasPagamento: FormasPagamento | null
    linkMaps: string | null
    redesSociais: RedesSociais | null
    mensagemBoasVindas: string | null
}

// ==================== Helpers de Horário ====================
function splitTime(value: string): [string, string] {
    if (!value) return ['', '']
    const pontas = pontasDaFaixa(value) // também lê o jeito antigo: "9h às 18h"
    if (pontas) return [pontas.de, pontas.ate]
    const m = value.match(/(\d{2}:\d{2})\s*(?:às|até|ate|as|-|a)\s*(\d{2}:\d{2})/i)
    if (m) return [m[1], m[2]]
    // fallback: se só tem um horário, coloca no início
    const single = value.match(/(\d{2}:\d{2})/)
    if (single) return [single[1], '']
    return ['', '']
}
function joinTime(start: string, end: string): string {
    if (!start && !end) return ''
    return `${start} às ${end}`
}

// ==================== Componente ====================

export default function ConfiguracoesTool({ section = 'all', irParaPagamento }: { section?: 'clinica' | 'horarios' | 'servicos' | 'avancado' | 'all'; /** abre a aba das formas de pagamento */ irParaPagamento?: () => void }) {
    const { t, locale } = useT()
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [erroSalvar, setErroSalvar] = useState('')
    // Sem ler o que está gravado não se salva: os campos vazios da tela iriam por cima.
    const [carregou, setCarregou] = useState(false)
    const [savingBloco, setSavingBloco] = useState<string | null>(null)
    const [savedBloco, setSavedBloco] = useState<string | null>(null)
    const [feriadosFecham, setFeriadosFecham] = useState(false)
    const [clinica, setClinica] = useState<ClinicaData | null>(null)

    // ---- Dados da Clínica ----
    const [nomeClinica, setNomeClinica] = useState('')
    const [whatsappClinica, setWhatsappClinica] = useState('')
    const [whatsappPessoal, setWhatsappPessoal] = useState('')
    const [diferenciais, setDiferenciais] = useState('')
    const [diferencialItems, setDiferencialItems] = useState<string[]>([])
    const [novoDiferencial, setNovoDiferencial] = useState('')
    const [editandoDifIdx, setEditandoDifIdx] = useState<number | null>(null)
    const [editandoDifTexto, setEditandoDifTexto] = useState('')

    // ---- Perfil da Profissional ----
    const [nomeDoutora, setNomeDoutora] = useState('')
    const [tratamentoDoutora, setTratamentoDoutora] = useState('Pelo nome')

    // ---- IARA ----
    const [nomeAssistente, setNomeAssistente] = useState('IARA')
    const [estiloAtendimento, setEstiloAtendimento] = useState('direta')

    // ---- Feedbacks CRUD ----
    const [feedbacks, setFeedbacks] = useState('')
    const [feedbackItems, setFeedbackItems] = useState<string[]>([])
    const [novoFeedback, setNovoFeedback] = useState('')
    const [editandoFeedbackIdx, setEditandoFeedbackIdx] = useState<number | null>(null)
    const [editandoFeedbackTexto, setEditandoFeedbackTexto] = useState('')

    // ---- Horários ----
    const [horarioSemana, setHorarioSemana] = useState('')
    const [almocoSemana, setAlmocoSemana] = useState('')
    // null = ainda não carregou: aí não vai no corpo, para não reabrir um dia fechado na Agenda.
    const [diasFechados, setDiasFechados] = useState<number[] | null>(null)
    const diasGravados = useRef<number[] | null>(null)
    const [atendeSabado, setAtendeSabado] = useState(false)
    const [horarioSabado, setHorarioSabado] = useState('')
    const [almocoSabado, setAlmocoSabado] = useState('')
    const [atendeDomingo, setAtendeDomingo] = useState(false)
    const [horarioDomingo, setHorarioDomingo] = useState('')
    const [almocoDomingo, setAlmocoDomingo] = useState('')
    const [atendeFeriado, setAtendeFeriado] = useState(false)
    const [horarioFeriado, setHorarioFeriado] = useState('')
    const [almocoFeriado, setAlmocoFeriado] = useState('')
    const [intervaloAtendimento, setIntervaloAtendimento] = useState(15)
    const [antecedenciaMinima, setAntecedenciaMinima] = useState('')

    // ---- Procedimentos ----
    const [procedimentos, setProcedimentos] = useState<Procedimento[]>([])
    const [editandoProc, setEditandoProc] = useState<string | null>(null)
    const [novoProc, setNovoProc] = useState(false)
    const [formProc, setFormProc] = useState<Procedimento>({ id: '', nome: '', valor: 0, desconto: 0, parcelas: '', duracao: '', descricao: '', profissionalIds: [], exigeSinal: false, valorSinal: '', tipoValor: 'fixo', valorAte: '', traducoes: {} })
    const [savingProc, setSavingProc] = useState(false)
    const [profissionais, setProfissionais] = useState<Profissional[]>([])

    // ---- Cursos ----
    const [daCursos, setDaCursos] = useState(false)
    const [cursos, setCursos] = useState<Curso[]>([])
    const [editandoCurso, setEditandoCurso] = useState<string | null>(null)
    const [novoCurso, setNovoCurso] = useState(false)
    const [formCurso, setFormCurso] = useState<Curso>({ id: '', nome: '', modalidade: 'presencial', valor: 0, duracao: '', vagas: null, desconto: 0, parcelas: '', descricao: '', link: '' })
    const [savingCurso, setSavingCurso] = useState(false)

    // ---- Promoções ----
    const [promocoes, setPromocoes] = useState<Promocao[]>([])
    const [novaPromo, setNovaPromo] = useState(false)
    const [editandoPromo, setEditandoPromo] = useState<string | null>(null)
    const [formPromo, setFormPromo] = useState<{ nome: string; descricao: string; instrucaoIara: string; tipoDesconto: string; valorDesconto: number; dataInicio: string; dataFim: string; procedimentoIds: string[] }>({ nome: '', descricao: '', instrucaoIara: '', tipoDesconto: 'percentual', valorDesconto: 0, dataInicio: '', dataFim: '', procedimentoIds: [] })
    const [savingPromo, setSavingPromo] = useState(false)

    // ---- Combos ----
    const [combos, setCombos] = useState<Combo[]>([])
    const [novoCombo, setNovoCombo] = useState(false)
    const [editandoCombo, setEditandoCombo] = useState<string | null>(null)
    const [formCombo, setFormCombo] = useState<{ nome: string; descricao: string; valorCombo: number; procedimentoIds: string[] }>({ nome: '', descricao: '', valorCombo: 0, procedimentoIds: [] })
    const [savingCombo, setSavingCombo] = useState(false)

    // ---- VIP Personalization ----
    const [cep, setCep] = useState('')
    const [paisEndereco, setPaisEndereco] = useState<CodigoPais>('BR')
    // País gravado na clínica (moeda, fuso e idioma da IARA seguem ele).
    const [paisClinica, setPaisClinica] = useState('BR')
    // Só grava moeda/fuso/idioma quando a pessoa trocou o país nesta tela.
    const [paisMudouNaTela, setPaisMudouNaTela] = useState(false)
    const [moedaClinica, setMoedaClinica] = useState('BRL')
    const moeda = simboloMoeda(moedaClinica)
    // Cidade do código postal de fora do Brasil (vai no endereço) e aviso da busca.
    const [cidadePostal, setCidadePostal] = useState('')
    const [avisoPostal, setAvisoPostal] = useState('')
    // A busca da cidade demora um pouco: ao voltar, usa o endereço e o código
    // postal de agora (a pessoa pode ter continuado digitando).
    const enderecoAgora = useRef('')
    const cepAgora = useRef('')
    const [enderecoRua, setEnderecoRua] = useState('')
    const [enderecoNumero, setEnderecoNumero] = useState('')
    const [enderecoComplemento, setEnderecoComplemento] = useState('')
    const [endereco, setEndereco] = useState('')
    const [linkMaps, setLinkMaps] = useState('')
    const [linkGoogleReview, setLinkGoogleReview] = useState('')
    const [showReviewHelp, setShowReviewHelp] = useState(false)
    const [placesResults, setPlacesResults] = useState<any[]>([])
    const [placesLoading, setPlacesLoading] = useState(false)
    const [cuidadosPos, setCuidadosPos] = useState<OrientacaoPos[]>([])
    // Orientação cujo produto espera o "Li e autorizo" do termo.
    const [disclaimerPosIdx, setDisclaimerPosIdx] = useState<number | null>(null)
    const [politicaCancelamento, setPoliticaCancelamento] = useState('')
    // Idioma gravado na clínica: a aba dele mostra o texto de sempre; as outras, a tradução.
    const [idiomaClinica, setIdiomaClinica] = useState<string | null>(null)
    const [politicaTraduzida, setPoliticaTraduzida] = useState<Traducoes>({})
    const [autorizouCuidadosPos, setAutorizouCuidadosPos] = useState<string | null>(null)
    const [formasPagamento, setFormasPagamento] = useState<FormasPagamento>({ pix: false, chavePix: '', cartao: false, dinheiro: false, observacoes: '' })
    // Cobrança antes de agendar (sinal). A cliente paga, manda o comprovante,
    // e a profissional confere antes de a IARA fechar o horário.
    const [cobrarParaAgendar, setCobrarParaAgendar] = useState(false)
    const [valorSinalPadrao, setValorSinalPadrao] = useState('')
    const [mensagemSinal, setMensagemSinal] = useState('')
    const [minutosReservaSinal, setMinutosReservaSinal] = useState('30')
    const [linkPagamentoSinal, setLinkPagamentoSinal] = useState('')
    const [redesSociais, setRedesSociais] = useState<RedesSociais>({ instagram: '', tiktok: '', facebook: '', site: '' })

    // ---- WhatsApp QR ----
    const [showQR, setShowQR] = useState(false)
    const [qrCode, setQrCode] = useState('')
    const [pairingCode, setPairingCode] = useState('')
    const [qrLoading, setQrLoading] = useState(false)
    const [whatsStatus, setWhatsStatus] = useState('')

    // ==================== Load Data ====================

    const loadData = useCallback(async () => {
        try {
            const [clinicaRes, procRes, cursoRes, promoRes, comboRes, profsRes] = await Promise.all([
                fetch('/api/clinica'),
                fetch('/api/procedimentos'),
                fetch('/api/cursos'),
                fetch('/api/promocoes'),
                fetch('/api/combos'),
                fetch('/api/clinica/profissionais'),
            ])

            if (clinicaRes.ok) {
                const data = await clinicaRes.json()
                setClinica(data)
                setNomeClinica(data.nomeClinica || data.nome || '')
                setWhatsappClinica(data.whatsappClinica || '')
                setWhatsappPessoal(data.whatsappDoutora || '')
                setDiferenciais(data.diferenciais || '')
                setDiferencialItems((data.diferenciais || '').split('\n').map((s: string) => s.trim()).filter(Boolean))
                setNomeDoutora(data.nomeDoutora || '')
                setTratamentoDoutora(data.tratamentoDoutora || 'Pelo nome')
                setNomeAssistente(data.nomeAssistente || 'IARA')
                setEstiloAtendimento(data.estiloAtendimento || 'direta')
                setEndereco(data.endereco || '')
                enderecoAgora.current = data.endereco || ''
                // País: o que está no fim do endereço; sem isso, o país gravado na
                // clínica; sem isso, o do WhatsApp com "+"; sem nada, Brasil.
                const comPais = separarPaisDoEndereco(data.endereco || '')
                setPaisClinica(data.pais || 'BR')
                setMoedaClinica(data.moeda || 'BRL')
                setPaisMudouNaTela(false)
                const zapClinica = (data.whatsappClinica || '').trim()
                const paisGravado = PAISES_ENDERECO.find(p => p.codigo === data.pais)?.codigo
                setPaisEndereco(comPais.pais ?? paisGravado ?? (zapClinica.startsWith('+') ? paisPorDdi(separarNumero(zapClinica).ddi) : 'BR'))
                if (comPais.pais) {
                    setCep(comPais.codigoPostal)
                    setCidadePostal(comPais.cidade)
                }
                // Tentar parsear endereço existente nos campos separados
                if (comPais.base) {
                    const parts = comPais.base.split(',')
                    if (parts.length >= 2) {
                        setEnderecoRua(parts[0].trim())
                        const resto = parts.slice(1).join(',').trim()
                        const numMatch = resto.match(/^(\d+)/)
                        if (numMatch) {
                            setEnderecoNumero(numMatch[1])
                            setEnderecoComplemento(resto.replace(/^\d+\s*-?\s*/, '').trim())
                        } else {
                            setEnderecoComplemento(resto)
                        }
                    } else {
                        setEnderecoRua(comPais.base)
                    }
                }
                // Horários
                setHorarioSemana(data.horarioSemana || '')
                setAlmocoSemana(data.almocoSemana || '')
                setDiasFechados(data.diasFechados || [])
                diasGravados.current = data.diasFechados || []
                setAtendeSabado(data.atendeSabado || false)
                setHorarioSabado(data.horarioSabado || '')
                setAlmocoSabado(data.almocoSabado || '')
                setAtendeDomingo(data.atendeDomingo || false)
                setHorarioDomingo(data.horarioDomingo || '')
                setAlmocoDomingo(data.almocoDomingo || '')
                setAtendeFeriado(data.atendeFeriado || false)
                setHorarioFeriado(data.horarioFeriado || '')
                setAlmocoFeriado(data.almocoFeriado || '')
                setIntervaloAtendimento(data.intervaloAtendimento ?? 15)
                setAntecedenciaMinima(data.antecedenciaMinima || '')
                setDaCursos(data.daCursos || false)
                // VIP
                setLinkMaps(data.linkMaps || '')
                setLinkGoogleReview(data.linkGoogleReview || '')
                // Cuidados pós — structured
                setCuidadosPos(lerOrientacoes(data.cuidadosPos, data.autorizouCuidadosPos))
                if (data.autorizouCuidadosPos) setAutorizouCuidadosPos(data.autorizouCuidadosPos)
                setPoliticaCancelamento(data.politicaCancelamento || '')
                setIdiomaClinica(data.idioma || null)
                setPoliticaTraduzida(soOCampo(traducoesDe(data.configuracoes, 'clinica'), 'politicaCancelamento'))

                setFeedbacks(data.feedbacks || '')
                // Parse feedbacks string into CRUD list (each line is an item)
                const fbStr: string = data.feedbacks || ''
                setFeedbackItems(fbStr.trim() ? fbStr.split('\n').filter((l: string) => l.trim()) : [])
                // FAQ moved to Secretária config
                setFormasPagamento(data.formasPagamento || { pix: false, chavePix: '', cartao: false, dinheiro: false, observacoes: '' })
                setCobrarParaAgendar(!!data.cobrarParaAgendar)
                setValorSinalPadrao(data.valorSinalPadrao != null ? String(data.valorSinalPadrao) : '')
                setMensagemSinal(data.mensagemSinal || '')
                setMinutosReservaSinal(data.minutosReservaSinal != null ? String(data.minutosReservaSinal) : '30')
                setLinkPagamentoSinal(data.linkPagamentoSinal || '')
                setRedesSociais(data.redesSociais || { instagram: '', tiktok: '', facebook: '', site: '' })
                setCarregou(true)

                // Verificar status real do WhatsApp via Evolution API
                if (data.evolutionInstance) {
                    try {
                        const whatsRes = await fetch('/api/whatsapp/connect')
                        const whatsData = await whatsRes.json()
                        setWhatsStatus(whatsData.connected ? 'conectado' : 'desconectado')
                    } catch {
                        setWhatsStatus('desconectado')
                    }
                }
            } else console.error(`[Configurar IARA] /api/clinica respondeu ${clinicaRes.status}`)

            if (procRes.ok) setProcedimentos(await procRes.json())
            if (cursoRes.ok) setCursos(await cursoRes.json())
            if (promoRes.ok) setPromocoes(await promoRes.json())
            if (comboRes.ok) setCombos(await comboRes.json())
            if (profsRes && profsRes.ok) {
                const profsData = await profsRes.json()
                setProfissionais(profsData.profissionais || [])
            }
        } catch (err) {
            console.error('Erro ao carregar configurações:', err)
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { loadData() }, [loadData])
    // Veio pelo recado do sinal: cai em cima do campo, não no alto da aba.
    useEffect(() => { if (!loading && section === 'avancado' && window.location.hash === '#formas-de-pagamento') document.getElementById('formas-de-pagamento')?.scrollIntoView({ block: 'center' }) }, [loading, section])

    /** Um dia fechado em outra tela enquanto esta estava aberta passa a aparecer aqui. */
    const lerDias = async (res: Response) => {
        const { diasFechados: dias, feriadosFecham: fecham } = await res.json().catch(() => ({})) as { diasFechados?: number[]; feriadosFecham?: boolean }
        setFeriadosFecham(fecham === true)
        if (dias) { diasGravados.current = dias; setDiasFechados(dias) }
    }

    // ==================== Salvar Bloco Individual ====================

    /** O nome e o WhatsApp da dona também aparecem na Equipe e na agenda. A clínica já está salva: se isto falhar, só avisa. */
    const levarParaEquipe = async () => {
        try {
            const res = await fetch('/api/clinica/profissionais/sync-titular', { method: 'POST' })
            if (!res.ok) throw new Error(`sync-titular respondeu ${res.status}`)
        } catch (err) {
            console.error('Erro ao levar os dados da dona para a Equipe:', err)
            alert(t('Os dados da clínica foram salvos, mas o seu nome e o seu WhatsApp não mudaram na Equipe. Salve de novo ou corrija lá.'))
        }
    }

    const salvarBloco = async (bloco: string) => {
        if (!carregou) { alert(t(NAO_CARREGOU)); return }
        setSavingBloco(bloco)
        setSavedBloco(null)
        try {
            let payload: Record<string, any> = {}

            if (bloco === 'dados') {
                payload = {
                    nomeClinica,
                    whatsappClinica: whatsappClinica || null,
                    whatsappDoutora: whatsappPessoal || null,
                    nomeDoutora: nomeDoutora || null,
                    tratamentoDoutora: tratamentoDoutora || 'Pelo nome',
                    nomeAssistente: nomeAssistente || 'IARA',
                    estiloAtendimento: estiloAtendimento || 'direta',
                    endereco: endereco || null,
                    linkMaps: linkMaps || null,
                    // Trocou o país do endereço: moeda, fuso e idioma da IARA vão junto.
                    // Sem troca, não mexe (um fuso escolhido à mão continua).
                    ...(paisMudouNaTela ? localDoPais(paisEndereco) : {}),
                    // A moeda escolhida na tela ganha da moeda padrão do país.
                    moeda: moedaClinica,
                }
            } else if (bloco === 'diferenciais') {
                payload = {
                    diferenciais: diferencialItems.length > 0 ? diferencialItems.join('\n') : null,
                }
            } else if (bloco === 'horarios') {
                payload = {
                    horarioSemana: horarioSemana || null,
                    almocoSemana: almocoSemana || null,
                    ...diasParaGravar(diasFechados, diasGravados.current),
                    atendeSabado,
                    horarioSabado: horarioSabado || null,
                    almocoSabado: almocoSabado || null,
                    atendeDomingo,
                    horarioDomingo: horarioDomingo || null,
                    almocoDomingo: almocoDomingo || null,
                    atendeFeriado,
                    feriadosAVista: true,
                    horarioFeriado: horarioFeriado || null,
                    almocoFeriado: almocoFeriado || null,
                    intervaloAtendimento,
                    antecedenciaMinima: antecedenciaMinima || null,
                }
            } else if (bloco === 'vip') {
                payload = {
                    politicaCancelamento: politicaCancelamento || null,
                    traducoes: politicaTraduzida,
                    formasPagamento,
                    cobrarParaAgendar,
                    valorSinalPadrao: valorSinalPadrao.trim() ? Number(valorSinalPadrao) : null,
                    mensagemSinal: mensagemSinal.trim() || null,
                    minutosReservaSinal: Number(minutosReservaSinal) || 30,
                    linkPagamentoSinal: linkPagamentoSinal.trim() || null,
                    redesSociais,
                }
            } else if (bloco === 'cuidados') {
                payload = {
                    cuidadosPos: JSON.stringify(cuidadosPos),
                    autorizouCuidadosPos: autorizouCuidadosPos || null,
                }
            }

            const res = await fetch('/api/clinica', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })
            if (res.ok) {
                if (bloco === 'horarios') await lerDias(res)
                if (bloco === 'dados') {
                    setPaisClinica(paisEndereco)
                    setPaisMudouNaTela(false)
                    await levarParaEquipe()
                }
                setSavedBloco(bloco)
                setTimeout(() => setSavedBloco(null), 3000)
            } else {
                // Antes um erro (ex.: texto grande demais) voltava calado e a
                // pessoa achava que tinha salvado.
                const erro = await res.json().catch(() => ({}))
                alert(t('Não foi possível salvar: {erro}', { erro: erro?.error || res.statusText }))
            }
        } catch (err) {
            console.error('Erro ao salvar bloco:', err)
            alert(t('Não foi possível salvar. Confira a internet e tente de novo.'))
        } finally {
            setSavingBloco(null)
        }
    }

    // ==================== Salvar Clínica ====================

    const salvarClinica = async () => {
        if (!carregou) { setErroSalvar(t(NAO_CARREGOU)); return }
        setSaving(true)
        setSaved(false)
        setErroSalvar('')
        try {
            const res = await fetch('/api/clinica', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    nomeClinica,
                    whatsappClinica: whatsappClinica || null,
                    whatsappDoutora: whatsappPessoal || null,
                    nomeDoutora: nomeDoutora || null,
                    tratamentoDoutora: tratamentoDoutora || 'Pelo nome',
                    nomeAssistente: nomeAssistente || 'IARA',
                    estiloAtendimento: estiloAtendimento || 'direta',
                    diferenciais: diferencialItems.length > 0 ? diferencialItems.join('\n') : null,
                    endereco: endereco || null,
                    ...(paisMudouNaTela ? localDoPais(paisEndereco) : {}),
                    // A moeda escolhida na tela ganha da moeda padrão do país.
                    moeda: moedaClinica,
                    horarioSemana: horarioSemana || null,
                    almocoSemana: almocoSemana || null,
                    ...diasParaGravar(diasFechados, diasGravados.current),
                    atendeSabado,
                    horarioSabado: horarioSabado || null,
                    almocoSabado: almocoSabado || null,
                    atendeDomingo,
                    horarioDomingo: horarioDomingo || null,
                    almocoDomingo: almocoDomingo || null,
                    atendeFeriado,
                    horarioFeriado: horarioFeriado || null,
                    almocoFeriado: almocoFeriado || null,
                    intervaloAtendimento,
                    antecedenciaMinima: antecedenciaMinima || null,
                    daCursos,
                    linkMaps: linkMaps || null,
                    cuidadosPos: JSON.stringify(cuidadosPos),
                    autorizouCuidadosPos: autorizouCuidadosPos || null,
                    politicaCancelamento: politicaCancelamento || null,
                    traducoes: politicaTraduzida,
                    formasPagamento,
                    cobrarParaAgendar,
                    valorSinalPadrao: valorSinalPadrao.trim() ? Number(valorSinalPadrao) : null,
                    mensagemSinal: mensagemSinal.trim() || null,
                    minutosReservaSinal: Number(minutosReservaSinal) || 30,
                    linkPagamentoSinal: linkPagamentoSinal.trim() || null,
                    redesSociais,
                }),
            })
            if (res.ok) {
                await lerDias(res)
                setPaisClinica(paisEndereco)
                setPaisMudouNaTela(false)
                await levarParaEquipe()
                setSaved(true)
                setTimeout(() => setSaved(false), 3000)
            } else {
                const erro = await res.json().catch(() => ({}))
                setErroSalvar(t('Não foi possível salvar: {erro}', { erro: erro?.error || res.statusText }))
            }
        } catch (err) {
            console.error('Erro ao salvar:', err)
            setErroSalvar(t('Erro de conexão'))
        } finally {
            setSaving(false)
        }
    }

    // ==================== CRUD Procedimentos ====================

    const temComoPagar = !carregou || formasDoSinal({ linkPagamentoSinal, formasPagamento, pais: paisEndereco, configuracoes: clinica?.configuracoes }).length > 0
    const comSinalProprio = procedimentos.filter(p => p.exigeSinal && Number(p.valorSinal) > 0)
    const valorDoSinalNaTela = (p: Procedimento) => (p.exigeSinal && Number(p.valorSinal) > 0) || (cobrarParaAgendar && Number(valorSinalPadrao) > 0)

    const precoDoForm = () => precoParaSalvar(formProc.tipoValor || 'fixo', formProc.valor, formProc.valorAte)

    const salvarProc = async (): Promise<boolean> => {
        if (!formProc.nome.trim()) { alert(t('Escreva o nome do procedimento.')); return false }
        const erroPreco = erroNoPreco(formProc.tipoValor || 'fixo', formProc.valor, formProc.valorAte)
        if (erroPreco) {
            alert(t(erroPreco))
            return false
        }
        setSavingProc(true)
        try {
            const method = editandoProc ? 'PUT' : 'POST'
            const payload = {
                ...(editandoProc ? { id: Number(editandoProc) } : {}),
                nome: formProc.nome,
                ...precoDoForm(),
                desconto: Number(formProc.desconto) || 0,
                parcelas: formProc.parcelas ? Number(formProc.parcelas) : null,
                duracao: formProc.duracao ? Number(formProc.duracao) : 0,
                descricao: formProc.descricao || null,
                traducoes: formProc.traducoes || {},
                profissionalIds: formProc.profissionalIds || [],
                exigeSinal: !!formProc.exigeSinal,
                valorSinal: formProc.exigeSinal && String(formProc.valorSinal ?? '').trim()
                    ? Number(formProc.valorSinal)
                    : null,
            }

            console.log('[salvarProc] enviando:', method, payload)

            const res = await fetch('/api/procedimentos', {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })

            if (res.ok) {
                const procRes = await fetch('/api/procedimentos')
                if (procRes.ok) setProcedimentos(await procRes.json())
                setEditandoProc(null)
                setNovoProc(false)
                setFormProc({ id: '', nome: '', valor: 0, desconto: 0, parcelas: '', duracao: '', descricao: '', profissionalIds: [], exigeSinal: false, valorSinal: '', tipoValor: 'fixo', valorAte: '', traducoes: {} })
                abrirLink(true)
                return true
            } else {
                const errData = await res.json().catch(() => ({}))
                console.error('[salvarProc] Erro API:', res.status, errData)
                alert(t('Erro ao salvar procedimento: {erro}', { erro: `${errData?.error || res.statusText}${errData?.details ? '\n' + JSON.stringify(errData.details) : ''}` }))
            }
        } catch (err) {
            console.error('Erro ao salvar procedimento:', err)
            alert(t('Erro de conexão ao salvar procedimento'))
        } finally {
            setSavingProc(false)
        }
        return false
    }

    /** Pergunta antes: a lixeira fica ao lado do lápis, e um toque a mais apagava sem volta. */
    const excluir = async (rota: string, nome: string | undefined, id: string, tirar: () => void) => {
        if (!(await confirmar(t('Excluir "{nome}"? Não dá para desfazer.', { nome: nome || '' }), { sim: t('Excluir'), nao: t('Voltar') }))) return
        try {
            const res = await fetch(`/api/${rota}?id=${id}`, { method: 'DELETE' })
            if (!res.ok) throw new Error(`respondeu ${res.status}`)
            tirar()
        } catch (err) {
            console.error(`[Configurar IARA] não excluí em ${rota}:`, err)
            alert(t('Não consegui excluir. Tente de novo.'))
        }
    }

    const excluirProc = (id: string) => excluir('procedimentos', procedimentos.find(x => x.id === id)?.nome, id, () => setProcedimentos(prev => prev.filter(p => p.id !== id)))

    const editarProc = (p: Procedimento) => {
        setEditandoProc(p.id)
        const tipo = tipoDoValor(p)
        setFormProc({
            ...p, parcelas: p.parcelas || '', duracao: p.duracao || '', descricao: p.descricao || '',
            profissionalIds: p.profissionalIds || [], exigeSinal: !!p.exigeSinal, valorSinal: p.valorSinal ?? '',
            traducoes: p.traducoes || {},
            tipoValor: tipo,
            // "A partir de" e faixa mostram o valor inicial no campo principal.
            valor: valorInicialDoForm(p),
            valorAte: tipo === 'faixa' ? (p.valorMax ?? '') : '',
        })
        setNovoProc(true)
    }

    // ==================== CRUD Cursos ====================

    const salvarCurso = async () => {
        if (!formCurso.nome.trim()) return
        setSavingCurso(true)
        try {
            const method = editandoCurso ? 'PUT' : 'POST'
            const body = editandoCurso
                ? { id: editandoCurso, nome: formCurso.nome, modalidade: formCurso.modalidade, valor: formCurso.valor, duracao: formCurso.duracao || null, vagas: formCurso.vagas, desconto: formCurso.desconto, parcelas: formCurso.parcelas || null, descricao: formCurso.descricao || null, link: formCurso.link || null }
                : { nome: formCurso.nome, modalidade: formCurso.modalidade, valor: formCurso.valor, duracao: formCurso.duracao || null, vagas: formCurso.vagas, desconto: formCurso.desconto, parcelas: formCurso.parcelas || null, descricao: formCurso.descricao || null, link: formCurso.link || null }

            const res = await fetch('/api/cursos', {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            })

            if (res.ok) {
                const cursoRes = await fetch('/api/cursos')
                if (cursoRes.ok) setCursos(await cursoRes.json())
                setEditandoCurso(null)
                setNovoCurso(false)
                setFormCurso({ id: '', nome: '', modalidade: 'presencial', valor: 0, duracao: '', vagas: null, desconto: 0, parcelas: '', descricao: '', link: '' })
            }
        } catch (err) {
            console.error('Erro ao salvar curso:', err)
        } finally {
            setSavingCurso(false)
        }
    }

    const excluirCurso = (id: string) => excluir('cursos', cursos.find(x => x.id === id)?.nome, id, () => setCursos(prev => prev.filter(c => c.id !== id)))

    const editarCurso = (c: Curso) => {
        setEditandoCurso(c.id)
        setFormCurso({ ...c, duracao: c.duracao || '', parcelas: c.parcelas || '', descricao: c.descricao || '', link: c.link || '' })
        setNovoCurso(true)
    }

    // ==================== Helpers ====================

    // ==================== CRUD Promoções ====================

    const salvarPromo = async () => {
        if (!formPromo.nome.trim()) return
        setSavingPromo(true)
        try {
            const method = editandoPromo ? 'PUT' : 'POST'
            const payload = {
                ...(editandoPromo ? { id: editandoPromo } : {}),
                ...formPromo,
                procedimentoIds: formPromo.procedimentoIds.map(id => String(id)),
            }
            const res = await fetch('/api/promocoes', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
            if (res.ok) {
                const r = await fetch('/api/promocoes'); if (r.ok) setPromocoes(await r.json())
                setEditandoPromo(null); setNovaPromo(false)
                setFormPromo({ nome: '', descricao: '', instrucaoIara: '', tipoDesconto: 'percentual', valorDesconto: 0, dataInicio: '', dataFim: '', procedimentoIds: [] })
            } else {
                const errData = await res.json().catch(() => null)
                alert(t('Erro ao salvar promoção: {erro}', { erro: `${errData?.error || res.statusText}${errData?.details ? '\n' + JSON.stringify(errData.details) : ''}` }))
            }
        } catch (err) { console.error('Erro ao salvar promoção:', err); alert(t('Erro de rede ao salvar promoção')) }
        finally { setSavingPromo(false) }
    }

    const excluirPromo = (id: string) => excluir('promocoes', promocoes.find(x => x.id === id)?.nome, id, () => setPromocoes(prev => prev.filter(p => p.id !== id)))

    // ==================== CRUD Combos ====================

    const salvarCombo = async () => {
        if (!formCombo.nome.trim() || formCombo.procedimentoIds.length === 0) return
        setSavingCombo(true)
        try {
            const valorOriginal = procedimentos.filter(p => formCombo.procedimentoIds.includes(String(p.id))).reduce((s, p) => s + Number(p.valor), 0)
            const method = editandoCombo ? 'PUT' : 'POST'
            const payload = {
                ...(editandoCombo ? { id: editandoCombo } : {}),
                ...formCombo,
                procedimentoIds: formCombo.procedimentoIds.map(id => String(id)),
                valorOriginal,
            }
            const res = await fetch('/api/combos', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
            if (res.ok) {
                const r = await fetch('/api/combos'); if (r.ok) setCombos(await r.json())
                setEditandoCombo(null); setNovoCombo(false)
                setFormCombo({ nome: '', descricao: '', valorCombo: 0, procedimentoIds: [] })
            } else {
                const errData = await res.json().catch(() => null)
                alert(t('Erro ao salvar combo: {erro}', { erro: `${errData?.error || res.statusText}${errData?.details ? '\n' + JSON.stringify(errData.details) : ''}` }))
            }
        } catch (err) { console.error('Erro ao salvar combo:', err); alert(t('Erro de rede ao salvar combo')) }
        finally { setSavingCombo(false) }
    }

    const excluirCombo = (id: string) => excluir('combos', combos.find(x => x.id === id)?.nome, id, () => setCombos(prev => prev.filter(c => c.id !== id)))

    // ==================== Pós-Procedimento Helpers ====================

    // Cuidado não precisa de termo; só produto precisa (ver confirmarDisclaimer).
    const handleAddCuidadoPos = () => {
        if (procedimentos.length === 0) return
        setCuidadosPos([...cuidadosPos, { procedimentoNome: '', cuidados: [{ oQue: '', tempo: '' }], produto: null }])
    }

    const mudarOrientacao = (i: number, parte: Partial<OrientacaoPos>) => {
        setCuidadosPos(lista => lista.map((o, j) => (j === i ? { ...o, ...parte } : o)))
    }

    const mudarCuidado = (i: number, k: number, parte: Partial<CuidadoItem>) => {
        setCuidadosPos(lista => lista.map((o, j) => (j === i ? { ...o, cuidados: o.cuidados.map((c, m) => (m === k ? { ...c, ...parte } : c)) } : o)))
    }

    const handleSalvarComDisclaimer = () => {
        salvarClinica()
    }

    // "Li e autorizo": o produto daquela orientação passa a valer, com a data.
    const confirmarDisclaimer = () => {
        if (disclaimerPosIdx === null) return
        const agora = new Date().toISOString()
        setAutorizouCuidadosPos(agora)
        mudarOrientacao(disclaimerPosIdx, { produto: { nome: '', comoUsar: '', autorizadoEm: agora } })
        setDisclaimerPosIdx(null)
    }

    // ==================== Helpers ====================

    const cardStyle = { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }
    const inputStyle = { backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }
    const labelClass = "text-[12px] font-medium block mb-1"
    const inputClass = "w-full px-3 py-2 text-[13px] rounded-xl focus:outline-none transition-colors"
    const innerInputStyle = { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <Loader2 size={24} className="animate-spin text-destaque-texto" />
                <span className="ml-3 text-sm" style={{ color: 'var(--text-muted)' }}>{t('Carregando configurações...')}</span>
            </div>
        )
    }

    const statusWhatsApp = whatsStatus || clinica?.whatsappStatus || 'desconectado'
    const calendarConnected = !!clinica?.googleCalendarToken

    // ==================== RENDER ====================

    // Monta o texto do endereço (o que a IARA lê) e o link do Maps.
    const atualizarEndereco = (rua: string, numero: string, complemento: string, pais: CodigoPais, codigoPostal: string) => {
        aplicarEndereco(montarEndereco(rua, numero, complemento, pais, codigoPostal, cidadePostal))
    }
    const aplicarEndereco = (full: string) => {
        enderecoAgora.current = full
        setEndereco(full)
        // Link do Maps colado à mão (ex.: maps.app.goo.gl) não é trocado.
        const linkGerado = !linkMaps || linkMaps.startsWith('https://maps.google.com/maps?q=')
        if (full && linkGerado) setLinkMaps(`https://maps.google.com/maps?q=${encodeURIComponent(full)}`)
    }

    const ddiInicial = ddiDaClinica({ whatsappClinica, pais: paisEndereco, timezone: clinica?.timezone, idioma: clinica?.idioma })

    return (
        <div className="space-y-6">
            {!carregou && <p role="alert" data-nao-carregou className="text-[13px] p-3 rounded-xl" style={{ border: '1px solid #E0665A', color: 'var(--text-primary)' }}>{t(NAO_CARREGOU)}</p>}

            {/* ============ 1. DADOS DA CLÍNICA ============ */}
            {(section === 'all' || section === 'clinica') && (<>
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-4" style={{ color: 'var(--text-primary)' }}>
                    <Building2 size={15} className="text-destaque-texto" />
                    {t('Sua Clínica')}
                </h3>
                <div className="space-y-3">
                    <div>
                        <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Nome da Clínica')}</label>
                        <input className={inputClass} style={inputStyle} value={nomeClinica} onChange={(e) => setNomeClinica(e.target.value)} placeholder="Studio Maria Helena" />
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">{/* no celular, um embaixo do outro: dividindo a linha, o número saía cortado */}
                        <div>
                            <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('WhatsApp da Clínica')}</label>
                            <p className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>{t('Número que a IARA usa para atender seus clientes')}</p>
                            <CampoWhatsapp value={whatsappClinica} onChange={setWhatsappClinica} ddiInicial={ddiInicial} placeholder="41999999999" inputClassName={inputClass} style={inputStyle} />
                        </div>
                        <div>
                            <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('WhatsApp Pessoal (Dra)')}</label>
                            <p className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>{t('Você recebe relatórios e notificações neste número')}</p>
                            <CampoWhatsapp value={whatsappPessoal} onChange={setWhatsappPessoal} ddiInicial={ddiInicial} placeholder="41988888888" inputClassName={inputClass} style={inputStyle} />
                        </div>
                    </div>

                    {/* ======= PERFIL DA PROFISSIONAL ======= */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Nome da Profissional')}</label>
                            <input className={inputClass} style={inputStyle} value={nomeDoutora} onChange={e => setNomeDoutora(e.target.value)} placeholder={t('Ex: Ana Paula Silva')} />
                        </div>
                        <div>
                            <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Como ela gosta de ser chamada?')}</label>
                            <select className={inputClass} style={inputStyle} value={tratamentoDoutora} onChange={e => setTratamentoDoutora(e.target.value)}>
                                <option value="Pelo nome">{t('Pelo nome (ex: Ana)')}</option>
                                <option value="Dra.">{t('Dra. (ex: Dra. Ana)')}</option>
                                <option value="Dona">{t('Dona (ex: Dona Ana)')}</option>
                                <option value="Prof.">{t('Prof. (ex: Prof. Ana)')}</option>
                                <option value="Nut.">{t('Nut. (ex: Nut. Ana)')}</option>
                                <option value="Esteticista">{t('Esteticista (ex: Esteticista Ana)')}</option>
                            </select>
                        </div>
                    </div>



                    <div>
                        <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{paisEndereco === 'BR' ? t('CEP') : t('País e código postal')}</label>
                        <div className="flex gap-2">
                            <select className="px-1 py-2 text-[11px] rounded-xl focus:outline-none w-[130px] shrink-0" style={inputStyle}
                                value={paisEndereco}
                                onChange={(e) => {
                                    const novo = e.target.value as CodigoPais
                                    setPaisEndereco(novo)
                                    setPaisMudouNaTela(true)
                                    // Trocar o país já sugere a moeda dele; dá para mudar logo abaixo.
                                    setMoedaClinica(localDoPais(novo).moeda)
                                    setCidadePostal('')
                                    setAvisoPostal('')
                                    // CEP brasileiro não vale como código postal de fora (e vice-versa).
                                    setCep('')
                                    aplicarEndereco(trocarPaisDoEndereco(endereco, novo, ''))
                                }}>
                                {PAISES_ENDERECO.map(p => <option key={p.codigo} value={p.codigo}>{p.rotulo}</option>)}
                            </select>
                            <input className={`${inputClass} max-w-[140px]`} style={inputStyle}
                                value={cep}
                                onChange={async (e) => {
                                    if (paisEndereco !== 'BR') {
                                        const cp = e.target.value.replace(/,/g, '').slice(0, 10)
                                        cepAgora.current = cp
                                        setCep(cp)
                                        setCidadePostal('')
                                        setAvisoPostal('')
                                        aplicarEndereco(trocarPaisDoEndereco(endereco, paisEndereco, cp))
                                        if (codigoPostalCompleto(paisEndereco, cp)) {
                                            try {
                                                const achou = await buscarCidadePorCodigoPostal(paisEndereco, cp)
                                                if (!achou) {
                                                    if (cepAgora.current !== cp) return
                                                    setAvisoPostal(t('Código postal não encontrado'))
                                                } else {
                                                    const cidade = achou.regiao && achou.regiao !== achou.cidade ? `${achou.cidade}, ${achou.regiao}` : achou.cidade
                                                    if (cepAgora.current !== cp) return
                                                    setCidadePostal(cidade)
                                                    // A cidade vai junto do código postal: "CP 28013 (Madrid), España".
                                                    aplicarEndereco(trocarPaisDoEndereco(enderecoAgora.current, paisEndereco, cp, cidade))
                                                }
                                            } catch {
                                                setAvisoPostal(t('Não deu para buscar a cidade agora'))
                                            }
                                        }
                                        return
                                    }
                                    const raw = e.target.value.replace(/\D/g, '')
                                    if (raw.length <= 8) {
                                        const fmt = raw.length > 5 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : raw
                                        setCep(fmt)
                                        if (raw.length === 8) {
                                            try {
                                                const res = await fetch(`https://viacep.com.br/ws/${raw}/json/`)
                                                const data = await res.json()
                                                if (!data.erro) {
                                                    const rua = `${data.logradouro}, ${data.bairro} - ${data.localidade}/${data.uf}`
                                                    setEnderecoRua(rua)
                                                    atualizarEndereco(rua, enderecoNumero, enderecoComplemento, 'BR', '')
                                                }
                                            } catch { }
                                        }
                                    }
                                }}
                                placeholder={PAISES_ENDERECO.find(p => p.codigo === paisEndereco)?.cepExemplo}
                                maxLength={paisEndereco === 'BR' ? 9 : 10}
                            />
                            <p className="text-[9px] self-center" style={{ color: 'var(--text-muted)' }}>{paisEndereco === 'BR' ? t('Digite o CEP para preencher automaticamente') : (cidadePostal ? `📍 ${cidadePostal}` : (avisoPostal || t('Digite o código postal para achar a cidade')))}</p>
                        </div>
                    </div>
                    <div>
                        <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Moeda dos preços e do sinal')}</label>
                        <div className="flex gap-2 items-center">
                            <select className="px-2 py-2 text-[11px] rounded-xl focus:outline-none w-[180px] shrink-0" style={inputStyle}
                                value={moedaClinica}
                                onChange={(e) => setMoedaClinica(e.target.value)}>
                                {MOEDAS.map(m => <option key={m.codigo} value={m.codigo}>{m.rotulo}</option>)}
                                {/* Moeda gravada que não está na lista: aparece como está, em vez de fingir R$. */}
                                {!MOEDAS.some(m => m.codigo === moedaClinica) && <option value={moedaClinica}>{moedaClinica}</option>}
                            </select>
                            <p className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{t('A IARA fala os valores dos procedimentos e do sinal nesta moeda.')}</p>
                        </div>
                    </div>
                    <div>
                        <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Endereço (rua, bairro, cidade)')}</label>
                        <input className={inputClass} style={inputStyle} value={enderecoRua} onChange={(e) => {
                            setEnderecoRua(e.target.value)
                            atualizarEndereco(e.target.value, enderecoNumero, enderecoComplemento, paisEndereco, cep)
                        }} placeholder={paisEndereco === 'BR' ? t('Rua das Flores, Batel - Curitiba/PR') : 'Calle de Serrano - Madrid'} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Número *')}</label>
                            <input className={inputClass} style={inputStyle} value={enderecoNumero} onChange={(e) => {
                                setEnderecoNumero(e.target.value)
                                atualizarEndereco(enderecoRua, e.target.value, enderecoComplemento, paisEndereco, cep)
                            }} placeholder="123" />
                        </div>
                        <div>
                            <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Complemento')}</label>
                            <input className={inputClass} style={inputStyle} value={enderecoComplemento} onChange={(e) => {
                                setEnderecoComplemento(e.target.value)
                                atualizarEndereco(enderecoRua, enderecoNumero, e.target.value, paisEndereco, cep)
                            }} placeholder={t('Sala 4, Bloco B')} />
                        </div>
                    </div>
                    <div>
                        <label className={labelClass} style={{ color: 'var(--text-muted)' }}>{t('Link do Google Maps')} <span className="text-[9px] font-normal">{t('(gerado automaticamente)')}</span></label>
                        <input className={inputClass} style={inputStyle} value={linkMaps} onChange={(e) => setLinkMaps(e.target.value)} placeholder="https://maps.google.com/..." />
                        {linkMaps && <a href={linkMaps} target="_blank" rel="noopener noreferrer" className="text-[9px] mt-1 inline-block hover:underline" style={{ color: 'var(--text-primary)' }}>🔗 {t('Testar link no Maps')}</a>}
                    </div>

                    {/* Link Google Review — busca automática via Places */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'rgba(234,179,8,0.06)', border: '1px solid rgba(234,179,8,0.15)' }}>
                        <div className="flex items-center justify-between mb-2">
                            <label className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                ⭐ {t('Avaliação Google')}
                                <span className="ml-2 text-[9px] font-normal px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(6,214,160,0.15)', color: 'var(--aviso-verde)' }}>{t('Automático na pesquisa de satisfação')}</span>
                            </label>
                        </div>

                        {!linkGoogleReview ? (
                            <>
                                <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
                                    {t('Clique abaixo para encontrar sua clínica no Google e configurar automaticamente.')}
                                </p>
                                <button
                                    onClick={async () => {
                                        if (!nomeClinica.trim()) return
                                        setPlacesLoading(true)
                                        setPlacesResults([])
                                        try {
                                            const q = [nomeClinica, endereco].filter(Boolean).join(' ')
                                            const res = await fetch(`/api/google-places?q=${encodeURIComponent(q)}`)
                                            const data = await res.json()
                                            if (data.noKey) {
                                                alert(t('Configure a variável GOOGLE_PLACES_API_KEY para usar esta funcionalidade.'))
                                            } else {
                                                setPlacesResults(data.results || [])
                                                if ((data.results || []).length === 0) alert(t('Nenhuma clínica encontrada. Tente salvar o nome e endereço primeiro.'))
                                            }
                                        } catch { alert(t('Erro ao buscar. Tente novamente.')) }
                                        finally { setPlacesLoading(false) }
                                    }}
                                    disabled={placesLoading || !nomeClinica.trim()}
                                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-all hover:scale-[1.01] disabled:opacity-40"
                                    style={{ backgroundColor: '#EAB308', color: '#000' }}
                                >
                                    {placesLoading ? <span className="animate-spin">&#9696;</span> : '🔍'}
                                    {placesLoading ? t('Buscando...') : t('Buscar minha clínica no Google')}
                                </button>

                                {/* Resultados */}
                                {placesResults.length > 0 && (
                                    <div className="mt-3 space-y-2">
                                        <p className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>{t('Qual dessas é a sua clínica?')}</p>
                                        {placesResults.map((place, i) => (
                                            <div key={i} className="flex items-center justify-between gap-3 p-3 rounded-xl transition-all hover:scale-[1.01] cursor-pointer"
                                                style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}
                                                onClick={() => {
                                                    setLinkGoogleReview(place.linkReview)
                                                    setPlacesResults([])
                                                }}
                                            >
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[12px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{place.nome}</p>
                                                    <p className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>{place.endereco}</p>
                                                    {place.rating && <p className="text-[10px]" style={{ color: '#EAB308' }}>⭐ {place.rating} ({t('{n} avaliações', { n: place.totalRatings || 0 })})</p>}
                                                </div>
                                                <button className="px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap flex-shrink-0" style={{ backgroundColor: '#06D6A0', color: '#000' }}>
                                                    {t('Essa é a minha!')} ✓
                                                </button>
                                            </div>
                                        ))}
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t('Não encontrou? Salve o nome e endereço da clínica e tente novamente.')}</p>
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="flex items-center gap-3 p-3 rounded-xl" style={{ backgroundColor: 'rgba(6,214,160,0.08)', border: '1px solid rgba(6,214,160,0.2)' }}>
                                <span className="text-lg">✅</span>
                                <div className="flex-1">
                                    <p className="text-[12px] font-semibold" style={{ color: 'var(--aviso-verde)' }}>{t('Clínica conectada!')}</p>
                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t('A IARA vai pedir avaliação automaticamente após cada atendimento.')}</p>
                                </div>
                                <button onClick={() => { setLinkGoogleReview(''); setPlacesResults([]) }} className="text-[10px] px-2 py-1 rounded-lg" style={{ color: 'var(--text-muted)', border: '1px solid var(--border-default)' }}>{t('Trocar')}</button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Salvar Dados da Clínica */}
            <button
                onClick={() => salvarBloco('dados')}
                disabled={savingBloco === 'dados'}
                className="w-full py-2.5 rounded-xl text-[12px] font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                style={{ backgroundColor: savingBloco === 'dados' ? 'var(--forte)' : savedBloco === 'dados' ? '#16a34a' : 'var(--forte)', color: '#fff' }}
            >
                {savingBloco === 'dados' ? (
                    <><Loader2 size={14} className="animate-spin" /> {t('Salvando...')}</>
                ) : savedBloco === 'dados' ? (
                    <><Check size={14} /> {t('Salvo com sucesso!')}</>
                ) : (
                    <><Save size={14} /> {t('Salvar Dados da Clínica')}</>
                )}
            </button>

            {/* --- Diferenciais (também tab clínica) --- */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-2" style={{ color: 'var(--text-primary)' }}>
                    <Award size={15} className="text-destaque-texto" />
                    {t('Diferenciais da Clínica')}
                </h3>
                <p className="text-[10px] mb-3" style={{ color: 'var(--text-muted)' }}>{t('A IARA usa esses diferenciais para convencer as clientes a agendarem. Ex: “10 anos de experiência”, “Especialização internacional”, “Atendimento humanizado”.')}</p>

                {/* Lista de diferenciais */}
                {diferencialItems.map((item, idx) => (
                    <div key={idx} className="flex items-start gap-2 mb-2">
                        {editandoDifIdx === idx ? (
                            <>
                                <input
                                    className="flex-1 px-2 py-1.5 text-[11px] rounded-lg focus:outline-none"
                                    style={inputStyle}
                                    value={editandoDifTexto}
                                    onChange={e => setEditandoDifTexto(e.target.value)}
                                    autoFocus
                                    onKeyDown={e => {
                                        if (e.key === 'Enter' && editandoDifTexto.trim()) {
                                            const items = [...diferencialItems]; items[idx] = editandoDifTexto.trim(); setDiferencialItems(items); setEditandoDifIdx(null)
                                        }
                                        if (e.key === 'Escape') setEditandoDifIdx(null)
                                    }}
                                />
                                <button onClick={() => { const items = [...diferencialItems]; items[idx] = editandoDifTexto.trim(); setDiferencialItems(items); setEditandoDifIdx(null); }} className="text-[10px] px-2 py-1 rounded-lg" style={{ backgroundColor: 'var(--destaque-fundo)', color: '#fff' }}>✓</button>
                                <button onClick={() => setEditandoDifIdx(null)} className="text-[10px] px-2 py-1 rounded-lg" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}>✕</button>
                            </>
                        ) : (
                            <>
                                <div className="flex-1 px-2 py-1.5 text-[11px] rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
                                    {item}
                                </div>
                                <button onClick={() => { setEditandoDifIdx(idx); setEditandoDifTexto(item); }} className="p-1.5 rounded-lg hover:opacity-70 transition-opacity" style={{ color: 'var(--text-muted)' }} title={t('Editar')}>
                                    <Edit3 size={11} />
                                </button>
                                <button onClick={() => setDiferencialItems(diferencialItems.filter((_, i) => i !== idx))} className="p-1.5 rounded-lg hover:opacity-70 transition-opacity text-red-400" title={t('Excluir')}>
                                    <Trash2 size={11} />
                                </button>
                            </>
                        )}
                    </div>
                ))}

                {/* Adicionar novo diferencial */}
                <div className="flex gap-2 mt-2">
                    <input
                        className="flex-1 px-2 py-1.5 text-[11px] rounded-lg focus:outline-none"
                        style={innerInputStyle}
                        value={novoDiferencial}
                        onChange={e => setNovoDiferencial(e.target.value)}
                        placeholder={t('Ex: 10 anos de experiência em harmonização...')}
                        onKeyDown={e => {
                            if (e.key === 'Enter' && novoDiferencial.trim()) {
                                setDiferencialItems([...diferencialItems, novoDiferencial.trim()])
                                setNovoDiferencial('')
                            }
                        }}
                    />
                    <button
                        onClick={() => { if (novoDiferencial.trim()) { setDiferencialItems([...diferencialItems, novoDiferencial.trim()]); setNovoDiferencial('') } }}
                        className="text-[10px] px-3 py-1 rounded-lg flex items-center gap-1 disabled:opacity-40"
                        style={{ backgroundColor: 'var(--destaque-fundo)', color: '#fff' }}
                        disabled={!novoDiferencial.trim()}
                    >
                        <Plus size={11} /> {t('Adicionar')}
                    </button>
                </div>
            </div>

            {/* Salvar Diferenciais */}
            <button
                onClick={() => salvarBloco('diferenciais')}
                disabled={savingBloco === 'diferenciais'}
                className="w-full py-2.5 rounded-xl text-[12px] font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                style={{ backgroundColor: savingBloco === 'diferenciais' ? 'var(--forte)' : savedBloco === 'diferenciais' ? '#16a34a' : 'var(--forte)', color: '#fff' }}
            >
                {savingBloco === 'diferenciais' ? (
                    <><Loader2 size={14} className="animate-spin" /> {t('Salvando...')}</>
                ) : savedBloco === 'diferenciais' ? (
                    <><Check size={14} /> {t('Salvo com sucesso!')}</>
                ) : (
                    <><Save size={14} /> {t('Salvar Diferenciais')}</>
                )}
            </button>
            </>)}

            {/* ============ 3. PROCEDIMENTOS ============ */}
            {(section === 'all' || section === 'servicos') && (<>
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <div className="flex items-center justify-between mb-4">
                    <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>💉 {t('Procedimentos ({n})', { n: procedimentos.length })}</h3>
                    <button
                        onClick={() => { setNovoProc(true); setEditandoProc(null); setFormProc({ id: '', nome: '', valor: 0, desconto: 0, parcelas: '', duracao: '', descricao: '', profissionalIds: [], exigeSinal: false, valorSinal: '', tipoValor: 'fixo', valorAte: '', traducoes: {} }) }}
                        className="text-[11px] font-medium px-3 py-1.5 bg-forte text-white rounded-lg flex items-center gap-1.5"
                    >
                        <Plus size={12} /> {t('Adicionar')}
                    </button>
                </div>

                {/* Form novo/editar procedimento */}
                {
                    novoProc && (
                        <div className="p-4 rounded-xl mb-4 space-y-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                            <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--text-primary)' }}>{editandoProc ? t('Editar Procedimento') : t('Novo Procedimento')}</p>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="col-span-2">
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Nome')}</label>
                                    <TextoEmIdiomas idiomaClinica={idiomaClinica} original={formProc.nome} className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle}
                                        traducoes={doCampo(formProc.traducoes, 'nome')} velhas={velhasDoCampo(formProc.traducoes, 'nome', formProc.nome)} onMudar={(l, texto) => setFormProc(p => ({ ...p, traducoes: comCampo(p.traducoes, l, 'nome', texto, p.nome) }))}>
                                        <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formProc.nome} onChange={(e) => setFormProc({ ...formProc, nome: e.target.value })} placeholder={t('Ex: Micropigmentação Sobrancelhas')} />
                                    </TextoEmIdiomas>
                                    <NomeParaCliente key={editandoProc ?? 'novo'} nome={formProc.nome} idiomaClinica={idiomaClinica} pais={paisEndereco} traducoes={formProc.traducoes} aoSalvar reservar onMudar={(l, nome) => setFormProc(p => ({ ...p, traducoes: comCampo(p.traducoes, l, 'nome', nome, p.nome) }))} />
                                </div>
                                <div className="col-span-2 sm:col-span-1">
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Valor')} ({moeda})</label>
                                    <div className="flex gap-1.5">
                                        <select className="px-2 py-2 text-[12px] rounded-lg focus:outline-none shrink-0" style={innerInputStyle}
                                            value={formProc.tipoValor || 'fixo'}
                                            onChange={(e) => setFormProc({ ...formProc, tipoValor: e.target.value as TipoValor })}>
                                            <option value="fixo">{t('Valor fixo')}</option>
                                            <option value="apartir">{t('A partir de')}</option>
                                            <option value="faixa">{t('De… até…')}</option>
                                            <option value="avaliacao">{t('Só na avaliação')}</option>
                                        </select>
                                        {(formProc.tipoValor || 'fixo') !== 'avaliacao' && (
                                            <input type="number" min="0" className="w-full min-w-0 px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formProc.valor || ''} onChange={(e) => setFormProc({ ...formProc, valor: Number(e.target.value) })} placeholder={formProc.tipoValor === 'faixa' ? t('de') : '497'} />
                                        )}
                                        {formProc.tipoValor === 'faixa' && (
                                            <input type="number" min="0" className="w-full min-w-0 px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formProc.valorAte ?? ''} onChange={(e) => setFormProc({ ...formProc, valorAte: e.target.value })} placeholder={t('até')} />
                                        )}
                                    </div>
                                    <p className="text-[9px] mt-1" style={{ color: 'var(--text-muted)' }}>
                                        {formProc.tipoValor === 'apartir' ? t('A IARA diz "a partir de" e chama para avaliação.')
                                            : formProc.tipoValor === 'faixa' ? t('A IARA diz que varia entre os dois valores e chama para avaliação.')
                                            : formProc.tipoValor === 'avaliacao' ? t('A IARA não fala valor: diz que é definido na avaliação.')
                                            : t('A IARA informa este valor.')}
                                    </p>
                                </div>
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Duração (minutos)')}</label>
                                    <input type="number" min="0" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formProc.duracao || ''} onChange={(e) => setFormProc({ ...formProc, duracao: e.target.value })} placeholder={t('Apenas números. Ex: 90')} />
                                </div>
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Desconto máx. (%)')}</label>
                                    <select className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formProc.desconto} onChange={(e) => setFormProc({ ...formProc, desconto: Number(e.target.value) })}>
                                        <option value={0}>{t('Sem desconto')}</option>
                                        <option value={10}>10%</option>
                                        <option value={20}>20%</option>
                                        <option value={30}>30%</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Parcelas')}</label>
                                    <input type="number" min="0" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formProc.parcelas || ''} onChange={(e) => setFormProc({ ...formProc, parcelas: e.target.value })} placeholder={t('Ex: 12')} />
                                </div>
                            </div>
                            <div className="col-span-2">
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>📋 {t('Mais Informações')} <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{t('(opcional — ajuda a IARA falar com mais propriedade)')}</span></label>
                                <TextoEmIdiomas idiomaClinica={idiomaClinica} original={formProc.descricao || ''} linhas={2} className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none" style={innerInputStyle}
                                    traducoes={doCampo(formProc.traducoes, 'descricao')} velhas={velhasDoCampo(formProc.traducoes, 'descricao', formProc.descricao || '')} onMudar={(l, texto) => setFormProc(p => ({ ...p, traducoes: comCampo(p.traducoes, l, 'descricao', texto, p.descricao || '') }))}>
                                    <textarea
                                        className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none transition-colors resize-none h-16"
                                        style={innerInputStyle}
                                        value={formProc.descricao || ''}
                                        onChange={(e) => setFormProc({ ...formProc, descricao: e.target.value })}
                                        placeholder={t('Ex: Técnica fio a fio com pigmentos importados. Resultado natural que dura até 18 meses. Ideal para quem tem falhas ou quer redesenhar...')}
                                    />
                                </TextoEmIdiomas>
                            </div>
                            <div className="col-span-2">
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>👩‍⚕️ {t('Quem realiza este procedimento?')}</label>
                                <div className="flex flex-wrap gap-2 mt-1">
                                    {profissionais.length === 0 ? (
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t('Ninguém cadastrado ainda. Se é você quem atende, salve o serviço: em seguida a IARA oferece isso num toque.')}</p>
                                    ) : (
                                        profissionais.map((prof) => {
                                            const isChecked = formProc.profissionalIds?.includes(String(prof.id))
                                            return (
                                                <button
                                                    key={prof.id}
                                                    type="button"
                                                    onClick={() => {
                                                        const currentIds = formProc.profissionalIds || []
                                                        const newIds = currentIds.includes(String(prof.id))
                                                            ? currentIds.filter(id => id !== String(prof.id))
                                                            : [...currentIds, String(prof.id)]
                                                        setFormProc({ ...formProc, profissionalIds: newIds })
                                                    }}
                                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-medium transition-all ${isChecked ? 'bg-destaque/20 text-destaque-texto border border-destaque/30' : 'border hover:opacity-80'}`}
                                                    style={!isChecked ? { color: 'var(--text-muted)', borderColor: 'var(--border-default)' } : {}}
                                                >
                                                    {prof.tratamento ? `${prof.tratamento} ` : ''}{prof.nome}
                                                </button>
                                            )
                                        })
                                    )}
                                </div>
                            </div>
                            {/* Sinal por procedimento. Só alguns cobram — por isso fica aqui,
                                e não só na chave geral das configurações avançadas. */}
                            <div className="col-span-2 p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-card)' }}>
                                <label className="flex items-start gap-2 cursor-pointer">
                                    <input type="checkbox" checked={!!formProc.exigeSinal} onChange={(e) => setFormProc({ ...formProc, exigeSinal: e.target.checked })} className="rounded mt-0.5" />
                                    <span className="text-[11px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                                        💰 {t('Exigir sinal para agendar este procedimento')}
                                        <span className="block text-[9px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                            {t('A IARA cobra o sinal, segura o horário e só marca depois que você conferir o comprovante.')}
                                        </span>
                                    </span>
                                </label>
                                {formProc.exigeSinal && (
                                    <input
                                        type="number"
                                        min="0"
                                        className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none mt-2"
                                        style={innerInputStyle}
                                        value={formProc.valorSinal ?? ''}
                                        onChange={(e) => setFormProc({ ...formProc, valorSinal: e.target.value })}
                                        placeholder={t('Valor do sinal ({moeda}). Ex: 100', { moeda })}
                                    />
                                )}
                                {formProc.exigeSinal && !temComoPagar && <AvisoDoSinal falta={[formProc.nome.trim() || t('este procedimento')]} rotulo="Salvar e cadastrar a forma de pagamento" aoIr={async () => { if (await salvarProc()) irParaPagamento?.() }} />}
                            </div>
                            {/* Anexos sobem na hora, então precisam do procedimento já criado. */}
                            <div className="col-span-2">
                                {editandoProc ? (
                                    <AnexosProcedimento key={editandoProc} procedimentoId={Number(editandoProc)} />
                                ) : (
                                    <p className="text-[10px] p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}>
                                        📎 {t('Depois de salvar, abra o procedimento de novo para anexar fotos, vídeos ou PDFs que a IARA pode enviar.')}
                                    </p>
                                )}
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => salvarProc()} disabled={savingProc} className="text-[11px] font-medium px-4 py-2 bg-forte text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                                    {savingProc ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} {t('Salvar')}
                                </button>
                                <button onClick={() => { setNovoProc(false); setEditandoProc(null) }} className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('Cancelar')}</button>
                            </div>
                        </div>
                    )
                }

                {!novoProc && !temComoPagar && irParaPagamento && <AvisoDoSinal falta={procedimentos.filter(p => valorDoSinalNaTela(p)).map(p => p.nome)} aoIr={irParaPagamento} />}

                {/* Lista procedimentos */}
                <div className="space-y-2">
                    {procedimentos.length === 0 ? (
                        <div className="text-center py-8">
                            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Nenhum procedimento cadastrado')}</p>
                            {!novoProc && <button type="button" className="btn-primary mt-3" onClick={() => setNovoProc(true)}>{t('Cadastrar o primeiro')}</button>}
                        </div>
                    ) : (
                        procedimentos.map((p) => (
                            <div key={p.id} className="flex items-center gap-3 p-3 rounded-xl transition-colors" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                <div className="flex-1 min-w-0">
                                    <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{p.nome}</p>
                                    <div className="flex items-center gap-3 mt-1">
                                        <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{textoDoPreco(p, moeda, t)}</span>
                                        {p.duracao && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>⏱ {p.duracao} min</span>}
                                        {p.desconto > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-600">-{p.desconto}%</span>}
                                        {p.parcelas && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>💳 {p.parcelas}</span>}
                                    </div>
                                    {p.descricao && <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>📋 {p.descricao}</p>}
                                    {p.profissionaisInfo && p.profissionaisInfo.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mt-1.5 items-center">
                                            <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{t('Realizado por:')}</span>
                                            {p.profissionaisInfo.map((pr: any) => (
                                                <span key={pr.id} className="text-[9px] px-1.5 py-0.5 rounded-md bg-forte/10 text-principal dark:bg-destaque/10 dark:text-destaque-texto font-medium">
                                                    {pr.tratamento ? `${pr.tratamento} ` : ''}{pr.nome}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <button aria-label={t('Editar {nome}', { nome: p.nome })} onClick={() => editarProc(p)} className="p-1.5 rounded-lg transition-colors" style={{ color: 'var(--text-muted)' }}>
                                    <Edit3 size={13} />
                                </button>
                                <button aria-label={t('Excluir {nome}', { nome: p.nome })} onClick={() => excluirProc(p.id)} className="p-1.5 rounded-lg hover:bg-red-500/10 transition-colors" style={{ color: 'var(--text-muted)' }}>
                                    <Trash2 size={13} />
                                </button>
                            </div>
                        ))
                    )}
                </div>
            </div >

            {/* ============ 6. CURSOS ============ */}
            < div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle} >
                <div className="flex items-center justify-between mb-4">
                    <h3 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <GraduationCap size={15} className="text-destaque-texto" />
                        {t('Cursos')}
                    </h3>
                    <button role="switch" aria-checked={daCursos} aria-label={t('Cursos')}
                        onClick={() => setDaCursos(!daCursos)}
                        className={`relative w-10 h-5 rounded-full transition-colors ${daCursos ? 'bg-forte' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${daCursos ? 'translate-x-5' : ''}`} />
                    </button>
                </div>

                {
                    daCursos && (
                        <>
                            <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>{t('Cadastre seus cursos para a IARA divulgar e vender para suas clientes')}</p>

                            {!novoCurso && (
                                <button
                                    onClick={() => { setNovoCurso(true); setEditandoCurso(null); setFormCurso({ id: '', nome: '', modalidade: 'presencial', valor: 0, duracao: '', vagas: null, desconto: 0, parcelas: '', descricao: '', link: '' }) }}
                                    className="text-[11px] font-medium px-3 py-1.5 bg-forte text-white rounded-lg flex items-center gap-1.5 mb-4"
                                >
                                    <Plus size={12} /> {t('Adicionar Curso')}
                                </button>
                            )}

                            {/* Form novo/editar curso */}
                            {novoCurso && (
                                <div className="p-4 rounded-xl mb-4 space-y-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                    <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--text-primary)' }}>{editandoCurso ? t('Editar Curso') : t('Novo Curso')}</p>
                                    <div className="space-y-3">
                                        <div>
                                            <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Nome do Curso')}</label>
                                            <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.nome} onChange={(e) => setFormCurso({ ...formCurso, nome: e.target.value })} placeholder={t('Ex: Curso de Micropigmentação Labial')} />
                                        </div>

                                        {/* Modalidade pills */}
                                        <div>
                                            <label className="text-[11px] block mb-2" style={{ color: 'var(--text-muted)' }}>{t('Modalidade')}</label>
                                            <div className="flex gap-2">
                                                {['presencial', 'online', 'hibrido'].map(m => (
                                                    <button
                                                        key={m}
                                                        onClick={() => setFormCurso({ ...formCurso, modalidade: m })}
                                                        className={`px-3 py-1.5 rounded-lg text-[11px] font-medium capitalize transition-all ${formCurso.modalidade === m
                                                            ? 'bg-destaque/20 text-destaque-texto border border-destaque/30'
                                                            : 'border border-white/10 hover:bg-white/5'
                                                            }`}
                                                        style={formCurso.modalidade !== m ? { color: 'var(--text-muted)', borderColor: 'var(--border-default)' } : {}}
                                                    >
                                                        {t(m === 'hibrido' ? 'Híbrido' : m === 'online' ? 'Online' : 'Presencial')}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-3">
                                            <div>
                                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Valor ({moeda})', { moeda })}</label>
                                                <input type="number" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.valor || ''} onChange={(e) => setFormCurso({ ...formCurso, valor: Number(e.target.value) })} placeholder="2.497" />
                                            </div>
                                            <div>
                                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Duração')}</label>
                                                <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.duracao || ''} onChange={(e) => setFormCurso({ ...formCurso, duracao: e.target.value })} placeholder={t('3 dias')} />
                                            </div>
                                            <div>
                                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Vagas')}</label>
                                                <input type="number" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.vagas ?? ''} onChange={(e) => setFormCurso({ ...formCurso, vagas: e.target.value ? Number(e.target.value) : null })} placeholder="10" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Desconto máx. (%)')}</label>
                                                <select className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.desconto} onChange={(e) => setFormCurso({ ...formCurso, desconto: Number(e.target.value) })}>
                                                    <option value={0}>{t('Sem desconto')}</option>
                                                    <option value={10}>10%</option>
                                                    <option value={20}>20%</option>
                                                    <option value={30}>30%</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Parcelas')}</label>
                                                <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.parcelas || ''} onChange={(e) => setFormCurso({ ...formCurso, parcelas: e.target.value })} placeholder={t('10x sem juros')} />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Descrição detalhada')}</label>
                                            <p className="text-[9px] mb-1" style={{ color: 'var(--text-muted)' }}>{t('Quanto mais detalhes, melhor a IARA explica o curso para as clientes')}</p>
                                            <textarea
                                                className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none h-28"
                                                style={innerInputStyle}
                                                value={formCurso.descricao || ''}
                                                onChange={(e) => setFormCurso({ ...formCurso, descricao: e.target.value })}
                                                placeholder={t('Ex: Curso intensivo de 3 dias com prática em modelo real. Inclui kit completo de pigmentos, certificado internacional, e acesso ao grupo VIP de suporte por 6 meses. Aprenda as técnicas de shadow, fio a fio e aquarela...')}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>🔗 {t('Página de Vendas')} <span className="text-[9px]" style={{ opacity: 0.7 }}>{t('(opcional)')}</span></label>
                                            <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCurso.link || ''} onChange={(e) => setFormCurso({ ...formCurso, link: e.target.value })} placeholder={t('https://seusite.com/curso-micropigmentacao')} />
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <button onClick={salvarCurso} disabled={savingCurso} className="text-[11px] font-medium px-4 py-2 bg-forte text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                                            {savingCurso ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} {t('Salvar')}
                                        </button>
                                        <button onClick={() => { setNovoCurso(false); setEditandoCurso(null) }} className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('Cancelar')}</button>
                                    </div>
                                </div>
                            )}

                            {/* Lista cursos */}
                            <div className="space-y-2">
                                {cursos.length === 0 && !novoCurso ? (
                                    <div className="text-center py-6">
                                        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Nenhum curso cadastrado')}</p>
                                    </div>
                                ) : (
                                    cursos.map((c) => (
                                        <div key={c.id} className="p-3 rounded-xl transition-colors" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                            <div className="flex items-start justify-between">
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{c.nome}</p>
                                                        <span className={`text-[9px] px-2 py-0.5 rounded-full font-medium capitalize ${c.modalidade === 'presencial' ? 'bg-blue-500/10 text-blue-600'
                                                            : c.modalidade === 'online' ? 'bg-segunda/10 text-segunda-texto'
                                                                : 'bg-amber-500/10 text-amber-600'
                                                            }`}>
                                                            {c.modalidade === 'hibrido' ? t('Híbrido') : c.modalidade === 'presencial' ? t('Presencial') : c.modalidade === 'online' ? t('Online') : c.modalidade}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-3 mt-1">
                                                        <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{moeda} {c.valor}</span>
                                                        {c.duracao && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>⏱ {c.duracao}</span>}
                                                        {c.vagas && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>👥 {t('{n} vagas', { n: c.vagas })}</span>}
                                                        {c.desconto > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-600">-{c.desconto}%</span>}
                                                    </div>
                                                    {c.descricao && <p className="text-[10px] mt-1 line-clamp-2" style={{ color: 'var(--text-muted)' }}>{c.descricao}</p>}
                                                </div>
                                                <div className="flex gap-1 ml-2">
                                                    <button aria-label={t('Editar {nome}', { nome: c.nome })} onClick={() => editarCurso(c)} className="p-1.5 rounded-lg transition-colors" style={{ color: 'var(--text-muted)' }}>
                                                        <Edit3 size={13} />
                                                    </button>
                                                    <button aria-label={t('Excluir {nome}', { nome: c.nome })} onClick={() => excluirCurso(c.id)} className="p-1.5 rounded-lg hover:bg-red-500/10 transition-colors" style={{ color: 'var(--text-muted)' }}>
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </>
                    )
                }
            </div >
            </>)}

            {/* ============ 7. HORÁRIOS ============ */}
            {(section === 'all' || section === 'horarios') && (<>
            < div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle} >
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-4" style={{ color: 'var(--text-primary)' }}>
                    <Clock size={15} className="text-destaque-texto" />
                    {t('Horários de Funcionamento')}
                </h3>

                <div className="space-y-4">
                    {/* Seg-Sex */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <p className="text-[11px] font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{diasFechados ? diasQueAbrem(diasFechados, locale, t, 'long') : t('Segunda a Sexta')}</p>
                        {diasFechados && <div className="mb-3"><DiasDaSemana fechados={diasFechados} onChange={setDiasFechados} iaraCala={!!clinica && calaNoDiaFechado(clinica)} /></div>}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Horário')}</label>
                                <div className="flex items-center gap-1.5">
                                    <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioSemana)[0]} onChange={(e) => setHorarioSemana(joinTime(e.target.value, splitTime(horarioSemana)[1]))} />
                                    <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                    <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioSemana)[1]} onChange={(e) => setHorarioSemana(joinTime(splitTime(horarioSemana)[0], e.target.value))} />
                                </div>
                            </div>
                            <div>
                                <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Almoço')}</label>
                                <div className="flex items-center gap-1.5">
                                    <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoSemana)[0]} onChange={(e) => setAlmocoSemana(joinTime(e.target.value, splitTime(almocoSemana)[1]))} />
                                    <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                    <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoSemana)[1]} onChange={(e) => setAlmocoSemana(joinTime(splitTime(almocoSemana)[0], e.target.value))} />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Sábado */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center justify-between mb-2">
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Sábado')}</p>
                            <button onClick={() => { setAtendeSabado(!atendeSabado); if (!atendeSabado && !horarioSabado) setHorarioSabado(horarioSemana) }} role="switch" aria-checked={atendeSabado} aria-label={t('Sábado')} className={`relative w-9 h-5 rounded-full transition-colors ${atendeSabado ? 'bg-forte' : 'bg-gray-300 dark:bg-gray-600'}`}>
                                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${atendeSabado ? 'translate-x-4' : ''}`} />
                            </button>
                        </div>
                        {atendeSabado && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Horário')}</label>
                                    <div className="flex items-center gap-1.5">
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioSabado)[0]} onChange={(e) => setHorarioSabado(joinTime(e.target.value, splitTime(horarioSabado)[1]))} />
                                        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioSabado)[1]} onChange={(e) => setHorarioSabado(joinTime(splitTime(horarioSabado)[0], e.target.value))} />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Almoço')}</label>
                                    <div className="flex items-center gap-1.5">
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoSabado)[0]} onChange={(e) => setAlmocoSabado(joinTime(e.target.value, splitTime(almocoSabado)[1]))} />
                                        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoSabado)[1]} onChange={(e) => setAlmocoSabado(joinTime(splitTime(almocoSabado)[0], e.target.value))} />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Domingo */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center justify-between mb-2">
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Domingo')}</p>
                            <button onClick={() => { setAtendeDomingo(!atendeDomingo); if (!atendeDomingo && !horarioDomingo) setHorarioDomingo(horarioSemana) }} role="switch" aria-checked={atendeDomingo} aria-label={t('Domingo')} className={`relative w-9 h-5 rounded-full transition-colors ${atendeDomingo ? 'bg-forte' : 'bg-gray-300 dark:bg-gray-600'}`}>
                                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${atendeDomingo ? 'translate-x-4' : ''}`} />
                            </button>
                        </div>
                        {atendeDomingo && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Horário')}</label>
                                    <div className="flex items-center gap-1.5">
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioDomingo)[0]} onChange={(e) => setHorarioDomingo(joinTime(e.target.value, splitTime(horarioDomingo)[1]))} />
                                        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioDomingo)[1]} onChange={(e) => setHorarioDomingo(joinTime(splitTime(horarioDomingo)[0], e.target.value))} />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Almoço')}</label>
                                    <div className="flex items-center gap-1.5">
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoDomingo)[0]} onChange={(e) => setAlmocoDomingo(joinTime(e.target.value, splitTime(almocoDomingo)[1]))} />
                                        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoDomingo)[1]} onChange={(e) => setAlmocoDomingo(joinTime(splitTime(almocoDomingo)[0], e.target.value))} />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Feriado */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center justify-between mb-2">
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Feriados')}</p>
                            <button onClick={() => setAtendeFeriado(!atendeFeriado)} className={`relative w-9 h-5 rounded-full transition-colors ${atendeFeriado ? 'bg-forte' : 'bg-gray-300 dark:bg-gray-600'}`}>
                                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${atendeFeriado ? 'translate-x-4' : ''}`} />
                            </button>
                        </div>
                        {atendeFeriado && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Horário')}</label>
                                    <div className="flex items-center gap-1.5">
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioFeriado)[0]} onChange={(e) => setHorarioFeriado(joinTime(e.target.value, splitTime(horarioFeriado)[1]))} />
                                        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(horarioFeriado)[1]} onChange={(e) => setHorarioFeriado(joinTime(splitTime(horarioFeriado)[0], e.target.value))} />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Almoço')}</label>
                                    <div className="flex items-center gap-1.5">
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoFeriado)[0]} onChange={(e) => setAlmocoFeriado(joinTime(e.target.value, splitTime(almocoFeriado)[1]))} />
                                        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{t('às')}</span>
                                        <input type="time" className="flex-1 px-2 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={splitTime(almocoFeriado)[1]} onChange={(e) => setAlmocoFeriado(joinTime(splitTime(almocoFeriado)[0], e.target.value))} />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}><FeriadosDaClinica versao={savedBloco} />
                        {feriadosFecham && <p data-feriados-fecham role="status" className="text-[13px] font-semibold mt-2" style={{ color: 'var(--aviso-verde)' }}>✓ {t('Horário salvo. Agora a agenda fecha nos feriados nacionais. Quem já está marcado continua.')}</p>}</div>

                    {/* Intervalo entre atendimentos */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <p className="text-[11px] font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{t('Intervalo entre atendimentos')}</p>
                        <div className="flex gap-2 flex-wrap">
                            {[0, 5, 10, 15, 30, 60].map(min => (
                                <button
                                    key={min}
                                    onClick={() => setIntervaloAtendimento(min)}
                                    className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all ${intervaloAtendimento === min
                                        ? 'bg-destaque/20 text-destaque-texto border border-destaque/30'
                                        : 'border hover:opacity-80'
                                        }`}
                                    style={intervaloAtendimento !== min ? { color: 'var(--text-muted)', borderColor: 'var(--border-default)' } : {}}
                                >
                                    {min === 0 ? t('Sem intervalo') : `${min} min`}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Antecedência mínima */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <p className="text-[11px] font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{t('Antecedência mínima para agendar')}</p>
                        <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={antecedenciaMinima} onChange={(e) => setAntecedenciaMinima(e.target.value)} placeholder={t('Ex: Pelo menos 2 horas antes, ou só para o dia seguinte')} />
                    </div>
                </div>
            </div >

            {/* Salvar Horários */}
            <button
                onClick={() => salvarBloco('horarios')}
                disabled={savingBloco === 'horarios'}
                className="w-full py-2.5 rounded-xl text-[12px] font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                style={{ backgroundColor: savingBloco === 'horarios' ? 'var(--forte)' : savedBloco === 'horarios' ? '#16a34a' : 'var(--forte)', color: '#fff' }}
            >
                {savingBloco === 'horarios' ? (
                    <><Loader2 size={14} className="animate-spin" /> {t('Salvando...')}</>
                ) : savedBloco === 'horarios' ? (
                    <><Check size={14} /> {t('Salvo com sucesso!')}</>
                ) : (
                    <><Save size={14} /> {t('Salvar Horários')}</>
                )}
            </button>
            </>)}

            {/* ============ 8. PROMOÇÕES ============ */}
            {(section === 'all' || section === 'servicos') && (<>
            < div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle} >
                <div className="flex items-center justify-between mb-4">
                    <h3 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Tag size={15} className="text-destaque-texto" />
                        {t('Promoções')}
                    </h3>
                    {!novaPromo && (
                        <button onClick={() => { setNovaPromo(true); setEditandoPromo(null); setFormPromo({ nome: '', descricao: '', instrucaoIara: '', tipoDesconto: 'percentual', valorDesconto: 0, dataInicio: '', dataFim: '', procedimentoIds: [] }) }} className="text-[11px] font-medium px-3 py-1.5 bg-forte text-white rounded-lg flex items-center gap-1.5">
                            <Plus size={12} /> {t('Nova Promoção')}
                        </button>
                    )}
                </div>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>{t('Cadastre promoções com período e a IARA divulga automaticamente durante a vigência')}</p>

                {
                    novaPromo && (
                        <div className="p-4 rounded-xl mb-4 space-y-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                            <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--text-primary)' }}>{editandoPromo ? t('Editar Promoção') : t('Nova Promoção')}</p>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Nome da Promoção')}</label>
                                <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formPromo.nome} onChange={e => setFormPromo({ ...formPromo, nome: e.target.value })} placeholder={t('Ex: Abril da Micropigmentação')} />
                            </div>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Procedimentos na promoção')}</label>
                                <div className="flex flex-wrap gap-2">
                                    {procedimentos.map(p => (
                                        <button key={p.id} onClick={() => {
                                            const sid = String(p.id)
                                            const ids = formPromo.procedimentoIds.includes(sid) ? formPromo.procedimentoIds.filter(id => id !== sid) : [...formPromo.procedimentoIds, sid]
                                            setFormPromo({ ...formPromo, procedimentoIds: ids })
                                        }} className={`px-2.5 py-1 rounded-lg text-[10px] font-medium transition-all ${formPromo.procedimentoIds.includes(String(p.id)) ? 'bg-destaque/20 text-destaque-texto border border-destaque/30' : 'border hover:opacity-80'}`} style={!formPromo.procedimentoIds.includes(String(p.id)) ? { color: 'var(--text-muted)', borderColor: 'var(--border-default)' } : {}}>
                                            {p.nome} — {textoDoPreco(p, moeda, t)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Tipo')}</label>
                                    <select className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formPromo.tipoDesconto} onChange={e => setFormPromo({ ...formPromo, tipoDesconto: e.target.value })}>
                                        <option value="percentual">{t('Desconto %')}</option>
                                        <option value="valor_fixo">{t('Valor fixo ({moeda})', { moeda })}</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{formPromo.tipoDesconto === 'percentual' ? t('Desconto (%)') : t('Desconto ({moeda})', { moeda })}</label>
                                    <input type="number" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formPromo.valorDesconto || ''} onChange={e => setFormPromo({ ...formPromo, valorDesconto: Number(e.target.value) })} placeholder="20" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Início')}</label>
                                    <input type="date" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formPromo.dataInicio} onChange={e => setFormPromo({ ...formPromo, dataInicio: e.target.value })} />
                                </div>
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Fim')}</label>
                                    <input type="date" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formPromo.dataFim} onChange={e => setFormPromo({ ...formPromo, dataFim: e.target.value })} />
                                </div>
                            </div>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Descrição da promoção')}</label>
                                <textarea className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none h-16" style={innerInputStyle} value={formPromo.descricao} onChange={e => setFormPromo({ ...formPromo, descricao: e.target.value })} placeholder={t('Ex: Mês da Micropigmentação! 20% de desconto em todos os procedimentos de micro...')} />
                            </div>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Como a IARA deve agir')}</label>
                                <textarea className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none h-16" style={innerInputStyle} value={formPromo.instrucaoIara} onChange={e => setFormPromo({ ...formPromo, instrucaoIara: e.target.value })} placeholder={t('Ex: Quando a cliente perguntar sobre micro, falar que estamos com promoção especial. Criar urgência mencionando que são poucas vagas...')} />
                            </div>
                            <div className="flex gap-2">
                                <button onClick={salvarPromo} disabled={savingPromo} className="text-[11px] font-medium px-4 py-2 bg-forte text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                                    {savingPromo ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} {t('Salvar')}
                                </button>
                                <button onClick={() => { setNovaPromo(false); setEditandoPromo(null) }} className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('Cancelar')}</button>
                            </div>
                        </div>
                    )
                }

                <div className="space-y-2">
                    {promocoes.length === 0 && !novaPromo ? (
                        <div className="text-center py-6"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Nenhuma promoção ativa')}</p></div>
                    ) : (
                        promocoes.map(p => {
                            const hoje = new Date().toISOString().split('T')[0]
                            const ativa = p.dataInicio <= hoje && p.dataFim >= hoje
                            const procsNomes = procedimentos.filter(pr => p.procedimentos.some(pp => pp.procedimentoId === pr.id)).map(pr => pr.nome)
                            return (
                                <div key={p.id} className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                    <div className="flex items-start justify-between">
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2">
                                                <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{p.nome}</p>
                                                <span className={`text-[9px] px-2 py-0.5 rounded-full font-medium ${ativa ? 'bg-green-500/10 text-green-600' : 'bg-gray-500/10 text-apagado'}`}>
                                                    {/* Com o emoji na chave: "Agendada" sozinho já é traduzido no CRM com outro sentido. */}
                                                    {ativa ? t('🟢 Ativa') : t('⏳ Agendada')}
                                                </span>
                                            </div>
                                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                                {p.tipoDesconto === 'percentual' ? t('{valor}% off', { valor: p.valorDesconto }) : t('{moeda} {valor} off', { moeda, valor: p.valorDesconto })} • {t('{inicio} a {fim}', { inicio: new Date(p.dataInicio).toLocaleDateString(locale), fim: new Date(p.dataFim).toLocaleDateString(locale) })}
                                            </p>
                                            {procsNomes.length > 0 && <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>📋 {procsNomes.join(', ')}</p>}
                                        </div>
                                        <button aria-label={t('Excluir {nome}', { nome: p.nome })} onClick={() => excluirPromo(p.id)} className="p-1.5 rounded-lg hover:bg-red-500/10" style={{ color: 'var(--text-muted)' }}><Trash2 size={13} /></button>
                                    </div>
                                </div>
                            )
                        })
                    )}
                </div>
            </div >

            {/* ============ 9. COMBOS ============ */}
            < div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle} >
                <div className="flex items-center justify-between mb-4">
                    <h3 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Package size={15} className="text-destaque-texto" />
                        {t('Combos / Pacotes')}
                    </h3>
                    {!novoCombo && (
                        <button onClick={() => { setNovoCombo(true); setEditandoCombo(null); setFormCombo({ nome: '', descricao: '', valorCombo: 0, procedimentoIds: [] }) }} className="text-[11px] font-medium px-3 py-1.5 bg-forte text-white rounded-lg flex items-center gap-1.5">
                            <Plus size={12} /> {t('Novo Combo')}
                        </button>
                    )}
                </div>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>{t('Monte pacotes com vários procedimentos e a IARA oferece para as clientes')}</p>

                {
                    novoCombo && (
                        <div className="p-4 rounded-xl mb-4 space-y-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                            <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--text-primary)' }}>{editandoCombo ? t('Editar Combo') : t('Novo Combo')}</p>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Nome do Combo')}</label>
                                <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCombo.nome} onChange={e => setFormCombo({ ...formCombo, nome: e.target.value })} placeholder={t('Ex: Pacote Noiva Completa')} />
                            </div>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Selecione os procedimentos')}</label>
                                <div className="flex flex-wrap gap-2">
                                    {procedimentos.map(p => (
                                        <button key={p.id} onClick={() => {
                                            const sid = String(p.id)
                                            const ids = formCombo.procedimentoIds.includes(sid) ? formCombo.procedimentoIds.filter(id => id !== sid) : [...formCombo.procedimentoIds, sid]
                                            setFormCombo({ ...formCombo, procedimentoIds: ids })
                                        }} className={`px-2.5 py-1 rounded-lg text-[10px] font-medium transition-all ${formCombo.procedimentoIds.includes(String(p.id)) ? 'bg-destaque/20 text-destaque-texto border border-destaque/30' : 'border hover:opacity-80'}`} style={!formCombo.procedimentoIds.includes(String(p.id)) ? { color: 'var(--text-muted)', borderColor: 'var(--border-default)' } : {}}>
                                            {p.nome} — {textoDoPreco(p, moeda, t)}
                                        </button>
                                    ))}
                                </div>
                                {formCombo.procedimentoIds.length > 0 && (
                                    <p className="text-[10px] mt-2" style={{ color: 'var(--text-muted)' }}>
                                        💰 {t('Valor individual: {moeda} {valor}', { moeda, valor: procedimentos.filter(p => formCombo.procedimentoIds.includes(String(p.id))).reduce((s, p) => s + Number(p.valor), 0).toFixed(2) })}
                                    </p>
                                )}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Valor do Combo ({moeda})', { moeda })}</label>
                                    <input type="number" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formCombo.valorCombo || ''} onChange={e => setFormCombo({ ...formCombo, valorCombo: Number(e.target.value) })} placeholder="1.200" />
                                </div>
                            </div>
                            <div>
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Descrição do combo')}</label>
                                <textarea className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none h-16" style={innerInputStyle} value={formCombo.descricao} onChange={e => setFormCombo({ ...formCombo, descricao: e.target.value })} placeholder={t('Ex: Pacote completo para noivas com limpeza de pele, design de sobrancelhas e micropigmentação labial...')} />
                            </div>
                            <div className="flex gap-2">
                                <button onClick={salvarCombo} disabled={savingCombo} className="text-[11px] font-medium px-4 py-2 bg-forte text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                                    {savingCombo ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} {t('Salvar')}
                                </button>
                                <button onClick={() => { setNovoCombo(false); setEditandoCombo(null) }} className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t('Cancelar')}</button>
                            </div>
                        </div>
                    )
                }

                <div className="space-y-2">
                    {combos.length === 0 && !novoCombo ? (
                        <div className="text-center py-6"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Nenhum combo cadastrado')}</p></div>
                    ) : (
                        combos.map(c => {
                            const procsNomes = procedimentos.filter(p => c.procedimentos.some(cp => cp.procedimentoId === p.id)).map(p => p.nome)
                            const economia = c.valorOriginal - c.valorCombo
                            return (
                                <div key={c.id} className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                    <div className="flex items-start justify-between">
                                        <div className="flex-1">
                                            <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{c.nome}</p>
                                            <div className="flex items-center gap-3 mt-1">
                                                <span className="text-[10px] line-through" style={{ color: 'var(--text-muted)' }}>{moeda} {c.valorOriginal}</span>
                                                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{moeda} {c.valorCombo}</span>
                                                {economia > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-600">{t('Economia {moeda} {valor}', { moeda, valor: economia.toFixed(0) })}</span>}
                                            </div>
                                            {procsNomes.length > 0 && <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>📋 {procsNomes.join(' + ')}</p>}
                                        </div>
                                        <button aria-label={t('Excluir {nome}', { nome: c.nome })} onClick={() => excluirCombo(c.id)} className="p-1.5 rounded-lg hover:bg-red-500/10" style={{ color: 'var(--text-muted)' }}><Trash2 size={13} /></button>
                                    </div>
                                </div>
                            )
                        })
                    )}
                </div>
            </div >

            {/* ============ ORIENTAÇÕES PÓS-PROCEDIMENTO (última etapa de Serviços) ============ */}
            <div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle}>
                <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Heart size={15} className="text-destaque-texto" />
                        {t('Orientações Pós-Procedimento ({n})', { n: cuidadosPos.length })}
                    </h3>
                    <button onClick={handleAddCuidadoPos} disabled={procedimentos.length === 0} className="text-[11px] px-3 py-1.5 bg-forte text-white rounded-lg flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"><Plus size={12} /> {t('Adicionar')}</button>
                </div>
                <div className="p-2 rounded-lg mb-3 bg-amber-500/10">
                    <p className="text-[10px] font-medium text-amber-600">💡 {t('A IARA passa estes cuidados para a cliente depois do procedimento: o que ela faz ou evita e por quanto tempo. Produto (pomada, creme) só entra se você marcar e autorizar.')}</p>
                </div>
                {procedimentos.length === 0 ? (
                    <div className="p-4 rounded-lg text-center" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px dashed var(--border-default)' }}>
                        <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>⚠️ {t('Cadastre seus procedimentos primeiro')}</p>
                        <p className="text-[9px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Você precisa cadastrar os procedimentos na seção acima antes de adicionar orientações pós-procedimento.')}</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {cuidadosPos.map((item, i) => (
                            <div key={i} className="p-3 rounded-xl space-y-2" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-bold" style={{ color: 'var(--destaque-texto)' }}>{t('Orientação {n}', { n: i + 1 })}</span>
                                    <button onClick={() => setCuidadosPos(cuidadosPos.filter((_, j) => j !== i))} className="p-1 rounded hover:bg-red-500/10" style={{ color: 'var(--text-muted)' }}><Trash2 size={11} /></button>
                                </div>
                                <select className="w-full px-2 py-1.5 text-[11px] rounded-lg focus:outline-none" style={innerInputStyle}
                                    value={item.procedimentoNome} onChange={e => mudarOrientacao(i, { procedimentoNome: e.target.value })}>
                                    <option value="">{t('Selecione o procedimento...')}</option>
                                    {procedimentos.map(p => (
                                        <option key={p.id} value={p.nome}>{p.nome}</option>
                                    ))}
                                </select>

                                <p className="text-[10px] font-semibold pt-1" style={{ color: 'var(--text-primary)' }}>{t('Cuidados: o que fazer ou evitar, e por quanto tempo')}</p>
                                {item.cuidados.map((c, k) => (
                                    <div key={k} className="flex gap-1.5">
                                        <input className="flex-1 min-w-0 px-2 py-1.5 text-[11px] rounded-lg focus:outline-none" style={innerInputStyle}
                                            value={c.oQue} onChange={e => mudarCuidado(i, k, { oQue: e.target.value })}
                                            placeholder={t('Ex: Não lavar a região')} />
                                        <input className="w-[130px] shrink-0 px-2 py-1.5 text-[11px] rounded-lg focus:outline-none" style={innerInputStyle}
                                            value={c.tempo} onChange={e => mudarCuidado(i, k, { tempo: e.target.value })}
                                            placeholder={t('Ex: 24 horas')} />
                                        <button onClick={() => mudarOrientacao(i, { cuidados: item.cuidados.filter((_, j) => j !== k) })} className="p-1 rounded hover:bg-red-500/10 shrink-0" style={{ color: 'var(--text-muted)' }}><Trash2 size={11} /></button>
                                    </div>
                                ))}
                                <button onClick={() => mudarOrientacao(i, { cuidados: [...item.cuidados, { oQue: '', tempo: '' }] })} className="text-[10px] font-medium flex items-center gap-1" style={{ color: 'var(--text-primary)' }}><Plus size={10} /> {t('Adicionar cuidado')}</button>

                                <label className="flex items-start gap-2 pt-2 cursor-pointer">
                                    <input type="checkbox" className="mt-0.5" checked={!!item.produto}
                                        onChange={e => e.target.checked ? setDisclaimerPosIdx(i) : mudarOrientacao(i, { produto: null })} />
                                    <span className="text-[10px]" style={{ color: 'var(--text-primary)' }}>{t('Recomendar um produto (pomada, creme, protetor…)')}</span>
                                </label>
                                {item.produto && (
                                    <div className="space-y-1.5 pl-5">
                                        <input className="w-full px-2 py-1.5 text-[11px] rounded-lg focus:outline-none" style={innerInputStyle}
                                            value={item.produto.nome} onChange={e => mudarOrientacao(i, { produto: { ...item.produto!, nome: e.target.value } })}
                                            placeholder={t('Nome do produto (Ex: Bepantol Derma)')} />
                                        <input className="w-full px-2 py-1.5 text-[11px] rounded-lg focus:outline-none" style={innerInputStyle}
                                            value={item.produto.comoUsar} onChange={e => mudarOrientacao(i, { produto: { ...item.produto!, comoUsar: e.target.value } })}
                                            placeholder={t('Como usar (Ex: Aplicar fina camada 3x ao dia por 7 dias)')} />
                                        {item.produto.autorizadoEm && (
                                            <p className="text-[9px] font-medium text-green-600">✅ {t('Você autorizou a IARA a indicar este produto em {data}.', { data: new Date(item.produto.autorizadoEm).toLocaleDateString(locale) })}</p>
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
                <button
                    onClick={() => salvarBloco('cuidados')}
                    disabled={savingBloco === 'cuidados'}
                    className="w-full mt-4 py-2.5 rounded-xl text-[12px] font-medium flex items-center justify-center gap-2 transition-colors"
                    style={{ backgroundColor: savedBloco === 'cuidados' ? '#16a34a' : 'var(--forte)', color: '#fff' }}
                >
                    {savingBloco === 'cuidados' ? (
                        <><Loader2 size={14} className="animate-spin" /> {t('Salvando...')}</>
                    ) : savedBloco === 'cuidados' ? (
                        <><Check size={14} /> {t('Salvo com sucesso!')}</>
                    ) : (
                        <><Save size={14} /> {t('Salvar Orientações')}</>
                    )}
                </button>
            </div>
            </>)}

            {/* ============ 10. PERSONALIZAÇÃO VIP ============ */}
            {(section === 'all' || section === 'avancado') && (<>
            < div className="backdrop-blur-xl rounded-2xl p-5" style={cardStyle} >
                <h3 className="text-[13px] font-semibold flex items-center gap-2 mb-4" style={{ color: 'var(--text-primary)' }}>
                    <Heart size={15} className="text-destaque-texto" />
                    {t('Pagamento, sinal e redes sociais')}
                </h3>
                <p className="text-[10px] mb-4" style={{ color: 'var(--text-muted)' }}>{t('Quanto mais detalhes, mais inteligente e personalizada a IARA fica para sua clínica')}</p>

                <div className="space-y-4">
                    {/* Localização — link Maps (endereço já está na seção Clínica) */}

                    {/* Formas de pagamento */}
                    <div id="formas-de-pagamento" className="p-3 rounded-xl scroll-mt-24" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center gap-2 mb-2">
                            <CreditCard size={13} className="text-destaque-texto" />
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Formas de Pagamento')}</p>
                        </div>
                        <div className="flex flex-wrap gap-3 mb-2">
                            {/* As formas do país da clínica: Espanha não tem PIX, tem Bizum. */}
                            {formasDoPais(paisEndereco).map(forma => (
                                <label key={forma.chave} className="flex items-center gap-1.5 cursor-pointer">
                                    <input type="checkbox" checked={!!formasPagamento[forma.chave]} onChange={e => setFormasPagamento({ ...formasPagamento, [forma.chave]: e.target.checked })} className="rounded" />
                                    <span className="text-[11px]" style={{ color: 'var(--text-primary)' }}>{t(forma.rotulo)}</span>
                                </label>
                            ))}
                        </div>
                        {formasDoPais(paisEndereco).filter(f => f.campoDado && formasPagamento[f.chave]).map(f => (
                            <input key={f.chave} className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none mb-2" style={innerInputStyle}
                                value={String(formasPagamento[f.campoDado!] ?? '')}
                                onChange={e => setFormasPagamento({ ...formasPagamento, [f.campoDado!]: e.target.value })}
                                placeholder={t(f.exemploDado || '')} />
                        ))}
                        <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={formasPagamento.observacoes} onChange={e => setFormasPagamento({ ...formasPagamento, observacoes: e.target.value })} placeholder={t('Observações: Ex: aceitamos cartão em até 6x sem juros')} />
                    </div>

                    {/* Cobrar para agendar — vem logo depois das formas de pagamento porque usa o mesmo dado */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center gap-2 mb-2">
                            <ShieldCheck size={13} className="text-destaque-texto" />
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Cobrar para agendar')}</p>
                        </div>
                        <label className="flex items-start gap-2 cursor-pointer mb-2">
                            <input type="checkbox" checked={cobrarParaAgendar} onChange={e => setCobrarParaAgendar(e.target.checked)} className="rounded mt-0.5" />
                            <span className="text-[11px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                                {t('Exigir sinal em todos os serviços')}
                                <span className="block text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                    {t('A IARA pede o sinal, manda seus dados de pagamento e segura o horário. Quando a cliente envia o comprovante, você recebe pra conferir — só depois do seu OK a IARA confirma.')}
                                </span>
                            </span>
                        </label>

                        {/* A opção daqui é a geral. O serviço com sinal próprio cobra com ela desmarcada, e a tela tem de dizer isso. */}
                        {!cobrarParaAgendar && comSinalProprio.length > 0 && (
                            <p data-sinal-por-servico className="text-[14px] p-2 rounded-lg" style={{ border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                                <b>{t('O sinal já é cobrado em:')}</b> {comSinalProprio.map(p => `${p.nome} (${Number(p.valorSinal).toLocaleString(locale, { style: 'currency', currency: moedaClinica || 'BRL' })})`).join(', ')}. {t('Nos outros serviços a cliente marca sem pagar antes.')}
                            </p>
                        )}

                        {cobrarParaAgendar && (
                            <div className="space-y-2 mt-3">
                                {!dadoParaSinal(formasPagamento, paisEndereco) && !linkPagamentoSinal.trim() && (
                                    <p className="text-[10px] p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                        ⚠️ {t('Marque uma forma de pagamento acima e preencha o número/chave (ou coloque um link de pagamento) — sem isso a IARA não tem como cobrar.')}
                                    </p>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Valor do sinal ({moeda})', { moeda })}</label>
                                        <input type="number" min="0" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={valorSinalPadrao} onChange={e => setValorSinalPadrao(e.target.value)} placeholder={t('Ex: 100')} />
                                    </div>
                                    <div>
                                        <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Segurar o horário por (min)')}</label>
                                        <input type="number" min="0" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={minutosReservaSinal} onChange={e => setMinutosReservaSinal(e.target.value)} placeholder="30" />
                                    </div>
                                </div>
                                <textarea className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none h-16" style={innerInputStyle} value={mensagemSinal} onChange={e => setMensagemSinal(e.target.value)} placeholder={t('Mensagem opcional. Ex: O sinal é descontado do valor final e garante sua vaga na agenda.')} />

                                <div>
                                    <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>
                                        🔗 {t('Link de pagamento (opcional)')}
                                    </label>
                                    <input type="url" className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={linkPagamentoSinal} onChange={e => setLinkPagamentoSinal(e.target.value)} placeholder="https://... (Asaas, Mercado Pago, InfinitePay, PagSeguro)" />
                                    <p className="text-[9px] mt-1" style={{ color: 'var(--text-muted)' }}>
                                        {t('Se o sinal é sempre o mesmo valor, cole aqui o link da sua maquininha ou banco — ele já leva o valor. A IARA manda o link no lugar dos dados de pagamento, e a cliente paga sem digitar nada.')}
                                    </p>
                                </div>

                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                    {t('Vale para todos os procedimentos. Quer cobrar só em alguns? Configure o sinal procedimento por procedimento na aba Serviços — lá o valor específico manda.')}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Redes sociais */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center gap-2 mb-2">
                            <Instagram size={13} className="text-destaque-texto" />
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Redes Sociais')}</p>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={redesSociais.instagram} onChange={e => setRedesSociais({ ...redesSociais, instagram: e.target.value })} placeholder="@instagram" />
                            <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={redesSociais.tiktok} onChange={e => setRedesSociais({ ...redesSociais, tiktok: e.target.value })} placeholder="@tiktok" />
                            <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={redesSociais.facebook} onChange={e => setRedesSociais({ ...redesSociais, facebook: e.target.value })} placeholder="Facebook" />
                            <input className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none" style={innerInputStyle} value={redesSociais.site} onChange={e => setRedesSociais({ ...redesSociais, site: e.target.value })} placeholder={t('www.seusite.com.br')} />
                        </div>
                    </div>

                    {/* Política de cancelamento */}
                    <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="flex items-center gap-2 mb-2">
                            <ShieldCheck size={13} className="text-destaque-texto" />
                            <p className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Política de Cancelamento')}</p>
                        </div>
                        <TextoEmIdiomas idiomaClinica={idiomaClinica} original={politicaCancelamento} linhas={3} className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none" style={innerInputStyle}
                            traducoes={doCampo(politicaTraduzida, 'politicaCancelamento')} velhas={velhasDoCampo(politicaTraduzida, 'politicaCancelamento', politicaCancelamento)} onMudar={(l, texto) => setPoliticaTraduzida(p => comCampo(p, l, 'politicaCancelamento', texto, politicaCancelamento))}>
                            <textarea className="w-full px-3 py-2 text-[12px] rounded-lg focus:outline-none resize-none h-20" style={innerInputStyle} value={politicaCancelamento} onChange={e => setPoliticaCancelamento(e.target.value)} placeholder={t('Ex: Cancelamentos devem ser feitos com 24h de antecedência. Reagendamentos sem custo. No-show será cobrado 50% do valor...')} />
                        </TextoEmIdiomas>
                    </div>



                </div>
            </div >

            {/* Salvar Personalização VIP */}
            <button
                onClick={() => salvarBloco('vip')}
                disabled={savingBloco === 'vip'}
                className="w-full py-2.5 rounded-xl text-[12px] font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                style={{ backgroundColor: savingBloco === 'vip' ? 'var(--forte)' : savedBloco === 'vip' ? '#16a34a' : 'var(--forte)', color: '#fff' }}
            >
                {savingBloco === 'vip' ? (
                    <><Loader2 size={14} className="animate-spin" /> {t('Salvando...')}</>
                ) : savedBloco === 'vip' ? (
                    <><Check size={14} /> {t('Salvo com sucesso!')}</>
                ) : (
                    <><Save size={14} /> {t('Salvar esta parte')}</>
                )}
            </button>

            {/* ============ BOTÃO SALVAR TUDO ============ */}
            {erroSalvar && <p role="alert" className="text-[12px] text-red-500 text-center">{erroSalvar}</p>}
            < button
                onClick={handleSalvarComDisclaimer}
                disabled={saving}
                className="w-full py-3 bg-forte text-white rounded-xl text-[13px] font-medium flex items-center justify-center gap-2 hover:bg-forte/90 transition-colors disabled:opacity-50"
            >
                {
                    saving ? (
                        <> <Loader2 size={16} className="animate-spin" /> {t('Salvando...')}</>
                    ) : saved ? (
                        <><Check size={16} /> {t('Salvo com sucesso!')}</>
                    ) : (
                        <><Save size={16} /> {t('Salvar Todas as Configurações')}</>
                    )
                }
            </button >
            </>)}

            {/* ============ MODAL DISCLAIMER PÓS-PROCEDIMENTO ============ */}
            {disclaimerPosIdx !== null && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="w-full max-w-md rounded-2xl p-6 space-y-4" style={{ backgroundColor: 'var(--bg-card)' }}>
                        <div className="flex items-center gap-2">
                            <ShieldCheck size={20} className="text-amber-500" />
                            <h3 className="text-[14px] font-bold" style={{ color: 'var(--text-primary)' }}>{t('Termo de Responsabilidade')}</h3>
                        </div>
                        <div className="p-3 rounded-lg bg-amber-500/10">
                            <p className="text-[11px] leading-relaxed text-amber-700 font-semibold mb-2">
                                ⚠️ {t('Atenção: Leia com cuidado antes de prosseguir.')}
                            </p>
                            <p className="text-[10px] leading-relaxed text-amber-700 mb-2">
                                {t('A IARA é uma inteligência artificial e')} <strong>{t('não recomenda procedimentos, tratamentos nem prescreve nenhum tipo de orientação médica')}</strong>{t('. Ela apenas transmite as informações que você, profissional, cadastrar.')}
                            </p>
                            <p className="text-[11px] leading-relaxed text-amber-700 font-medium">
                                {t('Ao recomendar um produto, você declara que:')}
                            </p>
                            <ul className="text-[10px] mt-2 space-y-1.5 text-amber-700 list-disc pl-4">
                                <li><strong>{t('Todas as orientações são de sua total e exclusiva responsabilidade')}</strong>{t(', incluindo produtos, dosagens e restrições.')}</li>
                                <li>{t('A IARA atua')} <strong>{t('apenas como meio de transmissão')}</strong> {t('e não se responsabiliza pelo conteúdo cadastrado.')}</li>
                                <li>{t('Você autoriza a IARA a indicar este produto às suas clientes, e ela só indica os produtos que você autorizar aqui.')}</li>
                                <li>{t('Esta autorização ficará')} <strong>{t('registrada com data e hora')}</strong> {t('no cadastro da sua clínica para fins de comprovação.')}</li>
                            </ul>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => setDisclaimerPosIdx(null)} className="flex-1 py-2 rounded-lg text-[11px] font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{t('Cancelar')}</button>
                            <button onClick={confirmarDisclaimer} className="flex-1 py-2 rounded-lg text-[11px] font-medium bg-forte text-white">{t('Li e Autorizo')}</button>
                        </div>
                    </div>
                </div>
            )}
        </div >
    )
}
