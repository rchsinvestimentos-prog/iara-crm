import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { dataExiste, horaDosMinutos, minutosDaHora } from '@/lib/agenda/calculo'
import { NAO_OCUPA } from '@/lib/agenda/horarios'
import { acharProcedimento, dinheiro, valorDoSinal } from '@/lib/aplicativo'
import { aReceber, comSinal, DO_SINAL } from '@/lib/agenda/sinal'
import { comAlergias, levarAnotacao } from '@/lib/agenda/anotacoes'
import { primeiroLivre } from '@/lib/agenda/reserva'
import { localeDoIdioma } from '@/lib/engine/idioma'
import { avisarRespostaDaClinica, diaDo, espelharLaFora, trocarDeAgenda } from '@/lib/agenda/depois'
import { anotar, anotarResposta, anotarSemSinal, esquecerResposta, donaDoNumero, jaDisseQueEAMesma, jaDisseQueNaoE, juntarPeloHorario, quemE, separarPeloHorario } from '@/lib/agenda/pendencias'
import { gravarSituacao, impressao, marcar, remarcar, type Pergunta, type Recusa } from '@/lib/agenda/reserva'
import { perguntaDoTempo, tempoDoCadastro } from '@/lib/agenda/tempo-curto'
import { numeroParaGravar } from '@/lib/telefone'
import { ehBasico } from '@/lib/basico'
import { contatoDoHorario, fichaDoTelefone } from '@/lib/contatos'
import { eDeOutra, podeSerAMesma } from '@/lib/nomes'

const NAO_ESPELHOU = 'Salvei aqui, mas não consegui atualizar o Google/Apple Agenda. Confira por lá.'
const FICOU_NA_ANTIGA = 'Salvei, mas o compromisso continua no Google/Apple Agenda da profissional anterior. Apague por lá.'
const NAO_AVISOU = 'Salvei, mas não consegui avisar a paciente pelo WhatsApp. Mande uma mensagem para ela.'
// No acesso básico (lib/basico.ts) a agenda não fala com o Google, a Apple nem o WhatsApp.
const NAO_FOI_LA = 'Salvei aqui. O Google/Apple Agenda não acompanha neste plano: confira por lá.'
const SEM_AVISO = 'Salvei. A paciente ainda não sabe: mande uma mensagem para ela.'
const FICHA_NOVA = 'Marquei e abri a ficha dela em Clientes.'
const SEM_FICHA = 'Marquei, mas não consegui abrir a ficha dela em Clientes. Cadastre por lá, por favor.'
const DE_OUTRA = 'Marquei. Este WhatsApp já está na ficha de {nome} em Clientes: o horário ficou só na agenda, para não misturar as duas.'
const E_DELA = 'Marquei. O horário entrou na ficha de {nome}.'
const NAO_JUNTOU = 'Marquei, mas não consegui juntar com a ficha de {nome}: o horário ficou só na agenda. Junte em Clientes, tocando no nome dela.'
const DE_QUEM = 'Este WhatsApp é de {nome}. É a mesma pessoa?'
const MUDOU_NOVA = 'Salvei e abri a ficha dela em Clientes.'
const MUDOU_SEM_FICHA = 'Salvei, mas não consegui abrir a ficha dela em Clientes. Cadastre por lá, por favor.'
const MUDOU_DE_OUTRA = 'Salvei. Este WhatsApp já está na ficha de {nome} em Clientes: o horário ficou só na agenda, para não misturar as duas.'
const ANOTACAO_FICOU = 'Salvei, mas a anotação dela não acompanhou a mudança. Confira a alergia em Clientes.'
const JA_AVISEI = 'Ela já tinha recebido esta resposta pelo WhatsApp, e não mandei de novo.'
const BLOQUEADA = 'Salvei. Esta paciente está na sua lista de números bloqueados, então não mandei mensagem para ela.'
const profissionalResumo = { select: { id: true, nome: true, especialidade: true } }
const STATUS = ['pendente', 'confirmado', 'realizado', 'cancelado', 'reagendado', 'noshow']

