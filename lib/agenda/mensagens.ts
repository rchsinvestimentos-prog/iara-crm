// ============================================
// AGENDA — textos do agendamento feito pela própria paciente
// ============================================
// A paciente recebe do mesmo número em que a IARA atende, e a IARA NÃO se
// apresenta: quem marcou no aplicativo da clínica não precisa saber quem
// mandou a confirmação. Se ela responder, a conversa segue com a IARA.

import { linguaDoIdioma } from '@/lib/engine/idioma'
import { diaPorExtenso, horaCurta } from '@/lib/mensagens-paciente'
import type { Sugestao } from './reserva'

export type Acontecido = 'confirmado' | 'pedido' | 'mudou' | 'mudou_pedido' | 'cancelado' | 'recusado'

type Lingua = 'pt' | 'es' | 'en'
const lingua = (i: string | null | undefined): Lingua => {
    const l = linguaDoIdioma(i)
    return l === 'es' || l === 'en' ? l : 'pt'
}

/** "quarta-feira, 30 de dezembro, às 15:30" — o dia é o da clínica, sem passar por fuso. */
export function quando(data: string, horario: string, idioma: string | null | undefined): string {
    const d = new Date(`${data}T${horario.padStart(5, '0')}:00`)
    const as = { pt: ', às ', es: ', a las ', en: ' at ' }[lingua(idioma)]
    return `${diaPorExtenso(d, idioma)}${as}${horaCurta(d, idioma)}`
}

export function duracaoPorExtenso(min: number): string {
    const h = Math.floor(min / 60), m = min % 60
    return h && m ? `${h}h${String(m).padStart(2, '0')}` : h ? `${h}h` : `${m} min`
}

export interface DadosDaPaciente {
    idioma: string | null | undefined
    nome: string
    procedimento: string
    data: string
    horario: string
    duracao: number
    profissional: string
    /** Já escrito com a moeda. Vazio = não cobra. */
    sinal?: string
    /** O resto, no dia, e o total. Vazios = o preço não é um número certo. */
    noDia?: string
    total?: string
    comoPagar?: string
    cuidados?: string | null
    endereco?: string | null
    linkMaps?: string | null
    linkMudar?: string | null
}

