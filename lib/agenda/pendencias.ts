// ============================================
// AGENDA — o que a clínica precisa resolver à mão
// ============================================
// O WhatsApp caído não pode ser o único jeito de contar que o WhatsApp caiu.
// Toda falha depois da marcação fica gravada aqui e aparece na Agenda e no
// Aplicativo até a clínica tocar em "Já resolvi".
// A tabela fica fora do schema.prisma, como whatsapp_queda: o boot nunca apaga.

import { Prisma, type Agendamento } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { entraNaFicha } from '@/lib/nomes'
import { variantesDoNumero } from '@/lib/telefone'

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
 * fichaDeQuem   — a ficha de anamnese não saiu: o nome do horário não é o da ficha deste número (mãe e filha).
 * deQuemE       — marcou pelo link com o número da ficha de outra pessoa: o horário ficou sem ficha até a clínica dizer quem é.
 * fichaNaoEla   — a ficha de anamnese não saiu, e a clínica já disse que não é a pessoa da ficha deste número.
 * semLigar      — não deu para ligar o horário à ficha, nem para perguntar de quem ele é.
 * semFicha      — a ficha de anamnese não saiu: nenhuma é deste procedimento, nem geral.
 * talvezNaoSaiu — o WhatsApp não respondeu a tempo: a mensagem do acompanhamento pode ter saído ou não.
 * enviando      — o servidor parou enquanto mandava uma mensagem automática.
 */
export type Falta = 'incompleto' | 'naoAvisei' | 'naoGravei' | 'ficouNaAntiga' | 'naoLi' | 'clinicaNaoSoube' | 'outras' | 'trocou' | 'naoMarquei' | 'fichaDeQuem' | 'deQuemE' | 'fichaNaoEla' | 'semLigar' | 'semFicha' | 'talvezNaoSaiu' | 'enviando'

export interface Pendencia {
    id: number; agendamentoId: string | null; faltas: Falta[]; nome: string; telefone: string; procedimento: string; data: string; horario: string
    /** De quem é a ficha que tem este número. */
    fichaDe?: string | null
    /** Como o horário está agora. Vazios se ele não existe mais, ou se nunca foi marcado. */
    status?: string | null; pixPago?: boolean | null
    /** O valor do sinal que ainda não entrou. Só a rota preenche. */
    faltaSinal?: string | null
    semLerSinal?: boolean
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

type Quem = Omit<Pendencia, 'id' | 'faltas' | 'fichaDe' | 'status' | 'pixPago'> & { clinicaId: number }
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
    await fechar(id, faltas)
}

