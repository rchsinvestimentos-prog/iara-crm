// ============================================
// PIPELINE — O Orquestrador Completo
// ============================================
// Ponto de entrada: recebe mensagem, faz TUDO.
//
// FLUXO COMPLETO (baseado no n8n original):
// 1. Blacklist → tá bloqueado?
// 2. Catraca → clínica ativa? créditos?
// 3. É a dona? → pausa 10 min
// 4. Triagem de mídia → foto/vídeo → ack + alerta Dra
// 5. Pausa ativa? (dona falando ou mídia)
// 6. Horário de expediente
// 7. Cache → já respondeu isso?
// 8. Se áudio → transcreve (Whisper)
// 9. Busca contexto (histórico, procedimentos, feedbacks)
// 10. Monta prompt → chama IA
// 11. Salva no cache
// 12. Determina saída (texto ou áudio TTS)
// 13. Envia resposta
// 14. Salva no histórico
// 15. Desconta crédito

import * as catraca from './catraca'
import * as audio from './audio'
import * as memory from './memory'
import * as quota from './quota'
import * as calendar from './calendar'
import type { Agendamento } from '@prisma/client'
import { anotar, quemE } from '@/lib/agenda/pendencias'
import * as aiEngine from './ai-engine'
import * as sender from './sender'
import * as anexos from './anexos'

/** Ver o comentário em "9. CACHE". Religar só reescrevendo a chave do cache. */
const CACHE_RESPOSTAS_LIGADO = false
import { extrairMarcadoresAnexo, linhaHistoricoAnexo } from '@/lib/anexos-procedimento'
import * as logger from './logger'
import { processaDraMensagem } from '@/lib/agent/dra-agent'
import { shouldRouteToAgent } from '@/lib/agent/intent-classifier'
import type { MensagemRecebida, DadosClinica, ProfissionalAtivo, Funcionalidades } from './types'
import { parseFuncionalidades } from './types'
import { parseHorario, iaraEstaNoTurno } from './horarios'
import { prisma } from '@/lib/prisma'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import * as triagem from '@/lib/triagem'
import { ANOTACAO_RECEBIDO_WHATSAPP } from '@/lib/midia-na-conversa'
import { detectarLingua, idiomaDaMensagem, idiomaDaPaciente, linguaDaFicha, normalizarIdioma } from './idioma'
import { naLingua } from '@/lib/lingua'
import { midiaRecebida, midiaParaTriagem, semOuvirAudio } from '@/lib/mensagens-paciente'
import { jaInternacional } from '@/lib/telefone'
import { numeroBloqueado } from '@/lib/numeros-bloqueados'
import { dataDeRetorno, feriasAcabaram, voltarDasFerias } from '@/lib/ferias'
import { avisarUmaVez } from './aviso-unico'

// ============================================
// HELPER: Emoji-safe — respeita config da clínica
// ============================================

/** Retorna o emoji se a clínica permite, ou string vazia se emojis='nenhum'. */
function safeEmoji(clinica: DadosClinica, emoji: string): string {
    if (clinica.emojis === 'nenhum') return ''
    return emoji
}

/** Limpa emojis de um texto se a clínica não quer emojis. */
function stripEmojisIfNeeded(clinica: DadosClinica, texto: string): string {
    if (clinica.emojis !== 'nenhum') return texto
    return texto
        .replace(/[\u{1F600}-\u{1F64F}]/gu, '')
        .replace(/[\u{1F300}-\u{1F5FF}]/gu, '')
        .replace(/[\u{1F680}-\u{1F6FF}]/gu, '')
        .replace(/[\u{1F1E0}-\u{1F1FF}]/gu, '')
        .replace(/[\u{2600}-\u{26FF}]/gu, '')
        .replace(/[\u{2700}-\u{27BF}]/gu, '')
        .replace(/[\u{FE00}-\u{FE0F}]/gu, '')
        .replace(/[\u{1F900}-\u{1F9FF}]/gu, '')
        .replace(/[\u{1FA00}-\u{1FA6F}]/gu, '')
        .replace(/[\u{1FA70}-\u{1FAFF}]/gu, '')
        .replace(/[\u{200D}]/gu, '')
        .replace(/[\u{20E3}]/gu, '')
        .replace(/[\u{2702}-\u{27B0}]/gu, '')
        .replace(/\s{2,}/g, ' ').trim()
}

// ============================================
// MAIN PIPELINE
// ============================================

