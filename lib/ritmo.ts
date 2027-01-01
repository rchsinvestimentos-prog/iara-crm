// O ritmo das mensagens automáticas: muitas de uma vez, do mesmo número, é o que faz o WhatsApp bloquear a clínica.

/** Num objeto só para os testes poderem apertar o passo. */
export const ritmo = {
    /** Entre uma mensagem e outra do mesmo número, em milissegundos. Varia, como gente escrevendo. */
    pausa: () => 4000 + Math.random() * 4000,
    /** O que cada clínica manda por varredura: este tanto ou estes minutos, o que vier antes. O resto sai na próxima. */
    porVarredura: 20,
    minutos: 5,
    clinicasJuntas: 20,
    /** Quem chama a varredura não espera mais do que isto: ela continua sozinha. */
    resposta: 20_000,
}

const dormir = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms))
// No globalThis porque cada rota pode carregar a sua cópia deste arquivo, e o número é um só.
const ultima: Map<string, number> = ((globalThis as any).__iaraUltimoEnvio ??= new Map<string, number>())

/** Espera a vez deste número. Vale para todos os envios que passam por aqui, mesmo de varreduras diferentes. */
export async function esperarVez(numero: string): Promise<void> {
    const agora = performance.now(), vez = Math.max(agora, (ultima.get(numero) ?? -Infinity) + ritmo.pausa())
    ultima.set(numero, vez)
    if (vez > agora) await dormir(vez - agora)
}

/** Um número lento não segura os outros: até `clinicasJuntas` ao mesmo tempo. `fazer` cuida dos próprios erros. */
export async function juntas<T>(itens: T[], fazer: (item: T) => Promise<void>): Promise<void> {
    const fila = [...itens]
    await Promise.all(Array.from({ length: Math.min(ritmo.clinicasJuntas, fila.length) }, async () => {
        for (let item = fila.shift(); item !== undefined; item = fila.shift()) await fazer(item)
    }))
}

/** O resultado, se sair a tempo. null = ainda está rodando, e continua até o fim sem ninguém esperando. */
export async function seDerTempo<T>(trabalho: Promise<T>): Promise<T | null> {
    let relogio: ReturnType<typeof setTimeout> | undefined
    try { return await Promise.race([trabalho, new Promise<null>(ok => { relogio = setTimeout(() => ok(null), ritmo.resposta) })]) } finally { clearTimeout(relogio) }
}
