// ============================================
// CALENDAR — a IARA lendo a agenda e marcando na conversa
// ============================================
// A conta dos horários livres e a trava contra dois no mesmo horário moram em
// lib/agenda: é a mesma conta da página da paciente e do painel.

import type { Agendamento } from '@prisma/client'
import type { DadosClinica, ProfissionalAtivo } from './types'
import { parseFuncionalidades } from './types'
import { prisma } from '@/lib/prisma'
import { idiomaDaPaciente } from './idioma'
import { acharProcedimento, fazEsteProcedimento, mesmoNome, mesmoProcedimento } from '@/lib/aplicativo'
import { abreNoDia, dataExiste, diaNoFuso, fusoValido, instante, minutosDaHora } from '@/lib/agenda/calculo'
import { carregarAgenda, janelasNoPeriodo, tudoOcupado } from '@/lib/agenda/horarios'
import { marcar, type Porta, type Recusa } from '@/lib/agenda/reserva'
import { acharContato, avisarPedidoPerdido, depoisDaConversa, diaDo, textoDoPedido } from '@/lib/agenda/depois'
import { anotarSemSinal, confirmadosSemSinal } from '@/lib/agenda/pendencias'
import { paraPaciente, recusaNaConversa } from '@/lib/agenda/mensagens'
import { feriadoDoDia } from '@/lib/feriados'
import { variantesDoNumero } from '@/lib/telefone'

// ============================================
// O QUE A IARA LÊ ANTES DE RESPONDER
// ============================================

const DIA_CURTO = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' })

