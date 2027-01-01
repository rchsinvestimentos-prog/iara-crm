import { getClinicaId } from './auth'
import { prisma } from './prisma'

/**
 * A clínica aberta no painel, a mesma do calendário: quem tem mais de uma marcava numa e cadastrava na outra.
 * getClinicaId só aceita clínica da própria conta. Profissional e administrador seguem pelo e-mail, como antes: por
 * aqui a profissional passaria a mexer na equipe inteira.
 */
export async function clinicaDaSessao(session: any) {
    const select = { id: true, plano: true, nivel: true, nome: true, nomeDoutora: true, tratamentoDoutora: true, whatsappClinica: true, whatsappDoutora: true }
    if (['profissional', 'admin'].includes(session?.user?.userType)) {
        return session.user.email ? prisma.clinica.findFirst({ where: { email: session.user.email }, select }) : null
    }
    const id = await getClinicaId(session)
    return id ? prisma.clinica.findUnique({ where: { id }, select }) : null
}
