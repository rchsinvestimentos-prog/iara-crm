import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { guardarEnviados, podeEnviarSozinho } from '@/lib/envio-automatico'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { idiomaDaPaciente } from '@/lib/engine/idioma'
import {
    aniversarioDoMes, parabensDoDia, extrasDoParabens,
    descontoAniversario7Dias, descontoAniversario15Dias, descontoAniversarioUltimoAviso,
} from '@/lib/mensagens-paciente'

const CRON_SECRET = process.env.CRON_SECRET || ''
const EVOLUTION_API_URL = process.env.EVOLUTION_API_URL || ''
const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY || ''

/**
 * GET /api/cron/aniversario?secret=XXX
 *
 * Fluxo completo de aniversário:
 *  1. Dia 1 do mês → aviso mensal para aniversariantes do mês (se ativo)
 *  2. No dia do aniversário → parabéns + desconto (se ativo)
 *  3. 7, 15, 25 dias depois → lembretes de desconto (se ativo)
 *  + Lista VIP: envia para a Dra a lista de aniversariantes no dia 1
 *
 * Usa o campo `dataNascimento` do model Contato.
 * Frequência: Todo dia às 08:00
 */
export async function GET(request: NextRequest) {
    const secret = request.nextUrl.searchParams.get('secret')
    if (!secret || secret !== CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
        const hoje = new Date()
        const diaHoje = hoje.getDate()
        const mesHoje = hoje.getMonth() + 1 // 1-indexed

        const clinicas = await prisma.clinica.findMany({
            where: { status: 'ativo', evolutionInstance: { not: null } },
            select: {
                id: true, nomeClinica: true, nomeAssistente: true,
                evolutionInstance: true, evolutionApikey: true,
                configuracoes: true, whatsappDoutora: true, idioma: true, blacklist: true,
            },
        })

        let enviados = 0
        let erros = 0

        for (const clinica of clinicas) {
            // Erro numa clínica não pode deixar as seguintes sem envio
            try {
                const config = (clinica.configuracoes as any) || {}
                if (!(await podeEnviarSozinho('ANIVERSARIO', clinica.id, clinica.evolutionInstance))) continue

                const anivConfig = config.aniversarioConfig || {}
                const nomeClinica = clinica.nomeClinica || 'Clínica'

                // Buscar contatos COM dataNascimento
                const contatos = (await prisma.contato.findMany({
                    where: { clinicaId: clinica.id, dataNascimento: { not: null } },
                    select: { id: true, nome: true, telefone: true, dataNascimento: true, tags: true, notas: true },
                })).filter(c => !numeroBloqueado(clinica, c.telefone))

                if (contatos.length === 0) continue

                // Dedup key para hoje
                const anivKey = `aniv_${hoje.toISOString().split('T')[0]}`
                const anivEnviados: string[] = config[anivKey] || []

                // ── DIA 1: Aviso mensal + Lista VIP ──
                if (diaHoje === 1) {
                    const anivMes = contatos.filter(c => {
                        const d = new Date(c.dataNascimento!)
                        return d.getMonth() + 1 === mesHoje
                    })

                    if (anivMes.length > 0) {
                        // Lista VIP para a Dra
                        if (anivConfig.listaVipMensal && clinica.whatsappDoutora) {
                            const lista = anivMes.map(c => {
                                const d = new Date(c.dataNascimento!)
                                return `• ${c.nome} — dia ${d.getDate()}`
                            }).join('\n')
                            const msgVip = `👑 Lista VIP — Aniversariantes de ${mesNome(mesHoje)}\n\n${lista}\n\nTotal: ${anivMes.length} aniversariante(s) 🎂`
                            if (await enviarMsg(clinica, clinica.whatsappDoutora, msgVip)) enviados++; else erros++
                        }

                        // Aviso mensal para cada aniversariante
                        if (anivConfig.avisoMensal) {
                            for (const c of anivMes) {
                                const key = `mensal_${c.id}`
                                if (anivEnviados.includes(key)) continue
                                const nome1 = (c.nome || 'Cliente').split(' ')[0]
                                const idioma = await idiomaDaPaciente(clinica.id, c.telefone, clinica.idioma)
                                const msg = montarMsg(anivConfig.mensagemDesconto || '', nome1, nomeClinica, anivConfig)
                                    || aniversarioDoMes({ idioma, nome: nome1, nomeClinica })
                                const ok = await enviarMsg(clinica, c.telefone, msg)
                                if (ok) { enviados++; anivEnviados.push(key); await guardarEnviados(clinica.id, anivKey, anivEnviados) } else erros++
                            }
                        }
                    }
                }

                // ── ANIVERSÁRIO HOJE ──
                const anivHoje = contatos.filter(c => {
                    const d = new Date(c.dataNascimento!)
                    return d.getDate() === diaHoje && d.getMonth() + 1 === mesHoje
                })

                if (anivConfig.parabensDia) {
                    for (const c of anivHoje) {
                        const key = `parabens_${c.id}`
                        if (anivEnviados.includes(key)) continue
                        const nome1 = (c.nome || 'Cliente').split(' ')[0]
                        const idioma = await idiomaDaPaciente(clinica.id, c.telefone, clinica.idioma)
                        const extras = extrasDoParabens(idioma)
                        let msg = montarMsg(anivConfig.mensagemParabens || '', nome1, nomeClinica, anivConfig)
                            || parabensDoDia({ idioma, nome: nome1, nomeClinica })

                        // Adicionar desconto se ativo
                        if (anivConfig.descontoAtivo) {
                            msg += extras.presente(anivConfig.descontoPct || 10, anivConfig.descontoValidade || 30)
                        }
                        // Combo
                        if (anivConfig.comboAtivo && anivConfig.comboDescricao) {
                            msg += `\n\n✨ ${anivConfig.comboDescricao}`
                        }
                        // Cupom
                        if (anivConfig.cupomAtivo) {
                            const cupom = `${anivConfig.cupomPrefixo || 'ANIV'}-${nome1.toUpperCase()}-${hoje.getFullYear()}`
                            msg += extras.cupom(cupom)
                        }

                        const ok = await enviarMsg(clinica, c.telefone, msg)
                        if (ok) { enviados++; anivEnviados.push(key); await guardarEnviados(clinica.id, anivKey, anivEnviados) } else erros++
                    }
                }

                // ── LEMBRETES PÓS-ANIVERSÁRIO ──
                // Para cada contato, verificar se está X dias depois do aniversário
                if (anivConfig.descontoAtivo) {
                    for (const c of contatos) {
                        const d = new Date(c.dataNascimento!)
                        const anivEsteAno = new Date(hoje.getFullYear(), d.getMonth(), d.getDate())
                        const diasDepois = Math.floor((hoje.getTime() - anivEsteAno.getTime()) / (1000 * 60 * 60 * 24))

                        const nome1 = (c.nome || 'Cliente').split(' ')[0]
                        const validade = anivConfig.descontoValidade || 30
                        const desconto = anivConfig.descontoPct || 10

                        // 7 dias depois
                        if (diasDepois === 7 && anivConfig.lembretePos7) {
                            const key = `lembrete7_${c.id}`
                            if (!anivEnviados.includes(key)) {
                                const idioma = await idiomaDaPaciente(clinica.id, c.telefone, clinica.idioma)
                                const msg = descontoAniversario7Dias({ idioma, nome: nome1, nomeClinica, desconto, faltam: validade - 7 })
                                const ok = await enviarMsg(clinica, c.telefone, msg)
                                if (ok) { enviados++; anivEnviados.push(key); await guardarEnviados(clinica.id, anivKey, anivEnviados) } else erros++
                            }
                        }

                        // 15 dias depois
                        if (diasDepois === 15 && anivConfig.lembretePos15) {
                            const key = `lembrete15_${c.id}`
                            if (!anivEnviados.includes(key)) {
                                const idioma = await idiomaDaPaciente(clinica.id, c.telefone, clinica.idioma)
                                const msg = descontoAniversario15Dias({ idioma, nome: nome1, nomeClinica, desconto, faltam: validade - 15 })
                                const ok = await enviarMsg(clinica, c.telefone, msg)
                                if (ok) { enviados++; anivEnviados.push(key); await guardarEnviados(clinica.id, anivKey, anivEnviados) } else erros++
                            }
                        }

                        // 25 dias depois (último aviso)
                        if (diasDepois === 25 && anivConfig.ultimoAviso25) {
                            const key = `ultimo_${c.id}`
                            if (!anivEnviados.includes(key)) {
                                const idioma = await idiomaDaPaciente(clinica.id, c.telefone, clinica.idioma)
                                const msg = descontoAniversarioUltimoAviso({ idioma, nome: nome1, nomeClinica, desconto, faltam: validade - 25 })
                                const ok = await enviarMsg(clinica, c.telefone, msg)
                                if (ok) { enviados++; anivEnviados.push(key); await guardarEnviados(clinica.id, anivKey, anivEnviados) } else erros++
                            }
                        }
                    }
                }
            } catch (e) {
                erros++
                console.error(`[ANIVERSARIO] Erro na clínica ${clinica.id}:`, e)
            }
        }

        console.log(`[ANIVERSARIO] ✅ ${enviados} enviados | ${erros} erros`)
        return NextResponse.json({ ok: true, enviados, erros })
    } catch (err: any) {
        console.error('[ANIVERSARIO] ❌ Erro:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}

// ── Helpers ──

function mesNome(m: number): string {
    return ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'][m - 1]
}

function montarMsg(template: string, nome: string, clinica: string, config: any): string {
    if (!template) return ''
    return template
        .replace(/{nome}/g, nome)
        .replace(/{clinica}/g, clinica)
        .replace(/{desconto}/g, String(config.descontoPct || 10))
        .replace(/{validade}/g, String(config.descontoValidade || 30))
}

async function enviarMsg(clinica: any, telefone: string, text: string): Promise<boolean> {
    try {
        const apiKey = clinica.evolutionApikey || EVOLUTION_API_KEY
        const res = await fetch(`${EVOLUTION_API_URL}/message/sendText/${clinica.evolutionInstance}`, {
            method: 'POST',
            signal: AbortSignal.timeout(30_000), // WhatsApp travado não segura as outras clínicas
            headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
            body: JSON.stringify({ number: telefone.replace(/\D/g, ''), text }),
        })
        if (!res.ok) console.error(`[ANIVERSARIO] clínica ${clinica.id}: WhatsApp respondeu ${res.status}`)
        return res.ok
    } catch (e) {
        console.error(`[ANIVERSARIO] clínica ${clinica.id}: falha no envio:`, e)
        return false
    }
}
