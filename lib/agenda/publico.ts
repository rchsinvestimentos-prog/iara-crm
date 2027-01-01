// ============================================
// AGENDA — a porta aberta: o que a paciente faz sem login
// ============================================
// Quem chega aqui pode ser qualquer pessoa da internet. Nada do que o
// navegador diz sobre clínica, preço ou duração é aceito: sai do cadastro.

import { after, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { configDoAplicativo } from '@/lib/aplicativo'
import { mesmoNumero } from '@/lib/telefone'
import { diaNoFuso, fusoValido, instante, minutosDaHora, somarDias } from './calculo'
import { textoDaRecusa } from './mensagens'
import type { Recusa } from './reserva'

const usos = new Map<string, number[]>()

/** Trava contra robô: no máximo `max` por janela, contado por chave (IP, telefone). */
export function passou(nome: string, chave: string, max: number, janelaMs: number): boolean {
    const agora = Date.now()
    if (usos.size > 5000) for (const [k, v] of usos) if (agora - v[v.length - 1] > 3_600_000) usos.delete(k)
    const k = `${nome}:${chave}`
    const recentes = (usos.get(k) || []).filter(t => agora - t < janelaMs)
    if (recentes.length >= max) return false
    usos.set(k, [...recentes, agora])
    return true
}

/** O x-real-ip é posto pelo nosso proxy; no x-forwarded-for só o último é confiável. */
export function ipDo(req: Request): string {
    const xff = (req.headers.get('x-forwarded-for') || '').split(',').map(x => x.trim()).filter(Boolean)
    return (req.headers.get('x-real-ip') || xff[xff.length - 1] || 'desconhecido').slice(0, 50)
}

export const erro = (texto: string, status: number, extra: object = {}) => NextResponse.json({ error: texto, ...extra }, { status })
export const MUITAS = () => erro('Muitas tentativas. Espere alguns minutos e tente de novo.', 429)

export function recusaHttp(r: Recusa, idioma: string | null | undefined) {
    return erro(textoDaRecusa(r.motivo, idioma), 409, { motivo: r.motivo, sugestoes: r.sugestoes })
}

/** Roda depois que a resposta já foi para a tela. A falha fica no registro do servidor. */
export function depoisDaResposta(rotulo: string, fazer: () => Promise<unknown>) {
    after(async () => {
        try { await fazer() } catch (err) { console.error(`[${rotulo}] o que vem depois da reserva falhou:`, err) }
    })
}

/** Profissional que aparece no aplicativo, com as regras da clínica. */
export async function profissionalAberta(id: string) {
    const p = await prisma.profissional.findFirst({
        where: { id, ativo: true, noAplicativo: true },
        select: {
            id: true, clinicaId: true,
            clinica: { select: { id: true, idioma: true, timezone: true, configuracoes: true, blacklist: true, cobrarParaAgendar: true, valorSinalPadrao: true, plano: true, linkPagamentoSinal: true, formasPagamento: true, pais: true } },
        },
    })
    if (!p) return null
    const cfg = configDoAplicativo(p.clinica.configuracoes)
    const hoje = diaNoFuso(Date.now(), fusoValido(p.clinica.timezone))
    return { ...p, cfg, hoje, ultimoDia: somarDias(hoje, cfg.ateDias) }
}

export const STATUS_VIVO = ['pendente', 'confirmado']

/** A consulta, se o telefone for mesmo o dela. */
export async function consultaDaPaciente(id: unknown, telefone: unknown) {
    if (typeof id !== 'string' || typeof telefone !== 'string') return { resposta: erro('Faltam dados', 400) }
    const ag = await prisma.agendamento.findUnique({
        where: { id }, include: { clinica: { select: { idioma: true, timezone: true, configuracoes: true } } },
    })
    if (!ag) return { resposta: erro('Agendamento não encontrado', 404) }
    if (!mesmoNumero(telefone, ag.telefone)) return { resposta: erro('Este telefone não é o mesmo do agendamento', 403) }
    if (ag.status === 'cancelado') return { resposta: erro('Este agendamento já foi desmarcado', 400) }
    if (!STATUS_VIVO.includes(ag.status)) return { resposta: erro('Este agendamento não pode mais ser alterado', 400) }

    const trava = motivoParaNaoMexer(ag)
    if (trava) return { resposta: erro(trava, 403) }
    return { ag, cfg: configDoAplicativo(ag.clinica.configuracoes) }
}

type Consulta = { data: Date; horario: string; clinica: { timezone: string | null; configuracoes: unknown } }

/** null = ela pode mudar ou desmarcar sozinha agora. */
export function motivoParaNaoMexer(ag: Consulta): string | null {
    const { mudarHoras } = configDoAplicativo(ag.clinica.configuracoes)
    const inicio = instante(ag.data.toISOString().slice(0, 10), minutosDaHora(ag.horario) ?? 0, fusoValido(ag.clinica.timezone))
    const faltam = (inicio - Date.now()) / 3_600_000
    if (faltam <= 0) return 'Este horário já passou'
    if (mudarHoras < 0) return 'Para mudar ou desmarcar, fale com a clínica pelo WhatsApp'
    if (faltam < mudarHoras) return `Faltam menos de ${mudarHoras} horas. Para mudar ou desmarcar, fale com a clínica pelo WhatsApp`
    return null
}
