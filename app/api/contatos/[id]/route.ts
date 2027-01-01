import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { editarContato } from '@/lib/contatos'
import { espelharLaFora } from '@/lib/agenda/depois'
import { anotar, quemE } from '@/lib/agenda/pendencias'
import { anotacoesDaFicha, apagarAnotacoes, levarAnotacao } from '@/lib/agenda/anotacoes'
import { contatoQueChega, ehBasico, respostaBasica, TELEFONE_RUIM } from '@/lib/basico'
import { numeroParaGravar } from '@/lib/telefone'

// PATCH /api/contatos/[id] — Editar contato
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    try {
        const params = await context.params
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const corpo = await request.json()
        const basico = ehBasico(session)
        const dados: Record<string, any> = basico ? contatoQueChega(corpo ?? {}) : corpo
        if (basico && dados.telefone !== undefined && !(dados.telefone = numeroParaGravar(dados.telefone))) return NextResponse.json({ error: TELEFONE_RUIM }, { status: 400 })
        const r = await editarContato(prisma, clinicaId, parseInt(params.id), dados)
        // O compromisso do Google ou da Apple tem o telefone escrito. No acesso básico a agenda não fala com eles.
        // Já está gravado: erro no Google/Apple, ou ao anotar a pendência, vira aviso, não "erro ao salvar".
        let semEspelho = false
        if (!basico && r.mudados?.length) try {
            for (const ag of await prisma.agendamento.findMany({ where: { id: { in: r.mudados }, clinicaId, googleEventId: { not: null } } })) {
                const fora = await espelharLaFora(ag).catch(err => { console.error(`[Contatos] agendamento ${ag.id} não chegou no Google/Apple:`, err); return 'falhou' as const })
                if (fora === 'falhou') { semEspelho = true; await anotar(quemE(ag), ['naoGravei']) }
            }
        } catch (err) { semEspelho = true; console.error(`[Contatos] ficha ${params.id} gravada, calendário de fora não:`, err) }
        if (semEspelho) r.corpo.calendarioFicou = true
        // O que foi anotado nos horários dela acompanha o número novo.
        if (r.deAntes?.length) try {
            const { telefone } = await prisma.contato.findFirstOrThrow({ where: { id: parseInt(params.id), clinicaId }, select: { telefone: true } })
            for (const de of r.deAntes) await levarAnotacao(prisma, clinicaId, de, { nome: de.nome, telefone })
        } catch (err) { r.corpo.anotacaoFicou = true; console.error(`[Contatos] ficha ${params.id}: a anotação da agenda não acompanhou o número:`, err) }
        return NextResponse.json(basico ? respostaBasica(r.corpo) : r.corpo, { status: r.status })
    } catch (err) {
        console.error('Erro PATCH /api/contatos/[id]:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// DELETE /api/contatos/[id] — Deletar contato
export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    try {
        const params = await context.params
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

        const id = parseInt(params.id), anotadas = await anotacoesDaFicha(clinicaId, id)
        const [result] = await prisma.$transaction([prisma.contato.deleteMany({ where: { id, clinicaId } }), apagarAnotacoes(prisma, clinicaId, anotadas)])

        if (result.count === 0) {
            return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })
        }

        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('Erro DELETE /api/contatos/[id]:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
