// Provas da conta da agenda. Rodam sem banco e sem internet.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../../lib/agenda/calculo'
import { ocupacoesDoIcs } from '../../lib/agenda/ics'

const SP = 'America/Sao_Paulo', MAD = 'Europe/Madrid'
const base: c.RegrasDaAgenda = {
    fuso: SP, semana: '09:00 às 18:00', almocoSemana: '12:00 às 13:00', atendeSabado: true, sabado: '09:00 às 12:00',
    almocoSabado: null, atendeDomingo: false, domingo: null, almocoDomingo: null, intervalo: 15, antecedencia: 0, ausencias: [],
}
const SEG = '2027-01-11' // segunda
const antes = c.instante('2027-01-10', 0, SP)
const oc = (d: string, h: string, min: number, f = SP) => { const i = c.instante(d, c.minutosDaHora(h)!, f); return { ini: i, fim: i + min * 60000 } }
const livres = (o: Partial<Parameters<typeof c.horariosLivres>[0]> = {}) =>
    c.horariosLivres({ regras: base, ocupacoes: [], data: SEG, duracao: 60, agora: antes, ...o })
const motivo = (hora: string, o: any = {}) =>
    c.motivoParaNaoMarcar({ regras: base, ocupacoes: [], data: SEG, duracao: 60, agora: antes, hora, ...o })

