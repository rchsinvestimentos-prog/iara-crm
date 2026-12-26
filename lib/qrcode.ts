// QR code desenhado aqui dentro. O link da ficha é pessoal: não pode ir para um
// site de fora só para virar imagem.
// Modo de bytes, correção L, versões 1 a 14 (até 458 bytes).

const CORRECAO = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30]
const BLOCOS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4]

function modulosDeDados(v: number): number {
    let n = (16 * v + 128) * v + 64
    if (v >= 2) {
        const a = Math.floor(v / 7) + 2
        n -= (25 * a - 10) * a - 55
        if (v >= 7) n -= 36
    }
    return n
}

function vezes(x: number, y: number): number {
    let z = 0
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d)
        z ^= ((y >>> i) & 1) * x
    }
    return z
}

function restoReedSolomon(dados: number[], grau: number): number[] {
    const divisor = Array<number>(grau - 1).fill(0).concat(1)
    let raiz = 1
    for (let i = 0; i < grau; i++) {
        for (let j = 0; j < grau; j++) divisor[j] = vezes(divisor[j], raiz) ^ (divisor[j + 1] || 0)
        raiz = vezes(raiz, 2)
    }
    const resto = Array<number>(grau).fill(0)
    for (const b of dados) {
        const fator = b ^ resto.shift()!
        resto.push(0)
        divisor.forEach((d, i) => { resto[i] ^= vezes(d, fator) })
    }
    return resto
}

/** Devolve a grade do QR (true = quadradinho escuro), ou null se o texto não couber. */
export function gradeDoQr(texto: string): boolean[][] | null {
    const bytes = [...new TextEncoder().encode(texto)]
    let v = 1
    let capacidade = 0
    for (; v <= 14; v++) {
        capacidade = Math.floor(modulosDeDados(v) / 8) - CORRECAO[v - 1] * BLOCOS[v - 1]
        if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= capacidade * 8) break
    }
    if (v > 14) return null

    // 1. Dados, com o preenchimento padrão até encher
    const bits: number[] = []
    const poe = (valor: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1) }
    poe(4, 4)
    poe(bytes.length, v < 10 ? 8 : 16)
    bytes.forEach(b => poe(b, 8))
    poe(0, Math.min(4, capacidade * 8 - bits.length))
    poe(0, (8 - (bits.length % 8)) % 8)
    for (let p = 0xec; bits.length < capacidade * 8; p ^= 0xec ^ 0x11) poe(p, 8)
    const dados: number[] = []
    for (let i = 0; i < bits.length; i += 8) dados.push(parseInt(bits.slice(i, i + 8).join(''), 2))

    // 2. Blocos com correção de erro, intercalados
    const total = Math.floor(modulosDeDados(v) / 8)
    const nBlocos = BLOCOS[v - 1]
    const nCorrecao = CORRECAO[v - 1]
    const curtos = nBlocos - (total % nBlocos)
    const tamCurto = Math.floor(total / nBlocos) - nCorrecao
    const blocos: { d: number[]; c: number[] }[] = []
    for (let i = 0, k = 0; i < nBlocos; i++) {
        const d = dados.slice(k, k + tamCurto + (i < curtos ? 0 : 1))
        k += d.length
        blocos.push({ d, c: restoReedSolomon(d, nCorrecao) })
    }
    const final: number[] = []
    for (let i = 0; i <= tamCurto; i++) blocos.forEach(b => { if (i < b.d.length) final.push(b.d[i]) })
    for (let i = 0; i < nCorrecao; i++) blocos.forEach(b => final.push(b.c[i]))

    // 3. Desenho fixo: cantos, linhas de tempo, alinhamento, versão
    const n = v * 4 + 17
    const g = Array.from({ length: n }, () => Array<boolean>(n).fill(false))
    const fixo = Array.from({ length: n }, () => Array<boolean>(n).fill(false))
    const pinta = (x: number, y: number, escuro: boolean) => { g[y][x] = escuro; fixo[y][x] = true }
    for (let i = 0; i < n; i++) { pinta(6, i, i % 2 === 0); pinta(i, 6, i % 2 === 0) }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy))
            if (x >= 0 && x < n && y >= 0 && y < n) pinta(x, y, d !== 2 && d !== 4)
        }
    }
    if (v > 1) {
        const q = Math.floor(v / 7) + 2
        const passo = Math.ceil((v * 4 + 4) / (q * 2 - 2)) * 2
        const pos = [6]
        for (let p = n - 7; pos.length < q; p -= passo) pos.splice(1, 0, p)
        pos.forEach((x, i) => pos.forEach((y, j) => {
            if ((i === 0 && j === 0) || (i === 0 && j === q - 1) || (i === q - 1 && j === 0)) return
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pinta(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
        }))
    }
    if (v >= 7) {
        let r = v
        for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25)
        const b = (v << 12) | r
        for (let i = 0; i < 18; i++) {
            const a = n - 11 + (i % 3), c = Math.floor(i / 3), e = ((b >>> i) & 1) === 1
            pinta(a, c, e); pinta(c, a, e)
        }
    }
    // Formato: correção L com máscara 0
    let r = 1 << 3
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537)
    const formato = ((1 << 13) | r) ^ 0x5412
    const f = (i: number) => ((formato >>> i) & 1) === 1
    for (let i = 0; i <= 5; i++) pinta(8, i, f(i))
    pinta(8, 7, f(6)); pinta(8, 8, f(7)); pinta(7, 8, f(8))
    for (let i = 9; i < 15; i++) pinta(14 - i, 8, f(i))
    for (let i = 0; i < 8; i++) pinta(n - 1 - i, 8, f(i))
    for (let i = 8; i < 15; i++) pinta(8, n - 15 + i, f(i))
    pinta(8, n - 8, true)

    // 4. Dados em zigue-zague, já com a máscara 0
    let k = 0
    for (let dir = n - 1; dir >= 1; dir -= 2) {
        if (dir === 6) dir = 5
        for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
            const x = dir - j
            const y = ((dir + 1) & 2) === 0 ? n - 1 - i : i
            if (fixo[y][x]) continue
            const bit = k < final.length * 8 && ((final[k >>> 3] >>> (7 - (k & 7))) & 1) === 1
            k++
            g[y][x] = bit !== ((x + y) % 2 === 0)
        }
    }
    return g
}
