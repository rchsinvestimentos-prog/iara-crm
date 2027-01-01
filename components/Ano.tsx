'use client'

import { useSyncExternalStore } from 'react'

const semAviso = () => () => {}
/** Lido só na tela: a página é montada uma vez e fica guardada, e a data escrita na montagem ficaria velha e daria erro. */
const useAgora = (ler: () => string) => useSyncExternalStore(semAviso, ler, () => '')

export default function Ano() {
    return <>{useAgora(() => String(new Date().getFullYear()))}</>
}

/** "sexta-feira, 1 de janeiro" */
export function DiaDeHoje() {
    return <>{useAgora(() => new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}</>
}
