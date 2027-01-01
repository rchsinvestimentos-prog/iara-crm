import type { Lingua } from './lingua'

// O tempo de cada mensagem automática da tela Acompanhamento. A tela, a rota que grava e o disparo usam ESTAS regras,
// para o que a clínica escolhe ser o que acontece. Quem decide se está na hora é lib/acompanhamento-hora.ts (servidor).
//
// Até 31/12/2026 o disparo contava "24 horas" a partir da meia-noite do dia da consulta (a hora mora em outro campo) e no
// relógio do servidor: a mensagem podia sair de madrugada, e o tempo não podia ser mudado.

type Jeito = 'horas-antes' | 'hora-do-dia' | 'horas-depois' | 'dias-depois'
export type Tempo = { jeito: Jeito; padrao: number; min: number; max: number; opcoes?: number[] }

/** De 1 a `n` dias, em horas: é assim que essas mensagens guardam o tempo. */
const emDias = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) * 24)

export const TEMPOS: Record<string, Tempo> = {
    // Menos de 12 horas cairia na madrugada de quem tem horário cedo.
    anamnese_24h: { jeito: 'horas-antes', padrao: 24, min: 12, max: 14 * 24, opcoes: [12, ...emDias(14)] },
    lembrete_dia: { jeito: 'hora-do-dia', padrao: 8, min: 7, max: 20, opcoes: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] },
    pos_24h: { jeito: 'horas-depois', padrao: 24, min: 2, max: 30 * 24, opcoes: [2, 4, 6, 12, ...emDias(30)] },
    retorno_30d: { jeito: 'dias-depois', padrao: 30, min: 1, max: 365 },
    pos_3meses: { jeito: 'dias-depois', padrao: 90, min: 1, max: 365 },
    pos_6meses: { jeito: 'dias-depois', padrao: 180, min: 1, max: 365 },
}

export type Guardado = { tipo: string; horasDelay?: number | null; diasDelay?: number | null }

export const cabe = (t: Tempo, n: unknown): n is number => Number.isInteger(n) && (n as number) >= t.min && (n as number) <= t.max

/** O tempo escolhido pela clínica, ou o padrão de quem nunca escolheu. */
export function quantoTempo(c: Guardado): number {
    const t = TEMPOS[c.tipo]
    if (!t) return 0
    const n = t.jeito === 'dias-depois' ? c.diasDelay : c.horasDelay
    return cabe(t, n) ? n : t.padrao
}

/** A que horas as mensagens de DEPOIS podem sair, quando a clínica escolhe. */
export const HORAS_DE_SAIR = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

/**
 * A hora escolhida para uma mensagem de depois. Mora no campo que o tempo dela não usa: `horasDelay` nas contadas em dias,
 * `diasDelay` na contada em horas, e nesta só quando o tempo dá dias inteiros. null = como sempre foi: a partir das 8h ou,
 * na contada em horas, assim que elas se completam.
 */
export function horaDeSair(c: Guardado): number | null {
    const jeito = TEMPOS[c.tipo]?.jeito
    const h = jeito === 'dias-depois' ? c.horasDelay : jeito === 'horas-depois' && quantoTempo(c) % 24 === 0 ? c.diasDelay : null
    return h != null && HORAS_DE_SAIR.includes(h) ? h : null
}

/** O lembrete pode sair no próprio dia ou até este tanto de dias antes. O dia mora em `diasDelay` e a hora em `horasDelay`. */
export const MAIS_CEDO = 14

/** Quantos dias antes sai o lembrete. 0 = no próprio dia, como é para quem nunca mexeu. */
export const diasAntes = (c: Guardado) => TEMPOS[c.tipo]?.jeito === 'hora-do-dia' && Number.isInteger(c.diasDelay) && c.diasDelay! >= 1 && c.diasDelay! <= MAIS_CEDO ? c.diasDelay! : 0

/**
 * Os lembretes que a cliente recebe, somando os daqui e os dois da tela Aplicativo: no máximo um antes do dia e um no dia. O
 * daqui só sai para horário Confirmado e, quando sai dias antes, toma o lugar do de um dia antes. Com ele ligado, esta lista é a
 * da Confirmada; a de quem ainda não está é `lembretesQueSaem(null, app)`. As duas telas mostram esta lista, e os disparos a seguem.
 */
