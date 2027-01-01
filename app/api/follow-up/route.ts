import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { whatsappConectado } from '@/lib/envio-automatico'
import { configDoAplicativo, lerFuncionalidades } from '@/lib/aplicativo'
import { ehInstanciaOficial } from '@/lib/whatsapp-oficial'
import { cabe, HORAS_DE_SAIR, linkCerto, linkDoMapa, MAIS_CEDO, prontoNaLingua, quantoTempo, TEMPOS, tempoPorExtenso, textoInicial } from '@/lib/acompanhamento'
import { anotarPrazos } from '@/lib/acompanhamento-hora'
import { fusoEstranho } from '@/lib/fuso-do-pais'
import { linguaDoIdioma } from '@/lib/lingua'
import { outrasAutomaticas } from '@/lib/automaticas'

const FollowUpSaveSchema = z.object({
    configs: z.array(z.object({
        tipo: z.string(),
        ativo: z.boolean(),
        mensagem: z.string(),
        diasDelay: z.number().int().min(1).max(365).optional().nullable(),
        horasDelay: z.number().int().optional().nullable(),
        procedimentoIds: z.array(z.number()).optional().default([]),
    }))
})

// Gatilhos padrão da IARA pré-carregados. Os textos prontos ficam em lib/acompanhamento.ts, nas três línguas.
const DEFAULT_CAMPAIGNS = [
    {
        tipo: 'pix_agendamento',
        mensagem: 'Oi {nome_cliente}! 💜 Seu agendamento foi pré-reservado com sucesso. Para confirmar o seu horário, envie o sinal usando o código Copia e Cola Pix da clínica abaixo:\n\n{codigo_pix}\n\nTe espero! 😊',
        ativo: true,
        diasDelay: null,
        procedimentoIds: []
    },
    { tipo: 'anamnese_24h', ativo: true, diasDelay: null, procedimentoIds: [] },
    { tipo: 'lembrete_dia', ativo: true, diasDelay: null, procedimentoIds: [] },
    { tipo: 'pos_24h', ativo: true, diasDelay: null, procedimentoIds: [] },
    { tipo: 'retorno_30d', ativo: false, diasDelay: 30, procedimentoIds: [] },
    { tipo: 'pos_3meses', ativo: false, diasDelay: 90, procedimentoIds: [] },
    { tipo: 'pos_6meses', ativo: false, diasDelay: 180, procedimentoIds: [] },
]

// GET /api/follow-up
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)

        const clinica = await prisma.clinica.findUnique({
            where: { id: cid },
            select: { nivel: true, evolutionInstance: true, linkMaps: true, endereco: true, funcionalidades: true, idioma: true, pais: true, whatsappClinica: true, timezone: true, configuracoes: true }
        })
        const lingua = linguaDoIdioma(clinica?.idioma)

        // Buscar as configurações salvas da clínica
        let configs = await prisma.followUpConfig.findMany({
            where: { clinicaId: cid }
        })

        // Se a clínica ainda não possuir nenhuma campanha, fazemos o bootstrap das 7 padrão
        if (configs.length === 0) {
            const dataToInsert = DEFAULT_CAMPAIGNS.map(camp => ({
                clinicaId: cid,
                tipo: camp.tipo,
                mensagem: camp.mensagem ?? textoInicial(camp.tipo, lingua),
                ativo: camp.ativo,
                diasDelay: camp.diasDelay,
                procedimentoIds: camp.procedimentoIds as any,
            }))

            // Criar em lote
            await prisma.followUpConfig.createMany({
                data: dataToInsert
            })

            configs = await prisma.followUpConfig.findMany({
                where: { clinicaId: cid }
            })
        }

        // Retornar as configs + o nível do plano para o frontend lidar com os gates de bloqueio
        const numero = clinica?.evolutionInstance, outros = lerFuncionalidades(clinica?.funcionalidades ?? null)

        return NextResponse.json({
            nivelPlano: clinica?.nivel || 1,
            // O disparo pula a clínica nestes casos: a tela precisa dizer, senão tudo aparece "Ligada" e nada sai
            whatsapp: !numero ? 'desligado' : ehInstanciaOficial(numero) ? 'oficial' : (await whatsappConectado(cid, numero)) ? 'ligado' : 'desligado',
            // Sem o link, a mensagem sai sem o convite para tocar nele (comLink): a tela avisa.
            links: { '{link_avaliacao_google}': !!linkCerto(clinica?.linkMaps), '{link_maps}': !!(clinica && linkDoMapa(clinica)) },
            // Os da tela Aplicativo saem por conta própria: no mesmo dia do lembrete daqui, a cliente receberia dois.
            lembretesDoAplicativo: { vespera: outros?.lembrete_24h !== false, duasHoras: outros?.lembrete_2h !== false, aprova: configDoAplicativo(clinica?.configuracoes).aprovar },
            // O texto pronto aparece na língua da clínica, mesmo gravado em outra.
            configs: configs.map(c => ({ ...c, mensagem: prontoNaLingua(c.mensagem, lingua) ?? c.mensagem })),
            fuso: clinica && fusoEstranho(clinica),
            // As que não estão nas seis: sem elas, "1 de 6 ligadas" escondia o que também sai sozinho.
            outras: outrasAutomaticas(outros, clinica?.configuracoes),
            cuidadosNoAplicativo: configDoAplicativo(clinica?.configuracoes).mostrar.cuidados,
        })
    } catch (err) {
        console.error('[GET /api/follow-up] Erro:', err)
        return NextResponse.json({ error: 'Não consegui carregar o acompanhamento' }, { status: 500 })
    }
}

