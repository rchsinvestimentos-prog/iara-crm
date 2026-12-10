'use client'

import { useEffect, useState } from 'react'

/**
 * Fuso horário da clínica logada (users.timezone). Os documentos de
 * assinatura mostravam sempre "Brasília"; uma ficha assinada em Madri ficava
 * com a hora errada no comprovante.
 */
export function useFusoClinica(): string {
    const [fuso, setFuso] = useState('America/Sao_Paulo')
    useEffect(() => {
        fetch('/api/clinica')
            .then(r => (r.ok ? r.json() : null))
            .then(d => { if (d?.timezone) setFuso(d.timezone) })
            .catch(() => { /* sem resposta: fica o fuso padrão, que já aparece escrito ao lado da hora */ })
    }, [])
    return fuso
}

/** "10/12/2026 16:30:16 (Europe/Madrid)" — a hora sempre com o fuso escrito ao lado. */
export function horaNoFuso(data: string | Date, fuso: string, locale = 'pt-BR'): string {
    try {
        return `${new Date(data).toLocaleString(locale, { timeZone: fuso })} (${fuso})`
    } catch {
        return `${new Date(data).toISOString()} (UTC)`
    }
}
