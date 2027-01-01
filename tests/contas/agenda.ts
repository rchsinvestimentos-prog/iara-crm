// Provas da conta da agenda. Rodam sem banco e sem internet.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../../lib/agenda/calculo'
import { ocupacoesDoIcs } from '../../lib/agenda/ics'
import { parseHorario } from '../../lib/engine/horarios'
import { numeroParaGravar } from '../../lib/telefone'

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
test('só grava horário inteiro e na ordem; o texto antigo continua lido', () => {
    for (const t of ['08:00 às 18:00', '13:00 às 00:00']) assert.equal(c.faixaCerta(t), true, t)
    for (const t of ['', null, '8h às 18h', '08:00 às ', ' às 18:00', '18:00 às 08:00', '08:00 às 25:00', 'manhã', '08:00 às 12:00 e 14:00 às 18:00']) assert.equal(c.faixaCerta(t), false, String(t))
    assert.deepEqual(c.pontasDaFaixa('9h às 18h'), { de: '09:00', ate: '18:00' })
    assert.deepEqual(c.pontasDaFaixa('13:00 às 00:00'), { de: '13:00', ate: '00:00' })
    // Não cabe em dois campos: a tela mostra o texto antigo com o aviso, sem inventar.
    for (const t of ['9h às 12h e 14h às 18h', '20:00 às 02:00', 'só com hora marcada', '']) assert.equal(c.pontasDaFaixa(t), null, t)
})
test('servidor recusa horário que não entende, e não trava quem salva outra coisa', () => {
    const gravados = { horarioSemana: 'de manhã', almocoSemana: '12h às 13h' }
    assert.equal(c.horarioQueNaoEntendi({ horarioSemana: '08:00 às 18:00', almocoSemana: '' }, gravados), null)
    assert.equal(c.horarioQueNaoEntendi({ ...gravados, bio: 'x' }, gravados), null)
    assert.match(c.horarioQueNaoEntendi({ horarioSabado: 'até meio-dia' }, gravados)!, /sábado/)
    assert.match(c.horarioQueNaoEntendi({ almocoSemana: '12:00 às ' }, gravados)!, /almoço de segunda a sexta/)
    assert.ok(c.horarioQueNaoEntendi({ horarioDomingo: 9 }, null))
})
test('a IARA lê o horário igual à agenda', () => {
    assert.deepEqual(parseHorario('9h às 18h30'), { inicio: 9, fim: 18.5 })
    assert.deepEqual(parseHorario('13:00 às 00:00'), { inicio: 13, fim: 24 })
})
test('seta: o mês anda um mês, a semana 7 dias, o dia 1 dia', () => {
    assert.equal(c.andarNaAgenda('2026-12-28', 'semanal', 1), '2027-01-04')
    assert.equal(c.andarNaAgenda('2027-01-04', 'semanal', -1), '2026-12-28')
    assert.equal(c.andarNaAgenda('2026-12-31', 'diario', 1), '2027-01-01')
    assert.equal(c.andarNaAgenda('2026-12-28', 'mensal', 1), '2027-01-28')
    assert.equal(c.andarNaAgenda('2027-01-31', 'mensal', 1), '2027-02-28')
    assert.equal(c.andarNaAgenda('2027-01-15', 'mensal', -1), '2026-12-15')
})
test('a busca do mês traz as semanas das pontas inteiras', () => {
    assert.deepEqual(c.periodoDoMes('2026-12-28'), { de: '2026-11-29', ate: '2027-01-02' })
    assert.deepEqual(c.periodoDoMes('2026-02-10'), { de: '2026-02-01', ate: '2026-02-28' }) // começa no domingo e acaba no sábado
})
test('o que pede confirmação da clínica: passado, dia fechado, folga, fora do expediente e almoço, com a duração contada', () => {
    const p = (data: string, hora: string, min = 60, r: any = {}) => c.pedeConfirmacao({ ...base, ...r }, data, hora, min, antes)
    assert.deepEqual(p(SEG, '10:00'), []); assert.deepEqual(p(SEG, '20:00'), ['fora_expediente'])
    const h = '17:00' // fecha às 18:00
    assert.deepEqual(p(SEG, h, 60), [], 'acaba na hora de fechar'); assert.deepEqual(p(SEG, h, 120), ['fora_expediente'], 'passa da hora de fechar')
    assert.deepEqual(p(SEG, '11:00', 120), ['almoco']); assert.deepEqual(p(SEG, '11:00', 60), [])
    assert.deepEqual(p('2027-01-17', '10:00'), ['fechado']) // domingo
    assert.ok(p('2027-01-04', '10:00').includes('passado'))
    assert.deepEqual(p(SEG, '10:00', 60, { antecedencia: 10080 }), [])
    assert.equal(c.duracaoCurta(90), '1 h 30 min')
})
test('telefone: grava com o código do país e recusa o que não existe', () => {
    assert.equal(numeroParaGravar('(41) 99999-1234'), '5541999991234')
    assert.equal(numeroParaGravar('+55 41 99999-1234'), '5541999991234')
    assert.equal(numeroParaGravar('+34 612 345 678'), '34612345678')
    for (const t of ['', null, '123', '99999-1234', '00 99999-1234', 'maria', '+55 123', '612345678', '41 99999-1234 x']) assert.equal(numeroParaGravar(t), null, String(t))
})