export async function processMessage(msg: MensagemRecebida): Promise<void> {
    const startTime = Date.now()

    // LOG PERSISTENTE — rastrear cada mensagem no pipeline
    const logPipeline = async (step: string, detail: string) => {
        try {
            const payload = JSON.stringify({ step, detail, tel: msg.telefone, inst: msg.instancia, ts: new Date().toISOString() })
            await prisma.$executeRawUnsafe(`INSERT INTO webhook_debug_log (payload, created_at) VALUES ($1, NOW())`, payload)
        } catch { /* tabela pode não existir */ }
        console.log(`[Pipeline] ${step}: ${detail}`)
    }

    // ================================================
    // 1. CATRACA — Pode processar?
    // ================================================
    let acesso = await catraca.checkAccess(msg.instancia, msg.telefone)

    // Férias: na data de retorno volta a atender; antes dela, avisa uma vez.
    if (!acesso.permitido && !msg.isFromMe && acesso.clinica?.status === 'pausado' && dataDeRetorno(acesso.clinica.configuracoes)) {
        if (feriasAcabaram(acesso.clinica.configuracoes, acesso.clinica.timezone)) {
            try {
                await voltarDasFerias(acesso.clinica.id, dataDeRetorno(acesso.clinica.configuracoes)!)
                acesso = await catraca.checkAccess(msg.instancia, msg.telefone)
            } catch (err) {
                console.error(`[Pipeline] ❌❌ clínica ${acesso.clinica?.id} NÃO voltou das férias — paciente ${msg.telefone} sem resposta`, err)
            }
        } else if (!numeroBloqueado(acesso.clinica, msg.telefone, msg.canal)) {
            await responderDeFerias(acesso.clinica, msg)
        }
    }

    if (!acesso.permitido) {
        await logPipeline('BLOCKED', `motivo=${acesso.motivo} inst=${msg.instancia}`)
        if (!msg.isFromMe && acesso.mensagemBloqueio && acesso.motivo === 'sem_creditos' && acesso.clinica
            && !numeroBloqueado(acesso.clinica, msg.telefone, msg.canal)) {
            await sender.sendText(
                { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: acesso.clinica.evolutionApikey || undefined },
                acesso.mensagemBloqueio
            )
        }
        return
    }

    const clinica = acesso.clinica!
    const isDoutora = acesso.isDoutora || false
    const funcs = parseFuncionalidades(clinica.funcionalidades)
    await logPipeline('CATRACA_OK', `clinica=${clinica.id}/${clinica.nomeClinica} isDra=${isDoutora} funcs=${JSON.stringify(funcs)}`)

    // ================================================
    // 2. BLACKLIST — Número bloqueado?
    // ================================================
    if (!isDoutora && numeroBloqueado(clinica, msg.telefone, msg.canal)) {
        console.log(`[Pipeline] 🚫 Blacklist: ${msg.telefone}`)
        return // Silêncio total
    }

    // ================================================
    // 3. É A DONA / isFromMe? → Pausas
    // ================================================
    // isFromMe = Dra respondeu direto na conversa com a cliente
    // → Pausa 10 min (anti-duplicação) + Pausa 3h (Dra assumiu)
    // → Avisa a Dra que IARA vai pausar
    if (msg.isFromMe || isDoutora) {
        const sendOpts = { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined }

        // Se é feedback ("iara:" ou "feedback:") — não é intervenção humana
        if (isDoutora) {
            const feedback = memory.detectFeedback(msg.mensagem, msg.telefone, clinica.whatsappDoutora || '')
            if (feedback.isFeedback) {
                await memory.saveDraFeedback(clinica.id, feedback.regra)
                await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, 'Perfeito, Dra! ✅ Feedback registrado.'))
                return
            }

            // Se não é feedback, verificar se deve ir pro Agent Dra (plano 3+)
            if (shouldRouteToAgent(msg.mensagem) && (clinica.nivel ?? 1) >= 3) {
                await logPipeline('AGENT_DRA', `Roteando para Agent Dra: "${msg.mensagem.slice(0, 60)}..."`)
                try {
                    const agentResponse = await processaDraMensagem(clinica, msg.mensagem, 'whatsapp')
                    await sender.sendText(sendOpts, agentResponse.texto)
                    if (agentResponse.toolsExecuted.length > 0) {
                        console.log(`[Pipeline] 🤖 Agent executou: ${agentResponse.toolsExecuted.join(', ')}`)
                    }
                } catch (agentErr) {
                    console.error('[Pipeline] Agent Dra error:', agentErr)
                    await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, 'Desculpa Dra, tive um probleminha técnico. Pode repetir?'))
                }
                return
            }
        }

        // Se isFromMe (Dra respondeu direto ao cliente) → pausa 3h
        if (msg.isFromMe) {
            const r = await assumirConversa(clinica.id, msg.telefone)
            if (r === 'erro') {
                // Sem pausa gravada não dá para prometer pausa: nada de aviso.
                console.error(`[Pipeline] ❌❌ Dra assumiu ${msg.telefone} mas a pausa NÃO foi gravada — a IARA pode responder essa cliente`)
                return
            }
            console.log(`[Pipeline] 👩‍⚕️ Dra assumiu → pausa 3h para ${msg.telefone}${r === 'renovada' ? ' (renovada)' : ''}`)

            // Avisar a Dra que IARA vai pausar (só na primeira mensagem dela)
            if (clinica.whatsappDoutora && r === 'primeira') {
                await sender.sendText(
                    { instancia: msg.instancia, telefone: clinica.whatsappDoutora, apikey: clinica.evolutionApikey || undefined },
                    `Dra, vi que você respondeu diretamente para *${msg.telefone}* 👩‍⚕️\n\nVou pausar o atendimento automático dessa cliente por *3 horas* pra você continuar tranquilamente. Cada mensagem sua para ela conta as 3 horas de novo; depois disso eu volto sozinha.`
                )
            }
        } else {
            // Pausa 10 min (anti-duplicação) quando a doutora escreve no número da IARA
            await pausarConversa(clinica.id, msg.telefone, 10, 'intervencao_humana')
            console.log(`[Pipeline] 👩‍⚕️ Intervenção humana → pausa 10 min para ${msg.telefone}`)
        }

        return
    }

    // ================================================
    // 4. TRIAGEM DE MÍDIA — Foto/Vídeo/Documento = Ack + Alerta Dra (SEM pausa)
    // ================================================
    if (msg.tipoMensagem === 'image' || msg.tipoMensagem === 'video' || msg.tipoMensagem === 'document') {
        if (funcs.encaminhar_foto) {
            await handleMediaTriage(clinica, msg)
        } else {
            // Encaminhar foto desligado — manda ack simples sem alertar profissionais
            const sendOpts = { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined }
            const idiomaPaciente = await idiomaDaPaciente(clinica.id, msg.telefone, clinica.idioma)
            await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, midiaRecebida(idiomaPaciente)))
            await memory.saveToHistory(clinica.id, msg.telefone, 'user', `[${msg.tipoMensagem.toUpperCase()} ENVIADO]`, msg.pushName)
            console.log(`[Pipeline] 📸 Mídia recebida mas encaminhar_foto=OFF — sem alerta`)
        }
        return
    }

    // ================================================
    // 4.5 EMOJI-ONLY E COMANDOS ESPECIAIS (RESET)
    // ================================================
    if (msg.tipoMensagem === 'text' && msg.mensagem) {
        // Comando de debug para limpar histórico da conversa
        if (msg.mensagem.trim().toUpperCase() === 'IARA RESET') {
            await prisma.$executeRaw`DELETE FROM historico_conversas WHERE user_id = ${clinica.id} AND telefone_cliente = ${msg.telefone}`
            await prisma.$executeRaw`DELETE FROM cache_respostas WHERE user_id = ${clinica.id}`
            const sendOpts = { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined }
            await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, '✅ Histórico de conversa e cache limpos com sucesso! Pode começar uma nova conversa de teste. (Esta mensagem não cobrou crédito)'))
            console.log(`[Pipeline] 🧹 Histórico resetado para ${msg.telefone}`)
            return
        }

        // Só emojis? Responde com 😊 e pronto
        if (isEmojiOnly(msg.mensagem)) {
            const sendOpts = { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined }
            const emojiReply = clinica.emojis === 'nenhum' ? ':)' : '😊'
            await sender.sendText(sendOpts, emojiReply)
            console.log(`[Pipeline] 😊 Emoji-only de ${msg.telefone} → respondeu com 😊`)
            return
        }
    }

    // ================================================
    // 5. PAUSA ATIVA? (dona falando ou mídia anterior)
    // ================================================
    const pausaAtiva = await checkPausa(clinica.id, msg.telefone)
    if (pausaAtiva) {
        await logPipeline('PAUSED', `telefone=${msg.telefone}`)
        return // Silêncio — a dona tá atendendo
    }

    // ================================================
    // 6. HORÁRIO DE EXPEDIENTE
    // ================================================
    // Quem decide se a IARA responde é o turno DELA, não o da clínica.
    //
    // Antes usava o horário da clínica e mandava "estamos fechados". Isso
    // atrapalha o caso real: a clínica atende das 9h às 18h com secretária
    // humana e quer a IARA cobrindo das 18h às 22h. Pelo desenho antigo, ela
    // ficaria muda justamente no horário em que deveria trabalhar — e falaria
    // por cima da secretária no horário em que não deveria.
    const turno = iaraEstaNoTurno(clinica)
    await logPipeline('HOURS_CHECK', `dentro=${turno.dentro} ${turno.motivo}`)

    if (!turno.dentro && !clinica.sempreLigada) {
        // Silêncio, não mensagem de fechado. Fora do turno quem atende é
        // gente: uma resposta automática atropelaria a secretária. A mensagem
        // fica guardada e aparece no CRM para a clínica responder.
        await registrarForaDoTurno(clinica, msg)
        // Exceção: a dona ESCREVEU uma mensagem para esse horário e a clínica
        // também está fechada (não há secretária para atropelar).
        await avisarClinicaFechada(clinica, msg)
        await logPipeline('FORA_DO_TURNO', turno.motivo)
        return
    }

    // ================================================
    // 7-15. PROCESSAR COM IA (try/catch para capturar erros)
    // ================================================
    try {
    await logPipeline('AI_START', `tipoMsg=${msg.tipoMensagem} texto="${(msg.mensagem || '').slice(0,50)}"`);

    // ================================================
    // 7.1 CHECK: responder_texto desligado?
    // ================================================
    if (!funcs.responder_texto && msg.tipoMensagem === 'text') {
        await logPipeline('SKIP', `responder_texto=OFF — ignorando mensagem de texto`)
        // Salva no histórico pra não perder contexto, mas não responde
        await memory.saveToHistory(clinica.id, msg.telefone, 'user', msg.mensagem, msg.pushName)
        return
    }

    let textoMensagem = msg.mensagem
    // entradaFoiAudio: o agrupador já transcreveu os áudios do lote e mandou o
    // texto pronto. A pergunta continua sendo falada, então a resposta sai em
    // voz — só a transcrição aconteceu antes, e não aqui.
    let tipoEntrada: 'text' | 'audio' = (msg.tipoMensagem === 'audio' || msg.entradaFoiAudio) ? 'audio' : 'text'
    let incomingAudioUrl: string | null = msg.audioUrlRecebido || null

    if (msg.tipoMensagem === 'audio') {
        // ================================================
        // 7.2 CHECK: transcrever_audio desligado?
        // ================================================
        if (!funcs.transcrever_audio) {
            await logPipeline('SKIP', `transcrever_audio=OFF — não transcreve áudio`)
            const sendOpts = { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined }
            const idiomaPaciente = await idiomaDaPaciente(clinica.id, msg.telefone, clinica.idioma)
            await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, semOuvirAudio(idiomaPaciente)))
            await memory.saveToHistory(clinica.id, msg.telefone, 'user', '[ÁUDIO - não transcrito]', msg.pushName)
            return
        }

        let audioData = msg.audioBase64

        if (!audioData) {
            console.log(`[Pipeline] 🎤 Sem base64 inline, baixando da Evolution... (instance: ${msg.instancia}, msgId: ${msg.requestId})`)
            audioData = await audio.downloadAudioFromEvolution(
                msg.instancia, msg.requestId, clinica.evolutionApikey || undefined, msg.rawMessage
            ) || undefined

            // Retry após 2s se falhou (a Evolution às vezes demora pra processar o media)
            if (!audioData) {
                console.log(`[Pipeline] 🔄 Retry download áudio em 2s...`)
                await new Promise(r => setTimeout(r, 2000))
                audioData = await audio.downloadAudioFromEvolution(
                    msg.instancia, msg.requestId, clinica.evolutionApikey || undefined, msg.rawMessage
                ) || undefined
            }
        }

        if (audioData) {
            // Salvar o arquivo de áudio recebido fisicamente
            incomingAudioUrl = await audio.saveAudioFile(audioData, 'incoming', clinica.id)
            const transcricao = await audio.transcribeAudio(audioData, 'audio/ogg', 'audio.ogg', clinica.idioma)
            if (transcricao) {
                textoMensagem = `[ÁUDIO RECEBIDO E TRANSCRITO PARA VOCÊ]: ${transcricao}`
                tipoEntrada = 'audio'
                console.log(`[Pipeline] ✅ Áudio transcrito: "${transcricao.slice(0, 60)}..."`)
            } else {
                // Whisper falhou na transcrição — pedir pra repetir de forma natural
                textoMensagem = '[A cliente enviou um áudio mas o sistema não conseguiu baixar o áudio. Peça com carinho para ela enviar a mensagem por texto, dizendo que no momento está com dificuldade em ouvir áudios.]'
                console.error(`[Pipeline] ⚠️ Transcrição do áudio falhou (modelo principal e reserva) — paciente vai ser pedida para escrever`)
            }
        } else {
            // Não conseguiu baixar o áudio de jeito nenhum
            textoMensagem = '[A cliente enviou um áudio mas o sistema não conseguiu baixar o áudio. Peça com carinho para ela enviar a mensagem por texto, dizendo que no momento está com dificuldade em ouvir áudios.]'
            console.log(`[Pipeline] ❌ Não conseguiu baixar áudio da Evolution`)
        }
    }

    // ================================================
    // 8. BUSCAR CONTEXTO (ANTES do cache para fingerprint correto)
    // ================================================
    const [historico, procedimentosRaw, feedbacks, memoriaCliente, profissionaisRaw] = await Promise.all([
        memory.getConversationHistory(clinica.id, msg.telefone),
        buscarProcedimentos(clinica.id),
        memory.getDraFeedbacks(clinica.id),
        memory.getClientMemory(clinica.id, msg.telefone),
        buscarProfissionais(clinica.id),
    ])

    // Buscar cursos (se a clínica vende cursos)
    let cursosAtivos: { nome: string; modalidade: string; valor: number; duracao: string | null; descricao: string | null; link: string | null }[] = []
    try {
        cursosAtivos = await prisma.$queryRawUnsafe<any[]>(`
            SELECT nome, modalidade, valor, duracao, descricao, link
            FROM "Curso"
            WHERE "clinicaId" = $1::text AND ativo = true
            ORDER BY nome ASC
        `, String(clinica.id))
    } catch (e) {
        // Silencioso — cursos são opcionais
    }

    // Buscar combos ativos
    let combosAtivos: { nome: string; descricao: string | null; valorOriginal: number; valorCombo: number; procedimentos: string[] }[] = []
    try {
        const combos = await prisma.combo.findMany({
            where: {
                clinicaId: String(clinica.id),
                ativo: true
            },
            include: {
                procedimentos: true
            }
        })
        const procMap = new Map<string, string>()
        procedimentosRaw.forEach((p: any) => {
            procMap.set(String(p.id), p.nome)
        })
        combosAtivos = combos.map((c: any) => {
            const procsNomes = c.procedimentos
                .map((cp: any) => procMap.get(String(cp.procedimentoId)))
                .filter(Boolean) as string[]
            return {
                nome: c.nome,
                descricao: c.descricao,
                valorOriginal: Number(c.valorOriginal || 0),
                valorCombo: Number(c.valorCombo || 0),
                procedimentos: procsNomes
            }
        })
    } catch (e) {
        // Silencioso — combos são opcionais
    }

    // Buscar promoções ativas
    let promocoesAtivas: { nome: string; descricao: string | null; instrucaoIara: string | null; procedimentos: string[] }[] = []
    try {
        const promos = await prisma.$queryRawUnsafe<any[]>(`
            SELECT p.nome, p.descricao, p.instrucao_iara,
                COALESCE(
                    (SELECT json_agg(proc.nome) FROM procedimentos proc 
                     JOIN promocao_procedimentos pp ON pp.procedimento_id = proc.id::text 
                     WHERE pp.promocao_id = p.id),
                    '[]'::json
                ) as procedimentos_nomes
            FROM promocoes p
            WHERE p.clinica_id = $1::text AND p.ativo = true
            AND p.data_inicio <= CURRENT_DATE AND p.data_fim >= CURRENT_DATE
        `, clinica.id)
        promocoesAtivas = promos.map(p => ({
            nome: p.nome,
            descricao: p.descricao,
            instrucaoIara: p.instrucao_iara,
            procedimentos: p.procedimentos_nomes || [],
        }))
    } catch (e) {
        // Silencioso — promoções são opcionais
    }

    // Fingerprint da clínica — inclui TUDO que pode alterar a resposta da IA para invalidar cache
    const procFingerprint = createHash('md5').update(JSON.stringify(procedimentosRaw)).digest('hex')
    const profFingerprint = createHash('md5').update(JSON.stringify(profissionaisRaw)).digest('hex')
    const cursoFingerprint = createHash('md5').update(JSON.stringify(cursosAtivos)).digest('hex')
    const comboFingerprint = createHash('md5').update(JSON.stringify(combosAtivos)).digest('hex')
    const promoFingerprint = createHash('md5').update(JSON.stringify(promocoesAtivas)).digest('hex')
    const feedbackFingerprint = createHash('md5').update(JSON.stringify(feedbacks) + (clinica.feedbacks || '')).digest('hex')
    const clinicaFingerprint = `${clinica.updatedAt?.getTime() || 0}:${clinica.nomeAssistente || 'iara'}:${profFingerprint}:${procFingerprint}:${cursoFingerprint}:${comboFingerprint}:${promoFingerprint}:${feedbackFingerprint}`

    // ================================================
    // 9. CACHE — Já respondeu isso recentemente?
    // ================================================
    // CACHE DE RESPOSTAS — DESLIGADO em 12/09/2026.
    // A chave era só o texto da mensagem + os dados da clínica: não entrava a
    // conversa, o nome da paciente, a memória dela nem os horários livres.
    // Outra paciente que mandasse o mesmo texto ("pode confirmar sexta às
    // 14h") recebia a resposta de outra conversa, e o [AGENDAR:...] saía cru,
    // sem marcar nada. O cache de prompt da Anthropic (ai-engine) continua e é
    // o que dá a economia de verdade.
    const cacheHit = CACHE_RESPOSTAS_LIGADO
        ? await checkCache(clinica.id, textoMensagem, clinicaFingerprint)
        : null
    if (cacheHit) {
        console.log(`[Pipeline] 💰 Cache hit! Economizando IA.`)
        // Usa resposta cacheada mas ainda envia e salva
        await finalizarResposta(clinica, msg, cacheHit, textoMensagem, tipoEntrada, startTime, true, incomingAudioUrl)
        return
    }

    // Buscar agenda (com profissionais se multi-prof)
    const agendaContext = await calendar.getAgendaContext(clinica.id, clinica, profissionaisRaw.length > 1 ? profissionaisRaw : undefined, msg.telefone)

    // ================================================
    // 10. MONTAR PROMPT + CHAMAR IA
    // ================================================
    
    // Debug: logar tamanho do histórico e dados carregados
    await logPipeline('CONTEXT', `historico=${historico.length} procs=${procedimentosRaw.length} profs=${profissionaisRaw.length} cursos=${cursosAtivos.length} combos=${combosAtivos.length} feedbacks=${feedbacks.length} memoria=${memoriaCliente ? 'sim' : 'nao'} config.diferenciais=${!!(clinica as any).diferenciais}`)

    // Só vale a consulta quando algum procedimento tem anexo.
    const temAnexo = procedimentosRaw.some((p: any) => Array.isArray(p.anexos) && p.anexos.length > 0)
    const anexosJaEnviados = temAnexo && msg.canal === 'whatsapp'
        ? await anexos.anexosJaEnviados(clinica.id, msg.telefone)
        : null

    const systemPrompt = aiEngine.buildSystemPromptPartes({
        clinica,
        canal: msg.canal,
        linguaDaFicha: await linguaDaFicha(clinica.id, msg.telefone),
        anexosJaEnviados,
        mensagem: textoMensagem,
        pushName: msg.pushName,
        tipoEntrada,
        historico,
        procedimentos: procedimentosRaw,
        feedbacks,
        memoria: memoriaCliente,
        agendaContext,
        profissionais: profissionaisRaw.length > 1 ? profissionaisRaw : undefined,
        // Se a CLÍNICA está aberta — separado do turno da IARA. Serve para ela
        // saber o que dizer ("a gente abre amanhã às 9h"), não para decidir se
        // responde. Quem decide isso é o turno dela, checado lá em cima.
        clinicaAbertaAgora: checkBusinessHours(clinica).aberto,
        promocoesAtivas,
        cursosAtivos,
        combosAtivos,
    })

    // Fotos esperando a doutora: a IARA segue atendendo, mas sobre elas só diz
    // que a doutora está analisando. Se a cliente perguntou da foto, a doutora
    // recebe um lembrete extra (no máximo 1 a cada 5 min).
    try {
        const { contatoId, midias: fotosPendentes } = await triagem.midiasPendentesPorTelefone(clinica.id, msg.telefone)
        if (contatoId && fotosPendentes.length > 0) {
            systemPrompt.volatil += triagem.instrucaoFotosPendentes(fotosPendentes.length, triagem.nomeDaDoutora(clinica))
            if (triagem.clienteFalouDaFoto(textoMensagem)) {
                triagem.lembreteExtra(clinica.id, contatoId)
                    .catch(err => console.error('[Pipeline] Erro no lembrete extra de triagem:', err))
            }
        }
    } catch (err) {
        // Sem a instrução a IARA poderia opinar sobre a foto: registra bem alto
        console.error(`[Pipeline] ⚠️ Não consegui checar fotos pendentes de ${msg.telefone} — IARA responde sem a regra das fotos:`, err)
    }

    // ------------------------------------------------
    // TETO DO PLANO — checado aqui, depois do cache.
    // Resposta que veio do cache não custa IA, então não consome cota.
    // ------------------------------------------------
    const cota = await quota.podeResponder(clinica)
    if (!cota.permitido) {
        await logPipeline('COTA_ESTOURADA', `usado=${cota.usado} limite=${cota.limite}`)
        console.warn(`[Pipeline] 🛑 Clínica ${clinica.id} bateu o teto de mensagens (${cota.usado}/${cota.limite})`)
        await quota.tratarEstouro(clinica, msg.telefone)
        return
    }

    await logPipeline('AI_CALL', `chamando IA... modelo=${(clinica.configuracoes as any)?.modelo_sonnet || 'default'} cota=${cota.usado}/${cota.limite}`)
    const resposta = await aiEngine.callAI(
        systemPrompt,
        textoMensagem,
        (clinica.configuracoes as any)?.modelo_sonnet,
        historico,
        tipoEntrada
    )
    
    // ================================================
    // 10.5 PÓS-PROCESSAMENTO — Remover saudação repetida
    // ================================================
    // Se já há histórico, a IA não deveria começar com "Oi [nome]!"
    // mas ela insiste. Solução programática: strip do início.
    if (historico.length > 0) {
        resposta.texto = stripRepeatedGreeting(resposta.texto, msg.pushName)
    }
    
    await logPipeline('AI_OK', `resposta=${resposta.texto.slice(0,80)} modelo=${resposta.modelo}`)

    // Só desconta da cota depois que a IA respondeu de verdade — uma falha
    // de API não pode consumir a mensagem que o cliente pagou.
    await quota.registrarMensagem(clinica)

    // ================================================
    // 11. SALVAR NO CACHE
    // ================================================
    if (CACHE_RESPOSTAS_LIGADO) {
        await saveCache(clinica.id, textoMensagem, resposta.texto, resposta.modelo, clinicaFingerprint)
    }

    // ================================================
    // 11.5 PROCESSAR AGENDAMENTOS (se houver marcadores [AGENDAR:...])
    // ================================================
    const { texto: respostaFinal, criados: marcados } = await calendar.marcarDaResposta(
        clinica.id,
        resposta.texto,
        clinica,
        msg.pushName || 'Cliente',
        msg.telefone
    )

    // ================================================
    // 12-15. FINALIZAR (enviar, salvar, descontar)
    // ================================================
    await finalizarResposta(clinica, msg, respostaFinal, textoMensagem, tipoEntrada, startTime, false, incomingAudioUrl, marcados)
    await logPipeline('SENT', `resposta enviada para ${msg.telefone}`)
    } catch (err: any) {
        await logPipeline('ERROR', `FALHA NO PIPELINE: ${err.message || err}\n${(err.stack || '').slice(0,200)}`)
        console.error('[Pipeline] ❌ Erro no processamento:', err)
    }
}