// POST /api/follow-up
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const cid = Number(clinicaId)

        // Validar plano da clínica no servidor para evitar burlar o frontend
        const clinica = await prisma.clinica.findUnique({
            where: { id: cid },
            select: { nivel: true, configuracoes: true }
        })

        const nivel = clinica?.nivel || 1
        if (nivel < 2) {
            return NextResponse.json({ 
                error: 'Funcionalidade exclusiva. Faça o upgrade para o Plano Pro (Nível 2) para ativar o acompanhamento automático.' 
            }, { status: 403 })
        }

        const body = await request.json()
        const validated = FollowUpSaveSchema.parse(body)

        for (const c of validated.configs) {
            if (TEMPOS[c.tipo] && c.ativo && !c.mensagem.trim()) return NextResponse.json({ error: 'Há uma mensagem ligada sem texto. Escreva o texto dela ou desligue.' }, { status: 400 })
            const t = TEMPOS[c.tipo], n = t?.jeito === 'dias-depois' ? c.diasDelay : c.horasDelay
            if (t && n != null && !cabe(t, n)) {
                return NextResponse.json({ error: `Tempo fora do possível. Escolha entre "${tempoPorExtenso(t, t.min)}" e "${tempoPorExtenso(t, t.max)}".` }, { status: 400 })
            }
            if (t?.jeito === 'hora-do-dia' && (c.diasDelay || 0) > MAIS_CEDO) {
                return NextResponse.json({ error: `O lembrete pode sair no próprio dia ou até ${MAIS_CEDO} dias antes.` }, { status: 400 })
            }
            const sai = t?.jeito === 'dias-depois' ? c.horasDelay : t?.jeito === 'horas-depois' && quantoTempo(c) % 24 === 0 ? c.diasDelay : null
            if (sai != null && !HORAS_DE_SAIR.includes(sai)) {
                return NextResponse.json({ error: `As mensagens de depois saem entre ${HORAS_DE_SAIR[0]}h e ${HORAS_DE_SAIR.at(-1)}h. Escolha uma hora nesse intervalo.` }, { status: 400 })
            }
        }

        // Atualizar ou Criar em transação
        const updates = validated.configs.map(config => {
            return prisma.followUpConfig.upsert({
                where: {
                    clinicaId_tipo: {
                        clinicaId: cid,
                        tipo: config.tipo,
                    }
                },
                update: {
                    ativo: config.ativo,
                    mensagem: config.mensagem,
                    diasDelay: config.diasDelay,
                    horasDelay: config.horasDelay,
                    procedimentoIds: config.procedimentoIds as any,
                    updatedAt: new Date()
                },
                create: {
                    clinicaId: cid,
                    tipo: config.tipo,
                    ativo: config.ativo,
                    mensagem: config.mensagem,
                    diasDelay: config.diasDelay,
                    horasDelay: config.horasDelay,
                    procedimentoIds: config.procedimentoIds as any,
                }
            })
        })

        // Mudou o prazo de uma mensagem de depois: guarda o de antes, para quem já esperava por ela não ficar sem.
        const antes = await prisma.followUpConfig.findMany({ where: { clinicaId: cid } })
        const prazos = anotarPrazos((clinica?.configuracoes as Record<string, unknown> | null)?.acompanhamentoPrazos, antes, validated.configs.map(c => ({ tipo: c.tipo, diasDelay: c.diasDelay, horasDelay: c.horasDelay })))
        await prisma.$transaction([...updates, ...(prazos ? [prisma.$executeRaw`
            UPDATE users SET configuracoes = jsonb_set(CASE WHEN jsonb_typeof(configuracoes::jsonb) = 'object' THEN configuracoes::jsonb ELSE '{}'::jsonb END, '{acompanhamentoPrazos}', ${JSON.stringify(prazos)}::jsonb, true)
            WHERE id = ${cid}`] : [])])

        return NextResponse.json({ ok: true })
    } catch (err) {
        if (err instanceof z.ZodError) {
            return NextResponse.json({ error: 'Dados inválidos', details: err.issues }, { status: 400 })
        }
        console.error('[POST /api/follow-up] Erro:', err)
        return NextResponse.json({ error: 'Não consegui salvar o acompanhamento' }, { status: 500 })
    }
}
