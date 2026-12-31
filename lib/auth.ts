import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { clinicaAbre, lerFichaDaMaison, RecusaDaMaison } from '@/lib/sso-maison'
import { acessoDaConta, ehBasico, SO_AGENDA } from '@/lib/basico'
import { depoisDeEntrarOuSair, enderecoDoPedido, enderecosDaIara } from '@/lib/enderecos'

/**
 * Quanto tempo depois de entrar por link de email a pessoa pode trocar a
 * senha sem digitar a atual. Ela chegou ali justamente por não lembrar.
 */
export const JANELA_TROCA_SEM_SENHA_MS = 15 * 60 * 1000

/**
 * Só as colunas que o login usa. Sem `select`, o Prisma pede TODAS as
 * colunas do modelo — e basta uma faltar no banco (campo novo no schema
 * que o boot não criou) para a busca quebrar, o catch devolver null e o
 * login de todas as clínicas responder "senha errada". Aconteceu em
 * 11/09 e 12/09/2026. Com a lista fixa, coluna nova não derruba o login.
 */
const CAMPOS_LOGIN_CLINICA = {
    id: true,
    email: true,
    senha: true,
    nome: true,
    nomeClinica: true,
    role: true,
    nivel: true,
    status: true,
    creditosMensais: true,
} as const

const CAMPOS_LOGIN_ADMIN = {
    id: true,
    email: true,
    senha: true,
    nome: true,
    role: true,
    ativo: true,
} as const

