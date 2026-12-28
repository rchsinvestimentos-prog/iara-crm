import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { depoisDaPaciente } from '@/lib/agenda/depois'
import { linguaEscolhida } from '@/lib/lingua'
import { consultaDaPaciente, depoisDaResposta, erro, ipDo, MUITAS, passou, STATUS_VIVO } from '@/lib/agenda/publico'

// PUT /api/agendamento-publico/cancelar — a paciente desmarca sozinha
export async function PUT(req: Request) {
    try {
        const body = await req.json().catch(() => null)
        if (!passou('mexer', ipDo(req), 15, 600_000)) return MUITAS()
        const c = await consultaDaPaciente(body?.agendamentoId, body?.telefone)
        if ('resposta' in c) return c.resposta
        const motivo = typeof body.motivo === 'string' ? body.motivo.trim().slice(0, 300) : ''

        const { count } = await prisma.agendamento.updateMany({
            where: { id: c.ag.id, status: { in: STATUS_VIVO } }, // dois toques: só o primeiro avisa
            data: {
                status: 'cancelado', updatedAt: new Date(),
                observacao: [c.ag.observacao, `Desmarcado pela paciente${motivo ? `: ${motivo}` : ''}`].filter(Boolean).join('\n'),
            },
        })
        const ag = await prisma.agendamento.findUniqueOrThrow({ where: { id: c.ag.id } })
        // A clínica ou a IARA mexeu nesta consulta enquanto a tela estava aberta: não dá para dizer "desmarcado".
        if (!count && ag.status !== 'cancelado') return erro('Este horário mudou. Atualize a página e confira.', 409)
        if (count) depoisDaResposta('Cancelar', () => depoisDaPaciente('cancelado', ag, { motivo, lingua: linguaEscolhida(body.idioma) }))
        return NextResponse.json({ success: true })
    } catch (err) {
        console.error('[Cancelar] erro:', err)
        return erro('Não consegui desmarcar agora. Tente de novo em instantes.', 500)
    }
}
