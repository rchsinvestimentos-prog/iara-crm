'use client'

// Peças usadas pelo aplicativo da clínica e pela tela "O seu horário".

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { FormaDoSinal } from '@/lib/formas-pagamento'
import type { ContaDoSinal } from '@/lib/aplicativo'
import type { Traduz } from './textos'

export type Dia = { data: string; horarios: string[]; /** a clínica não abre neste dia */ fechado?: boolean }
export type Escolha = { data: string; horario: string }

// ─── Datas: a data é só o dia, sem fuso ───
const doDia = (d: string) => new Date(`${d}T12:00:00Z`)
export const dataPor = (d: string, idioma: string, o: Intl.DateTimeFormatOptions) => doDia(d).toLocaleDateString(idioma, { ...o, timeZone: 'UTC' })
export const somaDias = (d: string, n: number) => new Date(doDia(d).getTime() + n * 86_400_000).toISOString().slice(0, 10)
export const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
export const diaPorExtenso = (d: string, idioma: string) => maiuscula(dataPor(d, idioma, { weekday: 'long', day: 'numeric', month: 'long' }))
export { duracaoCurta } from '@/lib/agenda/calculo'

/** Cor da marca em cima do fundo escuro: clareia até dar para ler e escolhe a letra do botão. */
export function coresDaMarca(cor: string): CSSProperties {
    const rgb = [1, 3, 5].map(i => parseInt(cor.slice(i, i + 2), 16))
    const brilho = (c: number[]) => {
        const [r, g, b] = c.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    let clara = rgb
    while (brilho(clara) < 0.3) clara = clara.map(v => Math.round(v + (255 - v) * 0.12))
    const hex = (c: number[]) => `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`
    return { '--cor': hex(clara), '--acento': hex(clara) } as CSSProperties
}

export async function pedir(url: string, opcoes?: { method: string; body: unknown }) {
    let res: Response
    try {
        res = await fetch(url, opcoes && { method: opcoes.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opcoes.body) })
    } catch {
        return { ok: false as const, status: 0, dados: { error: 'Sem conexão. Confira a internet e tente de novo.' } as Record<string, any> }
    }
    const dados = await res.json().catch(() => ({ error: 'Sem conexão. Confira a internet e tente de novo.' }))
    return { ok: res.ok && !dados.error, status: res.status, dados: dados as Record<string, any> }
}

// ─── Telefone ───
export const PAISES = [
    { c: 'BR', n: 'Brasil', ddi: '55' }, { c: 'PT', n: 'Portugal', ddi: '351' }, { c: 'ES', n: 'España', ddi: '34' }, { c: 'DE', n: 'Deutschland', ddi: '49' },
    { c: 'FR', n: 'France', ddi: '33' }, { c: 'IT', n: 'Italia', ddi: '39' }, { c: 'GB', n: 'United Kingdom', ddi: '44' }, { c: 'IE', n: 'Ireland', ddi: '353' },
    { c: 'CH', n: 'Schweiz', ddi: '41' }, { c: 'NL', n: 'Nederland', ddi: '31' }, { c: 'BE', n: 'België', ddi: '32' }, { c: 'LU', n: 'Luxembourg', ddi: '352' }, { c: 'AT', n: 'Österreich', ddi: '43' },
    { c: 'US', n: 'United States', ddi: '1' }, { c: 'AR', n: 'Argentina', ddi: '54' }, { c: 'CL', n: 'Chile', ddi: '56' }, { c: 'CO', n: 'Colombia', ddi: '57' },
    { c: 'MX', n: 'México', ddi: '52' }, { c: 'PE', n: 'Perú', ddi: '51' }, { c: 'PY', n: 'Paraguay', ddi: '595' }, { c: 'UY', n: 'Uruguay', ddi: '598' },
]

/** "+5511999999999", ou null se não tem cara de telefone. Quem escreve o "+" manda. */
export function telefoneCompleto(pais: string, digitado: string): string | null {
    const limpo = digitado.replace(/\D/g, '').replace(/^0+/, '')
    if (digitado.trim().startsWith('+')) return limpo.length >= 10 && limpo.length <= 15 ? `+${limpo}` : null
    const ddi = PAISES.find(p => p.c === pais)?.ddi || '55'
    if (ddi === '55') {
        if (limpo.length === 10 || limpo.length === 11) return `+55${limpo}`
        return (limpo.length === 12 || limpo.length === 13) && limpo.startsWith('55') ? `+${limpo}` : null
    }
    return limpo.length >= 7 && limpo.length <= 12 && ddi.length + limpo.length >= 10 ? `+${ddi}${limpo}` : null
}

