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
    // Alemão ainda não existe na IARA: por enquanto ela atende em inglês. Na Suíça também.
    { codigo: 'DE', ddi: '49', nome: 'Deutschland', rotulo: '🇩🇪 Deutschland', cepExemplo: '10115', moeda: 'EUR', fuso: 'Europe/Berlin', idioma: 'en-US' },
    { codigo: 'CH', ddi: '41', nome: 'Switzerland', rotulo: '🇨🇭 Suíça', cepExemplo: '8001', moeda: 'CHF', fuso: 'Europe/Zurich', idioma: 'en-US' },
] as const

export type CodigoPais = typeof PAISES_ENDERECO[number]['codigo']

export function paisPorDdi(ddi: string): CodigoPais {
    return PAISES_ENDERECO.find(p => p.ddi === ddi)?.codigo ?? 'BR'
}

/**
 * O código do país em que um telefone novo começa. Toda clínica nasce com país BR e fuso de São Paulo no cadastro, então
 * esses dois só valem quando dizem outro país. WhatsApp da clínica sem "+" é do Brasil (components/CampoWhatsapp.tsx).
 */
export function ddiDaClinica(c: { whatsappClinica?: string | null; pais?: string | null; timezone?: string | null; idioma?: string | null }): string {
    const zap = (c.whatsappClinica || '').trim(), digitos = zap.replace(/\D/g, '')
    const fora = PAISES_ENDERECO.filter(p => p.codigo !== 'BR')
    const doZap = zap.startsWith('+') ? [...PAISES_ENDERECO].sort((a, b) => b.ddi.length - a.ddi.length).find(p => digitos.startsWith(p.ddi)) : undefined
    const achado = doZap ?? fora.find(p => p.codigo === c.pais) ?? fora.find(p => p.fuso === c.timezone) ?? (digitos ? undefined : fora.find(p => p.idioma === c.idioma))
    return achado?.ddi ?? '55'
}

/** Junta rua, número, complemento e, fora do Brasil, código postal e país. */
export function montarEndereco(rua: string, numero: string, complemento: string, pais: CodigoPais, codigoPostal: string, cidade = ''): string {
    if (!rua.trim()) return ''
    let base = numero.trim() ? `${rua}, ${numero}` : rua
    if (complemento.trim()) base += ` - ${complemento}`
    return comSufixoDoPais(base, pais, codigoPostal, cidade)
}

/** Fim do endereço fora do Brasil: ", CP 28013 (Madrid), España". */
function comSufixoDoPais(base: string, pais: CodigoPais, codigoPostal: string, cidade: string): string {
    if (pais === 'BR') return base
    const nome = PAISES_ENDERECO.find(p => p.codigo === pais)!.nome
    const cp = codigoPostal.trim()
    const cid = cidade.trim()
    if (!cp) return `${base}, ${nome}`
    return cid ? `${base}, CP ${cp} (${cid}), ${nome}` : `${base}, CP ${cp}, ${nome}`
}

/** Troca só o país e o código postal no fim do endereço, sem remontar o resto. */
export function trocarPaisDoEndereco(enderecoAtual: string, pais: CodigoPais, codigoPostal: string, cidade = ''): string {
    const base = separarPaisDoEndereco(enderecoAtual).base
    if (!base) return ''
    return comSufixoDoPais(base, pais, codigoPostal, cidade)
}

/**
 * Separa o país (e o código postal, se houver) do fim de um endereço salvo.
 * Endereço sem país conhecido no fim é do Brasil, como os de antes.
 */
export function separarPaisDoEndereco(texto: string): { base: string; pais: CodigoPais | null; codigoPostal: string; cidade: string } {
    const endereco = (texto || '').trim()
    for (const p of PAISES_ENDERECO) {
        if (p.codigo === 'BR') continue
        const fim = `, ${p.nome}`
        if (endereco.endsWith(fim)) {
            const semPais = endereco.slice(0, -fim.length)
            const m = semPais.match(/^(.*),\s*CP\s+([^,(]+?)\s*(?:\(([^)]*)\))?$/)
            if (m) return { base: m[1], pais: p.codigo, codigoPostal: m[2].trim(), cidade: (m[3] || '').trim() }
            return { base: semPais, pais: p.codigo, codigoPostal: '', cidade: '' }
        }
    }
    return { base: endereco, pais: null, codigoPostal: '', cidade: '' }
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
        case 'CHF': return 'CHF'
        case 'ARS': return '$'
        case 'UYU': return '$U'
        case 'PYG': return '₲'
        default: return 'R$'
    }
}

/**
 * Código postal de fora do Brasil → cidade e região (zippopotam.us, grátis,
 * sem chave). Só devolve rua no Brasil (ViaCEP); lá fora o código postal
 * cobre várias ruas, então vem só cidade e região.
 */
const BUSCA_POSTAL: Partial<Record<CodigoPais, { pais: string; completo: RegExp; consulta?: (cp: string) => string }>> = {
    ES: { pais: 'es', completo: /^\d{5}$/ },
    PT: { pais: 'pt', completo: /^\d{4}-\d{3}$/ },
    US: { pais: 'us', completo: /^\d{5}$/ },
    IT: { pais: 'it', completo: /^\d{5}$/ },
    DE: { pais: 'de', completo: /^\d{5}$/ },
    CH: { pais: 'ch', completo: /^\d{4}$/ },
    GB: { pais: 'gb', completo: /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i, consulta: cp => cp.trim().split(/\s+/)[0].replace(/\d[A-Z]{2}$/i, '') },
}

export function codigoPostalCompleto(pais: CodigoPais, cp: string): boolean {
    const regra = BUSCA_POSTAL[pais]
    return !!regra && regra.completo.test(cp.trim())
}

export async function buscarCidadePorCodigoPostal(pais: CodigoPais, cp: string): Promise<{ cidade: string; regiao: string } | null> {
    const regra = BUSCA_POSTAL[pais]
    if (!regra || !regra.completo.test(cp.trim())) return null
    const chave = regra.consulta ? regra.consulta(cp) : cp.trim()
    const res = await fetch(`https://api.zippopotam.us/${regra.pais}/${encodeURIComponent(chave)}`)
    if (!res.ok) return null // 404 = código postal que não existe
    const dados = await res.json()
    const lugar = dados?.places?.[0]
    if (!lugar?.['place name']) return null
    return { cidade: String(lugar['place name']), regiao: String(lugar.state || '') }
}

/** Moedas que a clínica pode escolher para os preços e o sinal. */
export const MOEDAS = [
    { codigo: 'BRL', rotulo: 'R$ — Real' },
    { codigo: 'EUR', rotulo: '€ — Euro' },
    { codigo: 'USD', rotulo: 'US$ — Dólar' },
    { codigo: 'GBP', rotulo: '£ — Libra' },
    { codigo: 'CHF', rotulo: 'CHF — Franco suíço' },
    { codigo: 'ARS', rotulo: '$ — Peso argentino' },
    { codigo: 'UYU', rotulo: '$U — Peso uruguaio' },
    { codigo: 'PYG', rotulo: '₲ — Guarani' },
] as const

/** Nome da moeda por extenso, para a voz da IARA não ler o símbolo. */
export function moedaPorExtenso(moeda: string | null | undefined): string {
    switch ((moeda || 'BRL').toUpperCase()) {
        case 'EUR': return 'euros'
        case 'USD': return 'dólares'
        case 'GBP': return 'libras'
        case 'CHF': return 'francos suíços'
        case 'ARS': case 'UYU': return 'pesos'
        case 'PYG': return 'guaranis'
        default: return 'reais'
    }
}
