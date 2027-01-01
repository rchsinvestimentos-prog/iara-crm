// O Início com o banco falhando e o lembrete de renovação com o WhatsApp recusando. Sem banco: o Prisma é de mentira.
import test from 'node:test'
import assert from 'node:assert/strict'
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.CRON_SECRET = 'segredo'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }

let quebra: RegExp | null = null, horarios: any[] = [], marcada: string | null = null, respostas: any[] = [], saiu: string[] = [], renova: Date
const clinica = () => ({ id: 1, nomeClinica: 'Prova', nome: 'Prova', nomeAssistente: 'IARA', nivel: 3, creditosDisponiveis: 900, creditosMensais: 1000, moeda: 'EUR', idioma: 'pt-BR', whatsappDoutora: '34600111222', evolutionInstance: 'x', evolutionApikey: null, proximaRenovacao: renova })
const bate = (l: any, w: any): boolean => Object.entries(w).every(([k, v]: any) => k === 'OR' ? v.some((x: any) => bate(l, x)) : k === 'NOT' ? !bate(l, v)
    : v && typeof v === 'object' && !(v instanceof Date) ? (!v.notIn || !v.notIn.includes(l[k])) && (!('not' in v) || l[k] !== v.not) && (!v.in || v.in.includes(l[k])) && (!v.gte || l[k] >= v.gte) && (!v.lt || l[k] < v.lt) : l[k] === v)
const falha = (o: string) => { if (quebra?.test(o)) throw new Error('banco fora do ar') }
fingir('../../lib/prisma', { prisma: {
    clinica: { findUnique: async () => clinica(), findMany: async () => [clinica()] },
    contato: { count: async () => 3 },
    procedimento: { findMany: async () => [{ nome: 'Peeling', valor: 200, ativo: true, profissionalId: null, profissionalIds: [] }] },
    agendamento: { findMany: async ({ where }: any) => { falha('agendamento.findMany'); return horarios.filter(h => bate(h, where)) } },
    $queryRaw: async (q: TemplateStringsArray) => { const t = q.join('?'); falha(t); return /AVG/.test(t) ? [{ avg: 4.5, count: BigInt(2) }] : /DISTINCT ON/.test(t) ? [] : [{ count: BigInt(7) }] },
    // O que o Postgres faz com as duas marcas do lembrete.
    $executeRaw: async (q: TemplateStringsArray, ...v: any[]) => {
        falha('marca'); const dia = v.at(-1)
        if (/jsonb_set/.test(q.join('?'))) { if (marcada === dia) return 0; marcada = dia; return 1 }
        if (marcada !== dia) return 0; marcada = null; return 1
    },
} })
fingir('next-auth', { getServerSession: async () => ({ user: { id: '1' } }) })
fingir('../../lib/auth', { authOptions: {}, getClinicaId: async () => 1 })
fingir('../../lib/engine/sender', { sendTextComDestino: async (_: any, texto: string) => { const r = respostas.shift() ?? { ok: true }; if (r.ok || r.incerto) saiu.push(texto); return r } })
const inicio = require('../../app/api/stats/route'), renovar = require('../../app/api/cron/lembrete-renovacao/route')
const calar = async (f: () => Promise<any>) => { const ditos: string[] = [], e = console.error, l = console.log; console.error = (...a) => { ditos.push(a.map(String).join(' ')) }; console.log = () => {}; try { return { ...(await f()), ditos } } finally { console.error = e; console.log = l } }
const ver = () => calar(async () => (await inicio.GET()).json())
const lembrar = () => calar(async () => (await renovar.GET({ nextUrl: new URL('http://x/?secret=segredo') })).json())

