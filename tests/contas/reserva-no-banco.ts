// Provas da reserva num Postgres de teste, com gente inventada. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
import { prisma } from '../../lib/prisma'
import { marcar, remarcar } from '../../lib/agenda/reserva'
import { getAgendaContext, lerMarcador, marcarDaResposta } from '../../lib/engine/calendar'
import { abertas, anotar, quemE, resolver } from '../../lib/agenda/pendencias'
import { depoisDaPaciente } from '../../lib/agenda/depois'

const DIA = '2027-01-11' // segunda
let clinicaId = 0, prof = '', clinica: any
const novo = (o: any = {}) => ({ porta: 'pagina' as const, profissionalId: prof, data: DIA, horario: '10:00', duracao: 60, nomePaciente: 'Teste', telefone: '5511900000001', procedimento: 'Limpeza de Pele', origem: 'link_publico', status: 'confirmado' as const, ...o })
const limpar = async () => {
    await prisma.agendamento.deleteMany({ where: { clinicaId } })
    for (const p of await abertas(clinicaId)) await resolver(clinicaId, p.id)
}
const faltas = async () => (await abertas(clinicaId)).flatMap(p => p.faltas)

test.before(async () => {
    await prisma.agendamento.deleteMany(); await prisma.crmColuna.deleteMany(); await prisma.procedimento.deleteMany(); await prisma.profissional.deleteMany(); await prisma.clinica.deleteMany()
    clinica = await prisma.clinica.create({ data: { nome: 'Clínica Teste', nomeClinica: 'Clínica Teste', email: 'teste@exemplo.test', senha: 'x', timezone: 'America/Sao_Paulo', horarioSemana: '09:00 às 18:00', almocoSemana: '12:00 às 13:00', intervaloAtendimento: 15, funcionalidades: '{}' } as any })
    clinicaId = clinica.id
    prof = (await prisma.profissional.create({ data: { clinicaId, nome: 'Ana', isDono: true } as any })).id
    await prisma.procedimento.create({ data: { clinicaId, nome: 'Limpeza de Pele', duracao: 90, valor: 200 } as any })
})
test.after(async () => { await prisma.$disconnect() })
test.beforeEach(limpar)

