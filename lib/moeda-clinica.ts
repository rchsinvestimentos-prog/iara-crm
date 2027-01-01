'use client'

import { useEffect, useState } from 'react'
import { simboloMoeda } from './paises-endereco'

/** Moeda da clínica logada (users.moeda): "€" e "1.200,00 €". Enquanto não chega, o símbolo fica vazio, nunca R$ de chute. */
export function useMoedaClinica(locale = 'pt-BR') {
    const [codigo, setCodigo] = useState('')
    useEffect(() => {
        fetch('/api/clinica')
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
            .then(d => setCodigo(d?.moeda || 'BRL'))
            .catch(err => console.error('[moeda da clínica]', err))
    }, [])
    return {
        simbolo: codigo ? simboloMoeda(codigo) : '',
        dinheiro: (v: number) => (codigo ? v.toLocaleString(locale, { style: 'currency', currency: codigo }) : v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
    }
}
