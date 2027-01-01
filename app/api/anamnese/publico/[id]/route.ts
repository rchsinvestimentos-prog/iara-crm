import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { fazerBackupNoGoogleDrive } from '@/lib/google-drive'
import { z } from 'zod'
import { lerCodigoDoLink, previaValida, selarFicha } from '@/lib/anamnese-prova'
import { fotoTemLuz } from '@/lib/foto-tem-luz'
import { linguaDoIdioma, linguaEscolhida, LINGUAS, opcaoNaLingua, perguntaNaLingua, traducaoEmDia, traducoesDe } from '@/lib/lingua'

const JA_ASSINADA = 'Sua ficha já foi assinada e a clínica já recebeu. Se precisar mudar algo, peça um link novo.'
const FOTO_SEM_CONFERENCIA = 'O aparelho não conseguiu conferir o rosto nesta foto. Compare com a paciente no atendimento.'
const LINK_RUIM = {
    invalido: 'Este link não é válido.',
    vencido: 'Este link venceu.',
}

const SubmitAnamneseSchema = z.object({
    codigo: z.string(), // código assinado que vem no link (?c=)
    respostas: z.record(z.string(), z.any()), // {perguntaId: resposta}
    assinaturaPng: z.string(), // Base64 da assinatura
    selfiePng: z.string().max(8_000_000).optional(), // Foto da paciente em Base64 (hoje JPEG, o nome ficou)
    idioma: z.string().max(10).optional(), // a língua em que ela leu a ficha
    fotoConferida: z.boolean().optional(), // o detector do aparelho viu o rosto
    pdfBase64: z.string().optional(), // PDF em base64 opcional enviado pelo client
})

// GET /api/anamnese/publico/[id]
// Rota pública para carregar as perguntas de um modelo de anamnese
export async function GET(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params
        const previa = previaValida(id, request.nextUrl.searchParams.get('previa'))
        const link = previa ? null : lerCodigoDoLink(id, request.nextUrl.searchParams.get('c'))
        if (link && !link.ok) return NextResponse.json({ error: LINK_RUIM[link.motivo] }, { status: 410 })

        const modelo = await prisma.modeloAnamnese.findUnique({
            where: { id },
            select: {
                id: true,
                titulo: true,
                perguntas: true,
                clinicaId: true,
                ativo: true,
            }
        })

        if (!modelo || !modelo.ativo) {
            return NextResponse.json({ error: 'Ficha de anamnese não encontrada ou inativa' }, { status: 404 })
        }

        // Avisa antes de ela responder tudo de novo
        const jaAssinada = link && await prisma.fichaPreenchida.findUnique({ where: { id: link.fichaId }, select: { id: true } })
        if (jaAssinada) return NextResponse.json({ error: JA_ASSINADA }, { status: 410 })

        // Buscar dados básicos da clínica para exibir na página (ex: Logo, nome)
        const clinica = await prisma.clinica.findUnique({
            where: { id: modelo.clinicaId },
            select: {
                nomeClinica: true,
                nome: true,
                avatarFotos: true,
                timezone: true,
                idioma: true,
                configuracoes: true,
            }
        })

        // A língua do link manda; sem ela, a que a clínica escolheu na ficha da paciente; senão a da clínica.
        const contato = link && await prisma.contato.findFirst({
            where: { id: link.contatoId, clinicaId: modelo.clinicaId }, select: { idioma: true },
        })
        const lingua = linguaEscolhida(request.nextUrl.searchParams.get('l'))
            || linguaEscolhida(contato?.idioma) || linguaDoIdioma(clinica?.idioma)
        const traducoes = traducoesDe(clinica?.configuracoes, `anamnese:${id}`)

        return NextResponse.json({
            modelo: {
                ...modelo,
                titulos: Object.fromEntries(LINGUAS.filter(l => l.valor !== linguaDoIdioma(clinica?.idioma))
                    .map(l => [l.valor, traducaoEmDia(traducoes[l.valor], 'titulo', modelo.titulo)])),
            },
            lingua,
            previa,
            clinica: {
                nome: clinica?.nomeClinica || clinica?.nome || 'Clínica',
                fuso: clinica?.timezone || 'America/Sao_Paulo',
                avatar: Array.isArray(clinica?.avatarFotos) && (clinica.avatarFotos as any).length > 0
                    ? (clinica.avatarFotos as any)[0]
                    : '/iara-avatar.png'
            }
        })
    } catch (err) {
        console.error('[GET /api/anamnese/publico/[id]] Erro:', err)
        return NextResponse.json({ error: 'Erro ao carregar perguntas' }, { status: 500 })
    }
}

