// Uma coluna nova que ainda não chegou ao banco não pode calar a IARA nem fazer a IARA falar por cima da profissional.
// Só roda no banco iara_prova: tira contatos.idioma e devolve no fim.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
import { prisma } from '../../lib/prisma'
import { checkPausa } from '../../lib/engine/pipeline'
import { getClientMemory } from '../../lib/engine/memory'
import { autoCaptureCRM } from '../../lib/auto-capture'
import { acharContato } from '../../lib/agenda/depois'

const tel = '5511999990001', pausada = '5511999990002'
let clinicaId = 0
const erros: string[] = []
const original = console.error
/** Roda com console.error guardado: a prova é que o erro aparece. */
const comLog = async <T>(f: () => Promise<T>) => { erros.length = 0; console.error = (...a: any[]) => { erros.push(a.map(String).join(' ')) }; try { return await f() } finally { console.error = original } }

test.before(async () => {
    await prisma.agendamento.deleteMany(); await prisma.contato.deleteMany(); await prisma.crmColuna.deleteMany(); await prisma.procedimento.deleteMany(); await prisma.profissional.deleteMany(); await prisma.clinica.deleteMany()
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS status_conversa (id SERIAL PRIMARY KEY, telefone_cliente TEXT, user_id INT, pausa_ate TIMESTAMPTZ, motivo TEXT, updated_at TIMESTAMPTZ, UNIQUE (telefone_cliente, user_id))`
    clinicaId = (await prisma.clinica.create({ data: { nome: 'C', nomeClinica: 'C', email: 'c@exemplo.test', senha: 'x' } as any })).id
    await prisma.contato.create({ data: { clinicaId, telefone: tel, nome: 'Ana', notas: 'Alergia a látex' } as any })
    await prisma.contato.create({ data: { clinicaId, telefone: pausada, nome: 'Bia', iaPausada: true } as any })
    await prisma.$executeRawUnsafe('ALTER TABLE contatos DROP COLUMN idioma')
})
test.after(async () => {
    await prisma.$executeRawUnsafe('ALTER TABLE contatos ADD COLUMN IF NOT EXISTS idioma VARCHAR(5)')
    await prisma.$disconnect()
})

test('sem a coluna idioma: pausa, memória, captura e agenda continuam lendo a ficha', async () => {
    await assert.rejects(prisma.contato.findFirst({ where: { clinicaId } }), /idioma/) // a coluna falta mesmo
    assert.equal(await checkPausa(clinicaId, pausada), true)
    assert.equal(await checkPausa(clinicaId, tel), false)
    assert.match((await getClientMemory(clinicaId, tel))?.resumoGeral || '', /látex/)
    assert.equal((await autoCaptureCRM({ clinicaId, telefone: tel, pushName: 'Ana' }))?.etapa, 'novo')
    assert.equal((await autoCaptureCRM({ clinicaId, telefone: '5511999990003', pushName: 'Nova' }))?.nome, 'Nova')
    assert.ok((await acharContato(clinicaId, tel))?.id)
})
test('não deu para ler a pausa: a IARA cala e o erro aparece no log', async () => {
    await prisma.$executeRawUnsafe('ALTER TABLE contatos RENAME TO contatos_fora')
    try {
        assert.equal(await comLog(() => checkPausa(clinicaId, tel)), true)
        assert.match(erros.join('\n'), /não consegui ler a pausa de 5511999990001.*NÃO vai responder/)
    } finally { await prisma.$executeRawUnsafe('ALTER TABLE contatos_fora RENAME TO contatos') }
    await prisma.$executeRawUnsafe('ALTER TABLE status_conversa RENAME TO status_fora')
    try { assert.equal(await comLog(() => checkPausa(clinicaId, tel)), true); assert.equal(erros.length, 1) }
    finally { await prisma.$executeRawUnsafe('ALTER TABLE status_fora RENAME TO status_conversa') }
    assert.equal(await checkPausa(clinicaId, tel), false)
})