test('12 pessoas confirmam o mesmo horário juntas: só uma leva', async () => {
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => marcar(novo({ telefone: `55119000001${i}` }))))
    assert.equal(r.filter(x => x.ok).length, 1)
    assert.equal(await prisma.agendamento.count({ where: { clinicaId } }), 1)
    const perdeu = r.find(x => !x.ok) as any
    assert.equal(perdeu.motivo, 'ocupado'); assert.ok(perdeu.sugestoes.length > 0)
})
test('dois toques da mesma pessoa: uma consulta', async () => {
    const r = await Promise.all([marcar(novo()), marcar(novo())]) as any[]
    assert.ok(r.every(x => x.ok)); assert.equal(r[0].agendamento.id, r[1].agendamento.id)
})
test('duração e intervalo contam', async () => {
    await marcar(novo())
    for (const h of ['10:30', '11:00', '09:30']) assert.equal((await marcar(novo({ horario: h, telefone: '551190' }))).ok, false, h)
    assert.equal((await marcar(novo({ horario: '13:00', telefone: '551190' }))).ok, true)
})
test('mudar de hora mantém a situação e libera a antiga', async () => {
    const a = await marcar(novo({ status: 'pendente' })) as any
    const m = await remarcar('pagina', a.agendamento.id, { data: DIA, horario: '14:00' }) as any
    assert.equal(m.ok, true); assert.equal(m.agendamento.status, 'pendente')
    assert.equal((await marcar(novo({ telefone: '551190' }))).ok, true)
    assert.equal((await remarcar('pagina', a.agendamento.id, { data: DIA, horario: '10:00' })).ok, false)
})
test('IARA marca com a duração do cadastro, e troca em vez de duplicar', async () => {
    const r = await marcarDaResposta(clinicaId, `Confirmado! [AGENDAR:limpeza de pele|${DIA}|10:00|30]`, clinica, 'Bia', '5511900000002')
    assert.equal(r.criados.length, 1); assert.equal(r.criados[0].duracao, 90)
    assert.ok(!r.texto.includes('[AGENDAR')); assert.ok(r.texto.includes('/api/calendario/ics?id='))
    const t = await marcarDaResposta(clinicaId, `Mudei! [AGENDAR:Limpeza de Pele|${DIA}|15:00|90]`, clinica, 'Bia', '5511900000002')
    assert.equal(t.criados.length, 1)
    const todos = await prisma.agendamento.findMany({ where: { clinicaId }, orderBy: { createdAt: 'asc' } })
    assert.deepEqual(todos.map(x => x.status), ['reagendado', 'confirmado'])
})
test('IARA combinou horário ocupado: a cliente não recebe "confirmado"', async () => {
    await marcar(novo())
    const r = await marcarDaResposta(clinicaId, `Seu horário está confirmado! [AGENDAR:Limpeza de Pele|${DIA}|10:00|90]`, clinica, 'Bia', '5511900000002')
    assert.equal(r.criados.length, 0); assert.ok(!/confirmado/i.test(r.texto)); console.log(r.texto)
})
test('IARA não confirma pedido que a clínica ainda não aprovou', async () => {
    await marcar(novo({ status: 'pendente', duracao: 90, telefone: '5511900000002' }))
    await marcarDaResposta(clinicaId, `Ok [AGENDAR:Limpeza de Pele|${DIA}|10:00|90]`, clinica, 'Bia', '5511900000002')
    assert.deepEqual((await prisma.agendamento.findMany({ where: { clinicaId } })).map(x => x.status), ['pendente'])
})
test('simulador não ocupa nem mexe no que é de verdade', async () => {
    await marcar(novo({ telefone: 'simulador' }))
    await marcarDaResposta(clinicaId, `[AGENDAR:Limpeza de Pele|${DIA}|15:00|90]`, clinica, 'Teste', 'simulador', { origem: 'simulador' })
    assert.equal((await marcar(novo({ horario: '15:00', telefone: '551190' }))).ok, true)
    assert.equal(await prisma.agendamento.count({ where: { clinicaId, origem: 'link_publico', status: 'confirmado' } }), 2)
})
test('painel pode fora do expediente, nunca em cima de outra', async () => {
    assert.equal((await marcar(novo({ porta: 'painel', horario: '20:00' }))).ok, true)
    assert.equal((await marcar(novo({ porta: 'painel', horario: '20:30', telefone: '551190' }))).ok, false)
})
test('o que a IARA lê', async () => {
    await marcar(novo({ data: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), porta: 'painel', telefone: '5511900000002' }))
    const t = await getAgendaContext(clinicaId, clinica, undefined, '5511900000002')
    assert.ok(t!.includes('JÁ TEM MARCADO')); console.log(t!.slice(0, 1500))
})