test('dia de semana fechado (terça a sábado): todos os que calculam horário respeitam; quem nunca mexeu abre de segunda a sexta', async () => {
    const { proximaAbertura, checkBusinessHours } = await import('../../lib/engine/pipeline'), { horarioDeHoje, momentoDoPonto } = await import('../../lib/engine/horarios'), { montarHorarios } = await import('../../lib/engine/calendar')
    const casa: any = { timezone: SP, horarioSemana: '09:00 às 18:00', atendeSabado: true, horarioSabado: '09:00 às 14:00', atendeDomingo: false, horarioDomingo: null, configuracoes: { diasFechados: [1] } }, todos = { ...casa, configuracoes: {} }
    const regras = (c2: any): c.RegrasDaAgenda => ({ ...base, ...c.comoAtende({} as any, c2), intervalo: 0 }), TER = '2027-01-12', SAB = '2027-01-16'
    // A conta única: link da cliente, aplicativo, agenda e a IARA quando oferece ou marca.
    assert.deepEqual(livres({ regras: regras(casa) }), []); assert.ok(livres({ regras: regras(casa), data: TER }).length); assert.equal(livres({ regras: regras(casa), data: SAB }).at(-1), '13:00'); assert.ok(livres({ regras: regras(todos) }).length)
    assert.equal(motivo('10:00', { regras: regras(casa) }), 'fechado'); assert.deepEqual(c.pedeConfirmacao(regras(casa), SEG, '10:00', 60, antes), ['fechado']); assert.deepEqual(c.janelasLivres({ regras: regras(casa), ocupacoes: [], data: SEG, agora: antes }), [])
    assert.deepEqual(c.comoAtende({ horarioSemana: '10:00 às 12:00' } as any, casa).diasFechados, [1], 'a profissional com horário próprio também não atende com a casa fechada')
    // Os que não passam por ela: o turno da IARA, o "estamos fechados" e o texto que ela lê.
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-11T13:00:00Z') }) // segunda, 10h em São Paulo
    try {
        assert.equal(horarioDeHoje(casa).atende, false); assert.equal(horarioDeHoje(todos).atende, true); assert.equal(momentoDoPonto(casa), null)
        assert.equal(checkBusinessHours(casa).aberto, false); assert.equal(checkBusinessHours(todos).aberto, true); assert.deepEqual(proximaAbertura(casa, new Date('2027-01-11T10:00:00')), { texto: '09:00', horas: 23 }, 'volta na terça'); assert.match(proximaAbertura({ ...casa, configuracoes: { diasFechados: [1, 2] } }, new Date('2027-01-11T10:00:00')).texto, /quarta/)
        assert.match(montarHorarios(casa), /^Ter, Qua, Qui, Sex: 09:00 às 18:00 \| Seg: Não atende \| Sáb: 09:00/); assert.match(montarHorarios(todos), /^Seg-Sex: /)
    } finally { test.mock.timers.reset() }
    for (const lixo of [null, [], 'x', { diasFechados: 'x' }, { diasFechados: [0, 6, 9, '1', null] }]) assert.deepEqual(c.lerDiasFechados(lixo), [], JSON.stringify(lixo))
    assert.equal(c.faltaNoHorario(c.comoAtende({} as any, { ...casa, horarioSemana: null, configuracoes: { diasFechados: [1, 2, 3, 4, 5] } })), null, 'só sábado: a semana vazia não é falta')
})
