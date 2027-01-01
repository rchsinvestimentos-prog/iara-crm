'use client'

import { useEffect, useState } from 'react'
import SomentePro from '@/components/SomentePro'
import ConferenciaDaFicha from '@/components/ConferenciaDaFicha'
import { horaNoFuso, useFusoClinica } from '@/lib/fuso-clinica'
import { BotaoTraduzir, comCampo, doCampo, EscolhaDeIdioma, TextoEmIdiomas, velhasDoCampo } from '@/components/IdiomaDaPaciente'
import { conviteDaAnamnese, CONVITE } from '@/lib/anamnese-convite'
import { linguaDoIdioma, linguaEscolhida, LINGUAS, marcaDoTexto, PERGUNTA_PRONTA, opcoesEmDia, perguntaNaLingua, traducaoEmDia, type Lingua, type PerguntaTraduzida, type Traducoes } from '@/lib/lingua'
import { eDeOutra, mesmoNome } from '@/lib/nomes'
import { useT } from '@/components/IdiomaProvider'
import { useBuscaDePessoas, type Pessoa } from '@/lib/buscar-pessoas'
import { numeroParaWhatsapp } from '@/lib/telefone'
import { PAISES_WHATSAPP } from '@/components/CampoWhatsapp'

// "+" = outro país: a pessoa digita o número inteiro.
const DDIS = PAISES_WHATSAPP.map(p => `+${p.ddi}`)
import { 
    Stethoscope, Plus, ClipboardList, Eye, Trash2, Edit2, 
    ShieldCheck, X, Save, Send, Copy, Check, MessageSquare, Download
} from 'lucide-react'
import { confirmar } from '@/lib/dentro'
import ListaQueCabe from '@/components/ListaQueCabe'

interface Pergunta {
    id: string
    tipo: 'texto' | 'sim_nao' | 'multipla_escolha' | 'foto'
    label: string
    opcoes?: string[]
    obrigatorio: boolean
    traducoes?: Partial<Record<Lingua, PerguntaTraduzida>>
}

interface ModeloAnamnese {
    id: string
    titulo: string
    perguntas: Pergunta[]
    /** Número = procedimento do cadastro. Texto = nome usado na agenda, sem cadastro. */
    procedimentoIds: (number | string)[]
    mensagemEnvio: string | null
    horasAntecedencia: number
    ativo: boolean
    traducoes?: Traducoes
    /** "Ver como a cliente vê": o endereço da ficha em branco. */
    previa?: string
}

interface FichaPreenchida {
    id: string
    titulo: string
    contatoId: number
    respostas: Record<string, any>
    assinaturaPng: string
    selfiePng?: string | null
    dataAssinatura: string
    ipOrigem: string
    userAgent: string
    hashIntegridade: string
    contato: {
        nome: string
        telefone: string
    }
}

/** A IARA manda; copiar o link e abrir o WhatsApp só deixam pronto: quem envia é a clínica. */
type Envio = { nome: string; telefone: string; titulo: string; quando: string; modo: 'iara' | 'copiado' | 'aberto' }
const MODOS: Record<Envio['modo'], string> = { iara: 'enviada pela IARA', copiado: 'link copiado', aberto: 'WhatsApp aberto' }

interface Procedimento {
    id: number
    nome: string
    valor: number
}

