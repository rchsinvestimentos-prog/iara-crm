import { semProtegidas } from '@/lib/chaves-protegidas'
import { juntarConfiguracoes } from '@/lib/juntar-configuracoes'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { horarioQueNaoEntendi, lerDiasFechados } from '@/lib/agenda/calculo'
import { notificarMudancaConfig } from '@/lib/notificacao'
import { z } from 'zod'
import { juntarTraducoes } from '@/lib/traducoes'
import { clinicaBasica, ehBasico, horariosDaClinica } from '@/lib/basico'
import { lerFeriados, regrasDeFeriado } from '@/lib/feriados'

// Validation schema — aceita todos os campos editáveis
const UpdateClinicaSchema = z.object({
    // ConfiguracoesTool
    nomeClinica: z.string().min(1).max(100).optional(),
    nomeAssistente: z.string().min(1).max(50).optional(),
    whatsappClinica: z.string().max(20).optional().nullable(),
    whatsappDoutora: z.string().max(20).optional().nullable(),
    tomAtendimento: z.string().max(100).optional().nullable(),
    endereco: z.string().max(500).optional().nullable(),
    diferenciais: z.string().max(5000).optional().nullable(),
    // Horários detalhados
    horarioSemana: z.string().max(50).optional().nullable(),
    almocoSemana: z.string().max(50).optional().nullable(),
    /** Dias de semana em que a clínica não abre (1 = segunda … 5 = sexta). Mora em configuracoes. */
    diasFechados: z.array(z.number().int().min(1).max(5)).max(5).optional(),
    atendeSabado: z.boolean().optional().nullable(),
    horarioSabado: z.string().max(50).optional().nullable(),
    almocoSabado: z.string().max(50).optional().nullable(),
    atendeDomingo: z.boolean().optional().nullable(),
    horarioDomingo: z.string().max(50).optional().nullable(),
    almocoDomingo: z.string().max(50).optional().nullable(),
    atendeFeriado: z.boolean().optional().nullable(),
    horarioFeriado: z.string().max(50).optional().nullable(),
    almocoFeriado: z.string().max(50).optional().nullable(),
    /** A tela mostrava "Atende feriados" ao salvar: o que foi junto é decisão dela (lib/feriados.ts). */
    feriadosAVista: z.boolean().optional(),
    intervaloAtendimento: z.number().min(0).max(120).optional().nullable(),
    antecedenciaMinima: z.string().max(200).optional().nullable(),
    daCursos: z.boolean().optional().nullable(),
    // Horário próprio da IARA — quando ELA trabalha, não quando a clínica abre.
    horarioIaraInicio: z.string().max(5).optional().nullable(),
    horarioIaraFim: z.string().max(5).optional().nullable(),
    horariosIara: z.string().max(4000).optional().nullable(),
    // Cobrança de sinal antes de agendar
    cobrarParaAgendar: z.boolean().optional().nullable(),
    valorSinalPadrao: z.number().min(0).max(999999).optional().nullable(),
    mensagemSinal: z.string().max(2000).optional().nullable(),
    linkPagamentoSinal: z.string().max(500).optional().nullable(),
    minutosReservaSinal: z.number().min(0).max(10080).optional().nullable(),
    // horarioInicio / horarioFim / diasFuncionamento NÃO existem no Prisma
    // São ignorados no filtro abaixo
    // Perfil da profissional
    nomeDoutora: z.string().max(200).optional().nullable(),
    tratamentoDoutora: z.string().max(50).optional().nullable(),
    // AtendimentoTool
    humor: z.string().max(50).optional().nullable(),
    emojis: z.string().max(50).optional().nullable(),
    fraseDespedida: z.string().max(200).optional().nullable(),
    funcionalidades: z.string().max(5000).optional().nullable(),
    feedbacks: z.string().max(5000).optional().nullable(),
    modoIA: z.string().max(30).optional().nullable(),
    estiloAtendimento: z.enum(['direta', 'consultiva']).optional().nullable(),
    sempreLigada: z.boolean().optional().nullable(),
    blacklist: z.string().max(5000).optional().nullable(),
    mensagemAniversario: z.string().max(2000).optional().nullable(),
    mensagemForaHorario: z.string().max(2000).optional().nullable(),
    diasAtendimento: z.string().max(200).optional().nullable(),
    // VIP Personalization
    faqPersonalizado: z.any().optional().nullable(),
    // Cada orientação agora tem lista de cuidados: 5000 estourava com ~12 e o
    // bloco inteiro (PIX, sinal, política) deixava de salvar.
    cuidadosPos: z.string().max(30000).optional().nullable(),
    autorizouCuidadosPos: z.string().optional().nullable(),
    politicaCancelamento: z.string().max(5000).optional().nullable(),
    formasPagamento: z.any().optional().nullable(),
    linkMaps: z.string().max(500).optional().nullable(),
    redesSociais: z.any().optional().nullable(),
    mensagemBoasVindas: z.string().max(2000).optional().nullable(),
    // Código de 3 letras (BRL, EUR, USD…); o banco só guarda 3 caracteres.
    // Os textos da clínica nas outras línguas: { es: { mensagemBoasVindas: "…" } }
    traducoes: z.record(z.string(), z.record(z.string(), z.string().max(5000))).optional(),
    moeda: z.string().regex(/^[A-Z]{3}$/).optional().nullable(),
}).passthrough() // aceitar campos extras sem erro

