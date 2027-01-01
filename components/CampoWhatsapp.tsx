'use client'

import { useState, type CSSProperties } from 'react'

/**
 * Campo de WhatsApp com país separado do número.
 *
 * Antes o país era adivinhado pelos primeiros dígitos do próprio número. Com o
 * campo vazio, escolher Espanha gravava só "34", que não parecia telefone, e o
 * seletor voltava para Brasil com o "34" dentro do número.
 *
 * Formato gravado (o mesmo que o resto do sistema já espera):
 *  - Brasil: só DDD + número, sem o 55 (é assim que estão os números de hoje;
 *    o envio põe o 55 sozinho).
 *  - Outros países: "+", código do país e número (ex.: +34612345678). O "+"
 *    é o que diz que não é DDD brasileiro.
 */

export const PAISES_WHATSAPP = [
    { ddi: '55', rotulo: '🇧🇷 +55' },
    { ddi: '351', rotulo: '🇵🇹 +351' },
    { ddi: '34', rotulo: '🇪🇸 +34' },
    { ddi: '1', rotulo: '🇺🇸 +1' },
    { ddi: '54', rotulo: '🇦🇷 +54' },
    { ddi: '595', rotulo: '🇵🇾 +595' },
    { ddi: '598', rotulo: '🇺🇾 +598' },
    { ddi: '39', rotulo: '🇮🇹 +39' },
    { ddi: '44', rotulo: '🇬🇧 +44' },
    { ddi: '49', rotulo: '🇩🇪 +49' },
] as const

const so_digitos = (t: string) => (t || '').replace(/\D/g, '')

/** `vazio` = o país de um campo ainda sem número. */
export function separarNumero(valor: string, vazio = '55'): { ddi: string; local: string } {
    const bruto = (valor || '').trim()
    const d = so_digitos(bruto)
    if (!d) return { ddi: vazio, local: '' }
    // Sem "+": é do Brasil, como todos os números gravados antes desta tela
    // (com ou sem o 55 na frente). Adivinhar o país pelos primeiros dígitos
    // confundia DDD com código de país (DDD 34 × Espanha, DDD 11 × EUA).
    if (!bruto.startsWith('+')) {
        if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return { ddi: '55', local: d.slice(2) }
        return { ddi: '55', local: d }
    }
    const porTamanho = [...PAISES_WHATSAPP].sort((a, b) => b.ddi.length - a.ddi.length)
    for (const p of porTamanho) {
        if (d.startsWith(p.ddi)) return { ddi: p.ddi, local: d.slice(p.ddi.length) }
    }
    // País fora da lista: fica no Brasil com todos os dígitos, para conferir.
    return { ddi: '55', local: d }
}

/** Brasil sem o 55 (formato de sempre); fora do Brasil com "+" e o código do país. */
export function juntarNumero(ddi: string, local: string): string {
    const d = so_digitos(local)
    if (!d) return ''
    return ddi === '55' ? d : `+${ddi}${d}`
}

type Props = {
    /** Liga o rótulo da tela ao número. */
    id?: string
    value: string
    onChange: (valor: string) => void
    /** Em que país o campo vazio começa: o da clínica (ddiDaClinica em lib/paises-endereco.ts). */
    ddiInicial?: string
    placeholder?: string
    inputClassName?: string
    style?: CSSProperties
}

export default function CampoWhatsapp({ id, value, onChange, ddiInicial = '55', placeholder, inputClassName, style }: Props) {
    const [ddi, setDdi] = useState(() => separarNumero(value, ddiInicial).ddi)
    const [local, setLocal] = useState(() => separarNumero(value).local)

    // Número trocado por fora (carregou do banco): relê país e número, já no
    // render (padrão do React para estado que acompanha uma prop). O que o
    // próprio campo mandou volta igual e não é relido, senão o país escolhido
    // com o número ainda vazio voltava para Brasil.
    const [ultimoValor, setUltimoValor] = useState(value)
    if ((value || '') !== (ultimoValor || '')) {
        setUltimoValor(value)
        if ((value || '') !== juntarNumero(ddi, local)) {
            const s = separarNumero(value, ddiInicial)
            setDdi(s.ddi)
            setLocal(s.local)
        }
    }

    // O país da clínica chegou depois do campo: vale enquanto não há número nem país escolhido.
    const [ultimoInicial, setUltimoInicial] = useState(ddiInicial)
    if (ddiInicial !== ultimoInicial) {
        setUltimoInicial(ddiInicial)
        if (!local && ddi === ultimoInicial) setDdi(ddiInicial)
    }

    const trocarPais = (novo: string) => {
        setDdi(novo)
        onChange(juntarNumero(novo, local))
    }

    const trocarNumero = (texto: string) => {
        // Colou o número completo com "+": separa país e número sozinho.
        if (texto.trim().startsWith('+')) {
            // Digitando "+3", "+35"...: espera o código do país ficar completo.
            const digitos = so_digitos(texto)
            if (!PAISES_WHATSAPP.some(p => digitos.startsWith(p.ddi))) {
                setLocal(texto.trim())
                return
            }
            const s = separarNumero(texto)
            setDdi(s.ddi)
            setLocal(s.local)
            onChange(juntarNumero(s.ddi, s.local))
            return
        }
        const d = so_digitos(texto)
        setLocal(d)
        onChange(juntarNumero(ddi, d))
    }

    return (
        <div className="flex gap-1">
            <select
                className="px-1 py-2 text-[11px] rounded-xl focus:outline-none w-[80px] shrink-0"
                style={style}
                value={ddi}
                onChange={(e) => trocarPais(e.target.value)}
                aria-label="País"
            >
                {PAISES_WHATSAPP.map(p => (
                    <option key={p.ddi} value={p.ddi}>{p.rotulo}</option>
                ))}
            </select>
            <input
                id={id}
                className={`${inputClassName || ''} flex-1`}
                style={style}
                inputMode="tel"
                value={local}
                onChange={(e) => trocarNumero(e.target.value)}
                placeholder={ddi === '55' ? placeholder : '612345678'}
            />
        </div>
    )
}
