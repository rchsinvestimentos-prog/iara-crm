'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { lerQuadro, luzMedia, LUZ_DE_QUADRO_PRETO, type Leitura, type Ponto } from './regras'

/**
 * Câmera guiada: pede para a pessoa se afastar, espera o rosto inteiro com luz
 * boa e tira a foto sozinha. O detector roda no aparelho dela.
 *
 * Quem usa mostra a foto e pergunta se ficou boa. Este componente só captura.
 * O mesmo arquivo vive no CRM (contrato) e na IARA (anamnese).
 */

const PASTA = '/rosto/v1'
const LADO_MAIOR = 1280
const LADO_DA_ANALISE = 320
const PARADA_MS = 1200
const ESPERA_DO_DETECTOR_MS = 20000
const AJUDA_DEPOIS_DE_MS = 20000
// Curativo, máscara, pele que o detector não lê: ninguém fica sem assinar.
const LIBERA_DEPOIS_DE_MS = 40000
const VIDEO_PARADO_MS = 12000

interface Detector {
    detect: (img: HTMLCanvasElement) => { faceLandmarks: Ponto[][] }
    close: () => void
}

interface PacoteDoDetector {
    FilesetResolver: { forVisionTasks: (pasta: string) => Promise<unknown> }
    FaceLandmarker: { createFromOptions: (f: unknown, o: unknown) => Promise<Detector> }
}

async function abrirDetector(): Promise<Detector> {
    const endereco = `${window.location.origin}${PASTA}/vision_bundle.mjs`
    const pacote = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ endereco)) as PacoteDoDetector
    const arquivos = await pacote.FilesetResolver.forVisionTasks(`${PASTA}/wasm`)
    return pacote.FaceLandmarker.createFromOptions(arquivos, {
        baseOptions: { modelAssetPath: `${PASTA}/face_landmarker.task`, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 2,
    })
}

function motivoDaCamera(err: unknown): string {
    switch (err instanceof Error ? err.name : '') {
        case 'NotAllowedError':
        case 'SecurityError':
            return 'A câmera está bloqueada. Permita a câmera para este site e tente de novo. Se o link abriu dentro do Instagram ou do WhatsApp, abra no Chrome ou no Safari.'
        case 'NotFoundError':
        case 'OverconstrainedError':
            return 'Não achamos uma câmera neste aparelho.'
        case 'NotReadableError':
        case 'AbortError':
            return 'A câmera está em uso por outro programa, como Zoom ou Meet. Feche o outro programa e tente de novo.'
        default:
            return 'Não conseguimos abrir a câmera por aqui. Abra este link no Chrome ou no Safari.'
    }
}

async function abrirVideo(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('sem câmera neste navegador')
    }
    try {
        return await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
            audio: false,
        })
    } catch (err) {
        // Permissão negada não melhora pedindo de outro jeito.
        if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) throw err
        return navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    }
}

/** Foto tirada pelo aplicativo de câmera do celular, quando a câmera não abre na página. */
async function lerArquivo(arquivo: File): Promise<{ jpeg: string; conferida: boolean }> {
    const url = URL.createObjectURL(arquivo)
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        const c = document.createElement('canvas')
        const escala = Math.min(1, LADO_MAIOR / Math.max(img.naturalWidth, img.naturalHeight))
        c.width = Math.round(img.naturalWidth * escala)
        c.height = Math.round(img.naturalHeight * escala)
        const ctx = c.getContext('2d')
        if (!ctx) throw new Error('sem canvas')
        ctx.drawImage(img, 0, 0, c.width, c.height)

        let conferida = false
        try {
            const limite = new Promise<never>((_, nao) => setTimeout(() => nao(new Error('demorou')), 10000))
            const detector = await Promise.race([abrirDetector(), limite])
            conferida = detector.detect(c).faceLandmarks.length === 1
            detector.close()
        } catch (err) {
            // Segue com conferida = false: quem recebe a foto fica sabendo.
            console.error('[câmera do rosto] foto do aparelho sem conferência:', err)
        }
        return { jpeg: c.toDataURL('image/jpeg', 0.88), conferida }
    } finally {
        URL.revokeObjectURL(url)
    }
}

