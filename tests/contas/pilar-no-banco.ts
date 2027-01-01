// O que a Pilar e a Noelia acharam (01/01/2027), com as rotas de verdade: a receber, sinal que confirma sem repetir mensagem,
// a anotação da filha que usa o WhatsApp da mãe, a hora sugerida e a mensagem sem texto. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { caiuNoQueApareceu } from '../../components/ToqueFirme'
import { frasesDaConta } from '../../lib/agenda/conta'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.CRON_SECRET = 'segredo'
let quem = 0
const modulo = require.resolve('next-auth')
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, children: [], paths: [], exports: { getServerSession: async () => ({ user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: 'pilar@exemplo.test' } }) } } as any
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
let prisma: any, painel: any, stats: any, feito: any, ficha: any, profissionais: any, reservar: any, horarios: any, alterar: any, pend: any, seguir: any, detalhes: any, prof = '', proc = 0, ip = 0
const DIA = '2027-01-12', MAE = '34655443322' // terça
const ler = async (r: Response) => ({ http: r.status, ...(await r.json()) })
const pedir = (metodo: string, body: any) => new Request('http://x/', { method: metodo, body: JSON.stringify(body), headers: { 'x-forwarded-for': `10.0.0.${++ip}` } })
const marca = async (o: any = {}) => ler(await painel.POST(pedir('POST', { profissionalId: prof, nomePaciente: 'Noelia García', telefone: `+${MAE}`, procedimento: 'Micropigmentação de sobrancelhas', data: DIA, horario: '11:00', ...o })))
const muda = async (o: any) => ler(await painel.PATCH(pedir('PATCH', o)))
const noLink = async (horario: string, o: any = {}) => ler(await reservar.POST(pedir('POST', { profissionalId: prof, procedimentoId: proc, data: DIA, horario, nomePaciente: 'Noelia García', telefone: `+${MAE}`, ...o })))
const oferta = async () => (await ler(await horarios.GET(new Request(`http://x/?profissionalId=${prof}&data=${DIA}&procedimentoId=${proc}`, { headers: { 'x-forwarded-for': `10.1.0.${++ip}` } })))).slots as string[]
const conta = async (o = '') => ler(await painel.GET(new Request(`http://x/?resumo=receber${o}`)))
const livre = async (o: string) => ler(await painel.GET(new Request(`http://x/?livre=120&profissionalId=${prof}&${o}`)))
const anota = async (agendamentoId: string, notasDela: string, antes = '') => ler(await pend.POST(pedir('POST', { agendamentoId, notasDela, antes })))
const naAgenda = async () => { const l = await (await painel.GET(new Request('http://x/?mes=2027-01'))).json(); return (Array.isArray(l) ? l : l.agendamentos) as any[] }
const casa = (data: any) => prisma.clinica.update({ where: { id: quem }, data })

