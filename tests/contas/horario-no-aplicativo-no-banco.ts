// Horário de atendimento vazio, ilegível e certo: o que a clínica vê na tela Aplicativo e quantos dias a paciente encontra
// com vaga no link. Num Postgres de teste. Só roda no banco iara_prova.
import test from 'node:test'
import assert from 'node:assert/strict'
if (!/\/iara_prova(_testes)?$/.test(process.env.DATABASE_URL || '')) throw new Error('Só nos bancos de teste iara_prova e iara_prova_testes')
let quem = 0
const modulo = require.resolve('next-auth')
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, children: [], paths: [], exports: { getServerSession: async () => ({ user: { userType: 'cliente', clinicaIdReal: quem, id: String(quem), email: 'h@exemplo.test' } }) } } as any
const { prisma } = require('../../lib/prisma') as typeof import('../../lib/prisma')
const painel = require('../../app/api/aplicativo/route') as typeof import('../../app/api/aplicativo/route')
const link = require('../../app/api/agendamento-publico/horarios/route') as typeof import('../../app/api/agendamento-publico/horarios/route')
let prof = ''

test.before(async () => {
    quem = (await prisma.clinica.create({ data: { nome: 'H', nomeClinica: 'H', email: `h${Math.random()}@exemplo.test`, senha: 'x', timezone: 'Europe/Madrid', status: 'ativo', nivel: 3, configuracoes: { aplicativo: { ateDias: 60 } } } as any })).id
    prof = (await prisma.profissional.create({ data: { clinicaId: quem, nome: 'Ana', isDono: true, noAplicativo: true } as any })).id
})
test.after(async () => { await prisma.profissional.deleteMany({ where: { clinicaId: quem } }); await prisma.clinica.delete({ where: { id: quem } }); await prisma.$disconnect() })

for (const [nome, horarioSemana, falta] of [['vazio', '', 'vazio'], ['nulo', null, 'vazio'], ['ilegível', 'de manhã até a noite', 'ilegivel'], ['certo', '09:00 às 18:00', null]] as const)
    test(`horário ${nome}`, async t => {
        await prisma.clinica.update({ where: { id: quem }, data: { horarioSemana } })
        const tela = await (await painel.GET()).json()
        assert.equal(tela.faltaHorario, falta); assert.equal(tela.profissionais[0].faltaHorario, falta)
        const { dias } = await (await link.GET(new Request(`http://x/?profissionalId=${prof}&data=2027-01-11&dias=31`))).json()
        const comVaga = dias.filter((d: any) => d.horarios.length).length
        t.diagnostic(`${comVaga} de ${dias.length} dias com vaga`)
        assert.equal(dias.length, 31)
        if (falta) assert.equal(comVaga, 0); else assert.ok(comVaga >= 19 && comVaga <= 23, String(comVaga))
    })
