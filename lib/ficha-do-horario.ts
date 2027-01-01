import { FICHA_DA_AGENDA } from './acompanhamento'
import { minutosAteConsulta } from './envio-automatico'
import { prisma } from './prisma'

const DIAS = 60

/**
 * A cliente já tem a ficha deste horário? Conta a que a IARA mandou (sozinha ou pelo botão "Enviar pela IARA", que fica na
 * conversa) e a que ela já respondeu, desde a última visita, ou nos últimos 60 dias. "Copiar link" não conta: não fica
 * registrado em lugar nenhum, e ninguém sabe se foi enviado.
 */
export async function jaTemAFicha(ag: { id: string; clinicaId: number; contatoId: number }, modelo: { id: string; titulo: string }, fuso: string | null | undefined, agora = new Date()): Promise<boolean> {
    const { clinicaId, contatoId } = ag
    // A visita marcada à mão agora também fica ligada à ficha dela. Contar essa visita faria uma ficha já respondida sair de novo.
    const visitas = await prisma.agendamento.findMany({
        where: { clinicaId, contatoId, id: { not: ag.id }, status: { in: ['confirmado', 'realizado'] }, origem: FICHA_DA_AGENDA.ligada ? { not: 'simulador' } : { notIn: ['simulador', 'painel'] }, data: { lte: new Date(agora.getTime() + 864e5) } },
        orderBy: { data: 'desc' }, take: 20, select: { data: true, horario: true },
    })
    // A visita de hoje à tarde ainda não aconteceu: a ficha de ontem vale para ela e para a próxima.
    const faz = visitas.map(v => -minutosAteConsulta(v.data, v.horario, fuso, agora)).filter(m => m >= 0)
    const minutos = Math.floor(Math.min(DIAS * 1440, ...faz))

    if (await prisma.fichaPreenchida.findFirst({ where: { clinicaId, contatoId, titulo: modelo.titulo, dataAssinatura: { gte: new Date(agora.getTime() - minutos * 60_000) } }, select: { id: true } })) return true
    const link = `/anamnese/${modelo.id}?c=${contatoId}.`
    return (await prisma.$queryRaw<unknown[]>`
        SELECT 1 FROM historico_conversas
        WHERE user_id = ${clinicaId} AND role = 'assistant' AND created_at > NOW() - ${minutos}::int * INTERVAL '1 minute' AND POSITION(${link}::text IN content) > 0
        LIMIT 1`).length > 0
}
