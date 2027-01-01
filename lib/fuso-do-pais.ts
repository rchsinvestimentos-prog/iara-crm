// Toda clínica nasce no fuso de São Paulo. Quando o cadastro dela diz outro país, a tela Acompanhamento avisa e oferece a
// troca; sozinho o sistema não grava outro, porque o relógio também vale para a agenda. Mas a hora de ENVIAR já segue o
// país, quando não há dúvida de qual é (fusoDoEnvio).
import { PAISES_ENDERECO, separarPaisDoEndereco, type CodigoPais } from './paises-endereco'

/** O mais usado de cada país vem primeiro. */
const FUSOS: Record<CodigoPais, [nome: string, ...fusos: [fuso: string, cidade: string][]]> = {
    BR: ['no Brasil', ['America/Sao_Paulo', 'São Paulo'], ['America/Manaus', 'Manaus'], ['America/Rio_Branco', 'Rio Branco'], ['America/Noronha', 'Fernando de Noronha']],
    ES: ['na Espanha', ['Europe/Madrid', 'Madri'], ['Atlantic/Canary', 'Canárias']],
    PT: ['em Portugal', ['Europe/Lisbon', 'Lisboa'], ['Atlantic/Azores', 'Açores']],
    US: ['nos Estados Unidos', ['America/New_York', 'Nova York e Miami'], ['America/Chicago', 'Chicago e Houston'], ['America/Denver', 'Denver'], ['America/Phoenix', 'Phoenix'], ['America/Los_Angeles', 'Los Angeles'], ['America/Anchorage', 'Alasca'], ['Pacific/Honolulu', 'Havaí']],
    AR: ['na Argentina', ['America/Argentina/Buenos_Aires', 'Buenos Aires']],
    PY: ['no Paraguai', ['America/Asuncion', 'Assunção']],
    UY: ['no Uruguai', ['America/Montevideo', 'Montevidéu']],
    IT: ['na Itália', ['Europe/Rome', 'Roma']],
    GB: ['no Reino Unido', ['Europe/London', 'Londres']],
    DE: ['na Alemanha', ['Europe/Berlin', 'Berlim']],
    CH: ['na Suíça', ['Europe/Zurich', 'Zurique']],
}

