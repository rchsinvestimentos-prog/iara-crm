// O que a Inés e o revisor acharam e que não cabe nas outras provas. Sem banco: o Prisma é de mentira.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
process.env.NEXTAUTH_SECRET ||= 'segredo-de-teste'; process.env.FISH_AUDIO_API_KEY = 'x'
const fingir = (caminho: string, exports: any) => { const id = require.resolve(caminho); require.cache[id] = { id, filename: id, loaded: true, children: [], paths: [], exports } as any }
let configuracoes: any = {}, gravado: any, visitas: any[] = [], pediu: any, respondidas: any[] = []
fingir('next-auth', { getServerSession: async () => ({}) })
fingir('../../lib/auth', { authOptions: {}, getClinicaId: async () => 7 })
fingir('../../lib/prisma', { prisma: {
    clinica: { findUnique: async () => ({ nome: 'Dra', nomeClinica: 'Prova', idioma: 'es', timezone: 'Europe/Madrid', configuracoes: structuredClone(configuracoes) }), update: async ({ data }: any) => { gravado = data; return {} } },
    agendamento: { findMany: async ({ where }: any) => { pediu = where; return visitas.filter(v => !where.origem.notIn?.includes(v.origem) && v.origem !== where.origem.not) } },
    fichaPreenchida: { findFirst: async ({ where }: any) => respondidas.find(r => r.dataAssinatura >= where.dataAssinatura.gte) ?? null, findUnique: async () => null },
    modeloAnamnese: { findUnique: async () => ({ id: 'm1', titulo: 'Ficha', perguntas: [], clinicaId: 7, ativo: true }) },
    contato: { findFirst: async () => { throw new Error('a prévia não olha paciente nenhuma') } },
    $queryRaw: async () => [], $transaction: async (l: any[]) => Promise.all(l),
} })
fingir('../../lib/juntar-configuracoes', { juntarConfiguracoes: async (_: number, novas: any) => Object.assign(configuracoes, novas) && 1 })

test('pendências do acompanhamento aparecem em qualquer plano', () => {
    const tela = readFileSync('app/(dashboard)/follow-up/page.tsx', 'utf8')
    assert.match(tela, /<div style=\{loading \|\| !pendencias \? \{ display: 'none' \} : undefined\}><PendenciasDaAgenda doAcompanhamento /)
})
test('clonar a voz: o que mudou enquanto o serviço de voz trabalhava não volta atrás', async () => {
    const { PACOTES } = require('../../lib/planos'); configuracoes = { [PACOTES.clonagem.chave]: true, lembretes: ['a'], cor: 'azul' }
    const f = globalThis.fetch; globalThis.fetch = (async () => { Object.assign(configuracoes, { lembretes: ['a', 'b'], diasFechados: [1], cor: 'verde' }); return new Response('{"_id":"voz1"}') }) as any
    try {
        const form = new FormData(); form.append('audio', new File([new Uint8Array(70 * 1024)], 'v.webm'))
        const r = await require('../../app/api/midia/clonar-voz/route').POST({ formData: async () => form }); assert.equal(r.status, 200)
    } finally { globalThis.fetch = f }
    assert.deepEqual([gravado, configuracoes.lembretes, configuracoes.diasFechados, configuracoes.cor, configuracoes.voice_id_clonada], [{ vozClonada: 'voz1' }, ['a', 'b'], [1], 'verde', 'voz1'])
})
test('a visita marcada à mão, agora ligada à ficha dela, não faz a ficha de saúde sair de novo', async () => {
    const { jaTemAFicha } = require('../../lib/ficha-do-horario') as typeof import('../../lib/ficha-do-horario'), agora = new Date('2027-01-14T11:00:00Z')
    respondidas = [{ dataAssinatura: new Date('2026-12-20T10:00:00Z') }]; const v = (origem: string) => ({ data: new Date('2027-01-05T00:00:00Z'), horario: '10:00', origem })
    const tem = () => jaTemAFicha({ id: 'h', clinicaId: 7, contatoId: 5 }, { id: 'm1', titulo: 'Ficha' }, 'Europe/Madrid', agora)
    visitas = []; assert.equal(await tem(), true); visitas = [v('painel')]; assert.equal(await tem(), true, 'igual a antes de ligar o contato'); visitas = [v('whatsapp')]; assert.equal(await tem(), false, 'a da IARA continua contando')
    assert.equal(pediu.contatoId, 5)
})
test('"Ver como a cliente vê": abre a ficha em branco, não serve para responder, e não abre outra ficha', async () => {
    const { criarLinkDePrevia, previaValida, lerCodigoDoLink } = require('../../lib/anamnese-prova') as typeof import('../../lib/anamnese-prova'), { GET, POST } = require('../../app/api/anamnese/publico/[id]/route')
    const codigo = new URL(criarLinkDePrevia('m1'), 'http://x').searchParams.get('previa')!
    assert.equal(previaValida('m1', codigo), true); assert.equal(previaValida('m2', codigo), false); assert.equal(previaValida('m1', codigo.replace(/.$/, c => c === '0' ? '1' : '0')), false); assert.equal(lerCodigoDoLink('m1', codigo).ok, false)
    const abrir = (q: string) => GET({ nextUrl: new URL('http://x/?' + q) }, { params: Promise.resolve({ id: 'm1' }) })
    const r = await abrir('previa=' + codigo), d = await r.json(); assert.deepEqual([r.status, d.previa, d.modelo.titulo, d.lingua], [200, true, 'Ficha', 'es'])
    assert.equal((await abrir('previa=errado')).status, 410); assert.equal((await abrir('')).status, 410)
    assert.equal((await POST({ json: async () => ({ codigo, respostas: {}, assinaturaPng: 'x' }) }, { params: Promise.resolve({ id: 'm1' }) })).status, 410)
})

