// O acesso básico (31/12/2026): quem assina a Maison sem a IARA usa daqui só a Agenda e o cadastro de Clientes. É a mesma
// clínica e o mesmo banco: quando assinar, os dados já estão aqui. Dois sinais, que andam separados:
//
//   acesso 'basico'  vai na SESSÃO (ficha do painel, lib/sso-maison.ts, ou login direto numa conta só de agenda) e diz o
//                    que esta pessoa pode agora. Quem barra é o middleware.ts, com a lista PODE aqui embaixo.
//   status 'agenda'  fica na CONTA e diz que a IARA não trabalha para esta clínica: não conta como ativa em relatório,
//                    cobrança nem tarefa agendada (todos pedem status 'ativo'). Quem muda é o admin da IARA.
//
// A lista é do que PODE. Rota nova nasce fechada para o básico até alguém escrever aqui.
// Usado pelo middleware (edge) e pelas telas: nada de Prisma nem 'crypto' neste arquivo.

export const SO_AGENDA = 'agenda'
export type Acesso = 'basico' | 'completo'
export const FRASE_ANAMNESE = 'A Anamnese faz parte da IARA e do Plano Max.'
export const FRASE_BARRADO = 'Isto faz parte da IARA e do Plano Max.'

/** Vale para a sessão do next-auth e para o token dela. */
export const ehBasico = (quem: unknown): boolean => {
    const q = quem as { acesso?: unknown; user?: { acesso?: unknown } | null } | null | undefined
    return q?.acesso === 'basico' || q?.user?.acesso === 'basico'
}
/**
 * O acesso de quem entra com e-mail e senha: a conta só de agenda abre só a agenda. Bloqueada no admin ela vira 'inativo',
 * e o login por senha não recusa 'inativo': sem créditos no plano é sinal de que era só agenda, e não pode abrir mais por isso.
 */
export const acessoDaConta = (status: string | null | undefined, creditosMensais: number | null | undefined): Acesso | null =>
    (status === SO_AGENDA || (status === 'inativo' && creditosMensais === 0) ? 'basico' : null)

/** Só no acesso básico: na conta completa quem cadastra é o CRM, que já manda o número limpo. */
export const TELEFONE_RUIM = 'Confira o WhatsApp: falta ou sobra algum número. De outro país, comece com + e o código do país.'

const N = String.raw`\d{1,15}`
const ARQUIVO = String.raw`[A-Za-z0-9][A-Za-z0-9._-]*`
const PODE: [metodos: string, caminho: RegExp][] = [
    ['GET POST', /^\/api\/auth\/(session|csrf|providers|callback|signin|signout|error|verify-request|_log)(\/[a-z-]+)?$/],
    // A própria senha, para quem já tinha login na IARA e passou a usar só a agenda
    ['GET POST', /^\/api\/auth\/change-password$/],
    ['GET', /^\/api\/dentro$/],
    ['GET PUT', /^\/api\/clinica$/],
    ['GET', /^\/api\/clinica\/profissionais$/],
    ['GET POST', /^\/api\/disclaimer$/],
    // Agenda
    ['GET POST PATCH DELETE', /^\/api\/calendario$/],
    ['GET POST', /^\/api\/calendario\/pendencias$/],
    ['GET', /^\/api\/calendario\/pendencias\/respondidas$/],
    ['GET PUT', /^\/api\/calendario\/feriados$/],
    // Clientes: cadastro, histórico, fotos, marcações e procedimentos feitos
    ['GET POST', /^\/api\/contatos$/],
    ['PATCH DELETE', new RegExp(`^/api/contatos/${N}$`)],
    ['GET', new RegExp(`^/api/contatos/${N}/detalhes$`)],
    ['GET POST', new RegExp(`^/api/contatos/${N}/(midia|marcacoes)$`)],
    ['POST', new RegExp(`^/api/contatos/${N}/procedimentos$`)],
    ['GET', new RegExp(`^/api/uploads/(avatars|${N}/(media|foto|aplicativo))/${ARQUIVO}$`)],
    // O que qualquer visitante abre sem entrar
    ['GET POST', /^\/api\/anamnese\/publico\/[A-Za-z0-9_-]+$/],
    ['GET POST', /^\/api\/legal\/[a-z-]+$/],
    ['GET', /^\/api\/calendario\/ics$/],
]
const TELAS = [
    /^\/(agenda|clientes|trancada|termos|privacidade|entrar-maison|login)$/,
    /^\/legal(\/|$)/, /^\/(a|agendar|anamnese)\/[^/]+/,
    // Arquivos soltos que o navegador pede sozinho
    /^\/(manifest\.json|sw\.js)$/,
]

