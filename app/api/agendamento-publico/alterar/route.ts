import { NextResponse } from 'next/server'
import { depoisDaPaciente, diaDo, detalhesDoAgendamento } from '@/lib/agenda/depois'
import { duracaoParaMudar } from '@/lib/aplicativo'
import { remarcar } from '@/lib/agenda/reserva'
import { dataExiste } from '@/lib/agenda/calculo'
import { idiomaDaLingua, linguaEscolhida } from '@/lib/lingua'
import { consultaDaPaciente, depoisDaResposta, erro, ipDo, MUITAS, passou, profissionalAberta, recusaHttp } from '@/lib/agenda/publico'

// PUT /api/agendamento-publico/alterar — a paciente muda o próprio horário
export async function PUT(req: Request) {
    try {
        const body = await req.json().catch(() => null)
        if (!passou('mexer', ipDo(req), 15, 600_000)) return MUITAS()
        const data = String(body?.novaData || ''), horario = String(body?.novoHorario || '')
        if (!dataExiste(data) || !horario) return erro('Escolha a nova data e o novo horário', 400)
        const c = await consultaDaPaciente(body?.agendamentoId, body?.telefone)
        if ('resposta' in c) return c.resposta

        const lingua = linguaEscolhida(body?.idioma)
        const idioma = lingua ? idiomaDaLingua(lingua, c.ag.clinica.idioma) : c.ag.clinica.idioma
        const antes = { data: diaDo(c.ag), horario: c.ag.horario }
        if (antes.data === data && antes.horario === horario) return erro('Este já é o seu horário', 400)
        const prof = await profissionalAberta(c.ag.profissionalId)
        if (!prof) return erro('Esta agenda não está aberta. Fale com a clínica.', 404)
        if (data > prof.ultimoDia) return recusaHttp({ ok: false, motivo: 'fora_expediente', sugestoes: [] }, idioma)

        // Se a clínica aprova cada pedido, a troca também passa por ela.
        // Pendente sem sinal a pagar é pedido antigo que ela ainda não respondeu: também não está confirmado.
        const emAnalise = c.cfg.aprovar || (c.ag.status === 'pendente' && !(await detalhesDoAgendamento(c.ag)).sinal)
        const status = emAnalise ? 'pendente' : c.ag.status
        const r = await remarcar('pagina', c.ag.id, { data, horario, duracao: await duracaoParaMudar(c.ag.clinicaId, c.ag) }, { status, updatedAt: new Date() }, c.ag)
        if (!r.ok) return recusaHttp(r, idioma)

        depoisDaResposta('Alterar', () => depoisDaPaciente(emAnalise ? 'mudou_pedido' : 'mudou', r.agendamento, { antes, lingua, naoLeuAgendaDeFora: r.agendaDeForaFalhou }))
        return NextResponse.json({ success: true, agendamento: { id: r.agendamento.id, data, horario: r.agendamento.horario, status: r.agendamento.status } })
    } catch (err) {
        console.error('[Alterar] erro:', err)
        return erro('Não consegui mudar agora. Tente de novo em instantes.', 500)
    }
}
