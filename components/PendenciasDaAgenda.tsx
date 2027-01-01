'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useT } from '@/components/IdiomaProvider'
import { useBasico } from '@/components/Basico'
import { PerguntasDeFeriado, useFeriadosSemResposta } from '@/components/FeriadosDaClinica'
import { AvisoDoSinal, useSinalSemPagamento } from '@/components/SinalSemPagamento'
import Faixa, { AlturaFirme, LugaresGuardados } from '@/components/Faixa'
import { confirmar } from '@/lib/dentro'
import type { Falta, Pendencia, Respondida } from '@/lib/agenda/pendencias'

const FRASE: Record<Falta, string> = {
    incompleto: 'Os avisos deste horário pararam no meio. Confira com a paciente e no seu Google ou Apple Agenda.',
    naoAvisei: 'A paciente não recebeu a mensagem. Mande uma mensagem para ela.',
    ficouNaAntiga: 'Trocou de profissional, mas o compromisso continua no Google ou Apple Agenda da anterior. Apague lá.',
    naoGravei: 'Não entrou no seu Google ou Apple Agenda. Confira lá.',
    naoLi: 'O Google ou Apple Agenda não respondeu na hora de marcar. Confira se o horário está mesmo livre.',
    clinicaNaoSoube: 'A paciente mudou ou desmarcou, e o aviso não chegou no WhatsApp da clínica.',
    outras: 'Ela já tinha outros horários deste procedimento, e todos continuam marcados. Veja se algum deve sair.',
    trocou: 'A IARA entendeu como mudança de horário e tirou o anterior da agenda. Confira se era isso.',
    naoMarquei: 'A IARA combinou este horário e não conseguiu marcar. A paciente espera a sua resposta.',
    fichaDeQuem: 'A ficha de anamnese não saiu: este número está na ficha de {nome}, e a resposta ficaria lá. É a mesma pessoa? Se não for, envie a ficha em Ficha de Anamnese, com o número dela.',
    deQuemE: 'Marcou com o número que está na ficha de {nome}. É a mesma pessoa que {nome}?',
    fichaNaoEla: 'A ficha de saúde (anamnese) não foi enviada: você disse que não é a mesma pessoa que {nome}, e este número abre a ficha de {nome}. Para enviar, use Ficha de Anamnese com um número só desta paciente, ou peça as respostas no atendimento.',
    semLigar: 'O horário está marcado, mas não consegui ligar à ficha da paciente nem conferir de quem é este número. Confira a ficha dela em Clientes.',
    semFicha: 'A ficha de anamnese não saiu: nenhuma das suas fichas é deste procedimento, e não há uma ficha geral. Marque o procedimento em uma ficha, e ela sai sozinha até uma hora antes do atendimento.',
    talvezNaoSaiu: 'O WhatsApp demorou a responder, e não sei se a mensagem automática chegou. Veja na conversa dela. Para não repetir, a IARA não manda de novo.',
    enviando: 'O sistema parou enquanto mandava esta mensagem automática, e não sei se ela chegou. Confira no WhatsApp antes de mandar de novo.',
}

/** O que o "Desfazer" não desfaz: dito em toda tela que tem esse botão. */
export const ficouNaFicha = (t: (s: string, v?: Record<string, string>) => string, d: { saiu?: boolean; respondida?: boolean }, nomes: { nome: string; outro: string }): string[] => [
    d.saiu && t('O link da ficha de saúde já tinha saído para este número, e o que for respondido nele entra na ficha de {outro}. Avise a paciente.', nomes),
    d.respondida && t('Atenção: depois da sua resposta, uma ficha de saúde foi respondida na ficha de {outro}. Ela continua lá, sem mudança. Confira de quem são as respostas.', nomes),
].filter(x => !!x) as string[]

/** O que é do acompanhamento: a tela dele mostra só isto, e as outras só dizem quantos são, para não empurrar a agenda para baixo. */
const DO_ACOMPANHAMENTO: Falta[] = ['fichaDeQuem', 'fichaNaoEla', 'semFicha', 'talvezNaoSaiu', 'enviando']

/**
 * O que falhou e a clínica resolve à mão. Sem nada pendente, não aparece. Como fica no alto, a tela em volta espera o
 * `aoCarregar` para se mostrar, e o que ela resolve deixa o lugar: nada anda debaixo do dedo.
 */
