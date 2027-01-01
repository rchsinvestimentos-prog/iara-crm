import { NextRequest, NextResponse } from 'next/server'
import { paisProvavel } from '@/lib/fuso-do-pais'
import { prisma } from '@/lib/prisma'
import { configDoAplicativo, corDoAplicativo, fazEsteProcedimento, guardarConfigAplicativo, lerConfigAplicativo, lerFuncionalidades, valorDoSinal } from '@/lib/aplicativo'
import { MAX_LEGENDA, normalizarTrabalhos } from '@/lib/aplicativo-trabalhos'
import { comoLink, donaDaClinica, euMesmaAtendo, linkDe, nomeDeQuemAtende } from '@/lib/aplicativo-painel'
import { traducoesDe } from '@/lib/lingua'
import { juntarTraducoes } from '@/lib/traducoes'
import { ficaVazio } from '@/lib/acompanhamento'
import { comoAtende, diaNoFuso, faltaNoHorario, fusoValido } from '@/lib/agenda/calculo'

// Controle do aplicativo da paciente. Única rota que grava os campos
// noAplicativo, experiencia, atendimento, cuidadosAntes e trabalhos.

export async function GET() {
    try {
        const quem = await donaDaClinica()
        if ('erro' in quem) return quem.erro
        const { clinicaId } = quem
        const c = await prisma.clinica.findUnique({
            where: { id: clinicaId },
            select: { nome: true, nomeClinica: true, idioma: true, moeda: true, endereco: true, pais: true, linkMaps: true, whatsappClinica: true, configuracoes: true, funcionalidades: true, nivel: true, timezone: true, antecedenciaMinima: true, cobrarParaAgendar: true, valorSinalPadrao: true, evolutionInstance: true, horarioSemana: true, atendeSabado: true, horarioSabado: true, atendeDomingo: true, horarioDomingo: true },
        })
        if (!c) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        const hoje = new Date(`${diaNoFuso(Date.now(), fusoValido(c.timezone))}T00:00:00Z`)
        const daquiAFrente = { clinicaId, origem: 'link_publico', data: { gte: hoje } }
        const [profs, procs, pedidos, marcados, doAcompanhamento] = await Promise.all([
            prisma.profissional.findMany({ where: { clinicaId, ativo: true }, orderBy: [{ isDono: 'desc' }, { ordem: 'asc' }, { createdAt: 'asc' }] }),
            prisma.procedimento.findMany({ where: { clinicaId, OR: [{ ativo: true }, { ativo: null }] }, orderBy: { createdAt: 'asc' } }),
            prisma.agendamento.findMany({
                where: { ...daquiAFrente, status: 'pendente' }, orderBy: [{ data: 'asc' }, { horario: 'asc' }], take: 30,
                select: { id: true, nomePaciente: true, procedimento: true, data: true, horario: true, profissional: { select: { nome: true } } },
            }),
            prisma.agendamento.count({ where: { ...daquiAFrente, status: 'confirmado' } }),
            prisma.followUpConfig.findFirst({ where: { clinicaId, tipo: 'lembrete_dia' }, select: { tipo: true, ativo: true, diasDelay: true, horasDelay: true, mensagem: true } }),
        ])
        const f = lerFuncionalidades(c.funcionalidades)
        const { mensagem: textoDele = '', ...lembreteDele } = doAcompanhamento ?? {}
        return NextResponse.json({
            quemAtende: nomeDeQuemAtende(c), config: configDoAplicativo(c.configuracoes), idiomaClinica: c.idioma, pais: paisProvavel(c), moeda: c.moeda, temEndereco: !!c.endereco, whatsappClinica: c.whatsappClinica || '',
            whatsappLigado: !!c.evolutionInstance, antecedencia: c.antecedenciaMinima || '',
            lembretes: { vespera: f?.lembrete_24h !== false, duasHoras: f?.lembrete_2h !== false },
            lembreteDoAcompanhamento: (c.nivel || 1) >= 2 && doAcompanhamento ? { ...lembreteDele, ativo: doAcompanhamento.ativo && !ficaVazio(textoDele, c) } : null, // o outro lembrete que a cliente recebe (lib/acompanhamento.ts, lembretesQueSaem)
            marcados, pedidos: pedidos.map(a => ({ id: a.id, nome: a.nomePaciente, procedimento: a.procedimento, data: a.data.toISOString().slice(0, 10), horario: a.horario, profissional: a.profissional?.nome || '' })),
            // Sem um horário que a agenda leia, a paciente vê os dias como indisponíveis. O da clínica se corrige na tela
            // Agenda; o que a profissional escreveu para si, só ela corrige, em Meu Perfil.
            faltaHorario: faltaNoHorario(comoAtende({}, c)),
            profissionais: profs.map(p => ({
                faltaHorario: faltaNoHorario(comoAtende(p, c)),
                id: p.id, nome: [p.tratamento, p.nome].filter(Boolean).join(' '), foto: p.fotoUrl || '', especialidade: p.especialidade || '', experiencia: p.experiencia || '', bio: p.bio || '', atendimento: p.atendimento || '',
                noAplicativo: p.noAplicativo, link: linkDe(p), linkSugerido: comoLink(p.isDono ? c.nomeClinica || p.nome : p.nome), cor: corDoAplicativo(p.linkConfig),
            })),
            procedimentos: procs.map(p => ({
                id: p.id, nome: p.nome, sinal: valorDoSinal(p, c), duracao: p.duracao, noAplicativo: p.noAplicativo, descricao: p.descricao || '', cuidadosAntes: p.cuidadosAntes || '', posProcedimento: p.posProcedimento || '',
                traducoes: traducoesDe(c.configuracoes, `procedimento:${p.id}`),
                trabalhos: normalizarTrabalhos(p.trabalhos), profissionais: profs.filter(e => fazEsteProcedimento(p, e.id)).map(e => e.id),
            })),
        })
    } catch (err) {
        console.error('[Aplicativo GET]', err)
        return NextResponse.json({ error: 'Não consegui abrir o aplicativo agora' }, { status: 500 })
    }
}

