// Provas do idioma por paciente que não precisam de banco.
import test from 'node:test'
import assert from 'node:assert/strict'
import { limparTraducoes, marcaDoTexto, opcaoNaLingua, PERGUNTA_PRONTA, perguntaNaLingua, linguaEscolhida, linkNaLingua, naLingua } from '../../lib/lingua'
import { idiomaDaMensagem } from '../../lib/engine/idioma'
import { buildSystemPromptPartes } from '../../lib/engine/ai-engine'
import { CONVITE, conviteAutomatico, conviteDaAnamnese, preencherConvite } from '../../lib/anamnese-convite'
import { oQueSePerdeu } from '../../lib/traduzir'
import { semProtegidas } from '../../lib/chaves-protegidas'
import { criarContato, editarContato } from '../../lib/contatos'

const CLINICA = {
    id: 7, nome: 'Clínica Teste', nomeClinica: 'Clínica Teste', idioma: 'pt-BR', timezone: 'Europe/Madrid', nomeAssistente: 'IARA',
    mensagemBoasVindas: 'Oi, seja bem-vinda!', fraseDespedida: 'Um beijo, até logo!', politicaCancelamento: 'Avise com 24 horas.',
    configuracoes: { traducoes: {
        clinica: { es: { mensagemBoasVindas: '¡Hola, bienvenida!', fraseDespedida: '¡Un beso, hasta pronto!' }, en: { politicaCancelamento: 'Please give 24 hours notice.' } },
        'procedimento:12': { en: { nome: 'Eyebrow micropigmentation' } },
    } },
} as any
const PROCS = [{ id: 12, nome: 'Micropigmentação de sobrancelhas', valor: 300, desconto: 0, parcelas: null, duracao: 60, descricao: null }] as any
const prompt = (mensagem: string, linguaDaFicha: any = null) =>
    buildSystemPromptPartes({ clinica: CLINICA, mensagem, pushName: 'Ana', procedimentos: PROCS, feedbacks: [], memoria: null, historico: [], linguaDaFicha } as any)

