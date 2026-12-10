/**
 * Países do endereço da clínica. O país não tem coluna própria: fora do
 * Brasil ele vai no fim do texto do endereço ("..., CP 28013, España"), que é o
 * que a IARA lê e o que o Google Maps precisa para achar o lugar certo.
 */
export const PAISES_ENDERECO = [
    { codigo: 'BR', ddi: '55', nome: 'Brasil', rotulo: '🇧🇷 Brasil', cepExemplo: '80250-104', moeda: 'BRL', fuso: 'America/Sao_Paulo', idioma: 'pt-BR' },
    { codigo: 'ES', ddi: '34', nome: 'España', rotulo: '🇪🇸 España', cepExemplo: '28013', moeda: 'EUR', fuso: 'Europe/Madrid', idioma: 'es' },
    { codigo: 'PT', ddi: '351', nome: 'Portugal', rotulo: '🇵🇹 Portugal', cepExemplo: '1000-001', moeda: 'EUR', fuso: 'Europe/Lisbon', idioma: 'pt-PT' },
    { codigo: 'US', ddi: '1', nome: 'USA', rotulo: '🇺🇸 USA', cepExemplo: '33131', moeda: 'USD', fuso: 'America/New_York', idioma: 'en-US' },
    { codigo: 'AR', ddi: '54', nome: 'Argentina', rotulo: '🇦🇷 Argentina', cepExemplo: 'C1043', moeda: 'ARS', fuso: 'America/Argentina/Buenos_Aires', idioma: 'es' },
    { codigo: 'PY', ddi: '595', nome: 'Paraguay', rotulo: '🇵🇾 Paraguay', cepExemplo: '1209', moeda: 'PYG', fuso: 'America/Asuncion', idioma: 'es' },
    { codigo: 'UY', ddi: '598', nome: 'Uruguay', rotulo: '🇺🇾 Uruguay', cepExemplo: '11000', moeda: 'UYU', fuso: 'America/Montevideo', idioma: 'es' },
    { codigo: 'IT', ddi: '39', nome: 'Italia', rotulo: '🇮🇹 Italia', cepExemplo: '00184', moeda: 'EUR', fuso: 'Europe/Rome', idioma: 'en-US' },
    { codigo: 'GB', ddi: '44', nome: 'United Kingdom', rotulo: '🇬🇧 United Kingdom', cepExemplo: 'SW1A 1AA', moeda: 'GBP', fuso: 'Europe/London', idioma: 'en-US' },
] as const

export type CodigoPais = typeof PAISES_ENDERECO[number]['codigo']

export function paisPorDdi(ddi: string): CodigoPais {
    return PAISES_ENDERECO.find(p => p.ddi === ddi)?.codigo ?? 'BR'
}

/** Junta rua, número, complemento e, fora do Brasil, código postal e país. */
export function montarEndereco(rua: string, numero: string, complemento: string, pais: CodigoPais, codigoPostal: string): string {
    if (!rua.trim()) return ''
    let base = numero.trim() ? `${rua}, ${numero}` : rua
    if (complemento.trim()) base += ` - ${complemento}`
    if (pais === 'BR') return base
    const nome = PAISES_ENDERECO.find(p => p.codigo === pais)!.nome
    return codigoPostal.trim() ? `${base}, CP ${codigoPostal.trim()}, ${nome}` : `${base}, ${nome}`
}

/** Troca só o país e o código postal no fim do endereço, sem remontar o resto. */
export function trocarPaisDoEndereco(enderecoAtual: string, pais: CodigoPais, codigoPostal: string): string {
    const base = separarPaisDoEndereco(enderecoAtual).base
    if (!base) return ''
    if (pais === 'BR') return base
    const nome = PAISES_ENDERECO.find(p => p.codigo === pais)!.nome
    return codigoPostal.trim() ? `${base}, CP ${codigoPostal.trim()}, ${nome}` : `${base}, ${nome}`
}

/**
 * Separa o país (e o código postal, se houver) do fim de um endereço salvo.
 * Endereço sem país conhecido no fim é do Brasil, como os de antes.
 */
export function separarPaisDoEndereco(texto: string): { base: string; pais: CodigoPais | null; codigoPostal: string } {
    const endereco = (texto || '').trim()
    for (const p of PAISES_ENDERECO) {
        if (p.codigo === 'BR') continue
        const fim = `, ${p.nome}`
        if (endereco.endsWith(fim)) {
            const semPais = endereco.slice(0, -fim.length)
            const m = semPais.match(/^(.*),\s*CP\s+([^,]+)$/)
            if (m) return { base: m[1], pais: p.codigo, codigoPostal: m[2].trim() }
            return { base: semPais, pais: p.codigo, codigoPostal: '' }
        }
    }
    return { base: endereco, pais: null, codigoPostal: '' }
}

/**
 * Moeda, fuso e idioma padrão da IARA para a clínica desse país.
 * Itália e Reino Unido ficam em inglês porque a IARA ainda não fala italiano;
 * EUA usa o fuso de Nova York (dá para ajustar no admin).
 */
export function localDoPais(pais: CodigoPais): { pais: CodigoPais; moeda: string; timezone: string; idioma: string } {
    const p = PAISES_ENDERECO.find(x => x.codigo === pais) ?? PAISES_ENDERECO[0]
    return { pais: p.codigo, moeda: p.moeda, timezone: p.fuso, idioma: p.idioma }
}

/** Símbolo da moeda para os preços que a IARA fala. Moeda fora da lista cai em R$. */
export function simboloMoeda(moeda: string | null | undefined): string {
    switch ((moeda || 'BRL').toUpperCase()) {
        case 'EUR': return '€'
        case 'USD': return 'US$'
        case 'GBP': return '£'
        case 'ARS': return '$'
        case 'UYU': return '$U'
        case 'PYG': return '₲'
        default: return 'R$'
    }
}
