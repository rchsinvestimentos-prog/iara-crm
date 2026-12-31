import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, hashSenha, isAdmin } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { enviarEmailBoasVindas } from '@/lib/email'
import { getPermissions } from '@/lib/permissions'
import { nomeDoNivel, nivelToPlano, PLANOS, PACOTES, MAX_NIVEL, PLANO_UNICO, PLANO_UNICO_CHAVE, type PlanoKey } from '@/lib/planos'
import { SO_AGENDA } from '@/lib/basico'
import { emailInventado } from '@/lib/conta-maison'

function gerarSenhaAleatoria(len = 10): string {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#'
    let s = ''
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)]
    return s
}

export async function POST(
    request: Request,
    context: any
) {
    try {
        // Extrair ID da URL como fallback robusto
        let idStr: string | undefined
        try {
            const p = context?.params
            const resolved = (p && typeof p.then === 'function') ? await p : p
            idStr = resolved?.id
        } catch { }

        // Fallback: extrair da URL
        if (!idStr) {
            const url = new URL(request.url)
            const segments = url.pathname.split('/')
            const acaoIdx = segments.indexOf('acao')
            if (acaoIdx > 0) idStr = segments[acaoIdx - 1]
        }

        const clinicaId = parseInt(idStr || '')
        if (isNaN(clinicaId)) {
            return NextResponse.json({ error: `ID inválido (recebido: ${idStr})` }, { status: 400 })
        }

        const session = await getServerSession(authOptions)
        if (!isAdmin(session)) {
            return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
        }

        const adminRole = (session?.user as any)?.adminRole || ''
        const perms = getPermissions(adminRole)
        if (!perms.canEdit) {
            return NextResponse.json({ error: 'Você não tem permissão para editar clínicas' }, { status: 403 })
        }

        const body = await request.json()
        const { acao } = body

        const clinica = await prisma.clinica.findUnique({
            where: { id: clinicaId }
        })

        if (!clinica) {
            return NextResponse.json({ error: 'Clínica não encontrada' }, { status: 404 })
        }

        if (acao === 'impersonar') {
            const token = crypto.randomUUID()
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { tokenAtivacao: token },
            })
            return NextResponse.json({
                message: 'Token de acesso gerado!',
                impersonateToken: token,
            })
        }

        // Libera ou tira um pacote de voz na mão, sem cobrar. Serve para o que
        // foi prometido na venda: o plano não destrava voz nenhuma, então sem
        // isso não havia como cumprir a promessa.
        if (acao === 'pacote-voz') {
            const { pacote, liberar } = body as { pacote?: string; liberar?: boolean }

            if (pacote !== 'voz_realista' && pacote !== 'clonagem') {
                return NextResponse.json({ error: 'Pacote desconhecido' }, { status: 400 })
            }

            const def = PACOTES[pacote]
            const cfg = (clinica.configuracoes as Record<string, unknown> | null) || {}
            const novo = { ...cfg }

            if (liberar) {
                novo[def.chave] = true
                novo[`${def.chave}_cortesia`] = true
            } else {
                delete novo[def.chave]
                delete novo[`${def.chave}_cortesia`]
            }

            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { configuracoes: novo as any },
            })

            return NextResponse.json({
                message: liberar
                    ? `${def.nome} liberada para esta clínica!`
                    : `${def.nome} removida desta clínica.`,
            })
        }

        // PIX como exceção (desde 10/11/2026): o Rafael libera quando a clínica
        // atrasou ou quando negociou um valor. A clínica passa a ver o PIX na
        // tela de planos. Pagar o PIX desliga a liberação sozinho
        // (limparPendencia em lib/pagamentos/ativacao.ts).
        if (acao === 'pix') {
            const { liberar, valor } = body as { liberar?: boolean; valor?: number | string | null }
            const cfg = { ...((clinica.configuracoes as Record<string, unknown> | null) || {}) }
            if (liberar) {
                cfg.pix_liberado = true
                const v = Number(String(valor ?? '').replace(',', '.'))
                if (valor !== undefined && valor !== null && String(valor).trim() !== '') {
                    if (!Number.isFinite(v) || v <= 0) {
                        return NextResponse.json({ error: 'Valor do PIX inválido' }, { status: 400 })
                    }
                    cfg.pix_valor = Math.round(v * 100) / 100
                } else {
                    delete cfg.pix_valor
                }
            } else {
                delete cfg.pix_liberado
                delete cfg.pix_valor
            }
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { configuracoes: cfg as any },
            })
            return NextResponse.json({
                message: liberar
                    ? `PIX liberado${cfg.pix_valor ? ` (R$ ${cfg.pix_valor})` : ' (preço cheio)'}. A clínica já vê o PIX em Meu Plano.`
                    : 'PIX desligado. A clínica volta a ver só o cartão.',
            })
        }

        if (acao === 'bloquear') {
            // Sem crédito por mês é a conta só de agenda (lib/conta-maison.ts): desbloquear não pode ligar a IARA nela.
            const novoStatus = ['ativo', SO_AGENDA].includes(clinica.status || '') ? 'inativo' : clinica.creditosMensais === 0 ? SO_AGENDA : 'ativo'
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { status: novoStatus }
            })
            return NextResponse.json({ message: `Clínica ${novoStatus === 'inativo' ? 'bloqueada' : 'desbloqueada'} com sucesso!${novoStatus === SO_AGENDA ? ' Ela volta só com Agenda e Clientes, sem a IARA.' : ''}` })
        }

        // A assinante da Maison que tinha só a agenda assinou a IARA: a mesma conta passa a valer inteira. Não mexe em
        // cobrança nem manda mensagem: o WhatsApp quem conecta é ela, em Conexões.
        if (acao === 'ativar-iara') {
            if (clinica.status !== SO_AGENDA) return NextResponse.json({ error: 'Esta conta não é só de agenda.' }, { status: 400 })
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: {
                    status: 'ativo', nivel: PLANO_UNICO.nivel, plano: PLANO_UNICO_CHAVE,
                    creditosMensais: PLANO_UNICO.creditos, creditosDisponiveis: PLANO_UNICO.creditos,
                    maxInstanciasWhatsapp: PLANO_UNICO.whatsapps, maxInstanciasInstagram: PLANO_UNICO.instagrams,
                    proximaRenovacao: new Date(Date.now() + 30 * 24 * 3600 * 1000),
                },
            })
            return NextResponse.json({ message: 'IARA ativada nesta conta. Ela começa a atender quando a clínica conectar o WhatsApp.' })
        }

        // O contrário: a IARA para de atender e de contar como cliente; agenda e clientes ficam.
        if (acao === 'so-agenda') {
            if (clinica.status !== 'ativo') return NextResponse.json({ error: 'Só uma conta ativa pode virar só agenda.' }, { status: 400 })
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { status: SO_AGENDA, creditosMensais: 0, creditosDisponiveis: 0, proximaRenovacao: null },
            })
            return NextResponse.json({ message: 'Conta deixada só com Agenda e Clientes. A IARA parou de atender e nada foi apagado.' })
        }

        if (acao === 'testes') {
            // Placeholder para rodar testes (Webhook N8N etc)
            return NextResponse.json({ message: 'Rotina de testes iniciada (simulação).' })
        }

        if (acao === 'reenviar') {
            if (emailInventado(clinica.email)) {
                return NextResponse.json({ error: 'Esta conta nasceu pela Maison e não tem e-mail. Ela entra pelo painel da Maison.' }, { status: 400 })
            }
            if (!clinica.email) {
                return NextResponse.json({ error: 'Clínica não possui email cadastrado' }, { status: 400 })
            }

            const senhaPlana = gerarSenhaAleatoria()
            const senhaHash = await hashSenha(senhaPlana)

            // Atualiza a senha no banco
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { senha: senhaHash }
            })

            // Dispara Email
            await enviarEmailBoasVindas({
                email: clinica.email,
                nome: clinica.nome || clinica.nomeClinica || 'Cliente',
                senha: senhaPlana,
                plano: clinica.plano || 'essencial',
            })

            // Dispara WhatsApp se tiver
            if (clinica.telefone) {
                try {
                    const evolutionUrl = process.env.EVOLUTION_API_URL
                    const evolutionKey = process.env.EVOLUTION_API_KEY
                    const adminInstance = process.env.EVOLUTION_ADMIN_INSTANCE || 'IARA_Suporte'

                    if (evolutionUrl && evolutionKey) {
                        let zapFormatado = clinica.telefone.replace(/\D/g, '')
                        if (!zapFormatado.startsWith('55')) zapFormatado = '55' + zapFormatado
                        const primeiroNome = (clinica.nome || clinica.nomeClinica || 'Cliente').split(' ')[0]
                        const planoF = (clinica.plano || 'essencial').toUpperCase()

                        const msgZap = `Olá ${primeiroNome}! 🎉\n\nFoi solicitado um reenvio de acesso da sua conta na *IARA (${planoF})*.\n\n🔗 *Acesse seu painel:* https://app.iara.click\n📧 *Email:* ${clinica.email}\n🔑 *NOVA Senha:* ${senhaPlana}\n\nEntre lá para gerenciar o seu atendimento! 🚀`

                        await fetch(`${evolutionUrl}/message/sendText/${adminInstance}`, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'apikey': evolutionKey,
                            },
                            body: JSON.stringify({
                                number: zapFormatado,
                                text: msgZap,
                            }),
                        })
                    }
                } catch (e) {
                    console.error('[Admin] Erro ao reenviar WhatsApp:', e)
                }
            }

            return NextResponse.json({ message: `Acesso reenviado para ${clinica.email} e WhatsApp. Nova senha gerada!` })
        }

        if (acao === 'excluir') {
            // 1. Deletar instância na Evolution API (se existir)
            if (clinica.evolutionInstance) {
                try {
                    const evolutionUrl = process.env.EVOLUTION_API_URL
                    const evolutionKey = process.env.EVOLUTION_API_KEY
                    if (evolutionUrl && evolutionKey) {
                        await fetch(`${evolutionUrl}/instance/delete/${clinica.evolutionInstance}`, {
                            method: 'DELETE',
                            headers: { 'apikey': evolutionKey },
                        })
                        console.log(`[Admin] 🗑️ Instância Evolution "${clinica.evolutionInstance}" deletada`)
                    }
                } catch (e) {
                    console.error('[Admin] Erro ao deletar instância Evolution:', e)
                }
            }

            // 2. Deletar TODOS os registros relacionados (cascade manual)
            const tabelasRaw = [
                'procedimentos',
                'historico_conversa',
                'status_conversa',
                'cache_respostas',
                'memoria_cliente',
                'cuidados_pos',
            ]
            for (const tabela of tabelasRaw) {
                try {
                    await prisma.$executeRawUnsafe(`DELETE FROM "${tabela}" WHERE clinica_id = ${clinicaId}`)
                } catch { /* tabela pode não existir */ }
            }

            // Tabelas com clinicaId no Prisma schema
            try { await prisma.usoFeature.deleteMany({ where: { clinicaId } }) } catch {}
            try { await prisma.contato.deleteMany({ where: { clinicaId } }) } catch {}
            try { await prisma.crmColuna.deleteMany({ where: { clinicaId } }) } catch {}
            try { await prisma.campanha.deleteMany({ where: { clinicaId } }) } catch {}
            // Avaliação aponta para a clínica sem apagar junto: sem isto a
            // exclusão da clínica falha quando ela tem alguma avaliação.
            try { await prisma.avaliacao.deleteMany({ where: { clinicaId } }) } catch {}

            // Tabelas raw com "clinicaId" (aspas) — formato Prisma
            const tabelasPrismaCol = [
                'procedimentos',
                'leads_crm',
            ]
            for (const tabela of tabelasPrismaCol) {
                try {
                    await prisma.$executeRawUnsafe(`DELETE FROM "${tabela}" WHERE "clinicaId" = ${clinicaId}`)
                } catch { /* tabela pode não existir */ }
            }

            // 3. Deletar a clínica do banco
            await prisma.clinica.delete({ where: { id: clinicaId } })

            return NextResponse.json({ message: `Clínica "${clinica.nome || clinica.nomeClinica}" excluída com sucesso!` })
        }

        if (acao === 'creditos') {
            const { quantidade } = body
            const qtd = parseInt(quantidade)
            if (!qtd || qtd <= 0) {
                return NextResponse.json({ error: 'Quantidade de créditos inválida' }, { status: 400 })
            }
            // Soma créditos ao saldo existente
            await prisma.$executeRaw`
                UPDATE clinicas 
                SET creditos_restantes = COALESCE(creditos_restantes, 0) + ${qtd},
                    creditos_total = COALESCE(creditos_total, 0) + ${qtd}
                WHERE id = ${clinicaId}
            `
            return NextResponse.json({ message: `✅ ${qtd} créditos liberados para "${clinica.nome || clinica.nomeClinica}"!` })
        }

        if (acao === 'plano') {
            const { nivel } = body
            const novoNivel = parseInt(nivel)

            // Aceitava só 1 e 2. O nível 3 era recusado, então o Black nunca
            // podia ser dado a ninguém pelo painel — era o motivo de não
            // conseguir subir cliente para o plano maior.
            if (!Number.isInteger(novoNivel) || novoNivel < 1 || novoNivel > MAX_NIVEL) {
                return NextResponse.json(
                    { error: `Nível inválido. Use de 1 a ${MAX_NIVEL}.` },
                    { status: 400 }
                )
            }

            // Mudava só o nível e o Instagram. Créditos, nome do plano e
            // limite de WhatsApp ficavam do plano antigo: uma clínica subia
            // para o Black e continuava com o teto de mensagens do Start.
            const plano = nivelToPlano(novoNivel)
            const chave = (Object.keys(PLANOS) as PlanoKey[]).find(k => PLANOS[k].nivel === plano.nivel)!

            await prisma.clinica.update({
                where: { id: clinicaId },
                data: {
                    nivel: plano.nivel,
                    plano: chave,
                    creditosMensais: plano.creditos,
                    creditosDisponiveis: plano.creditos,
                    maxInstanciasInstagram: plano.instagrams,
                    maxInstanciasWhatsapp: plano.whatsapps,
                },
            })

            return NextResponse.json({
                message: `✅ Plano alterado para ${plano.nome} — ${plano.creditos.toLocaleString('pt-BR')} mensagens, ${plano.whatsapps} WhatsApp, ${plano.instagrams} Instagram.`,
            })
        }

        if (acao === 'refresh') {
            // 1. Atualizar updatedAt da clínica para invalidar o fingerprint de cache
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: { updatedAt: new Date() }
            })
            // 2. Limpar o cache físico de respostas do banco de dados para esta clínica
            try {
                await prisma.$executeRaw`DELETE FROM cache_respostas WHERE user_id = ${clinicaId}`
            } catch (e) {
                console.error('[Admin] Erro ao deletar cache_respostas:', e)
            }
            return NextResponse.json({ message: `✅ Clínica "${clinica.nomeClinica || clinica.nome}" atualizada! Cache limpo e nova versão ativa.` })
        }

        return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })

    } catch (err) {
        console.error('Erro em POST /api/admin/clinicas/[id]/acao:', err)
        return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 })
    }
}
