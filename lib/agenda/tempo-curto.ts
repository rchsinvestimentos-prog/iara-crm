// O horário guarda menos tempo do que o procedimento leva? A clínica escolhe antes de gravar: senão a hora seguinte
// aparece livre para outra cliente.
import { acharProcedimento } from '@/lib/aplicativo'
import { mesmoNome } from '@/lib/nomes'
import { duracaoCurta } from './calculo'

/** Quantos minutos ele leva no cadastro. Nome só parecido não conta: 0 = não dá para saber. */
export async function tempoDoCadastro(clinicaId: number, quem: { id?: number | null; nome: string }): Promise<number> {
    const p = await acharProcedimento(clinicaId, quem)
    return p && mesmoNome(p.nome, quem.nome) ? p.duracao || 0 : 0
}

/** A pergunta com os dois tempos, ou null se não há o que perguntar. `reservar` = os minutos do botão que corrige. */
export function perguntaDoTempo(leva: number, minutos: number, aceitas: string[]) {
    const chave = `duracao:${minutos}:${leva}`
    if (minutos >= leva || aceitas.includes(chave)) return null
    return {
        error: 'Confira antes de gravar.', motivo: 'duracao', precisaConfirmar: true,
        perguntas: [{ chave, texto: 'Este procedimento leva {leva}. Reservar {leva}?', valores: { leva: duracaoCurta(leva), fica: duracaoCurta(minutos) }, reservar: leva }],
    }
}