test.before(() => test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-20T12:00:00Z') }))
test.beforeEach(() => { quebra = null; horarios = []; marcada = null; respostas = []; saiu = []; renova = new Date('2027-01-22T12:00:00Z') })

test('procedimento anotado conta no mês em que foi feito; o marcado, no mês em que foi marcado', async () => {
    const h = (data: string, createdAt: string, o: any = {}) => ({ clinicaId: 1, procedimento: 'Peeling', valor: null, profissionalId: 'a', origem: 'painel', status: 'realizado', duracao: 0, data: new Date(data), createdAt: new Date(createdAt), ...o })
    horarios = [
        h('2026-12-15', '2027-01-20', { valor: 1000 }), // digitado hoje, feito em dezembro: fora
        h('2027-01-05', '2027-01-20', { valor: 30 }), h('2027-01-31', '2027-01-20', { valor: 4 }), // feitos em janeiro
        h('2027-02-01', '2027-01-20', { valor: 5000 }), // data de outro mês: fora
        h('2026-12-28', '2027-01-02', { duracao: 60, valor: 500 }), h('2027-02-10', '2027-01-20', { duracao: 60, status: 'confirmado' }), // marcados em janeiro
        h('2027-01-10', '2026-12-20', { duracao: 60, valor: 7000 }), // marcado em dezembro: fora, como antes
        h('2027-01-06', '2027-01-20', { status: 'cancelado', valor: 9000 }),
    ]
    const { roi } = await ver(); assert.deepEqual([roi.mesTodo.soma, roi.mesTodo.horarios, roi.mesTodo.semPreco], [30 + 4 + 500 + 200, 4, 0])
    assert.deepEqual([roi.faturamentoEstimado, roi.agendamentosMes], [0, 0], 'marcado à mão não é feito da IARA')
})
test('consulta que falha vai como null, e as outras continuam', async () => {
    const r = await ver(); assert.deepEqual([r.mensagensHoje, r.totalConversas, r.agendamentosHoje, r.clientesSumidos, r.npsMedio, r.roi.contatosMes, r.roi.tempoEconomizadoHoras], [7, 7, 7, 7, 4.5, 7, 0]); assert.deepEqual([r.conversasRecentes, r.ditos], [[], []])
    quebra = /agendamento/; let q = await ver(); assert.deepEqual([q.roi.faturamentoEstimado, q.roi.agendamentosMes, q.agendamentosHoje, q.mensagensHoje, q.roi.contatosMes], [null, null, null, 7, 7]); assert.equal(q.ditos.length, 2)
    quebra = /historico_conversas/; q = await ver(); assert.deepEqual([q.mensagensHoje, q.totalConversas, q.conversasRecentes, q.roi.mensagensMes, q.roi.tempoEconomizadoHoras, q.agendamentosHoje], [null, null, null, null, null, 7])
    quebra = /contatos|avaliacoes/; q = await ver(); assert.deepEqual([q.clientesSumidos, q.roi.contatosMes, q.npsMedio, q.totalAvaliacoes], [null, null, null, null])
})
test('renovação: recusa é erro e tenta de novo; enviada não repete; sem resposta não repete; a renovação seguinte avisa outra vez', async () => {
    respostas = [{ ok: false }]; let r = await lembrar(); assert.deepEqual([r.ok, r.erros, r.message, saiu.length], [false, 1, '0 lembretes enviados. 1 com erro.', 0]); assert.match(r.ditos.join(), /recusou/)
    r = await lembrar(); assert.deepEqual([r.ok, r.erros, r.message, saiu.length], [true, 0, '1 lembretes enviados.', 1])
    r = await lembrar(); assert.deepEqual([r.erros, r.detalhes[0].status, saiu.length], [0, 'ja_avisada', 1])
    renova = new Date('2027-02-21T12:00:00Z'); respostas = [{ ok: false, incerto: true }]; r = await lembrar(); assert.deepEqual([r.erros, saiu.length], [1, 2]); await lembrar(); assert.equal(saiu.length, 2)
    renova = new Date('2027-03-23T12:00:00Z'); quebra = /marca/; r = await lembrar(); assert.deepEqual([r.erros, saiu.length], [1, 2], 'sem conseguir marcar, não manda')
})
