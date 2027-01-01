// A varredura do acompanhamento do começo ao fim, sem banco: o Prisma é uma lista na memória e o WhatsApp só anota o nome.
import test from 'node:test'
import assert from 'node:assert/strict'
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.CRON_SECRET = 'segredo'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }

let clinica: any, regras: any[] = [], consultas: any[] = [], fichas: any[] = [], quebrado = false, id = 0
let contato: any, mesmas: string[] = [], outrasPessoas: string[] = [], pendencias: any[] = [], idiomaDela = 'pt-BR', respostas: any[] = [], noMeio: (() => void) | null = null
let outras: any[] = [], quebradas: number[] = [], historico: { ha: number; content: string }[] = [], respondidas: any[] = [], aoEnviar: ((instancia: string) => unknown) | null = null
const saiu: { nome: string; texto: string }[] = []
const bate = (l: any, w: any): boolean => Object.entries(w).every(([k, v]: any) => v && typeof v === 'object' && !(v instanceof Date)
    ? (!v.notIn || !v.notIn.includes(l[k])) && (!('not' in v) || l[k] !== v.not) && (!v.in || v.in.includes(l[k])) && (!v.gte || l[k] >= v.gte) && (!v.lte || l[k] <= v.lte) : l[k] === v)
// O que o Postgres faz com os comandos de envio-automatico.ts: mexe numa chave só.
const gravar = async (q: TemplateStringsArray, ...v: any[]) => {
    const texto = q.join('?')
    if (/historico_conversas/.test(texto)) return historico.filter(h => h.ha <= v[1] && h.content.includes(v[2]))
    if (/^\s*SELECT/.test(texto)) return []
    const dela = [clinica, ...outras].find(x => x.id === v.at(-1)) ?? clinica
    if (quebrado || quebradas.includes(dela.id)) throw new Error('banco fora do ar')
    const c = (dela.configuracoes ??= {})
    if (/RETURNING/.test(texto)) { c.acompanhamentoDesde ??= v[0]; return [{ desde: c.acompanhamentoDesde }] }
    c[v[0]] = JSON.parse(v[1]); return 1
}
// O mesmo que lib/listas-de-envio.ts faz no banco (o SQL de verdade é testado em acompanhamento-no-banco.ts).
const lista = ([a, b]: string[], c = (clinica.configuracoes ??= {})): string[] => b ? ((c[a] ??= {})[b] ??= []) : (c[a] ??= [])
fingir('../../lib/listas-de-envio', {
    reservarEnvio: async (_: number, ag: any, ls: string[][]) => {
        const f = noMeio; noMeio = null; f?.()
        const a = consultas.find(c => c.id === ag.id)
        if (ls.some(l => lista(l).includes(ag.id)) || a.horario !== ag.horario || +a.data !== +ag.data || a.status !== ag.status || a.telefone !== ag.telefone) return false
        ls.forEach(l => lista(l).push(ag.id)); return true
    },
    desfazerEnvio: async (_: number, i: string, ls: string[][]) => ls.forEach(l => { const x = lista(l); x.splice(x.indexOf(i), 1) }),
    acrescentarEnviado: async () => {},
})
fingir('../../lib/agenda/pendencias', {
    quemE: (ag: any) => ({ nome: ag.nomePaciente, id: ag.id }),
    anotar: async (q: any, f: string[]) => { if (quebrado) return null; const p: any = [f.join(), q.nome]; pendencias.push(p); return p },
    fechar: async (p: any, f: string[]) => { if (f.length) p[0] = f.join(); else pendencias.splice(pendencias.indexOf(p), 1) },
    anotarUmaVez: async (q: any, f: string) => { if (!pendencias.some(p => p[0] === f && p[1] === q.nome)) pendencias.push([f, q.nome]) },
    mensagemSaiu: async (_: number, i: string) => { const n = consultas.find(c => c.id === i)?.nomePaciente; pendencias = pendencias.filter(p => !(p[0] === 'naoAvisei' && p[1] === n)) },
    fichaSaiu: async (_: number, i: string) => { const n = consultas.find(c => c.id === i).nomePaciente; pendencias = pendencias.filter(p => p[1] !== n) },
    jaDisseQueEAMesma: async (_: number, nome: string) => mesmas.includes(nome), jaDisseQueNaoE: async (_: number, nome: string) => outrasPessoas.includes(nome),
})
fingir('../../lib/prisma', { prisma: {
    clinica: { findMany: async () => [clinica, ...outras].map(c => structuredClone(c)) },
    followUpConfig: { findMany: async () => regras },
    agendamento: { findMany: async ({ where }: any) => consultas.filter(c => bate(c, where)).map(c => ({ ...c })) },
    modeloAnamnese: { findMany: async ({ orderBy }: any) => { assert.deepEqual(orderBy[0], { createdAt: 'desc' }); return fichas } },
    contato: { findFirst: async () => { if (contato === 'erro') { contato = { nome: '34600111222', telefone: '34600111222' }; throw new Error('leitura falhou') } return contato } },
    fichaPreenchida: { findFirst: async ({ where }: any) => respondidas.find(r => bate(r, where)) ?? null },
    procedimento: { findMany: async () => [{ id: 7, nome: 'Laser' }, { id: 8, nome: 'Botox' }] },
    $queryRaw: gravar, $executeRaw: gravar, $executeRawUnsafe: async () => 1,
} })
fingir('../../lib/engine/idioma', { idiomaDaPaciente: async () => idiomaDela, linguaDaFicha: async () => null })
fingir('../../lib/engine/sender', { sendTextComDestino: async (de: any, texto: string) => { await aoEnviar?.(de.instancia); const r = respostas.shift() ?? { ok: true }; if (r.ok || r.incerto) saiu.push({ nome: texto.split(' ')[0], texto }); return r } })
const { GET } = require('../../app/api/cron/follow-up/route')
const { ritmo } = require('../../lib/ritmo') as typeof import('../../lib/ritmo')
const { estaNaHora, venceuAntes } = require('../../lib/acompanhamento-hora') as typeof import('../../lib/acompanhamento-hora')
const { FICHA_DA_AGENDA, textoInicial } = require('../../lib/acompanhamento') as typeof import('../../lib/acompanhamento')
const { detectarLingua } = require('../../lib/lingua') as typeof import('../../lib/lingua')
const { semProtegidas } = require('../../lib/chaves-protegidas') as any

