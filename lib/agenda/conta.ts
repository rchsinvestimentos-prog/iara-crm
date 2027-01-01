// O que a ficha diz do dinheiro de um horário. Serve na tela: sem banco aqui.

/** `valor` null = o serviço não tem preço escrito. `entrou` null = o sinal está pago e ninguém escreveu de quanto é. `falta` null = não dá para saber. `minimo` = o serviço é "a partir de" ou tem faixa: o preço pode ser maior. */
export type Conta = { valor: number | null; entrou: number | null; falta: number | null; minimo?: boolean }
/** `gravado` = o preço escrito no próprio horário. O do catálogo vale para o que vai acontecer, e não para contar o que já foi pago. */
export type ComConta = { status: string; conta?: Conta; semLer?: boolean; gravado?: number | null }
type T = (texto: string, v?: Record<string, string>) => string

export function frasesDaConta(t: T, dinheiro: (v: number) => string, h: ComConta): string[] {
    const { conta, status } = h
    if (!conta) return []
    const entrou = conta.entrou ? t('Sinal pago {valor}', { valor: dinheiro(conta.entrou) }) : conta.entrou === null ? t('Sinal pago, sem valor cadastrado') : ''
    if (status === 'realizado') return h.gravado ? [t('Valor investido: {valor}', { valor: dinheiro(h.gravado) })] : []
    if (h.semLer) return [t('Não consegui ler o valor deste horário agora.')]
    if (!['pendente', 'confirmado'].includes(status)) return entrou ? [entrou] : []
    if (conta.valor === null) return [[entrou, t('serviço sem preço')].filter(Boolean).join(' · ')]
    const resto = conta.falta === null ? t('serviço de {valor}', { valor: dinheiro(conta.valor) }) : conta.falta > 0 ? t(entrou ? 'Falta {valor}' : 'Falta receber {valor}', { valor: dinheiro(conta.falta) }) : t('nada a receber')
    return [[entrou, resto, conta.minimo && t('o preço pode ser maior')].filter(Boolean).join(' · ')]
}
