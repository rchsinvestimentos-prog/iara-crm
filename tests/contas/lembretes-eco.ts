// Os dois lembretes da tela Aplicativo registram o que mandaram: sem isso, o WhatsApp devolve a mensagem e a IARA acha que a
// doutora assumiu a conversa. O de duas horas também sai uma vez só e na hora certa.
import test from 'node:test'
import assert from 'node:assert/strict'
process.env.CRON_SECRET = 'segredo'; process.env.EVOLUTION_API_URL = 'http://zap'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }
let clinica: any, regras: any[] = [], guardarFalha = false, agenda: any[] = [], marcados: string[] = [], casos: string[] = [], naoSairam: string[] = [], proxima = 0
const consulta = (dia: string, horario: string, mais: any = {}) => ({ id: 'a' + ++proxima, clinica, clinicaId: 1, nomePaciente: 'Ana', telefone: '34600111222', procedimento: 'Laser', status: 'confirmado', origem: 'whatsapp', data: new Date(`${dia}T00:00:00Z`), horario, ...mais })
fingir('../../lib/prisma', { prisma: { clinica: { findMany: async () => [clinica] }, followUpConfig: { findMany: async () => regras }, agendamento: { findMany: async () => [...agenda] }, $queryRaw: async () => [], $executeRaw: async () => 1, contato: { findFirst: async () => null } } })
fingir('../../lib/listas-de-envio', {
    reservarEnvio: async (_: number, ag: any, listas: string[][]) => { assert.ok(['lembretes', 'lembretes_2h'].includes(listas.flat().join())); if (guardarFalha) throw new Error('banco fora do ar'); if (marcados.includes(ag.id)) return false; marcados.push(ag.id); return true },
    desfazerEnvio: async (_: number, id: string) => { marcados = marcados.filter(m => m !== id) }, acrescentarEnviado: async () => {},
})
fingir('../../lib/agenda/pendencias', { quemE: (ag: any) => ag, anotar: async (_: any, f: string[]) => casos.push(f.join()), fechar: async (n: number, f: string[]) => { casos[n - 1] = f.join() },
    anotarUmaVez: async (ag: any, f: string) => { if (!naoSairam.includes(`${f} ${ag.id}`)) naoSairam.push(`${f} ${ag.id}`) }, mensagemSaiu: async (_: number, id: string) => { naoSairam = naoSairam.filter(x => !x.endsWith(' ' + id)) } })
const { ritmo } = require('../../lib/ritmo') as typeof import('../../lib/ritmo')
const { foiEnviadaPelaIara } = require('../../lib/engine/sender') as typeof import('../../lib/engine/sender')
ritmo.pausa = () => 0

let idas: string[] = [], como: (() => Response | Promise<Response>)[] = []
const antes = globalThis.fetch, { error, warn } = console
test.beforeEach(() => {
    console.error = console.warn = () => {}
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-14T11:00:00Z') }) // meio-dia em Madri
    clinica = { id: 1, nomeClinica: 'Prova', timezone: 'Europe/Madrid', idioma: 'es', evolutionInstance: 'x', configuracoes: {} }; agenda = []; marcados = []; casos = []; naoSairam = []; regras = []; guardarFalha = false; ritmo.pausa = () => 0; (globalThis as any).__iaraRecusados?.clear(); idas = []; como = []
    globalThis.fetch = (async (_: string, o: any) => { idas.push(JSON.parse(o.body).text); return (como.shift() ?? (() => new Response(JSON.stringify({ key: { id: 'eco-' + idas.length, remoteJid: '34600111222@s.whatsapp.net' } }), { status: 201 })))() }) as any
})
test.afterEach(() => { globalThis.fetch = antes; test.mock.timers.reset(); Object.assign(console, { error, warn }) })
const chamar = async (qual = 'lembrete-2h') => (await require(`../../app/api/cron/${qual}/route`).GET({ nextUrl: new URL('http://x/?secret=segredo') })).json()