/** O texto com o mapa e o link de avaliação no lugar. Sem um deles, sai o convite para tocar nele, e pode não sobrar nada: aí a mensagem não sai. */
export const comOsLinks = (texto: string, mapa: string, avaliacao: string) => comLink(comLink(texto, '{link_maps}', mapa), '{link_avaliacao_google}', avaliacao)
export const ficaVazio = (mensagem: string, c: { linkMaps?: string | null; endereco?: string | null }) => !comOsLinks(mensagem, linkDoMapa(c), linkCerto(c.linkMaps)).trim()

export const tomaOLugarDaVespera = (lembrete: (Guardado & { ativo: boolean }) | null | undefined) => !!lembrete?.ativo && diasAntes(lembrete) > 0
export type Lembrete = { frase: string; n?: number; h?: number }
export function lembretesQueSaem(lembrete: (Guardado & { ativo: boolean }) | null | undefined, app: { vespera?: boolean; duasHoras?: boolean }): Lembrete[] {
    const h = lembrete?.ativo ? quantoTempo(lembrete) : 0, n = lembrete?.ativo ? diasAntes(lembrete) : 0, noDia = !!lembrete?.ativo && !n
    const l: Lembrete[] = []
    if (n) l.push({ frase: n === 1 ? '1 dia antes, às {h}h' : '{n} dias antes, às {h}h', n, h })
    else if (app.vespera) l.push({ frase: 'um dia antes, de manhã' })
    if (noDia && app.duasHoras) l.push({ frase: 'no dia, às {h}h ou duas horas antes: só o que vier primeiro', h })
    else if (noDia) l.push({ frase: 'no dia, às {h}h', h })
    else if (app.duasHoras) l.push({ frase: 'duas horas antes' })
    return l
}

/** Disparo parado, ou atendimento marcado como Realizado mais tarde: a mensagem ainda sai com este atraso; depois, não. */
export const DIAS_DE_ATRASO = 2

/** Nas mensagens de depois: em quantos dias, contados do atendimento, dá para marcar Realizado e a mensagem ainda sair. */
export const diasParaMarcar = (t: Tempo, n: number) => (t.jeito === 'dias-depois' ? n : Math.floor(n / 24)) + DIAS_DE_ATRASO

/** Em palavras, como a tela mostra. */
export function tempoPorExtenso(t: Tempo, n: number, tr: (frase: string, v?: Record<string, string | number>) => string = (s, v) => s.replace(/\{(\w+)\}/g, (_, c) => String(v?.[c] ?? ''))): string {
    if (t.jeito === 'hora-do-dia') return tr('Às {n}h', { n })
    const emDias = t.jeito === 'dias-depois' || (n >= 24 && n % 24 === 0), q = emDias && t.jeito !== 'dias-depois' ? n / 24 : n
    if (t.jeito === 'horas-antes') return tr(!emDias ? '{n} horas antes' : q === 1 ? '{n} dia antes' : '{n} dias antes', { n: q })
    return tr(!emDias ? '{n} horas depois' : q === 1 ? '{n} dia depois' : '{n} dias depois', { n: q })
}

// ─── O que entra no texto ──────────────────────────────────────────────────

/**
 * Os textos prontos, nas três línguas: a cliente recebe na dela. `lembrete_antes` é o lembrete que sai dias antes: "hoje" só
 * serve para quem recebe no próprio dia, e antes disso vai {dia}, que vira "amanhã" ou a data.
 */