export default function AnamnesePage() {
    const { t, locale } = useT()
    const fusoClinica = useFusoClinica()
    const [modelos, setModelos] = useState<ModeloAnamnese[]>([])
    const [fichas, setFichas] = useState<FichaPreenchida[]>([])
    const [procedimentos, setProcedimentos] = useState<Procedimento[]>([])
    const [loading, setLoading] = useState(true)

    const [modalOpen, setModalOpen] = useState(false)
    const [editingModel, setEditingModel] = useState<ModeloAnamnese | null>(null)
    const [titulo, setTitulo] = useState('')
    const [perguntas, setPerguntas] = useState<Pergunta[]>([])
    const [selectedProcs, setSelectedProcs] = useState<(number | string)[]>([])
    const [naAgenda, setNaAgenda] = useState<string[]>([])
    // O que a IARA mandou vem das conversas; o que a clínica fez à mão fica guardado à parte (PATCH /api/anamnese/enviar).
    const [enviadas, setEnviadas] = useState<Envio[]>([])
    const [semConversas, setSemConversas] = useState(false)
    const [naoGuardou, setNaoGuardou] = useState(false)
    const [contatoDoLink, setContatoDoLink] = useState<number | null>(null)
    const envios = [...enviadas].sort((a, b) => b.quando.localeCompare(a.quando))
    const [mensagemEnvio, setMensagemEnvio] = useState('')
    const [horasAntecedencia, setHorasAntecedencia] = useState(24)
    const [traducoes, setTraducoes] = useState<Traducoes>({})
    const [idiomaClinica, setIdiomaClinica] = useState<string | null>(null)
    const [ddiDaClinica, setDdiDaClinica] = useState('+55')

    const [viewFicha, setViewFicha] = useState<FichaPreenchida | null>(null)

    // Envio manual de Ficha
    const [sendModalOpen, setSendModalOpen] = useState(false)
    const [sendModel, setSendModel] = useState<ModeloAnamnese | null>(null)
    const [sendPhone, setSendPhone] = useState('')
    const [sendName, setSendName] = useState('')
    const [sendCustomMsg, setSendCustomMsg] = useState('')
    const [sendLoading, setSendLoading] = useState(false)
    const [linkDoWhatsapp, setLinkDoWhatsapp] = useState('')
    const [copied, setCopied] = useState(false)
    const [selectedDdi, setSelectedDdi] = useState('+55')
    const [sendIdioma, setSendIdioma] = useState<Lingua | null>(null)
    const [msgEditada, setMsgEditada] = useState(false)
    
    // CRM Search State
    const [crmSearch, setCrmSearch] = useState('')
    const { achadas: crmContatos, buscando: searchingContatos, fim: fimDaBusca } = useBuscaDePessoas(crmSearch)
    const [selectedContatoId, setSelectedContatoId] = useState<number | null>(null)
    // A ficha que já existe com este número. Se o nome escrito for outro, a tela avisa antes de enviar.
    const [fichaDoNumero, setFichaDoNumero] = useState<{ id: number; nome: string | null; telefone: string } | null>(null)

    const loadData = async () => {
        setLoading(true)
        try {
            const [resAnamnese, resProcs] = await Promise.all([
                fetch('/api/anamnese'),
                fetch('/api/procedimentos')
            ])
            const dataAnamnese = await resAnamnese.json()
            const dataProcs = await resProcs.json()

            if (dataAnamnese.modelos) setModelos(dataAnamnese.modelos)
            if (dataAnamnese.idiomaClinica) setIdiomaClinica(dataAnamnese.idiomaClinica)
            if (DDIS.includes(dataAnamnese.ddiClinica)) setDdiDaClinica(dataAnamnese.ddiClinica)
            if (dataAnamnese.fichas) setFichas(dataAnamnese.fichas)
            if (Array.isArray(dataAnamnese.naAgenda)) setNaAgenda(dataAnamnese.naAgenda)
            if (Array.isArray(dataAnamnese.enviadas)) setEnviadas(dataAnamnese.enviadas)
            setSemConversas(!Array.isArray(dataAnamnese.enviadas) || !!dataAnamnese.semConversas)
            if (Array.isArray(dataProcs)) setProcedimentos(dataProcs)
        } catch (err) {
            console.error('Erro ao carregar dados:', err)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => { loadData() }, [])

    const handleOpenCreate = () => {
        setEditingModel(null)
        setTitulo('')
        const l = linguaDoIdioma(idiomaClinica), label = PERGUNTA_PRONTA[l]
        setPerguntas([{
            id: '1', tipo: 'texto', label, obrigatorio: true,
            traducoes: Object.fromEntries(LINGUAS.filter(o => o.valor !== l).map(o => [o.valor, { label: PERGUNTA_PRONTA[o.valor], de: marcaDoTexto(label) }])),
        }])
        setSelectedProcs([])
        setMensagemEnvio(CONVITE[linguaDoIdioma(idiomaClinica)])
        setTraducoes({})
        setHorasAntecedencia(24)
        setModalOpen(true)
    }

    const handleOpenEdit = (modelo: ModeloAnamnese) => {
        setEditingModel(modelo)
        setTitulo(modelo.titulo)
        setPerguntas(modelo.perguntas)
        // O nome que veio da agenda e depois ganhou cadastro volta como o do cadastro: senão aparece desmarcado.
        setSelectedProcs((modelo.procedimentoIds || []).map(p => (typeof p === 'string' && procedimentos.find(c => mesmoNome(c.nome, p))?.id) || p))
        setMensagemEnvio(modelo.mensagemEnvio || '')
        setTraducoes(modelo.traducoes || {})
        setHorasAntecedencia(modelo.horasAntecedencia || 24)
        setModalOpen(true)
    }

    const handleAddQuestion = () => {
        const id = Math.random().toString(36).substring(2, 9)
        setPerguntas(prev => [...prev, { id, tipo: 'texto', label: '', obrigatorio: false }])
    }

    const handleRemoveQuestion = (id: string) => {
        setPerguntas(prev => prev.filter(q => q.id !== id))
    }

    const handleQuestionChange = (id: string, field: keyof Pergunta, value: any) => {
        setPerguntas(prev => prev.map(q => q.id === id ? { ...q, [field]: value } : q))
    }

    const traduzirPergunta = (id: string, lingua: Lingua, mudou: PerguntaTraduzida) => {
        setPerguntas(prev => prev.map(q => q.id === id
            ? { ...q, traducoes: { ...q.traducoes, [lingua]: { ...q.traducoes?.[lingua], ...mudou } } }
            : q))
    }

    const handleSaveModel = async () => {
        if (!titulo.trim()) return alert(t('Insira um título para a ficha.'))
        if (perguntas.length === 0) return alert(t('Adicione pelo menos uma pergunta.'))
        if (perguntas.some(q => !q.label.trim())) return alert(t('Preencha o texto de todas as perguntas.'))

        try {
            const body = {
                id: editingModel?.id,
                titulo,
                perguntas,
                procedimentoIds: selectedProcs,
                mensagemEnvio,
                horasAntecedencia,
                traducoes
            }

            const res = await fetch('/api/anamnese', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            })

            if (res.ok) {
                setModalOpen(false)
                loadData()
            } else {
                const errData = await res.json().catch(() => null)
                const detailStr = errData?.details || errData?.error || 'Erro desconhecido.'
                alert(t('Erro ao salvar ficha: {motivo}', { motivo: detailStr }))
            }
        } catch {
            alert(t('Erro de conexão ao salvar.'))
        }
    }

    const handleDeleteModel = async (id: string) => {
        if (!(await confirmar(t('Deseja realmente excluir este modelo de ficha?')))) return
        try {
            const res = await fetch(`/api/anamnese?id=${id}`, { method: 'DELETE' })
            if (res.ok) loadData()
        } catch {
            alert(t('Erro ao excluir.'))
        }
    }

    const textoDoEnvio = (modelo: ModeloAnamnese | null, lingua: Lingua | null) => {
        const l = lingua || linguaDoIdioma(idiomaClinica)
        return conviteDaAnamnese(modelo?.mensagemEnvio, traducaoEmDia(modelo?.traducoes?.[l], 'mensagemEnvio', modelo?.mensagemEnvio), idiomaClinica, l)
    }

    /** Troca o texto pronto junto com o idioma; o que a pessoa escreveu fica. */
    const trocarIdiomaDoEnvio = (lingua: Lingua | null) => {
        setSendIdioma(lingua)
        if (!msgEditada) setSendCustomMsg(textoDoEnvio(sendModel, lingua))
    }

    const handleSelectContato = (c: Pessoa) => {
        setSelectedContatoId(c.id ?? null) // quem só está na agenda ainda não tem ficha
        setFichaDoNumero(c.id ? { id: c.id, nome: c.nome, telefone: c.telefone } : c.ficha ?? null)
        setSendName(c.nome || '')
        
        // Separa o código do país. O que não estiver na lista vai inteiro, em "Outro".
        const digitos = numeroParaWhatsapp(c.telefone)
        const ddi = DDIS.find(d => digitos.startsWith(d.slice(1))) || '+'
        const phone = digitos.slice(ddi.length - 1)
        setSelectedDdi(ddi)
        trocarIdiomaDoEnvio(linguaEscolhida(c.idioma))
        
        setSendPhone(phone)
        setCrmSearch('')
    }

    const handleOpenSend = (modelo: ModeloAnamnese) => {
        setSendModel(modelo)
        setSendPhone('')
        setSendName('')
        setSelectedContatoId(null)
        setFichaDoNumero(null)
        setCrmSearch('')
        setSelectedDdi(ddiDaClinica)
        setSendIdioma(null)
        setMsgEditada(false)
        setSendCustomMsg(textoDoEnvio(modelo, null))
        setSendModalOpen(true)
    }

    /** Mexeu no número: a escolha feita na busca não vale mais. */
    const largarEscolha = () => { setSelectedContatoId(null); setFichaDoNumero(null) }

    /** Mexeu no que vai na mensagem: o atalho para abrir o WhatsApp já não serve. */
    useEffect(() => { setLinkDoWhatsapp('') }, [sendModel, sendPhone, selectedDdi, sendName, sendCustomMsg, sendIdioma])

    const anotarEnvio = async (modo: Envio['modo'], numero: string, contatoId: number | null) => {
        setEnviadas(l => [{ nome: sendName.trim(), telefone: numero, titulo: sendModel?.titulo || '', quando: new Date().toISOString(), modo }, ...l])
        try {
            const res = await fetch('/api/anamnese/enviar', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, keepalive: true,
                body: JSON.stringify({ modeloId: sendModel?.id, contatoId, modo }),
            })
            if (!res.ok) throw new Error(`${res.status}`)
            setNaoGuardou(false)
        } catch (err) { console.error('O envio não ficou guardado na lista:', err); setNaoGuardou(true) }
    }

    /** Tem de ser no toque: depois de esperar o servidor, o navegador (o Safari sempre) barra a aba nova sem avisar. */
    const abrirAba = () => {
        const aba = window.open('', '_blank')
        try { if (aba) { aba.opener = null; aba.document.title = 'WhatsApp'; aba.document.body.textContent = t('Abrindo o WhatsApp...') } } catch (err) { console.warn('A aba do WhatsApp abriu sem o texto de espera:', err) }
        return aba
    }

    const handleSendAction = async (method: 'whatsapp_web' | 'iara' | 'copy_link') => {
        if (!sendPhone.trim()) return alert(t('Insira um número de WhatsApp de destino.'))
        
        const perguntar = (nome: string | null) => confirmar(t('Este número já está na ficha de {nome}. As respostas vão ficar na ficha de {nome}, e não na de {outro}. Enviar mesmo assim?', { nome: nome || '', outro: sendName.trim() }), { sim: t('Enviar'), nao: t('Voltar') })
        // A tela já sabe que o número é de outra pessoa: pergunta antes de abrir a aba.
        const jaSei = fichaDoNumero && eDeOutra(sendName, fichaDoNumero) ? fichaDoNumero : null
        if (jaSei && !(await perguntar(jaSei.nome))) return

        setLinkDoWhatsapp('')
        setSendLoading(true)
        let aba = method === 'whatsapp_web' ? abrirAba() : null
        try {
            const ddiNumber = selectedDdi.replace(/\D/g, '')
            let phoneToSubmit = sendPhone.replace(/\D/g, '')
            
            // Quem digitou o código do país junto não ganha outro. O DDD 55 (Santa
            // Maria) não é código: com ele o número completo tem 12 dígitos ou mais.
            const jaTemCodigo = phoneToSubmit.startsWith(ddiNumber) && phoneToSubmit.length >= (ddiNumber === '55' ? 12 : ddiNumber.length + (ddiNumber === '598' ? 8 : 9))
            if (!jaTemCodigo) phoneToSubmit = `${ddiNumber}${phoneToSubmit}`

            const body = {
                modeloId: sendModel?.id,
                contatoId: selectedContatoId,
                nome: sendName,
                telefone: `+${phoneToSubmit}`,
                idioma: sendIdioma,
                enviarAutomatico: method === 'iara', // copiar e abrir o WhatsApp Web não mandam nada sozinhos
                // Sem edição, o servidor monta o texto na língua da paciente.
                mensagemCustomizada: msgEditada ? sendCustomMsg : undefined
            }

            const enviar = async (confirmarFichaId?: number) => {
                const res = await fetch('/api/anamnese/enviar', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...body, confirmarFichaId }),
                    signal: AbortSignal.timeout(45_000)
                })
                return { res, data: await res.json() }
            }
            let { res, data } = await enviar(jaSei?.id)
            if (res.status === 409 && data.motivo === 'outroNome' && data.existente) {
                setFichaDoNumero(data.existente)
                // Com a aba na frente, ela não veria a pergunta.
                aba?.close()
                if (!(await perguntar(data.existente.nome))) return
                if (aba) aba = abrirAba()
                ;({ res, data } = await enviar(data.existente.id))
            }
            if (res.status === 409 && data.motivo === 'numero') largarEscolha()
            if (!res.ok) {
                throw new Error(t(data.error || 'Erro ao preparar link de anamnese.'))
            }

            if (method === 'copy_link') {
                const link = data.linkAnamnese
                const copiou = () => {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                    anotarEnvio('copiado', data.numero, data.contatoId)
                    alert(t('Link copiado. A ficha ainda não foi enviada: cole o link na conversa dela.'))
                }
                const fallbackCopyText = (text: string) => {
                    try {
                        const textArea = document.createElement("textarea")
                        textArea.value = text
                        textArea.style.position = "fixed"
                        textArea.style.left = "-9999px"
                        textArea.style.top = "0"
                        document.body.appendChild(textArea)
                        textArea.focus()
                        textArea.select()
                        const successful = document.execCommand('copy')
                        document.body.removeChild(textArea)
                        if (successful) {
                            copiou()
                        } else {
                            window.prompt(t('Não foi possível copiar automaticamente. Copie o link abaixo:'), text)
                        }
                    } catch (err) {
                        console.error('Erro no fallback de cópia:', err)
                        window.prompt(t('Não foi possível copiar automaticamente. Copie o link abaixo:'), text)
                    }
                }

                if (navigator.clipboard && window.isSecureContext) {
                    navigator.clipboard.writeText(link)
                        .then(copiou)
                        .catch((err) => {
                            console.error('Erro ao copiar com clipboard API, usando fallback:', err)
                            fallbackCopyText(link)
                        })
                } else {
                    fallbackCopyText(link)
                }
            } else if (method === 'whatsapp_web') {
                const text = encodeURIComponent(data.mensagemFormatada)
                const url = `https://api.whatsapp.com/send?phone=${data.numero}&text=${text}`
                setLinkDoWhatsapp(url)
                setContatoDoLink(data.contatoId)
                if (aba && !aba.closed) { aba.location.href = url; aba = null; anotarEnvio('aberto', data.numero, data.contatoId) }
            } else if (method === 'iara') {
                if (data.enviadoIA) {
                    if (!data.registrado) anotarEnvio('iara', data.numero, data.contatoId)
                    setSendModalOpen(false)
                    alert(t('Ficha enviada pela IARA para {quem}.', { quem: [sendName.trim(), `+${data.numero}`].filter(Boolean).join(', ') }))
                    if (data.registrado) loadData()
                } else {
                    alert(`${t('A IARA não conseguiu enviar.')} ${t(data.erroIA || 'Erro desconhecido.')}\n\n${t('Você ainda pode abrir no WhatsApp Web e enviar você mesma.')}`)
                }
            }
        } catch (err: any) {
            aba?.close()
            aba = null
            alert(err.name === 'TimeoutError' ? t('Demorou demais e não sei se a ficha saiu. Veja na conversa dela antes de enviar de novo.') : err.message || t('Erro de conexão.'))
        } finally {
            // Só sobra aberta a aba que não ganhou endereço.
            aba?.close()
            setSendLoading(false)
        }
    }

    // Nomes usados na agenda que não são de um procedimento do cadastro, mais os que esta ficha já tem.
    const semCadastro = [...selectedProcs.filter(p => typeof p === 'string'), ...naAgenda]
        .filter((n, i, todos) => todos.findIndex(o => mesmoNome(o, n)) === i && !procedimentos.some(p => mesmoNome(p.nome, n)))
    const botaoDoProcedimento = (id: number | string, nome: string) => {
        const isSelected = selectedProcs.includes(id)
        return (
            <button
                key={id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleProcToggle(id)}
                className="px-3 min-h-[36px] rounded-lg text-[12px] font-semibold border cursor-pointer transition-all"
                style={isSelected
                    ? { backgroundColor: 'var(--destaque-fundo)', borderColor: 'var(--destaque)', color: '#fff' }
                    : { backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}
            >
                {nome}
            </button>
        )
    }

    const handleProcToggle = (procId: number | string) => {
        setSelectedProcs(prev =>
            prev.includes(procId) ? prev.filter(id => id !== procId) : [...prev, procId]
        )
    }

    const handleExportCSV = () => {
        if (fichas.length === 0) return alert(t('Nenhuma ficha disponível para exportação.'))
        
        const headers = ['Paciente', 'Telefone', 'Ficha', 'Data da assinatura', 'Endereço de internet (IP)', 'Aparelho', 'Código de conferência', 'Respostas'].map(h => t(h))
        const rows = fichas.map(f => {
            const respostasFormatadas = Object.entries(f.respostas || {})
                .map(([q, r]) => `${q}: ${Array.isArray(r) ? r.join(', ') : r}`)
                .join(' | ')
            return [
                `"${f.contato.nome.replace(/"/g, '""')}"`,
                `"${f.contato.telefone.replace(/"/g, '""')}"`,
                `"${f.titulo.replace(/"/g, '""')}"`,
                `"${new Date(f.dataAssinatura).toLocaleString(locale)}"`,
                `"${f.ipOrigem.replace(/"/g, '""')}"`,
                `"${f.userAgent.replace(/"/g, '""')}"`,
                `"${f.hashIntegridade.replace(/"/g, '""')}"`,
                `"${respostasFormatadas.replace(/"/g, '""')}"`
            ]
        })

        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.join(','))
        ].join('\n')

        const blob = new Blob([`\ufeff${csvContent}`], { type: 'text/csv;charset=utf-8;' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.setAttribute('href', url)
        link.setAttribute('download', `backup_anamneses_${new Date().toISOString().split('T')[0]}.csv`)
        link.style.visibility = 'hidden'
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
    }

    return (
        <SomentePro
            nomeFeature="Ficha de Anamnese"
            descricao="Envie a ficha por link, a paciente preenche e assina pelo celular, e fica guardada com data, IP e assinatura digital."
            beneficios={[
                "Ficha preenchida e assinada pelo celular",
                "Envio por link do WhatsApp",
                "Assinatura digital com validade",
                "Modelos por procedimento",
                "Backup automático no Google Drive",
            ]}
        >
        <div className="space-y-8 max-w-6xl mx-auto animate-fade-in">
            {/* Background orbs — mesmo padrão do dashboard */}
            <div className="fixed top-20 -left-40 w-80 h-80 rounded-full blur-[120px] pointer-events-none" style={{ backgroundColor: 'var(--orb-1)' }} />
            <div className="fixed bottom-20 right-0 w-96 h-96 rounded-full blur-[120px] pointer-events-none" style={{ backgroundColor: 'var(--orb-2)' }} />

            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Stethoscope style={{ color: 'var(--destaque-texto)' }} />
                        {t('Fichas de Anamnese 🩺')}
                    </h1>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                        {t('Monte a ficha, escolha em quais procedimentos ela entra e guarde as respostas assinadas.')}
                    </p>
                </div>
                <button onClick={handleOpenCreate} className="btn-primary flex items-center gap-2">
                    <Plus size={16} /> {t('Nova Ficha de Anamnese')}
                </button>
            </div>

            {loading ? (
                <div className="flex flex-col items-center justify-center py-16">
                    <div className="w-10 h-10 border-4 border-t-transparent rounded-full animate-spin mb-4" style={{ borderColor: 'color-mix(in srgb, var(--destaque) 30%, transparent)', borderTopColor: 'transparent' }} />
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Carregando fichas e histórico...')}</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Coluna principal */}
                    <div className="lg:col-span-2 space-y-6">
                        {/* Modelos */}
                        <div className="flex items-center gap-2">
                            <ClipboardList size={16} style={{ color: 'var(--destaque-texto)' }} />
                            <h2 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>
                                {t('Modelos Ativos de Fichas')} ({modelos.length})
                            </h2>
                        </div>

                        {modelos.length === 0 ? (
                            <div className="rounded-2xl p-8 text-center" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Você ainda não tem nenhum modelo de ficha cadastrado.')}</p>
                                <button onClick={handleOpenCreate} className="btn-secondary text-[11px] mt-4">
                                    {t('Criar minha primeira ficha')}
                                </button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {modelos.map(m => (
                                    <div
                                        key={m.id}
                                        className="group relative rounded-2xl p-5 flex flex-col justify-between gap-3 min-h-48 transition-all duration-500 hover:-translate-y-1 overflow-hidden"
                                        style={{
                                            backgroundColor: 'var(--bg-card)',
                                            border: '1px solid var(--border-default)',
                                            boxShadow: 'var(--shadow-card)'
                                        }}
                                    >
                                        {/* Glow line on hover */}
                                        <div className="absolute top-0 left-0 right-0 h-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-500"
                                            style={{ background: 'linear-gradient(90deg, transparent, var(--destaque-fundo), transparent)' }} />

                                        <div>
                                            <div className="flex justify-between items-start mb-2">
                                                <h3 className="font-bold text-sm truncate max-w-[75%]" style={{ color: 'var(--text-primary)' }}>
                                                    {m.titulo}
                                                </h3>
                                                <span className="text-[10px] font-semibold px-2.5 py-1 rounded-lg"
                                                    style={{ backgroundColor: 'rgba(6,214,160,0.1)', color: 'var(--aviso-verde)' }}>
                                                    {t('Ativo')}
                                                </span>
                                            </div>
                                            <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
                                                {t(m.perguntas.length === 1 ? '{n} pergunta' : '{n} perguntas', { n: m.perguntas.length })}
                                            </p>
                                            <div className="flex flex-wrap gap-1.5 max-h-16 overflow-y-auto">
                                                {m.procedimentoIds.length === 0 ? (
                                                    <span className="text-[10px] italic" style={{ color: 'var(--text-muted)' }}>
                                                        {t('Sem procedimentos vinculados')}
                                                    </span>
                                                ) : (
                                                    m.procedimentoIds.map(pid => {
                                                        const nome = typeof pid === 'string' ? pid : procedimentos.find(pr => pr.id === pid)?.nome
                                                        return nome ? (
                                                            <span key={pid}
                                                                className="px-2 py-0.5 rounded-lg text-[9px] font-semibold"
                                                                style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 12%, transparent)', color: 'var(--destaque-texto)' }}>
                                                                {nome}
                                                            </span>
                                                        ) : null
                                                    })
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap justify-end gap-2 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                                            {m.previa && (
                                                <a href={m.previa} target="_blank" rel="noopener" data-ver-como-cliente
                                                    className="w-full min-h-[44px] rounded-lg flex items-center justify-center gap-1.5 text-[13px] font-semibold"
                                                    style={{ border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                                                    <Eye size={14} aria-hidden /> {t('Ver como a cliente vê')}
                                                </a>
                                            )}
                                            <button
                                                onClick={() => handleOpenSend(m)}
                                                className="mr-auto px-4 min-h-[40px] rounded-lg transition-all cursor-pointer hover:opacity-85 flex items-center gap-1.5 text-[13px] font-semibold"
                                                style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 12%, transparent)', color: 'var(--destaque-texto)' }}
                                                title={t('Enviar Ficha de Anamnese')}
                                            >
                                                <Send size={14} aria-hidden /> {t('Enviar')}
                                            </button>
                                            <button
                                                onClick={() => handleOpenEdit(m)}
                                                className="p-2 rounded-lg transition-all cursor-pointer hover:opacity-85"
                                                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                                                title={t('Editar')} aria-label={t('Editar')}
                                            >
                                                <Edit2 size={13} />
                                            </button>
                                            <button
                                                onClick={() => handleDeleteModel(m.id)}
                                                className="p-2 rounded-lg transition-all cursor-pointer hover:opacity-85"
                                                style={{ backgroundColor: 'rgba(239,68,68,0.07)', color: 'var(--aviso-vermelho)' }}
                                                title={t('Excluir')} aria-label={t('Excluir')}
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Para quem foi, quando e como, dos últimos 60 dias. */}
                        {(envios.length > 0 || semConversas) && (
                            <div data-envios className="pt-4">
                                <h2 className="font-bold text-sm flex items-center gap-2 mb-3" style={{ color: 'var(--text-primary)' }}>
                                    <Send size={16} style={{ color: 'var(--destaque-texto)' }} /> {t('Últimos envios')}
                                </h2>
                                {semConversas && <p role="alert" className="text-[13px] mb-2" style={{ color: 'var(--text-primary)' }}>{t('Não consegui carregar as fichas que a IARA já enviou. Recarregue a página.')}</p>}
                                {envios.length > 0 && (
                                    <ul className="rounded-2xl px-4 max-h-72 overflow-y-auto" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                        {envios.map((e, i) => (
                                            <li key={`${e.quando} ${i}`} className="py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]" style={{ borderTop: i ? '1px solid var(--border-subtle)' : 'none', color: 'var(--text-secondary)' }}>
                                                <span><strong style={{ color: 'var(--text-primary)' }}>{e.nome || t('Sem nome')}</strong> · +{e.telefone.replace(/^\+/, '')}<span className="block">{e.titulo}</span></span>
                                                <span className="sm:text-right"><strong style={{ color: 'var(--text-primary)' }}>{t(MODOS[e.modo])}</strong><span className="block">{new Date(e.quando).toLocaleString(locale, { timeZone: fusoClinica, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {envios.some(e => e.modo !== 'iara') && <p className="text-[12px] mt-2" style={{ color: 'var(--text-secondary)' }}>{t('Link copiado e WhatsApp aberto não quer dizer enviada: confira na conversa.')}</p>}
                                {naoGuardou && <p role="alert" className="text-[12px] mt-2" style={{ color: 'var(--aviso-vermelho)' }}>{t('O último envio não ficou guardado e some desta lista quando você sair da tela.')}</p>}
                            </div>
                        )}

                        {/* Fichas respondidas */}
                        <div className="pt-4">
                            <div className="flex justify-between items-center mb-4">
                                <div className="flex items-center gap-2">
                                    <ShieldCheck size={16} className="text-green-500" />
                                    <h2 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>
                                        {t('Fichas assinadas')} ({fichas.length})
                                    </h2>
                                </div>
                                {fichas.length > 0 && (
                                    <button
                                        onClick={handleExportCSV}
                                        className="py-1.5 px-3 rounded-lg text-[10px] font-semibold flex items-center gap-1.5 transition-all hover:bg-suave-2 dark:hover:bg-white/5 cursor-pointer border dark:border-white/10"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        <Download size={12} /> {t('Baixar em planilha (CSV)')}
                                    </button>
                                )}
                            </div>

                            {fichas.length === 0 ? (
                                <div className="rounded-2xl p-8 text-center" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Nenhuma paciente assinou uma ficha ainda.')}</p>
                                </div>
                            ) : (
                                <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-[11px] text-left">
                                            <thead>
                                                <tr style={{ borderBottom: '1px solid var(--border-default)', backgroundColor: 'var(--bg-subtle)' }}>
                                                    <th className="p-3 font-semibold" style={{ color: 'var(--text-secondary)' }}>{t('Paciente')}</th>
                                                    <th className="p-3 font-semibold" style={{ color: 'var(--text-secondary)' }}>{t('Procedimento/Ficha')}</th>
                                                    <th className="p-3 font-semibold" style={{ color: 'var(--text-secondary)' }}>{t('Data')}</th>
                                                    <th className="p-3 font-semibold" style={{ color: 'var(--text-secondary)' }}>{t('Status')}</th>
                                                    <th className="p-3 font-semibold text-right" style={{ color: 'var(--text-secondary)' }}>{t('Ação')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {fichas.map((f, i) => (
                                                    <tr
                                                        key={f.id}
                                                        className="transition-colors"
                                                        style={{ borderBottom: i < fichas.length - 1 ? '1px solid var(--border-subtle)' : 'none' }}
                                                        onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--bg-subtle)')}
                                                        onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                                                    >
                                                        <td className="p-3">
                                                            <div className="flex flex-col">
                                                                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{f.contato.nome}</span>
                                                                <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{f.contato.telefone}</span>
                                                            </div>
                                                        </td>
                                                        <td className="p-3" style={{ color: 'var(--text-secondary)' }}>{f.titulo}</td>
                                                        <td className="p-3" style={{ color: 'var(--text-muted)' }}>{new Date(f.dataAssinatura).toLocaleDateString(locale)}</td>
                                                        <td className="p-3">
                                                            <span className="text-[9px] font-semibold px-2.5 py-1 rounded-lg"
                                                                style={{ backgroundColor: 'rgba(6,214,160,0.1)', color: 'var(--aviso-verde)' }}>
                                                                {t('Assinado ✓')}
                                                            </span>
                                                        </td>
                                                        <td className="p-3 text-right">
                                                            <button
                                                                onClick={() => setViewFicha(f)}
                                                                className="px-2.5 py-1.5 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 transition-all"
                                                                style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 10%, transparent)', color: 'var(--destaque-texto)' }}
                                                            >
                                                                <Eye size={11} /> {t('Ver')}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Sidebar informativa */}
                    <div className="space-y-4">
                        <div className="relative rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                            {/* Glow top line */}
                            <div className="absolute top-0 left-0 right-0 h-[2px]"
                                style={{ background: 'linear-gradient(90deg, transparent, var(--destaque-fundo), var(--segunda-fundo), transparent)' }} />

                            <div className="p-6">
                                <h3 className="font-bold text-sm flex items-center gap-1.5 mb-3" style={{ color: 'var(--text-primary)' }}>
                                    <ShieldCheck size={16} style={{ color: 'var(--destaque-texto)' }} /> {t('O que fica guardado em cada ficha')}
                                </h3>
                                <p className="text-[11px] leading-relaxed mb-4" style={{ color: 'var(--text-muted)' }}>
                                    {t('Com a assinatura ficam a foto, o dia e a hora, o aparelho usado e o endereço de internet dele (IP). Cada ficha ganha também um código de conferência: se alguém mudar uma resposta depois, a tela avisa.')}
                                </p>
                                <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px dashed var(--border-hover)' }}>
                                    <p className="text-[9px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-secondary)' }}>{t('Envio automático:')}</p>
                                    <p className="text-[10px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                        {t('Quando a cliente marca com a IARA ou pelo link de agendamento, a IARA manda a ficha sozinha antes do atendimento, no tempo escolhido em Acompanhamento. Horário que você marca na agenda não manda: envie por aqui.')}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Mini stats */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-2xl p-4 text-center" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                <p className="text-2xl font-bold" style={{ color: 'var(--destaque-texto)' }}>{modelos.length}</p>
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Modelos')}</p>
                            </div>
                            <div className="rounded-2xl p-4 text-center" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-default)' }}>
                                <p className="text-2xl font-bold" style={{ color: 'var(--aviso-verde)' }}>{fichas.length}</p>
                                <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{t('Assinadas')}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ====== MODAL CRIAR/EDITAR ====== */}
            {modalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
                    <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl overflow-hidden"
                        style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-hover)' }}>
                        {/* Header modal */}
                        <div className="flex justify-between items-center p-6" style={{ borderBottom: '1px solid var(--border-default)' }}>
                            <h2 className="font-bold text-sm flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                                <ClipboardList size={16} style={{ color: 'var(--destaque-texto)' }} />
                                {t(editingModel ? 'Editar Modelo de Anamnese' : 'Novo Modelo de Anamnese')}
                            </h2>
                            <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg transition-all"
                                style={{ color: 'var(--text-muted)' }}
                                onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}>
                                <X size={18} />
                            </button>
                        </div>

                        {/* Content scrollável */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-[11px]">
                            {/* Título */}
                            <div>
                                <label className="block font-bold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                                    {t('Título da Ficha de Anamnese:')}
                                </label>
                                <TextoEmIdiomas idiomaClinica={idiomaClinica} original={titulo} className="input-field py-2"
                                    traducoes={doCampo(traducoes, 'titulo')} velhas={velhasDoCampo(traducoes, 'titulo', titulo)} onMudar={(l, texto) => setTraducoes(t => comCampo(t, l, 'titulo', texto, titulo))}>
                                    <input
                                        type="text"
                                        value={titulo}
                                        onChange={(e) => setTitulo(e.target.value)}
                                        placeholder={t('Ex: Ficha de Anamnese - Botox e Preenchedores')}
                                        className="input-field py-2"
                                    />
                                </TextoEmIdiomas>
                            </div>

                            {/* Procedimentos */}
                            <div>
                                <label className="block font-bold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                                    {t('Em quais procedimentos ela entra:')}
                                </label>
                                <div data-procedimentos className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-3 rounded-xl"
                                    style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)' }}>
                                    {procedimentos.length + semCadastro.length === 0 && (
                                        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{t('Nenhum procedimento cadastrado nem usado na agenda.')}</p>
                                    )}
                                    {procedimentos.map(p => botaoDoProcedimento(p.id, p.nome))}
                                    {semCadastro.length > 0 && <p className="w-full text-[12px]" style={{ color: 'var(--text-secondary)' }}>{t('Usados na agenda, ainda sem cadastro:')}</p>}
                                    <span data-da-agenda className="contents">{semCadastro.map(n => botaoDoProcedimento(n, n))}</span>
                                </div>
                            </div>

                            {/* Horas antes */}
                            <div className="flex items-center gap-3">
                                <label className="font-bold" style={{ color: 'var(--text-primary)' }}>{t('Enviar quanto tempo antes?')}</label>
                                <input
                                    type="number"
                                    value={horasAntecedencia}
                                    onChange={(e) => setHorasAntecedencia(Number(e.target.value))}
                                    className="input-field w-20 py-2 text-center"
                                />
                                <span style={{ color: 'var(--text-muted)' }}>{t('horas antes do agendamento')}</span>
                            </div>

                            {/* Mensagem WhatsApp */}
                            <div>
                                <label className="block font-bold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                                    {t('Texto da mensagem do WhatsApp:')}
                                </label>
                                <TextoEmIdiomas idiomaClinica={idiomaClinica} original={mensagemEnvio} linhas={3} className="input-field text-[11px]"
                                    traducoes={doCampo(traducoes, 'mensagemEnvio')} velhas={velhasDoCampo(traducoes, 'mensagemEnvio', mensagemEnvio)} onMudar={(l, texto) => setTraducoes(t => comCampo(t, l, 'mensagemEnvio', texto, mensagemEnvio))}>
                                    <textarea
                                        value={mensagemEnvio}
                                        onChange={(e) => setMensagemEnvio(e.target.value)}
                                        rows={3}
                                        className="input-field text-[11px]"
                                        placeholder={t('Ex: Olá {nome_cliente}! Por favor preencha sua ficha pelo link: {link_anamnese}')}
                                    />
                                </TextoEmIdiomas>
                                <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                    {t('Não apague {nome_cliente} nem {link_anamnese}: na hora de enviar, viram o nome dela e o link da ficha.')}
                                </p>
                            </div>

                            {/* Perguntas */}
                            <div className="space-y-3">
                                <div className="flex justify-between items-center">
                                    <label className="font-bold" style={{ color: 'var(--text-primary)' }}>
                                        {t('Perguntas da Ficha')} ({perguntas.length})
                                    </label>
                                    <button
                                        type="button"
                                        onClick={handleAddQuestion}
                                        className="text-[10px] font-semibold flex items-center gap-1 transition-all"
                                        style={{ color: 'var(--destaque-texto)' }}
                                    >
                                        <Plus size={12} /> {t('Adicionar Pergunta')}
                                    </button>
                                </div>

                                <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                                    {perguntas.map((q, idx) => (
                                        <div key={q.id} className="p-3 rounded-xl relative"
                                            style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)' }}>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveQuestion(q.id)}
                                                className="absolute top-2 right-2 p-1 rounded transition-all"
                                                style={{ color: 'var(--aviso-vermelho)' }}
                                            >
                                                <X size={12} />
                                            </button>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                                <div className="sm:col-span-2">
                                                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Pergunta {n}:', { n: idx + 1 })}</label>
                                                    <TextoEmIdiomas idiomaClinica={idiomaClinica} original={q.label} className="input-field py-1 text-[10px]"
                                                        traducoes={{ pt: q.traducoes?.pt?.label, es: q.traducoes?.es?.label, en: q.traducoes?.en?.label }}
                                                        velhas={LINGUAS.map(l => l.valor).filter(l => q.traducoes?.[l]?.label?.trim() && perguntaNaLingua(q, l) !== q.traducoes[l]!.label)}
                                                        onMudar={(l, label) => traduzirPergunta(q.id, l, { label, de: marcaDoTexto(q.label) })}>
                                                        <input
                                                            type="text"
                                                            value={q.label}
                                                            onChange={(e) => handleQuestionChange(q.id, 'label', e.target.value)}
                                                            placeholder={t('Ex: Sofre de alguma doença crônica?')}
                                                            className="input-field py-1 text-[10px]"
                                                        />
                                                    </TextoEmIdiomas>
                                                </div>
                                                <div>
                                                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Tipo:')}</label>
                                                    <select
                                                        value={q.tipo}
                                                        onChange={(e: any) => handleQuestionChange(q.id, 'tipo', e.target.value)}
                                                        className="input-field py-1 text-[10px]"
                                                    >
                                                        <option value="texto">{t('Texto Livre')}</option>
                                                        <option value="sim_nao">{t('Sim / Não')}</option>
                                                        <option value="multipla_escolha">{t('Múltipla Escolha')}</option>
                                                        <option value="foto">{t('Foto (Antes/Depois)')}</option>
                                                    </select>
                                                </div>
                                            </div>

                                            {q.tipo === 'multipla_escolha' && (
                                                <div className="mt-3">
                                                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>{t('Opções (separadas por vírgula):')}</label>
                                                    <TextoEmIdiomas idiomaClinica={idiomaClinica} original={q.opcoes?.join(', ') || ''} className="input-field py-1 text-[10px]"
                                                        traducoes={{ pt: q.traducoes?.pt?.opcoes?.join(','), es: q.traducoes?.es?.opcoes?.join(','), en: q.traducoes?.en?.opcoes?.join(',') }}
                                                        velhas={LINGUAS.map(l => l.valor).filter(l => q.traducoes?.[l]?.opcoes?.some(o => o.trim()) && !opcoesEmDia(q, q.traducoes[l]))}
                                                        dicaVelha={t('A tradução precisa ter as mesmas opções, na mesma ordem. Até você conferir, a paciente lê as opções originais.')}
                                                        onMudar={(l, texto) => traduzirPergunta(q.id, l, { opcoes: texto ? texto.split(',') : [], opcoesDe: (q.opcoes || []).map(marcaDoTexto) })}>
                                                        <input
                                                            type="text"
                                                            value={q.opcoes?.join(', ') || ''}
                                                            onChange={(e) => handleQuestionChange(q.id, 'opcoes', e.target.value.split(',').map(s => s.trim()))}
                                                            placeholder={t('Opção A, Opção B, Opção C')}
                                                            className="input-field py-1 text-[10px]"
                                                        />
                                                    </TextoEmIdiomas>
                                                </div>
                                            )}

                                            <div className="mt-3 flex items-center gap-1.5">
                                                <input
                                                    type="checkbox"
                                                    id={`req-${q.id}`}
                                                    checked={q.obrigatorio}
                                                    onChange={(e) => handleQuestionChange(q.id, 'obrigatorio', e.target.checked)}
                                                    className="w-3.5 h-3.5 rounded"
                                                />
                                                <label htmlFor={`req-${q.id}`} className="font-semibold cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                                                    {t('Resposta obrigatória')}
                                                </label>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Footer modal */}
                        <div className="flex justify-end gap-2 p-6" style={{ borderTop: '1px solid var(--border-default)' }}>
                            <button onClick={() => setModalOpen(false)} className="btn-secondary py-2 px-4 text-[11px]">
                                {t('Cancelar')}
                            </button>
                            <button onClick={handleSaveModel} className="btn-primary py-2 px-4 text-[11px] flex items-center gap-1">
                                <Save size={14} /> {t('Salvar Ficha')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ====== MODAL VISUALIZAÇÃO DE FICHA PREENCHIDA ====== */}
            {viewFicha && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
                    <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl overflow-hidden"
                        style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-hover)' }}>
                        {/* Header */}
                        <div className="flex justify-between items-center p-6" style={{ borderBottom: '1px solid var(--border-default)' }}>
                            <div>
                                <h2 className="font-bold text-sm flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                                    <ShieldCheck size={16} className="text-green-500" />
                                    {t('Ficha assinada')}
                                </h2>
                                <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                    {t('Paciente')}: {viewFicha.contato.nome} ({viewFicha.contato.telefone})
                                </p>
                            </div>
                            <button onClick={() => setViewFicha(null)} className="p-1.5 rounded-lg transition-all"
                                style={{ color: 'var(--text-muted)' }}>
                                <X size={18} />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-[11px]">
                            {/* Respostas */}
                            <div>
                                <h3 className="font-bold mb-2 pb-1" style={{ color: 'var(--text-primary)', borderBottom: '1px solid var(--border-subtle)' }}>
                                    {t('Perguntas & Respostas')}
                                </h3>
                                <div className="space-y-3 p-4 rounded-2xl" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)' }}>
                                    {Object.entries(viewFicha.respostas).map(([label, valor]) => (
                                        <div key={label} className="pb-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                                            <p className="font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>{label}</p>
                                            <p className="text-xs" style={{ color: 'var(--text-primary)' }}>
                                                {String(valor) || <span className="italic" style={{ color: 'var(--text-muted)' }}>{t('Sem resposta')}</span>}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Selfie & Assinatura */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <h3 className="font-bold mb-2 pb-1" style={{ color: 'var(--text-primary)', borderBottom: '1px solid var(--border-subtle)' }}>
                                        {t('Foto do Paciente (Selfie)')}
                                    </h3>
                                    <div className="flex items-center justify-center p-4 rounded-2xl bg-cartao h-32" style={{ border: '1px solid var(--border-default)' }}>
                                        {viewFicha.selfiePng ? (
                                            <div className="w-24 h-24 rounded-full overflow-hidden border border-linha">
                                                <img src={viewFicha.selfiePng} alt={t('Foto da paciente')} className="w-full h-full object-cover" />
                                            </div>
                                        ) : (
                                            <span className="italic" style={{ color: 'var(--text-muted)' }}>{t('Selfie indisponível')}</span>
                                        )}
                                    </div>
                                </div>
                                <div>
                                    <h3 className="font-bold mb-2 pb-1" style={{ color: 'var(--text-primary)', borderBottom: '1px solid var(--border-subtle)' }}>
                                        {t('Assinatura do Paciente')}
                                    </h3>
                                    <div className="flex items-center justify-center p-4 rounded-2xl bg-cartao h-32" style={{ border: '1px solid var(--border-default)' }}>
                                        {viewFicha.assinaturaPng ? (
                                            <img src={viewFicha.assinaturaPng} alt={t('Assinatura da paciente')} className="max-h-24 object-contain" />
                                        ) : (
                                            <span className="italic" style={{ color: 'var(--text-muted)' }}>{t('Assinatura indisponível')}</span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Trilha jurídica */}
                            <div>
                                <h3 className="font-bold mb-2 pb-1" style={{ color: 'var(--text-primary)', borderBottom: '1px solid var(--border-subtle)' }}>
                                    {t('Prova da assinatura')}
                                </h3>
                                <div className="p-4 rounded-2xl space-y-2" style={{ backgroundColor: 'var(--bg-subtle)', border: '1px dashed var(--border-hover)' }}>
                                    <ConferenciaDaFicha fichaId={viewFicha.id} />
                                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                                        <p style={{ color: 'var(--text-muted)' }}>{t('Endereço de internet do aparelho (IP):')}</p>
                                        <p className="font-semibold text-right" style={{ color: 'var(--text-primary)' }}>{viewFicha.ipOrigem}</p>

                                        <p style={{ color: 'var(--text-muted)' }}>{t('Data e Hora (fuso da clínica):')}</p>
                                        <p className="font-semibold text-right" style={{ color: 'var(--text-primary)' }}>
                                            {horaNoFuso(viewFicha.dataAssinatura, fusoClinica, locale)}
                                        </p>

                                        <p style={{ color: 'var(--text-muted)' }}>{t('A mesma hora, no horário mundial:')}</p>
                                        <p className="font-semibold text-right font-mono text-[9px]" style={{ color: 'var(--text-primary)' }}>
                                            {new Date(viewFicha.dataAssinatura).toUTCString()}
                                        </p>

                                    </div>
                                    {/* Texto inteiro, sem "…": é prova e não pode aparecer cortado. */}
                                    <div className="text-[10px]">
                                        <p style={{ color: 'var(--text-muted)' }}>{t('Aparelho e navegador usados:')}</p>
                                        <p className="font-semibold font-mono text-[9px] break-all mt-0.5" style={{ color: 'var(--text-primary)' }}>{viewFicha.userAgent}</p>
                                    </div>
                                    <div className="pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                                        <p className="mb-1" style={{ color: 'var(--text-muted)' }}>{t('Código de conferência da ficha:')}</p>
                                        <p className="font-mono text-[9px] break-all p-2 rounded-xl" style={{ color: 'var(--destaque-texto)', backgroundColor: 'rgba(0,0,0,0.15)', border: '1px solid color-mix(in srgb, var(--destaque) 20%, transparent)' }}>
                                            {viewFicha.hashIntegridade}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="flex justify-end p-6" style={{ borderTop: '1px solid var(--border-default)' }}>
                            <button onClick={() => setViewFicha(null)} className="btn-secondary py-2 px-4 text-[11px]">
                                {t('Fechar')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ====== MODAL DE ENVIO DE FICHA ====== */}
            {sendModalOpen && sendModel && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
                    <div className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="envio-titulo"
                        style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-default)', boxShadow: 'var(--shadow-hover)' }}>
                        {/* Header */}
                        <div className="flex justify-between items-center p-5" style={{ borderBottom: '1px solid var(--border-default)' }}>
                            <h2 id="envio-titulo" className="font-bold text-sm flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                                <MessageSquare size={16} style={{ color: 'var(--destaque-texto)' }} />
                                {t('Enviar Ficha de Anamnese')}
                            </h2>
                            <button onClick={() => setSendModalOpen(false)} aria-label={t('Fechar')} className="w-10 h-10 -mr-2 grid place-items-center rounded-lg transition-all"
                                style={{ color: 'var(--text-muted)' }}
                                onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}>
                                <X size={18} />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="p-5 space-y-4 text-[11px] overflow-y-auto flex-1 min-h-0">
                            {/* Buscar do CRM */}
                            <div>
                                <label htmlFor="envio-busca" className="block font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                    {t('Buscar quem já está nos contatos ou na agenda (opcional):')}
                                </label>
                                <div className="relative">
                                    <input
                                        id="envio-busca" autoComplete="off"
                                        type="text"
                                        value={crmSearch}
                                        onChange={(e) => setCrmSearch(e.target.value)}
                                        placeholder={t('Digite nome ou telefone para buscar...')}
                                        className="input-field py-1.5 text-[10px]"
                                    />
                                    {searchingContatos && (
                                        <div className="absolute right-2 top-2">
                                            <div className="w-3.5 h-3.5 border-2 border-t-transparent border-destaque rounded-full animate-spin" />
                                        </div>
                                    )}
                                    
                                    {crmContatos.length > 0 && (
                                        <ListaQueCabe className="left-0 right-0 rounded-xl shadow-lg border border-slate-200 dark:border-white/10"
                                            style={{ backgroundColor: 'var(--bg-card)' }}>
                                            {crmContatos.map(c => (
                                                <button
                                                    key={c.id ?? `${c.telefone} ${c.nome}`}
                                                    type="button"
                                                    onClick={() => handleSelectContato(c)}
                                                    className="w-full text-left p-2.5 hover:bg-suave-2 dark:hover:bg-white/5 border-b last:border-0 dark:border-white/5 text-[10px] block transition-colors cursor-pointer"
                                                >
                                                    <span className="font-bold block" style={{ color: 'var(--text-primary)' }}>{c.nome}</span>
                                                    <span style={{ color: 'var(--text-muted)' }}>{c.telefone}{c.id ? '' : ` · ${t('da agenda')}`}{c.ficha ? ` · ${t('número na ficha de {nome}', { nome: c.ficha.nome || '' })}` : ''}</span>
                                                </button>
                                            ))}
                                        </ListaQueCabe>
                                    )}
                                </div>
                                {fimDaBusca && <p role="status" className="text-[11px] mt-1" style={{ color: 'var(--text-primary)' }}>{t(fimDaBusca === 'ninguem' ? 'Não achei ninguém com esse nome ou número. Preencha os dados abaixo.' : 'Não consegui buscar agora. Tente de novo ou preencha os dados abaixo.')}</p>}
                            </div>

                            {/* Divider */}
                            <div className="flex items-center gap-2 text-[9px] text-apagado my-2 uppercase font-bold tracking-wider">
                                <div className="flex-1 h-[1px] bg-slate-200 dark:bg-white/10" />
                                {t('Dados de Envio')}
                                <div className="flex-1 h-[1px] bg-slate-200 dark:bg-white/10" />
                            </div>

                            {/* Nome do paciente */}
                            <div>
                                <label className="block font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                    {t('Nome do Paciente:')}
                                </label>
                                <input
                                    type="text"
                                    value={sendName}
                                    onChange={(e) => { setSendName(e.target.value); setSelectedContatoId(null) }}
                                    placeholder={t('Ex: Maria da Silva')}
                                    className="input-field py-1.5 text-[10px]"
                                />
                            </div>

                            {/* WhatsApp de destino */}
                            <div>
                                <label className="block font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                    {t('WhatsApp de Destino:')}
                                </label>
                                <div className="flex gap-1.5">
                                    {/* Dropdown DDI */}
                                    <select
                                        value={selectedDdi}
                                        onChange={(e) => { setSelectedDdi(e.target.value); largarEscolha() }}
                                        className="py-1.5 px-2.5 text-[10px] rounded-xl border focus:outline-none focus:border-destaque cursor-pointer"
                                        style={{ 
                                            width: '88px',
                                            backgroundColor: 'var(--bg-input)',
                                            color: 'var(--text-primary)',
                                            borderColor: 'var(--border-default)'
                                        }}
                                    >
                                        {PAISES_WHATSAPP.map(p => <option key={p.ddi} value={`+${p.ddi}`}>{p.rotulo}</option>)}
                                        <option value="+">{t('Outro +')}</option>
                                    </select>
                                    
                                    {/* Input Telefone */}
                                    <input
                                        type="text"
                                        value={sendPhone}
                                        onChange={(e) => {
                                            const val = e.target.value.replace(/\D/g, '')
                                            setSendPhone(val)
                                            largarEscolha()
                                        }}
                                        placeholder="Ex: 41999999999"
                                        className="input-field flex-1 py-1.5 text-[10px]"
                                    />
                                </div>
                                <span className="text-[9px] text-apagado mt-1 block">{t(selectedDdi === '+' ? 'Digite o código do país e o número.' : selectedDdi === '+55' ? 'Digite apenas o DDD e o número (ex: 41991981913).' : 'Digite o número sem o código do país.')}</span>
                                {fichaDoNumero && eDeOutra(sendName, fichaDoNumero) && (
                                    <p role="alert" data-outra-ficha className="text-[12px] leading-relaxed mt-2 p-3 rounded-xl" style={{ color: 'var(--text-primary)', border: '1px solid #F59E0B88', backgroundColor: '#F59E0B1A' }}>
                                        {t('Este número já está na ficha de {nome}. Se você enviar, as respostas ficam na ficha de {nome}, e não na de {outro}.', { nome: fichaDoNumero.nome || '', outro: sendName.trim() })}
                                    </p>
                                )}
                            </div>

                            <div>
                                <EscolhaDeIdioma valor={sendIdioma} onChange={trocarIdiomaDoEnvio} />
                                <p className="text-[9px] mt-1 text-apagado">
                                    {t(sendIdioma
                                        ? 'A mensagem e a ficha abrem neste idioma.'
                                        : 'Automático: usa a língua em que ela escreve. Sem conversa ainda, usa a da clínica.')}
                                </p>
                            </div>

                            {/* Corpo da mensagem */}
                            <div>
                                <label className="block font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                    {t('Mensagem do WhatsApp (Editável):')}
                                </label>
                                <textarea
                                    value={sendCustomMsg}
                                    onChange={(e) => { setSendCustomMsg(e.target.value); setMsgEditada(true) }}
                                    rows={4}
                                    className="input-field text-[10px] p-2.5 font-sans"
                                    placeholder={t('Mensagem de envio...')}
                                />
                                {msgEditada && <BotaoTraduzir texto={sendCustomMsg} para={sendIdioma} onTexto={setSendCustomMsg} />}
                                {!sendIdioma && !msgEditada && (
                                    <p className="text-[11px] mt-1" style={{ color: 'var(--destaque-texto)' }}>
                                        {t('No Automático, este texto pode sair em outra língua, a que ela usa no WhatsApp. Para sair exatamente como está aqui, escolha o idioma acima.')}
                                    </p>
                                )}
                                <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                    {t('Não apague {nome_cliente} nem {link_anamnese}: na hora de enviar, viram o nome dela e o link da ficha.')}
                                </p>
                            </div>

                            {/* Disclaimer Explicativo */}
                            <p 
                                className="text-[12px] leading-relaxed text-center px-3 py-2 rounded-lg border"
                                style={{ 
                                    color: 'var(--text-secondary)', 
                                    backgroundColor: 'var(--bg-subtle)', 
                                    borderColor: 'var(--border-default)' 
                                }}
                            >
                                {t('Pela IARA, a ficha sai na hora pelo WhatsApp da clínica. Nas outras opções quem envia é você: o WhatsApp Web abre com a mensagem pronta, e Copiar Link serve para colar onde quiser.')}
                            </p>
                        </div>

                        {/* Footer */}
                        <div className="flex flex-col gap-2.5 p-5" style={{ borderTop: '1px solid var(--border-default)', backgroundColor: 'var(--bg-subtle)' }}>
                            {/* Botão de Disparo Automático (Principal) */}
                            <button
                                onClick={() => handleSendAction('iara')}
                                disabled={sendLoading}
                                className="btn-primary w-full py-2.5 px-4 text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95"
                            >
                                <MessageSquare size={12} /> {t('Enviar pela IARA (recomendado)')}
                            </button>

                            {/* Botão de Envio Manual via Link (Secundário) */}
                            <button
                                onClick={() => handleSendAction('whatsapp_web')}
                                disabled={sendLoading}
                                className="btn-primary w-full py-2.5 px-4 text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                                style={{ backgroundColor: '#25D366', borderColor: '#25D366', color: '#fff' }}
                            >
                                <Send size={12} /> {t('Abrir no WhatsApp Web, com a mensagem pronta')}
                            </button>

                            {linkDoWhatsapp && (
                                <p role="status" className="text-[13px] text-center" style={{ color: 'var(--text-primary)' }}>
                                    {t('O WhatsApp não abriu?')} <a data-abrir-whatsapp href={linkDoWhatsapp} onClick={() => anotarEnvio('aberto', numeroParaWhatsapp(new URL(linkDoWhatsapp).searchParams.get('phone') || ''), contatoDoLink)} target="_blank" rel="noopener noreferrer" className="font-bold underline inline-block py-2" style={{ color: 'var(--destaque-texto)' }}>{t('Toque aqui para abrir')}</a>
                                </p>
                            )}

                            {/* Ações de Apoio */}
                            <div className="flex justify-between gap-2 pt-1.5">
                                <button
                                    onClick={() => setSendModalOpen(false)}
                                    className="btn-secondary py-2 px-3 text-[10px] cursor-pointer"
                                >
                                    {t('Cancelar')}
                                </button>
                                
                                <button
                                    onClick={() => handleSendAction('copy_link')}
                                    disabled={sendLoading}
                                    className="btn-secondary py-2 px-3 text-[10px] flex items-center gap-1 hover:bg-destaque/10 cursor-pointer"
                                >
                                    <Copy size={12} /> {t('Copiar Link')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div></SomentePro>
    )
}
