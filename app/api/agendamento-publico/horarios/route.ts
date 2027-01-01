import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diaDo } from '@/lib/agenda/depois'
import { acharProcedimento, duracaoParaMudar, fazEsteProcedimento } from '@/lib/aplicativo'
import { dataExiste, diaDeTrabalho, somarDias } from '@/lib/agenda/calculo'
import { carregarAgenda, livresNoPeriodo } from '@/lib/agenda/horarios'
import { erro, ipDo, MUITAS, passou, profissionalAberta, STATUS_VIVO } from '@/lib/agenda/publico'

// GET /api/agendamento-publico/horarios?profissionalId&data&procedimentoId[&dias][&ignorar]
// `slots` é o dia pedido; `dias` traz o período todo quando a tela pede vários.
export async function GET(req: Request) {
    try {
        const q = new URL(req.url).searchParams
        const profissionalId = q.get('profissionalId'), data = q.get('data')
        if (!profissionalId || !data || !dataExiste(data)) return erro('Faltam parâmetros obrigatórios', 400)
        if (!passou('horarios', ipDo(req), 120, 60_000)) return MUITAS()

        const prof = await profissionalAberta(profissionalId)
        const agenda = prof && await carregarAgenda(profissionalId)
        if (!prof || !agenda) return erro('Profissional não encontrada', 404)
        if (!prof.cfg.mostrar.marcar) return NextResponse.json({ slots: [], dias: [] })

        const procId = Number(q.get('procedimentoId')) || null
        const proc = procId ? await acharProcedimento(prof.clinicaId, { id: procId }) : null
        if (procId && (!proc || !fazEsteProcedimento(proc, prof.id))) return erro('Procedimento não encontrado', 404)
        const duracao = proc?.duracao || Math.min(600, Math.max(5, Number(q.get('duracao')) || 30))

        const de = data < prof.hoje ? prof.hoje : data
        let quantos = Math.min(31, Math.max(1, Number(q.get('dias')) || 1))
        while (quantos > 0 && somarDias(de, quantos - 1) > prof.ultimoDia) quantos--
        if (!quantos) return NextResponse.json({ slots: [], dias: [] })

        // Mudando de horário: o dela não conta como ocupado, mas também não é oferecido de novo.
        const id = q.get('ignorar')
        const dela = id ? await prisma.agendamento.findFirst({ where: { id, profissionalId, status: { in: STATUS_VIVO } }, select: { data: true, horario: true, procedimento: true, duracao: true } }) : null
        const leva = dela ? await duracaoParaMudar(prof.clinicaId, dela) : duracao // a mesma conta de quem aceita (alterar)
        const { dias } = await livresNoPeriodo(agenda, de, quantos, leva, dela ? { ignorarIds: [id!] } : {})
        for (const d of dias) if (dela && d.data === diaDo(dela)) d.horarios = d.horarios.filter(h => h !== dela.horario)
        return NextResponse.json({ slots: dias.find(d => d.data === data)?.horarios || [], dias: dias.map(d => ({ ...d, ...(diaDeTrabalho(agenda.regras, d.data).aberto ? {} : { fechado: true }) })), duracao: leva })
    } catch (err) {
        console.error('[Horários públicos] erro:', err)
        return erro('Não consegui buscar os horários agora', 500)
    }
}
