'use client'

import { horaNoFuso } from '@/lib/fuso-clinica'
import { linguaEscolhida, LINGUAS, linkNaLingua, opcaoNaLingua, perguntaNaLingua, type Lingua, type PerguntaTraduzida } from '@/lib/lingua'
import { tradutorDaFicha } from './textos'
import QrCode from '@/components/QrCode'
import CameraDoRosto from '@/components/rosto/CameraDoRosto'
import { useEffect, useState, useRef } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { ShieldCheck, FileText, CheckCircle2, ChevronRight, AlertCircle, RefreshCw, Sparkles, Send, Camera, Smartphone, X, Printer } from 'lucide-react'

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
    titulos?: Partial<Record<Lingua, string>>
    perguntas: Pergunta[]
}

interface ClinicaInfo {
    nome: string
    avatar: string
    fuso?: string
}

export default function PublicAnamnesePage() {
    const params = useParams()
    const searchParams = useSearchParams()
    const modeloId = params?.id as string
    const codigo = searchParams?.get('c') || ''
    // "Ver como a cliente vê", da tela da clínica: mostra tudo e não grava nada.
    const previa = searchParams?.get('previa') || ''

    // A língua que veio no link; sem ela, a rota diz qual é (ficha da paciente ou clínica). Ela pode trocar no topo.
    const [lingua, setLingua] = useState<Lingua | null>(linguaEscolhida(searchParams?.get('l')))
    const t = tradutorDaFicha(lingua)

    const [modelo, setModelo] = useState<ModeloAnamnese | null>(null)
    const [clinica, setClinica] = useState<ClinicaInfo | null>(null)
    const [loading, setLoading] = useState(true)
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState(false)
    const [hash, setHash] = useState('')

    // Respostas do formulário
    const [respostas, setRespostas] = useState<Record<string, any>>({})
    const [validationErrors, setValidationErrors] = useState<Record<string, string>>({})

    // Assinatura Canvas
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const [isDrawing, setIsDrawing] = useState(false)
    const [hasSigned, setHasSigned] = useState(false)

    // Selfie
    const [selfiePng, setSelfiePng] = useState<string>('')
    const [viewReceipt, setViewReceipt] = useState(false)
    const [isMobile, setIsMobile] = useState(false)
    const [cameraActive, setCameraActive] = useState(false)
    const [currentUrl, setCurrentUrl] = useState('')
    const [fotoConfirmada, setFotoConfirmada] = useState(false)
    const [fotoConferida, setFotoConferida] = useState(false)

    useEffect(() => { if (lingua) document.documentElement.lang = lingua }, [lingua])

    // As respostas ficam guardadas com o texto original da clínica; muda só o que ela lê.
    const rotulo = (q: Pergunta) => perguntaNaLingua(q, lingua)
    const opcao = (q: Pergunta, valor: string) =>
        q.tipo === 'sim_nao' ? t(valor) : opcaoNaLingua(q, lingua, valor)
    const titulo = (lingua && modelo?.titulos?.[lingua]) || modelo?.titulo

    useEffect(() => {
        const userAgent = typeof window !== 'undefined' ? window.navigator.userAgent : ''
        const isMobileDevice = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent)
        setIsMobile(isMobileDevice)
        if (typeof window !== 'undefined') {
            setCurrentUrl(window.location.href)
        }
    }, [])

    const limparErroDaFoto = () => setValidationErrors(prev => {
        const copy = { ...prev }
        delete copy['_selfie']
        return copy
    })

    const abrirCamera = () => {
        setSelfiePng('')
        setFotoConfirmada(false)
        limparErroDaFoto()
        setCameraActive(true)
    }

    const receberFoto = (jpeg: string, conferida: boolean) => {
        setSelfiePng(jpeg)
        setFotoConferida(conferida)
        setFotoConfirmada(false)
        setCameraActive(false)
    }

    const usarFoto = () => {
        setFotoConfirmada(true)
        limparErroDaFoto()
    }

    // Buscar perguntas e dados da clínica
    useEffect(() => {
        if (!modeloId) return

        const fetchQuestions = async () => {
            try {
                const res = await fetch(`/api/anamnese/publico/${modeloId}?${previa ? `previa=${encodeURIComponent(previa)}` : `c=${encodeURIComponent(codigo)}`}`)
                if (!res.ok) {
                    const falha = await res.json().catch(() => null)
                    setLingua(atual => atual || linguaEscolhida(falha?.lingua))
                    throw new Error(falha?.error || 'Ficha de anamnese não encontrada ou inativa.')
                }
                const data = await res.json()
                setLingua(atual => atual || linguaEscolhida(data.lingua) || 'pt')
                setModelo(data.modelo)
                setClinica(data.clinica)

                // Inicializar respostas
                const initialRespostas: Record<string, any> = {}
                data.modelo.perguntas.forEach((q: Pergunta) => {
                    if (q.tipo === 'sim_nao') {
                        initialRespostas[q.label] = 'Não' // valor inicial seguro
                    } else if (q.tipo === 'multipla_escolha') {
                        initialRespostas[q.label] = [] // array vazio para múltipla escolha
                    } else {
                        initialRespostas[q.label] = ''
                    }
                })
                setRespostas(initialRespostas)
            } catch (err: any) {
                setError(err instanceof TypeError ? 'Houve um erro de conexão. Tente novamente.' : err.message || 'Erro ao carregar perguntas.')
            } finally {
                setLoading(false)
            }
        }

        fetchQuestions()
    }, [modeloId, codigo, previa])

    // Ajustar tamanho do canvas de assinatura para alta resolução
    useEffect(() => {
        if (!loading && modelo && canvasRef.current) {
            const canvas = canvasRef.current
            const rect = canvas.getBoundingClientRect()
            canvas.width = rect.width * 2
            canvas.height = rect.height * 2
            const ctx = canvas.getContext('2d')
            if (ctx) {
                ctx.scale(2, 2)
            }
        }
    }, [loading, modelo])

    // Lógica de desenho no Canvas
    const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
        e.preventDefault()
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        ctx.strokeStyle = '#0F172A' // cor escura
        ctx.lineWidth = 2.5
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        const rect = canvas.getBoundingClientRect()
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
        const x = clientX - rect.left
        const y = clientY - rect.top

        ctx.beginPath()
        ctx.moveTo(x, y)
        setIsDrawing(true)
        setHasSigned(true)
    }

    const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
        if (!isDrawing) return
        e.preventDefault()
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const rect = canvas.getBoundingClientRect()
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
        const x = clientX - rect.left
        const y = clientY - rect.top

        ctx.lineTo(x, y)
        ctx.stroke()
    }

    const stopDrawing = () => {
        setIsDrawing(false)
    }

    const clearCanvas = () => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        setHasSigned(false)
    }

    // Gerenciar mudança de respostas
    const handleTextChange = (label: string, value: string) => {
        setRespostas(prev => ({ ...prev, [label]: value }))
        if (value.trim() && validationErrors[label]) {
            setValidationErrors(prev => {
                const copy = { ...prev }
                delete copy[label]
                return copy
            })
        }
    }

    const handleCheckboxChange = (label: string, option: string, isChecked: boolean) => {
        const currentOptions = Array.isArray(respostas[label]) ? respostas[label] : []
        let newOptions: string[]
        if (isChecked) {
            newOptions = [...currentOptions, option]
        } else {
            newOptions = currentOptions.filter((o: string) => o !== option)
        }
        setRespostas(prev => ({ ...prev, [label]: newOptions }))
        if (newOptions.length > 0 && validationErrors[label]) {
            setValidationErrors(prev => {
                const copy = { ...prev }
                delete copy[label]
                return copy
            })
        }
    }

    // Leitor de imagem base64 para o tipo foto
    const handleFileChange = async (label: string, file: File | null) => {
        if (!file) {
            setRespostas(prev => ({ ...prev, [label]: '' }))
            return
        }

        const reader = new FileReader()
        reader.onloadend = () => {
            const base64String = reader.result as string
            setRespostas(prev => ({ ...prev, [label]: base64String }))
            if (validationErrors[label]) {
                setValidationErrors(prev => {
                    const copy = { ...prev }
                    delete copy[label]
                    return copy
                })
            }
        }
        reader.readAsDataURL(file)
    }

    // Enviar formulário
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (previa) { alert(t('Esta é só a prévia: nada foi enviado.')); return }
        // Validar campos obrigatórios
        const errors: Record<string, string> = {}
        modelo?.perguntas.forEach(q => {
            if (q.obrigatorio) {
                const resp = respostas[q.label]
                if (q.tipo === 'multipla_escolha') {
                    if (!Array.isArray(resp) || resp.length === 0) {
                        errors[q.label] = 'Selecione pelo menos uma opção.'
                    }
                } else if (!resp || (typeof resp === 'string' && !resp.trim())) {
                    errors[q.label] = 'Esta pergunta é obrigatória.'
                }
            }
        })

        if (!selfiePng) {
            errors['_selfie'] = 'A foto de confirmação (selfie) é obrigatória para assinar o prontuário.'
        } else if (!fotoConfirmada) {
            errors['_selfie'] = 'Olhe a sua foto e toque em "Usar esta foto", ou tire outra.'
        }

        if (!hasSigned) {
            errors['_assinatura'] = 'Desenhe sua assinatura no campo abaixo.'
        }

        if (Object.keys(errors).length > 0) {
            setValidationErrors(errors)
            // Scroll to the first error
            const firstErrorLabel = Object.keys(errors)[0]
            let element: HTMLElement | null = null
            if (firstErrorLabel === '_selfie') {
                element = document.getElementById('selfie-section')
            } else if (firstErrorLabel === '_assinatura') {
                element = document.getElementById('signature-section')
            } else {
                element = document.getElementById(`q-${firstErrorLabel}`)
            }
            element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            return
        }

        setSubmitting(true)
        setError(null)

        try {
            const canvas = canvasRef.current
            const assinaturaPng = canvas ? canvas.toDataURL('image/png') : ''

            const body = {
                codigo,
                respostas,
                assinaturaPng,
                selfiePng,
                fotoConferida,
                idioma: lingua || undefined,
            }

            const res = await fetch(`/api/anamnese/publico/${modeloId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            })

            if (res.ok) {
                const data = await res.json()
                setHash(data.hash)
                setSuccess(true)
            } else {
                const errData = await res.json().catch(() => ({}))
                if (errData.campo === 'selfie') {
                    // As respostas ficam na tela; só a foto precisa ser refeita.
                    setSelfiePng('')
                    setFotoConfirmada(false)
                    setValidationErrors(prev => ({ ...prev, _selfie: errData.error }))
                    document.getElementById('selfie-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    return
                }
                throw new Error(errData.error || 'Erro ao enviar a ficha.')
            }
        } catch (err: any) {
            setError(err instanceof TypeError ? 'Houve um erro de conexão. Tente novamente.' : err.message || 'Erro ao enviar a ficha.')
        } finally {
            setSubmitting(false)
        }
    }

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex flex-col items-center justify-center p-4">
                <div className="w-12 h-12 border-4 border-[#D99773]/20 border-t-[#D99773] rounded-full animate-spin mb-4" />
                <p className="text-sm text-slate-500 dark:text-slate-400">{t('Carregando sua ficha…')}</p>
            </div>
        )
    }

    if (error && !modelo) {
        return (
            <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex flex-col items-center justify-center p-4">
                <div className="bg-white dark:bg-[#0F172A] p-6 rounded-2xl shadow-xl max-w-md w-full text-center border dark:border-white/10 space-y-4">
                    <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
                    <h2 className="text-lg font-bold text-slate-800 dark:text-slate-200">{t('Ficha Indisponível')}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t(error)}</p>
                    <p className="text-[10px] text-slate-400">{t('Entre em contato com a clínica para obter um novo link válido.')}</p>
                </div>
            </div>
        )
    }

    if (success && viewReceipt) {
        return (
            <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-800 dark:text-slate-200 py-8 px-4 flex flex-col items-center print:bg-white print:text-black print:p-0">
                <div className="max-w-2xl w-full space-y-6 relative z-10 print:max-w-none print:shadow-none print:border-none">
                    {/* Header Actions (hidden on print) */}
                    <div className="flex justify-between items-center bg-white dark:bg-[#0F172A] p-4 rounded-2xl border dark:border-white/10 shadow-sm print:hidden">
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t('Comprovante de Preenchimento')}</span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => window.print()}
                                className="py-1.5 px-3 rounded-xl bg-[#D99773] hover:bg-[#C08160] text-white text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                                <Printer size={12} /> {t('Imprimir / PDF')}
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewReceipt(false)}
                                className="py-1.5 px-3 rounded-xl border border-slate-200 dark:border-white/10 text-[10px] font-bold hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                            >
                                {t('Voltar')}
                            </button>
                        </div>
                    </div>

                    {/* Document Receipt */}
                    <div className="bg-white dark:bg-[#0F172A] print:bg-white rounded-3xl shadow-xl border dark:border-white/10 p-6 sm:p-8 space-y-6 print:p-0 print:border-none print:shadow-none">
                        <div className="text-center space-y-2 border-b pb-6 dark:border-white/5 print:border-slate-200">
                            {clinica?.avatar && (
                                <img src={clinica.avatar} alt={clinica.nome} className="w-12 h-12 rounded-full mx-auto object-cover print:hidden" />
                            )}
                            <h2 className="text-[10px] uppercase tracking-wider font-bold text-[#D99773]">{clinica?.nome}</h2>
                            <h1 className="text-lg font-bold text-slate-900 dark:text-white print:text-black uppercase">{titulo}</h1>
                            <p className="text-[10px] text-slate-400">{t('Prontuário assinado eletronicamente pelo paciente.')}</p>
                        </div>

                        {/* Respostas */}
                        <div className="space-y-4">
                            {modelo?.perguntas.map((q) => {
                                const resp = respostas[q.label]
                                return (
                                    <div key={q.id} className="p-3 bg-slate-50 dark:bg-black/10 print:bg-white rounded-xl border dark:border-white/5 print:border-slate-100">
                                        <p className="font-bold text-[10px] text-slate-700 dark:text-slate-300 print:text-black">{rotulo(q)}</p>
                                        <p className="text-xs text-slate-600 dark:text-slate-400 print:text-black mt-1">
                                            {q.tipo === 'foto' && resp ? <img src={resp} alt={rotulo(q)} className="max-h-40 rounded-lg" />
                                                : Array.isArray(resp) && resp.length ? resp.map((r: string) => opcao(q, r)).join(', ')
                                                : resp && !Array.isArray(resp) ? (q.tipo === 'texto' ? resp : opcao(q, resp))
                                                : <span className="italic">{t('Sem resposta')}</span>}
                                        </p>
                                    </div>
                                )
                            })}
                        </div>

                        {/* Selo Jurídico */}
                        <div className="mt-8 border-2 border-[#D99773] rounded-2xl p-5 bg-orange-50/20 dark:bg-[#D99773]/5 print:bg-white break-inside-avoid">
                            <div className="flex items-center gap-1.5 text-[#D99773] font-bold text-[11px] mb-4">
                                <ShieldCheck size={14} /> {t('Certificado de Validade Jurídica')}
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-2 text-[10px] text-slate-500 dark:text-slate-400 print:text-slate-700">
                                    <div>
                                        <span className="font-bold block text-slate-700 dark:text-slate-300 print:text-black">{t('Preenchido em:')}</span>
                                        {horaNoFuso(new Date(), clinica?.fuso || 'America/Sao_Paulo', lingua === 'es' ? 'es-ES' : lingua === 'en' ? 'en-GB' : 'pt-BR')}
                                    </div>
                                    <div>
                                        <span className="font-bold block text-slate-700 dark:text-slate-300 print:text-black">{t('Endereço IP:')}</span>
                                        {t('Registrado na trilha de auditoria')}
                                    </div>
                                    <div>
                                        <span className="font-bold block text-slate-700 dark:text-slate-300 print:text-black">Hash SHA-256:</span>
                                        <code className="font-mono text-[9px] break-all">{hash}</code>
                                    </div>
                                </div>

                                <div className="flex flex-col sm:flex-row items-center justify-around gap-4 border-l dark:border-white/5 print:border-slate-200 pl-4">
                                    {selfiePng && (
                                        <div className="flex flex-col items-center">
                                            <span className="font-bold text-[9px] mb-1.5 text-slate-700 dark:text-slate-300 print:text-black">{t('Foto (Selfie)')}</span>
                                            <div className="w-16 h-16 rounded-full overflow-hidden border border-[#D99773]">
                                                <img src={selfiePng} alt="Selfie" className="w-full h-full object-cover" />
                                            </div>
                                        </div>
                                    )}
                                    <div className="flex flex-col items-center">
                                        <span className="font-bold text-[9px] mb-1.5 text-slate-700 dark:text-slate-300 print:text-black">{t('Assinatura')}</span>
                                        {canvasRef.current ? (
                                            <img src={canvasRef.current.toDataURL('image/png')} alt={t('Assinatura')} className="max-h-16 object-contain filter dark:invert print:invert-0" />
                                        ) : (
                                            <div className="text-[9px] italic text-slate-400">{t('Assinatura')}</div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    if (success) {
        return (
            <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex items-center justify-center p-4">
                <div className="bg-white dark:bg-[#0F172A] p-8 rounded-3xl shadow-2xl max-w-xl w-full text-center border dark:border-white/10 space-y-6 animate-scale-up">
                    <div className="w-16 h-16 bg-green-50 dark:bg-green-500/10 rounded-full flex items-center justify-center mx-auto text-green-500">
                        <CheckCircle2 size={40} className="animate-bounce" />
                    </div>

                    <div className="space-y-2">
                        <h2 className="text-xl font-bold text-slate-800 dark:text-white">{t('Ficha Assinada com Sucesso!')}</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {t('Obrigado! Suas respostas foram salvas e enviadas diretamente para a equipe da clínica.')}
                        </p>
                    </div>

                    <div className="border-t border-dashed dark:border-white/10 pt-6 space-y-4">
                        <div className="bg-orange-50/40 dark:bg-[#D99773]/5 border border-orange-200/50 dark:border-orange-500/10 rounded-2xl p-4 text-left space-y-3 relative">
                            <div className="absolute -top-3 left-4 bg-white dark:bg-[#0F172A] px-2 flex items-center gap-1 text-[#D99773] font-bold text-[10px] uppercase tracking-wider">
                                <ShieldCheck size={12} /> {t('Validade Jurídica Garantida')}
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                {t('Este prontuário foi assinado eletronicamente e selado com criptografia inalterável. Registramos os metadados de auditoria e geramos o seguinte selo de integridade legal:')}
                            </p>
                            <div>
                                <span className="text-[9px] font-bold block text-slate-700 dark:text-slate-300">{t('Hash SHA-256 de Segurança:')}</span>
                                <code className="font-mono text-[9px] break-all bg-slate-100 dark:bg-black/40 text-[#D99773] p-1.5 rounded-lg inline-block mt-1 w-full border dark:border-white/5">
                                    {hash}
                                </code>
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-center pt-2">
                        <button
                            type="button"
                            onClick={() => setViewReceipt(true)}
                            className="py-2.5 px-5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                            <FileText size={14} className="text-[#D99773]" /> {t('Visualizar / Salvar PDF')}
                        </button>
                    </div>

                    <p className="text-[10px] text-slate-400">
                        {t('Você já pode fechar esta aba. Nos vemos em breve no seu procedimento!')}
                    </p>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-800 dark:text-slate-200 py-8 px-4 flex flex-col items-center">
            {/* Background elements */}
            <div className="fixed top-0 left-0 right-0 h-48 bg-gradient-to-b from-[#D99773]/10 to-transparent pointer-events-none" />
            
            <div className="max-w-2xl w-full space-y-6 relative z-10">
                {previa && <p data-previa role="status" className="rounded-2xl border border-[#D99773] bg-white dark:bg-[#0F172A] px-4 py-3 text-sm text-center">{t('Prévia: é assim que a cliente vê. Nada do que você preencher aqui é gravado.')}</p>}
                {/* Clinic Header */}
                <div className="flex flex-col items-center text-center space-y-3">
                    <div className="relative">
                        <div className="absolute -inset-1 bg-gradient-to-tr from-[#D99773] to-[#8B5CF6] rounded-full blur-sm opacity-35" />
                        <img 
                            src={clinica?.avatar} 
                            alt={clinica?.nome} 
                            className="w-16 h-16 rounded-full border-2 border-white dark:border-[#0F172A] shadow-md object-cover relative" 
                        />
                    </div>
                    <div>
                        <h2 className="text-sm font-semibold tracking-wide text-[#D99773]">{clinica?.nome}</h2>
                        <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white mt-0.5">{titulo}</h1>
                        <p className="text-[10px] text-slate-400 mt-1">{t('Preencha as informações com atenção. Seus dados estão seguros e criptografados.')}</p>
                    </div>
                    <div className="flex rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden" role="group" aria-label={t('Idioma')}>
                        {LINGUAS.map(l => (
                            <button
                                key={l.valor} type="button" lang={l.valor} aria-pressed={lingua === l.valor} onClick={() => setLingua(l.valor)}
                                className={`min-h-11 px-4 text-xs font-semibold cursor-pointer ${lingua === l.valor ? 'bg-[#D99773] text-white' : 'text-slate-500 dark:text-slate-400'}`}
                            >
                                {l.nome}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Form */}
                <form onSubmit={handleSubmit} className="bg-white dark:bg-[#0F172A] rounded-3xl shadow-xl border dark:border-white/10 p-6 sm:p-8 space-y-6">
                    {error && (
                        <div className="p-4 bg-red-50 dark:bg-red-500/10 border border-red-200/50 dark:border-red-500/20 text-red-600 rounded-2xl flex items-start gap-2 text-xs">
                            <AlertCircle size={16} className="shrink-0 mt-0.5" />
                            <p>{t(error)}</p>
                        </div>
                    )}

                    <div className="space-y-6">
                        {modelo?.perguntas.map((q, idx) => {
                            const hasError = !!validationErrors[q.label]
                            return (
                                <div 
                                    key={q.id} 
                                    id={`q-${q.label}`}
                                    className={`space-y-2 pb-4 border-b dark:border-white/5 last:border-b-0 last:pb-0`}
                                >
                                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                                        {idx + 1}. {rotulo(q)}
                                        {q.obrigatorio && <span className="text-red-500 ml-1">*</span>}
                                    </label>

                                    {/* Campo: Texto Livre */}
                                    {q.tipo === 'texto' && (
                                        <textarea
                                            value={respostas[q.label] || ''}
                                            onChange={(e) => handleTextChange(q.label, e.target.value)}
                                            rows={3}
                                            placeholder={t('Digite sua resposta aqui...')} aria-label={rotulo(q)}
                                            className={`w-full px-4 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-black/20 border ${hasError ? 'border-red-500 focus:ring-red-500' : 'border-slate-200 dark:border-white/10 focus:border-[#D99773] focus:ring-[#D99773]'} focus:outline-none focus:ring-1 transition-all`}
                                        />
                                    )}

                                    {/* Campo: Sim / Não */}
                                    {q.tipo === 'sim_nao' && (
                                        <div className="flex gap-4">
                                            {['Não', 'Sim'].map((option) => {
                                                const isSelected = respostas[q.label] === option
                                                return (
                                                    <button
                                                        key={option}
                                                        type="button"
                                                        onClick={() => handleTextChange(q.label, option)}
                                                        className={`flex-1 py-2 px-4 rounded-xl border text-xs font-semibold text-center cursor-pointer transition-all ${
                                                            isSelected 
                                                                ? 'bg-[#D99773] border-[#D99773] text-white' 
                                                                : 'bg-slate-50 dark:bg-black/20 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                                                        }`}
                                                    >
                                                        {opcao(q, option)}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}

                                    {/* Campo: Múltipla Escolha */}
                                    {q.tipo === 'multipla_escolha' && (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-black/20 border dark:border-white/5">
                                            {q.opcoes?.map((option) => {
                                                const isChecked = Array.isArray(respostas[q.label]) && respostas[q.label].includes(option)
                                                return (
                                                    <label 
                                                        key={option} 
                                                        className={`flex items-center gap-2.5 p-2 rounded-lg cursor-pointer text-[11px] transition-colors ${isChecked ? 'bg-orange-500/5 dark:bg-[#D99773]/5 font-semibold text-[#D99773]' : 'hover:bg-slate-100 dark:hover:bg-white/5 text-slate-600 dark:text-slate-400'}`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={isChecked}
                                                            onChange={(e) => handleCheckboxChange(q.label, option, e.target.checked)}
                                                            className="w-4 h-4 rounded text-[#D99773] focus:ring-[#D99773] border-slate-300 dark:border-white/10 bg-white dark:bg-black/30 cursor-pointer"
                                                        />
                                                        {opcao(q, option)}
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    )}

                                    {/* Campo: Foto Upload */}
                                    {q.tipo === 'foto' && (
                                        <div className="space-y-3">
                                            <input
                                                type="file"
                                                accept="image/*"
                                                onChange={(e) => handleFileChange(q.label, e.target.files ? e.target.files[0] : null)}
                                                className="block w-full text-xs text-slate-500 dark:text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-orange-50 dark:file:bg-[#D99773]/10 file:text-[#D99773] hover:file:bg-orange-100 cursor-pointer"
                                            />
                                            {respostas[q.label] && (
                                                <div className="relative rounded-2xl overflow-hidden border dark:border-white/10 max-w-xs">
                                                    <img src={respostas[q.label]} alt={t('Pré-visualização')} className="w-full max-h-40 object-cover" />
                                                    <button
                                                        type="button"
                                                        onClick={() => handleTextChange(q.label, '')}
                                                        className="absolute top-2 right-2 p-1.5 bg-black/60 rounded-full text-white hover:bg-black/80 transition-colors"
                                                    >
                                                        {t('Remover')}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {hasError && (
                                        <p className="text-[10px] text-red-500 flex items-center gap-1 font-semibold mt-1">
                                            <AlertCircle size={10} /> {t(validationErrors[q.label])}
                                        </p>
                                    )}
                                </div>
                            )
                        })}
                    </div>

                    {/* Selfie Section */}
                    <div id="selfie-section" className="pt-6 border-t dark:border-white/10 space-y-4">
                        <div className="flex items-center gap-2">
                            <Camera className="text-[#D99773] w-5 h-5" />
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                                {t('Validação de Identidade (Selfie Obrigatória)')} <span className="text-red-500">*</span>
                            </label>
                        </div>
                        <p className="text-[10px] text-slate-400">
                            {t('Uma foto do seu rosto confirma que foi você quem respondeu. A câmera só confere se há um rosto inteiro na foto, não identifica quem é.')}
                        </p>

                        {selfiePng ? (
                            <div className="mx-auto w-full max-w-sm space-y-3">
                                <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 aspect-[3/4]">
                                    <img src={selfiePng} alt={t('Sua foto')} className="w-full h-full object-cover" />
                                    {fotoConfirmada && (
                                        <span className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white">
                                            <CheckCircle2 size={12} /> {t('Foto pronta')}
                                        </span>
                                    )}
                                </div>
                                {fotoConfirmada ? (
                                    <button type="button" onClick={abrirCamera} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                                        {t('Tirar outra foto')}
                                    </button>
                                ) : (
                                    <>
                                        <p className="text-center text-xs text-slate-600 dark:text-slate-300">
                                            {t(fotoConferida ? 'Ficou boa? Se preferir, tire outra.' : 'Não conseguimos conferir o rosto nesta foto. Veja se ele aparece inteiro. Ficou boa?')}
                                        </p>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button type="button" onClick={abrirCamera} className="min-h-11 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                                                {t('Tirar outra')}
                                            </button>
                                            <button type="button" onClick={usarFoto} className="min-h-11 rounded-xl bg-[#D99773] hover:bg-[#C08160] text-xs font-semibold text-white cursor-pointer">
                                                {t('Usar esta foto')}
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        ) : cameraActive ? (
                            <div className="text-slate-700 dark:text-slate-300">
                                <CameraDoRosto cor="#D99773" permitirArquivo={isMobile} t={t} onFoto={receberFoto} onCancelar={() => setCameraActive(false)} />
                            </div>
                        ) : (
                            <div className={isMobile ? '' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
                                <div className="flex flex-col items-center justify-center p-6 border border-slate-200 dark:border-white/10 rounded-2xl bg-slate-50/50 dark:bg-black/10 space-y-4 text-center">
                                    <div className="w-12 h-12 rounded-full bg-orange-50 dark:bg-[#D99773]/10 flex items-center justify-center text-[#D99773]">
                                        <Camera size={24} />
                                    </div>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {t('Afaste um pouco o rosto. A foto sai sozinha quando ele aparecer inteiro.')}
                                    </p>
                                    <button type="button" onClick={abrirCamera} className="min-h-11 inline-flex items-center gap-2 px-6 rounded-xl font-semibold text-white text-xs bg-[#D99773] hover:bg-[#C08160] transition-colors cursor-pointer">
                                        <Camera size={14} /> {t('Abrir a câmera')}
                                    </button>
                                </div>
                                {!isMobile && (
                                    <div className="flex flex-col items-center justify-center p-5 border border-[#D99773]/20 dark:border-[#D99773]/10 rounded-2xl bg-orange-50/20 dark:bg-[#D99773]/5 space-y-3 text-center">
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"><Smartphone size={14} /> {t('Prefere preencher no celular?')}</p>
                                        {currentUrl ? (
                                            <div className="bg-white p-2.5 rounded-xl border dark:border-white/10 shadow-sm">
                                                <QrCode texto={linkNaLingua(currentUrl.replace(/&l=[a-z]*/, ''), lingua)} titulo={t('QR code para abrir a ficha no celular')} semQr={t('Abra este mesmo link no celular.')} className="w-[180px] h-[180px]" />
                                            </div>
                                        ) : (
                                            <div className="w-[180px] h-[180px] bg-slate-100 dark:bg-black/20 rounded-xl animate-pulse" />
                                        )}
                                        <span className="text-[11px] text-[#B8714B] font-semibold">{t('Aponte a câmera do seu celular')}</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {validationErrors['_selfie'] && (
                            <p className="text-[10px] text-red-500 flex items-center gap-1 font-semibold mt-1">
                                <AlertCircle size={10} /> {t(validationErrors['_selfie'])}
                            </p>
                        )}
                    </div>

                    {/* Signature Section */}
                    <div id="signature-section" className="pt-6 border-t dark:border-white/10 space-y-3">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            {t('Assinatura Eletrônica Oblíqua (Rubrica)')} <span className="text-red-500">*</span>
                        </label>
                        <p className="text-[10px] text-slate-400">{t('Use seu dedo na tela (celular) ou o mouse (computador) para desenhar sua assinatura dentro do quadro abaixo.')}</p>
                        
                        <div className={`relative rounded-2xl overflow-hidden border ${validationErrors['_assinatura'] ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} bg-slate-50 dark:bg-white`}>
                            <canvas
                                ref={canvasRef}
                                onMouseDown={startDrawing}
                                onMouseMove={draw}
                                onMouseUp={stopDrawing}
                                onMouseLeave={stopDrawing}
                                onTouchStart={startDrawing}
                                onTouchMove={draw}
                                onTouchEnd={stopDrawing}
                                className="w-full h-40 cursor-crosshair block touch-none"
                                style={{ touchAction: 'none' }}
                            />
                            {hasSigned && (
                                <button
                                    type="button"
                                    onClick={clearCanvas}
                                    className="absolute bottom-3 right-3 py-1.5 px-3 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-[10px] font-semibold flex items-center gap-1 transition-colors"
                                >
                                    <RefreshCw size={10} /> {t('Limpar')}
                                </button>
                            )}
                        </div>

                        {validationErrors['_assinatura'] && (
                            <p className="text-[10px] text-red-500 flex items-center gap-1 font-semibold mt-1">
                                <AlertCircle size={10} /> {t(validationErrors['_assinatura'])}
                            </p>
                        )}
                    </div>

                    {/* Submit Button */}
                    <button
                        type="submit"
                        disabled={submitting}
                        className={`w-full py-3.5 px-6 rounded-2xl font-bold text-white text-xs flex items-center justify-center gap-2 cursor-pointer transition-all duration-300 shadow-lg ${submitting ? 'bg-slate-400 cursor-not-allowed' : 'bg-gradient-to-r from-[#D99773] to-[#C08160] hover:scale-[1.01] hover:shadow-orange-500/10'}`}
                    >
                        {submitting ? (
                            <>
                                <RefreshCw size={16} className="animate-spin" /> {t('Salvando a sua ficha…')}
                            </>
                        ) : (
                            <>
                                <Send size={14} /> {t('Assinar e enviar')}
                            </>
                        )}
                    </button>
                </form>

                {/* Secure footer */}
                <div className="flex items-center justify-center gap-1.5 text-[10px] text-slate-400">
                    <ShieldCheck size={14} className="text-green-500" />
                    <span>{t('Conexão segura. O dia, a hora e o endereço de conexão ficam registrados.')}</span>
                </div>
            </div>
        </div>
    )
}
