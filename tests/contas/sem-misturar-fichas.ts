// Fichas que não se misturam, clínica aberta e cadastro de quem atende. Roda sem banco: o Prisma é uma lista na memória.
import test from 'node:test'
import assert from 'node:assert/strict'
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }

let sessao: any = null, aberta: string | undefined
let contatos: any[] = [], agendamentos: any[] = [], marcado: any = null
const clinicas = [
    { id: 1, email: 'dona@exemplo.test', plano: 'premium', nivel: 3, parentId: null }, { id: 2, email: 'dona@exemplo.test+2', plano: 'premium', nivel: 3, parentId: 1 },
    { id: 9, email: 'outra@exemplo.test', plano: 'premium', nivel: 3, parentId: null },
]
const bate = (l: any, w: any = {}): boolean => Object.entries(w).every(([k, v]: any) => k === 'OR' ? v.some((x: any) => bate(l, x))
    : v && typeof v === 'object' && !(v instanceof Date) ? (v.in ? v.in.includes(l[k]) : 'contains' in v ? String(l[k] || '').toLowerCase().includes(v.contains.toLowerCase()) : 'not' in v ? l[k] !== v.not : true) : l[k] === v)
const tabela = (lista: () => any[]) => ({
    findMany: async ({ where, take }: any) => lista().filter(l => bate(l, where)).slice(0, take),
    findFirst: async ({ where }: any) => lista().find(l => bate(l, where)) || null,
    findUnique: async ({ where }: any) => lista().find(l => bate(l, where)) || null,
    create: async ({ data }: any) => { const l = { id: lista().length + 100, ...data }; lista().push(l); return l },
    update: async ({ where, data }: any) => Object.assign(lista().find(l => bate(l, where)), data),
    count: async ({ where }: any) => lista().filter(l => bate(l, where)).length,
})
const profs: any[] = [{ id: 'p1', clinicaId: 1, nome: 'Ana' }]
const sql: any[][] = []
const prisma: any = {
    contato: tabela(() => contatos), clinica: tabela(() => clinicas), modeloAnamnese: tabela(() => [{ id: 'm1', clinicaId: 1, mensagemEnvio: 'Oi {nome_cliente} {link_anamnese}' }]),
    profissional: { ...tabela(() => profs), findFirst: async ({ where }: any) => { const p = profs.find(l => bate(l, where)); return p ? { ...p, clinica: {} } : null } },
    procedimento: tabela(() => []),
    agendamento: { ...tabela(() => agendamentos), findUniqueOrThrow: async () => ({ id: 'a1', ...marcado }) },
    historicoConversa: tabela(() => []),
    $executeRawUnsafe: async (q: string, ...v: any[]) => { sql.push([q, ...v]); return 1 },
    $queryRawUnsafe: async (q: string, ...v: any[]) => { sql.push([q, ...v]); return /INSERT/.test(q) ? [{ id: 'novo', clinica_id: v[0], nome: v[1] }] : profs.filter(p => p.clinicaId === v[0]).map(p => ({ ...p, clinica_id: p.clinicaId })) },
}
fingir('next-auth', { getServerSession: async () => sessao })
fingir('next/headers', { cookies: async () => ({ get: () => aberta ? { value: aberta } : undefined }) })
fingir('../../lib/prisma', { prisma })
fingir('../../lib/engine/idioma', { idiomaDaPaciente: async () => 'pt-BR' })
fingir('../../lib/agenda/reserva', { marcar: async (x: any) => { marcado = x; return { ok: true, agendamento: { id: 'a1', clinicaId: 1, ...x } } }, remarcar: async () => ({}), gravarSituacao: async (_: any, data: any) => { await prisma.agendamento.updateMany({ data }); return { ok: true } }, impressao: () => ({}) })
fingir('../../lib/agenda/depois', { espelharLaFora: async () => 'ok', avisarRespostaDaClinica: async () => 'nada', trocarDeAgenda: async () => ({}), diaDo: () => '' })
fingir('../../lib/agenda/pendencias', { anotar: async () => {}, quemE: () => ({}), jaDisseQueEAMesma: async () => false, jaDisseQueNaoE: async () => false, separarPeloHorario: async () => {}, donaDoNumero: async (clinicaId: number, fone: string) => contatos.find(c => c.clinicaId === clinicaId && c.telefone === fone.replace(/\D/g, '')) || null })
const enviarRota = require('../../app/api/anamnese/enviar/route'), equipe = require('../../app/api/clinica/profissionais/route'), titular = require('../../app/api/clinica/profissionais/sync-titular/route'), reenviar = require('../../app/api/clinica/profissionais/reenviar-link/route'), calendario = require('../../app/api/calendario/route')
const { soNaAgenda } = require('../../lib/contatos') as typeof import('../../lib/contatos')
const { cadastrarOuAchar } = require('../../lib/agenda/cadastrar-profissional') as typeof import('../../lib/agenda/cadastrar-profissional')

