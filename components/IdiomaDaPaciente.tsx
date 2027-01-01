'use client'

import { AlturaFirme } from '@/components/Faixa'
import { useId, useState, type ReactNode } from 'react'
import { Languages, Loader2 } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'
import { detectarLingua, linguaDoIdioma, linguaEscolhida, LINGUAS, marcaDoTexto, traducaoEmDia, type Lingua } from '@/lib/lingua'

/** Em que língua falar com a paciente. null = Automático (a língua em que ela escreve). */
export function EscolhaDeIdioma({ valor, onChange, rotulo, className = '' }: {
    valor: string | null | undefined
    onChange: (lingua: Lingua | null) => void
    rotulo?: string
    className?: string
}) {
    const { t } = useT()
    const id = useId()
    return (
        <div className={`flex items-center gap-2 ${className}`}>
            <label htmlFor={id} className="flex items-center gap-1 text-[11px] font-medium whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                <Languages size={12} />{rotulo ?? t('Idioma da paciente')}
            </label>
            <select
                id={id} value={linguaEscolhida(valor) || ''} onChange={e => onChange(linguaEscolhida(e.target.value))}
                className="min-w-0 flex-1 rounded-xl px-3 py-2 text-[12px] focus:outline-none cursor-pointer"
                style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
                <option value="">{t('Automático')}</option>
                {LINGUAS.map(l => <option key={l.valor} value={l.valor}>{l.nome}</option>)}
            </select>
        </div>
    )
}

/** Troca o texto da caixa pela tradução, para a pessoa ler antes de enviar. Some quando o texto já está na língua. */
export function BotaoTraduzir({ texto, para, onTexto }: { texto: string; para: Lingua | null; onTexto: (texto: string) => void }) {
    const { t } = useT()
    const [traduzindo, setTraduzindo] = useState(false)
    const [erro, setErro] = useState('')
    if (!para || !texto.trim() || detectarLingua(texto) === para) return null

    const traduzir = async () => {
        setTraduzindo(true)
        setErro('')
        try {
            const r = await fetch('/api/traduzir', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto, para }),
            })
            const d = await r.json().catch(() => ({}))
            if (!r.ok || !d.texto) setErro(d.error || 'Não consegui traduzir agora. Tente de novo ou escreva o texto.')
            else onTexto(d.texto)
        } catch {
            setErro('Não consegui traduzir agora. Tente de novo ou escreva o texto.')
        } finally {
            setTraduzindo(false)
        }
    }
    return (
        <div>
            <button
                type="button" onClick={traduzir} disabled={traduzindo}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                style={{ color: 'var(--destaque-texto)', border: '1px solid color-mix(in srgb, var(--destaque) 35%, transparent)' }}
            >
                {traduzindo ? <Loader2 size={12} className="animate-spin" /> : <Languages size={12} />}
                {t('Traduzir para {idioma}', { idioma: LINGUAS.find(l => l.valor === para)!.nome })}
            </button>
            {erro && <p role="alert" className="text-[11px] mt-1 text-red-400">{t(erro)}</p>}
        </div>
    )
}

/**
 * Um texto da clínica com abas PT/ES/EN. A aba da língua da clínica é o campo
 * de sempre (children); as outras são opcionais e, vazias, a paciente lê o
 * texto original.
 */
