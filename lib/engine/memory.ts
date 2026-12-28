// ============================================
// MEMÓRIA — Lembranças da Cliente
// ============================================
// Guarda o que sabemos sobre cada cliente: procedimentos feitos,
// resumo geral, preferências. Usado pra personalizar as conversas.
//
// TABELA: memoria_clientes (user_id + telefone_cliente)

import { prisma } from '@/lib/prisma'
import type { MemoriaCliente } from './types'
import { numeroParaWhatsapp } from '@/lib/telefone'

/**
 * Buscar memória de uma cliente específica.
 */
export async function getClientMemory(
    clinicaId: number,
    telefone: string
): Promise<MemoriaCliente | null> {
    try {
        // 1. Tentar carregar os dados reais do Contato do CRM (tabela contatos)
        const contato = await prisma.contato.findFirst({
            where: { clinicaId, telefone },
            select: { id: true, resumoClinico: true, notas: true, memoriaIA: true, tags: true },
        })

        if (contato) {
            // Procedimentos concluídos nos últimos 12 meses. O corte existe por
            // custo: essa lista vai no prompt a cada mensagem e é cobrada por
            // inteiro (não entra no cache, porque muda de paciente pra paciente).
            const dozeMesesAtras = new Date()
            dozeMesesAtras.setMonth(dozeMesesAtras.getMonth() - 12)

            const agendamentosConcluidos = await prisma.agendamento.findMany({
                where: {
                    contatoId: contato.id,
                    status: 'realizado',
                    data: { gte: dozeMesesAtras }
                },
                take: 20,
                orderBy: { data: 'desc' },
                select: {
                    data: true,
                    procedimento: true,
                    observacao: true
                }
            })

            const procedimentosList = agendamentosConcluidos.map(a => 
                `${new Date(a.data).toLocaleDateString('pt-BR')}: ${a.procedimento}${a.observacao ? ` (${a.observacao})` : ''}`
            )

            // Compilar um prompt unificado super rico em informações para injetar na IA.
            //
            // São três fontes diferentes e a ordem importa: o que a profissional
            // escreveu vale mais que o que a IARA deduziu sozinha, então o resumo
            // automático vem por último e identificado como tal.
            let resumoGeral = ''
            if (contato.resumoClinico) {
                resumoGeral += `### RESUMO CLÍNICO (escrito pela profissional):\n${contato.resumoClinico}\n\n`
            }
            if (contato.notas) {
                resumoGeral += `### ANOTAÇÕES CLÍNICAS DO PROFISSIONAL:\n${contato.notas}\n\n`
            }
            if (contato.memoriaIA) {
                resumoGeral += `### O QUE VOCÊ JÁ APRENDEU SOBRE ELA EM CONVERSAS ANTERIORES:\n${contato.memoriaIA}\n\n`
            }
            if (procedimentosList.length > 0) {
                resumoGeral += `### HISTÓRICO DE PROCEDIMENTOS CONCLUÍDOS:\n` + procedimentosList.map(p => `- ${p}`).join('\n')
            } else {
                resumoGeral += `### HISTÓRICO DE PROCEDIMENTOS CONCLUÍDOS: Nenhum registrado na clínica até o momento.`
            }

            return {
                resumoGeral,
                procedimentosRealizados: agendamentosConcluidos.map(a => a.procedimento),
                tags: contato.tags || []
            }
        }

        // 2. Fallback caso o contato não exista (tabela legada de memoria_clientes)
        const result = await prisma.$queryRaw<{
            resumo_geral: string | null
            procedimentos_realizados: string[] | null
            tags: string[] | null
        }[]>`
            SELECT resumo_geral, procedimentos_realizados, tags
            FROM memoria_clientes
            WHERE user_id = ${clinicaId}
              AND telefone_cliente = ${telefone}
            LIMIT 1
        `

        if (!result || result.length === 0) return null

        const mem = result[0]
        return {
            resumoGeral: mem.resumo_geral,
            procedimentosRealizados: mem.procedimentos_realizados || [],
            tags: mem.tags || [],
        }
    } catch (err) {
        console.error(`[Memory] Não consegui ler a memória de ${telefone} (clínica ${clinicaId}) — a IARA responde sem ela:`, err)
        return null
    }
}