/** O que ficou do caso anotado antes de tentar. Nada = some. */
export async function fechar(id: number, faltas: Falta[]): Promise<void> {
    if (faltas.length) await prisma.$executeRaw`UPDATE agenda_pendencias SET faltas = ${faltas.join(',')} WHERE id = ${id}`
    else await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE id = ${id}`
}

// A pendência guarda o horário de quando a falha aconteceu; o que vale é o que está na agenda agora (`a`), e por isso as duas
// andam juntas em toda leitura. Simulador não entra, e horário apagado vem vazio.
const COM_O_HORARIO = Prisma.sql`agenda_pendencias p LEFT JOIN agendamentos_v2 a ON a.id = p.agendamento_id AND a.clinica_id = p.clinica_id`
const DIA_DE_AGORA = Prisma.sql`COALESCE(to_char(a.data, 'YYYY-MM-DD'), p.data)`
const FORA_DA_AGENDA = Prisma.sql`a.status IN ('cancelado', 'reagendado', 'rejeitado')`
/** De quem é o número: só vale enquanto o horário está no nome e no número da pergunta. */
const SOBRE_A_PESSOA = Prisma.sql`p.faltas IN ('fichaDeQuem', 'fichaNaoEla', 'deQuemE')`
/** Com o horário fora da agenda, não há mais o que fazer nestas. */
const SO_COM_HORARIO: Falta[] = ['outras', 'naoLi', 'fichaDeQuem', 'deQuemE', 'fichaNaoEla', 'semLigar', 'semFicha', 'talvezNaoSaiu', 'enviando']
/** E nestas só se vieram antes de ele sair: a paciente que não soube do cancelamento, e o Google que não apagou, continuam na lista. */
const ATE_SAIR: Falta[] = [...SO_COM_HORARIO, 'incompleto', 'naoAvisei', 'naoGravei']

// Os dois minutos são o tempo de os avisos, ou o envio, terminarem. Ficha que não saiu só interessa até o dia da consulta.
// De quem é o horário só se pergunta enquanto ele vale e está sem ficha. Os 5 segundos são a folga entre os dois relógios.
const VISIVEL = Prisma.sql`p.resolvida_em IS NULL AND (p.faltas NOT IN ('incompleto', 'enviando') OR p.criada_em < NOW() - INTERVAL '2 minutes')
    AND (p.faltas NOT IN ('fichaDeQuem', 'fichaNaoEla', 'semFicha') OR ${DIA_DE_AGORA} >= to_char(NOW() - INTERVAL '1 day', 'YYYY-MM-DD'))
    AND (p.faltas NOT IN ('deQuemE', 'semLigar') OR a.contato_id IS NULL)
    AND (NOT ${SOBRE_A_PESSOA} OR (a.nome_paciente = p.nome AND a.telefone = p.telefone))
    AND (p.agendamento_id IS NULL OR a.id IS NOT NULL OR 'ficouNaAntiga' = ANY(string_to_array(p.faltas, ',')))
    AND NOT COALESCE(${FORA_DA_AGENDA} AND (string_to_array(p.faltas, ',') <@ ${SO_COM_HORARIO}::text[]
        OR (string_to_array(p.faltas, ',') <@ ${ATE_SAIR}::text[] AND p.criada_em < (a.updated_at AT TIME ZONE 'UTC') - INTERVAL '5 seconds')), FALSE)`

/** A mesma ficha que acharContato (./depois) escolhe: a clínica responde sobre a pessoa que ela leu na pergunta. */
export const donaDoNumero = (clinicaId: number, telefone: string) => prisma.contato.findFirst({
    where: { clinicaId, telefone: { in: variantesDoNumero(telefone) } }, orderBy: { ultimoContato: { sort: 'desc', nulls: 'last' } }, select: { id: true, nome: true },
})

/** Uma linha por horário: três falhas da mesma consulta são um assunto só. */
export async function abertas(clinicaId: number): Promise<Pendencia[]> {
    await garantirTabela()
    const linhas = await prisma.$queryRaw<(Omit<Pendencia, 'faltas'> & { faltas: string; saiu: boolean | null })[]>`
        SELECT p.id, p.agendamento_id AS "agendamentoId", p.faltas, COALESCE(a.nome_paciente, p.nome) AS nome, COALESCE(a.telefone, p.telefone) AS telefone,
            COALESCE(a.procedimento, p.procedimento) AS procedimento, ${DIA_DE_AGORA} AS data, COALESCE(a.horario, p.horario) AS horario,
            a.status, a.pix_pago AS "pixPago", ${FORA_DA_AGENDA} AS saiu,
            (SELECT c.nome FROM contatos c WHERE c.id = a.contato_id AND c.clinica_id = a.clinica_id) AS "fichaDe"
        FROM ${COM_O_HORARIO}
        WHERE p.clinica_id = ${clinicaId} AND ${VISIVEL}
        ORDER BY p.id DESC LIMIT 200`
    const juntas = new Map<string, Pendencia>()
    for (const { saiu, ...l } of linhas) {
        const chave = l.agendamentoId || `sem-${l.id}`, faltas = (l.faltas.split(',') as Falta[]).filter(f => !saiu || !SO_COM_HORARIO.includes(f))
        const nova = juntas.get(chave)
        if (nova) nova.faltas = [...new Set([...nova.faltas, ...faltas])]
        else juntas.set(chave, { ...l, faltas })
    }
    // O horário de quem marcou com o número de outra pessoa não tem ficha ligada: a dona é a da ficha deste número.
    for (const p of juntas.values()) if (!p.fichaDe && p.faltas.some(f => f === 'fichaDeQuem' || f === 'deQuemE' || f === 'fichaNaoEla')) p.fichaDe = (await donaDoNumero(clinicaId, p.telefone))?.nome
    return [...juntas.values()]
}

/** Resolve o que ela viu daquele horário. Falha que chegou depois (id maior) continua na lista, e a pergunta de quem é também: essa pede sim ou não. */
export async function resolver(clinicaId: number, id: number): Promise<boolean> {
    await garantirTabela()
    return (await prisma.$executeRaw`UPDATE agenda_pendencias SET resolvida_em = NOW() WHERE id IN (SELECT p.id FROM ${COM_O_HORARIO}
        WHERE p.clinica_id = ${clinicaId} AND p.id <= ${id} AND p.faltas <> 'deQuemE' AND ${VISIVEL}
        AND (p.id = ${id} OR p.agendamento_id = (SELECT agendamento_id FROM agenda_pendencias WHERE id = ${id} AND clinica_id = ${clinicaId})))`) > 0
}

// ─── Acompanhamento: a ficha que não saiu ───────────────────────────────────
// A varredura passa pelo mesmo horário várias vezes: uma pendência só, e quem tocou em "Já resolvi" não a vê de novo.

/** Lança se não gravar: sem isto, ninguém saberia que a ficha não saiu. */
export async function anotarUmaVez(q: Quem, falta: Falta): Promise<void> {
    await garantirTabela()
    await prisma.$executeRaw`
        INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario)
        SELECT ${q.clinicaId}, ${q.agendamentoId}, ${falta}, ${q.nome}, ${q.telefone}, ${q.procedimento}, ${q.data}, ${q.horario}
        WHERE NOT EXISTS (SELECT 1 FROM agenda_pendencias WHERE clinica_id = ${q.clinicaId} AND agendamento_id = ${q.agendamentoId}
                          AND faltas = ${falta} AND data = ${q.data} AND horario = ${q.horario} AND nome = ${q.nome} AND telefone = ${q.telefone})`
}

/** Saiu depois de o WhatsApp ter recusado: some o aviso. Apaga, e não resolve: outra recusa deste horário tem de aparecer. */
export async function mensagemSaiu(clinicaId: number, agendamentoId: string): Promise<void> {
    await garantirTabela()
    await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${clinicaId} AND agendamento_id = ${agendamentoId} AND faltas = 'naoAvisei'`
}