export const authOptions: NextAuthOptions = {
    providers: [
        CredentialsProvider({
            name: 'Credentials',
            credentials: {
                email: { label: 'Email', type: 'email' },
                password: { label: 'Senha', type: 'password' },
                impersonateToken: { label: 'Token', type: 'text' },
                magicToken: { label: 'Magic Link', type: 'text' },
                maisonToken: { label: 'Maison', type: 'text' },
            },
            async authorize(credentials) {
                try {
                    // ─── 0) Entrada pelos painéis da Maison ───
                    // A ficha assinada pelo servidor do painel (lib/sso-maison.ts) diz o NÚMERO da clínica que a
                    // equipe ligou à conta. Nunca procura por e-mail e nunca cria conta por aqui.
                    if (credentials?.maisonToken) {
                        const lida = lerFichaDaMaison(credentials.maisonToken)
                        if (!lida.ok && lida.defeito) {
                            console.error('[AUTH] entrada pela Maison fechada; confira o segredo nos dois servidores:', lida.motivo)
                            return null
                        }
                        if (!lida.ok) {
                            console.warn('[AUTH] entrada pela Maison recusada:', lida.motivo)
                            throw new RecusaDaMaison('maison-ficha')
                        }
                        const clinica = await prisma.clinica.findUnique({
                            where: { id: lida.ficha.clinicaId },
                            select: CAMPOS_LOGIN_CLINICA,
                        })
                        if (!clinica) {
                            console.warn('[AUTH] entrada pela Maison: a clínica ligada não existe', lida.ficha.clinicaId, lida.ficha.clienteId)
                            throw new RecusaDaMaison('maison-sem-conta')
                        }
                        if (!clinicaAbre(clinica.status)) {
                            console.warn('[AUTH] entrada pela Maison: clínica', clinica.id, 'está', clinica.status)
                            throw new RecusaDaMaison('maison-parada')
                        }
                        if (clinica.status === SO_AGENDA && lida.ficha.acesso !== 'basico') console.warn('[AUTH] entrada pela Maison: a assinante entrou completa, mas a clínica', clinica.id, 'ainda é só agenda: falta "Ativar a IARA" no admin')
                        // A "clínica ativa" escolhida antes neste navegador desviaria as gravações para a filial
                        // (getClinicaId). Se não der para apagar, não entra: cai no catch aqui embaixo.
                        const { cookies } = await import('next/headers')
                        ;(await cookies()).delete('activeClinicaId')
                        return {
                            id: String(clinica.id),
                            email: clinica.email,
                            name: clinica.nomeClinica || clinica.nome,
                            role: clinica.role || 'cliente',
                            userType: 'cliente',
                            adminRole: null,
                            plano: clinica.nivel,
                            profissionalId: null,
                            clinicaIdReal: clinica.id,
                            entrouPeloPainel: lida.ficha.quem,
                            acesso: lida.ficha.acesso === 'basico' ? 'basico' : null,
                        }
                    }

                    // ─── 0a) Impersonação por token (admin suporte) ───
                    if (credentials?.impersonateToken) {
                        const clinica = await prisma.clinica.findFirst({
                            where: { tokenAtivacao: credentials.impersonateToken },
                            select: CAMPOS_LOGIN_CLINICA,
                        })
                        if (!clinica) return null

                        // Limpar token (uso único)
                        await prisma.clinica.update({
                            where: { id: clinica.id },
                            data: { tokenAtivacao: null },
                            select: { id: true },
                        })

                        return {
                            id: String(clinica.id),
                            email: clinica.email,
                            name: clinica.nomeClinica || clinica.nome,
                            role: clinica.role || 'cliente',
                            userType: 'cliente',
                            adminRole: null,
                            plano: clinica.nivel,
                            profissionalId: null,
                            clinicaIdReal: clinica.id,
                            acesso: acessoDaConta(clinica.status, clinica.creditosMensais),
                        }
                    }

                    // ─── 0b) Magic link profissional ───
                    if (credentials?.magicToken) {
                        console.log('[AUTH] magicToken recebido:', credentials.magicToken?.substring(0, 8) + '...')
                        const profRows = await prisma.$queryRawUnsafe<any[]>(`
                            SELECT p.id, p.nome, p.email, p.clinica_id, c.nivel, c.status, c.creditos_mensais
                            FROM profissionais p
                            LEFT JOIN users c ON c.id = p.clinica_id
                            WHERE p.magic_token = $1
                              AND p.magic_token_expires >= NOW()
                              AND p.ativo = true
                            LIMIT 1
                        `, credentials.magicToken)
                        console.log('[AUTH] profRows encontrado:', profRows.length, profRows[0]?.nome || 'nenhum')
                        const prof = profRows[0]

                        if (prof) {
                            // Consumir token (uso único)
                            await prisma.$executeRawUnsafe(
                                `UPDATE profissionais SET magic_token = NULL, magic_token_expires = NULL WHERE id = $1`,
                                prof.id
                            )

                            return {
                                id: `prof_${prof.id}`,
                                email: prof.email || '',
                                name: prof.nome,
                                role: 'profissional',
                                userType: 'profissional',
                                adminRole: null,
                                plano: prof.nivel || 0,
                                profissionalId: prof.id,
                                clinicaIdReal: prof.clinica_id,
                                acesso: acessoDaConta(prof.status, prof.creditos_mensais),
                                trocaSenhaLiberadaAte: Date.now() + JANELA_TROCA_SEM_SENHA_MS,
                            }
                        }
                    }

                    // ─── 0c) Magic link de recuperação de senha da clínica ───
                    // A rota /api/auth/reset-password grava o token em
                    // tokenAtivacao e manda "login?magicToken=...". Só que este
                    // bloco procurava o token apenas na tabela de profissionais:
                    // o link do email caía em "Link inválido ou expirado" mesmo
                    // quando o email chegava.
                    if (credentials?.magicToken) {
                        const clinica = await prisma.clinica.findFirst({
                            where: { tokenAtivacao: credentials.magicToken },
                            select: CAMPOS_LOGIN_CLINICA,
                        })
                        if (!clinica) return null

                        await prisma.clinica.update({
                            where: { id: clinica.id },
                            data: { tokenAtivacao: null },
                            select: { id: true },
                        })

                        return {
                            id: String(clinica.id),
                            email: clinica.email,
                            name: clinica.nomeClinica || clinica.nome,
                            role: clinica.role || 'cliente',
                            userType: 'cliente',
                            adminRole: null,
                            plano: clinica.nivel,
                            profissionalId: null,
                            clinicaIdReal: clinica.id,
                            acesso: acessoDaConta(clinica.status, clinica.creditosMensais),
                            // Quem veio pelo link do email esqueceu a senha: não
                            // tem como digitar a atual. Por 15 minutos pode trocar sem ela.
                            trocaSenhaLiberadaAte: Date.now() + JANELA_TROCA_SEM_SENHA_MS,
                        }
                    }

                    if (!credentials?.email || !credentials?.password) return null

                    // (Antes havia aqui um login fixo teste@iara.click com a senha escrita
                    // no código — e o repositório é público. A conta de teste continua
                    // existindo, mas entra pela senha do banco, como todas.)

                    // O email digitado é comparado sem diferenciar maiúscula de
                    // minúscula. O Postgres compara letra a letra, e uma conta
                    // salva como "Maria@gmail.com" nunca casava com "maria@gmail.com".
                    const emailDigitado = (credentials.email || '').trim()

                    // ─── 1) Tentar admin_users primeiro ───
                    const admin = await prisma.adminUser.findFirst({
                        where: { email: { equals: emailDigitado, mode: 'insensitive' } },
                        select: CAMPOS_LOGIN_ADMIN,
                    })

                    if (admin && admin.ativo && admin.senha) {
                        const senhaValida = await bcrypt.compare(credentials.password, admin.senha)
                        if (senhaValida) {
                            return {
                                id: `admin_${admin.id}`,
                                email: admin.email,
                                name: admin.nome,
                                role: 'admin',
                                userType: 'admin',
                                adminRole: admin.role,
                                plano: 99,
                                profissionalId: null,
                                clinicaIdReal: null,
                            }
                        }
                    }

                    // ─── 2) Tentar clinica (clientes) ───
                    const clinica = await prisma.clinica.findFirst({
                        where: { email: { equals: emailDigitado, mode: 'insensitive' } },
                        select: CAMPOS_LOGIN_CLINICA,
                    })

                    if (clinica && clinica.senha) {
                        const senhaValida = await bcrypt.compare(credentials.password, clinica.senha)
                        if (senhaValida) {
                            return {
                                id: String(clinica.id),
                                email: clinica.email,
                                name: clinica.nomeClinica || clinica.nome,
                                role: clinica.role || 'cliente',
                                userType: 'cliente',
                                adminRole: null,
                                plano: clinica.nivel,
                                profissionalId: null,
                                clinicaIdReal: clinica.id,
                                acesso: acessoDaConta(clinica.status, clinica.creditosMensais),
                            }
                        }
                    }

                    // ─── 3) Tentar profissional (equipe) ───
                    const profRows2 = await prisma.$queryRawUnsafe<any[]>(`
                        SELECT p.id, p.nome, p.email, p.senha_hash, p.clinica_id, c.nivel, c.status, c.creditos_mensais
                        FROM profissionais p
                        LEFT JOIN users c ON c.id = p.clinica_id
                        WHERE LOWER(p.email) = LOWER($1) AND p.ativo = true AND p.senha_hash IS NOT NULL
                        LIMIT 1
                    `, emailDigitado)
                    const prof2 = profRows2[0]
                    if (prof2 && prof2.senha_hash) {
                        const profSenhaValida = await bcrypt.compare(credentials.password, prof2.senha_hash)
                        if (profSenhaValida) {
                            return {
                                id: `prof_${prof2.id}`,
                                email: prof2.email || '',
                                name: prof2.nome,
                                role: 'profissional',
                                userType: 'profissional',
                                adminRole: null,
                                plano: prof2.nivel || 0,
                                profissionalId: prof2.id,
                                clinicaIdReal: prof2.clinica_id,
                                acesso: acessoDaConta(prof2.status, prof2.creditos_mensais),
                            }
                        }
                    }

                    return null
                } catch (err) {
                    if (err instanceof RecusaDaMaison) throw err // já registrada; a tela diz o motivo
                    console.error('Erro no login:', err)
                    return null
                }
            },
        }),
    ],
    callbacks: {
        // Entrar e Sair ficam no endereço em que a pessoa está (ver lib/enderecos.ts). Sem outros endereços, baseUrl é tudo.
        async redirect({ url, baseUrl }) {
            if (enderecosDaIara().length === 1) return depoisDeEntrarOuSair(url, baseUrl)
            const { headers } = await import('next/headers')
            return depoisDeEntrarOuSair(url, enderecoDoPedido(await headers()))
        },
        async jwt({ token, user }) {
            if (user) {
                token.role = (user as any).role
                token.plano = (user as any).plano
                token.userType = (user as any).userType
                token.adminRole = (user as any).adminRole
                token.profissionalId = (user as any).profissionalId
                token.clinicaIdReal = (user as any).clinicaIdReal
                token.trocaSenhaLiberadaAte = (user as any).trocaSenhaLiberadaAte ?? null
                token.entrouPeloPainel = (user as any).entrouPeloPainel ?? null
                token.acesso = (user as any).acesso ?? null // 'basico' = só a agenda (lib/basico.ts)
            }
            return token
        },
        async session({ session, token }) {
            if (session.user) {
                (session.user as any).id = token.sub
                    ; (session.user as any).role = token.role
                    ; (session.user as any).plano = token.plano
                    ; (session.user as any).userType = token.userType
                    ; (session.user as any).adminRole = token.adminRole
                    ; (session.user as any).profissionalId = token.profissionalId
                    ; (session.user as any).clinicaIdReal = token.clinicaIdReal
                    ; (session.user as any).trocaSenhaLiberadaAte = token.trocaSenhaLiberadaAte ?? null
                    ; (session.user as any).entrouPeloPainel = token.entrouPeloPainel ?? null
                    ; (session.user as any).acesso = token.acesso ?? null
            }
            return session
        },
    },
    pages: {
        signIn: '/login',
    },
    session: {
        strategy: 'jwt',
        maxAge: 24 * 60 * 60,
    },
    secret: process.env.NEXTAUTH_SECRET,
}

