// Provas da rota /api/calendario (a tela da clínica) num Postgres de teste. Só roda no banco iara_prova.
// A sessão é de mentira: `quem` diz de qual clínica é a pessoa logada.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
let quem = 0
const modulo = require.resolve('next-auth')
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, children: [], paths: [], exports: { getServerSession: async () => quem ? { user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: `c${quem}@exemplo.test` } } : null } } as any
const { prisma } = require('../../lib/prisma') as typeof import('../../lib/prisma')
const { abertas } = require('../../lib/agenda/pendencias') as typeof import('../../lib/agenda/pendencias')
const rota = require('../../app/api/calendario/route') as typeof import('../../app/api/calendario/route')

const DIA = '2027-01-11' // segunda
const c = [0, 0], prof = ['', '', ''] // Ana e Bia na clínica 0; Cris na clínica 1
const chamar = async (metodo: 'POST' | 'PATCH', body: any) => {
    const r = await rota[metodo](new Request('http://localhost/api/calendario', { method: metodo, body: JSON.stringify(body) }))
    return { status: r.status, ...(await r.json()) }
}
const nova = (o: any = {}) => chamar('POST', { profissionalId: prof[0], nomePaciente: 'Rita', telefone: '41999991234', procedimento: 'Laser', data: DIA, horario: '10:00', duracao: 60, ...o })
const vista = (a: any) => ({ status: a.status, data: a.data.slice(0, 10), horario: a.horario, duracao: a.duracao, profissionalId: a.profissionalId, procedimento: a.procedimento, observacao: a.observacao })
const gravada = (id: string) => prisma.agendamento.findUniqueOrThrow({ where: { id } })

test.before(async () => {
    await prisma.agendamento.deleteMany(); await prisma.crmColuna.deleteMany(); await prisma.procedimento.deleteMany(); await prisma.profissional.deleteMany(); await prisma.clinica.deleteMany()
    for (const i of [0, 1]) c[i] = (await prisma.clinica.create({ data: { nome: `C${i}`, email: `c${i}@exemplo.test`, senha: 'x', timezone: 'America/Sao_Paulo', horarioSemana: '09:00 às 18:00', funcionalidades: '{}' } as any })).id
    for (const [i, nome, dona] of [[0, 'Ana', 0], [1, 'Bia', 0], [2, 'Cris', 1]] as const) prof[i] = (await prisma.profissional.create({ data: { clinicaId: c[dona], nome } as any })).id
})
test.after(async () => { await prisma.$disconnect() })
test.beforeEach(async () => { quem = c[0]; await prisma.agendamento.deleteMany() })

