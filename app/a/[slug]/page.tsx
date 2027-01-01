import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { configDoAplicativo, contaDoSinal, corDoAplicativo, dinheiro, fazEsteProcedimento, valorDoSinal } from '@/lib/aplicativo'
import { enderecoDoArquivo, normalizarTrabalhos } from '@/lib/aplicativo-trabalhos'
import { diaNoFuso, fusoValido, somarDias } from '@/lib/agenda/calculo'
import { tipoDoValor } from '@/lib/preco-procedimento'
import { idiomaDaLingua, linguaEscolhida, naLingua } from '@/lib/lingua'
import { numeroParaWhatsapp } from '@/lib/telefone'
import { tradutor } from '../textos'
import { formasDoSinal } from '@/lib/formas-pagamento'
import Aplicativo from './Aplicativo'
import '../aplicativo.css'

// A agenda e as fotos mudam a qualquer hora: nada desta página fica guardado.
export const dynamic = 'force-dynamic'

type Pagina = { params: Promise<{ slug: string }>; searchParams: Promise<{ l?: string | string[] }> }
type Config = { nomeApp?: string; logotipoUrl?: string; endereco?: string; instagram?: string; tiktok?: string; youtube?: string }

async function acharPeloLink(slug: string) {
    const achadas = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM profissionais
        WHERE ativo = true AND (link_config->>'slug' = ${slug} OR link_agendamento = ${slug})
        ORDER BY ordem LIMIT 1`
    if (!achadas[0]) return null
    return prisma.profissional.findUnique({ where: { id: achadas[0].id }, include: { clinica: true } })
}

/** Endereço da imagem, só se for do nosso servidor ou https. */
const imagem = (u: string | null | undefined) => u && /^(\/(?!\/)|https:\/\/)/.test(u) ? u : null

export async function generateMetadata({ params, searchParams }: Pagina): Promise<Metadata> {
    const prof = await acharPeloLink((await params).slug)
    if (!prof) return { title: 'Agenda', manifest: null }
    const cfg = configDoAplicativo(prof.clinica.configuracoes), lingua = linguaEscolhida((await searchParams).l)
    const nome = prof.clinica.nomeClinica || prof.nome
    const foto = imagem(cfg.capa) || imagem(prof.fotoUrl)
    const descricao = cfg.frase || tradutor(lingua || prof.clinica.idioma)('Marcar horário')
    return {
        title: nome, description: descricao, manifest: null, appleWebApp: { title: nome, capable: true, statusBarStyle: 'black-translucent' },
        openGraph: { title: nome, description: descricao, ...(foto ? { images: [foto] } : {}) },
    }
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true, themeColor: '#0C0908', viewportFit: 'cover' }

export default async function PaginaDoAplicativo({ params, searchParams }: Pagina) {
    const { slug } = await params
    const lingua = linguaEscolhida((await searchParams).l)
    const dona = await acharPeloLink(slug)
    if (!dona) return notFound()
    const c = dona.clinica, cfg = configDoAplicativo(c.configuracoes), idioma = lingua ? idiomaDaLingua(lingua, c.idioma) : c.idioma || 'pt-BR'
    const link = (dona.linkConfig || {}) as Config
    const t = tradutor(idioma), valor = (v: unknown) => dinheiro(Number(v), c.moeda, idioma)
    const hoje = diaNoFuso(Date.now(), fusoValido(c.timezone))

    const [todas, procs, cursos, combos, promocoes] = await Promise.all([
        prisma.profissional.findMany({
            where: { clinicaId: c.id, ativo: true, noAplicativo: true }, orderBy: [{ ordem: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, nome: true, tratamento: true, especialidade: true, experiencia: true, bio: true, atendimento: true, fotoUrl: true },
        }),
        prisma.procedimento.findMany({ where: { clinicaId: c.id, noAplicativo: true, OR: [{ ativo: true }, { ativo: null }] }, orderBy: { createdAt: 'asc' } }),
        prisma.$queryRaw<{ id: string; nome: string; valor: unknown; duracao: string | null; descricao: string | null; link: string | null }[]>`
            SELECT id::text, nome, valor, duracao, descricao, link FROM cursos WHERE profissional_id = ${dona.id} AND ativo = true ORDER BY "createdAt" DESC`,
        prisma.$queryRaw<{ id: string; nome: string; descricao: string | null; de: unknown; por: unknown; itens: string[] | null }[]>`
            SELECT c.id::text, c.nome, c.descricao, c."valorOriginal" AS de, c."valorCombo" AS por,
                   (SELECT array_agg(p.nome) FROM combo_procedimentos cp JOIN procedimentos p ON p.id::text = cp."procedimentoId"::text WHERE cp."comboId"::text = c.id::text) AS itens
            FROM combos c WHERE c.profissional_id = ${dona.id} AND c.ativo = true ORDER BY c."createdAt" DESC`,
        prisma.$queryRaw<{ id: string; nome: string; descricao: string | null; tipo: string; desconto: unknown; fim: string; itens: string[] | null }[]>`
            SELECT p.id::text, p.nome, p.descricao, p."tipoDesconto" AS tipo, p."valorDesconto" AS desconto, to_char(p."dataFim", 'YYYY-MM-DD') AS fim,
                   (SELECT array_agg(pr.nome) FROM promocao_procedimentos pp JOIN procedimentos pr ON pr.id::text = pp."procedimentoId"::text WHERE pp."promocaoId"::text = p.id::text) AS itens
            FROM promocoes p WHERE p.profissional_id = ${dona.id} AND p.ativo = true AND p."dataFim" >= ${hoje}::date ORDER BY p."dataFim"`,
    ])

    const doProc = (id: string | number, campo: 'nome' | 'descricao', original: string) => naLingua(c, idioma, `procedimento:${id}`, campo, original)
    // Combos e promoções trazem só os nomes; aqui eles viram os nomes na língua da página.
    const nomesNaLingua = (itens: string[] | null) => (itens || []).map(nome => doProc(procs.find(p => p.nome === nome)?.id ?? '', 'nome', nome)).join(', ')

    // A profissional do link vem primeiro. Com a equipe escondida, só ela aparece.
    const ordenadas = [...todas.filter(p => p.id === dona.id), ...todas.filter(p => p.id !== dona.id)]
    const equipe = cfg.mostrar.equipe ? ordenadas : ordenadas.slice(0, 1)

    const preco = (p: (typeof procs)[number]) => {
        const de = { valor: Number(p.valor), valorMin: Number(p.valorMin), valorMax: Number(p.valorMax) }
        const tipo = tipoDoValor(de)
        if (tipo === 'faixa') return t('{a} a {b}', { a: valor(de.valorMin), b: valor(de.valorMax) })
        if (tipo === 'apartir') return t('a partir de {v}', { v: valor(de.valorMin) })
        return tipo === 'fixo' ? valor(de.valor) : t('valor na avaliação')
    }

    return (
        <Aplicativo
            slug={slug} clinicaId={c.id} idioma={idioma} lingua={lingua} pais={c.pais || 'BR'} cor={corDoAplicativo(dona.linkConfig)} hoje={hoje} ultimoDia={somarDias(hoje, cfg.ateDias)}
            nome={link.nomeApp || c.nomeClinica || dona.nome} frase={cfg.frase} capa={imagem(cfg.capa) || imagem(equipe[0]?.fotoUrl)} logo={imagem(link.logotipoUrl)}
            whatsapp={numeroParaWhatsapp(c.whatsappClinica || dona.whatsapp)} endereco={link.endereco || c.endereco || ''}
            redes={[['Instagram', link.instagram, 'https://instagram.com/'], ['TikTok', link.tiktok, 'https://tiktok.com/@'], ['YouTube', link.youtube, 'https://youtube.com/@']]
                .filter(r => r[1]).map(r => ({ nome: r[0]!, url: /^https:\/\//.test(r[1]!) ? r[1]! : r[2]! + encodeURIComponent(r[1]!.replace(/^@/, '')) }))}
            marcar={cfg.mostrar.marcar} cuidados={cfg.mostrar.cuidados} temComoPagar={formasDoSinal(c).length > 0}
            equipe={equipe.map(p => ({ id: p.id, nome: [p.tratamento, p.nome].filter(Boolean).join(' '), sobre: [p.especialidade, p.experiencia].filter(Boolean).join('. '), bio: p.bio || '', atendimento: p.atendimento || '', foto: imagem(p.fotoUrl) }))}
            procedimentos={procs.map(p => {
                const trabalhos = cfg.mostrar.fotos ? normalizarTrabalhos(p.trabalhos).map(w => ({ id: w.id, tipo: w.tipo, legenda: w.legenda, profissionalId: w.profissionalId, url: enderecoDoArquivo(w.arquivo), antes: w.antes ? enderecoDoArquivo(w.antes) : null })) : []
                const sinal = valorDoSinal(p, c)
                return {
                    id: p.id, nome: doProc(p.id, 'nome', p.nome), descricao: doProc(p.id, 'descricao', p.descricao || ''), duracao: p.duracao || 30, trabalhos,
                    foto: trabalhos.find(w => w.tipo === 'foto' || w.tipo === 'antes_depois')?.url || null,
                    preco: cfg.mostrar.precos ? preco(p) : '',
                    desconto: cfg.mostrar.precos && Number(p.valor) > 0 && Number(p.desconto) > 0 ? t('com {v} de desconto', { v: valor(p.desconto) }) : '',
                    sinal: sinal && !cfg.aprovar ? valor(sinal) : '', conta: cfg.aprovar ? null : contaDoSinal(sinal, p, c, cfg.mostrar.precos, idioma),
                    profissionais: equipe.filter(e => fazEsteProcedimento(p, e.id)).map(e => e.id),
                }
            }).filter(p => p.profissionais.length)}
            cursos={cursos.map(x => ({ id: x.id, nome: x.nome, sobre: [x.duracao, cfg.mostrar.precos && Number(x.valor) > 0 ? valor(x.valor) : ''].filter(Boolean).join('. '), descricao: x.descricao || '', link: x.link && /^https?:\/\//.test(x.link) ? x.link : null }))}
            combos={combos.map(x => ({ id: x.id, nome: x.nome, descricao: x.descricao || '', itens: nomesNaLingua(x.itens), de: cfg.mostrar.precos && Number(x.de) > Number(x.por) ? valor(x.de) : '', por: cfg.mostrar.precos && Number(x.por) > 0 ? valor(x.por) : '' }))}
            promocoes={promocoes.map(x => ({ id: x.id, nome: x.nome, descricao: x.descricao || '', itens: nomesNaLingua(x.itens), desconto: x.tipo === 'percentual' ? `${Number(x.desconto)}%` : valor(x.desconto), fim: x.fim }))}
        />
    )
}
