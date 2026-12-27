// ============================================
// AGENDA DA APPLE — ler os compromissos de um arquivo .ics
// ============================================
// O servidor da Apple devolve o compromisso repetido uma vez só, com a data em
// que ele nasceu. "Toda terça às 14h" criado em março não aparecia em dezembro.

import { diaNoFuso, instante, somarDias, type Ocupacao } from './calculo'

const DIAS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const DIA_MS = 86_400_000

interface Momento { epoch: number; data: string; minutos: number; fuso: string; diaInteiro: boolean }

function lerMomento(linha: string | undefined, fusoPadrao: string): Momento | null {
    if (!linha) return null
    const m = linha.match(/:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/)
    if (!m) return null
    const data = `${m[1]}-${m[2]}-${m[3]}`
    if (!m[4]) return { epoch: instante(data, 0, fusoPadrao), data, minutos: 0, fuso: fusoPadrao, diaInteiro: true }
    const minutos = Number(m[4]) * 60 + Number(m[5])
    const tzid = linha.match(/TZID="?([^:;"]+)"?/)?.[1]
    let fuso = m[7] ? 'UTC' : tzid || fusoPadrao
    try { new Intl.DateTimeFormat('en-US', { timeZone: fuso }) } catch { fuso = fusoPadrao }
    return { epoch: instante(data, minutos, fuso), data, minutos, fuso, diaInteiro: false }
}

function duracaoEmMs(texto: string | undefined): number | null {
    const m = texto?.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?/)
    if (!m) return null
    return ((+(m[1] || 0) * 7 + +(m[2] || 0)) * 1440 + +(m[3] || 0) * 60 + +(m[4] || 0)) * 60_000
}

const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA_MS)
const diaSem = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()

/** A regra de repetição cai neste dia? Na dúvida responde que sim: melhor perder um horário que marcar em cima. */
function repeteEm(regra: string, inicio: string, dia: string): boolean {
    if (dia < inicio) return false
    const campo = (n: string) => regra.match(new RegExp(`(?:^|;)${n}=([^;]+)`))?.[1]
    const ate = campo('UNTIL')
    if (ate && dia > `${ate.slice(0, 4)}-${ate.slice(4, 6)}-${ate.slice(6, 8)}`) return false
    const cada = Number(campo('INTERVAL') || 1)
    const quais = campo('BYDAY')?.split(',')
    const passou = diasEntre(inicio, dia)
    const vezes = Number(campo('COUNT') || 0)
    const meses = (+dia.slice(0, 4) - +inicio.slice(0, 4)) * 12 + (+dia.slice(5, 7) - +inicio.slice(5, 7))
    switch (campo('FREQ')) {
        case 'DAILY':
            return passou % cada === 0 && (!vezes || passou / cada < vezes)
        case 'WEEKLY': {
            const certo = quais ? quais.some(q => q.endsWith(DIAS[diaSem(dia)])) : diaSem(dia) === diaSem(inicio)
            // Semana começa na segunda (padrão do formato).
            const segunda = (d: string) => somarDias(d, -((diaSem(d) + 6) % 7))
            const semanas = diasEntre(segunda(inicio), segunda(dia)) / 7
            return certo && semanas % cada === 0 && (!vezes || semanas / cada <= vezes)
        }
        case 'MONTHLY': {
            if (meses % cada !== 0) return false
            if (quais) return quais.some(q => {
                if (!q.endsWith(DIAS[diaSem(dia)])) return false
                const n = parseInt(q, 10)
                const num = +dia.slice(8, 10)
                return isNaN(n) || (n > 0 ? Math.ceil(num / 7) === n : somarDias(dia, 7).slice(5, 7) !== dia.slice(5, 7))
            })
            const diasDoMes = campo('BYMONTHDAY')?.split(',') || [String(+inicio.slice(8, 10))]
            return diasDoMes.some(d => +d === +dia.slice(8, 10) || (+d === -1 && somarDias(dia, 1).slice(8, 10) === '01'))
        }
        case 'YEARLY':
            return dia.slice(5) === inicio.slice(5)
        default:
            return true
    }
}

/** Compromissos do arquivo que ocupam algum pedaço entre `de` e `ate` (AAAA-MM-DD, inclusos). */
export function ocupacoesDoIcs(ics: string, de: string, ate: string, fuso: string): (Ocupacao & { id: string })[] {
    const saida: (Ocupacao & { id: string })[] = []
    // Linha longa vem quebrada, com a continuação começando por espaço.
    const blocos = ics.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)
        .map(b => b.split('END:VEVENT')[0].split(/\r?\n/))
    const linha = (b: string[], nome: string) => b.find(l => l.startsWith(nome + ':') || l.startsWith(nome + ';'))
    const valor = (b: string[], nome: string) => linha(b, nome)?.replace(/^[^:]*:/, '').trim()

    // Ocorrência que ela mudou de lugar vem como bloco próprio; a original não vale mais.
    const trocadas = blocos.map(b => lerMomento(linha(b, 'RECURRENCE-ID'), fuso)?.epoch).filter(Boolean) as number[]

    for (const b of blocos) {
        if (valor(b, 'STATUS') === 'CANCELLED' || valor(b, 'TRANSP') === 'TRANSPARENT') continue
        const ini = lerMomento(linha(b, 'DTSTART'), fuso)
        if (!ini) continue
        const fim = lerMomento(linha(b, 'DTEND'), fuso)
        const dura = fim ? fim.epoch - ini.epoch : duracaoEmMs(valor(b, 'DURATION')) ?? (ini.diaInteiro ? DIA_MS : 0)
        if (dura <= 0) continue
        const id = valor(b, 'UID') || ''
        const regra = valor(b, 'RRULE')
        if (!regra) {
            saida.push({ id, ini: ini.epoch, fim: ini.epoch + dura })
            continue
        }
        const fora = b.filter(l => l.startsWith('EXDATE'))
            .flatMap(l => l.replace(/^[^:]*:/, '').split(',').map(d => lerMomento(`${l.split(':')[0]}:${d}`, fuso)?.epoch))
        const folga = Math.ceil(dura / DIA_MS)
        for (let d = somarDias(de, -folga - 1); d <= somarDias(ate, 1); d = somarDias(d, 1)) {
            if (!repeteEm(regra, ini.data, d)) continue
            const comeca = instante(d, ini.minutos, ini.fuso)
            if (fora.includes(comeca) || trocadas.includes(comeca)) continue
            saida.push({ id, ini: comeca, fim: comeca + dura })
        }
    }
    return saida.filter(o => diaNoFuso(o.fim - 1, fuso) >= de && diaNoFuso(o.ini, fuso) <= ate)
}