export function paraPaciente(tipo: Acontecido, p: DadosDaPaciente): string {
    const l = lingua(p.idioma)
    const nome = p.nome.trim().split(/\s+/)[0]
    const dia = quando(p.data, p.horario, p.idioma)
    const t = {
        pt: {
            oi: `Oi, ${nome}!`,
            confirmado: 'Seu horário está confirmado.', reservado: 'Seu horário está reservado.',
            mudou: 'Seu horário mudou e está confirmado.', mudouReservado: 'Seu horário mudou e está reservado.',
            pedido: 'Recebemos o seu pedido de horário.', espera: 'A clínica vai confirmar e avisa você por aqui.',
            com: `Com ${p.profissional}, duração de ${duracaoPorExtenso(p.duracao)}`,
            sinal: `Para confirmar, pague o sinal de ${p.sinal} e mande o comprovante por aqui.`, semForma: 'A clínica vai te dizer como pagar.', conta: `Sinal agora: ${p.sinal}. No dia: ${p.noDia}. Total: ${p.total}.`,
            antes: 'Antes de vir:', onde: 'Onde:', mudar: 'Para mudar ou desmarcar:',
            cancelado: `Seu horário de ${p.procedimento}, ${dia}, foi desmarcado.\n\nQuando quiser, é só marcar outro.`,
            recusado: `Não conseguimos confirmar o horário de ${p.procedimento}, ${dia}.\n\nMe diga por aqui outro dia ou horário que fica bom para você.`,
        },
        es: {
            oi: `¡Hola, ${nome}!`,
            confirmado: 'Tu cita está confirmada.', reservado: 'Tu cita está reservada.',
            mudou: 'Tu cita ha cambiado y está confirmada.', mudouReservado: 'Tu cita ha cambiado y está reservada.',
            pedido: 'Hemos recibido tu solicitud de cita.', espera: 'La clínica la confirmará y te avisará por aquí.',
            com: `Con ${p.profissional}, duración de ${duracaoPorExtenso(p.duracao)}`,
            sinal: `Para confirmarla, paga la señal de ${p.sinal} y envía el comprobante por aquí.`, semForma: 'La clínica te dirá cómo pagar.', conta: `Señal ahora: ${p.sinal}. El día de la cita: ${p.noDia}. Total: ${p.total}.`,
            antes: 'Antes de venir:', onde: 'Dónde:', mudar: 'Para cambiarla o cancelarla:',
            cancelado: `Tu cita de ${p.procedimento}, ${dia}, ha sido cancelada.\n\nCuando quieras, puedes reservar otra.`,
            recusado: `No hemos podido confirmar la cita de ${p.procedimento}, ${dia}.\n\nDime por aquí otro día u hora que te venga bien.`,
        },
        en: {
            oi: `Hi, ${nome}!`,
            confirmado: 'Your appointment is confirmed.', reservado: 'Your appointment is reserved.',
            mudou: 'Your appointment has been changed and is confirmed.', mudouReservado: 'Your appointment has been changed and is reserved.',
            pedido: 'We received your appointment request.', espera: 'The clinic will confirm it and let you know here.',
            com: `With ${p.profissional}, ${duracaoPorExtenso(p.duracao)}`,
            sinal: `To confirm it, please pay the ${p.sinal} deposit and send the receipt here.`, semForma: 'The clinic will tell you how to pay.', conta: `Deposit now: ${p.sinal}. On the day: ${p.noDia}. Total: ${p.total}.`,
            antes: 'Before you come:', onde: 'Where:', mudar: 'To change or cancel:',
            cancelado: `Your ${p.procedimento} appointment on ${dia} has been cancelled.\n\nYou can book another one whenever you like.`,
            recusado: `We could not confirm your ${p.procedimento} appointment on ${dia}.\n\nJust tell me here another day or time that works for you.`,
        },
    }[l]

    if (tipo === 'cancelado' || tipo === 'recusado') return `${t.oi} ${t[tipo]}`

    const pedido = tipo === 'pedido' || tipo === 'mudou_pedido'
    const cobra = !pedido && !!p.sinal
    const abre = pedido ? t.pedido : tipo === 'mudou' ? (cobra ? t.mudouReservado : t.mudou) : cobra ? t.reservado : t.confirmado
    const blocos = [
        `${t.oi} ${abre}`,
        `*${p.procedimento}*\n${dia[0].toUpperCase()}${dia.slice(1)}\n${t.com}`,
        pedido ? t.espera : '',
        cobra ? `${t.sinal}\n${p.total ? `${t.conta}\n` : ''}${p.comoPagar || t.semForma}` : '',
        !pedido && p.cuidados?.trim() ? `${t.antes} ${p.cuidados.trim()}` : '',
        !pedido && (p.endereco || p.linkMaps) ? `${t.onde} ${[p.endereco, p.linkMaps].filter(Boolean).join('\n')}` : '',
        p.linkMudar ? `${t.mudar} ${p.linkMudar}` : '',
    ]
    return blocos.filter(Boolean).join('\n\n')
}

export interface DadosDaClinica {
    idioma: string | null | undefined
    nomePaciente: string
    telefone: string
    procedimento: string
    data: string
    horario: string
    profissional: string
    antes?: { data: string; horario: string } | null
    motivo?: string | null
    sinal?: string
    /** Avisos do que não deu certo, já escritos no idioma dela por `alertas`. */
    alertas?: string[]
}

export function paraClinica(tipo: Acontecido | 'conversa', p: DadosDaClinica): string {
    const t = {
        pt: {
            confirmado: 'Novo agendamento pelo aplicativo', pedido: 'Pedido de horário pelo aplicativo',
            mudou: 'Horário mudado pelo aplicativo', mudou_pedido: 'Pedido de mudança de horário pelo aplicativo',
            cancelado: 'Horário desmarcado pelo aplicativo', recusado: 'Pedido de horário recusado', conversa: 'Horário marcado pela IARA na conversa',
            cliente: 'Cliente', com: 'Com', antes: 'Antes', motivo: 'Motivo', aprovar: 'Abra o painel para aprovar.',
            sinal: `Sinal de ${p.sinal}: aguardando`,
        },
        es: {
            confirmado: 'Nueva cita por la aplicación', pedido: 'Solicitud de cita por la aplicación',
            mudou: 'Cita cambiada por la aplicación', mudou_pedido: 'Solicitud de cambio de cita por la aplicación',
            cancelado: 'Cita cancelada por la aplicación', recusado: 'Solicitud de cita rechazada', conversa: 'Cita reservada por IARA en la conversación',
            cliente: 'Clienta', com: 'Con', antes: 'Antes', motivo: 'Motivo', aprovar: 'Abre el panel para aprobarla.',
            sinal: `Señal de ${p.sinal}: pendiente`,
        },
        en: {
            confirmado: 'New booking from the app', pedido: 'Booking request from the app',
            mudou: 'Booking changed in the app', mudou_pedido: 'Request to change a booking from the app',
            cancelado: 'Booking cancelled in the app', recusado: 'Booking request declined', conversa: 'Booking made by IARA in the chat',
            cliente: 'Client', com: 'With', antes: 'Before', motivo: 'Reason', aprovar: 'Open the panel to approve it.',
            sinal: `Deposit of ${p.sinal}: pending`,
        },
    }[lingua(p.idioma)]
    return [
        `*${t[tipo]}*`,
        '',
        `${t.cliente}: ${p.nomePaciente}`,
        `WhatsApp: ${p.telefone}`,
        p.procedimento,
        quando(p.data, p.horario, p.idioma),
        p.antes ? `${t.antes}: ${quando(p.antes.data, p.antes.horario, p.idioma)}` : null,
        `${t.com} ${p.profissional}`,
        p.sinal ? t.sinal : null,
        p.motivo ? `${t.motivo}: ${p.motivo}` : null,
        tipo === 'pedido' || tipo === 'mudou_pedido' ? `\n${t.aprovar}` : null,
        ...(p.alertas || []).map(a => `\n⚠️ ${a}`),
    ].filter(x => x !== null).join('\n')
}

