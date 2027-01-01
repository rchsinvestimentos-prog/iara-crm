// Quando cada mensagem de acompanhamento sai, no relógio da clínica. Contas puras: não abre banco.
import test from 'node:test'
import assert from 'node:assert/strict'
import { anotarPrazos, diasParaProcurar, estaNaHora, lerPrazos, prazoDoAtendimento } from '../../lib/acompanhamento-hora'
import { detectarLingua, type Lingua } from '../../lib/lingua'
import { fusoDoEnvio, fusoEstranho } from '../../lib/fuso-do-pais'
import { mesmaPessoa } from '../../lib/nomes'
import { cabe, comLink, diasParaMarcar, linkCerto, linkDoMapa, quantoTempo, tempoPorExtenso, TEMPOS, comDiaCerto, diaErrado, diasAntes, lembreteDoPrazo, prontoNaLingua, textoInicial } from '../../lib/acompanhamento'

const SP = 'America/Sao_Paulo', MADRI = 'Europe/Madrid'
const dia = (d: string) => new Date(`${d}T00:00:00Z`)
/** A cada 30 min desde `de`, quando a mensagem sai pela primeira vez. */
function primeira(c: any, ag: any, fuso: string, de: string, dias = 12) {
    for (let t = Date.parse(de); t < Date.parse(de) + dias * 864e5; t += 30 * 60e3) {
        const agora = new Date(t)
        if (estaNaHora(c, ag, fuso, agora)) {
            const f = diasParaProcurar(c, agora)
            assert.ok(ag.data >= f.gte && ag.data <= f.lte, 'a busca no banco acha a consulta')
            return new Intl.DateTimeFormat('sv-SE', { timeZone: fuso, dateStyle: 'short', timeStyle: 'short' }).format(agora)
        }
    }
    return null
}
const ag = (data: string, horario: string, duracao = 60) => ({ data: dia(data), horario, duracao })

