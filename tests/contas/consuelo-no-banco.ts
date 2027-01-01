// O caminho da Consuelo, com as rotas de verdade: procedimento de 2 h marcado no painel sem dizer a duração, o link tentando
// vender por cima, o sinal, e o telefone corrigido na ficha com o lembrete saindo de verdade. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.CRON_SECRET = 'segredo'
let quem = 0
const modulo = require.resolve('next-auth')
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, children: [], paths: [], exports: { getServerSession: async () => ({ user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: 'consuelo@exemplo.test' } }) } } as any
// Fora do Next não existe "depois da resposta": aqui roda na hora.
const servidor = require.resolve('next/server')
require.cache[servidor] = { id: servidor, filename: servidor, loaded: true, children: [], paths: [], exports: { ...require('next/server'), after: (f: any) => { void (typeof f === 'function' ? f() : f) } } } as any
const sairam: { numero: string; text: string }[] = []; let recusa = false
const zap = http.createServer((q, r) => { let t = ''; q.on('data', d => { t += d }); q.on('end', () => {
    r.setHeader('content-type', 'application/json')
    if (recusa && q.url!.includes('sendText')) { r.statusCode = 400; return r.end('{"error":"numero nao existe"}') }
    if (q.method === 'POST' && q.url!.includes('sendText')) { const m = JSON.parse(t); sairam.push({ numero: m.number, text: m.text }) }
    r.end('{"instance":{"state":"open"},"key":{"id":"x"}}')
}) })
let prisma: any, painel: any, stats: any, feito: any, ficha: any, profissionais: any, reservar: any, horarios: any, alterar: any, prof = '', proc = 0, ip = 0
const DIA = '2027-01-12', ROSARIO = '34612345678', NOVO = '34699888777' // terça
const ler = async (r: Response) => ({ http: r.status, ...(await r.json()) })
const pedir = (metodo: string, body: any) => new Request('http://x/', { method: metodo, body: JSON.stringify(body), headers: { 'x-forwarded-for': `10.0.0.${++ip}` } })
const marca = async (o: any = {}) => ler(await painel.POST(pedir('POST', { profissionalId: prof, nomePaciente: 'Rosario Vega', telefone: `+${ROSARIO}`, procedimento: 'Micropigmentação de sobrancelhas', data: DIA, horario: '11:00', ...o })))
const muda = async (o: any) => ler(await painel.PATCH(pedir('PATCH', o)))
const noLink = async (horario: string, o: any = {}) => ler(await reservar.POST(pedir('POST', { profissionalId: prof, procedimentoId: proc, data: DIA, horario, nomePaciente: 'Lucía Link', telefone: `+3460012${1000 + ++ip}`, ...o })))
const oferta = async () => (await ler(await horarios.GET(new Request(`http://x/?profissionalId=${prof}&data=${DIA}&procedimentoId=${proc}`, { headers: { 'x-forwarded-for': `10.1.0.${++ip}` } })))).slots as string[]
const casa = (data: any) => prisma.clinica.update({ where: { id: quem }, data })

test.before(async () => {
    await new Promise<void>(ok => zap.listen(0, '127.0.0.1', ok))
    process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(zap.address() as AddressInfo).port}`; process.env.EVOLUTION_API_KEY = 'x'
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-11T08:00:00Z') })
    ;({ prisma } = await import('../../lib/prisma')); (await import('../../lib/ritmo')).ritmo.pausa = () => 0
    painel = await import('../../app/api/calendario/route'); ficha = await import('../../app/api/contatos/[id]/route'); profissionais = await import('../../app/api/clinica/profissionais/route')
    stats = await import('../../app/api/stats/route'); feito = await import('../../app/api/contatos/[id]/procedimentos/route')
    reservar = await import('../../app/api/agendamento-publico/reservar/route'); horarios = await import('../../app/api/agendamento-publico/horarios/route'); alterar = await import('../../app/api/agendamento-publico/alterar/route')
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS instancias_clinica (id SERIAL PRIMARY KEY, user_id INT, evolution_instance TEXT, status_conexao TEXT)` // tabela antiga, fora do schema do Prisma
    await prisma.clinica.updateMany({ data: { evolutionInstance: null } })
    const c = await prisma.clinica.create({ data: { nome: 'Aurora', nomeClinica: 'Aurora', email: `consuelo${Math.random()}@exemplo.test`, senha: 'x', timezone: 'Europe/Madrid', moeda: 'EUR', idioma: 'es-ES', pais: 'ES', status: 'ativo', nivel: 3, plano: 'premium', horarioSemana: '10:00 às 19:00', almocoSemana: '14:00 às 15:00', intervaloAtendimento: 0,
        funcionalidades: JSON.stringify({ lembrete_24h: true, lembrete_2h: true }), configuracoes: { aplicativo: { ligado: true, aprovar: false, mostrar: { marcar: true }, diasParaFrente: 30 } } } as any })
    quem = c.id
    prof = (await prisma.profissional.create({ data: { clinicaId: quem, nome: 'Consuelo', isDono: true, noAplicativo: true } as any })).id
    // Como a tela de cadastro grava: sem profissional. Era por isso que a Agenda não achava o procedimento.
    proc = (await prisma.procedimento.create({ data: { clinicaId: quem, nome: 'Micropigmentação de sobrancelhas', duracao: 120, valor: 350 } as any })).id
})
test.beforeEach(async () => { await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); await prisma.contato.deleteMany({ where: { clinicaId: quem } }); sairam.length = 0; await casa({ cobrarParaAgendar: false, valorSinalPadrao: null, evolutionInstance: null }) })
test.after(async () => { zap.close(); await casa({ status: 'inativo', evolutionInstance: null }); await prisma.$disconnect() })

