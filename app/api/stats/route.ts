import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// GET /api/stats — Dashboard KPIs, totalmente fault-tolerant
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        // 1. Buscar dados da clínica (operação crítica)
        const clinica = await prisma.clinica.findUnique({
            where: { id: clinicaId },
            select: {
                id: true,
                nomeClinica: true,
                nome: true,
                nomeAssistente: true,
                nivel: true,
                creditosDisponiveis: true,
                creditosMensais: true,
            },
        })

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        const hoje = new Date()
        hoje.setHours(0, 0, 0, 0)
        const hojeISO = hoje.toISOString()

        // 2. Stats operacionais (cada uma com try-catch individual)
        let mensagensHoje = 0
        let totalConversas = 0
        let agendamentosHoje = 0
        let conversasRecentes: unknown[] = []

        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count 
                FROM historico_conversas 
                WHERE user_id = ${clinicaId} 
                  AND created_at >= ${hojeISO}::timestamp
            `
            mensagensHoje = Number(r[0]?.count ?? 0)
        } catch { /* tabela pode não ter dados ainda */ }

        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(DISTINCT telefone_cliente)::bigint as count 
                FROM historico_conversas 
                WHERE user_id = ${clinicaId}
            `
            totalConversas = Number(r[0]?.count ?? 0)
        } catch { /* tabela pode não ter dados ainda */ }

        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count 
                FROM agendamentos_v2 
                WHERE clinica_id = ${clinicaId}
                  AND data >= ${hojeISO}::timestamp
                  AND status != 'cancelado'
                  AND COALESCE(origem, '') <> 'simulador'
            `
            agendamentosHoje = Number(r[0]?.count ?? 0)
        } catch { /* tabela pode não ter dados ainda */ }

        try {
            conversasRecentes = await prisma.$queryRaw`
                SELECT DISTINCT ON (telefone_cliente)
                    telefone_cliente as telefone,
                    COALESCE(push_name, telefone_cliente) as nome,
                    COALESCE(content, '') as ultimaMensagem,
                    created_at as ultimaData
                FROM historico_conversas
                WHERE user_id = ${clinicaId}
                ORDER BY telefone_cliente, created_at DESC
                LIMIT 5
            `
        } catch { /* sem conversas ainda */ }

        // ========== Clientes Sumidos (30+ dias sem contato) ==========
        let clientesSumidos = 0
        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count 
                FROM contatos 
                WHERE clinica_id = ${clinicaId} 
                  AND ultimo_contato IS NOT NULL
                  AND ultimo_contato < NOW() - INTERVAL '30 days'
            `
            clientesSumidos = Number(r[0]?.count ?? 0)
        } catch { /* sem dados */ }

        // ========== NPS Médio ==========
        let npsMedio = 0
        let totalAvaliacoes = 0
        try {
            const r = await prisma.$queryRaw<{ avg: number; count: bigint }[]>`
                SELECT COALESCE(AVG(nota), 0)::float as avg, COUNT(*)::bigint as count
                FROM avaliacoes 
                WHERE clinica_id = ${clinicaId}
            `
            npsMedio = Math.round((r[0]?.avg ?? 0) * 10) / 10
            totalAvaliacoes = Number(r[0]?.count ?? 0)
        } catch { /* tabela pode não existir */ }

        // ========== ROI Metrics ==========
        let contatosMes = 0
        let mensagensMes = 0
        let agendamentosMes = 0

        const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1)
        const inicioMesISO = inicioMes.toISOString()

        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count 
                FROM contatos 
                WHERE clinica_id = ${clinicaId} 
                  AND created_at >= ${inicioMesISO}::timestamp
            `
            contatosMes = Number(r[0]?.count ?? 0)
        } catch { /* tabela pode não existir */ }

        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count 
                FROM historico_conversas 
                WHERE user_id = ${clinicaId} 
                  AND created_at >= ${inicioMesISO}::timestamp
            `
            mensagensMes = Number(r[0]?.count ?? 0)
        } catch { /* sem dados */ }

        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count 
                FROM agendamentos_v2 
                WHERE clinica_id = ${clinicaId} 
                  AND created_at >= ${inicioMesISO}::timestamp
                  AND status != 'cancelado'
                  AND COALESCE(origem, '') <> 'simulador'
            `
            agendamentosMes = Number(r[0]?.count ?? 0)
        } catch { /* sem dados */ }

        // Tempo economizado: ~3 min por mensagem respondida
        const tempoEconomizadoMin = mensagensMes * 3
        const tempoEconomizadoHoras = Math.round(tempoEconomizadoMin / 60)

        // Faturamento estimado: R$200 por agendamento realizado
        const faturamentoEstimado = agendamentosMes * 200

        // Percentual de créditos usados
        const creditosMensais = clinica.creditosMensais ?? 1000
        const creditosUsados = creditosMensais - (clinica.creditosDisponiveis ?? 0)
        const percentualCreditos = Math.round((creditosUsados / creditosMensais) * 100)

        return NextResponse.json({
            mensagensHoje,
            totalConversas,
            agendamentosHoje,
            creditosRestantes: clinica.creditosDisponiveis ?? 0,
            plano: clinica.nivel,
            nomeClinica: clinica.nomeClinica || clinica.nome,
            nomeIA: clinica.nomeAssistente || 'IARA',
            conversasRecentes,
            fonte: 'unificado',
            clientesSumidos,
            npsMedio,
            totalAvaliacoes,
            // ROI
            roi: {
                tempoEconomizadoHoras,
                faturamentoEstimado,
                contatosMes,
                mensagensMes,
                agendamentosMes,
                creditosUsados,
                creditosMensais,
                percentualCreditos,
            },
        })
    } catch (err) {
        console.error('Erro crítico em /api/stats:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
