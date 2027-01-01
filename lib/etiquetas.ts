// As partes que a IARA preenche na hora de mandar. Gravado é {nome_cliente}; na tela, a dona lê [nome da cliente].
// Só muda o que ela vê: o que sai e o que fica no banco continuam iguais.

export const ETIQUETAS: Record<string, string> = {
    '{nome_cliente}': 'nome da cliente', '{nome}': 'nome da cliente', '{dia}': 'dia', '{horario}': 'hora',
    '{clinica}': 'nome da clínica', '{endereco_clinica}': 'endereço da clínica', '{link_maps}': 'link do mapa',
    '{link_anamnese}': 'link da ficha de saúde', '{link_avaliacao_google}': 'link da avaliação no Google',
    '{desconto}': 'desconto', '{validade}': 'dias de validade',
}
type Traduz = (texto: string) => string
export const etiqueta = (codigo: string, t: Traduz = x => x) => `[${t(ETIQUETAS[codigo])}]`

const literal = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const paraTela = (texto: string, codigos: readonly string[], t?: Traduz) =>
    codigos.reduce((s, c) => s.replace(new RegExp(literal(c), 'gi'), () => etiqueta(c, t)), texto)

/** Vale a etiqueta na língua da tela e em português: quem troca a língua no meio não perde nada. */
export const paraGravar = (texto: string, codigos: readonly string[], t?: Traduz) =>
    codigos.reduce((s, c) => [etiqueta(c, t), etiqueta(c)].reduce((x, e) => x.replace(new RegExp(literal(e), 'gi'), () => c), s), texto)
