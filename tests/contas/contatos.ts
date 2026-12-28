// Provas da ficha de contato. Rodam sem banco: a tabela é uma lista na memória.
import test from 'node:test'
import assert from 'node:assert/strict'
import { criarContato, editarContato, importarContatos, nomeGenerico } from '../../lib/contatos'

function banco(linhas: any[] = []) {
    const bate = (l: any, w: any) => Object.entries(w).every(([k, v]: any) =>
        v && typeof v === 'object' ? (v.in ? v.in.includes(l[k]) : 'not' in v ? l[k] !== v.not : false) : l[k] === v)
    const mudar = (l: any, data: any) => { for (const [k, v] of Object.entries(data)) if (v !== undefined) l[k] = v; return l }
    const conferir = (data: any, menos?: any) => {
        if (linhas.some(l => l !== menos && l.clinicaId === data.clinicaId && l.telefone === data.telefone)) throw Object.assign(new Error('único'), { code: 'P2002' })
    }
    return { linhas, contato: {
        findMany: async ({ where }: any) => linhas.filter(l => bate(l, where)),
        findFirst: async ({ where }: any) => linhas.find(l => bate(l, where)) || null,
        create: async ({ data }: any) => { conferir(data); const l = { id: linhas.length + 1, tags: [], notas: null, memoriaIA: null, ...data }; linhas.push(l); return l },
        update: async ({ where, data }: any) => mudar(linhas.find(l => bate(l, where)), data),
        updateMany: async ({ where, data }: any) => { const x = linhas.filter(l => bate(l, where)); x.forEach(l => mudar(l, data)); return { count: x.length } },
    } } as any
}
const ANA = () => ({ id: 1, clinicaId: 7, nome: 'Ana Souza', telefone: '5541999991234', tags: ['vip'], notas: 'alergia a lidocaína', memoriaIA: null, email: 'ana@exemplo.test' })

test('telefone repetido avisa e não troca o nome', async () => {
    const db = banco([ANA()])
    for (const telefone of ['5541999991234', '(41) 99999-1234', '+55 41 99999-1234']) {
        const r = await criarContato(db, 7, { nome: 'Bruna', telefone })
        assert.equal(r.status, 409, telefone); assert.equal((r.corpo.existente as any).id, 1)
        assert.match(String(r.corpo.error), /Já existe Ana Souza/)
    }
    assert.equal(db.linhas.length, 1); assert.equal(db.linhas[0].nome, 'Ana Souza')
})
test('corrigir o nome guarda anotação, e-mail e etiquetas', async () => {
    const db = banco([ANA()])
    const r = await criarContato(db, 7, { nome: 'Ana S. Lima', telefone: '41999991234', corrigirId: 1, tags: ['nova'], notas: 'prefere manhã', email: '' })
    assert.equal(r.status, 200)
    const f = db.linhas[0]
    assert.equal(f.nome, 'Ana S. Lima'); assert.equal(f.email, 'ana@exemplo.test'); assert.deepEqual(f.tags, ['vip', 'nova'])
    assert.equal(f.notas, 'alergia a lidocaína\nprefere manhã')
})
test('corrigir outra ficha que não a que está na tela não vale', async () => {
    const db = banco([ANA()])
    assert.equal((await criarContato(db, 7, { nome: 'X', telefone: '41999991234', corrigirId: 99 })).status, 409)
    assert.equal(db.linhas[0].nome, 'Ana Souza')
})
test('o mesmo telefone em outra clínica é outra ficha, e uma não mexe na da outra', async () => {
    const db = banco([ANA()])
    assert.equal((await criarContato(db, 8, { nome: 'Bruna', telefone: '5541999991234', corrigirId: 1 })).status, 200)
    assert.equal(db.linhas.length, 2); assert.equal(db.linhas[0].nome, 'Ana Souza')
    assert.equal((await editarContato(db, 8, 1, { nome: 'Invasora' })).status, 404)
    assert.equal(db.linhas[0].nome, 'Ana Souza')
})
test('trocar o telefone para o de outra ficha avisa', async () => {
    const db = banco([ANA(), { ...ANA(), id: 2, nome: 'Bruna', telefone: '5511987654321' }])
    const r = await editarContato(db, 7, 2, { telefone: '41 99999-1234' })
    assert.equal(r.status, 409); assert.equal(db.linhas[1].telefone, '5511987654321')
})
test('importar não troca nome de quem já existe; só preenche ficha sem nome', async () => {
    const db = banco([ANA(), { ...ANA(), id: 2, nome: '5511987654321', telefone: '5511987654321' }])
    const r = await importarContatos(db, 7, [{ nome: 'Outra', telefone: '5541999991234' }, { nome: 'Bia', telefone: '11987654321' }, { nome: 'Cris', telefone: '5521988887777' }, { nome: 'sem número', telefone: '' }])
    assert.deepEqual(r, { importados: 1, duplicados: 2, falharam: 1, total: 4 })
    assert.deepEqual(db.linhas.map((l: any) => l.nome), ['Ana Souza', 'Bia', 'Cris'])
})
test('nome genérico', () => {
    for (const n of ['', null, 'Cliente', '5541999991234', '+55 41 99999-1234']) assert.equal(nomeGenerico(n, '5541999991234'), true, String(n))
    for (const n of ['Ana', 'Paciente da Ana']) assert.equal(nomeGenerico(n, '5541999991234'), false, n)
})
