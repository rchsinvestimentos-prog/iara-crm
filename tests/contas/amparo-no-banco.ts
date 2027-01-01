// O caminho da Amparo e da Nuria, com as rotas de verdade: feriado, sinal sem como pagar, sinal do horário marcado à mão,
// nome em espanhol, contagem do Início e primeiros passos. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'
let quem = 0, ip = 0, soAgenda = false
const por = (nome: string, exports: any) => { const id = require.resolve(nome); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }
por('next-auth', { getServerSession: async () => quem ? ({ user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: 'amparo@exemplo.test', ...(soAgenda && { acesso: 'basico' }) } }) : null })
por('next/server', { ...require('next/server'), after: (f: any) => { void (typeof f === 'function' ? f() : f) } })
let clinicaRota: any, prisma: any, painel: any, feriados: any, sinal: any, stats: any, passos: any, procs: any, reservar: any, horarios: any, detalhe: any, prof = '', proc = 0
const REIS = '2027-01-06', DIA = '2027-01-12', CHAVE_PROC = () => `procedimento:${proc}`
const ler = async (r: Response) => ({ http: r.status, ...(await r.json()) })
const pedir = (metodo: string, body?: any, url = 'http://x/') => new Request(url, { method: metodo, body: body && JSON.stringify(body), headers: { 'x-forwarded-for': `10.2.0.${++ip}` } })
const marca = async (o: any = {}) => ler(await painel.POST(pedir('POST', { profissionalId: prof, nomePaciente: 'Nuria Gil', telefone: '+34612345678', procedimento: 'Limpeza de pele', data: DIA, horario: '11:00', ...o })))
const muda = async (o: any) => ler(await painel.PATCH(pedir('PATCH', o)))
const noLink = async (o: any = {}) => ler(await reservar.POST(pedir('POST', { profissionalId: prof, procedimentoId: proc, data: DIA, horario: '11:00', nomePaciente: 'Lucía Link', telefone: `+3460012${1000 + ++ip}`, idioma: 'es', ...o })))
const oferta = async (data: string) => ler(await horarios.GET(pedir('GET', undefined, `http://x/?profissionalId=${prof}&data=${data}&procedimentoId=${proc}`)))
const casa = (data: any) => prisma.clinica.update({ where: { id: quem }, data })
const cfg = async () => (await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })).configuracoes as any

test.before(async () => {
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T08:00:00Z') })
    ;({ prisma } = await import('../../lib/prisma'))
    painel = await import('../../app/api/calendario/route'); feriados = await import('../../app/api/calendario/feriados/route'); sinal = await import('../../app/api/calendario/sinal/route')
    clinicaRota = await import('../../app/api/clinica/route'); stats = await import('../../app/api/stats/route'); passos = await import('../../app/api/onboarding/route'); procs = await import('../../app/api/procedimentos/route')
    reservar = await import('../../app/api/agendamento-publico/reservar/route'); horarios = await import('../../app/api/agendamento-publico/horarios/route'); detalhe = await import('../../app/api/agendamento-publico/detalhe/route')
    const c = await prisma.clinica.create({ data: { nome: 'Aurora', nomeClinica: 'Aurora', email: `amparo${Math.random()}@exemplo.test`, senha: 'x', timezone: 'Europe/Madrid', moeda: 'EUR', idioma: 'es-ES', pais: 'ES', status: 'ativo', nivel: 3, plano: 'premium', horarioSemana: '10:00 às 19:00', almocoSemana: '14:00 às 15:00', intervaloAtendimento: 0,
        funcionalidades: '{}', configuracoes: { aplicativo: { ligado: true, aprovar: false, mostrar: { marcar: true }, diasParaFrente: 30 }, outra: 'fica' } } as any })
    quem = c.id
    prof = (await prisma.profissional.create({ data: { clinicaId: quem, nome: 'Amparo', isDono: true, noAplicativo: true } as any })).id
    proc = (await prisma.procedimento.create({ data: { clinicaId: quem, nome: 'Limpeza de pele', duracao: 60, valor: 80 } as any })).id
})
test.beforeEach(async () => { await prisma.agendamento.deleteMany({ where: { clinicaId: quem } }); await prisma.contato.deleteMany({ where: { clinicaId: quem } }); await casa({ cobrarParaAgendar: false, valorSinalPadrao: null, formasPagamento: {}, linkPagamentoSinal: null }) })
test.after(async () => { await casa({ status: 'inativo' }); await prisma.$disconnect() })

