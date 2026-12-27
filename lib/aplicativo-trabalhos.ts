// ============================================
// APLICATIVO — fotos e vídeos do trabalho (antes e depois, foto, vídeo, PDF)
// ============================================
// Sem nada de servidor: usado pela tela da paciente, pelo painel e pelas rotas.

export type TipoTrabalho = 'antes_depois' | 'foto' | 'video' | 'pdf'

export interface Trabalho {
    id: string
    tipo: TipoTrabalho
    /** Caminho dentro de UPLOADS_DIR: "<clinicaId>/aplicativo/<arquivo>". No antes e depois, é o depois. */
    arquivo: string
    antes?: string
    legenda: string
    /** Quem fez. null = qualquer uma. */
    profissionalId: string | null
}

export const MAX_TRABALHOS = 12
export const MAX_BYTES_TRABALHO = 30 * 1024 * 1024
export const MAX_LEGENDA = 120

const TIPOS: TipoTrabalho[] = ['antes_depois', 'foto', 'video', 'pdf']

/** Só entra o que está na pasta aberta do aplicativo: nunca a foto da ficha de uma paciente. */
export const arquivoDoAplicativo = (v: unknown): v is string => typeof v === 'string' && /^\d+\/aplicativo\/[a-z0-9]+\.[a-z0-9]{2,5}$/.test(v)

export function normalizarTrabalhos(valor: unknown): Trabalho[] {
    if (!Array.isArray(valor)) return []
    return valor.filter((t): t is Trabalho =>
        !!t && typeof t === 'object' && typeof t.id === 'string' && TIPOS.includes(t.tipo) && arquivoDoAplicativo(t.arquivo)
        && (t.tipo !== 'antes_depois' || arquivoDoAplicativo(t.antes)))
        .map(t => ({ ...t, legenda: typeof t.legenda === 'string' ? t.legenda : '', profissionalId: t.profissionalId || null }))
}

export const enderecoDoArquivo = (arquivo: string) => `/api/uploads/${arquivo}`