/** A ficha saiu: some o aviso de que ela não tinha saído. */
export async function fichaSaiu(clinicaId: number, agendamentoId: string): Promise<void> {
    await garantirTabela()
    await prisma.$executeRaw`UPDATE agenda_pendencias SET resolvida_em = NOW()
        WHERE clinica_id = ${clinicaId} AND agendamento_id = ${agendamentoId} AND faltas IN ('fichaDeQuem', 'fichaNaoEla', 'semFicha') AND resolvida_em IS NULL`
}

// O "sim" fica guardado nesta tabela, em linhas já resolvidas: "mesmaPessoa,<a pergunta que ele respondeu>" e, para cada
// horário que ele ligou, "ligouPelaResposta,<número da ficha>". É por elas que o "Desfazer" sabe o que soltar.
const DISSE_SIM = Prisma.sql`(faltas = 'mesmaPessoa' OR faltas LIKE 'mesmaPessoa,%')`

/** Os horários deste nome, neste número, que estão sem ficha entram na ficha, e cada um fica anotado. Os dois juntos, ou nenhum. */
const ligar = (db: Pick<Prisma.TransactionClient, '$executeRaw'>, clinicaId: number, nome: string, telefone: string, fichaId: number, seDisse = Prisma.empty) => db.$executeRaw`
    WITH ligados AS (
        UPDATE agendamentos_v2 SET contato_id = ${fichaId}::int, updated_at = NOW()
        WHERE clinica_id = ${clinicaId} AND nome_paciente = ${nome} AND telefone = ${telefone} AND contato_id IS NULL AND origem <> 'simulador' ${seDisse}
        RETURNING id, procedimento, data, horario)
    INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario, resolvida_em)
    SELECT ${clinicaId}, id, 'ligouPelaResposta,' || ${fichaId}::int, ${nome}, ${telefone}, procedimento, to_char(data, 'YYYY-MM-DD'), horario, NOW() FROM ligados`

