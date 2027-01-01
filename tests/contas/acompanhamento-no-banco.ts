// O disparo do acompanhamento num Postgres de teste, com gente inventada e WhatsApp de mentira. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { Prisma } from '@prisma/client'
import type { AddressInfo } from 'node:net'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
type Saiu = { numero: string; texto: string }
const saiu: Saiu[] = []
// O que o WhatsApp de mentira responde, na ordem; vazio = aceita. 'cai' = recebe e fecha sem responder.
let respostas: (number | 'cai')[] = [], noMeio: (() => Promise<unknown>) | null = null
const zap = http.createServer((q, r) => { let t = ''; q.on('data', d => { t += d }); q.on('end', async () => { const j = JSON.parse(t || '{}'), como = respostas.shift(); const f = noMeio; noMeio = null; await f?.(); if (como === 'cai') { saiu.push({ numero: j.number, texto: j.text }); q.socket.destroy(); return } if (como) { r.statusCode = como; r.end('{"error":"recusado"}'); return } saiu.push({ numero: j.number, texto: j.text }); r.setHeader('content-type', 'application/json'); r.end('{"key":{"id":"x"}}') }) })
let GET: any, prisma: any, clinicaId = 0, profissionalId = ''
const FUSO = 'Europe/Madrid'
const aqui = (min: number) => { const [data, horario] = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO, dateStyle: 'short', timeStyle: 'short' }).format(new Date(agora.getTime() + min * 60e3)).split(' '); return { data: new Date(`${data}T00:00:00Z`), horario } }
const agora = new Date('2027-01-14T11:00:00Z') // meio-dia em Madri
const horas = (n: number) => n * 60, dias = (n: number) => n * 1440
const consulta = (nome: string, min: number, status = 'confirmado', mais = {}) => prisma.agendamento.create({ data: { clinicaId, profissionalId, nomePaciente: nome, telefone: '34600' + String(100000 + saiuNumero++), procedimento: 'Limpeza', duracao: 60, status, ...aqui(min), ...mais } })
let saiuNumero = 0
const disparar = async () => { saiu.length = 0; const r = await GET({ nextUrl: new URL('http://x/?secret=segredo') }); return { ...(await r.json()), nomes: saiu.map(s => s.texto.split(' ')[0]).sort() } }

test.before(async () => {
    await new Promise<void>(ok => zap.listen(0, '127.0.0.1', ok))
    process.env.CRON_SECRET = 'segredo'; process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(zap.address() as AddressInfo).port}`; process.env.EVOLUTION_API_KEY = 'x'
    ;({ prisma } = await import('../../lib/prisma')); ({ GET } = await import('../../app/api/cron/follow-up/route'))
    ;(await import('../../lib/ritmo')).ritmo.pausa = () => 0
    test.mock.timers.enable({ apis: ['Date'], now: agora })
    // Semear de novo recomeça os números das clínicas, e as regras das apagadas ficariam para as novas.
    await prisma.followUpConfig.deleteMany({ where: { clinicaId: { notIn: (await prisma.clinica.findMany({ select: { id: true } })).map((c: any) => c.id) } } })
    await prisma.clinica.updateMany({ data: { evolutionInstance: null } })
    const c = await prisma.clinica.create({ data: { nome: 'Prova', nomeClinica: 'Prova', email: `acomp${Math.random()}@exemplo.test`, senha: 'x', timezone: FUSO, status: 'ativo', nivel: 2, evolutionInstance: 'prova-acomp' } as any })
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS instancias_clinica (id SERIAL PRIMARY KEY, user_id INT, evolution_instance TEXT, status_conexao TEXT)` // tabela antiga, fora do schema do Prisma
    await prisma.$executeRawUnsafe(`DELETE FROM instancias_clinica WHERE user_id = $1`, c.id) // sobra de uma clínica apagada que tinha este número
    await (await import('../../lib/agenda/pendencias')).abertas(c.id); await prisma.$executeRawUnsafe(`DELETE FROM agenda_pendencias WHERE clinica_id = $1`, c.id) // idem
    clinicaId = c.id; profissionalId = (await prisma.profissional.create({ data: { clinicaId, nome: 'Ana', isDono: true } as any })).id
})
test.after(async () => { zap.close(); await prisma.$disconnect() })
test.beforeEach(async () => {
    respostas = []; noMeio = null
    await prisma.agendamento.deleteMany({ where: { clinicaId } }); await prisma.followUpConfig.deleteMany({ where: { clinicaId } })
    await prisma.clinica.update({ where: { id: clinicaId }, data: { configuracoes: { acompanhamentoDesde: '2020-01-01T00:00:00.000Z' }, blacklist: null } })
    await prisma.$executeRaw`DELETE FROM historico_conversas WHERE user_id = ${clinicaId}`
})
const regra = (tipo: string, mais = {}) => prisma.followUpConfig.create({ data: { clinicaId, tipo, ativo: true, mensagem: '{nome_cliente} oi', ...mais } })

