// O caminho da Inés e da Sofía (13ª leva), sem banco: alergia no alto da ficha, segundo toque, nome de quem atende, conta do
// sinal, etiquetas no lugar de {codigos} e a lista do que sai sozinho.
import test from 'node:test'
import assert from 'node:assert/strict'
import { alergiasDa, alergiasDoTexto } from '../../lib/alergia'
import { ehSegundoToque } from '../../components/ToqueFirme'
import { nomeDeQuemAtende } from '../../lib/aplicativo-painel'
import { contaDoSinal } from '../../lib/aplicativo'
import { ETIQUETAS, etiqueta, paraGravar, paraTela } from '../../lib/etiquetas'
import { outrasAutomaticas } from '../../lib/automaticas'
import { tempoPorExtenso } from '../../lib/acompanhamento'
import { naLingua } from '../../lib/lingua'
import { DICIONARIOS } from '../../lib/i18n/dicionario'

const ES = (x: string) => DICIONARIOS.es[x] ?? x, EN = (x: string) => DICIONARIOS.en[x] ?? x, limpo = (s: string | undefined) => s?.replace(/\s/g, ' ')

test('alergia: aparece o que está escrito, some o "não tenho"', () => {
    // A negação de uma coisa não esconde a outra.
    for (const sim of ['Não tem alergia a látex, só a dipirona', 'Sem alergia a medicamentos, mas tem a iodo', 'Nega alergia a penicilina e sim a AAS', 'Não é alérgica a dipirona, é a ácido hialurônico', 'No tiene alergia al látex pero sí a la lidocaína', 'Allergic to penicillin', 'Alergia a látex; dipirona', 'Alergia a látex: não; a dipirona: sim']) assert.deepEqual(alergiasDoTexto(sim), [sim])
    assert.deepEqual(alergiasDoTexto('Não tem alergia. Só a dipirona.'), ['Não tem alergia. Só a dipirona.'])
    assert.deepEqual(alergiasDoTexto('Alergias:\n- látex\n- dipirona\nMora longe'), ['Alergias: látex, dipirona']); assert.deepEqual(alergiasDoTexto('Alergias:\n- nenhuma\nMora longe'), [])
    const resp = (p: string, r: unknown) => alergiasDa({}, [{ respostas: { [p]: r } }])
    assert.deepEqual(resp('Do you have any allergies?', 'Penicillin'), ['Do you have any allergies? Penicillin'])
    for (const nao of ['No known allergies', 'Não', 'Nenhuma', 'Não tenho alergias', false]) assert.deepEqual(resp('Do you have any allergies?', nao), [], String(nao))
    assert.equal(resp('Tem alergia?', 'Não tem alergia. Só dipirona').length, 1)
    assert.deepEqual(alergiasDoTexto('Prefere manhã. Alérgica a lidocaína. Mora longe'), ['Alérgica a lidocaína.'])
    for (const nao of ['Não tem alergia', 'Sin alergias conocidas', 'No allergies', 'Alergias: não', 'Nega alergias', 'Prefere manhã, não tem alergia', 'Não tem alergia a nada.', 'Alergias conhecidas: nenhuma']) assert.deepEqual(alergiasDoTexto(nao), [], nao)
    assert.deepEqual(alergiasDa({ notas: 'não tem alergia' }, [{ respostas: { 'Tem alergia?': 'Sí, al látex' } }]), ['Tem alergia? Sí, al látex'])
    assert.deepEqual(alergiasDa({}, [{ respostas: { 'Tem alergia?': 'No' } }, { respostas: null }]), [])
    assert.deepEqual(alergiasDa({ notas: 'Alergia a látex', memoriaIA: 'alergia a latex' }).length, 1, 'não repete')
})
test('segundo toque: o do mesmo ponto em outra coisa não vale; no mesmo botão, longe ou depois, vale', () => {
    const a = { x: 100, y: 100, em: 1000 }
    for (const ms of [150, 300, 600, 1100]) assert.equal(ehSegundoToque(a, { x: 102, y: 101, em: 1000 + ms }, false), true, `${ms} ms`)
    assert.equal(ehSegundoToque(a, { x: 100, y: 100, em: 1300 }, true), false); assert.equal(ehSegundoToque(a, { x: 300, y: 100, em: 1300 }, false), false)
    assert.equal(ehSegundoToque(a, { x: 100, y: 100, em: 3000 }, false), false); assert.equal(ehSegundoToque(null, a, false), false)
})
test('quem atende: o nome dela, nunca o da clínica nem o e-mail', () => {
    assert.equal(nomeDeQuemAtende({ nome: ' Inés  Ruiz ', nomeClinica: 'Aurora' }), 'Inés Ruiz')
    for (const nome of ['aurora', 'ines@exemplo.test', '', null]) assert.equal(nomeDeQuemAtende({ nome, nomeClinica: 'Aurora' }), '')
})
test('conta do sinal: só com preço certo, e só as formas que a clínica informou', () => {
    const c = { moeda: 'EUR', pais: 'ES', formasPagamento: {} }, conta = (s: number, p: any, mostra = true, k: any = c) => contaDoSinal(s, p, k, mostra, 'es-ES')
    const certa = conta(60, { valor: 320 }); assert.deepEqual([certa?.agora, certa?.noDia, certa?.total].map(limpo), ['60 €', '260 €', '320 €']); assert.deepEqual(certa?.formas, [])
    for (const [p, m] of [[{ valor: null }, true], [{ valor: 320 }, false], [{ valor: 320, desconto: 10 }, true], [{ valor: 50 }, true], [null, true], [{ valorMin: 200, valorMax: 400 }, true]] as const)
        assert.deepEqual([limpo(conta(60, p, m)?.agora), conta(60, p, m)?.noDia, conta(60, p, m)?.total], ['60 €', '', ''], JSON.stringify(p))
    assert.equal(conta(0, { valor: 320 }), null)
    assert.ok(conta(60, { valor: 320 }, true, { ...c, formasPagamento: { dinheiro: true, cartao: true } })!.formas.length >= 2)
})
test('etiquetas: ida e volta nas três línguas, sem tocar no que ela escreveu', () => {
    const cod = Object.keys(ETIQUETAS).filter(c => c !== '{nome}'), texto = `Hola ${cod.join(' e ')}! [promo] {outra}`
    for (const t of [(x: string) => x, ES, EN]) {
        const tela = paraTela(texto, cod, t); for (const c of cod) assert.ok(!tela.includes(c), c)
        assert.equal(new Set(cod.map(c => etiqueta(c, t))).size, cod.length, 'duas etiquetas não podem ter o mesmo nome'); assert.equal(paraGravar(tela, cod, t), texto)
    }
    assert.match(paraTela('{nome_cliente}', cod, ES), /^\[nombre de la clienta\]$/)
    assert.equal(paraGravar('[nome da cliente]', cod, ES), '{nome_cliente}', 'trocou a língua no meio')
})
test('o que sai sozinho: a mesma condição de quem envia', () => {
    const l = (f: any, c: any = {}) => Object.fromEntries(outrasAutomaticas(f, c).map(o => [o.chave, o.ligada]))
    assert.deepEqual(l(null), { vespera: true, duasHoras: true, satisfacao: true, conversou: true, expediente: false, aniversario: false, sumidas: false })
    assert.deepEqual(l({ lembrete_24h: false, lembrete_2h: false, followup_abandono: false, horario_ponto: true }, { satisfacaoAtiva: false, aniversarioConfig: { parabensDia: true }, sumidosAtivo: true }),
        { ...l({ lembrete_24h: false, lembrete_2h: false, followup_abandono: false, horario_ponto: true }, { satisfacaoAtiva: false }), aniversario: true })
})
test('o tempo por extenso se lê nas três línguas', () => {
    const t = (d: (x: string) => string) => (x: string, v?: any) => d(x).replace(/\{(\w+)\}/g, (_, k) => v[k])
    assert.equal(tempoPorExtenso({ jeito: 'dias-depois' } as any, 30), '30 dias depois'); assert.equal(tempoPorExtenso({ jeito: 'horas-antes' } as any, 24), '1 dia antes')
    assert.equal(tempoPorExtenso({ jeito: 'horas-depois' } as any, 24, t(ES)), '1 día después'); assert.equal(tempoPorExtenso({ jeito: 'hora-do-dia' } as any, 9, t(EN)), 'At 9:00')
})
test('serviço sem nome confirmado: a página usa o dicionário; o confirmado manda', () => {
    const c = (o: any = {}) => ({ idioma: 'pt-BR', configuracoes: o } as any)
    assert.equal(naLingua(c(), 'es', 'procedimento:1', 'nome', 'Limpeza de Pele'), 'Limpieza facial')
    assert.equal(naLingua(c(), 'es', 'procedimento:1', 'nome', 'Combo da Inés'), 'Combo da Inés')
    assert.equal(naLingua(c(), 'pt', 'procedimento:1', 'nome', 'Limpeza de Pele'), 'Limpeza de Pele')
})
