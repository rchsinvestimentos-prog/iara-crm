// ============================================
// API: /api/calendario/ics
// ============================================
// Gera arquivo .ics (iCalendar) para um agendamento.
// Funciona com Apple Calendar, Google Calendar, Outlook, etc.
//
// GET /api/calendario/ics?id=<agendamento_id>
// Retorna: arquivo .ics para download/add ao calendário
//
// Abre SEM login (middleware.ts): é a paciente quem toca no link. Só entra no
// arquivo o que ela já sabe; nada de observação interna, telefone ou valor.

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generateICS, NAO_VALE_MAIS } from '@/lib/calendario-ics'

export async function GET(req: NextRequest) {
    const id = req.nextUrl.searchParams.get('id')

    if (!id) {
        return NextResponse.json({ error: 'ID do agendamento obrigatório' }, { status: 400 })
    }

    try {
        const agendamento = await prisma.agendamento.findUnique({
            where: { id },
            include: {
                clinica: {
                    select: {
                        nomeClinica: true,
                        endereco: true,
                        timezone: true,
                    },
                },
                profissional: {
                    select: {
                        nome: true,
                    },
                },
            },
        })

        if (!agendamento) {
            return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })
        }

        // Link antigo no WhatsApp: gravaria no celular um horário que mudou.
        if (NAO_VALE_MAIS.includes(agendamento.status)) {
            return new NextResponse(
                '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font:18px/1.5 sans-serif;padding:32px;max-width:32rem;margin:auto"><p>Este horário foi cancelado ou remarcado.</p><p>Este horario fue cancelado o cambiado.</p><p>This appointment was cancelled or rescheduled.</p></body></html>',
                { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
            )
        }

        const ics = generateICS(agendamento)

        return new NextResponse(ics, {
            headers: {
                'Content-Type': 'text/calendar; charset=utf-8',
                'Content-Disposition': `attachment; filename="agendamento-${id.slice(0, 8)}.ics"`,
            },
        })
    } catch (err) {
        console.error('[ICS] Erro ao gerar:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
