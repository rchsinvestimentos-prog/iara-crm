import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { guardarEnviados, podeEnviarSozinho } from '@/lib/envio-automatico'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { pesquisaNps } from '@/lib/mensagens-paciente'

const CRON_SECRET = process.env.CRON_SECRET || ''
const EVOLUTION_API_URL = process.env.EVOLUTION_API_URL || ''
const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY || ''

/**
 * GET /api/cron/nps?secret=XXX
 * 
 * NPS automático — 24h após agendamento confirmado.
 * Envia mensagem WhatsApp pedindo avaliação (0-10) e review Google.
 * 
 * Frequência: 1x por dia às 10:00
 * URL cron-job.org: https://app.iara.click/api/cron/nps?secret=SEU_SECRET
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
        // Janela: agendamentos ONTEM (entre 24h e 48h atrás)
        const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000)
        const anteontem = new Date(Date.now() - 48 * 60 * 60 * 1000)

        // Buscar agendamentos confirmados de ontem que tenham telefone
        const agendamentos = await prisma.agendamento.findMany({
            where: {
                    origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                status: 'confirmado',
                telefone: { not: '' },
                data: {
                    gte: anteontem,
                    lte: ontem,
                },
                // Exclui agendamentos de clínicas inativas
                clinica: { status: 'ativo' },
            },
            include: {
                clinica: {
                    select: {
                        id: true,
                        nomeClinica: true,
                        nomeAssistente: true,
                        evolutionInstance: true,
                        evolutionApikey: true,
                        status: true,
                        configuracoes: true,
                        idioma: true,
                        blacklist: true,
                        // Link Google Maps/Review — salvo em configuracoes
                    },
                },
            },
        })

        let enviados = 0
        let pulados = 0
        let erros = 0

        // Uma lista por clínica: cada agendamento traz a sua cópia de
        // configuracoes, e gravar a partir dela apagava os anteriores.
        const enviadosDaClinica = new Map<number, string[]>()
        const ligadas = new Map<number, boolean>()

        for (const agend of agendamentos) {
            // Erro numa clínica não pode deixar as seguintes sem envio
            try {
                const clinica = agend.clinica
                if (!clinica || clinica.status !== 'ativo') { pulados++; continue }
                if (!agend.telefone || numeroBloqueado(clinica, agend.telefone)) { pulados++; continue }

                // Verificar se NPS já foi enviado (guarda em configuracoes.npsEnviados[])
                const config = (clinica.configuracoes as any) || {}
                if (config.satisfacaoAtiva === false) { pulados++; continue }   // desligada na tela Satisfação
                const npsEnviados = enviadosDaClinica.get(clinica.id) || [...(config.npsEnviados || [])] as string[]
                enviadosDaClinica.set(clinica.id, npsEnviados)
                if (npsEnviados.includes(agend.id)) { pulados++; continue }

                if (!ligadas.has(clinica.id)) ligadas.set(clinica.id, await podeEnviarSozinho('NPS', clinica.id, clinica.evolutionInstance))
                if (!ligadas.get(clinica.id)) { pulados++; continue }

                const nomeIA = clinica.nomeAssistente || 'IARA'
                const nomeClinica = clinica.nomeClinica || 'Clínica'
                const primeiroNome = (agend.nomePaciente || 'Cliente').split(' ')[0]
                const linkGoogle = config.linkGoogleReview || ''

                const idioma = await idiomaDaPaciente(clinica.id, agend.telefone, clinica.idioma)
                const mensagem = pesquisaNps({ idioma, nome: primeiroNome, nomeIA, nomeClinica, linkGoogle })

                try {
                    const res = await fetch(`${EVOLUTION_API_URL}/message/sendText/${clinica.evolutionInstance}`, {
                        method: 'POST',
                        signal: AbortSignal.timeout(30_000), // WhatsApp travado não segura as outras clínicas
                        headers: {
                            'Content-Type': 'application/json',
                            'apikey': clinica.evolutionApikey || EVOLUTION_API_KEY,
                        },
                        body: JSON.stringify({
                            number: agend.telefone.replace(/\D/g, ''),
                            text: mensagem,
                        }),
                    })

                    if (res.ok) {
                        enviados++
                        // Marcar NPS como enviado nas configurações da clínica
                        npsEnviados.push(agend.id)
                        await guardarEnviados(clinica.id, 'npsEnviados', npsEnviados.slice(-500))
                    } else {
                        erros++
                        console.warn(`[NPS] Erro envio ${agend.telefone}:`, await res.text())
                    }
                } catch (e) {
                    erros++
                    console.error(`[NPS] Falha ${agend.id}:`, e)
                }
            } catch (e) {
                erros++
                console.error(`[NPS] Erro na clínica ${agend.clinicaId}:`, e)
            }
        }

        console.log(`[NPS] ✅ ${enviados} enviados | ${pulados} pulados | ${erros} erros`)

        return NextResponse.json({
            ok: true,
            enviados,
            pulados,
            erros,
            total: agendamentos.length,
        })
    } catch (err: any) {
        console.error('[NPS] ❌ Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