/**
 * Buscar feedbacks ativos da Dra (tabela feedback_iara).
 * Esses feedbacks são instruções que a Dra manda pelo WhatsApp
 * e que a IARA precisa seguir.
 */
export async function getDraFeedbacks(
    clinicaId: number
): Promise<{ regra: string }[]> {
    try {
        const result = await prisma.$queryRaw<{ regra: string }[]>`
      SELECT regra
      FROM feedback_iara
      WHERE user_id = ${clinicaId}
        AND ativo = true
      ORDER BY id DESC
      LIMIT 20
    `
        return result || []
    } catch {
        return []
    }
}

/**
 * Buscar histórico de conversa com a cliente.
 * Retorna as últimas N mensagens (mais recentes primeiro).
 */
export async function getConversationHistory(
    clinicaId: number,
    telefone: string,
    limit: number = 30
): Promise<{ role: string; content: string; audioUrl?: string | null }[]> {
    try {
        const result = await prisma.$queryRaw<{
            role: string
            content: string
            audio_url: string | null
        }[]>`
      SELECT role, content, audio_url
      FROM historico_conversas
      WHERE user_id = ${clinicaId}
        AND telefone_cliente = ${telefone}
      ORDER BY created_at DESC
      LIMIT ${limit}
    `
        return (result || []).map(r => ({
            role: r.role,
            content: r.content,
            audioUrl: r.audio_url
        }))
    } catch {
        return []
    }
}

/**
 * Garante que a tabela historico_conversas existe.
 * Chamada antes de qualquer INSERT para evitar falhas silenciosas.
 */
async function ensureHistoricoTable(): Promise<void> {
    await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS historico_conversas (
            id SERIAL PRIMARY KEY,
            user_id INT,
            telefone_cliente VARCHAR(50),
            role VARCHAR(20),
            content TEXT,
            push_name VARCHAR(200),
            origem VARCHAR(30) DEFAULT 'whatsapp',
            audio_url VARCHAR(500),
            created_at TIMESTAMPTZ DEFAULT NOW()
        )
    `)
    // Adicionar colunas que podem não existir em tabelas antigas
    // ALTER TABLE ADD COLUMN IF NOT EXISTS é seguro — ignora se já existe
    try {
        await prisma.$executeRawUnsafe(`ALTER TABLE historico_conversas ADD COLUMN IF NOT EXISTS push_name VARCHAR(200)`)
    } catch { /* já existe */ }
    try {
        await prisma.$executeRawUnsafe(`ALTER TABLE historico_conversas ADD COLUMN IF NOT EXISTS origem VARCHAR(30) DEFAULT 'whatsapp'`)
    } catch { /* já existe */ }
    try {
        await prisma.$executeRawUnsafe(`ALTER TABLE historico_conversas ADD COLUMN IF NOT EXISTS audio_url VARCHAR(500)`)
    } catch { /* já existe */ }
    await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS idx_historico_user_tel
        ON historico_conversas (user_id, telefone_cliente, created_at DESC)
    `)
}

/**
 * Salvar mensagem no histórico de conversas.
 * Auto-cria a tabela se não existir (evita falhas silenciosas no pipeline).
 */