const relogio = (iso: string) => test.mock.timers.setTime(new Date(iso).getTime())
const varrer = async () => { saiu.length = 0; const r = await GET({ nextUrl: new URL('http://x/?secret=segredo') }); return { status: r.status, ...(await r.json()), nomes: saiu.map(s => s.nome).sort() } }
const VELHO = new Date('2026-12-01T00:00:00Z')
const marcar = (nome: string, dia: string, horario: string, mais: any = {}) => {
    const c = { id: `a${++id}`, clinicaId: clinica.id, nomePaciente: nome, telefone: '34600111222', procedimento: 'Laser', duracao: 60, status: 'confirmado', origem: 'painel', contatoId: 5, data: new Date(`${dia}T00:00:00Z`), horario, createdAt: VELHO, updatedAt: VELHO, ...mais }
    consultas.push(c); return c
}
const calar = async (f: () => Promise<any>) => { const ditos: string[] = [], e = console.error; console.error = (...a) => { ditos.push(a.map(String).join(' ')) }; try { return { ...(await f()), ditos } } finally { console.error = e } }

test.before(() => { test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-14T11:00:00Z') }); console.warn = () => {} })
test.beforeEach(() => {
    relogio('2027-01-14T11:00:00Z') // meio-dia em Madri. Cada teste é outra clínica: a primeira varredura fica guardada na memória.
    clinica = { id: ++id, nomeClinica: 'Prova', timezone: 'Europe/Madrid', idioma: 'pt-BR', evolutionInstance: 'x', configuracoes: { acompanhamentoDesde: '2020-01-01T00:00:00.000Z' } }
    regras = []; consultas = []; fichas = [{ id: 'm1', titulo: 'Ficha', procedimentoIds: [7], mensagemEnvio: '{nome_cliente} {link_anamnese}' }]; quebrado = false
    contato = { nome: '34600111222', telefone: '34600111222' }; mesmas = []; outrasPessoas = []; pendencias = []; idiomaDela = 'pt-BR'; respostas = []; noMeio = null
    ;(globalThis as any).__iaraRecusados?.clear()
    outras = []; quebradas = []; historico = []; respondidas = []; aoEnviar = null; FICHA_DA_AGENDA.ligada = false; Object.assign(ritmo, { pausa: () => 0, porVarredura: 20, resposta: 20_000 }) // número sem nome: serve para qualquer uma
})
const regra = (tipo: string, mais: any = {}) => regras.push({ tipo, ativo: true, mensagem: '{nome_cliente} oi', horasDelay: null, diasDelay: null, ...mais })

test('ficha: o que a clínica marcou na agenda não dispara; o da IARA e o do link disparam', async () => {
    regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}' })
    marcar('Agenda', '2027-01-15', '10:00'); marcar('Simulador', '2027-01-15', '10:00', { origem: 'simulador' }); marcar('Pendente', '2027-01-15', '10:00', { origem: 'whatsapp', status: 'pendente' })
    marcar('Iara', '2027-01-15', '10:00', { origem: 'whatsapp' }); marcar('Link', '2027-01-15', '11:00', { origem: 'link_publico' })
    assert.deepEqual((await varrer()).nomes, ['Iara', 'Link'])
    FICHA_DA_AGENDA.ligada = true; assert.deepEqual((await varrer()).nomes, ['Agenda'], 'se o Rafael ligar, sai também, e quem já recebeu não repete')
})
test('ficha: a clínica já mandou, ou a cliente já respondeu: não sai de novo; a da visita passada não conta; link copiado não conta', async () => {
    regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}' }); const a = marcar('Ana', '2027-01-15', '10:00', { origem: 'whatsapp' })
    const mandou = (ha: number, modelo = 'm1', contatoId = 5) => { historico = [{ ha, content: `Oi https://x/anamnese/${modelo}?c=${contatoId}.1.a.b` }] }
    const denovo = async () => { clinica.configuracoes.lembretesAnamnese = []; return (await varrer()).nomes }
    mandou(3000); assert.deepEqual(await denovo(), []); assert.deepEqual(clinica.configuracoes.lembretesAnamnese, [a.id], 'fica marcado'); assert.deepEqual(pendencias, [])
    mandou(3000, 'outra'); assert.deepEqual(await denovo(), ['Ana'], 'outra ficha'); mandou(3000, 'm1', 55); assert.deepEqual(await denovo(), ['Ana'], 'outra pessoa')
    historico = []; assert.deepEqual(await denovo(), ['Ana'], 'só copiou o link'); mandou(61 * 1440); assert.deepEqual(await denovo(), ['Ana'])
    marcar('Ana', '2027-01-13', '12:00', { status: 'realizado', origem: 'whatsapp' }); mandou(1000); assert.deepEqual(await denovo(), [], 'depois da visita de ontem ao meio-dia'); mandou(1500); assert.deepEqual(await denovo(), ['Ana'], 'era da visita de ontem')
    historico = []; const respondeu = (em: string, titulo = 'Ficha') => { respondidas = [{ clinicaId: clinica.id, contatoId: 5, titulo, dataAssinatura: new Date(em) }] }
    respondeu('2027-01-14T08:00:00Z'); assert.deepEqual(await denovo(), []); respondeu('2027-01-12T08:00:00Z'); assert.deepEqual(await denovo(), ['Ana']); respondeu('2027-01-14T08:00:00Z', 'Outra'); assert.deepEqual(await denovo(), ['Ana'])
})
test('as outras mensagens continuam indo para quem a clínica marcou', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); marcar('Agenda', '2027-01-14', '18:00')
    assert.deepEqual((await varrer()).nomes, ['Agenda'])
})
test('ficha certa: a do procedimento da consulta, pelo cadastro ou pelo nome usado na agenda', async () => {
    regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}' })
    fichas = [{ id: 'da-pele', procedimentoIds: [8], mensagemEnvio: 'x' }, { id: 'do-laser', procedimentoIds: [7], mensagemEnvio: 'x' }, { id: 'do-peeling', procedimentoIds: ['Peeling'], mensagemEnvio: 'x' }]
    for (const [nome, procedimento] of [['A', 'laser'], ['B', 'Botox'], ['C', 'peeling'], ['D', 'Outro']]) marcar(nome, '2027-01-15', '10:00', { origem: 'whatsapp', procedimento })
    await varrer()
    assert.deepEqual(saiu.map(s => [s.nome, s.texto.match(/anamnese\/([\w-]+)/)![1]]), [['A', 'do-laser'], ['B', 'da-pele'], ['C', 'do-peeling']])
    assert.deepEqual(pendencias, [['semFicha', 'D']], 'sem ficha que sirva, não vai uma qualquer: aparece para a clínica')
    fichas.push({ id: 'geral-nova', procedimentoIds: [], mensagemEnvio: 'x' }, { id: 'geral-velha', procedimentoIds: null, mensagemEnvio: 'x' }, { id: 'laser-velha', procedimentoIds: [7], mensagemEnvio: 'x' })
    marcar('E', '2027-01-15', '10:00', { origem: 'whatsapp', procedimento: 'Laser' }); await varrer()
    assert.deepEqual(saiu.map(s => [s.nome, s.texto.match(/anamnese\/([\w-]+)/)![1]]), [['D', 'geral-nova'], ['E', 'do-laser']], 'a geral mais nova; e com duas do mesmo, a mais nova')
    assert.deepEqual(pendencias, [], 'saiu: o aviso some')
})
test('estreia: o atrasado não sai nem agora nem depois; o que vence depois sai uma vez; o resto do JSON fica', async () => {
    clinica.configuracoes = { mensagens: { oi: 1 }, lembretes: ['z'] }
    regra('pos_24h', { horasDelay: 24 }); regra('lembrete_dia', { horasDelay: 8 }); regra('retorno_30d', { diasDelay: 30 })
    marcar('Atrasada', '2027-01-13', '09:00', { status: 'realizado' }); marcar('Mes', '2026-12-15', '09:00', { status: 'realizado' }); marcar('Hoje', '2027-01-14', '18:00')
    marcar('Nova', '2027-01-13', '15:00', { status: 'realizado' }); marcar('Amanha', '2027-01-15', '18:00')
    assert.deepEqual((await varrer()).nomes, ['Hoje'], 'consulta que ainda vai acontecer não é atraso')
    assert.deepEqual({ ...clinica.configuracoes, lembretesDia: 0, lembretes_2h: 0 }, { mensagens: { oi: 1 }, lembretes: ['z'], lembretesDia: 0, lembretes_2h: 0, acompanhamentoDesde: '2027-01-14T11:00:00.000Z', acompanhamentoUltima: '2027-01-14T11:00:00.000Z' })
    relogio('2027-01-14T15:30:00Z'); assert.deepEqual((await varrer()).nomes, ['Nova'])
    relogio('2027-01-14T15:45:00Z'); assert.deepEqual((await varrer()).nomes, [])
    relogio('2027-01-15T08:00:00Z'); assert.deepEqual((await varrer()).nomes, ['Amanha'])
    assert.deepEqual((await varrer()).nomes, [])
})
test('não gravou a primeira varredura: nada sai, o erro aparece, e a próxima começa de novo', async () => {
    clinica.configuracoes = null; quebrado = true
    regra('lembrete_dia', { horasDelay: 12 }); marcar('Hoje', '2027-01-14', '18:00')
    const r = await calar(varrer); assert.deepEqual(r.nomes, []); assert.equal(r.erros, 1); assert.equal(r.status, 500); assert.equal(r.ok, false); assert.match(r.ditos.join(), /primeira varredura.*banco fora do ar/)
    quebrado = false; assert.deepEqual((await varrer()).nomes, ['Hoje'], 'vence neste minuto: não é atraso')
})
test('a última varredura só anda quando a clínica foi até o fim: erro no meio ou WhatsApp sem responder não contam', async () => {
    clinica.configuracoes = {}; regra('lembrete_dia', { horasDelay: 12 }); marcar('Hoje', '2027-01-14', '18:00')
    respostas = [{ ok: false, incerto: true }]; await calar(varrer); assert.equal(clinica.configuracoes.acompanhamentoUltima, undefined, 'o WhatsApp não respondeu')
    relogio('2027-01-14T11:10:00Z'); await varrer(); assert.equal(clinica.configuracoes.acompanhamentoUltima, '2027-01-14T11:10:00.000Z')
    const { prisma } = require('../../lib/prisma'), ler = prisma.agendamento.findMany; prisma.agendamento.findMany = async () => { throw new Error('leitura falhou') }
    try { relogio('2027-01-14T11:20:00Z'); assert.equal((await calar(varrer)).status, 500) } finally { prisma.agendamento.findMany = ler }
    assert.equal(clinica.configuracoes.acompanhamentoUltima, '2027-01-14T11:10:00.000Z', 'com erro, não anda')
})
test('uma tela que grava o JSON antigo por cima não recomeça a estreia nem apaga quem já recebeu', async () => {
    clinica.configuracoes = {}; regra('lembrete_dia', { horasDelay: 12 }); marcar('Hoje', '2027-01-14', '18:00')
    assert.deepEqual((await varrer()).nomes, ['Hoje']); const guardado = structuredClone(clinica.configuracoes)
    assert.deepEqual(semProtegidas({ cor: 'azul', ...guardado, acompanhamentoPrazos: {} }), { cor: 'azul' })
    delete clinica.configuracoes.acompanhamentoDesde; relogio('2027-01-15T11:00:00Z'); await varrer()
    assert.equal(clinica.configuracoes.acompanhamentoDesde, '2027-01-14T11:00:00.000Z'); assert.equal(clinica.configuracoes.acompanhamentoUltima, '2027-01-15T11:00:00.000Z', 'a última varredura anda')
})
test('atraso é o que passou da hora, só nas de depois: no primeiro minuto certo ainda não venceu, dez minutos depois sim', () => {
    for (const c of [{ tipo: 'anamnese_24h', horasDelay: 48 }, { tipo: 'pos_24h', horasDelay: 72 }, { tipo: 'retorno_30d', diasDelay: 30 }, ...[0, 1, 5, 14].map(d => ({ tipo: 'lembrete_dia', diasDelay: d || null, horasDelay: 9 }))])
        for (const horario of ['07:30', '15:00', '23:00']) {
            const ag = { data: new Date('2027-01-20T00:00:00Z'), horario, duracao: 60, createdAt: VELHO, updatedAt: VELHO }
            let m = new Date('2027-01-01T00:00:00Z').getTime(); while (!estaNaHora(c as any, ag, 'Europe/Madrid', new Date(m))) m += 30 * 60e3
            assert.equal(estaNaHora(c as any, ag, 'Europe/Madrid', new Date(m - 60e3)), false, 'é o primeiro minuto')
            assert.equal(venceuAntes(c as any, ag, 'Europe/Madrid', new Date(m)), false, `${c.tipo} ${horario}`)
            assert.equal(venceuAntes(c as any, ag, 'Europe/Madrid', new Date(m + 600e3)), /^(pos|ret)/.test(c.tipo), `${c.tipo} ${horario} +10`)
        }
})
test('lembrete dias antes: sai no dia e na hora escolhidos, com a data certa, uma vez só mesmo mudando o prazo', async () => {
    regra('lembrete_dia', { horasDelay: 10, diasDelay: 3, mensagem: '{nome_cliente} seu horário: {dia}, às {horario}' })
    marcar('Ana', '2027-01-18', '16:00'); marcar('Bia', '2027-01-15', '09:00'); marcar('Cedo', '2027-01-14', '20:00')
    assert.deepEqual((await varrer()).nomes, ['Bia', 'Cedo'], 'quem marcou depois do prazo também recebe')
    assert.deepEqual(saiu.map(s => s.texto), ['Cedo seu horário: hoje, às 20:00', 'Bia seu horário: amanhã, às 09:00'], 'a mais próxima primeiro')
    relogio('2027-01-15T08:45:00Z'); assert.deepEqual((await varrer()).nomes, [])
    relogio('2027-01-15T09:00:00Z'); assert.deepEqual((await varrer()).nomes, ['Ana']); assert.equal(saiu[0].texto, 'Ana seu horário: segunda-feira, 18 de janeiro, às 16:00')
    Object.assign(regras[0], { diasDelay: null, horasDelay: 8 }); relogio('2027-01-18T09:00:00Z'); assert.deepEqual((await varrer()).nomes, [], 'mudar o prazo não manda de novo')
    Object.assign(regras[0], { mensagem: '¡Hola {nome_cliente}! Tu cita es {dia}' }); marcar('Eva', '2027-01-18', '18:00'); await varrer(); assert.equal(saiu[0].texto, '¡Hola Eva! Tu cita es hoy')
})