test('depois do atendimento: só quem passou do tempo escolhido, uma vez só', async () => {
    await regra('pos_24h', { horasDelay: 48 })
    await consulta('Certa', -horas(50), 'realizado'); await consulta('Cedo', -horas(30), 'realizado'); await consulta('Velha', -dias(9), 'realizado'); await consulta('Sem-marcar', -horas(50))
    const r = await disparar(); assert.deepEqual(r.nomes, ['Certa']); assert.equal(r.erros, 0)
    assert.deepEqual((await disparar()).nomes, [], 'de novo não manda')
})
test('mudou o tempo, muda quem recebe', async () => {
    await consulta('Cedo', -horas(30), 'realizado')
    await regra('pos_24h', { horasDelay: 48 }); assert.deepEqual((await disparar()).nomes, [])
    await prisma.followUpConfig.updateMany({ where: { clinicaId }, data: { horasDelay: 24 } }); assert.deepEqual((await disparar()).nomes, ['Cedo'])
})
test('lembrete do dia: hoje sim; amanhã, atendida e bloqueada não', async () => {
    await regra('lembrete_dia', { horasDelay: 9 })
    await consulta('Hoje', horas(5)); await consulta('Amanha', horas(26)); await consulta('Passou', -horas(2)); await consulta('Bloqueada', horas(4), 'confirmado', { telefone: '34611222333' })
    await prisma.clinica.update({ where: { id: clinicaId }, data: { blacklist: '34611222333' } })
    assert.deepEqual((await disparar()).nomes, ['Hoje'])
})
test('retornos em dias, cada um com o seu', async () => {
    await regra('retorno_30d', { diasDelay: 20 }); await regra('pos_3meses', { diasDelay: 60 })
    await consulta('Vinte', -dias(20), 'realizado'); await consulta('Trinta', -dias(30), 'realizado'); await consulta('Sessenta', -dias(60), 'realizado')
    assert.deepEqual((await disparar()).nomes, ['Sessenta', 'Vinte'])
})
test('horário estragado conta como erro e não segura as outras', async () => {
    await regra('lembrete_dia'); await consulta('Boa', horas(5)); await consulta('Ruim', horas(5), 'confirmado', { horario: 'tarde' })
    const r = await disparar(); assert.deepEqual(r.nomes, ['Boa']); assert.equal(r.erros, 1)
})
test('WhatsApp desligado: ninguém recebe e ninguém é dado como enviado', async () => {
    await regra('lembrete_dia'); await consulta('Boa', horas(5))
    await prisma.$executeRawUnsafe(`INSERT INTO instancias_clinica (user_id, evolution_instance, status_conexao) VALUES ($1,'prova-acomp','desconectado')`, clinicaId)
    assert.deepEqual((await disparar()).nomes, []); await prisma.$executeRawUnsafe(`UPDATE instancias_clinica SET status_conexao='conectado' WHERE user_id=$1`, clinicaId)
    assert.deepEqual((await disparar()).nomes, ['Boa'])
})
test('erro numa clínica não derruba a seguinte, e duas varreduras juntas não mandam em dobro', async () => {
    const quebrada = await prisma.clinica.create({ data: { nome: 'Quebrada', nomeClinica: 'Quebrada', email: `q${Math.random()}@exemplo.test`, senha: 'x', timezone: FUSO, status: 'ativo', nivel: 2, evolutionInstance: 'prova-quebrada', configuracoes: { lembretesDia: 5, acompanhamentoDesde: '2020-01-01T00:00:00.000Z' } } as any })
    const p = await prisma.profissional.create({ data: { clinicaId: quebrada.id, nome: 'Bia', isDono: true } as any })
    await prisma.followUpConfig.create({ data: { clinicaId: quebrada.id, tipo: 'lembrete_dia', ativo: true, mensagem: 'x' } })
    await prisma.agendamento.create({ data: { clinicaId: quebrada.id, profissionalId: p.id, nomePaciente: 'Q', telefone: '34600999999', procedimento: 'L', duracao: 60, status: 'confirmado', ...aqui(horas(5)) } })
    await prisma.clinica.update({ where: { id: clinicaId }, data: { configuracoes: Prisma.DbNull } })
    await regra('lembrete_dia', { horasDelay: 12 }); await consulta('Boa', horas(5)); await consulta('Outra', horas(6)) // vence agora: na estreia ainda não é atraso
    saiu.length = 0; const url = { nextUrl: new URL('http://x/?secret=segredo') }
    const [a, b] = await Promise.all([GET(url), GET(url)].map(async r => (await r).json()))
    assert.equal(saiu.length, 2); assert.equal(a.erros, 1); assert.equal(b.ocupado, true)
    assert.deepEqual((await disparar()).nomes, [], 'as duas ficaram guardadas mesmo com a clínica sem configurações')
    await prisma.agendamento.deleteMany({ where: { clinicaId: quebrada.id } }); await prisma.profissional.deleteMany({ where: { clinicaId: quebrada.id } }); await prisma.clinica.delete({ where: { id: quebrada.id } })
})
test('estreia no banco de verdade: atrasado não sai, novo sai uma vez, e o resto das configurações fica', async () => {
    const antes = { mensagens: { oi: 'á' }, lista: [1] }
    for (const [i, guardado] of [antes, Prisma.DbNull, Prisma.JsonNull].entries()) {
        const c = await prisma.clinica.create({ data: { nome: 'Estreia', nomeClinica: 'Estreia', email: `e${i}${Math.random()}@exemplo.test`, senha: 'x', timezone: FUSO, status: 'ativo', nivel: 2, evolutionInstance: 'prova-estreia', configuracoes: guardado } as any })
        const p = await prisma.profissional.create({ data: { clinicaId: c.id, nome: 'Bia', isDono: true } as any })
        await prisma.followUpConfig.create({ data: { clinicaId: c.id, tipo: 'pos_24h', ativo: true, mensagem: '{nome_cliente} oi', horasDelay: 24 } })
        const velho = { createdAt: new Date('2027-01-01T00:00:00Z'), clinicaId: c.id, profissionalId: p.id }
        await consulta('Atrasada', -horas(27), 'realizado', velho); await consulta('Nova', -horas(23), 'realizado', velho)
        assert.deepEqual((await disparar()).nomes, [], `caso ${i}`)
        const gravou = (await prisma.clinica.findUnique({ where: { id: c.id } })).configuracoes
        assert.deepEqual(gravou, { ...(i ? {} : antes), acompanhamentoDesde: agora.toISOString(), acompanhamentoUltima: agora.toISOString() })
        test.mock.timers.setTime(agora.getTime() + 3 * 3600e3)
        assert.deepEqual((await disparar()).nomes, ['Nova'], `caso ${i}`); assert.deepEqual((await disparar()).nomes, [], `caso ${i}: de novo não`)
        test.mock.timers.setTime(agora.getTime())
        await prisma.agendamento.deleteMany({ where: { clinicaId: c.id } }); await prisma.profissional.deleteMany({ where: { clinicaId: c.id } }); await prisma.clinica.delete({ where: { id: c.id } })
    }
})
test('ficha: agenda com cliente sugerida não dispara; IARA e link sim. Origem nula não existe no banco', async () => {
    const pessoa = async () => (await prisma.contato.create({ data: { clinicaId, nome: 'Ana', telefone: '3460077' + String(1000 + saiuNumero++) } as any })).id // cada horário com a sua: a mesma ficha não vai duas vezes para a mesma pessoa
    await prisma.modeloAnamnese.create({ data: { clinicaId, titulo: 'F', perguntas: [], mensagemEnvio: '{nome_cliente} {link_anamnese}' } as any })
    await regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}', horasDelay: 48 })
    for (const [nome, origem] of [['Ana-da-agenda', 'painel'], ['Ana', 'whatsapp'], ['ANA', 'link_publico'], ['Ana-da-prova', 'simulador']]) await consulta(nome, horas(24), 'confirmado', { origem, contatoId: await pessoa() })
    assert.deepEqual((await disparar()).nomes, ['ANA', 'Ana'])
    const [coluna] = await prisma.$queryRaw`SELECT is_nullable, column_default FROM information_schema.columns WHERE table_name = 'agendamentos_v2' AND column_name = 'origem'` as any[]
    assert.equal(coluna.is_nullable, 'NO'); assert.match(coluna.column_default, /painel/)
})
const guardado = async () => (await prisma.clinica.findUnique({ where: { id: clinicaId } })).configuracoes
const abertasDaqui = async () => (await import('../../lib/agenda/pendencias')).abertas(clinicaId)
test('marca antes de enviar: na hora em que o WhatsApp recebe, já está guardado; recusa desmarca e tenta de novo; o resto do JSON fica', async () => {
    await prisma.clinica.update({ where: { id: clinicaId }, data: { configuracoes: { acompanhamentoDesde: '2020-01-01T00:00:00.000Z', mensagens: { oi: 'á' }, lembretesDia: ['velho'], lembretes_2h: ['outro'] } } })
    await regra('lembrete_dia', { horasDelay: 9 }); const a = await consulta('Ana', horas(5))
    let vi: any; noMeio = async () => { vi = await guardado(); await prisma.$executeRaw`UPDATE users SET configuracoes = jsonb_set(configuracoes::jsonb, '{corNova}', '"azul"') WHERE id = ${clinicaId}` }; respostas = [400]
    const r = await disparar(); assert.deepEqual([r.nomes, r.erros], [[], 1]); assert.deepEqual([vi.lembretesDia, vi.lembretes_2h], [['velho', a.id], ['outro', a.id]])
    const base = { acompanhamentoDesde: '2020-01-01T00:00:00.000Z', acompanhamentoUltima: agora.toISOString(), mensagens: { oi: 'á' }, corNova: 'azul' }
    assert.deepEqual(await guardado(), { ...base, lembretesDia: ['velho'], lembretes_2h: ['outro'] })
    assert.deepEqual((await disparar()).nomes, ['Ana']); assert.deepEqual((await disparar()).nomes, []); assert.deepEqual(await guardado(), { ...base, lembretesDia: ['velho', a.id], lembretes_2h: ['outro', a.id] })
})
test('WhatsApp caiu no meio ou respondeu 500: não repete, fica escrito, e as outras esperam a próxima varredura', async () => {
    await regra('retorno_30d', { diasDelay: 20 })
    for (const como of ['cai', 500] as const) {
        await prisma.agendamento.deleteMany({ where: { clinicaId } }); const a = await consulta('Ana', -dias(20), 'realizado'), b = await consulta('Bia', -dias(20), 'realizado')
        respostas = [como]; const r = await disparar(); assert.deepEqual([r.enviados, r.erros], [0, 1])
        const marcada = (await guardado()).retornosEnviados.retorno_30d.at(-1); assert.ok([a.id, b.id].includes(marcada))
        assert.deepEqual((await abertasDaqui()).filter((p: any) => p.agendamentoId === marcada).map((p: any) => p.faltas), [['talvezNaoSaiu']])
        assert.deepEqual((await disparar()).nomes, [marcada === a.id ? 'Bia' : 'Ana']); assert.deepEqual((await disparar()).nomes, [])
    }
})
test('trocou de horário no meio da varredura: o velho não sai, a marca da troca não é desfeita, e o novo sai', async () => {
    const { reservarEnvio, desfazerEnvio, acrescentarEnviado } = await import('../../lib/listas-de-envio')
    await regra('lembrete_dia', { horasDelay: 9 }); const a = await consulta('Ana', horas(5)), b = await consulta('Bia', horas(5)), outro = aqui(horas(7))
    const mudar = (x: any) => prisma.agendamento.update({ where: { id: x.id }, data: outro })
    noMeio = () => Promise.all([mudar(a), mudar(b)]); assert.equal((await disparar()).nomes.length, 1, 'a segunda já não era mais daquele horário'); assert.equal((await disparar()).nomes.length, 1)
    assert.equal(await reservarEnvio(clinicaId, b, [['x']]), false, 'horário velho'); const nova = await prisma.agendamento.findUnique({ where: { id: b.id } })
    assert.equal(await reservarEnvio(clinicaId, { ...nova, telefone: '34600000000' }, [['x']]), false, 'telefone velho')
    assert.equal(await reservarEnvio(clinicaId, nova, [['x'], ['y', 'z']]), true); assert.equal(await reservarEnvio(clinicaId, nova, [['y', 'z']]), false); assert.equal(await reservarEnvio(clinicaId + 999999, nova, [['x']]), false)
    await desfazerEnvio(clinicaId, b.id, [['x'], ['y', 'z']]); const g = await guardado(); assert.deepEqual([g.x, g.y], [[], { z: [] }])
    const juntas = await Promise.all(Array.from({ length: 6 }, () => reservarEnvio(clinicaId, nova, [['x']]))); assert.equal(juntas.filter(Boolean).length, 1, 'seis ao mesmo tempo, uma só')
    await acrescentarEnviado(clinicaId, 'w', '1'); await acrescentarEnviado(clinicaId, 'w', '2'); await acrescentarEnviado(clinicaId, 'w', '1'); assert.deepEqual((await guardado()).w, ['2', '1'])
})
test('mãe e filha: a ficha espera a clínica dizer; dito uma vez, vale para as próximas; outra clínica não mexe', async () => {
    const { dizerQueEAMesma } = await import('../../lib/agenda/pendencias')
    const mae = await prisma.contato.create({ data: { clinicaId, nome: 'Ana Souza', telefone: '34600777222' } as any })
    await prisma.modeloAnamnese.deleteMany({ where: { clinicaId } }); await prisma.modeloAnamnese.create({ data: { clinicaId, titulo: 'F', perguntas: [], mensagemEnvio: 'x' } as any })
    await regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}', horasDelay: 48 })
    const dela = { origem: 'link_publico', contatoId: mae.id, telefone: mae.telefone }; await consulta('Lara Souza', horas(24), 'confirmado', dela)
    assert.deepEqual((await disparar()).nomes, []); await disparar()
    await prisma.agendamento.updateMany({ where: { clinicaId, nomePaciente: 'Lara Souza' }, data: { contatoId: null } }) // como fica quem marca pelo link
    const ps = (await abertasDaqui()).filter((p: any) => p.nome === 'Lara Souza'); assert.equal(ps.length, 1); assert.deepEqual([ps[0].faltas, ps[0].fichaDe], [['fichaDeQuem'], 'Ana Souza'])
    assert.equal(await dizerQueEAMesma(clinicaId + 1, ps[0].id), null); assert.deepEqual((await disparar()).nomes, [])
    assert.ok(await dizerQueEAMesma(clinicaId, ps[0].id)); assert.equal((await abertasDaqui()).filter((p: any) => p.nome === 'Lara Souza').length, 0); assert.equal(await dizerQueEAMesma(clinicaId, ps[0].id), null)
    await consulta('Lara Souza', horas(30), 'confirmado', dela); assert.deepEqual((await disparar()).nomes, ['Lara'], 'dois horários, a mesma ficha: vai uma vez'); assert.deepEqual((await disparar()).nomes, [])
})