const MUDOU = 'Este agendamento mudou com a tela aberta. Atualizei a lista: confira antes de responder.'
const TELEFONE = 'Confira o WhatsApp: falta ou sobra algum número. Se ela é de outro país, troque o país antes do número.'
const PERGUNTAS: Record<Pergunta['motivo'], string> = {
    passado: 'Este horário já passou.',
    fechado: 'A profissional não atende neste dia.',
    feriado: 'Este dia é feriado, ou foi fechado por você.',
    ausente: 'A profissional está de folga ou de férias neste dia.',
    fora_expediente: 'Este horário fica fora do expediente: vai das {de} às {ate}.',
    almoco: 'Este horário pega o almoço: vai das {de} às {ate}.',
    ocupado: '{nome} já está marcada nesta hora: das {de} às {ate}.',
}
const SINAL = 'Sinal de {valor}: você já recebeu?'
/** O que ela já leu e confirmou. Tela antiga, aberta antes desta versão, manda só `true`: vale para o dia, nunca para dois no mesmo horário. */
const jaAceitou = (c: unknown): string[] => c === true ? ['passado', 'fechado', 'feriado', 'ausente', 'fora_expediente', 'almoco'] : Array.isArray(c) ? c.map(String) : []
const das = (hora: string, duracao: number) => ({ de: hora, ate: horaDosMinutos(((minutosDaHora(hora) ?? 0) + duracao) % 1440) })

/** Vazio = usa o padrão. Zero, negativo ou texto não vira 30 minutos em silêncio. */
const duracaoErrada = (d: unknown) => d !== undefined && d !== null && d !== '' && !(Number(d) >= 1 && Number(d) <= 1440)

function recusou(r: Recusa, hora = '', duracao = 0) {
    if (r.perguntas) {
        const perguntas = r.perguntas.map(p => ({ chave: p.chave, texto: PERGUNTAS[p.motivo], valores: p.com ? { nome: p.com.nome, ...das(p.com.horario, p.com.duracao) } : das(hora, duracao) }))
        return NextResponse.json({ error: 'Confira antes de gravar.', motivo: r.motivo, precisaConfirmar: true, perguntas, sugestoes: r.sugestoes }, { status: 409 })
    }
    if (r.motivo === 'mudou') return NextResponse.json({ error: MUDOU, motivo: r.motivo }, { status: 409 })
    const error = r.motivo === 'ocupado' ? 'Já existe outra consulta neste horário'
        : r.motivo === 'profissional' ? 'Profissional não encontrada ou desligada' : 'Confira a data e o horário'
    return NextResponse.json({ error, motivo: r.motivo, sugestoes: r.sugestoes }, { status: 409 })
}

// GET /api/calendario — Lista agendamentos com filtros
export async function GET(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { searchParams } = new URL(request.url)
        const profissionalId = searchParams.get('profissionalId')
        const status = searchParams.get('status')
        const dataInicio = searchParams.get('dataInicio')
        const dataFim = searchParams.get('dataFim')
        const data = searchParams.get('data') // dia específico
        if (searchParams.get('resumo') === 'receber') return NextResponse.json(await aReceber(clinicaId, profissionalId))
        if (searchParams.get('livre') && profissionalId && data) return NextResponse.json(await primeiroLivre(clinicaId, profissionalId, data, Number(searchParams.get('livre')) || 30))

        // Monta filtros dinâmicos
        const where: Record<string, unknown> = { clinicaId }

        if (profissionalId) where.profissionalId = profissionalId
        if (status) where.status = status

        if (data) {
            // Dia específico
            const dia = new Date(data)
            const proximoDia = new Date(dia)
            proximoDia.setDate(proximoDia.getDate() + 1)
            where.data = { gte: dia, lt: proximoDia }
        } else if (dataInicio || dataFim) {
            const filtroData: Record<string, Date> = {}
            if (dataInicio) filtroData.gte = new Date(dataInicio)
            if (dataFim) filtroData.lte = new Date(dataFim)
            where.data = filtroData
        }

        const agendamentos = await prisma.agendamento.findMany({
            where,
            include: {
                profissional: {
                    select: { id: true, nome: true, especialidade: true, fotoUrl: true }
                }
            },
            orderBy: [{ data: 'asc' }, { horario: 'asc' }]
        })

        return NextResponse.json(await comAlergias(clinicaId, await comSinal(clinicaId, agendamentos), ehBasico(session)))
    } catch (error) {
        console.error('Erro em GET /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao buscar agendamentos' }, { status: 500 })
    }
}

