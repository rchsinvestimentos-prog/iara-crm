import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { clinicaDaSessao } from '@/lib/clinica-da-sessao'
import { prisma } from '@/lib/prisma'
import { horarioQueNaoEntendi } from '@/lib/agenda/calculo'
import { ehBasico, profissionalBasico } from '@/lib/basico'

// Limites por plano (Equipe é feature P3+)
function getMaxProfissionais(plano: string | null | undefined, nivel: number): number {
    const n = Math.min(3, nivel)
    if (n >= 3) return 11 // dona + 10 (Premium)
    return 1 // P1/P2: só a dona
}

// GET: Listar profissionais da clínica
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const basico = ehBasico(session)
        if (!basico && !session?.user?.email) {
            return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        }

        const clinica = await clinicaDaSessao(session)

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        // Usar SQL raw para evitar problema Prisma Client
        const profissionais = await prisma.$queryRawUnsafe<any[]>(`
            SELECT p.*, 
                COALESCE(
                    (SELECT json_agg(json_build_object(
                        'id', proc.id,
                        'nome', proc.nome,
                        'valor', proc.preco_normal,
                        'desconto', proc.preco_minimo,
                        'parcelas', proc.parcelamento_padrao,
                        'duracao', proc.duracao_minutos,
                        'descricao', proc.descricao,
                        'posProcedimento', proc.pos_procedimento
                    ) ORDER BY proc.nome) FROM procedimentos proc
                    -- A mesma conta de fazEsteProcedimento (lib/aplicativo.ts): sem profissional marcada, qualquer uma faz.
                    -- As telas de cadastro nunca gravam profissional_id: só por ele, a Agenda não achava procedimento nenhum.
                    WHERE proc.user_id = p.clinica_id AND proc.ativo IS NOT FALSE AND CASE
                        WHEN COALESCE(proc.profissional_ids, '[]'::jsonb) IN ('[]'::jsonb, 'null'::jsonb) THEN proc.profissional_id IS NULL OR proc.profissional_id = p.id
                        ELSE jsonb_exists(proc.profissional_ids, p.id::text) END),
                    '[]'::json
                ) as procedimentos
            FROM profissionais p 
            WHERE p.clinica_id = $1 
            ORDER BY p.is_dono DESC, p.ordem ASC, p.created_at ASC
        `, clinica.id)

        const max = getMaxProfissionais(clinica.plano, clinica.nivel)

        // Mapear nomes de colunas snake_case para camelCase
        const mapped = profissionais.map((p: any) => ({
            id: p.id,
            clinicaId: p.clinica_id,
            nome: p.nome,
            tratamento: p.tratamento,
            bio: p.bio,
            especialidade: p.especialidade,
            diferenciais: p.diferenciais,
            email: p.email,
            whatsapp: p.whatsapp,
            cursos: p.cursos,
            redesSociais: p.redes_sociais_prof,
            horarioSemana: p.horario_semana,
            almocoSemana: p.almoco_semana,
            atendeSabado: p.atende_sabado,
            horarioSabado: p.horario_sabado,
            atendeDomingo: p.atende_domingo,
            horarioDomingo: p.horario_domingo,
            intervaloAtendimento: p.intervalo_atendimento,
            ausencias: p.ausencias,
            linkAgendamento: p.link_agendamento,
            fotoUrl: p.foto_url,
            chavePix: p.chave_pix,
            linkPagamento: p.link_pagamento,
            isDono: p.is_dono,
            ativo: p.ativo,
            ordem: p.ordem,
            createdAt: p.created_at,
            // Google Calendar status
            googleCalendarToken: p.google_calendar_token || null,
            googleCalendarId: p.google_calendar_id || null,
            procedimentos: (p.procedimentos || []).map((proc: any) => ({
                ...proc,
                valor: Number(proc.valor) || 0,
                desconto: Number(proc.desconto) || 0,
            })),
        }))

        // Ainda sem ninguém cadastrado, o primeiro horário é marcado escrevendo o nome de quem atende: a lista vem da clínica.
        const procedimentos = mapped.length ? [] : (await prisma.procedimento.findMany({
            where: { clinicaId: clinica.id, OR: [{ ativo: true }, { ativo: null }] }, orderBy: { nome: 'asc' },
            select: { id: true, nome: true, valor: true, duracao: true },
        })).map(p => ({ ...p, valor: Number(p.valor) || 0 }))

        if (basico) return NextResponse.json({ profissionais: mapped.map(profissionalBasico), procedimentos, total: mapped.length })

        return NextResponse.json({
            profissionais: mapped,
            procedimentos,
            total: mapped.length,
            max,
            plano: clinica.plano,
            nivel: clinica.nivel,
        })
    } catch (error: any) {
        console.error('GET /api/clinica/profissionais error:', error)
        return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
    }
}

