'use client'
import { useEffect, useState } from 'react'

/** Quem já está nos contatos da clínica ou só na agenda. `ficha` = o número já é de outra pessoa (mãe e filha). */
export type Pessoa = {
    id?: number; nome: string | null; telefone: string; idioma?: string | null
    ficha?: { id: number; nome: string | null; telefone: string }
}

/** Procura enquanto a pessoa digita. Só vem gente da própria clínica: quem filtra é a rota. */
export function useBuscaDePessoas(texto: string, minimo = 1) {
    const [achadas, setAchadas] = useState<Pessoa[]>([])
    const [buscando, setBuscando] = useState(false)
    const [fim, setFim] = useState<'' | 'ninguem' | 'falhou'>('')
    const busca = texto.trim()

    useEffect(() => {
        setFim('')
        if (busca.length < minimo) { setAchadas([]); setBuscando(false); return }
        // Resposta de uma busca que já mudou (ou de quem já foi escolhida) não entra.
        let vale = true
        const espera = setTimeout(async () => {
            setBuscando(true)
            try {
                const res = await fetch(`/api/contatos?agenda=1&busca=${encodeURIComponent(busca)}`)
                if (!res.ok) throw new Error(String(res.status))
                const data = await res.json()
                if (!vale) return
                const todas = [...data.contatos, ...data.daAgenda]
                setAchadas(todas)
                setFim(todas.length ? '' : 'ninguem')
            } catch (err) {
                console.error('Erro ao buscar contatos:', err)
                if (vale) { setAchadas([]); setFim('falhou') }
            } finally {
                if (vale) setBuscando(false)
            }
        }, 300)
        return () => { vale = false; clearTimeout(espera) }
    }, [busca, minimo])

    return { achadas, buscando, fim }
}