export async function saveToHistory(
    clinicaId: number,
    telefone: string,
    role: 'user' | 'assistant',
    content: string,
    pushName?: string,
    audioUrl?: string
): Promise<void> {
    try {
        await prisma.$executeRaw`
      INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, push_name, origem, audio_url, created_at)
      VALUES (${clinicaId}, ${telefone}, ${role}, ${content}, ${pushName || null}, ${role === 'user' ? 'cliente' : 'ia'}, ${audioUrl || null}, NOW())
    `
    } catch (firstErr: any) {
        // Se falhou por tabela ou coluna inexistente, corrige o schema e tenta de novo
        const msg = (firstErr?.message || '').toLowerCase()
        if (msg.includes('does not exist') || msg.includes('relation') || msg.includes('undefined table') || msg.includes('column')) {
            console.warn('[Memory] Schema de historico_conversas desatualizado — corrigindo agora...')
            try {
                await ensureHistoricoTable()
                // Retry após corrigir o schema
                await prisma.$executeRaw`
                    INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, push_name, origem, audio_url, created_at)
                    VALUES (${clinicaId}, ${telefone}, ${role}, ${content}, ${pushName || null}, ${role === 'user' ? 'cliente' : 'ia'}, ${audioUrl || null}, NOW())
                `
                console.log('[Memory] ✅ Schema corrigido e mensagem salva com sucesso.')
            } catch (retryErr) {
                console.error('[Memory] ❌ Falha ao corrigir schema ou re-inserir:', retryErr)
            }
        } else {
            console.error('[Memory] Erro ao salvar no histórico:', firstErr)
        }
    }
}

/**
 * Anotação interna da doutora na conversa (ex.: o que ela achou de cada foto).
 * A cliente NÃO recebe. Fica no histórico com role 'nota' para a IARA saber o
 * que foi decidido e continuar o atendimento a partir disso — o
 * prepararMensagens do ai-engine entrega ao modelo como fala do lado da clínica.
 */
export async function saveNotaInterna(clinicaId: number, telefone: string, texto: string): Promise<void> {
    await ensureHistoricoTable()
    await prisma.$executeRaw`
      INSERT INTO historico_conversas (user_id, telefone_cliente, role, content, origem, created_at)
      VALUES (${clinicaId}, ${telefone}, 'nota', ${texto}, 'doutora', NOW())
    `
}

/**
 * Salvar feedback da Dra.
 * Quando a Dra manda "fb: nunca diga X" ou "feedback: sempre faça Y"
 */
export async function saveDraFeedback(
    clinicaId: number,
    regra: string
): Promise<void> {
    try {
        await prisma.$executeRaw`
      INSERT INTO feedback_iara (user_id, regra, origem, ativo, created_at)
      VALUES (${clinicaId}, ${regra}, 'whatsapp_doutora', true, NOW())
    `
        console.log(`[Memory] ✅ Feedback salvo: "${regra.slice(0, 60)}..."`)
    } catch (err) {
        console.error('[Memory] Erro ao salvar feedback:', err)
    }
}

/**
 * Detectar se a mensagem é um feedback da Dra.
 * 
 * PADRÕES:
 * - "fb: nunca diga isso"
 * - "feedback: sempre responda assim"
 * - "aprenda: quando a cliente perguntar X, diga Y"
 * - Palavras-chave: feedback, aprenda, anote, corrija, sempre, nunca
 */
export function detectFeedback(
    mensagem: string,
    telefoneRemetente: string,
    whatsappDoutora: string
): { isFeedback: boolean; regra: string } {
    const normalizar = (tel: string) => numeroParaWhatsapp(tel)
    const telLimpo = normalizar(telefoneRemetente)
    const draLimpo = normalizar(whatsappDoutora || '')

    // Precisa ser da doutora
    if (!telLimpo || !draLimpo || telLimpo !== draLimpo) {
        return { isFeedback: false, regra: '' }
    }

    const msg = (mensagem || '').trim()

    // Padrão explícito: "fb:" ou "feedback:"
    const isFeedback = /^(fb:|feedback:)|\b(feedback|aprenda|anote|corrija|sempre|nunca|nao|não)\b/i.test(msg)
    const regra = msg.replace(/^(fb:|feedback:)\s*/i, '').trim()

    return {
        isFeedback: isFeedback && regra.length > 2,
        regra,
    }
}
