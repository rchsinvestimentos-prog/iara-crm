import { detectarLingua, linguaDoIdioma, type Lingua } from './lingua'

/** Vale quando a clínica não escreveu a mensagem de envio nesta língua. */
export const CONVITE: Record<Lingua, string> = {
    pt: 'Olá, {nome_cliente}! Falta pouco para o seu atendimento. Por favor, preencha a sua ficha de anamnese por este link seguro: {link_anamnese}',
    es: '¡Hola, {nome_cliente}! Falta poco para tu cita. Por favor, rellena tu ficha de salud en este enlace seguro: {link_anamnese}',
    en: 'Hi {nome_cliente}! Your appointment is coming up. Please fill in your health form using this secure link: {link_anamnese}',
}

/**
 * O texto que leva o link da ficha, na língua da paciente: a tradução que a
 * clínica escreveu; senão o texto dela, se já estiver nessa língua; senão o
 * texto padrão. Assim a ficha em inglês não chega com um recado em português.
 */
export function conviteDaAnamnese(texto: string | null | undefined, traducao: string | null | undefined, idiomaClinica: string | null | undefined, lingua: Lingua): string {
    if (traducao?.trim()) return traducao
    const escrito = texto?.trim() ? detectarLingua(texto) || linguaDoIdioma(idiomaClinica) : null
    return escrito === lingua ? texto! : CONVITE[lingua]
}

/**
 * O mesmo recado quando quem manda é o relógio. O texto que a clínica escreveu só sai de cena
 * se ela mesma escolheu o idioma na ficha da paciente; no Automático vai o texto dela.
 */
export function conviteAutomatico(texto: string | null | undefined, traducao: string | null | undefined, idiomaClinica: string | null | undefined, escolhida: Lingua | null, conversa: Lingua): string {
    if (!escolhida) return texto?.trim() ? texto : CONVITE[conversa]
    // O texto dela já nessa língua vem antes: a tradução é da mensagem do modelo de ficha, não desta.
    const dela = conviteDaAnamnese(texto, null, idiomaClinica, escolhida)
    return dela === texto ? dela : conviteDaAnamnese(null, traducao, idiomaClinica, escolhida)
}

/** Põe nome e link no texto. Se quem escreveu tirou o {link_anamnese}, o link vai no fim. */
export function preencherConvite(texto: string, nome: string, link: string): string {
    const comLink = texto.includes('{link_anamnese}') ? texto : `${texto.trim()}\n${link}`
    // Sem o nome: "¡Hola, {nome_cliente}!" vira "¡Hola!".
    return (nome ? comLink : comLink.replace(/,? ?\{nome_cliente\}/g, '')).replaceAll('{nome_cliente}', () => nome).replaceAll('{link_anamnese}', () => link)
}