test('a lista da Agenda traz o procedimento com as 2 h e o preço', async () => {
    const p = (await ler(await profissionais.GET())).profissionais.find((x: any) => x.id === prof)
    assert.deepEqual(p.procedimentos.map((x: any) => [x.nome, x.duracao, Number(x.valor)]), [['Micropigmentação de sobrancelhas', 120, 350]])
})
test('sem ninguém cadastrado para atender, a lista de procedimentos vem da clínica', async () => {
    await prisma.profissional.delete({ where: { id: prof } })
    const r = await ler(await profissionais.GET()); await prisma.profissional.create({ data: { id: prof, clinicaId: quem, nome: 'Consuelo', isDono: true, noAplicativo: true } as any })
    assert.equal(r.profissionais.length, 0)
    assert.deepEqual(r.procedimentos.map((x: any) => [x.nome, x.duracao, x.valor]), [['Micropigmentação de sobrancelhas', 120, 350]])
})
test('painel às 11:00 sem dizer a duração: vale a do procedimento, e o link não oferece nem aceita 10:00, 12:00 e 12:30', async () => {
    const a = await marca(); assert.equal(a.duracao, 120)
    const livres = await oferta(); assert.ok(livres.length, 'sobra horário'); for (const h of ['10:00', '11:00', '12:00', '12:30']) { assert.ok(!livres.includes(h), h); assert.equal((await noLink(h)).http, 409, h) }
    assert.equal(await prisma.agendamento.count({ where: { clinicaId: quem } }), 1)
})
test('link: dois pedidos ao mesmo tempo que se cruzam (11:00 e 12:00, 2 h cada): um só entra', async () => {
    for (let i = 0; i < 5; i++) {
        await prisma.agendamento.deleteMany({ where: { clinicaId: quem } })
        const r = await Promise.all([noLink('11:00'), noLink('12:00')]); assert.deepEqual(r.map(x => x.http).sort(), [200, 409])
        const g = await prisma.agendamento.findMany({ where: { clinicaId: quem } }); assert.equal(g.length, 1); assert.equal(g[0].duracao, 120)
    }
})
test('link: nem invade o almoço, nem passa da hora de fechar', async () => {
    const livres = await oferta(); assert.ok(livres.includes('12:00')); assert.ok(livres.includes('17:00'))
    for (const h of ['12:30', '13:00', '17:30', '18:00']) { assert.ok(!livres.includes(h), h); assert.equal((await noLink(h)).http, 409, h) }
})
test('painel em cima de outra: pergunta com nome e hora, não grava sozinho, e grava depois do sim', async () => {
    const a = await marca(); const r = await marca({ nomePaciente: 'Lucía Vega', telefone: '+34611222333', horario: '12:00' })
    assert.equal(r.http, 409); assert.deepEqual(r.perguntas, [{ chave: `ocupado:${a.id}`, texto: '{nome} já está marcada nesta hora: das {de} às {ate}.', valores: { nome: 'Rosario Vega', de: '11:00', ate: '13:00' } }])
    assert.equal((await marca({ nomePaciente: 'Lucía Vega', telefone: '+34611222333', horario: '12:00', confirmado: true })).http, 409, 'tela antiga não marca dobrado')
    const s = await marca({ nomePaciente: 'Lucía Vega', telefone: '+34611222333', horario: '12:00', confirmado: [`ocupado:${a.id}`] }); assert.ok(s.http < 300); assert.equal(s.duracao, 120)
    // Mudar de hora para cima de outra: a mesma pergunta.
    const m = await muda({ id: s.id, horario: '11:30' }); assert.equal(m.http, 409); assert.equal(m.perguntas[0].valores.nome, 'Rosario Vega')
})
test('painel: fim do expediente e almoço perguntam', async () => {
    assert.deepEqual((await marca({ horario: '18:00' })).perguntas.map((p: any) => p.chave), ['fora_expediente']); assert.deepEqual((await marca({ horario: '13:00' })).perguntas.map((p: any) => p.chave), ['almoco'])
    assert.ok((await marca({ horario: '18:00', confirmado: ['fora_expediente'] })).http < 300)
})
test('horário antigo de 30 min: fica como está até ela tocar em corrigir; aí reserva 2 h e pergunta se bate', async () => {
    const a = await marca({ duracao: 30, confirmado: ['duracao:30:120'] }); assert.equal(a.duracao, 30)
    await noLink('12:00'); const r = await muda({ id: a.id, duracao: 120 }); assert.equal(r.http, 409); assert.equal(r.perguntas[0].valores.nome, 'Lucía Link')
    assert.equal((await muda({ id: a.id, duracao: 120, confirmado: r.perguntas.map((p: any) => p.chave) })).duracao, 120)
})
test('aprovar com sinal pergunta antes; aprovar em cima de outra também', async () => {
    await casa({ cobrarParaAgendar: true, valorSinalPadrao: 100 })
    const l = await noLink('11:00'); assert.equal(l.agendamento.status, 'pendente')
    const r = await muda({ id: l.agendamento.id, status: 'confirmado' }); assert.equal(r.http, 409); assert.equal(r.perguntas[0].chave, 'sinal'); assert.match(r.perguntas[0].valores.valor.replace(/\s/g, ' '), /^100 €$/)
    assert.equal((await prisma.agendamento.findUniqueOrThrow({ where: { id: l.agendamento.id } })).status, 'pendente')
    await prisma.agendamento.create({ data: { clinicaId: quem, profissionalId: prof, nomePaciente: 'Inés', telefone: '34600111999', procedimento: 'Outro', duracao: 60, origem: 'painel', data: new Date(`${DIA}T00:00:00Z`), horario: '12:00', status: 'confirmado' } as any })
    const s = await muda({ id: l.agendamento.id, status: 'confirmado', confirmado: ['sinal'] }); assert.equal(s.http, 409); assert.equal(s.perguntas[0].valores.nome, 'Inés')
    assert.equal((await muda({ id: l.agendamento.id, status: 'confirmado', confirmado: ['sinal', s.perguntas[0].chave] })).status, 'confirmado')
})
test('telefone corrigido em Clientes: o lembrete de Rosario sai para o número novo, e o de Lucía para o de sempre', async () => {
    await casa({ evolutionInstance: 'consuelo' })
    const a = await marca(), id = (await prisma.contato.findFirstOrThrow({ where: { clinicaId: quem } })).id
    const l = await marca({ nomePaciente: 'Lucía Vega', horario: '16:00', mesmaPessoa: false }) // com o WhatsApp da mãe
    const p = await prisma.agendamento.create({ data: { clinicaId: quem, profissionalId: prof, contatoId: id, nomePaciente: 'Rosario Vega', telefone: ROSARIO, procedimento: 'Outro', duracao: 60, origem: 'painel', data: new Date('2027-01-05T00:00:00Z'), horario: '12:00', status: 'realizado' } as any })
    await prisma.agendamento.updateMany({ where: { id: { in: [a.id, l.id] } }, data: { status: 'confirmado' } })
    const r = await ler(await ficha.PATCH(pedir('PATCH', { telefone: `+${NOVO}` }), { params: Promise.resolve({ id: String(id) }) }))
    assert.equal(r.http, 200, JSON.stringify(r)); assert.deepEqual([r.horarios, r.ficam], [1, ['Lucía Vega']])
    const num = async (x: string) => (await prisma.agendamento.findUniqueOrThrow({ where: { id: x } })).telefone
    assert.deepEqual([await num(a.id), await num(l.id), await num(p.id)], [NOVO, ROSARIO, ROSARIO])
    sairam.length = 0
    const { GET } = await import('../../app/api/cron/lembrete/route'); for (let h = 8; h < 20; h++) { test.mock.timers.setTime(Date.UTC(2027, 0, 11, h)); await GET({ nextUrl: new URL('http://x/?secret=segredo') } as any) }
    assert.deepEqual(sairam.map(s => [s.numero.replace(/\D/g, ''), /Rosario/.test(s.text) ? 'Rosario' : /Luc/.test(s.text) ? 'Lucía' : '?']).sort(), [[ROSARIO, 'Lucía'], [NOVO, 'Rosario']])
})

