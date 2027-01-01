// Os dias fechados (PUT /api/clinica) e a lista de fichas mandadas à mão (PATCH /api/anamnese/enviar), gravados de verdade num
// Postgres de teste, com a rota e o SQL de produção. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Prisma } from '@prisma/client'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'
let quem = 0, outra = 0
const modulo = require.resolve('next-auth')
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, children: [], paths: [], exports: { getServerSession: async () => ({ user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: 'g@exemplo.test' } }) } } as any
const { prisma } = require('../../lib/prisma') as typeof import('../../lib/prisma')
const clinica = require('../../app/api/clinica/route') as typeof import('../../app/api/clinica/route')
const link = require('../../app/api/agendamento-publico/horarios/route') as typeof import('../../app/api/agendamento-publico/horarios/route')
const enviar = require('../../app/api/anamnese/enviar/route') as typeof import('../../app/api/anamnese/enviar/route')
const fichas = require('../../app/api/anamnese/route') as typeof import('../../app/api/anamnese/route')
let prof = '', modelo = '', pessoa = 0
const nova = (configuracoes: any) => prisma.clinica.create({ data: { nome: 'G', nomeClinica: 'G', email: `g${Math.random()}@exemplo.test`, senha: 'x', timezone: 'Europe/Madrid', status: 'ativo', nivel: 3, horarioSemana: '09:00 às 18:00', configuracoes } as any })
const guardado = async (id = quem) => (await prisma.clinica.findUniqueOrThrow({ where: { id } })).configuracoes as any
const pedir = (corpo: unknown) => new Request('http://x/', { method: 'PUT', body: JSON.stringify(corpo) })

test.before(async () => {
    quem = (await nova({ aplicativo: { ateDias: 60 }, mensagens: { oi: 'á' } })).id; outra = (await nova({ cor: 'azul' })).id
    prof = (await prisma.profissional.create({ data: { clinicaId: quem, nome: 'Ana', isDono: true, noAplicativo: true } as any })).id
    modelo = (await prisma.modeloAnamnese.create({ data: { clinicaId: quem, titulo: 'Ficha', perguntas: [], procedimentoIds: [], ativo: true } as any })).id
    pessoa = (await prisma.contato.create({ data: { clinicaId: quem, nome: 'Carmen', telefone: '34600100001' } as any })).id
})
test.after(async () => {
    await prisma.modeloAnamnese.deleteMany({ where: { clinicaId: quem } }); await prisma.contato.deleteMany({ where: { clinicaId: quem } }); await prisma.profissional.deleteMany({ where: { clinicaId: quem } })
    await prisma.clinica.deleteMany({ where: { id: { in: [quem, outra] } } }); await prisma.$disconnect()
})