// ============================================
// HELPERS
// ============================================

/** Finaliza: limpa texto, decide saída, envia, salva, desconta. */
async function finalizarResposta(
    clinica: DadosClinica,
    msg: MensagemRecebida,
    respostaTexto: string,
    textoMensagemOriginal: string,
    tipoEntrada: 'text' | 'audio',
    startTime: number,
    fromCache: boolean,
    incomingAudioUrl?: string | null,
    marcados: Agendamento[] = [],
) {
    // Materiais do procedimento: o marcador [ANEXO:...] sai do texto antes da
    // voz e do envio. Vale também para resposta vinda do cache.
    const marcadoresAnexo = extrairMarcadoresAnexo(respostaTexto)
    respostaTexto = marcadoresAnexo.texto

    // Determinar saída (respeita toggle responder_audio)
    const funcsLocal = parseFuncionalidades(clinica.funcionalidades)
    // A cota da voz realista é consultada antes de escolher o provedor: se
    // acabou, determineOutputType já devolve a Azure em vez da ElevenLabs.
    const cotaRealista = await quota.podeGerarVozRealista(clinica)
    const cotaClonada = await quota.podeGerarVozClonada(clinica)
    let configSaida = audio.determineOutputType(clinica, tipoEntrada === 'audio', funcsLocal.responder_audio, cotaRealista, cotaClonada)

    // TETO DE ÁUDIOS — voz é o item mais caro por mensagem. Estourou o teto,
    // ela continua atendendo, só que por texto. Nada quebra para a paciente.
    if (configSaida.tipoSaida === 'audio') {
        const cotaAudio = await quota.podeGerarAudio(clinica)
        if (!cotaAudio.permitido) {
            console.warn(`[Pipeline] 🔇 Clínica ${clinica.id} bateu o teto de áudios (${cotaAudio.usado}/${cotaAudio.limite}) — respondendo por texto`)
            configSaida = { tipoSaida: 'text', provedorVoz: null, voiceId: null }
        }
    }

    let audioBase64Resposta: string | null = null
    let outgoingAudioUrl: string | null = null
    if (configSaida.tipoSaida === 'audio' && respostaTexto) {
        audioBase64Resposta = await audio.generateTTS(respostaTexto, configSaida)
        if (audioBase64Resposta) {
            await quota.registrarAudio(clinica)
            // A voz realista tem cota própria por ser ~10x mais cara que a Azure.
            if (configSaida.provedorVoz === 'elevenlabs') await quota.registrarVozRealista(clinica)
            if (configSaida.provedorVoz === 'fish') await quota.registrarVozClonada(clinica)
        }
        if (audioBase64Resposta) {
            outgoingAudioUrl = await audio.saveAudioFile(audioBase64Resposta, 'outgoing', clinica.id)
        }
    }

    // Enviar
    const sendOpts = {
        instancia: msg.instancia,
        telefone: jaInternacional(msg.telefone),
        apikey: clinica.evolutionApikey || undefined,
    }

    // Resposta que não saiu (WhatsApp caído, token da Meta revogado, número
    // bloqueado) não pode virar conversa "respondida" nem gastar crédito: a
    // paciente ficou sem resposta. A mensagem dela fica no histórico, a da
    // IARA não, e o erro vai para o log.
    let respostaSaiu = true
    if (audioBase64Resposta) {
        respostaSaiu = await sender.sendAudio(sendOpts, audioBase64Resposta)
    } else if (respostaTexto) {
        respostaSaiu = await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, respostaTexto))
    }
    if (!respostaSaiu) {
        // O horário ficou marcado e ela não sabe: a clínica precisa avisar.
        for (const ag of marcados) await anotar(quemE(ag), ['naoAvisei'])
        console.error(`[Pipeline] ❌ Resposta para ${msg.telefone} (clínica ${clinica.id}, ${msg.instancia}) não foi enviada — sem crédito descontado`)
        await memory.saveToHistory(clinica.id, msg.telefone, 'user', textoMensagemOriginal, msg.pushName, incomingAudioUrl || undefined)
        return
    }

    // Anexos pedidos pela IA, logo depois da mensagem.
    let anexosEnviados: { id: string; descricao: string }[] = []
    if (marcadoresAnexo.ids.length > 0) {
        if (msg.canal === 'whatsapp') {
            anexosEnviados = await anexos.enviarAnexosDaResposta(clinica.id, sendOpts, marcadoresAnexo.ids)
        } else {
            console.warn(`[Pipeline] 📎 Anexo pedido no canal ${msg.canal} — envio de arquivo só existe no WhatsApp`)
        }
    }
    // A linha "📎 Arquivo enviado" no histórico mostra para a clínica o que
    // saiu e impede a IARA de mandar o mesmo arquivo de novo.
    const textoHistorico = anexosEnviados.length
        ? [respostaTexto, ...anexosEnviados.map(linhaHistoricoAnexo)].filter(Boolean).join('\n')
        : respostaTexto

    // Salvar no histórico
    await Promise.all([
        memory.saveToHistory(clinica.id, msg.telefone, 'user', textoMensagemOriginal, msg.pushName, incomingAudioUrl || undefined),
        memory.saveToHistory(clinica.id, msg.telefone, 'assistant', textoHistorico, undefined, outgoingAudioUrl || undefined),
    ])

    // Descontar crédito
    await catraca.descontarCredito(clinica.id)

    // Log
    const elapsed = Date.now() - startTime
    await logger.logEvent(clinica.id, 'mensagem_processada', {
        telefone: msg.telefone,
        canal: msg.canal,
        tipoEntrada,
        tipoSaida: configSaida.tipoSaida,
        fromCache,
        tempoMs: elapsed,
    })

    console.log(`[Pipeline] ✅ ${elapsed}ms (cache: ${fromCache}, saída: ${configSaida.tipoSaida})`)
}

