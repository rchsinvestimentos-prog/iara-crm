// O que a clínica anota sobre quem divide o WhatsApp com outra cliente (a filha com o número da mãe): a alergia e a
// observação são dela, e nunca entram na ficha da dona do número. Quem é ela = o nome e o número do horário.
// A tabela fica fora do schema.prisma, como agenda_pendencias: o boot nunca apaga. Nada é copiado para a ficha: quando a
// clínica junta as duas, a ficha passa a ler esta anotação também; quando desfaz, deixa de ler.

import type { Agendamento, Prisma } from '@prisma/client'
import { alergiasDa } from '@/lib/alergia'
import { eDeOutra, mesmoNome, podeSerAMesma } from '@/lib/nomes'
import { prisma } from '@/lib/prisma'
import { mesmoNumero, variantesDoNumero } from '@/lib/telefone'

type Dona = { nome: string; telefone: string }
export type Anotacao = Dona & { id: number; notas: string }
type Banco = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>

let tabelaPronta: Promise<unknown> | null = null
function garantirTabela() {
    tabelaPronta ??= prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS anotacoes_da_agenda (
            id SERIAL PRIMARY KEY,
            clinica_id INTEGER NOT NULL,
            nome TEXT NOT NULL, telefone TEXT NOT NULL,
            notas TEXT NOT NULL,
            atualizada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (clinica_id, nome, telefone)
        )
    `).catch(err => { tabelaPronta = null; throw err })
    return tabelaPronta
}

const aMesma = (a: Dona, b: Dona) => mesmoNome(a.nome, b.nome) && mesmoNumero(a.telefone, b.telefone)
const doHorario = (ag: { nomePaciente: string; telefone: string }): Dona => ({ nome: ag.nomePaciente, telefone: ag.telefone })

export async function anotacoes(clinicaId: number): Promise<Anotacao[]> {
    await garantirTabela()
    return prisma.$queryRaw<Anotacao[]>`SELECT id, nome, telefone, notas FROM anotacoes_da_agenda WHERE clinica_id = ${clinicaId} ORDER BY id`
}

export const notasDe = (todas: Anotacao[], quem: Dona) => todas.find(a => aMesma(a, quem))?.notas ?? ''

/** `antes` = o que estava na tela: se outra pessoa escreveu nesse meio tempo, não grava por cima. null = o horário não existe. */
export async function anotarDela(clinicaId: number, agendamentoId: string, notas: string, antes: string): Promise<'ok' | 'mudou' | null> {
    const ag = await prisma.agendamento.findFirst({ where: { id: agendamentoId, clinicaId }, select: { nomePaciente: true, telefone: true } })
    if (!ag) return null
    const quem = doHorario(ag), ja = (await anotacoes(clinicaId)).find(a => aMesma(a, quem))
    if ((ja?.notas ?? '') !== antes) return 'mudou'
    const gravou = ja
        ? await prisma.$executeRaw`UPDATE anotacoes_da_agenda SET notas = ${notas}, atualizada_em = NOW() WHERE id = ${ja.id} AND clinica_id = ${clinicaId} AND notas = ${antes}`
        : await prisma.$executeRaw`INSERT INTO anotacoes_da_agenda (clinica_id, nome, telefone, notas) VALUES (${clinicaId}, ${quem.nome}, ${quem.telefone}, ${notas}) ON CONFLICT DO NOTHING`
    return gravou ? 'ok' : 'mudou'
}

/** O nome foi corrigido ou o número trocado, e é a mesma pessoa: a anotação vai junto. O que já havia no lugar novo fica, e os dois textos se somam. Chamar depois de gravar o horário. */
export async function levarAnotacao(db: Banco, clinicaId: number, de: Dona, para: Dona): Promise<void> {
    if (aMesma(de, para)) return
    await garantirTabela()
    const todas = await db.$queryRaw<Anotacao[]>`SELECT id, nome, telefone, notas FROM anotacoes_da_agenda WHERE clinica_id = ${clinicaId} ORDER BY id`
    const dela = todas.find(a => aMesma(a, de)), la = todas.find(a => aMesma(a, para))
    if (!dela?.notas) return
    // Somado no próprio banco: o que outra pessoa escreveu lá nesse meio tempo não se perde.
    if (!la) await db.$executeRaw`INSERT INTO anotacoes_da_agenda AS a (clinica_id, nome, telefone, notas) VALUES (${clinicaId}, ${para.nome}, ${para.telefone}, ${dela.notas}) ON CONFLICT (clinica_id, nome, telefone) DO UPDATE SET notas = concat_ws(E'\\n', NULLIF(a.notas, ''), EXCLUDED.notas), atualizada_em = NOW()`
    else if (!la.notas.includes(dela.notas)) await db.$executeRaw`UPDATE anotacoes_da_agenda SET notas = concat_ws(E'\\n', NULLIF(notas, ''), ${dela.notas}::text), atualizada_em = NOW() WHERE id = ${la.id} AND clinica_id = ${clinicaId}`
    // Ninguém mais com o nome e o número antigos: a cópia sai, senão a alergia corrigida num lugar continuava vermelha no outro.
    const ficaram = await prisma.agendamento.findMany({ where: { clinicaId, telefone: { in: variantesDoNumero(de.telefone) } }, select: { nomePaciente: true, telefone: true } })
    if (!ficaram.some(ag => aMesma(doHorario(ag), de))) await db.$executeRaw`DELETE FROM anotacoes_da_agenda WHERE id = ${dela.id} AND clinica_id = ${clinicaId} AND notas = ${dela.notas}`
}

/**
 * A ficha vai ser excluída: o que foi anotado para ela sai junto, por ser dado de saúde. Quem ainda tem horário marcado fica
 * com a anotação, senão a alergia sumia do atendimento. Devolve o que apagar, para apagar na mesma transação da ficha.
 */
export async function anotacoesDaFicha(clinicaId: number, fichaId: number): Promise<number[]> {
    const [ficha, ags, todas] = await Promise.all([prisma.contato.findFirst({ where: { id: fichaId, clinicaId }, select: { nome: true, telefone: true } }),
        prisma.agendamento.findMany({ where: { clinicaId, contatoId: fichaId }, select: { nomePaciente: true, telefone: true } }), anotacoes(clinicaId)])
    const donas = [...(ficha?.nome ? [{ nome: ficha.nome, telefone: ficha.telefone }] : []), ...ags.map(doHorario)], delas = todas.filter(a => donas.some(d => aMesma(a, d)))
    if (!delas.length) return []
    const vivos = await prisma.agendamento.findMany({ where: { clinicaId, status: { in: ['pendente', 'confirmado'] }, telefone: { in: delas.flatMap(a => variantesDoNumero(a.telefone)) } }, select: { nomePaciente: true, telefone: true } })
    return delas.filter(a => !vivos.some(ag => aMesma(a, doHorario(ag)))).map(a => a.id)
}
export const apagarAnotacoes = (db: Banco, clinicaId: number, ids: number[]) => db.$executeRaw`DELETE FROM anotacoes_da_agenda WHERE clinica_id = ${clinicaId} AND id = ANY(${ids}::int[])`

/** O que foi anotado nos horários que estão nesta ficha, com o horário por onde se edita. */
export async function anotacoesDosHorarios(clinicaId: number, ags: Pick<Agendamento, 'id' | 'nomePaciente' | 'telefone'>[]): Promise<{ agendamentoId: string; nome: string; notas: string }[]> {
    const todas = await anotacoes(clinicaId)
    return todas.filter(a => a.notas).flatMap(a => { const ag = ags.find(x => aMesma(a, doHorario(x))); return ag ? [{ agendamentoId: ag.id, nome: a.nome, notas: a.notas }] : [] })
}

type Horario = Pick<Agendamento, 'id' | 'nomePaciente' | 'telefone' | 'contatoId'>
/**
 * A alergia de quem está em cada horário: a da ficha dela e a anotada para quem só está na agenda. Horário sem ficha ligada
 * nunca mostra a da dona do número, a não ser que o nome seja o dela. `alergias` null = não deu para ler, e a tela diz.
 * `alergiaDe` = há alergia anotada neste número para um nome que pode ser o dela ("Bia" e "Bia Souza"): a tela manda conferir.
 */
export async function comAlergias<T extends Horario>(clinicaId: number, ags: T[], basico: boolean): Promise<(T & { alergias: string[] | null; alergiaDe: string[] })[]> {
    try {
        const numeros = [...new Set(ags.filter(ag => !ag.contatoId).flatMap(ag => variantesDoNumero(ag.telefone)))], ids = [...new Set(ags.flatMap(ag => ag.contatoId ?? []))]
        const [todas, fichas] = await Promise.all([anotacoes(clinicaId), ids.length || numeros.length ? prisma.contato.findMany({
            where: { clinicaId, OR: [{ id: { in: ids } }, { telefone: { in: numeros } }] }, select: { id: true, nome: true, telefone: true, notas: true, memoriaIA: true }, orderBy: { id: 'asc' },
        }) : []])
        const fichaDe = (ag: T) => fichas.find(f => (ag.contatoId ? f.id === ag.contatoId : mesmoNumero(f.telefone, ag.telefone) && !eDeOutra(ag.nomePaciente, f)))
        // A ficha juntada tem mais de um nome: o que foi anotado para um aparece nos horários do outro.
        const nomes = todas.length && ids.length ? await prisma.agendamento.findMany({ where: { clinicaId, contatoId: { in: ids } }, distinct: ['contatoId', 'nomePaciente', 'telefone'], select: { contatoId: true, nomePaciente: true, telefone: true } }) : []
        const respostas = basico || !fichas.length ? [] : await prisma.fichaPreenchida.findMany({ where: { clinicaId, contatoId: { in: fichas.map(f => f.id) } }, select: { contatoId: true, respostas: true } })
        return ags.map(ag => {
            const f = fichaDe(ag), quem = [doHorario(ag), ...(f ? nomes.filter(n => n.contatoId === f.id).map(doHorario) : [])]
            const perto = todas.filter(a => a.notas && !quem.some(q => aMesma(a, q)) && mesmoNumero(a.telefone, ag.telefone) && podeSerAMesma(a.nome, ag.nomePaciente) && alergiasDa({ notas: a.notas }).length)
            const notas = [f?.notas, ...todas.filter(a => quem.some(q => aMesma(a, q))).map(a => a.notas)].filter(Boolean).join('\n')
            return { ...ag, alergias: alergiasDa({ notas, memoriaIA: basico ? null : f?.memoriaIA }, f ? respostas.filter(r => r.contatoId === f.id) : []), alergiaDe: perto.map(a => a.nome) }
        })
    } catch (err) {
        console.error(`[Calendário] clínica ${clinicaId}: não li as alergias dos horários:`, err)
        return ags.map(ag => ({ ...ag, alergias: null, alergiaDe: [] }))
    }
}