/** Horário novo de quem a clínica já disse que é a pessoa da ficha. */
export async function ligarPelaResposta(ag: Agendamento, fichaId: number): Promise<void> {
    await garantirTabela()
    // Se ela desfez o "sim" neste instante, não liga.
    await ligar(prisma, ag.clinicaId, ag.nomePaciente, ag.telefone, fichaId, Prisma.sql`AND EXISTS (SELECT 1 FROM agenda_pendencias p
        WHERE p.clinica_id = ${ag.clinicaId} AND p.nome = ${ag.nomePaciente} AND p.telefone = ${ag.telefone} AND ${DISSE_SIM})`)
}

/** De quem a clínica está respondendo: a pergunta ainda aberta do horário desta pendência. */
async function perguntaAberta(clinicaId: number, id: number, faltas: Falta[]) {
    await garantirTabela()
    return (await prisma.$queryRaw<{ id: number; nome: string; telefone: string; data: string; horario: string; faltas: Falta }[]>`
        SELECT p.id, p.nome, p.telefone, ${DIA_DE_AGORA} AS data, COALESCE(a.horario, p.horario) AS horario, p.faltas FROM ${COM_O_HORARIO}
        WHERE p.clinica_id = ${clinicaId} AND p.faltas IN (${Prisma.join(faltas)}) AND p.resolvida_em IS NULL
          AND p.agendamento_id = (SELECT agendamento_id FROM agenda_pendencias WHERE id = ${id} AND clinica_id = ${clinicaId})
        ORDER BY (p.nome = a.nome_paciente AND p.telefone = a.telefone) DESC NULLS LAST, (p.faltas = 'fichaDeQuem') DESC, p.id DESC LIMIT 1`)[0]
}

/**
 * A clínica disse que este nome e o da ficha do número são a mesma pessoa: os horários dela que estão sem ficha entram na
 * ficha. Vale também para os próximos. null = a pendência não existe mais; 'semFicha' = a ficha do número sumiu, e a pergunta continua. `esperava` = a ficha de anamnese estava parada por isto.
 */
export async function dizerQueEAMesma(clinicaId: number, id: number): Promise<{ id: number; data: string; horario: string; esperava: boolean } | 'semFicha' | null> {
    const dela = await perguntaAberta(clinicaId, id, ['fichaDeQuem', 'deQuemE'])
    if (!dela) return null
    const ficha = await donaDoNumero(clinicaId, dela.telefone)
    if (!ficha) return 'semFicha'
    // Fecha a pergunta primeiro: quem respondeu "Não" neste instante já fechou, e aí nada entra na ficha. Juntos: se um não gravar, ela continua aberta.
    const valeu = await prisma.$transaction(async tx => {
        const fechou = await tx.$executeRaw`UPDATE agenda_pendencias SET faltas = 'mesmaPessoa,' || faltas, resolvida_em = NOW()
            WHERE clinica_id = ${clinicaId} AND nome = ${dela.nome} AND telefone = ${dela.telefone} AND faltas IN ('fichaDeQuem', 'deQuemE') AND resolvida_em IS NULL`
        if (fechou) await ligar(tx, clinicaId, dela.nome, dela.telefone, ficha.id)
        return fechou > 0
    })
    if (!valeu) return null
    return { id: dela.id, data: dela.data, horario: dela.horario, esperava: dela.faltas === 'fichaDeQuem' }
}

/**
 * A mesma resposta, dada sem haver pergunta aberta: na hora de marcar à mão, ou depois, na ficha de quem só está na agenda.
 * Vale também por cima de um "não" de antes. null = o horário não existe; 'semFicha' = o número não está em ficha nenhuma.
 */
