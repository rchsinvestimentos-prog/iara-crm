// ============================================
// IDIOMA — em que língua a paciente fala
// ============================================
// A clínica tem um idioma no cadastro (users.idioma: pt-BR, pt-PT, en-US, es),
// mas a paciente pode escrever em outro: turista no Brasil, brasileira numa
// clínica de Madri. Aqui fica a decisão de qual idioma usar com ela — no
// prompt, nas mensagens prontas e na voz.
// Na ficha, a clínica pode escolher o idioma da paciente (contatos.idioma).
// A detecção pelas palavras fica em lib/lingua.ts, que também roda na tela.

import { prisma } from '@/lib/prisma'
import { detectarLingua, idiomaDaLingua, linguaDoIdioma, linguaEscolhida, normalizarIdioma, type Idioma, type Lingua } from '@/lib/lingua'

export { detectarLingua, linguaDoIdioma, normalizarIdioma, type Idioma, type Lingua }

/**
 * Idioma para responder a esta mensagem: o da mensagem quando dá para saber;
 * senão o que a clínica escolheu na ficha; senão o da clínica.
 */
export function idiomaDaMensagem(idiomaClinica: string | null | undefined, mensagem: string | null | undefined, escolhido?: Lingua | null): Idioma {
    const lingua = detectarLingua(mensagem) || escolhido
    return lingua ? idiomaDaLingua(lingua, idiomaClinica) : normalizarIdioma(idiomaClinica)
}

/** Banco travado não pode segurar o lembrete das outras pacientes. */
const comPrazo = <T>(consulta: PromiseLike<T>) => Promise.race([
    consulta,
    new Promise<never>((_, rejeitar) => setTimeout(() => rejeitar(new Error('demorou mais de 5 s')), 5000)),
])

/** O telefone digitado no painel ("(11) 99999-0000") e o do WhatsApp ("5511999990000") batem pelos últimos 8 dígitos. */
const ultimos8 = (telefone: string) => { const d = telefone.replace(/\D/g, ''); return d.length >= 8 ? d.slice(-8) : null }

/**
 * A língua que a clínica escolheu na ficha desta paciente. null = Automático (ou não deu para ler).
 * A ficha com o número inteiro igual manda, mesmo no Automático: outra pessoa com o mesmo final não empresta o idioma.
 */
export async function linguaDaFicha(clinicaId: number, telefone: string | null | undefined): Promise<Lingua | null> {
    if (!telefone) return null
    const final8 = ultimos8(telefone)
    try {
        const fichas = await comPrazo(prisma.$queryRaw<{ idioma: string | null }[]>`
            SELECT idioma FROM contatos
            WHERE clinica_id = ${clinicaId}
              AND (numero_whatsapp = ${telefone}
                   OR (${final8}::text IS NOT NULL AND right(regexp_replace(numero_whatsapp, '\\D', '', 'g'), 8) = ${final8}::text))
            ORDER BY (regexp_replace(numero_whatsapp, '\\D', '', 'g') = ${telefone.replace(/\D/g, '')}) DESC, (idioma IS NULL), updated_at DESC NULLS LAST
            LIMIT 1
        `)
        return linguaEscolhida(fichas[0]?.idioma)
    } catch (err) {
        console.error(`[Idioma] Não consegui ler o idioma da ficha de ${telefone} (clínica ${clinicaId}), usando o automático:`, err)
        return null
    }
}

/**
 * Idioma para as mensagens que saem sem uma mensagem nova para olhar (lembrete,
 * aniversário, "recebi sua foto"). A escolha da clínica na ficha manda; no
 * Automático, vale a língua das últimas mensagens da paciente.
 *
 * Se o banco falhar, usa o idioma da clínica — o lembrete sai no idioma do
 * cadastro em vez de não sair — e deixa o erro no log.
 */
export async function idiomaDaPaciente(
    clinicaId: number,
    telefone: string | null | undefined,
    idiomaClinica: string | null | undefined,
): Promise<Idioma> {
    if (!telefone) return normalizarIdioma(idiomaClinica)
    const escolhida = await linguaDaFicha(clinicaId, telefone)
    if (escolhida) return idiomaDaLingua(escolhida, idiomaClinica)
    const final8 = ultimos8(telefone)
    try {
        const linhas = await comPrazo(prisma.$queryRaw<{ content: string | null }[]>`
            SELECT content FROM historico_conversas
            WHERE user_id = ${clinicaId} AND role = 'user'
              AND (telefone_cliente = ${telefone}
                   OR (${final8}::text IS NOT NULL AND right(regexp_replace(telefone_cliente, '\\D', '', 'g'), 8) = ${final8}::text))
            ORDER BY created_at DESC
            LIMIT 5
        `)
        for (const linha of linhas) {
            const lingua = detectarLingua(linha.content)
            if (lingua) return idiomaDaLingua(lingua, idiomaClinica)
        }
    } catch (err) {
        console.error(`[Idioma] Não consegui ler o histórico de ${telefone} (clínica ${clinicaId}) — usando o idioma da clínica:`, err)
    }
    return normalizarIdioma(idiomaClinica)
}

/** Formato de data e hora de cada idioma (pt-PT segue o pt-BR, como sempre foi). */
export function localeDoIdioma(idioma: string | null | undefined): 'pt-BR' | 'es-ES' | 'en-US' {
    const lingua = linguaDoIdioma(idioma)
    return lingua === 'es' ? 'es-ES' : lingua === 'en' ? 'en-US' : 'pt-BR'
}