const PRONTOS: Record<Lingua, Record<string, string>> = {
    pt: {
        anamnese_24h: 'Olá, {nome_cliente}! 💜 Seu atendimento está chegando! Para agilizarmos sua consulta, por favor preencha e assine sua Ficha de Anamnese digital pelo link seguro:\n\n{link_anamnese}\n\nÉ rapidinho e super seguro! Até logo.',
        lembrete_dia: 'Oi {nome_cliente}! Passando pra lembrar que hoje às {horario} é o seu horário marcado! 📍 Te aguardamos na {endereco_clinica}. Se precisar de rotas, segue o Maps:\n\n{link_maps}\n\nConfirma que está vindo? 😊',
        lembrete_antes: 'Oi {nome_cliente}! Passando pra lembrar do seu horário marcado: {dia}, às {horario}! 📍 Te aguardamos na {endereco_clinica}. Se precisar de rotas, segue o Maps:\n\n{link_maps}\n\nConfirma que você vem? 😊',
        pos_24h: 'Olá, {nome_cliente}! Passando para saber se deu tudo certo no seu procedimento e se você está amando o resultado! 😍 Se você gostou, poderia dar uma nota rápida no Google? Nos ajuda muito:\n\n{link_avaliacao_google}\n\nLembra de seguir os cuidados recomendados!',
        retorno_30d: 'Oi {nome_cliente}! 💜 Já faz 30 dias do seu procedimento e está na hora de realizar a sua consulta de retoque para garantir que o resultado fique impecável! Vamos marcar? Qual dia fica melhor para você?',
        pos_3meses: 'Oi {nome_cliente}! 💜 Passando pra saber como está o resultado do seu procedimento após 3 meses! Está tudo certinho e no lugar? Se precisar dar um pulinho aqui na clínica para dar uma olhadinha, é só me falar!',
        pos_6meses: 'Oi {nome_cliente}! Já faz 6 meses desde o seu último procedimento! 😱 O tempo passa rápido, né? Que tal darmos um pulo na clínica para ver como estão as sobrancelhas e renovar o seu olhar? Me diga se quer ver os horários livres!',
    },
    es: {
        anamnese_24h: '¡Hola, {nome_cliente}! 💜 ¡Tu cita se acerca! Para que todo vaya más rápido, rellena y firma tu ficha de salud en este enlace seguro:\n\n{link_anamnese}\n\nEs rápido y muy seguro. ¡Hasta pronto!',
        lembrete_dia: '¡Hola, {nome_cliente}! Te recordamos que hoy a las {horario} tienes tu cita. 📍 Te esperamos en {endereco_clinica}. Si necesitas indicaciones, aquí tienes el mapa:\n\n{link_maps}\n\n¿Nos confirmas que vienes? 😊',
        lembrete_antes: '¡Hola, {nome_cliente}! Te recordamos tu cita: {dia}, a las {horario}. 📍 Te esperamos en {endereco_clinica}. Si necesitas indicaciones, aquí tienes el mapa:\n\n{link_maps}\n\n¿Nos confirmas que vienes? 😊',
        pos_24h: '¡Hola, {nome_cliente}! Te escribo para saber si todo ha ido bien con tu tratamiento y si te encanta el resultado. 😍 Si te ha gustado, ¿nos dejas una nota rápida en Google? Nos ayuda mucho:\n\n{link_avaliacao_google}\n\n¡Recuerda seguir los cuidados recomendados!',
        retorno_30d: '¡Hola, {nome_cliente}! 💜 Ya han pasado 30 días desde tu tratamiento y es el momento de tu cita de retoque, para que el resultado quede impecable. ¿La reservamos? ¿Qué día te viene mejor?',
        pos_3meses: '¡Hola, {nome_cliente}! 💜 Quería saber cómo sigue el resultado de tu tratamiento después de 3 meses. ¿Está todo bien? Si quieres pasarte por la clínica para que le echemos un vistazo, ¡dímelo!',
        pos_6meses: '¡Hola, {nome_cliente}! ¡Ya han pasado 6 meses desde tu último tratamiento! 😱 El tiempo vuela, ¿verdad? ¿Qué tal si te pasas por la clínica para ver cómo están tus cejas y renovar tu mirada? ¡Dime si quieres ver los horarios libres!',
    },
    en: {
        anamnese_24h: 'Hi {nome_cliente}! 💜 Your appointment is coming up! To save you time, please fill in and sign your health form using this secure link:\n\n{link_anamnese}\n\nIt is quick and very secure. See you soon!',
        lembrete_dia: 'Hi {nome_cliente}! Just a reminder that your appointment is today at {horario}. 📍 We look forward to seeing you at {endereco_clinica}. If you need directions, here is the map:\n\n{link_maps}\n\nCan you confirm you are coming? 😊',
        lembrete_antes: 'Hi {nome_cliente}! Just a reminder of your appointment: {dia}, at {horario}. 📍 We look forward to seeing you at {endereco_clinica}. If you need directions, here is the map:\n\n{link_maps}\n\nCan you confirm you are coming? 😊',
        pos_24h: 'Hi {nome_cliente}! Just checking that everything went well with your treatment and that you love the result! 😍 If you are happy with it, could you leave us a quick rating on Google? It helps us a lot:\n\n{link_avaliacao_google}\n\nRemember to follow the aftercare instructions!',
        retorno_30d: 'Hi {nome_cliente}! 💜 It has been 30 days since your treatment, so it is time for your touch-up appointment to keep the result flawless. Shall we book it? Which day suits you best?',
        pos_3meses: 'Hi {nome_cliente}! 💜 I wanted to know how your treatment result is looking after 3 months. Is everything fine? If you would like to drop by the clinic so we can take a look, just let me know!',
        pos_6meses: 'Hi {nome_cliente}! It has been 6 months since your last treatment! 😱 Time flies, right? How about stopping by the clinic to see how your eyebrows are doing and refresh your look? Tell me if you want to see the available times!',
    },
}
/** Os que já foram prontos e continuam gravados em clínica antiga. */
const DE_ANTES: Record<string, string> = {
    'Olá, {nome_cliente}! 💜 Falta apenas 24h para o seu atendimento! Para agilizarmos sua consulta, por favor preencha e assine sua Ficha de Anamnese digital pelo link seguro:\n\n{link_anamnese}\n\nÉ rapidinho e super seguro! Até logo.': 'anamnese_24h',
}

