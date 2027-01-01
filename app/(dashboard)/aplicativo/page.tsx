'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, FileText, Loader2, Play, Plus, Smartphone, Trash2 } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'
import { doCampo, EscolhaDeIdioma, TextoEmIdiomas, comCampo, soOCampo, velhasDoCampo } from '@/components/IdiomaDaPaciente'
import { conferir } from '@/lib/dentro'
import { mudarAgendamento } from '@/lib/agenda/gravar-perguntando'
import { linkNaLingua, LINGUAS, type Lingua, type Traducoes } from '@/lib/lingua'
import NomeParaCliente from '@/components/NomeParaCliente'
import PendenciasDaAgenda from '@/components/PendenciasDaAgenda'
import type { ConfigAplicativo } from '@/lib/aplicativo'
import { linguaDasClientes, nomeParaAsClientes } from '@/lib/nome-do-procedimento'
import { abrirLink, CopiarEAbrir, LINK_CRIADO } from '@/components/LinkDaCliente'
import Faixa, { AlturaFirme, LugaresGuardados } from '@/components/Faixa'
import { enderecoDoArquivo, MAX_LEGENDA, MAX_TRABALHOS, type Trabalho } from '@/lib/aplicativo-trabalhos'
import { irAoTopo } from '@/components/ComecaNoTopo'

type FaltaHorario = 'vazio' | 'ilegivel' | null
type Profissional = { id: string; faltaHorario: FaltaHorario; nome: string; foto: string; especialidade: string; experiencia: string; bio: string; atendimento: string; noAplicativo: boolean; link: string; linkSugerido: string; cor: string }
type Procedimento = { id: number; nome: string; sinal: number; duracao: number | null; noAplicativo: boolean; descricao: string; cuidadosAntes: string; posProcedimento: string; trabalhos: Trabalho[]; profissionais: string[]; traducoes: Traducoes }
type Dados = {
    idiomaClinica: string | null; pais: string | null; config: ConfigAplicativo; temEndereco: boolean; faltaHorario: FaltaHorario; whatsappClinica: string; whatsappLigado: boolean; antecedencia: string
    lembretes: { vespera: boolean; duasHoras: boolean }; marcados: number; moeda: string | null
    pedidos: { id: string; nome: string; procedimento: string; data: string; horario: string; profissional: string }[]
    profissionais: Profissional[]; procedimentos: Procedimento[]
}
type Aviso = { texto: string; ruim?: boolean } | null

const ABAS = ['Visão geral', 'Profissionais', 'Procedimentos', 'Horários', 'O que aparece', 'Mensagens'] as const
const borda = { border: '1px solid var(--border-default)' }
const fraca = { color: 'var(--text-muted)' }
const forte = { color: 'var(--text-primary)' }

async function chamar(url: string, opcoes?: RequestInit): Promise<{ ok: boolean; dados: any }> {
    try {
        const r = await fetch(url, opcoes)
        const dados = await r.json().catch(() => ({}))
        return { ok: r.ok, dados }
    } catch { return { ok: false, dados: { error: 'Sem conexão. Confira a internet e tente de novo.' } } }
}
const mandar = (method: string, corpo: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })

