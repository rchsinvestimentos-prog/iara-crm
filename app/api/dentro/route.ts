import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { linkPublicado } from '@/lib/aplicativo-painel'

// O quadro do painel pergunta aqui, ao abrir e ao voltar o foco, se a clínica da sessão ainda é a dele. Quem responde
// "não é" é o middleware.ts (lib/moldura.ts), a mesma conferência de cada gravação. Chegou até aqui: é.
// Vai junto o link do aplicativo da paciente desta clínica, para o painel mandar as pacientes para cá. Vazio = não há.
// Se não der para saber, responde erro sem o campo: o painel fica com o que já tinha.
export const dynamic = 'force-dynamic'
export async function GET() {
    const cabecalhos = { 'Cache-Control': 'no-store' }
    try {
        const clinicaId = await getClinicaId(await getServerSession(authOptions))
        if (!clinicaId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401, headers: cabecalhos })
        return NextResponse.json({ slug: await linkPublicado(clinicaId) }, { headers: cabecalhos })
    } catch (e) {
        console.error('[Quadro] não consegui ler o link do aplicativo', e)
        return NextResponse.json({ error: 'Não consegui ler o link do aplicativo agora' }, { status: 500, headers: cabecalhos })
    }
}