export function CampoTelefone({ pais, valor, onPais, onValor, t, rotulo }: { pais: string; valor: string; onPais: (p: string) => void; onValor: (v: string) => void; t: Traduz; rotulo: string }) {
    return (
        <div className="apl-campo">
            <label htmlFor="apl-tel">{rotulo}</label>
            <div className="apl-tel">
                <select aria-label={t('País')} value={pais} onChange={e => onPais(e.target.value)}>
                    {PAISES.map(p => <option key={p.c} value={p.c}>{p.n} +{p.ddi}</option>)}
                </select>
                <span aria-hidden>+{PAISES.find(p => p.c === pais)?.ddi}</span>
                <input id="apl-tel" type="tel" inputMode="tel" autoComplete="tel-national" value={valor} onChange={e => onValor(e.target.value)} placeholder={pais === 'BR' ? '11 99999-9999' : ''} />
            </div>
        </div>
    )
}

// ─── Visual ───
export function Foto({ src, alt = '', letra }: { src?: string | null; alt?: string; letra?: string }) {
    const [falhou, setFalhou] = useState(false)
    if (!src || falhou) return <span className="apl-semfoto" aria-hidden>{(letra || alt || '').trim().charAt(0).toUpperCase()}</span>
    return <img src={src} alt={alt} onError={() => setFalhou(true)} />
}

export const Voltar = ({ onClick, t, solto }: { onClick: () => void; t: Traduz; solto?: boolean }) => (
    <button type="button" className={`apl-voltar${solto ? ' solto' : ''}`} onClick={onClick} aria-label={t('Voltar')}><ArrowLeft size={19} /></button>
)

export function AntesDepois({ antes, depois, t }: { antes: string; depois: string; t: Traduz }) {
    const [c, setC] = useState(50)
    return (
        <div className="apl-ad" style={{ '--c': `${c}%` } as CSSProperties}>
            <img src={antes} alt={t('Antes')} />
            <div><img src={depois} alt={t('Depois')} /></div>
            <i aria-hidden />
            <em aria-hidden>{t('Antes')}</em><em aria-hidden>{t('Depois')}</em>
            <input type="range" min={0} max={100} value={c} onChange={e => setC(Number(e.target.value))} aria-label={t('Antes e depois. Arraste para comparar')} />
        </div>
    )
}

export const BlocoData = ({ data, idioma, grande }: { data: string; idioma: string; grande?: boolean }) => (
    <span className={`apl-data${grande ? ' grande' : ''}`}>
        <small>{dataPor(data, idioma, { weekday: 'short' }).replace('.', '')}</small>
        <b>{Number(data.slice(8))}</b>
        <small>{dataPor(data, idioma, { month: 'short' }).replace('.', '')}</small>
    </span>
)

