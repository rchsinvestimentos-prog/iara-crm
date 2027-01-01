// O que é estranho (sinal por conferir, dois no mesmo horário, fora do expediente) o servidor não grava: devolve
// perguntas. Aqui elas viram uma janelinha, e o mesmo pedido vai de novo com o que ela confirmou.

import { confirmar } from '@/lib/dentro'

/** `reservar` = a pergunta do tempo curto: os minutos que o procedimento leva (lib/agenda/tempo-curto.ts). */
export type PerguntaDaAgenda = { chave: string; texto: string; valores?: Record<string, string>; reservar?: number }
type T = (texto: string, v?: Record<string, string>) => string

export const textoDasPerguntas = (t: T, perguntas: PerguntaDaAgenda[]) => perguntas.map(p => t(p.texto, p.valores)).join('\n\n')

/** null = ela leu e voltou atrás: nada foi gravado. */
export async function mudarAgendamento(t: T, corpo: { status?: string } & Record<string, unknown>): Promise<{ ok: boolean; status: number; dados: any } | null> {
    const aceitas: string[] = []
    for (;;) {
        const res = await fetch('/api/calendario', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...corpo, confirmado: aceitas }) })
        const dados = await res.json().catch(() => ({}))
        const perguntas: PerguntaDaAgenda[] = (res.status === 409 && dados.perguntas) || []
        if (!perguntas.some(p => !aceitas.includes(p.chave))) return { ok: res.ok, status: res.status, dados }
        // O sinal tem três saídas: já recebeu, confirma sem ele, ou volta. "Recebi" fica anotado no horário.
        const sinal = perguntas.find(p => p.chave === 'sinal' && !aceitas.includes(p.chave))
        if (sinal) {
            if (await confirmar(textoDasPerguntas(t, [sinal]), { sim: t('Já recebi'), nao: t('Ainda não') })) corpo = { ...corpo, sinalPago: true }
            else if (!(await confirmar(t('O sinal ainda não entrou. Confirmar o horário mesmo assim?'), { sim: t('Confirmar sem o sinal'), nao: t('Voltar') }))) return null
            aceitas.push('sinal')
            continue
        }
        if (!(await confirmar(textoDasPerguntas(t, perguntas), { sim: corpo.status === 'confirmado' ? t('Confirmar mesmo assim') : t('Gravar assim mesmo'), nao: t('Voltar') }))) return null
        aceitas.push(...perguntas.map(p => p.chave))
    }
}
