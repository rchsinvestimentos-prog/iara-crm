/**
 * Senha do webhook da Evolution (WhatsApp).
 *
 * Sem WEBHOOK_SECRET qualquer pessoa que soubesse o nome de uma instância
 * podia mandar "mensagens de paciente" (ou da doutora) para a IARA. A senha
 * vai no endereço cadastrado em cada instância (?secret=...).
 *
 * A troca é em duas etapas, para nenhuma mensagem se perder:
 *  1. WEBHOOK_SECRET definido: o endereço cadastrado passa a levar a senha (o
 *     guardião regrava todas as instâncias), mas chamada sem senha ainda entra.
 *  2. WEBHOOK_SECRET_OBRIGATORIO=1: chamada sem a senha certa é recusada.
 * Senha ERRADA é recusada já na etapa 1.
 */
const BASE = process.env.EVOLUTION_WEBHOOK_URL || 'https://app.iara.click/api/webhook/evolution'
const SECRET = process.env.WEBHOOK_SECRET || ''
const OBRIGATORIO = process.env.WEBHOOK_SECRET_OBRIGATORIO === '1'

/** Endereço que cada instância da Evolution deve ter cadastrado. */
export function urlWebhookEvolution(): string {
    if (!SECRET) return BASE
    try {
        const u = new URL(BASE)
        u.searchParams.set('secret', SECRET)
        return u.toString()
    } catch {
        // EVOLUTION_WEBHOOK_URL inválida não pode derrubar o webhook inteiro.
        console.error('[Webhook] EVOLUTION_WEBHOOK_URL inválida — usando sem senha')
        return BASE
    }
}

/** 'ok' | 'sem_senha' (aceita na etapa 1) | 'recusar' */
export function conferirSenhaWebhook(recebida: string | null): 'ok' | 'sem_senha' | 'recusar' {
    if (!SECRET) return 'ok'
    if (recebida === SECRET) return 'ok'
    if (recebida) return 'recusar'
    return OBRIGATORIO ? 'recusar' : 'sem_senha'
}
