import { NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import type { NextRequest } from 'next/server'
import { CABECALHO_DENTRO, CABECALHO_TRAVA, motivoDaTrava, quemPodeAbrir } from '@/lib/moldura'
import { basicoPode, ehBasico, FRASE_BARRADO, telaTrancada } from '@/lib/basico'

// Subdomínios do admin
const ADMIN_HOSTS = ['adm.iara.click', 'admin.iara.click']

function isAdminSubdomain(host: string): boolean {
    return ADMIN_HOSTS.some(h => host === h || host.startsWith(`${h}:`))
}

// ─── Rotas públicas — não proteger ───
const PUBLICAS = [
    '/login',
    // A porta dos painéis da Maison: entra com a ficha assinada (lib/sso-maison.ts).
    '/entrar-maison',
    // Termos e privacidade precisam abrir sem login: a verificação do app
    // no Google exige ler as duas, e atrás do login ela é reprovada.
    '/termos',
    '/privacidade',
    // Existe uma segunda cópia em /legal. Se for essa a URL cadastrada no
    // Google Cloud, o revisor cai no login e a verificação é reprovada.
    '/legal',
    '/api/auth',
    '/a/',
    '/agendar/',
    '/anamnese/',
    '/api/anamnese/publico/',
    // Formulário público de exclusão de dados (LGPD / Meta): atrás do
    // login o pedido virava um 307 e nunca chegava.
    '/api/legal/',
    // Link "Adicione ao seu calendário" que a IARA manda para a paciente, que
    // não tem login. Só este endereço: o resto de /api/calendario segue fechado.
    '/api/calendario/ics',
    // A volta do Instagram cai no endereço principal, onde quem saiu do outro não tem sessão. Só ela: a rota confere
    // o state assinado e a sessão por conta própria (ver lib/enderecos.ts).
    '/api/instagram/callback',
    // O servidor da Maison pede a conta só de agenda: sem sessão, com o pedido assinado (lib/conta-maison.ts).
    '/api/maison/conta',
    '/api/setup-db'
]
// Prefixo terminado em '/' abre a árvore inteira (é o caso de /a/ e
// /agendar/); o resto casa exato. Sem isso, '/termos' abriria também um
// '/termos-internos' futuro — o mesmo furo que já apareceu nos crons.
const casaPublica = (pathname: string) => PUBLICAS.some(p =>
    p.endsWith('/') ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)
)

// As rotas do próprio next-auth: fora da trava do quadro, senão ninguém entraria.
const DO_NEXT_AUTH = /^\/api\/auth\/(session|csrf|providers|callback|signin|signout|error|verify-request|_log)(\/|$)/

type Sessao = Record<string, unknown> | null

/** O pedido veio do quadro do painel? Então a clínica da sessão tem de ser a que o quadro abriu (lib/moldura.ts). */
function travaDoQuadro(request: NextRequest, token: Sessao): NextResponse | null {
    const { pathname, searchParams } = request.nextUrl
    if (!pathname.startsWith('/api/') || DO_NEXT_AUTH.test(pathname)) return null
    // Abrir o Google é navegação, que não leva cabeçalho: a clínica vai no endereço.
    const naBarra = pathname.startsWith('/api/auth/google-') ? searchParams.get('dentro') : null
    const pedida = request.headers.get(CABECALHO_DENTRO) ?? naBarra
    if (pedida === null) return null

    const motivo = motivoDaTrava(pedida, token, request.cookies.get('activeClinicaId')?.value)
    if (motivo) {
        console.warn('[Quadro] pedido barrado:', motivo, request.method, pathname, 'quadro na clínica', pedida.slice(0, 15), 'sessão na', token?.clinicaIdReal ?? 'nenhuma')
        if (naBarra !== null) return NextResponse.redirect(new URL(`/entrar-maison?motivo=${motivo}`, request.url))
        return NextResponse.json(
            { error: 'Esta tela era de outra clínica ou a entrada venceu. Nada foi gravado. Abra a IARA de novo pelo menu do painel.' },
            { status: 409, headers: { [CABECALHO_TRAVA]: motivo } },
        )
    }
    if (pathname === '/api/clinicas/switch') {
        return NextResponse.json({ error: 'Dentro do painel, cada clínica abre pelo menu dela.' }, { status: 403 })
    }
    return null
}

/** Acesso básico: passa o que está na lista de lib/basico.ts; o resto, inclusive rota que ainda não existe, não. */
function travaDoBasico(request: NextRequest, token: Sessao): NextResponse | null {
    if (!ehBasico(token)) return null
    const { pathname } = request.nextUrl
    if (basicoPode(request.method, pathname)) return null
    if (pathname === '/api' || pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method)) {
        return NextResponse.json({ error: FRASE_BARRADO, motivo: 'basico' }, { status: 403 })
    }
    // O endereço do admin já recusa quem não é admin, com as regras dele (portas).
    if (isAdminSubdomain(request.headers.get('host') || '')) return null
    const para = new URL(telaTrancada(pathname), request.url)
    // O link do e-mail de senha nova: a janela abre em qualquer tela, por este aviso no endereço.
    if (request.nextUrl.searchParams.get('trocarSenha') === '1') para.searchParams.set('trocarSenha', '1')
    return NextResponse.redirect(para)
}

