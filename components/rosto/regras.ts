/**
 * As regras da câmera guiada: olha um quadro e diz se a foto serve ou o que a
 * pessoa precisa fazer. Só DETECTA um rosto; não reconhece quem é.
 *
 * O mesmo arquivo vive no CRM (contrato) e na IARA (anamnese). Mudou aqui,
 * mude lá.
 */

export interface Ponto { x: number; y: number }

export interface Medida {
    /** Rostos achados no quadro, cada um com os pontos do MediaPipe (0 a 1). */
    rostos: Ponto[][]
    /** Largura dividida pela altura do quadro. */
    proporcao: number
    /** Luz média do rosto, de 0 (preto) a 255 (branco). null = sem rosto. */
    luzDoRosto: number | null
    /** Luz média do quadro inteiro. */
    luzDoQuadro: number
}

export interface Leitura {
    boa: boolean
    /** Dá para fotografar no botão, mesmo sem a posição perfeita. */
    serve: boolean
    aviso: string
    centro: Ponto | null
}

/** Abaixo disto a imagem é preta: câmera abrindo, tampada ou presa em outro programa. */
export const LUZ_DE_QUADRO_PRETO = 10

// Baixo de propósito: pele escura bem iluminada fica perto de 50.
const LUZ_MINIMA = 42
const LUZ_MAXIMA = 235
// Altura do rosto (testa ao queixo) dentro do quadro.
const ROSTO_GRANDE = 0.6
const ROSTO_PEQUENO = 0.3

const distancia = (a: Ponto, b: Ponto, proporcao: number) =>
    Math.hypot((a.x - b.x) * proporcao, a.y - b.y)

function olhoAberto(p: Ponto[], proporcao: number): boolean {
    // Altura do olho dividida pela largura; fechado fica perto de 0,08.
    const direito = distancia(p[159], p[145], proporcao) / distancia(p[33], p[133], proporcao)
    const esquerdo = distancia(p[386], p[374], proporcao) / distancia(p[362], p[263], proporcao)
    return Math.max(direito, esquerdo) > 0.13
}

export function lerQuadro(m: Medida): Leitura {
    const nao = (aviso: string, centro: Ponto | null = null, serve = false): Leitura => ({ boa: false, serve, aviso, centro })

    if (m.luzDoQuadro < LUZ_DE_QUADRO_PRETO) return nao('A imagem está preta')
    if (m.rostos.length === 0) return nao('Mostre o rosto inteiro')
    if (m.rostos.length > 1) return nao('Só você na foto, por favor')

    const p = m.rostos[0]
    let x1 = 1, x2 = 0, y1 = 1, y2 = 0
    for (const q of p) {
        if (q.x < x1) x1 = q.x
        if (q.x > x2) x2 = q.x
        if (q.y < y1) y1 = q.y
        if (q.y > y2) y2 = q.y
    }
    const altura = y2 - y1
    const largura = x2 - x1
    const centro = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }

    if (altura > ROSTO_GRANDE || largura > 0.72) return nao('Afaste um pouco o rosto', centro)

    // Os pontos vão da testa ao queixo: sobra um respiro em cima para o cabelo.
    const inteiro = x1 > 0.03 && x2 < 0.97 && y1 - altura * 0.18 > 0 && y2 < 0.97
    if (!inteiro) {
        if (y1 - altura * 0.18 <= 0) return nao('Abaixe um pouco o rosto', centro)
        if (y2 >= 0.97) return nao('Levante um pouco o rosto', centro)
        return nao('Fique no meio do contorno', centro)
    }

    if (altura < ROSTO_PEQUENO) return nao('Chegue um pouco mais perto', centro)

    const luz = m.luzDoRosto ?? 0
    if (luz < LUZ_MINIMA) return nao('Está escuro. Fique de frente para a luz', centro)
    if (luz > LUZ_MAXIMA) return nao('Luz demais. Saia da luz direta', centro)

    // Daqui em diante já é uma foto que serve: falta só capricho.
    if (centro.x < 0.33 || centro.x > 0.67 || centro.y < 0.3 || centro.y > 0.7) {
        return nao('Fique no meio do contorno', centro, true)
    }

    // Nariz (1) no meio das bochechas (234 e 454) = de frente.
    const lado = (p[1].x - p[234].x) / (p[454].x - p[234].x)
    if (!(lado > 0.3 && lado < 0.7)) return nao('Olhe de frente para a câmera', centro, true)

    if (!olhoAberto(p, m.proporcao)) return nao('Abra bem os olhos', centro, true)

    return { boa: true, serve: true, aviso: 'Ótimo! Fique assim', centro }
}

/** Luz média (0 a 255) de um pedaço da imagem. */
export function luzMedia(ctx: CanvasRenderingContext2D, x: number, y: number, l: number, a: number): number {
    const X = Math.max(0, Math.floor(x)), Y = Math.max(0, Math.floor(y))
    const L = Math.min(ctx.canvas.width - X, Math.ceil(l)), A = Math.min(ctx.canvas.height - Y, Math.ceil(a))
    if (L < 1 || A < 1) return 0
    const d = ctx.getImageData(X, Y, L, A).data
    let soma = 0
    for (let i = 0; i < d.length; i += 4) soma += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
    return soma / (d.length / 4)
}
