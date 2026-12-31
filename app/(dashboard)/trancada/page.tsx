'use client'
// Aonde cai quem tem só a Agenda e os Clientes e abriu outra tela (middleware.ts). ?de=anamnese ou ?de=painel.
import { Suspense, useEffect } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Lock } from 'lucide-react'
import { useBasico } from '@/components/Basico'
import { useT } from '@/components/IdiomaProvider'
import { FRASE_ANAMNESE, FRASE_BARRADO } from '@/lib/basico'

function Trancada() {
    const { t } = useT()
    const router = useRouter()
    const anamnese = useSearchParams().get('de') === 'anamnese'
    const basico = useBasico()
    // Quem já tem tudo e chegou por um endereço guardado vai para a tela de verdade.
    useEffect(() => { if (basico === false) router.replace(anamnese ? '/anamnese' : '/dashboard') }, [basico, anamnese, router])
    if (!basico) return null
    return (
        <div data-trancada={anamnese ? 'anamnese' : 'painel'} className="min-h-[60vh] grid place-items-center text-center">
            <div className="max-w-md">
                <Lock size={32} className="mx-auto mb-4" style={{ color: 'var(--destaque-texto)' }} />
                <h1 className="title-serif text-2xl mb-3" style={{ color: 'var(--text-primary)' }}>{anamnese ? t('Ficha de Anamnese') : 'IARA'}</h1>
                <p className="text-sm leading-relaxed mb-6" style={{ color: 'var(--text-secondary)' }}>{t(anamnese ? FRASE_ANAMNESE : FRASE_BARRADO)}</p>
                <Link href="/agenda" className="inline-flex items-center px-5 min-h-[44px] rounded-xl text-sm font-semibold" style={{ background: 'var(--active-bg)', color: 'var(--active-text)' }}>{t('Ir para a Agenda')}</Link>
            </div>
        </div>
    )
}

export default function TrancadaPage() {
    return <Suspense fallback={null}><Trancada /></Suspense>
}
