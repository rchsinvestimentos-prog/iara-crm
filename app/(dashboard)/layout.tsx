'use client'

import Ano from '@/components/Ano'
import Sidebar from '@/components/Sidebar'
import { IdiomaProvider, useT } from '@/components/IdiomaProvider'
import ComecaNoTopo from '@/components/ComecaNoTopo'
import TermosModal from '@/components/TermosModal'
import TrocarSenhaModal from '@/components/TrocarSenhaModal'
import TesterPlanSwitcher from '@/components/TesterPlanSwitcher'
import TestarIara from '@/components/SimuladorFlutuante'
import LinkDaCliente from '@/components/LinkDaCliente'
import { MenuBasico, useBasico } from '@/components/Basico'
import { AvisoDaAba, Janelinhas, TelaTravada, TrocaDeTela } from '@/components/QuadroDoPainel'
import { SO_AGENDA } from '@/lib/basico'
import { avisarPainel, useConferirClinica, useDentro, useMotivoDaTrava } from '@/lib/dentro'
import { SessionProvider, useSession } from 'next-auth/react'
import { useState, useEffect, Suspense } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'

// Fica dentro do IdiomaProvider; o layout em si está fora dele.
function RodapePainel() {
    const { t } = useT()
    const basico = useBasico()
    return (
        <footer className="mt-8 pt-4 text-center" style={{ borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.06))' }}>
            {!basico && <p className="text-[10px]" style={{ color: 'var(--text-muted, var(--text-secondary))' }}>
                {t('A IARA é uma Inteligência Artificial. Ela pode cometer erros. Todas as conversas são armazenadas para fins de segurança e qualidade.')}
            </p>}
            <p className="text-[9px] mt-1 space-x-2" style={{ color: 'var(--text-muted, var(--text-primary))' }}>
                <Link href="/termos" className="hover:underline inline-flex items-center min-h-[44px]">{t('Termos de Uso')}</Link>
                <span>·</span>
                <Link href="/privacidade" className="hover:underline inline-flex items-center min-h-[44px]">{t('Política de Privacidade')}</Link>
                <span>·</span>
                <span>© <Ano /> IARA</span>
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

/** O menu e o miolo. No acesso básico o menu da IARA vira uma faixa curta no alto, também fora do quadro. */
function Moldura({ children, testar }: { children: React.ReactNode; testar: React.ReactNode }) {
    const dentro = useDentro()
    const basico = useBasico()
    const faixa = !!dentro || !!basico
    return (
        <div data-pele="maison" className={`flex min-h-screen${faixa ? ' flex-col' : ''}`}>
            <div className="noise-overlay" />
            {basico ? <MenuBasico /> : <Sidebar />}
            <main className={`
                    flex-1 
                    ${faixa ? 'pt-4 px-4 pb-6 lg:pt-6 lg:px-8 lg:pb-8' : 'pt-[70px] px-4 pb-6 lg:pt-8 lg:px-8 lg:pb-8 lg:ml-[260px]'}
                    transition-all duration-300 relative z-10
                    w-full min-w-0
                    flex flex-col
                `}>
                {/* Sempre uma tela de altura: enquanto o miolo carrega, o botão de conversa e o rodapé não ficam à vista para depois descer. */}
                <div className="flex-1 min-h-[100dvh]">{children}</div>
                {testar}
                <RodapePainel />
            </main>
        </div>
    )
}

/** Entrou completa, mas ninguém ligou a conta ainda (admin, "Ativar a IARA"): sem isto ela conecta o WhatsApp e nada responde. */
function IaraDesligada() {
    const { t } = useT()
    if (useBasico()) return null
    return (
        <p data-iara-desligada role="status" className="mb-4 rounded-xl px-4 py-3 text-sm" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
            {t('A IARA desta conta ainda não foi ligada: ela não responde as pacientes. Fale com quem cuida do seu painel.')}
        </p>
    )
}

/** O que só existe na IARA completa. */
function SoCompleto({ children }: { children: React.ReactNode }) {
    return useBasico() ? null : <>{children}</>
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname()
    const [showTermos, setShowTermos] = useState(false)
    const [loading, setLoading] = useState(true)
    const [nomeClinica, setNomeClinica] = useState('')
    const [semRobo, setSemRobo] = useState(false)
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
                setSemRobo(data?.status === SO_AGENDA)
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
            <ComecaNoTopo />
            {dentro ? <><Janelinhas /><Suspense fallback={null}><TrocaDeTela /></Suspense></> : <AvisoDaAba />}
            {/* Testar a IARA de qualquer tela — fora das páginas legais, que são abertas e não têm clínica logada por trás. No fim
                da página, e não solto por cima dela: no celular ele tapava botão e telefone. */}
            <Moldura testar={!isLegalPage && <SoCompleto><TestarIara /></SoCompleto>}>{semRobo && <IaraDesligada />}{children}</Moldura>

            {/* Modal de aceite — NÃO aparece em /termos e /privacidade */}
            {!loading && showTermos && !isLegalPage && (
                <TermosDaClinica onAceito={() => setShowTermos(false)} />
            )}

            {/* Modal de troca de senha (magic link reset) */}
            <Suspense fallback={null}>
                <TrocarSenhaModal />
            </Suspense>
            <SoCompleto>
            {!isLegalPage && <LinkDaCliente />}
            <TesterPlanSwitcher />
            </SoCompleto>
        </IdiomaProvider>
        </SessionProvider>
    )
}