export async function juntarPeloHorario(clinicaId: number, agendamentoId: string): Promise<{ id: number; fichaId: number; fichaDe: string | null } | 'semFicha' | null> {
    await garantirTabela()
    const ag = await prisma.agendamento.findFirst({ where: { id: agendamentoId, clinicaId, origem: { not: 'simulador' } } })
    if (!ag) return null
    const ficha = await donaDoNumero(clinicaId, ag.telefone), q = quemE(ag)
    if (!ficha) return 'semFicha'
    const id = await prisma.$transaction(async tx => {
        const mudou = await tx.$queryRaw<{ id: number }[]>`UPDATE agenda_pendencias
            SET faltas = 'mesmaPessoa,' || CASE faltas WHEN 'fichaNaoEla' THEN 'fichaDeQuem' ELSE faltas END, resolvida_em = NOW()
            WHERE clinica_id = ${clinicaId} AND nome = ${q.nome} AND telefone = ${q.telefone} AND faltas IN ('fichaDeQuem', 'deQuemE', 'fichaNaoEla') RETURNING id`
        const [linha] = mudou.length ? mudou : await tx.$queryRaw<{ id: number }[]>`
            INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario, resolvida_em)
            VALUES (${clinicaId}, ${q.agendamentoId}, 'mesmaPessoa,deQuemE', ${q.nome}, ${q.telefone}, ${q.procedimento}, ${q.data}, ${q.horario}, NOW()) RETURNING id`
        await ligar(tx, clinicaId, q.nome, q.telefone, ficha.id)
        return linha.id
    })
    return { id, fichaId: ficha.id, fichaDe: ficha.nome }
}

/** "Não, é outra pessoa", na hora de marcar: fica guardado, e a pergunta não volta para este nome neste número. */
export async function separarPeloHorario(ag: Agendamento): Promise<void> {
    await garantirTabela()
    const q = quemE(ag)
    await prisma.$executeRaw`INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario, resolvida_em)
        VALUES (${q.clinicaId}, ${q.agendamentoId}, 'deQuemE', ${q.nome}, ${q.telefone}, ${q.procedimento}, ${q.data}, ${q.horario}, NOW())`
}

export type Respondida = { id: number; nome: string; fichaDe: string | null }

/** Os "sim" da última semana, um por nome e número. */
export async function respondidas(clinicaId: number): Promise<Respondida[]> {
    await garantirTabela()
    const linhas = await prisma.$queryRaw<{ id: number; nome: string; telefone: string }[]>`
        SELECT MAX(id) AS id, nome, telefone FROM agenda_pendencias
        WHERE clinica_id = ${clinicaId} AND faltas LIKE 'mesmaPessoa,%' AND resolvida_em > NOW() - INTERVAL '7 days'
        GROUP BY nome, telefone ORDER BY 1 DESC LIMIT 50`
    return Promise.all(linhas.map(async ({ telefone, ...l }) => ({ ...l, fichaDe: (await donaDoNumero(clinicaId, telefone))?.nome ?? null })))
}

/**
 * Desfaz o "sim": solta só os horários que ele ligou e que ainda estão naquela ficha (o que foi corrigido para o nome da dona
 * dela fica), e a pergunta volta. Ficha de anamnese respondida depois dele não é movida nem apagada: `respondida` avisa a
 * clínica. `saiu` = o link da ficha já foi, e quem responder por ele cai na mesma ficha. null = não há "sim" para desfazer.
 */