export default function PendenciasDaAgenda({ doAcompanhamento = false, aoCarregar }: { doAcompanhamento?: boolean; aoCarregar?: () => void }) {
    const { t, locale } = useT()
    const [tudo, setLista] = useState<Pendencia[]>([]), [erro, setErro] = useState(''), [dito, setDito] = useState(''), [ocupado, setOcupado] = useState(0), [todas, setTodas] = useState(false), [leu, setLeu] = useState(false)
    const [sims, setSims] = useState<Respondida[]>([]), [feito, setFeito] = useState<Respondida | null>(null)
    // As três primeiras de quando a tela abriu: resolver uma não puxa a próxima para debaixo do dedo.
    const [primeiras, setPrimeiras] = useState<string[] | null>(null)

    const basico = useBasico() // não tem sinal (lib/basico.ts): nem pergunta; null = a sessão ainda carrega
    const { falta: semPagar, falhou: semConferir, leu: leuSinal } = useSinalSemPagamento(!doAcompanhamento && basico === false)
    const { perguntas: feriados, falhou: semFeriados, perguntarPais, leu: leuFeriados } = useFeriadosSemResposta(!doAcompanhamento)
    const semPais = perguntarPais && basico === false // só quem abre Configurar IARA consegue responder
    const daqui = feriados.length + (semPagar.length ? 1 : 0) + (semPais ? 1 : 0)

    const lista = tudo.filter(p => doAcompanhamento === p.faltas.every(f => DO_ACOMPANHAMENTO.includes(f)))
    // O Acompanhamento não abre para quem tem só a agenda: sem link para tela que não existe para ela.
    const la = doAcompanhamento || basico !== false ? 0 : tudo.length - lista.length
    const chaveDe = (p: Pendencia) => p.agendamentoId || String(p.id)
    if (leu && !primeiras) setPrimeiras(lista.slice(0, 3).map(chaveDe))
    const mostrar = todas ? lista : lista.filter(p => (primeiras ?? []).includes(chaveDe(p)))

    // Respondeu o que havia: a caixa continua no lugar até a tela abrir de novo.
    const [houve, setHouve] = useState(false)
    if (!houve && (lista.length || daqui)) setHouve(true)

    const pronto = useRef(aoCarregar), tudoLido = leu && leuFeriados && (leuSinal || doAcompanhamento || basico === true)
    useEffect(() => { pronto.current = aoCarregar })
    useEffect(() => { if (tudoLido) pronto.current?.() }, [tudoLido])

    const simsLidas = useRef(false), [naoLi, setNaoLi] = useState(false)
    const buscar = useCallback(async () => {
        try {
            const ler = async (url: string) => {
                const r = await fetch(url), lido = await r.json()
                if (!r.ok || !Array.isArray(lido)) throw new Error('resposta inesperada')
                return lido
            }
            const respostas = ler('/api/calendario/pendencias/respondidas').catch(err => { console.error('[Pendências] não li as respostas de antes:', err); return null })
            const lida: Pendencia[] = await ler('/api/calendario/pendencias')
            // As respostas de antes são só para desfazer: sem elas, o que precisa da clínica aparece do mesmo jeito. Só as de
            // quando a tela abriu: a de agora tem o Desfazer na faixa.
            const dadas = await respostas
            setLista(lida); setErro(''); setNaoLi(false)
            if (dadas && !simsLidas.current) { simsLidas.current = true; setSims(dadas) }
        } catch (err) { console.error('[Pendências]', err); setNaoLi(true); setErro('Não consegui conferir as pendências da agenda. Atualize a página.') }
        setLeu(true)
    }, [])
    useEffect(() => { buscar() }, [buscar])

    const resolvi = async (id: number) => {
        setOcupado(id)
        try {
            const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
            if (!r.ok && r.status !== 404) throw new Error('recusado')
            await buscar()
        } catch { setErro('Não consegui guardar agora. Tente de novo.') }
        setOcupado(0)
    }

    const outro = (p: { fichaDe?: string | null }) => p.fichaDe || t('outra pessoa')

    const mesmaPessoa = async (p: Pendencia, sim: boolean) => {
        if (sim && !(await confirmar(t('{nome} e {outro} são a mesma pessoa? Os horários de {nome} passam para a ficha de {outro}.', { nome: p.nome, outro: outro(p) }), { sim: 'Sim, são a mesma pessoa', nao: 'Voltar' }))) return
        setOcupado(p.id); setFeito(null); setDito('')
        try {
            const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id, mesmaPessoa: sim }) })
            const dados = await r.json()
            if (r.status === 409) { await buscar(); setErro(dados.error); setOcupado(0); return }
            if (!r.ok && r.status !== 404) throw new Error('recusado')
            await buscar()
            if (r.status === 404) setDito(t('Esta pergunta já tinha sido respondida. Nada mudou agora.'))
            if (r.ok && sim) setFeito({ id: dados.id, nome: p.nome, fichaDe: p.fichaDe ?? null })
            if (r.ok && !sim) setDito(t(p.faltas.includes('fichaDeQuem') ? 'Anotado. {nome} e {outro} são pessoas diferentes, e não pergunto de novo.' : 'Anotado. O horário de {nome} fica só na agenda, sem ficha.', { nome: p.nome, outro: outro(p) }))
            else if (r.ok && dados.sai === undefined) setDito(t('Anotado. O horário de {nome} entrou na ficha.', { nome: p.nome }))
            else if (r.ok) setDito(t(dados.sai ? 'Anotado. A ficha de {nome} sai sozinha na próxima rodada de mensagens, e nos próximos horários também.' : 'Anotado para os próximos horários de {nome}. O atendimento já está em cima da hora: para este, envie em Ficha de Anamnese.', { nome: p.nome }))
        } catch { setErro('Não consegui guardar agora. Tente de novo.') }
        setOcupado(0)
    }

    const desfazer = async (s: Respondida) => {
        setOcupado(s.id)
        try {
            const r = await fetch('/api/calendario/pendencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, desfazer: true }) })
            const dados = await r.json()
            if (r.status === 404) { await buscar(); setFeito(null); setSims(antes => antes.filter(x => x.id !== s.id)); setDito(t('Isto já tinha sido desfeito.')); setOcupado(0); return }
            if (!r.ok) throw new Error('recusado')
            await buscar()
            setFeito(null); setSims(antes => antes.filter(x => x.id !== s.id))
            const nomes = { nome: s.nome, outro: outro(s) }
            setDito([t('Desfeito. Os horários de {nome} que a sua resposta tinha ligado saíram da ficha de {outro}.', nomes),
                ...ficouNaFicha(t, dados, nomes)].join(' '))
        } catch { setErro('Não consegui guardar agora. Tente de novo.') }
        setOcupado(0)
    }

    const quando = (p: Pendencia) => {
        const dia = new Date(`${p.data}T12:00:00Z`)
        return [isNaN(dia.getTime()) ? p.data : dia.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), p.horario].filter(Boolean).join(', ')
    }

    const avisos = <>
        {erro && <Faixa ruim aoFechar={() => setErro('')}>{t(erro)}</Faixa>}
        {(dito || feito) && <Faixa fica={!!feito} aoFechar={() => { setDito(''); setFeito(null) }}>
            <p>{dito}</p>
            {feito && <button type="button" data-desfazer className="underline min-h-[44px] font-semibold" disabled={!!ocupado} onClick={() => desfazer(feito)}>{t('Desfazer')}</button>}
        </Faixa>}
    </>
    const vazio = !(primeiras?.length || lista.length) && !la && !sims.length && !daqui && !semConferir && !semFeriados && !houve
    if (vazio) return avisos
    return (
        <section data-precisa className="mb-4 rounded-2xl p-4 text-sm" style={{ border: `1px solid ${lista.length || la || daqui ? '#E0665A' : 'var(--border-default)'}`, color: 'var(--text-primary)' }}>
            {avisos}
            {(lista.length + daqui > 0 || !!primeiras?.length || houve) && <h2 className="font-semibold text-base">{lista.length + daqui > 0 ? `${t('Precisa de você')} (${lista.length + daqui})` : !naoLi && !semConferir && !semFeriados && t('Tudo resolvido')}</h2>}
            {semConferir && <p role="status" style={{ color: 'var(--text-muted)' }}>{t('Não consegui conferir as formas de pagamento do sinal. Atualize a página.')}</p>}
            <AvisoDoSinal falta={semPagar} />
            {semFeriados && <p role="status" style={{ color: 'var(--text-muted)' }}>{t('Não consegui conferir os feriados. Atualize a página.')}</p>}
            {semPais && <p data-sem-pais>{t('Em que país fica a clínica? Sem isso, não sei quais são os feriados, e nenhum fecha a agenda.')} <Link className="underline inline-block py-2" href="/configuracoes?aba=clinica">{t('Preencher o endereço com o país')}</Link></p>}
            <PerguntasDeFeriado perguntas={feriados} aoResponder={setDito} />
            <LugaresGuardados pronto={`✓ ${t('Resolvido.')}`} itens={mostrar.map(p => ({ chave: chaveDe(p), item:
                <UmaPendencia {...{ p, basico, ocupado: !!ocupado, outro: outro(p), quando: quando(p), mesmaPessoa, resolvi }} /> }))} />
            {la > 0 && <Link data-no-acompanhamento className="underline block py-1" href="/follow-up">{t(la === 1 ? 'Uma mensagem automática precisa de você. Ver no Acompanhamento' : '{n} mensagens automáticas precisam de você. Ver no Acompanhamento', { n: la })}</Link>}
            {!todas && lista.length > mostrar.length && <button type="button" aria-expanded={false} className="underline py-2" onClick={() => setTodas(true)}>{t('Ver todas')}</button>}
            {sims.length > 0 && <details data-respondidas className="py-1">
                <summary className="cursor-pointer py-1">{t('Nomes que você juntou nos últimos 7 dias ({n})', { n: sims.length })}</summary>
                <LugaresGuardados pronto={`✓ ${t('Desfeito.')}`} itens={sims.map(s => ({ chave: String(s.id), item:
                    <div className="flex flex-wrap items-center gap-3 py-2">
                        <span className="flex-1 min-w-[220px]">{t('{nome} é a mesma pessoa que {outro}.', { nome: s.nome, outro: outro(s) })}</span>
                        <button type="button" className="underline py-2" disabled={!!ocupado} onClick={() => desfazer(s)}>{t('Desfazer')}</button>
                    </div> }))} />
            </details>}
        </section>
    )
}