// Estes endereços só passam por aqui por causa do acesso básico (ver o matcher). Para os outros é como se não passassem.
const SO_PELO_BASICO = /^\/api\/auth(\/|$)|^\/api\/.*\.(svg|png|jpg|jpeg|gif|webp)$/
const deCarona = (request: NextRequest) => {
    const { pathname, searchParams } = request.nextUrl
    return SO_PELO_BASICO.test(pathname) && !request.headers.has(CABECALHO_DENTRO) && !(pathname.startsWith('/api/auth') && searchParams.has('dentro'))
}

/** Só as telas da clínica (com sessão) e a porta de entrada abrem em quadro. O resto, nunca. */
function abreEmQuadro(request: NextRequest, token: Sessao): boolean {
    const { pathname } = request.nextUrl
    if (isAdminSubdomain(request.headers.get('host') || '')) return false
    if (pathname === '/entrar-maison') return true
    if (!token || pathname === '/' || pathname.startsWith('/api') || pathname.startsWith('/admin')) return false
    return !casaPublica(pathname) || pathname === '/termos' || pathname === '/privacidade'
}

export async function middleware(request: NextRequest) {
    const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET })
    if (deCarona(request) && !ehBasico(token)) return NextResponse.next()
    const resposta = travaDoQuadro(request, token) ?? travaDoBasico(request, token) ?? (deCarona(request) ? NextResponse.next() : portas(request, token))
    const quem = abreEmQuadro(request, token) ? quemPodeAbrir() : "'none'"
    resposta.headers.set('Content-Security-Policy', `frame-ancestors ${quem}`)
    if (quem === "'none'") resposta.headers.set('X-Frame-Options', 'DENY')
    return resposta
}

function portas(request: NextRequest, token: Sessao): NextResponse {
    const { pathname } = request.nextUrl
    const host = request.headers.get('host') || ''
    const isAdmin = isAdminSubdomain(host)
    // De dentro do quadro, quem perdeu a sessão vai para a porta do painel: o /login não abre em quadro.
    const noQuadro = request.headers.get('sec-fetch-dest') === 'iframe' || request.headers.has(CABECALHO_DENTRO)
    const ehPublica = casaPublica(pathname)

    // Fotos e vídeos que a clínica mostra no aplicativo da paciente. Só esta
    // pasta: o resto de /api/uploads continua atrás do login.
    const ehDoAplicativo = /^\/api\/uploads\/\d+\/aplicativo\/[a-z0-9]+\.[a-z0-9]+$/.test(pathname)
    if (ehPublica || ehDoAplicativo) {
        if (pathname === '/login' && token) {
            // Admin logado no subdomain admin → vai pro /admin
            const dest = isAdmin ? '/admin' : ehBasico(token) ? '/agenda' : '/dashboard'
            return NextResponse.redirect(new URL(dest, request.url))
        }
        return NextResponse.next()
    }

    // ─── Subdomain admin: rewrite automático ───
    if (isAdmin) {
        // Não precisa estar logado ainda? Redireciona pra login
        if (!token) {
            const loginUrl = new URL('/login', request.url)
            loginUrl.searchParams.set('callbackUrl', pathname)
            return NextResponse.redirect(loginUrl)
        }

        // Precisa ser admin (userType do JWT, do login de admin). O role da clínica NÃO vale: até 10/11/2026 a própria
        // clínica conseguia gravar role='admin' pela rota de configurações.
        if ((token as any).userType !== 'admin') {
            return NextResponse.redirect(new URL('/login', request.url))
        }

        // adm.iara.click/ → /admin
        if (pathname === '/' || pathname === '') {
            return NextResponse.rewrite(new URL('/admin', request.url))
        }

        // adm.iara.click/clinicas → /admin/clinicas (se não começa com /admin)
        if (!pathname.startsWith('/admin') && !pathname.startsWith('/api') && !pathname.startsWith('/_next')) {
            return NextResponse.rewrite(new URL(`/admin${pathname}`, request.url))
        }

        return NextResponse.next()
    }

    // ─── Rotas protegidas (app.iara.click) — precisa estar logado ───
    if (!token) {
        if (noQuadro) return NextResponse.redirect(new URL('/entrar-maison?motivo=saiu', request.url))
        const loginUrl = new URL('/login', request.url)
        loginUrl.searchParams.set('callbackUrl', pathname)
        return NextResponse.redirect(loginUrl)
    }

    // Rotas de diagnóstico — só admin. Antes bastava estar logado: qualquer
    // clínica (ou alguém da equipe dela) abria /api/debug/prompt-data e via os
    // dados de todas as clínicas. Nenhuma tela usa essas rotas, e várias fazem
    // ação só de abrir (GET). 404 para não confirmar que existem.
    if (pathname === '/api/debug' || pathname.startsWith('/api/debug/')) {
        if ((token as any).userType !== 'admin') {
            return NextResponse.json({ error: 'Not found' }, { status: 404 })
        }
    }

    // APIs do admin — só quem entrou pelo login de admin (userType 'admin', da tabela admin_users). Antes só as
    // PÁGINAS /admin eram barradas: qualquer clínica logada chamava /api/admin/* (recarregar créditos, mudar plano,
    // o suporte-ia que roda SQL, a lista de todas as clínicas). O papel (role) da clínica NÃO vale aqui: até 10/11/2026
    // a própria clínica conseguia gravar role='admin' pela rota de configurações. 404, como o /api/debug.
    if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
        if ((token as any).userType !== 'admin') {
            return NextResponse.json({ error: 'Not found' }, { status: 404 })
        }
    }

    // Rotas admin — precisa ser admin (pelo login de admin; o role da clínica não conta, ver acima)
    if (pathname.startsWith('/admin')) {
        if ((token as any).userType !== 'admin') {
            return NextResponse.redirect(new URL('/dashboard', request.url))
        }
    }

    return NextResponse.next()
}