test('anamnese: 24 horas antes da hora marcada, nos dois fusos', () => {
    for (const fuso of [SP, MADRI]) assert.equal(primeira({ tipo: 'anamnese_24h' }, ag('2027-01-14', '15:00'), fuso, '2027-01-10T00:00:00Z'), '2027-01-13 15:00')
})
test('anamnese: o tempo escolhido manda', () => {
    assert.equal(primeira({ tipo: 'anamnese_24h', horasDelay: 72 }, ag('2027-01-14', '15:00'), MADRI, '2027-01-08T00:00:00Z'), '2027-01-11 15:00')
    assert.equal(primeira({ tipo: 'anamnese_24h', horasDelay: 168 }, ag('2027-01-14', '15:00'), MADRI, '2027-01-04T00:00:00Z'), '2027-01-07 15:00')
})
test('anamnese: 12 horas nunca se perde nem sai de madrugada, em nenhum horário', () => {
    for (const fuso of [SP, MADRI]) for (let h = 7; h <= 22; h++) for (const m of ['00', '30']) {
        const s = primeira({ tipo: 'anamnese_24h', horasDelay: 12 }, ag('2027-01-14', `${String(h).padStart(2, '0')}:${m}`), fuso, '2027-01-10T00:00:00Z')
        assert.ok(s, `${h}:${m} recebe`); const hora = Number(s!.slice(11, 13)); assert.ok(hora >= 7 && hora < 22, `${h}:${m} saiu às ${s}`)
    }
})
test('anamnese: quem marcou em cima da hora recebe na hora; quem já foi atendida, não', () => {
    const c = { tipo: 'anamnese_24h' }, a = ag('2027-01-14', '15:00')
    assert.equal(estaNaHora(c, a, SP, new Date('2027-01-14T15:00:00Z')), true)  // 12h em SP
    assert.equal(estaNaHora(c, a, SP, new Date('2027-01-14T19:00:00Z')), false) // 16h
})
test('lembrete do dia: na hora escolhida, e duas horas antes para quem é mais cedo', () => {
    assert.equal(primeira({ tipo: 'lembrete_dia' }, ag('2027-01-14', '15:00'), MADRI, '2027-01-13T00:00:00Z'), '2027-01-14 08:00')
    assert.equal(primeira({ tipo: 'lembrete_dia', horasDelay: 11 }, ag('2027-01-14', '15:00'), SP, '2027-01-13T00:00:00Z'), '2027-01-14 11:00')
    assert.equal(primeira({ tipo: 'lembrete_dia', horasDelay: 11 }, ag('2027-01-14', '10:00'), SP, '2027-01-13T00:00:00Z'), '2027-01-14 08:00')
})
test('lembrete do dia: quem é atendida às 7h ou 8h também recebe', () => {
    for (const [h, sai] of [['07:00', '06:00'], ['08:00', '06:00'], ['08:30', '06:30']]) assert.equal(primeira({ tipo: 'lembrete_dia' }, ag('2027-01-14', h), MADRI, '2027-01-13T00:00:00Z'), `2027-01-14 ${sai}`)
})
test('depois: conta do fim do atendimento e espera amanhecer', () => {
    assert.equal(primeira({ tipo: 'pos_24h' }, ag('2027-01-14', '15:00'), MADRI, '2027-01-14T00:00:00Z'), '2027-01-15 16:00')
    assert.equal(primeira({ tipo: 'pos_24h', horasDelay: 6 }, ag('2027-01-14', '18:00'), MADRI, '2027-01-14T00:00:00Z'), '2027-01-15 08:00')
    assert.equal(primeira({ tipo: 'pos_24h', horasDelay: 336 }, ag('2027-01-01', '15:00'), SP, '2027-01-01T00:00:00Z', 20), '2027-01-15 16:00')
})
test('retorno em dias: no dia certo, de manhã; atraso de até dois dias, e depois disso nada', () => {
    assert.equal(primeira({ tipo: 'retorno_30d', diasDelay: 30 }, ag('2027-01-01', '18:00'), MADRI, '2027-01-25T00:00:00Z'), '2027-01-31 08:00')
    assert.equal(primeira({ tipo: 'pos_3meses', diasDelay: 45 }, ag('2027-01-01', '18:00'), SP, '2027-02-10T00:00:00Z'), '2027-02-15 08:00')
    const c = { tipo: 'retorno_30d', diasDelay: 30 }
    assert.equal(estaNaHora(c, ag('2027-01-01', '18:00'), SP, new Date('2027-02-02T15:00:00Z')), true)
    assert.equal(estaNaHora(c, ag('2027-01-01', '18:00'), SP, new Date('2027-02-03T15:00:00Z')), false)
})
test('horário estragado é dito, tempo estragado vira o padrão, tipo desconhecido não sai', () => {
    assert.equal(estaNaHora({ tipo: 'pos_24h' }, ag('2027-01-14', 'manhã'), SP), null)
    assert.equal(quantoTempo({ tipo: 'anamnese_24h', horasDelay: 1 }), 24)
    assert.equal(estaNaHora({ tipo: 'pix_agendamento' }, ag('2027-01-14', '15:00'), SP), false)
})
test('em palavras', () => {
    const f = (tipo: string, n: number) => tempoPorExtenso(TEMPOS[tipo], n)
    assert.deepEqual([f('anamnese_24h', 12), f('anamnese_24h', 24), f('pos_24h', 72), f('lembrete_dia', 9), f('retorno_30d', 1)],
        ['12 horas antes', '1 dia antes', '3 dias depois', 'Às 9h', '1 dia depois'])
})
test('qualquer número de dias: 1 a 30 depois, 1 a 14 antes, e a mensagem sai no dia certo', () => {
    const depois = TEMPOS.pos_24h, antes = TEMPOS.anamnese_24h
    for (let d = 1; d <= 30; d++) { assert.ok(depois.opcoes!.includes(d * 24)); assert.equal(diasParaMarcar(depois, d * 24), d + 2) }
    for (let d = 1; d <= 14; d++) assert.ok(antes.opcoes!.includes(d * 24))
    for (const t of [depois, antes]) assert.ok(t.opcoes!.every(n => cabe(t, n)), 'o que a lista mostra, a rota aceita')
    assert.equal(cabe(depois, 31 * 24), false); assert.equal(cabe(antes, 15 * 24), false)
    assert.equal(tempoPorExtenso(depois, 96), '4 dias depois'); assert.equal(tempoPorExtenso(antes, 96), '4 dias antes')
    assert.equal(primeira({ tipo: 'pos_24h', horasDelay: 96 }, ag('2027-01-14', '15:00'), MADRI, '2027-01-14T00:00:00Z'), '2027-01-18 16:00')
    assert.equal(primeira({ tipo: 'pos_24h', horasDelay: 720 }, ag('2027-01-01', '15:00'), SP, '2027-01-02T00:00:00Z', 40), '2027-01-31 16:00')
    assert.equal(primeira({ tipo: 'anamnese_24h', horasDelay: 96 }, ag('2027-01-14', '15:00'), MADRI, '2027-01-05T00:00:00Z'), '2027-01-10 15:00')
    assert.equal(primeira({ tipo: 'anamnese_24h', horasDelay: 336 }, ag('2027-01-20', '15:00'), SP, '2027-01-02T00:00:00Z', 20), '2027-01-06 15:00')
})
test('sem o link, a cliente não recebe chaves nem um convite para tocar em nada', () => {
    const G = '{link_avaliacao_google}', M = '{link_maps}'
    const pos = 'Olá, Ana! Deu tudo certo? 😍 Se você gostou, poderia dar uma nota rápida no Google? Nos ajuda muito:\n\n{link_avaliacao_google}\n\nLembra dos cuidados!'
    assert.equal(comLink(pos, G, 'https://g.co/x'), pos.replace(G, 'https://g.co/x'))
    assert.equal(comLink(pos, G, ''), 'Olá, Ana! Deu tudo certo?\n\nLembra dos cuidados!')
    assert.equal(comLink('Oi Ana! Hoje às 10:00 é o seu horário. Te aguardamos na Rua X, 10. Se precisar de rotas, segue o Maps:\n\n{link_maps}\n\nConfirma?', M, ''), 'Oi Ana! Hoje às 10:00 é o seu horário. Te aguardamos na Rua X, 10.\n\nConfirma?')
    assert.equal(comLink('Oi Ana. Tudo bem com você? Avalie em {link_avaliacao_google}, por favor. Beijos', G, ''), 'Oi Ana. Tudo bem com você?\n\nBeijos')
    assert.equal(comLink('Oi Ana! Tudo bem com a pele?\n\nAvalia a gente aqui 👇\n{link_avaliacao_google}', G, ''), 'Oi Ana! Tudo bem com a pele?')
    assert.equal(comLink('Oi, Ana! Deixa sua nota no Google: {link_avaliacao_google}', G, ''), '', 'era só o convite: não manda')
    assert.equal(comLink('Oi, Ana', G, ''), 'Oi, Ana')
    for (const l of ['', null, '  ', 'não tenho', 'maps']) assert.equal(linkCerto(l), '')
    assert.equal(linkCerto(' maps.app.goo.gl/x '), 'maps.app.goo.gl/x')
    assert.equal(linkDoMapa({ linkMaps: '', endereco: 'Calle Mayor, 1' }), 'https://maps.google.com/maps?q=Calle%20Mayor%2C%201'); assert.equal(linkDoMapa({ linkMaps: null, endereco: ' ' }), '')
})
test('sem o link, a orientação fica: só sai o convite, e na dúvida sai só o código', () => {
    const G = '{link_avaliacao_google}', M = '{link_maps}'
    for (const [texto, etiqueta, fica] of [
        ['Amei te receber. Não esqueça de agendar sua reavaliação em 15 dias. Use protetor solar todo dia. Se puder, deixe sua opinião no Google: {link_avaliacao_google}', G, 'Amei te receber. Não esqueça de agendar sua reavaliação em 15 dias. Use protetor solar todo dia.'],
        ['Favor chegar 10 minutos antes. Venha sem maquiagem. {link_maps}', M, 'Favor chegar 10 minutos antes. Venha sem maquiagem.'],
        ['Oi Ana! Te espero às {horario}, a localização é {link_maps}', M, 'Oi Ana! Te espero às {horario}.'],
        ['Oi Ana! Chegue 10 minutos antes, veja como chegar: {link_maps}', M, 'Oi Ana! Chegue 10 minutos antes.'],
        ['Oi Ana! Tudo bem com a pele? Avalie em {link_avaliacao_google} e use protetor solar.', G, 'Oi Ana! Tudo bem com a pele?\n\nUse protetor solar.'],
        ['Oi Ana! Obrigada por vir na avaliação! {link_avaliacao_google}', G, 'Oi Ana! Obrigada por vir na avaliação!'],
        ['Oi Ana! Tudo bem com a pele? Avalie a gente no Google. Use protetor solar. {link_avaliacao_google}', G, 'Oi Ana! Tudo bem com a pele? Avalie a gente no Google. Use protetor solar.'],
        ['Oi Ana! Tudo bem com a pele? Deixe sua avaliação: {link_avaliacao_google}', G, 'Oi Ana! Tudo bem com a pele?'],
        ['Hola Ana, te esperamos hoy en la clínica. Cómo llegar: {link_maps}', M, 'Hola Ana, te esperamos hoy en la clínica.'],
    ]) assert.equal(comLink(texto, etiqueta, ''), fica)
})
test('link gravado com texto na frente aproveita o endereço', () => {
    for (const l of ['Google: https://g.page/r/abc', 'Google:https://g.page/r/abc', 'Clínica (https://g.page/r/abc).', 'https://g.page/r/abc']) assert.equal(linkCerto(l), 'https://g.page/r/abc', l)
    for (const l of ['https://', 'Rua X, n.10', 'Google: não tenho']) assert.equal(linkCerto(l), '', l)
})
test('lembrete: quem não mexeu continua no dia; de 1 a 14 dias antes; o texto pronto acompanha e o dela só recebe aviso', () => {
    const c = (diasDelay: number | null, tipo = 'lembrete_dia') => ({ tipo, diasDelay, horasDelay: 9 })
    assert.deepEqual([null, 0, 1, 14, 15, -1, 1.5].map(d => diasAntes(c(d))), [0, 0, 1, 14, 0, 0, 0]); assert.equal(diasAntes(c(5, 'pos_24h')), 0)
    assert.equal(primeira({ tipo: 'lembrete_dia', horasDelay: 9 }, ag('2027-01-14', '15:00'), MADRI, '2027-01-10T00:00:00Z'), '2027-01-14 09:00')
    assert.equal(primeira(c(1), ag('2027-01-14', '15:00'), MADRI, '2027-01-10T00:00:00Z'), '2027-01-13 09:00')
    assert.equal(primeira(c(14), ag('2027-01-24', '07:00'), SP, '2027-01-05T00:00:00Z', 20), '2027-01-10 09:00')
    for (const l of ['pt', 'es', 'en'] as Lingua[]) {
        const noDia = textoInicial('lembrete_dia', l), antes = lembreteDoPrazo(noDia, 2)
        assert.notEqual(antes, noDia); assert.equal(lembreteDoPrazo(antes, 0), noDia); assert.equal(diaErrado(antes, 5), ''); assert.equal(detectarLingua(antes), l); assert.match(antes, /\{dia\}/)
    }
    assert.equal(lembreteDoPrazo('É hoje!', 2), 'É hoje!')
    assert.deepEqual([diaErrado('É hoje!', 0), diaErrado('É hoje!', 2), diaErrado('Hoy te espero', 1), diaErrado('É amanhã', 1), diaErrado('É amanhã', 3), diaErrado('É amanhã', 0), diaErrado('É {dia}', 5)], ['', 'hoje', 'Hoy', 'amanhã', 'amanhã', 'amanhã', ''], 'amanhã, nem com 1 dia antes: quem marca no mesmo dia recebe nesse dia')
    assert.deepEqual(['Te espero mañana', 'Mañana a las 10', 'a las 10 de la mañana', 'hoy por la mañana', 'esta mañana', 'mañanas', 'mañana por la mañana'].map(t => diaErrado(t, 0)), ['mañana', 'Mañana', '', '', '', '', 'mañana'])
})

