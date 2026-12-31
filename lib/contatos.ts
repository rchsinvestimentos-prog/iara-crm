// ============================================
// CONTATOS — gravar uma ficha sem passar por cima de outra
// ============================================
// O telefone é o que identifica a cliente. Antes, cadastrar um telefone que já
// existia trocava o nome da ficha antiga sem avisar. Agora quem está na tela
// decide: usar a ficha que já existe ou corrigir o nome dela.

import type { Agendamento, Contato, Prisma, PrismaClient } from '@prisma/client'
import { linguaEscolhida } from './lingua'
import { mesmoNumero, variantesDoNumero } from './telefone'

type Banco = Pick<PrismaClient, 'contato'>
export type Resposta = { status: number; corpo: Record<string, unknown> }

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const repetido = (err: unknown) => (err as { code?: string } | null)?.code === 'P2002'

/** A ficha desta clínica com este número, escrito de qualquer jeito (com ou sem 55, "+", nono dígito). */
export async function fichaDoTelefone(db: Banco, clinicaId: number, telefone: string, menosEsta?: number): Promise<Contato | null> {
    const fichas = await db.contato.findMany({
        where: { clinicaId, telefone: { in: variantesDoNumero(telefone) }, ...(menosEsta ? { id: { not: menosEsta } } : {}) },
        orderBy: { id: 'asc' },
    })
    return fichas.find(f => f.telefone === telefone) || fichas[0] || null
}

function jaExiste(ficha: Contato): Resposta {
    return { status: 409, corpo: { error: `Já existe ${ficha.nome || ficha.telefone} com este telefone`, existente: ficha } }
}

const juntar = (antes: string | null, agora: string) => (!agora || (antes || '').includes(agora) ? undefined : [antes, agora].filter(Boolean).join('\n'))

/**
 * Cadastro feito à mão. Telefone que já tem ficha volta 409 com a ficha
 * existente. `corrigirId` = a pessoa viu essa ficha e mandou corrigir: troca o
 * nome e o que foi digitado, sem apagar anotação nem etiqueta que já estava lá.
 */
export async function criarContato(db: Banco, clinicaId: number, body: Record<string, any>): Promise<Resposta> {
    const nome = texto(body.nome), telefone = texto(body.telefone)
    if (!nome || !telefone) return { status: 400, corpo: { error: 'Nome e telefone são obrigatórios' } }
    const nascimento = body.dataNascimento ? new Date(body.dataNascimento) : undefined
    if (nascimento && isNaN(nascimento.getTime())) return { status: 400, corpo: { error: 'Data de nascimento inválida' } }
    const tags: string[] = Array.isArray(body.tags) ? body.tags : []

    const ficha = await fichaDoTelefone(db, clinicaId, telefone)
    if (ficha) {
        // Só corrige a ficha que a pessoa viu na tela.
        if (Number(body.corrigirId) !== ficha.id) return jaExiste(ficha)
        const contato = await db.contato.update({
            where: { id: ficha.id },
            data: {
                nome,
                email: texto(body.email) || undefined,
                cpf: texto(body.cpf) || undefined,
                dataNascimento: nascimento,
                idioma: linguaEscolhida(body.idioma) || undefined,
                memoriaIA: juntar(ficha.memoriaIA, texto(body.memoriaIA)),
                notas: juntar(ficha.notas, texto(body.notas)),
                tags: [...new Set([...ficha.tags, ...tags])],
                updatedAt: new Date(),
            },
        })
        return { status: 200, corpo: { ok: true, contato } }
    }

    try {
        const contato = await db.contato.create({
            data: {
                clinicaId, nome, telefone, tags,
                email: body.email, cpf: body.cpf, dataNascimento: nascimento, memoriaIA: body.memoriaIA, notas: body.notas,
                origem: 'manual',
                idioma: linguaEscolhida(body.idioma),
                etapa: body.etapa || 'novo',
                iaPausada: body.iaPausada ?? false,
                resumoClinico: body.resumoClinico || null,
                pacotes: body.pacotes ?? [],
            },
        })
        return { status: 200, corpo: { ok: true, contato } }
    } catch (err) {
        // Dois cadastros ao mesmo tempo: o segundo recebe o mesmo aviso.
        const outra = repetido(err) ? await fichaDoTelefone(db, clinicaId, telefone) : null
        if (outra) return jaExiste(outra)
        throw err
    }
}