test.before(async () => {
    await new Promise<void>(ok => zap.listen(0, '127.0.0.1', ok))
    process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(zap.address() as AddressInfo).port}`; process.env.EVOLUTION_API_KEY = 'x'
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-11T08:00:00Z') })
    ;({ prisma } = await import('../../lib/prisma')); (await import('../../lib/ritmo')).ritmo.pausa = () => 0
    painel = await import('../../app/api/calendario/route'); ficha = await import('../../app/api/contatos/[id]/route'); profissionais = await import('../../app/api/clinica/profissionais/route')
    pend = await import('../../app/api/calendario/pendencias/route'); seguir = await import('../../app/api/follow-up/route'); detalhes = await import('../../app/api/contatos/[id]/detalhes/route')
    stats = await import('../../app/api/stats/route'); feito = await import('../../app/api/contatos/[id]/procedimentos/route')
    reservar = await import('../../app/api/agendamento-publico/reservar/route'); horarios = await import('../../app/api/agendamento-publico/horarios/route'); alterar = await import('../../app/api/agendamento-publico/alterar/route')
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS instancias_clinica (id SERIAL PRIMARY KEY, user_id INT, evolution_instance TEXT, status_conexao TEXT)` // tabela antiga, fora do schema do Prisma
    await prisma.clinica.updateMany({ data: { evolutionInstance: null } })
    const c = await prisma.clinica.create({ data: { nome: 'Aurora', nomeClinica: 'Aurora', email: `pilar${Math.random()}@exemplo.test`, senha: 'x', timezone: 'Europe/Madrid', moeda: 'EUR', idioma: 'es-ES', pais: 'ES', status: 'ativo', nivel: 3, plano: 'premium', horarioSemana: '10:00 às 19:00', almocoSemana: '14:00 às 15:00', intervaloAtendimento: 0,
        funcionalidades: JSON.stringify({ lembrete_24h: true, lembrete_2h: true }), configuracoes: { aplicativo: { ligado: true, aprovar: false, mostrar: { marcar: true }, diasParaFrente: 30 } } } as any })
    quem = c.id
    prof = (await prisma.profissional.create({ data: { clinicaId: quem, nome: 'Pilar', isDono: true, noAplicativo: true } as any })).id
    // Como a tela de cadastro grava: sem profissional. Era por isso que a Agenda não achava o procedimento.
    proc = (await prisma.procedimento.create({ data: { clinicaId: quem, nome: 'Micropigmentação de sobrancelhas', duracao: 120, valor: 350, exigeSinal: true, valorSinal: 80 } as any })).id
})
test.beforeEach(async () => { await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); await prisma.contato.deleteMany({ where: { clinicaId: quem } }); sairam.length = 0; await casa({ cobrarParaAgendar: false, valorSinalPadrao: null, evolutionInstance: null }) })
test.after(async () => { zap.close(); await casa({ status: 'inativo', evolutionInstance: null }); await prisma.$disconnect() })