export function basicoPode(metodo: string, caminho: string): boolean {
    const m = metodo === 'HEAD' ? 'GET' : metodo
    if (caminho === '/api' || caminho.startsWith('/api/')) return PODE.some(([ms, c]) => ms.split(' ').includes(m) && c.test(caminho))
    return m === 'GET' && TELAS.some(t => t.test(caminho))
}

/** Para onde vai quem abriu uma tela que não é do básico. */
export function telaTrancada(caminho: string): string {
    // O login direto termina no /dashboard: para ela o começo é a Agenda, não um cadeado.
    if (caminho === '/' || caminho === '/dashboard') return '/agenda'
    return caminho === '/anamnese' ? '/trancada?de=anamnese' : '/trancada?de=painel'
}

// ─── O que vai e o que volta ───────────────────────────────────────────────
// Também por lista do que pode: coluna nova não aparece sozinha.

const soDaLista = <T extends object>(de: T, campos: readonly string[]) =>
    Object.fromEntries(campos.filter(c => c in de).map(c => [c, (de as Record<string, unknown>)[c]]))

const HORARIOS = [
    'horarioSemana', 'almocoSemana', 'atendeSabado', 'horarioSabado', 'almocoSabado', 'atendeDomingo', 'horarioDomingo', 'almocoDomingo',
    'atendeFeriado', 'horarioFeriado', 'almocoFeriado', 'intervaloAtendimento',
] as const
/** Da linha da clínica: nada de token, senha, conexão, configuração da IARA ou pagamento. */
export const clinicaBasica = (c: object) => soDaLista(c, ['id', 'nome', 'nomeClinica', 'nivel', 'aceiteTermos', 'idioma', 'pais', 'moeda', 'timezone', ...HORARIOS])
export const horariosDaClinica = (corpo: object) => soDaLista(corpo, [...HORARIOS, 'diasFechados', 'feriadosAVista'])

/** Sem o que a IA guardou dela (memoriaIA, resumoClinico) nem o que é das conversas. Sem `origem`: 'painel_anamnese' contaria que há anamnese. */
export const contatoBasico = (c: object) => soDaLista(c, [
    'id', 'clinicaId', 'nome', 'telefone', 'cpf', 'email', 'dataNascimento', 'etapa', 'tags', 'notas', 'fotoUrl', 'pacotes', 'createdAt', 'updatedAt',
])
/** A ficha pode vir como `contato` (criada) ou `existente` (telefone repetido). */
export const respostaBasica = (corpo: Record<string, unknown>) => ({
    ...corpo,
    ...(corpo.contato ? { contato: contatoBasico(corpo.contato) } : {}),
    ...(corpo.existente ? { existente: contatoBasico(corpo.existente) } : {}),
})
export const contatoQueChega = (corpo: object) => soDaLista(corpo, ['nome', 'telefone', 'cpf', 'email', 'dataNascimento', 'notas', 'tags', 'etapa', 'pacotes', 'corrigirId'])

export const profissionalBasico = (p: object) => soDaLista(p, ['id', 'clinicaId', 'nome', 'tratamento', 'especialidade', 'fotoUrl', 'isDono', 'ativo', 'ordem', 'procedimentos'])
