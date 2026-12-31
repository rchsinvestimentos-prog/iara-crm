'use client'

import { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react'
import { useDentro } from '@/lib/dentro'
import { variaveisDaClinica } from '@/lib/cores-dentro'

type Theme = 'light' | 'dark'

const ThemeContext = createContext<{
    theme: Theme
    toggleTheme: () => void
}>({
    theme: 'light',
    toggleTheme: () => { },
})

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [theme, setTheme] = useState<Theme>('light')
    const [mounted, setMounted] = useState(false)
    // Dentro do quadro do painel valem as cores da clínica, sem mexer no tema que a pessoa usa na IARA aberta direto.
    const dentro = useDentro()
    const daClinica = useMemo(() => (dentro?.cores ? variaveisDaClinica(dentro.cores) : null), [dentro])
    const temaEmUso: Theme = dentro ? daClinica?.modo ?? 'light' : theme

    useEffect(() => {
        const saved = localStorage.getItem('iara-theme') as Theme
        if (saved) setTheme(saved)
        setMounted(true)
    }, [])

    useEffect(() => {
        if (mounted) {
            document.documentElement.setAttribute('data-theme', temaEmUso)
            if (temaEmUso === 'dark') {
                document.documentElement.classList.add('dark')
            } else {
                document.documentElement.classList.remove('dark')
            }
            if (!dentro) localStorage.setItem('iara-theme', theme)
        }
    }, [theme, temaEmUso, dentro, mounted])

    useEffect(() => {
        for (const [nome, valor] of Object.entries(daClinica?.variaveis ?? {})) document.documentElement.style.setProperty(nome, valor)
    }, [daClinica])

    const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light')

    // Prevent flash of wrong theme
    if (!mounted) {
        return <div style={{ visibility: 'hidden' }}>{children}</div>
    }

    return (
        <ThemeContext.Provider value={{ theme: temaEmUso, toggleTheme }}>
            {children}
        </ThemeContext.Provider>
    )
}

export const useTheme = () => useContext(ThemeContext)
