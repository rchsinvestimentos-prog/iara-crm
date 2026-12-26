import sharp from 'sharp'

/**
 * A foto dá para enxergar? Segunda tranca, no servidor: a câmera guiada já
 * confere no aparelho, mas a rota é pública e recebe o que mandarem.
 * Pega foto preta, branca, lisa (câmera tampada) e arquivo que não é imagem.
 *
 * O mesmo arquivo vive no CRM e na IARA.
 */
export type LeituraDaLuz = { ok: true } | { ok: false; motivo: string }

export async function fotoTemLuz(foto: string): Promise<LeituraDaLuz> {
    const partes = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/.exec(foto)
    if (!partes) return { ok: false, motivo: 'A foto chegou vazia ou corrompida. Tire outra.' }

    let cinza: { mean: number; stdev: number }
    let menorLado: number
    try {
        const imagem = sharp(Buffer.from(partes[1], 'base64'), { limitInputPixels: 50_000_000 })
        const { width = 0, height = 0 } = await imagem.metadata()
        menorLado = Math.min(width, height)
        const { data, info } = await imagem.resize(160, 160, { fit: 'inside' }).flatten({ background: '#000' })
            .greyscale().raw().toBuffer({ resolveWithObject: true })
        cinza = (await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).stats()).channels[0]
    } catch (err) {
        console.error('[fotoTemLuz] não abriu a foto:', err)
        return { ok: false, motivo: 'Não conseguimos abrir a sua foto. Tire outra. Se repetir, avise quem te mandou o link.' }
    }

    if (menorLado < 200) return { ok: false, motivo: 'A foto ficou pequena demais. Tire outra.' }
    if (cinza.mean < 28) return { ok: false, motivo: 'A foto ficou escura. Vá para um lugar mais claro e tire outra.' }
    if (cinza.mean > 245) return { ok: false, motivo: 'A foto ficou clara demais. Saia da luz direta e tire outra.' }
    if (cinza.stdev < 8) return { ok: false, motivo: 'Não dá para ver nada na foto. Veja se a câmera está tampada e tire outra.' }
    return { ok: true }
}
