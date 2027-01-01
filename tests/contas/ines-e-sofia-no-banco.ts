// A Inés e a Sofía (13ª leva), com as rotas de verdade: "Eu mesma atendo", o WhatsApp que já é de alguém, e a pendência que
// acompanha o horário. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'
let quem = 0, soAgenda = false
const por = (nome: string, exports: any) => { const id = require.resolve(nome); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }
por('next-auth', { getServerSession: async () => quem ? ({ user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: 'ines@exemplo.test', ...(soAgenda && { acesso: 'basico' }) } }) : null })
por('next/server', { ...require('next/server'), after: (f: any) => { void (typeof f === 'function' ? f() : f) } })
let prisma: any, painel: any, pend: any, app: any, lib: any, prof = ''
const DIA = '2027-02-09', FONE = '+34612345678'
const ler = async (r: Response) => ({ http: r.status, ...(await r.json()) }), pedir = (metodo: string, body?: any) => new Request('http://x/', { method: metodo, body: body && JSON.stringify(body) })
const marca = async (o: any = {}) => ler(await painel.POST(pedir('POST', { profissionalId: prof, nomePaciente: 'Carmen Ríos', telefone: FONE, procedimento: 'Peeling', data: DIA, horario: '11:00', ...o })))
const muda = async (o: any) => ler(await painel.PATCH(pedir('PATCH', o))), diz = async (o: any) => ler(await pend.POST(pedir('POST', o)))
const lista = async (): Promise<any[]> => (await pend.GET()).json()
const ficha = (o: any = {}) => prisma.contato.create({ data: { clinicaId: quem, nome: 'Sofía Gil', telefone: FONE, notas: 'Alérgica a lidocaína', ...o } })