test('a escolha da ficha vale quando a mensagem não mostra a língua, e perde para a mensagem', () => {
    assert.equal(idiomaDaMensagem('pt-BR', 'ok', 'en'), 'en-US')
    assert.equal(idiomaDaMensagem('pt-BR', 'ok', null), 'pt-BR')
    assert.equal(idiomaDaMensagem('pt-BR', 'Hola, ¿cuánto cuesta?', 'en'), 'es')
    assert.equal(idiomaDaMensagem('es', 'ok', 'pt'), 'pt-BR')
})
test('prompt: mensagem neutra vai na língua da ficha; mensagem em outra língua manda', () => {
    assert.match(prompt('ok', 'en').volatil, /Responda em INGLÊS/)
    const v = prompt('Hola, quiero una cita', 'en').volatil
    assert.match(v, /Responda em ESPANHOL/); assert.doesNotMatch(v, /Responda em INGLÊS/)
    // Ela escreve na língua da clínica, mas a ficha diz outra: vale a que ela escreveu.
    assert.match(prompt('Oi, quanto custa?', 'en').volatil, /Responda em PORTUGUÊS/)
    assert.doesNotMatch(prompt('ok').volatil, /Responda em (INGLÊS|ESPANHOL)/)
})
test('prompt: saudação, despedida, política e nome levam as versões, com ordem de não colar em outra língua', () => {
    const { estavel, volatil } = prompt('ok'), tudo = estavel + volatil
    for (const t of ['em espanhol: "¡Hola, bienvenida!"', 'em espanhol: "¡Un beso, hasta pronto!"', 'em inglês: "Please give 24 hours notice."', 'em inglês: "Eyebrow micropigmentation"', 'NUNCA cole a frase em outra língua'])
        assert.ok(tudo.includes(t), t)
})
test('texto sem tradução continua o original', () => {
    assert.equal(naLingua(CLINICA, 'en', 'clinica', 'fraseDespedida', CLINICA.fraseDespedida), 'Um beijo, até logo!')
    assert.equal(naLingua(CLINICA, 'es', 'clinica', 'fraseDespedida', CLINICA.fraseDespedida), '¡Un beso, hasta pronto!')
    assert.equal(naLingua({ idioma: 'pt-BR', configuracoes: null }, 'es', 'clinica', 'x', 'Oi'), 'Oi')
    assert.equal(naLingua(CLINICA, 'es', 'clinica', 'fraseDespedida', null), null)
})
test('traduções: só línguas, campos e textos conhecidos', () => {
    assert.deepEqual(limparTraducoes({ es: { nome: ' Láser ', outro: 'x', descricao: '' }, fr: { nome: 'x' }, en: { nome: 3 } }, ['nome', 'descricao']), { es: { nome: 'Láser' } })
    for (const x of [null, 'x', [], 3]) assert.deepEqual(limparTraducoes(x, ['nome']), {})
})
test('salvar a voz ou outra tela não apaga as traduções', () => {
    const novo = { ...CLINICA.configuracoes, ...semProtegidas({ voz: 1, traducoes: {} }) } as any
    assert.equal(novo.traducoes.clinica.es.fraseDespedida, '¡Un beso, hasta pronto!'); assert.equal(novo.voz, 1)
})
test('link leva a língua uma vez só, e Automático não leva', () => {
    assert.equal(linkNaLingua('https://x.test/a/ana', 'es'), 'https://x.test/a/ana?l=es')
    assert.equal(linkNaLingua('https://x.test/f/1?c=2', 'en'), 'https://x.test/f/1?c=2&l=en')
    assert.equal(linkNaLingua('https://x.test/a/ana', null), 'https://x.test/a/ana')
    assert.equal(linguaEscolhida('fr'), null); assert.equal(linguaEscolhida(['es']), null)
})
test('convite da anamnese nunca sai em outra língua', () => {
    const meu = 'Olá {nome_cliente}, preencha a ficha para o seu horário: {link_anamnese}'
    assert.equal(conviteDaAnamnese(meu, null, 'pt-BR', 'pt'), meu)
    assert.equal(conviteDaAnamnese(meu, null, 'pt-BR', 'es'), CONVITE.es)
    assert.equal(conviteDaAnamnese(meu, 'Hi {nome_cliente} {link_anamnese}', 'pt-BR', 'en'), 'Hi {nome_cliente} {link_anamnese}')
    assert.equal(conviteDaAnamnese(null, null, 'es', 'es'), CONVITE.es)
    // Clínica da Espanha com o texto padrão ainda em português: a paciente espanhola recebe em espanhol.
    assert.equal(conviteDaAnamnese(meu, null, 'es', 'es'), CONVITE.es)
    assert.equal(preencherConvite(CONVITE.es, '', 'L'), '¡Hola! Falta poco para tu cita. Por favor, rellena tu ficha de salud en este enlace seguro: L')
    assert.equal(preencherConvite('Oi {nome_cliente}', 'Ana $&', 'L'), 'Oi Ana $&\nL')
})
test('convite enviado pelo relógio: no Automático vai o texto da clínica; idioma da ficha troca', () => {
    const meu = 'Olá {nome_cliente}, preencha a ficha para o seu horário: {link_anamnese}'
    const hola = '¡Hola {nome_cliente}! Rellena tu ficha: {link_anamnese}'
    // Automático: nunca some, nem com a conversa em outra língua nem com tradução pronta.
    assert.equal(conviteAutomatico(meu, null, 'pt-BR', null, 'es'), meu)
    assert.equal(conviteAutomatico(meu, hola, 'es', null, 'es'), meu)
    assert.equal(conviteAutomatico(' ', null, 'pt-BR', null, 'en'), CONVITE.en)
    // Idioma escolhido na ficha: tradução da clínica, senão o padrão nessa língua.
    assert.equal(conviteAutomatico(meu, hola, 'pt-BR', 'es', 'es'), hola)
    assert.equal(conviteAutomatico(meu, null, 'pt-BR', 'es', 'es'), CONVITE.es)
    assert.equal(conviteAutomatico(meu, null, 'pt-BR', 'pt', 'pt'), meu)
    assert.equal(conviteAutomatico(meu, 'outra versão', 'pt-BR', 'pt', 'pt'), meu)
})
test('tradução que perdeu o link ou o campo é percebida', () => {
    assert.deepEqual(oQueSePerdeu('Oi {nome}, veja https://x.test/a', 'Hola, mira https://x.test/a'), ['{nome}'])
    assert.deepEqual(oQueSePerdeu('Oi {nome}', 'Hola {nome}'), [])
})
test('ficha guarda o idioma, volta para Automático e recusa outro valor', async () => {
    const linhas: any[] = []
    const db = { contato: {
        findMany: async () => linhas, findFirst: async ({ where }: any) => linhas.find(l => l.id === where.id && l.clinicaId === where.clinicaId) || null,
        create: async ({ data }: any) => { const l = { id: 1, tags: [], ...data }; linhas.push(l); return l },
        update: async ({ data }: any) => Object.assign(linhas[0], data), updateMany: async ({ data }: any) => { Object.assign(linhas[0], data); return { count: 1 } },
    } } as any
    await criarContato(db, 7, { nome: 'Ana', telefone: '34600000001', idioma: 'es' })
    assert.equal(linhas[0].idioma, 'es')
    await editarContato(db, 7, 1, { nome: 'Ana B' }); assert.equal(linhas[0].idioma, 'es', 'editar o nome não mexe')
    await editarContato(db, 7, 1, { idioma: null }); assert.equal(linhas[0].idioma, null)
    await editarContato(db, 7, 1, { idioma: 'fr' }); assert.equal(linhas[0].idioma ?? null, null)
})

