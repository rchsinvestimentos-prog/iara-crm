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

/** O nome de quem abriu a conta, para oferecer pronto. Nome da clínica ou e-mail não é nome de quem atende. */
export function nomeDeQuemAtende(c: { nome: string | null; nomeClinica: string | null }): string {
    const nome = (c.nome || '').replace(/\s+/g, ' ').trim()
    return !nome || nome.includes('@') || comoLink(nome) === comoLink(c.nomeClinica || '') ? '' : nome.slice(0, 200)
}

/**
 * "Eu mesma atendo": quem trabalha sozinha ganha o cadastro de profissional e o link num toque só. Com alguém já cadastrado,
 * só cria o link que falta. Tocar duas vezes não cria duas.
 */
export async function euMesmaAtendo(clinicaId: number, nomeDela: string): Promise<{ slug: string } | { erro: string }> {
    const nome = nomeDela.replace(/\s+/g, ' ').trim().slice(0, 200)
    return prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${clinicaId} FOR UPDATE`
        const clinica = await tx.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: { nomeClinica: true } })
        const profs = await tx.profissional.findMany({ where: { clinicaId, ativo: true }, orderBy: [{ isDono: 'desc' }, { ordem: 'asc' }, { createdAt: 'asc' }], select: { id: true, nome: true, noAplicativo: true, linkConfig: true, linkAgendamento: true } })
        const comLink = profs.find(p => p.noAplicativo && linkDe(p))
        if (comLink) return { slug: linkDe(comLink) }
        if (!profs.length && !nome) return { erro: 'Escreva o nome de quem atende.' }
        const visivel = profs.find(p => p.noAplicativo)
        if (profs.length && !visivel) return { erro: 'Ligue "Aparece no aplicativo" em pelo menos uma profissional.' }
        const quem = visivel ?? await tx.profissional.create({ data: { clinicaId, nome, isDono: true }, select: { id: true, nome: true } })
        const base = [clinica.nomeClinica || '', quem.nome].map(comoLink).find(b => b.length >= 3) ?? `clinica-${clinicaId}`
        for (let n = 1; n < 60; n++) {
            const slug = n === 1 ? base : `${base.slice(0, 56)}-${n}`
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'link:' + slug}))`
            const [outra] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM profissionais WHERE id <> ${quem.id} AND (link_config->>'slug' = ${slug} OR link_agendamento = ${slug}) LIMIT 1`
            if (outra) continue
            await tx.$executeRaw`UPDATE profissionais SET link_config = COALESCE(link_config, '{}'::jsonb) || ${JSON.stringify({ slug })}::jsonb WHERE id = ${quem.id} AND clinica_id = ${clinicaId}`
            return { slug }
        }
        throw new Error('sem link livre parecido com ' + base)
    })
}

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
