import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { linkDe } from '@/lib/aplicativo-painel'

// GET /api/onboarding — Retorna status real de cada etapa do onboarding
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        // Buscar dados da clínica
        const clinica = await prisma.clinica.findUnique({
            where: { id: clinicaId },
            select: {
                nomeClinica: true,
                whatsappClinica: true,
                evolutionInstance: true,
                nomeAssistente: true,
                personalidadeVoz: true,
                tomAtendimento: true,
                humor: true,
                horarioSemana: true,
                configuracoes: true,
            },
        })

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        // Contar procedimentos
        let temProcedimentos = false
        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count
                FROM procedimentos
                WHERE user_id = ${clinicaId} AND ativo = true
            `
            temProcedimentos = Number(r[0]?.count ?? 0) > 0
        } catch {
            // tabela pode não existir
        }

        // Etapa 1: Dados cadastrados — nomeClinica preenchido + pelo menos 1 procedimento + horários
        const etapa1 = !!(
            clinica.nomeClinica &&
            clinica.nomeClinica.trim() !== '' &&
            temProcedimentos &&
            clinica.horarioSemana
        )

        // Etapa 2: Secretária configurada — nomeAssistente preenchido + personalidade/tom/humor
        const etapa2 = !!(
            clinica.nomeAssistente &&
            clinica.nomeAssistente.trim() !== '' &&
            (clinica.personalidadeVoz || clinica.tomAtendimento || clinica.humor)
        )

        // Etapa 3: WhatsApp conectado — evolutionInstance existe + verificar conexão real
        let etapa3 = false
        if (clinica.evolutionInstance) {
            const evoUrl = process.env.EVOLUTION_API_URL
            const evoKey = process.env.EVOLUTION_API_KEY

            if (evoUrl && evoKey) {
                try {
                    const res = await fetch(`${evoUrl}/instance/connectionState/${clinica.evolutionInstance}`, {
                        headers: { 'apikey': evoKey },
                        signal: AbortSignal.timeout(3000),
                    })
                    const data = await res.json()
                    etapa3 = data?.instance?.state === 'open' || data?.state === 'open'
                } catch {
                    etapa3 = false
                }
            }
        }

        // Etapa 4: Contatos — pelo menos 1 contato cadastrado
        let etapa4contatos = false
        try {
            const r = await prisma.$queryRaw<{ count: bigint }[]>`
                SELECT COUNT(*)::bigint as count
                FROM contatos
                WHERE clinica_id = ${clinicaId}
            `
            etapa4contatos = Number(r[0]?.count ?? 0) > 0
        } catch {
            // tabela pode não existir
        }

        // O link em que a cliente marca. Falhou a leitura: vale como falta, e o botão abre a janela que lê de novo.
        const comLink = await prisma.profissional.findMany({ where: { clinicaId, ativo: true, noAplicativo: true }, select: { linkConfig: true, linkAgendamento: true } })
            .then(l => l.some(p => !!linkDe(p)), err => { console.error(`[Início] link da clínica ${clinicaId} não lido:`, err); return false })

        const feitoPorEla = (clinica.configuracoes as Record<string, unknown> | null)?.dadosPelaClinica === true
        return NextResponse.json({
            // Já veio preenchido de outro lugar: a tela pede para conferir, e não risca como se ela tivesse feito.
            dados: etapa1,
            horarios: !!clinica.horarioSemana,
            servicos: temProcedimentos,
            link: comLink,
            conferir: etapa1 && !feitoPorEla,
            secretaria: etapa2,
            conexoes: etapa3,
            contatos: etapa4contatos,
        })
    } catch (err) {
        console.error('Erro em /api/onboarding:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