test('tradução feita sobre um texto que mudou deixa de valer; conferida, volta', () => {
    const com = (de: string) => ({ idioma: 'pt-BR', configuracoes: { traducoes: { 'procedimento:1': { es: { cuidadosAntes: 'Ven sin maquillaje.', 'cuidadosAntes:de': marcaDoTexto(de) } } } } })
    const agora = 'Venha sem maquiagem e sem creme.'
    assert.equal(naLingua(com(agora), 'es', 'procedimento:1', 'cuidadosAntes', agora), 'Ven sin maquillaje.')
    assert.equal(naLingua(com('Venha sem maquiagem.'), 'es', 'procedimento:1', 'cuidadosAntes', agora), agora)
    assert.deepEqual(limparTraducoes({ es: { nome: 'x', 'nome:de': 'abc', 'outro:de': 'y' } }, ['nome']), { es: { nome: 'x', 'nome:de': 'abc' } })
})
test('anamnese: pergunta e opções trocadas depois da tradução aparecem no original', () => {
    const q = { label: 'Tipo de pele?', opcoes: ['Seca', 'Oleosa'] }
    const es = { label: '¿Tipo de piel?', de: marcaDoTexto(q.label), opcoes: ['Seca ES', 'Grasa'], opcoesDe: q.opcoes.map(marcaDoTexto) }
    const ok = { ...q, traducoes: { es } }
    assert.equal(perguntaNaLingua(ok, 'es'), '¿Tipo de piel?'); assert.equal(opcaoNaLingua(ok, 'es', 'Oleosa'), 'Grasa')
    const mudou = { ...ok, label: 'Tem alergia?', opcoes: ['Mista', 'Seca', 'Oleosa'] }
    assert.equal(perguntaNaLingua(mudou, 'es'), 'Tem alergia?'); assert.equal(opcaoNaLingua(mudou, 'es', 'Seca'), 'Seca')
    assert.equal(opcaoNaLingua({ ...ok, opcoes: ['Oleosa', 'Seca'] }, 'es', 'Seca'), 'Seca')
    assert.equal(opcaoNaLingua({ ...ok, traducoes: { es: { opcoes: ['Una'] } } }, 'es', 'Oleosa'), 'Oleosa')
})
test('pergunta pronta segue o idioma escolhido; a que a clínica escreveu, não', () => {
    for (const label of Object.values(PERGUNTA_PRONTA)) for (const l of ['pt', 'es', 'en'] as const) assert.equal(perguntaNaLingua({ label }, l), PERGUNTA_PRONTA[l])
    assert.equal(perguntaNaLingua({ label: PERGUNTA_PRONTA.pt }, null), PERGUNTA_PRONTA.pt)
    assert.equal(perguntaNaLingua({ label: 'Você fuma?' }, 'es'), 'Você fuma?')
    assert.equal(perguntaNaLingua({ label: PERGUNTA_PRONTA.pt, traducoes: { es: { label: '¿Alergias?' } } } as any, 'es'), '¿Alergias?', 'a tradução da clínica vale mais')
})