const limpo = (texto: string) => texto.replace(/\r\n/g, '\n').trim()
/** Qual dos prontos é este texto, em qualquer língua. undefined = a clínica escreveu. */
const qualPronto = (mensagem: string): [string, Lingua] | undefined => {
    const m = limpo(mensagem)
    for (const l of Object.keys(PRONTOS) as Lingua[]) for (const [qual, texto] of Object.entries(PRONTOS[l])) if (texto === m) return [qual, l]
    return DE_ANTES[m] ? [DE_ANTES[m], 'pt'] : undefined
}

/** O texto pronto na língua pedida. O que a clínica escreveu não se troca: volta null. */
export function prontoNaLingua(mensagem: string, lingua: Lingua): string | null {
    const qual = qualPronto(mensagem)?.[0]
    return qual ? PRONTOS[lingua][qual] : null
}
/** O texto pronto de cada mensagem, para a clínica que está começando. */
export const textoInicial = (tipo: string, lingua: Lingua) => PRONTOS[lingua][tipo]

/** O texto que combina com o prazo, na mesma língua. Só troca um lembrete pronto pelo outro: o que a clínica escreveu fica. */
export function lembreteDoPrazo(mensagem: string, dias: number): string {
    const [qual, lingua] = qualPronto(mensagem) || []
    return lingua && qual!.startsWith('lembrete_') ? PRONTOS[lingua][dias ? 'lembrete_antes' : 'lembrete_dia'] : mensagem
}

/**
 * A ficha de anamnese também sai sozinha para o horário que a própria clínica marcou na agenda? Desligado, como está no ar:
 * lá o horário da agenda não tem ficha ligada, e a varredura pula. Ligar manda mensagem nova para clientes de todas as
 * clínicas: é decisão do Rafael. A varredura e o texto da tela seguem esta linha.
 */
export const FICHA_DA_AGENDA = { ligada: false }

/** Clínica sem endereço preenchido. */
export const NOSSA_CLINICA: Record<Lingua, string> = { pt: 'nossa clínica', es: 'nuestra clínica', en: 'our clinic' }

const HOJE = /\b(hoje|hoy|today)\b/gi
// "Mañana" também é a manhã em espanhol: "a las 10 de la mañana" e "hoy por la mañana" não são o dia seguinte.
const AMANHA = /amanhã|\b(amanha|tomorrow)\b|(?<!\p{L})(?<!\b(?:la|una|esta|cada|toda la)\s)mañana(?!\p{L})/giu
/**
 * A palavra do texto que não combina com o prazo: "hoje" numa mensagem que sai dias antes. "Amanhã" nunca combina, nem
 * com 1 dia antes: quem marca no mesmo dia recebe o lembrete nesse dia. '' = nenhuma.
 */
export const diaErrado = (mensagem: string, dias: number) => (dias > 0 && mensagem.match(HOJE)?.[0]) || mensagem.match(AMANHA)?.[0] || ''
/** O mesmo texto com {dia} no lugar da palavra que não combina. */
export const comDiaCerto = (mensagem: string, dias: number) => (dias > 0 ? mensagem.replace(HOJE, '{dia}') : mensagem).replace(AMANHA, '{dia}')

