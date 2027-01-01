'use client'
// Os horários de uma cliente, com dia e hora: na primeira aba da ficha e em quem está só na agenda (lib/contatos.ts, soNaAgenda).

import { createPortal } from 'react-dom'
import { Calendar, X } from 'lucide-react'
import type { DaAgenda } from '@/lib/contatos'
import AnotacaoDela, { FaixaDeAlergia } from '@/components/AnotacaoDela'
import { useT } from '@/components/IdiomaProvider'
import { diaNoFuso, duracaoCurta } from '@/lib/agenda/calculo'
import { alergiasDoTexto } from '@/lib/alergia'
import { frasesDaConta, type Conta } from '@/lib/agenda/conta'
import { mesmaPessoa } from '@/lib/nomes'
import { numeroParaWhatsapp } from '@/lib/telefone'

export type HorarioDela = { id: string; data: string; horario: string; procedimento: string; status: string; duracao?: number | null; observacao?: string | null; nomePaciente?: string; profissional?: { nome: string } | null; conta?: Conta; semLer?: boolean; valor?: unknown }

const SITUACAO: Record<string, string> = { pendente: 'Pendente', confirmado: 'Confirmado', realizado: 'Realizado', cancelado: 'Cancelado', reagendado: 'Reagendado', rejeitado: 'Recusado', noshow: 'Não compareceu' }
const borda = { border: '1px solid var(--border-default)', background: 'var(--bg-card)' }
export const telefoneLegivel = (tel: string) => (numeroParaWhatsapp(tel) ? `+${numeroParaWhatsapp(tel)}` : tel)

export function HorariosDaCliente({ lista, fuso, de, moeda }: { lista: HorarioDela[]; fuso: string; /** com ela, cada horário diz o que entrou e o que falta */ moeda?: string; /** o nome da ficha: horário de outra pessoa com este número aparece com o nome dela */ de?: string | null }) {
    const { t, locale } = useT()
    const dinheiro = (v: number) => v.toLocaleString(locale, moeda ? { style: 'currency', currency: moeda } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const agora = `${diaNoFuso(Date.now(), fuso)} ${new Date().toLocaleTimeString('en-GB', { timeZone: fuso, hour: '2-digit', minute: '2-digit' })}`
    const quando = (h: HorarioDela) => `${h.data.slice(0, 10)} ${h.horario}`
    const vemAi = (h: HorarioDela) => ['pendente', 'confirmado'].includes(h.status) && quando(h) >= agora
    const proximos = lista.filter(vemAi).sort((a, b) => quando(a).localeCompare(quando(b)))
    const anteriores = lista.filter(h => !vemAi(h)).sort((a, b) => quando(b).localeCompare(quando(a)))
    return (
        <div data-horarios-dela className="grid md:grid-cols-2 gap-5 text-left text-[13px]" style={{ color: 'var(--text-primary)' }}>
            {([['Próximos horários', proximos, 'Nenhum horário marcado daqui para a frente.'], ['Horários anteriores', anteriores, 'Nenhum horário anterior.']] as const).map(([titulo, horarios, vazio]) => (
                <section key={titulo}>
                    <h3 className="text-[14px] font-bold mb-2 flex items-center gap-1.5"><Calendar size={15} className="text-destaque-texto" /> {t(titulo)}</h3>
                    {!horarios.length && <p style={{ color: 'var(--text-secondary)' }}>{t(vazio)}</p>}
                    <ul className="space-y-2">
                        {horarios.map(h => (
                            <li key={h.id} className="rounded-xl px-3 py-2.5" style={borda}>
                                <p className="font-semibold">{new Date(`${h.data.slice(0, 10)}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}{h.status === 'realizado' && h.duracao === 0 ? '' : `, às ${h.horario}`}</p>
                                <p>{h.procedimento}{h.duracao ? ` · ${duracaoCurta(h.duracao)}` : ''}{h.profissional ? ` · com ${h.profissional.nome}` : ''}</p>
                                <p style={{ color: 'var(--text-secondary)' }}>{SITUACAO[h.status] || h.status}{de && h.nomePaciente && !mesmaPessoa(h.nomePaciente, de) ? ` · marcado para ${h.nomePaciente}` : ''}</p>
                                {moeda !== undefined && frasesDaConta(t, dinheiro, { ...h, gravado: h.valor ? Number(h.valor) : null }).map(f => <p key={f} data-conta className="font-semibold">{f}</p>)}
                                {h.observacao && <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>{h.observacao}</p>}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    )
}

/** Quem tem horário e divide o WhatsApp com outra cliente: é uma pessoa própria na lista, sem ficha separada. */
export function PessoaDaAgenda({ pessoa, fuso, moeda, juntando, onJuntar, onFechar, onAbrirFicha, onAnotou }: { pessoa: DaAgenda; fuso: string; moeda: string; juntando: boolean; /** ela diz que são a mesma pessoa */ onJuntar: () => void; onFechar: () => void; onAbrirFicha: (id: number) => void; onAnotou: (notas: string) => void }) {
    const { t } = useT()
    const dona = pessoa.ficha
    return createPortal(
        <div data-pele="maison" className="fixed inset-0 z-50 grid place-items-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onFechar}>
            <div data-pessoa-da-agenda role="dialog" aria-modal="true" aria-labelledby="pessoa-nome" onClick={e => e.stopPropagation()}
                className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto rounded-2xl p-5 space-y-4" style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 id="pessoa-nome" className="text-[18px] font-bold">{pessoa.nome}</h2>
                        <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>{telefoneLegivel(pessoa.telefone)}{dona ? ` · mesmo WhatsApp de ${dona.nome || 'outra cliente'}` : ''}</p>
                    </div>
                    <button type="button" onClick={onFechar} aria-label="Fechar" className="w-11 h-11 grid place-items-center rounded-xl cursor-pointer shrink-0" style={borda}><X size={18} /></button>
                </div>
                <FaixaDeAlergia alergias={alergiasDoTexto(pessoa.notas)} className="rounded-xl px-4 py-3" />
                {pessoa.horarios[0] && <AnotacaoDela agendamentoId={pessoa.horarios[0].id} nome={pessoa.nome} notas={pessoa.notas ?? null} onSalvo={onAnotou} />}
                <HorariosDaCliente lista={pessoa.horarios} fuso={fuso} moeda={moeda} />
                {dona && <div className="rounded-xl px-3 py-3 text-[13px] space-y-2" style={borda}>
                    <p>{t('Este WhatsApp está na ficha de {outro}. Se {nome} e {outro} são a mesma pessoa, junte aqui. Se não são, não precisa fazer nada: a ficha de uma não aparece na outra.', { nome: pessoa.nome, outro: dona.nome || t('outra cliente') })}</p>
                    <div className="flex flex-wrap gap-2">
                        {pessoa.horarios.length > 0 && <button type="button" data-e-a-mesma disabled={juntando} onClick={onJuntar} className="min-h-[44px] px-4 rounded-xl font-semibold cursor-pointer" style={{ background: 'var(--destaque-fundo)', color: '#FFF' }}>{t('É a mesma pessoa')}</button>}
                        <button type="button" onClick={() => onAbrirFicha(dona.id)} className="min-h-[44px] px-4 rounded-xl font-semibold cursor-pointer" style={borda}>{t('Abrir a ficha de {nome}', { nome: dona.nome || t('outra cliente') })}</button>
                    </div>
                </div>}
            </div>
        </div>, document.body)
}