/** Horários livres de uma profissional, um dia por linha. */
async function agendaEmTexto(profissionalId: string, dias: number): Promise<string> {
    const a = await carregarAgenda(profissionalId)
    if (!a) return '  Não está atendendo no momento (não ofereça).\n'
    const { fuso } = a.regras
    const hora = (ms: number) => new Date(ms).toLocaleString('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

    if (!a.regras.semana && !a.regras.sabado && !a.regras.domingo) {
        // Clínica que não cadastrou o horário de trabalho: sem "livre" para calcular, vai o que está ocupado.
        const hoje = diaNoFuso(Date.now(), fuso)
        const { ocupacoes, falhou } = await tudoOcupado(a, hoje, diaNoFuso(Date.now() + dias * 86_400_000, fuso))
        const linhas = ocupacoes.filter(o => o.fim > Date.now()).sort((x, y) => x.ini - y.ini).map(o => `  • ${hora(o.ini)} até ${hora(o.fim)}`)
        return `  Horário de trabalho não cadastrado. Já ocupado:\n${linhas.join('\n') || '  nada'}\n${falhou ? AVISO_FORA : ''}`
    }
    const { dias: lista, agendaDeForaFalhou } = await janelasNoPeriodo(a, dias)
    const linhas = lista.map(d => {
        const semana = DIA_CURTO.format(new Date(`${d.data}T12:00:00Z`))
        const doDia = feriadoDoDia(a.regras.feriados, d.data), feriado = doDia?.pergunta ? null : doDia // sem decisão da clínica, é um dia como os outros
        return `  ${d.data} (${semana}${feriado ? `, ${feriado.nacional ? 'feriado' : 'fechado pela clínica'}${feriado.nome ? `: ${feriado.nome}` : ''}` : ''}): ${d.janelas.length ? d.janelas.map(j => `${j.de} às ${j.ate}`).join(', ') : 'sem horário'}`
    })
    return `${linhas.join('\n')}\n${agendaDeForaFalhou ? AVISO_FORA : ''}`
}
const AVISO_FORA = '  (O Google/Apple Agenda não respondeu agora: diga que o horário será conferido pela clínica.)\n'

/** A consulta de hoje cedo que já começou não sai da agenda nem é "o que ela tem marcado". */
const aindaVai = (a: Agendamento, fuso: string) => {
    const min = minutosDaHora(a.horario)
    return min === null || instante(diaDo(a), min, fuso) > Date.now()
}

/** O que esta cliente já tem marcado, inclusive pelo aplicativo. */
async function consultasDela(clinicaId: number, telefone: string, fuso: string): Promise<string> {
    const futuras = (await prisma.agendamento.findMany({
        where: {
            clinicaId, telefone: { in: [telefone, ...variantesDoNumero(telefone)] }, status: { in: ['pendente', 'confirmado'] },
            origem: { not: 'simulador' }, data: { gte: new Date(`${diaNoFuso(Date.now(), fuso)}T00:00:00Z`) },
        },
        include: { profissional: { select: { nome: true } } },
        orderBy: [{ data: 'asc' }, { horario: 'asc' }], take: 15,
    })).filter(f => aindaVai(f, fuso)).slice(0, 5)
    if (!futuras.length) return ''
    const linhas = futuras.map(f => `• [código ${f.id.slice(-8)}] ${f.procedimento}: ${diaDo(f)} às ${f.horario}, com ${f.profissional?.nome || 'a profissional'} — ${f.status === 'confirmado' ? 'confirmado' : 'aguardando a clínica confirmar (não diga que está confirmado)'}`)
    return `📌 ESTA CLIENTE JÁ TEM MARCADO:\n${linhas.join('\n')}\nNão use o marcador [AGENDAR] de novo para estes. Se ela pedir para MUDAR o dia ou a hora de um destes, marque o novo com |TROCA:código no fim, para o antigo sair da agenda. Exemplo: [AGENDAR:${futuras[0].procedimento}|2026-03-10|11:00|60|TROCA:${futuras[0].id.slice(-8)}]\nSe ela quiser MAIS UMA sessão do mesmo procedimento, sem tirar a que já tem, ponha |NOVA no fim. O código é interno: nunca escreva para ela.\n\n`
}

/**
 * Horários livres dos próximos dias e as regras do marcador [AGENDAR].
 * null = a agenda não pôde ser lida (a IARA não oferece horário).
 */
export async function getAgendaContext(
    clinicaId: number,
    clinica: DadosClinica,
    profissionais?: ProfissionalAtivo[],
    telefone?: string,
): Promise<string | null> {
    const multiProf = !!profissionais && profissionais.length > 1
    const tz = fusoValido(clinica.timezone)
    try {
        let texto = `📅 AGENDA REAL (sincronizada)\n`
        texto += `Horário de atendimento da clínica: ${montarHorarios(clinica)}\n`
        texto += `Data/Hora atual: ${formatDateBR(new Date(), tz)} (hoje é ${diaNoFuso(Date.now(), tz)})\n\n`
        if (telefone) texto += await consultasDela(clinicaId, telefone, tz)

        if (multiProf) {
            const dias = profissionais!.length > 4 ? 7 : 14
            const blocos = await Promise.all(profissionais!.map(async p => `🟢 HORÁRIOS LIVRES de ${p.nome} (ID: ${p.id}):\n${await agendaEmTexto(p.id, dias)}`))
            texto += blocos.join('\n')
        } else {
            const unica = profissionais?.[0]?.id
                || (await prisma.profissional.findFirst({ where: { clinicaId, ativo: true }, orderBy: { ordem: 'asc' }, select: { id: true } }))?.id
            if (unica) texto += `🟢 HORÁRIOS LIVRES:\n${await agendaEmTexto(unica, 14)}`
        }

        texto += `\n⚙️ REGRAS DE AGENDAMENTO:\n`
        texto += `- Ofereça SÓ horários que cabem inteiros dentro dos horários livres acima. O intervalo, o almoço e a antecedência mínima já estão descontados.\n`
        texto += `- O procedimento precisa caber: livre das 14:00 às 15:00 não serve para um procedimento de 90 minutos\n`
        texto += `- Data depois da lista acima: diga que vai conferir e pergunte se serve uma data da lista\n`
        texto += `- Ao confirmar agendamento, use EXATAMENTE este formato na sua resposta:\n`
        if (multiProf) {
            texto += `  [AGENDAR:NomeProcedimento|YYYY-MM-DD|HH:MM|DuracaoMinutos|ProfissionalId]\n`
            texto += `  Exemplo: [AGENDAR:Micropigmentação|2026-03-10|11:00|120|abc123]\n`
        } else {
            texto += `  [AGENDAR:NomeProcedimento|YYYY-MM-DD|HH:MM|DuracaoMinutos]\n`
            texto += `  Exemplo: [AGENDAR:Micropigmentação|2026-03-10|11:00|120]\n`
        }
        texto += `- O marcador [AGENDAR:...] será processado internamente — a cliente NÃO verá este marcador\n`
        texto += `- ANTES de agendar, SEMPRE mostre um resumo para a cliente confirmar (procedimento, data, hora, valor)\n`
        texto += `- DEPOIS que a cliente confirmar, inclua o marcador [AGENDAR:...] e envie resumo final com endereço: ${clinica.endereco || '(endereço não cadastrado)'}\n`
        texto += `- Se o horário pedido não está livre, sugira o livre mais próximo\n`
        texto += `- Quando a cliente quer AGENDAR, é FECHAMENTO. Não enrole com sondagem. Pergunte o procedimento, verifique a agenda, mostre resumo e agende.\n`
        return texto
    } catch (err) {
        console.error('[Calendar] Erro ao buscar agenda:', err)
        return null
    }
}

// ============================================
// MARCAR O QUE A IARA COMBINOU
// ============================================

export interface ResultadoAgenda {
    /** O que vai para a cliente, já sem o marcador. */
    texto: string
    criados: Agendamento[]
    recusas: (Recusa & { procedimento: string })[]
}

/** Clínica sem nenhuma profissional: a titular nasce no primeiro agendamento. */
async function criarTitular(clinicaId: number): Promise<string | null> {
    const c = await prisma.clinica.findUnique({
        where: { id: clinicaId },
        select: { nomeDoutora: true, tratamentoDoutora: true, whatsappClinica: true, whatsappDoutora: true, nome: true },
    })
    if (!c) return null
    const linhas = await prisma.$queryRawUnsafe<{ id: string }[]>(
        `INSERT INTO profissionais (
            id, clinica_id, nome, tratamento, whatsapp, is_dono, ativo, ordem, created_at, cursos, redes_sociais_prof, ausencias
        ) VALUES (gen_random_uuid()::text, $1, $2, $3, $4, true, true, 0, NOW(), '[]'::jsonb, '{}'::jsonb, '[]'::jsonb) RETURNING id`,
        clinicaId, c.nomeDoutora || c.nome || 'Dona da Clínica', c.tratamentoDoutora || 'Dra.', c.whatsappDoutora || c.whatsappClinica || null,
    )
    console.log(`[Calendar] titular criada para a clínica ${clinicaId}: ${linhas[0]?.id}`)
    return linhas[0]?.id || null
}

/** A que a IARA escolheu, se for desta clínica; senão a primeira que faz o procedimento. */
async function escolherProfissional(clinicaId: number, pedida: string | null, proc: { profissionalId: string | null; profissionalIds: unknown } | null) {
    const ativas = await prisma.profissional.findMany({ where: { clinicaId, ativo: true }, orderBy: { ordem: 'asc' }, select: { id: true } })
    if (pedida && ativas.some(p => p.id === pedida)) return pedida
    return ativas.find(p => proc && fazEsteProcedimento(proc, p.id))?.id || ativas[0]?.id || criarTitular(clinicaId)
}

/**
 * Lê os marcadores [AGENDAR:...] da resposta e marca de verdade. Se o horário
 * não estiver mais livre, a resposta inteira é trocada: a IA escreveu "está
 * confirmado" antes de saber.
 */
export async function marcarDaResposta(
    clinicaId: number,
    respostaIA: string,
    clinica: DadosClinica,
    nomeCliente: string,
    telefoneCliente = '',
    { origem = 'whatsapp', porta = 'conversa' }: { origem?: 'whatsapp' | 'simulador'; porta?: Porta } = {},
): Promise<ResultadoAgenda> {
    const pedidos = [...respostaIA.matchAll(MARCADOR)].map(m => lerMarcador(m[1]))
    const saida: ResultadoAgenda = { texto: respostaIA, criados: [], recusas: [] }
    if (!pedidos.length) return saida

    const comAgendaDeFora = parseFuncionalidades(clinica.funcionalidades).google_calendar && origem !== 'simulador'
    const esperando: { ag: Agendamento; mudou: boolean }[] = []
    const perdido = async (p: PedidoDaIA) => {
        saida.recusas.push({ ok: false, motivo: 'profissional', sugestoes: [], procedimento: p.procedimento })
        // No painel a doutora vê o erro na hora; na conversa ninguém veria.
        if (porta === 'conversa' && origem !== 'simulador') {
            await avisarPedidoPerdido(clinicaId, { nome: nomeCliente, telefone: telefoneCliente, procedimento: p.procedimento, data: p.data, horario: p.horario })
        }
    }
    let links = ''
    for (const p of pedidos) {
        const { data, horario } = p
        try {
            if (!p.valido) throw new Error('marcador fora do formato')
            const proc = await acharProcedimento(clinicaId, { nome: p.procedimento })
            const nome = proc?.nome || p.procedimento
            const profissionalId = await escolherProfissional(clinicaId, p.profissionalId, proc)
            if (!profissionalId) throw new Error('nenhuma profissional cadastrada')

            const fuso = fusoValido(clinica.timezone)
            const hoje = new Date(`${diaNoFuso(Date.now(), fuso)}T00:00:00Z`)
            const deHojeEmDiante = telefoneCliente ? await prisma.agendamento.findMany({
                where: {
                    clinicaId, telefone: { in: [telefoneCliente, ...variantesDoNumero(telefoneCliente)] },
                    status: { in: ['confirmado', 'pendente'] }, data: { gte: hoje },
                    origem: origem === 'simulador' ? 'simulador' : { not: 'simulador' },
                },
            }) : []
            const dela = deHojeEmDiante.filter(a => aindaVai(a, fuso))

            const igual = dela.find(a => mesmoProcedimento(a.procedimento, nome) && diaDo(a) === data && a.horario === horario && a.profissionalId === profissionalId)
            if (igual) {
                // A IARA repetiu o que já estava marcado. Pedido do aplicativo só a clínica confirma.
                const daClinica = igual.status === 'pendente' && igual.origem === 'link_publico' && porta !== 'painel'
                const ag = igual.status === 'pendente' && !daClinica ? await prisma.agendamento.update({ where: { id: igual.id }, data: { status: 'confirmado' } }) : igual
                saida.criados.push(ag)
                if (daClinica) esperando.push({ ag, mudou: false })
                continue
            }

            // Qual consulta sai? A que a IARA apontou. Sem apontar: a única do mesmo procedimento.
            // Com duas ou mais (sessões de laser), nenhuma: tirar consulta por engano é pior.
            const iguais = dela.filter(a => mesmoNome(a.procedimento, nome))
            const apontada = p.troca ? dela.filter(a => a.id.endsWith(p.troca!)) : []
            // Se a de hoje já começou, ela pode estar atrasada, ter faltado ou ter vindo: só a clínica sabe.
            const comecou = deHojeEmDiante.some(a => !aindaVai(a, fuso) && mesmoNome(a.procedimento, nome))
            const saem = apontada.length === 1 ? apontada : p.nova || comecou ? [] : iguais.length === 1 ? iguais : []
            const outras = !saem.length && !p.nova && (iguais.length > 1 || comecou)
            const deduzi = saem.length > 0 && !apontada.length // sem a IARA apontar: a clínica confere
            // Trocar a hora não aprova o pedido nem paga o sinal.
            const espera = porta === 'conversa' ? saem.find(a => a.status === 'pendente' && a.origem === 'link_publico') : undefined

            const contato = telefoneCliente ? await acharContato(clinicaId, telefoneCliente) : null
            const r = await marcar({
                porta, profissionalId, data, horario, nomePaciente: nomeCliente, telefone: telefoneCliente, procedimento: nome,
                duracao: (porta === 'painel' && p.minutos) || proc?.duracao || p.minutos || 60, // no painel quem disse a duração foi a doutora
                origem: espera ? espera.origem : origem, status: espera ? 'pendente' : 'confirmado',
                pixPago: saem.some(a => a.pixPago), valor: saem[0]?.valor ? Number(saem[0].valor) : null,
                contatoId: contato?.id ?? null, substitui: saem.map(a => a.id),
            })
            if (!r.ok) {
                console.log(`[Calendar] recusado (${r.motivo}): ${nome} em ${data} às ${horario}, clínica ${clinicaId}`)
                if (r.motivo === 'profissional') await perdido({ ...p, procedimento: nome })
                else saida.recusas.push({ ...r, procedimento: nome })
                continue
            }
            saida.criados.push(r.agendamento)
            // Trocar a hora não paga o sinal: o que a clínica confirmou sem receber continua lembrando no horário novo.
            if (!r.agendamento.pixPago && saem.length) await confirmadosSemSinal(clinicaId, saem.map(a => a.id)).then(s => s.size ? anotarSemSinal(r.agendamento) : undefined)
                .catch(err => console.error(`[Calendar] o agendamento ${r.agendamento.id} ficou sem o lembrete do sinal:`, err))
            if (origem !== 'simulador') {
                await depoisDaConversa(r.agendamento, saem, { comAgendaDeFora, naoLeuAgendaDeFora: r.agendaDeForaFalhou, outras, deduzi })
                    .catch(err => console.error(`[Calendar] agendamento ${r.agendamento.id} gravado, mas o que vem depois falhou (pendência no painel):`, err))
            }
            if (espera) { esperando.push({ ag: r.agendamento, mudou: true }); continue }
            const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || process.env.NEXTAUTH_URL || 'https://app.iara.click'
            links += `\n\n📅 *Adicione ao seu calendário:* ${appUrl}/api/calendario/ics?id=${r.agendamento.id}`
        } catch (err) {
            // Não gravou: a cliente não pode receber "está confirmado".
            console.error(`[Calendar] não consegui marcar ${p.procedimento} em ${data} às ${horario} (clínica ${clinicaId}):`, err)
            await perdido(p)
        }
    }

    if (saida.recusas.length || esperando.length) {
        const idioma = origem === 'simulador' ? clinica.idioma : await idiomaDaPaciente(clinicaId, telefoneCliente, clinica.idioma)
        const certos = saida.criados.filter(c => !esperando.some(e => e.ag.id === c.id))
        const pedidosDela = await Promise.all(esperando.map(({ ag, mudou }) => textoDoPedido(ag, mudou).catch(err => {
            console.error(`[Calendar] texto do pedido ${ag.id} falhou, vai o simples:`, err)
            return paraPaciente('pedido', { idioma, nome: ag.nomePaciente, procedimento: ag.procedimento, data: diaDo(ag), horario: ag.horario, duracao: ag.duracao, profissional: clinica.nomeClinica || '' })
        })))
        const resto = recusaNaConversa(idioma, saida.recusas, certos.map(c => ({ procedimento: c.procedimento, data: diaDo(c), horario: c.horario })))
        saida.texto = [resto, ...pedidosDela].filter(Boolean).join('\n\n') + links
    } else {
        saida.texto = respostaIA.replace(MARCADOR, '') + links
    }
    saida.texto = saida.texto.replace(/\n{3,}/g, '\n\n').trim()
    return saida
}

/** Pega também o marcador que a IA esqueceu de fechar: ele nunca pode chegar na paciente. */
const MARCADOR = /\[\s*AGENDAR\s*:([^\]\n]*)\]?/gi

