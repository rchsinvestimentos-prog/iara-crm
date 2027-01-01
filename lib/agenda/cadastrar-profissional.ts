import { mesmoNome } from '@/lib/nomes'

type Pessoa = { id: string; nome: string }
type Resultado<P> = {
    /** Quem vai atender: a que acabou de entrar ou a de mesmo nome que já estava lá. */
    pessoa?: P
    /** A equipe como está gravada, quando foi preciso reler. */
    lista?: P[]
    /** O que o servidor respondeu (ex.: limite do plano), para mostrar na tela. */
    motivo?: string
    /** Não dá para saber se entrou: a próxima tentativa relê a equipe antes de cadastrar. */
    emDuvida: boolean
}

/**
 * Cadastra quem atende só com o nome. A resposta pode se perder depois de gravada: antes de tentar outra vez, e sempre
 * que algo falha, a equipe é relida e quem já está lá com o mesmo nome é reaproveitada.
 */
export async function cadastrarOuAchar<P extends Pessoa>(nome: string, emDuvida: boolean, buscar: typeof fetch = fetch): Promise<Resultado<P>> {
    const reler = async (): Promise<P[] | null> => {
        try {
            const r = await buscar('/api/clinica/profissionais')
            const d = await r.json()
            if (!r.ok || !Array.isArray(d?.profissionais)) throw new Error(`a equipe respondeu ${r.status}`)
            return d.profissionais
        } catch (err) { console.error('[Agenda] equipe não relida:', err); return null }
    }
    const achar = (lista: P[]) => lista.find(p => mesmoNome(p.nome, nome))

    if (emDuvida) {
        const lista = await reler()
        if (!lista) return { emDuvida: true }
        const pessoa = achar(lista)
        if (pessoa) return { pessoa, lista, emDuvida: false }
    }

    let motivo: string | undefined, recusou = false
    try {
        const r = await buscar('/api/clinica/profissionais', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: nome.trim() }),
        })
        const p = await r.json().catch(() => null)
        if (r.ok && p?.id) return { pessoa: { id: p.id, nome: p.nome } as P, emDuvida: false }
        // 4xx = o servidor recusou e disse por quê. O texto de um erro 500 é técnico e não ajuda quem lê.
        recusou = r.status >= 400 && r.status < 500
        if (recusou && typeof p?.error === 'string') motivo = p.error
        console.error('[Agenda] profissional não cadastrada:', r.status, p)
    } catch (err) { console.error('[Agenda] profissional sem resposta:', err) }

    const lista = await reler()
    const pessoa = lista ? achar(lista) : undefined
    return { pessoa, lista: lista ?? undefined, motivo, emDuvida: !pessoa && !recusou }
}
