'use client'

import { useState } from 'react'
import { useT } from '@/components/IdiomaProvider'
import { linguaDasClientes, nomeParaAsClientes } from '@/lib/nome-do-procedimento'
import type { Lingua, Traducoes } from '@/lib/lingua'

/**
 * Nome em português e clientes que leem outra língua: diz o que elas leem e deixa mudar. A sugestão da lista já vale na página
 * da cliente; sem sugestão, avisa que falta. `aoSalvar` = a tela grava depois, no botão dela. `reservar` = o lugar existe
 * desde o começo, mesmo sem nada a dizer: a linha surgia no meio da digitação e empurrava Valor e Duração.
 */
export default function NomeParaCliente({ nome, idiomaClinica, pais, traducoes, onMudar, trava = false, aoSalvar = false, reservar = false }: {
    nome: string; idiomaClinica: string | null | undefined; pais: string | null | undefined; traducoes: Traducoes | undefined
    onMudar: (lingua: Lingua, nome: string) => void; trava?: boolean; aoSalvar?: boolean; reservar?: boolean
}) {
    const { t } = useT()
    const [escrito, setEscrito] = useState<string | null>(null)
    const lingua = linguaDasClientes(idiomaClinica, pais), altura = reservar ? 'mt-2 min-h-[136px] sm:min-h-[96px]' : 'mt-2 min-h-[96px]', vazio = reservar ? <div className={altura} /> : null
    if (!lingua || !nome.trim()) return lingua || reservar ? vazio : null
    const n = nomeParaAsClientes(nome, lingua, traducoes), idioma = t(lingua === 'es' ? 'espanhol' : 'inglês')
    if (!n.falta && !n.traduzido) return vazio
    const usar = (texto: string) => { onMudar(lingua, texto); setEscrito(null) }, botao = 'px-4 min-h-[44px] rounded-xl font-semibold cursor-pointer', borda = { border: '1px solid var(--border-default)' }
    const semNome = n.falta && !n.sugestao

    return (
        <div data-nome-para-cliente={n.traduzido ? 'pronto' : semNome ? 'falta' : 'sugestao'} className={`text-[13px] ${altura}`} style={{ color: 'var(--text-primary)' }}>
            {escrito === null ? <>
                <p className="min-h-[40px] line-clamp-4" style={semNome ? { color: 'var(--aviso-amarelo)' } : undefined}>{semNome
                    ? t('Falta o nome em {idioma}. Hoje elas leem em português: “{nome}”.', { idioma, nome })
                    : <>{t('Em {idioma}, suas clientes leem:', { idioma })} <b>{n.leem}</b>.{aoSalvar && ` ${t('Vale depois que você salvar.')}`}</>}</p>
                <div className="flex flex-wrap gap-2 mt-1">
                    {!n.traduzido && n.sugestao && <button type="button" data-nome-certo className={botao} style={borda} disabled={trava} onClick={() => usar(n.sugestao!)}>{t('Está certo')}</button>}
                    <button type="button" data-nome-mudar className={botao} style={borda} disabled={trava} onClick={() => setEscrito(semNome ? '' : n.leem)}>{t(semNome ? 'Escrever o nome' : 'Mudar')}</button>
                    {semNome && <button type="button" data-nome-igual className={botao} style={borda} disabled={trava} onClick={() => usar(nome)}>{t('Deixar como está')}</button>}
                </div>
            </> : <div className="space-y-2">
                <input lang={lingua} autoFocus className="input-field" value={escrito} maxLength={200} aria-label={t('Nome em {idioma}', { idioma })} onChange={e => setEscrito(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary" disabled={trava || !escrito.trim()} onClick={() => usar(escrito.trim())}>{t('Usar este nome')}</button>
                    <button type="button" className={botao} style={borda} onClick={() => setEscrito(null)}>{t('Voltar')}</button>
                </div>
            </div>}
        </div>
    )
}
