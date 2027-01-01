import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { acharProcedimento, fazEsteProcedimento, valorDoSinal } from '@/lib/aplicativo'
import { acharContato, depoisDaPaciente, detalhesDoAgendamento, podeMandar } from '@/lib/agenda/depois'
import { marcar } from '@/lib/agenda/reserva'
import { dataExiste } from '@/lib/agenda/calculo'
import { depoisDaResposta, erro, ipDo, MUITAS, passou, profissionalAberta, recusaHttp, STATUS_VIVO } from '@/lib/agenda/publico'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { formasDoSinal } from '@/lib/formas-pagamento'
import { idiomaDaLingua, linguaEscolhida, naLingua } from '@/lib/lingua'
import { entraNaFicha } from '@/lib/nomes'
import { numeroParaWhatsapp, variantesDoNumero } from '@/lib/telefone'

/** Por telefone. Mais que isso é engano ou alguém enchendo a agenda. */
const MAX_FUTUROS = 3

// POST /api/agendamento-publico/reservar — a paciente marca sozinha
export async function POST(req: Request) {
    try {
        const body = await req.json().catch(() => null)
        const texto = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
        const profissionalId = texto(body?.profissionalId, 60), nome = texto(body?.nomePaciente, 100)
        const data = texto(body?.data, 10), horario = texto(body?.horario, 5)
        const telefone = numeroParaWhatsapp(texto(body?.telefone, 30))

        if (!profissionalId || !dataExiste(data) || !horario) return erro('Faltam campos obrigatórios', 400)
        if (nome.length < 2) return erro('Escreva o seu nome', 400)
        if (telefone.length < 10 || telefone.length > 15) return erro('Confira o número do seu WhatsApp', 400)
        if (!passou('reservar-ip', ipDo(req), 10, 600_000) || !passou('reservar-tel', telefone, 6, 600_000)) return MUITAS()

        const prof = await profissionalAberta(profissionalId)
        if (!prof || !prof.cfg.mostrar.marcar) return erro('Esta agenda não está aberta', 404)
        // A língua em que a página está aberta (vem no link que a clínica mandou)
        const lingua = linguaEscolhida(body.idioma)
        const idioma = lingua ? idiomaDaLingua(lingua, prof.clinica.idioma) : prof.clinica.idioma
        const proc = await acharProcedimento(prof.clinicaId, { id: Number(body.procedimentoId) || null, nome: texto(body.procedimento, 200) })
        if (!proc || !proc.nome || proc.noAplicativo === false || !fazEsteProcedimento(proc, prof.id)) return erro('Este procedimento não está disponível', 404)
        if (numeroBloqueado(prof.clinica, telefone)) return erro('Fale com a clínica para marcar o seu horário', 403)
        if (data > prof.ultimoDia) return recusaHttp({ ok: false, motivo: 'fora_expediente', sugestoes: [] }, idioma)

        const futuros = await prisma.agendamento.findMany({
            where: {
                clinicaId: prof.clinicaId, origem: 'link_publico', status: { in: STATUS_VIVO },
                telefone: { in: variantesDoNumero(telefone) }, data: { gte: new Date(`${prof.hoje}T00:00:00Z`) },
            },
            select: { data: true, horario: true, profissionalId: true },
        })
        // Dois toques no botão não contam como mais um.
        const mesmo = futuros.some(f => f.profissionalId === prof.id && f.horario === horario && f.data.toISOString().startsWith(data))
        if (futuros.length >= MAX_FUTUROS && !mesmo) return erro(`Você já tem ${futuros.length} horários marcados. Fale com a clínica para marcar mais.`, 409)

        const sinal = valorDoSinal(proc, prof.clinica)
        const contato = await acharContato(prof.clinicaId, telefone)
        const r = await marcar({
            porta: 'pagina', profissionalId: prof.id, data, horario, duracao: proc.duracao || 30,
            nomePaciente: nome, telefone, procedimento: proc.nome, origem: 'link_publico', contatoId: contato && entraNaFicha(nome, contato) ? contato.id : null, // mãe e filha no mesmo número: pergunta em contatoAgendado
            valor: Number(proc.valor) > 0 ? Number(proc.valor) : null,
            // Com sinal ou com aprovação da clínica, o horário fica guardado mas não confirmado.
            status: prof.cfg.aprovar || sinal ? 'pendente' : 'confirmado',
        })
        if (!r.ok) return recusaHttp(r, idioma)

        const ag = r.agendamento
        if (!r.repetido) {
            depoisDaResposta('Reservar', () => depoisDaPaciente(prof.cfg.aprovar ? 'pedido' : 'confirmado', ag, { naoLeuAgendaDeFora: r.agendaDeForaFalhou, lingua }))
        }
        // Já está gravado: falha ao montar a tela não pode virar "não consegui marcar".
        const extra = await (async () => {
            const d = await detalhesDoAgendamento(ag)
            return { profissional: d.nomeProfissional, avisa: await podeMandar(d) }
        })().catch(err => { console.error(`[Reservar] ${ag.id} gravado, detalhes da tela falharam:`, err); return { profissional: '', avisa: false } })
        return NextResponse.json({
            success: true, repetido: r.repetido,
            agendamento: {
                id: ag.id, data, horario: ag.horario, duracao: ag.duracao, status: ag.status, procedimento: ag.procedimento, procedimentoId: proc.id,
                profissional: extra.profissional, aprovar: prof.cfg.aprovar, sinal: prof.cfg.aprovar ? 0 : sinal,
                formas: sinal && !prof.cfg.aprovar ? formasDoSinal(prof.clinica) : [], cuidados: naLingua(prof.clinica, idioma, `procedimento:${proc.id}`, 'cuidadosAntes', proc.cuidadosAntes || ''), avisa: extra.avisa,
            },
        })
    } catch (err) {
        console.error('[Reservar] erro:', err)
        return erro('Não consegui marcar agora. Tente de novo em instantes.', 500)
    }
}