const texto = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) || null : undefined
const ligado = (v: unknown) => typeof v === 'boolean' ? v : undefined

/** Uma parte por vez: { config } | { lembretes } | { profissional } | { procedimento } | { link } | { euAtendo } */
export async function PUT(request: NextRequest) {
    try {
        const quem = await donaDaClinica()
        if ('erro' in quem) return quem.erro
        const { clinicaId } = quem
        const b = await request.json().catch(() => null)
        if (!b || typeof b !== 'object') return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })

        if (b.config) {
            const config = lerConfigAplicativo(b.config)
            await guardarConfigAplicativo(clinicaId, config)
            return NextResponse.json({ ok: true, config })
        }

        if (b.lembretes) {
            const c = await prisma.clinica.findUnique({ where: { id: clinicaId }, select: { funcionalidades: true } })
            const f = lerFuncionalidades(c?.funcionalidades ?? null)
            if (!f) return NextResponse.json({ error: 'Não consegui ler as funções da clínica. Fale com o suporte.' }, { status: 409 })
            if (typeof b.lembretes.vespera === 'boolean') f.lembrete_24h = b.lembretes.vespera
            if (typeof b.lembretes.duasHoras === 'boolean') f.lembrete_2h = b.lembretes.duasHoras
            await prisma.clinica.update({ where: { id: clinicaId }, data: { funcionalidades: JSON.stringify(f) } })
            return NextResponse.json({ ok: true })
        }

        if (b.profissional) {
            const p = b.profissional
            const r = await prisma.profissional.updateMany({
                where: { id: String(p.id), clinicaId },
                data: { noAplicativo: ligado(p.noAplicativo), especialidade: texto(p.especialidade, 200), experiencia: texto(p.experiencia, 120), bio: texto(p.bio, 2000), atendimento: texto(p.atendimento, 2000) },
            })
            return r.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })
        }

        if (b.procedimento) {
            const p = b.procedimento, id = Number(p.id)
            if (!Number.isInteger(id)) return NextResponse.json({ error: 'Procedimento não encontrado' }, { status: 404 })
            // Conta antes: updateMany sem nenhum campo para mudar (só tradução ou só legenda) devolve 0.
            if (!await prisma.procedimento.count({ where: { id, clinicaId } })) return NextResponse.json({ error: 'Procedimento não encontrado' }, { status: 404 })
            await prisma.procedimento.updateMany({
                where: { id, clinicaId },
                data: { noAplicativo: ligado(p.noAplicativo), descricao: texto(p.descricao, 3000), cuidadosAntes: texto(p.cuidadosAntes, 3000), posProcedimento: texto(p.posProcedimento, 5000) },
            })
            if (p.traducoes) await juntarTraducoes(clinicaId, `procedimento:${id}`, p.traducoes, ['nome', 'descricao', 'cuidadosAntes', 'posProcedimento'])
            // Legenda e quem fez. Arquivo só entra e sai por /api/aplicativo/arquivos.
            if (Array.isArray(p.trabalhos)) {
                const daqui = new Set((await prisma.profissional.findMany({ where: { clinicaId }, select: { id: true } })).map(x => x.id))
                await prisma.$transaction(async tx => {
                    const [linha] = await tx.$queryRaw<{ trabalhos: unknown }[]>`SELECT trabalhos FROM procedimentos WHERE id = ${id} AND user_id = ${clinicaId} FOR UPDATE`
                    const novos = normalizarTrabalhos(linha?.trabalhos).map(t => {
                        const n = p.trabalhos.find((x: { id?: string }) => x?.id === t.id)
                        return n ? { ...t, legenda: String(n.legenda ?? t.legenda).trim().slice(0, MAX_LEGENDA), profissionalId: daqui.has(n.profissionalId) ? n.profissionalId : null } : t
                    })
                    await tx.$executeRaw`UPDATE procedimentos SET trabalhos = ${JSON.stringify(novos)}::jsonb WHERE id = ${id} AND user_id = ${clinicaId}`
                })
            }
            return NextResponse.json({ ok: true })
        }

        if (b.euAtendo) {
            const r = await euMesmaAtendo(clinicaId, typeof b.euAtendo.nome === 'string' ? b.euAtendo.nome : '')
            return 'erro' in r ? NextResponse.json({ error: r.erro }, { status: 400 }) : NextResponse.json({ ok: true, slug: r.slug })
        }

        if (b.link) {
            const slug = comoLink(String(b.link.slug || '')), id = String(b.link.profissionalId || ''), cor = b.link.cor
            if (slug.length < 3) return NextResponse.json({ error: 'O link precisa de pelo menos 3 letras' }, { status: 400 })
            if (cor && !/^#[0-9a-f]{6}$/i.test(cor)) return NextResponse.json({ error: 'Cor inválida' }, { status: 400 })
            const gravou = await prisma.$transaction(async tx => {
                // Duas clínicas escolhendo o mesmo link ao mesmo tempo: uma espera a outra.
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'link:' + slug}))`
                const outra = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM profissionais WHERE id <> ${id} AND (link_config->>'slug' = ${slug} OR link_agendamento = ${slug}) LIMIT 1`
                if (outra[0]) return 'ocupado'
                return tx.$executeRaw`
                    UPDATE profissionais SET link_config = COALESCE(link_config, '{}'::jsonb) || ${JSON.stringify({ slug, ...(cor ? { cor1: cor } : {}) })}::jsonb
                    WHERE id = ${id} AND clinica_id = ${clinicaId}`
            })
            if (gravou === 'ocupado') return NextResponse.json({ error: 'Este link já é de outra pessoa. Escolha outro.' }, { status: 409 })
            return gravou ? NextResponse.json({ ok: true, slug }) : NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })
        }
        return NextResponse.json({ error: 'Nada para guardar' }, { status: 400 })
    } catch (err) {
        console.error('[Aplicativo PUT]', err)
        return NextResponse.json({ error: 'Não consegui guardar agora. Tente de novo.' }, { status: 500 })
    }
}