for (const [qual, dia, hora] of [['lembrete', '2027-01-15', '10:00'], ['lembrete-2h', '2027-01-14', '14:00']]) test(`${qual}: o eco é reconhecido como da IARA`, async () => {
    agenda = [consulta(dia, hora)]; const eco = `eco-${qual}`; como = [() => new Response(JSON.stringify({ key: { id: eco, remoteJid: '34600111222@s.whatsapp.net' } }), { status: 201 })]
    assert.equal(foiEnviadaPelaIara(eco), false); assert.equal((await chamar(qual)).enviados, 1); assert.equal(idas.length, 1); assert.equal(foiEnviadaPelaIara(eco), true)
})
test('duas horas: duas varreduras juntas mandam uma só; tempo estourado não repete e aparece; recusa clara tenta de novo', async () => {
    agenda = [consulta('2027-01-14', '14:00')]; await Promise.all([chamar(), chamar()]); assert.equal(idas.length, 1); assert.deepEqual(casos.filter(Boolean), [])
    agenda = [consulta('2027-01-14', '13:45'), consulta('2027-01-14', '14:00')]; como = [() => { throw new DOMException('demorou', 'TimeoutError') }]; idas = []
    assert.deepEqual(await chamar(), { ok: false, enviados: 0, pulados: 1, erros: 1 }); assert.equal(idas.length, 1, 'a outra espera a próxima'); assert.deepEqual(casos.filter(Boolean), ['talvezNaoSaiu'])
    idas = []; assert.equal((await chamar()).enviados, 1, 'só a outra'); assert.deepEqual((await chamar()).enviados, 0)
    agenda = [consulta('2027-01-14', '14:00')]; como = [() => new Response('{"error":"recusado"}', { status: 400 })]; assert.equal((await chamar()).erros, 1); assert.equal((await chamar()).enviados, 1)
})
test('duas horas: a hora é lida de novo a cada envio, e a clínica da Espanha com o relógio de fábrica recebe na hora de lá', async () => {
    agenda = [consulta('2027-01-14', '13:40'), consulta('2027-01-14', '13:30')]; como = [() => { test.mock.timers.setTime(Date.parse('2027-01-14T11:45:00Z')); return new Response('{}', { status: 201 }) }]
    assert.equal((await chamar()).enviados, 1, 'na vez da segunda faltavam 55 minutos'); assert.match(idas[0], /13:30/, 'a mais próxima primeiro')
    test.mock.timers.setTime(Date.parse('2027-01-14T11:00:00Z')); Object.assign(clinica, { timezone: 'America/Sao_Paulo', pais: 'ES' }); agenda = [consulta('2027-01-14', '10:00'), consulta('2027-01-14', '14:00')]; idas = []
    await chamar(); assert.deepEqual(idas.map(t => t.match(/\d\d:\d\d/)![0]), ['14:00'])
    Object.assign(clinica, { pais: 'BR', whatsappClinica: '+34600100200' }); agenda = [consulta('2027-01-14', '10:00')]; idas = []; await chamar(); assert.deepEqual(idas, [], 'na dúvida, não chega depois da consulta')
})
for (const [qual, dia, horas] of [['lembrete', '2027-01-15', ['10:00', '11:00']], ['lembrete-2h', '2027-01-14', ['13:45', '14:00']]] as const) test(`${qual}: todos falharam = ok:false, e sempre 200; um que sai, ou nada para mandar, é ok:true`, async () => {
    const rodar = async () => { const r = await require(`../../app/api/cron/${qual}/route`).GET({ nextUrl: new URL('http://x/?secret=segredo') }), c = await r.json(); return [r.status, c.ok, c.enviados, c.erros] }
    const nao = () => new Response('{}', { status: 400 }); agenda = []; assert.deepEqual(await rodar(), [200, true, 0, 0])
    agenda = horas.map((h, i) => consulta(dia, h, { telefone: `3460000010${i}` })); como = [nao, nao]; assert.deepEqual(await rodar(), [200, false, 0, 2])
    como = [nao]; assert.deepEqual(await rodar(), [200, true, 1, 1])
})
test('um horário com erro não corta os outros', async () => {
    const ruim = consulta('2027-01-14', '13:45'); Object.defineProperty(ruim, 'nomePaciente', { get() { throw new Error('estragado') } }); agenda = [ruim, consulta('2027-01-14', '14:00')]
    const r = await chamar(); assert.deepEqual([r.enviados, r.erros], [1, 1])
})

