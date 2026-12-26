import { prisma } from '@/lib/prisma'
import { sendText } from '@/lib/engine/sender'
import { avisarUmaVez } from '@/lib/engine/aviso-unico'
import { agoraNaClinica } from '@/lib/engine/horarios'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { numeroParaWhatsapp } from '@/lib/telefone'
import { ehInstanciaOficial } from '@/lib/whatsapp-oficial'
import type { DadosClinica } from '@/lib/engine/types'

/**
 * Convite para clientes sumidas (tela Contatos → "clientes sumiram").
 *
 * A tela gravava a mensagem e o prazo, mas nada enviava. Só envia para a
 * clínica que LIGOU o envio automático na tela: quem salvou o texto antes de
 * esse botão existir não sabia que ele viraria mensagem para as clientes.
 */

/** Muitos convites iguais no mesmo dia fazem o WhatsApp derrubar o número. */
export const MAXIMO_POR_DIA = 10
/** A mesma cliente não recebe outro convite antes disso. */
const HORAS_ENTRE_CONVITES = 90 * 24
/** Quem recebeu qualquer mensagem da clínica há pouco não recebe convite por cima. */
const DIAS_DE_DESCANSO = 15

export type ConfigSumidas = { dias: number; mensagem: string }

/** null = desligado. A tela grava dentro de configuracoes.configuracoes. */
export function lerConfigSumidas(configuracoes: unknown): ConfigSumidas | null {
    const c = (configuracoes as { configuracoes?: Record<string, unknown> } | null)?.configuracoes
    if (!c || c.sumidosEnvioAutomatico !== true) return null
    const mensagem = typeof c.mensagemSumidos === 'string' ? c.mensagemSumidos.trim() : ''
    if (!mensagem) return null
    const dias = Number(c.sumidosDias)
    return { dias: Number.isFinite(dias) && dias >= 30 ? Math.floor(dias) : 30, mensagem }
}

export function montarConvite(mensagem: string, nome: string | null, nomeClinica: string | null): string {
    const primeiro = (nome || '').trim().split(/\s+/)[0] || ''
    // Contato sem nome fica gravado como o próprio número ou "Cliente".
    const temNome = /\p{L}/u.test(primeiro) && !/^cliente$/i.test(primeiro)
    return mensagem
        .replace(/[ \t]*\{nome\}/gi, trecho => (temNome ? trecho.replace(/\{nome\}/i, () => primeiro) : ''))
        .replace(/\{clinica\}/gi, () => nomeClinica || 'clínica')
        .trim()
}

/**
 * O WhatsApp da clínica está conectado? Quem grava isso é o aviso de conexão,
 * em instancias_clinica. Clínica do fluxo antigo não tem linha lá: a própria
 * tela de Conexões trata como conectada, aqui também.
 */
async function conectado(clinicaId: number, instancia: string): Promise<boolean> {
    const linhas = await prisma.$queryRaw<{ status_conexao: string | null }[]>`
        SELECT status_conexao FROM instancias_clinica
        WHERE user_id = ${clinicaId} AND evolution_instance = ${instancia} LIMIT 1
    `
    return linhas.length === 0 || linhas[0].status_conexao === 'conectado'
}

