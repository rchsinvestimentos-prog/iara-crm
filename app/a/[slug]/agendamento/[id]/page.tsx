import type { Metadata, Viewport } from 'next'
import { prisma } from '@/lib/prisma'
import { corDoAplicativo } from '@/lib/aplicativo'
import { linguaDaFicha } from '@/lib/engine/idioma'
import { idiomaDaLingua, linguaEscolhida } from '@/lib/lingua'
import { tradutor } from '../../../textos'
import MeuHorario from './MeuHorario'
import '../../../aplicativo.css'

export const dynamic = 'force-dynamic'
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true, themeColor: '#0C0908', viewportFit: 'cover' }

type Pagina = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ l?: string | string[] }> }

const acharDona = (id: string) => prisma.agendamento.findUnique({
    where: { id },
    select: { clinicaId: true, telefone: true, profissional: { select: { linkConfig: true } }, clinica: { select: { nomeClinica: true, idioma: true, pais: true } } },
})

export async function generateMetadata({ params, searchParams }: Pagina): Promise<Metadata> {
    const ag = await acharDona((await params).id)
    return { title: ag?.clinica.nomeClinica || tradutor(linguaEscolhida((await searchParams).l) || ag?.clinica.idioma)('O seu horário'), manifest: null, robots: { index: false } }
}

export default async function PaginaDoMeuHorario({ params, searchParams }: Pagina) {
    const { slug, id } = await params
    const ag = await acharDona(id)
    // O idioma do link; senão o que a clínica escolheu na ficha; senão o da clínica.
    const lingua = linguaEscolhida((await searchParams).l) || (ag && await linguaDaFicha(ag.clinicaId, ag.telefone))
    return <MeuHorario id={id} slug={slug} lingua={lingua} idioma={lingua ? idiomaDaLingua(lingua, ag?.clinica.idioma) : ag?.clinica.idioma || 'pt-BR'} pais={ag?.clinica.pais || 'BR'} cor={corDoAplicativo(ag?.profissional?.linkConfig)} />
}
