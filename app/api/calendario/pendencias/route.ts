import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { abertas, desfazerAMesma, dizerQueEAMesma, dizerQueNaoE, juntarPeloHorario, resolver } from '@/lib/agenda/pendencias'
import { anotarDela } from '@/lib/agenda/anotacoes'
import { minutosAteConsulta } from '@/lib/envio-automatico'
import { fusoDoEnvio } from '@/lib/fuso-do-pais'
import { comSinal } from '@/lib/agenda/sinal'
import { prisma } from '@/lib/prisma'

// O que falhou depois de uma marcação e a clínica precisa resolver à mão.
export async function GET() {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        const lista = await abertas(clinicaId)
        // Com o horário ainda de pé, diz também se falta o sinal dele.
        const sinais = new Map((await comSinal(clinicaId, lista.filter(p => p.status && p.agendamentoId).map(p => ({ id: p.agendamentoId!, status: p.status!, pixPago: !!p.pixPago, procedimento: p.procedimento })))).map(s => [s.id, s]))
        return NextResponse.json(lista.map(({ status: _, pixPago: __, ...p }) => { const s = sinais.get(p.agendamentoId ?? ''); return { ...p, faltaSinal: s?.sinal === 'pendente' ? s.sinalValor : null, semLerSinal: s?.semLer } }))
    } catch (err) {
        console.error('[Pendências da agenda GET]', err)
        return NextResponse.json({ error: 'Não consegui conferir as pendências da agenda' }, { status: 500 })
    }
}

export async function POST(request: Request) {
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        const corpo = await request.json().catch(() => null), id = Number(corpo?.id)
        // Na ficha de quem só está na agenda: não há pergunta aberta, e o que diz de quem se fala é o horário.
        if (typeof corpo?.agendamentoId === 'string' && corpo?.mesmaPessoa === true) {
            const junto = await juntarPeloHorario(clinicaId, corpo.agendamentoId)
            if (!junto) return NextResponse.json({ error: 'Este horário não existe mais. Atualize a página.' }, { status: 404 })
            if (junto === 'semFicha') return NextResponse.json({ error: 'Este número não está mais em nenhuma ficha. Confira em Clientes.' }, { status: 409 })
            return NextResponse.json({ ok: true, ...junto })
        }
        // A alergia e a observação de quem divide o WhatsApp com outra cliente: ficam com ela (lib/agenda/anotacoes.ts).
        if (typeof corpo?.agendamentoId === 'string' && typeof corpo?.notasDela === 'string') {
            const notas = corpo.notasDela.trim()
            if (notas.length > 5000) return NextResponse.json({ error: 'A anotação está grande demais: o máximo é 5.000 letras.' }, { status: 400 })
            const r = await anotarDela(clinicaId, corpo.agendamentoId, notas, String(corpo.antes ?? ''))
            if (r === 'ok') return NextResponse.json({ ok: true, notas })
            return r === 'mudou' ? NextResponse.json({ error: 'Esta anotação mudou com a tela aberta. Copie o que escreveu, atualize a página e confira antes de salvar.' }, { status: 409 })
                : NextResponse.json({ error: 'Este horário não existe mais. Atualize a página.' }, { status: 404 })
        }
        if (Number.isInteger(id) && corpo?.desfazer === true) {
            const desfeito = await desfazerAMesma(clinicaId, id)
            return desfeito ? NextResponse.json({ ok: true, ...desfeito }) : NextResponse.json({ error: 'Pendência não encontrada' }, { status: 404 })
        }
        if (Number.isInteger(id) && corpo?.mesmaPessoa === true) {
            const horario = await dizerQueEAMesma(clinicaId, id)
            if (!horario) return NextResponse.json({ error: 'Pendência não encontrada' }, { status: 404 })
            if (horario === 'semFicha') return NextResponse.json({ error: 'Este número não está mais em nenhuma ficha. Confira em Clientes.' }, { status: 409 })
            if (!horario.esperava) return NextResponse.json({ ok: true, id: horario.id })
            // A ficha sai na próxima varredura, até uma hora antes do atendimento (lib/acompanhamento-hora.ts).
            const clinica = await prisma.clinica.findUnique({ where: { id: clinicaId }, select: { timezone: true, pais: true, endereco: true, whatsappClinica: true } })
            return NextResponse.json({ ok: true, id: horario.id, sai: minutosAteConsulta(new Date(`${horario.data}T00:00:00Z`), horario.horario, fusoDoEnvio(clinica ?? {}).fuso) >= 90 })
        }
        if (!Number.isInteger(id) || !(await (corpo?.mesmaPessoa === false ? dizerQueNaoE : resolver)(clinicaId, id))) return NextResponse.json({ error: 'Pendência não encontrada' }, { status: 404 })
        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('[Pendências da agenda POST]', err)
        return NextResponse.json({ error: 'Não consegui guardar agora. Tente de novo.' }, { status: 500 })
    }
}