// POST: Criar profissional (simplificado — sem magic links, sem envio de email/whatsapp)
export async function POST(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session?.user?.email) {
            return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        }

        const clinica = await clinicaDaSessao(session)

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        const max = getMaxProfissionais(clinica.plano, clinica.nivel)

        let count = 0
        try {
            count = await prisma.profissional.count({ where: { clinicaId: clinica.id } })
        } catch (countErr: any) {
            const rawCount = await prisma.$queryRawUnsafe<any[]>(
                `SELECT COUNT(*)::int as total FROM profissionais WHERE clinica_id = $1`, clinica.id
            )
            count = rawCount[0]?.total || 0
        }

        if (count >= max) {
            return NextResponse.json({
                error: `Limite de ${max} profissional(is) atingido. Faça upgrade do plano para adicionar mais.`
            }, { status: 403 })
        }

        const body = await req.json()

        // Criar profissional de forma simples — sem magic links, sem envio de emails/whatsapp
        const result = await prisma.$queryRawUnsafe<any[]>(`
            INSERT INTO profissionais (
                id, clinica_id, nome, tratamento, bio, especialidade, diferenciais,
                whatsapp, cursos, redes_sociais_prof,
                ausencias, foto_url,
                is_dono, ativo, ordem, created_at
            ) VALUES (
                gen_random_uuid()::text, $1, $2, $3, $4, $5, $6,
                $7, $8::jsonb, $9::jsonb,
                '[]'::jsonb, $10,
                $11, true, $12, NOW()
            ) RETURNING *
        `,
            clinica.id,
            body.nome || 'Sem nome',
            body.tratamento || null,
            body.bio || null,
            body.especialidade || null,
            body.diferenciais || null,
            body.whatsapp || null,
            JSON.stringify(body.cursos || []),
            JSON.stringify(body.redesSociais || {}),
            body.fotoUrl || null,
            body.isDono || false,
            body.ordem ?? count,
        )

        return NextResponse.json(result[0] || { ok: true }, { status: 201 })
    } catch (error: any) {
        console.error('POST /api/clinica/profissionais error:', error)
        return NextResponse.json({ error: error.message || 'Erro interno', code: error.code }, { status: 500 })
    }
}

// PUT: Atualizar profissional
export async function PUT(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session?.user?.email) {
            return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        }

        const clinica = await clinicaDaSessao(session)

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        const body = await req.json()
        if (!body.id) {
            return NextResponse.json({ error: 'ID do profissional é obrigatório' }, { status: 400 })
        }

        // Verificar que pertence à clínica via SQL raw
        const existing = await prisma.$queryRawUnsafe<any[]>(
            `SELECT id, is_dono FROM profissionais WHERE id = $1 AND clinica_id = $2 LIMIT 1`,
            body.id, clinica.id
        )

        if (!existing.length) {
            return NextResponse.json({ error: 'Profissional não encontrado' }, { status: 404 })
        }

        const naoEntendi = horarioQueNaoEntendi(body, await prisma.profissional.findUnique({ where: { id: body.id } }))
        if (naoEntendi) return NextResponse.json({ error: naoEntendi }, { status: 400 })

        // Só grava o que veio no corpo. A tela da Equipe não manda horário, almoço, intervalo nem PIX, e o UPDATE
        // punha vazio em todos eles: editar o nome apagava os horários próprios da profissional.
        const veio = (campo: string) => Object.prototype.hasOwnProperty.call(body, campo)
        const opcionais = [
            'tratamento', 'bio', 'especialidade', 'diferenciais', 'whatsapp', 'horarioSemana', 'almocoSemana', 'horarioSabado',
            'horarioDomingo', 'intervaloAtendimento', 'linkAgendamento', 'fotoUrl', 'chavePix', 'linkPagamento',
        ] as const
        await prisma.profissional.update({
            where: { id: body.id },
            data: {
                ...Object.fromEntries(opcionais.filter(veio).map(c => [c, (c === 'linkAgendamento' ? body[c] || null : body[c]) ?? null])),
                ...(body.nome ? { nome: body.nome } : {}),
                ...(typeof body.atendeSabado === 'boolean' ? { atendeSabado: body.atendeSabado } : {}),
                ...(typeof body.atendeDomingo === 'boolean' ? { atendeDomingo: body.atendeDomingo } : {}),
                ...(body.cursos ? { cursos: body.cursos } : {}),
                ...(body.redesSociais ? { redesSociais: body.redesSociais } : {}),
                ...(body.ausencias ? { ausencias: body.ausencias } : {}),
            },
        })

        return NextResponse.json({ ok: true, id: body.id })
    } catch (error: any) {
        console.error('PUT /api/clinica/profissionais error:', error)
        return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
    }
}

// DELETE: Remover profissional (não permite remover a dona)
export async function DELETE(req: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session?.user?.email) {
            return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        }

        const clinica = await clinicaDaSessao(session)

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        const url = new URL(req.url)
        const id = url.searchParams.get('id')
        if (!id) {
            return NextResponse.json({ error: 'ID é obrigatório' }, { status: 400 })
        }

        const rows = await prisma.$queryRawUnsafe<any[]>(
            `SELECT id, is_dono FROM profissionais WHERE id = $1 AND clinica_id = $2 LIMIT 1`,
            id, clinica.id
        )

        if (!rows.length) {
            return NextResponse.json({ error: 'Profissional não encontrado' }, { status: 404 })
        }

        if (rows[0].is_dono) {
            return NextResponse.json({ error: 'Não é possível remover a dona da clínica' }, { status: 403 })
        }

        // Desvincular procedimentos
        await prisma.$executeRawUnsafe(
            `UPDATE procedimentos SET profissional_id = NULL WHERE profissional_id = $1`, id
        )

        await prisma.$executeRawUnsafe(
            `DELETE FROM profissionais WHERE id = $1`, id
        )

        return NextResponse.json({ ok: true })
    } catch (error: any) {
        console.error('DELETE /api/clinica/profissionais error:', error)
        return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
    }
}