test('a receber: 2 horários de 350 com 2 sinais de 80 pagos = 540 a receber e 160 que já entraram', async () => {
    assert.deepEqual([(await conta()).horarios, (await conta()).falta], [0, 0])
    const a = await marca(), b = await marca({ nomePaciente: 'Marta Gil', telefone: '+34612000999', horario: '15:00' })
    assert.equal((await conta()).falta, 700)
    for (const x of [a, b]) await muda({ id: x.id, sinalPago: true })
    const c = await conta(); assert.deepEqual([c.horarios, c.entrou, c.falta, c.moeda, c.semPreco, c.sinalSemValor], [2, 160, 540, 'EUR', 0, 0])
    assert.equal((await conta(`&profissionalId=${prof}`)).falta, 540); assert.equal((await conta('&profissionalId=outra')).falta, 0)
    await muda({ id: b.id, status: 'cancelado' }); const d = await conta(); assert.deepEqual([d.horarios, d.entrou, d.falta], [1, 80, 270], 'cancelado não entra')
    await muda({ id: a.id, status: 'noshow' }); assert.equal((await conta()).horarios, 0, 'falta não entra')
})
test('serviço sem preço não vira zero calado', async () => {
    await marca({ procedimento: 'Avaliação', duracao: 30 }); const c = await conta()
    assert.deepEqual([c.horarios, c.falta, c.semPreco], [1, 0, 1])
})
test('a ficha: sinal pago e quanto falta; "valor investido" só depois de atendida', () => {
    const t = (s: string, v: any = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]), d = (v: number) => String(v), conta = { valor: 350, entrou: 80, falta: 270 }
    assert.deepEqual(frasesDaConta(t, d, { status: 'confirmado', conta }), ['Sinal pago 80 · Falta 270'])
    assert.deepEqual(frasesDaConta(t, d, { status: 'pendente', conta: { valor: 350, entrou: 0, falta: 350 } }), ['Falta receber 350'])
    assert.deepEqual(frasesDaConta(t, d, { status: 'pendente', conta: { valor: null, entrou: 0, falta: null } }), ['serviço sem preço'])
    assert.deepEqual(frasesDaConta(t, d, { status: 'realizado', conta, gravado: 350 }), ['Valor investido: 350'])
    assert.deepEqual(frasesDaConta(t, d, { status: 'confirmado', conta, semLer: true }), ['Não consegui ler o valor deste horário agora.'])
})
test('sinal pago confirma; desfazer e confirmar de novo não manda a mensagem duas vezes', async () => {
    await casa({ evolutionInstance: 'aurora' }); sairam.length = 0
    const r = await noLink('11:00'); assert.equal(r.http, 200, JSON.stringify(r).slice(0, 300)); const id = r.agendamento?.id ?? r.id
    await new Promise(ok => setTimeout(ok, 300)); const antes = sairam.length
    const x = await muda({ id, sinalPago: true, status: 'confirmado' }); assert.deepEqual([x.http, x.status, x.pixPago], [200, 'confirmado', true])
    assert.equal(sairam.length, antes + 1, 'a confirmação sai uma vez')
    const y = await muda({ id, sinalPago: false, status: 'pendente' }); assert.deepEqual([y.status, y.pixPago], ['pendente', false])
    const z = await muda({ id, sinalPago: true, status: 'confirmado' }); assert.equal(z.status, 'confirmado'); assert.match(z.aviso, /não mandei de novo/)
    assert.equal(sairam.length, antes + 1, 'sem mensagem repetida')
})
test('horário marcado à mão: o sinal confirma e nenhuma mensagem sai', async () => {
    await casa({ evolutionInstance: 'aurora' }); const a = await marca(); sairam.length = 0
    assert.equal((await muda({ id: a.id, sinalPago: true, status: 'confirmado' })).status, 'confirmado'); assert.equal(sairam.length, 0)
})
test('a filha com o WhatsApp da mãe: a alergia de uma não aparece na outra, nem em outra clínica', async () => {
    const mae = await marca(), id = (await prisma.agendamento.findUniqueOrThrow({ where: { id: mae.id } })).contatoId
    await prisma.contato.update({ where: { id }, data: { notas: 'alergia a níquel' } })
    const filha = await marca({ nomePaciente: 'Vega García', horario: '15:00', mesmaPessoa: false }); await prisma.agendamento.update({ where: { id: filha.id }, data: { contatoId: null } })
    assert.equal((await anota(filha.id, 'alergia a lidocaína')).http, 200)
    const l = await naAgenda(), de = (x: string) => l.find(a => a.id === x).alergias.join('|')
    assert.match(de(filha.id), /lidoca/); assert.doesNotMatch(de(filha.id), /níquel/); assert.match(de(mae.id), /níquel/); assert.doesNotMatch(de(mae.id), /lidoca/)
    assert.equal((await prisma.contato.findUniqueOrThrow({ where: { id } })).notas, 'alergia a níquel', 'a ficha da mãe não muda')
    assert.equal((await anota(filha.id, 'outra coisa', 'o que estava antes')).http, 409); assert.equal((await anota('nao-existe', 'x')).http, 404); assert.equal((await anota(filha.id, 'x'.repeat(5001))).http, 400)
    // O nome corrigido leva a anotação.
    await muda({ id: filha.id, nomePaciente: 'Vega García Ruiz' }); assert.match((await naAgenda()).find(a => a.id === filha.id).alergias.join(), /lidoca/)
    const dona = quem; quem = dona + 999999; assert.equal((await anota(filha.id, 'de outra')).http, 404); quem = dona
    const f = await ler(await detalhes.GET(new Request('http://x/'), { params: Promise.resolve({ id: String(id) }) })); assert.equal(f.daAgenda.length, 0, 'a ficha da mãe não lê a da filha')
    assert.deepEqual(f.agendamentos.map((a: any) => a.conta.falta), [350])
})
test('o primeiro horário livre respeita o expediente, o almoço e quem já está marcada', async () => {
    assert.equal((await livre(`data=${DIA}`)).hora, '10:00'); await marca({ horario: '10:00' }); assert.equal((await livre(`data=${DIA}`)).hora, '12:00')
    await marca({ horario: '12:00', nomePaciente: 'Marta Gil', telefone: '+34612000999' }); assert.equal((await livre(`data=${DIA}`)).hora, '15:00')
    assert.equal((await livre('data=2027-01-17')).porque, 'fechado'); assert.equal((await livre('data=2027-01-04')).porque, 'passou')
})
test('mensagem ligada sem texto não é gravada; desligada pode ficar sem', async () => {
    const grava = async (ativo: boolean, mensagem: string) => (await seguir.POST(pedir('POST', { configs: [{ tipo: 'pos_24h', ativo, mensagem, diasDelay: null, horasDelay: 24 }] }))).status
    assert.equal(await grava(true, '   '), 400); assert.equal(await grava(false, ''), 200); assert.equal(await grava(true, 'Hola {nome_cliente}'), 200)
})
test('o toque que cai no que apareceu no lugar do botão não vale, uma vez só e por dois segundos', () => {
    const a = { x: 100, y: 200, sumiu: 5000 }
    assert.equal(caiuNoQueApareceu(a, { x: 104, y: 203, em: 6500 }, false), true); assert.equal(caiuNoQueApareceu(a, { x: 104, y: 203, em: 7100 }, false), false)
    assert.equal(caiuNoQueApareceu(a, { x: 200, y: 203, em: 5500 }, false), false); assert.equal(caiuNoQueApareceu(a, { x: 104, y: 203, em: 5500 }, true), false); assert.equal(caiuNoQueApareceu({ x: 100, y: 200 }, { x: 100, y: 200, em: 5500 }, false), false)
})
test('"a partir de" avisa que o total pode ser maior; valor escrito à mão já é certo', async () => {
    const p = await prisma.procedimento.create({ data: { clinicaId: quem, nome: 'Remoção', duracao: 30, valor: 300, valorMin: 300 } as any })
    const a = await marca({ procedimento: 'Remoção', duracao: 30 }); let c = await conta(); assert.deepEqual([c.falta, c.minimo], [300, 1])
    await prisma.agendamento.update({ where: { id: a.id }, data: { valor: 420 } }); c = await conta(); assert.deepEqual([c.falta, c.minimo], [420, 0]); await prisma.procedimento.delete({ where: { id: p.id } })
})
test('nome parecido no mesmo WhatsApp: a agenda manda conferir, sem misturar; a cópia antiga some; excluir a ficha leva a anotação', async () => {
    const a = await marca({ nomePaciente: 'Bia', telefone: '+34611000111' }); await anota(a.id, 'alergia a látex')
    const b = await marca({ nomePaciente: 'Bia Souza', telefone: '+34611000111', horario: '15:00', mesmaPessoa: false }); let l = await naAgenda()
    assert.deepEqual([l.find(x => x.id === b.id).alergias, l.find(x => x.id === b.id).alergiaDe], [[], ['Bia']]); assert.deepEqual(l.find(x => x.id === a.id).alergiaDe, [])
    const linhas = () => prisma.$queryRaw`SELECT nome, telefone, notas FROM anotacoes_da_agenda WHERE clinica_id = ${quem} AND notas LIKE '%látex%'`
    await muda({ id: b.id, status: 'cancelado' }); await muda({ id: a.id, telefone: '+34611000222' }); const n = await linhas()
    assert.deepEqual(n.map((x: any) => [x.nome, x.telefone.replace(/\D/g, '')]), [['Bia', '34611000222']], 'mudou de número, não duplicou')
    l = await naAgenda(); assert.match(l.find(x => x.id === a.id).alergias.join(), /látex/)
    const fichaId = (await prisma.agendamento.findUniqueOrThrow({ where: { id: a.id } })).contatoId, apagar = (id: number) => ficha.DELETE(new Request('http://x/'), { params: Promise.resolve({ id: String(id) }) })
    assert.equal((await apagar(fichaId)).status, 200); assert.equal((await linhas()).length, 1, 'ainda tem horário marcado: a alergia fica no horário')
    const f2 = await prisma.contato.create({ data: { clinicaId: quem, nome: 'Bia', telefone: '34611000222' } }); await muda({ id: a.id, status: 'cancelado' })
    assert.equal((await apagar(f2.id)).status, 200); assert.equal((await linhas()).length, 0)
})
