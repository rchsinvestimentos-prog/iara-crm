// Quem marca pelo link com um número que já tem ficha: é a dona da ficha ou outra pessoa da casa? Sem banco.
import test from 'node:test'
import assert from 'node:assert/strict'
import { entraNaFicha, mesmaPessoa, podeSerAMesma } from '../../lib/nomes'

const nosDois = (a: string, b: string, esperado: boolean) => { for (const [x, y] of [[a, b], [b, a]]) assert.equal(mesmaPessoa(x, y), esperado, `${x} × ${y}`) }

test('a mesma pessoa: sobrenome a menos, apelido com sobrenome, acento e sobrenome na frente', () => {
    for (const [a, b] of [
        ['Inés Ortiz García', 'Ines Ortiz'], ['João Pedro Alves', 'Joao Pedro Alves Lima'], ['Maria', 'María'], ['Núria 💜', 'Nuria'],
        ['Carol Dias', 'Carolina Dias'], ['Merce Ruiz', 'Mercedes Ruiz'], ['Patri Gómez', 'Patricia Gómez'], ['Fabi Rocha', 'Fabiana Rocha'], ['Bea Molina', 'Beatriz Molina'], ['Encarni Pérez', 'Encarnita Pérez'], ['Dani Lopes', 'Daniela Lopes'], ['Inma Ríos', 'Inmaculada Ríos'],
        ['Ortiz Carmen', 'Carmen Ortiz'], ['SOUZA, ANA', 'Ana Souza'], ['García López Lucía', 'Lucía García López'], ['da Silva José', 'José da Silva'],
    ]) nosDois(a, b, true)
})
test('só o primeiro nome de um dos lados: pergunta, nunca junta sozinho; o que já está ligado não desliga', () => {
    for (const [a, b] of [['Maria', 'Maria Silva'], ['Ana', 'Ana Souza'], ['Carmen', 'Carmen Ortiz'], ['Carol', 'Carolina Dias'], ['Carol', 'Carolina'], ['Patri', 'Patricia Gómez'], ['Bea', 'Beatriz Molina'], ['Inma', 'Inmaculada Ríos'],
        ['João Pedro', 'João Pedro Alves'], ['Ana Paula', 'Ana Paula Souza'], ['Ana Maria', 'Ana Maria Souza'], ['Ana P.', 'Ana Paula']]) { nosDois(a, b, false); assert.equal(podeSerAMesma(a, b), true, `${a} × ${b}`) }
})
test('outra pessoa, ou dúvida: não liga', () => {
    for (const [a, b] of [
        ['Carmen Ortiz', 'Inés Ortiz'], ['Ortiz Inés', 'Carmen Ortiz'], ['Ana Souza', 'Lara Souza'], ['Lucía Vega', 'Rosario Vega'],
        ['Mari', 'Maria Souza'], ['Maria', 'Mariana Lima'], ['Ana', 'Anabela Cruz'], ['Rosa', 'Rosario Vega'], ['Luis Gómez', 'Luisa Gómez'], ['Daniel', 'Daniela Lopes'], ['Juan', 'Juana Ruiz'], ['André', 'Andreia Melo'], ['Isabel', 'Isabella Nunes'], ['José', 'Josefa Díaz'],
        ['Carmen Ortiz', 'Carmen Ruiz'], ['Ortiz', 'Carmen Ortiz'], ['Maria Souza', 'Maria Clara Souza'], ['Jo', 'Joana Prado'],
    ]) nosDois(a, b, false)
})
test('ficha que só tem o número, ou "Paciente", serve para quem marcou', () => {
    const f = (nome: string | null) => ({ nome, telefone: '34600111222' })
    for (const n of [null, '', '+34 600 111 222', 'Paciente']) assert.equal(entraNaFicha('Inés Ortiz', f(n)), true, String(n))
    assert.equal(entraNaFicha('Inés Ortiz', f('Carmen Ortiz')), false); assert.equal(entraNaFicha('Carmen', f('Carmen Ortiz')), false); assert.equal(entraNaFicha('Ortiz Cármen', f('Carmen Ortiz')), true)
})
