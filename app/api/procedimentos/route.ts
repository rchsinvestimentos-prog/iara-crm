import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { traducoesDe } from '@/lib/lingua'
import { juntarTraducoes } from '@/lib/traducoes'
import { juntarConfiguracoes } from '@/lib/juntar-configuracoes'

/** Nos primeiros passos só fica riscado o que a própria clínica salvou. O procedimento já está gravado: falhar aqui não pode dizer que ele não foi. */
const marcarPasso = (clinicaId: number) => juntarConfiguracoes(clinicaId, { dadosPelaClinica: true }).catch(err => console.error(`[Procedimentos] clínica ${clinicaId}: primeiro passo não marcado:`, err))

/** Textos do procedimento que a paciente lê e a clínica pode escrever nas outras línguas. */
const TRADUZIVEIS = ['nome', 'descricao', 'cuidadosAntes', 'posProcedimento']

// Validation schemas — types match actual DB columns
const CreateProcSchema = z.object({
    nome: z.string().min(1).max(100),
    // Preço opcional: clínica que não divulga valor por mensagem cadastra o
    // procedimento sem ele, e a IARA chama para avaliação em vez de citar
    // número. Antes a API exigia, então não dava nem para cadastrar assim.
    valor: z.number().min(0).max(999999).optional().nullable(),
    desconto: z.number().min(0).max(999999).optional().default(0),
    parcelas: z.number().int().min(0).max(999).optional().nullable(),
    duracao: z.number().int().min(0).max(1440).optional().default(0),
    descricao: z.string().max(5000).optional().nullable(),
    posProcedimento: z.string().max(5000).optional().nullable(),
    profissionalId: z.string().optional().nullable(),
    profissionalIds: z.array(z.string()).optional().default([]),
    // Sinal antes de agendar, por procedimento. Sobrepõe a cobrança geral
    // das configurações avançadas.
    exigeSinal: z.boolean().optional().default(false),
    valorSinal: z.number().min(0).max(999999).optional().nullable(),
    // Preço que não é fixo: "a partir de" (só valorMin) ou faixa (valorMin e
    // valorMax). Sem os dois, vale o valor fixo (ou nenhum = só na avaliação).
    valorMin: z.number().min(0).max(999999).optional().nullable(),
    valorMax: z.number().min(0).max(999999).optional().nullable(),
    traducoes: z.record(z.string(), z.record(z.string(), z.string().max(5000))).optional(),
})

const UpdateProcSchema = CreateProcSchema.extend({
    id: z.number().int(),
})

// GET /api/procedimentos
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)
        
        // Buscar procedimentos com nomes dos profissionais
        const procedimentos = await prisma.$queryRawUnsafe<any[]>(`
            SELECT 
                p.id, p.nome, p.preco_normal as "valor", p.preco_minimo as "desconto",
                p.parcelamento_padrao as "parcelas", p.duracao_minutos as "duracao",
                p.descricao, p.pos_procedimento as "posProcedimento",
                p.profissional_id as "profissionalId",
                p.exige_sinal as "exigeSinal", p.valor_sinal as "valorSinal",
                p.valor_min as "valorMin", p.valor_max as "valorMax",
                COALESCE(p.profissional_ids, '[]'::jsonb) as "profissionalIds",
                p.created_at as "createdAt"
            FROM procedimentos p
            WHERE p.user_id = $1 AND p.ativo = true
            ORDER BY p.created_at DESC
        `, cid)

        // Buscar todos os profissionais da clínica para mapear nomes
        const profissionais = await prisma.$queryRawUnsafe<any[]>(
            `SELECT id, nome, tratamento FROM profissionais WHERE clinica_id = $1 AND ativo = true ORDER BY ordem ASC`,
            cid
        )
        const profMap = new Map(profissionais.map((pr: any) => [pr.id, pr]))

        const clinica = await prisma.clinica.findUnique({ where: { id: cid }, select: { configuracoes: true } })

        // Enriquecer procedimentos com nomes dos profissionais
        const result = procedimentos.map((p: any) => {
            const ids: string[] = Array.isArray(p.profissionalIds) ? p.profissionalIds : []
            const profissionaisInfo = ids
                .map((id: string) => profMap.get(id))
                .filter(Boolean)
                .map((pr: any) => ({ id: pr.id, nome: pr.nome, tratamento: pr.tratamento }))

            return {
                ...p,
                valor: Number(p.valor),
                desconto: Number(p.desconto),
                exigeSinal: !!p.exigeSinal,
                valorSinal: p.valorSinal != null ? Number(p.valorSinal) : null,
                valorMin: p.valorMin != null ? Number(p.valorMin) : null,
                valorMax: p.valorMax != null ? Number(p.valorMax) : null,
                profissionalIds: ids,
                profissionaisInfo,
                traducoes: traducoesDe(clinica?.configuracoes, `procedimento:${p.id}`),
            }
        })

        return NextResponse.json(result)
    } catch (err) {
        console.error('[GET /api/procedimentos] Erro:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// POST /api/procedimentos
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const body = await request.json()
        const validated = CreateProcSchema.parse(body)

        // Junto com as traduções: se elas falharem, o procedimento não fica criado (e repetido ao salvar de novo).
        const result = await prisma.$transaction(async tx => {
            const linhas = await tx.$queryRawUnsafe<any[]>(`
                INSERT INTO procedimentos (
                    user_id, nome, preco_normal, preco_minimo, parcelamento_padrao, 
                    duracao_minutos, descricao, pos_procedimento, 
                    profissional_id, profissional_ids,
                    exige_sinal, valor_sinal, valor_min, valor_max,
                    ativo, created_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, true, NOW())
                RETURNING id, nome, preco_normal as "valor", preco_minimo as "desconto", 
                    parcelamento_padrao as "parcelas", duracao_minutos as "duracao", 
                    descricao, pos_procedimento as "posProcedimento", 
                    profissional_id as "profissionalId",
                    profissional_ids as "profissionalIds",
                    exige_sinal as "exigeSinal", valor_sinal as "valorSinal"
            `,
                Number(clinicaId),
                validated.nome,
                validated.valor,
                validated.desconto ?? 0,
                validated.parcelas ?? null,
                validated.duracao ?? 0,
                validated.descricao ?? null,
                validated.posProcedimento ?? null,
                validated.profissionalId ?? null,
                JSON.stringify(validated.profissionalIds || []),
                validated.exigeSinal ?? false,
                validated.valorSinal ?? null,
                validated.valorMin ?? null,
                validated.valorMax ?? null,
            )
            if (validated.traducoes) await juntarTraducoes(Number(clinicaId), `procedimento:${linhas[0].id}`, validated.traducoes, TRADUZIVEIS, tx)
            return linhas
        })

        await marcarPasso(Number(clinicaId))
        return NextResponse.json({
            ...result[0],
            valor: Number(result[0].valor),
            desconto: Number(result[0].desconto),
        })
    } catch (err) {
        if (err instanceof z.ZodError) {
            return NextResponse.json({ error: 'Dados inválidos', details: err.issues }, { status: 400 })
        }
        console.error('[POST /api/procedimentos] Erro:', err)
        return NextResponse.json({ error: 'Erro ao criar', details: String(err) }, { status: 500 })
    }
}

