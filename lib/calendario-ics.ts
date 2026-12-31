import { fusoValido } from '@/lib/agenda/calculo'

/** Horário que não vale mais: a rota avisa a paciente em vez de entregar o arquivo. */
export const NAO_VALE_MAIS = ['cancelado', 'reagendado', 'rejeitado']

/**
 * Gera conteúdo do arquivo .ics (iCalendar RFC 5545)
 */
export function generateICS(agendamento: any): string {
    const tz = fusoValido(agendamento.clinica?.timezone)
    const nomeClinica = agendamento.clinica?.nomeClinica || 'Clínica'
    const endereco = agendamento.clinica?.endereco || ''
    const profissional = agendamento.profissional?.nome || ''

    // Parsear data e hora
    const dataStr = agendamento.data instanceof Date
        ? agendamento.data.toISOString().split('T')[0]
        : String(agendamento.data).split('T')[0]

    const [year, month, day] = dataStr.split('-').map(Number)
    const [hora, minuto] = (agendamento.horario || '09:00').split(':').map(Number)

    // Em UTC: com TZID e um VTIMEZONE vazio, cada celular interpretava de um jeito.
    const inicio = paraUTC(year, month, day, hora, minuto, tz)
    const dtStart = formatoUTC(inicio)
    const dtEnd = formatoUTC(new Date(inicio.getTime() + (agendamento.duracao || 30) * 60000))

    // UID único
    const uid = `${agendamento.id}@iara.app`

    // Timestamp atual
    const dtstamp = formatoUTC(new Date())

    // Descrição
    const descricao = [
        `Procedimento: ${agendamento.procedimento}`,
        profissional ? `Profissional: ${profissional}` : '',
        `Clínica: ${nomeClinica}`,
        '',
        'Agendado via IARA',
    ].filter(Boolean).join('\n')

    // Montar .ics (RFC 5545)
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//IARA//Agendamento//PT',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
        `SUMMARY:${escapeICS(agendamento.procedimento)} - ${escapeICS(nomeClinica)}`,
        `DESCRIPTION:${escapeICS(descricao)}`,
        endereco ? `LOCATION:${escapeICS(endereco)}` : '',
        `ORGANIZER;CN="${nomeClinica.replace(/["\r\n]/g, ' ')}":MAILTO:noreply@iara.app`,
        agendamento.status === 'pendente' ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED',
        `CATEGORIES:${escapeICS(nomeClinica)}`,
        'BEGIN:VALARM',
        'TRIGGER:-PT2H',
        'ACTION:DISPLAY',
        `DESCRIPTION:Lembrete: ${escapeICS(agendamento.procedimento)} em 2 horas`,
        'END:VALARM',
        'BEGIN:VALARM',
        'TRIGGER:-PT30M',
        'ACTION:DISPLAY',
        `DESCRIPTION:Lembrete: ${escapeICS(agendamento.procedimento)} em 30 minutos`,
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR',
    ].filter(Boolean)

    return lines.join('\r\n')
}

/** "15:00 do dia tal, no fuso da clínica" → instante exato (acerta horário de verão). */
function paraUTC(ano: number, mes: number, dia: number, hora: number, minuto: number, tz: string): Date {
    const alvo = Date.UTC(ano, mes - 1, dia, hora, minuto)
    const la = (t: number) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
            .formatToParts(new Date(t)).map(x => [x.type, Number(x.value)]))
        return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    }
    let t = alvo - (la(alvo) - alvo)
    t += alvo - la(t)
    return new Date(t)
}

function formatoUTC(d: Date): string {
    return d.toISOString().replace(/[-:]|\.\d{3}/g, '')
}

function escapeICS(text: string): string {
    return text
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r\n|\r|\n/g, '\\n')
}
