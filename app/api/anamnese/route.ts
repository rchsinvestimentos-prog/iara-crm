import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ddiDaClinica } from '@/lib/paises-endereco'
import { z } from 'zod'
import { criarLinkDePrevia } from '@/lib/anamnese-prova'
import { traducoesDe } from '@/lib/lingua'
import { juntarTraducoes } from '@/lib/traducoes'

const AnamneseSchema = z.object({
    id: z.string().optional(),
    titulo: z.string().min(1).max(100),
    perguntas: z.array(z.object({
        id: z.string(),
        tipo: z.enum(['texto', 'sim_nao', 'multipla_escolha', 'foto']),
        label: z.string().min(1),
        opcoes: z.array(z.string()).optional(),
        obrigatorio: z.boolean().optional().default(false),
        // A pergunta nas outras línguas: { es: { label, opcoes } }. As opções seguem a ordem das originais.
        traducoes: z.partialRecord(z.enum(['pt', 'es', 'en']), z.object({
            label: z.string().max(2000).optional(), opcoes: z.array(z.string().trim().max(500)).optional(),
            de: z.string().max(20).optional(), opcoesDe: z.array(z.string().max(20)).optional(),
        })).optional(),
    })),
    // Número = procedimento do cadastro. Texto = nome usado na agenda, que ainda não está no cadastro.
    procedimentoIds: z.array(z.union([z.number(), z.string().trim().min(1).max(255)])).optional().default([]),
    mensagemEnvio: z.string().max(5000).optional().nullable(),
    horasAntecedencia: z.number().int().min(1).max(720).optional().default(24),
    ativo: z.boolean().optional().default(true),
    traducoes: z.record(z.string(), z.record(z.string(), z.string().max(5000))).optional(),
})

type Envio = { modeloId: string; contatoId: number; quando: string | Date; modo: 'iara' | 'copiado' | 'aberto' }

/** O que a clínica fez à mão (copiou o link, abriu o WhatsApp): PATCH /api/anamnese/enviar guarda. */
const feitasAMao = (configuracoes: unknown): Envio[] => {
    const lista = (configuracoes as { fichasEnviadas?: unknown } | null)?.fichasEnviadas
    const desde = new Date(Date.now() - 60 * 864e5).toISOString()
    return Array.isArray(lista) ? lista.filter(e => e && typeof e === 'object' && typeof e.quando === 'string' && e.quando > desde && Number.isInteger(e.contatoId)) : []
}

/**
 * As fichas que a IARA mandou nos últimos 60 dias, sozinha ou pela tela. Não há tabela de envios: sai das conversas, onde
 * cada mensagem dela fica guardada. O link diz de qual ficha e de qual paciente é.
 */
async function fichasEnviadas(cid: number): Promise<Envio[] | null> {
    try {
        const linhas = await prisma.$queryRaw<{ content: string; created_at: Date }[]>`
            SELECT content, created_at FROM historico_conversas
            WHERE user_id = ${cid} AND role = 'assistant' AND created_at > NOW() - INTERVAL '60 days' AND content LIKE '%/anamnese/%?c=%'
            ORDER BY created_at DESC LIMIT 40`
        return linhas.flatMap(l => {
            const m = l.content.match(/\/anamnese\/([\w-]+)\?c=(\d+)\./)
            return m ? [{ modeloId: m[1], contatoId: Number(m[2]), quando: l.created_at, modo: 'iara' as const }] : []
        })
    } catch (err) {
        console.error('[GET /api/anamnese] Não consegui ler as fichas enviadas:', err)
        return null
    }
}