// ============================================
// EMOJI-ONLY DETECTION
// ============================================

function isEmojiOnly(text: string): boolean {
    // Se for apenas números, não é emoji
    if (/^\d+$/.test(text.trim())) return false

    // Remove todos os emojis, variações de skin tone, ZWJ sequences, e espaços
    const semEmoji = text
        .replace(/[\u{1F600}-\u{1F64F}]/gu, '')  // Emoticons
        .replace(/[\u{1F300}-\u{1F5FF}]/gu, '')  // Misc Symbols & Pictographs
        .replace(/[\u{1F680}-\u{1F6FF}]/gu, '')  // Transport & Map
        .replace(/[\u{1F1E0}-\u{1F1FF}]/gu, '')  // Flags
        .replace(/[\u{2600}-\u{26FF}]/gu, '')    // Misc Symbols
        .replace(/[\u{2700}-\u{27BF}]/gu, '')    // Dingbats
        .replace(/[\u{FE00}-\u{FE0F}]/gu, '')    // Variation Selectors
        .replace(/[\u{1F900}-\u{1F9FF}]/gu, '')  // Supplemental Symbols
        .replace(/[\u{1FA00}-\u{1FA6F}]/gu, '')  // Chess Symbols
        .replace(/[\u{1FA70}-\u{1FAFF}]/gu, '')  // Symbols Extended-A
        .replace(/[\u{200D}]/gu, '')              // Zero Width Joiner
        .replace(/[\u{20E3}]/gu, '')              // Combining Enclosing Keycap
        .replace(/[\u{E0020}-\u{E007F}]/gu, '')  // Tags
        .replace(/[\u{FE0F}]/gu, '')              // Variation Selector-16
        .replace(/[0-9#*]/g, '')                  // Keycap base chars
        .trim()

    return semEmoji.length === 0 && text.trim().length > 0
}

// ============================================
// PAUSA (dona tá falando / mídia)
// ============================================

/**
 * Pausa a IARA para uma paciente.
 *
 * Nunca encurta uma pausa maior que já esteja valendo (ex.: os 10 min de
 * intervenção não podem cortar as 3 h de "Dra assumiu"). O motivo só muda
 * quando a pausa nova é a que vale mais. Mensagem nova da doutora conta as
 * 3 h de novo a partir de agora, porque o fim novo é mais tarde.
 */
async function pausarConversa(userId: number, telefone: string, minutos: number, motivo: string): Promise<void> {
    try {
        await prisma.$executeRaw`
            INSERT INTO status_conversa (telefone_cliente, user_id, pausa_ate, motivo, updated_at)
            VALUES (${telefone}, ${userId}, NOW() + ${minutos + ' minutes'}::INTERVAL, ${motivo}, NOW())
            ON CONFLICT (telefone_cliente, user_id)
            DO UPDATE SET
                pausa_ate = GREATEST(COALESCE(status_conversa.pausa_ate, NOW()), EXCLUDED.pausa_ate),
                motivo = CASE WHEN EXCLUDED.pausa_ate >= COALESCE(status_conversa.pausa_ate, NOW())
                              THEN EXCLUDED.motivo ELSE status_conversa.motivo END,
                updated_at = NOW()
        `
    } catch (e) {
        console.error('[Pipeline] Erro ao pausar conversa:', e)
    }
}

/**
 * A doutora assumiu a conversa: pausa 3 h e diz se é a PRIMEIRA mensagem
 * dela nesta conversa (para o aviso sair uma vez só).
 *
 * Sem ler-e-depois-gravar: balões seguidos da doutora chegam juntos, e todos
 * leriam "ainda não assumida" e mandariam o aviso repetido. Aqui quem decide
 * é o próprio banco — só um comando consegue criar a linha ou trocar o motivo
 * para dra_assumiu; os outros só esticam as 3 h. Nunca encurta pausa maior.
 */
async function assumirConversa(userId: number, telefone: string): Promise<'primeira' | 'renovada' | 'erro'> {
    try {
        const criada = await prisma.$queryRaw<{ ok: number }[]>`
            INSERT INTO status_conversa (telefone_cliente, user_id, pausa_ate, motivo, updated_at)
            VALUES (${telefone}, ${userId}, NOW() + INTERVAL '180 minutes', 'dra_assumiu', NOW())
            ON CONFLICT (telefone_cliente, user_id) DO NOTHING
            RETURNING 1 AS ok
        `
        if (criada.length > 0) return 'primeira'

        const trocada = await prisma.$queryRaw<{ ok: number }[]>`
            UPDATE status_conversa SET
                pausa_ate = GREATEST(COALESCE(pausa_ate, NOW()), NOW() + INTERVAL '180 minutes'),
                motivo = 'dra_assumiu', updated_at = NOW()
            WHERE telefone_cliente = ${telefone} AND user_id = ${userId}
              AND NOT (motivo = 'dra_assumiu' AND pausa_ate > NOW())
            RETURNING 1 AS ok
        `
        if (trocada.length > 0) return 'primeira'

        const esticada = await prisma.$executeRaw`
            UPDATE status_conversa SET
                pausa_ate = GREATEST(COALESCE(pausa_ate, NOW()), NOW() + INTERVAL '180 minutes'),
                updated_at = NOW()
            WHERE telefone_cliente = ${telefone} AND user_id = ${userId}
        `
        return esticada > 0 ? 'renovada' : 'erro'
    } catch (e) {
        console.error('[Pipeline] Erro ao pausar conversa assumida pela Dra:', e)
        return 'erro'
    }
}

/**
 * A clínica pausou a IARA para esta paciente? Na dúvida (banco falhou), SIM: falar por
 * cima da profissional é pior do que calar, e o erro fica no log.
 */
export async function checkPausa(userId: number, telefone: string): Promise<boolean> {
    try {
        // 1. Verificar se a clínica pausou individualmente este contato no CRM
        const contato = await prisma.contato.findFirst({
            where: { clinicaId: userId, telefone },
            select: { iaPausada: true },
        })
        if (contato?.iaPausada) {
            console.log(`[Pipeline] 👩‍⚕️ IA pausada individualmente no CRM para o paciente ${telefone}`)
            return true
        }

        // 2. Verificar pausas temporárias de status_conversa
        const result = await prisma.$queryRaw<{ pausa_ate: Date }[]>`
            SELECT pausa_ate FROM status_conversa
            WHERE telefone_cliente = ${telefone} AND user_id = ${userId}
            LIMIT 1
        `
        if (result.length > 0 && result[0].pausa_ate) {
            return new Date() < new Date(result[0].pausa_ate)
        }
    } catch (err) {
        console.error(`[Pipeline] ❌ não consegui ler a pausa de ${telefone} (clínica ${userId}) — a IARA NÃO vai responder esta mensagem:`, err)
        return true
    }
    return false
}

// ============================================
// TRIAGEM DE MÍDIA (foto/vídeo)
// ============================================
// SEM pausa automática! A Dra decide o que fazer.
// Opções: mandar resposta pra IARA, assumir, ou pedir lembrete.

async function handleMediaTriage(clinica: DadosClinica, msg: MensagemRecebida): Promise<void> {
    const nomeCliente = msg.pushName || 'Cliente'
    const sendOpts = { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined }

    // Label amigável por tipo
    const tipoLabel = msg.tipoMensagem === 'image' ? 'foto'
        : msg.tipoMensagem === 'video' ? 'vídeo'
        : 'documento'

    const tipoEmoji = msg.tipoMensagem === 'document' ? '📄' : '📸'

    // 1. Encontrar ou criar o contato no banco de dados para obter seu ID
    let contato = await prisma.contato.findFirst({
        where: { clinicaId: clinica.id, telefone: msg.telefone },
        select: { id: true },
    })
    if (!contato) {
        contato = await prisma.contato.create({
            data: {
                clinicaId: clinica.id,
                telefone: msg.telefone,
                nome: msg.pushName || 'Paciente Novo'
            },
            select: { id: true },
        })
    }

    // 2. Baixar e salvar o arquivo de mídia localmente no public/uploads/media
    let mediaUrl: string | null = null
    try {
        console.log(`[Pipeline] 📥 Baixando mídia do tipo ${msg.tipoMensagem}...`)
        const base64 = await audio.downloadAudioFromEvolution(
            msg.instancia, msg.requestId, clinica.evolutionApikey || undefined, msg.rawMessage
        )
        if (base64) {
            const ext = msg.tipoMensagem === 'image' ? 'jpg' : msg.tipoMensagem === 'video' ? 'mp4' : 'pdf'
            const filename = `media_${msg.requestId || Date.now()}.${ext}`
            // Grava no volume persistente (mesmo lugar do upload pelo painel).
            // public/ vive na imagem do contêiner e é descartado a cada deploy —
            // salvar ali fazia a foto da paciente sumir na próxima publicação.
            const uploadsRoot = process.env.UPLOADS_DIR || '/app/uploads'
            const uploadDir = path.join(uploadsRoot, String(clinica.id), 'media')
            if (!fs.existsSync(uploadDir)) {
                fs.mkdirSync(uploadDir, { recursive: true })
            }
            fs.writeFileSync(path.join(uploadDir, filename), Buffer.from(base64, 'base64'))
            mediaUrl = `/api/uploads/${clinica.id}/media/${filename}`
            console.log(`[Pipeline] ✅ Mídia salva localmente: ${mediaUrl}`)
        }
    } catch (err) {
        console.error('[Pipeline] Erro ao baixar/salvar mídia da Evolution:', err)
    }

    // 3. Registrar a mídia na tabela MidiaContato
    let midiaGravada = false
    if (mediaUrl) {
        try {
            await prisma.midiaContato.create({
                data: {
                    contatoId: contato.id,
                    clinicaId: clinica.id,
                    tipo: msg.tipoMensagem === 'image' ? 'imagem' : 'documento',
                    url: mediaUrl,
                    titulo: msg.tipoMensagem === 'image' ? 'Foto enviada pela cliente' : 'Documento enviado pela cliente',
                    anotacoes: ANOTACAO_RECEBIDO_WHATSAPP
                }
            })
            midiaGravada = true
            console.log(`[Pipeline] ✅ Mídia gravada no prontuário do contato ID ${contato.id}`)
        } catch (err) {
            console.error('[Pipeline] Erro ao gravar MidiaContato no banco:', err)
        }
    }

    // 4. Desde 05/10 a IARA NÃO pausa por foto: continua atendendo e, sobre a
    // foto, só diz que a doutora está analisando (instrução no prompt, passo 10).
    // Aviso único: só a primeira foto da leva avisa a cliente e a doutora; as
    // seguintes entram na mesma pendência e nos lembretes de 15 min (lib/triagem).
    let primeiraDaLeva = true
    let avisarCliente = true
    if (midiaGravada) {
        try {
            const r = await triagem.registrarFotoRecebida(clinica.id, contato.id)
            primeiraDaLeva = r.primeiraDaLeva
            avisarCliente = r.avisarCliente
        } catch (err) {
            // Sem pendência não há lembrete: avisa como antes, para a foto não passar batido
            console.error('[Pipeline] Erro ao registrar a foto na triagem — avisando a doutora agora:', err)
        }
    } else {
        // Sem o arquivo não há lista nem lembrete nem a regra "não opinar sobre a
        // foto" — volta ao comportamento antigo: IARA calada 2 h com esta cliente
        console.error(`[Pipeline] ⚠️ Mídia de ${msg.telefone} não foi salva — sem lembretes; IARA pausada 2 h por segurança`)
        await pausarConversa(clinica.id, msg.telefone, 120, 'triagem_pendente')
    }

    if (!primeiraDaLeva) {
        // Foto de outra rodada (a anterior ainda sem parecer): a cliente ouve
        // "recebi" de novo; a doutora fica com os lembretes de 15 min
        if (avisarCliente) {
            const idiomaPaciente = await idiomaDaPaciente(clinica.id, msg.telefone, clinica.idioma)
            await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, midiaParaTriagem(idiomaPaciente, msg.tipoMensagem, true)))
        }
        await memory.saveToHistory(clinica.id, msg.telefone, 'user', `[${msg.tipoMensagem.toUpperCase()} ENVIADO]`, msg.pushName)
        console.log(`[Pipeline] ${tipoEmoji} Mais uma ${tipoLabel} de ${nomeCliente} na mesma leva — sem novo alerta (lembrete a cada 15 min)${avisarCliente ? '; cliente avisada' : ''}`)
        return
    }

    // 5. Avisa a cliente que recebeu
    const idiomaPaciente = await idiomaDaPaciente(clinica.id, msg.telefone, clinica.idioma)
    await sender.sendText(sendOpts, stripEmojisIfNeeded(clinica, midiaParaTriagem(idiomaPaciente, msg.tipoMensagem, false)))

    // 6. Alerta a Dra e profissionais no WhatsApp com o link direto de triagem
    const panelUrl = process.env.NEXTAUTH_URL || 'https://app.iara.click'
    const linkTriage = `${panelUrl}/clientes?contatoId=${contato.id}&triage=true`
    // Clínica que cobra sinal recebe comprovante por foto, e a diferença
    // entre "foto da pele" e "comprovante de PIX" muda a urgência: do outro
    // lado tem alguém com o horário reservado esperando confirmação.
    let dicaComprovante = ''
    try {
        const cobraSinal = await prisma.$queryRaw<{ n: number }[]>`
            SELECT COUNT(*)::int AS n FROM procedimentos
            WHERE user_id = ${clinica.id} AND ativo = true AND exige_sinal = true
        `
        if ((cobraSinal?.[0]?.n ?? 0) > 0 && msg.tipoMensagem === 'image') {
            dicaComprovante = `\n\n💰 Pode ser o comprovante do sinal. Se for, confirme o horário dela.`
        }
    } catch { /* coluna ainda não criada neste banco — segue sem a dica */ }

    const alertaMensagem = `${tipoEmoji} *${nomeCliente}* mandou ${msg.tipoMensagem === 'document' ? 'um documento' : (msg.tipoMensagem === 'image' ? 'uma foto' : 'um vídeo')}${msg.tipoMensagem === 'document' && msg.mensagem ? ' (' + msg.mensagem + ')' : ''}\n📱 ${msg.telefone}${dicaComprovante}\n\nDra, clique no link abaixo para analisar a foto, ouvir os últimos áudios e responder à cliente:\n🔗 ${linkTriage}`

    // Profissionais com WhatsApp, senão a dona (mesmo destino dos lembretes)
    const alertadas = await triagem.mandarParaDoutora(clinica, alertaMensagem, msg.instancia)
    if (alertadas === 0) {
        // Só a primeira foto da leva alerta: se este falhou, sobra o lembrete de 15 min
        console.error(`[Pipeline] ⚠️ Alerta da foto de ${msg.telefone} NÃO chegou em ninguém — a doutora só vai saber pelo lembrete`)
    }

    // 7. Salvar no histórico
    await memory.saveToHistory(clinica.id, msg.telefone, 'user', `[${msg.tipoMensagem.toUpperCase()} ENVIADO]`, msg.pushName)

    // 8. Log
    await logger.logEvent(clinica.id, 'midia_recebida', {
        telefone: msg.telefone,
        tipo: msg.tipoMensagem,
        pushName: msg.pushName,
    })

    console.log(`[Pipeline] ${tipoEmoji} Mídia (${tipoLabel}) de ${nomeCliente} → Profissionais alertados; IARA segue atendendo`)
}

