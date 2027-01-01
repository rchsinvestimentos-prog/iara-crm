import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { criarContato, soNaAgenda } from '@/lib/contatos'
import { contatoBasico, contatoQueChega, ehBasico, respostaBasica, TELEFONE_RUIM } from '@/lib/basico'
import { numeroParaGravar } from '@/lib/telefone'
import { anotacoes, notasDe } from '@/lib/agenda/anotacoes'
import { comSinal } from '@/lib/agenda/sinal'

// GET /api/contatos — Lista contatos com filtros
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const { searchParams } = new URL(request.url)
        const etapa = searchParams.get('etapa')
        const busca = searchParams.get('busca')

        const where: Record<string, unknown> = { clinicaId }
        if (etapa) where.etapa = etapa
        if (busca) {
            where.OR = [
                { nome: { contains: busca, mode: 'insensitive' } },
                { telefone: { contains: busca } },
                { cpf: { contains: busca } },
                { email: { contains: busca, mode: 'insensitive' } },
            ]
        }

        const CABEM = 500
        const contatos = await prisma.contato.findMany({
            where: where as any,
            orderBy: { updatedAt: 'desc' },
            take: CABEM,
        })

        // Quem foi marcada pela agenda pode ainda não ter ficha: com `agenda=1` ela também aparece.
        const agenda = searchParams.get('agenda') ? await soNaAgenda(prisma, clinicaId, busca || '') : null
        // A filha que divide o WhatsApp da mãe não tem ficha própria: o sinal e o que falta vêm com os horários dela.
        const contas = new Map((agenda?.pessoas.length ? await comSinal(clinicaId, agenda.pessoas.flatMap(p => p.horarios)) : []).map(h => [h.id, { conta: h.conta, semLer: h.semLer }]))
        // null = não deu para ler o que foi anotado: a tela diz, em vez de mostrar em branco.
        const anotadas = agenda?.pessoas.length ? await anotacoes(clinicaId).catch(err => { console.error(`[Contatos] clínica ${clinicaId}: não li as anotações de quem está só na agenda:`, err); return null }) : []
        return NextResponse.json({
            contatos: ehBasico(session) ? contatos.map(contatoBasico) : contatos, ...(agenda ? { daAgenda: agenda.pessoas.map(p => ({ ...p, horarios: p.horarios.map(h => ({ ...h, ...contas.get(h.id) })), notas: anotadas && notasDe(anotadas, p) })) } : {}),
            cortou: contatos.length === CABEM || !!agenda?.cortou, // a tela avisa que há mais gente do que cabe
        })
    } catch (err) {
        console.error('Erro GET /api/contatos:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// POST /api/contatos — Criar contato manual (telefone que já tem ficha: 409 com a ficha)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const corpo = await request.json()
        const basico = ehBasico(session)
        const dados: Record<string, any> = basico ? contatoQueChega(corpo ?? {}) : corpo
        if (basico && dados.telefone !== undefined && !(dados.telefone = numeroParaGravar(dados.telefone))) return NextResponse.json({ error: TELEFONE_RUIM }, { status: 400 })
        const r = await criarContato(prisma, clinicaId, dados)
        return NextResponse.json(basico ? respostaBasica(r.corpo) : r.corpo, { status: r.status })
    } catch (err) {
        console.error('Erro POST /api/contatos:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
