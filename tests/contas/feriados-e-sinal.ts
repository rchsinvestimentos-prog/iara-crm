// Feriados, sinal sem como pagar, nome do procedimento na língua da cliente e o rótulo dos dias. Sem banco e sem internet.
import test from 'node:test'
import assert from 'node:assert/strict'
import { feriadoDoDia, feriadosDoAno, feriadosSemResposta, lerFeriados, mudarFeriado, proximosFeriados, regrasDeFeriado } from '../../lib/feriados'
import * as c from '../../lib/agenda/calculo'
import { formasDoSinal as formasDela } from '../../lib/formas-pagamento'
import { nomeParaAsClientes, linguaDasClientes, sugerirNome } from '../../lib/nome-do-procedimento'
import { naLingua } from '../../lib/lingua'
import { paisProvavel } from '../../lib/fuso-do-pais'
import { paraPaciente } from '../../lib/agenda/mensagens'
import { diasQueAbrem } from '../../components/DiasDaSemana'

const ES = { pais: 'ES', timezone: 'Europe/Madrid', endereco: 'Calle Mayor 1, Madrid, España' }
const formasDoSinal = (c: object) => formasDela({ pais: null, linkPagamentoSinal: null, formasPagamento: null, ...c })
const DECIDIU = { ...ES, configuracoes: { feriados: { decidiu: true } } }
const datas = (p: Parameters<typeof feriadosDoAno>[0], ano: number) => [...feriadosDoAno(p, ano).keys()]

