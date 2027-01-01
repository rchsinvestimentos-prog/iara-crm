// ============================================
// COTA — Teto de uso por plano
// ============================================
// O custo da IARA sobe com o uso, a mensalidade não. Sem teto, uma
// clínica movimentada consome sozinha a margem de várias outras.
// Aqui ficam as duas travas: mensagens de IA e áudios gerados.
//
// Os limites por nível estão em lib/feature-limits.ts.

import { checkFeature, incrementFeature, getLimite } from '@/lib/feature-limits'
import { juntarConfiguracoes } from '@/lib/juntar-configuracoes'
import { sendText } from './sender'
import type { DadosClinica } from './types'

/** Percentual a partir do qual a dona recebe o primeiro aviso. */
const AVISO_EM = 0.8

/**
 * Modo da cota.
 *
 * 'aviso'    — conta e avisa, mas NUNCA corta. É o padrão.
 * 'bloqueio' — corta ao bater o teto.
 *
 * Começa em 'aviso' de propósito. Os tetos em feature-limits.ts saíram de
 * estimativa de uso, não de medição — e já existem clínicas pagando. Cortar
 * uma clínica no meio do mês por causa de um número que eu chutei é pior do
 * que pagar alguns reais a mais de IA.
 *
 * Depois de um mês contando, os registros [AI] 💾 dizem o uso real de cada
 * clínica. Aí os tetos viram números medidos e isto passa para 'bloqueio'
 * pela variável de ambiente COTA_MODO, sem precisar de deploy.
 */
const MODO: 'aviso' | 'bloqueio' =
    process.env.COTA_MODO === 'bloqueio' ? 'bloqueio' : 'aviso'

type Resultado = {
    permitido: boolean
    usado: number
    limite: number
    restante: number
}

/**
 * A clínica ainda pode gastar uma mensagem de IA neste mês?
 *
 * Só consulta — quem gasta é registrarMensagem(), chamada depois que a
 * resposta deu certo. Assim uma falha de API não consome a cota do cliente.
 */
export async function podeResponder(clinica: DadosClinica): Promise<Resultado> {
    const r = await checkFeature(clinica.id, clinica.nivel || 1, 'mensagensIA')
    if (MODO === 'aviso' && !r.permitido) {
        console.warn(`[Quota] ⚠️ Clínica ${clinica.id} passou do teto de mensagens (${r.usado}/${r.limite}) — seguindo assim mesmo, modo aviso`)
        return { permitido: true, usado: r.usado, limite: r.limite, restante: 0 }
    }
    return { permitido: r.permitido, usado: r.usado, limite: r.limite, restante: r.restante }
}

/** A clínica ainda pode gerar um áudio neste mês? */
export async function podeGerarAudio(clinica: DadosClinica): Promise<Resultado> {
    const r = await checkFeature(clinica.id, clinica.nivel || 1, 'audiosIA')
    if (MODO === 'aviso' && !r.permitido) {
        console.warn(`[Quota] ⚠️ Clínica ${clinica.id} passou do teto de áudios (${r.usado}/${r.limite}) — seguindo assim mesmo, modo aviso`)
        return { permitido: true, usado: r.usado, limite: r.limite, restante: 0 }
    }
    return { permitido: r.permitido, usado: r.usado, limite: r.limite, restante: r.restante }
}

/**
 * Registra uma mensagem consumida e avisa a dona quando ela cruza 80%.
 * O aviso sai uma vez só por mês — a marca fica em configuracoes.
 */
export async function registrarMensagem(clinica: DadosClinica): Promise<void> {
    const limite = getLimite(clinica.nivel || 1, 'mensagensIA')
    const usado = await incrementFeature(clinica.id, 'mensagensIA', 1)
    if (limite === -1) return

    if (usado === Math.floor(limite * AVISO_EM)) {
        await avisarDona(
            clinica,
            `⚠️ Sua IARA já usou ${Math.round(AVISO_EM * 100)}% das mensagens do plano este mês.\n\n` +
            `Ela continua atendendo normalmente. Se chegar no limite, eu te aviso de novo e passo os atendimentos pra você.`,
            'aviso80'
        )
    }
}