export function TextoEmIdiomas({ idiomaClinica, original, traducoes, velhas = [], dicaVelha, onMudar, linhas, className, style, children }: {
    idiomaClinica: string | null | undefined
    original: string
    traducoes: Partial<Record<Lingua, string>>
    /** Traduções feitas sobre um texto que já mudou: a paciente lê o original até alguém conferir. */
    velhas?: Lingua[]
    dicaVelha?: string
    onMudar: (lingua: Lingua, texto: string) => void
    /** Sem `linhas`, o campo é de uma linha só. */
    linhas?: number
    className?: string
    style?: React.CSSProperties
    children: ReactNode
}) {
    const { t } = useT()
    const daClinica = linguaDoIdioma(idiomaClinica)
    const [escolhida, setAba] = useState<Lingua | null>(null)
    const aba = escolhida || daClinica
    const nome = LINGUAS.find(l => l.valor === aba)!.nome
    const campo = {
        lang: aba, value: traducoes[aba] || '', className, style,
        'aria-label': nome,
        placeholder: t('Em {idioma} (opcional). Vazio, vai o texto original.', { idioma: nome }),
        onChange: (e: { target: { value: string } }) => onMudar(aba, e.target.value),
    }
    return (
        <div>
            <div role="group" aria-label={t('Idioma do texto')} title={t('A cliente lê na língua dela. Sem texto numa língua, ela lê o da clínica.')} className="flex flex-wrap items-center gap-1 mb-1">
                <span className="text-[11px] mr-1" style={{ color: 'var(--text-secondary)' }}>{t('Escrito em')}:</span>
                {LINGUAS.map(l => {
                    const ligada = aba === l.valor
                    const pronta = l.valor === daClinica ? !!original : !!traducoes[l.valor]
                    return (
                        <button
                            key={l.valor} type="button" aria-pressed={ligada} onClick={() => setAba(l.valor)} title={l.nome}
                            className="min-h-[36px] rounded-md px-2.5 py-1 text-[12px] font-semibold cursor-pointer"
                            style={ligada
                                ? { backgroundColor: 'color-mix(in srgb, var(--destaque) 15%, transparent)', color: 'var(--destaque-texto)', border: '1px solid color-mix(in srgb, var(--destaque) 40%, transparent)' }
                                : { color: 'var(--text-muted)', border: '1px solid var(--border-default)', opacity: pronta ? 1 : 0.6 }}
                        >
                            {l.nome}{velhas.includes(l.valor) ? ' !' : pronta && !ligada ? ' ✓' : ''}
                        </button>
                    )
                })}
            </div>
            <AlturaFirme>{aba === daClinica ? children : (
                <div className="space-y-1.5">
                    {linhas ? <textarea rows={linhas} {...campo} /> : <input {...campo} />}
                    {!campo.value && <BotaoTraduzir key={aba} texto={original} para={aba} onTexto={texto => onMudar(aba, texto)} />}
                    {velhas.includes(aba) && (
                        <button
                            type="button" onClick={() => onMudar(aba, traducoes[aba] || '')}
                            className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium cursor-pointer"
                            style={{ color: 'var(--destaque-texto)', border: '1px solid color-mix(in srgb, var(--destaque) 35%, transparent)' }}
                        >
                            {t('Conferi, a tradução continua certa')}
                        </button>
                    )}
                </div>
            )}</AlturaFirme>
            {velhas.length > 0 && (
                <p role="status" className="text-[11px] mt-1" style={{ color: 'var(--destaque-texto)' }}>
                    {dicaVelha || t('O texto mudou depois da tradução em {idiomas}. Até você conferir, a paciente lê o texto original.', { idiomas: LINGUAS.filter(l => velhas.includes(l.valor)).map(l => l.nome).join(', ') })}
                </p>
            )}
        </div>
    )
}

type PorLingua = Partial<Record<Lingua, Record<string, string>>>

/** { es: { nome } } → { es: "…" }, para um campo só. */
export const doCampo = (traducoes: PorLingua | undefined, campo: string): Partial<Record<Lingua, string>> =>
    Object.fromEntries(LINGUAS.map(l => [l.valor, traducoes?.[l.valor]?.[campo] || '']))

/** Guarda junto a marca do original traduzido (lib/lingua.ts → marcaDoTexto). */
export const comCampo = (traducoes: PorLingua | undefined, lingua: Lingua, campo: string, texto: string, original: string): PorLingua =>
    ({ ...traducoes, [lingua]: { ...traducoes?.[lingua], [campo]: texto, [`${campo}:de`]: marcaDoTexto(original) } })

/** Só um campo, com a marca, para o botão que salva só aquele bloco. */
export const soOCampo = (traducoes: PorLingua | undefined, campo: string): PorLingua =>
    Object.fromEntries(LINGUAS.map(l => {
        const de = traducoes?.[l.valor]?.[`${campo}:de`]
        return [l.valor, { [campo]: traducoes?.[l.valor]?.[campo] || '', ...(de ? { [`${campo}:de`]: de } : {}) }]
    }))

export const velhasDoCampo = (traducoes: PorLingua | undefined, campo: string, original: string): Lingua[] =>
    LINGUAS.map(l => l.valor).filter(l => traducoes?.[l]?.[campo]?.trim() && traducaoEmDia(traducoes[l], campo, original) === undefined)
