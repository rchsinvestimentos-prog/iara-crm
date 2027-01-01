'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronRight, ExternalLink, FileText, Heart, Home, MessageCircle, Play } from 'lucide-react'
import type { TipoTrabalho } from '@/lib/aplicativo-trabalhos'
import type { FormaDoSinal } from '@/lib/formas-pagamento'
import type { ContaDoSinal } from '@/lib/aplicativo'
import { linkNaLingua, type Lingua } from '@/lib/lingua'
import { tradutor } from '../textos'
import {
    AntesDepois, Bilhete, BlocoData, CampoTelefone, ComoPagar, Conta, coresDaMarca, dataPor, diaPorExtenso, duracaoCurta, EscolherHora, Foto, linkDoWhatsapp, pedir, Sugestoes, telefoneCompleto, Voltar,
    type Dia, type Escolha,
} from '../pecas'

type Trabalho = { id: string; tipo: TipoTrabalho; legenda: string; profissionalId: string | null; url: string; antes: string | null }
type Procedimento = { id: number; nome: string; descricao: string; duracao: number; trabalhos: Trabalho[]; foto: string | null; preco: string; desconto: string; sinal: string; conta: ContaDoSinal | null; profissionais: string[] }
type Profissional = { id: string; nome: string; sobre: string; bio: string; atendimento: string; foto: string | null }
type Marcado = { id: string; procedimento: string; data: string; horario: string; status: string; nomeProfissional: string; cuidadosAntes: string; cuidadosDepois: string }
type Feito = { id: string; data: string; horario: string; duracao: number; procedimento: string; procedimentoId: number; profissional: string; aprovar: boolean; status: string; sinal: number; formas: FormaDoSinal[]; cuidados: string; avisa: boolean }

export interface DadosDoAplicativo {
    slug: string; clinicaId: number; idioma: string; lingua: Lingua | null; pais: string; cor: string; hoje: string; ultimoDia: string
    nome: string; frase: string; capa: string | null; logo: string | null; whatsapp: string; endereco: string; redes: { nome: string; url: string }[]
    marcar: boolean; cuidados: boolean; /** A clínica cadastrou como pagar o sinal. */ temComoPagar: boolean
    equipe: Profissional[]; procedimentos: Procedimento[]
    cursos: { id: string; nome: string; sobre: string; descricao: string; link: string | null }[]
    combos: { id: string; nome: string; descricao: string; itens: string; de: string; por: string }[]
    promocoes: { id: string; nome: string; descricao: string; itens: string; desconto: string; fim: string }[]
}

type Tela =
    | { t: 'inicio' } | { t: 'marcar' } | { t: 'cuidados' } | { t: 'contato' }
    | { t: 'pessoa'; quem: string }
    | { t: 'trabalho'; proc: number; quem?: string }
    | { t: 'quem'; proc: number }
    | { t: 'hora'; proc: number; quem: string }
    | { t: 'dados'; proc: number; quem: string; escolha: Escolha }
    | { t: 'pronto' }

const ABAS = { inicio: 'inicio', marcar: 'marcar', pessoa: 'marcar', trabalho: 'marcar', quem: 'marcar', hora: 'marcar', dados: 'marcar', pronto: 'marcar', cuidados: 'cuidados', contato: 'contato' } as const

type Guardado = { nome?: string; telefone?: string; pais?: string; horarios?: string[] }
const lerGuardado = (chave: string): Guardado => { try { return JSON.parse(localStorage.getItem(chave) || '{}') || {} } catch { return {} } }
// Navegação anônima pode recusar: só perde a lembrança, o horário já está marcado.
const guardar = (chave: string, g: Guardado) => { try { localStorage.setItem(chave, JSON.stringify({ ...lerGuardado(chave), ...g })) } catch { } }