// GET /api/clinica
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const clinica = await prisma.clinica.findUnique({
            where: { id: clinicaId },
        })

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        const { senha, ...safe } = clinica
        const userType = (session?.user as any)?.userType || 'clinica'
        return NextResponse.json({ ...(ehBasico(session) ? clinicaBasica(safe) : safe), diasFechados: lerDiasFechados(safe.configuracoes), userType })
    } catch (err) {
        console.error('[GET /api/clinica] Erro:', err)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}

// PUT /api/clinica
export async function PUT(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        const clinicaId = await getClinicaId(session)

        if (!clinicaId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }

        const recebido = await request.json()
        const basico = ehBasico(session)
        // No acesso básico a tela Agenda grava o horário de atendimento, e só ele.
        const body = basico ? horariosDaClinica(recebido ?? {}) : recebido
        const { traducoes, diasFechados, feriadosAVista, ...validated } = UpdateClinicaSchema.parse(body)

        // Buscar dados atuais para comparar depois
        const dadosAntigos = await prisma.clinica.findUnique({
            where: { id: clinicaId },
        })

        // Texto que a agenda não entende não entra: virava agenda errada sem aviso.
        const naoEntendi = horarioQueNaoEntendi(validated, dadosAntigos)
        if (naoEntendi) return NextResponse.json({ error: naoEntendi }, { status: 400 })

        // Campos aceitos pelo Prisma (model Clinica)
        // Fora daqui de propósito (10/11/2026): e-mail, papel, conta-mãe, plano, nível, status, créditos, token de
        // entrada, renovação, limites de instância e as conexões (WhatsApp, Twilio, Google). Antes a própria clínica
        // mudava tudo isso por esta rota: virava admin com {role:'admin'}, subia o plano de graça com {nivel: 4} e
        // trocava o e-mail sem confirmação. Nenhuma tela manda esses campos aqui; quem muda são as rotas do admin,
        // do pagamento e das conexões.
        const PRISMA_FIELDS = new Set([
            'nome', 'telefone', 'aceiteTermos',
            'nomeClinica', 'endereco',
            'nomeAssistente', 'personalidadeVoz', 'vozAssistente', 'tomAtendimento',
            'horarioSemana', 'almocoSemana', 'atendeSabado', 'horarioSabado', 'almocoSabado',
            'atendeDomingo', 'horarioDomingo', 'almocoDomingo',
            'atendeFeriado', 'horarioFeriado', 'almocoFeriado',
            'intervaloAtendimento', 'antecedenciaMinima',
            'aceitaDescontos', 'descontoMaximo',
            'whatsappClinica', 'whatsappDoutora',
            'nomeDoutora', 'tratamentoDoutora',
            'aprendizadoContinuo', 'diferenciais', 'daCursos',
            'humor', 'emojis', 'fraseDespedida', 'funcionalidades', 'feedbacks',
            'modoIA', 'sempreLigada', 'blacklist',
            'horarioIaraInicio', 'horarioIaraFim', 'horariosIara',
            'cobrarParaAgendar', 'valorSinalPadrao', 'mensagemSinal', 'minutosReservaSinal', 'linkPagamentoSinal',
            'mensagemAniversario', 'mensagemForaHorario', 'diasAtendimento',
            'idioma', 'pais', 'moeda', 'timezone', 'canalPrincipal',
            'googleCalendarId',
            'avatarFotos', 'avatarVideo', 'paletaCores', 'vozClonada',
            'faqPersonalizado', 'cuidadosPos', 'autorizouCuidadosPos',
            'politicaCancelamento', 'formasPagamento', 'linkMaps', 'redesSociais',
            'mensagemBoasVindas', 'configuracoes', 'integracoes',
            'estiloAtendimento',
        ])

        // Filtrar: só campos válidos do Prisma e com valor definido
        const dataToUpdate: Record<string, unknown> = {}
        const ignorados: string[] = []
        for (const [key, value] of Object.entries(validated)) {
            if (value !== undefined && PRISMA_FIELDS.has(key)) {
                dataToUpdate[key] = value
            } else if (value !== undefined) {
                ignorados.push(key)
            }
        }
        if (ignorados.length) console.warn('[api/clinica] PUT ignorou campos que esta rota não grava', clinicaId, ignorados.join(','))

        // Pacotes pagos e o "só o painel" moram dentro de configuracoes. A tela de voz devolve o JSON inteiro: grava só as
        // chaves que mudaram, e as protegidas nunca (lib/chaves-protegidas.ts).
        const novas: Record<string, unknown> = {}
        if (dataToUpdate.configuracoes && typeof dataToUpdate.configuracoes === 'object' && !Array.isArray(dataToUpdate.configuracoes)) {
            const antes = (dadosAntigos?.configuracoes ?? {}) as Record<string, unknown>
            for (const [chave, valor] of Object.entries(semProtegidas(dataToUpdate.configuracoes as Record<string, unknown>))) {
                if (JSON.stringify(valor) !== JSON.stringify(antes[chave])) novas[chave] = valor
            }
        } else if ('configuracoes' in dataToUpdate) {
            console.warn('[api/clinica] PUT ignorou configuracoes que não é objeto', clinicaId)
        }
        delete dataToUpdate.configuracoes
        if (diasFechados) novas.diasFechados = diasFechados
        if (body.nomeClinica !== undefined || body.horarioSemana !== undefined) novas.dadosPelaClinica = true // os primeiros passos só riscam o que ela mesma salvou

        // Sem saber o país, a tela não mostra feriado nenhum: não é decisão, e a pergunta vem quando ela disser qual é.
        const decideFeriados = feriadosAVista === true && typeof validated.atendeFeriado === 'boolean' && !!dadosAntigos && !!regrasDeFeriado(dadosAntigos).pais
        // Passou a fechar agora: a tela diz, para ninguém descobrir pela cliente.
        const feriadosFecham = decideFeriados && !validated.atendeFeriado && !lerFeriados(dadosAntigos?.configuracoes).decidiu

        // Forçar atualização do updatedAt para invalidar cache de IA
        dataToUpdate.updatedAt = new Date()

        // Converter aceiteTermos string → Date pra Prisma
        if (dataToUpdate.aceiteTermos && typeof dataToUpdate.aceiteTermos === 'string') {
            dataToUpdate.aceiteTermos = new Date(dataToUpdate.aceiteTermos as string)
        }
        if (dataToUpdate.autorizouCuidadosPos && typeof dataToUpdate.autorizouCuidadosPos === 'string') {
            dataToUpdate.autorizouCuidadosPos = new Date(dataToUpdate.autorizouCuidadosPos as string)
        }

        const gravar = prisma.clinica.update({
            where: { id: clinicaId },
            data: dataToUpdate,
        })
        // Junto com o horário, ou nada. Antes do update, que devolve a clínica como ficou.
        const updated = Object.keys(novas).length || decideFeriados
            ? (await prisma.$transaction([juntarConfiguracoes(clinicaId, novas, decideFeriados ? { decidiu: true } : undefined, 'feriados'), gravar]))[1]
            : await gravar

        // Aviso por WhatsApp para a doutora a cada alteração salva.
        // DESLIGADO: nunca funcionou (o id ia como texto e a busca falhava em
        // silêncio). Consertar faria todas as doutoras passarem a receber essa
        // mensagem a cada salvamento — decisão do Rafael antes de ligar.
        const AVISO_WHATSAPP_AO_SALVAR = false
        if (AVISO_WHATSAPP_AO_SALVAR && dadosAntigos) {
            notificarMudancaConfig(
                clinicaId,
                dadosAntigos as unknown as Record<string, unknown>,
                validated as unknown as Record<string, unknown>
            ).catch(err => console.error('[Notificação] Erro async:', err))
        }

        if (traducoes) {
            await juntarTraducoes(clinicaId, 'clinica', traducoes,
                ['mensagemBoasVindas', 'fraseDespedida', 'politicaCancelamento', 'mensagemForaHorario'])
        }

        const { senha, ...safe } = updated
        return NextResponse.json({ ...(basico ? clinicaBasica(safe) : safe), diasFechados: diasFechados ?? lerDiasFechados(safe.configuracoes), ...(feriadosFecham && { feriadosFecham }) })
    } catch (err) {
        if (err instanceof z.ZodError) {
            return NextResponse.json({ error: 'Dados inválidos', details: err.issues }, { status: 400 })
        }
        console.error('[PUT /api/clinica] Erro:', err)
        return NextResponse.json({ error: 'Erro ao salvar' }, { status: 500 })
    }
}
