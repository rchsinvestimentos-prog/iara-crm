// Quem é marcada na agenda ganha ficha em Clientes. Aqui: ligar a ficha não faz NENHUMA mensagem nova sair. Duas clínicas iguais, uma com
// as fichas ligadas e outra sem, passam por todos os disparos durante 40 dias e têm de receber exatamente o mesmo. Só no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
const saiu: Record<string, string[]> = { ligada: [], solta: [] }
let hora = ''
const zap = http.createServer((q, r) => { let t = ''; q.on('data', d => { t += d }); q.on('end', () => {
    r.setHeader('content-type', 'application/json')
    const quem = q.url!.split('/').pop()!; if (q.method === 'POST' && saiu[quem]) { saiu[quem].push(`${hora} ${JSON.parse(t).text}`); return r.end(`{"key":{"id":"${Math.random()}"}}`) }
    r.end('{"instance":{"state":"open"},"key":{"id":"x"}}')
}) })
const FUSO = 'Europe/Madrid', DISPAROS = ['aniversario', 'follow-up', 'followup-abandono', 'horario-ponto', 'lembrete', 'lembrete-2h', 'lembrete-renovacao', 'nps', 'renovacao', 'resgate-mensagens', 'retornos']
let prisma: any, criadas: number[] = []
test.after(async () => { zap.close(); await prisma.clinica.updateMany({ where: { id: { in: criadas } }, data: { evolutionInstance: null, status: 'inativo' } }); await prisma.$disconnect() })

test('com a ficha ligada sai exatamente o que já saía sem ela, e nenhuma ficha de saúde', async () => {
    await new Promise<void>(ok => zap.listen(0, '127.0.0.1', ok))
    process.env.CRON_SECRET = 'segredo'; process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(zap.address() as AddressInfo).port}`; process.env.EVOLUTION_API_KEY = 'x'
    ;({ prisma } = await import('../../lib/prisma')); (await import('../../lib/ritmo')).ritmo.pausa = () => 0
    const { contatoDoHorario } = await import('../../lib/contatos'), { textoInicial, TEMPOS } = await import('../../lib/acompanhamento')
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-14T07:00:00Z') }); console.warn = () => {}
    await prisma.clinica.updateMany({ data: { evolutionInstance: null } })
    for (const quem of ['ligada', 'solta']) {
        const c = await prisma.clinica.create({ data: { nome: 'Prova', nomeClinica: 'Prova', email: `marcada${Math.random()}@exemplo.test`, senha: 'x', timezone: FUSO, status: 'ativo', nivel: 2, evolutionInstance: quem, horarioSemana: '09:00 às 18:00', createdAt: new Date('2026-01-01'),
            funcionalidades: JSON.stringify({ lembrete_24h: true, lembrete_2h: true, followup_abandono: true, horario_ponto: true }),
            configuracoes: { acompanhamentoDesde: '2020-01-01T00:00:00.000Z', configuracoes: { sumidosEnvioAutomatico: true, sumidosDias: 30, mensagemSumidos: 'Sentimos sua falta, {nome}' } } } as any })
        criadas.push(c.id)
        await prisma.followUpConfig.deleteMany({ where: { clinicaId: c.id } }); await prisma.contato.deleteMany({ where: { clinicaId: c.id } }); await prisma.$executeRaw`DELETE FROM historico_conversas WHERE user_id = ${c.id}`
        await prisma.modeloAnamnese.create({ data: { clinicaId: c.id, titulo: 'Ficha', perguntas: [], procedimentoIds: [], ativo: true } as any })
        for (const tipo of Object.keys(TEMPOS)) await prisma.followUpConfig.create({ data: { clinicaId: c.id, tipo, ativo: true, mensagem: textoInicial(tipo, 'pt') } })
        const prof = await prisma.profissional.create({ data: { clinicaId: c.id, nome: 'Ana', isDono: true } as any })
        const marcar = (nome: string, dia: string, status: string, n: number, mais = {}) => prisma.agendamento.create({ data: { clinicaId: c.id, profissionalId: prof.id, nomePaciente: nome, telefone: `3460010000${n}`, procedimento: 'Laser', duracao: 60, origem: 'painel', data: new Date(`${dia}T00:00:00Z`), horario: '15:00', status, ...mais } })
        const todas = [await marcar('Pilar', '2027-01-15', 'confirmado', 1), await marcar('Carmen', '2027-01-16', 'pendente', 2), await marcar('Lola', '2027-01-13', 'realizado', 3), await marcar('Eva', '2026-12-16', 'realizado', 4), await marcar('Inma', '2027-01-20', 'cancelado', 5), await marcar('Sol', '2027-01-18', 'noshow', 6)]
        if (quem === 'ligada') for (const ag of todas) assert.equal((await contatoDoHorario(prisma, ag)).ficha, 'nova')
        assert.equal(await prisma.contato.count({ where: { clinicaId: c.id } }), quem === 'ligada' ? 6 : 0)
    }
    const momentos = [...Array.from({ length: 3 * 15 }, (_, i) => Date.UTC(2027, 0, 14 + Math.floor(i / 15), 7 + i % 15)), ...Array.from({ length: 37 }, (_, i) => Date.UTC(2027, 0, 17 + i, 10))], erros: string[] = []
    const e = console.error; console.error = (...a) => { erros.push(a.map(String).join(' ')) }
    try {
        for (const m of momentos) { test.mock.timers.setTime(m); hora = new Date(m).toISOString().slice(0, 13); for (const d of DISPAROS) { const r = await (await import(`../../app/api/cron/${d}/route`)).GET({ nextUrl: new URL('http://x/?secret=segredo') }); assert.ok(r.status < 300, `${d} ${r.status} ${JSON.stringify(await r.json())}`) } }
    } finally { console.error = e }
    assert.ok(saiu.solta.length >= 5, `a prova precisa de mensagens: ${saiu.solta.length}`); assert.deepEqual([...saiu.ligada].sort(), [...saiu.solta].sort()); assert.doesNotMatch(saiu.ligada.join('\n'), /\/anamnese\//)
    console.log(`# ${saiu.ligada.length} mensagens em cada clínica, ${momentos.length} varreduras de ${DISPAROS.length} disparos; erros anotados: ${erros.length} ${[...new Set(erros.map(x => x.slice(0, 120)))].slice(0, 5).join(' | ')}`)
})