// ============================================
// HORÁRIO DE EXPEDIENTE
// ============================================

interface HorarioCheck {
    aberto: boolean
    msgFechado: string
    debugInfo: string
}

const DIAS_DA_SEMANA: Record<string, string[]> = {
    pt: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
    es: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'],
    en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
}

/**
 * Quando a clínica abre de novo. `agora` já vem na hora local da clínica.
 * Hoje ou amanhã: "08:00". Depois disso leva o dia: "08:00 de segunda".
 */
export function proximaAbertura(clinica: DadosClinica, agora: Date): { texto: string; horas: number } {
    const horaAtual = agora.getHours() + agora.getMinutes() / 60
    const semana = clinica.horarioSemana || '08:00 às 18:00'
    for (let d = 0; d <= 7; d++) {
        const dia = (agora.getDay() + d) % 7
        if (dia === 0 && !clinica.atendeDomingo) continue
        if (dia === 6 && !clinica.atendeSabado) continue
        const { inicio, fim } = parseHorario((dia === 0 && clinica.horarioDomingo) || (dia === 6 && clinica.horarioSabado) || semana)
        if (fim <= inicio || (d === 0 && inicio <= horaAtual)) continue
        const hora = `${String(Math.floor(inicio)).padStart(2, '0')}:${String(Math.round((inicio % 1) * 60)).padStart(2, '0')}`
        const horas = d * 24 + inicio - horaAtual
        if (d <= 1) return { texto: hora, horas }
        const idioma = normalizarIdioma(clinica.idioma)
        if (idioma === 'en-US') return { texto: `${hora} on ${DIAS_DA_SEMANA.en[dia]}`, horas }
        if (idioma === 'es') return { texto: `${hora} del ${DIAS_DA_SEMANA.es[dia]}`, horas }
        return { texto: `${hora} de ${DIAS_DA_SEMANA.pt[dia]}`, horas }
    }
    const { inicio } = parseHorario(semana)
    return { texto: `${String(Math.floor(inicio)).padStart(2, '0')}:${String(Math.round((inicio % 1) * 60)).padStart(2, '0')}`, horas: 0 }
}

