import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { guardarEnviados, podeEnviarSozinho } from '@/lib/envio-automatico'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { followupAbandono } from '@/lib/mensagens-paciente'

const CRON_SECRET = process.env.CRON_SECRET || ''
const EVOLUTION_API_URL = process.env.EVOLUTION_API_URL || ''
const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY || ''

/**
 * GET /api/cron/followup-abandono?secret=XXX
 *
 * Recupera leads abandonados — clientes que conversaram mas nunca
 * agendaram e ficaram sem responder há 24-48h.
 *
 * Frequência: 1x por dia às 10:00
 * URL: https://app.iara.click/api/cron/followup-abandono?secret=SEU_SECRET
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
        // Buscar clínicas ativas
        const clinicas = await prisma.clinica.findMany({
            where: { status: 'ativo', evolutionInstance: { not: null } },
            select: {
                id: true,
                nomeClinica: true,
                nomeAssistente: true,
                evolutionInstance: true,
                evolutionApikey: true,
                funcionalidades: true,
                blacklist: true,
                configuracoes: true,
                idioma: true,
            },
        })

        let enviados = 0
        let pulados = 0
        let erros = 0

        for (const clinica of clinicas) {
            // Erro numa clínica não pode deixar as seguintes sem envio
            try {
                // Verificar toggle followup_abandono
                let funcs: Record<string, boolean> = {}
                try {
                    funcs = typeof clinica.funcionalidades === 'string'
                        ? JSON.parse(clinica.funcionalidades)
                        : (clinica.funcionalidades || {})
                } catch { /* default */ }
                if (funcs.followup_abandono === false) { pulados++; continue }

                const config = (clinica.configuracoes as any) || {}
                if (!(await podeEnviarSozinho('FOLLOWUP', clinica.id, clinica.evolutionInstance))) { pulados++; continue }

                const nomeIA = clinica.nomeAssistente || 'IARA'
                const nomeClinica = clinica.nomeClinica || 'Clínica'
                const instanceName = clinica.evolutionInstance!
                const apiKey = clinica.evolutionApikey || EVOLUTION_API_KEY

                // Rastrear quem já recebeu followup (evita spam)
                const followupEnviados: string[] = config.followup_enviados || []

                // Buscar contatos que conversaram recentemente (24-48h atrás) mas NÃO agendaram
                try {
                    const h48atras = new Date(Date.now() - 48 * 60 * 60 * 1000)
                    const h24atras = new Date(Date.now() - 24 * 60 * 60 * 1000)

                    // Contatos que interagiram na janela de 24-48h e NÃO estão na etapa 'agendada'
                    const leads = await prisma.contato.findMany({
                        where: {
                            clinicaId: clinica.id,
                            ultimoContato: { gte: h48atras, lte: h24atras },
                            // 'followup' = já recebeu este convite: não insistir
                            etapa: { notIn: ['agendada', 'atendida', 'bloqueado', 'followup'] },
                            telefone: { not: '' },
                        },
                        select: { id: true, nome: true, telefone: true },
                        take: 200,
                    })

                    // Consulta marcada pelo painel não muda a etapa do contato: sem olhar a
                    // agenda, quem já marcou recebia o convite de quem não marcou.
                    const finalDoTelefone = (t: string) => t.replace(/\D/g, '').slice(-8)
                    const consultas = await prisma.agendamento.findMany({
                        where: {
                            clinicaId: clinica.id,
                            status: { not: 'cancelado' },
                            data: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
                        },
                        select: { telefone: true },
                    })
                    const comConsulta = new Set(consultas.map(c => finalDoTelefone(c.telefone || '')).filter(Boolean))
                    let nestaClinica = 0

                    for (const lead of leads) {
                        if (nestaClinica >= 10) break // Limite por clínica por dia
                        if (!lead.telefone || numeroBloqueado(clinica, lead.telefone)) continue
                        if (comConsulta.has(finalDoTelefone(lead.telefone))) continue
                        // Já enviou followup pra esse lead?
                        const followupKey = `${lead.id}_${new Date().toISOString().split('T')[0]}`
                        if (followupEnviados.includes(followupKey)) continue

                        const primeiroNome = (lead.nome || 'Cliente').split(' ')[0]

                        const idioma = await idiomaDaPaciente(clinica.id, lead.telefone, clinica.idioma)
                        const mensagem = followupAbandono({ idioma, nome: primeiroNome, nomeIA, nomeClinica })

                        try {
                            const res = await fetch(`${EVOLUTION_API_URL}/message/sendText/${instanceName}`, {
                                method: 'POST',
                                signal: AbortSignal.timeout(30_000), // WhatsApp travado não segura as outras clínicas
                                headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
                                body: JSON.stringify({ number: lead.telefone.replace(/\D/g, ''), text: mensagem }),
                            })
                            if (res.ok) {
                                enviados++
                                nestaClinica++
                                followupEnviados.push(followupKey)

                                // Marcar etapa como 'followup'
                                await prisma.contato.update({
                                    where: { id: lead.id },
                                    data: { etapa: 'followup', updatedAt: new Date() },
                                    select: { id: true },
                                })
                            }
                            else {
                                erros++
                                console.error(`[FOLLOWUP] clínica ${clinica.id}: WhatsApp respondeu ${res.status}`)
                            }
                        } catch (e) {
                            erros++
                            console.error(`[FOLLOWUP] clínica ${clinica.id}: falha no envio:`, e)
                        }
                    }

                    // Salvar followup_enviados (limitar a 2000 pra não crescer infinitamente)
                    if (followupEnviados.length > 0) {
                        await guardarEnviados(clinica.id, 'followup_enviados', followupEnviados.slice(-2000))
                    }
                } catch (e) {
                    console.error(`[FOLLOWUP] Erro clínica ${clinica.id}:`, e)
                    erros++
                }
            } catch (e) {
                erros++
                console.error(`[FOLLOWUP] Erro na clínica ${clinica.id}:`, e)
            }
        }

        console.log(`[FOLLOWUP] ✅ ${enviados} enviados | ${pulados} pulados | ${erros} erros`)
        return NextResponse.json({ ok: true, enviados, pulados, erros })
    } catch (err: any) {
        console.error('[FOLLOWUP] ❌ Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