test.before(async () => {
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-02-01T08:00:00Z') })
    ;({ prisma } = await import('../../lib/prisma'))
    painel = await import('../../app/api/calendario/route'); pend = await import('../../app/api/calendario/pendencias/route'); app = await import('../../app/api/aplicativo/route'); lib = await import('../../lib/agenda/pendencias')
    quem = (await prisma.clinica.create({ data: { nome: 'Inés Ruiz', nomeClinica: `Clínica Inés ${Math.random()}`, email: `ines${Math.random()}@exemplo.test`, senha: 'x', timezone: 'Europe/Madrid', moeda: 'EUR', idioma: 'es-ES', pais: 'ES', status: 'ativo', nivel: 3, plano: 'premium', horarioSemana: '10:00 às 19:00', intervaloAtendimento: 0, funcionalidades: '{}', configuracoes: {} } as any })).id
})
test.beforeEach(async () => { await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`.catch(() => 0); await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); await prisma.contato.deleteMany({ where: { clinicaId: quem } }) })
test.after(async () => { await prisma.clinica.update({ where: { id: quem }, data: { status: 'inativo' } }); await prisma.$disconnect() })

test('"Eu mesma atendo": um toque cria quem atende e o link; dois juntos não criam duas', async () => {
    const eu = async (nome = 'Inés Ruiz') => ler(await app.PUT(pedir('PUT', { euAtendo: { nome } })))
    assert.equal((await ler(await app.GET())).quemAtende, 'Inés Ruiz'); assert.equal((await eu('  ')).http, 400)
    const dois = await Promise.all([eu(), eu()]); assert.deepEqual(dois.map(d => d.http), [200, 200], JSON.stringify(dois)); assert.equal(dois[0].slug, dois[1].slug)
    const profs = await prisma.profissional.findMany({ where: { clinicaId: quem } }); assert.deepEqual(profs.map((p: any) => [p.nome, p.isDono, p.linkConfig.slug]), [['Inés Ruiz', true, dois[0].slug]]); prof = profs[0].id
    const outra = await eu('Outra'); assert.deepEqual([outra.slug, await prisma.profissional.count({ where: { clinicaId: quem } })], [dois[0].slug, 1])
})
for (const basica of [false, true]) test(`WhatsApp de outra pessoa${basica ? ', na conta só agenda' : ''}: pergunta antes de gravar; "Sim" junta com a alergia à vista e desfaz; "Não" nunca mostra`, async () => {
    soAgenda = basica
    try {
        const sofia = await ficha(); let m = await marca()
        assert.deepEqual([m.http, m.motivo, m.perguntas?.[0]?.valores?.nome], [409, 'deQuem', 'Sofía Gil']); assert.doesNotMatch(JSON.stringify(m), /lidoca/, 'a alergia não aparece antes do "sim"'); assert.equal(await prisma.agendamento.count({ where: { clinicaId: quem } }), 0)
        m = await marca({ mesmaPessoa: true }); assert.equal(m.http, 201, JSON.stringify(m)); assert.deepEqual([m.juntou.fichaId, m.juntou.fichaDe, m.juntou.alergias], [sofia.id, 'Sofía Gil', ['Alérgica a lidocaína']])
        assert.equal((await prisma.agendamento.findUnique({ where: { id: m.id } })).contatoId, sofia.id); assert.equal(await prisma.contato.count({ where: { clinicaId: quem } }), 1)
        assert.equal((await diz({ id: m.juntou.id, desfazer: true })).http, 200); assert.equal((await prisma.agendamento.findUnique({ where: { id: m.id } })).contatoId, null, 'Desfazer solta')
        await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${quem}`
        m = await marca({ mesmaPessoa: false }); assert.equal(m.http, 201); assert.equal(m.juntou, undefined); assert.doesNotMatch(JSON.stringify(m), /lidoca/); assert.equal((await prisma.agendamento.findUnique({ where: { id: m.id } })).contatoId, null)
        const de2 = await marca({ horario: '13:00' }); assert.equal(de2.http, 201, 'já respondeu: não pergunta outra vez'); assert.equal(de2.juntou, undefined)
        const junto = await diz({ agendamentoId: m.id, mesmaPessoa: true }); assert.deepEqual([junto.http, junto.fichaId], [200, sofia.id], 'na ficha criada ainda dá para dizer que é a mesma'); assert.equal((await prisma.agendamento.findUnique({ where: { id: m.id } })).contatoId, sofia.id)
    } finally { soAgenda = false }
})
test('o "sim" de uma clínica não alcança horário de outra', async () => {
    await ficha(); const m = await marca({ mesmaPessoa: false }), eu = quem; quem = eu - 1
    try { assert.ok([401, 404].includes((await diz({ agendamentoId: m.id, mesmaPessoa: true })).http)) } finally { quem = eu }
    assert.equal((await prisma.agendamento.findUnique({ where: { id: m.id } })).contatoId, null)
})
test('a pendência mostra a data de agora, e sai da lista quando o horário é cancelado', async () => {
    await ficha({ nome: 'Carmen Ríos' }); const m = await marca(); assert.equal(m.http, 201)
    for (const falta of ['naoLi', 'semFicha', 'talvezNaoSaiu', 'outras']) await lib.anotar(lib.quemE(await prisma.agendamento.findUnique({ where: { id: m.id } })), [falta])
    assert.deepEqual((await lista()).map(p => [p.data, p.horario]), [[DIA, '11:00']])
    const r = await muda({ id: m.id, data: '2027-02-11', horario: '12:30' }); assert.equal(r.http, 200, JSON.stringify(r))
    assert.deepEqual((await lista()).filter(p => p.agendamentoId === m.id).map(p => [p.data, p.horario]), [['2027-02-11', '12:30']])
    await muda({ id: m.id, status: 'cancelado' }); assert.deepEqual((await lista()).flatMap(p => p.faltas).filter(f => ['naoLi', 'semFicha', 'talvezNaoSaiu', 'outras'].includes(f)), [])
    await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); assert.deepEqual(await lista(), [], 'horário apagado leva a pendência')
})