test('antes da consulta: alongar o prazo alcança quem já estava marcada; encurtar não repete nem perde', async () => {
    clinica.configuracoes = {}; contato.nome = 'Ana'; regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}', horasDelay: 24 }); regra('lembrete_dia', { horasDelay: 9, diasDelay: null })
    marcar('Ana', '2027-01-19', '10:00', { origem: 'whatsapp' }); assert.deepEqual((await varrer()).nomes, [])
    Object.assign(regras[0], { horasDelay: 168 }); Object.assign(regras[1], { diasDelay: 7 })
    assert.deepEqual((await varrer()).nomes, ['Ana', 'Ana'], 'faltam 5 dias e o prazo agora é de 7: a ficha e o lembrete saem já')
    Object.assign(regras[0], { horasDelay: 24 }); Object.assign(regras[1], { diasDelay: null }); relogio('2027-01-19T08:01:00Z'); assert.deepEqual((await varrer()).nomes, [])
    marcar('Ana', '2027-01-21', '10:00', { origem: 'whatsapp' }); assert.deepEqual((await varrer()).nomes, []); relogio('2027-01-20T10:00:00Z'); assert.deepEqual((await varrer()).nomes, ['Ana'])
})
test('depois da consulta: mudar o prazo não perde ninguém nem solta enxurrada', async () => {
    const dias = ['2026-12-14', '2026-12-20', '2027-01-04', '2027-01-08'] // atendidas há 31, 25, 10 e 6 dias
    const todas = async (de: number, para: number) => {
        clinica = { ...clinica, id: ++id, configuracoes: { acompanhamentoDesde: '2020-01-01T00:00:00.000Z', retornosEnviados: { retorno_30d: [] }, acompanhamentoPrazos: { retorno_30d: [{ de, em: '2027-01-14T11:00:00.000Z' }] } } }
        regras = []; consultas = []; regra('retorno_30d', { diasDelay: para }); dias.forEach((d, i) => marcar('P' + i, d, '10:00', { status: 'realizado' }))
        const quando: Record<string, string> = {}
        for (let d = 14; d < 14 + 40; d++) { relogio(new Date(Date.UTC(2027, 0, d, 11)).toISOString()); for (const n of (await varrer()).nomes) { assert.ok(!quando[n], `${n} recebeu duas vezes`); quando[n] = new Date().toISOString().slice(0, 10) } }
        return quando
    }
    assert.deepEqual(await todas(30, 7), { P0: '2027-01-14', P1: '2027-01-19', P2: '2027-02-03', P3: '2027-01-15' }, 'encurtou: quem já tinha passado dos 7 fica nos 30')
    assert.deepEqual(await todas(7, 30), { P1: '2027-01-19', P2: '2027-02-03', P3: '2027-02-07' }, 'alongou: P0 já tinha passado dos dois prazos')
})
test('mãe e filha no mesmo número: a ficha não sai, a clínica vê uma vez, e "é a mesma pessoa" solta', async () => {
    regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}' }); contato.nome = 'Ana Souza'
    for (const n of ['Ana Souza', 'Lara Souza', 'Ana Souza Lima', 'Ana Lima', 'Ana']) marcar(n, '2027-01-15', '10:00', { origem: 'link_publico' })
    assert.deepEqual((await varrer()).nomes, ['Ana', 'Ana']); assert.deepEqual(saiu.length, 2); await varrer()
    assert.deepEqual(pendencias, [['fichaDeQuem', 'Lara Souza'], ['fichaDeQuem', 'Ana Lima'], ['fichaDeQuem', 'Ana']], 'só o primeiro nome também pergunta')
    mesmas = ['Ana Lima', 'Ana']; assert.deepEqual((await varrer()).nomes, ['Ana', 'Ana']); assert.deepEqual(pendencias, [['fichaDeQuem', 'Lara Souza']])
    // Já respondeu que não é: nada sai, e o aviso novo não oferece juntar.
    outrasPessoas = ['Clara Souza']; marcar('Clara Souza', '2027-01-15', '11:00', { origem: 'link_publico' }); assert.deepEqual((await varrer()).nomes, []); await varrer(); assert.deepEqual(pendencias, [['fichaDeQuem', 'Lara Souza'], ['fichaNaoEla', 'Clara Souza']])
    // A que marcou pelo link fora da ficha da mãe: a mesma pergunta, e nada sai. Com o nome da dona, a ficha é a dela.
    marcar('Bia Souza', '2027-01-15', '12:00', { origem: 'link_publico', contatoId: null }); contato.id = 5; assert.deepEqual((await varrer()).nomes, []); assert.deepEqual(pendencias.at(-1), ['fichaDeQuem', 'Bia Souza'])
    marcar('Ana Souza', '2027-01-15', '11:00', { origem: 'link_publico', contatoId: null }); assert.deepEqual((await varrer()).nomes, ['Ana']); assert.match(saiu[0].texto, /c=5\./)
})
test('telefone corrigido no meio da varredura: para o velho não sai, e na próxima sai para o certo', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); const a = marcar('Ana', '2027-01-14', '16:00'); noMeio = () => { a.telefone = '34699888777' }
    assert.deepEqual((await varrer()).nomes, []); assert.deepEqual((await varrer()).nomes, ['Ana']); assert.deepEqual((await varrer()).nomes, [])
})
test('repetição: tempo estourado não repete, aparece para a clínica e segura as outras até a próxima; recusa clara tenta de novo', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); for (const n of ['A', 'B', 'C']) marcar(n, '2027-01-14', '18:00')
    respostas = [{ ok: true }, { ok: false, incerto: true }]
    const r = await calar(varrer); assert.deepEqual([r.nomes, r.enviados, r.erros], [['A', 'B'], 1, 1]); assert.deepEqual(pendencias, [['talvezNaoSaiu', 'B']]); assert.doesNotMatch(r.ditos.join(), /34600|\bB\b/)
    respostas = [{ ok: false }]; assert.deepEqual((await calar(varrer)).nomes, []); assert.deepEqual((await varrer()).nomes, ['C']); assert.deepEqual((await varrer()).nomes, [])
})
test('trocou de horário no meio da varredura: a mensagem do horário velho não sai', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); const a = marcar('A', '2027-01-14', '18:00'); noMeio = () => { a.horario = '19:00' }
    assert.deepEqual((await varrer()).nomes, []); assert.deepEqual((await varrer()).nomes, ['A'])
})
test('textos prontos na língua da paciente; o texto da clínica vai como está; nenhum código sai cru', async () => {
    clinica.idioma = 'es'; idiomaDela = 'en'; clinica.configuracoes.acompanhamentoDesde = '2020-01-01T00:00:00.000Z'
    for (const t of ['lembrete_dia', 'pos_24h', 'retorno_30d', 'pos_3meses', 'pos_6meses', 'anamnese_24h']) regra(t, { mensagem: textoInicial(t, 'pt') })
    marcar('Ana', '2027-01-14', '18:00'); marcar('Ana', '2027-01-13', '09:00', { status: 'realizado' }); marcar('Ana', '2026-12-15', '09:00', { status: 'realizado' }); marcar('Ana', '2026-10-16', '09:00', { status: 'realizado' }); marcar('Ana', '2026-07-18', '09:00', { status: 'realizado' }); marcar('Ana', '2027-01-15', '10:00', { origem: 'whatsapp' })
    await varrer(); assert.equal(saiu.length, 6)
    for (const { texto } of saiu) { assert.equal(detectarLingua(texto), 'en', texto); assert.doesNotMatch(texto, /[{}\0]|nossa cl/) }
    assert.ok(saiu.some(s => s.texto.includes('/anamnese/m1')))
    idiomaDela = 'es'; for (const r of regras) r.mensagem = 'Oi {nome_cliente}, {dia} às {horario} em {endereco_clinica}. {link_anamnese}'
    marcar('Bia', '2027-01-13', '09:00', { status: 'realizado' }); marcar('Bia', '2027-01-14', '18:00'); await varrer()
    assert.deepEqual(saiu.map(s => s.texto.trim()).sort(), ['Oi Bia, hoje às 18:00 em nossa clínica.', 'Oi Bia, quarta-feira, 13 de janeiro às 09:00 em nossa clínica.'])
})
test('dois lembretes no mesmo dia: sai um só; dias antes não conta', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); const a = marcar('A', '2027-01-14', '18:00'), b = marcar('B', '2027-01-14', '14:00'), c = marcar('C', '2027-01-14', '13:20')
    clinica.configuracoes.lembretes_2h = [c.id]
    assert.deepEqual((await varrer()).nomes, ['A'], 'B está na vez do lembrete de duas horas; C já recebeu ele'); assert.deepEqual(clinica.configuracoes.lembretes_2h, [c.id, a.id])
    relogio('2027-01-14T11:45:00Z'); assert.deepEqual((await varrer()).nomes, ['B'], 'o de duas horas não saiu: este cobre'); assert.ok(clinica.configuracoes.lembretes_2h.includes(b.id))
    clinica.funcionalidades = '{"lembrete_2h":false}'; marcar('D', '2027-01-14', '14:45'); assert.deepEqual((await varrer()).nomes, ['D'], 'com o de duas horas desligado, não espera')
    regras[0].diasDelay = 2; const e = marcar('E', '2027-01-15', '10:00'); assert.deepEqual((await varrer()).nomes, ['E']); assert.ok(!clinica.configuracoes.lembretes_2h.includes(e.id), 'no dia, o de duas horas ainda sai')
})
test('estreia: diz quantas ficaram de fora, por clínica, sem nome nem telefone', async () => {
    clinica.configuracoes = {}; regra('pos_24h', { horasDelay: 24 }); marcar('Ana Souza', '2027-01-13', '09:00', { status: 'realizado' }); marcar('Bia', '2027-01-13', '08:00', { status: 'realizado' })
    const avisos: string[] = [], w = console.warn; console.warn = (...a) => { avisos.push(a.join(' ')) }; try { assert.deepEqual((await varrer()).nomes, []) } finally { console.warn = w }
    assert.ok(avisos.some(a => a.includes(`clínica ${clinica.id}: 2 mensagens`)), avisos.join('\n')); assert.doesNotMatch(avisos.join(), /Ana|Bia|34600/)
})
const outraClinica = (mais: any = {}) => { const c = { ...structuredClone(clinica), id: ++id, evolutionInstance: 'y' + id, ...mais }; outras.push(c); return c }
test('clínica na Espanha com o relógio de fábrica: manda na hora de lá; na dúvida, na de São Paulo, e nunca depois da consulta', async () => {
    Object.assign(clinica, { timezone: 'America/Sao_Paulo', pais: 'ES' }); regra('lembrete_dia', { horasDelay: 9 }); clinica.funcionalidades = '{"lembrete_2h":false}'
    marcar('Cedo', '2027-01-14', '10:00'); marcar('Tarde', '2027-01-14', '18:00'); marcar('Seguinte', '2027-01-15', '00:30')
    relogio('2027-01-14T07:30:00Z'); assert.deepEqual((await varrer()).nomes, ['Cedo'], '8h30 em Madri, 4h30 em São Paulo'); relogio('2027-01-14T08:00:00Z'); assert.deepEqual((await varrer()).nomes, ['Tarde'])
    const avisos: string[] = [], w = console.warn; console.warn = (...a) => { avisos.push(a.join(' ')) }
    try {
        Object.assign(clinica, { id: ++id, pais: 'BR', whatsappClinica: '+34600999888', configuracoes: { acompanhamentoDesde: '2020-01-01T00:00:00.000Z' } }); consultas = []
        marcar('Passou', '2027-01-14', '12:30'); marcar('Ainda', '2027-01-14', '18:00')
        relogio('2027-01-14T11:00:00Z'); assert.deepEqual((await varrer()).nomes, [], '8h em São Paulo'); relogio('2027-01-14T12:00:00Z'); assert.deepEqual((await varrer()).nomes, ['Ainda'], '13h em Madri: a das 12h30 já começou')
    } finally { console.warn = w }
    assert.equal(avisos.filter(a => a.includes(`[Fuso] clínica ${clinica.id}:`)).length, 1, 'uma vez só'); assert.doesNotMatch(avisos.join(), /34600|Passou|Ainda/)
})
test('falha de uma clínica: as outras saem, a resposta é 200 com a conta; 500 só quando todas falham', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); marcar('A', '2027-01-14', '18:00'); const b = outraClinica(); marcar('B', '2027-01-14', '18:00', { clinicaId: b.id }); quebradas = [clinica.id]
    const r = await calar(varrer); assert.deepEqual([r.status, r.ok, r.nomes, r.clinicas, r.falhas], [200, true, ['B'], 2, 1]); assert.match(r.ditos.join(), new RegExp(`clínica ${clinica.id}:.*primeira varredura`)); assert.doesNotMatch(r.ditos.join(), /34600/)
    quebradas.push(b.id); const t = await calar(varrer); assert.deepEqual([t.status, t.ok, t.falhas], [500, false, 2])
})
test('ritmo: teto por clínica, a mais próxima primeiro, e o que sobra sai na próxima sem se perder', async () => {
    ritmo.porVarredura = 3; regra('lembrete_dia', { horasDelay: 9 }); regra('pos_24h', { horasDelay: 2 }); marcar('Pos', '2027-01-13', '10:00', { status: 'realizado' })
    for (const h of [19, 15, 18, 16, 17]) marcar('H' + h, '2027-01-14', h + ':00')
    const r = await varrer(); assert.deepEqual([saiu.map(s => s.nome), r.ficaram], [['H15', 'H16', 'H17'], 3]); assert.equal(clinica.configuracoes.lembretesDia.length, 3, 'quem ficou não está marcada'); assert.deepEqual(pendencias, [])
    await varrer(); assert.deepEqual(saiu.map(s => s.nome), ['H18', 'H19', 'Pos']); assert.deepEqual((await varrer()).nomes, [])
})
test('ritmo: passou do tempo da clínica, para; e a hora é conferida de novo antes de cada envio', async () => {
    clinica.funcionalidades = '{"lembrete_2h":false}'; regra('lembrete_dia', { horasDelay: 9 }); marcar('A', '2027-01-14', '12:02'); marcar('B', '2027-01-14', '12:03'); marcar('C', '2027-01-14', '18:00'); marcar('D', '2027-01-14', '19:00')
    aoEnviar = () => relogio(new Date(Date.now() + 200e3).toISOString())
    await varrer(); assert.deepEqual(saiu.map(s => s.nome), ['A', 'C'], 'quando chegou a vez da B, a consulta já tinha começado; a D ficou para depois dos 5 minutos'); assert.ok(!clinica.configuracoes.lembretesDia.includes(consultas[1].id))
    aoEnviar = null; assert.deepEqual((await varrer()).nomes, ['D'])
})
test('ritmo: pausa entre mensagens do mesmo número, e uma clínica lenta não segura a outra', async () => {
    ritmo.pausa = () => 60; regra('lembrete_dia', { horasDelay: 9 }); const b = outraClinica(); for (const n of ['A1', 'A2', 'A3']) marcar(n, '2027-01-14', '18:00'); for (const n of ['B1', 'B2', 'B3']) marcar(n, '2027-01-14', '18:00', { clinicaId: b.id })
    // Cada envio tem a sua vez marcada (início + 60 ms por mensagem); a máquina ocupada só atrasa. Mede isso, e não a distância entre dois envios, que encolhe quando o primeiro atrasa.
    const quando: Record<string, number[]> = {}, ordem: string[] = []; let soltar = () => {}; const outraAcabou = new Promise<void>(ok => { soltar = ok })
    aoEnviar = async de => { (quando[de] ??= []).push(performance.now()); ordem.push(de); if (ordem.filter(x => x === b.evolutionInstance).length === 3) soltar(); if (de === 'x') await outraAcabou }
    const inicio = performance.now(); await varrer(); assert.equal(saiu.length, 6)
    for (const q of Object.values(quando)) { assert.equal(q.length, 3); q.forEach((t, i) => assert.ok(t - inicio >= 60 * i - 2, `a ${i + 1}ª saiu ${t - inicio} ms depois do início`)) }
    assert.equal(ordem.slice(0, 4).filter(x => x === b.evolutionInstance).length, 3, 'a outra terminou antes de a lenta mandar a segunda')
})
test('quem chama não precisa esperar: recebe a resposta na hora e a varredura vai até o fim', async () => {
    ritmo.resposta = 30; regra('lembrete_dia', { horasDelay: 9 }); marcar('A', '2027-01-14', '18:00'); marcar('B', '2027-01-14', '18:30'); aoEnviar = () => new Promise(ok => setTimeout(ok, 80))
    const r = await varrer(); assert.deepEqual([r.status, r.ok, r.continua, r.nomes], [202, true, true, []]); assert.equal((await varrer()).ocupado, true, 'outra chamada no meio não começa de novo')
    await new Promise(ok => setTimeout(ok, 300)); assert.deepEqual(saiu.map(s => s.nome), ['A', 'B']); ritmo.resposta = 20_000; assert.equal((await varrer()).ocupado, undefined)
})
test('queda no meio: o caso é guardado antes de enviar, some no sucesso e fica se o envio não terminou; sem guardar, não manda', async () => {
    regra('lembrete_dia', { horasDelay: 9 }); marcar('A', '2027-01-14', '18:00'); let vi: any; aoEnviar = () => { vi = structuredClone(pendencias) }
    await varrer(); assert.deepEqual([vi, pendencias], [[['enviando', 'A']], []])
    const b = marcar('B', '2027-01-14', '18:00'); aoEnviar = () => { throw new Error('o servidor caiu') }; await calar(varrer); assert.deepEqual(pendencias, [['enviando', 'B']]); assert.ok(clinica.configuracoes.lembretesDia.includes(b.id)); aoEnviar = null; assert.deepEqual((await varrer()).nomes, [], 'não repete')
    pendencias = []; marcar('C', '2027-01-14', '18:00'); noMeio = null; aoEnviar = null; const c = consultas.at(-1); noMeio = () => { c.status = 'cancelado' }; assert.deepEqual((await varrer()).nomes, []); assert.deepEqual(pendencias, [], 'não era para mandar: o caso some')
})
test('um horário com erro não corta os outros da mesma clínica', async () => {
    regra('anamnese_24h', { mensagem: '{nome_cliente} {link_anamnese}' }); regra('pos_24h', { horasDelay: 2 }); marcar('A', '2027-01-15', '09:00', { origem: 'whatsapp' }); marcar('B', '2027-01-15', '10:00', { origem: 'whatsapp' }); marcar('P', '2027-01-13', '10:00', { status: 'realizado' }); contato = 'erro'
    const r = await calar(varrer); assert.deepEqual([r.nomes, r.erros, r.status, r.falhas], [['B', 'P'], 1, 200, 0]); assert.match(r.ditos.join(), new RegExp(consultas[0].id)); assert.deepEqual((await varrer()).nomes, ['A'])
})
test('"amanhã" escrito pela clínica, 1 dia antes: quem marca no mesmo dia lê "hoje"', async () => {
    regra('lembrete_dia', { horasDelay: 9, diasDelay: 1, mensagem: '{nome_cliente} te espero amanhã às {horario}' }); marcar('Ana', '2027-01-15', '18:00'); marcar('Bia', '2027-01-14', '18:00')
    await varrer(); assert.deepEqual(saiu.map(s => s.texto), ['Bia te espero hoje às 18:00', 'Ana te espero amanhã às 18:00'])
    regras[0].mensagem = '{nome_cliente} tu cita es mañana a las 10 de la mañana'; marcar('Eva', '2027-01-14', '19:00'); await varrer(); assert.equal(saiu[0].texto, 'Eva tu cita es hoy a las 10 de la mañana')
})
