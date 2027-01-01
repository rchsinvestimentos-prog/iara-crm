// Em que país um telefone novo começa. Conta pura.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAISES_ENDERECO, ddiDaClinica, separarPaisDoEndereco, montarEndereco, simboloMoeda } from '../../lib/paises-endereco'

import { fusoDoEnvio, paisProvavel } from '../../lib/fuso-do-pais'

// Como toda clínica nasce no cadastro.
const NOVA = { pais: 'BR', timezone: 'America/Sao_Paulo', idioma: 'pt-BR', whatsappClinica: null }

test('o país do telefone é o da clínica', () => {
    assert.equal(ddiDaClinica(NOVA), '55')
    assert.equal(ddiDaClinica({ ...NOVA, whatsappClinica: '+34612345678' }), '34')
    assert.equal(ddiDaClinica({ ...NOVA, whatsappClinica: '+351912345678' }), '351', 'o código mais longo ganha')
    assert.equal(ddiDaClinica({ ...NOVA, pais: 'ES' }), '34')
    assert.equal(ddiDaClinica({ ...NOVA, timezone: 'Europe/Madrid' }), '34')
    assert.equal(ddiDaClinica({ ...NOVA, timezone: 'Europe/Lisbon' }), '351')
    assert.equal(ddiDaClinica({ ...NOVA, idioma: 'es' }), '34', 'só o idioma diz outra coisa')
    assert.equal(ddiDaClinica({ ...NOVA, idioma: 'es', whatsappClinica: '41999998888' }), '55', 'painel em espanhol, clínica no Brasil')
    assert.equal(ddiDaClinica({}), '55')
})
test('Suíça na lista: endereço vai e volta, franco, relógio e telefone', () => {
    const ch = PAISES_ENDERECO.find(p => p.codigo === 'CH')!; assert.deepEqual([ch.ddi, ch.moeda, ch.fuso], ['41', 'CHF', 'Europe/Zurich']); assert.equal(simboloMoeda('CHF'), 'CHF')
    const e = montarEndereco('Bahnhofstrasse', '10', '', 'CH', '8001', 'Zürich'); assert.equal(separarPaisDoEndereco(e).pais, 'CH', e)
    assert.equal(ddiDaClinica({ ...NOVA, pais: 'CH' }), '41'); assert.equal(fusoDoEnvio({ pais: 'CH', endereco: e, timezone: 'America/Sao_Paulo' }).fuso, 'Europe/Zurich')
    for (const c of [{ endereco: 'Rue du Rhône 1, Genève, Suisse' }, { timezone: 'Europe/Zurich' }, { whatsappClinica: '+41791234567' }]) assert.equal(paisProvavel(c), 'CH')
})
