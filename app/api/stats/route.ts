import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { faturamentoDosHorarios, marcadosNoMes } from '@/lib/faturamento'
import { aindaVaoAcontecer } from '@/lib/queries'

// Uma consulta que falha não derruba as outras, e vai como null: a tela mostra "—", e não um zero que ninguém contou.
const contar = async (o_que: string, clinicaId: number, consulta: PromiseLike<{ count: bigint }[]>): Promise<number | null> => {
    try { return Number((await consulta)[0]?.count ?? 0) } catch (err) { console.error(`[Início] ${o_que} da clínica ${clinicaId} não contados:`, err); return null }
}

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
        const mensagensHoje = await contar('as mensagens de hoje', clinicaId, prisma.$queryRaw`
            SELECT COUNT(*)::bigint as count 
            FROM historico_conversas 
            WHERE user_id = ${clinicaId} 
              AND created_at >= ${hojeISO}::timestamp
        `)

        const totalConversas = await contar('as conversas', clinicaId, prisma.$queryRaw`
            SELECT COUNT(DISTINCT telefone_cliente)::bigint as count 
            FROM historico_conversas 
            WHERE user_id = ${clinicaId}
        `)

        const totalContatos = await contar('os contatos', clinicaId, prisma.$queryRaw`SELECT COUNT(*)::bigint as count FROM contatos WHERE clinica_id = ${clinicaId}`)

        const agendamentosHoje = await contar('os agendamentos', clinicaId, aindaVaoAcontecer(clinicaId)
            .then(proximos => prisma.$queryRaw`SELECT COUNT(*)::bigint as count FROM agendamentos_v2 WHERE ${proximos}`))

        let conversasRecentes: unknown[] | null = null
        try {
            conversasRecentes = await prisma.$queryRaw`
                SELECT * FROM (
                    SELECT DISTINCT ON (telefone_cliente)
                        telefone_cliente as telefone,
                        COALESCE(push_name, telefone_cliente) as nome,
                        COALESCE(content, '') as "ultimaMensagem",
                        created_at as "ultimaData"
                    FROM historico_conversas
                    WHERE user_id = ${clinicaId}
                    ORDER BY telefone_cliente, created_at DESC
                ) ultimas ORDER BY "ultimaData" DESC LIMIT 5
            `
        } catch (err) { console.error(`[Início] conversas recentes da clínica ${clinicaId} não lidas:`, err) }

        // ========== Clientes Sumidos (30+ dias sem contato) ==========
        const clientesSumidos = await contar('os clientes sumidos', clinicaId, prisma.$queryRaw`
            SELECT COUNT(*)::bigint as count 
            FROM contatos 
            WHERE clinica_id = ${clinicaId} 
              AND ultimo_contato IS NOT NULL
              AND ultimo_contato < NOW() - INTERVAL '30 days'
        `)

        // ========== NPS Médio ==========
        let npsMedio: number | null = null
        let totalAvaliacoes: number | null = null
        try {
            const r = await prisma.$queryRaw<{ avg: number; count: bigint }[]>`
                SELECT COALESCE(AVG(nota), 0)::float as avg, COUNT(*)::bigint as count
                FROM avaliacoes 
                WHERE clinica_id = ${clinicaId}
            `
            npsMedio = Math.round((r[0]?.avg ?? 0) * 10) / 10
            totalAvaliacoes = Number(r[0]?.count ?? 0)
        } catch (err) { console.error(`[Início] avaliações da clínica ${clinicaId} não lidas:`, err) }

        // ========== ROI Metrics ==========
        let agendamentosMes: number | null = null
        let faturamentoEstimado: number | null = null
        let semPreco = 0
        /** O mês inteiro, com o que a clínica marcou à mão. */
        let mesTodo: { horarios: number; soma: number; semPreco: number } | null = null

        const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1)
        const inicioMesISO = inicioMes.toISOString()

        const contatosMes = await contar('os contatos do mês', clinicaId, prisma.$queryRaw`
            SELECT COUNT(*)::bigint as count 
            FROM contatos 
            WHERE clinica_id = ${clinicaId} 
              AND created_at >= ${inicioMesISO}::timestamp
              AND COALESCE(origem, '') NOT IN ('manual', 'csv', 'google', 'painel_anamnese')
        `)

        const mensagensMes = await contar('as mensagens do mês', clinicaId, prisma.$queryRaw`
            SELECT COUNT(*)::bigint as count 
            FROM historico_conversas 
            WHERE user_id = ${clinicaId} 
              AND created_at >= ${inicioMesISO}::timestamp
        `)

        try {
            // Na moeda da clínica. Antes era R$ 200 por horário, em qualquer país.
            const [f, todo] = await Promise.all([faturamentoDosHorarios(clinicaId, marcadosNoMes(hoje), true), faturamentoDosHorarios(clinicaId, marcadosNoMes(hoje))])
            mesTodo = todo
            agendamentosMes = f.horarios
            faturamentoEstimado = f.soma
            semPreco = f.semPreco
        } catch (err) { console.error(`[Início] faturamento da clínica ${clinicaId} não calculado:`, err) }

        // Tempo economizado: ~3 min por mensagem respondida
        const tempoEconomizadoHoras = mensagensMes === null ? null : Math.round(mensagensMes * 3 / 60)

        // Percentual de créditos usados
        const creditosMensais = clinica.creditosMensais ?? 1000
        const creditosUsados = creditosMensais - (clinica.creditosDisponiveis ?? 0)
        const percentualCreditos = Math.round((creditosUsados / creditosMensais) * 100)

        return NextResponse.json({
            mensagensHoje,
            totalConversas,
            totalContatos,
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
                semPreco,
                contatosMes,
                mensagensMes,
                agendamentosMes,
                mesTodo,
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
