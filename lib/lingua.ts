import { sugerirNome } from '@/lib/nome-do-procedimento'
// ============================================
// LÍNGUA — códigos e traduções que a clínica escreve (serve na tela e no servidor)
// ============================================

/** Os quatro idiomas que a IARA atende (mesmos códigos gravados em users.idioma). */
export type Idioma = 'pt-BR' | 'pt-PT' | 'es' | 'en-US'

/** Língua sem a variante regional. É o que fica gravado em contatos.idioma. */
export type Lingua = 'pt' | 'es' | 'en'

export const LINGUAS: readonly { valor: Lingua; nome: string; sigla: string }[] = [
    { valor: 'pt', nome: 'Português', sigla: 'PT' },
    { valor: 'es', nome: 'Español', sigla: 'ES' },
    { valor: 'en', nome: 'English', sigla: 'EN' },
]

/** Aceita o que estiver gravado ('es-ES', 'ES', 'en', 'pt_PT'...) e devolve um dos quatro códigos. */
export function normalizarIdioma(idioma: string | null | undefined): Idioma {
    const i = (idioma || '').toLowerCase().replace('_', '-')
    if (i.startsWith('es')) return 'es'
    if (i.startsWith('en')) return 'en-US'
    if (i === 'pt-pt') return 'pt-PT'
    return 'pt-BR'
}

export function linguaDoIdioma(idioma: string | null | undefined): Lingua {
    const n = normalizarIdioma(idioma)
    return n === 'es' ? 'es' : n === 'en-US' ? 'en' : 'pt'
}

/** Língua escolhida pela clínica ou vinda no link (?l=es). Qualquer outra coisa = null (Automático). */
export function linguaEscolhida(valor: unknown): Lingua | null {
    return valor === 'pt' || valor === 'es' || valor === 'en' ? valor : null
}

/** Converte a língua no idioma completo; português segue a variante da clínica. */
export function idiomaDaLingua(lingua: Lingua, idiomaClinica: string | null | undefined): Idioma {
    if (lingua === 'es') return 'es'
    if (lingua === 'en') return 'en-US'
    return normalizarIdioma(idiomaClinica) === 'pt-PT' ? 'pt-PT' : 'pt-BR'
}

/** Põe a língua no link que vai para a paciente. */
export function linkNaLingua(link: string, lingua: Lingua | null | undefined): string {
    return lingua ? `${link}${link.includes('?') ? '&' : '?'}l=${lingua}` : link
}

// ─── Detecção ───────────────────────────────────────────────────────────────
// Por palavras típicas de cada língua. Só entram palavras que NÃO existem nas
// outras duas: "para", "que", "como", "no", "da", "do", "vale", "horario" ficam
// de fora porque aparecem em português, espanhol e/ou inglês. Mensagem curta e
// neutra ("ok", "👍", "15h") devolve null.
const PALAVRAS: Record<Lingua, Set<string>> = {
    pt: new Set([
        'oi', 'olá', 'ola', 'obrigada', 'obrigado', 'obg', 'você', 'voce', 'vc', 'vcs', 'não', 'nao', 'sim',
        'tá', 'ta', 'tô', 'pra', 'pro', 'quanto', 'quanta', 'custa', 'custam', 'quero', 'posso', 'pode', 'podem',
        'tem', 'tenho', 'fala', 'falar', 'falo', 'português', 'agendar', 'agendamento', 'horário', 'preciso',
        'muito', 'muita', 'mas', 'é', 'e', 'estou', 'amanhã', 'amanha', 'quinta', 'segunda', 'terça',
        'terca', 'quarta', 'sexta', 'hoje', 'agora', 'também', 'tambem', 'onde', 'quando', 'isso', 'isto',
        'bem', 'boa', 'bom', 'senhora', 'com', 'meu', 'minha', 'sobrancelha', 'sobrancelhas', 'unhas',
        'ao', 'na', 'beleza', 'né', 'gente', 'tudo', 'vou', 'vai', 'gostaria', 'ainda', 'depois', 'então',
        'entao', 'já', 'consegue', 'vocês', 'voces', 'dela', 'dele', 'nossa', 'aí',
    ]),
    es: new Set([
        'hola', 'buenas', 'buenos', 'gracias', 'cuánto', 'cuanto', 'cuánta', 'cuesta', 'cuestan', 'quiero',
        'quería', 'quisiera', 'puedo', 'puedes', 'podéis', 'podría', 'tienes', 'tenéis', 'teneis', 'tengo',
        'tienen', 'hablas', 'habla', 'hablan', 'hablo', 'español', 'espanol', 'castellano', 'sí', 'cita', 'citas',
        'precio', 'precios', 'necesito', 'muy', 'pero', 'el', 'los', 'las', 'y', 'es', 'estoy', 'estás',
        'usted', 'ustedes', 'vosotros', 'vosotras', 'mañana', 'jueves', 'lunes', 'martes', 'miércoles',
        'miercoles', 'viernes', 'hoy', 'ahora', 'también', 'qué', 'cómo', 'dónde', 'cuándo', 'donde', 'cuando',
        'eso', 'esto', 'bien', 'bueno', 'señora', 'hueco', 'con', 'del', 'al', 'hacer', 'hecho', 'cejas',
        'labios', 'uñas', 'piel', 'mi', 'mis', 'su', 'sus', 'ya', 'hay', 'hasta', 'gustaría', 'gustaria',
        'vuestro', 'vuestra', 'guay', 'aquí', 'allí', 'luego', 'después', 'entonces',
    ]),
    // Sem as palavras inglesas que brasileira usa no meio do português
    // ("hi", "lips", "brows", "good", "price", "book", "like", "just"):
    // "Oi, quero fazer lips" não pode virar conversa em inglês.
    en: new Set([
        'hello', 'thanks', 'thank', 'you', 'your', "you're", 'is', 'are', 'the', 'and', 'how',
        'much', 'what', 'when', 'where', 'can', 'could', 'would', 'i', "i'm", 'im', 'does', 'have', 'has',
        'appointment', 'available', 'availability', 'tomorrow', 'today',
        'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'please', 'yes',
        'morning', 'afternoon', 'evening', 'eyebrows', 'want', 'need', 'it',
        'my', 'this', 'that', 'with', 'there', 'will', 'be', 'am', 'was', 'speak', 'english', 'of',
        'which', 'any', 'next', 'week', 'about', 'sure', 'thx',
    ]),
}