export default function CameraDoRosto({
    onFoto,
    onCancelar,
    cor = '#C9A08B',
    permitirArquivo = false,
    t = texto => texto,
}: {
    /** `conferida` = o detector viu um rosto inteiro e claro nesta foto. */
    onFoto: (jpeg: string, conferida: boolean) => void
    onCancelar?: () => void
    cor?: string
    /** Se a câmera não abrir, oferece o aplicativo de câmera do celular. */
    permitirArquivo?: boolean
    /** Traduz os textos (a chave é o texto em português). */
    t?: (texto: string) => string
}) {
    const videoRef = useRef<HTMLVideoElement | null>(null)
    const quadroRef = useRef<HTMLCanvasElement | null>(null)
    const onFotoRef = useRef(onFoto)
    useEffect(() => { onFotoRef.current = onFoto }, [onFoto])

    const [tentativa, setTentativa] = useState(0)
    const [erro, setErro] = useState<string | null>(null)
    const [aviso, setAviso] = useState('Abrindo a câmera…')
    const [progresso, setProgresso] = useState(0)
    const [manual, setManual] = useState<'nao' | 'sem-detector' | 'demorou'>('nao')
    const [podeManual, setPodeManual] = useState(false)
    const [lendoArquivo, setLendoArquivo] = useState(false)
    /** O último quadro visto tinha um rosto que serve. */
    const conferidaRef = useRef(false)

    /** Copia o que aparece na tela (o recorte 3:4), sem espelhar. */
    const copiarQuadro = useCallback((): HTMLCanvasElement | null => {
        const v = videoRef.current
        if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return null
        const alvo = 3 / 4
        const l = Math.min(v.videoWidth, v.videoHeight * alvo)
        const a = l / alvo
        const escala = Math.min(1, LADO_MAIOR / a)
        const c = quadroRef.current ?? (quadroRef.current = document.createElement('canvas'))
        c.width = Math.round(l * escala)
        c.height = Math.round(a * escala)
        const ctx = c.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(v, (v.videoWidth - l) / 2, (v.videoHeight - a) / 2, l, a, 0, 0, c.width, c.height)
        return c
    }, [])

    useEffect(() => {
        let vivo = true
        let stream: MediaStream | null = null
        let detector: Detector | null = null
        let relogio: ReturnType<typeof setTimeout> | undefined

        const pequeno = document.createElement('canvas')
        const ctx = pequeno.getContext('2d', { willReadFrequently: true })
        const inicio = performance.now()
        let boaDesde = 0
        let centroAntes: Ponto | null = null
        let pretoDesde = 0
        let desistiuDoDetector = false
        let demorouDetector = false
        let semQuadroDesde = 0
        let falhasSeguidas = 0

        const semDetector = (motivo: unknown) => {
            if (!vivo || desistiuDoDetector) return
            desistiuDoDetector = true
            console.error('[câmera do rosto] detector fora:', motivo)
            setManual('sem-detector')
        }

        const parar = () => {
            vivo = false
            clearTimeout(relogio)
            stream?.getTracks().forEach(t => t.stop())
        }

        const olhar = () => {
            if (!vivo) return
            relogio = setTimeout(olhar, 110)
            const agora = performance.now()
            const grande = copiarQuadro()
            conferidaRef.current = false
            if (!grande || !ctx) {
                semQuadroDesde = semQuadroDesde || agora
                if (agora - semQuadroDesde > VIDEO_PARADO_MS) {
                    console.error('[câmera do rosto] câmera aberta sem imagem')
                    parar()
                    setErro('A câmera abriu, mas não mandou imagem. Toque em tentar de novo.')
                }
                return
            }
            semQuadroDesde = 0

            const e = LADO_DA_ANALISE / grande.height
            pequeno.width = Math.round(grande.width * e)
            pequeno.height = LADO_DA_ANALISE
            ctx.drawImage(grande, 0, 0, pequeno.width, pequeno.height)
            const luzDoQuadro = luzMedia(ctx, 0, 0, pequeno.width, pequeno.height)

            if (luzDoQuadro < LUZ_DE_QUADRO_PRETO) {
                boaDesde = 0
                setProgresso(0)
                setPodeManual(false)
                pretoDesde = pretoDesde || agora
                setAviso(agora - pretoDesde > 5000
                    ? 'A imagem está preta. Veja se a câmera está tampada ou em uso por outro programa'
                    : 'Abrindo a câmera…')
                return
            }
            pretoDesde = 0

            if (desistiuDoDetector || (demorouDetector && !detector)) {
                // Sem detector: a luz é a única coisa que dá para conferir aqui.
                const clara = luzDoQuadro > 45
                setPodeManual(clara)
                setAviso(clara ? 'Afaste um pouco e mostre o rosto inteiro' : 'Está escuro. Fique de frente para a luz')
                return
            }
            if (!detector) {
                setAviso('Preparando o detector de rosto…')
                return
            }

            let rostos: Ponto[][]
            try {
                rostos = detector.detect(pequeno).faceLandmarks
                falhasSeguidas = 0
            } catch (err) {
                falhasSeguidas += 1
                if (falhasSeguidas >= 5) semDetector(err)
                return
            }

            let luzDoRosto: number | null = null
            if (rostos.length === 1) {
                const xs = rostos[0].map(p => p.x), ys = rostos[0].map(p => p.y)
                const x = Math.min(...xs), y = Math.min(...ys)
                luzDoRosto = luzMedia(ctx, x * pequeno.width, y * pequeno.height,
                    (Math.max(...xs) - x) * pequeno.width, (Math.max(...ys) - y) * pequeno.height)
            }

            const leitura: Leitura = lerQuadro({ rostos, proporcao: pequeno.width / pequeno.height, luzDoRosto, luzDoQuadro })

            const mexeu = !!centroAntes && !!leitura.centro
                && Math.hypot(centroAntes.x - leitura.centro.x, centroAntes.y - leitura.centro.y) > 0.035
            centroAntes = leitura.centro
            conferidaRef.current = leitura.serve
            setPodeManual(leitura.serve || (agora - inicio > LIBERA_DEPOIS_DE_MS && luzDoQuadro > 45))
            if (agora - inicio > AJUDA_DEPOIS_DE_MS) setManual(m => (m === 'nao' ? 'demorou' : m))

            if (!leitura.boa || mexeu) {
                boaDesde = 0
                setProgresso(0)
                setAviso(leitura.boa ? 'Fique sem se mexer' : leitura.aviso)
                return
            }

            boaDesde = boaDesde || agora
            const quanto = Math.min(1, (agora - boaDesde) / PARADA_MS)
            setProgresso(quanto)
            setAviso(leitura.aviso)
            if (quanto >= 1) {
                // A foto é exatamente o quadro que acabou de ser conferido.
                vivo = false
                clearTimeout(relogio)
                onFotoRef.current(grande.toDataURL('image/jpeg', 0.88), true)
            }
        }

        const comecar = async () => {
            try {
                stream = await abrirVideo()
            } catch (err) {
                console.warn('[câmera do rosto] câmera não abriu:', err)
                if (vivo) setErro(motivoDaCamera(err))
                return
            }
            if (!vivo) {
                stream.getTracks().forEach(t => t.stop())
                return
            }
            stream.getVideoTracks()[0]?.addEventListener('ended', () => {
                if (vivo) setErro('A câmera parou. Toque em tentar de novo.')
            })
            const v = videoRef.current
            if (v) {
                v.srcObject = stream
                // Se não tocar, o prazo sem imagem avisa a pessoa.
                v.play().catch(err => console.error('[câmera do rosto] vídeo não tocou:', err))
            }
            olhar()

            // Internet lenta: libera o botão, mas usa o detector assim que ele chegar.
            const demora = setTimeout(() => {
                if (!vivo) return
                demorouDetector = true
                setManual('sem-detector')
            }, ESPERA_DO_DETECTOR_MS)
            try {
                const d = await abrirDetector()
                if (!vivo) d.close()
                else {
                    detector = d
                    setManual(m => (m === 'sem-detector' ? 'demorou' : m))
                }
            } catch (err) {
                semDetector(err)
            } finally {
                clearTimeout(demora)
            }
        }
        void comecar()

        return () => {
            vivo = false
            clearTimeout(relogio)
            stream?.getTracks().forEach(t => t.stop())
            detector?.close()
        }
    }, [tentativa, copiarQuadro])

    const tentarDeNovo = () => {
        setErro(null)
        setAviso('Abrindo a câmera…')
        setProgresso(0)
        setManual('nao')
        setPodeManual(false)
        setTentativa(t => t + 1)
    }

    const fotografar = () => {
        const c = copiarQuadro()
        if (c) onFoto(c.toDataURL('image/jpeg', 0.88), conferidaRef.current)
    }

    const escolherArquivo = async (arquivo: File | undefined) => {
        if (!arquivo) return
        setLendoArquivo(true)
        try {
            const { jpeg, conferida } = await lerArquivo(arquivo)
            onFoto(jpeg, conferida)
        } catch (err) {
            console.error('[câmera do rosto] arquivo não abriu:', err)
            setErro('Não conseguimos abrir essa foto. Tire outra.')
        } finally {
            setLendoArquivo(false)
        }
    }

    if (erro) {
        return (
            <div data-camera-rosto="erro" role="alert" className="mx-auto w-full max-w-sm rounded-2xl p-6 text-center space-y-4" style={{ border: `1px solid ${cor}55` }}>
                <p className="text-sm leading-relaxed">{t(erro)}</p>
                <button type="button" onClick={tentarDeNovo} className="min-h-11 rounded-xl px-6 text-sm font-semibold text-white" style={{ background: cor }}>
                    {t('Tentar de novo')}
                </button>
                {permitirArquivo && (
                    <label className="relative block min-h-11 cursor-pointer rounded-xl px-6 py-3 text-sm font-semibold focus-within:ring-2" style={{ border: `1px solid ${cor}` }}>
                        {t(lendoArquivo ? 'Conferindo a foto…' : 'Usar a câmera do celular')}
                        <input
                            type="file" accept="image/*" capture="user" disabled={lendoArquivo}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            onChange={e => { void escolherArquivo(e.target.files?.[0]); e.target.value = '' }}
                        />
                    </label>
                )}
                {onCancelar && (
                    <button type="button" onClick={onCancelar} className="block mx-auto min-h-11 px-4 text-xs underline opacity-70">{t('Voltar')}</button>
                )}
            </div>
        )
    }

    const verde = '#34d399'
    return (
        <div className="mx-auto w-full max-w-sm space-y-3" data-camera-rosto="ligada">
            <div className="relative overflow-hidden rounded-2xl bg-black aspect-[3/4]">
                <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover scale-x-[-1]" />
                <svg viewBox="0 0 300 400" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
                    <path fillRule="evenodd" fill="rgba(0,0,0,.42)" d="M0 0H300V400H0ZM150 70C205 70 238 120 238 190C238 265 200 325 150 325C100 325 62 265 62 190C62 120 95 70 150 70Z" />
                    <path fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="2.5" strokeDasharray="7 7" d="M150 70C205 70 238 120 238 190C238 265 200 325 150 325C100 325 62 265 62 190C62 120 95 70 150 70Z" />
                    <path fill="none" stroke={verde} strokeWidth="5" strokeLinecap="round" pathLength={100} strokeDasharray={`${progresso * 100} 100`} opacity={progresso ? 1 : 0} d="M150 70C205 70 238 120 238 190C238 265 200 325 150 325C100 325 62 265 62 190C62 120 95 70 150 70Z" />
                </svg>
                <p aria-live="polite" className="absolute left-1/2 top-3 w-[88%] -translate-x-1/2 text-center">
                    <span className="inline-block rounded-2xl px-4 py-2 text-sm font-semibold text-white" style={{ background: progresso ? 'rgba(6,95,70,.92)' : 'rgba(0,0,0,.72)' }}>
                        {t(aviso)}
                    </span>
                </p>
                {manual !== 'nao' && (
                    <button
                        type="button"
                        onClick={fotografar}
                        disabled={!podeManual}
                        className="absolute bottom-4 left-1/2 min-h-11 -translate-x-1/2 whitespace-nowrap rounded-full px-6 text-sm font-semibold text-white disabled:opacity-40"
                        style={{ background: cor }}
                    >
                        {t('Tirar a foto agora')}
                    </button>
                )}
            </div>
            <p className="text-center text-xs leading-relaxed opacity-70">
                {t(manual === 'sem-detector'
                    ? 'A conferência automática não abriu neste aparelho. Toque no botão quando o rosto estiver inteiro e claro.'
                    : 'A foto sai sozinha quando o rosto estiver inteiro e bem iluminado.')}
            </p>
            {onCancelar && (
                <button type="button" onClick={onCancelar} className="mx-auto block min-h-11 px-4 text-xs underline opacity-70">
                    {t('Fechar a câmera')}
                </button>
            )}
        </div>
    )
}