export function checkBusinessHours(clinica: DadosClinica): HorarioCheck {
    const tz = clinica.timezone || 'America/Sao_Paulo'
    const agora = new Date(new Date().toLocaleString("en-US", { timeZone: tz }))
    const horaAtual = agora.getHours() + (agora.getMinutes() / 60)
    const diaSemana = agora.getDay() // 0=Dom, 6=Sab

    // Determinar horário de hoje
    let horarioTexto = clinica.horarioSemana || '08:00 às 18:00'

    if (diaSemana === 0) { // Domingo
        if (!clinica.atendeDomingo) {
            return {
                aberto: false,
                msgFechado: buildMsgFechado(clinica, proximaAbertura(clinica, agora).texto),
                debugInfo: `Dom ${horaAtual.toFixed(1)} - não atende dom`
            }
        }
        horarioTexto = clinica.horarioDomingo || horarioTexto
    } else if (diaSemana === 6) { // Sábado
        if (!clinica.atendeSabado) {
            return {
                aberto: false,
                msgFechado: buildMsgFechado(clinica, proximaAbertura(clinica, agora).texto),
                debugInfo: `Sab ${horaAtual.toFixed(1)} - não atende sab`
            }
        }
        horarioTexto = clinica.horarioSabado || horarioTexto
    }

    // Parse "08:00 às 18:00"
    const { inicio, fim } = parseHorario(horarioTexto)

    if (horaAtual < inicio || horaAtual >= fim) {
        return {
            aberto: false,
            msgFechado: buildMsgFechado(clinica, proximaAbertura(clinica, agora).texto),
            debugInfo: `${horaAtual.toFixed(1)} fora de ${inicio}-${fim}`
        }
    }

    return { aberto: true, msgFechado: '', debugInfo: `${horaAtual.toFixed(1)} dentro de ${inicio}-${fim}` }
}