test('muda tudo de uma vez, e só o que veio', async () => {
    const a = await nova({ observacao: 'traz exame' })
    assert.equal(a.status, 'pendente'); assert.equal(a.telefone, '5541999991234')
    const r = await chamar('PATCH', { id: a.id, visto: vista(a), profissionalId: prof[1], data: '2027-01-12', horario: '15:30', duracao: 45, procedimento: 'Botox' })
    assert.equal(r.profissional.nome, 'Bia')
    const g = await gravada(a.id)
    assert.deepEqual([g.data.toISOString().slice(0, 10), g.horario, g.duracao, g.procedimento, g.observacao, g.nomePaciente, g.status], ['2027-01-12', '15:30', 45, 'Botox', 'traz exame', 'Rita', 'pendente'])
    await chamar('PATCH', { id: a.id, observacao: null })
    assert.equal((await gravada(a.id)).observacao, null)
})
test('trocar de profissional: o que ficou no Google da anterior vira aviso e pendência', async () => {
    const a = await nova()
    await prisma.agendamento.update({ where: { id: a.id }, data: { googleEventId: 'evento-antigo' } }) // sem Google ligado, não dá para apagar
    const r = await chamar('PATCH', { id: a.id, visto: vista(a), profissionalId: prof[1] })
    assert.equal(r.profissional.nome, 'Bia'); assert.match(r.aviso, /profissional anterior/)
    assert.deepEqual((await abertas(c[0])).filter(p => p.agendamentoId === a.id).flatMap(p => p.faltas), ['ficouNaAntiga'])
    assert.equal((await gravada(a.id)).googleEventId, null)
})
test('trocar o procedimento troca o preço guardado', async () => {
    await prisma.procedimento.create({ data: { clinicaId: c[0], nome: 'Botox', duracao: 30, valor: 900 } as any })
    const a = await nova({ valor: 200 })
    await chamar('PATCH', { id: a.id, observacao: 'x' }); assert.equal(Number((await gravada(a.id)).valor), 200)
    await chamar('PATCH', { id: a.id, procedimento: 'Botox' }); assert.equal(Number((await gravada(a.id)).valor), 900)
})
test('horário de outra consulta: 409 com sugestões, e nada muda', async () => {
    const a = await nova(); await nova({ horario: '14:00', telefone: '41995207444' })
    const r = await chamar('PATCH', { id: a.id, visto: vista(a), horario: '14:15', observacao: 'x' })
    assert.equal(r.status, 409); assert.equal(r.motivo, 'ocupado'); assert.ok(r.sugestoes.length)
    const g = await gravada(a.id); assert.equal(g.horario, '10:00'); assert.equal(g.observacao, null)
})
test('tela velha: quem salvou depois é avisado, em qualquer campo', async () => {
    const a = await nova()
    assert.equal((await chamar('PATCH', { id: a.id, visto: vista(a), observacao: 'da primeira' })).observacao, 'da primeira')
    const r = await chamar('PATCH', { id: a.id, visto: vista(a), observacao: 'da segunda' })
    assert.equal(r.status, 409); assert.equal((await gravada(a.id)).observacao, 'da primeira')
    const b = await nova({ horario: '16:00' })
    const juntas = await Promise.all(['A', 'B', 'C'].map(observacao => chamar('PATCH', { id: b.id, visto: vista(b), observacao })))
    assert.equal(juntas.filter(x => x.status === 409).length, 2)
})
test('uma clínica não mexe na outra, nem empresta profissional', async () => {
    const a = await nova()
    assert.equal((await chamar('PATCH', { id: a.id, profissionalId: prof[2] })).status, 404)
    assert.equal((await nova({ profissionalId: prof[2] })).status, 404)
    quem = c[1]; assert.equal((await chamar('PATCH', { id: a.id, horario: '11:00' })).status, 404)
    quem = 0; assert.equal((await chamar('PATCH', { id: a.id, horario: '11:00' })).status, 401)
    const g = await gravada(a.id); assert.equal(g.horario, '10:00'); assert.equal(g.profissionalId, prof[0])
})
test('telefone inválido não entra; dia fechado e passado só com o sim', async () => {
    for (const telefone of ['123', '99999-1234', 'não tem']) assert.equal((await nova({ telefone })).status, 400, telefone)
    for (const [data, motivo] of [['2027-01-17', 'fechado'], ['2020-01-06', 'passado']]) {
        const r = await nova({ data }); assert.equal(r.status, 409); assert.equal(r.precisaConfirmar, true); assert.equal(r.motivo, motivo)
        assert.equal((await nova({ data, confirmado: true })).status, 'pendente')
    }
    assert.equal(await prisma.agendamento.count(), 2)
})
test('data, hora e duração tortas dão erro, não valor inventado', async () => {
    const a = await nova()
    for (const o of [{ data: 'amanhã' }, { horario: '25:00' }, { duracao: 0 }, { duracao: 'x' }]) assert.equal((await chamar('PATCH', { id: a.id, ...o })).status, 400, JSON.stringify(o))
})
test('mudar só a situação continua como era; desmarcada não troca de horário', async () => {
    const a = await nova()
    assert.equal((await chamar('PATCH', { id: a.id, status: 'confirmado', visto: { status: 'pendente', data: DIA, horario: '10:00' } })).status, 'confirmado')
    assert.equal((await chamar('PATCH', { id: a.id, status: 'cancelado' })).status, 'cancelado')
    assert.equal((await chamar('PATCH', { id: a.id, horario: '11:00' })).status, 409)
    await nova({ telefone: '41995207444' })
    assert.equal((await chamar('PATCH', { id: a.id, status: 'confirmado' })).motivo, 'ocupado')
})