interface PedidoDaIA { valido: boolean; procedimento: string; data: string; horario: string; minutos: number; profissionalId: string | null; troca: string | null; nova: boolean }

/** Aceita o formato pedido e os deslizes comuns da IA (30/12/2026, 15h). */
export function lerMarcador(bruto: string): PedidoDaIA {
    const [nome = '', dia = '', hora = '', min = '', ...resto] = bruto.split('|').map(x => x.trim())
    const br = dia.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    const data = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : dia
    const h = hora.match(/^(\d{1,2})\s*(?::|h)\s*(\d{2})?/i)
    const horario = h ? `${h[1].padStart(2, '0')}:${h[2] || '00'}` : hora
    const troca = resto.map(x => x.match(/^TROCA\s*:\s*([\w-]{6,})/i)?.[1]).find(Boolean) || null
    return {
        valido: !!nome && dataExiste(data) && minutosDaHora(horario) !== null,
        procedimento: nome || 'procedimento', data, horario, minutos: parseInt(min) || 0,
        profissionalId: resto.find(x => x && !/^(TROCA|NOVA)\b/i.test(x)) || null, troca, nova: resto.some(x => /^NOVA$/i.test(x)),
    }
}

export async function processarAgendamentos(
    clinicaId: number, respostaIA: string, clinica: DadosClinica, nomeCliente: string, telefoneCliente?: string,
    origem: 'whatsapp' | 'simulador' = 'whatsapp',
): Promise<string> {
    return (await marcarDaResposta(clinicaId, respostaIA, clinica, nomeCliente, telefoneCliente, { origem })).texto
}

