// ============================================
// HORÁRIOS — leitura do expediente da clínica
// ============================================
// A clínica cadastra o expediente como texto ("08:00 às 18:00"), com
// variações para sábado, domingo e feriado. Aqui esse texto vira número,
// num lugar só, para o pipeline e os crons enxergarem a mesma coisa.

import type { DadosClinica } from './types'
import { abreNoDia, lerFaixa } from '../agenda/calculo'

/**
 * Converte "08:00 às 18:00" em { inicio: 8, fim: 18 }.
 * Aceita "as", "a", "-" e "–" como separador, e "9h" no lugar de "09:00".
 */
export function parseHorario(texto: string): { inicio: number; fim: number } {
    // A mesma leitura da agenda, para as duas não discordarem.
    const faixa = lerFaixa(texto)
    if (faixa) return { inicio: faixa.ini / 60, fim: faixa.fim / 60 }
    console.error(`[Horários] não entendi "${texto}": usando 8h às 18h`)
    return { inicio: 8, fim: 18 }
}

/** Que horas são agora no fuso da clínica. */
export function agoraNaClinica(clinica: DadosClinica): { hora: number; diaSemana: number } {
    const tz = clinica.timezone || 'America/Sao_Paulo'
    const agora = new Date(new Date().toLocaleString('en-US', { timeZone: tz }))
    return {
        hora: agora.getHours() + agora.getMinutes() / 60,
        diaSemana: agora.getDay(), // 0 = domingo, 6 = sábado
    }
}

/**
 * O expediente de hoje desta clínica, no fuso dela.
 *
 * Devolve atende=false quando é um dia em que ela não abre — aí inicio e fim
 * não têm significado.
 */
export function horarioDeHoje(
    clinica: DadosClinica
): { atende: boolean; inicio: number; fim: number } {
    const { diaSemana } = agoraNaClinica(clinica)
    let texto = clinica.horarioSemana || '08:00 às 18:00'

    if (!abreNoDia(clinica, diaSemana)) return { atende: false, inicio: 0, fim: 0 }
    if (diaSemana === 0) texto = clinica.horarioDomingo || texto
    else if (diaSemana === 6) texto = clinica.horarioSabado || texto

    return { atende: true, ...parseHorario(texto) }
}

/**
 * A clínica está abrindo ou fechando NESTA hora?
 *
 * Usado pelo "Batendo Ponto", que roda de hora em hora e precisa acertar o
 * horário de cada clínica em vez de mandar tudo na mesma hora para todas.
 *
 * A comparação é por hora cheia: quem fecha 18:00 e quem fecha 18:30 recebem
 * na execução das 18h. Marcar o minuto exato exigiria rodar o cron a cada
 * minuto, o que não compensa para uma mensagem de bom dia e boa noite.
 */
export function momentoDoPonto(clinica: DadosClinica): 'entrada' | 'saida' | null {
    const h = horarioDeHoje(clinica)
    if (!h.atende) return null

    const { hora } = agoraNaClinica(clinica)
    if (Math.floor(hora) === Math.floor(h.inicio)) return 'entrada'
    if (Math.floor(hora) === Math.floor(h.fim)) return 'saida'
    return null
}


/**
 * A IARA está no horário de trabalho dela agora?
 *
 * Diferente do horário da clínica. A clínica pode atender das 9h às 18h com
 * secretária humana e deixar a IARA cobrir das 18h às 22h — justamente
 * quando não tem ninguém. Por isso os dois horários são independentes.
 *
 * Sem horário próprio cadastrado, cai no horário da clínica, que era o
 * comportamento anterior.
 */
type Faixa = [string, string]
type Agenda = Record<string, Faixa[]>

const DIAS_PT = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

const emNumero = (t: string): number => {
    const [h, m] = String(t).split(':').map(Number)
    return (h || 0) + (m || 0) / 60
}

/**
 * Lê a agenda por dia da semana. Devolve null quando a clínica ainda não
 * configurou — aí vale o horário único antigo.
 */
function lerAgenda(clinica: DadosClinica): Agenda | null {
    const bruto = (clinica as { horariosIara?: string | null }).horariosIara
    if (!bruto) return null
    try {
        const obj = typeof bruto === 'string' ? JSON.parse(bruto) : bruto
        if (!obj || typeof obj !== 'object') return null
        const agenda: Agenda = {}
        let temAlgum = false
        for (let d = 0; d <= 6; d++) {
            const faixas = Array.isArray(obj[String(d)]) ? obj[String(d)] : []
            const validas = faixas.filter((f: unknown) =>
                Array.isArray(f) && f.length === 2 &&
                /^\d{1,2}:\d{2}$/.test(String(f[0])) && /^\d{1,2}:\d{2}$/.test(String(f[1]))
            ) as Faixa[]
            agenda[String(d)] = validas
            if (validas.length > 0) temAlgum = true
        }
        return temAlgum ? agenda : null
    } catch {
        return null
    }
}