// GET /api/anamnese
// Retorna os modelos de anamnese e as fichas preenchidas da clínica
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)

        // Buscar modelos cadastrados
        const modelos = await prisma.modeloAnamnese.findMany({
            where: { clinicaId: cid },
            orderBy: { createdAt: 'desc' }
        })

        // Buscar fichas preenchidas enriquecidas com dados do contato
        const preenchidas = await prisma.fichaPreenchida.findMany({
            where: { clinicaId: cid },
            orderBy: { dataAssinatura: 'desc' }
        })

        const clinica = await prisma.clinica.findUnique({ where: { id: cid }, select: { configuracoes: true, idioma: true, pais: true, timezone: true, whatsappClinica: true } })
        const pelaIara = await fichasEnviadas(cid)
        const envios = [...feitasAMao(clinica?.configuracoes), ...(pelaIara || [])]

        // Buscar contatos associados para pegar nomes rápidos
        const contatoIds = [...preenchidas, ...envios].map(f => f.contatoId).filter(Boolean) as number[]
        const contatos = await prisma.contato.findMany({
            where: { id: { in: contatoIds }, clinicaId: cid },
            select: { id: true, nome: true, telefone: true }
        })
        const contatoMap = new Map(contatos.map(c => [c.id, c]))

        const fichasFormatadas = preenchidas.map(f => ({
            ...f,
            contato: contatoMap.get(f.contatoId) || { nome: 'Paciente', telefone: '' }
        }))

        // O que a clínica escreve à mão na agenda não entra no cadastro de procedimentos.
        const naAgenda = await prisma.agendamento.groupBy({
            by: ['procedimento'], where: { clinicaId: cid, origem: { not: 'simulador' } }, orderBy: { _count: { procedimento: 'desc' } }, take: 60,
        })

        return NextResponse.json({
            naAgenda: naAgenda.map(a => a.procedimento?.trim()).filter(Boolean),
            // A tela diz que não deu para ler, em vez de mostrar que ninguém recebeu.
            semConversas: pelaIara === null,
            // Cliente apagada sai da lista: ficava uma linha sem nome e sem número.
            enviadas: envios.filter(e => contatoMap.has(e.contatoId)).map(e => ({
                quando: e.quando, modo: e.modo, titulo: modelos.find(m => m.id === e.modeloId)?.titulo || '',
                nome: contatoMap.get(e.contatoId)?.nome || '', telefone: contatoMap.get(e.contatoId)?.telefone || '',
            })),
            idiomaClinica: clinica?.idioma || null, ddiClinica: clinica && `+${ddiDaClinica(clinica)}`,
            modelos: modelos.map(m => ({ ...m, previa: criarLinkDePrevia(m.id), traducoes: traducoesDe(clinica?.configuracoes, `anamnese:${m.id}`) })),
            fichas: fichasFormatadas,
        })
    } catch (err) {
        console.error('[GET /api/anamnese] Erro:', err)
        return NextResponse.json({ error: 'Erro interno ao carregar anamneses' }, { status: 500 })
    }
}

// POST /api/anamnese
// Cria ou atualiza um modelo de anamnese
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)
        const body = await request.json()
        const validated = AnamneseSchema.parse(body)

        if (validated.id) {
            // Atualizar existente
            // Verificar ownership
            const existing = await prisma.modeloAnamnese.findFirst({
                where: { id: validated.id, clinicaId: cid }
            })
            if (!existing) {
                return NextResponse.json({ error: 'Modelo não encontrado' }, { status: 404 })
            }

            const updated = await prisma.modeloAnamnese.update({
                where: { id: validated.id },
                data: {
                    titulo: validated.titulo,
                    perguntas: validated.perguntas as any,
                    procedimentoIds: validated.procedimentoIds as any,
                    mensagemEnvio: validated.mensagemEnvio,
                    horasAntecedencia: validated.horasAntecedencia,
                    ativo: validated.ativo,
                }
            })

            if (validated.traducoes) await juntarTraducoes(cid, `anamnese:${updated.id}`, validated.traducoes, ['titulo', 'mensagemEnvio'])

            return NextResponse.json({ ok: true, modelo: updated })
        } else {
            // Criar novo
            // Junto com as traduções: se elas falharem, a ficha não fica criada pela metade (e repetida ao salvar de novo).
            const created = await prisma.$transaction(async tx => {
                const nova = await tx.modeloAnamnese.create({
                    data: {
                        clinicaId: cid,
                        titulo: validated.titulo,
                        perguntas: validated.perguntas as any,
                        procedimentoIds: validated.procedimentoIds as any,
                        mensagemEnvio: validated.mensagemEnvio,
                        horasAntecedencia: validated.horasAntecedencia,
                        ativo: validated.ativo,
                    }
                })
                if (validated.traducoes) await juntarTraducoes(cid, `anamnese:${nova.id}`, validated.traducoes, ['titulo', 'mensagemEnvio'], tx)
                return nova
            })

            return NextResponse.json({ ok: true, modelo: created })
        }
    } catch (err: any) {
        if (err instanceof z.ZodError) {
            return NextResponse.json({ error: 'Dados inválidos', details: JSON.stringify(err.issues) }, { status: 400 })
        }
        console.error('[POST /api/anamnese] Erro:', err)
        return NextResponse.json({ error: 'Erro ao salvar modelo de anamnese' }, { status: 500 })
    }
}

// DELETE /api/anamnese
// Exclui um modelo de anamnese
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)
        const { searchParams } = new URL(request.url)
        const id = searchParams.get('id')

        if (!id) {
            return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })
        }

        // Verificar ownership
        const existing = await prisma.modeloAnamnese.findFirst({
            where: { id, clinicaId: cid }
        })
        if (!existing) {
            return NextResponse.json({ error: 'Modelo não encontrado' }, { status: 404 })
        }

        await prisma.modeloAnamnese.delete({
            where: { id }
        })

        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('[DELETE /api/anamnese] Erro:', err)
        return NextResponse.json({ error: 'Erro ao excluir modelo de anamnese' }, { status: 500 })
    }
}
