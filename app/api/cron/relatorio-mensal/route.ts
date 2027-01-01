import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { dinheiro } from '@/lib/aplicativo'
import { localeDoIdioma } from '@/lib/engine/idioma'
import { faturamentoDosHorarios } from '@/lib/faturamento'

const CRON_SECRET = process.env.CRON_SECRET || ''
const EVOLUTION_API_URL = process.env.EVOLUTION_API_URL || ''
const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY || ''

/**
 * GET /api/cron/relatorio-mensal?secret=XXX
 *
 * Relatório mensal — envia resumo do mês via WhatsApp para a Dra.
 * Inclui: mensagens, agendamentos, leads novos, créditos usados, ROI.
 * 
 * Frequência: Todo dia 1 às 09:00
 * URL: https://app.iara.click/api/cron/relatorio-mensal?secret=SEU_SECRET
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
        const clinicas = await prisma.clinica.findMany({
            where: { status: 'ativo', evolutionInstance: { not: null } },
            select: {
                id: true,
                nomeClinica: true,
                nomeAssistente: true,
                whatsappDoutora: true,
                evolutionInstance: true,
                evolutionApikey: true,
                configuracoes: true,
                creditosDisponiveis: true,
                creditosMensais: true,
                moeda: true,
                idioma: true,
            },
        })

        let enviados = 0
        let erros = 0

        // Mês anterior
        const agora = new Date()
        const mesAnterior = new Date(agora.getFullYear(), agora.getMonth() - 1, 1)
        const nomeMes = mesAnterior.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })

        for (const clinica of clinicas) {
            if (!clinica.whatsappDoutora || !clinica.evolutionInstance) continue

            const config = (clinica.configuracoes as any) || {}
            const nomeIA = clinica.nomeAssistente || 'IARA'
            const nomeClinica = clinica.nomeClinica || 'sua clínica'

            // Coletar métricas do mês (de configuracoes)
            const stats = config.statsMensal || {}
            const mensagens = stats.mensagens || 0
            const agendamentos = stats.agendamentos || 0
            const leadsNovos = stats.leadsNovos || 0
            const creditosUsados = stats.creditosUsados || 0
            const audiosTranscritos = stats.audiosTranscritos || 0

            // Calcular estimativas
            const tempoEconomizado = Math.round((mensagens * 2 + audiosTranscritos * 5) / 60) // em horas
            // O preço dos horários daquele mês, na moeda da clínica. Sem preço conhecido, a linha não sai: antes eram R$ 350 por horário.
            const inicio = new Date(Date.UTC(mesAnterior.getFullYear(), mesAnterior.getMonth(), 1)), fim = new Date(Date.UTC(agora.getFullYear(), agora.getMonth(), 1))
            const { soma } = await faturamentoDosHorarios(clinica.id, { data: { gte: inicio, lt: fim } }).catch(err => { console.error(`[RELATORIO MENSAL] clínica ${clinica.id}: faturamento não calculado, vai sem ele:`, err); return { soma: 0 } })
            const faturamento = soma > 0 ? `\n💰 ~${dinheiro(soma, clinica.moeda, localeDoIdioma(clinica.idioma))} em faturamento estimado` : ''

            const mensagem = `📊 *Relatório Mensal — ${nomeMes}*
━━━━━━━━━━━━━━━━

Oi! Aqui é a ${nomeIA}, da ${nomeClinica}. Veja o que fizemos juntas no último mês:

💬 *${mensagens}* mensagens respondidas
📅 *${agendamentos}* agendamentos realizados
👤 *${leadsNovos}* novos leads capturados
🎙️ *${audiosTranscritos}* áudios transcritos
💳 *${creditosUsados}* créditos utilizados

━━━━━━━━━━━━━━━━
📈 *Estimativas de ROI:*
⏱️ ~${tempoEconomizado}h de tempo economizado${faturamento}

*Saldo atual:* ${clinica.creditosDisponiveis || 0} créditos

💜 Continue assim! Sua clínica está crescendo com IA.

📱 Acesse o painel: app.iara.click`

            try {
                const apiKey = clinica.evolutionApikey || EVOLUTION_API_KEY
                const res = await fetch(`${EVOLUTION_API_URL}/message/sendText/${clinica.evolutionInstance}`, {
                    method: 'POST',
                    signal: AbortSignal.timeout(30_000), // WhatsApp travado não segura as outras clínicas
                    headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
                    body: JSON.stringify({
                        number: clinica.whatsappDoutora.replace(/\D/g, ''),
                        text: mensagem,
                    }),
                })
                if (res.ok) {
                    enviados++
                    // Resetar stats mensais
                    // Só esta chave: o JSON inteiro, lido antes dos envios, apagava o que a clínica tivesse salvado no meio.
                    await prisma.$executeRaw`
                        UPDATE users SET configuracoes = jsonb_set(
                            (CASE WHEN jsonb_typeof(configuracoes::jsonb) = 'object' THEN configuracoes::jsonb ELSE '{}'::jsonb END), '{statsMensal}',
                            '{"mensagens":0,"agendamentos":0,"leadsNovos":0,"creditosUsados":0,"audiosTranscritos":0}'::jsonb, true)
                        WHERE id = ${clinica.id}`
                } else { erros++; console.error(`[RELATORIO MENSAL] clínica ${clinica.id}: o WhatsApp recusou (${res.status})`) }
            } catch (err) { erros++; console.error(`[RELATORIO MENSAL] clínica ${clinica.id}:`, err) }
        }

        console.warn(`[RELATORIO MENSAL] ✅ ${enviados} enviados | ${erros} erros`)
        return NextResponse.json({ ok: true, enviados, erros, total: clinicas.length })
    } catch (err: any) {
        console.error('[RELATORIO MENSAL] ❌ Erro:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