const horaEm = (fuso: string, agora: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(agora)

type Clinica = { pais?: string | null; endereco?: string | null; whatsappClinica?: string | null; timezone?: string | null }
export type FusoEstranho = {
    agora: string; onde: string; peloWhatsapp: boolean; opcoes: { fuso: string; cidade: string; hora: string }[]
    /** O horário que as mensagens seguem enquanto ela não corrige. */
    vale: { cidade: string; hora: string; doPais: boolean }
}

const PADRAO = 'America/Sao_Paulo'
/**
 * O que o país tem fora do fuso principal. Com código postal, só ele decide: "Calle Islas Canarias, Madrid" e "Rua dos Açores,
 * Lisboa" não são ilha. O nome só vale quando o endereço não traz o código. A Madeira usa a hora de Lisboa.
 */
const ILHAS: Partial<Record<CodigoPais, { codigo: RegExp; daIlha: RegExp; nome: RegExp; fuso: string }>> = {
    ES: { codigo: /\bCP (\d{5})\b|\b(\d{5})\b/gi, daIlha: /^3[58]/, nome: /canarias|tenerife|las palmas|lanzarote|fuerteventura/i, fuso: 'Atlantic/Canary' },
    PT: { codigo: /\bCP (\d{4})\b|\b(\d{4})-\d{3}\b/gi, daIlha: /^9[5-9]/, nome: /a[çc]ores|ponta delgada|angra do hero/i, fuso: 'Atlantic/Azores' },
}
function naIlha(pais: CodigoPais, endereco: string): string | null {
    const ilha = ILHAS[pais]
    if (!ilha) return null
    const codigos = [...endereco.matchAll(ilha.codigo)], codigo = codigos.find(m => m[1])?.[1] ?? codigos.at(-1)?.[2] // o último: o número da rua vem antes
    return (codigo ? ilha.daIlha.test(codigo) : ilha.nome.test(endereco)) ? ilha.fuso : null
}
const existe = (fuso: string) => { try { horaEm(fuso, new Date()); return true } catch { return false } }

function paisesDaClinica(c: Clinica): { doCadastro?: CodigoPais; doZap?: CodigoPais } {
    // País BR não diz nada: é o que toda clínica tem ao nascer.
    const doCadastro = separarPaisDoEndereco(c.endereco || '').pais ?? PAISES_ENDERECO.find(p => p.codigo === c.pais && p.codigo !== 'BR')?.codigo
    const zap = (c.whatsappClinica || '').trim(), digitos = zap.replace(/\D/g, '')
    return { doCadastro, doZap: zap.startsWith('+') ? [...PAISES_ENDERECO].sort((a, b) => b.ddi.length - a.ddi.length).find(p => digitos.startsWith(p.ddi))?.codigo : undefined }
}

/**
 * O país da clínica, para os feriados. Cadastro, depois o fuso que ela escolheu, depois o WhatsApp. null = nada diz ao
 * certo, e a tela pergunta o país: o BR de fábrica não conta.
 */
export function paisProvavel(c: Clinica): CodigoPais | null {
    const { doCadastro, doZap } = paisesDaClinica(c), endereco = c.endereco || '', zap = (c.whatsappClinica || '').trim(), digitos = zap.replace(/\D/g, '')
    if (doCadastro) return doCadastro
    // A Suíça tem quatro línguas: o endereço escrito à mão pode trazer qualquer nome.
    if (/\b(su[ií][cçz]a|schweiz|suisse|svizzera|switzerland)\s*$/i.test(endereco)) return 'CH'
    if (/\b\d{5}-\d{3}\b/.test(endereco)) return 'BR' // CEP
    if (c.timezone && c.timezone !== PADRAO) {
        const doFuso = (Object.keys(FUSOS) as CodigoPais[]).find(p => (FUSOS[p].slice(1) as [string, string][]).some(([f]) => f === c.timezone))
        if (doFuso) return doFuso
    }
    if (zap.startsWith('+')) return doZap ?? null
    // Sem "+", 34 tanto é a Espanha quanto Uberlândia: o dígito seguinte do celular separa as duas.
    if (/^34[67]\d{8}$/.test(digitos)) return 'ES'
    return /^(55)?[1-9][1-9](9\d{8}|[2-9]\d{7})$/.test(digitos) ? 'BR' : null
}

const avisadas = new Set<number>()
/**
 * O fuso para calcular a hora de mandar. Quem escolheu um fuso fica com ele. Quem ficou no de fábrica (São Paulo) usa o do
 * país, se o cadastro diz qual é, o WhatsApp não diz outro e o país tem um fuso só. Na dúvida, fica o de fábrica, e
 * `duvida` traz os outros relógios possíveis: a mensagem só sai se em todos eles for hora de gente acordada e, sendo lembrete,
 * se em nenhum a hora da consulta já passou.
 */
export function fusoDoEnvio(c: Clinica & { id?: number }): { fuso: string; duvida: string[] } {
    if (c.timezone && c.timezone !== PADRAO && existe(c.timezone)) return { fuso: c.timezone, duvida: [] }
    const { doCadastro, doZap } = paisesDaClinica(c)
    const avisar = (oQue: string) => { if (c.id && !avisadas.has(c.id)) { avisadas.add(c.id); console.warn(`[Fuso] clínica ${c.id}: ${oQue}`) } }
    if (!estranho(c)) return { fuso: PADRAO, duvida: [] }
    const fusos = doCadastro ? (FUSOS[doCadastro].slice(1) as [string, string][]).map(([f]) => f) : []
    if (doCadastro && (!doZap || doZap === doCadastro) && (fusos.length === 1 || ILHAS[doCadastro])) {
        const fuso = naIlha(doCadastro, c.endereco || '') ?? fusos[0]
        avisar(`o relógio cadastrado é o de São Paulo, e o país dela é outro: as mensagens saem pelo de ${fuso}`)
        return { fuso, duvida: [] }
    }
    avisar('o relógio cadastrado é o de São Paulo, e não sei ao certo qual é o dela: as mensagens saem pelo de São Paulo')
    return { fuso: PADRAO, duvida: [doCadastro, doZap].flatMap(p => p ? (FUSOS[p].slice(1) as [string, string][]).map(([f]) => f) : []) }
}

/** O relógio da clínica não é o do país dela? null = combina, ou o cadastro não diz o país. */
export function fusoEstranho(c: Clinica, agora = new Date()): FusoEstranho | null {
    const e = estranho(c, agora)
    if (!e) return null
    const { fuso } = fusoDoEnvio(c), cidade = Object.values(FUSOS).flatMap(([, ...f]) => f as [string, string][]).find(([f]) => f === fuso)?.[1]
    return { ...e, vale: { cidade: cidade ?? fuso, hora: horaEm(fuso, agora), doPais: e.opcoes.some(o => o.fuso === fuso) } }
}

function estranho(c: Clinica, agora = new Date()): Omit<FusoEstranho, 'vale'> | null {
    // Brasileira que mora fora e manteve o número do Brasil: o cadastro é que diz onde ela está.
    const { doCadastro, doZap } = paisesDaClinica(c), pais = doCadastro ?? doZap
    if (!pais) return null

    let hora: string
    try { hora = horaEm(c.timezone || 'America/Sao_Paulo', agora) } catch { hora = horaEm('America/Sao_Paulo', agora) } // como em minutosAteConsulta
    const opcoes = (FUSOS[pais].slice(1) as [string, string][]).map(([fuso, cidade]) => ({ fuso, cidade, hora: horaEm(fuso, agora) }))
    if (opcoes.some(o => o.hora === hora)) return null
    return { agora: hora, onde: FUSOS[pais][0], peloWhatsapp: !doCadastro, opcoes }
}
