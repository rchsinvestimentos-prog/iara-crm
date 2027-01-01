// A cota de mensagens e a pausa da IARA gravam só o que é delas em configuracoes. Sem banco: o SQL é lido, não executado (o de
// verdade é testado em gravar-no-banco.ts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Prisma } from '@prisma/client'
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }
let guardado: any = {}, status = 'ativo', avisos: string[] = [], enquantoEnvia = () => {}
const uso = new Map<string, number>()
fingir('next-auth', { getServerSession: async () => ({ user: { userType: 'cliente', clinicaIdReal: 1, id: '1', email: 'g@exemplo.test' } }) })
fingir('../../lib/engine/sender', { sendText: async (_: any, texto: string) => { avisos.push(texto); await null; enquantoEnvia(); return true } })
fingir('../../lib/prisma', { prisma: {
    // Junta como o comando manda: JSON solto na raiz, e o segundo JSON dentro da chave nomeada
    $executeRaw: async (partes: TemplateStringsArray, ...valores: any[]) => {
        const { sql, values } = Prisma.sql(partes as any, ...valores); assert.match(sql, /^\s*UPDATE users SET configuracoes = \(CASE/)
        const [novas, dentro] = values.filter(v => String(v).startsWith('{')).map(v => JSON.parse(v as string)), chave = values.find(v => typeof v === 'string' && !v.startsWith('{')) as string
        guardado = { ...guardado, ...novas, ...(dentro && { [chave]: { ...guardado[chave], ...dentro } }) }
        return values.at(-1) === 1 ? 1 : 0
    },
    usoFeature: {
        findUnique: async ({ where: { clinicaId_feature_mesAno: c } }: any) => uso.has(c.mesAno) ? { usado: uso.get(c.mesAno) } : null,
        // A soma é do banco: aqui só vale `increment`, nunca um total calculado na memória
        upsert: async ({ where: { clinicaId_feature_mesAno: c }, update, create }: any) => { assert.deepEqual(Object.keys(update.usado), ['increment']); const usado = uso.has(c.mesAno) ? uso.get(c.mesAno)! + update.usado.increment : create.usado; uso.set(c.mesAno, usado); return { usado } },
    },
    clinica: { findUnique: async () => ({ status, configuracoes: guardado }), update: async ({ data }: any) => { assert.deepEqual(Object.keys(data), ['status']); status = data.status; return { nomeAssistente: 'Bia' } } },
    $transaction: async (l: any[]) => Promise.all(l),
} })
const quota = require('../../lib/engine/quota') as typeof import('../../lib/engine/quota'), { getLimite } = require('../../lib/feature-limits') as typeof import('../../lib/feature-limits')
const pausar = require('../../app/api/iara/pausar/route'), casa = (id = 1) => ({ id, nivel: 1, whatsappDoutora: '5511999990000', configuracoes: structuredClone(guardado) }) as any
const limite = getLimite(1, 'mensagensIA'), em80 = Math.floor(limite * 0.8)
test.beforeEach(() => { guardado = { lembretes: ['a'] }; avisos = []; uso.clear(); enquantoEnvia = () => {}; status = 'ativo'; test.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-15T15:00:00Z') }) })
test.afterEach(() => test.mock.timers.reset())

test('duas mensagens ao mesmo tempo contam duas, e o aviso dos 80% sai uma vez', async () => {
    uso.set('2026-12', em80 - 1); const c = casa()
    await Promise.all([quota.registrarMensagem(c), quota.registrarMensagem(c)])
    assert.equal(uso.get('2026-12'), em80 + 1); assert.equal(avisos.length, 1); assert.deepEqual(guardado, { lembretes: ['a'], avisosCota: { aviso80: '2026-12' } })
    const r = await quota.podeResponder(c); assert.deepEqual([r.permitido, r.usado, r.limite, r.restante], [true, em80 + 1, limite, limite - em80 - 1])
})
test('marcar o aviso não desfaz o envio, a pausa nem o outro aviso gravados enquanto ele saía', async () => {
    uso.set('2026-12', em80 - 1); enquantoEnvia = () => { guardado = { ...guardado, lembretes: ['b', 'a'], feriasTe: '2027-01-10', avisosCota: { aviso100: '2026-12' } } }
    await quota.registrarMensagem(casa()); assert.deepEqual(guardado, { lembretes: ['b', 'a'], feriasTe: '2027-01-10', avisosCota: { aviso100: '2026-12', aviso80: '2026-12' } })
})
test('virou o mês: a conta recomeça do zero e o aviso pode sair de novo; no mesmo mês, não', async () => {
    uso.set('2026-12', limite); await quota.tratarEstouro(casa(), '5511'); assert.equal(avisos.length, 2)
    await quota.tratarEstouro(casa(), '5511'); assert.equal(avisos.length, 3, 'a paciente é respondida, a dona não é avisada outra vez')
    test.mock.timers.setTime(new Date('2027-01-15T15:00:00Z').getTime())
    await quota.registrarMensagem(casa()); assert.deepEqual([uso.get('2026-12'), uso.get('2027-01')], [limite, 1]); assert.equal((await quota.podeResponder(casa())).usado, 1)
    await quota.tratarEstouro(casa(), '5511'); assert.equal(avisos.length, 5); assert.deepEqual(guardado.avisosCota, { aviso100: '2027-01' })
})
test('não deu para marcar o aviso: fica no registro e a mensagem segue', async t => {
    const erro = t.mock.method(console, 'error', () => {}); uso.set('2026-12', em80 - 1); await quota.registrarMensagem(casa(2)); assert.equal(erro.mock.callCount(), 1)
})
test('pausar, férias e retomar mudam só as férias e o status', async () => {
    const pedir = async (corpo: any) => (await pausar.POST(new Request('http://x/', { method: 'POST', body: JSON.stringify(corpo) }))).status, resto = guardado
    assert.equal(await pedir({ acao: 'ferias', dataRetorno: '2027-01-10', mensagemFerias: 'Volto logo' }), 200); assert.deepEqual([status, guardado], ['pausado', { ...resto, feriasTe: '2027-01-10', mensagemFerias: 'Volto logo' }])
    const { dataDeRetorno } = require('../../lib/ferias') as typeof import('../../lib/ferias')
    for (const [acao, fica] of [['pausar', 'pausado'], ['retomar', 'ativo']]) { guardado.feriasTe = '2027-01-10'; assert.equal(await pedir({ acao }), 200); assert.deepEqual([status, guardado.lembretes, dataDeRetorno(guardado), guardado.mensagemFerias], [fica, ['a'], null, null]) }
    const v = await (await pausar.GET()).json(); assert.deepEqual([v.pausada, v.feriasTe, v.mensagemFerias], [false, null, null])
    status = 'inativo'; const antes = structuredClone(guardado); for (const acao of ['pausar', 'ferias', 'retomar']) assert.equal(await pedir({ acao, dataRetorno: '2027-02-01' }), 409); assert.deepEqual([status, guardado], ['inativo', antes], 'conta desligada continua desligada')
})