function buildMsgFechado(clinica: DadosClinica, voltaQuando: string): string {
    // Se a clínica tem mensagem personalizada de fora do horário, usar ela
    if (clinica.mensagemForaHorario) {
        // Substituir placeholders comuns
        let msg = clinica.mensagemForaHorario
        msg = msg.replace(/\{hora\}/gi, voltaQuando)
        msg = msg.replace(/\{horario\}/gi, voltaQuando)
        msg = msg.replace(/\{clinica\}/gi, clinica.nomeClinica || 'a clínica')
        return stripEmojisIfNeeded(clinica, msg)
    }

    const nomeClinica = clinica.nomeClinica || 'o studio'
    const idioma = normalizarIdioma(clinica.idioma)

    if (idioma === 'en-US') {
        return stripEmojisIfNeeded(clinica, `Hey! 😊 We're currently closed. We'll be back at ${voltaQuando}. Leave your message and we'll reach out as soon as we open! ✨`)
    }
    if (idioma === 'es') {
        return stripEmojisIfNeeded(clinica, `¡Hola! 😊 En este momento estamos cerrados. Volvemos a las ${voltaQuando}. ¡Deja tu mensaje y te contactamos apenas abramos! ✨`)
    }

    return stripEmojisIfNeeded(clinica, `Oi, tudo bem? 😊\n\nEssa é uma resposta automática. No momento ${nomeClinica} está fechado, mas voltamos às *${voltaQuando}*.\n\nAssim que voltarmos, já chamamos você por aqui. É só aguardar! ✨`)
}

/**
 * Fora do turno da IARA: registra e não responde.
 *
 * Substitui o antigo handleForaDoHorario, que mandava "estamos fechados". A
 * paciente não recebe nada — parece alguém que ainda não viu a mensagem —
 * mas a clínica encontra o contato no CRM e na fila de recontato.
 */
async function registrarForaDoTurno(clinica: DadosClinica, msg: MensagemRecebida): Promise<void> {
    try {
        await prisma.$executeRaw`
            INSERT INTO fila_recontato (telefone, instancia, nome_cliente, user_id)
            VALUES (${msg.telefone}, ${msg.instancia}, ${msg.pushName || 'Cliente'}, ${clinica.id})
        `
    } catch { /* fila é conveniência; não pode derrubar o registro da mensagem */ }

    await memory.saveToHistory(clinica.id, msg.telefone, 'user', msg.mensagem, msg.pushName)
}

/** Pelo menos isto entre dois avisos; se a clínica demora mais para abrir, vale até a abertura. */
const HORAS_ENTRE_AVISOS_DE_FECHADO = 12
/** Quem escreve durante as férias recebe o aviso uma vez a cada 30 dias. */
const HORAS_ENTRE_AVISOS_DE_FERIAS = 30 * 24

/** A língua da mensagem que ela acabou de mandar; sem pista nela, a da ficha ou a da conversa. */
async function idiomaDeQuemEscreveu(clinica: DadosClinica, msg: MensagemRecebida) {
    return detectarLingua(msg.mensagem) ? idiomaDaMensagem(clinica.idioma, msg.mensagem) : idiomaDaPaciente(clinica.id, msg.telefone, clinica.idioma)
}

async function avisarClinicaFechada(clinica: DadosClinica, msg: MensagemRecebida): Promise<void> {
    if (!clinica.mensagemForaHorario?.trim()) return
    if (checkBusinessHours(clinica).aberto) return
    const idioma = await idiomaDeQuemEscreveu(clinica, msg)
    const expediente = checkBusinessHours({ ...clinica, idioma, mensagemForaHorario: naLingua(clinica, idioma, 'clinica', 'mensagemForaHorario', clinica.mensagemForaHorario) })
    const agora = new Date(new Date().toLocaleString('en-US', { timeZone: clinica.timezone || 'America/Sao_Paulo' }))
    // Fim de semana inteiro fechado é um aviso só, não um por dia.
    const horas = Math.max(HORAS_ENTRE_AVISOS_DE_FECHADO, Math.ceil(proximaAbertura(clinica, agora).horas))

    await avisarUmaVez({
        clinicaId: clinica.id, telefone: msg.telefone, nome: msg.pushName,
        tipo: 'aviso_fechado', texto: expediente.msgFechado, horas,
        enviar: () => sender.sendText(
            { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined },
            expediente.msgFechado,
        ),
    })
}

/** Guarda o que a paciente escreveu (a clínica lê na volta) e avisa das férias. */
async function responderDeFerias(clinica: DadosClinica, msg: MensagemRecebida): Promise<void> {
    // Foto, vídeo ou áudio sem legenda chega com texto vazio.
    await registrarForaDoTurno(clinica, msg.mensagem?.trim() ? msg : { ...msg, mensagem: `[${msg.tipoMensagem.toUpperCase()} ENVIADO]` })
    // Alguém da clínica está falando com ela: o aviso automático atropelaria.
    if (await checkPausa(clinica.id, msg.telefone)) return
    const escrita = (clinica.configuracoes as Record<string, unknown> | null)?.mensagemFerias
    if (typeof escrita !== 'string' || !escrita.trim()) {
        console.warn(`[Pipeline] 🏖️ clínica ${clinica.id} de férias SEM mensagem escrita — ${msg.telefone} ficou sem resposta`)
        return
    }
    const texto = stripEmojisIfNeeded(clinica, escrita.trim())

    await avisarUmaVez({
        clinicaId: clinica.id, telefone: msg.telefone, nome: msg.pushName,
        tipo: 'aviso_ferias', texto, horas: HORAS_ENTRE_AVISOS_DE_FERIAS,
        enviar: () => sender.sendText(
            { instancia: msg.instancia, telefone: jaInternacional(msg.telefone), apikey: clinica.evolutionApikey || undefined },
            texto,
        ),
    })
}

