// ============================================
// CONTATOS — gravar uma ficha sem passar por cima de outra
// ============================================
// O telefone é o que identifica a cliente. Antes, cadastrar um telefone que já
// existia trocava o nome da ficha antiga sem avisar. Agora quem está na tela
// decide: usar a ficha que já existe ou corrigir o nome dela.

import type { Agendamento, Contato, Prisma, PrismaClient } from '@prisma/client'
import { TELEFONE_RUIM } from './basico'
import { linguaEscolhida } from './lingua'
import { diaNoFuso, fusoValido, instante, minutosDaHora } from './agenda/calculo'
import type { Conta } from './agenda/conta'
import { trocarNumeroDoEnvio } from './listas-de-envio'
import { eDeOutra, mesmaPessoa, mesmoNome, nomeGenerico, podeSerAMesma } from './nomes'
import { mesmoNumero, numeroParaGravar, numeroParaWhatsapp, variantesDoNumero } from './telefone'

export { nomeGenerico }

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
 * falhar, ele fica, e quem chamou avisa na tela. 'outra' = o número já está na ficha de uma pessoa com outro nome (mãe e
 * filha, e `de` diz quem): o horário fica sem ficha, para a anamnese e o histórico de uma não irem para a outra.
 */
export async function contatoDoHorario(db: Pick<PrismaClient, 'contato' | 'agendamento'>, ag: Agendamento): Promise<{ ficha: 'ok' | 'nova' | 'outra' | 'falhou'; de?: string }> {
    try {
        let nova = false
        let ficha = await fichaDoTelefone(db, ag.clinicaId, ag.telefone)
        if (!ficha) {
            const r = await criarContato(db, ag.clinicaId, { nome: ag.nomePaciente, telefone: ag.telefone, etapa: 'agendada' })
            nova = r.status === 200
            ficha = (r.corpo.contato ?? r.corpo.existente ?? null) as Contato | null
        }
        if (!ficha) throw new Error('a ficha não foi criada')
        if (eDeOutra(ag.nomePaciente, ficha)) return { ficha: 'outra', de: ficha.nome || ficha.telefone }
        await db.agendamento.updateMany({ where: { id: ag.id, clinicaId: ag.clinicaId }, data: { contatoId: ficha.id } })
        return { ficha: nova ? 'nova' : 'ok' }
    } catch (err) {
        console.error(`[Contatos] agendamento ${ag.id} ficou sem ficha:`, err)
        return { ficha: 'falhou' }
    }
}

export type DaAgenda = { nome: string; telefone: string; horarios: { id: string; data: string; horario: string; procedimento: string; status: string; duracao: number; /** o dinheiro dele, para a ficha dizer o que entrou e o que falta (lib/agenda/sinal.ts) */ pixPago: boolean | null; valor: number | null; profissionalId: string; conta?: Conta; semLer?: boolean }[]; /** o que a clínica anotou dela (lib/agenda/anotacoes.ts); null = não deu para ler */ notas?: string | null; ficha?: { id: number; nome: string | null; telefone: string } }

/**
 * Quem tem horário marcado nesta clínica e não saiu na busca de contatos, o mais recente primeiro. Se o número já tem
 * ficha com outro nome (mãe e filha), ela vem junto em `ficha`, para a tela avisar. Busca vazia = todas. `cortou` = há
 * mais gente do que cabe na lista.
 */
