'use client'

import Sidebar from '@/components/Sidebar'
import { IdiomaProvider, useT } from '@/components/IdiomaProvider'
import TermosModal from '@/components/TermosModal'
import TrocarSenhaModal from '@/components/TrocarSenhaModal'
import TesterPlanSwitcher from '@/components/TesterPlanSwitcher'
import SimuladorFlutuante from '@/components/SimuladorFlutuante'
import { AvisoDaAba, Janelinhas, TelaTravada } from '@/components/QuadroDoPainel'
import { avisarPainel, useConferirClinica, useDentro, useMotivoDaTrava } from '@/lib/dentro'
import { SessionProvider, useSession } from 'next-auth/react'
import { useState, useEffect, Suspense } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'

// Fica dentro do IdiomaProvider; o layout em si está fora dele.
function RodapePainel() {
    const { t } = useT()
    return (
        <footer className="mt-8 pt-4 text-center" style={{ borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.06))' }}>
            <p className="text-[10px]" style={{ color: 'var(--text-muted, var(--text-secondary))' }}>
                {t('A IARA é uma Inteligência Artificial. Ela pode cometer erros. Todas as conversas são armazenadas para fins de segurança e qualidade.')}
            </p>
            <p className="text-[9px] mt-1 space-x-2" style={{ color: 'var(--text-muted, var(--text-primary))' }}>
                <Link href="/termos" className="hover:underline">{t('Termos de Uso')}</Link>
                <span>·</span>
                <Link href="/privacidade" className="hover:underline">{t('Política de Privacidade')}</Link>
                <span>·</span>
                <span>© {new Date().getFullYear()} IARA</span>
            </p>
        </footer>
    )
}

// Quem abriu a clínica de alguém pelo painel da equipe não aceita os termos no lugar dela.
function TermosDaClinica({ onAceito }: { onAceito: () => void }) {
    const { data, status } = useSession()
    if (status !== 'authenticated' || (data?.user as any)?.entrouPeloPainel === 'admin') return null
    return <TermosModal tipo="termos_uso" onAceito={onAceito} />
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname()
    const [showTermos, setShowTermos] = useState(false)
    const [loading, setLoading] = useState(true)
    const [nomeClinica, setNomeClinica] = useState('')
    const isLegalPage = ['/termos', '/privacidade'].includes(pathname || '')
    // Dentro do quadro de um painel (lib/dentro.ts); aberta direto, os três ficam vazios.
    const dentro = useDentro()
    const motivoDaTrava = useMotivoDaTrava()
    useConferirClinica(pathname)
    useEffect(() => { if (dentro) avisarPainel(motivoDaTrava ? 'travada' : 'pronta', motivoDaTrava ?? undefined) }, [dentro, motivoDaTrava])

    useEffect(() => {
        fetch('/api/clinica')
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (data?.id && !data?.aceite_termos && !data?.aceiteTermos) {
                    setShowTermos(true)
                }
                setNomeClinica(data?.nome_clinica || data?.nomeClinica || '')
            })
            .catch(() => { })
            .finally(() => setLoading(false))
    }, [])

    if (motivoDaTrava) {
        return <IdiomaProvider><TelaTravada motivo={motivoDaTrava} /></IdiomaProvider>
    }

    return (
        <SessionProvider>
        <IdiomaProvider>
            {dentro ? <Janelinhas /> : <AvisoDaAba />}
            <div data-pele="maison" className={`flex min-h-screen${dentro ? ' flex-col' : ''}`}>
                <div className="noise-overlay" />
                <Sidebar />
                <main className={`
                    flex-1 
                    ${dentro ? 'pt-4 px-4 pb-6 lg:pt-6 lg:px-8 lg:pb-8' : 'pt-[70px] px-4 pb-6 lg:pt-8 lg:px-8 lg:pb-8 lg:ml-[260px]'}
                    transition-all duration-300 relative z-10
                    w-full min-w-0
                    flex flex-col
                `}>
                    <div className="flex-1">{children}</div>
                    <RodapePainel />
                </main>
            </div>

            {/* Modal de aceite — NÃO aparece em /termos e /privacidade */}
            {!loading && showTermos && !isLegalPage && (
                <TermosDaClinica onAceito={() => setShowTermos(false)} />
            )}

            {/* Modal de troca de senha (magic link reset) */}
            <Suspense fallback={null}>
                <TrocarSenhaModal />
            </Suspense>
            <TesterPlanSwitcher />

            {/* Testar a IARA de qualquer tela — fora das páginas legais, que
                são abertas e não têm clínica logada por trás. */}
            {!isLegalPage && <SimuladorFlutuante />}
        </IdiomaProvider>
        </SessionProvider>
    )
}