// ============================================
// CACHE DE IA (economiza $$$)
// ============================================

function hashMensagem(msg: string, clinicaFingerprint?: string): string {
    // Normaliza: lowercase, sem espaços extras, sem emojis
    const normalizada = msg.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[^\w\s]/g, '')
    // Inclui fingerprint da clínica pra invalidar cache quando nome/config mudar
    const base = clinicaFingerprint ? `${clinicaFingerprint}:${normalizada}` : normalizada
    return createHash('sha256').update(base).digest('hex').substring(0, 16)
}

async function checkCache(userId: number, mensagem: string, fingerprint?: string): Promise<string | null> {
    const hash = hashMensagem(mensagem, fingerprint)

    try {
        const result = await prisma.$queryRaw<{ resposta: string }[]>`
            SELECT resposta FROM cache_respostas
            WHERE user_id = ${userId}
              AND hash_mensagem = ${hash}
              AND expires_at > NOW()
            LIMIT 1
        `

        if (result.length > 0) {
            // Incrementa hit count
            await prisma.$executeRaw`
                UPDATE cache_respostas SET hits = hits + 1
                WHERE user_id = ${userId} AND hash_mensagem = ${hash}
            `
            return result[0].resposta
        }
    } catch { }

    return null
}

async function saveCache(userId: number, mensagem: string, resposta: string, modelo: string, fingerprint?: string): Promise<void> {
    const hash = hashMensagem(mensagem, fingerprint)

    // Não cachear mensagens muito curtas (oi, ola, etc) — contexto varia muito
    if (mensagem.length < 15) return

    try {
        await prisma.$executeRaw`
            INSERT INTO cache_respostas (user_id, hash_mensagem, resposta, modelo, expires_at)
            VALUES (${userId}, ${hash}, ${resposta}, ${modelo}, NOW() + INTERVAL '6 hours')
            ON CONFLICT (user_id, hash_mensagem)
            DO UPDATE SET resposta = ${resposta}, modelo = ${modelo}, expires_at = NOW() + INTERVAL '6 hours'
        `
    } catch { }
}

// ============================================
// PROCEDIMENTOS (helper)
// ============================================

async function buscarProcedimentos(clinicaId: number) {
    try {
        const result = await prisma.$queryRaw<{
            id: string
            nome: string
            valor: number
            desconto: number
            parcelas: string | null
            duracao: string | null
            descricao: string | null
            profissional_id: string | null
            valor_min: number | null
            valor_max: number | null
            pos_procedimento: string | null
            exige_sinal: boolean | null
            valor_sinal: number | null
        }[]>`
      SELECT id, nome, COALESCE(preco_normal, 0) as valor, COALESCE(preco_minimo, 0) as desconto, 
             parcelamento_padrao as parcelas, duracao_minutos as duracao, descricao, profissional_id,
             valor_min, valor_max, pos_procedimento, exige_sinal, valor_sinal
      FROM procedimentos
      WHERE user_id = ${clinicaId}
        AND ativo = true
      ORDER BY nome ASC
    `
        // Anexos numa consulta à parte: se a coluna ainda não existir (boot que
        // não conseguiu criá-la), a IARA continua com o catálogo, só sem anexos.
        const anexosPorId = new Map<string, unknown>()
        try {
            const linhas = await prisma.$queryRaw<{ id: number; anexos: unknown }[]>`
              SELECT id, anexos FROM procedimentos
              WHERE user_id = ${clinicaId} AND ativo = true
                AND anexos IS NOT NULL AND anexos <> '[]'::jsonb
            `
            for (const l of linhas) anexosPorId.set(String(l.id), l.anexos)
        } catch (err) {
            console.error('[Pipeline] ⚠️ Não consegui ler os anexos dos procedimentos:', err)
        }

        return (result || []).map(r => ({
            ...r,
            anexos: anexosPorId.get(String(r.id)) || [],
            profissionalId: r.profissional_id || null,
            valorMin: r.valor_min ? Number(r.valor_min) : null,
            valorMax: r.valor_max ? Number(r.valor_max) : null,
            exigeSinal: !!r.exige_sinal,
            valorSinal: r.valor_sinal ? Number(r.valor_sinal) : null,
        }))
    } catch (err) {
        console.error('[Pipeline] ❌ Erro ao buscar procedimentos:', err)
        return []
    }
}

/** Busca profissionais ativos da clínica com procedimentos */
async function buscarProfissionais(clinicaId: number): Promise<ProfissionalAtivo[]> {
    try {
        const profs = await prisma.$queryRaw<any[]>`
          SELECT id, nome, bio, especialidade, whatsapp, is_dono as "isDono",
                 horario_semana as "horarioSemana", horario_sabado as "horarioSabado", 
                 atende_sabado as "atendeSabado",
                 horario_domingo as "horarioDomingo", atende_domingo as "atendeDomingo", 
                 intervalo_atendimento as "intervaloAtendimento",
                 ausencias,
                 google_calendar_token as "googleCalendarToken", 
                 google_calendar_refresh_token as "googleCalendarRefreshToken",
                 google_calendar_id as "googleCalendarId", 
                 google_token_expires as "googleTokenExpires"
          FROM profissionais
          WHERE clinica_id = ${clinicaId}
            AND ativo = true
          ORDER BY ordem ASC
        `

        if (!profs || profs.length === 0) return []

        // Buscar procedimentos de cada profissional
        for (const prof of profs) {
            const procs = await prisma.$queryRaw<any[]>`
              SELECT id, nome, COALESCE(preco_normal, 0) as valor, 
                     COALESCE(preco_minimo, 0) as desconto, 
                     parcelamento_padrao as parcelas, duracao_minutos as duracao, descricao,
                     valor_min, valor_max
              FROM procedimentos
              WHERE profissional_id = ${prof.id}
                AND user_id = ${clinicaId}
                AND ativo = true
              ORDER BY nome ASC
            `
            prof.procedimentos = (procs || []).map((p: any) => ({
                ...p,
                valor: Number(p.valor),
                desconto: Number(p.desconto),
                valorMin: p.valor_min != null ? Number(p.valor_min) : null,
                valorMax: p.valor_max != null ? Number(p.valor_max) : null,
            }))
            prof.ausencias = prof.ausencias || []
        }

        return profs as ProfissionalAtivo[]
    } catch (err) {
        console.error('[Pipeline] Erro ao buscar profissionais:', err)
        return []
    }
}

// ============================================
// STRIP GREETING (pós-processamento)
// ============================================
// Remove saudações repetitivas do início da resposta da IA
// quando já há histórico de conversa. Solução programática
// porque a IA teima em cumprimentar toda hora.

function stripRepeatedGreeting(texto: string, pushName?: string): string {
    const nome = pushName || ''
    const nomeEscaped = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    
    // Padrões que a IA repete: "Oi Rafael!", "Olá Rafael!", "Oi Rafael,", "Oi!", etc.
    // Captura "Oi/Olá [nome]! \n" ou "Oi/Olá [nome], \n" ou "Oi! \n"
    const patterns = [
        // "Oi Rafael!\n\n" ou "Oi Rafael!\n"
        new RegExp(`^\\s*(Oi|Olá|Oii|Oiii|Hey|Eii)\\s+${nomeEscaped}\\s*[!,.]?\\s*\\n+`, 'i'),
        // "Oi!\n\n"
        new RegExp(`^\\s*(Oi|Olá|Oii|Oiii|Hey|Eii)\\s*[!,.]?\\s*\\n+`, 'i'),
        // "Oi Rafael! \n" (com espaço)
        new RegExp(`^\\s*(Oi|Olá|Oii|Oiii|Hey|Eii)\\s+${nomeEscaped}\\s*[!,.]?\\s+`, 'i'),
    ]
    
    let resultado = texto
    for (const pattern of patterns) {
        resultado = resultado.replace(pattern, '')
    }
    
    // Se ficou vazio (improvável), devolve original
    if (!resultado.trim()) return texto
    
    // Capitalizar a primeira letra do resultado
    resultado = resultado.charAt(0).toUpperCase() + resultado.slice(1)
    
    return resultado
}