export const config = {
    matcher: [
        /*
         * Protege todas as rotas por padrão, EXCETO as que começam com:
         * - _next/static (Arquivos estáticos do Next)
         * - _next/image (Otimização de imagens do Next)
         * - favicon.ico, sitemap.xml, robots.txt (Arquivos de metadados)
         * - Arquivos de imagem genéricos (.png, .jpg, .svg, etc)
         * E as seguintes APIs PÚBLICAS:
         * - api/agendamento-publico
         * - api/auth
         * - api/webhook
         * - api/cron/
         * - api/pagamentos/webhook/  (avisos do Asaas e do Assiny)
         * - api/hotmart/webhook  (vendas dos afiliados). Ficava de fora até
         *   10/11/2026: a Hotmart levava 307 para /login e nenhuma venda dela
         *   chegava na rota. A rota confere o HOTMART_HOTTOK.
         * - api/pagamentos/checkout-publico  (compra pela página de vendas)
         * - rosto/   (o detector da câmera guiada da anamnese, em public/rosto)
         * - vozes/   (amostras de voz do catálogo, em public/vozes)
         *
         * api/cron precisa ficar fora daqui: quem chama é o cron-job.org, que
         * não tem sessão. Sem esta exceção, toda execução agendada era
         * redirecionada para /login com 307 e nunca chegava na rota — foi o
         * motivo de os crons aparecerem como falha e serem desativados.
         * Elas não ficam abertas: cada rota confere CRON_SECRET por conta.
         * A barra final é proposital — sem ela, um /api/cronometro futuro
         * escaparia da proteção por casar o prefixo. Vale o mesmo para os
         * webhooks de pagamento: só /api/pagamentos/webhook/ é liberado, e
         * não /api/pagamentos inteiro, onde vai ficar o checkout — esse
         * precisa de sessão para saber qual clínica está comprando.
         *
         * Cada webhook confere o próprio token e devolve 401 sem ele.
         *
         * vozes/ são as demonstrações do catálogo, iguais para todo mundo —
         * não têm nada de clínica nem de paciente. Áudio de paciente é servido
         * por /api/uploads, que continua protegido. Por isso a liberação é da
         * pasta e não da extensão .mp3: liberar a extensão abriria os uploads.
         */
        '/((?!_next/static|_next/image|api/agendamento-publico|api/auth|api/webhook|api/cron/|api/pagamentos/webhook/|api/hotmart/webhook|api/pagamentos/checkout-publico|vozes/|rosto/|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
        // Pedido vindo do quadro do painel passa SEMPRE por aqui, mesmo nos endereços que a regra acima pula
        // (/api/auth/foto-perfil, apagar /api/uploads/1/foto.jpg): é onde a clínica é conferida.
        { source: '/api/:path*', has: [{ type: 'header', key: 'x-iara-dentro' }] },
        { source: '/api/auth/:path*', has: [{ type: 'query', key: 'dentro' }] },
        // O acesso básico é conferido em TODA rota de /api, também nas que a primeira regra pula por serem do login ou
        // por terminarem como imagem. Quem não é básico sai na primeira linha do middleware, sem mudar nada.
        '/api/auth/:path*',
        '/api/(.*\\.(?:svg|png|jpg|jpeg|gif|webp))',
    ],
}