/**
 * Ainda há cota do pacote de voz realista (ElevenLabs) neste mês?
 *
 * Ao contrário das outras, esta cota NUNCA bloqueia o atendimento — quando
 * acaba, a voz volta para a Azure. Por isso ela não olha o COTA_MODO.
 */
export async function podeGerarVozRealista(clinica: DadosClinica): Promise<boolean> {
    const r = await checkFeature(clinica.id, clinica.nivel || 1, 'audiosRealistas')
    if (!r.permitido) {
        console.log(`[Quota] 🎙️ Clínica ${clinica.id} usou a cota de voz realista (${r.usado}/${r.limite}) — voz volta para a Azure`)
    }
    return r.permitido
}

/**
 * Ainda há cota do pacote de clonagem (Fish Audio) neste mês?
 *
 * Mesma regra da voz realista: nunca bloqueia o atendimento. Quando acaba,
 * a voz clonada dá lugar à premium ou à Azure — a paciente segue ouvindo.
 */
export async function podeGerarVozClonada(clinica: DadosClinica): Promise<boolean> {
    const r = await checkFeature(clinica.id, clinica.nivel || 1, 'audiosClonados')
    if (!r.permitido) {
        console.log(`[Quota] 🎙️ Clínica ${clinica.id} usou a cota de voz clonada (${r.usado}/${r.limite}) — cai para a voz seguinte`)
    }
    return r.permitido
}

/** Registra um áudio de voz clonada consumido. */
export async function registrarVozClonada(clinica: DadosClinica): Promise<void> {
    await incrementFeature(clinica.id, 'audiosClonados', 1)
}

/** Registra um áudio de voz realista consumido. */
export async function registrarVozRealista(clinica: DadosClinica): Promise<void> {
    await incrementFeature(clinica.id, 'audiosRealistas', 1)
}

/** Registra um áudio gerado. */
export async function registrarAudio(clinica: DadosClinica): Promise<void> {
    await incrementFeature(clinica.id, 'audiosIA', 1)
}

/**
 * Chamado quando a mensagem bateu no teto. Responde a paciente com um
 * texto de transição (nunca silêncio — silêncio parece clínica abandonada)
 * e avisa a dona uma vez por mês.
 */
export async function tratarEstouro(
    clinica: DadosClinica,
    telefonePaciente: string
): Promise<void> {
    const opts = {
        instancia: clinica.evolutionInstance || '',
        telefone: telefonePaciente,
        apikey: clinica.evolutionApikey || '',
    }

    await sendText(
        opts,
        'Oi! Recebi sua mensagem 💛 Nossa equipe vai te responder pessoalmente daqui a pouquinho, tá?'
    )

    await avisarDona(
        clinica,
        `🚨 Sua IARA atingiu o limite de mensagens do plano este mês.\n\n` +
        `A partir de agora as pacientes recebem um aviso de que a equipe vai responder — ` +
        `então dá uma olhada no WhatsApp da clínica.\n\n` +
        `Quer continuar com a IARA atendendo? Responda aqui que a gente libera.`,
        'aviso100'
    )
}

/**
 * Manda um aviso pro WhatsApp da dona, no máximo uma vez por mês para
 * cada tipo. A marca fica em configuracoes.avisosCota = { aviso80: "2026-08" }.
 */
async function avisarDona(
    clinica: DadosClinica,
    texto: string,
    tipo: 'aviso80' | 'aviso100'
): Promise<void> {
    const destino = clinica.whatsappDoutora || clinica.whatsappClinica
    if (!destino) return

    const mes = new Date().toISOString().slice(0, 7)
    const cfg = ((clinica as any).configuracoes || {}) as any
    const avisos = cfg.avisosCota || {}
    if (avisos[tipo] === mes) return   // já avisou este mês

    const ok = await sendText(
        {
            instancia: clinica.evolutionInstance || '',
            telefone: destino,
            apikey: clinica.evolutionApikey || '',
        },
        texto
    )
    if (!ok) return

    try {
        // Só a marca deste aviso: `cfg` é de quando a mensagem chegou, e regravá-lo desfazia o que mudou de lá para cá.
        if (!await juntarConfiguracoes(clinica.id, {}, { [tipo]: mes }, 'avisosCota')) throw new Error(`clínica ${clinica.id} não encontrada`)
    } catch (err) {
        console.error('[Quota] Não consegui marcar o aviso como enviado:', err)
    }
}