/** O que a clínica precisa conferir à mão quando algo de fora falhou. */
export function alertas(idioma: string | null | undefined) {
    return {
        pt: {
            naoLi: 'Não consegui ler o seu Google/Apple Agenda agora. Confira se não há outro compromisso neste horário.',
            naoGravei: 'Não consegui atualizar o seu Google/Apple Agenda. Este horário está só na agenda da IARA.',
            naoAvisei: 'Não consegui mandar a mensagem para a cliente. Mande uma mensagem para ela.',
            trocou: 'Entendi como mudança de horário e tirei o anterior da agenda. Confira se era isso.',
            outras: 'Ela já tinha outros horários deste procedimento, e eu deixei todos. Veja se algum deve sair.',
        },
        es: {
            naoLi: 'No he podido leer tu Google/Apple Calendar ahora. Comprueba que no tengas otro compromiso a esa hora.',
            naoGravei: 'No he podido actualizar tu Google/Apple Calendar. Esta cita está solo en la agenda de IARA.',
            naoAvisei: 'No he podido enviar el mensaje a la clienta. Avísala tú, por favor.',
            trocou: 'Lo he entendido como un cambio de hora y he quitado la cita anterior. Comprueba que era eso.',
            outras: 'Ya tenía otras citas de este procedimiento y las he dejado todas. Mira si alguna debe quitarse.',
        },
        en: {
            naoLi: 'I could not read your Google/Apple Calendar just now. Please check you have nothing else at this time.',
            naoGravei: 'I could not update your Google/Apple Calendar. This booking is only in the IARA calendar.',
            naoAvisei: 'I could not message the client. Please let them know yourself.',
            trocou: 'I took this as a change of time and removed the previous booking. Please check that is right.',
            outras: 'They already had other bookings for this treatment and I kept them all. Please check if one should go.',
        },
    }[lingua(idioma)]
}

/** A IARA prometeu conferir com a clínica: este é o recado. */
export function pedidoPerdido(idioma: string | null | undefined, p: { nome: string; telefone: string; procedimento: string; data: string; horario: string }): string {
    const t = {
        pt: { titulo: 'A IARA não conseguiu marcar este horário', cliente: 'Cliente', fim: 'Eu disse a ela que a clínica vai responder. Marque no painel e avise, por favor.' },
        es: { titulo: 'IARA no ha podido reservar esta cita', cliente: 'Clienta', fim: 'Le he dicho que la clínica le responderá. Resérvala en el panel y avísala, por favor.' },
        en: { titulo: 'IARA could not make this booking', cliente: 'Client', fim: 'I told them the clinic will reply. Please book it in the panel and let them know.' },
    }[lingua(idioma)]
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(p.data) && /^\d{1,2}:\d{2}$/.test(p.horario) ? quando(p.data, p.horario, idioma) : [p.data, p.horario].filter(Boolean).join(' ')
    return [`*${t.titulo}*`, '', `${t.cliente}: ${p.nome}`, `WhatsApp: ${p.telefone}`, p.procedimento, dia, '', t.fim].join('\n')
}