/**
 * Tira os marcadores que o próprio sistema põe na mensagem — "[ÁUDIO RECEBIDO
 * E TRANSCRITO PARA VOCÊ]: ...", "[IMAGE ENVIADO]" — que são português e
 * fariam toda paciente parecer brasileira.
 */
function semMarcadores(texto: string): string {
    return texto.replace(/\[[^\]]*\]:?/g, ' ')
}

/**
 * Língua de um texto curto de WhatsApp, ou null quando não dá para saber.
 * Só decide quando uma língua ganha das outras duas com pelo menos `minimo`
 * pontos (uma palavra típica = 1 ponto; ñ ¿ ¡ ã õ ç = 2).
 */
export function detectarLingua(texto: string | null | undefined, minimo = 1): Lingua | null {
    if (!texto) return null
    const limpo = semMarcadores(texto).toLowerCase()
    const pontos: Record<Lingua, number> = { pt: 0, es: 0, en: 0 }

    // Letras e sinais que só uma das línguas usa valem mais que uma palavra.
    if (/[ñ¿¡]/.test(limpo)) pontos.es += 2
    if (/[ãõç]/.test(limpo)) pontos.pt += 2

    for (const palavra of limpo.match(/[\p{L}']+/gu) || []) {
        for (const lingua of ['pt', 'es', 'en'] as Lingua[]) {
            if (PALAVRAS[lingua].has(palavra)) pontos[lingua]++
        }
    }

    const ordem = (Object.entries(pontos) as [Lingua, number][]).sort((a, b) => b[1] - a[1])
    const [primeira, segunda] = ordem
    if (primeira[1] < Math.max(1, minimo) || primeira[1] === segunda[1]) return null
    return primeira[0]
}

// ─── Traduções ───────────────────────────────────────────────────────────────
// O texto de sempre continua no lugar dele e vale como o texto na língua da
// clínica. As outras línguas são opcionais e ficam em
// users.configuracoes.traducoes = { "procedimento:12": { es: { nome: "…" } } }.

export type Traducoes = Partial<Record<Lingua, Record<string, string>>>

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {})

/**
 * Marca do texto original que foi traduzido, gravada junto como "campo:de".
 * Se a clínica muda o original depois, a marca não bate e a tradução antiga
 * deixa de valer: melhor a paciente ler a orientação certa na língua da
 * clínica do que a errada na dela.
 */
export function marcaDoTexto(texto: string | null | undefined): string {
    const t = (texto || '').replace(/\r\n/g, '\n').trim()
    let a = 0x811c9dc5, b = 5381
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0 }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

/** A tradução de um campo, só se foi feita sobre o texto original de agora. */
export function traducaoEmDia(textos: unknown, campo: string, original: string | null | undefined): string | undefined {
    const t = objeto(textos), v = t[campo], de = t[`${campo}:de`]
    if (typeof v !== 'string' || !v.trim()) return undefined
    return typeof de === 'string' && de !== marcaDoTexto(original) ? undefined : v
}

/** Pergunta da anamnese. `de` e `opcoesDe` são as marcas dos originais traduzidos. */
export type PerguntaTraduzida = { label?: string; de?: string; opcoes?: string[]; opcoesDe?: string[] }
type PerguntaDaFicha = { label: string; opcoes?: string[]; traducoes?: Partial<Record<Lingua, PerguntaTraduzida>> }

/** A pergunta que toda ficha nova já traz. Esta é nossa e segue o idioma escolhido; a que a clínica escreve, só ela traduz. */
export const PERGUNTA_PRONTA: Record<Lingua, string> = { pt: 'Você possui alguma alergia?', es: '¿Tienes alguna alergia?', en: 'Do you have any allergies?' }

export function perguntaNaLingua(q: PerguntaDaFicha, lingua: Lingua | null | undefined): string {
    const tr = lingua ? q.traducoes?.[lingua] : undefined
    if (tr?.label?.trim() && (!tr.de || tr.de === marcaDoTexto(q.label))) return tr.label
    return lingua && Object.values(PERGUNTA_PRONTA).includes(q.label.trim()) ? PERGUNTA_PRONTA[lingua] : q.label
}

/**
 * A opção na língua da paciente. A resposta é dado de saúde: se a lista mudou
 * depois da tradução, ou não tem o mesmo tamanho, ela lê a opção original.
 */
export function opcaoNaLingua(q: PerguntaDaFicha, lingua: Lingua | null | undefined, valor: string): string {
    const tr = lingua ? q.traducoes?.[lingua] : undefined, originais = q.opcoes || []
    if (!opcoesEmDia(q, tr)) return valor
    return tr!.opcoes![originais.indexOf(valor)]?.trim() || valor
}

export function opcoesEmDia(q: PerguntaDaFicha, tr: PerguntaTraduzida | undefined): boolean {
    const originais = q.opcoes || []
    return !!tr?.opcoes && tr.opcoes.length === originais.length
        && (!tr.opcoesDe || tr.opcoesDe.join() === originais.map(marcaDoTexto).join())
}

/** Só línguas e campos conhecidos, só texto, sem os vazios. */
export function limparTraducoes(x: unknown, campos: readonly string[], max = 5000): Traducoes {
    const saida: Traducoes = {}
    for (const { valor: lingua } of LINGUAS) {
        const textos = objeto(objeto(x)[lingua])
        const bons = campos.flatMap(c => { const v = textos[c]; return typeof v === 'string' && v.trim() ? [[c, v.trim().slice(0, max)], ...(typeof textos[`${c}:de`] === 'string' ? [[`${c}:de`, (textos[`${c}:de`] as string).slice(0, 20)]] : [])] : [] })
        if (bons.length) saida[lingua] = Object.fromEntries(bons)
    }
    return saida
}

export function traducoesDe(configuracoes: unknown, alvo: string): Traducoes {
    return objeto(objeto(configuracoes).traducoes)[alvo] as Traducoes | undefined || {}
}

export type TextoDaClinica = { idioma?: string | null; configuracoes?: unknown }

/** O texto da clínica na língua da paciente. Sem tradução (ou com ela desatualizada), devolve o texto original. */
export function naLingua<T extends string | null | undefined>(clinica: TextoDaClinica, idiomaPaciente: string | null | undefined, alvo: string, campo: string, original: T): T | string {
    const lingua = linguaDoIdioma(idiomaPaciente)
    // O nome do procedimento pode estar em português numa clínica que atende em espanhol: vale o que ela confirmou e, até lá, a sugestão da lista (lib/nome-do-procedimento.ts).
    if (!original || (campo !== 'nome' && lingua === linguaDoIdioma(clinica.idioma))) return original
    return traducaoEmDia(traducoesDe(clinica.configuracoes, alvo)[lingua], campo, original) ?? (campo === 'nome' && alvo.startsWith('procedimento:') ? sugerirNome(original, lingua) : null) ?? original
}
