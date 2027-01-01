// Tudo o que sai sozinho para a cliente, além das seis mensagens do Acompanhamento. Cada linha repete a condição de quem
// envia (app/api/cron/*): mudou lá, muda aqui. A tela conta ligadas e desligadas por esta lista.

import { lerConfigSumidas } from '@/lib/clientes-sumidas'

export type Automatica = { chave: 'vespera' | 'duasHoras' | 'satisfacao' | 'conversou' | 'expediente' | 'aniversario' | 'sumidas'; ligada: boolean }

export function outrasAutomaticas(funcionalidades: Record<string, unknown> | null, configuracoes: unknown): Automatica[] {
    const f = funcionalidades || {}, c = (configuracoes || {}) as { satisfacaoAtiva?: boolean; aniversarioConfig?: Record<string, unknown> }, a = c.aniversarioConfig || {}
    return [
        { chave: 'vespera', ligada: f.lembrete_24h !== false },
        { chave: 'duasHoras', ligada: f.lembrete_2h !== false },
        { chave: 'satisfacao', ligada: c.satisfacaoAtiva !== false },
        { chave: 'conversou', ligada: f.followup_abandono !== false },
        { chave: 'expediente', ligada: f.horario_ponto === true },
        { chave: 'aniversario', ligada: !!a.parabensDia || !!a.avisoMensal || (!!a.descontoAtivo && (!!a.lembretePos7 || !!a.lembretePos15 || !!a.ultimoAviso25)) },
        { chave: 'sumidas', ligada: !!lerConfigSumidas(configuracoes) },
    ]
}