test('fechar a segunda grava só essa chave, some do link da cliente, e quem não manda os dias não reabre', async () => {
    const segundas = async () => {
        const { dias } = await (await link.GET(new Request(`http://x/?profissionalId=${prof}&data=2027-01-11&dias=14`))).json()
        return dias.filter((d: any) => new Date(`${d.data}T00:00:00Z`).getUTCDay() === 1).map((d: any) => d.horarios.length > 0)
    }
    const antes = await guardado(); assert.deepEqual(await segundas(), [true, true])
    const r = await clinica.PUT(pedir({ diasFechados: [1] })); assert.equal(r.status, 200); assert.deepEqual((await r.json()).diasFechados, [1])
    assert.deepEqual(await guardado(), { ...antes, diasFechados: [1] }); assert.deepEqual(await segundas(), [false, false])
    const velha = await clinica.PUT(pedir({ horarioSemana: '10:00 às 18:00' })); assert.deepEqual((await velha.json()).diasFechados, [1], 'a tela antiga recebe o que ficou gravado')
    assert.deepEqual((await guardado()).diasFechados, [1]); assert.deepEqual(await segundas(), [false, false])
    await clinica.PUT(pedir({ diasFechados: [] })); assert.deepEqual(await segundas(), [true, true])
    assert.deepEqual(await guardado(outra), { cor: 'azul' }, 'a outra clínica não muda')
})
test('PATCH /api/configuracoes e a tela de voz juntam só o que mudou: o que outro gravou no meio fica, e o protegido não entra', async () => {
    const config = require('../../app/api/configuracoes/route') as typeof import('../../app/api/configuracoes/route'), antes = await guardado()
    const patch = (corpo: unknown) => config.PATCH(pedir(corpo) as any)
    await Promise.all([patch({ a: 1 }), patch({ b: [2] }), patch({ configuracoes: { sumidosDias: 30 } }), patch({ configuracoes: { satisfacaoAtiva: false } }), clinica.PUT(pedir({ diasFechados: [2] }))])
    assert.deepEqual(await guardado(), { ...antes, a: 1, b: [2], configuracoes: { sumidosDias: 30, satisfacaoAtiva: false }, diasFechados: [2] })
    assert.equal((await patch({ pacote_clonagem: true, lembretes: ['x'], a: null })).status, 200)
    const agora = await guardado(); assert.deepEqual([agora.a, 'pacote_clonagem' in agora, 'lembretes' in agora], [null, false, false]); assert.equal((await patch([1])).status, 400)
    const r = await clinica.PUT(pedir({ configuracoes: { ...agora, tipo_voz_ativa: 'tts', diasFechados: [], somente_painel: true } })); assert.equal(r.status, 200)
    assert.deepEqual((await r.json()).configuracoes, { ...agora, tipo_voz_ativa: 'tts' }, 'a resposta já traz o que ficou'); assert.deepEqual(await guardado(), { ...agora, tipo_voz_ativa: 'tts' })
    for (const nada of [Prisma.DbNull, Prisma.JsonNull]) { await prisma.clinica.update({ where: { id: outra }, data: { configuracoes: nada } }); const eu = quem; quem = outra; try { await patch({ cor: 'azul' }) } finally { quem = eu }; assert.deepEqual(await guardado(outra), { cor: 'azul' }) }
})
test('a cota soma no banco, e a marca do aviso e a pausa não desfazem o que foi gravado ao mesmo tempo', async () => {
    const { incrementFeature, getUso } = require('../../lib/feature-limits') as typeof import('../../lib/feature-limits'), { juntarConfiguracoes } = require('../../lib/juntar-configuracoes') as typeof import('../../lib/juntar-configuracoes')
    const pausar = require('../../app/api/iara/pausar/route') as typeof import('../../app/api/iara/pausar/route'), antes = await guardado()
    try {
        await incrementFeature(quem, 'mensagensIA'); const totais = await Promise.all(Array.from({ length: 5 }, () => incrementFeature(quem, 'mensagensIA')))
        assert.deepEqual(totais.sort((a, b) => a - b), [2, 3, 4, 5, 6]); assert.equal(await getUso(quem, 'mensagensIA'), 6)
    } finally { await prisma.usoFeature.deleteMany({ where: { clinicaId: quem } }) }
    const [,,, r] = await Promise.all([juntarConfiguracoes(quem, {}, { aviso80: '2027-01' }, 'avisosCota'), juntarConfiguracoes(quem, {}, { aviso100: '2027-01' }, 'avisosCota'), juntarConfiguracoes(quem, { z: 1 }), pausar.POST(pedir({ acao: 'ferias', dataRetorno: '2099-01-10', mensagemFerias: 'Volto logo' }) as any)])
    assert.equal(r.status, 200); assert.deepEqual(await guardado(), { ...antes, z: 1, avisosCota: { aviso80: '2027-01', aviso100: '2027-01' }, feriasTe: '2099-01-10', mensagemFerias: 'Volto logo' })
    assert.equal((await pausar.POST(pedir({ acao: 'retomar' }) as any)).status, 200); const c = await prisma.clinica.findUniqueOrThrow({ where: { id: quem } }); assert.deepEqual([c.status, (c.configuracoes as any).feriasTe, (c.configuracoes as any).z], ['ativo', null, 1])
})
test('a lista de envios: o mais novo em cima, guarda 60, dois ao mesmo tempo ficam os dois, e volta na tela', async () => {
    const antes = await guardado(), mandar = (modo: string) => enviar.PATCH(pedir({ modeloId: modelo, contatoId: pessoa, modo }) as any)
    assert.equal((await mandar('copiado')).status, 200); await Promise.all([mandar('aberto'), mandar('aberto')])
    const lista = (await guardado()).fichasEnviadas; assert.deepEqual(lista.map((e: any) => e.modo), ['aberto', 'aberto', 'copiado'])
    assert.deepEqual({ ...(await guardado()), fichasEnviadas: 0 }, { ...antes, fichasEnviadas: 0 })
    const tela = await (await fichas.GET()).json(); assert.deepEqual(tela.enviadas.map((e: any) => [e.modo, e.nome, e.titulo]), [['aberto', 'Carmen', 'Ficha'], ['aberto', 'Carmen', 'Ficha'], ['copiado', 'Carmen', 'Ficha']])
    for (let i = 0; i < 60; i++) await mandar('copiado')
    const some = (await prisma.contato.create({ data: { clinicaId: quem, nome: 'Apagada', telefone: '34600100002' } as any })).id
    await enviar.PATCH(pedir({ modeloId: modelo, contatoId: some, modo: 'copiado' }) as any); await prisma.contato.delete({ where: { id: some } })
    assert.ok((await (await fichas.GET()).json()).enviadas.every((e: any) => e.nome === 'Carmen' && e.telefone), 'cliente apagada não deixa linha vazia')
    const cheia = (await guardado()).fichasEnviadas; assert.equal(cheia.length, 60); assert.ok(cheia.every((e: any) => e.modo === 'copiado'))
    assert.equal((await mandar('inventado')).status, 400); assert.equal((await enviar.PATCH(pedir({ modeloId: modelo, contatoId: 999999999, modo: 'copiado' }) as any)).status, 404)
})