/**
 * A hora atual cai em alguma faixa do dia?
 *
 * Faixa que atravessa a meia-noite (22:00-02:00) vale em dois dias: das 22h
 * às 24h no dia marcado, e das 0h às 2h no dia seguinte. Por isso a checagem
 * olha também as faixas de ontem — senão a IARA calava à meia-noite no meio
 * do próprio turno.
 */
function dentroDaAgenda(agenda: Agenda, diaSemana: number, hora: number): { faixa: Faixa; dia: number } | null {
    const ontem = (diaSemana + 6) % 7

    for (const f of agenda[String(diaSemana)] || []) {
        const i = emNumero(f[0])
        const fim = emNumero(f[1])
        if (fim > i ? (hora >= i && hora < fim) : hora >= i) return { faixa: f, dia: diaSemana }
    }

    // Sobra da faixa de ontem que passou da meia-noite
    for (const f of agenda[String(ontem)] || []) {
        const i = emNumero(f[0])
        const fim = emNumero(f[1])
        if (fim <= i && hora < fim) return { faixa: f, dia: ontem }
    }

    return null
}

/**
 * No dia em que a clínica não abre, a IARA também não responde? Só quando "sempre ligada" está desligada e ela não tem
 * horário próprio (iaraEstaNoTurno cai no da clínica). Sem o campo (acesso básico), não há IARA para calar.
 */
export const calaNoDiaFechado = (c: { sempreLigada?: boolean | null; horariosIara?: string | null; horarioIaraInicio?: string | null; horarioIaraFim?: string | null }) =>
    c.sempreLigada !== undefined && !c.sempreLigada && !lerAgenda(c as DadosClinica) && !(c.horarioIaraInicio && c.horarioIaraFim)

export function iaraEstaNoTurno(clinica: DadosClinica): {
    dentro: boolean
    motivo: string
} {
    const { hora, diaSemana } = agoraNaClinica(clinica)

    // Agenda por dia, com mais de uma faixa. Quando existe, manda nela.
    const agenda = lerAgenda(clinica)
    if (agenda) {
        const achou = dentroDaAgenda(agenda, diaSemana, hora)
        const doDia = agenda[String(diaSemana)] || []
        if (achou) {
            return { dentro: true, motivo: `agenda da IARA: ${DIAS_PT[achou.dia]} ${achou.faixa[0]}-${achou.faixa[1]}` }
        }
        if (doDia.length === 0) {
            return { dentro: false, motivo: `a IARA não atende ${DIAS_PT[diaSemana]}` }
        }
        const lista = doDia.map(f => `${f[0]}-${f[1]}`).join(', ')
        return { dentro: false, motivo: `fora das faixas de ${DIAS_PT[diaSemana]} (${lista}), agora ${hora.toFixed(1)}` }
    }

    // Dias em que a IARA atende, marcados na tela de Atendimento.
    // Guardado como JSON: "[1,2,3,4,5]" — 0 é domingo.
    let dias: number[] | null = null
    try {
        const bruto = (clinica as { diasAtendimento?: string | null }).diasAtendimento
        const lista = typeof bruto === 'string' ? JSON.parse(bruto) : bruto
        if (Array.isArray(lista) && lista.length > 0) dias = lista.map(Number)
    } catch { /* configuração inválida: trata como sem restrição de dia */ }

    if (dias && !dias.includes(diaSemana)) {
        return { dentro: false, motivo: `hoje (dia ${diaSemana}) não está nos dias da IARA` }
    }

    const inicio = clinica.horarioIaraInicio
    const fim = clinica.horarioIaraFim

    if (!inicio || !fim) {
        // Sem horário próprio: usa o da clínica, como era antes.
        const h = horarioDeHoje(clinica)
        if (!h.atende) return { dentro: false, motivo: 'clínica não atende hoje' }
        const dentro = hora >= h.inicio && hora < h.fim
        return { dentro, motivo: `horário da clínica ${h.inicio}-${h.fim}, agora ${hora.toFixed(1)}` }
    }

    const i = emNumero(inicio)
    const f = emNumero(fim)

    // Turno que atravessa a meia-noite (ex.: 22:00 às 02:00)
    const dentro = f > i ? (hora >= i && hora < f) : (hora >= i || hora < f)
    return { dentro, motivo: `turno da IARA ${inicio}-${fim}, agora ${hora.toFixed(1)}` }
}