test('lê os jeitos de escrever horário', () => {
    for (const t of ['09:00 às 18:00', '9h às 18h', '9:00 - 18:00', '09:00 até 18h00', '9h00 a 18h00']) assert.deepEqual(c.lerFaixa(t), { ini: 540, fim: 1080 }, t)
    for (const t of [null, '', 'fechado', '25:00 às 30:00']) assert.equal(c.lerFaixa(t), null)
    assert.deepEqual(c.lerFaixa('20:00 às 02:00'), { ini: 1200, fim: 1440 })
})
test('lê antecedência escrita livre', () => {
    assert.deepEqual(['24 horas', '2h', '1 dia', '30 min', '1 semana', 'Sem restrição', null, 'combinar'].map(c.lerAntecedencia), [1440, 120, 1440, 30, 10080, 0, 0, 0])
})
test('dia livre respeita almoço e fim do expediente', () => {
    const h = livres()
    assert.equal(h[0], '09:00'); assert.equal(h.at(-1), '17:00')
    assert.ok(h.includes('11:00') && h.includes('13:00')); assert.ok(!h.includes('11:30') && !h.includes('12:30'))
})
test('consulta marcada bloqueia ela, o intervalo e o que passa por cima', () => {
    const o = { ocupacoes: [oc(SEG, '14:00', 60)] }
    assert.equal(motivo('14:00', o), 'ocupado'); assert.equal(motivo('13:30', o), 'ocupado'); assert.equal(motivo('14:30', o), 'ocupado')
    assert.equal(motivo('15:00', o), 'ocupado'); assert.equal(motivo('15:15', o), null)
    assert.equal(motivo('13:00', { ...o, duracao: 45 }), null); assert.equal(motivo('13:00', { ...o, duracao: 50 }), 'ocupado')
})
test('sábado, domingo, folga, passado e antecedência', () => {
    assert.equal(livres({ data: '2027-01-16' }).at(-1), '11:00')
    assert.equal(motivo('10:00', { data: '2027-01-17' }), 'fechado')
    assert.equal(motivo('10:00', { regras: { ...base, ausencias: [{ inicio: SEG, fim: SEG }] } }), 'ausente')
    const meioDia = c.instante(SEG, 13 * 60 + 10, SP)
    assert.equal(motivo('13:00', { agora: meioDia }), 'passado'); assert.equal(motivo('13:30', { agora: meioDia }), null)
    assert.equal(motivo('13:30', { agora: meioDia, regras: { ...base, antecedencia: 120 } }), 'antecedencia')
    assert.equal(livres({ agora: meioDia, regras: { ...base, antecedencia: 120 } })[0], '15:30')
})
test('hora e data que não existem', () => {
    for (const h of ['25:00', '10:75', 'abc', '']) assert.equal(motivo(h), 'invalido')
    assert.equal(motivo('10:00', { data: '2027-02-30' }), 'invalido'); assert.equal(motivo('10:00', { duracao: 0 }), 'invalido')
})
test('horário de trabalho em branco: sem oferta, mas ocupado continua ocupado', () => {
    const regras = { ...base, semana: null }
    assert.deepEqual(livres({ regras }), [])
    assert.equal(motivo('10:00', { regras }), 'sem_expediente')
    assert.equal(motivo('10:00', { regras, ocupacoes: [oc(SEG, '10:00', 30)] }), 'ocupado')
})
test('Madri: horário certo antes e depois da troca de verão', () => {
    assert.equal(new Date(c.instante('2027-03-27', 600, MAD)).toISOString(), '2027-03-27T09:00:00.000Z')
    assert.equal(new Date(c.instante('2027-03-28', 600, MAD)).toISOString(), '2027-03-28T08:00:00.000Z')
    assert.equal(new Date(c.instante('2027-10-31', 600, MAD)).toISOString(), '2027-10-31T09:00:00.000Z')
    assert.equal(c.diaNoFuso(Date.parse('2027-01-11T01:00:00Z'), SP), '2027-01-10')
})
test('janelas livres que a IARA lê', () => {
    const j = c.janelasLivres({ regras: base, ocupacoes: [oc(SEG, '10:00', 60)], data: SEG, agora: antes })
    assert.deepEqual(j, [{ de: '09:00', ate: '09:45' }, { de: '11:15', ate: '12:00' }, { de: '13:00', ate: '18:00' }])
})
const ics = (...l: string[]) => ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x1', ...l, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
const hora = (o: { ini: number }[]) => o.map(x => new Date(x.ini).toISOString())
test('Apple: simples, com fuso, dia inteiro, livre e cancelado', () => {
    const de = SEG, ate = SEG
    assert.deepEqual(hora(ocupacoesDoIcs(ics('DTSTART;TZID=America/Sao_Paulo:20270111T140000', 'DTEND;TZID=America/Sao_Paulo:20270111T150000'), de, ate, SP)), ['2027-01-11T17:00:00.000Z'])
    assert.deepEqual(hora(ocupacoesDoIcs(ics('DTSTART:20270111T170000Z', 'DURATION:PT1H30M'), de, ate, SP)), ['2027-01-11T17:00:00.000Z'])
    const dia = ocupacoesDoIcs(ics('DTSTART;VALUE=DATE:20270111', 'DTEND;VALUE=DATE:20270112'), de, ate, SP)
    assert.equal(dia[0].fim - dia[0].ini, 86400000)
    assert.equal(ocupacoesDoIcs(ics('DTSTART:20270111T170000Z', 'DTEND:20270111T180000Z', 'TRANSP:TRANSPARENT'), de, ate, SP).length, 0)
    assert.equal(ocupacoesDoIcs(ics('DTSTART:20270111T170000Z', 'DTEND:20270111T180000Z', 'STATUS:CANCELLED'), de, ate, SP).length, 0)
})
test('Apple: compromisso repetido aparece no dia certo', () => {
    const toda = (r: string, ...x: string[]) => ics('DTSTART;TZID=America/Sao_Paulo:20260302T140000', 'DTEND;TZID=America/Sao_Paulo:20260302T150000', 'RRULE:' + r, ...x)
    const em = (t: string, d = SEG) => ocupacoesDoIcs(t, d, d, SP).length
    assert.equal(em(toda('FREQ=WEEKLY')), 1); assert.equal(em(toda('FREQ=WEEKLY'), '2027-01-12'), 0)
    assert.equal(em(toda('FREQ=WEEKLY;BYDAY=TU,TH'), '2027-01-12'), 1)
    assert.equal(em(toda('FREQ=WEEKLY;INTERVAL=2'), '2027-01-11') + em(toda('FREQ=WEEKLY;INTERVAL=2'), '2027-01-18'), 1)
    assert.equal(em(toda('FREQ=WEEKLY;UNTIL=20261231T000000Z')), 0)
    assert.equal(em(toda('FREQ=WEEKLY', 'EXDATE;TZID=America/Sao_Paulo:20270111T140000')), 0)
    assert.equal(em(toda('FREQ=MONTHLY;BYDAY=2MO')), 1); assert.equal(em(toda('FREQ=MONTHLY;BYDAY=1MO')), 0)
    assert.equal(em(toda('FREQ=DAILY;COUNT=5')), 0)
})