test('troca tira só a consulta apontada, e nome parecido não conta', async () => {
    const tel = '5511900000003'
    const um = await marcar(novo({ telefone: tel, porta: 'painel', procedimento: 'Laser', horario: '08:00' })) as any
    const dois = await marcar(novo({ telefone: tel, porta: 'painel', procedimento: 'Laser', horario: '13:00' })) as any
    await marcar(novo({ telefone: tel, porta: 'painel', procedimento: 'Laser capilar', horario: '16:00' }))
    const r = await marcarDaResposta(clinicaId, `Mudei! [AGENDAR:Laser|${DIA}|10:00|60|TROCA:${um.agendamento.id.slice(-8)}]`, clinica, 'Bia', tel)
    assert.equal(r.criados.length, 1)
    const st = async (id: string) => (await prisma.agendamento.findUniqueOrThrow({ where: { id } })).status
    assert.equal(await st(um.agendamento.id), 'reagendado'); assert.equal(await st(dois.agendamento.id), 'confirmado')
    assert.equal(await prisma.agendamento.count({ where: { clinicaId, status: 'confirmado' } }), 3)
})
test('duas sessões e nenhuma apontada: ficam todas, e a clínica é avisada; NOVA não avisa', async () => {
    const tel = '5511900000004'
    await marcar(novo({ telefone: tel, porta: 'painel', procedimento: 'Laser', horario: '08:00' })); await marcar(novo({ telefone: tel, porta: 'painel', procedimento: 'Laser', horario: '13:00' }))
    await marcarDaResposta(clinicaId, `Ok [AGENDAR:Laser|${DIA}|10:00|60]`, clinica, 'Bia', tel)
    assert.equal(await prisma.agendamento.count({ where: { clinicaId, status: 'confirmado' } }), 3); assert.deepEqual(await faltas(), ['outras'])
    await limpar()
    await marcar(novo({ telefone: tel, porta: 'painel', procedimento: 'Laser', horario: '08:00' }))
    await marcarDaResposta(clinicaId, `Ok [AGENDAR:Laser|${DIA}|10:00|60|NOVA]`, clinica, 'Bia', tel)
    assert.equal(await prisma.agendamento.count({ where: { clinicaId, status: 'confirmado' } }), 2); assert.deepEqual(await faltas(), [])
})
test('mudar pela conversa não aprova o pedido do aplicativo nem perde o sinal', async () => {
    const tel = '5511900000005'
    const a = await marcar(novo({ telefone: tel, procedimento: 'Limpeza de Pele', status: 'pendente', origem: 'link_publico', pixPago: true, valor: 200 })) as any
    const r = await marcarDaResposta(clinicaId, `Seu horário está confirmado! [AGENDAR:Limpeza de Pele|${DIA}|15:00|90|TROCA:${a.agendamento.id.slice(-8)}]`, clinica, 'Bia', tel)
    assert.equal(r.criados[0].status, 'pendente'); assert.equal(r.criados[0].origem, 'link_publico'); assert.equal(r.criados[0].pixPago, true); assert.equal(Number(r.criados[0].valor), 200)
    assert.ok(!r.texto.includes('Seu horário está confirmado!')); console.log(r.texto)
})
test('marcador torto: conserta o que dá, e o resto vira recado para a clínica', async () => {
    assert.deepEqual([lerMarcador('Botox|30/12/2026|15h|60')].map(p => [p.valido, p.data, p.horario]), [[true, '2026-12-30', '15:00']])
    const r = await marcarDaResposta(clinicaId, 'Está confirmado! [AGENDAR:Botox|semana que vem|de tarde|60]', clinica, 'Bia', '5511900000006')
    assert.equal(r.criados.length, 0); assert.ok(!r.texto.includes('[')); assert.ok(!/confirmado/i.test(r.texto)); assert.deepEqual(await faltas(), ['naoMarquei'])
    const aberto = await marcarDaResposta(clinicaId, `Certo! [AGENDAR:Limpeza de Pele|${DIA}|10:00|90`, clinica, 'Bia', '5511900000006')
    assert.equal(aberto.criados.length, 1); assert.ok(!aberto.texto.includes('AGENDAR'))
})
test('no painel vale a duração que a doutora escolheu', async () => {
    const r = await marcarDaResposta(clinicaId, `[AGENDAR:Limpeza de Pele|${DIA}|10:00|45]`, clinica, 'Bia', '5511900000007', { porta: 'painel' } as any)
    assert.equal(r.criados[0].duracao, 45)
})
test('mudar × desmarcar ao mesmo tempo: nunca volta à vida', async () => {
    for (let i = 0; i < 6; i++) {
        await limpar()
        const a = await marcar(novo()) as any, id = a.agendamento.id
        const [m, c] = await Promise.all([
            remarcar('pagina', id, { data: DIA, horario: '14:00' }),
            prisma.agendamento.updateMany({ where: { id, status: { in: ['pendente', 'confirmado'] } }, data: { status: 'cancelado' } }),
        ])
        const fim = await prisma.agendamento.findUniqueOrThrow({ where: { id } })
        assert.equal(c.count, 1); assert.equal(fim.status, 'cancelado', `rodada ${i}, mudou=${m.ok}`)
    }
})
test('WhatsApp desligado: a clínica vê no painel, e uma clínica não resolve a da outra', async () => {
    const a = await marcar(novo({ status: 'confirmado' })) as any
    await depoisDaPaciente('confirmado', a.agendamento)
    const [p] = await abertas(clinicaId)
    assert.ok(p.faltas.includes('naoAvisei'), String(p?.faltas))
    assert.equal(await resolver(clinicaId + 1, p.id), false); assert.equal(await resolver(clinicaId, p.id), true)
    assert.equal((await abertas(clinicaId)).length, 0)
})
test('a sessão de hoje que já aconteceu não sai da agenda quando ela marca a próxima', async () => {
    const tel = '5511900000011', hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10) // São Paulo
    const feita = await prisma.agendamento.create({ data: { clinicaId, profissionalId: prof, nomePaciente: 'Bia', telefone: tel, procedimento: 'Laser', data: new Date(`${hoje}T00:00:00Z`), horario: '00:00', duracao: 30, status: 'confirmado', origem: 'painel', updatedAt: new Date() } as any })
    const r = await marcarDaResposta(clinicaId, `Marcado! [AGENDAR:Laser|${DIA}|10:00|60]`, clinica, 'Bia', tel)
    assert.equal(r.criados.length, 1); assert.deepEqual(await faltas(), ['outras'])
    assert.equal((await prisma.agendamento.findUniqueOrThrow({ where: { id: feita.id } })).status, 'confirmado')
    // Faltou hoje e pediu outro dia: a próxima sessão, já marcada, também fica.
    await marcarDaResposta(clinicaId, `Ok! [AGENDAR:Laser|${DIA}|15:00|60]`, clinica, 'Bia', tel)
    assert.equal(await prisma.agendamento.count({ where: { clinicaId, status: 'confirmado' } }), 3)
    // Código de uma consulta futura continua trocando só ela.
    await marcarDaResposta(clinicaId, `Mudei! [AGENDAR:Laser|${DIA}|17:00|60|TROCA:${r.criados[0].id.slice(-8)}]`, clinica, 'Bia', tel)
    assert.equal((await prisma.agendamento.findUniqueOrThrow({ where: { id: r.criados[0].id } })).status, 'reagendado')
})
test('três falhas do mesmo horário viram uma linha, e a que chega depois não some junto', async () => {
    const m = await marcar(novo({ porta: 'painel' })) as any
    await anotar(quemE(m.agendamento), ['naoAvisei']); await anotar(quemE(m.agendamento), ['naoGravei', 'naoAvisei'])
    const vista = await abertas(clinicaId)
    assert.equal(vista.length, 1); assert.deepEqual([...vista[0].faltas].sort(), ['naoAvisei', 'naoGravei'])
    await anotar(quemE(m.agendamento), ['clinicaNaoSoube'])
    assert.equal(await resolver(clinicaId, vista[0].id), true)
    assert.deepEqual(await faltas(), ['clinicaNaoSoube'])
})
test('mudar no painel: não bate com ela mesma, bate com as outras', async () => {
    const a = (await marcar(novo({ porta: 'painel' })) as any).agendamento
    await marcar(novo({ porta: 'painel', horario: '14:00', telefone: '551190' }))
    const r = await remarcar('painel', a.id, { data: DIA, horario: '10:15', duracao: 90 }, { observacao: 'sala 2', procedimento: 'Laser' }, a) as any
    assert.equal(r.ok, true); assert.equal(r.agendamento.duracao, 90); assert.equal(r.agendamento.procedimento, 'Laser'); assert.equal(r.agendamento.observacao, 'sala 2')
    const b = await remarcar('painel', a.id, { data: DIA, horario: '13:30' }) as any
    assert.equal(b.motivo, 'ocupado'); assert.ok(b.sugestoes.length > 0)
})
test('duas pessoas mudando a mesma consulta: a segunda é avisada, não grava por cima', async () => {
    const a = (await marcar(novo({ porta: 'painel' })) as any).agendamento
    const r = await Promise.all(['14:00', '15:00', '16:00'].map(horario => remarcar('painel', a.id, { data: DIA, horario }, {}, a))) as any[]
    assert.equal(r.filter(x => x.ok).length, 1); assert.deepEqual(r.filter(x => !x.ok).map(x => x.motivo), ['mudou', 'mudou'])
    // Outra pessoa trocou só a observação: também conta.
    const vista = await prisma.agendamento.findUniqueOrThrow({ where: { id: a.id } })
    await prisma.agendamento.update({ where: { id: a.id }, data: { observacao: 'nova' } })
    assert.equal((await remarcar('painel', a.id, { data: DIA, horario: '17:00' }, {}, vista) as any).motivo, 'mudou')
})
test('trocar de profissional confere a agenda da nova, solta o compromisso antigo e não sai da clínica', async () => {
    const bia = (await prisma.profissional.create({ data: { clinicaId, nome: 'Bia' } as any })).id
    const fora = await prisma.clinica.create({ data: { nome: 'Outra', email: 'outra@exemplo.test', senha: 'x', funcionalidades: '{}' } as any })
    const deFora = (await prisma.profissional.create({ data: { clinicaId: fora.id, nome: 'De fora' } as any })).id
    const criada = (await marcar(novo({ porta: 'painel' })) as any).agendamento
    const a = await prisma.agendamento.update({ where: { id: criada.id }, data: { googleEventId: 'evento-antigo' } })
    const ocupa = (await marcar(novo({ porta: 'painel', profissionalId: bia, telefone: '551190' })) as any).agendamento
    assert.equal((await remarcar('painel', a.id, { data: DIA, horario: '10:00', profissionalId: bia }, {}, a) as any).motivo, 'ocupado')
    assert.equal((await remarcar('painel', a.id, { data: DIA, horario: '15:00', profissionalId: deFora }, {}, a) as any).motivo, 'profissional')
    // As duas trocam de lugar ao mesmo tempo: ninguém trava esperando a outra.
    const r = await Promise.all([remarcar('painel', a.id, { data: DIA, horario: '15:00', profissionalId: bia }, {}, a), remarcar('painel', ocupa.id, { data: DIA, horario: '15:00', profissionalId: prof })]) as any[]
    assert.deepEqual(r.map(x => x.ok), [true, true])
    assert.equal(r[0].agendamento.profissionalId, bia); assert.equal(r[0].agendamento.googleEventId, null)
})
test('mudou o dia: os lembretes saem de novo; mudou só a duração: não', async () => {
    const a = (await marcar(novo({ porta: 'painel' })) as any).agendamento
    const guardados = async () => { const { lembretes, lembretes_2h, outra } = (await prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId } })).configuracoes as any; return { lembretes, lembretes_2h, outra } }
    await prisma.clinica.update({ where: { id: clinicaId }, data: { configuracoes: { lembretes: [a.id, 'outro'], lembretes_2h: [a.id], outra: 'fica' } } })
    await remarcar('painel', a.id, { data: DIA, horario: '10:00', duracao: 30 })
    assert.deepEqual(await guardados(), { lembretes: [a.id, 'outro'], lembretes_2h: [a.id], outra: 'fica' })
    assert.equal((await remarcar('painel', a.id, { data: '2027-01-12', horario: '10:00' })).ok, true)
    assert.deepEqual(await guardados(), { lembretes: ['outro'], lembretes_2h: [], outra: 'fica' })
})
test('dia fechado e passado: pergunta antes, e grava depois do sim', async () => {
    const domingo = '2027-01-17'
    const r = await marcar(novo({ porta: 'painel', data: domingo, aceitas: [] })) as any
    assert.deepEqual(r.perguntas.map((p: any) => p.chave), ['fechado']); assert.equal(r.motivo, 'fechado'); assert.equal(await prisma.agendamento.count({ where: { clinicaId } }), 0)
    const a = (await marcar(novo({ porta: 'painel', data: domingo })) as any).agendamento
    assert.equal((await remarcar('painel', a.id, { data: domingo, horario: '10:00', duracao: 30, aceitas: [] })).ok, true, 'só a duração não pergunta')
    assert.equal((await remarcar('painel', a.id, { data: '2020-01-06', horario: '10:00', aceitas: [] }) as any).motivo, 'passado')
    assert.equal((await remarcar('painel', a.id, { data: '2020-01-06', horario: '10:00' })).ok, true)
})
