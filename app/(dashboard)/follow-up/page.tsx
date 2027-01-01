'use client'

import { Fragment, useEffect, useState } from 'react'
import SomentePro from '@/components/SomentePro'
import { 
    Clock, Save, ToggleLeft, ToggleRight, MessageSquare, HelpCircle,
    Crown, Sparkles, Star, Gem, Check, ArrowRight, Loader2, Play
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { confirmar, useAvisarAoSair } from '@/lib/dentro'
import { cabe, comDiaCerto, comOsLinks, diaErrado, diasAntes, diasParaMarcar, FICHA_DA_AGENDA, HORAS_DE_SAIR, horaDeSair, lembreteDoPrazo, lembretesQueSaem, MAIS_CEDO, prontoNaLingua, quantoTempo, TEMPOS, tempoPorExtenso } from '@/lib/acompanhamento'
import type { FusoEstranho } from '@/lib/fuso-do-pais'
import PendenciasDaAgenda from '@/components/PendenciasDaAgenda'
import TextoComEtiquetas from '@/components/TextoComEtiquetas'
import Faixa, { AlturaFirme } from '@/components/Faixa'
import Negrito from '@/components/Negrito'
import { useT } from '@/components/IdiomaProvider'
import { etiqueta } from '@/lib/etiquetas'
import type { Automatica } from '@/lib/automaticas'

interface FollowUpConfig {
    id: string
    tipo: string
    ativo: boolean
    mensagem: string
    diasDelay: number | null
    horasDelay: number | null
    procedimentoIds: number[]
}

interface Procedimento {
    id: number
    nome: string
    posProcedimento?: string | null
}

const MENSAGENS: Record<string, { nome: string; descricao: string; atencao?: string; aviso?: string }> = {
    'anamnese_24h': {
        nome: 'Ficha de anamnese 🩺',
        descricao: 'Manda o link da ficha para a cliente responder e assinar antes de chegar.',
        atencao: (FICHA_DA_AGENDA.ligada
            ? 'Sai sozinha para todo horário Confirmado de cliente que está em Clientes, também os que você marcou na agenda.'
            : 'Sai sozinha só para horário marcado pela IARA no WhatsApp ou pela própria cliente no link de agendamento, e já Confirmado. Se foi você quem marcou na agenda, ela não sai: abra Ficha de Anamnese no menu e envie por lá.')
            + '\nSe você já mandou por "Enviar pela IARA", ou se a cliente já respondeu, não sai de novo. Link copiado não conta como enviado.',
        aviso: 'Se mudar o tempo, confira se o texto da mensagem combina.',
    },
    'lembrete_dia': {
        nome: 'Lembrete do horário ⏰',
        descricao: 'Lembra a hora marcada e manda o mapa para chegar. Sai uma vez só para cada horário.',
    },
    'pos_24h': {
        nome: 'Como ficou? + avaliação no Google ⭐',
        descricao: 'Pergunta se deu tudo certo e pede a avaliação no Google.',
    },
    'retorno_30d': {
        nome: 'Hora do retorno 🔄',
        descricao: 'Avisa que está na hora do retoque ou da manutenção. Dá para escolher em quais procedimentos.',
        aviso: 'Se mudar o tempo, confira se o texto da mensagem combina.',
    },
    'pos_3meses': {
        nome: 'Acompanhar o resultado 💜',
        descricao: 'Pergunta como está o resultado depois de um tempo.',
        aviso: 'Se mudar o tempo, confira se o texto da mensagem combina.',
    },
    'pos_6meses': {
        nome: 'Convite para voltar 🌟',
        descricao: 'Convida para renovar o procedimento ou marcar outro.',
        aviso: 'Se mudar o tempo, confira se o texto da mensagem combina.',
    }
}

// O que a cliente vê no lugar de cada código do texto.
const TROCAS: Record<string, string> = {
    '{nome_cliente}': 'o primeiro nome da cliente',
    '{dia}': 'o dia marcado: "hoje", "amanhã" ou a data',
    '{horario}': 'a hora marcada',
    '{endereco_clinica}': 'o endereço da clínica',
    '{link_maps}': 'o link do mapa para chegar',
    '{link_anamnese}': 'o link da ficha dela',
    '{link_avaliacao_google}': 'o link da sua clínica no Google, para ela dar a nota',
}
const CODIGOS: Record<string, string[]> = {
    anamnese_24h: ['{link_anamnese}', '{dia}', '{horario}'],
    lembrete_dia: ['{dia}', '{horario}', '{endereco_clinica}', '{link_maps}'],
    pos_24h: ['{link_avaliacao_google}'],
}
/** As outras que saem sozinhas: o que é, quando sai e onde se muda. As duas primeiras ligam e desligam aqui mesmo. */
const OUTRAS: Record<Automatica['chave'], { nome: string; quando: string; onde?: string; tela?: string }> = {
    vespera: { nome: 'Lembrete um dia antes', quando: 'De manhã, na véspera do horário. Se o Lembrete do horário aqui de cima sai dias antes, ele toma o lugar deste.' },
    duasHoras: { nome: 'Lembrete duas horas antes', quando: 'Perto de duas horas antes do horário.' },
    satisfacao: { nome: 'Como foi o seu atendimento?', quando: 'No dia seguinte de um horário Confirmado, pede uma nota.', onde: '/satisfacao', tela: 'Satisfação' },
    conversou: { nome: 'Convite para quem conversou e não marcou', quando: 'Um dia depois da última conversa, uma vez só.', onde: '/habilidades/atendimento', tela: 'Atendimento' },
    expediente: { nome: 'Bom dia e até amanhã', quando: 'Quando a clínica abre e quando fecha, para quem conversou há pouco.', onde: '/habilidades/atendimento', tela: 'Atendimento' },
    aniversario: { nome: 'Parabéns de aniversário', quando: 'No aniversário, e os lembretes do presente se você ligou.', onde: '/contatos', tela: 'Contatos' },
    sumidas: { nome: 'Convite para quem sumiu', quando: 'Para quem não fala com a clínica há 30 dias ou mais, até 10 por dia.', onde: '/contatos', tela: 'Contatos' },
}
const SEM_LINK: Record<string, string> = {
    '{link_avaliacao_google}': 'Falta o link da sua clínica no Google. Enquanto faltar, esta mensagem sai sem o pedido de avaliação.',
    '{link_maps}': 'Falta o endereço ou o link do mapa da clínica. Enquanto faltar, esta mensagem sai sem o mapa.',
}

// Na ordem em que chegam para a cliente. Tipo que nada envia (o antigo código Pix) não aparece: ligar não fazia nada.
const ORDEM = Object.keys(MENSAGENS)
/** "sexta-feira, 8 de janeiro": um horário de exemplo daqui a uma semana, para a mensagem dizer em que dia sai. */
const diaDeExemplo = (locale: string, menos = 0) => new Date(Date.now() + (7 - menos) * 86_400_000).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
const ordenar = (l: FollowUpConfig[]) => l.filter(c => MENSAGENS[c.tipo]).sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo))

