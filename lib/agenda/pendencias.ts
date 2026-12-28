// ============================================
// AGENDA — o que a clínica precisa resolver à mão
// ============================================
// O WhatsApp caído não pode ser o único jeito de contar que o WhatsApp caiu.
// Toda falha depois da marcação fica gravada aqui e aparece na Agenda e no
// Aplicativo até a clínica tocar em "Já resolvi".
// A tabela fica fora do schema.prisma, como whatsapp_queda: o boot nunca apaga.

import { Prisma, type Agendamento } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * incompleto    — o servidor parou no meio dos avisos.
 * naoAvisei     — a mensagem não saiu para a paciente.
 * naoGravei     — Google/Apple não recebeu.
 * ficouNaAntiga — trocou de profissional e o compromisso continua no Google/Apple da anterior.
 * naoLi         — Google/Apple não respondeu na hora de conferir.
 * clinicaNaoSoube — a paciente mudou ou desmarcou e o aviso não chegou na clínica.
 * outras        — ela já tem outros horários do mesmo procedimento.
 * trocou        — a IARA tirou o horário anterior sem a paciente ter dito qual.
 * naoMarquei    — a IARA combinou e não conseguiu gravar.
 */
export type Falta = 'incompleto' | 'naoAvisei' | 'naoGravei' | 'ficouNaAntiga' | 'naoLi' | 'clinicaNaoSoube' | 'outras' | 'trocou' | 'naoMarquei'

export interface Pendencia {
    id: number; agendamentoId: string | null; faltas: Falta[]; nome: string; telefone: string; procedimento: string; data: string; horario: string
}

let tabelaPronta: Promise<unknown> | null = null
function garantirTabela() {
    tabelaPronta ??= prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS agenda_pendencias (
            id SERIAL PRIMARY KEY,
            clinica_id INTEGER NOT NULL,
            agendamento_id TEXT,
            faltas TEXT NOT NULL,
            nome TEXT NOT NULL, telefone TEXT NOT NULL, procedimento TEXT NOT NULL, data TEXT NOT NULL, horario TEXT NOT NULL,
            criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            resolvida_em TIMESTAMPTZ
        )
    `).catch(err => { tabelaPronta = null; throw err })
    return tabelaPronta
}

type Quem = Omit<Pendencia, 'id' | 'faltas'> & { clinicaId: number }
export const quemE = (ag: Agendamento): Quem => ({
    clinicaId: ag.clinicaId, agendamentoId: ag.id, nome: ag.nomePaciente, telefone: ag.telefone, procedimento: ag.procedimento,
    data: ag.data.toISOString().slice(0, 10), horario: ag.horario,
})

/** Grava a pendência. null = nem isto deu certo (fica no registro do servidor). */
export async function anotar(q: Quem, faltas: Falta[]): Promise<number | null> {
    try {
        await garantirTabela()
        const [linha] = await prisma.$queryRaw<{ id: number }[]>`
            INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario)
            VALUES (${q.clinicaId}, ${q.agendamentoId}, ${faltas.join(',')}, ${q.nome}, ${q.telefone}, ${q.procedimento}, ${q.data}, ${q.horario})
            RETURNING id`
        return linha.id
    } catch (err) {
        console.error(`[Agenda] PENDÊNCIA NÃO GRAVADA (clínica ${q.clinicaId}, agendamento ${q.agendamentoId}, ${faltas.join(',')}):`, err)
        return null
    }
}

/** Anota antes de tentar e só apaga quando deu tudo certo: queda no meio não some. */
export async function acompanhar(ag: Agendamento, fazer: () => Promise<Falta[]>): Promise<void> {
    const id = await anotar(quemE(ag), ['incompleto'])
    const faltas = await fazer()
    if (id === null) { if (faltas.length) await anotar(quemE(ag), faltas); return }
    if (faltas.length) await prisma.$executeRaw`UPDATE agenda_pendencias SET faltas = ${faltas.join(',')} WHERE id = ${id}`
    else await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE id = ${id}`
}

// Os dois minutos são o tempo de os avisos terminarem.
const VISIVEL = Prisma.sql`resolvida_em IS NULL AND (faltas <> 'incompleto' OR criada_em < NOW() - INTERVAL '2 minutes')`

/** Uma linha por horário: três falhas da mesma consulta são um assunto só. */
export async function abertas(clinicaId: number): Promise<Pendencia[]> {
    await garantirTabela()
    const linhas = await prisma.$queryRaw<(Omit<Pendencia, 'faltas'> & { faltas: string })[]>`
        SELECT id, agendamento_id AS "agendamentoId", faltas, nome, telefone, procedimento, data, horario FROM agenda_pendencias
        WHERE clinica_id = ${clinicaId} AND ${VISIVEL}
        ORDER BY id DESC LIMIT 200`
    const juntas = new Map<string, Pendencia>()
    for (const l of linhas) {
        const chave = l.agendamentoId || `sem-${l.id}`, faltas = l.faltas.split(',') as Falta[]
        const nova = juntas.get(chave) // a primeira é a mais recente: vale o dia e a hora dela
        if (nova) nova.faltas = [...new Set([...nova.faltas, ...faltas])]
        else juntas.set(chave, { ...l, faltas })
    }
    return [...juntas.values()]
}

/** Resolve o que ela viu daquele horário. Falha que chegou depois (id maior) continua na lista. */
export async function resolver(clinicaId: number, id: number): Promise<boolean> {
    await garantirTabela()
    return (await prisma.$executeRaw`UPDATE agenda_pendencias SET resolvida_em = NOW()
        WHERE clinica_id = ${clinicaId} AND id <= ${id} AND ${VISIVEL}
        AND (id = ${id} OR agendamento_id = (SELECT agendamento_id FROM agenda_pendencias WHERE id = ${id} AND clinica_id = ${clinicaId}))`) > 0
}