// POST /api/calendario — a clínica marca pelo painel
export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { profissionalId, nomePaciente, telefone, procedimento, procedimentoId, data, horario, duracao, valor, observacao, contatoId, confirmado, mesmaPessoa } = await request.json()
        if (!profissionalId || !nomePaciente || !telefone || !procedimento || !data || !horario) {
            return NextResponse.json({ error: 'Preencha profissional, nome, telefone, procedimento, data e horário' }, { status: 400 })
        }
        const numero = numeroParaGravar(telefone)
        if (!numero) return NextResponse.json({ error: TELEFONE }, { status: 400 })
        if (duracaoErrada(duracao)) return NextResponse.json({ error: 'Confira a duração' }, { status: 400 })
        const daqui = await prisma.profissional.findFirst({
            where: { id: profissionalId, clinicaId },
            select: { id: true, googleCalendarToken: true, appleCalendarEmail: true, clinica: { select: { googleCalendarToken: true, appleCalendarEmail: true } } },
        })
        if (!daqui) return NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })

        const basico = ehBasico(session)
        // Ficha apagada (ou de outra clínica) não trava o horário: vale a que esta clínica tem com o mesmo número e nome.
        let ligada: number | null = null
        if (contatoId) {
            const escolhida = await prisma.contato.findFirst({ where: { id: Number(contatoId) || 0, clinicaId }, select: { id: true } })
            const doNumero = escolhida ? null : await fichaDoTelefone(prisma, clinicaId, numero)
            ligada = escolhida?.id ?? (doNumero && !eDeOutra(nomePaciente, doNumero) ? doNumero.id : null)
        }
        // O número já está na ficha de outro nome: quem sabe se é a mesma pessoa é ela, e antes de gravar. Uma vez por nome e número.
        const doNumero = ligada ? null : await fichaDoTelefone(prisma, clinicaId, numero), outra = doNumero && eDeOutra(nomePaciente, doNumero) ? await donaDoNumero(clinicaId, numero) ?? doNumero : null
        let juntar = false
        if (outra && !eDeOutra(nomePaciente, { ...outra, telefone: numero })) ligada = outra.id
        else if (outra) {
            const sabia = await jaDisseQueEAMesma(clinicaId, nomePaciente, numero) ? true : await jaDisseQueNaoE(clinicaId, nomePaciente, numero) ? false : undefined
            const resposta = typeof mesmaPessoa === 'boolean' ? mesmaPessoa : sabia
            if (resposta === undefined) return NextResponse.json({
                error: 'Confira antes de gravar.', motivo: 'deQuem', precisaConfirmar: true, perguntas: [{ chave: 'deQuem', texto: DE_QUEM, valores: { nome: outra.nome || numero } }],
            }, { status: 409 })
            juntar = resposta
        }

        // Sem duração escolhida por ela, vale a do procedimento: um de 2 h gravado com 30 min deixava o link vender a hora seguinte.
        const minutos = Number(duracao) || (await acharProcedimento(clinicaId, { id: Number(procedimentoId) || null, nome: procedimento }))?.duracao || 30
        const aceitas = jaAceitou(confirmado)
        const curto = perguntaDoTempo(await tempoDoCadastro(clinicaId, { id: Number(procedimentoId) || null, nome: procedimento }), minutos, aceitas)
        if (curto) return NextResponse.json(curto, { status: 409 })
        const r = await marcar({
            porta: 'painel', profissionalId, nomePaciente, telefone: numero, procedimento, data: String(data).slice(0, 10), horario,
            duracao: minutos, valor: valor || null, observacao: observacao || null, contatoId: ligada,
            origem: 'painel', status: 'pendente', aceitas, soDaqui: basico,
        })
        if (!r.ok) return recusou(r, horario, minutos)
        // Quem é marcada na agenda aparece em Clientes e no CRM. A ficha nova nasce em "agendada" e sem conversa: nenhum
        // envio automático a escolhe por causa disso (e a ficha de saúde não sai para horário do painel: FICHA_DA_AGENDA).
        const { ficha, de } = r.agendamento.contatoId ? { ficha: 'ok', de: undefined } : juntar ? { ficha: 'junta', de: outra?.nome || numero } : await contatoDoHorario(prisma, r.agendamento)
        // O horário já está gravado: se a resposta não ficar guardada, ela lê na tela o que faltou, e não "não consegui marcar".
        const junto = ficha !== 'junta' ? null : await juntarPeloHorario(clinicaId, r.agendamento.id).catch(err => { console.error(`[Calendário] agendamento ${r.agendamento.id} não entrou na ficha do número:`, err); return null })
        const juntou = junto && junto !== 'semFicha' ? junto : null
        if (ficha === 'outra' && mesmaPessoa === false) await separarPeloHorario(r.agendamento).catch(err => console.error(`[Calendário] agendamento ${r.agendamento.id}: não guardei que são duas pessoas, e vou perguntar de novo:`, err))
        // Só quem já teve a IARA completa pode ter ligado o Google ou a Apple: sem o aviso, acharia que foi para lá.
        const temOutraAgenda = [daqui, daqui.clinica].some(x => x.googleCalendarToken || x.appleCalendarEmail)
        const fora = r.repetido || basico ? 'ok' : await espelharLaFora(r.agendamento)
        if (fora === 'falhou') await anotar(quemE(r.agendamento), ['naoGravei'])
        const agendamento = await prisma.agendamento.findUniqueOrThrow({ where: { id: r.agendamento.id }, include: { profissional: profissionalResumo } })
        const avisos = [ficha === 'nova' && FICHA_NOVA, fora === 'falhou' && NAO_ESPELHOU, ficha === 'falhou' && SEM_FICHA, ficha === 'outra' && DE_OUTRA, ficha === 'junta' && (juntou ? E_DELA : NAO_JUNTOU), basico && temOutraAgenda && NAO_FOI_LA].filter(Boolean)
        const [pronto] = await comAlergias(clinicaId, await comSinal(clinicaId, [agendamento]), basico)
        return NextResponse.json({
            ...pronto, ...(avisos.length ? { aviso: avisos.join('\n'), fichaDe: de } : {}),
            // A alergia só aparece depois do "sim": antes dele, seria a de outra pessoa. `alergias` null = não deu para ler: a tela manda conferir, em vez de calar.
            ...(juntou ? { juntou: { id: juntou.id, fichaId: juntou.fichaId, nome: agendamento.nomePaciente, fichaDe: juntou.fichaDe, alergias: pronto.alergias } } : {}),
        }, { status: 201 })
    } catch (error) {
        console.error('Erro em POST /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao criar agendamento' }, { status: 500 })
    }
}

