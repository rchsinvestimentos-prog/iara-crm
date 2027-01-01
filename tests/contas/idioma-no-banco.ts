// Provas do idioma por paciente num Postgres de teste. Só roda no banco iara_prova; o WhatsApp é de mentira.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
import { prisma } from '../../lib/prisma'
import { idiomaDaPaciente, linguaDaFicha } from '../../lib/engine/idioma'
import { juntarTraducoes } from '../../lib/traducoes'
import { traducoesDe } from '../../lib/lingua'
import { marcar } from '../../lib/agenda/reserva'
import { depoisDaPaciente } from '../../lib/agenda/depois'

let clinicaId = 0, outra = 0, prof = '', proc = 0
const saiu: { number: string; text: string }[] = []
globalThis.fetch = (async (_url: any, init: any) => {
    const c = JSON.parse(init?.body || '{}'); if (c.text) saiu.push(c)
    return new Response(JSON.stringify({ key: { id: 'x', remoteJid: `${c.number}@s.whatsapp.net` } }), { status: 201 })
}) as any
const cfg = async () => (await prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId } })).configuracoes as any
const reservar = async (telefone: string, horario: string, lingua: any) => {
    const r = await marcar({ porta: 'pagina', profissionalId: prof, data: '2027-01-12', horario, duracao: 60, nomePaciente: 'Mary', telefone, procedimento: 'Sobrancelha fio a fio', origem: 'link_publico', status: 'confirmado' } as any) as any
    assert.ok(r.ok, JSON.stringify(r)); saiu.length = 0
    await depoisDaPaciente('confirmado', r.agendamento, { lingua })
    return saiu.find(m => m.number.replace(/\D/g, '').endsWith(telefone.slice(-8)))?.text || ''
}
test.before(async () => {
    await prisma.agendamento.deleteMany(); await prisma.contato.deleteMany(); await prisma.crmColuna.deleteMany(); await prisma.procedimento.deleteMany(); await prisma.profissional.deleteMany(); await prisma.clinica.deleteMany()
    // Estas duas tabelas são antigas e não estão no schema do Prisma.
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS instancias_clinica (id SERIAL PRIMARY KEY, user_id INT, evolution_instance TEXT, status_conexao TEXT)`
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS historico_conversas (id SERIAL PRIMARY KEY, user_id INT, telefone_cliente TEXT, role TEXT, content TEXT, push_name TEXT, tipo_mensagem TEXT, created_at TIMESTAMPTZ DEFAULT NOW())`
    await prisma.$executeRaw`DELETE FROM historico_conversas`
    const nova = (email: string) => prisma.clinica.create({ data: { nome: 'Clínica Teste', nomeClinica: 'Clínica Teste', email, senha: 'x', idioma: 'es', pais: 'ES', moeda: 'EUR', timezone: 'Europe/Madrid', horarioSemana: '09:00 às 18:00', funcionalidades: '{}', evolutionInstance: 'prova', configuracoes: { voz: 'fica' } } as any })
    clinicaId = (await nova('a@exemplo.test')).id; outra = (await nova('b@exemplo.test')).id
    prof = (await prisma.profissional.create({ data: { clinicaId, nome: 'Ana', isDono: true, linkConfig: { slug: 'prova' } } as any })).id
    proc = (await prisma.procedimento.create({ data: { clinicaId, nome: 'Sobrancelha fio a fio', duracao: 60, valor: 200, cuidadosAntes: 'Venha sem maquiagem.' } as any })).id as any
})
test.after(async () => { await prisma.$disconnect() })

test('a ficha manda; Automático segue a conversa; outra clínica não interfere; telefone formatado bate', async () => {
    const tel = '34600111222'
    await prisma.$executeRaw`INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, created_at) VALUES (${clinicaId}, ${tel}, 'user', 'Oi, quanto custa a sobrancelha?', NOW())`
    assert.equal(await idiomaDaPaciente(clinicaId, tel, 'es'), 'pt-BR')
    await prisma.contato.create({ data: { clinicaId: outra, telefone: tel, nome: 'M', idioma: 'es' } as any })
    assert.equal(await linguaDaFicha(clinicaId, tel), null)
    await prisma.contato.create({ data: { clinicaId, telefone: '+34 600 111 222', nome: 'M', idioma: 'en' } as any })
    assert.equal(await linguaDaFicha(clinicaId, tel), 'en')
    assert.equal(await idiomaDaPaciente(clinicaId, tel, 'es'), 'en-US')
    assert.equal(await idiomaDaPaciente(outra, tel, 'pt-BR'), 'es')
})
test('traduções: junta campo a campo, apaga o vazio, não mexe no resto nem em outra clínica', async () => {
    const alvo = `procedimento:${proc}`
    await juntarTraducoes(clinicaId, alvo, { en: { nome: 'Hair-stroke brows' } }, ['nome', 'cuidadosAntes'])
    await juntarTraducoes(clinicaId, alvo, { en: { cuidadosAntes: 'Come without make-up.' }, es: { nome: 'Cejas pelo a pelo' } }, ['nome', 'cuidadosAntes'])
    assert.deepEqual(traducoesDe(await cfg(), alvo), { es: { nome: 'Cejas pelo a pelo' }, en: { nome: 'Hair-stroke brows', cuidadosAntes: 'Come without make-up.' } })
    await juntarTraducoes(clinicaId, alvo, { es: { nome: '' } }, ['nome', 'cuidadosAntes'])
    assert.equal(traducoesDe(await cfg(), alvo).es, undefined)
    assert.equal((await cfg()).voz, 'fica')
    assert.deepEqual(traducoesDe((await prisma.clinica.findUniqueOrThrow({ where: { id: outra } })).configuracoes, alvo), {})
})
test('reserva na página em inglês: mensagem, nome, cuidados e link em inglês, e a ficha nova guarda a língua', async () => {
    const texto = await reservar('34600333444', '10:00', 'en'); console.log(texto)
    assert.match(texto, /Hair-stroke brows/); assert.match(texto, /Come without make-up/); assert.match(texto, /\?l=en/)
    assert.doesNotMatch(texto, /Sobrancelha|Venha|Olá|Hola/)
    assert.equal(await linguaDaFicha(clinicaId, '34600333444'), 'en')
})
test('ficha já escolhida ganha da página, e a página não troca a ficha', async () => {
    await prisma.contato.create({ data: { clinicaId, telefone: '34600555666', nome: 'P', idioma: 'pt' } as any })
    const texto = await reservar('34600555666', '12:00', 'en')
    assert.match(texto, /l=pt/); assert.doesNotMatch(texto, /Hair-stroke/)
    assert.equal(await linguaDaFicha(clinicaId, '34600555666'), 'pt')
})

test('ficha no Automático não herda o idioma de outra pessoa com o mesmo final', async () => {
    await prisma.contato.create({ data: { clinicaId, nome: 'Uma', telefone: '5511977778888', idioma: 'en' } })
    assert.equal(await linguaDaFicha(clinicaId, '5521977778888'), 'en', 'sem ficha própria, vale o final igual')
    await prisma.contato.create({ data: { clinicaId, nome: 'Outra', telefone: '5521977778888' } })
    assert.equal(await linguaDaFicha(clinicaId, '5521977778888'), null)
    assert.equal(await linguaDaFicha(clinicaId, '+5511977778888'), 'en')
})