export async function desfazerAMesma(clinicaId: number, id: number): Promise<{ respondida: boolean; saiu: boolean } | null> {
    await garantirTabela()
    const [sim] = await prisma.$queryRaw<{ nome: string; telefone: string; desde: Date }[]>`
        SELECT s.nome, s.telefone, MIN(t.resolvida_em) AS desde FROM agenda_pendencias s
        JOIN agenda_pendencias t ON t.clinica_id = s.clinica_id AND t.nome = s.nome AND t.telefone = s.telefone AND t.faltas LIKE 'mesmaPessoa,%'
        WHERE s.id = ${id} AND s.clinica_id = ${clinicaId} AND s.faltas LIKE 'mesmaPessoa,%' GROUP BY 1, 2`
    if (!sim) return null
    const dele = Prisma.sql`clinica_id = ${clinicaId} AND nome = ${sim.nome} AND telefone = ${sim.telefone}`
    const ligou = await prisma.$queryRaw<{ linha: number; ag: string; nome: string; contato: number }[]>`
        SELECT p.id AS linha, a.id AS ag, a.nome_paciente AS nome, a.contato_id AS contato FROM agenda_pendencias p
        JOIN agendamentos_v2 a ON a.id = p.agendamento_id AND a.clinica_id = p.clinica_id AND p.faltas = 'ligouPelaResposta,' || a.contato_id
        WHERE p.clinica_id = ${clinicaId} AND p.nome = ${sim.nome} AND p.telefone = ${sim.telefone}`
    const fichas = await prisma.contato.findMany({ where: { clinicaId, OR: [{ id: { in: ligou.map(l => l.contato) } }, { telefone: { in: variantesDoNumero(sim.telefone) } }] }, select: { id: true, nome: true, telefone: true } })
    const soltar = ligou.filter(l => { const f = fichas.find(x => x.id === l.contato); return !f || !entraNaFicha(l.nome, f) }).map(l => l.ag)
    const respondida = !!(await prisma.fichaPreenchida.findFirst({ where: { clinicaId, contatoId: { in: fichas.map(f => f.id) }, dataAssinatura: { gte: sim.desde } }, select: { id: true } }))
    const clinica = await prisma.clinica.findUnique({ where: { id: clinicaId }, select: { configuracoes: true } })
    const comLink = (clinica?.configuracoes as { lembretesAnamnese?: unknown } | null)?.lembretesAnamnese, foram = Array.isArray(comLink) ? comLink.map(String) : []
    const perguntas = await prisma.$queryRaw<{ ag: string }[]>`SELECT agendamento_id AS ag FROM agenda_pendencias WHERE ${dele} AND faltas LIKE 'mesmaPessoa,%'`
    const saiu = [...soltar, ...perguntas.map(p => p.ag)].some(ag => foram.includes(ag))
    await prisma.$transaction([
        prisma.agendamento.updateMany({ where: { clinicaId, id: { in: soltar }, contatoId: { in: ligou.map(l => l.contato) } }, data: { contatoId: null } }),
        prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE ${dele} AND (faltas = 'mesmaPessoa' OR faltas LIKE 'ligouPelaResposta,%')`,
        // "A ficha não saiu" deixou de ser verdade para quem já recebeu o link: volta só a pergunta de quem é.
        prisma.$executeRaw`UPDATE agenda_pendencias SET resolvida_em = NULL, faltas = CASE WHEN agendamento_id = ANY(${foram}::text[]) THEN 'deQuemE' ELSE split_part(faltas, ',', 2) END
            WHERE ${dele} AND faltas LIKE 'mesmaPessoa,%'`,
    ])
    return { respondida, saiu }
}

/** A clínica disse que não é: o horário fica como está, e a pergunta não volta para este nome neste número. A ficha que esperava a resposta continua sem sair, e isso ela ainda vê. */
export async function dizerQueNaoE(clinicaId: number, id: number): Promise<boolean> {
    const dela = await perguntaAberta(clinicaId, id, ['fichaDeQuem', 'deQuemE'])
    return !!dela && (await prisma.$executeRaw`UPDATE agenda_pendencias
        SET faltas = CASE faltas WHEN 'fichaDeQuem' THEN 'fichaNaoEla' ELSE faltas END, resolvida_em = CASE faltas WHEN 'fichaDeQuem' THEN NULL ELSE NOW() END
        WHERE clinica_id = ${clinicaId} AND nome = ${dela.nome} AND telefone = ${dela.telefone} AND faltas IN ('fichaDeQuem', 'deQuemE') AND resolvida_em IS NULL`) > 0
}

/** A clínica já disse que este nome, neste número, não é a pessoa da ficha? */
export async function jaDisseQueNaoE(clinicaId: number, nome: string, telefone: string): Promise<boolean> {
    await garantirTabela()
    return (await prisma.$queryRaw<unknown[]>`SELECT 1 FROM agenda_pendencias
        WHERE clinica_id = ${clinicaId} AND nome = ${nome} AND telefone = ${telefone} AND (faltas = 'fichaNaoEla' OR (faltas = 'deQuemE' AND resolvida_em IS NOT NULL)) LIMIT 1`).length > 0
}

/** Pergunta à clínica de quem é este horário, se ela ainda não respondeu sobre este nome neste número. */
export async function perguntarDeQuemE(q: Quem): Promise<void> {
    if (!(await jaDisseQueNaoE(q.clinicaId, q.nome, q.telefone))) await anotarUmaVez(q, 'deQuemE')
}

/** A clínica já disse que este nome, neste número, é a pessoa da ficha? */
export async function jaDisseQueEAMesma(clinicaId: number, nome: string, telefone: string): Promise<boolean> {
    await garantirTabela()
    return (await prisma.$queryRaw<unknown[]>`SELECT 1 FROM agenda_pendencias
        WHERE clinica_id = ${clinicaId} AND ${DISSE_SIM} AND nome = ${nome} AND telefone = ${telefone} LIMIT 1`).length > 0
}

// ─── Sinal: a clínica confirmou sem ter recebido ────────────────────────────
// Horário antigo confirmado não diz se o sinal entrou: o painel não guardava. Só a resposta dela, em linhas já resolvidas
// ("semSinal"), deixa um horário confirmado com "Sinal pendente".

/** Lança se não gravar: sem isto o horário ficaria confirmado e ninguém lembraria do sinal. */
export async function anotarSemSinal(ag: Agendamento): Promise<void> {
    await garantirTabela()
    const q = quemE(ag)
    await prisma.$executeRaw`
        INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario, resolvida_em)
        SELECT ${q.clinicaId}, ${q.agendamentoId}, 'semSinal', ${q.nome}, ${q.telefone}, ${q.procedimento}, ${q.data}, ${q.horario}, NOW()
        WHERE NOT EXISTS (SELECT 1 FROM agenda_pendencias WHERE clinica_id = ${q.clinicaId} AND agendamento_id = ${q.agendamentoId} AND faltas = 'semSinal')`
}

// ─── A resposta que a paciente já recebeu ──────────────────────────────────
// Linhas já resolvidas ("avisouConfirmado", "avisouCancelado"), com o dia e a hora que ela leu. Só a última resposta fica.

const AVISOU = Prisma.sql`faltas IN ('avisouConfirmado', 'avisouCancelado')`

/** Antes de mandar. false = ela já recebeu esta mesma resposta, deste dia e desta hora. Dois toques ao mesmo tempo: um só grava. */
export async function anotarResposta(ag: Agendamento, resposta: 'confirmado' | 'cancelado'): Promise<boolean> {
    await garantirTabela()
    const q = quemE(ag), falta = resposta === 'confirmado' ? 'avisouConfirmado' : 'avisouCancelado'
    return prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resposta ${ag.id}`}))`
        const [ja] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM agenda_pendencias WHERE clinica_id = ${q.clinicaId} AND agendamento_id = ${q.agendamentoId} AND faltas = ${falta} AND data = ${q.data} AND horario = ${q.horario} LIMIT 1`
        if (ja) return false
        await tx.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${q.clinicaId} AND agendamento_id = ${q.agendamentoId} AND ${AVISOU}`
        await tx.$executeRaw`INSERT INTO agenda_pendencias (clinica_id, agendamento_id, faltas, nome, telefone, procedimento, data, horario, resolvida_em)
            VALUES (${q.clinicaId}, ${q.agendamentoId}, ${falta}, ${q.nome}, ${q.telefone}, ${q.procedimento}, ${q.data}, ${q.horario}, NOW())`
        return true
    })
}

/** A mensagem não saiu: na próxima vez ela tenta de novo. */
export async function esquecerResposta(ag: Agendamento): Promise<void> {
    await prisma.$executeRaw`DELETE FROM agenda_pendencias WHERE clinica_id = ${ag.clinicaId} AND agendamento_id = ${ag.id} AND ${AVISOU}`
}

/** Destes horários, os que ela confirmou sem receber. */
export async function confirmadosSemSinal(clinicaId: number, ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set()
    await garantirTabela()
    return new Set((await prisma.$queryRaw<{ id: string }[]>`SELECT agendamento_id AS id FROM agenda_pendencias
        WHERE clinica_id = ${clinicaId} AND faltas = 'semSinal' AND agendamento_id = ANY(${ids}::text[])`).map(l => l.id))
}