/** Uma rodada: no máximo UM convite por clínica. Chamado a cada 15 minutos. */
export async function convidarSumidas(): Promise<{ enviados: number; erros: number }> {
    const clinicas = await prisma.clinica.findMany({
        where: { status: 'ativo', evolutionInstance: { not: null } },
        select: {
            id: true, nomeClinica: true, evolutionInstance: true, evolutionApikey: true,
            configuracoes: true, blacklist: true, timezone: true, whatsappDoutora: true,
        },
    })

    let enviados = 0
    let erros = 0

    for (const clinica of clinicas) {
        const config = lerConfigSumidas(clinica.configuracoes)
        if (!config) continue
        const instancia = clinica.evolutionInstance!
        // Pelo número oficial a Meta só aceita modelo aprovado depois de 24h.
        if (ehInstanciaOficial(instancia)) {
            console.warn(`[Sumidas] clínica ${clinica.id} ligou o convite, mas usa o número oficial da Meta: não envia`)
            continue
        }
        const { hora } = agoraNaClinica(clinica as unknown as DadosClinica)
        if (hora < 9 || hora >= 20) continue

        try {
            if (!(await conectado(clinica.id, instancia))) {
                console.warn(`[Sumidas] clínica ${clinica.id} ligou o convite, mas o WhatsApp está desconectado`)
                continue
            }
            const [{ hoje }] = await prisma.$queryRaw<{ hoje: number }[]>`
                SELECT COUNT(*)::int AS hoje FROM historico_conversas
                WHERE user_id = ${clinica.id} AND origem = 'convite_sumida'
                  AND created_at > NOW() - INTERVAL '20 hours'
            `
            if (hoje >= MAXIMO_POR_DIA) continue

            // A mesma pessoa aparece com e sem 55, com e sem o nono dígito:
            // tudo compara pelos 8 últimos números. Na dúvida, não manda.
            // A ordem é sorteada para um número que falha não travar a fila.
            const sumidas = await prisma.$queryRaw<{ nome: string | null; telefone: string; noHistorico: string | null }[]>`
                WITH pessoas AS (
                    SELECT c.*, RIGHT(REGEXP_REPLACE(c.numero_whatsapp, '\\D', '', 'g'), 8) AS fim
                    FROM contatos c WHERE c.clinica_id = ${clinica.id}
                )
                SELECT c.nome, c.numero_whatsapp AS telefone, (
                    SELECT h.telefone_cliente FROM historico_conversas h
                    WHERE h.user_id = c.clinica_id AND RIGHT(REGEXP_REPLACE(h.telefone_cliente, '\\D', '', 'g'), 8) = c.fim
                    ORDER BY h.created_at DESC LIMIT 1
                ) AS "noHistorico"
                FROM pessoas c
                WHERE c.ultimo_contato < NOW() - ${config.dias}::int * INTERVAL '1 day'
                  AND LENGTH(REGEXP_REPLACE(c.numero_whatsapp, '\\D', '', 'g')) >= 10
                  AND c.fim <> RIGHT(REGEXP_REPLACE(${clinica.whatsappDoutora || ''}, '\\D', '', 'g'), 8)
                  AND NOT EXISTS (
                        SELECT 1 FROM pessoas p WHERE p.fim = c.fim AND (
                            p.etapa = 'bloqueado' OR p.ia_pausada
                            OR p.ultimo_contato >= NOW() - ${config.dias}::int * INTERVAL '1 day'
                            OR (p.retorno_data IS NOT NULL AND COALESCE(p.retorno_enviado, false) = false))
                  )
                  AND NOT EXISTS (
                        SELECT 1 FROM agendamentos_v2 a
                        WHERE a.clinica_id = c.clinica_id
                          AND a.status NOT IN ('cancelado', 'noshow')
                          AND a.data > NOW() - ${config.dias}::int * INTERVAL '1 day'
                          AND (a.contato_id = c.id OR RIGHT(REGEXP_REPLACE(a.telefone, '\\D', '', 'g'), 8) = c.fim)
                  )
                  AND NOT EXISTS (
                        SELECT 1 FROM historico_conversas h
                        WHERE h.user_id = c.clinica_id
                          AND RIGHT(REGEXP_REPLACE(h.telefone_cliente, '\\D', '', 'g'), 8) = c.fim
                          AND (h.created_at > NOW() - ${DIAS_DE_DESCANSO}::int * INTERVAL '1 day'
                               OR (h.origem = 'convite_sumida'
                                   AND h.created_at > NOW() - ${HORAS_ENTRE_CONVITES}::int * INTERVAL '1 hour'))
                  )
                ORDER BY RANDOM()
                LIMIT 60
            `

            const escolhida = sumidas.find(s => !numeroBloqueado(clinica, numeroParaWhatsapp(s.telefone)))
            if (!escolhida) continue
            const texto = montarConvite(config.mensagem, escolhida.nome, clinica.nomeClinica)
            const r = await avisarUmaVez({
                // Mesmo número da conversa: a IARA precisa ver o convite quando ela responder.
                clinicaId: clinica.id, telefone: escolhida.noHistorico || numeroParaWhatsapp(escolhida.telefone), nome: escolhida.nome,
                tipo: 'convite_sumida', texto, horas: HORAS_ENTRE_CONVITES,
                enviar: () => sendText({ instancia, telefone: escolhida.telefone, apikey: clinica.evolutionApikey || undefined }, texto),
            })
            if (r === 'enviado') enviados++
            else if (r === 'falhou') erros++
        } catch (err) {
            console.error(`[Sumidas] ❌ clínica ${clinica.id}`, err)
            erros++
        }
    }

    if (enviados || erros) console.log(`[Sumidas] ${enviados} convites | ${erros} erros`)
    return { enviados, erros }
}