export default function ControleDoAplicativo() {
    const { t, locale } = useT()
    const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState('')
    const [aba, setAba] = useState<(typeof ABAS)[number]>('Visão geral')
    const [aviso, setAviso] = useState<Aviso>(null), [ocupado, setOcupado] = useState('')

    const buscar = useCallback(async () => {
        const r = await chamar('/api/aplicativo')
        if (r.ok) { setD(r.dados); setErro('') } else setErro(r.dados.error || 'Não consegui abrir o aplicativo agora')
    }, [])
    useEffect(() => { buscar(); window.addEventListener(LINK_CRIADO, buscar); return () => window.removeEventListener(LINK_CRIADO, buscar) }, [buscar])
    // As pendências chegam depois do resto: a tela só se mostra inteira, para nada empurrar o botão que ela já ia tocar.
    const [inteira, setInteira] = useState(false)
    useEffect(() => { const x = setTimeout(() => setInteira(true), 5000); return () => clearTimeout(x) }, [])
    // Quem vem do Acompanhamento já cai no lugar: /aplicativo?aba=mensagens e /aplicativo?aba=procedimentos#proc-12.
    useEffect(() => { const q = new URLSearchParams(window.location.search).get('aba'); if (q === 'mensagens') setAba('Mensagens'); if (q === 'procedimentos') setAba('Procedimentos'); if (q === 'profissionais') setAba('Profissionais') }, [])
    const chegou = !!d
    useEffect(() => { if (chegou && aba === 'Procedimentos' && window.location.hash.startsWith('#proc-')) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'center' }) }, [chegou, aba])

    /** Guarda uma parte. Se o servidor recusar, a tela volta ao que está gravado. */
    const guardar = async (chave: string, corpo: unknown, bom = 'Salvo') => {
        setOcupado(chave); setAviso(null)
        const r = await chamar('/api/aplicativo', mandar('PUT', corpo))
        setAviso(r.ok ? { texto: bom } : { texto: r.dados.error || 'Não consegui guardar agora. Tente de novo.', ruim: true })
        if (r.ok) void conferir() // o painel que abriu a IARA fica sabendo do link na hora
        await buscar(); setOcupado('')
        return r.ok
    }
    const mudarConfig = (parte: Partial<ConfigAplicativo>) => {
        if (!d) return
        const config = { ...d.config, ...parte }
        setD({ ...d, config }); return guardar('config', { config })
    }
    const responder = async ({ id, data, horario }: { id: string; data: string; horario: string }, status: 'confirmado' | 'cancelado') => {
        setOcupado(id); setAviso(null)
        const r = await mudarAgendamento(t, { id, status, resposta: true, visto: { status: 'pendente', data, horario } })
            .catch(() => ({ ok: false, dados: { error: 'Sem conexão. Confira a internet e tente de novo.' } }))
        if (!r) { setOcupado(''); return } // ela leu a pergunta e voltou: o pedido continua esperando
        setAviso(r.ok ? { texto: r.dados.aviso || (status === 'confirmado' ? 'Horário confirmado. A paciente foi avisada.' : 'Pedido recusado. A paciente foi avisada.'), ruim: !!r.dados.aviso } : { texto: r.dados.error || 'Não consegui responder agora. Tente de novo.', ruim: true })
        await buscar(); setOcupado('')
    }
    const enviar = async (chave: string, form: FormData) => {
        setOcupado(chave); setAviso(null)
        const r = await chamar('/api/aplicativo/arquivos', { method: 'POST', body: form })
        setAviso(r.ok ? { texto: 'Salvo' } : { texto: r.dados.error || 'Não consegui guardar o arquivo agora. Tente de novo.', ruim: true })
        await buscar(); setOcupado('')
        return r.ok
    }

    if (!d) return (
        <div className="p-8 flex flex-col items-center gap-4" style={forte}>
            {erro ? <><p role="alert">{t(erro)}</p><button className="btn-primary" onClick={buscar}>{t('Tentar de novo')}</button></> : <Loader2 className="w-7 h-7 animate-spin text-destaque-texto" aria-label={t('Carregando')} />}
        </div>
    )

    const visiveis = d.profissionais.filter(p => p.noAplicativo), abertos = d.procedimentos.filter(p => p.noAplicativo)
    const principal = visiveis.find(p => p.link) || visiveis[0]
    // O horário vem primeiro e com botão: sem ele ninguém consegue marcar. Se todas têm horário próprio, o da clínica não faz falta.
    const semVaga = visiveis.filter(p => p.faltaHorario), daClinica = d.faltaHorario && semVaga.length ? d.faltaHorario : null
    const irPara = (a: (typeof ABAS)[number]) => () => { setAba(a); setAviso(null); irAoTopo() }
    const falta: { texto: string; botao: string; para: string | (() => void) }[] = []
    if (!principal?.link) falta.push(d.profissionais.length && !visiveis.length
        ? { texto: t('Nenhuma profissional está aparecendo para a cliente'), botao: t('Escolher quem aparece'), para: irPara('Profissionais') }
        : { texto: t('O link para a cliente marcar ainda não existe'), botao: t('Criar o link'), para: () => abrirLink() })
    if (!d.procedimentos.length) falta.push({ texto: t('Nenhum serviço cadastrado'), botao: t('Cadastrar um serviço'), para: '/configuracoes?aba=servicos' })
    if (!daClinica) for (const p of semVaga) falta.push({ texto: t('Horário de {nome}: a agenda não entende o que está gravado', { nome: p.nome }), botao: t('Corrigir o horário'), para: '/equipe' })
    if (!d.whatsappLigado) falta.push({ texto: t('O WhatsApp da clínica não está conectado: sem ele a confirmação não sai'), botao: t('Conectar'), para: '/instancias' })
    if (!d.temEndereco) falta.push({ texto: t('O endereço da clínica'), botao: t('Preencher'), para: '/configuracoes?aba=clinica' })
    for (const p of visiveis) if (!p.foto) falta.push({ texto: t('Foto de {nome}', { nome: p.nome }), botao: t('Escolher foto'), para: irPara('Profissionais') })
    const lingua = linguaDasClientes(d.idiomaClinica, d.pais)
    if (lingua) for (const p of abertos) { const n = nomeParaAsClientes(p.nome, lingua, p.traducoes); if (n.falta && !n.sugestao) falta.push({ texto: t('“{nome}” está só em português: escreva como a cliente vai ler', { nome: p.nome }), botao: t('Escrever o nome'), para: irPara('Procedimentos') }) }
    for (const p of abertos) if (!p.duracao) falta.push({ texto: t('Duração de {nome}: sem ela a página usa 30 minutos', { nome: p.nome }), botao: t('Preencher'), para: '/configuracoes?aba=servicos' })
    const semFoto = abertos.filter(p => !p.trabalhos.length).length
    if (semFoto) falta.push({ texto: t(semFoto === 1 ? '1 serviço sem foto' : '{n} serviços sem foto', { n: semFoto }), botao: t('Colocar fotos'), para: irPara('Procedimentos') })

    const sinais = abertos.filter(p => p.sinal > 0)
    const dinheiro = (v: number) => v.toLocaleString(locale, { style: 'currency', currency: d.moeda || 'BRL', maximumFractionDigits: v % 1 ? 2 : 0 })

    return (
        <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6" style={forte}>
            <header className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-destaque-fundo to-destaque-escuro flex items-center justify-center shrink-0"><Smartphone className="w-6 h-6 text-white" /></div>
                <div><h1 className="text-2xl font-bold">{t('Aplicativo da paciente')}</h1><p className="text-sm" style={fraca}>{t('O que a paciente vê e como ela marca horário')}</p></div>
            </header>

            <div role="tablist" className="flex flex-wrap gap-2">
                {ABAS.map(a => <button key={a} role="tab" aria-selected={aba === a} onClick={() => { setAba(a); setAviso(null) }} className="px-3 sm:px-4 min-h-[44px] rounded-xl text-sm whitespace-nowrap" style={aba === a ? { background: 'var(--destaque-fundo)', color: 'var(--sobre-destaque)', fontWeight: 600 } : borda}>{t(a)}{a === 'Visão geral' && d.pedidos.length > 0 ? ` (${d.pedidos.length})` : ''}</button>)}
            </div>

            {aviso && <Faixa ruim={aviso.ruim} aoFechar={() => setAviso(null)}>{t(aviso.texto)}</Faixa>}

            {aba === 'Visão geral' && !inteira && <p className="py-10 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-destaque-texto" aria-label={t('Carregando')} /></p>}
            {aba === 'Visão geral' && <div className="space-y-6" style={inteira ? undefined : { display: 'none' }}>
                {daClinica && <div role="alert" className="rounded-2xl p-5 flex flex-wrap items-center gap-3" style={{ border: '1px solid #E0665A', background: 'var(--bg-card)' }}>
                    <p className="text-sm flex-1 min-w-[220px]">{t(daClinica === 'vazio'
                        ? 'Falta o horário de atendimento: sem ele a paciente vê todos os dias indisponíveis e não consegue marcar.'
                        : 'A agenda não entende o horário de atendimento que está gravado: nesses dias a paciente não vê vaga.')}</p>
                    <Link href="/agenda#horario" className="btn-primary">{t(daClinica === 'vazio' ? 'Preencher o horário' : 'Corrigir o horário')}</Link>
                </div>}
                {falta.length > 0 && <AlturaFirme><Cartao titulo={t('Falta completar')}>
                    <ul data-falta-completar className="space-y-2">{falta.map(f => {
                        const miolo = <><span className="flex-1 min-w-0">{f.texto}</span><span className="shrink-0 font-semibold inline-flex items-center gap-1 text-destaque-texto">{f.botao}<ChevronRight size={15} /></span></>
                        const classe = 'w-full min-h-[48px] px-3 py-2 rounded-xl flex items-center gap-3 text-left text-sm cursor-pointer'
                        return <li key={f.texto}>{typeof f.para === 'string' ? <Link href={f.para} className={classe} style={borda}>{miolo}</Link> : <button type="button" onClick={f.para} className={classe} style={borda}>{miolo}</button>}</li>
                    })}</ul>
                </Cartao></AlturaFirme>}
                <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {([[d.pedidos.length, 'Esperando você'], [d.marcados, 'Horários marcados pelo aplicativo'], [visiveis.length, 'Profissionais aparecendo'], [abertos.length, 'Procedimentos aparecendo']] as const).map(([n, r]) => (
                        <div key={r} className="rounded-2xl p-4" style={borda}><b className="text-2xl">{n}</b><p className="text-sm" style={fraca}>{t(r)}</p></div>
                    ))}
                </section>
                <Cartao titulo={t('Pedidos esperando você')}>
                    <LugaresGuardados vazio={<p className="text-sm" style={fraca}>{t('Nenhum pedido esperando.')}</p>} pronto={`✓ ${t('Respondido.')}`} itens={d.pedidos.map(p => ({ chave: `${p.id} ${p.data} ${p.horario}`, item:
                        <div data-pedido={p.id} className="flex flex-wrap items-center gap-3 py-3" style={{ borderTop: '1px solid var(--border-default)' }}>
                            <div className="flex-1 min-w-[200px]"><b>{p.nome}</b><p className="text-sm" style={fraca}>{[p.procedimento, p.profissional].filter(Boolean).join(', ')}. {new Date(`${p.data}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}, {p.horario}</p></div>
                            <button className="btn-primary" disabled={!!ocupado} onClick={() => responder(p, 'confirmado')}>{t('Aprovar')}</button>
                            <button className="px-4 py-2.5 rounded-xl text-sm" style={borda} disabled={!!ocupado} onClick={() => responder(p, 'cancelado')}>{t('Recusar')}</button>
                        </div>
                    }))} />
                </Cartao>
                {/* Depois dos pedidos: ela chega um instante mais tarde e empurraria o botão Aprovar. */}
                <PendenciasDaAgenda aoCarregar={() => setInteira(true)} />
                {principal && <LinkDoAplicativo key={principal.id + principal.link} p={principal} ocupado={ocupado === 'link'} aoGuardar={(slug, cor) => guardar('link', { link: { profissionalId: principal.id, slug, cor } })} />}
            </div>}

            {aba === 'Profissionais' && !d.profissionais.length && <Vazio texto={t('Ninguém cadastrado ainda. A cliente só consegue marcar quando há quem atende.')}>
                <button type="button" className="btn-primary" onClick={() => abrirLink()}>{t('Eu mesma atendo')}</button>
                <Link href="/equipe" className="px-4 min-h-[44px] rounded-xl text-sm inline-flex items-center" style={borda}>{t('Cadastrar a equipe')}</Link>
            </Vazio>}
            {aba === 'Profissionais' && d.profissionais.map(p => <CartaoProfissional key={p.id} p={p} ocupado={ocupado} faz={d.procedimentos.filter(x => x.profissionais.includes(p.id)).map(x => x.nome)} aoGuardar={x => guardar(p.id, { profissional: { id: p.id, ...x } })} aoEnviar={f => enviar(p.id, f)} />)}
            {aba === 'Procedimentos' && (d.procedimentos.length ? d.procedimentos.map(p => <CartaoProcedimento key={p.id} p={p} idiomaClinica={d.idiomaClinica} pais={d.pais} equipe={d.profissionais.filter(e => p.profissionais.includes(e.id))} ocupado={ocupado} aoGuardar={x => guardar(`p${p.id}`, { procedimento: { id: p.id, ...x } })} aoEnviar={f => enviar(`p${p.id}`, f)}
                aoApagar={async id => {
                    setOcupado(`p${p.id}`); setAviso(null)
                    const r = await chamar(`/api/aplicativo/arquivos?procedimentoId=${p.id}&id=${encodeURIComponent(id)}`, { method: 'DELETE' })
                    setAviso(r.ok ? { texto: 'Apagado' } : { texto: r.dados.error || 'Não consegui apagar agora. Tente de novo.', ruim: true })
                    await buscar(); setOcupado('')
                }} />) : <Vazio texto={t('Nenhum serviço cadastrado. A cliente só consegue marcar quando há pelo menos um.')}><Link href="/configuracoes?aba=servicos" className="btn-primary">{t('Cadastrar um serviço')}</Link></Vazio>)}

            {aba === 'Horários' && <Cartao titulo={t('Como a paciente marca')}>
                <Chave rotulo={t('Aprovar cada pedido antes de confirmar')} ajuda={t('Desligado, o horário fica marcado na hora e a confirmação sai no WhatsApp.')} valor={d.config.aprovar} aoMudar={aprovar => mudarConfig({ aprovar })} />
                <Escolher rotulo={t('A paciente vê horários até')} valor={d.config.ateDias} opcoes={[[15, t('{n} dias', { n: 15 })], [30, t('{n} dias', { n: 30 })], [60, t('{n} dias', { n: 60 })]]} aoMudar={ateDias => mudarConfig({ ateDias })} />
                <Escolher rotulo={t('Ela muda ou desmarca sozinha')} valor={d.config.mudarHoras} opcoes={[[2, t('até {n} horas antes', { n: 2 })], [24, t('até {n} horas antes', { n: 24 })], [48, t('até {n} horas antes', { n: 48 })], [-1, t('só falando com a clínica')]]} aoMudar={mudarHoras => mudarConfig({ mudarHoras })} />
                <p className="text-sm pt-2" style={fraca}>{t('Antecedência mínima: {v}. Vale também para a IARA e muda em Configurar IARA.', { v: d.antecedencia || t('sem limite') })}</p>
                <div data-sinal className="pt-2 flex flex-wrap items-center gap-3" style={{ borderTop: '1px solid var(--border-default)' }}>
                    <p className="text-sm flex-1 min-w-[220px] pt-2">{sinais.length
                        ? <><b>{t('Sinal para marcar')}:</b> {sinais.map(p => `${p.nome}, ${dinheiro(p.sinal)}`).join(' · ')}</>
                        : <><b>{t('Sinal para marcar')}:</b> {t('nenhum. A cliente marca sem pagar nada.')}</>}</p>
                    <Link href="/configuracoes?aba=servicos" className="inline-flex items-center px-4 min-h-[44px] rounded-xl text-sm font-semibold" style={borda}>{t('Mudar o sinal')}</Link>
                </div>
                <div className="pt-2 flex flex-wrap items-center gap-3" style={{ borderTop: '1px solid var(--border-default)' }}>
                    <p className="text-sm flex-1 min-w-[220px] pt-2">{t('Os dias e as horas em que a clínica abre ficam na Agenda, em Configurações da Agenda.')}</p>
                    <Link href="/agenda#horario" className="btn-primary">{t('Mudar dias e horários')}</Link>
                </div>
            </Cartao>}

            {aba === 'O que aparece' && <>
                <Cartao titulo={t('Capa')}>
                    <div className="flex flex-wrap items-center gap-4">
                        {d.config.capa ? <img src={d.config.capa} alt={t('Capa')} className="w-28 h-36 object-cover rounded-xl" /> : <p className="text-sm" style={fraca}>{t('Sem capa, aparece a foto da profissional.')}</p>}
                        <Arquivo rotulo={t(d.config.capa ? 'Trocar foto' : 'Escolher foto')} aceita="image/jpeg,image/png,image/webp" ocupado={ocupado === 'capa'} aoEscolher={a => { const f = new FormData(); f.set('destino', 'capa'); f.set('arquivo', a); enviar('capa', f) }} />
                        {d.config.capa && <button className="text-sm underline" onClick={() => mudarConfig({ capa: '' })}>{t('Tirar a capa')}</button>}
                    </div>
                    <Texto rotulo={t('Frase da capa')} valor={d.config.frase} max={160} aoGuardar={frase => mudarConfig({ frase })} />
                </Cartao>
                <Cartao titulo={t('Mostrar no aplicativo')}>
                    {([['equipe', 'Toda a equipe'], ['fotos', 'Fotos e vídeos dos procedimentos'], ['precos', 'Preços'], ['marcar', 'Marcar horário'], ['cuidados', 'Cuidados antes e depois']] as const).map(([k, r]) => (
                        <Chave key={k} rotulo={t(r)} valor={d.config.mostrar[k]} aoMudar={v => mudarConfig({ mostrar: { ...d.config.mostrar, [k]: v } })} />
                    ))}
                </Cartao>
            </>}

            {aba === 'Mensagens' && <>
                <Cartao titulo={t('O que a paciente recebe no WhatsApp')}>
                    <p className="text-sm" style={fraca}>{t('A confirmação sai sempre, do mesmo número da IARA, com o nome da clínica.')}</p>
                    <div data-lembretes-que-saem className="text-sm p-3 rounded-xl flex flex-wrap items-center gap-3" style={borda}>
                        <p className="flex-1 min-w-[220px]">{t('Os lembretes do horário e as outras mensagens que saem sozinhas ficam num lugar só: o Acompanhamento. Lá você vê quais estão ligadas, liga e desliga.')}</p>
                        <Link href="/follow-up#outras" className="btn-primary">{t('Abrir o Acompanhamento')}</Link>
                    </div>
                    <Chave rotulo={t('A IARA continua a conversa se a paciente responder')} valor={d.config.iaContinua} aoMudar={iaContinua => mudarConfig({ iaContinua })} />
                </Cartao>
                <Cartao titulo={t('Quem é avisado de um horário novo')}>
                    <Texto rotulo={t('WhatsApp que recebe o aviso')} valor={d.config.avisoWhatsapp} max={30} dica={d.whatsappClinica} aoGuardar={avisoWhatsapp => mudarConfig({ avisoWhatsapp })} />
                    <p className="text-sm" style={fraca}>{t('Vazio, vai para o WhatsApp da clínica.')}</p>
                    <Chave rotulo={t('Avisar também quem vai atender')} valor={d.config.avisarProfissional} aoMudar={avisarProfissional => mudarConfig({ avisarProfissional })} />
                </Cartao>
            </>}
        </div>
    )
}

// ─── Peças ───
const Vazio = ({ texto, children }: { texto: string; children: React.ReactNode }) => <div data-vazio className="rounded-2xl p-6 space-y-4" style={{ ...borda, background: 'var(--bg-card)' }}><p className="text-sm">{texto}</p><div className="flex flex-wrap gap-3">{children}</div></div>
const Cartao = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => <section className="rounded-2xl p-5 space-y-3" style={{ ...borda, background: 'var(--bg-card)' }}><h2 className="font-semibold">{titulo}</h2>{children}</section>

function Chave({ rotulo, ajuda, valor, aoMudar }: { rotulo: string; ajuda?: string; valor: boolean; aoMudar: (v: boolean) => void }) {
    return (
        <button type="button" role="switch" aria-checked={valor} onClick={() => aoMudar(!valor)} className="w-full flex items-center justify-between gap-4 py-2 text-left">
            <span className="text-sm">{rotulo}{ajuda && <span className="block" style={fraca}>{ajuda}</span>}</span>
            <span className="w-11 h-6 rounded-full shrink-0 relative transition-colors" style={{ background: valor ? 'var(--destaque-fundo)' : 'var(--border-hover)' }}><span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all" style={{ left: valor ? 22 : 2 }} /></span>
        </button>
    )
}
function Escolher({ rotulo, valor, opcoes, aoMudar }: { rotulo: string; valor: number; opcoes: [number, string][]; aoMudar: (v: number) => void }) {
    return <label className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">{rotulo}<select className="input-field" style={{ width: 'auto' }} value={valor} onChange={e => aoMudar(Number(e.target.value))}>{opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></label>
}
/** Texto que se guarda ao sair do campo. */
function Texto({ rotulo, rotuloFora, valor, max, dica, grande, aoGuardar }: { rotulo: string; rotuloFora?: boolean; valor: string; max: number; dica?: string; grande?: boolean; aoGuardar: (v: string) => void }) {
    const [v, setV] = useState(valor), id = useId()
    useEffect(() => { setV(valor) }, [valor])
    const props = { id, className: 'input-field', value: v, maxLength: max, placeholder: dica, onBlur: () => { if (v.trim() !== valor.trim()) aoGuardar(v.trim()) } }
    return <div><label htmlFor={id} className={rotuloFora ? 'sr-only' : 'text-sm block mb-1'} style={fraca}>{rotulo}</label>{grande ? <textarea rows={3} {...props} onChange={e => setV(e.target.value)} /> : <input {...props} onChange={e => setV(e.target.value)} />}</div>
}
/** O texto do procedimento com abas PT/ES/EN. A tradução é guardada no botão; o texto da clínica, ao sair do campo, como sempre. */
function TextoTraduzido({ rotulo, campo, p, idiomaClinica, trava, aoGuardar, children }: { rotulo: string; campo: 'descricao' | 'cuidadosAntes' | 'posProcedimento'; p: Procedimento; idiomaClinica: string | null; trava: boolean; aoGuardar: (x: Partial<Procedimento>) => void; children: React.ReactNode }) {
    const { t } = useT()
    const guardadas = soOCampo(p.traducoes, campo), chave = JSON.stringify(guardadas)
    const [tr, setTr] = useState(guardadas)
    useEffect(() => { setTr(JSON.parse(chave)) }, [chave])
    const mudou = JSON.stringify(tr) !== chave, guardar = () => aoGuardar({ traducoes: tr })
    // Sair do texto também guarda: trocar de tela não joga fora o que ela escreveu.
    return <div className="space-y-2" onBlur={e => { if (mudou && !trava && !e.currentTarget.contains(e.relatedTarget)) guardar() }}>
        <p className="text-sm" style={fraca}>{rotulo}</p>
        <TextoEmIdiomas idiomaClinica={idiomaClinica} original={p[campo]} linhas={3} className="input-field" traducoes={doCampo(tr, campo)} velhas={velhasDoCampo(tr, campo, p[campo])} onMudar={(l: Lingua, texto) => setTr(x => comCampo(x, l, campo, texto, p[campo]))}>{children}</TextoEmIdiomas>
        {mudou && <button className="btn-primary" disabled={trava} onClick={guardar}>{t('Guardar')}</button>}
    </div>
}
function Arquivo({ rotulo, aceita, ocupado, aoEscolher }: { rotulo: string; aceita: string; ocupado?: boolean; aoEscolher: (a: File) => void }) {
    return <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm cursor-pointer focus-within:outline focus-within:outline-2" style={borda}>{ocupado ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}{rotulo}<input type="file" className="sr-only" accept={aceita} disabled={ocupado} onChange={e => { const a = e.target.files?.[0]; e.target.value = ''; if (a) aoEscolher(a) }} /></label>
}

function LinkDoAplicativo({ p, ocupado, aoGuardar }: { p: Profissional; ocupado: boolean; aoGuardar: (slug: string, cor: string) => void }) {
    const { t } = useT()
    const [slug, setSlug] = useState(p.link || p.linkSugerido), [cor, setCor] = useState(p.cor), [origem, setOrigem] = useState('')
    const [lingua, setLingua] = useState<Lingua | null>(null)
    useEffect(() => { setOrigem(location.origin) }, [])
    const url = linkNaLingua(`${origem}/a/${p.link}`, lingua)
    return (
        <Cartao titulo={t('Link do aplicativo')}>
            {p.link && <><code className="block text-sm break-all">{url}</code><div className="max-w-sm"><CopiarEAbrir url={url} /></div></>}
            {p.link && <EscolhaDeIdioma valor={lingua} onChange={setLingua} rotulo={t('Idioma do link')} className="max-w-sm" />}
            <div className="flex flex-wrap items-end gap-3">
                <label className="flex-1 min-w-[200px] text-sm" style={fraca}>{t('Nome no link')}<input className="input-field mt-1" value={slug} maxLength={60} onChange={e => setSlug(e.target.value)} /></label>
                <label className="text-sm" style={fraca}>{t('Cor')}<input type="color" className="block w-14 h-11 mt-1 rounded-lg cursor-pointer" value={cor} onChange={e => setCor(e.target.value)} /></label>
                <button className="btn-primary" disabled={ocupado} onClick={() => aoGuardar(slug, cor)}>{t(p.link ? 'Guardar' : 'Criar o link')}</button>
            </div>
            {p.link && slug !== p.link && <p className="text-sm" style={fraca}>{t('O link antigo para de abrir quando você muda o nome.')}</p>}
        </Cartao>
    )
}

function CartaoProfissional({ p, faz, ocupado, aoGuardar, aoEnviar }: { p: Profissional; faz: string[]; ocupado: string; aoGuardar: (x: Partial<Profissional>) => void; aoEnviar: (f: FormData) => void }) {
    const { t } = useT()
    return (
        <Cartao titulo={p.nome}>
            <Chave rotulo={t('Aparece no aplicativo')} valor={p.noAplicativo} aoMudar={noAplicativo => aoGuardar({ noAplicativo })} />
            <div className="flex items-center gap-4">
                {p.foto && <img src={p.foto} alt={p.nome} className="w-20 h-24 object-cover rounded-xl" />}
                <Arquivo rotulo={t(p.foto ? 'Trocar foto' : 'Escolher foto')} aceita="image/jpeg,image/png,image/webp" ocupado={ocupado === p.id} aoEscolher={a => { const f = new FormData(); f.set('destino', 'profissional'); f.set('id', p.id); f.set('arquivo', a); aoEnviar(f) }} />
            </div>
            <div className="grid md:grid-cols-2 gap-3">
                <Texto rotulo={t('Especialidade')} valor={p.especialidade} max={200} aoGuardar={especialidade => aoGuardar({ especialidade })} />
                <Texto rotulo={t('Experiência')} valor={p.experiencia} max={120} dica={t('9 anos cuidando de pele')} aoGuardar={experiencia => aoGuardar({ experiencia })} />
            </div>
            <Texto grande rotulo={t('Sobre ela')} valor={p.bio} max={2000} aoGuardar={bio => aoGuardar({ bio })} />
            <Texto grande rotulo={t('Como é o atendimento')} valor={p.atendimento} max={2000} aoGuardar={atendimento => aoGuardar({ atendimento })} />
            <p className="text-sm" style={fraca}>{faz.length ? `${t('O que ela faz')}: ${faz.join(', ')}` : t('Nenhum procedimento ligado a ela: a paciente não consegue marcar.')}</p>
        </Cartao>
    )
}

function CartaoProcedimento({ p, idiomaClinica, pais, equipe, ocupado, aoGuardar, aoEnviar, aoApagar }: { p: Procedimento; idiomaClinica: string | null; pais: string | null; equipe: Profissional[]; ocupado: string; aoGuardar: (x: Partial<Procedimento>) => void; aoEnviar: (f: FormData) => Promise<boolean>; aoApagar: (id: string) => void }) {
    const { t } = useT()
    const [novo, setNovo] = useState<{ arquivo?: File; antes?: File; legenda: string; quem: string; autorizou: boolean; par: boolean } | null>(null)
    const [apagando, setApagando] = useState('')
    const trava = ocupado === `p${p.id}`
    const mudar = (id: string, x: Partial<Trabalho>) => aoGuardar({ trabalhos: p.trabalhos.map(w => w.id === id ? { ...w, ...x } : w) })
    const mandarNovo = async () => {
        if (!novo?.arquivo) return
        const f = new FormData()
        f.set('destino', 'procedimento'); f.set('id', String(p.id)); f.set('arquivo', novo.arquivo); f.set('legenda', novo.legenda); f.set('profissionalId', novo.quem); f.set('autorizou', novo.autorizou ? 'sim' : '')
        if (novo.par && novo.antes) f.set('antes', novo.antes)
        if (await aoEnviar(f)) setNovo(null)
    }
    return (
        <Cartao titulo={p.nome}>
            <NomeParaCliente nome={p.nome} idiomaClinica={idiomaClinica} pais={pais} traducoes={p.traducoes} trava={trava} onMudar={(l, nome) => aoGuardar({ traducoes: soOCampo(comCampo(p.traducoes, l, 'nome', nome, p.nome), 'nome') })} />
            <Chave rotulo={t('Aparece no aplicativo')} valor={p.noAplicativo} aoMudar={noAplicativo => aoGuardar({ noAplicativo })} />
            {p.trabalhos.length > 0 && <ul className="space-y-3">{p.trabalhos.map(w => (
                <li key={w.id} className="flex flex-wrap items-center gap-3">
                    <span className="flex gap-1 shrink-0">{(w.antes ? [w.antes, w.arquivo] : [w.arquivo]).map(a => w.tipo === 'video' || w.tipo === 'pdf'
                        ? <a key={a} href={enderecoDoArquivo(a)} target="_blank" rel="noopener noreferrer" aria-label={t('Abrir')} className="w-14 h-16 rounded-lg grid place-items-center" style={borda}>{w.tipo === 'video' ? <Play size={18} /> : <FileText size={18} />}</a>
                        : <img key={a} src={enderecoDoArquivo(a)} alt="" className="w-14 h-16 object-cover rounded-lg" />)}</span>
                    <div className="flex-1 min-w-[180px]"><Texto rotulo={t('Legenda')} valor={w.legenda} max={MAX_LEGENDA} aoGuardar={legenda => mudar(w.id, { legenda })} /></div>
                    <label className="text-sm" style={fraca}>{t('Quem fez')}<select className="input-field mt-1" value={w.profissionalId || ''} onChange={e => mudar(w.id, { profissionalId: e.target.value || null })}><option value="">{t('Qualquer uma')}</option>{equipe.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}</select></label>
                    {apagando === w.id
                        ? <span className="flex gap-2 text-sm"><button className="px-3 py-2 rounded-lg" style={{ border: '1px solid #E0665A' }} disabled={trava} onClick={() => { setApagando(''); aoApagar(w.id) }}>{t('Apagar de vez')}</button><button onClick={() => setApagando('')}>{t('Não')}</button></span>
                        : <button aria-label={t('Apagar')} className="p-2" onClick={() => setApagando(w.id)}><Trash2 size={17} /></button>}
                </li>
            ))}</ul>}
            {!novo && p.trabalhos.length < MAX_TRABALHOS && <button className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm" style={borda} onClick={() => setNovo({ legenda: '', quem: '', autorizou: false, par: true })}><Plus size={15} />{t('Colocar foto ou vídeo')}</button>}
            {novo && <div className="rounded-xl p-4 space-y-3" style={borda}>
                <div className="flex gap-2">{([[true, 'Antes e depois'], [false, 'Foto, vídeo ou PDF']] as const).map(([v, r]) => <button key={r} aria-pressed={novo.par === v} className="px-4 py-2 rounded-xl text-sm" style={novo.par === v ? { background: 'var(--destaque-fundo)', color: 'var(--sobre-destaque)' } : borda} onClick={() => setNovo({ ...novo, par: v, arquivo: undefined, antes: undefined })}>{t(r)}</button>)}</div>
                <div className="flex flex-wrap gap-2">
                    {novo.par && <Arquivo rotulo={novo.antes ? `${t('Antes')}: ${novo.antes.name}` : t('Foto de antes')} aceita="image/jpeg,image/png,image/webp" aoEscolher={antes => setNovo({ ...novo, antes })} />}
                    <Arquivo rotulo={novo.arquivo ? novo.arquivo.name : t(novo.par ? 'Foto de depois' : 'Escolher arquivo')} aceita={novo.par ? 'image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp,video/mp4,application/pdf'} aoEscolher={arquivo => setNovo({ ...novo, arquivo })} />
                </div>
                <input className="input-field" aria-label={t('Legenda')} placeholder={t('Legenda')} maxLength={MAX_LEGENDA} value={novo.legenda} onChange={e => setNovo({ ...novo, legenda: e.target.value })} />
                {equipe.length > 1 && <label className="block text-sm" style={fraca}>{t('Quem fez')}<select className="input-field mt-1" value={novo.quem} onChange={e => setNovo({ ...novo, quem: e.target.value })}><option value="">{t('Qualquer uma')}</option>{equipe.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}</select></label>}
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={novo.autorizou} onChange={e => setNovo({ ...novo, autorizou: e.target.checked })} />{t('Quem aparece autorizou mostrar. Qualquer pessoa com o link consegue ver.')}</label>
                <div className="flex gap-3"><button className="btn-primary" disabled={trava || !novo.arquivo || (novo.par && !novo.antes) || !novo.autorizou} onClick={mandarNovo}>{t(trava ? 'Guardando' : 'Guardar')}</button><button className="text-sm" onClick={() => setNovo(null)}>{t('Cancelar')}</button></div>
            </div>}
            <TextoTraduzido rotulo={t('Descrição')} campo="descricao" p={p} idiomaClinica={idiomaClinica} trava={trava} aoGuardar={aoGuardar}>
                <Texto grande rotuloFora rotulo={t('Descrição')} valor={p.descricao} max={3000} aoGuardar={descricao => aoGuardar({ descricao })} />
            </TextoTraduzido>
            <TextoTraduzido rotulo={t('Cuidados antes de vir (vai na confirmação)')} campo="cuidadosAntes" p={p} idiomaClinica={idiomaClinica} trava={trava} aoGuardar={aoGuardar}>
                <Texto grande rotuloFora rotulo={t('Cuidados antes de vir (vai na confirmação)')} valor={p.cuidadosAntes} max={3000} aoGuardar={cuidadosAntes => aoGuardar({ cuidadosAntes })} />
            </TextoTraduzido>
            <div id={`proc-${p.id}`} className="space-y-2"><TextoTraduzido rotulo={t('Cuidados depois do procedimento')} campo="posProcedimento" p={p} idiomaClinica={idiomaClinica} trava={trava} aoGuardar={aoGuardar}>
                <Texto grande rotuloFora rotulo={t('Cuidados depois do procedimento')} valor={p.posProcedimento} max={5000} aoGuardar={posProcedimento => aoGuardar({ posProcedimento })} />
            </TextoTraduzido>
            <p className="text-sm" style={fraca}>{t('Ela lê no aplicativo, na página do horário, assim que você marca como Realizado. Salva sozinho quando você sai do campo.')}</p></div>
        </Cartao>
    )
}