export async function getClinicaId(session: any): Promise<number | null> {
    if (!session?.user?.id) return null

    // Profissional: usar clinicaIdReal (id é "prof_123", não numérico)
    if (session.user.userType === 'profissional') {
        return session.user.clinicaIdReal ? Number(session.user.clinicaIdReal) : null
    }

    const userId = Number(session.user.id)
    if (isNaN(userId)) return null

    // No acesso básico a clínica é a da ficha, e só ela.
    if (ehBasico(session)) return userId

    // Verificar cookie de clínica ativa (multi-clínica)
    try {
        const { cookies } = require('next/headers')
        const cookieStore = await cookies()
        const activeId = cookieStore.get('activeClinicaId')?.value
        if (activeId) {
            const clinicaId = Number(activeId)
            // Validar que essa clínica pertence ao usuário
            if (clinicaId === userId) return clinicaId
            const filha = await prisma.clinica.findFirst({
                where: { id: clinicaId, parentId: userId },
                select: { id: true },
            })
            if (filha) return filha.id
        }
    } catch {
        // Cookie não disponível (ex: chamada fora de request context)
    }

    return userId
}

export async function hashSenha(senha: string): Promise<string> {
    return bcrypt.hash(senha, 12)
}

// Helper: verificar se session é admin
export function isAdmin(session: any): boolean {
    return session?.user?.userType === 'admin'
}

// Helper: pegar role admin da session
export function getAdminRole(session: any): string | null {
    return session?.user?.adminRole || null
}

// Helper: verificar se session é profissional
export function isProfissional(session: any): boolean {
    return session?.user?.userType === 'profissional'
}

// Helper: pegar profissionalId da session
export function getProfissionalId(session: any): string | null {
    return session?.user?.profissionalId || null
}

// Helper: pegar clinicaId para profissionais (usa clinicaIdReal em vez do id do user)
export async function getClinicaIdForRole(session: any): Promise<number | null> {
    if (!session?.user) return null
    if (session.user.userType === 'profissional') {
        return session.user.clinicaIdReal ? Number(session.user.clinicaIdReal) : null
    }
    return getClinicaId(session)
}
