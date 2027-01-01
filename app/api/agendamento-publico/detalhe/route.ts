import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { acharProcedimento, configDoAplicativo, contaDoSinal, corDoAplicativo, dinheiro, valorDoSinal } from '@/lib/aplicativo'
import { formasDoSinal } from '@/lib/formas-pagamento'
import { numeroParaWhatsapp } from '@/lib/telefone'
import { diaDo } from '@/lib/agenda/depois'
import { linguaDaFicha } from '@/lib/engine/idioma'
import { idiomaDaLingua, linguaEscolhida, naLingua } from '@/lib/lingua'
import { erro, ipDo, motivoParaNaoMexer, MUITAS, passou, profissionalAberta, STATUS_VIVO } from '@/lib/agenda/publico'

// GET /api/agendamento-publico/detalhe?id — para a tela "meu horário".
// O telefone não vai: ele é a senha para mudar ou desmarcar.
export async function GET(req: Request) {
    try {
        if (!passou('detalhe', ipDo(req), 60, 60_000)) return MUITAS()
        const busca = new URL(req.url).searchParams, id = busca.get('id')
        if (!id) return erro('Falta o agendamento', 400)
        const ag = await prisma.agendamento.findUnique({
            where: { id },
            include: {
                profissional: { select: { nome: true, tratamento: true, whatsapp: true, linkConfig: true } },
                clinica: { select: { nomeClinica: true, nome: true, timezone: true, configuracoes: true, idioma: true, whatsappClinica: true, endereco: true, pais: true, moeda: true, cobrarParaAgendar: true, valorSinalPadrao: true, linkPagamentoSinal: true, formasPagamento: true } },
            },
        })
        if (!ag || ag.origem === 'simulador') return erro('Agendamento não encontrado', 404)
        const [proc, prof] = await Promise.all([acharProcedimento(ag.clinicaId, { nome: ag.procedimento }), profissionalAberta(ag.profissionalId)])
        const cfg = configDoAplicativo(ag.clinica.configuracoes), cuidados = cfg.mostrar.cuidados
        // Esperando a clínica aprovar ainda não é hora de pagar. Já confirmado não cobra de novo.
        const sinal = ag.status === 'pendente' && ag.origem === 'link_publico' && !ag.pixPago && !cfg.aprovar ? valorDoSinal(proc, ag.clinica) : 0
        const lingua = linguaEscolhida(busca.get('l')) || await linguaDaFicha(ag.clinicaId, ag.telefone)
        const idioma = lingua ? idiomaDaLingua(lingua, ag.clinica.idioma) : ag.clinica.idioma || 'pt-BR'
        const doProc = (campo: 'nome' | 'cuidadosAntes' | 'posProcedimento', original: string) => proc ? naLingua(ag.clinica, idioma, `procedimento:${proc.id}`, campo, original) : original
        const vivo = STATUS_VIVO.includes(ag.status)
        return NextResponse.json({
            id: ag.id, nomePaciente: ag.nomePaciente.trim().split(/\s+/)[0], procedimento: doProc('nome', ag.procedimento), procedimentoId: proc?.id ?? null,
            data: diaDo(ag), horario: ag.horario, status: ag.status, duracao: ag.duracao, profissionalId: ag.profissionalId,
            nomeProfissional: [ag.profissional?.tratamento, ag.profissional?.nome].filter(Boolean).join(' '),
            nomeClinica: ag.clinica.nomeClinica || ag.clinica.nome || '',
            sinal: sinal ? dinheiro(sinal, ag.clinica.moeda, idioma) : '', conta: contaDoSinal(sinal, proc, ag.clinica, cfg.mostrar.precos, idioma), formas: sinal ? formasDoSinal(ag.clinica) : [],
            naoPodeMexer: vivo ? motivoParaNaoMexer(ag) : null,
            cuidadosAntes: cuidados ? doProc('cuidadosAntes', proc?.cuidadosAntes || '') : '', cuidadosDepois: cuidados ? doProc('posProcedimento', proc?.posProcedimento || '') : '',
            idioma, cor: corDoAplicativo(ag.profissional?.linkConfig),
            whatsapp: numeroParaWhatsapp(ag.clinica.whatsappClinica || ag.profissional?.whatsapp), endereco: ag.clinica.endereco || '',
            hoje: prof?.hoje || null, ultimoDia: prof?.ultimoDia || null,
        })
    } catch (err) {
        console.error('[Detalhe] erro:', err)
        return erro('Não consegui abrir o agendamento agora', 500)
    }
}