// ============================================
// HELPERS
// ============================================

/** Os horários que a IARA lê no aviso dela. Exportada para a prova. */
export function montarHorarios(clinica: DadosClinica): string {
    const parts: string[] = []

    const abertos = [1, 2, 3, 4, 5].filter(d => abreNoDia(clinica, d)), fechados = [1, 2, 3, 4, 5].filter(d => !abreNoDia(clinica, d))
    const nomes = (dias: number[]) => dias.map(d => ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'][d - 1]).join(', ')
    if (clinica.horarioSemana && abertos.length) {
        parts.push(`${fechados.length ? nomes(abertos) : 'Seg-Sex'}: ${clinica.horarioSemana}`)
    }
    if (fechados.length) parts.push(`${nomes(fechados)}: Não atende`)
    if (clinica.atendeSabado && clinica.horarioSabado) {
        parts.push(`Sáb: ${clinica.horarioSabado}`)
    } else {
        parts.push(`Sáb: Não atende`)
    }
    if (clinica.atendeDomingo && clinica.horarioDomingo) {
        parts.push(`Dom: ${clinica.horarioDomingo}`)
    } else {
        parts.push(`Dom: Não atende`)
    }

    return parts.join(' | ') || 'Não configurado'
}

function formatDateBR(date: Date, tz: string): string {
    try {
        return date.toLocaleString('pt-BR', {
            timeZone: tz,
            weekday: 'short',
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        })
    } catch {
        return date.toISOString()
    }
}