/** Link que dá para tocar no WhatsApp. Com texto junto ("Google: https://…") vale só o endereço; o que não parece endereço conta como vazio. */
export const linkCerto = (link: string | null | undefined) => {
    const l = (link || '').trim()
    return l.match(/https?:\/\/[^\s<>"']+\.[^\s<>"']+/i)?.[0].replace(/[.,;)\]]+$/, '') || (/^\S+\.\S+$/.test(l) ? l : '')
}

/** O mapa da clínica: o link que ela preencheu ou, sem ele, o do endereço, como a tela Configurar IARA monta. */
export const linkDoMapa = (c: { linkMaps?: string | null; endereco?: string | null }) =>
    linkCerto(c.linkMaps) || (c.endereco?.trim() ? `https://maps.google.com/maps?q=${encodeURIComponent(c.endereco.trim())}` : '')

/** O que faz de uma frase um pedido para tocar no link. "Avaliação" pode ser a consulta, e "chegar", o horário: sozinhas não contam. */
const CONVITE: Record<string, RegExp> = {
    '{link_avaliacao_google}': /\bgoogle\b|\bavali(?!a[çc])|\bnota\b|\brese[ñn]a|\breview|\bopini/i,
    '{link_maps}': /\bmapa?s?\b|\brotas?\b|\brutas?\b|\blocaliza[çc]|\bubicaci|\bdirections?\b|\bc[oó]mo (chegar|llegar)\b/i,
}
/** Só vale para a frase que ficou aberta, esperando o link: "Clique aqui:", "Deixe sua avaliação:". */
const APONTA = /\b(aqui|here|links?|abaixo|below|cli(que|ca)|to(que|ca)|acess[ae]|segue|avalia[çc]|enlace)|aquí|👇|👉|⬇/i
/** Frase com recado dentro (hora, número, endereço, cuidado) não é só convite. */
const RECADO = /\d|\{(?!nome_cliente)|\b(chegu?[ea]|chegar|llegar|venh?a|evit[ea]|us[ea]|tra(ga|z)|protetor|maquiagem|maquillaje|jejum)\b(?<!c[oó]mo (chegar|llegar))/i

/** A frase que ficou aberta sem o link: sai o pedaço depois da última vírgula, se era ele o convite, e fecha com ponto. */
function fechar(frase: string, pede: (f: string) => boolean): string {
    const virgula = frase.lastIndexOf(', ')
    const fim = frase.slice(virgula + 1)
    return (virgula > 0 && pede(fim) && !RECADO.test(fim) ? frase.slice(0, virgula) : frase).replace(/[\s:,;👇👉⬇️–-]+$/u, '') + '.'
}

/**
 * Tira do fim do texto a frase que chamava para o link: "Nos ajuda muito:" e o "poderia dar uma nota no Google?" de
 * antes. Olha só as duas últimas frases e, na dúvida, deixa o texto: um convite sem link não atrapalha ninguém, uma
 * orientação que some, sim.
 */
function semConvite(texto: string, etiqueta: string): string {
    const frases = texto.trim().split(/(?<=[.!?…:])\s+/)
    const ultima = frases.pop() || '', anterior = frases.at(-1) || ''
    const aberta = !/[.!?…]$/.test(ultima)
    const convida = (f: string) => !!CONVITE[etiqueta]?.test(f), pede = (f: string) => convida(f) || APONTA.test(f)
    const juntar = (...fim: string[]) => [...frases, ...fim].filter(Boolean).join(' ')
    if (RECADO.test(ultima)) return juntar(aberta ? fechar(ultima, pede) : ultima)
    if (aberta && convida(anterior) && !convida(ultima) && !RECADO.test(anterior)) { frases.pop(); return juntar() }
    if (convida(ultima) || (aberta && APONTA.test(ultima))) return juntar()
    return juntar(aberta && ultima ? fechar(ultima, pede) : ultima)
}

/**
 * Põe o link no lugar da etiqueta. Sem link, a cliente não pode receber nem as chaves nem "clique aqui:" e nada depois:
 * sai a frase que pedia o clique. Volta '' quando a mensagem era só isso: aí não há o que mandar.
 */
export function comLink(texto: string, etiqueta: string, link: string): string {
    if (link) return texto.split(etiqueta).join(link)
    const onde = texto.indexOf(etiqueta)
    if (onde < 0) return texto
    const antes = texto.slice(0, onde).trimEnd()
    // O resto da frase em que a etiqueta estava também sai ("avalie em {link}, por favor."), se não levar recado.
    const depois = texto.slice(onde + etiqueta.length)
        .replace(/^[^\n\p{Lu}]*?(?:[.!?…]+(?=\s|$)|(?=\n|\p{Lu}|$))/u, resto => RECADO.test(resto) ? resto.replace(/^[\s,;:.!)]*(?:e |y |and )?/i, '').replace(/^./u, l => l.toUpperCase()) : '').trimStart()
    const linha = antes.lastIndexOf('\n') + 1
    const sobrou = comLink([(antes.slice(0, linha) + semConvite(antes.slice(linha), etiqueta)).trimEnd(), depois].filter(Boolean).join('\n\n'), etiqueta, '')
    // Só o "Oi, Ana!" não é mensagem.
    return sobrou.split(/\s+/).length < 4 ? '' : sobrou
}