// PATCH /api/calendario — a clínica muda, aprova ou desmarca
export async function PATCH(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })

        const { id, status, data, horario, observacao, nomePaciente, telefone, procedimento, procedimentoId, duracao: duracaoDela, profissionalId, resposta, visto, confirmado, sinalPago } = await request.json()
        const basico = ehBasico(session)
        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })
        if (status && !STATUS.includes(status)) return NextResponse.json({ error: 'Situação desconhecida' }, { status: 400 })

        const existente = await prisma.agendamento.findFirst({ where: { id, clinicaId } })
        if (!existente) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })

        // `visto` = o que estava na tela dela. Se a paciente mudou ou desmarcou nesse meio
        // tempo, a clínica olha de novo antes: senão confirma um horário que nunca viu.
        const mudou = () => NextResponse.json({ error: MUDOU }, { status: 409 })
        const agora: Record<string, unknown> = { ...impressao(existente), data: diaDo(existente) }
        if (visto && Object.keys(agora).some(k => visto[k] !== undefined && visto[k] !== agora[k])) return mudou()

        if ((data && !dataExiste(String(data).slice(0, 10))) || (horario && minutosDaHora(horario) === null)) {
            return NextResponse.json({ error: 'Confira a data e o horário' }, { status: 400 })
        }
        if (duracaoErrada(duracaoDela)) return NextResponse.json({ error: 'Confira a duração' }, { status: 400 })
        const outraProf = !!profissionalId && profissionalId !== existente.profissionalId
        if (outraProf && !(await prisma.profissional.findFirst({ where: { id: profissionalId, clinicaId }, select: { id: true } }))) {
            return NextResponse.json({ error: 'Profissional não encontrada' }, { status: 404 })
        }
        const outroTelefone = !!telefone && telefone !== existente.telefone
        const numero = outroTelefone ? numeroParaGravar(telefone) : null
        if (outroTelefone && !numero) return NextResponse.json({ error: TELEFONE }, { status: 400 })

        const outros: Prisma.AgendamentoUncheckedUpdateInput = { updatedAt: new Date() }
        if (status) outros.status = status
        if (observacao !== undefined) outros.observacao = observacao
        if (typeof sinalPago === 'boolean') outros.pixPago = sinalPago
        if (nomePaciente) outros.nomePaciente = nomePaciente
        if (numero) outros.telefone = numero
        // Outro nome ou outro número pode ser outra pessoa: a ficha é procurada de novo, e a de antes não fica ligada a ela.
        // Só o nome corrigido ("Ana" virou "Ana Souza") da dona da ficha não desliga nada.
        const outroNumero = !!numero && numero !== existente.telefone, outroNome = !!nomePaciente && nomePaciente !== existente.nomePaciente
        const dona = outroNome && !outroNumero && existente.contatoId ? await prisma.contato.findFirst({ where: { id: existente.contatoId, clinicaId }, select: { nome: true } }) : null
        const outraPessoa = outroNumero || (outroNome && !(dona && podeSerAMesma(nomePaciente, dona.nome)))
        if (outraPessoa) outros.contatoId = null
        if (procedimento) outros.procedimento = procedimento
        let duracao = Number(duracaoDela) || undefined
        if (procedimento && procedimento !== existente.procedimento) {
            // O preço e a duração guardados eram os do outro procedimento.
            const novo = await acharProcedimento(clinicaId, { nome: procedimento }), preco = Number(novo?.valor)
            outros.valor = preco > 0 ? preco : null
            if (['pendente', 'confirmado'].includes(existente.status)) duracao ??= novo?.duracao || undefined
        }

        // Aprovar ou recusar vale só enquanto o pedido espera: a paciente pode ter
        // desmarcado, ou outra pessoa da clínica ter respondido, com a lista aberta.
        if (resposta) {
            if (!['confirmado', 'cancelado'].includes(status)) return NextResponse.json({ error: 'Situação desconhecida' }, { status: 400 })
            if (existente.status !== 'pendente') return mudou()
        }
        const aceitas = jaAceitou(confirmado), confirmando = existente.status === 'pendente' && status === 'confirmado'
        // Marcado à mão também: quem confirma sem olhar o sinal segura a hora de graça.
        if (status === 'confirmado' && !['confirmado', 'realizado'].includes(existente.status) && !existente.pixPago && sinalPago !== true && !aceitas.includes('sinal')) {
            const c = await prisma.clinica.findUniqueOrThrow({ where: { id: clinicaId }, select: DO_SINAL })
            const sinal = valorDoSinal(await acharProcedimento(clinicaId, { nome: existente.procedimento }), c)
            if (sinal) return NextResponse.json({
                error: 'Confira antes de gravar.', motivo: 'sinal', precisaConfirmar: true,
                perguntas: [{ chave: 'sinal', texto: SINAL, valores: { valor: dinheiro(sinal, c.moeda, localeDoIdioma(c.idioma)) } }],
            }, { status: 409 })
        }

        const vivos = ['pendente', 'confirmado']
        const novoStatus = status || existente.status
        const outroLugar = outraProf || (!!data && String(data).slice(0, 10) !== diaDo(existente))
            || (!!horario && minutosDaHora(horario) !== minutosDaHora(existente.horario))
        // Mudou de lugar, de procedimento ou de duração: o tempo reservado é conferido com o do cadastro. Só na situação, não.
        if (!resposta && vivos.includes(novoStatus) && vivos.includes(existente.status)
            && (outroLugar || (!!procedimento && procedimento !== existente.procedimento) || (!!duracao && duracao !== existente.duracao))) {
            const leva = await tempoDoCadastro(clinicaId, { id: Number(procedimentoId) || null, nome: procedimento || existente.procedimento })
            // Horário antigo de 30 min remarcado sem dizer a duração: vale a do cadastro, se for maior.
            if (!Number(duracaoDela)) duracao = Math.max(duracao ?? existente.duracao, leva) || undefined
            const curto = perguntaDoTempo(leva, duracao ?? existente.duracao, aceitas)
            if (curto) return NextResponse.json(curto, { status: 409 })
        }
        const mudouHora = outroLugar || (!!duracao && duracao !== existente.duracao)
        // Consulta desmarcada que volta para a agenda também precisa achar o horário vazio.
        const voltou = !resposta && vivos.includes(novoStatus) && !vivos.includes(existente.status)
        // Ela disse que o sinal não entrou: fica anotado antes de gravar, para o cartão continuar lembrando.
        const disseQueNao = sinalPago === false || (status === 'confirmado' && existente.status !== 'confirmado' && !existente.pixPago && sinalPago !== true && aceitas.includes('sinal'))
        if (novoStatus === 'confirmado' && disseQueNao) await anotarSemSinal(existente)
        let antes = existente
        if (resposta) {
            const r = await gravarSituacao(existente, { status, updatedAt: new Date(), ...(typeof sinalPago === 'boolean' ? { pixPago: sinalPago } : {}) }, confirmando ? aceitas : null)
            if (!r.ok) return recusou(r)
        } else if (!NAO_OCUPA.includes(novoStatus) && (mudouHora || voltou)) {
            const r = await remarcar('painel', id, {
                data: data ? String(data).slice(0, 10) : diaDo(existente), horario: horario || existente.horario, duracao,
                profissionalId: outraProf ? profissionalId : undefined, aceitas, soDaqui: basico,
            }, outros, existente)
            if (!r.ok) return recusou(r, horario || existente.horario, duracao || existente.duracao)
            antes = r.antes || existente
        } else {
            // Só chega aqui com horário novo a consulta que já saiu da agenda: quem quer remarcar traz de volta antes.
            if (mudouHora) return NextResponse.json({ error: 'Esta consulta está fora da agenda. Mude a situação dela antes de trocar o horário.' }, { status: 409 })
            const r = await gravarSituacao(existente, outros, confirmando ? aceitas : null)
            if (!r.ok) return recusou(r)
        }

        const salvo = await prisma.agendamento.findUniqueOrThrow({ where: { id } })
        const avisos: string[] = []
        const { ficha, de } = outraPessoa ? await contatoDoHorario(prisma, salvo) : { ficha: 'ok', de: undefined }
        if (ficha === 'nova') avisos.push(MUDOU_NOVA)
        if (ficha === 'outra') avisos.push(MUDOU_DE_OUTRA)
        if (ficha === 'falhou') avisos.push(MUDOU_SEM_FICHA)
        // O nome corrigido ou o número trocado é da mesma pessoa: a alergia anotada para ela vai junto.
        if ((outroNumero || outroNome) && podeSerAMesma(salvo.nomePaciente, existente.nomePaciente)) await levarAnotacao(prisma, clinicaId, { nome: existente.nomePaciente, telefone: existente.telefone }, { nome: salvo.nomePaciente, telefone: salvo.telefone })
            .catch(err => { avisos.push(ANOTACAO_FICOU); console.error(`[Calendário] agendamento ${id}: a anotação dela não acompanhou a mudança:`, err) })
        const mudouLaFora = mudouHora || voltou || nomePaciente || numero || procedimento || ['cancelado', 'reagendado'].includes(novoStatus)
        if (mudouLaFora && basico) {
            if (antes.googleEventId) avisos.push(NAO_FOI_LA)
        } else if (mudouLaFora) {
            // Já está gravado: erro no Google/Apple vira aviso, não "não consegui".
            const { fora, sobrou } = await (outraProf ? trocarDeAgenda(antes, salvo) : espelharLaFora(salvo).then(fora => ({ fora, sobrou: false })))
                .catch(err => { console.error(`[Agenda] agendamento ${id} não chegou no Google/Apple:`, err); return { fora: 'falhou' as const, sobrou: false } })
            if (sobrou) { avisos.push(FICOU_NA_ANTIGA); await anotar(quemE(salvo), ['ficouNaAntiga']) }
            if (fora === 'falhou') { avisos.push(NAO_ESPELHOU); await anotar(quemE(salvo), ['naoGravei']) }
        }
        // Pedido que veio do aplicativo: a paciente está esperando a resposta da clínica.
        if (existente.origem === 'link_publico' && existente.status === 'pendente' && ['confirmado', 'cancelado'].includes(novoStatus)) {
            // Desfez e confirmou de novo o mesmo horário: a mensagem já está com ela, e não sai outra vez.
            const resposta = novoStatus === 'confirmado' ? 'confirmado' : 'cancelado'
            const primeira = basico || await anotarResposta(salvo, resposta).catch(err => { console.error(`[Calendário] agendamento ${id}: não sei se já respondi, e não mandei:`, err); return null })
            const avisou = basico ? 'nada' : primeira === null ? 'falhou' : !primeira ? 'repetida' : await avisarRespostaDaClinica(resposta === 'confirmado', salvo)
            if (avisou === 'repetida') avisos.push(JA_AVISEI)
            if (primeira && ['falhou', 'bloqueada'].includes(avisou)) await esquecerResposta(salvo).catch(err => console.error(`[Calendário] agendamento ${id}: a mensagem não saiu e ficou anotada como enviada:`, err))
            if (basico) avisos.push(SEM_AVISO)
            if (avisou === 'bloqueada') avisos.push(BLOQUEADA)
            if (avisou === 'falhou') { avisos.push(NAO_AVISOU); await anotar(quemE(salvo), ['naoAvisei']) }
        }

        const atualizado = await prisma.agendamento.findUniqueOrThrow({ where: { id }, include: { profissional: profissionalResumo } })
        return NextResponse.json({ ...(await comAlergias(clinicaId, await comSinal(clinicaId, [atualizado]), basico))[0], ...(avisos.length ? { aviso: avisos.join('\n'), fichaDe: de } : {}) })
    } catch (error) {
        console.error('Erro em PATCH /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao atualizar agendamento' }, { status: 500 })
    }
}

// DELETE /api/calendario — apagar da agenda (e do Google/Apple)
export async function DELETE(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        const id = new URL(request.url).searchParams.get('id')
        if (!id) return NextResponse.json({ error: 'ID obrigatório' }, { status: 400 })
        const existente = await prisma.agendamento.findFirst({ where: { id, clinicaId } })
        if (!existente) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })

        const basico = ehBasico(session)
        const fora = basico ? (existente.googleEventId ? 'falhou' : 'ok') : await espelharLaFora({ ...existente, status: 'cancelado' })
        await prisma.agendamento.delete({ where: { id } })
        return NextResponse.json({ ok: true, ...(fora === 'falhou' ? { aviso: 'Apaguei daqui, mas o compromisso continua no Google/Apple Agenda. Apague por lá.' } : {}) })
    } catch (error) {
        console.error('Erro em DELETE /api/calendario:', error)
        return NextResponse.json({ error: 'Erro ao remover agendamento' }, { status: 500 })
    }
}
