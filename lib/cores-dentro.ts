// As cores da clínica dentro do quadro do painel. A ficha traz quatro (escuro, medio, destaque, fundo); daqui saem as
// variáveis da PELE DA MAISON (app/globals.css), com a letra sempre legível: 4,5 para 1 no texto comum. A cor que a
// clínica escolheu só muda de tom quando não daria para ler.

export type CoresDaClinica = { escuro: string; medio: string; destaque: string; fundo: string }

const NOMES = ['escuro', 'medio', 'destaque', 'fundo'] as const
const HEX = /^#[0-9a-fA-F]{6}$/

/** As quatro cores, ou null se faltar uma ou alguma não for #RRGGBB. */
export function lerCores(valor: unknown): CoresDaClinica | null {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
    const v = valor as Record<string, unknown>
    if (!NOMES.every(n => typeof v[n] === 'string' && HEX.test(v[n] as string))) return null
    return { escuro: v.escuro as string, medio: v.medio as string, destaque: v.destaque as string, fundo: v.fundo as string }
}

type RGB = [number, number, number]
const rgb = (h: string): RGB => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB
const hex = (c: RGB) => '#' + c.map(n => Math.round(n).toString(16).padStart(2, '0')).join('')

/** `a` com `quanto` (0 a 1) de `b`. */
export function misturar(a: string, b: string, quanto: number): string {
    const x = rgb(a), y = rgb(b)
    return hex(x.map((n, i) => n + (y[i] - n) * quanto) as RGB)
}

