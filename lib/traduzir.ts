/** Campos entre chaves e links do original que não aparecem na tradução. */
export function oQueSePerdeu(original: string, traduzido: string): string[] {
    const fixos = original.match(/\{[^{}\s]+\}|https?:\/\/[^\s)]+/g) || []
    return [...new Set(fixos)].filter(f => !traduzido.includes(f))
}
