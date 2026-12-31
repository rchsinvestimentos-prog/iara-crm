// ============================================
// APLICATIVO — quem pode mexer pelo painel
// ============================================

import { getServerSession } from 'next-auth'
import { NextResponse } from 'next/server'
import { authOptions, getClinicaId, isProfissional } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { configDoAplicativo, fazEsteProcedimento } from '@/lib/aplicativo'

/** A dona da clínica. A profissional da equipe não muda o que a clínica mostra. */
export async function donaDaClinica(): Promise<{ clinicaId: number } | { erro: NextResponse }> {
    const session = await getServerSession(authOptions)
    const clinicaId = await getClinicaId(session)
    if (!clinicaId) return { erro: NextResponse.json({ error: 'Não autorizado' }, { status: 401 }) }
    if (isProfissional(session)) return { erro: NextResponse.json({ error: 'Só a dona da clínica muda o aplicativo' }, { status: 403 }) }
    return { clinicaId }
}

/** "Clínica Aurora" → "clinica-aurora" */
export const comoLink = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)

export const linkDe = (p: { linkConfig: unknown; linkAgendamento: string | null }) =>
    ((p.linkConfig as { slug?: string } | null)?.slug || p.linkAgendamento || '').trim()

/**
 * O link que a tela Aplicativo mostra como o da clínica, se a paciente consegue abrir e marcar: clínica ativa, marcação
 * ligada, profissional e procedimento aparecendo e link só desta clínica. Vazio = não há aplicativo para mandar a paciente.
 */
export async function linkPublicado(clinicaId: number): Promise<string> {
    const profs = await prisma.profissional.findMany({
        where: { clinicaId, ativo: true, noAplicativo: true, clinica: { status: 'ativo' } },
        orderBy: [{ isDono: 'desc' }, { ordem: 'asc' }, { createdAt: 'asc' }], select: { id: true, linkConfig: true, linkAgendamento: true, clinica: { select: { configuracoes: true } } },
    })
    const dona = profs.find(linkDe)
    if (!dona) return ''
    const slug = linkDe(dona), { mostrar } = configDoAplicativo(dona.clinica.configuracoes), equipe = mostrar.equipe ? profs : [dona]
    if (!mostrar.marcar) return ''
    const procs = await prisma.procedimento.findMany({ where: { clinicaId, noAplicativo: true, OR: [{ ativo: true }, { ativo: null }] }, select: { profissionalId: true, profissionalIds: true } })
    if (!procs.some(p => equipe.some(e => fazEsteProcedimento(p, e.id)))) return ''
    // O painel só aceita letra, número, traço e sublinhado: um link antigo com outra coisa não serve de endereço.
    if (!/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(slug)) { console.warn('[Aplicativo] o link da clínica', clinicaId, 'tem letra que o painel não aceita'); return '' }
    const [deOutra] = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM profissionais WHERE ativo = true AND clinica_id <> ${clinicaId} AND (link_config->>'slug' = ${slug} OR link_agendamento = ${slug}) LIMIT 1`
    if (deOutra) { console.warn('[Aplicativo] o link da clínica', clinicaId, 'também está em outra clínica'); return '' }
    return slug
}
