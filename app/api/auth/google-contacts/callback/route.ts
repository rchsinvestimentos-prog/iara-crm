import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions, getClinicaId } from '@/lib/auth'
import { lerStateGoogle } from '@/lib/state-google'
import { lerVolta } from '@/lib/enderecos'
import { numeroParaGravar, variantesDoNumero } from '@/lib/telefone'

/**
 * GET /api/auth/google-contacts/callback
 * 
 * Callback OAuth2 — troca code por token, busca contatos do Google People API,
 * e redireciona para /contatos com os dados salvos temporariamente.
 */
export async function GET(request: NextRequest) {
    const code = request.nextUrl.searchParams.get('code')
    const stateParam = request.nextUrl.searchParams.get('state')
    const error = request.nextUrl.searchParams.get('error')

    // Assinado por /api/auth/google-contacts (ver lib/state-google.ts). A volta cai sempre no endereço principal; quem
    // saiu do outro termina lá, onde está a sessão dela (lib/enderecos.ts).
    const dados = lerStateGoogle('contatos', stateParam)
    const { casa, repasse, valeAinda } = lerVolta(request, stateParam, dados)
    if (repasse) return NextResponse.redirect(repasse)
    // O endereço de fora: atrás do proxy, request.url é o endereço interno do servidor.
    const volta = (caminho: string) => NextResponse.redirect(`${casa}${caminho}`)

    if (error || !code || !stateParam) {
        return volta('/contatos?google_error=cancelled')
    }

    try {
        // E da clínica logada aqui.
        const clinicaLogada = await getClinicaId(await getServerSession(authOptions))
        if (!dados || !clinicaLogada || Number(clinicaLogada) !== dados.clinicaId) {
            console.warn(`[Google Contacts] ❌ volta recusada: ${dados ? `pedido da clínica ${dados.clinicaId}, logada ${clinicaLogada ?? 'ninguém'}` : 'state inválido ou vencido'}`)
            return volta('/contatos?google_error=invalid_state')
        }
        if (!valeAinda()) {
            console.warn(`[Google Contacts] ❌ volta repetida, clínica ${dados.clinicaId}`)
            return volta('/contatos?google_error=invalid_state')
        }
        const { clinicaId } = dados

        const clientId = process.env.GOOGLE_CLIENT_ID
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET
        const redirectUri = process.env.GOOGLE_CONTACTS_REDIRECT_URI || `${process.env.NEXTAUTH_URL}/api/auth/google-contacts/callback`

        if (!clientId || !clientSecret) {
            return volta('/contatos?google_error=no_credentials')
        }

        // Trocar code por tokens
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code, client_id: clientId, client_secret: clientSecret,
                redirect_uri: redirectUri, grant_type: 'authorization_code',
            }),
        })

        const tokens = await tokenRes.json()
        if (!tokens.access_token) {
            console.error('[Google Contacts] Token error:', tokens)
            return volta('/contatos?google_error=token_fail')
        }

        // Buscar contatos via People API
        const connections: any[] = []
        let pagina = ''
        do {
            const peopleRes = await fetch(
                `https://people.googleapis.com/v1/people/me/connections?personFields=names,phoneNumbers,emailAddresses,birthdays&pageSize=1000${pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ''}`,
                { headers: { Authorization: `Bearer ${tokens.access_token}` } }
            )
            if (!peopleRes.ok) {
                console.error('[Google Contacts] O Google não entregou os contatos:', peopleRes.status, await peopleRes.text())
                return volta('/contatos?google_error=read_fail')
            }
            const peopleData = await peopleRes.json()
            connections.push(...(peopleData.connections || []))
            pagina = peopleData.nextPageToken || ''
        } while (pagina)

        // Processar contatos
        let importados = 0
        let semNumero = 0
        let falharam = 0
        for (const person of connections) {
            const nome = person.names?.[0]?.displayName || null
            const phoneRaw = person.phoneNumbers?.[0]?.canonicalForm || person.phoneNumbers?.[0]?.value || null
            const email = person.emailAddresses?.[0]?.value || null
            const birthday = person.birthdays?.[0]?.date || null

            // Precisa de pelo menos nome e telefone
            if (!nome || !phoneRaw) continue

            // Normalizar telefone
            // O 55 só entra em número com cara de brasileiro; o resto precisa vir com o código do país.
            const telefone = numeroParaGravar(phoneRaw.trim().replace(/^00/, '+').replace(/^0/, ''))
            if (!telefone) { semNumero++; continue }

            // Verificar duplicata (a importação antiga punha 55 na frente de número de fora)
            const existing = await prisma.contato.findFirst({
                where: { clinicaId: Number(clinicaId), telefone: { in: [...variantesDoNumero(telefone), `55${telefone.replace(/\D/g, '')}`] } },
            })
            if (existing) continue

            // Montar data de nascimento
            let dataNascimento: Date | null = null
            if (birthday && birthday.month && birthday.day) {
                const year = birthday.year || 1900
                dataNascimento = new Date(year, birthday.month - 1, birthday.day)
            }

            try {
                await prisma.contato.create({
                    data: {
                        clinicaId: Number(clinicaId),
                        nome,
                        telefone,
                        email: email || null,
                        dataNascimento,
                        origem: 'google',
                        etapa: 'novo',
                    },
                })
                importados++
            } catch (err) {
                falharam++
                console.error('[Google Contacts] Um contato não foi gravado:', err)
            }
        }

        console.log(`[Google Contacts] ✅ ${importados} contatos importados para clínica ${clinicaId}, ${semNumero} sem número que dê para usar, ${falharam} não gravados`)
        return volta(`/contatos?google_imported=${importados}&sem_numero=${semNumero}&falharam=${falharam}`)
    } catch (err: any) {
        console.error('[Google Contacts] Erro:', err)
        return volta('/contatos?google_error=server_error')
    }
}