// ─── Décima leva: o que o revisor achou ────────────────────────────────────
const solto = (o: any = {}) => prisma.agendamento.create({ data: { clinicaId: quem, profissionalId: prof, nomePaciente: 'Rosario Vega', telefone: ROSARIO, procedimento: 'Micropigmentação de sobrancelhas', duracao: 30, origem: 'painel', data: new Date(`${DIA}T00:00:00Z`), horario: '11:00', status: 'pendente', ...o } as any })
const ver = (id: string) => prisma.agendamento.findUniqueOrThrow({ where: { id } })

test('faturamento: sem valor gravado vale o preço do cadastro; fora os que não aconteceram; o sem preço é contado à parte', async () => {
    const conta = async () => { const { mesTodo: m } = (await ler(await stats.GET())).roi; return [m.soma, m.semPreco, m.horarios] }
    assert.deepEqual(await conta(), [0, 0, 0])
    const a = await marca(); assert.equal(a.valor, null); assert.deepEqual(await conta(), [350, 0, 1])
    await solto({ valor: 100, horario: '15:00' }); await solto({ valor: 0, horario: '17:30' }); assert.deepEqual(await conta(), [450, 0, 3], 'gravado vale; zero gravado é de graça')
    await solto({ procedimento: 'Consulta livre', horario: '17:00' }); assert.deepEqual(await conta(), [450, 1, 4])
    for (const status of ['reagendado', 'rejeitado', 'cancelado', 'noshow']) await solto({ status })
    await solto({ origem: 'simulador' }); assert.deepEqual(await conta(), [450, 1, 4])
    // O preço de outra clínica com o mesmo procedimento não entra.
    await prisma.procedimento.updateMany({ where: { id: proc }, data: { valor: 0 } })
    assert.deepEqual(await conta(), [100, 2, 4]); await prisma.procedimento.updateMany({ where: { id: proc }, data: { valor: 350 } })
})
test('faturamento: a IARA remarcou (sai o antigo, entra o novo) e conta uma vez só', async () => {
    const { marcarDaResposta } = await import('../../lib/engine/calendar')
    const clinica = await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })
    for (const h of ['11:00', '16:00']) await marcarDaResposta(quem, `Certo [AGENDAR: Micropigmentação de sobrancelhas | ${DIA} | ${h} | 120]`, clinica, 'Rosario Vega', ROSARIO)
    assert.deepEqual((await prisma.agendamento.findMany({ where: { clinicaId: quem }, orderBy: { horario: 'asc' } })).map((x: any) => x.status), ['reagendado', 'confirmado'])
    const { roi } = await ler(await stats.GET()); assert.deepEqual([roi.faturamentoEstimado, roi.semPreco, roi.agendamentosMes], [350, 0, 1])
})
test('duração menor que a do procedimento: pergunta antes, com os dois tempos, e grava o que ela escolher', async () => {
    const r = await marca({ duracao: 30 }); assert.equal(r.http, 409); assert.equal(r.motivo, 'duracao')
    assert.deepEqual(r.perguntas, [{ chave: 'duracao:30:120', texto: 'Este procedimento leva {leva}. Reservar {leva}?', valores: { leva: '2 h', fica: '30 min' }, reservar: 120 }])
    assert.equal(await prisma.agendamento.count({ where: { clinicaId: quem } }), 0)
    assert.equal((await marca({ duracao: 45, confirmado: ['duracao:30:120'] })).http, 409, 'o sim de 30 não vale para 45')
    assert.equal((await marca({ duracao: 30, confirmado: ['duracao:30:120'] })).duracao, 30)
    assert.equal((await marca({ duracao: 150, horario: '16:00' })).duracao, 150, 'mais tempo não pergunta')
    assert.equal((await marca({ procedimento: 'Outra coisa', duracao: 30, horario: '12:00' })).duracao, 30, 'fora do cadastro não pergunta')
})
test('horário antigo de 30 min: remarcar passa para 2 h; manter 30 vale; situação e observação não perguntam nem mudam', async () => {
    const a = await solto()
    assert.equal((await muda({ id: a.id, observacao: 'oi' })).duracao, 30); assert.equal((await muda({ id: a.id, status: 'confirmado' })).duracao, 30)
    assert.equal((await muda({ id: a.id, horario: '15:00' })).duracao, 120)
    const b = await solto({ horario: '10:00' }); const r = await muda({ id: b.id, horario: '10:30', duracao: 30 }); assert.equal(r.http, 409); assert.equal(r.perguntas[0].reservar, 120); assert.equal((await ver(b.id)).horario, '10:00')
    const s = await muda({ id: b.id, horario: '10:30', duracao: 30, confirmado: ['duracao:30:120'] }); assert.deepEqual([s.horario, s.duracao], ['10:30', 30])
    const o = await solto({ procedimento: 'Consulta livre', horario: '12:00' }); const t = await muda({ id: o.id, procedimento: 'Micropigmentação de sobrancelhas', duracao: 30 }); assert.equal(t.motivo, 'duracao')
    const f = await solto({ status: 'realizado', horario: '17:00' }); assert.equal((await muda({ id: f.id, horario: '17:30' })).duracao, 30, 'o que já foi feito fica como foi')
})
const corrigir = async (id: number, telefone: string) => ler(await ficha.PATCH(pedir('PATCH', { telefone }), { params: Promise.resolve({ id: String(id) }) }))
const varrer = async (qual: string, quando: number) => { test.mock.timers.setTime(quando); sairam.length = 0; const { GET } = qual === '2h' ? await import('../../app/api/cron/lembrete-2h/route') : await import('../../app/api/cron/lembrete/route'); await GET({ nextUrl: new URL('http://x/?secret=segredo') } as any); return sairam.map(s => s.numero.replace(/\D/g, '')) }
test('lembrete que saiu para o número errado sai de novo para o certo; quem já recebeu no certo não recebe duas vezes', async () => {
    await casa({ evolutionInstance: 'consuelo' }); const dela = async () => (await prisma.contato.findFirstOrThrow({ where: { clinicaId: quem } })).id
    // Madri está uma hora à frente: 8:00 de lá é 7:00 em UTC. A consulta é amanhã, às 11:00.
    const V = Date.UTC(2027, 0, 11, 7), D = (h: number, m = 0) => Date.UTC(2027, 0, 12, h, m)
    test.mock.timers.setTime(V - 3_600_000); const a = await marca(); await prisma.agendamento.update({ where: { id: a.id }, data: { status: 'confirmado' } }); const id = await dela()
    assert.deepEqual(await varrer('vespera', V), [ROSARIO]); assert.deepEqual(await varrer('vespera', V + 60_000), [])
    assert.equal((await corrigir(id, `+${NOVO}`)).horarios, 1)
    assert.deepEqual(await varrer('vespera', V + 120_000), [NOVO]); assert.deepEqual(await varrer('vespera', V + 180_000), [])
    // Voltou ao primeiro, que já tinha recebido; e de novo ao segundo, que também já.
    await corrigir(id, `+${ROSARIO}`); assert.deepEqual(await varrer('vespera', V + 240_000), [])
    await corrigir(id, `+${NOVO}`); assert.deepEqual(await varrer('vespera', V + 300_000), [])
    // Duas horas antes: saiu para NOVO às 9:00. Corrigido na hora, sai para o certo; faltando menos de uma hora e meia, não.
    assert.deepEqual(await varrer('2h', D(8)), [NOVO]); await corrigir(id, `+${ROSARIO}`); assert.deepEqual(await varrer('2h', D(8, 15)), [ROSARIO])
    test.mock.timers.setTime(D(8, 45)); await corrigir(id, '+34622333444'); assert.deepEqual(await varrer('2h', D(8, 46)), [])
    const marcas = ((await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })).configuracoes as any).lembretes_2h; assert.ok(marcas.includes(a.id), 'perto da hora a marca fica')
    // Remarcada para outro dia: começa do zero, para qualquer número.
    await muda({ id: a.id, data: '2027-01-14' }); const c = (await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })).configuracoes as any
    for (const k of ['lembretes', 'lembretes_2h', 'lembretesDia']) assert.ok(!JSON.stringify(c[k] ?? []).includes(a.id), k)
    test.mock.timers.setTime(new Date('2027-01-11T08:00:00Z').getTime())
})
test('horário que já tinha o número certo: corrigir a ficha não manda o lembrete outra vez', async () => {
    await casa({ evolutionInstance: 'consuelo' }); const a = await marca(); const id = (await prisma.contato.findFirstOrThrow({ where: { clinicaId: quem } })).id
    await prisma.agendamento.update({ where: { id: a.id }, data: { telefone: NOVO, status: 'confirmado' } })
    const V = Date.UTC(2027, 0, 11, 8); assert.deepEqual(await varrer('vespera', V), [NOVO]); assert.equal((await corrigir(id, `+${NOVO}`)).http, 200); assert.deepEqual(await varrer('vespera', V + 60_000), [])
})
test('Lucía marca pelo link com o número da mãe: horário com o nome dela, fora da ficha da Rosario, e as mensagens com o nome certo', async () => {
    await casa({ evolutionInstance: 'consuelo' }); const mae = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Rosario Vega', telefone: ROSARIO } as any })
    const l = await noLink('11:00', { nomePaciente: 'Lucía Vega', telefone: `+${ROSARIO}` }), r = await noLink('16:00', { nomePaciente: 'Rosario Vega', telefone: `+${ROSARIO}` }); assert.deepEqual([l.http, r.http], [200, 200])
    for (let i = 0; i < 60 && sairam.length < 2; i++) await new Promise(ok => setImmediate(() => setTimeout(ok, 0)) as any)
    await prisma.$queryRaw`SELECT pg_sleep(0.5)::text`
    const g = async (x: any) => { const q = await ver(x.agendamento.id); return [q.nomePaciente, q.contatoId, q.telefone.replace(/\D/g, '')] }
    assert.deepEqual(await g(l), ['Lucía Vega', null, ROSARIO]); assert.deepEqual(await g(r), ['Rosario Vega', mae.id, ROSARIO])
    assert.deepEqual([...new Set(sairam.map(s => s.numero.replace(/\D/g, '')))], [ROSARIO]); assert.ok(sairam.some(s => /Lucía/.test(s.text) && !/Rosario/.test(s.text)), JSON.stringify(sairam))
    assert.equal((await prisma.contato.findMany({ where: { clinicaId: quem } })).map((c: any) => c.nome).join(), 'Rosario Vega', 'nem ficha repetida, nem nome trocado')
    // Número sem ficha: a ficha nasce com o nome de quem marcou, e o horário entra nela.
    const n = await noLink('10:00', { nomePaciente: 'Inés Mora', telefone: '+34633111222', data: '2027-01-13' }); await prisma.$queryRaw`SELECT pg_sleep(0.5)::text`
    const q = await ver(n.agendamento.id); assert.ok(q.contatoId); assert.equal((await prisma.contato.findUniqueOrThrow({ where: { id: q.contatoId } })).nome, 'Inés Mora')
})
test('"É a mesma pessoa que Rosario?": sim liga os horários dela e vale para os próximos; não deixa fora e não pergunta de novo', async () => {
    test.mock.timers.setTime(new Date('2027-01-11T08:10:01Z').getTime()); await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`
    const mae = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Rosario Vega', telefone: ROSARIO } as any }), perguntas = await import('../../app/api/calendario/pendencias/route')
    const pelo = async (nomePaciente: string, horario: string, data = DIA) => { const r = await noLink(horario, { nomePaciente, telefone: `+${ROSARIO}`, data }); assert.equal(r.http, 200, JSON.stringify(r)); await prisma.$queryRaw`SELECT pg_sleep(0.5)::text`; return ver(r.agendamento.id) }
    const abertas = async () => (await ler(await perguntas.GET()).then(r => Object.values(r).filter((p: any) => p?.faltas?.includes('deQuemE')))) as any[], dizer = async (o: any) => ler(await perguntas.POST(pedir('POST', o)))
    assert.equal((await pelo('Vega Rosario', '12:00')).contatoId, mae.id); assert.deepEqual(await abertas(), [], 'nome invertido: é ela')
    const so = await pelo('Rosario', '10:00'); assert.equal(so.contatoId, null); assert.deepEqual((await abertas()).map(p => p.agendamentoId), [so.id], 'só o primeiro nome: pergunta'); await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`
    const a = await pelo('Charito V.', '15:00'); assert.equal(a.contatoId, null); let [p] = await abertas(); assert.deepEqual([p.agendamentoId, p.fichaDe, p.nome], [a.id, 'Rosario Vega', 'Charito V.'])
    await dizer({ id: p.id }); assert.equal((await abertas()).length, 1, '"Já resolvi" não responde a pergunta')
    const outra = quem; quem = outra + 999999; assert.equal((await dizer({ id: p.id, mesmaPessoa: true })).http, 404); quem = outra
    const s = await dizer({ id: p.id, mesmaPessoa: true }); assert.deepEqual([s.http, s.sai], [200, undefined]); assert.equal((await ver(a.id)).contatoId, mae.id); assert.deepEqual(await abertas(), [])
    await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); assert.equal((await pelo('Charito V.', '10:00')).contatoId, mae.id, 'já disse que é')
    test.mock.timers.setTime(new Date('2027-01-11T08:20:02Z').getTime()) // o link aceita 6 pedidos do mesmo número a cada 10 minutos
    const b = await pelo('Lucía Vega', '12:00'); [p] = await abertas(); assert.equal(p.agendamentoId, b.id); assert.equal((await dizer({ id: p.id, mesmaPessoa: false })).http, 200)
    assert.equal((await ver(b.id)).contatoId, null); assert.equal((await pelo('Lucía Vega', '15:00')).contatoId, null); assert.deepEqual(await abertas(), [], 'já disse que não é')
    await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); const c = await pelo('Inés Vega', '10:00', '2027-01-13'); assert.equal((await abertas()).length, 1); await prisma.agendamento.update({ where: { id: c.id }, data: { status: 'cancelado' } }); assert.deepEqual(await abertas(), [], 'desmarcado: a pergunta sai')
    test.mock.timers.setTime(new Date('2027-01-11T08:00:00Z').getTime())
})
test('"Sim" e "Não" no mesmo instante: vale um só, e a ficha só recebe o horário se foi o "Sim"', async () => {
    await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`
    const P = await import('../../lib/agenda/pendencias'), rota = await import('../../app/api/calendario/pendencias/route'), dizer = async (o: any) => (await rota.POST(pedir('POST', o))).status
    const mae = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Carmen Ortiz', telefone: ROSARIO } as any }); let sims = 0
    for (let i = 0; i < 12; i++) {
        const nome = `Inés Ortiz ${i}`, a = await solto({ nomePaciente: nome, origem: 'link_publico', horario: '10:00' }); await P.perguntarDeQuemE(P.quemE(a)); const id = (await P.abertas(quem))[0].id
        const r = await Promise.all((i % 2 ? [true, false] : [false, true]).map(async mesmaPessoa => [mesmaPessoa, await dizer({ id, mesmaPessoa })] as const)), sim = r.find(x => x[0])![1]
        assert.deepEqual(r.map(x => x[1]).sort(), [200, 404]); assert.equal((await ver(a.id)).contatoId, sim === 200 ? mae.id : null, `volta ${i}`); assert.equal(await P.jaDisseQueNaoE(quem, nome, ROSARIO), sim !== 200); sims += +(sim === 200)
    }
    // O pior caso, sem sorte: o "Não" fecha depois que o "Sim" já leu a pergunta aberta.
    const a = await solto({ nomePaciente: 'Inés Mora', origem: 'link_publico', horario: '10:00' }); await P.perguntarDeQuemE(P.quemE(a)); const id = (await P.abertas(quem))[0].id, achar = prisma.contato.findFirst
    const delegado = prisma.contato; let fechou = 0
    Object.defineProperty(delegado, 'findFirst', { configurable: true, value: async (x: any) => { const f = await achar.call(delegado, x); if (!fechou++) assert.equal(await P.dizerQueNaoE(quem, id), true); return f } })
    try { assert.equal(await P.dizerQueEAMesma(quem, id), null) } finally { Object.defineProperty(delegado, 'findFirst', { configurable: true, value: achar }) }
    assert.ok(fechou); assert.equal((await ver(a.id)).contatoId, null); console.log(`     ${sims} de 12 foram o "Sim"`)
})
test('"Desfazer" solta só o que o sim ligou, a pergunta volta, e a ficha de saúde respondida no meio fica onde está, com aviso', async () => {
    await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`; await prisma.fichaPreenchida.deleteMany({ where: { clinicaId: quem } })
    const P = await import('../../lib/agenda/pendencias'), rota = await import('../../app/api/calendario/pendencias/route'), dadas = await import('../../app/api/calendario/pendencias/respondidas/route')
    const dizer = async (o: any) => ler(await rota.POST(pedir('POST', o))), lista = async () => (await (await dadas.GET()).json()) as any[], abertas = async () => (await P.abertas(quem)).map(p => [p.agendamentoId, p.faltas.join(), p.fichaDe])
    const mae = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Carmen Ortiz', telefone: ROSARIO } as any }), ines = { nomePaciente: 'Inés Ortiz', origem: 'link_publico' }
    const a = await solto({ ...ines, horario: '10:00' }), b = await solto({ ...ines, horario: '11:00' }), jaEra = await solto({ ...ines, horario: '12:00', contatoId: mae.id }), dela = await solto({ nomePaciente: 'Carmen Ortiz', horario: '13:00', contatoId: mae.id }), teste = await solto({ ...ines, horario: '14:00', origem: 'simulador' })
    const fichas = async () => Promise.all([a, b, jaEra, dela, teste].map(async x => (await ver(x.id)).contatoId))
    await P.perguntarDeQuemE(P.quemE(a)); await P.anotarUmaVez(P.quemE(b), 'fichaDeQuem'); const antes = await abertas(); assert.deepEqual(antes, [[b.id, 'fichaDeQuem', 'Carmen Ortiz'], [a.id, 'deQuemE', 'Carmen Ortiz']])
    const id = (await P.abertas(quem))[1].id; assert.equal((await dizer({ id, desfazer: true })).http, 404, 'ainda não respondeu')
    assert.equal((await dizer({ id, mesmaPessoa: true })).http, 200); assert.deepEqual(await fichas(), [mae.id, mae.id, mae.id, mae.id, null]); assert.deepEqual(await abertas(), [])
    let [sim] = await lista(); assert.deepEqual([(await lista()).length, sim.nome, sim.fichaDe], [1, 'Inés Ortiz', 'Carmen Ortiz'])
    // Entre o sim e o desfazer: um horário novo entra por causa dele, e outro é corrigido para o nome da dona.
    const novo = await solto({ ...ines, horario: '15:00' }); await P.ligarPelaResposta(novo, mae.id); assert.equal((await ver(novo.id)).contatoId, mae.id)
    await prisma.agendamento.update({ where: { id: b.id }, data: { nomePaciente: 'Carmen Ortiz' } })
    const outra = quem; quem = outra + 999999; assert.equal((await dizer({ id: sim.id, desfazer: true })).http, 404, 'outra clínica'); quem = outra
    assert.deepEqual(await dizer({ id: sim.id, desfazer: true }), { http: 200, ok: true, respondida: false, saiu: false })
    assert.deepEqual(await fichas(), [null, mae.id, mae.id, mae.id, null]); assert.equal((await ver(novo.id)).contatoId, null)
    assert.deepEqual(await abertas(), antes.slice(1), 'volta a pergunta de quem ainda é Inés; o horário corrigido para a dona não pergunta mais'); assert.deepEqual(await lista(), []); assert.equal(await P.jaDisseQueEAMesma(quem, 'Inés Ortiz', ROSARIO), false); assert.equal((await dizer({ id: sim.id, desfazer: true })).http, 404, 'duas vezes')
    // Com a ficha de saúde: uma de antes do sim não conta; a de depois fica, igual, e avisa.
    const respondeu = (quando: Date) => prisma.fichaPreenchida.create({ data: { clinicaId: quem, contatoId: mae.id, titulo: 'Anamnese', respostas: { a: 'b' }, assinaturaPng: 'x', ipOrigem: '1', userAgent: 'x', hashIntegridade: 'x', dataAssinatura: quando } })
    const [{ agora }] = await prisma.$queryRaw`SELECT NOW() AS agora`; await respondeu(new Date(agora.getTime() - 3600_000)); await dizer({ id, mesmaPessoa: true }); [sim] = await lista(); assert.equal((await dizer({ id: sim.id, desfazer: true })).respondida, false)
    await dizer({ id, mesmaPessoa: true }); const f = await respondeu(new Date(agora.getTime() + 60_000)); [sim] = await lista(); assert.equal((await dizer({ id: sim.id, desfazer: true })).respondida, true)
    assert.deepEqual(await prisma.fichaPreenchida.findUnique({ where: { id: f.id } }), f); assert.equal((await ver(a.id)).contatoId, null)
    // O link da ficha já saiu, e o telefone da ficha foi trocado depois do sim: solta do mesmo jeito, avisa, e não diz que a ficha não saiu.
    const respSim = await dizer({ id, mesmaPessoa: true }); const guardadas = (await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })).configuracoes; await casa({ configuracoes: { ...guardadas, lembretesAnamnese: [b.id] } })
    await prisma.agendamento.update({ where: { id: b.id }, data: { nomePaciente: 'Inés Ortiz', telefone: NOVO, contatoId: mae.id } }); await prisma.$executeRaw`INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario, resolvida_em) VALUES (${quem}, ${b.id}, ${'ligouPelaResposta,' + mae.id}, 'Inés Ortiz', ${ROSARIO}, 'x', ${DIA}, '11:00', NOW())`
    const d = await dizer({ id: respSim.id, desfazer: true }); assert.deepEqual([d.http, d.saiu, (await ver(b.id)).contatoId], [200, true, null]); assert.deepEqual((await abertas()).map(x => x[1]), ['deQuemE'], 'o horário que mudou de número não pergunta mais pelo antigo')
    await casa({ configuracoes: guardadas }); await prisma.$executeRaw`UPDATE agenda_pendencias SET faltas = 'fichaDeQuem' WHERE agendamento_id = ${b.id}`; await prisma.agendamento.update({ where: { id: b.id }, data: { telefone: ROSARIO } })
    // "Não": o assunto acaba. A ficha que esperava continua aparecendo, agora sem oferecer juntar, e sai da lista com "Já resolvi".
    assert.equal((await dizer({ id, mesmaPessoa: false })).http, 200); assert.deepEqual(await abertas(), [[b.id, 'fichaNaoEla', 'Carmen Ortiz']]); assert.equal(await P.jaDisseQueNaoE(quem, 'Inés Ortiz', ROSARIO), true); assert.equal(await P.jaDisseQueNaoE(quem, 'Lucía Vega', ROSARIO), false)
    await P.perguntarDeQuemE(P.quemE(await solto({ ...ines, horario: '16:00' }))); assert.equal((await abertas()).length, 1); const naoEla = (await P.abertas(quem))[0].id; assert.equal((await dizer({ id: naoEla, mesmaPessoa: true })).http, 404)
    assert.equal((await dizer({ id: naoEla })).http, 200); assert.deepEqual(await abertas(), []); assert.equal(await P.jaDisseQueNaoE(quem, 'Inés Ortiz', ROSARIO), true); await prisma.fichaPreenchida.deleteMany({ where: { clinicaId: quem } })
})
test('falhou ao ligar o horário ou ao perguntar de quem é: a clínica vê', async () => {
    await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`; await casa({ evolutionInstance: 'consuelo' })
    const P = await import('../../lib/agenda/pendencias'), { depoisDaPaciente, avisarRespostaDaClinica } = await import('../../lib/agenda/depois'), e = console.error
    await prisma.contato.create({ data: { clinicaId: quem, nome: 'Carmen Ortiz', telefone: ROSARIO } as any }); const a = await solto({ nomePaciente: 'Inés Ortiz', origem: 'link_publico' }), b = await solto({ nomePaciente: 'Carmen Ortiz', origem: 'link_publico', horario: '16:00' })
    const original = prisma.contato.update; prisma.contato.update = async () => { throw new Error('banco caiu') }; console.error = () => {}
    try { await depoisDaPaciente('confirmado', a); await avisarRespostaDaClinica(true, b) } finally { prisma.contato.update = original; console.error = e }
    const vistas = await P.abertas(quem); for (const x of [a, b]) assert.ok(vistas.find(p => p.agendamentoId === x.id)?.faltas.includes('semLigar'), JSON.stringify(vistas))
    assert.equal(sairam.length >= 2, true, 'a mensagem da paciente sai do mesmo jeito')
})
test('NOT: SO_ANOTADO no Prisma e no Postgres: fora só o realizado com duração 0', async () => {
    const { SO_ANOTADO } = await import('../../lib/agenda/horarios'), { marcadosNoMes } = await import('../../lib/faturamento')
    const casos = [['realizado', 0], ['realizado', 60], ['confirmado', 0], ['confirmado', 60], ['cancelado', 0]] as const
    for (const [i, [status, duracao]] of casos.entries()) await solto({ status, duracao, horario: `1${i}:00`, data: new Date('2026-10-05T00:00:00Z'), createdAt: new Date('2027-01-05T12:00:00Z') })
    const quais = async (where: any) => (await prisma.agendamento.findMany({ where: { clinicaId: quem, ...where }, orderBy: { horario: 'asc' } })).map((x: any) => `${x.status} ${x.duracao}`)
    const dentro = ['realizado 60', 'confirmado 0', 'confirmado 60', 'cancelado 0']
    assert.deepEqual(await quais({ NOT: SO_ANOTADO }), dentro); assert.deepEqual(await quais(SO_ANOTADO), ['realizado 0']); assert.deepEqual(await quais(marcadosNoMes(new Date('2027-01-11T12:00:00Z') as any)), dentro)
})
test('procedimento já feito, anotado hoje na ficha: não ocupa horário nenhum, nem entra de graça na conta', async () => {
    const c = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Rosario Vega', telefone: ROSARIO } as any }), antes = await oferta(); assert.ok(antes.includes('12:00'))
    const r = await ler(await feito.POST(pedir('POST', { procedimento: 'Micropigmentação de sobrancelhas', data: DIA }), { params: Promise.resolve({ id: String(c.id) }) })); assert.equal(r.http, 200, JSON.stringify(r))
    assert.deepEqual(await oferta(), antes); const m = await marca({ horario: '12:00', nomePaciente: 'Lucía Vega', mesmaPessoa: false }); assert.ok(m.http < 300, JSON.stringify(m))
    assert.deepEqual([r.agendamento.valor, r.agendamento.status], [null, 'realizado']); assert.equal((await ler(await stats.GET())).roi.mesTodo.soma, 700)
    // Um de verdade, marcado como realizado, continua ocupando a hora dele.
    await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); await solto({ status: 'realizado', duracao: 120, horario: '12:00' }); assert.ok(!(await oferta()).includes('12:00'))
})
test('telefone corrigido e o Google/Apple falhando: diz que salvou e que o calendário não atualizou', async () => {
    const a = await marca(); await prisma.agendamento.update({ where: { id: a.id }, data: { googleEventId: 'evento-que-nao-existe' } }); const id = (await prisma.contato.findFirstOrThrow({ where: { clinicaId: quem } })).id
    const depois = require('../../lib/agenda/depois'), e = console.error; console.error = () => {}
    const r = await corrigir(id, `+${NOVO}`); console.error = e; void depois
    assert.equal(r.http, 200); assert.equal(r.calendarioFicou, true, JSON.stringify(r)); assert.equal((await ver(a.id)).telefone, NOVO)
})
test('comprovante aprovado na ficha com tempo curto: pergunta antes de falar com a cliente ou gravar', async () => {
    await casa({ evolutionInstance: 'consuelo' }); const c = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Rosario Vega', telefone: ROSARIO } as any })
    const { POST } = await import('../../app/api/contatos/[id]/triagem/route'); sairam.length = 0
    const r = await ler(await POST(pedir('POST', { action: 'aprovar-agendamento', procedimento: 'Micropigmentação de sobrancelhas', data: DIA, hora: '11:00', duracao: 30 }) as any, { params: Promise.resolve({ id: String(c.id) }) } as any))
    assert.equal(r.http, 409, JSON.stringify(r)); assert.equal(r.perguntas[0].reservar, 120); assert.equal(sairam.length, 0); assert.equal(await prisma.agendamento.count({ where: { clinicaId: quem } }), 0)
})
test('resumos automáticos da clínica: o dinheiro dela sai em euro, pelo preço do cadastro; sem preço, sem a linha', async () => {
    await casa({ evolutionInstance: 'consuelo', whatsappDoutora: '+34600100200', proximaRenovacao: new Date('2027-01-12T08:00:00Z') })
    await solto({ data: new Date('2026-12-15T00:00:00Z'), status: 'realizado' }); await solto({ data: new Date('2026-12-16T00:00:00Z'), status: 'noshow' })
    const rodar = async (qual: 'mensal' | 'renovacao') => { sairam.length = 0; const { GET } = qual === 'mensal' ? await import('../../app/api/cron/relatorio-mensal/route') : await import('../../app/api/cron/lembrete-renovacao/route'); await GET({ nextUrl: new URL('http://x/?secret=segredo') } as any); assert.equal(sairam.length, 1, qual); return sairam[0].text }
    assert.match(await rodar('mensal'), /~350(,00)?\s€ em faturamento estimado/); let t = await rodar('renovacao'); assert.match(t, /\*350(,00)?\s€\* em faturamento/); assert.doesNotMatch(t, /R\$/)
    await prisma.procedimento.updateMany({ where: { id: proc }, data: { valor: 0 } })
    await casa({ proximaRenovacao: new Date('2027-01-13T08:00:00Z') }) // cada renovação avisa uma vez só
    for (const q of ['mensal', 'renovacao'] as const) { t = await rodar(q); assert.doesNotMatch(t, /em faturamento|undefined|NaN/) }
    await prisma.procedimento.updateMany({ where: { id: proc }, data: { valor: 350 } })
})
test('lembrete de renovação: recusa fica como erro e tenta de novo; enviado não repete; outra renovação avisa; o resto das configurações fica', async () => {
    await casa({ evolutionInstance: 'consuelo', whatsappDoutora: '+34600100200', proximaRenovacao: new Date('2027-01-13T20:00:00Z') }); await prisma.$executeRaw`UPDATE users SET configuracoes = (configuracoes::jsonb - 'lembreteRenovacao') || '{"voz":"fica"}'::jsonb WHERE id = ${quem}`
    const { GET } = await import('../../app/api/cron/lembrete-renovacao/route'), guardado = async () => { const { lembreteRenovacao, ...resto } = (await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })).configuracoes; return [lembreteRenovacao, resto] as any[] }
    const antes = (await guardado())[1], rodar = async () => { sairam.length = 0; const e = console.error; console.error = () => {}; try { const r = await ler(await GET({ nextUrl: new URL('http://x/?secret=segredo') } as any)); assert.equal(r.ok, r.erros === 0); return [r.http, r.erros, r.detalhes.map((d: any) => d.status).join(), sairam.length] } finally { console.error = e } }
    recusa = true; try { assert.deepEqual(await rodar(), [200, 1, 'erro', 0]); assert.equal((await guardado())[0], undefined) } finally { recusa = false }
    assert.deepEqual(await rodar(), [200, 0, 'enviado', 1]); assert.deepEqual(await rodar(), [200, 0, 'ja_avisada', 0]); assert.deepEqual(await guardado(), ['2027-01-13', antes]); assert.equal(antes.voz, 'fica')
    const juntos = await Promise.all([casa({ proximaRenovacao: new Date('2027-01-12T20:00:00Z') })]).then(() => Promise.all([rodar(), rodar(), rodar()])); assert.deepEqual(juntos.map(x => x[2]).sort(), ['enviado', 'ja_avisada', 'ja_avisada'], 'três varreduras juntas, um lembrete')
})