// PUT /api/procedimentos
export async function PUT(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const body = await request.json()
        const validated = UpdateProcSchema.parse(body)

        // As duas telas que editam procedimento mandam campos diferentes: a de
        // Configurar IARA não manda cuidados pós nem o profissional dono; a da
        // equipe não manda o sinal. O zod completa o que falta com vazio/false,
        // e o UPDATE apagava esses campos a cada salvamento. Campo que não veio
        // no corpo fica como está no banco.
        const veio = (campo: string) =>
            !!body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, campo)

        // Verificar que o procedimento pertence à clínica
        const existing = await prisma.procedimento.findFirst({
            where: { id: validated.id, clinicaId: Number(clinicaId) },
        })

        if (!existing) {
            return NextResponse.json({ error: 'Procedimento não encontrado' }, { status: 404 })
        }

        // Update com SQL raw para suportar profissional_ids
        await prisma.$executeRawUnsafe(`
            UPDATE procedimentos SET
                nome = $2,
                preco_normal = $3,
                preco_minimo = $4,
                parcelamento_padrao = $5,
                duracao_minutos = $6,
                descricao = $7,
                pos_procedimento = CASE WHEN $13 THEN $8 ELSE pos_procedimento END,
                profissional_id = CASE WHEN $14 THEN $9 ELSE profissional_id END,
                profissional_ids = CASE WHEN $15 THEN $10::jsonb ELSE profissional_ids END,
                exige_sinal = CASE WHEN $16 THEN $11 ELSE exige_sinal END,
                valor_sinal = CASE WHEN $17 THEN $12 ELSE valor_sinal END,
                valor_min = CASE WHEN $18 THEN $19 ELSE valor_min END,
                valor_max = CASE WHEN $20 THEN $21 ELSE valor_max END
            WHERE id = $1
        `,
            validated.id,
            validated.nome,
            validated.valor,
            validated.desconto ?? 0,
            validated.parcelas ?? null,
            validated.duracao ?? 0,
            validated.descricao ?? null,
            validated.posProcedimento ?? null,
            validated.profissionalId ?? null,
            JSON.stringify(validated.profissionalIds || []),
            validated.exigeSinal ?? false,
            validated.valorSinal ?? null,
            veio('posProcedimento'),
            veio('profissionalId'),
            veio('profissionalIds'),
            veio('exigeSinal'),
            veio('valorSinal'),
            veio('valorMin'),
            validated.valorMin ?? null,
            veio('valorMax'),
            validated.valorMax ?? null,
        )

        if (validated.traducoes) await juntarTraducoes(Number(clinicaId), `procedimento:${validated.id}`, validated.traducoes, TRADUZIVEIS)

        await marcarPasso(Number(clinicaId))
        return NextResponse.json({ ok: true, id: validated.id })
    } catch (err) {
        if (err instanceof z.ZodError) {
            return NextResponse.json({ error: 'Dados inválidos', details: err.issues }, { status: 400 })
        }
        console.error('[PUT /api/procedimentos] Erro:', err)
        return NextResponse.json({ error: 'Erro ao atualizar', details: String(err) }, { status: 500 })
    }
}

// DELETE /api/procedimentos
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const idStr = searchParams.get('id')
        if (!idStr) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })

        const id = Number(idStr)
        if (isNaN(id)) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

        // Verificar ownership antes de deletar
        const existing = await prisma.procedimento.findFirst({
            where: { id, clinicaId: Number(clinicaId) },
        })

        if (!existing) {
            return NextResponse.json({ error: 'Procedimento não encontrado' }, { status: 404 })
        }

        await prisma.procedimento.update({
            where: { id },
            data: { ativo: false },
        })

        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('[DELETE /api/procedimentos] Erro:', err)
        return NextResponse.json({ error: 'Erro ao deletar', details: String(err) }, { status: 500 })
    }
}
