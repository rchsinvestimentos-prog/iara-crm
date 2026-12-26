import { prisma } from '@/lib/prisma'
import { ehInstanciaOficial } from '@/lib/whatsapp-oficial'

/**
 * O que os envios automáticos (lembrete, aniversário, pesquisa, retorno de
 * quem não agendou, ponto, clientes sumidas) precisam checar e guardar.
 *
 * Eles exigiam configuracoes.whatsappStatus === 'open', um campo que ninguém
 * grava: pulavam todas as clínicas e respondiam sucesso.
 */

/**
 * O WhatsApp da clínica está conectado? Quem grava isso é o aviso de conexão,
 * em instancias_clinica. Clínica antiga, sem linha lá, conta como conectada:
 * se não estiver, o envio falha e aparece em `erros`.
 */
export async function whatsappConectado(clinicaId: number, instancia: string): Promise<boolean> {
    const linhas = await prisma.$queryRaw<{ status_conexao: string | null }[]>`
        SELECT status_conexao FROM instancias_clinica
        WHERE user_id = ${clinicaId} AND evolution_instance = ${instancia} LIMIT 1
    `
    return linhas.length === 0 || linhas[0].status_conexao === 'conectado'
}

/** Dá para mandar mensagem automática por esta clínica agora? Diz no log quando não. */
export async function podeEnviarSozinho(rotulo: string, clinicaId: number, instancia: string | null): Promise<boolean> {
    if (!instancia) return false
    // Pelo número oficial a Meta só aceita modelo aprovado depois de 24h.
    if (ehInstanciaOficial(instancia)) {
        console.warn(`[${rotulo}] clínica ${clinicaId} usa o número oficial da Meta: não envia`)
        return false
    }
    if (!(await whatsappConectado(clinicaId, instancia))) {
        console.warn(`[${rotulo}] clínica ${clinicaId} pulada: WhatsApp desconectado`)
        return false
    }
    return true
}

/**
 * Guarda quem já recebeu, mexendo SÓ nesta chave. Regravar configuracoes
 * inteiro apagava o que a clínica ou outro envio tivesse salvado no meio.
 */
export async function guardarEnviados(clinicaId: number, chave: string, enviados: string[] | Record<string, unknown>): Promise<void> {
    await prisma.$executeRaw`
        UPDATE users
        SET configuracoes = jsonb_set(COALESCE(configuracoes::jsonb, '{}'::jsonb), ARRAY[${chave}]::text[], ${JSON.stringify(enviados)}::jsonb, true)
        WHERE id = ${clinicaId}
    `
}

/**
 * Quantos minutos faltam para a consulta, no relógio da clínica. O horário
 * gravado ("15:00") é o da clínica; o servidor roda em UTC, e comparar direto
 * adiantava o aviso em 3 horas no Brasil. NaN quando o horário é inválido.
 */
export function minutosAteConsulta(dia: Date, horario: string, timezone: string | null | undefined, agora = new Date()): number {
    let relogio: string
    const opcoes = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
    try {
        relogio = new Intl.DateTimeFormat('sv-SE', { ...opcoes, timeZone: timezone || 'America/Sao_Paulo' }).format(agora)
    } catch {
        console.error(`[Envios] fuso inválido "${timezone}" — usando o de São Paulo`)
        relogio = new Intl.DateTimeFormat('sv-SE', { ...opcoes, timeZone: 'America/Sao_Paulo' }).format(agora)
    }
    const consulta = Date.parse(`${dia.toISOString().slice(0, 10)}T${horario.trim().padStart(5, '0')}:00Z`)
    return (consulta - Date.parse(`${relogio.replace(' ', 'T')}:00Z`)) / 60000
}