const pedir = async (f: any, corpo?: any) => { const r = await f(new Request('http://x/', corpo ? { method: 'POST', body: JSON.stringify(corpo) } : {})); return { ...(await r.json()), status: r.status } }
const enviar = (o: any) => pedir(enviarRota.POST, { modeloId: 'm1', telefone: '+34600111222', nome: 'Maria Souza', ...o })
const MARIA = () => ({ id: 10, clinicaId: 1, nome: 'Maria Souza', telefone: '34600111222' })
const calar = async (f: () => Promise<any>) => { const e = console.error; console.error = () => {}; try { return await f() } finally { console.error = e } }

test.beforeEach(() => {
    sessao = { user: { id: '1', email: 'dona@exemplo.test', userType: 'cliente' } }; aberta = undefined
    contatos = [MARIA(), { ...MARIA(), id: 11, nome: 'Rosa', telefone: '34600333444' }, { ...MARIA(), id: 90, clinicaId: 9, nome: 'De fora', telefone: '34600555666' }]
    agendamentos = []; marcado = null; sql.length = 0
})

test('1. ficha escolhida com o número de outra pessoa é recusada', async () => {
    const r = await enviar({ contatoId: 10, telefone: '+34600333444', nome: 'Maria Souza' })
    assert.equal(r.status, 409); assert.equal(r.motivo, 'numero'); assert.match(r.error, /ficha de Maria Souza/); assert.equal(r.linkAnamnese, undefined)
    assert.equal((await enviar({ contatoId: 10 })).contatoId, 10)
})
test('2. número que já é da mãe: pergunta, e só segue com a ficha confirmada', async () => {
    const r = await enviar({ nome: 'Ana' })
    assert.equal(r.status, 409); assert.equal(r.motivo, 'outroNome'); assert.deepEqual(r.existente, { id: 10, nome: 'Maria Souza', telefone: '34600111222' }); assert.equal(r.linkAnamnese, undefined)
    assert.equal((await enviar({ nome: 'Ana', contatoId: 10 })).status, 409, 'escolher a ficha e trocar o nome também pergunta')
    assert.equal((await enviar({ nome: 'Ana', confirmarFichaId: 11 })).status, 409, 'confirmar outra ficha não vale')
    assert.equal((await enviar({ nome: 'Ana', confirmarFichaId: 10 })).contatoId, 10)
    assert.equal(contatos[0].nome, 'Maria Souza')
})
test('2. sem conflito não pergunta: acento, maiúscula, sem nome, ficha sem nome, número novo', async () => {
    for (const nome of ['maria  souza', 'María Souza', '', undefined]) assert.equal((await enviar({ nome })).status, 200, String(nome))
    contatos[0].nome = 'Paciente'; assert.equal((await enviar({ nome: 'Ana' })).contatoId, 10); assert.equal(contatos[0].nome, 'Ana')
    assert.equal((await enviar({ nome: 'Nova', telefone: '+34600777888' })).status, 200); assert.equal(contatos.at(-1).nome, 'Nova')
})
test('2 e 9. busca da agenda: diz de quem é a ficha e não perde gente por causa do corte', async () => {
    // As 25 mais recentes já têm ficha com o mesmo nome; antes elas ocupavam as 20 vagas.
    contatos.push(...Array.from({ length: 25 }, (_, i) => ({ id: 200 + i, clinicaId: 1, nome: `Ana ${i}`, telefone: String(34611000000 + i) })))
    agendamentos = [...contatos.slice(3).map(c => ({ clinicaId: 1, nomePaciente: c.nome, telefone: c.telefone })),
        { clinicaId: 1, nomePaciente: 'Ana Filha', telefone: '34600111222' }, { clinicaId: 1, nomePaciente: 'Ana Sem Ficha', telefone: '34622000000' }, { clinicaId: 1, nomePaciente: 'ana sem ficha', telefone: '+34622000000' },
        { clinicaId: 9, nomePaciente: 'Ana De Fora', telefone: '34633000000' }].map((a, i) => ({ id: `h${i}`, data: new Date('2027-01-11'), horario: '11:00', procedimento: 'Labial', status: 'pendente', duracao: 60, origem: 'painel', ...a }))
    assert.deepEqual((await soNaAgenda(prisma, 1, 'ana')).pessoas.map(p => [p.nome, p.ficha?.nome]), [['Ana Filha', 'Maria Souza'], ['Ana Sem Ficha', undefined]])
    const { pessoas: todas, cortou } = await soNaAgenda(prisma, 1, ''); assert.equal(cortou, false); assert.deepEqual(todas.map(p => p.nome), ['Ana Filha', 'Ana Sem Ficha'], 'sem busca, todas'); assert.deepEqual(todas.map(p => p.horarios.length), [1, 2]); assert.deepEqual([todas[0].horarios[0].data, todas[0].horarios[0].horario], ['2027-01-11', '11:00'])
    // Pelo número: a mãe sai nos contatos, e a filha continua aparecendo com o aviso.
    assert.deepEqual((await soNaAgenda(prisma, 1, '600111')).pessoas.map(p => p.nome), ['Ana Filha'])
})
test('4. a equipe é a da clínica aberta, e só da própria conta', async () => {
    for (const [cookie, id] of [[undefined, 1], ['2', 2], ['9', 1]] as const) {
        aberta = cookie; sql.length = 0
        assert.equal((await pedir(equipe.POST, { nome: 'Bia' })).status, 201); assert.equal(sql.find(q => /INSERT/.test(q[0]))![1], id, `cookie ${cookie}`)
        sql.length = 0; await pedir(equipe.GET); assert.equal(sql[0][1], id)
    }
})
test('B. o nome da dona e o link de acesso são os da clínica aberta', async () => {
    for (const [cookie, id] of [[undefined, 1], ['2', 2], ['9', 1]] as const) {
        aberta = cookie; sql.length = 0
        assert.equal((await pedir(titular.POST, {})).ok, true); assert.equal(sql[0][1], id, `cookie ${cookie}`)
        sql.length = 0
        assert.equal((await pedir(reenviar.POST, { profissionalId: 'nenhuma' })).status, 404); assert.equal(sql[0][2], id)
    }
})
test('4. profissional não ganhou acesso à equipe', async () => {
    sessao = { user: { id: 'prof_p1', email: 'ana@exemplo.test', userType: 'profissional', clinicaIdReal: 1 } }
    assert.equal((await pedir(equipe.GET)).status, 404); assert.equal((await pedir(equipe.POST, { nome: 'X' })).status, 404); assert.equal(sql.length, 0)
    sessao = null; assert.equal((await pedir(equipe.GET)).status, 401)
})
test('5. contato apagado ou de outra clínica não trava: liga pelo número, se for a mesma pessoa', async () => {
    const marcar = (o: any) => pedir(calendario.POST, { profissionalId: 'p1', nomePaciente: 'Maria Souza', telefone: '+34600111222', procedimento: 'Botox', data: '2027-01-14', horario: '10:00', ...o })
    for (const [o, liga] of [[{ contatoId: 10 }, 10], [{ contatoId: 999 }, 10], [{ contatoId: 90 }, 10], [{ contatoId: 999, telefone: '+34600777888' }, null], [{ contatoId: 999, nomePaciente: 'Ana' }, null], [{}, null]] as const) {
        const r = await marcar({ ...o, mesmaPessoa: false }); assert.equal(r.status, 201, JSON.stringify([o, r])); assert.equal(marcado.contatoId, liga, JSON.stringify(o))
    }
})
test('C. acesso básico: o horário da filha não entra na ficha da mãe, e a tela diz', async () => {
    sessao = { user: { id: '1', email: 'dona@exemplo.test', userType: 'cliente', acesso: 'basico' } }
    let diz: boolean | undefined; const ligados: any[] = []; prisma.agendamento.updateMany = async ({ data }: any) => { ligados.push(data.contatoId); return { count: 1 } }
    const marcar = (nomePaciente: string, telefone = '+34600111222') => pedir(calendario.POST, { profissionalId: 'p1', nomePaciente, telefone, procedimento: 'Botox', data: '2027-01-14', horario: '10:00', mesmaPessoa: diz })
    const pergunta = await marcar('Ana'); assert.deepEqual([pergunta.status, pergunta.motivo, pergunta.perguntas[0].valores.nome], [409, 'deQuem', 'Maria Souza']); diz = false
    const outra = await marcar('Ana'); assert.equal(outra.status, 201); assert.match(outra.aviso, /já está na ficha de \{nome\}.*não misturar/); assert.equal(outra.fichaDe, 'Maria Souza'); assert.deepEqual(ligados, [])
    const mesma = await marcar('maria souza'); assert.equal(mesma.aviso, undefined); assert.deepEqual(ligados, [10])
    const nova = await marcar('Nova', '+34600777888'); assert.match(nova.aviso, /abri a ficha dela em Clientes/); assert.equal(contatos.at(-1).nome, 'Nova'); assert.equal(ligados[1], contatos.at(-1).id)
})

