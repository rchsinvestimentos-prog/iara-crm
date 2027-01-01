// O Sentry é um serviço de fora, e a IARA tem ficha de saúde. Um transporte falso guarda aqui o que sairia pela rede: nada vai ao Sentry.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as Sentry from '@sentry/nextjs'
import { enderecoLimpo, SEM_DADO_DE_PACIENTE } from '../../lib/sentry-limpo'

const SEGREDOS = ['Lola', 'Fuentes', '612345678', '612 345 678', 'lidoca', 'lola@', 'tok_9f8e7d', 'cmb1abcdefghijklmnop', 'sessao-secreta', '85.10.20.30', 'Mozilla/5.0 Lola']
const saiu: string[] = []
Sentry.init({
    dsn: 'https://chave@sentry.invalid/1', tracesSampleRate: 1, ...SEM_DADO_DE_PACIENTE,
    transport: () => ({ send: async (envelope: unknown) => { saiu.push(JSON.stringify(envelope)); return { statusCode: 200 } }, flush: async () => true }),
})

const sujar = () => {
    Sentry.setUser({ id: '7', email: 'lola@exemplo.test', username: 'Lola Fuentes', ip_address: '85.10.20.30' })
    Sentry.setTag('paciente', 'Lola Fuentes'); Sentry.setExtra('ficha', { alergia: 'lidocaína' }); Sentry.setContext('ficha', { telefone: '612345678' })
    Sentry.addBreadcrumb({ category: 'console', message: 'abrindo Lola Fuentes, alergia a lidocaína' })
    Sentry.addBreadcrumb({ category: 'ui.click', message: 'button[aria-label="Ligar para Lola Fuentes"]' })
    Sentry.addBreadcrumb({ category: 'fetch', data: { method: 'GET', status_code: 500, url: 'https://app.iara.test/api/contatos?telefone=612345678&token=tok_9f8e7d' } })
    Sentry.addBreadcrumb({ category: 'navigation', data: { from: '/clientes?busca=Lola', to: '/anamnese/cmb1abcdefghijklmnop?token=tok_9f8e7d' } })
    Sentry.getCurrentScope().addEventProcessor(e => ({ ...e, request: {
        method: 'POST', url: 'https://app.iara.test/a/clinica/agendamento/cmb1abcdefghijklmnop?nome=Lola', query_string: 'nome=Lola', cookies: { sessao: 'sessao-secreta' },
        headers: { cookie: 'sessao-secreta', 'user-agent': 'Mozilla/5.0 Lola', authorization: 'tok_9f8e7d' }, data: { nome: 'Lola', alergia: 'lidocaína' },
    } }))
}
const conferir = (texto: string) => { for (const s of SEGREDOS) assert.ok(!texto.includes(s), `saiu "${s}" em ${texto.slice(0, 1500)}`) }

test('erro: telefone, nome, alergia e token não saem; o arquivo e a linha continuam chegando', async () => {
    saiu.length = 0
    await Sentry.withIsolationScope(async () => {
        sujar()
        Sentry.captureException(new Error('Contato Lola Fuentes (612 345 678) com alergia a lidocaína não gravou', { cause: new Error('Invalid `prisma.contato.create()` invocation: { nome: "Lola" } P2002') }))
        try { (undefined as any).telefone } catch (e) { Sentry.captureException(e) }
        try { JSON.parse('Lola tem alergia a lidocaína') } catch (e) { Sentry.captureException(e) }
        Sentry.captureMessage('Lola Fuentes ligou')
        await Sentry.flush(2000)
    })
    const eventos = saiu.filter(x => x.includes('"event_id"') && x.includes('"exception"'))
    assert.equal(eventos.length, 3, `só saíram ${eventos.length} erros`)
    conferir(saiu.join('\n'))
    for (const e of eventos) { assert.match(e, /sentry-sem-paciente/, 'o arquivo sumiu'); assert.match(e, /"lineno":\d+/, 'a linha sumiu') }
    assert.match(eventos[0], /P2002/, 'o código do banco ajuda a achar e não é de ninguém')
    assert.match(eventos[1], /Cannot read properties of undefined/, 'erro do JavaScript continua legível')
    assert.match(eventos[2], /"SyntaxError"/)
    assert.match(eventos[0], /"url":"https:\/\/app\.iara\.test\/a\/\[id\]\/agendamento\/\[id\]"/, 'a tela continua dita, sem o código')
    assert.match(eventos[0], /"category":"fetch"/, 'o pedido que falhou antes continua no caminho, com o endereço limpo')
})

test('tempo de tela (transação) e pedaços dela: sem parâmetro, sem nome no botão', async () => {
    saiu.length = 0
    await Sentry.withIsolationScope(async () => {
        sujar()
        Sentry.startSpan({ name: 'GET /clientes?busca=Lola&token=tok_9f8e7d', op: 'pageload', attributes: { 'url.full': 'https://app.iara.test/?nome=Lola', 'http.request.method': 'GET' } }, () => {
            Sentry.startSpan({ name: 'button[aria-label="Ligar para Lola Fuentes"]', op: 'ui.interaction.click', attributes: { 'http.query': 'telefone=612345678' } }, () => { })
            Sentry.startSpan({ name: 'GET https://app.iara.test/api/fichas?telefone=612345678', op: 'http.client' }, () => { })
        })
        await Sentry.flush(3000)
    })
    const t = saiu.filter(x => x.includes('"type":"transaction"'))
    assert.ok(t.length, 'a transação não saiu')
    conferir(saiu.join('\n'))
    assert.match(t.join(''), /GET \/clientes"/)
    assert.match(t.join(''), /GET https:\/\/app\.iara\.test\/api\/fichas"/)
})

test('o endereço do link e da ficha não sai; o do arquivo do site sai inteiro', () => {
    assert.equal(enderecoLimpo('/anamnese/cmb1abc?token=1'), '/anamnese/[id]')
    assert.equal(enderecoLimpo('https://x.test/a/clinica-da-lola/agendamento/9'), 'https://x.test/a/[id]/agendamento/[id]')
    assert.equal(enderecoLimpo('https://x.test/_next/static/chunks/0a1234.js?dpl=1'), 'https://x.test/_next/static/chunks/0a1234.js')
    assert.equal(enderecoLimpo('https://x.test/api/agenda/612345678'), 'https://x.test/api/agenda/[id]')
})

test('os três arquivos usam a limpeza, e a gravação de tela está desligada', () => {
    for (const a of ['instrumentation-client.ts', 'sentry.server.config.ts', 'sentry.edge.config.ts']) {
        const s = readFileSync(a, 'utf8')
        assert.match(s, /\.\.\.SEM_DADO_DE_PACIENTE,\n\}\);/, `${a}: a limpeza vem por último, para ninguém ligar de volta antes dela`)
        assert.doesNotMatch(s, /replayIntegration|sendDefaultPii: true|enableLogs: true/, a)
    }
    const c = readFileSync('instrumentation-client.ts', 'utf8')
    assert.match(c, /replaysSessionSampleRate: 0,/); assert.match(c, /replaysOnErrorSampleRate: 0,/)
    assert.equal(SEM_DADO_DE_PACIENTE.sendDefaultPii, false); assert.equal(SEM_DADO_DE_PACIENTE.enableLogs, false)
})