test('recusa do WhatsApp: aparece uma vez para a clínica, some quando sai, e o número recusado vai para o fim da fila', async () => {
    const ruim = consulta('2027-01-14', '13:45', { telefone: '34600000001' }), boa = consulta('2027-01-14', '14:00', { nomePaciente: 'Bia' }); agenda = [ruim, boa]
    como = [() => new Response('{}', { status: 400 })]; await chamar(); assert.deepEqual(naoSairam, [`naoAvisei ${ruim.id}`]); assert.equal(idas.length, 2)
    agenda = [ruim, consulta('2027-01-14', '14:10', { nomePaciente: 'Cris' })]; idas = []; como = [() => new Response(JSON.stringify({ key: { id: 'z' } }), { status: 201 }), () => new Response('{}', { status: 400 })]
    await chamar(); assert.match(idas[0], /Cris/, 'a boa vai antes'); assert.deepEqual(naoSairam, [`naoAvisei ${ruim.id}`], 'não repete o aviso')
    idas = []; await chamar(); assert.equal(idas.length, 1); assert.deepEqual(naoSairam, [], 'saiu: o aviso some')
})
test('não conseguiu marcar o envio: nada sai, o caso fecha e o erro é contado', async () => {
    guardarFalha = true; agenda = [consulta('2027-01-14', '14:00')]; const r = await chamar()
    assert.deepEqual([r.enviados, r.erros, idas.length], [0, 1, 0]); assert.deepEqual(casos, [''], 'sem aviso de envio aberto')
})
for (const [qual, dia, hora] of [['lembrete', '2027-01-15', '10:00'], ['lembrete-2h', '2027-01-14', '14:00']]) test(`${qual}: número bloqueado não recebe; a pausa entre mensagens vale`, async () => {
    clinica.blacklist = '34611222333'; ritmo.pausa = () => 300
    agenda = [consulta(dia, hora, { telefone: '34611222333', nomePaciente: 'Bloqueada' }), consulta(dia, hora), consulta(dia, hora)]; const quando: number[] = []; const resposta = () => { quando.push(performance.now()); return new Response('{"key":{"id":"p"}}', { status: 201 }) }; como = [resposta, resposta, resposta]
    assert.equal((await chamar(qual)).enviados, 2); assert.doesNotMatch(idas.join(), /Bloqueada/); assert.ok(quando[1] - quando[0] >= 100, `${quando[1] - quando[0]} ms`)
})
test('duas horas: fuso em dúvida, só sai quando é hora acordada em todos os relógios', async () => {
    Object.assign(clinica, { timezone: 'America/Sao_Paulo', pais: 'BR', whatsappClinica: '+34600100200' })
    agenda = [consulta('2027-01-14', '20:00')]; test.mock.timers.setTime(Date.parse('2027-01-14T21:00:00Z')); await chamar(); assert.deepEqual(idas, [], '18h em São Paulo, 22h em Madri')
    agenda = [consulta('2027-01-14', '19:00')]; test.mock.timers.setTime(Date.parse('2027-01-14T20:00:00Z')); await chamar(); assert.deepEqual(idas, [], 'em Madri a consulta das 19h já passou')
})
test('2 dias antes no Acompanhamento + véspera + 2 horas, tudo ligado: a Confirmada recebe dois, a não confirmada recebe a véspera e o de 2 horas', async () => {
    const { lembretesQueSaem } = require('../../lib/acompanhamento') as typeof import('../../lib/acompanhamento')
    const dois = { clinicaId: 1, tipo: 'lembrete_dia', ativo: true, horasDelay: 10, diasDelay: 2, mensagem: 'Te esperamos {dia}, a las {horario}' }; clinica.nivel = 2; clinica.configuracoes = { acompanhamentoUltima: '2027-01-14T10:00:00.000Z' }
    const c = consulta('2027-01-15', '10:00', { nomePaciente: 'Confirmada' }), p = consulta('2027-01-15', '11:00', { nomePaciente: 'Pendente', status: 'pendente' }); agenda = [c, p]
    regras = [dois]; await chamar('lembrete'); assert.deepEqual(idas.map(t => t.match(/Confirmada|Pendente/)![0]), ['Pendente'])
    test.mock.timers.setTime(Date.parse('2027-01-15T07:00:00Z')); idas = []; marcados = []; await chamar(); assert.deepEqual(idas.map(t => t.match(/Confirmada|Pendente/)![0]), ['Confirmada'], '8h em Madri: a das 10h')
    assert.deepEqual(lembretesQueSaem(dois as any, { vespera: true, duasHoras: true }).map(l => l.frase), ['{n} dias antes, às {h}h', 'duas horas antes'], 'o que a tela diz')
    assert.deepEqual(lembretesQueSaem(null, { vespera: true, duasHoras: true }).map(l => l.frase), ['um dia antes, de manhã', 'duas horas antes'], 'a que não está Confirmada'); assert.deepEqual(lembretesQueSaem(null, { vespera: false, duasHoras: false }), [])
    // Desligado, no próprio dia, plano sem Acompanhamento, Acompanhamento que nunca rodou ou parou há mais de um dia, texto que fica vazio sem o link: a véspera é de todas.
    for (const mudar of [() => { regras = [] }, () => { regras = [{ ...dois, diasDelay: null }] }, () => { regras = [dois]; clinica.nivel = 1 }, () => { clinica.nivel = 2; clinica.configuracoes = {} }, () => { clinica.configuracoes = { acompanhamentoDesde: '2020-01-01T00:00:00.000Z', acompanhamentoUltima: '2027-01-13T10:59:00.000Z' } },
        () => { clinica.configuracoes = { acompanhamentoUltima: '2027-01-14T10:00:00.000Z' }; regras = [{ ...dois, mensagem: 'Veja como chegar: {link_maps}' }] }]) {
        mudar(); test.mock.timers.setTime(Date.parse('2027-01-14T11:00:00Z')); idas = []; marcados = []; await chamar('lembrete'); assert.equal(idas.length, 2)
    }
    clinica.linkMaps = 'https://maps.app.goo.gl/x'; idas = []; marcados = []; await chamar('lembrete'); assert.equal(idas.length, 1, 'com o link, o texto sai, e a Confirmada já é do Acompanhamento')
})
