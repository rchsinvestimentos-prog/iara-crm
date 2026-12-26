import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { guardarEnviados } from '@/lib/envio-automatico'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import { lembreteDuasHoras } from '@/lib/mensagens-paciente'

const CRON_SECRET = process.env.CRON_SECRET || ''
const EVOLUTION_API_URL = process.env.EVOLUTION_API_URL || ''
const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY || ''

/**
 * GET /api/cron/lembrete-2h?secret=XXX
 *
 * Lembrete pré-consulta — envia WhatsApp 2h antes do agendamento.
 *
 * Frequência: a cada 30 min
 * URL: https://app.iara.click/api/cron/lembrete-2h?secret=SEU_SECRET
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
        // Janela: agendamentos que acontecem em 1.5h a 2.5h a partir de agora
        const daqui90min = new Date(Date.now() + 90 * 60 * 1000)
        const daqui150min = new Date(Date.now() + 150 * 60 * 1000)

        // Buscar agendamentos nessa janela
        const agendamentos = await prisma.agendamento.findMany({
            where: {
                    origem: { not: 'simulador' }, // teste do simulador não recebe mensagem
                status: { in: ['confirmado', 'pendente'] },
                data: { gte: new Date(new Date().toISOString().split('T')[0]) }, // hoje
            },
            include: {
                clinica: {
                    select: {
                        id: true,
                        nomeClinica: true,
                        nomeAssistente: true,
                        evolutionInstance: true,
                        evolutionApikey: true,
                        linkMaps: true,
                        funcionalidades: true,
                        configuracoes: true,
                        idioma: true,
                    },
                },
            },
        })

        let enviados = 0
        let pulados = 0
        let erros = 0

        // Uma lista por clínica: gravar a partir da cópia de cada agendamento
        // apagava o anterior, que recebia o lembrete de novo 30 min depois.
        const enviadosDaClinica = new Map<number, string[]>()

        for (const ag of agendamentos) {
            // Montar datetime real do agendamento
            const agDateTime = new Date(`${ag.data.toISOString().split('T')[0]}T${ag.horario}:00`)
            
            // Está na janela de 2h? (1.5h a 2.5h antes)
            if (agDateTime < daqui90min || agDateTime > daqui150min) { pulados++; continue }

            // Verificar toggle lembrete_2h
            let funcs: Record<string, boolean> = {}
            try {
                funcs = typeof ag.clinica.funcionalidades === 'string'
                    ? JSON.parse(ag.clinica.funcionalidades)
                    : (ag.clinica.funcionalidades || {})
            } catch { /* default */ }
            if (funcs.lembrete_2h === false) { pulados++; continue }

            // Verificar se já enviou lembrete 2h (via campo no agendamento)
            const config = (ag.clinica.configuracoes as any) || {}
            const lembretes2h = enviadosDaClinica.get(ag.clinica.id) || [...(config.lembretes_2h || [])] as string[]
            enviadosDaClinica.set(ag.clinica.id, lembretes2h)
            if (lembretes2h.includes(ag.id)) { pulados++; continue }

            if (!ag.clinica.evolutionInstance || !ag.telefone) { pulados++; continue }

            const nomeIA = ag.clinica.nomeAssistente || 'IARA'
            const nomeClinica = ag.clinica.nomeClinica || 'Clínica'
            const idioma = await idiomaDaPaciente(ag.clinica.id, ag.telefone, ag.clinica.idioma)
            const primeiroNome = (ag.nomePaciente || 'Cliente').split(' ')[0]
            const hora = ag.horario

            const mensagem = lembreteDuasHoras({ idioma, nome: primeiroNome, nomeIA, nomeClinica, hora, linkMaps: ag.clinica.linkMaps })

            try {
                const apiKey = ag.clinica.evolutionApikey || EVOLUTION_API_KEY
                const res = await fetch(`${EVOLUTION_API_URL}/message/sendText/${ag.clinica.evolutionInstance}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
                    body: JSON.stringify({ number: ag.telefone.replace(/\D/g, ''), text: mensagem }),
                })
                if (res.ok) {
                    enviados++
                    // Marcar como enviado
                    lembretes2h.push(ag.id)
                    await guardarEnviados(ag.clinica.id, 'lembretes_2h', lembretes2h.slice(-500))
                }
                else erros++
            } catch { erros++ }
        }

        console.log(`[LEMBRETE-2H] ✅ ${enviados} enviados | ${pulados} pulados | ${erros} erros`)
        return NextResponse.json({ ok: true, enviados, pulados, erros })
    } catch (err: any) {
        console.error('[LEMBRETE-2H] ❌ Erro geral:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
