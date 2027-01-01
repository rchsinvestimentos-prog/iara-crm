// Provas da ficha de contato. Rodam sem banco: a tabela é uma lista na memória.
import test from 'node:test'
import assert from 'node:assert/strict'
import { contatoDoHorario, criarContato, editarContato, importarContatos, nomeGenerico } from '../../lib/contatos'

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
test('telefone novo: os horários que vêm e são dela vão juntos; passados, cancelados e os da filha ficam', async () => {
    const dia = (d: number) => new Date(new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10))
    const h = (id: string, o: any) => ({ id, clinicaId: 7, contatoId: 1, nomePaciente: 'Ana Souza', telefone: '5541999991234', status: 'confirmado', origem: 'painel', data: dia(5), horario: '11:00', ...o })
    const ags: any[] = [h('dela', {}), h('sem-ligacao', { contatoId: null, status: 'pendente' }), h('passado', { data: dia(-5) }), h('cancelado', { status: 'cancelado' }), h('filha', { nomePaciente: 'Lucía Souza' }), h('filha-ligada-a-nada', { nomePaciente: 'Lucía Souza', contatoId: null }), h('vizinha', { clinicaId: 8 })]
    const db = banco([ANA()]); let juntos = 0
    db.clinica = { findUnique: async () => ({ timezone: 'Europe/Madrid' }) }
    db.agendamento = {
        findMany: async ({ where: w }: any) => ags.filter(a => a.clinicaId === w.clinicaId && w.status.in.includes(a.status) && a.data >= w.data.gte && (a.contatoId === 1 || w.OR[1].telefone.in.includes(a.telefone))).map(a => ({ ...a })),
        updateMany: async ({ where: w, data }: any) => { const m = ags.filter(a => w.id.in.includes(a.id)); m.forEach(a => Object.assign(a, data)); return { count: m.length } },
    }
    const marcas: any[] = []; db.$executeRaw = async (_: any, ...v: any[]) => { marcas.push(JSON.stringify(v.map((x: any) => x?.values ?? x))); return 1 }
    db.$transaction = async (p: any[]) => { juntos++; return Promise.all(p) }
    const r = await editarContato(db, 7, 1, { telefone: '+34 612 345 678' })
    assert.equal(r.status, 200); assert.equal(juntos, 1); assert.deepEqual(r.corpo, { ok: true, horarios: 2, ficam: ['Lucía Souza'] }); assert.equal(db.linhas[0].telefone, '34612345678')
    assert.deepEqual(ags.filter(a => a.telefone === '34612345678').map(a => a.id), ['dela', 'sem-ligacao'])
    // Os lembretes dos dois que mudaram (três listas cada) são revistos junto; o da filha e o que já tinha passado, não.
    assert.equal(marcas.length, 6); for (const i of ['dela', 'sem-ligacao']) assert.equal(marcas.filter(m => m.includes(`"${i}@5541999991234"`) && m.includes(`"${i}@34612345678"`)).length, 3, i)
    // O mesmo número, só escrito de outro jeito: nada muda de lugar. E número torto não entra.
    assert.equal((await editarContato(db, 7, 1, { telefone: '34612345678' })).corpo.horarios, undefined); assert.equal(juntos, 1)
    assert.equal((await editarContato(db, 7, 1, { telefone: '123' })).status, 400); assert.equal(db.linhas[0].telefone, '34612345678')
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

test('quem é marcada na agenda ganha ficha, já em "Agendada" e sem conversa; mãe e filha no mesmo número não se misturam', async () => {
    const db = banco([ANA()]), ligados: any[] = []; db.agendamento = { updateMany: async (q: any) => { ligados.push([q.where.id, q.data.contatoId]); return { count: 1 } } }
    const ag = (id: string, nomePaciente: string, telefone: string) => ({ id, clinicaId: 7, nomePaciente, telefone }) as any
    assert.deepEqual(await contatoDoHorario(db, ag('h1', 'Pilar', '34612345678')), { ficha: 'nova' })
    const nova = db.linhas[1]; assert.deepEqual([nova.nome, nova.etapa, nova.telefone, nova.clinicaId, nova.ultimoContato, nova.retornoData], ['Pilar', 'agendada', '34612345678', 7, undefined, undefined])
    assert.deepEqual(await contatoDoHorario(db, ag('h2', 'Pilar', '34612345678')), { ficha: 'ok' }); assert.equal(db.linhas.length, 2)
    assert.deepEqual(await contatoDoHorario(db, ag('h3', 'Lara', '5541999991234')), { ficha: 'outra', de: 'Ana Souza' }); assert.equal(db.linhas[0].nome, 'Ana Souza')
    assert.deepEqual(ligados, [['h1', nova.id], ['h2', nova.id]], 'o da filha fica só na agenda')
    const e = console.error; console.error = () => {}; try { db.contato.findFirst = db.contato.findMany = async () => { throw new Error('banco fora do ar') }; assert.deepEqual(await contatoDoHorario(db, ag('h4', 'Eva', '34699999999')), { ficha: 'falhou' }) } finally { console.error = e }
})
