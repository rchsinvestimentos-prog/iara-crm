import { mesmoNumero } from './telefone'

const limpo = (nome: string | null | undefined) =>
    (nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** O mesmo nome, sem ligar para maiúscula, acento ou espaço a mais. */
export const mesmoNome = (a: string | null | undefined, b: string | null | undefined) => limpo(a) === limpo(b)

const SEM_NOME = new Set(['cliente', 'paciente', 'paciente novo'])

/** Sem nome, só o próprio número, ou o nome que o sistema põe quando não sabe. */
export function nomeGenerico(nome: string | null | undefined, telefone: string): boolean {
    const n = limpo(nome)
    return !n || SEM_NOME.has(n) || (/^[+\d\s().-]+$/.test(n) && mesmoNumero(n, telefone))
}

/**
 * A ficha deste número é de outra pessoa? Mãe e filha dividem o WhatsApp, e a resposta de uma não pode cair na ficha da
 * outra. "Ana" e "Ana Souza" também contam como diferentes: numa ficha de saúde, perguntar custa menos que errar.
 */
export const eDeOutra = (nome: string | null | undefined, ficha: { nome: string | null; telefone: string }) =>
    !!limpo(nome) && !nomeGenerico(ficha.nome, ficha.telefone) && !mesmoNome(nome, ficha.nome)

// Só apelido que não é nome completo de outra pessoa da casa: "Maria" não está aqui como apelido de "Mariana".
const APELIDOS: Record<string, string> = {
    aninha: 'ana anita', anita: 'ana', bea: 'beatriz', bia: 'beatriz bianca', bel: 'isabel isabela', cami: 'camila', carol: 'carolina caroline carolinne', charo: 'rosario', cris: 'cristina cristiane cristiana', dani: 'daniela daniele danielle',
    duda: 'eduarda', fe: 'fernanda', fer: 'fernanda', fran: 'francisca franciele francine francesca', gabi: 'gabriela gabriele gabrielle', inma: 'inmaculada', isa: 'isabel isabela isadora', jenny: 'jennifer', ju: 'juliana julia juliane', kate: 'katherine catherine',
    leti: 'leticia', liz: 'elizabeth', lola: 'dolores', loli: 'dolores', lu: 'luciana lucia luiza luisa luana luciane', manu: 'manuela emanuela emanuele', marga: 'margarita', mari: 'mariana marina marilia mariane', merche: 'mercedes', nanda: 'fernanda', nati: 'natalia',
    paqui: 'francisca', pati: 'patricia', paty: 'patricia', pili: 'pilar', pri: 'priscila priscilla', rafa: 'rafaela rafael', re: 'renata regina', sam: 'samantha', tati: 'tatiana tatiane', tere: 'teresa', vane: 'vanessa', vivi: 'viviane vivian viviana',
}
// Nome inteiro que também é o começo de outro: "Mari" é de Mariana, e não de Maria; "André" não é "Andreia".
const INTEIROS = new Set('andre ane angel carmen cristian daniel elis emanuel gabriel ines isabel ivan jean joan jose juan julian luis luiz luz mar marcel marco mari maria marian marie mario marli michel nicol rafael raquel rose sol valentin victor vitor'.split(' '))
/** "Carol" de "Carolina", "Merce" de "Mercedes": o começo do nome, sem ser nome inteiro nem o masculino dele. */
const comecoDe = (curto: string, longo: string) => curto.length >= 3 && longo.length >= curto.length + 2 && longo.startsWith(curto)
    && !curto.endsWith('a') && !INTEIROS.has(curto)
const apelidoDe = (curto: string, longo: string) => !!APELIDOS[curto]?.split(' ').includes(longo) || comecoDe(curto, longo)
// Nome que costuma vir junto de outro: "Maria Souza" e "Maria Eduarda Souza" podem ser mãe e filha.
const SEGUNDO_NOME = new Set(('alice aparecida beatriz camila carla carmen carolina cecilia clara cristina eduarda elena elisa fatima fernanda flavia gabriela helena heloisa isabel isabela jose julia juliana laura leticia lourdes lucia luisa luiza luz '
    + 'manuela mar mariana marta mercedes olivia patricia paula paz pilar rita rosa rosario sofia sophia teresa valentina valeria vitoria victoria filha filho neta neto junior jr mae pai').split(' '))
// "Ana Paula", "João Pedro" e "Ana Maria" ainda são só o primeiro nome.
const COMPOSTO = new Set([...SEGUNDO_NOME, ...'antonio carlos eduardo francisco henrique luis manuel maria miguel paulo pedro'.split(' ')])
const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'del', 'la', 'las', 'los', 'e', 'y'])
const partes = (nome: string | null | undefined) => limpo(nome).split(/[^\p{L}]+/u).filter(p => p && !PARTICULAS.has(p))

/**
 * Os dois nomes são da mesma pessoa? Vale o sobrenome a menos ("Ana Lima" e "Ana Souza Lima", "Ana S."), o apelido com
 * sobrenome ("Carol Dias" e "Carolina Dias") e o sobrenome na frente ("Souza Ana"). Só o primeiro nome ("Maria" e "Maria
 * Silva") não basta. Na dúvida é não: é uma ficha de saúde, e quem conhece as duas é a clínica.
 */
export function mesmaPessoa(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!podeSerAMesma(a, b)) return false
    const [x, y] = [partes(a), partes(b)]
    return [...x].sort().join() === [...y].sort().join() || [x, y].every(n => n.slice(1).some(s => !COMPOSTO.has(s)))
}

/** Os nomes combinam, e um pode ser só o primeiro nome do outro. Serve para não desligar o que já está ligado, e nunca para ligar. */
export function podeSerAMesma(a: string | null | undefined, b: string | null | undefined): boolean {
    if (mesmoNome(a, b)) return true
    const [curto, longo] = [partes(a), partes(b)].sort((x, y) => x.length - y.length)
    if (!curto.length) return false
    const [p, ...resto] = curto, [q, ...outros] = longo
    if (curto.length > 1 && [...curto].sort().join() === [...longo].sort().join()) return true
    if (p !== q && !apelidoDe(p, q) && !apelidoDe(q, p)) return false
    const sobram = [...outros]
    for (const s of resto) {
        const onde = sobram.findIndex(o => o === s || (s.length === 1 && o.startsWith(s)) || (o.length === 1 && s.startsWith(o)))
        if (onde < 0) return false
        sobram.splice(onde, 1)
    }
    return !sobram.some(s => SEGUNDO_NOME.has(s))
}

/** Quem marca pelo link com este nome entra na ficha deste número? Ficha ainda sem nome de verdade serve para quem marcou. */
export const entraNaFicha = (nome: string, ficha: { nome: string | null; telefone: string }) => nomeGenerico(ficha.nome, ficha.telefone) || mesmaPessoa(nome, ficha.nome)
