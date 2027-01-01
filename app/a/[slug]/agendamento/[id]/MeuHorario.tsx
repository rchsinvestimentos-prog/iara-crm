'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormaDoSinal } from '@/lib/formas-pagamento'
import type { ContaDoSinal } from '@/lib/aplicativo'
import { linkNaLingua, type Lingua } from '@/lib/lingua'
import { tradutor } from '../../../textos'
import { Bilhete, CampoTelefone, ComoPagar, Conta, coresDaMarca, diaPorExtenso, duracaoCurta, EscolherHora, linkDoWhatsapp, pedir, Sugestoes, telefoneCompleto, Voltar, type Dia, type Escolha } from '../../../pecas'

type Horario = {
    id: string; procedimento: string; procedimentoId: number | null; data: string; horario: string; status: string; duracao: number; profissionalId: string; nomeProfissional: string
    sinal: string; conta: ContaDoSinal | null; formas: FormaDoSinal[]; naoPodeMexer: string | null; cuidadosAntes: string; cuidadosDepois: string; whatsapp: string; endereco: string; hoje: string | null; ultimoDia: string | null
}

const SITUACAO: Record<string, string> = { confirmado: 'Confirmado', pendente: 'Esperando confirmação ou sinal', cancelado: 'Desmarcado', realizado: 'Realizado', faltou: 'Faltou', no_show: 'Faltou' }