// ─── Sexta leva ────────────────────────────────────────────────────────────
test('ficha já mandada pela tela, ou já respondida, não sai de novo; a de antes da última visita não conta', async () => {
    const ana = await prisma.contato.create({ data: { clinicaId, nome: 'Ana', telefone: '34600777333' } as any }), dela = { origem: 'whatsapp', contatoId: ana.id, telefone: ana.telefone }
    await prisma.modeloAnamnese.deleteMany({ where: { clinicaId } }); const modelo = await prisma.modeloAnamnese.create({ data: { clinicaId, titulo: 'F', perguntas: [], mensagemEnvio: 'x' } as any })
    await regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}', horasDelay: 48 })
    const mandou = (ha: string) => prisma.$executeRawUnsafe(`INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, created_at) VALUES ($1, $2, 'assistant', $3, NOW() - $4::interval)`, clinicaId, ana.telefone, `Oi https://x/anamnese/${modelo.id}?c=${ana.id}.1.a.b`, ha)
    const a = await consulta('Ana', horas(24), 'confirmado', dela); await mandou('3 days')
    assert.deepEqual((await disparar()).nomes, []); assert.deepEqual((await guardado()).lembretesAnamnese, [a.id])
    await consulta('Ana', -horas(26), 'realizado', dela); await consulta('Ana', horas(25), 'confirmado', dela); assert.deepEqual((await disparar()).nomes, ['Ana'], 'a de três dias atrás era da visita de ontem')
    await prisma.$executeRaw`DELETE FROM historico_conversas WHERE user_id = ${clinicaId}`; await consulta('Ana', horas(26), 'confirmado', dela)
    await prisma.fichaPreenchida.create({ data: { clinicaId, contatoId: ana.id, titulo: 'F', respostas: {}, assinaturaPng: 'x', ipOrigem: 'x', userAgent: 'x', hashIntegridade: 'x', dataAssinatura: new Date(agora.getTime() - 3600e3) } as any })
    assert.deepEqual((await disparar()).nomes, []); await prisma.fichaPreenchida.deleteMany({ where: { clinicaId } })
})
test('o caso guardado antes de enviar só aparece depois de dois minutos, e a lista de quem recebeu não passa de 2.000', async () => {
    const { anotar, fechar, quemE } = await import('../../lib/agenda/pendencias'), { reservarEnvio } = await import('../../lib/listas-de-envio')
    const a = await consulta('Ana', horas(5)), caso = (await anotar(quemE(a), ['enviando']))!, daqui = async () => (await abertasDaqui()).filter((p: any) => p.agendamentoId === a.id).map((p: any) => p.faltas)
    assert.deepEqual(await daqui(), []); await prisma.$executeRaw`UPDATE agenda_pendencias SET criada_em = NOW() - INTERVAL '3 minutes' WHERE id = ${caso}`; assert.deepEqual(await daqui(), [['enviando']]); await fechar(caso, []); assert.deepEqual(await daqui(), [])
    await prisma.clinica.update({ where: { id: clinicaId }, data: { configuracoes: { x: Array.from({ length: 2000 }, (_, i) => 'v' + i) } } })
    assert.equal(await reservarEnvio(clinicaId, a, [['x']]), true); const { x } = await guardado(); assert.deepEqual([x.length, x[0], x.at(-1)], [2000, 'v1', a.id])
})
test('lembrete de duas horas: duas varreduras juntas, uma mensagem, e o acompanhamento do mesmo dia não repete', async () => {
    const duas = (await import('../../app/api/cron/lembrete-2h/route')).GET as any, url = { nextUrl: new URL('http://x/?secret=segredo') }
    const a = await consulta('Ana', horas(2)); saiu.length = 0; await Promise.all([duas(url), duas(url)]); assert.equal(saiu.length, 1); assert.deepEqual((await guardado()).lembretes_2h, [a.id])
    await regra('lembrete_dia', { horasDelay: 9 }); test.mock.timers.setTime(agora.getTime() + 45 * 60e3); assert.deepEqual((await disparar()).nomes, []); test.mock.timers.setTime(agora.getTime())
})
test('relatório do mês: zera só a contagem, e o que a clínica salvou durante o envio fica', async () => {
    const { GET: relatorio } = await import('../../app/api/cron/relatorio-mensal/route')
    await prisma.clinica.update({ where: { id: clinicaId }, data: { whatsappDoutora: '34600999111', configuracoes: { statsMensal: { mensagens: 7 }, cor: 'azul' } } })
    noMeio = () => prisma.$executeRaw`UPDATE users SET configuracoes = jsonb_set(configuracoes::jsonb, '{cor}', '"verde"') WHERE id = ${clinicaId}`
    await relatorio({ nextUrl: new URL('http://x/?secret=segredo') } as any); const g = await guardado(); assert.equal(g.cor, 'verde'); assert.equal(g.statsMensal.mensagens, 0)
    await prisma.clinica.update({ where: { id: clinicaId }, data: { whatsappDoutora: null } })
})