export function Bilhete({ foto, marca = '✓', titulo, data, horario, idioma, linhas, children }: { foto?: string | null; marca?: string; titulo: string; data: string; horario: string; idioma: string; linhas: [string, string][]; children?: ReactNode }) {
    return (
        <section className="apl-bilhete">
            <div className="apl-bilhete-foto"><Foto src={foto} letra={marca} /></div>
            <div className="apl-bilhete-corpo">
                <h1 tabIndex={-1} ref={el => { el?.focus() }}>{titulo}</h1>
                <div className="apl-quando"><BlocoData data={data} idioma={idioma} grande /><strong>{horario}</strong></div>
                <dl>{linhas.filter(l => l[1]).map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
                {children}
            </div>
        </section>
    )
}

// ─── Escolher dia e hora ───
export function EscolherHora({ profissionalId, procedimentoId, mudando, duracao, hoje, ultimoDia, idioma, t, escolha, onEscolha, versao = 0 }: {
    profissionalId: string; procedimentoId: number | null; duracao: number; hoje: string; ultimoDia: string; idioma: string; t: Traduz
    /** O agendamento que ela está mudando: o horário dele não conta como ocupado. */
    mudando?: string
    escolha: Escolha | null; onEscolha: (e: Escolha | null) => void
    /** Muda para buscar tudo de novo (o horário acabou de ser ocupado por outra pessoa). */
    versao?: number
}) {
    const [dias, setDias] = useState<Dia[]>([])
    const [proximo, setProximo] = useState<string | null>(null)
    const [situacao, setSituacao] = useState<'buscando' | 'pronto' | 'erro'>('buscando')
    const [erro, setErro] = useState('')
    const [aberto, setAberto] = useState('')
    const pedido = useRef(0), trilho = useRef<HTMLDivElement>(null)

    const buscar = useCallback(async (de: string, ja: Dia[]) => {
        const n = ++pedido.current
        setSituacao('buscando')
        let lista = ja, inicio: string | null = de
        // Agenda cheia no primeiro mês: segue para o próximo sozinho.
        do {
            const q = new URLSearchParams({ profissionalId, data: inicio!, dias: '31', ...(procedimentoId ? { procedimentoId: String(procedimentoId) } : { duracao: String(duracao) }), ...(mudando ? { ignorar: mudando } : {}) })
            const r = await pedir(`/api/agendamento-publico/horarios?${q}`)
            if (n !== pedido.current) return
            if (!r.ok) { setErro(r.dados.error || 'Não consegui buscar os horários agora'); setSituacao('erro'); return }
            // O dia sem vaga fica na lista, apagado: sumindo, parece que a clínica não atende nele.
            lista = [...lista, ...(r.dados.dias as Dia[] || [])]
            const depois = somaDias(inicio!, 31)
            inicio = depois <= ultimoDia ? depois : null
        } while (inicio && !lista.some(d => !ja.includes(d) && d.horarios.length))
        setDias(lista); setProximo(inicio); setSituacao('pronto')
        setAberto(a => lista.some(d => d.data === a && d.horarios.length) ? a : lista.find(d => d.horarios.length)?.data || '')
    }, [profissionalId, procedimentoId, mudando, duracao, ultimoDia])

    useEffect(() => { buscar(hoje, []) }, [buscar, hoje, versao])
    // Os primeiros dias podem estar todos cheios: o que abriu sozinho tem de estar à vista.
    useEffect(() => {
        const x = trilho.current, b = x?.querySelector('[aria-pressed=true]')?.getBoundingClientRect(), c = x?.getBoundingClientRect()
        if (x && b && c && (b.right > c.right || b.left < c.left)) x.scrollLeft += b.left - c.left - 20
    }, [aberto])

    if (situacao === 'erro') return <div className="apl-aviso" role="alert"><p>{t(erro)}</p><button type="button" className="apl-lk" onClick={() => buscar(hoje, [])}>{t('Tentar de novo')}</button></div>
    if (!dias.some(d => d.horarios.length)) return <p className="apl-fraco" role="status">{situacao === 'buscando' ? t('Buscando os horários livres') : t('Sem horário livre nos próximos dias.')}</p>

    const dia = dias.find(d => d.data === aberto) || dias.find(d => d.horarios.length)!
    const hora = (h: string) => Number(h.slice(0, 2))
    const partes: [string, string[]][] = [['Manhã', dia.horarios.filter(h => hora(h) < 12)], ['Tarde', dia.horarios.filter(h => hora(h) >= 12 && hora(h) < 18)], ['Noite', dia.horarios.filter(h => hora(h) >= 18)]]
    return (
        <>
            <h2 className="apl-h4">{maiuscula(dataPor(dia.data, idioma, { month: 'long' }))}</h2>
            <div className="apl-dias" ref={trilho}>
                {dias.map(d => (
                    <button type="button" key={d.data} disabled={!d.horarios.length} aria-pressed={d.data === dia.data} aria-label={`${diaPorExtenso(d.data, idioma)}${d.horarios.length ? '' : `. ${t(d.fechado ? 'Fechado' : 'Sem vaga')}`}`}
                        onClick={() => { setAberto(d.data); if (escolha && escolha.data !== d.data) onEscolha(null) }}>
                        <small>{dataPor(d.data, idioma, { weekday: 'short' }).replace('.', '')}</small><b>{Number(d.data.slice(8))}</b>{!d.horarios.length && <em>{t(d.fechado ? 'Fechado' : 'Sem vaga')}</em>}
                    </button>
                ))}
                {proximo && <button type="button" className="mais" disabled={situacao === 'buscando'} onClick={() => buscar(proximo, dias)}>{t('Ver mais dias')}</button>}
            </div>
            {partes.map(([nome, hs]) => hs.length > 0 && (
                <div key={nome} className="apl-parte">
                    <h3 className="apl-h4">{t(nome)}</h3>
                    <div className="apl-horas">
                        {hs.map(h => <button type="button" key={h} aria-pressed={escolha?.data === dia.data && escolha.horario === h} onClick={() => onEscolha({ data: dia.data, horario: h })}>{h}</button>)}
                    </div>
                </div>
            ))}
        </>
    )
}

export function Sugestoes({ lista, idioma, t, onEscolha }: { lista: Dia[]; idioma: string; t: Traduz; onEscolha: (e: Escolha) => void }) {
    const itens = lista.flatMap(d => d.horarios.map(horario => ({ data: d.data, horario })))
    if (!itens.length) return null
    return (
        <div className="apl-sugestoes"><span>{t('Livres mais perto:')}</span>
            {itens.map(e => <button type="button" key={e.data + e.horario} onClick={() => onEscolha(e)}>{dataPor(e.data, idioma, { weekday: 'short', day: 'numeric' })}, {e.horario}</button>)}
        </div>
    )
}

/** Sinal agora, o resto no dia e o total. Sem preço certo, só o sinal: a página não inventa valor. */
export function Conta({ conta, t }: { conta: ContaDoSinal; t: Traduz }) {
    const formas = conta.formas.map(f => t(f)).join(', ')
    return (
        <section className="apl-caixa" data-conta={conta.total ? 'inteira' : 'so-sinal'}>
            <p><b>{t('Sinal agora: {v}.', { v: conta.agora })}{conta.total && <> {t('No dia: {v}.', { v: conta.noDia })} {t('Total: {v}.', { v: conta.total })}</>}</b></p>
            <p className="apl-fraco">{conta.total
                ? formas ? t('O que falta você paga no dia, na clínica: {formas}.', { formas }) : t('O que falta você paga no dia, na clínica.')
                : formas ? t('O sinal entra no valor do procedimento. O restante é no dia, na clínica: {formas}.', { formas }) : t('O sinal entra no valor do procedimento. O restante é no dia, na clínica.')}</p>
        </section>
    )
}

/** Como pagar o sinal: cada forma que a clínica cadastrou, com botão de copiar. Sem nenhuma, a clínica é quem diz. */
export function ComoPagar({ formas, zap, t }: { formas: FormaDoSinal[]; zap: string | null; t: Traduz }) {
    const [copiado, setCopiado] = useState(''), [falhou, setFalhou] = useState('')
    const copiar = async (dado: string) => {
        // Sem permissão para copiar (página dentro de outro aplicativo): o dado está escrito, e ela copia com o dedo.
        try { await navigator.clipboard.writeText(dado); setCopiado(dado); setFalhou('') } catch { setFalhou(dado); setCopiado('') }
    }
    if (!formas.length) return (
        <section className="apl-caixa" data-como-pagar="clinica"><span className="apl-etq">{t('Como pagar o sinal')}</span>
            <p>{t('A clínica vai te dizer como pagar.')}</p>
            {zap && <a className="apl-cta vazado" href={zap} target="_blank" rel="noopener noreferrer">{t('Falar com a clínica')}</a>}
        </section>
    )
    return (
        <section className="apl-caixa" data-como-pagar="formas"><span className="apl-etq">{t('Como pagar o sinal')}</span>
            {formas.map(f => (
                <div key={f.nome} className="apl-forma">
                    <div><small>{maiuscula(t(f.nome))}</small>{/^https?:\/\//i.test(f.dado) ? <a href={f.dado} target="_blank" rel="noopener noreferrer">{f.dado}</a> : <b>{f.dado}</b>}</div>
                    <button type="button" onClick={() => copiar(f.dado)} aria-label={`${t('Copiar')}: ${t(f.nome)}`}>{copiado === f.dado ? t('Copiado') : t('Copiar')}</button>
                    {falhou === f.dado && <p role="alert">{t('Não consegui copiar. Toque e segure no dado para copiar.')}</p>}
                </div>
            ))}
            <p className="apl-fraco">{t('Depois de pagar, mande o comprovante para a clínica.')}</p>
            {zap && <a className="apl-lk" href={zap} target="_blank" rel="noopener noreferrer">{t('Falar com a clínica')}</a>}
        </section>
    )
}

export const linkDoWhatsapp = (numero: string, texto = '') => `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