export default function MeuHorario({ id, slug, idioma, lingua, pais, cor }: { id: string; slug: string; idioma: string; lingua: Lingua | null; pais: string; cor: string }) {
    const t = useMemo(() => tradutor(idioma), [idioma])
    const [h, setH] = useState<Horario | null>(null), [erro, setErro] = useState('')
    const [modo, setModo] = useState<'ver' | 'mudar' | 'desmarcar'>('ver')
    const [escolha, setEscolha] = useState<Escolha | null>(null), [versao, setVersao] = useState(0)
    const [tel, setTel] = useState(''), [oPais, setPais] = useState(pais), [motivo, setMotivo] = useState('')
    const [aviso, setAviso] = useState(''), [sugestoes, setSugestoes] = useState<Dia[]>([]), [bom, setBom] = useState(''), [enviando, setEnviando] = useState(false)

    const buscar = useCallback(async () => {
        const r = await pedir(linkNaLingua(`/api/agendamento-publico/detalhe?id=${encodeURIComponent(id)}`, lingua))
        if (r.ok) { setH(r.dados as Horario); setErro('') } else setErro(r.dados.error || 'Não consegui abrir o agendamento agora')
    }, [id, lingua])
    useEffect(() => { buscar() }, [buscar])

    const abrir = (m: typeof modo) => { setModo(m); setAviso(''); setSugestoes([]); setBom(''); setEscolha(null); window.scrollTo(0, 0) }

    async function enviar() {
        const telefone = telefoneCompleto(oPais, tel)
        if (!telefone) return setAviso('Escreva o WhatsApp que você usou para marcar')
        setEnviando(true); setAviso(''); setSugestoes([])
        const r = modo === 'mudar'
            ? await pedir('/api/agendamento-publico/alterar', { method: 'PUT', body: { agendamentoId: id, telefone, novaData: escolha!.data, novoHorario: escolha!.horario, idioma: lingua } })
            : await pedir('/api/agendamento-publico/cancelar', { method: 'PUT', body: { agendamentoId: id, telefone, motivo, idioma: lingua } })
        setEnviando(false)
        if (!r.ok) {
            setAviso(r.dados.error || 'Não consegui mudar agora. Tente de novo em instantes.')
            if (r.dados.motivo) { setSugestoes(r.dados.sugestoes || []); setEscolha(null); setVersao(v => v + 1) }
            return
        }
        const feito = modo === 'mudar' ? 'Horário mudado' : 'Horário desmarcado'
        await buscar(); abrir('ver'); setBom(feito)
    }

    const casca = (miolo: React.ReactNode, barra?: React.ReactNode) => (
        <div className="apl" lang={idioma} style={coresDaMarca(cor)}><div className="apl-casca"><main className="apl-tela">{miolo}</main>{barra && <div className="apl-rodape">{barra}</div>}</div></div>
    )
    if (!h) return casca(erro
        ? <><h1 className="apl-h3">{t('O seu horário')}</h1><div className="apl-aviso" role="alert"><p>{t(erro)}</p><button type="button" className="apl-lk" onClick={buscar}>{t('Tentar de novo')}</button></div><a className="apl-cta" href={linkNaLingua(`/a/${slug}`, lingua)}>{t('Voltar ao início')}</a></>
        : <p className="apl-fraco" role="status">…</p>)

    const vivo = ['pendente', 'confirmado'].includes(h.status), zap = h.whatsapp ? linkDoWhatsapp(h.whatsapp) : null
    const avisoNaTela = aviso && <div className="apl-aviso" role="alert"><p>{t(aviso)}</p><Sugestoes lista={sugestoes} idioma={idioma} t={t} onEscolha={e => { setEscolha(e); setAviso(''); setSugestoes([]) }} /></div>
    const telefone = <CampoTelefone pais={oPais} valor={tel} onPais={setPais} onValor={setTel} t={t} rotulo={t('Escreva o WhatsApp que você usou para marcar')} />

    if (modo === 'mudar') return casca(<>
        <div className="apl-topo"><Voltar onClick={() => abrir('ver')} t={t} /><h1>{t('Mudar o horário')}</h1></div>
        <p className="apl-fraco">{h.procedimento} {t('com')} {h.nomeProfissional}. {diaPorExtenso(h.data, idioma)}, {h.horario}</p>
        {avisoNaTela}
        <EscolherHora profissionalId={h.profissionalId} procedimentoId={null} mudando={id} duracao={h.duracao} hoje={h.hoje!} ultimoDia={h.ultimoDia!} idioma={idioma} t={t} escolha={escolha} onEscolha={setEscolha} versao={versao} />
        {escolha && telefone}
    </>, escolha && <div className="apl-barra"><div><small>{diaPorExtenso(escolha.data, idioma).split(',')[0]}, {Number(escolha.data.slice(8))}</small><b>{escolha.horario}</b></div><button type="button" className="apl-cta" disabled={enviando} onClick={enviar}>{enviando ? t('Confirmando') : t('Confirmar')}</button></div>)

    if (modo === 'desmarcar') return casca(<>
        <div className="apl-topo"><Voltar onClick={() => abrir('ver')} t={t} /><h1>{t('Quer mesmo desmarcar?')}</h1></div>
        <p className="apl-fraco">{h.procedimento} {t('com')} {h.nomeProfissional}. {diaPorExtenso(h.data, idioma)}, {h.horario}</p>
        {telefone}
        <div className="apl-campo"><label htmlFor="apl-motivo">{t('Motivo (se quiser contar)')}</label><textarea id="apl-motivo" maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} /></div>
        {avisoNaTela}
        <div className="apl-pilha"><button type="button" className="apl-cta" disabled={enviando} onClick={enviar}>{enviando ? t('Confirmando') : t('Sim, desmarcar')}</button><button type="button" className="apl-lk" onClick={() => abrir('ver')}>{t('Não, manter')}</button></div>
    </>)

    return casca(<>
        {bom && <p className="apl-aviso bom" role="status">{t(bom)}</p>}
        <Bilhete marca={vivo || h.status === 'realizado' ? h.status === 'pendente' ? '…' : '✓' : '×'} titulo={t(SITUACAO[h.status] || 'O seu horário')} data={h.data} horario={h.horario} idioma={idioma}
            linhas={[[t('Procedimento'), h.procedimento], [t('Com'), h.nomeProfissional], [t('Duração'), duracaoCurta(h.duracao)], [t('Onde'), h.endereco]]} />
        {h.sinal && <><p className="apl-fraco">{t('Falta o sinal de {v}.', { v: h.sinal })} {t('O horário está guardado para você, mas só fica confirmado depois do sinal.')}</p>{h.conta && <Conta conta={h.conta} t={t} />}<ComoPagar formas={h.formas} zap={zap} t={t} /></>}
        {vivo && h.cuidadosAntes && <section className="apl-caixa"><span className="apl-etq">{t('Antes de vir')}</span><p className="apl-texto">{h.cuidadosAntes}</p></section>}
        {h.status === 'realizado' && h.cuidadosDepois && <section className="apl-caixa"><span className="apl-etq">{t('Depois do procedimento')}</span><p className="apl-texto">{h.cuidadosDepois}</p></section>}
        {vivo && h.naoPodeMexer && <p className="apl-fraco">{t(h.naoPodeMexer)}</p>}
        <div className="apl-pilha">
            {vivo && !h.naoPodeMexer && <>{h.hoje && h.ultimoDia && <button type="button" className="apl-cta" onClick={() => abrir('mudar')}>{t('Mudar horário')}</button>}<button type="button" className="apl-cta vazado" onClick={() => abrir('desmarcar')}>{t('Desmarcar')}</button></>}
            {vivo && h.naoPodeMexer && zap && <a className="apl-cta" href={zap} target="_blank" rel="noopener noreferrer">{t('Falar com a clínica')}</a>}
            {!vivo && <a className="apl-cta" href={linkNaLingua(`/a/${slug}`, lingua)}>{t('Marcar outro horário')}</a>}
            {vivo && <a className="apl-lk" href={linkNaLingua(`/a/${slug}`, lingua)}>{t('Voltar ao início')}</a>}
        </div>
    </>)
}
