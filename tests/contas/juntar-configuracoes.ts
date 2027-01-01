// As rotas da clínica que gravam em configuracoes mandam para o banco só as chaves que mudaram, sem as protegidas. Sem banco: o
// SQL de verdade é testado em gravar-no-banco.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }
let pais = 'BR', guardado: any = {}, gravou: any[] = [], comandos = 0, linhas = 1
fingir('next-auth', { getServerSession: async () => ({ user: { userType: 'cliente', clinicaIdReal: 1, id: '1', email: 'g@exemplo.test' } }) })
fingir('../../lib/prisma', { prisma: {
    clinica: { findUnique: async () => ({ id: 1, pais, configuracoes: guardado }), update: async ({ data }: any) => { assert.equal('configuracoes' in data, false, 'o JSON inteiro não é regravado'); return { id: 1, senha: 's', configuracoes: guardado } } },
    $transaction: async (l: any[]) => Promise.all(l),
} })
fingir('../../lib/juntar-configuracoes', { juntarConfiguracoes: async (_: number, novas: any, naGaveta?: any) => { comandos++; gravou.push(naGaveta ? [novas, naGaveta] : novas); return linhas } })
const config = require('../../app/api/configuracoes/route'), clinica = require('../../app/api/clinica/route')
const pedir = (rota: any, corpo: unknown) => { gravou = []; comandos = 0; return rota(new Request('http://x/', { method: 'PUT', body: JSON.stringify(corpo) })) }
const { warn } = console; test.before(() => { console.warn = () => {} }); test.after(() => { console.warn = warn })

test('PATCH /api/configuracoes: um comando, só o que veio, sem as protegidas; a gaveta é juntada à parte', async () => {
    guardado = { aplicativo: { ateDias: 60 }, lembretes: ['a'] }
    assert.equal((await pedir(config.PATCH, { aniversarioConfig: { ativo: true }, lembretes: [], pacote_clonagem: true })).status, 200); assert.deepEqual(gravou, [{ aniversarioConfig: { ativo: true } }]); assert.equal(comandos, 1)
    await pedir(config.PATCH, { x: 1, configuracoes: { sumidosDias: 30 } }); assert.deepEqual(gravou, [[{ x: 1 }, { sumidosDias: 30 }]])
    for (const ruim of [[1], null, 'x']) { assert.equal((await pedir(config.PATCH, ruim)).status, 400); assert.equal(comandos, 0) }
    linhas = 0; assert.equal((await pedir(config.PATCH, { x: 1 })).status, 404); linhas = 1
})
test('feriados: nenhuma tela grava por cima; só salvar o horário com a opção à vista conta como decisão', async () => {
    guardado = { feriados: { trabalho: ['2027-01-06'], fechados: [] } }
    await pedir(clinica.PUT, { configuracoes: { feriados: { trabalho: [], fechados: [] } } }); assert.equal(comandos, 0)
    await pedir(config.PATCH, { feriados: { decidiu: true } }); assert.deepEqual(gravou, [{}])
    await pedir(clinica.PUT, { atendeFeriado: false }); assert.ok(!JSON.stringify(gravou).includes('decidiu'), 'tela antiga, aberta antes desta versão')
    await pedir(clinica.PUT, { nomeClinica: 'N', feriadosAVista: true }); assert.ok(!JSON.stringify(gravou).includes('decidiu'), 'sem dizer se atende')
    await pedir(clinica.PUT, { atendeFeriado: false, feriadosAVista: true }); assert.ok(!JSON.stringify(gravou).includes('decidiu'), 'sem país, a tela não mostrou feriado nenhum')
    pais = 'ES'
    for (const atendeFeriado of [false, true]) { await pedir(clinica.PUT, { atendeFeriado, feriadosAVista: true }); assert.deepEqual((gravou as any[]).at(-1).at(-1), { decidiu: true }) }
    pais = 'BR'
})
test('PUT /api/clinica: a tela de voz devolve tudo e grava só a chave que mudou; os dias fechados vão junto', async () => {
    guardado = { aplicativo: { ateDias: 60 }, pronuncias: [], diasFechados: [1], lembretes: ['a'] }
    await pedir(clinica.PUT, { configuracoes: { ...guardado, pronuncias: [{ escrita: 'a', falada: 'b' }], diasFechados: [], lembretes: [] } }); assert.deepEqual(gravou, [{ pronuncias: [{ escrita: 'a', falada: 'b' }] }])
    await pedir(clinica.PUT, { configuracoes: { ...guardado } }); assert.equal(comandos, 0, 'nada mudou, nada grava')
    await pedir(clinica.PUT, { nomeClinica: 'N', diasFechados: [2] }); assert.deepEqual(gravou, [{ diasFechados: [2], dadosPelaClinica: true }])
    guardado = null; await pedir(clinica.PUT, { configuracoes: { tipo_voz_ativa: 'tts' } }); assert.deepEqual(gravou, [{ tipo_voz_ativa: 'tts' }])
})
