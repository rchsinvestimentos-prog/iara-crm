// As fontes da Maison (mesmos arquivos de maison-digital/codigo/src/fontes). Moram aqui para a montagem não depender
// do Google. Só o pedaço latino: cabe português, espanhol e inglês.
import localFont from 'next/font/local'

export const bodoni = localFont({
    src: [
        { path: './bodoni-moda.woff2', weight: '400 900', style: 'normal' },
        { path: './bodoni-moda-italico.woff2', weight: '400 900', style: 'italic' },
    ],
    display: 'swap',
    adjustFontFallback: 'Times New Roman',
    variable: '--maison-bodoni',
})

// A Jost é mais baixa que a Inter que estava aqui; o ajuste mantém as letras miúdas do painel legíveis.
export const jost = localFont({
    src: [{ path: './jost.woff2', weight: '100 900', style: 'normal' }],
    display: 'swap',
    declarations: [{ prop: 'size-adjust', value: '107%' }],
    variable: '--maison-jost',
})