test('os que mudam de data caem no dia certo', () => {
    for (const [ano, sexta] of [[2024, '03-29'], [2026, '04-03'], [2027, '03-26'], [2028, '04-14'], [2038, '04-23']] as const) for (const p of ['BR', 'ES', 'PT'] as const)
        assert.equal(feriadosDoAno(p, ano).get(`${ano}-${sexta}`), 'Sexta-feira Santa', `${p} ${ano}`)
    assert.equal(feriadosDoAno('PT', 2027).get('2027-05-27'), 'Corpo de Deus'); assert.equal(feriadosDoAno('CH', 2027).get('2027-05-06'), 'Ascensão')
    assert.deepEqual(datas('US', 2027).filter(d => !['01-01', '06-19', '07-04', '11-11', '12-25'].includes(d.slice(5))), ['2027-01-18', '2027-02-15', '2027-05-31', '2027-09-06', '2027-10-11', '2027-11-25'])
    assert.equal(datas('BR', 2027).length, 10)
})
test('sem país, nada fecha sozinho; com país e decisão, o feriado fecha, e cada dia pode ser aberto', () => {
    assert.equal(regrasDeFeriado({ pais: 'BR' }).pais, null, 'o BR de fábrica não diz nada')
    assert.equal(feriadoDoDia(regrasDeFeriado({}), '2027-12-25'), null)
    assert.deepEqual(proximosFeriados({}, '2027-01-01'), { pais: null, temLista: false, dias: [] })
    const r = regrasDeFeriado(DECIDIU); assert.deepEqual(feriadoDoDia(r, '2027-01-06'), { nome: 'Dia de Reis', nacional: true, abre: false, pergunta: false })
    const abriu = { ...r, ...mudarFeriado(r, '2027-01-01', { data: '2027-01-06', abre: true }) }
    assert.equal(feriadoDoDia(abriu, '2027-01-06')!.abre, true); assert.equal(feriadoDoDia(abriu, '2027-10-12')!.abre, false, 'só aquele')
    const voltou = { ...r, ...mudarFeriado(abriu, '2027-01-01', { data: '2027-01-06', abre: false }) }
    assert.deepEqual([voltou.trabalho, voltou.fechados], [[], []])
})
test('quem não decidiu: o feriado continua aberto, e a resposta vale só para aquele dia', () => {
    for (const configuracoes of [undefined, null, {}, { aplicativo: {} }, { feriados: { trabalho: [], fechados: [] } }]) // o JSON antigo, sem a chave
        assert.deepEqual(feriadoDoDia(regrasDeFeriado({ ...ES, atendeFeriado: false, configuracoes }), '2027-01-06'), { nome: 'Dia de Reis', nacional: true, abre: true, pergunta: true })
    const r = regrasDeFeriado(ES), dia = (x: typeof r, d = '2027-01-06') => { const f = feriadoDoDia(x, d)!; return [f.abre, f.pergunta] }
    const nao = { ...r, ...mudarFeriado(r, '2027-01-01', { data: '2027-01-06', abre: false }) }; assert.deepEqual([dia(nao), dia(nao, '2027-10-12')], [[false, false], [true, true]])
    const sim = { ...r, ...mudarFeriado(nao, '2027-01-01', { data: '2027-01-06', abre: true }) }; assert.deepEqual([dia(sim), sim.fechados, dia(sim, '2027-10-12')], [[true, false], [], [true, true]])
    const salvou = { ...sim, decidiu: true }; assert.deepEqual([dia(salvou), dia(salvou, '2027-10-12')], [[true, false], [false, false]], 'o "Sim" de antes continua valendo')
    assert.deepEqual(dia({ ...r, atende: true }), [true, false])
})
test('a pergunta aparece três semanas antes, e não no dia em que ela já não abre', () => {
    const quais = (hoje: string, semanaFechada = false) => feriadosSemResposta(proximosFeriados(ES, hoje).dias.map(d => ({ ...d, semanaFechada })), hoje).map(d => d.data)
    assert.deepEqual(quais('2026-12-15'), ['2026-12-25', '2027-01-01']); assert.deepEqual(quais('2026-12-16'), ['2026-12-25', '2027-01-01', '2027-01-06'])
    assert.deepEqual(quais('2027-01-06'), ['2027-01-06']); assert.deepEqual(quais('2027-01-07'), []); assert.deepEqual(quais('2027-01-02', true), [])
    assert.deepEqual(feriadosSemResposta(proximosFeriados(DECIDIU, '2027-01-02').dias.map(d => ({ ...d, semanaFechada: false })), '2027-01-02'), [])
})
test('o país pelo WhatsApp: 34 sem "+" é Espanha ou Uberlândia conforme o dígito seguinte; na dúvida, nenhum', () => {
    const de = (whatsappClinica: string) => paisProvavel({ pais: 'BR', timezone: 'America/Sao_Paulo', whatsappClinica })
    for (const z of ['34612345678', '34 712 34 56 78', '+34912345678']) assert.equal(de(z), 'ES', z)
    for (const z of ['34991234567', '(34) 3212-3456', '5534991234567', '553491234567', '11999998888', '55991234567', '+5534991234567']) assert.equal(de(z), 'BR', z)
    for (const z of ['34812345678', '41791234567', '351912345678', '13055551234', '123', '']) assert.equal(de(z), null, z)
    assert.equal(de('+41791234567'), 'CH')
    assert.equal(feriadoDoDia(regrasDeFeriado({ pais: 'BR', whatsappClinica: '34812345678', configuracoes: DECIDIU.configuracoes }), '2027-12-25'), null, 'sem país certo, nada fecha')
})
test('WhatsApp do sinal: sem forma cadastrada, diz que a clínica informa como pagar', () => {
    const p = { nome: 'Nuria Gil', procedimento: 'Cejas', data: '2027-01-12', horario: '11:00', duracao: 60, profissional: 'Amparo', sinal: '30 €' }
    for (const [idioma, frase] of [['pt-BR', /A clínica vai te dizer como pagar\./], ['es-ES', /La clínica te dirá cómo pagar\./], ['en-US', /The clinic will tell you how to pay\./]] as const) {
        assert.match(paraPaciente('confirmado', { ...p, idioma }), frase); assert.doesNotMatch(paraPaciente('confirmado', { ...p, idioma, comoPagar: 'Bizum 612345678' }), frase)
        assert.doesNotMatch(paraPaciente('confirmado', { ...p, idioma, sinal: '' }), frase); assert.doesNotMatch(paraPaciente('pedido', { ...p, idioma }), frase)
    }
})
test('feriado da cidade: fecha e abre de novo; o que passou sai da lista; lixo do banco não derruba', () => {
    const r = regrasDeFeriado({ ...ES, configuracoes: { feriados: { trabalho: ['2026-12-08'], fechados: [{ data: '2026-05-15', nome: 'San Isidro' }] } } })
    const f = mudarFeriado(r, '2027-01-01', { data: '2027-05-14', abre: false, nome: 'San Isidro' })
    assert.deepEqual(f, { trabalho: [], fechados: [{ data: '2027-05-14', nome: 'San Isidro' }], decidiu: false })
    assert.deepEqual(mudarFeriado({ ...r, ...f }, '2027-01-01', { data: '2027-05-14', abre: true }), { trabalho: [], fechados: [], decidiu: false })
    for (const x of [null, 'x', { feriados: 3 }, { feriados: { trabalho: 'a', decidiu: 'sim', fechados: [null, { data: 'amanhã' }] } }]) assert.deepEqual(lerFeriados(x), { trabalho: [], fechados: [], decidiu: false })
})
test('quem atende feriado: usa o horário de feriado, e ainda pode fechar um', () => {
    const regras = (extra: object): c.RegrasDaAgenda => ({ fuso: 'Europe/Madrid', semana: '09:00 às 18:00', almocoSemana: '13:00 às 14:00', atendeSabado: false, sabado: null, almocoSabado: null, atendeDomingo: false, domingo: null, almocoDomingo: null, intervalo: 0, antecedencia: 0, ausencias: [], feriados: regrasDeFeriado({ ...ES, ...extra }) })
    const livres = (r: c.RegrasDaAgenda, data: string) => c.horariosLivres({ regras: r, ocupacoes: [], data, duracao: 60, agora: 0 }), agora = c.instante('2027-01-02', 0, 'Europe/Madrid')
    const antes = regras({}); assert.ok(livres(antes, '2027-01-06').length, 'sem decisão, como era'); assert.deepEqual(c.pedeConfirmacao(antes, '2027-01-06', '10:00', 60, agora), [])
    const fecha = regras({ configuracoes: DECIDIU.configuracoes }); assert.deepEqual(livres(fecha, '2027-01-06'), []); assert.ok(livres(fecha, '2027-01-07').length)
    assert.equal(c.motivoParaNaoMarcar({ regras: fecha, ocupacoes: [], data: '2027-01-06', hora: '10:00', duracao: 60, agora }), 'feriado')
    assert.deepEqual(c.pedeConfirmacao(fecha, '2027-01-06', '10:00', 60, agora), ['feriado'], 'à mão pergunta, não proíbe')
    const abre = regras({ atendeFeriado: true, horarioFeriado: '10:00 às 13:00' }); assert.deepEqual([livres(abre, '2027-01-06')[0], livres(abre, '2027-01-06').at(-1)], ['10:00', '12:00'])
    assert.deepEqual(livres(regras({ atendeFeriado: true, configuracoes: { feriados: { fechados: [{ data: '2027-01-06', nome: '' }] } } }), '2027-01-06'), [])
})
test('como pagar o sinal: só o que a clínica cadastrou', () => {
    assert.deepEqual(formasDoSinal({ pais: 'ES', formasPagamento: {} }), [])
    assert.deepEqual(formasDoSinal({ pais: 'ES', linkPagamentoSinal: '  ' }), [])
    assert.deepEqual(formasDoSinal({ pais: 'BR', configuracoes: { chave_pix: 'aurora@exemplo.test' } }).map(f => f.dado), ['aurora@exemplo.test'])
    assert.deepEqual(formasDoSinal({ pais: 'ES', linkPagamentoSinal: 'https://pagar.exemplo.test' }), [{ nome: 'Link de pagamento', dado: 'https://pagar.exemplo.test' }])
    assert.deepEqual(formasDoSinal({ pais: 'ES', configuracoes: { chave_pix: 'aurora@exemplo.test' } }), [], 'Pix não existe na Espanha')
})
test('nome do procedimento: sugere, pergunta só se precisa, e sem resposta a cliente lê a sugestão', () => {
    assert.equal(sugerirNome('Micropigmentação de Sobrancelha', 'es'), 'Micropigmentación de cejas'); assert.equal(sugerirNome('Combo da Amparo', 'es'), null)
    assert.equal(linguaDasClientes('pt-BR', 'ES'), 'es'); assert.equal(linguaDasClientes('es-ES', 'ES'), 'es'); assert.equal(linguaDasClientes('pt-BR', 'BR'), null)
    const n = nomeParaAsClientes('Limpeza de pele', 'es', undefined); assert.deepEqual([n.leem, n.falta, n.sugestao], ['Limpieza facial', true, 'Limpieza facial'])
    assert.equal(nomeParaAsClientes('Microblading', 'es', undefined).falta, false)
    assert.equal(naLingua({ idioma: 'es-ES', configuracoes: {} }, 'es', 'procedimento:1', 'nome', 'Limpeza de pele'), 'Limpieza facial')
})
test('o rótulo diz os dias de verdade', () => {
    const t = (x: string, v: Record<string, string> = {}) => x.replace(/\{(\w+)\}/g, (_, k) => v[k])
    assert.equal(diasQueAbrem([1], 'pt-BR', t), 'Ter a sex'); assert.equal(diasQueAbrem([], 'pt-BR', t), 'Seg a sex')
    assert.equal(diasQueAbrem([2, 4], 'pt-BR', t), 'Seg, qua e sex'); assert.equal(diasQueAbrem([1, 2, 3, 4, 5], 'pt-BR', t), 'nenhum dia de semana')
})