function luz(h: string): number {
    const [r, g, b] = rgb(h).map(n => { const c = n / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contraste(a: string, b: string): number {
    const x = luz(a), y = luz(b)
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** A mesma cor, puxada para `rumo` só o bastante para contrastar `alvo` com todos os fundos. */
function legivel(cor: string, fundos: string[], alvo: number, rumo: string): string {
    for (let q = 0; q <= 1; q += 0.04) {
        const c = misturar(cor, rumo, q)
        if (fundos.every(f => contraste(c, f) >= alvo)) return c
    }
    return rumo
}

const comAlfa = (h: string, a: number) => `rgba(${rgb(h).join(', ')}, ${a})`

const CLARO = '#FFFFFF', PRETO = '#000000'

export function variaveisDaClinica(cores: CoresDaClinica): { modo: 'light' | 'dark'; variaveis: Record<string, string> } {
    // Fundo de tom médio não deixa ler nem letra clara nem escura: vai para o lado mais perto.
    const escuroDeFundo = contraste(cores.fundo, CLARO) > contraste(cores.fundo, PRETO)
    const modo = escuroDeFundo ? 'dark' : 'light'
    const rumo = escuroDeFundo ? CLARO : PRETO
    let fundo = cores.fundo
    for (let q = 0.04; q <= 1 && (escuroDeFundo ? luz(fundo) > 0.05 : luz(fundo) < 0.72); q += 0.04) fundo = misturar(cores.fundo, escuroDeFundo ? PRETO : CLARO, q)

    // Superfícies
    const cartao = misturar(fundo, CLARO, escuroDeFundo ? 0.07 : 0.72)
    const suave = escuroDeFundo ? misturar(fundo, CLARO, 0.1) : misturar(fundo, cores.escuro, 0.03)
    const suave2 = escuroDeFundo ? misturar(fundo, CLARO, 0.14) : misturar(fundo, cores.escuro, 0.07)
    const fundos = [fundo, cartao, suave, suave2]

    // Fundos fortes levam letra branca
    const escuro = legivel(cores.escuro, [CLARO], 9, PRETO)
    const forte = legivel(cores.escuro, [CLARO], 7, PRETO)
    const medio = legivel(cores.medio, [CLARO], 4.6, PRETO)
    const cheio = legivel(cores.destaque, [CLARO], 4.6, PRETO)
    const cheioFim = legivel(misturar(cores.destaque, cores.escuro, 0.4), [CLARO], 4.6, PRETO)

    // Letra sobre as superfícies
    const texto = legivel(escuroDeFundo ? misturar(cores.fundo, CLARO, 0.88) : cores.escuro, fundos, 8, rumo)
    const texto2 = legivel(misturar(texto, fundo, 0.32), fundos, 5, rumo)
    const letra = (cor: string) => legivel(cor, fundos, 4.6, rumo)
    const enfeite = (cor: string) => legivel(cor, [cartao], 1.8, rumo)
    const cinza = (q: number) => misturar(texto, fundo, q)

    const variaveis: Record<string, string> = {
        '--destaque': enfeite(cores.destaque),
        '--destaque-claro': misturar(cores.destaque, CLARO, 0.45),
        '--destaque-fundo': cheio,
        '--destaque-escuro': cheioFim,
        '--destaque-texto': letra(cores.destaque),
        '--sobre-destaque': CLARO,
        '--segunda': enfeite(cores.medio),
        '--segunda-fundo': medio,
        '--segunda-texto': letra(cores.medio),
        '--terceira': enfeite(misturar(cores.destaque, fundo, 0.3)),
        '--terceira-texto': letra(misturar(cores.medio, cores.destaque, 0.5)),
        '--quarta-texto': letra(escuroDeFundo ? '#E3A66E' : '#95561F'),
        '--aviso-verde': letra(escuroDeFundo ? '#06D6A0' : '#0B6B4F'),
        '--aviso-amarelo': letra(escuroDeFundo ? '#F59E0B' : '#8A4B08'),
        '--aviso-vermelho': letra(escuroDeFundo ? '#F87171' : '#B42318'),
        '--forte': forte,
        '--forte-claro': medio,
        '--escuro': escuro,
        '--neutro': misturar(cores.escuro, fundo, escuroDeFundo ? 0.5 : 0.8),

        '--bg-primary': fundo,
        '--bg-secondary': cartao,
        '--bg-card': cartao,
        '--bg-card-hover': cartao,
        '--bg-input': misturar(cartao, CLARO, escuroDeFundo ? 0.03 : 0.5),
        '--bg-subtle': suave,
        '--bg-subtle-2': suave2,
        '--fundo-pagina': `linear-gradient(170deg, ${fundo} 0%, ${misturar(fundo, cores.escuro, 0.04)} 100%)`,

        '--text-primary': texto,
        '--text-secondary': texto2,
        '--text-muted': texto2,
        '--text-on-card': texto,

        '--border-default': comAlfa(texto, 0.14),
        '--border-hover': comAlfa(enfeite(cores.destaque), 0.5),
        '--border-subtle': comAlfa(texto, 0.09),
        '--separator': comAlfa(texto, 0.12),
        '--separator-text': texto2,
        '--link-hover-bg': comAlfa(texto, 0.05),

        '--shadow-glass': `0 20px 36px -26px ${comAlfa(escuro, 0.45)}`,
        '--shadow-card': `0 14px 28px -22px ${comAlfa(escuro, 0.45)}`,
        '--shadow-hover': `0 24px 44px -26px ${comAlfa(escuro, 0.5)}`,
        '--orb-1': comAlfa(cores.destaque, 0.08),
        '--orb-2': comAlfa(cores.medio, 0.07),
        '--orb-3': comAlfa(cores.destaque, 0.05),

        '--active-bg': forte,
        '--active-text': CLARO,
        '--active-glow': comAlfa(forte, 0.2),

        // os cinzas do Tailwind, no tom da clínica (400 e 500 são letra)
        '--color-gray-50': suave, '--color-gray-100': suave2,
        '--color-gray-200': cinza(0.84), '--color-gray-300': escuroDeFundo ? texto2 : cinza(0.72),
        '--color-gray-400': texto2, '--color-gray-500': texto2,
        '--color-gray-600': cinza(0.2), '--color-gray-700': cinza(0.12), '--color-gray-800': cinza(0.05), '--color-gray-900': texto,
    }
    for (const n of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]) variaveis[`--color-slate-${n}`] = variaveis[`--color-gray-${n}`]
    return { modo, variaveis }
}