/**
 * Liga o horário à ficha da paciente, criando a ficha se o número ainda não tem uma. O horário já está gravado: se isto
 * falhar, ele fica, e quem chamou avisa na tela.
 */
export async function contatoDoHorario(db: Pick<PrismaClient, 'contato' | 'agendamento'>, ag: Agendamento): Promise<'ok' | 'falhou'> {
    try {
        let ficha = await fichaDoTelefone(db, ag.clinicaId, ag.telefone)
        if (!ficha) {
            const r = await criarContato(db, ag.clinicaId, { nome: ag.nomePaciente, telefone: ag.telefone })
            ficha = (r.corpo.contato ?? r.corpo.existente ?? null) as Contato | null
        }
        if (!ficha) throw new Error('a ficha não foi criada')
        await db.agendamento.updateMany({ where: { id: ag.id, clinicaId: ag.clinicaId }, data: { contatoId: ficha.id } })
        return 'ok'
    } catch (err) {
        console.error(`[Contatos] agendamento ${ag.id} ficou sem ficha:`, err)
        return 'falhou'
    }
}

const EDITAVEIS = ['nome', 'telefone', 'email', 'cpf', 'memoriaIA', 'notas', 'tags', 'etapa', 'iaPausada', 'pacotes'] as const

export async function editarContato(db: Banco, clinicaId: number, id: number, body: Record<string, any>): Promise<Resposta> {
    const ficha = Number.isInteger(id) ? await db.contato.findFirst({ where: { id, clinicaId } }) : null
    if (!ficha) return { status: 404, corpo: { error: 'Contato não encontrado' } }

    const data: Prisma.ContatoUncheckedUpdateManyInput = { updatedAt: new Date() }
    for (const campo of EDITAVEIS) if (body[campo] !== undefined) (data as Record<string, unknown>)[campo] = body[campo]
    if (body.idioma !== undefined) data.idioma = linguaEscolhida(body.idioma)
    if (body.dataNascimento !== undefined) data.dataNascimento = body.dataNascimento ? new Date(body.dataNascimento) : null

    if (body.telefone !== undefined && !mesmoNumero(body.telefone, ficha.telefone)) {
        const outra = await fichaDoTelefone(db, clinicaId, String(body.telefone), id)
        if (outra) return jaExiste(outra)
    }
    try {
        const { count } = await db.contato.updateMany({ where: { id, clinicaId }, data })
        return count ? { status: 200, corpo: { ok: true } } : { status: 404, corpo: { error: 'Contato não encontrado' } }
    } catch (err) {
        const outra = repetido(err) ? await fichaDoTelefone(db, clinicaId, String(body.telefone), id) : null
        if (outra) return jaExiste(outra)
        throw err
    }
}

/** Lista colada ou CSV: quem já existe fica com o nome que tem. Só ganha nome a ficha que ainda não tinha. */
export async function importarContatos(db: Banco, clinicaId: number, lista: { nome?: string; telefone?: string }[]) {
    let importados = 0, duplicados = 0, falharam = 0
    for (const c of lista) {
        const tel = String(c?.telefone || '').replace(/\D/g, '')
        if (!tel) { falharam++; continue }
        const nome = texto(c.nome)
        try {
            const ficha = await fichaDoTelefone(db, clinicaId, tel)
            if (!ficha) {
                await db.contato.create({ data: { clinicaId, nome: nome || tel, telefone: tel, origem: 'csv', etapa: 'importado' } })
                importados++
                continue
            }
            duplicados++
            if (nome && nomeGenerico(ficha.nome, ficha.telefone)) await db.contato.update({ where: { id: ficha.id }, data: { nome, updatedAt: new Date() } })
        } catch (err) {
            if (repetido(err)) { duplicados++; continue }
            falharam++
            console.error(`[Contatos] uma linha da importação da clínica ${clinicaId} não entrou:`, err)
        }
    }
    return { importados, duplicados, falharam, total: lista.length }
}

const SEM_NOME = new Set(['cliente', 'paciente', 'paciente novo'])

/** Sem nome, só o próprio número, ou o nome que o sistema põe quando não sabe. */
export function nomeGenerico(nome: string | null | undefined, telefone: string): boolean {
    const n = texto(nome)
    return !n || SEM_NOME.has(n.toLowerCase()) || (/^[+\d\s().-]+$/.test(n) && mesmoNumero(n, telefone))
}
