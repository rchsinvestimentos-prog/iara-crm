import { numeroParaWhatsapp, pareceBrasileiroSemCodigo } from '@/lib/telefone'

/**
 * Números que a clínica bloqueou na tela de Atendimento ("a IARA ignora esses
 * números completamente").
 *
 * A tela grava na coluna `blacklist` (um número por linha). O motor lia
 * `configuracoes.blacklist_whatsapp`, que nenhuma tela grava — por isso
 * bloquear um número não fazia nada.
 */

type ClinicaComBloqueio = {
    blacklist?: string | null
    configuracoes?: unknown
}

/** Menos que isso não é telefone; e texto vazio casaria com todo mundo. */
const MINIMO_DE_DIGITOS = 8

function emLista(valor: unknown): string[] {
    if (Array.isArray(valor)) return valor.map(v => String(v ?? ''))
    if (typeof valor === 'string') return valor.split(/[\n,;]+/)
    return []
}

/**
 * Celular brasileiro chega do WhatsApp com ou sem o nono dígito. Compara
 * DDD + 8 últimos; número de fora do Brasil compara inteiro.
 */
function chave(digitos: string): string {
    return digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)
        ? `br${digitos.slice(2, 4)}${digitos.slice(-8)}`
        : digitos
}

function chavesDoBloqueado(entrada: string): string[] {
    const digitos = numeroParaWhatsapp(entrada)
    if (digitos.length < MINIMO_DE_DIGITOS) return []
    const chaves = [chave(digitos)]
    // A tela põe 55 na frente de tudo. Número da Espanha vira "5534…": tira o
    // 55 quando o que sobra não tem cara de brasileiro.
    const sem55 = digitos.startsWith('55') ? digitos.slice(2) : ''
    if (sem55.length >= 10 && !pareceBrasileiroSemCodigo(sem55)) chaves.push(sem55)
    return chaves
}

export function numeroBloqueado(clinica: ClinicaComBloqueio, telefone: string, canal = 'whatsapp'): boolean {
    const cfg = (clinica.configuracoes as Record<string, unknown> | null) || {}

    if (canal === 'instagram') {
        const quem = telefone.trim().toLowerCase()
        return emLista(cfg.blacklist_instagram)
            .map(ig => ig.trim().replace(/^@/, '').toLowerCase())
            .some(ig => ig !== '' && ig === quem)
    }

    // O número que chega do WhatsApp já vem com o código do país.
    const quem = chave(telefone.replace(/\D/g, ''))
    if (quem.length < MINIMO_DE_DIGITOS) return false
    return [...emLista(clinica.blacklist), ...emLista(cfg.blacklist_whatsapp)]
        .some(n => chavesDoBloqueado(n).includes(quem))
}