/** Por que não deu, na língua de quem está marcando. */
export function textoDaRecusa(motivo: string, idioma: string | null | undefined): string {
    const t: Record<Lingua, Record<string, string>> = {
        pt: {
            ocupado: 'Este horário acabou de ser ocupado. Escolha outro, por favor.',
            passado: 'Este horário já passou. Escolha outro, por favor.',
            antecedencia: 'Este horário está muito em cima da hora. Escolha um pouco mais para a frente.',
            ausente: 'A profissional não atende neste dia. Escolha outra data.',
            fechado: 'A clínica não abre neste dia. Escolha outra data.', feriado: 'A clínica não abre neste dia. Escolha outra data.',
            profissional: 'Esta profissional não está atendendo no momento.',
            mudou: 'Este agendamento acabou de mudar. Atualize a página e confira, por favor.',
            outro: 'Este horário não está disponível. Escolha outro, por favor.',
        },
        es: {
            ocupado: 'Esta hora acaba de ocuparse. Elige otra, por favor.',
            passado: 'Esta hora ya ha pasado. Elige otra, por favor.',
            antecedencia: 'Queda muy poco tiempo para esta hora. Elige una un poco más tarde.',
            ausente: 'La profesional no atiende ese día. Elige otra fecha.',
            fechado: 'La clínica no abre ese día. Elige otra fecha.', feriado: 'La clínica no abre ese día. Elige otra fecha.',
            profissional: 'Esta profesional no está atendiendo en este momento.',
            mudou: 'Esta cita acaba de cambiar. Actualiza la página y revisa, por favor.',
            outro: 'Esta hora no está disponible. Elige otra, por favor.',
        },
        en: {
            ocupado: 'This time has just been taken. Please choose another one.',
            passado: 'This time has already passed. Please choose another one.',
            antecedencia: 'This time is too soon. Please choose a later one.',
            ausente: 'The professional is not available on this day. Please choose another date.',
            fechado: 'The clinic is closed on this day. Please choose another date.', feriado: 'The clinic is closed on this day. Please choose another date.',
            profissional: 'This professional is not taking bookings at the moment.',
            mudou: 'This appointment has just changed. Please refresh the page and check.',
            outro: 'This time is not available. Please choose another one.',
        },
    }
    const l = t[lingua(idioma)]
    return l[motivo] || l.outro
}

/** A IARA combinou um horário que não está mais livre: no lugar do "confirmado", vai isto. */
export function recusaNaConversa(
    idioma: string | null | undefined,
    recusas: { procedimento: string; motivo: string; sugestoes: Sugestao[] }[],
    deramCerto: { procedimento: string; data: string; horario: string }[],
): string {
    const l = lingua(idioma)
    const t = {
        pt: { certo: 'Ficou confirmado', tenho: 'Tenho estes horários livres:', qual: 'Qual fica melhor para você?', sem: 'Me diga outro dia que fica bom, que eu confiro para você.', falhou: (p: string) => `Não consegui confirmar o horário de ${p} agora. Já vou conferir com a clínica e te respondo por aqui.` },
        es: { certo: 'Ha quedado confirmado', tenho: 'Tengo estas horas libres:', qual: '¿Cuál te viene mejor?', sem: 'Dime otro día que te venga bien y lo compruebo.', falhou: (p: string) => `Ahora no he podido confirmar la cita de ${p}. Lo compruebo con la clínica y te respondo por aquí.` },
        en: { certo: 'Confirmed', tenho: 'These times are free:', qual: 'Which one works best for you?', sem: 'Tell me another day that works for you and I will check.', falhou: (p: string) => `I could not confirm your ${p} appointment just now. I will check with the clinic and get back to you here.` },
    }[l]
    const blocos = deramCerto.length ? [`${t.certo}: ${deramCerto.map(d => `${d.procedimento}, ${quando(d.data, d.horario, idioma)}`).join('; ')}.`] : []
    for (const r of recusas) {
        if (r.motivo === 'profissional') { blocos.push(t.falhou(r.procedimento)); continue }
        const porque = textoDaRecusa(r.motivo, idioma).split('. ')[0].replace(/\.?$/, '.')
        const lista = r.sugestoes.flatMap(s => s.horarios.map(h => `• ${quando(s.data, h, idioma)}`))
        blocos.push(`${recusas.length > 1 || deramCerto.length ? `${r.procedimento}: ` : ''}${porque} ${lista.length ? `${t.tenho}\n\n${lista.join('\n')}\n\n${t.qual}` : t.sem}`)
    }
    return blocos.join('\n\n')
}