// POST /api/anamnese/publico/[id]
// Rota pública para submeter as respostas, assinar e selar juridicamente
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id: modeloId } = await context.params
        const body = await request.json()
        const validated = SubmitAnamneseSchema.parse(body)

        const link = lerCodigoDoLink(modeloId, validated.codigo)
        if (!link.ok) return NextResponse.json({ error: LINK_RUIM[link.motivo] }, { status: 410 })

        // A foto entra no selo e o link só vale uma vez: conferir ANTES de gravar,
        // para ela poder tirar outra e enviar de novo.
        if (!validated.selfiePng) {
            return NextResponse.json({ error: 'Falta a sua foto. Tire a foto e envie de novo.', campo: 'selfie' }, { status: 422 })
        }
        const luz = await fotoTemLuz(validated.selfiePng)
        if (!luz.ok) return NextResponse.json({ error: luz.motivo, campo: 'selfie' }, { status: 422 })

        // 1. Validar modelo e contato
        const modelo = await prisma.modeloAnamnese.findUnique({
            where: { id: modeloId }
        })
        if (!modelo) {
            return NextResponse.json({ error: 'Modelo de anamnese não encontrado' }, { status: 404 })
        }

        // A paciente vem do link assinado, nunca do que o navegador diz.
        const contato = await prisma.contato.findFirst({
            where: { id: link.contatoId, clinicaId: modelo.clinicaId }
        })
        if (!contato) {
            return NextResponse.json({ error: 'Paciente não encontrado no CRM' }, { status: 404 })
        }

        // 2. Coletar metadados de auditoria jurídica (Trilha Jurídica)
        // IP: o x-real-ip é posto pelo nosso proxy (Traefik do Easypanel) com o
        // endereço de quem conectou; no x-forwarded-for o confiável é o ÚLTIMO
        // (o primeiro qualquer um escreve e forjaria a prova).
        // Os valores são cortados ANTES do selo (hash): o que fica gravado é
        // exatamente o que entrou no selo.
        const xff = (request.headers.get('x-forwarded-for') || '').split(',').map(x => x.trim()).filter(Boolean)
        const ipOrigem = (request.headers.get('x-real-ip') || xff[xff.length - 1] || '127.0.0.1').substring(0, 50)
        const userAgent = (request.headers.get('user-agent') || 'Desconhecido').substring(0, 500)
        const dataAssinatura = new Date()

        // As respostas ficam com o texto original da clínica. Se ela leu em outra língua, a ficha diz qual e guarda o que ela leu.
        const daClinica = await prisma.clinica.findUnique({ where: { id: modelo.clinicaId }, select: { idioma: true } })
        const lida = linguaEscolhida(validated.idioma)
        const lidas = (Array.isArray(modelo.perguntas) ? modelo.perguntas : []) as unknown as { label: string; opcoes?: string[] }[]
        // Pergunta pronta gravada em português numa clínica da Espanha: ela leu em espanhol, e a ficha tem de dizer.
        const outraLingua = lida && (lida !== linguaDoIdioma(daClinica?.idioma) || lidas.some(q => perguntaNaLingua(q, lida) !== q.label)) ? lida : null
        const respostas = {
            ...validated.respostas,
            ...(outraLingua ? {
                'Idioma em que a ficha foi lida': LINGUAS.find(l => l.valor === outraLingua)!.nome,
                'Perguntas como a paciente leu': lidas.map((q, i) => `${i + 1}. ${perguntaNaLingua(q, outraLingua)}${q.opcoes?.length ? ` (${q.opcoes.map(o => opcaoNaLingua(q, outraLingua, o)).join(' / ')})` : ''}`).join('\n'),
            } : {}),
            ...(validated.fotoConferida === true ? {} : { 'Aviso sobre a foto': FOTO_SEM_CONFERENCIA }),
        }

        // 3. Selar e gravar. O número da ficha sai do link: se o mesmo link for
        // enviado duas vezes, o banco recusa a segunda.
        const dados = {
            id: link.fichaId,
            clinicaId: modelo.clinicaId,
            contatoId: contato.id,
            titulo: modelo.titulo,
            // Vai junto das respostas: aparece na ficha, no certificado e entra no selo.
            respostas: respostas as any,
            assinaturaPng: validated.assinaturaPng,
            selfiePng: validated.selfiePng,
            ipOrigem,
            userAgent,
            dataAssinatura,
        }
        const hashIntegridade = selarFicha(dados)
        let ficha
        try {
            ficha = await prisma.fichaPreenchida.create({ data: { ...dados, hashIntegridade } })
        } catch (err) {
            if ((err as { code?: string })?.code === 'P2002') {
                return NextResponse.json({ error: JA_ASSINADA }, { status: 409 })
            }
            throw err
        }

        // 5. Iniciar upload de backup em PDF no Google Drive em segundo plano (se houver PDF em base64 fornecido pelo client)
        if (validated.pdfBase64) {
            const dateStr = dataAssinatura.toLocaleDateString('pt-BR').replace(/\//g, '-')
            const filename = `Ficha_Anamnese_${contato.nome?.replace(/\s+/g, '_')}_${dateStr}.pdf`
            
            fazerBackupNoGoogleDrive({
                clinicaId: modelo.clinicaId,
                pacienteNome: contato.nome || 'Paciente',
                pacienteTelefone: contato.telefone,
                documentoTitulo: modelo.titulo,
                pdfBase64: validated.pdfBase64,
                filename,
            }).catch(err => {
                console.error('[Google Drive Backup Async] Erro no upload em segundo plano:', err)
            })
        }

        return NextResponse.json({
            ok: true,
            fichaId: ficha.id,
            hash: hashIntegridade,
        })
    } catch (err) {
        if (err instanceof z.ZodError) {
            return NextResponse.json({ error: 'Dados inválidos', details: err.issues }, { status: 400 })
        }
        console.error('[POST /api/anamnese/publico/[id]] Erro:', err)
        return NextResponse.json({ error: 'Não consegui salvar a sua ficha agora. Tente de novo em instantes.' }, { status: 500 })
    }
}