const VAZADO = { border: '1px solid var(--border-default)' }

/** Uma pendência. Ela pode ter mais de um assunto: o que se resolve deixa o lugar, para os botões dos outros não andarem debaixo do dedo. */
function UmaPendencia({ p, basico, ocupado, outro, quando, mesmaPessoa, resolvi }: {
    p: Pendencia; basico: boolean | null; ocupado: boolean; outro: string; quando: string; mesmaPessoa: (p: Pendencia, sim: boolean) => void; resolvi: (id: number) => void
}) {
    const { t } = useT()
    const assuntos = p.faltas.filter(f => f !== 'deQuemE' || !p.faltas.includes('fichaDeQuem')), pergunta = p.faltas.some(f => f === 'fichaDeQuem' || f === 'deQuemE'), resolve = p.faltas.some(f => f !== 'deQuemE')
    // O assunto novo entra no lugar de um que já se resolveu.
    const [lugares, setLugares] = useState<Falta[]>(assuntos), [perguntou, setPerguntou] = useState(pergunta), [resolvia, setResolvia] = useState(resolve)
    const novos = assuntos.filter(f => !lugares.includes(f))
    if (novos.length) { const arrumados = lugares.map(f => (assuntos.includes(f) ? f : novos.shift() ?? f)); setLugares([...arrumados, ...novos]) }
    if (pergunta && !perguntou) setPerguntou(true)
    if (resolve && !resolvia) setResolvia(true)
    return (
        <div data-pendencia className="flex flex-wrap items-center gap-3 py-3">
            <div className="flex-1 min-w-[220px]">
                <b>{p.nome}</b>
                <p style={{ color: 'var(--text-muted)' }}>{p.procedimento}. {quando}</p>
                {lugares.map((f, i) => <AlturaFirme key={i}><p>{assuntos.includes(f) ? t(FRASE[f], { nome: outro }) : `✓ ${t('Resolvido.')}`}</p></AlturaFirme>)}
                {p.faltaSinal && <p data-falta-sinal className="font-semibold">{t('Falta o sinal de {valor}.', { valor: p.faltaSinal })}</p>}
                {p.semLerSinal && <p>{t('Não consegui conferir se o sinal deste horário entrou. Atualize a página.')}</p>}
            </div>
            {perguntou && <div className={`flex gap-3${pergunta ? '' : ' invisible'}`}>{[true, false].map(sim => <button key={String(sim)} type="button" data-mesma-pessoa={pergunta ? (sim ? 'sim' : 'nao') : undefined} className="btn-primary" disabled={ocupado || !pergunta} onClick={() => mesmaPessoa(p, sim)}>{t(sim ? 'Sim' : 'Não')}</button>)}</div>}
            {basico === false && p.faltas.some(f => f === 'fichaDeQuem' || f === 'fichaNaoEla' || f === 'semFicha') && <Link className="px-4 py-2.5 rounded-xl" style={VAZADO} href="/anamnese">{t('Abrir Ficha de Anamnese')}</Link>}
            <a className="px-4 py-2.5 rounded-xl" style={VAZADO} href={`https://wa.me/${p.telefone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">{t('Abrir WhatsApp')}</a>
            {resolvia && <button type="button" className={`btn-primary${resolve ? '' : ' invisible'}`} disabled={ocupado || !resolve} onClick={() => resolvi(p.id)}>{t('Já resolvi')}</button>}
        </div>
    )
}