export default function Aplicativo(d: DadosDoAplicativo) {
    const t = useMemo(() => tradutor(d.idioma), [d.idioma])
    const chave = `aplicativo:${d.clinicaId}`
    const [tela, setTela] = useState<Tela>({ t: 'inicio' })
    const [escolha, setEscolha] = useState<Escolha | null>(null)
    const [nome, setNome] = useState(''), [tel, setTel] = useState(''), [pais, setPais] = useState(d.pais)
    const [aviso, setAviso] = useState(''), [sugestoes, setSugestoes] = useState<Dia[]>([]), [versao, setVersao] = useState(0)
    const [enviando, setEnviando] = useState(false), [feito, setFeito] = useState<Feito | null>(null)
    const [meus, setMeus] = useState<Marcado[]>([]), [meusFalhou, setMeusFalhou] = useState(false)

    // O botão de voltar do celular anda dentro do aplicativo, em vez de fechar a página.
    const ir = useCallback((nova: Tela) => { history.pushState(nova, ''); setTela(nova); window.scrollTo(0, 0) }, [])
    const voltar = () => history.back()
    const trocar = (nova: Tela) => { history.replaceState(nova, ''); setTela(nova); window.scrollTo(0, 0) }
    useEffect(() => {
        const abrir = (estado: unknown): Tela => {
            const s = estado as Tela | null
            const nova: Tela = s?.t && s.t in ABAS && s.t !== 'pronto' && (s.t !== 'dados' || s.escolha?.horario) ? s : { t: 'inicio' }
            setTela(nova)
            if (nova.t === 'dados') setEscolha(nova.escolha)
            return nova
        }
        // Voltou de outra página ou recarregou: continua de onde estava, em vez de recomeçar.
        // O estado do Next fica junto: sem ele, voltar até aqui recarregava a página.
        const antes = history.state
        history.replaceState({ ...antes, ...abrir(antes) }, '')
        const aoVoltar = (e: PopStateEvent) => { abrir(e.state); setAviso(''); setSugestoes([]) }
        addEventListener('popstate', aoVoltar)
        return () => removeEventListener('popstate', aoVoltar)
    }, [])

    const carregarMeus = useCallback(async () => {
        const ids = (lerGuardado(chave).horarios || []).slice(-6)
        const r = await Promise.all(ids.map(id => pedir(linkNaLingua(`/api/agendamento-publico/detalhe?id=${encodeURIComponent(id)}`, d.lingua))))
        setMeusFalhou(r.some(x => !x.ok && x.status !== 404))
        setMeus(r.filter(x => x.ok).map(x => x.dados as Marcado).sort((a, b) => (a.data + a.horario).localeCompare(b.data + b.horario)))
        guardar(chave, { horarios: ids.filter((_, i) => r[i].status !== 404) })
    }, [chave, d.lingua])
    useEffect(() => {
        const g = lerGuardado(chave)
        if (g.nome) setNome(g.nome)
        if (g.telefone) setTel(g.telefone)
        if (g.pais) setPais(g.pais)
        carregarMeus()
    }, [chave, carregarMeus])

    const pessoa = (id?: string) => d.equipe.find(e => e.id === id)
    const proc = (id: number) => d.procedimentos.find(p => p.id === id)
    const proximo = meus.find(m => ['pendente', 'confirmado'].includes(m.status) && m.data >= d.hoje)
    const zap = d.whatsapp ? linkDoWhatsapp(d.whatsapp) : null
    const abrirHora = (p: Procedimento, quem?: string) => {
        setEscolha(null); setAviso(''); setSugestoes([])
        const id = quem || (p.profissionais.length === 1 ? p.profissionais[0] : '')
        ir(id ? { t: 'hora', proc: p.id, quem: id } : { t: 'quem', proc: p.id })
    }

    async function confirmar(x: Extract<Tela, { t: 'dados' }>) {
        const telefone = telefoneCompleto(pais, tel)
        if (nome.trim().length < 2) return setAviso('Escreva o seu nome')
        if (!telefone) return setAviso('Confira o número do seu WhatsApp')
        setEnviando(true); setAviso('')
        const r = await pedir('/api/agendamento-publico/reservar', { method: 'POST', body: { profissionalId: x.quem, procedimentoId: x.proc, nomePaciente: nome.trim(), telefone, data: x.escolha.data, horario: x.escolha.horario, idioma: d.lingua } })
        setEnviando(false)
        if (r.ok && r.dados.agendamento) {
            setFeito(r.dados.agendamento)
            guardar(chave, { nome: nome.trim(), telefone: tel, pais, horarios: [...new Set([...(lerGuardado(chave).horarios || []), r.dados.agendamento.id as string])] })
            // Já é dela: voltando para a escolha, o mesmo horário não fica marcado.
            setEscolha(null); setVersao(v => v + 1)
            carregarMeus(); trocar({ t: 'pronto' }); return
        }
        setAviso(r.dados.error || 'Não consegui marcar agora. Tente de novo em instantes.')
        // Alguém pegou o horário antes: volta para a escolha com as opções mais perto.
        if (r.dados.motivo) { setSugestoes(r.dados.sugestoes || []); setEscolha(null); setVersao(v => v + 1); trocar({ t: 'hora', proc: x.proc, quem: x.quem }) }
    }

    const cartaoPessoa = (e: Profissional, aoTocar: () => void) => (
        <button type="button" key={e.id} className="apl-pessoa" onClick={aoTocar}><Foto src={e.foto} letra={e.nome.replace(/^\S+\.\s/, '')} /><span><b>{e.nome}</b>{e.sobre && <small>{e.sobre}</small>}</span></button>
    )
    const linhaProc = (p: Procedimento, quem?: string) => (
        <button type="button" key={p.id} className="apl-linha" onClick={() => ir({ t: 'trabalho', proc: p.id, quem })}>
            <span><Foto src={p.foto} letra={p.nome} /></span>
            <span><b>{p.nome}</b><small>{[duracaoCurta(p.duracao), p.preco].filter(Boolean).join(', ')}</small></span>
            <ChevronRight size={19} aria-hidden />
        </button>
    )
    const avisoNaTela = aviso && <div className="apl-aviso" role="alert"><p>{t(aviso)}</p><Sugestoes lista={sugestoes} idioma={d.idioma} t={t} onEscolha={e => { setEscolha(e); setAviso(''); setSugestoes([]); if (tela.t === 'hora') ir({ t: 'dados', proc: tela.proc, quem: tela.quem, escolha: e }) }} /></div>
    const semAgenda = <><p className="apl-fraco">{t('A clínica ainda não abriu horários por aqui.')}</p>{zap && <a className="apl-cta" href={zap} target="_blank" rel="noopener noreferrer">{t('Falar com a clínica')}</a>}</>

    let miolo: React.ReactNode = null, barra: React.ReactNode = null
    if (tela.t === 'inicio') miolo = <>
        <div className="apl-capa">
            <Foto src={d.capa} letra={d.nome} />
            {d.logo && <img className="marca" src={d.logo} alt="" />}
            <h1>{d.nome}</h1>{d.frase && <p>{d.frase}</p>}
            {d.marcar && d.procedimentos.length > 0
                ? <button type="button" className="apl-cta" onClick={() => ir({ t: 'marcar' })}>{t('Marcar horário')}</button>
                : zap && <a className="apl-cta" href={zap} target="_blank" rel="noopener noreferrer">{t('Falar com a clínica')}</a>}
        </div>
        {meusFalhou && <p className="apl-aviso" role="status">{t('Não consegui carregar os seus horários agora.')}</p>}
        {proximo && <a className="apl-proximo" href={linkNaLingua(`/a/${d.slug}/agendamento/${proximo.id}`, d.lingua)}>
            <BlocoData data={proximo.data} idioma={d.idioma} />
            <span><small>{t('Seu próximo horário')}</small><b>{proximo.procedimento}, {proximo.horario}</b><small>{proximo.status === 'confirmado' ? t('Confirmado') : t('Esperando confirmação ou sinal')}</small></span>
            <ChevronRight size={19} aria-hidden />
        </a>}
        {d.promocoes.length > 0 && <><h2 className="apl-h4">{t('Promoções')}</h2><div className="apl-lista">{d.promocoes.map(p => (
            <div key={p.id} className="apl-item"><b>{p.nome}: {t('com {v} de desconto', { v: p.desconto })}</b>{(p.descricao || p.itens) && <p>{p.descricao || p.itens}</p>}<small>{t('Até {v}', { v: dataPor(p.fim, d.idioma, { day: 'numeric', month: 'long' }) })}</small></div>
        ))}</div></>}
        {d.equipe.length > 1 && <><h2 className="apl-h4">{t('Quem vai cuidar de você')}</h2><div className="apl-trilho">{d.equipe.map(e => cartaoPessoa(e, () => ir({ t: 'pessoa', quem: e.id })))}</div></>}
        {d.procedimentos.length > 0 && <><h2 className="apl-h4">{t('O que fazemos')}</h2><div className="apl-lista">{d.procedimentos.map(p => linhaProc(p))}</div></>}
        {d.combos.length > 0 && <><h2 className="apl-h4">{t('Combos')}</h2><div className="apl-lista">{d.combos.map(c => (
            <div key={c.id} className="apl-item"><b>{c.nome}</b>{(c.descricao || c.itens) && <p>{c.descricao || c.itens}</p>}{c.por && <span>{c.de && <s>{c.de}</s>}{c.por}</span>}</div>
        ))}</div></>}
        {d.cursos.length > 0 && <><h2 className="apl-h4">{t('Cursos')}</h2><div className="apl-lista">{d.cursos.map(c => (
            <div key={c.id} className="apl-item"><b>{c.nome}</b>{c.sobre && <small>{c.sobre}</small>}{c.descricao && <p>{c.descricao}</p>}{c.link && <a className="apl-lk" href={c.link} target="_blank" rel="noopener noreferrer">{t('Quero me inscrever')} <ExternalLink size={16} aria-hidden /></a>}</div>
        ))}</div></>}
    </>
    else if (tela.t === 'marcar') miolo = !d.marcar || !d.procedimentos.length ? <><h1 className="apl-h3">{t('Marcar horário')}</h1>{semAgenda}</>
        : d.equipe.length > 1 ? <><h1 className="apl-h3">{t('Quem vai cuidar de você?')}</h1><div className="apl-lista">{d.equipe.filter(e => d.procedimentos.some(p => p.profissionais.includes(e.id))).map(e => cartaoPessoa(e, () => ir({ t: 'pessoa', quem: e.id })))}</div></>
            : <><h1 className="apl-h3">{t('O que você quer fazer?')}</h1><div className="apl-lista">{d.procedimentos.map(p => linhaProc(p))}</div></>
    else if (tela.t === 'pessoa' && pessoa(tela.quem)) {
        const e = pessoa(tela.quem)!
        miolo = <>
            <div className="apl-capa"><Voltar solto onClick={voltar} t={t} /><Foto src={e.foto} letra={e.nome} /><h1>{e.nome}</h1>{e.sobre && <p>{e.sobre}</p>}</div>
            {e.bio && <p className="apl-texto">{e.bio}</p>}
            {e.atendimento && <section className="apl-caixa"><span className="apl-etq">{t('Como é o atendimento')}</span><p className="apl-texto">{e.atendimento}</p></section>}
            <h2 className="apl-h4">{t('O que eu faço')}</h2>
            <div className="apl-lista">{d.procedimentos.filter(p => p.profissionais.includes(e.id)).map(p => linhaProc(p, e.id))}</div>
        </>
    } else if (tela.t === 'trabalho' && proc(tela.proc)) {
        const p = proc(tela.proc)!, quem = tela.quem
        miolo = <>
            <Galeria key={p.id} p={p} trabalhos={p.trabalhos.filter(w => !quem || !w.profissionalId || w.profissionalId === quem)} t={t} aoVoltar={voltar} />
            <div className="apl-pilha"><h1 className="apl-h3">{p.nome}</h1><p className="apl-fraco">{[duracaoCurta(p.duracao), quem && `${t('com')} ${pessoa(quem)?.nome}`].filter(Boolean).join(', ')}</p></div>
            {p.descricao && <p className="apl-texto">{p.descricao}</p>}
        </>
        barra = <div className="apl-barra">
            {p.preco && <div><small>{p.desconto || t('Valor')}</small><b>{p.preco}</b></div>}
            {d.marcar ? <button type="button" className="apl-cta" onClick={() => abrirHora(p, quem)}>{t('Agendar horário')}</button>
                : zap && <a className="apl-cta" href={linkDoWhatsapp(d.whatsapp, p.nome)} target="_blank" rel="noopener noreferrer">{t('Falar com a clínica')}</a>}
        </div>
    } else if (tela.t === 'quem' && proc(tela.proc)) {
        const p = proc(tela.proc)!
        miolo = <><div className="apl-topo"><Voltar onClick={voltar} t={t} /><h1>{t('Com quem você quer fazer?')}</h1></div><p className="apl-fraco">{p.nome}</p>
            <div className="apl-lista">{p.profissionais.map(id => pessoa(id)).filter(e => !!e).map(e => cartaoPessoa(e, () => abrirHora(p, e.id)))}</div></>
        barra = <PeDaEscolha>{t('Escolha quem vai cuidar de você')}</PeDaEscolha>
    } else if (tela.t === 'hora' && proc(tela.proc) && pessoa(tela.quem)) {
        const p = proc(tela.proc)!, e = pessoa(tela.quem)!, x = tela
        miolo = <>
            <div className="apl-topo"><Voltar onClick={voltar} t={t} /><h1>{t('Escolha o horário')}</h1></div>
            <Resumo foto={e.foto} nome={e.nome} titulo={p.nome} sobre={`${t('com')} ${e.nome}, ${duracaoCurta(p.duracao)}`} />
            {avisoNaTela}
            <EscolherHora profissionalId={e.id} procedimentoId={p.id} duracao={p.duracao} hoje={d.hoje} ultimoDia={d.ultimoDia} idioma={d.idioma} t={t} escolha={escolha} onEscolha={setEscolha} versao={versao} />
            {p.conta && <Conta conta={p.conta} t={t} />}
            {p.sinal && <p className="apl-fraco">{t('Para garantir o horário, você paga {v} de sinal.', { v: p.sinal })} {t(d.temComoPagar ? 'Depois de marcar, você vê como pagar.' : 'A clínica vai te dizer como pagar.')}</p>}
        </>
        barra = !escolha ? <PeDaEscolha>{t('Escolha o dia e a hora')}</PeDaEscolha> : <div className="apl-barra"><div><small>{diaPorExtenso(escolha.data, d.idioma).split(',')[0]}, {Number(escolha.data.slice(8))}</small><b>{escolha.horario}</b></div>
            <button type="button" className="apl-cta" onClick={() => { setAviso(''); ir({ t: 'dados', proc: x.proc, quem: x.quem, escolha }) }}>{t('Continuar')}</button></div>
    } else if (tela.t === 'dados' && proc(tela.proc) && pessoa(tela.quem)) {
        const p = proc(tela.proc)!, e = pessoa(tela.quem)!, x = tela
        miolo = <form id="apl-dados" className="apl-tela" style={{ padding: 0 }} noValidate onSubmit={ev => { ev.preventDefault(); if (!enviando) confirmar(x) }}>
            <div className="apl-topo"><Voltar onClick={voltar} t={t} /><h1>{t('Seus dados')}</h1></div>
            <Resumo foto={e.foto} nome={e.nome} titulo={`${p.nome} ${t('com')} ${e.nome}`} sobre={`${diaPorExtenso(x.escolha.data, d.idioma)}, ${x.escolha.horario}`} />
            <div className="apl-campo"><label htmlFor="apl-nome">{t('Seu nome')}</label><input id="apl-nome" autoComplete="name" maxLength={100} value={nome} onChange={ev => setNome(ev.target.value)} /></div>
            <CampoTelefone pais={pais} valor={tel} onPais={setPais} onValor={setTel} t={t} rotulo={t('Seu WhatsApp')} />
            <p className="apl-fraco">{t('A confirmação chega neste número.')}</p>
            {p.conta && <Conta conta={p.conta} t={t} />}
            {avisoNaTela}
        </form>
        barra = <div className="apl-barra"><button type="submit" form="apl-dados" className="apl-cta" disabled={enviando}>{enviando ? t('Confirmando') : t('Confirmar')}</button></div>
    } else if (tela.t === 'pronto' && feito) {
        const p = proc(feito.procedimentoId)
        const faltaSinal = feito.status === 'pendente' && !feito.aprovar && feito.sinal > 0
        miolo = <>
            <Bilhete foto={p?.foto || d.capa} titulo={t(feito.aprovar ? 'Pedido enviado' : faltaSinal ? 'Falta pagar o sinal' : 'Horário reservado')} data={feito.data} horario={feito.horario} idioma={d.idioma}
                linhas={[[t('Procedimento'), p?.nome || feito.procedimento], [t('Com'), feito.profissional], [t('Duração'), duracaoCurta(feito.duracao)], [t('Onde'), d.endereco]]}>
                <p className="apl-fraco">{!feito.avisa ? t('Guarde o dia e a hora. A mensagem no WhatsApp pode não chegar agora; se precisar, fale com a clínica.') : feito.aprovar ? t('A clínica vai confirmar pelo seu WhatsApp.') : faltaSinal ? t('Os dados do horário também vão para o seu WhatsApp.') : t('A confirmação está indo para o seu WhatsApp.')}</p>
            </Bilhete>
            {faltaSinal && <p className="apl-fraco">{p?.sinal && t('Falta o sinal de {v}.', { v: p.sinal })} {t('O horário está guardado para você, mas só fica confirmado depois do sinal.')}</p>}
            {faltaSinal && p?.conta && <Conta conta={p.conta} t={t} />}
            {faltaSinal && <ComoPagar formas={feito.formas} zap={zap} t={t} />}
            {d.cuidados && feito.cuidados && <section className="apl-caixa"><span className="apl-etq">{t('Antes de vir')}</span><p className="apl-texto">{feito.cuidados}</p></section>}
        </>
        barra = <div className="apl-barra"><button type="button" className="apl-lk" onClick={() => ir({ t: 'inicio' })}>{t('Voltar ao início')}</button><a className="apl-cta" href={linkNaLingua(`/a/${d.slug}/agendamento/${feito.id}`, d.lingua)}>{t('Ver o meu horário')}</a></div>
    } else if (tela.t === 'cuidados') {
        const com = meus.filter(m => m.status !== 'cancelado' && ((m.cuidadosAntes && m.data >= d.hoje) || m.cuidadosDepois)).reverse()
        miolo = <><h1 className="apl-h3">{t('Seus cuidados')}</h1>
            {meusFalhou && <p className="apl-aviso" role="status">{t('Não consegui carregar os seus horários agora.')}</p>}
            {com.map(m => <section key={m.id} className="apl-caixa"><h2 className="apl-h4" style={{ margin: 0 }}>{m.procedimento}</h2><p>{diaPorExtenso(m.data, d.idioma)}</p>
                {m.cuidadosAntes && m.data >= d.hoje && <><span className="apl-etq">{t('Antes de vir')}</span><p className="apl-texto">{m.cuidadosAntes}</p></>}
                {m.cuidadosDepois && <><span className="apl-etq">{t('Depois do procedimento')}</span><p className="apl-texto">{m.cuidadosDepois}</p></>}
            </section>)}
            {!com.length && !meusFalhou && <p className="apl-fraco">{t(meus.some(m => m.status !== 'cancelado') ? 'A clínica ainda não escreveu os cuidados do seu horário. Se tiver dúvida, fale com ela.' : 'Quando você marcar um horário, os cuidados aparecem aqui.')}</p>}</>
    } else if (tela.t === 'contato') miolo = <><h1 className="apl-h3">{d.nome}</h1>
        {d.endereco && <section className="apl-caixa"><span className="apl-etq">{t('Onde')}</span><p>{d.endereco}</p><a className="apl-lk" style={{ textAlign: 'left' }} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.endereco)}`} target="_blank" rel="noopener noreferrer">{t('Como chegar')}</a></section>}
        {zap && <a className="apl-cta" href={zap} target="_blank" rel="noopener noreferrer"><MessageCircle size={19} aria-hidden />{t('Abrir o WhatsApp')}</a>}
        {d.redes.map(r => <a key={r.nome} className="apl-cta vazado" href={r.url} target="_blank" rel="noopener noreferrer">{t(r.nome)}</a>)}</>

    // Endereço guardado de um procedimento que saiu do ar: volta para o começo em vez de ficar em branco.
    const perdida = !miolo
    useEffect(() => { if (perdida) setTela({ t: 'inicio' }) }, [perdida])

    const abas = [['inicio', 'Início', Home], ...(d.marcar ? [['marcar', 'Marcar', CalendarDays] as const] : []), ...(d.cuidados ? [['cuidados', 'Cuidados', Heart] as const] : []), ['contato', 'Contato', MessageCircle]] as const
    return (
        <div className="apl" lang={d.idioma} style={coresDaMarca(d.cor)}>
            <div className="apl-casca">
                <main className="apl-tela">{miolo}</main>
                <div className="apl-rodape">
                    {barra || <nav className="apl-nav">{abas.map(([id, rotulo, Icone]) => (
                        <button type="button" key={id} aria-current={ABAS[tela.t] === id ? 'page' : undefined} onClick={() => ir({ t: id })}><Icone size={21} strokeWidth={1.6} aria-hidden />{t(rotulo)}</button>
                    ))}</nav>}
                </div>
            </div>
        </div>
    )
}

/** No meio da marcação o menu não aparece: o segundo toque em "Agendar horário" caía em "Cuidados", que fica no mesmo lugar. */
const PeDaEscolha = ({ children }: { children: React.ReactNode }) => <div className="apl-barra" data-pe-da-escolha><p className="apl-fraco" style={{ flex: 1, textAlign: 'center' }}>{children}</p></div>

const Resumo = ({ foto, nome, titulo, sobre }: { foto: string | null; nome: string; titulo: string; sobre: string }) => (
    <div className="apl-resumo"><span><Foto src={foto} letra={nome} /></span><div><b>{titulo}</b><small>{sobre}</small></div></div>
)

function Galeria({ p, trabalhos, t, aoVoltar }: { p: Procedimento; trabalhos: Trabalho[]; t: ReturnType<typeof tradutor>; aoVoltar: () => void }) {
    const [n, setN] = useState(0)
    const video = useRef<HTMLVideoElement>(null)
    const w = trabalhos[n]
    const ROTULO: Record<TipoTrabalho, string> = { antes_depois: 'Antes', foto: 'Ver foto', video: 'Ver vídeo', pdf: 'Ver PDF' }
    return <>
        <div className="apl-galeria">
            <Voltar solto onClick={aoVoltar} t={t} />
            {!w ? <Foto letra={p.nome} />
                : w.tipo === 'antes_depois' && w.antes ? <AntesDepois key={w.id} antes={w.antes} depois={w.url} t={t} />
                    : w.tipo === 'video' ? <video key={w.id} ref={video} src={w.url} controls playsInline preload="metadata" />
                        : w.tipo === 'pdf' ? <a href={w.url} target="_blank" rel="noopener noreferrer"><FileText size={44} strokeWidth={1.3} aria-hidden />{t('Abrir o PDF')}</a>
                            : <Foto key={w.id} src={w.url} alt={w.legenda || p.nome} />}
        </div>
        {w?.legenda && <p className="apl-fraco">{w.legenda}</p>}
        {trabalhos.length > 1 && <div className="apl-minis">{trabalhos.map((y, i) => (
            <button type="button" key={y.id} aria-pressed={i === n} aria-label={`${y.legenda || t(ROTULO[y.tipo])} (${i + 1})`} onClick={() => setN(i)}>
                {y.tipo === 'video' ? <Play size={20} aria-hidden /> : y.tipo === 'pdf' ? <FileText size={20} aria-hidden /> : <Foto src={y.url} />}
            </button>
        ))}</div>}
    </>
}
