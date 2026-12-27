import type { Metadata, Viewport } from 'next'
import { prisma } from '@/lib/prisma'
import { corDoAplicativo } from '@/lib/aplicativo'
import { tradutor } from '../../../textos'
import MeuHorario from './MeuHorario'
import '../../../aplicativo.css'

export const dynamic = 'force-dynamic'
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true, themeColor: '#0C0908', viewportFit: 'cover' }

type Pagina = { params: Promise<{ slug: string; id: string }> }

const acharDona = (id: string) => prisma.agendamento.findUnique({
    where: { id },
    select: { profissional: { select: { linkConfig: true } }, clinica: { select: { nomeClinica: true, idioma: true, pais: true } } },
})

export async function generateMetadata({ params }: Pagina): Promise<Metadata> {
    const ag = await acharDona((await params).id)
    return { title: ag?.clinica.nomeClinica || tradutor(ag?.clinica.idioma)('O seu horário'), manifest: null, robots: { index: false } }
}

export default async function PaginaDoMeuHorario({ params }: Pagina) {
    const { slug, id } = await params
    const ag = await acharDona(id)
    return <MeuHorario id={id} slug={slug} idioma={ag?.clinica.idioma || 'pt-BR'} pais={ag?.clinica.pais || 'BR'} cor={corDoAplicativo(ag?.profissional?.linkConfig)} />
}