test('mudou o nome ou o número do horário: a ficha é procurada de novo, e a de antes não fica ligada', async () => {
    sessao = { user: { id: '1', email: 'dona@exemplo.test', userType: 'cliente', acesso: 'basico' } }; contatos = [MARIA()]
    const horario = { id: 'h1', clinicaId: 1, profissionalId: 'p1', nomePaciente: 'Maria', telefone: '34600111222', contatoId: 10, status: 'confirmado', horario: '10:00', duracao: 30, data: new Date('2027-01-14T00:00:00Z'), origem: 'painel' }
    const antes = [agendamentos, prisma.agendamento.updateMany, prisma.agendamento.findUniqueOrThrow]
    prisma.agendamento.updateMany = async ({ data }: any) => { Object.assign(agendamentos[0], data); return { count: 1 } }; prisma.agendamento.findUniqueOrThrow = async () => ({ ...agendamentos[0] })
    const mudar = async (parte: any) => { agendamentos = [{ ...horario }]; return { ...(await pedir(calendario.PATCH, { id: 'h1', ...parte })), ligada: agendamentos[0].contatoId } }
    try {
        const r = await mudar({ nomePaciente: 'Ana Lima' }); assert.equal(r.status, 200); assert.equal(r.ligada, null); assert.match(r.aviso, /^Salvei\. .*não misturar/); assert.equal(r.fichaDe, 'Maria Souza')
        const igual = await mudar({ nomePaciente: 'Maria Souza' }); assert.deepEqual([igual.ligada, igual.aviso], [10, undefined])
        contatos = [{ ...MARIA(), nome: 'Maria' }]; const inteiro = await mudar({ nomePaciente: 'Maria Souza' }); assert.deepEqual([inteiro.ligada, inteiro.aviso], [10, undefined], 'nome completado continua na ficha dela')
        const mesmoNumero = await mudar({ nomePaciente: 'Maria Souza', telefone: '+34 600 111 222' }); assert.deepEqual([mesmoNumero.ligada, mesmoNumero.aviso], [10, undefined], 'o número só foi escrito de outro jeito')
        contatos = [MARIA()]; assert.equal((await mudar({ nomePaciente: 'Maria Lima' })).ligada, null, 'outro sobrenome é outra pessoa')
        assert.equal((await mudar({ nomePaciente: 'Maria Clara Souza' })).ligada, null, 'pode ser a filha')
        const outro = await mudar({ telefone: '+34600999888' }); assert.equal(outro.ligada, contatos.at(-1).id); assert.notEqual(outro.ligada, 10); assert.match(outro.aviso, /^Salvei e abri/)
        assert.equal((await mudar({ observacao: 'x' })).ligada, 10, 'sem mudar a pessoa, não mexe')
    } finally { [agendamentos, prisma.agendamento.updateMany, prisma.agendamento.findUniqueOrThrow] = antes as any }
})

