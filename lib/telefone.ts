/**
 * Número no formato que o WhatsApp entende: código do país + número, só dígitos.
 *
 * Antes, todo número de 10 ou 11 dígitos ganhava 55 na frente. Um celular da
 * Espanha com o código do país também tem 11 dígitos (34 + 9), então as
 * respostas da IARA iam para "5534…" e nunca chegavam.
 *
 * Agora o 55 só entra quando o número tem cara de brasileiro sem o código:
 * DDD que existe no Brasil + celular começando em 9 (11 dígitos), ou 10
 * dígitos (fixo, ou celular antigo sem o nono dígito). Número com "+" ou vindo do WhatsApp (JID)
 * já está no formato internacional e passa como está.
 *
 * Limite conhecido: fixo espanhol (34 9xx…) tem a mesma cara de celular do
 * DDD 34 (Uberlândia) sem o 55. Só acontece com fixo da Espanha sem "+".
 */

const DDDS_BRASIL = new Set([
    11, 12, 13, 14, 15, 16, 17, 18, 19,
    21, 22, 24, 27, 28,
    31, 32, 33, 34, 35, 37, 38,
    41, 42, 43, 44, 45, 46, 47, 48, 49,
    51, 53, 54, 55,
    61, 62, 63, 64, 65, 66, 67, 68, 69,
    71, 73, 74, 75, 77, 79,
    81, 82, 83, 84, 85, 86, 87, 88, 89,
    91, 92, 93, 94, 95, 96, 97, 98, 99,
])

/** DDD brasileiro + número, sem o 55. */
export function pareceBrasileiroSemCodigo(digitos: string): boolean {
    if (digitos.length !== 10 && digitos.length !== 11) return false
    if (!DDDS_BRASIL.has(Number(digitos.slice(0, 2)))) return false
    // 10 dígitos: fixo (2–5) ou celular antigo sem o nono dígito (6–9).
    return digitos.length === 11 ? digitos[2] === '9' : /[2-9]/.test(digitos[2])
}

export function numeroParaWhatsapp(tel: string | null | undefined): string {
    const bruto = String(tel || '').trim()
    const digitos = bruto.replace(/\D/g, '')
    if (!digitos) return ''
    // "+34…" ou "34…@s.whatsapp.net": já vem com o código do país.
    if (bruto.startsWith('+') || bruto.includes('@')) return digitos
    return pareceBrasileiroSemCodigo(digitos) ? `55${digitos}` : digitos
}

/**
 * Número que veio do próprio WhatsApp (webhook): já tem o código do país.
 * Marca com "+" para o envio não tentar adivinhar (paciente do Peru, 51 9…,
 * tem cara de DDD 51 brasileiro).
 */
export function jaInternacional(tel: string | null | undefined): string {
    const digitos = String(tel || '').replace(/\D/g, '')
    return digitos ? `+${digitos}` : ''
}

/**
 * Todas as formas em que este número pode estar gravado: com e sem "+", com e
 * sem o 55, com e sem o nono dígito (contas antigas do WhatsApp chegam sem).
 */
export function variantesDoNumero(tel: string | null | undefined): string[] {
    const n = numeroParaWhatsapp(tel)
    if (!n) return []
    const base = [n]
    if (n.startsWith('55') && n.length === 13 && n[4] === '9') base.push(n.slice(0, 4) + n.slice(5))
    if (n.startsWith('55') && n.length === 12 && /[6-9]/.test(n[4])) base.push(n.slice(0, 4) + '9' + n.slice(4))
    const saida = new Set(base.flatMap(b => b.startsWith('55') && b.length >= 12 ? [b, b.slice(2), `+${b}`] : [b, `+${b}`]))
    saida.add(String(tel).trim())
    return [...saida]
}

/** É a mesma pessoa? Usado para conferir quem muda ou desmarca. */
export function mesmoNumero(a: string | null | undefined, b: string | null | undefined): boolean {
    const digitos = (t: string) => t.replace(/\D/g, '')
    const va = new Set(variantesDoNumero(a).map(digitos))
    return variantesDoNumero(b).some(v => va.has(digitos(v)))
}

/**
 * O número digitado à mão, pronto para gravar: só dígitos, com o código do
 * país. null = não é um WhatsApp possível (faltou dígito, DDD que não existe,
 * letra no meio). Número de fora do Brasil precisa vir com "+".
 */
export function numeroParaGravar(tel: string | null | undefined): string | null {
    const bruto = String(tel || '').trim()
    if (!/^\+?[\d\s().-]+$/.test(bruto)) return null
    const d = bruto.replace(/\D/g, '')
    const brasileiro = d.startsWith('55') && (d.length === 12 || d.length === 13) ? d.slice(2) : bruto.startsWith('+') ? null : d
    if (brasileiro !== null) return pareceBrasileiroSemCodigo(brasileiro) ? `55${brasileiro}` : null
    if (d.startsWith('55') || d.length < 9 || d.length > 15) return null
    // Sem o "+", este seria lido como brasileiro sem o 55 (ex.: Peru, 51 9…).
    return pareceBrasileiroSemCodigo(d) ? `+${d}` : d
}