test('trocar por {dia}: só a palavra que não combina', () => {
    assert.equal(comDiaCerto('Oi! É hoje às {horario}. Hoje mesmo!', 3), 'Oi! É {dia} às {horario}. {dia} mesmo!')
    assert.equal(comDiaCerto('Hoy no, amanhã sim', 1), '{dia} no, {dia} sim'); assert.equal(comDiaCerto('Mañana a las 10 de la mañana', 1), '{dia} a las 10 de la mañana'); assert.equal(comDiaCerto('É hoje, não amanhã', 0), 'É hoje, não {dia}')
})
test('textos prontos: os seis nas três línguas, com os mesmos códigos; o da clínica não se troca; o pronto antigo é reconhecido', () => {
    for (const tipo of Object.keys(TEMPOS)) {
        const codigos = (l: Lingua) => textoInicial(tipo, l).match(/\{\w+\}/g)!.sort().join()
        for (const l of ['pt', 'es', 'en'] as Lingua[]) {
            const t = textoInicial(tipo, l); assert.equal(detectarLingua(t), l, tipo); assert.equal(codigos(l), codigos('pt'), tipo)
            assert.equal(prontoNaLingua(t, 'es'), textoInicial(tipo, 'es')); assert.equal(prontoNaLingua(t.replace(/\n/g, '\r\n') + ' ', 'en'), textoInicial(tipo, 'en'))
            assert.equal(prontoNaLingua(t + ' Beijos', 'es'), null)
        }
        assert.doesNotMatch(textoInicial(tipo, 'es'), /\b(usted|su cita|confirme|vosotr)/i)
    }
    assert.equal(prontoNaLingua('Olá, {nome_cliente}! 💜 Falta apenas 24h para o seu atendimento! Para agilizarmos sua consulta, por favor preencha e assine sua Ficha de Anamnese digital pelo link seguro:\n\n{link_anamnese}\n\nÉ rapidinho e super seguro! Até logo.', 'es'), textoInicial('anamnese_24h', 'es'))
    for (const l of ['es', 'en'] as Lingua[]) {
        const pos = comLink(textoInicial('pos_24h', l), '{link_avaliacao_google}', ''); assert.doesNotMatch(pos, /google|:$/im); assert.match(pos, /cuidados|aftercare/)
        const lem = comLink(textoInicial('lembrete_dia', l), '{link_maps}', ''); assert.doesNotMatch(lem, /mapa?\b|:$/im); assert.match(lem, /\{horario\}/)
    }
})
test('prazo novo: vale para quem ainda não tinha chegado nele; os outros ficam no de antes; trocas seguidas também', () => {
    const troca = '2027-01-12T12:00:00Z', p = { retorno_30d: [{ de: 30, em: troca }] }, c = { tipo: 'retorno_30d', diasDelay: 7 }
    const vale = (d: string, prazos: any = p, cfg: any = c) => prazoDoAtendimento(cfg, ag(d, '10:00'), MADRI, prazos).diasDelay
    assert.deepEqual(['2026-12-20', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-20'].map(d => vale(d)), [30, 30, 30, 7, 7])
    const duas = { retorno_30d: [{ de: 30, em: troca }, { de: 7, em: '2027-01-14T12:00:00Z' }] }, dez = { tipo: 'retorno_30d', diasDelay: 10 }
    assert.deepEqual(['2026-12-20', '2027-01-03', '2027-01-05', '2027-01-06'].map(d => vale(d, duas, dez)), [30, 30, 10, 10])
    assert.equal(prazoDoAtendimento({ tipo: 'anamnese_24h', horasDelay: 168 }, ag('2027-01-14', '10:00'), MADRI, { anamnese_24h: [{ de: 24, em: troca }] }).horasDelay, 168, 'antes da consulta vale sempre o novo')
    const f = diasParaProcurar(c, new Date('2027-01-19T10:00:00Z'), p); assert.ok(f.gte <= dia('2026-12-20') && f.lte >= dia('2027-01-12'), 'a busca alcança os dois prazos')
})
test('anota a troca só quando o prazo de uma mensagem ligada de depois mudou, e esquece a que ninguém mais espera', () => {
    const agora = new Date('2027-01-12T12:00:00Z'), v = (tipo: string, horasDelay: number | null, diasDelay: number | null, ativo = true) => ({ tipo, horasDelay, diasDelay, ativo })
    const antes = [v('pos_24h', null, null), v('retorno_30d', null, 30), v('pos_3meses', null, 90, false), v('lembrete_dia', 8, null), v('anamnese_24h', 24, null)]
    assert.equal(anotarPrazos(undefined, antes, antes.map(c => c.tipo === 'pos_24h' ? { ...c, horasDelay: 24 } : c), agora), null, 'o padrão escrito não é troca')
    assert.equal(anotarPrazos({}, antes, [v('pos_3meses', null, 60), v('lembrete_dia', 9, 3), v('anamnese_24h', 168, null)], agora), null)
    assert.deepEqual(anotarPrazos({ retorno_30d: [{ de: 5, em: '2026-01-01T00:00:00Z' }] }, antes, [v('retorno_30d', null, 7), v('pos_24h', 72, null)], agora), { retorno_30d: [{ de: 30, em: agora.toISOString() }], pos_24h: [{ de: 24, em: agora.toISOString() }] })
    assert.deepEqual(lerPrazos({ pos_24h: [{ de: 'x', em: 'y' }, null], nada: [{ de: 1, em: agora.toISOString() }], retorno_30d: 5 }), {})
})
test('mesma pessoa: sobrenome do meio e apelido sim; mãe e filha e dúvida não', () => {
    for (const [a, b] of [['ana souza', 'ANA  SOUZA'], ['Ana Lima', 'Ana Souza Lima'], ['Ana Souza', 'Ana Souza Lima'], ['Ana S.', 'Ana Souza'], ['Bia Lima', 'Beatriz Lima'], ['José da Silva', 'Jose Silva'], ['Núria Vidal 💜', 'Nuria Vidal']]) { assert.equal(mesmaPessoa(a, b), true, `${a} × ${b}`); assert.equal(mesmaPessoa(b, a), true, `${b} × ${a}`) }
    for (const [a, b] of [['Ana', 'Ana Souza'], ['Carol', 'Carolina Dias'], ['Núria 💜', 'Nuria Vidal'], ['Ana Souza', 'Lara Souza'], ['Ana Lima', 'Ana Souza'], ['Maria Souza', 'Maria Eduarda Souza'], ['Maria', 'Mariana'], ['Mari', 'Maria'], ['Ana', 'Anabela'], ['Ana Souza', 'Ana Souza Filha'], ['Ana', ''], ['💜', 'Ana'], ['Souza', 'Ana Souza']]) { assert.equal(mesmaPessoa(a, b), false, `${a} × ${b}`); assert.equal(mesmaPessoa(b, a), false, `${b} × ${a}`) }
})
test('relógio da clínica: avisa quando não é o do país dela, e só então', () => {
    const agora = new Date('2027-01-14T11:00:00Z'), f = (c: any) => fusoEstranho(c, agora), SPF = 'America/Sao_Paulo'
    assert.equal(f({ pais: 'BR', timezone: SPF }), null); assert.equal(f({ pais: 'BR', timezone: SPF, whatsappClinica: '41999998888' }), null); assert.equal(f({}), null)
    const es = f({ pais: 'ES', timezone: SPF })!; assert.equal(es.agora, '08:00'); assert.equal(es.onde, 'na Espanha'); assert.equal(es.peloWhatsapp, false); assert.deepEqual(es.opcoes.map(o => o.hora), ['12:00', '11:00'])
    assert.equal(f({ pais: 'BR', timezone: SPF, whatsappClinica: '+34 600 100 200' })!.peloWhatsapp, true); assert.equal(f({ pais: 'BR', timezone: null, endereco: 'Calle Mayor, 1, CP 28013, España' })!.onde, 'na Espanha')
    for (const c of [{ pais: 'ES', timezone: MADRI, whatsappClinica: '+5541999998888' }, { pais: 'ES', timezone: 'Atlantic/Canary' }, { pais: 'US', timezone: 'America/Los_Angeles' }, { pais: 'AR', timezone: SPF }, { pais: 'BR', timezone: 'America/Manaus', whatsappClinica: '+5592999998888' }]) assert.equal(f(c), null, JSON.stringify(c))
    assert.equal(f({ pais: 'PT', timezone: 'fuso/errado' })!.agora, '08:00')
    assert.equal(f({ pais: 'ES', timezone: SPF, whatsappClinica: '+5541999998888' })!.onde, 'na Espanha', 'mora fora e manteve o número do Brasil')
    assert.deepEqual(es.vale, { cidade: 'Madri', hora: '12:00', doPais: true }); assert.deepEqual(f({ pais: 'BR', timezone: SPF, whatsappClinica: '+34600100200' })!.vale, { cidade: 'São Paulo', hora: '08:00', doPais: false })
})
test('fuso do envio: o do país só quando não há dúvida; quem escolheu um fuso fica com ele', () => {
    const f = (c: any) => { const r = fusoDoEnvio({ timezone: SP, ...c }); return [r.fuso, r.duvida.length] }
    assert.deepEqual(f({ pais: 'ES' }), [MADRI, 0]); assert.deepEqual(f({ pais: 'ES', timezone: null }), [MADRI, 0]); assert.deepEqual(f({ pais: 'BR', endereco: 'Calle Mayor, 1, CP 28013 (Madrid), España', whatsappClinica: '+34600100200' }), [MADRI, 0])
    assert.deepEqual(f({ pais: 'ES', endereco: 'Calle Triana, 1, CP 35002 (Las Palmas), España' }), ['Atlantic/Canary', 0]); assert.deepEqual(f({ pais: 'PT' }), ['Europe/Lisbon', 0]); assert.deepEqual(f({ pais: 'GB', timezone: 'fuso/errado' }), ['Europe/London', 0])
    assert.deepEqual(f({ pais: 'BR' }), [SP, 0]); assert.deepEqual(f({}), [SP, 0]); assert.deepEqual(f({ pais: 'AR' }), [SP, 0]); assert.deepEqual(f({ pais: 'BR', whatsappClinica: '+5541999998888' }), [SP, 0])
    for (const c of [{ pais: 'BR', whatsappClinica: '+34600100200' }, { pais: 'ES', whatsappClinica: '+5541999998888' }, { pais: 'US' }]) { const [fuso, duvida] = f(c); assert.equal(fuso, SP); assert.ok((duvida as number) > 0, JSON.stringify(c)) }
    for (const timezone of ['America/Manaus', 'America/New_York', 'Atlantic/Canary']) assert.deepEqual(f({ pais: 'ES', timezone, whatsappClinica: '+5541999998888' }), [timezone, 0])
})

test('ilha ou continente: havendo código postal, só ele decide; o nome só vale sem código', () => {
    const fuso = (pais: string, endereco: string) => fusoDoEnvio({ pais, endereco, timezone: SP }).fuso
    for (const [endereco, certo] of [['Calle Islas Canarias 12, 28045 Madrid', MADRI], ['Calle Triana 5, 35002 Las Palmas', 'Atlantic/Canary'], ['Calle Mayor 3, 38003', 'Atlantic/Canary'], ['Avenida Tenerife, Las Palmas', 'Atlantic/Canary'], ['Calle Mayor, Madrid', MADRI]]) assert.equal(fuso('ES', endereco), certo, endereco)
    for (const [endereco, certo] of [['Rua dos Açores 4, 1000-012 Lisboa', 'Europe/Lisbon'], ['Rua do Mar 1, 9500-100 Ponta Delgada', 'Atlantic/Azores'], ['Rua da Madeira, 4000-330 Porto', 'Europe/Lisbon'], ['Rua Nova, 9000-050 Funchal, Madeira', 'Europe/Lisbon'], ['Ponta Delgada, Açores', 'Atlantic/Azores']]) assert.equal(fuso('PT', endereco), certo, endereco)
})
test('a hora das mensagens de depois: sem escolher, igual a hoje; escolhida, sai nela', () => {
    const ag = { data: dia('2027-01-11'), horario: '15:00', duracao: 60, createdAt: dia('2026-12-01'), updatedAt: dia('2026-12-01') }, de = '2027-01-11T00:00:00Z'
    const quando = (c: any) => primeira(c, ag, MADRI, de, 40)
    assert.equal(quando({ tipo: 'pos_24h', horasDelay: 24, diasDelay: null }), '2027-01-12 16:00', 'padrão: quando as horas se completam')
    assert.equal(quando({ tipo: 'pos_24h', horasDelay: 24, diasDelay: 10 }), '2027-01-12 10:00'); assert.equal(quando({ tipo: 'pos_24h', horasDelay: 48, diasDelay: 18 }), '2027-01-13 18:00')
    assert.equal(quando({ tipo: 'pos_24h', horasDelay: 6, diasDelay: 10 }), '2027-01-12 08:00', 'em horas quebradas a hora não se escolhe')
    assert.equal(quando({ tipo: 'retorno_30d', diasDelay: 30, horasDelay: null }), '2027-02-10 08:00', 'padrão: 8h'); assert.equal(quando({ tipo: 'retorno_30d', diasDelay: 30, horasDelay: 11 }), '2027-02-10 11:00')
    assert.equal(quando({ tipo: 'retorno_30d', diasDelay: 30, horasDelay: 3 }), '2027-02-10 08:00', 'hora fora da faixa não vale')
})