const salvarHorario = async (o: any = {}) => ler(await clinicaRota.PUT(pedir('PUT', { horarioSemana: '10:00 às 19:00', atendeFeriado: false, feriadosAVista: true, ...o })))
const semDecisao = async () => { const { feriados: _, dadosPelaClinica: __, ...resto } = await cfg(); await casa({ atendeFeriado: false, configuracoes: resto }) }
for (const basica of [false, true]) test(`feriado sem decisão${basica ? ', na conta só agenda' : ''}: o dia continua aberto em todo lugar, com a pergunta; "Não" fecha só ele, "Sim" mantém, e salvar o horário fecha os outros`, async () => {
    soAgenda = basica
    try {
        await semDecisao(); const { getAgendaContext } = await import('../../lib/engine/calendar'), daIara = async () => JSON.stringify(await getAgendaContext(quem, await prisma.clinica.findUniqueOrThrow({ where: { id: quem } })))
        assert.ok((await oferta(REIS)).slots.includes('11:00')); assert.doesNotMatch(await daIara(), /feriado/); assert.match(await daIara(), /2027-01-06 \([^)]*\): [0-9]/)
        const m = await marca({ data: REIS }); assert.ok(m.http < 300, JSON.stringify(m)); assert.equal((await noLink({ data: REIS, horario: '16:00' })).http, 200)
        let g = await ler(await feriados.GET()); assert.deepEqual(g.perguntas, [{ data: REIS, nome: 'Dia de Reis', marcados: 2 }]); assert.deepEqual([g.dias[0].abre, g.dias[0].pergunta, g.dias[1].pergunta], [true, true, true])
        const nao = await ler(await feriados.PUT(pedir('PUT', { data: REIS, abre: false }))); assert.deepEqual([nao.http, nao.marcados, nao.perguntas], [200, 2, []]); assert.deepEqual((await oferta(REIS)).slots, []); assert.match(await daIara(), /feriado: Dia de Reis\): [^0-9]/)
        assert.equal(await prisma.agendamento.count({ where: { clinicaId: quem, status: { in: ['pendente', 'confirmado'] } } }), 2, 'ninguém foi desmarcado')
        const sim = await ler(await feriados.PUT(pedir('PUT', { data: REIS, abre: true }))); assert.deepEqual(sim.perguntas, []); assert.ok((await oferta(REIS)).slots.includes('12:00'))
        assert.equal((await cfg()).feriados.decidiu, false, 'um dia só não decide os outros'); assert.equal(sim.dias[1].abre, true)
        const velha = await salvarHorario({ feriadosAVista: undefined }); assert.deepEqual([velha.http, velha.feriadosFecham, (await cfg()).feriados.decidiu], [200, undefined, false], 'tela aberta antes desta versão não decide')
        const s = await salvarHorario(); assert.deepEqual([s.http, s.feriadosFecham], [200, true]); assert.equal((await salvarHorario()).feriadosFecham, undefined, 'só avisa na primeira vez')
        g = await ler(await feriados.GET()); assert.deepEqual([g.dias[0].abre, g.dias[1].abre, g.dias[1].pergunta], [true, false, false], 'o "Sim" continua, os outros fecham'); assert.equal((await cfg()).outra, 'fica')
        await semDecisao(); await salvarHorario({ atendeFeriado: true }); g = await ler(await feriados.GET()); assert.deepEqual([g.perguntas, g.dias[0].abre], [[], true])
    } finally { soAgenda = false; await semDecisao() }
})
test('WhatsApp que não diz o país: nada fecha, e a tela pergunta', async () => {
    await casa({ pais: 'BR', timezone: 'America/Sao_Paulo', whatsappClinica: '34812345678' }); let g = await ler(await feriados.GET()); assert.deepEqual([g.pais, g.perguntarPais, g.dias, g.perguntas], [null, true, [], []])
    await casa({ whatsappClinica: '34612345678' }); g = await ler(await feriados.GET()); assert.deepEqual([g.pais, g.perguntarPais], ['ES', false])
    await casa({ whatsappClinica: null }); assert.equal((await ler(await feriados.GET())).perguntarPais, false); await casa({ pais: 'ES', timezone: 'Europe/Madrid' })
})
test('feriado decidido: link fecha, painel pergunta, a IARA sabe, e "neste eu trabalho" abre nos três', async () => {
    assert.equal((await salvarHorario()).http, 200)
    const { getAgendaContext, marcarDaResposta } = await import('../../lib/engine/calendar'), clinica = () => prisma.clinica.findUniqueOrThrow({ where: { id: quem } })
    const daIara = async () => { await marcarDaResposta(quem, `Certo [AGENDAR: Limpeza de pele | ${REIS} | 16:00 | 60]`, await clinica(), 'Rosa', '34699000111'); return prisma.agendamento.count({ where: { clinicaId: quem, horario: '16:00' } }) }
    assert.match(JSON.stringify(await getAgendaContext(quem, await clinica() as any)), /2027-01-06 \([^)]*feriado: Dia de Reis\): [^0-9]/); assert.equal(await daIara(), 0, 'a IARA não marca no feriado')
    assert.deepEqual((await oferta(REIS)).slots, []); assert.equal((await noLink({ data: REIS })).http, 409)
    const p = await marca({ data: REIS }); assert.equal(p.http, 409); assert.deepEqual(p.perguntas.map((x: any) => x.chave), ['feriado'])
    assert.ok((await marca({ data: REIS, confirmado: ['feriado'] })).http < 300)
    await prisma.agendamento.deleteMany({ where: { clinicaId: quem } })
    const g = await ler(await feriados.GET()); assert.deepEqual(g.dias[0], { data: REIS, nome: 'Dia de Reis', nacional: true, abre: false, pergunta: false, semanaFechada: false })
    const r = await ler(await feriados.PUT(pedir('PUT', { data: REIS, abre: true }))); assert.equal(r.dias[0].abre, true)
    assert.ok((await oferta(REIS)).slots.includes('11:00')); assert.ok((await marca({ data: REIS })).http < 300); assert.equal(await daIara(), 1)
    assert.equal((await cfg()).outra, 'fica')
    const f = await ler(await feriados.PUT(pedir('PUT', { data: REIS, abre: false }))); assert.equal(f.marcados, 2, 'avisa de quem já está marcado'); assert.deepEqual((await oferta(REIS)).slots, [])
})
test('feriado da cidade: fecha o dia, dois toques juntos não se atropelam, e dia inventado não entra', async () => {
    const rs = await Promise.all(['2027-01-13', '2027-01-14'].map(data => feriados.PUT(pedir('PUT', { data, abre: false, nome: 'Fiesta local' })))); assert.deepEqual(rs.map(r => r.status), [200, 200])
    assert.deepEqual((await cfg()).feriados.fechados.map((x: any) => x.data), ['2027-01-13', '2027-01-14']); assert.deepEqual((await oferta('2027-01-13')).slots, [])
    for (const data of ['2027-02-30', 'x', '2026-12-25', '2031-01-01']) assert.equal((await feriados.PUT(pedir('PUT', { data, abre: false }))).status, 400, data)
    const eu = quem; quem = 0; assert.equal((await feriados.GET()).status, 401); assert.equal((await feriados.PUT(pedir('PUT', { data: DIA, abre: false }))).status, 401); quem = eu
    for (const data of ['2027-01-13', '2027-01-14']) await feriados.PUT(pedir('PUT', { data, abre: true }))
})
test('sinal sem como pagar: a clínica é avisada e a cliente não recebe promessa; com Bizum, ela vê o número', async () => {
    assert.deepEqual((await ler(await sinal.GET())).falta, [])
    await casa({ cobrarParaAgendar: true, valorSinalPadrao: 30 }); assert.deepEqual((await ler(await sinal.GET())).falta, ['Limpeza de pele'])
    const l = await noLink(); assert.equal(l.http, 200, JSON.stringify(l)); assert.deepEqual(l.agendamento.formas ?? l.formas, [])
    await casa({ formasPagamento: { bizum: true, bizumNumero: '600111222' } })
    assert.deepEqual((await ler(await sinal.GET())).falta, []); const m = await noLink({ horario: '16:00' }); assert.match(JSON.stringify(m), /600111222/)
})
test('sinal do horário marcado à mão: pergunta ao confirmar, guarda a resposta, e o cartão diz', async () => {
    await casa({ cobrarParaAgendar: true, valorSinalPadrao: 30 })
    const a = await marca(); assert.equal(a.sinal, 'pendente')
    const p = await muda({ id: a.id, status: 'confirmado' }); assert.equal(p.http, 409); assert.deepEqual(p.perguntas.map((x: any) => x.chave), ['sinal'])
    const s = await muda({ id: a.id, status: 'confirmado', sinalPago: true }); assert.deepEqual([s.status, s.sinal], ['confirmado', 'pago'])
    assert.equal((await muda({ id: a.id, sinalPago: false })).sinal, 'pendente'); assert.equal((await prisma.agendamento.findUniqueOrThrow({ where: { id: a.id } })).status, 'confirmado')
    const b = await marca({ horario: '16:00', telefone: '+34611222333', nomePaciente: 'Inés' }); const c = await muda({ id: b.id, status: 'confirmado', confirmado: ['sinal'] }); assert.deepEqual([c.status, c.sinal], ['confirmado', 'pendente'])
})
test('sinal: horário antigo confirmado não ganha cobrança; pendente ganha; confirmado agora só se ela disse que não recebeu', async () => {
    await casa({ cobrarParaAgendar: true, valorSinalPadrao: 30 }); const semana = async () => Object.fromEntries((await (await painel.GET(pedir('GET', undefined, `http://x/?data=${DIA}`))).json()).map((a: any) => [a.nomePaciente, a.sinal]))
    const antigo = (nomePaciente: string, status: string, horario: string, o: any = {}) => prisma.agendamento.create({ data: { clinicaId: quem, profissionalId: prof, nomePaciente, telefone: '34600000009', procedimento: 'Limpeza de pele', data: new Date(`${DIA}T00:00:00Z`), horario, duracao: 30, status, origem: 'painel', ...o } })
    const velho = await antigo('Confirmado', 'confirmado', '10:00'); await antigo('Link', 'confirmado', '10:30', { origem: 'link_publico' }); const espera = await antigo('Pendente', 'pendente', '11:00'); await antigo('Realizado', 'realizado', '11:30'); await antigo('Pagou', 'confirmado', '12:00', { pixPago: true })
    assert.deepEqual(await semana(), { Confirmado: null, Link: null, Pendente: 'pendente', Realizado: null, Pagou: 'pago' })
    // Mudar outra coisa nele, ou confirmar de novo, não inventa cobrança.
    assert.equal((await muda({ id: velho.id, observacao: 'x' })).sinal, null); assert.equal((await muda({ id: velho.id, status: 'confirmado', confirmado: ['sinal'] })).sinal, null)
    assert.equal((await muda({ id: velho.id, data: '2027-01-13', confirmado: [] })).sinal, null)
    const s = await muda({ id: espera.id, status: 'confirmado', confirmado: ['sinal'] }); assert.deepEqual([s.status, s.sinal], ['confirmado', 'pendente']); assert.equal((await semana()).Pendente, 'pendente')
    assert.equal((await muda({ id: espera.id, sinalPago: true })).sinal, 'pago'); assert.equal((await muda({ id: espera.id, sinalPago: false })).sinal, 'pendente', 'desmarcou: ela disse que não entrou')
    // A cliente troca a hora pela IARA: nasce outro horário, e o lembrete vai junto.
    await muda({ id: espera.id, telefone: '+34611222444' }); const { marcarDaResposta } = await import('../../lib/engine/calendar')
    await marcarDaResposta(quem, `Certo [AGENDAR: Limpeza de pele | 2027-01-14 | 16:00 | 60]`, await prisma.clinica.findUniqueOrThrow({ where: { id: quem } }), 'Pendente', '34611222444')
    const novo = await ler(await painel.GET(pedir('GET', undefined, 'http://x/?data=2027-01-14'))); assert.deepEqual([novo[0].id !== espera.id, novo[0].status, novo[0].sinal], [true, 'confirmado', 'pendente'])
    assert.deepEqual(await (await import('../../lib/agenda/pendencias')).abertas(quem).then((ps: any[]) => ps.filter(p => [velho.id, espera.id].includes(p.agendamentoId))), [], 'a anotação não vira pendência')
    await casa({ cobrarParaAgendar: false }); const c = await marca({ horario: '16:00' }); assert.equal((await muda({ id: c.id, status: 'confirmado' })).sinal, null, 'sem sinal, nada')
    // A página da cliente segue a mesma regra: só pede o sinal do que está pendente.
    await casa({ cobrarParaAgendar: true }); const l = await noLink({ horario: '17:00' }), pede = async () => JSON.stringify(await ler(await detalhe.GET(pedir('GET', undefined, `http://x/?id=${l.agendamento.id}`))))
    const antes = await pede(); await prisma.agendamento.update({ where: { id: l.agendamento.id }, data: { status: 'confirmado' } }); const depois = await pede(); assert.match(antes, /30/); assert.notEqual(antes, depois); assert.doesNotMatch(depois, /"sinal":"[^"]*30/)
})
test('nome em espanhol: a sugestão até a clínica confirmar outro, e o confirmado cai fora se o nome mudar', async () => {
    const { naLingua, marcaDoTexto } = await import('../../lib/lingua'); const nome = async (original = 'Limpeza de pele') => naLingua({ idioma: 'es-ES', configuracoes: await cfg() }, 'es', CHAVE_PROC(), 'nome', original)
    assert.equal(await nome(), 'Limpieza facial')
    await prisma.clinica.update({ where: { id: quem }, data: { configuracoes: { ...(await cfg()), traducoes: { [CHAVE_PROC()]: { es: { nome: 'Limpieza de cutis', 'nome:de': marcaDoTexto('Limpeza de pele') } } } } } })
    assert.equal(await nome(), 'Limpieza de cutis'); assert.equal(await nome('Limpeza profunda'), 'Limpeza profunda')
})
test('perto de fechar: 17:30 com 2 h sugere horários que cabem', async () => {
    const r = await marca({ horario: '17:30', duracao: 120 }); assert.equal(r.http, 409); assert.deepEqual(r.perguntas.map((x: any) => x.chave), ['fora_expediente', 'duracao:120:60'].filter(k => r.perguntas.some((x: any) => x.chave === k)))
    const s = r.sugestoes.find((x: any) => x.data === DIA); assert.ok(s?.horarios.length, JSON.stringify(r.sugestoes)); for (const h of s.horarios) assert.ok(h <= '17:00' && !(h > '12:00' && h < '15:00'), h)
})
test('Início: marcado à mão não é feito da IARA; captados nunca passam do total', async () => {
    await marca(); await noLink({ horario: '16:00' }); await marca({ horario: '12:00', nomePaciente: 'Inés', telefone: '+34611222333' }).then(a => muda({ id: a.id, status: 'cancelado' }))
    const s = await ler(await stats.GET()); assert.deepEqual([s.roi.agendamentosMes, s.roi.mesTodo.horarios, s.agendamentosHoje], [1, 2, 2]); assert.ok(s.roi.contatosMes <= s.totalContatos, `${s.roi.contatosMes} de ${s.totalContatos}`)
    assert.deepEqual([s.roi.faturamentoEstimado, s.roi.mesTodo.soma], [80, 160])
})
test('primeiro passo: o que veio pronto pede para conferir; depois que ela salva, risca', async () => {
    await semDecisao()
    const v = await ler(await passos.GET()); assert.deepEqual([v.dados, v.conferir], [true, true])
    const r = await procs.PUT(pedir('PUT', { id: proc, nome: 'Limpeza de pele', duracao: 60, valor: 80 })); assert.ok(r.status < 300, await r.text())
    assert.equal((await ler(await passos.GET())).conferir, false); assert.equal((await cfg()).outra, 'fica')
})
