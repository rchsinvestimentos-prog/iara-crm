// A conta do faturamento e a pergunta do tempo curto, sem banco.
import test from 'node:test'
import assert from 'node:assert/strict'
import { somarFaturamento } from '../../lib/faturamento'
import { perguntaDoTempo } from '../../lib/agenda/tempo-curto'

const p = (nome: string, valor: number, o: any = {}) => ({ nome, valor, ativo: true, profissionalId: null, profissionalIds: [], ...o })
const h = (procedimento: string, valor: unknown = null, profissionalId = 'a') => ({ procedimento, valor, profissionalId })

test('valor gravado vale; nulo usa o preço do cadastro; sem preço fica de fora e é contado', () => {
    const ps = [p('Peeling', 200), p('Avaliação', 0)]
    assert.deepEqual(somarFaturamento([h('Peeling', 150), h('peeling '), h('Peeling', 0)], ps), { soma: 350, semPreco: 0 })
    assert.deepEqual(somarFaturamento([h('Avaliação'), h('Peeling facial'), h('')], ps), { soma: 0, semPreco: 3 }, 'nome só parecido não vale preço')
    assert.deepEqual(somarFaturamento([], ps), { soma: 0, semPreco: 0 })
})
test('dois com o mesmo nome: o da profissional, e o que ainda está à venda', () => {
    assert.equal(somarFaturamento([h('Botox', null, 'b')], [p('Botox', 100, { profissionalIds: ['a'] }), p('Botox', 300, { profissionalIds: ['b'] })]).soma, 300)
    assert.equal(somarFaturamento([h('Botox')], [p('Botox', 100, { ativo: false }), p('Botox', 300)]).soma, 300)
    assert.equal(somarFaturamento([h('Botox')], [p('Botox', 100, { ativo: false })]).soma, 100, 'desligado, mas foi feito')
})
test('tempo curto: só pergunta se falta tempo, e o sim vale para aquele tempo', () => {
    assert.equal(perguntaDoTempo(120, 120, []), null); assert.equal(perguntaDoTempo(0, 30, []), null); assert.equal(perguntaDoTempo(120, 30, ['duracao:30:120']), null)
    const q = perguntaDoTempo(90, 30, ['duracao:30:120'])!; assert.deepEqual(q.perguntas[0].valores, { leva: '1 h 30 min', fica: '30 min' }); assert.equal(q.perguntas[0].reservar, 90)
})