export async function soNaAgenda(db: Pick<PrismaClient, 'contato' | 'agendamento'>, clinicaId: number, busca: string): Promise<{ pessoas: DaAgenda[]; cortou: boolean }> {
    const cabem = busca ? 20 : 200, lidos = busca ? 500 : 2000
    const digitos = busca.replace(/\D/g, '')
    const marcados = await db.agendamento.findMany({
        where: {
            clinicaId,
            origem: { not: 'simulador' },
            ...(busca ? { OR: [{ nomePaciente: { contains: busca, mode: 'insensitive' as const } }, ...(digitos.length >= 3 ? [{ telefone: { contains: digitos } }] : [])] } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, nomePaciente: true, telefone: true, data: true, horario: true, procedimento: true, status: true, duracao: true, pixPago: true, valor: true, profissionalId: true },
        take: lidos,
    })
    const pessoas: DaAgenda[] = []
    for (const { nomePaciente: nome, telefone, data, valor, ...resto } of marcados) {
        if (!numeroParaWhatsapp(telefone)) continue
        let pessoa = pessoas.find(p => mesmoNome(p.nome, nome) && mesmoNumero(p.telefone, telefone))
        if (!pessoa) pessoas.push(pessoa = { nome, telefone, horarios: [] })
        pessoa.horarios.push({ ...resto, valor: valor === null ? null : Number(valor), data: data.toISOString().slice(0, 10) })
    }
    const fichas = await db.contato.findMany({
        where: { clinicaId, telefone: { in: [...new Set(pessoas.flatMap(p => variantesDoNumero(p.telefone)))] } },
        select: { id: true, nome: true, telefone: true }, orderBy: { id: 'asc' },
    })
    const saiuNosContatos = (f: { nome: string | null; telefone: string }) => (f.nome || '').toLowerCase().includes(busca.toLowerCase()) || (digitos.length >= 3 && f.telefone.includes(digitos))
    const todas = pessoas.flatMap((p): DaAgenda[] => {
        const ficha = fichas.find(f => mesmoNumero(f.telefone, p.telefone))
        if (!ficha) return [p]
        if (eDeOutra(p.nome, ficha)) return [{ ...p, ficha }]
        return saiuNosContatos(ficha) ? [] : [p]
    })
    return { pessoas: todas.slice(0, cabem), cortou: todas.length > cabem || marcados.length === lidos }
}

const EDITAVEIS = ['nome', 'telefone', 'email', 'cpf', 'memoriaIA', 'notas', 'tags', 'etapa', 'iaPausada', 'pacotes'] as const

type BancoComAgenda = Pick<PrismaClient, 'contato' | 'agendamento' | 'clinica' | '$transaction' | '$executeRaw'>

/**
 * Os horários que ainda vêm e são da dona desta ficha: é para o telefone do horário que o lembrete e a confirmação saem.
 * `ficam` = quem usa o mesmo número com outro nome (a filha): o número dela não muda junto.
 */
async function horariosQueVem(db: BancoComAgenda, clinicaId: number, ficha: Contato, nomeNovo: unknown): Promise<{ dela: Agendamento[]; ficam: string[]; fuso: string }> {
    const c = await db.clinica.findUnique({ where: { id: clinicaId }, select: { timezone: true } })
    const fuso = fusoValido(c?.timezone), agora = Date.now()
    const marcados = (await db.agendamento.findMany({
        where: {
            clinicaId, status: { in: ['pendente', 'confirmado'] }, origem: { not: 'simulador' }, data: { gte: new Date(agora - 2 * 86_400_000) },
            OR: [{ contatoId: ficha.id }, { telefone: { in: variantesDoNumero(ficha.telefone) } }],
        },
    })).filter(ag => instante(ag.data.toISOString().slice(0, 10), minutosDaHora(ag.horario) ?? 1439, fuso) > agora)
    const dela = marcados.filter(ag => (ag.contatoId === ficha.id && (nomeGenerico(ficha.nome, ficha.telefone) || podeSerAMesma(ag.nomePaciente, ficha.nome) || podeSerAMesma(ag.nomePaciente, texto(nomeNovo)))) || mesmaPessoa(ag.nomePaciente, ficha.nome) || mesmaPessoa(ag.nomePaciente, texto(nomeNovo)))
    return { dela, fuso, ficam: [...new Set(marcados.filter(ag => !dela.includes(ag)).map(ag => ag.nomePaciente))] }
}

/**
 * O lembrete que saiu para o número errado ainda serve no certo? O de duas horas antes e o do dia, até uma hora e meia antes
 * (é quando a última varredura passa); o da véspera, até a véspera. Quem já tinha o número certo no horário não entra.
 */
function lembretesDeNovo(ag: Agendamento, fuso: string, numero: string, agora = Date.now()): string[] {
    const dia = ag.data.toISOString().slice(0, 10)
    if (mesmoNumero(ag.telefone, numero) || instante(dia, minutosDaHora(ag.horario) ?? 0, fuso) - agora < 90 * 60_000) return []
    return ['lembretes_2h', 'lembretesDia', ...(dia > diaNoFuso(agora, fuso) ? ['lembretes'] : [])]
}

/** `mudados` = os horários que passaram para o número novo, para quem chamou atualizar o Google ou a Apple. `deAntes` = de quem eram e o número que tinham. */
export async function editarContato(db: BancoComAgenda, clinicaId: number, id: number, body: Record<string, any>): Promise<Resposta & { mudados?: string[]; deAntes?: { nome: string; telefone: string }[] }> {
    const ficha = Number.isInteger(id) ? await db.contato.findFirst({ where: { id, clinicaId } }) : null
    if (!ficha) return { status: 404, corpo: { error: 'Contato não encontrado' } }

    const data: Prisma.ContatoUncheckedUpdateManyInput = { updatedAt: new Date() }
    for (const campo of EDITAVEIS) if (body[campo] !== undefined) (data as Record<string, unknown>)[campo] = body[campo]
    if (body.idioma !== undefined) data.idioma = linguaEscolhida(body.idioma)
    if (body.dataNascimento !== undefined) data.dataNascimento = body.dataNascimento ? new Date(body.dataNascimento) : null

    let levar: Awaited<ReturnType<typeof horariosQueVem>> | null = null
    // As telas mandam já sem o "+" o número de fora que não se confunde com um brasileiro (34612345678).
    const numero = numeroParaGravar(body.telefone) ?? numeroParaGravar(`+${String(body.telefone ?? '').replace(/\D/g, '')}`)
    if (body.telefone !== undefined && mesmoNumero(body.telefone, ficha.telefone)) {
        data.telefone = numeroParaWhatsapp(body.telefone) === numeroParaWhatsapp(ficha.telefone) ? ficha.telefone : numero ?? ficha.telefone
    } else if (body.telefone !== undefined) {
        if (!numero) return { status: 400, corpo: { error: TELEFONE_RUIM } }
        const outra = await fichaDoTelefone(db, clinicaId, numero, id)
        if (outra) return jaExiste(outra)
        data.telefone = numero
        levar = await horariosQueVem(db, clinicaId, ficha, body.nome)
    }
    try {
        const gravar = db.contato.updateMany({ where: { id, clinicaId }, data })
        // Os dois juntos ou nenhum: ficha com um número e lembrete saindo para o outro é o que não pode acontecer.
        const mudados = levar?.dela.map(ag => ag.id) ?? []
        const para = String(data.telefone), fuso = levar?.fuso ?? ''
        const [{ count }] = levar && mudados.length
            ? await db.$transaction([
                gravar, db.agendamento.updateMany({ where: { id: { in: mudados }, clinicaId }, data: { telefone: para, contatoId: id, updatedAt: new Date() } }),
                ...levar.dela.flatMap(ag => lembretesDeNovo(ag, fuso, para).map(chave => trocarNumeroDoEnvio(db, clinicaId, ag.id, chave, numeroParaWhatsapp(ag.telefone), numeroParaWhatsapp(para)))),
            ]) as [{ count: number }, ...unknown[]]
            : [await gravar]
        return count ? { status: 200, corpo: { ok: true, ...(levar ? { horarios: mudados.length, ficam: levar.ficam } : {}) }, mudados, deAntes: levar?.dela.map(ag => ({ nome: ag.nomePaciente, telefone: ag.telefone })) } : { status: 404, corpo: { error: 'Contato não encontrado' } }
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