test('dia fechado pelo celular: a tela aberta antes não manda os dias que não mudou', () => {
    const { diasParaGravar } = require('../../lib/agenda/calculo') as typeof import('../../lib/agenda/calculo')
    assert.deepEqual(diasParaGravar([], []), {}); assert.deepEqual(diasParaGravar([1], [1]), {}); assert.deepEqual(diasParaGravar(null, null), {}, 'não carregou')
    assert.deepEqual(diasParaGravar([1], []), { diasFechados: [1] }); assert.deepEqual(diasParaGravar([], [1]), { diasFechados: [] }, 'reabrir de propósito vai')
    for (const [tela, vezes] of [['app/(dashboard)/agenda/page.tsx', 1], ['app/(dashboard)/setup/page.tsx', 1], ['components/tools/ConfiguracoesTool.tsx', 2]] as const) assert.equal(readFileSync(tela, 'utf8').split('...diasParaGravar(').length - 1, vezes, tela)
})
test('dia fechado: a tela diz que a IARA também não responde só quando é isso que acontece', () => {
    const { calaNoDiaFechado, iaraEstaNoTurno } = require('../../lib/engine/horarios') as typeof import('../../lib/engine/horarios')
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-11T11:00:00Z') }) // segunda, meio-dia em Madri
    const casa = { timezone: 'Europe/Madrid', horarioSemana: '09:00 às 18:00', configuracoes: { diasFechados: [1] } }
    try {
        for (const [dela, cala] of [[{ sempreLigada: false }, true], [{ sempreLigada: null }, true], [{ sempreLigada: true }, false], [{ sempreLigada: false, horariosIara: '{"1":[["09:00","20:00"]]}' }, false], [{ sempreLigada: false, horarioIaraInicio: '08:00', horarioIaraFim: '22:00' }, false]] as const) {
            assert.equal(calaNoDiaFechado(dela), cala, JSON.stringify(dela)); assert.equal(!iaraEstaNoTurno({ ...casa, ...dela } as any).dentro && !dela.sempreLigada, cala, 'e é o que ela faz')
        }
        assert.equal(calaNoDiaFechado({}), false, 'acesso básico não tem IARA')
    } finally { test.mock.timers.reset() }
})
test('Configurar IARA: sem ler o que está gravado, avisa e nenhum dos dois botões de salvar manda nada', () => {
    const tela = readFileSync('components/tools/ConfiguracoesTool.tsx', 'utf8')
    assert.match(tela, /const salvarBloco = async \(bloco: string\) => \{\s+if \(!carregou\)[^\n]+return \}/); assert.match(tela, /const salvarClinica = async \(\) => \{\s+if \(!carregou\)[^\n]+return \}/); assert.match(tela, /\{!carregou && <p role="alert"/)
    assert.equal(tela.match(/setCarregou\(true\)/g)!.length, 1, 'só depois de ler a clínica'); assert.match(tela, /\} else console\.error\(/)
})
