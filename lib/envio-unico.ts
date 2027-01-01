// Mandar uma mensagem automática uma vez só. Usado pelo acompanhamento e pelo lembrete de duas horas.
import type { Agendamento } from '@prisma/client'
import { anotar, anotarUmaVez, fechar, mensagemSaiu, quemE } from './agenda/pendencias'
import { sendTextComDestino } from './engine/sender'
import { desfazerEnvio, reservarEnvio, type Lista } from './listas-de-envio'
import { esperarVez } from './ritmo'

/** saiu; recusada = com certeza não saiu, tenta de novo depois; incerta = pode ter saído, não repete; nao = não era para mandar. */
export type Resultado = 'saiu' | 'recusada' | 'incerta' | 'nao'

// Os números que o WhatsApp recusou. Só nesta máquina: se ela reiniciar, cada um tem mais uma tentativa na frente.
const recusados: Set<string> = ((globalThis as any).__iaraRecusados ??= new Set<string>())
type Dela = { clinicaId: number; telefone: string }
/** O WhatsApp já recusou este número? Ele continua sendo tentado, mas depois dos outros: senão tomaria a vez deles a cada varredura. */
export const foiRecusado = (ag: Dela) => recusados.has(`${ag.clinicaId} ${ag.telefone}`)
/** A mesma fila, com os recusados no fim. */
export const recusadosNoFim = <T extends Dela>(fila: T[]): T[] => [...fila.filter(ag => !foiRecusado(ag)), ...fila.filter(foiRecusado)]

/**
 * Espera a vez do número, confere de novo se ainda é hora, anota o caso, marca, envia e apaga o caso. Se o servidor cair no
 * meio, o caso fica e a clínica vê. Lança se não conseguir guardar: sem isso, a mensagem poderia sumir ou repetir.
 */
export async function mandarUmaVez(o: {
    rotulo: string; instancia: string; apikey?: string; ag: Agendamento; listas: Lista[]; texto: string; aindaServe: () => boolean
}): Promise<Resultado> {
    const { ag, listas } = o, cid = ag.clinicaId
    await esperarVez(o.instancia)
    if (!o.aindaServe()) return 'nao'

    const caso = await anotar(quemE(ag), ['enviando'])
    if (caso === null) throw new Error('o envio não ficou guardado, e por isso a mensagem não saiu')
    let marcou: boolean
    try { marcou = await reservarEnvio(cid, ag, listas) } catch (err) {
        // Nada foi enviado: o caso aberto diria o contrário. Se nem isto gravar, ele fica, e a clínica confere.
        await fechar(caso, []).catch(e => console.error(`[${o.rotulo}] agendamento ${ag.id} (clínica ${cid}): o aviso de envio ficou aberto sem a mensagem ter saído:`, e))
        throw err
    }
    if (!marcou) { await fechar(caso, []); return 'nao' }

    const r = await sendTextComDestino({ instancia: o.instancia, telefone: ag.telefone, apikey: o.apikey }, o.texto)
    if (r.ok) {
        // Já saiu: se o caso não apagar, a clínica só vê um aviso a mais.
        recusados.delete(`${cid} ${ag.telefone}`)
        await Promise.all([fechar(caso, []), mensagemSaiu(cid, ag.id)]).catch(err => console.error(`[${o.rotulo}] agendamento ${ag.id} (clínica ${cid}): a mensagem saiu, mas o aviso de envio não foi apagado:`, err))
        return 'saiu'
    }
    if (r.incerto) {
        console.error(`[${o.rotulo}] agendamento ${ag.id} (clínica ${cid}): o WhatsApp não respondeu, não sei se a mensagem saiu e não mando de novo. As outras desta clínica ficam para a próxima varredura`)
        await fechar(caso, ['talvezNaoSaiu'])
        return 'incerta'
    }
    console.error(`[${o.rotulo}] agendamento ${ag.id} (clínica ${cid}): o WhatsApp recusou a mensagem`)
    if (recusados.size > 5000) recusados.clear()
    recusados.add(`${cid} ${ag.telefone}`)
    await desfazerEnvio(cid, ag.id, listas)
    await fechar(caso, [])
    await anotarUmaVez(quemE(ag), 'naoAvisei') // a próxima varredura tenta de novo; até lá, ou se não der, a clínica sabe
    return 'recusada'
}