/** "Amanhã" com 1 dia antes: certo para quase todas, errado para quem marca em cima da hora. */
const mesmoDiaRecebe = (palavra: string, dias: number) => dias === 1 && !/^(hoje|hoy|today)$/i.test(palavra)

/** Os cuidados depois não vão por WhatsApp: a cliente lê no aplicativo. Ficam aqui, na ordem em que ela recebe, e se escrevem no procedimento. */
function CuidadosDepois({ procedimentos, noAplicativo }: { procedimentos: Procedimento[]; noAplicativo: boolean }) {
    const { t } = useT()
    const com = procedimentos.filter(p => p.posProcedimento?.trim()), falta = procedimentos.length - com.length
    return (
        <div data-cuidados-depois className="glass-card p-5 space-y-3">
            <div>
                <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-bold text-sm text-principal dark:text-white">{t('Cuidados depois do procedimento 🌿')}</h3>
                    <span className={`badge text-[9px] py-0.5 ${com.length && noAplicativo ? 'badge-success' : 'bg-gray-100 text-apagado dark:bg-white/5'}`}>{t(!com.length ? 'Falta escrever' : noAplicativo ? 'Ligada' : 'Desligada')}</span>
                </div>
                <p className="text-[12px] text-secundario leading-relaxed"><Negrito>{t('A cliente lê no aplicativo, na página do horário dela, **assim que você marca o atendimento como Realizado**. Não vai por WhatsApp: ela abre pelo link do horário.')}</Negrito></p>
                {falta > 0 && <p role="alert" data-cuidados-faltam={falta} className="text-[14px] font-semibold text-principal mt-1.5">{t(falta === 1 ? 'Falta escrever os cuidados de 1 serviço. Enquanto faltar, a cliente dele não recebe nada depois.' : 'Falta escrever os cuidados de {n} serviços. Enquanto faltar, a cliente deles não recebe nada depois.', { n: falta })}</p>}
                {!noAplicativo && <p role="alert" className="text-[12px] text-principal mt-1.5">{t('Os cuidados estão escondidos no aplicativo.')} <Link href="/aplicativo" className="font-bold text-destaque-texto underline">{t('Mostrar, em O que aparece')}</Link></p>}
            </div>
            {procedimentos.length === 0 ? <p className="text-[12px] text-secundario">{t('Nenhum procedimento cadastrado ainda.')}</p> : (
                <ul className="space-y-2">
                    {procedimentos.map(p => (
                        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl" style={{ border: '1px solid var(--border-default)' }}>
                            <div className="flex-1 min-w-[180px]">
                                <p className="text-[13px] font-semibold text-principal">{p.nome}</p>
                                <p className="text-[12px] text-secundario line-clamp-2 whitespace-pre-line">{p.posProcedimento?.trim() || t('Falta escrever: a cliente não vê nada.')}</p>
                            </div>
                            <Link href={`/aplicativo?aba=procedimentos#proc-${p.id}`} className="text-[13px] font-bold text-destaque-texto underline min-h-[44px] flex items-center">{t(p.posProcedimento?.trim() ? 'Editar' : 'Escrever')}</Link>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

const TODOS_OS_LEMBRETES = { vespera: true, duasHoras: true }

/** O que a cliente recebe de lembrete, somando o desta tela e os dois da agenda. */
function OQueSai({ sai, recebe, semConfirmar, aprova, vazio }: { sai: boolean; recebe: ReturnType<typeof lembretesQueSaem>; semConfirmar: ReturnType<typeof lembretesQueSaem>; aprova: boolean; vazio: boolean }) {
    const { t } = useT()
    return <>
        <p><strong>{t(sai ? 'Lembretes que a cliente com horário Confirmado recebe:' : 'Lembretes que cada cliente recebe:')} {recebe.length || t('nenhum')}</strong></p>
        {recebe.length > 0 && <ul className="list-disc pl-5">{recebe.map(r => <li key={r.frase}>{t(r.frase, { n: r.n ?? '', h: r.h ?? '' })}</li>)}</ul>}
        {sai && <p>{semConfirmar.length ? t('Este aqui só sai para horário Confirmado. Quem ainda não está Confirmada recebe: {lista}.', { lista: semConfirmar.map(r => t(r.frase)).join('; ') }) : t('Este aqui só sai para horário Confirmado. Quem ainda não está Confirmada não recebe nenhum lembrete.')}</p>}
        {aprova && semConfirmar.length > 0 && <p>{t('Pedido do aplicativo que você ainda não aprovou não recebe lembrete.')}</p>}
        {vazio && <p>{t('Este aqui não sai: sem o link, o texto dele fica vazio.')}</p>}
    </>
}

export default function FollowUpPage() {
    const { t, locale } = useT()
    const [configs, setConfigs] = useState<FollowUpConfig[]>([])
    const [outras, setOutras] = useState<Automatica[]>([]), [mudando, setMudando] = useState(''), [recado, setRecado] = useState<{ texto: string; ruim?: boolean } | null>(null)
    const [pendencias, setPendencias] = useState(false)
    useEffect(() => { const x = setTimeout(() => setPendencias(true), 5000); return () => clearTimeout(x) }, []) // pendência que demora não esconde a tela
    const [salvo, setSalvo] = useState('')
    const router = useRouter()
    const mudou = configs.length > 0 && JSON.stringify(configs) !== salvo
    useAvisarAoSair(mudou, t('Você mudou as mensagens e ainda não salvou. Sair e perder o que mudou?'), router.push)
    const [procedimentos, setProcedimentos] = useState<Procedimento[]>([])
    const [nivelPlano, setNivelPlano] = useState(1)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [erro, setErro] = useState('')
    const [whatsapp, setWhatsapp] = useState('ligado')
    const [links, setLinks] = useState<Record<string, boolean>>({})
    // Os lembretes da tela Aplicativo são outros dois: lembretesQueSaem diz quais chegam.
    const [cuidadosNoAplicativo, setCuidadosNoAplicativo] = useState(true)
    const [outros, setOutros] = useState<{ vespera?: boolean; duasHoras?: boolean; aprova?: boolean }>({})

    // O relógio da clínica não é o do país dela: a hora de tudo o que sai fica errada.
    const [fuso, setFuso] = useState<FusoEstranho | null>(null)
    const [novoFuso, setNovoFuso] = useState('')
    const [trocandoFuso, setTrocandoFuso] = useState(false)
    // Como estava antes de ela mexer, para comparar.
    const gravadas: FollowUpConfig[] = salvo ? JSON.parse(salvo) : []

    // Upgrade modal
    const [showUpgradeModal, setShowUpgradeModal] = useState(false)

    /** `calada` = depois de salvar: sem trocar a tela pelo girador, que a jogava para o topo. */
    const loadData = async (calada = false) => {
        if (!calada) setLoading(true)
        setErro('')
        try {
            const [resFollow, resProcs] = await Promise.all([
                fetch('/api/follow-up'),
                fetch('/api/procedimentos')
            ])
            if (!resFollow.ok) throw new Error(`o acompanhamento respondeu ${resFollow.status}`)
            const dataFollow = await resFollow.json()
            const dataProcs = resProcs.ok ? await resProcs.json() : null
            if (!resProcs.ok) setErro('Não consegui carregar os procedimentos. A lista de quais procedimentos avisam pode aparecer vazia.')

            setWhatsapp(dataFollow.whatsapp || 'ligado')
            setLinks(dataFollow.links || {})
            setOutros(dataFollow.lembretesDoAplicativo || {})
            setOutras(dataFollow.outras || [])
            setCuidadosNoAplicativo(dataFollow.cuidadosNoAplicativo !== false)
            setFuso(dataFollow.fuso || null)
            setNovoFuso(dataFollow.fuso?.opcoes[0]?.fuso || '')
            if (dataFollow.configs) {
                const lista = ordenar(dataFollow.configs)
                setConfigs(lista)
                setSalvo(JSON.stringify(lista))
            }
            if (dataFollow.nivelPlano) setNivelPlano(dataFollow.nivelPlano)
            if (Array.isArray(dataProcs)) setProcedimentos(dataProcs)
        } catch (err) {
            console.error('Erro ao carregar dados:', err)
            setErro('Não consegui carregar as mensagens. Recarregue a página.')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadData()
    }, [])

    const diasDe = (n: number) => n === 0 ? t('no próprio dia') : t(n === 1 ? '{n} dia antes' : '{n} dias antes', { n })

    /** Os dois lembretes da agenda: gravam na hora, sem o botão Salvar. */
    const ligarLembrete = async (chave: 'vespera' | 'duasHoras', ligada: boolean) => {
        setMudando(chave); setRecado(null)
        try {
            const res = await fetch('/api/aplicativo', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lembretes: { [chave]: ligada } }) })
            if (!res.ok) { setRecado({ texto: (await res.json().catch(() => ({}))).error || 'Não consegui mudar agora. Tente de novo.', ruim: true }); setMudando(''); return }
            setOutras(l => l.map(o => o.chave === chave ? { ...o, ligada } : o)); setOutros(o => ({ ...o, [chave]: ligada }))
            setRecado({ texto: ligada ? 'Ligado.' : 'Desligado.' })
        } catch (err) { console.error('[Acompanhamento] lembrete:', err); setRecado({ texto: 'Não consegui mudar agora. Tente de novo.', ruim: true }) }
        setMudando('')
    }

    const handleToggle = (tipo: string) => {
        if (nivelPlano < 2) {
            setShowUpgradeModal(true)
            return
        }

        setConfigs(prev => 
            prev.map(c => c.tipo === tipo ? { ...c, ativo: !c.ativo } : c)
        )
    }

    const handleMessageChange = (tipo: string, msg: string) => {
        if (nivelPlano < 2) return
        setConfigs(prev => 
            prev.map(c => c.tipo === tipo ? { ...c, mensagem: msg } : c)
        )
    }

    const handleTempo = (tipo: string, tempo: number) => {
        if (nivelPlano < 2) return
        setConfigs(prev => 
            prev.map(c => c.tipo === tipo ? { ...c, [TEMPOS[tipo].jeito === 'dias-depois' ? 'diasDelay' : 'horasDelay']: tempo } : c)
        )
    }

    /** A hora das mensagens de depois. Mora no campo que o tempo dela não usa (horaDeSair). */
    const handleHora = (tipo: string, hora: number | null) => {
        if (nivelPlano < 2) return
        setConfigs(prev => prev.map(c => c.tipo === tipo ? { ...c, [TEMPOS[tipo].jeito === 'dias-depois' ? 'horasDelay' : 'diasDelay']: hora } : c))
    }

    /** Dias antes do lembrete. O texto pronto acompanha; o que ela escreveu fica, e a tela avisa se não combinar. */
    const handleDias = (tipo: string, dias: number) => {
        if (nivelPlano < 2) return
        setConfigs(prev => prev.map(c => c.tipo === tipo ? { ...c, diasDelay: dias || null, mensagem: lembreteDoPrazo(c.mensagem, dias) } : c))
    }

    const handleProcToggle = (tipo: string, procId: number) => {
        if (nivelPlano < 2) return
        setConfigs(prev => 
            prev.map(c => {
                if (c.tipo !== tipo) return c
                const ids = c.procedimentoIds || []
                const newIds = ids.includes(procId) ? ids.filter(id => id !== procId) : [...ids, procId]
                return { ...c, procedimentoIds: newIds }
            })
        )
    }

    const handleSave = async () => {
        if (nivelPlano < 2) {
            setShowUpgradeModal(true)
            return
        }

        const fora = configs.find(c => TEMPOS[c.tipo]?.jeito === 'dias-depois' && c.diasDelay !== null && !cabe(TEMPOS[c.tipo], c.diasDelay))
        if (fora) {
            alert(t('Em "{nome}", escolha de {min} a {max} dias.', { nome: t(MENSAGENS[fora.tipo].nome), min: TEMPOS[fora.tipo].min, max: TEMPOS[fora.tipo].max }))
            return
        }

        const semTexto = configs.find(c => c.ativo && !c.mensagem.trim())
        if (semTexto) { alert(t('Falta escrever o texto de "{nome}". Escreva ou desligue a mensagem: vazia ela não sai.', { nome: t(MENSAGENS[semTexto.tipo].nome) })); return }

        // "Hoje" em uma mensagem que sai dias antes engana a cliente: não salva sem perguntar.
        let vao = configs
        for (const c of configs) {
            if (TEMPOS[c.tipo].jeito !== 'hora-do-dia' || JSON.stringify(c) === JSON.stringify(gravadas.find(g => g.tipo === c.tipo))) continue
            const dias = diasAntes(c), palavra = diaErrado(c.mensagem, dias), quando = diasDe(dias)
            if (!palavra) continue
            const noMesmoDia = mesmoDiaRecebe(palavra, dias), v = { palavra, quando, etiqueta: etiqueta('{dia}', t) }
            if (await confirmar(t(noMesmoDia
                ? 'O texto do lembrete diz "{palavra}", mas quem marcar no mesmo dia recebe nesse dia. Trocar "{palavra}" por {etiqueta}? A IARA põe o dia certo na hora de mandar.'
                : 'O texto do lembrete diz "{palavra}", mas ele sai {quando}. Trocar "{palavra}" por {etiqueta}? A IARA põe o dia certo na hora de mandar.', v), { sim: t('Trocar e salvar'), nao: t('Não trocar') })) {
                vao = vao.map(m => m.tipo === c.tipo ? { ...m, mensagem: comDiaCerto(m.mensagem, dias) } : m)
            } else if (!(await confirmar(t(noMesmoDia
                ? 'Salvar assim mesmo? Para quem marcar no mesmo dia, a IARA escreve "hoje" no lugar de "{palavra}".'
                : 'Salvar assim mesmo? A cliente vai ler "{palavra}" em uma mensagem que sai {quando}.', v), { sim: t('Salvar assim'), nao: t('Voltar') }))) return
        }
        setConfigs(vao)

        setSaving(true)
        try {
            const res = await fetch('/api/follow-up', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ configs: vao })
            })

            if (res.ok) {
                setSalvo(JSON.stringify(vao))
                alert(t('Salvo.'))
                loadData(true)
            } else {
                const d = await res.json().catch(() => null)
                alert(t(d?.error || 'Não consegui salvar. Tente de novo.'))
            }
        } catch {
            alert(t('Sem conexão: não salvei. Tente de novo.'))
        } finally {
            setSaving(false)
        }
    }

    const trocarFuso = async () => {
        const para = fuso?.opcoes.find(o => o.fuso === novoFuso)
        if (!para || !(await confirmar(t('Mudar o relógio da clínica para o horário de {cidade}, agora {hora}? Vale para a agenda, os lembretes e tudo o que a IARA manda.', { cidade: para.cidade, hora: para.hora }), { sim: t('Mudar'), nao: t('Voltar') }))) return
        setTrocandoFuso(true)
        try {
            const res = await fetch('/api/clinica', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ timezone: para.fuso }) })
            if (!res.ok) throw new Error(`a clínica respondeu ${res.status}`)
            setFuso(null)
            alert(t('Pronto, o relógio da clínica está no horário de {cidade}.', { cidade: para.cidade }))
        } catch (err) {
            console.error('Erro ao trocar o fuso:', err)
            alert(t('Não consegui mudar o relógio. Tente de novo.'))
        } finally {
            setTrocandoFuso(false)
        }
    }

    return (
        <SomentePro
            nomeFeature={t('Acompanhamento automático')}
            descricao={t('A IARA acompanha sozinha depois do procedimento: pós de 24h, retorno de 30 dias, 3 e 6 meses.')}
            beneficios={[
                t('Pós-procedimento no tempo que você escolher'),
                t('Retornos de 30 dias, 3 e 6 meses'),
                t('Mensagens personalizadas por procedimento'),
                t('Pedido de avaliação no Google'),
                t('Resgate de quem sumiu'),
            ]}
        >
        <div className="space-y-8 max-w-4xl mx-auto animate-fade-in text-[11px]">
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-principal dark:text-white flex items-center gap-2">
                        <Clock className="text-destaque-texto" />
                        {t('Acompanhamento 🔄')}
                    </h1>
                    <p className="text-xs text-secundario mt-1">
                        {t('A IARA manda estas mensagens sozinha no WhatsApp, antes e depois de cada atendimento. Você escolhe quais, quando e com que texto.')}
                    </p>
                </div>
                
                {nivelPlano < 2 && (
                    <div className="px-3.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-amber-600 dark:text-amber-500 font-semibold animate-pulse-soft">
                        <Crown size={14} />
                        <span>{t('Visualização Limitada (Upgrade Necessário)')}</span>
                    </div>
                )}
            </div>

            {erro && <p role="alert" className="glass-card p-4 text-xs text-principal">{t(erro)}</p>}

            {!loading && whatsapp !== 'ligado' && (
                <p role="alert" className="glass-card p-4 text-xs text-principal">
                    {whatsapp === 'oficial'
                        ? t('O seu número é o oficial da Meta, e por ele estas mensagens automáticas ainda não saem.')
                        : <>{t('O seu WhatsApp está desconectado: nenhuma destas mensagens sai até você conectar.')} <Link href="/instancias" className="font-bold text-destaque-texto underline">{t('Conectar agora')}</Link></>}
                </p>
            )}

            {!loading && fuso && (
                <div role="alert" data-fuso className="p-4 rounded-2xl text-[13px] text-principal space-y-3" style={{ border: '1px solid #F59E0B88', backgroundColor: '#F59E0B1A' }}>
                    <p><Negrito>{t(fuso.peloWhatsapp ? 'O relógio da sua clínica marca **{hora}**, mas o WhatsApp dela é de um número que fica **{onde}**.' : 'O relógio da sua clínica marca **{hora}**, mas ela fica **{onde}**.', { hora: fuso.agora, onde: fuso.onde })}</Negrito></p>
                    <p data-fuso-vale><Negrito>{t(fuso.vale.doPais
                        ? 'As mensagens desta tela e o lembrete de duas horas antes já saem pelo horário de **{cidade}**, agora **{hora}**. A agenda e o resto só acertam quando você corrigir o relógio.'
                        : 'Como não tenho certeza de qual é o certo, as mensagens saem pelo horário de **{cidade}**, agora **{hora}**. O lembrete que poderia chegar depois da hora da consulta não sai. Escolha o seu horário e corrija.', { cidade: fuso.vale.cidade, hora: fuso.vale.hora })}</Negrito></p>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <select aria-label={t('Que horas são na clínica agora')} value={novoFuso} onChange={e => setNovoFuso(e.target.value)} className="input-field py-2.5 px-3 w-full sm:w-72">
                            {fuso.opcoes.map(o => <option key={o.fuso} value={o.fuso}>{t('{hora}, horário de {cidade}', { hora: o.hora, cidade: o.cidade })}</option>)}
                        </select>
                        <button onClick={trocarFuso} disabled={trocandoFuso} className="btn-primary py-2.5 px-4 disabled:opacity-50">{t('Corrigir o relógio')}</button>
                    </div>
                </div>
            )}

            {recado && <Faixa key={recado.texto} ruim={recado.ruim} data-recado-lembrete aoFechar={() => setRecado(null)}>{t(recado.texto)}</Faixa>}
            {/* Ela lê as pendências por conta própria: a tela só aparece quando as duas chegaram, para nada descer debaixo do dedo. */}
            <div style={loading || !pendencias ? { display: 'none' } : undefined}><PendenciasDaAgenda doAcompanhamento aoCarregar={() => setPendencias(true)} /></div>

            {loading || !pendencias ? (
                <div className="flex flex-col items-center justify-center py-16">
                    <div className="w-10 h-10 border-4 border-destaque border-t-transparent rounded-full animate-spin mb-4" />
                    <p className="text-xs text-secundario">{t('Carregando as mensagens...')}</p>
                </div>
            ) : configs.length > 0 && (
                <div className="space-y-5">
                    <div className="glass-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-secundario leading-relaxed">
                            <Negrito>{t('As mensagens de **antes** saem para atendimento **Confirmado** na agenda. As de **depois**, para atendimento que você marcou como **Realizado**. De madrugada nenhuma sai.')}</Negrito> <a href="#outras" className="font-bold text-destaque-texto underline">{t('Mais {n} saem sozinhas: veja no fim da página', { n: outras.length })}</a>.
                        </p>
                        <p className="whitespace-nowrap text-principal"><strong data-ligadas className="text-lg text-destaque-texto">{configs.filter(c => c.ativo).length + outras.filter(o => o.ligada).length}</strong> {t('de {n} ligadas', { n: configs.length + outras.length })}</p>
                    </div>

                    {/* Cards */}
                    <div className="space-y-4">
                        {configs.map(c => {
                            const info = MENSAGENS[c.tipo], era = gravadas.find(g => g.tipo === c.tipo), tempo = TEMPOS[c.tipo], agora = quantoTempo(c)
                            const lembrete = tempo.jeito === 'hora-do-dia', dias = diasAntes(c), errado = lembrete && diaErrado(c.mensagem, dias)
                            const link = (codigo: string) => links[codigo] === false ? '' : 'https://x.y', vazio = lembrete && !comOsLinks(c.mensagem, link('{link_maps}'), link('{link_avaliacao_google}')).trim()
                            const sai1 = lembrete && c.ativo && !vazio, recebe = lembrete ? lembretesQueSaem({ ...c, ativo: sai1 }, outros) : [], semConfirmar = lembretesQueSaem(null, outros)
                            const depois = tempo.jeito.endsWith('depois'), sai = horaDeSair(c), escolheHora = depois && (tempo.jeito === 'dias-depois' || agora % 24 === 0)
                            const isLocked = nivelPlano < 2
                            const isSelected = c.ativo

                            return (
                                <Fragment key={c.id}>
                                {c.tipo === 'pos_24h' && <CuidadosDepois procedimentos={procedimentos} noAplicativo={cuidadosNoAplicativo} />}
                                <div 
                                    className={`glass-card p-5 transition-all duration-300 ${isSelected ? '' : 'opacity-65 bg-suave/10'}`}
                                >
                                    <div>
                                        <div className="space-y-3.5">
                                            {/* Título e chave na mesma linha; o resto do cartão usa a largura toda */}
                                            <div className="flex items-start justify-between gap-4">
                                                <div>
                                                <div className="flex items-center gap-2 mb-1">
                                                    <h3 className="font-bold text-sm text-principal dark:text-white">{t(info.nome)}</h3>
                                                    <span className={`badge text-[9px] py-0.5 min-w-[6rem] justify-center ${isSelected ? 'badge-success' : 'bg-gray-100 text-apagado dark:bg-white/5'}`}>
                                                        {t(isSelected ? 'Ligada' : 'Desligada')}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-apagado leading-relaxed">{t(info.descricao)}</p>
                                                </div>
                                                <button 
                                                    onClick={() => handleToggle(c.tipo)} 
                                                    role="switch" aria-checked={c.ativo} aria-label={t(info.nome)}
                                                    className="flex-shrink-0 cursor-pointer p-1"
                                                >
                                                    {c.ativo ? (
                                                        <ToggleRight size={38} className="text-green-500" />
                                                    ) : (
                                                        <ToggleLeft size={38} className="text-gray-300 dark:text-white/10" />
                                                    )}
                                                </button>
                                            </div>

                                            {/* Quando sai */}
                                            <div className={`grid grid-cols-1 ${c.tipo === 'retorno_30d' ? 'md:grid-cols-2' : ''} gap-4 p-3.5 rounded-2xl border`} style={{ borderColor: 'var(--border-default)' }}>
                                                <div>
                                                    <label htmlFor={`tempo-${c.tipo}`} className="block text-apagado font-bold mb-1.5">{t('Quando mandar')}</label>
                                                    {lembrete && (
                                                        <select id={`dias-${c.tipo}`} aria-label={t('Em que dia')} value={dias} disabled={isLocked} onChange={e => handleDias(c.tipo, Number(e.target.value))} className="input-field py-2 px-3 w-full sm:w-44 mb-2 sm:mb-0 sm:mr-2">
                                                            {Array.from({ length: MAIS_CEDO + 1 }, (_, d) => <option key={d} value={d}>{d === 0 ? t('No próprio dia') : diasDe(d)}</option>)}
                                                        </select>
                                                    )}
                                                    {tempo.opcoes ? (
                                                        <select aria-label={lembrete ? t('A que horas') : undefined} id={`tempo-${c.tipo}`} value={agora} disabled={isLocked} onChange={e => handleTempo(c.tipo, Number(e.target.value))} className={`input-field py-2 px-3 w-full ${lembrete ? 'sm:w-32' : 'sm:w-72'}`}>
                                                            {[...new Set([...tempo.opcoes, agora])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{tempoPorExtenso(tempo, n, t)}</option>)}
                                                        </select>
                                                    ) : (
                                                        <div className="flex items-center gap-2">
                                                            <input id={`tempo-${c.tipo}`} type="number" inputMode="numeric" min={tempo.min} max={tempo.max} value={c.diasDelay === null ? agora : c.diasDelay || ''} disabled={isLocked}
                                                                onChange={e => handleTempo(c.tipo, Math.floor(Number(e.target.value)))} className="input-field py-2 px-3 w-24 text-center" />
                                                            <span className="text-secundario">{t('dias depois do atendimento')}</span>
                                                        </div>
                                                    )}
                                                    {escolheHora && (
                                                        <select id={`hora-${c.tipo}`} aria-label={t('A que horas')} value={sai ?? (tempo.jeito === 'dias-depois' ? 8 : '')} disabled={isLocked} onChange={e => handleHora(c.tipo, e.target.value ? Number(e.target.value) : null)} className="input-field py-2 px-3 w-full sm:w-72 mt-2">
                                                            {tempo.jeito === 'horas-depois' && <option value="">{t('Quando o atendimento acabou')}</option>}
                                                            {HORAS_DE_SAIR.map(h => <option key={h} value={h}>{t('Às {n}h', { n: h })}</option>)}
                                                        </select>
                                                    )}
                                                    {depois && !escolheHora && <p className="text-[11px] text-secundario mt-1.5">{t('Ela sai assim que esse tempo passar, entre 8h e 21h. Para escolher a hora, use 1 dia ou mais.')}</p>}
                                                    {tempo.jeito.endsWith('depois') && <p className="text-[11px] text-secundario mt-1.5"><Negrito>{t('Para ela sair, marque o atendimento como **Realizado** na agenda em até **{n} dias** depois dele. Passou disso, ela não sai.', { n: diasParaMarcar(tempo, agora) })}</Negrito></p>}
                                                    {tempo.jeito.endsWith('depois') && era?.ativo && agora < quantoTempo(era) && <p data-prazo-novo className="text-[11px] text-secundario mt-1.5"><Negrito>{t('Quem já passou de **{novo}** recebe no prazo de antes, **{antigo}**. Assim ninguém fica sem, e não saem todas de uma vez.', { novo: tempoPorExtenso(tempo, agora, t), antigo: tempoPorExtenso(tempo, quantoTempo(era), t) })}</Negrito></p>}
                                                    {info.atencao && <p className="text-[11px] text-secundario mt-1.5">{info.atencao.split('\n').map(x => t(x)).join(' ')}</p>}
                                                    {lembrete && <p className="text-[11px] text-secundario mt-1.5">{t(dias
                                                        ? 'Quem marcar depois desse prazo recebe mais perto do dia, assim que o horário for Confirmado.'
                                                        : 'Quem é atendida antes dessa hora recebe 2 horas antes, a partir das 6h.')}</p>}
                                                    {lembrete && <p data-dia-que-sai className="text-[12px] text-principal mt-1.5"><Negrito>{t('Exemplo: para um horário de **{dia}**, às 15h, este lembrete sai **{sai}**, às {h}h.', { dia: diaDeExemplo(locale), sai: dias ? diaDeExemplo(locale, dias) : t('no mesmo dia'), h: agora })}</Negrito></p>}
                                                    {lembrete && (
                                                        <div data-lembretes-que-saem className="text-[12px] text-principal mt-2 p-3 rounded-xl space-y-1" style={{ border: '1px solid var(--border-default)' }}>
                                                            {/* Por baixo, invisível, o texto mais comprido: ligar um lembrete não empurra o resto da tela. */}
                                                            <div className="grid [&>*]:[grid-area:1/1]">
                                                                <div aria-hidden className="invisible space-y-1"><OQueSai {...{ sai: true, recebe: lembretesQueSaem({ ...c, ativo: true }, TODOS_OS_LEMBRETES), semConfirmar: lembretesQueSaem(null, TODOS_OS_LEMBRETES), aprova: !!outros.aprova, vazio: false }} /></div>
                                                                <div className="space-y-1"><OQueSai {...{ sai: sai1, recebe, semConfirmar, aprova: !!outros.aprova, vazio: c.ativo && vazio }} /></div>
                                                            </div>
                                                            <p>{t('Os de um dia antes e de duas horas antes se ligam e desligam no fim desta página, em')} <a href="#outras" className="font-bold text-destaque-texto underline">{t('Outras mensagens que saem sozinhas')}</a>.</p>
                                                        </div>
                                                    )}
                                                    {info.aviso && <p className="text-[10px] text-apagado mt-1.5">{t(info.aviso)}</p>}
                                                </div>

                                                {c.tipo === 'retorno_30d' && (
                                                    <div>
                                                        <label className="block text-apagado font-bold mb-1.5">{t('Em quais procedimentos? (nenhum marcado = todos)')}</label>
                                                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                                                            {procedimentos.length === 0 ? (
                                                                <span className="text-[10px] text-apagado italic">{t('Cadastre procedimentos na aba Serviços')}</span>
                                                            ) : (
                                                                procedimentos.map(p => {
                                                                    const pSelected = c.procedimentoIds?.includes(p.id)
                                                                    return (
                                                                        <button
                                                                            key={p.id}
                                                                            type="button"
                                                                            disabled={isLocked}
                                                                            onClick={() => handleProcToggle(c.tipo, p.id)}
                                                                            className={`px-2 py-1 rounded text-[9px] font-semibold border cursor-pointer ${
                                                                                pSelected 
                                                                                    ? 'bg-destaque-fundo border-destaque text-white' 
                                                                                    : 'bg-white dark:bg-white/5 border-gray-200 dark:border-white/5 text-apagado hover:opacity-85'
                                                                            }`}
                                                                        >
                                                                            {p.nome}
                                                                        </button>
                                                                    )
                                                                })
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Customização de texto */}
                                            <div>
                                                <div className="flex items-center gap-1 text-[10px] text-apagado mb-1.5">
                                                    <MessageSquare size={12} className="text-destaque-texto" />
                                                    <span className="font-bold uppercase tracking-wider">{t('Texto da mensagem')}</span>
                                                </div>
                                                <TextoComEtiquetas valor={c.mensagem} codigos={['{nome_cliente}', ...(CODIGOS[c.tipo] || [])]} disabled={isLocked} rows={6} rotulo={t('Texto de {nome}', { nome: t(info.nome) })}
                                                    aoMudar={texto => handleMessageChange(c.tipo, texto)} className="input-field text-[13px] leading-relaxed" />
                                                    {errado && (
                                                        <p role="alert" data-dia-errado className="mt-2 p-3 rounded-xl text-[12px] text-principal" style={{ border: '1px solid #F59E0B88', backgroundColor: '#F59E0B1A' }}>
                                                            <Negrito>{t(mesmoDiaRecebe(errado, dias) ? 'O seu texto diz **"{palavra}"**, mas quem marcar no mesmo dia recebe nesse dia. Troque essa palavra por **{etiqueta}** e a IARA põe o dia certo.' : 'O seu texto diz **"{palavra}"**, mas a mensagem sai {quando}. Troque essa palavra por **{etiqueta}** e a IARA põe o dia certo.', { palavra: errado, quando: diasDe(dias), etiqueta: etiqueta('{dia}', t) })}</Negrito>
                                                        </p>
                                                    )}

                                                <div className="mt-2 text-[11px] text-secundario leading-relaxed">
                                                    <AlturaFirme className="mb-1.5">{prontoNaLingua(c.mensagem, 'pt')
                                                        ? <p data-pronto>{t('Este é o texto pronto. A cliente recebe em português, espanhol ou inglês, na língua dela. Se você mudar o texto, ele vai para todas como você escrever.')}</p>
                                                        : <p>{t('Este texto vai para todas as clientes como está escrito aqui, sem tradução.')}</p>}</AlturaFirme>
                                                    <p>{t('O que cada etiqueta vira:')}</p>
                                                    <ul data-trocas className="mt-1 space-y-1">
                                                        {['{nome_cliente}', ...(CODIGOS[c.tipo] || [])].map(codigo => (
                                                            <li key={codigo}><strong>{etiqueta(codigo, t)}</strong>: {t(TROCAS[codigo])}</li>
                                                        ))}
                                                    </ul>
                                                    {(CODIGOS[c.tipo] || []).filter(codigo => links[codigo] === false && c.mensagem.includes(codigo)).map(codigo => (
                                                        <p key={codigo} role="alert" data-sem-link className="mt-2 p-3 rounded-xl text-[12px] text-principal" style={{ border: '1px solid #F59E0B88', backgroundColor: '#F59E0B1A' }}>
                                                            {t(SEM_LINK[codigo])} <Link href="/configuracoes" className="font-bold text-destaque-texto underline">{t('Preencher o campo Link do Google Maps, em Configurar IARA')}</Link>
                                                        </p>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                </Fragment>
                            )
                        })}
                    </div>

                    <section id="outras" data-outras className="glass-card p-5 space-y-3 scroll-mt-24">
                        <h2 className="font-bold text-sm text-principal dark:text-white">{t('Outras mensagens que saem sozinhas')}</h2>
                        <ul className="space-y-2">{outras.map(({ chave, ligada }) => { const o = OUTRAS[chave]; return (
                            <li key={chave} data-outra={chave} data-ligada={ligada} className="flex items-center justify-between gap-3 p-3 rounded-xl" style={{ border: '1px solid var(--border-default)' }}>
                                <div className="min-w-0">
                                    <p className="text-[13px] font-semibold text-principal">{t(o.nome)} <span className={`badge text-[10px] py-0.5 min-w-[6rem] justify-center ${ligada ? 'badge-success' : 'bg-gray-100 text-apagado dark:bg-white/5'}`}>{t(ligada ? 'Ligada' : 'Desligada')}</span></p>
                                    <p className="text-[12px] text-secundario">{t(o.quando)}</p>
                                </div>
                                {chave === 'vespera' || chave === 'duasHoras'
                                    ? <button type="button" role="switch" aria-checked={ligada} aria-label={t(o.nome)} disabled={!!mudando} onClick={() => ligarLembrete(chave, !ligada)} className="flex-shrink-0 cursor-pointer p-1 min-h-[44px]">{ligada ? <ToggleRight size={38} className="text-green-500" /> : <ToggleLeft size={38} className="text-gray-300 dark:text-white/10" />}</button>
                                    : <Link href={o.onde!} className="flex-shrink-0 text-[13px] font-bold text-destaque-texto underline min-h-[44px] flex items-center">{t('Mudar em {tela}', { tela: t(o.tela!) })}</Link>}
                            </li>
                        ) })}</ul>
                        <p className="text-[12px] text-secundario">{t('Na hora em que acontece, a cliente também recebe o aviso de horário marcado, mudado ou cancelado, e o retorno com data que você escreveu na ficha dela. Esses não entram na conta.')}</p>
                    </section>

                    {/* Salvar: com mudança por salvar, fica sempre à vista. */}
                    <div className={`sticky bottom-3 z-20 rounded-2xl p-3 space-y-2 border ${mudou ? 'shadow-lg backdrop-blur-md' : ''}`}
                        style={{ borderColor: mudou ? 'var(--border-default)' : 'transparent', backgroundColor: mudou ? 'var(--bg-card)' : 'transparent' }}>
                    <p role="status" className="text-xs text-principal min-h-[16px]">{mudou ? t('Você mudou as mensagens e ainda não salvou.') : ''}</p>
                    <button 
                        onClick={handleSave} 
                        disabled={saving}
                        className="btn-primary w-full py-3 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        {t('Salvar')}
                    </button>
                    </div>
                </div>
            )}

            {/* ====== MODAL DE UPGRADE PRO PREMIUM (PLANO 1 LOCK) ====== */}
            {showUpgradeModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-fade-in">
                    <div 
                        className="glass-card w-full max-w-md p-8 text-center relative overflow-hidden border border-amber-500/30"
                        style={{ boxShadow: '0 20px 50px color-mix(in srgb, var(--destaque) 15%, transparent)' }}
                    >
                        {/* Glow effect */}
                        <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-transparent via-destaque-fundo to-transparent animate-pulse" />

                        {/* Pulsing premium icon */}
                        <div className="w-16 h-16 mx-auto rounded-full bg-destaque/10 flex items-center justify-center mb-5 animate-bounce">
                            <Crown size={30} className="text-destaque-texto" />
                        </div>

                        <h2 className="text-lg font-bold text-principal dark:text-white mb-2">{t('Funcionalidade Exclusiva do Plano Pro ⚡')}</h2>
                        <p className="text-xs text-secundario leading-relaxed mb-6">
                            <Negrito>{t('O **acompanhamento automático** da IARA está disponível a partir do **Plano Pro**: lembretes, ficha de saúde e convites para voltar saem sozinhos.')}</Negrito>
                        </p>

                        {/* Comparativo simples */}
                        <div className="bg-forte/5 dark:bg-white/5 p-4 rounded-2xl mb-6 text-left space-y-2 border">
                            <div className="flex items-center gap-2 text-apagado">
                                <Check size={14} className="text-apagado" />
                                <span>{t('Plano Essencial: WhatsApp IA síncrono (texto e áudio)')}</span>
                            </div>
                            <div className="flex items-center gap-2 text-destaque-texto font-bold">
                                <Crown size={14} className="text-destaque-texto animate-pulse" />
                                <span>{t('Plano Pro: Réguas automáticas síncronas + mensagens do Instagram')}</span>
                            </div>
                        </div>

                        {/* CTA Buttons */}
                        <div className="flex flex-col gap-2">
                            <Link 
                                href="/plano"
                                className="w-full py-3 rounded-xl font-bold text-white text-xs flex items-center justify-center gap-1.5 transition-all hover:scale-[1.01]"
                                style={{
                                    background: 'linear-gradient(135deg, var(--destaque-fundo) 0%, var(--destaque-escuro) 100%)',
                                    boxShadow: '0 4px 20px color-mix(in srgb, var(--destaque) 30%, transparent)'
                                }}
                            >
                                {t('Fazer Upgrade Agora')} <ArrowRight size={13} />
                            </Link>
                            <button 
                                onClick={() => setShowUpgradeModal(false)}
                                className="btn-secondary py-2.5 text-xs"
                            >
                                {t('Continuar Navegando')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div></SomentePro>
    )
}
