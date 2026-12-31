import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { lerStateGoogle } from '@/lib/state-google'
import { lerVolta } from '@/lib/enderecos'

/**
 * GET /api/auth/google-calendar/callback
 * 
 * Callback do OAuth2 do Google Calendar.
 * Recebe o code, troca por tokens, salva no banco (clínica OU profissional) e redireciona.
 */
export async function GET(req: NextRequest) {
    const url = new URL(req.url)
    const code = url.searchParams.get('code')
    const stateParam = url.searchParams.get('state')
    const error = url.searchParams.get('error')

    // A volta cai sempre no endereço principal. Quem saiu do outro termina lá, onde está a sessão dela (lib/enderecos.ts).
    const dados = lerStateGoogle('agenda', stateParam)
    const volta = lerVolta(req, stateParam, dados)
    if (volta.repasse) return NextResponse.redirect(volta.repasse)
    const baseUrl = volta.casa

    // Se o usuário cancelou
    if (error) {
        return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=cancelled`)
    }

    if (!code || !stateParam) {
        return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=missing_params`)
    }

    // O state precisa ter saído de /api/auth/google-calendar (assinado) E ser
    // da clínica que está logada neste navegador (ver lib/state-google.ts).
    const clinicaLogada = await getClinicaId(await getServerSession(authOptions))
    if (!dados || !clinicaLogada || Number(clinicaLogada) !== dados.clinicaId) {
        console.warn(`[Google Calendar] ❌ volta recusada: ${dados ? `pedido da clínica ${dados.clinicaId}, logada ${clinicaLogada ?? 'ninguém'}` : 'state inválido ou vencido'}`)
        return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=invalid_state`)
    }
    if (!volta.valeAinda()) {
        console.warn(`[Google Calendar] ❌ volta repetida, clínica ${dados.clinicaId}`)
        return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=invalid_state`)
    }
    const { clinicaId, profissionalId } = dados

    const clientId = process.env.GOOGLE_CLIENT_ID
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${process.env.NEXTAUTH_URL}/api/auth/google-calendar/callback`

    if (!clientId || !clientSecret) {
        return NextResponse.json({ error: 'Credenciais Google não configuradas no servidor' }, { status: 500 })
    }

    try {
        // Trocar code por access_token + refresh_token
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code,
                client_id: clientId,
                client_secret: clientSecret,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code',
            }),
        })

        if (!tokenRes.ok) {
            const errData = await tokenRes.text()
            console.error('[Google Calendar] Erro ao trocar code:', errData)
            return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=token_exchange_failed`)
        }

        const tokens = await tokenRes.json()
        const { access_token, refresh_token, expires_in } = tokens

        if (!access_token) {
            console.error('[Google Calendar] Tokens incompletos:', tokens)
            return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=no_access_token`)
        }

        // Buscar lista de calendários para pegar o primary
        let calendarId = 'primary'
        try {
            const calRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
                headers: { 'Authorization': `Bearer ${access_token}` },
            })
            if (calRes.ok) {
                const calData = await calRes.json()
                const primaryCal = calData.items?.find((c: any) => c.primary === true)
                if (primaryCal) {
                    calendarId = primaryCal.id
                }
            }
        } catch (e) {
            console.error('[Google Calendar] Erro ao listar calendários:', e)
        }

        // Salvar tokens — no profissional OU na clínica
        if (profissionalId) {
            // Per-professional OAuth
            const gravou = await prisma.$executeRawUnsafe(`
                UPDATE profissionais SET
                    google_calendar_token = $1,
                    google_calendar_refresh_token = COALESCE($2, google_calendar_refresh_token),
                    google_calendar_id = $3,
                    google_token_expires = $4
                WHERE id = $5 AND clinica_id = $6
            `,
                access_token,
                refresh_token || null,
                calendarId,
                expires_in ? new Date(Date.now() + expires_in * 1000) : null,
                profissionalId,
                clinicaId,
            )
            if (!gravou) {
                console.error(`[Google Calendar] profissional ${profissionalId} não existe na clínica ${clinicaId}: nada foi gravado`)
                return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=internal`)
            }
            console.log(`[Google Calendar] ✅ Conectado para profissional ${profissionalId} (clínica ${clinicaId})`)
        } else {
            // Clinic-level OAuth (comportamento original)
            await prisma.clinica.update({
                where: { id: clinicaId },
                data: {
                    googleCalendarToken: access_token,
                    googleCalendarRefreshToken: refresh_token || undefined,
                    googleCalendarId: calendarId,
                },
            })
            console.log(`[Google Calendar] ✅ Conectado para clínica ${clinicaId} — Calendar: ${calendarId}`)
        }

        const redirectTo = '/instancias'
        return NextResponse.redirect(`${baseUrl}${redirectTo}?calendar_connected=true`)

    } catch (err) {
        console.error('[Google Calendar] Erro geral no callback:', err)
        return NextResponse.redirect(`${baseUrl}/instancias?calendar_error=internal`)
    }
}