/** Um servidor de mentira para o cadastro: cada resposta é usada uma vez, na ordem. */
const servidor = (...respostas: (Error | [number, any])[]) => {
    const pedidos: string[] = []
    const f: any = async (_: string, o?: any) => { pedidos.push(o?.method || 'GET'); const r = respostas.shift(); if (!r) throw new Error('pedido a mais'); if (r instanceof Error) throw r; return new Response(JSON.stringify(r[1]), { status: r[0] }) }
    return { f, pedidos }
}
test('3. gravou e a resposta se perdeu: acha a mesma pessoa e não cadastra outra', async () => {
    const s = servidor(new Error('caiu'), [200, { profissionais: [{ id: 'h', nome: 'Helena' }] }])
    const r = await calar(() => cadastrarOuAchar(' helena ', false, s.f)); assert.equal(r.pessoa.id, 'h'); assert.equal(r.emDuvida, false); assert.deepEqual(s.pedidos, ['POST', 'GET'])
})
test('3. caiu tudo: na próxima tentativa relê antes, e sem conseguir reler não cadastra', async () => {
    const r = await calar(() => cadastrarOuAchar('Helena', false, servidor(new Error('caiu'), new Error('caiu')).f)); assert.equal(r.pessoa, undefined); assert.equal(r.emDuvida, true)
    const s = servidor(new Error('caiu')); assert.equal((await calar(() => cadastrarOuAchar('Helena', true, s.f))).emDuvida, true); assert.deepEqual(s.pedidos, ['GET'])
    const s2 = servidor([200, { profissionais: [{ id: 'h', nome: 'Helena' }] }]); assert.equal((await cadastrarOuAchar('Helena', true, s2.f)).pessoa!.id, 'h'); assert.deepEqual(s2.pedidos, ['GET'])
    const s3 = servidor([200, { profissionais: [] }], [201, { id: 'n', nome: 'Helena' }]); assert.equal((await cadastrarOuAchar('Helena', true, s3.f)).pessoa!.id, 'n'); assert.deepEqual(s3.pedidos, ['GET', 'POST'])
})
test('3. limite do plano aparece como o servidor disse; erro técnico não', async () => {
    const r = await calar(() => cadastrarOuAchar('Helena', false, servidor([403, { error: 'Limite de 1 atingido.' }], [200, { profissionais: [{ id: 'a', nome: 'Ana' }] }]).f))
    assert.equal(r.motivo, 'Limite de 1 atingido.'); assert.equal(r.pessoa, undefined); assert.equal(r.lista.length, 1); assert.equal(r.emDuvida, false)
    const t = await calar(() => cadastrarOuAchar('Helena', false, servidor([500, { error: 'Invalid prisma invocation' }], [200, { profissionais: [] }]).f)); assert.equal(t.motivo, undefined); assert.equal(t.emDuvida, true)
})
test('ficha: só o botão da IARA manda; copiar e WhatsApp Web só montam o link e o texto', async () => {
    const idas: any[] = [], antes = globalThis.fetch, clinica: any = clinicas[0], url = process.env.EVOLUTION_API_URL
    let responder = () => new Response('{"key":{"id":"E1"}}')
    globalThis.fetch = (async (u: any, o: any) => { idas.push([String(u), JSON.parse(o.body)]); return responder() }) as any
    process.env.EVOLUTION_API_URL = 'http://zap.exemplo.test'; clinica.evolutionInstance = 'iara-1'
    const naConversa = () => sql.filter(([q]) => /INSERT INTO historico_conversas/.test(q))
    try {
        for (const o of [{ enviarAutomatico: false }, {}, { enviarAutomatico: 'true' }]) {
            const r = await enviar(o); assert.equal(r.status, 200); assert.equal(r.enviadoIA, false); assert.equal(r.erroIA, null)
            assert.match(r.linkAnamnese, /\/anamnese\/m1\?c=10\./); assert.ok(r.mensagemFormatada.includes(r.linkAnamnese))
        }
        assert.equal(idas.length, 0); assert.equal(naConversa().length, 0)
        const r = await enviar({ enviarAutomatico: true }); assert.deepEqual([r.enviadoIA, r.registrado], [true, true])
        assert.equal(idas.length, 1); assert.equal(idas[0][1].number, '34600111222'); assert.equal(idas[0][1].text, r.mensagemFormatada)
        assert.deepEqual(naConversa()[0].slice(1, 4), [1, '34600111222', r.mensagemFormatada]); assert.ok((globalThis as any).__iaraEnviadas.has('E1'), 'o eco não vira a doutora assumindo')
        responder = () => new Response('Connection Closed', { status: 500 }); const f = await calar(() => enviar({ enviarAutomatico: true }))
        assert.equal(f.enviadoIA, false); assert.match(f.erroIA, /desconectado/); assert.equal(naConversa().length, 1, 'o que não saiu não fica na conversa')
    } finally { globalThis.fetch = antes; delete clinica.evolutionInstance; if (url === undefined) delete process.env.EVOLUTION_API_URL; else process.env.EVOLUTION_API_URL = url }
})
