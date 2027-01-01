// A alergia que já está escrita na ficha, para aparecer no alto dela. Aqui só se acha e se copia o que alguém escreveu:
// na dúvida, mostra. Serve na tela e no servidor.

const sem = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const FALA = /al+erg/i // alergia, allergy
// Só some a frase que nega tudo e acaba ali: "Não tem alergia", "sin alergias conocidas", "Alergias: não". "Não tem alergia a
// látex, só a dipirona" fica inteira: quem lê decide.
const NEGA_TUDO = /(?:\b(?:sem|nega|nenhuma?|sin|niega|ningun[ao]?|without|not?|(?:nao|no) (?:tem|tenho|possui|refere|relata|e|sou|ha|tiene|tengo|refiere|es|soy|hay)|(?:does|do)(?:n't| not) have|denies)\s+(?:(?:nenhuma?|ningun[ao]?|qualquer|historico de|historial de|known|any|an?|tipo de|uma?|una?)\s+)*al+erg\w*(?:\s+(?:conhecidas?|conocidas?|known|a nada|to anything))?|\bal+erg\w*(?:\s+(?:conhecidas?|conocidas?))?\s*[:?]\s*(?:nao|no|nenhuma?|ningun[ao]?|nega|niega|none|n\/a|-+))[\s.!]*$/i
const SO_NAO = /^\s*(?:nao|no|nenhuma?|ningun[ao]?|nega|niega|none|false|n\/a|-*)\s*(?:(?:tenho|tem|tengo|tiene|possuo|i do not|i don't)\s*(?:nenhuma?|ningun[ao]?)?(?:\s*al+ergias?)?)?[.!\s]*$/i
// "Não tem alergia. Só a dipirona.": a frase de baixo desfaz a de cima.
const MUDA = /^\W*(?:so|somente|apenas|mas|porem|exceto|menos|fora|salvo|solo|solamente|pero|excepto|sino|only|but|except)\b/i
const negaTudo = (f: string) => { const s = sem(f), m = s.match(NEGA_TUDO); return !!m && !FALA.test(s.slice(0, m.index)) }

/** As frases que falam de alergia num texto solto. */
export function alergiasDoTexto(texto: string | null | undefined): string[] {
    // "Alergias:" e a lista embaixo são uma frase só.
    const t = (texto || '').replace(/:[ \t]*\n\s*[^\n]+(?:\n\s*[-•*][^\n]*)*/g, l => l.replace(/:[ \t]*\n\s*(?:[-•*]\s*)?/, ': ').replace(/\n\s*[-•*]\s*/g, ', '))
    const frases = t.split(/\n|(?<=[.!])\s+/).map(f => f.trim()).filter(Boolean)
    return frases.flatMap((f, i) => {
        if (!FALA.test(sem(f))) return []
        const muda = frases[i + 1] && MUDA.test(sem(frases[i + 1]))
        return muda ? [`${f} ${frases[i + 1]}`] : negaTudo(f) ? [] : [f]
    })
}

type Ficha = { respostas?: unknown }
const DA_TELA = new Set(['Idioma em que a ficha foi lida', 'Perguntas como a paciente leu', 'Aviso sobre a foto'])
const escrito = (r: unknown): string => Array.isArray(r) ? r.map(escrito).filter(Boolean).join(', ') : r === true ? 'Sim' : r === null || r === undefined || r === false || typeof r === 'object' ? '' : String(r).trim()

/** Tudo o que a ficha desta pessoa diz de alergia: as anotações, a memória da IARA e as fichas de saúde respondidas. */
export function alergiasDa(p: { notas?: string | null; memoriaIA?: string | null }, fichas: Ficha[] = []): string[] {
    const respondeu = fichas.flatMap(f => Object.entries((f.respostas && typeof f.respostas === 'object' ? f.respostas : {}) as Record<string, unknown>).flatMap(([pergunta, r]) => {
        const resposta = escrito(r)
        if (DA_TELA.has(pergunta) || !resposta || SO_NAO.test(sem(resposta)) || (FALA.test(sem(pergunta)) && negaTudo(resposta))) return []
        return FALA.test(sem(pergunta)) ? [`${pergunta} ${resposta}`] : alergiasDoTexto(resposta)
    }))
    return [...new Map([...alergiasDoTexto(p.notas), ...alergiasDoTexto(p.memoriaIA), ...respondeu].map(f => [sem(f).toLowerCase(), f])).values()]
}
