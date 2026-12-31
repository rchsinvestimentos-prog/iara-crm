'use client'
// A porta dos painéis da Maison na IARA (30/12/2026). O painel abre esta página, em quadro, com a ficha assinada no
// fragmento: /entrar-maison#maisonToken=...&destino=agenda. Página própria, fora do /login, porque o /login com sessão
// aberta redireciona antes de ler a ficha e a pessoa cairia na conta que já estava aberta.
//
// Passos: tira a ficha da barra; entra (o servidor confere em lib/sso-maison.ts); guarda qual clínica este quadro abriu
// (lib/dentro-script.ts passa a carimbar em cada pedido); vai para o destino. Fora do quadro, se já há OUTRA sessão neste
// navegador, pergunta antes de trocar: um link com a ficha de outra pessoa não troca a conta de ninguém calado.
//
// /entrar-maison#sair&clinica=N (só em quadro): o "Sair" do painel encerra aqui a sessão que o painel abriu. Ver encerrar().
import { useEffect, useMemo, useState } from 'react'
import { getProviders, signIn, signOut } from 'next-auth/react'
import { IdiomaProvider, useT } from '@/components/IdiomaProvider'
import { avisarAbas, avisarPainel, esquecerDentro, guardarDentro, lerDentro, useDentro } from '@/lib/dentro'
import { lerCores, variaveisDaClinica, type CoresDaClinica } from '@/lib/cores-dentro'
import { ehTelaNoMenu, lerNoMenu, type TelaNoMenu } from '@/lib/dentro-script'
import type { Acesso } from '@/lib/basico'
import type { MotivoDaTrava } from '@/lib/moldura'
import { BotaoReabrir, FRASES } from '@/components/QuadroDoPainel'

const VOLTAR = 'Volte ao painel e toque em IARA no menu.'
/** Para onde o painel mandou. Só estes; o resto vai ao início. */
const DESTINOS: Record<string, string> = {
    painel: '/dashboard', conversas: '/conversas', agenda: '/agenda', clientes: '/clientes',
    anamnese: '/anamnese', aplicativo: '/aplicativo', procedimentos: '/meus-procedimentos',
}

type Chegada = { sair: boolean; ficha: string | null; destino: string; clinica: number; nome: string; cores: CoresDaClinica | null; noMenu: TelaNoMenu[]; acesso: Acesso | null }
type Motivo = MotivoDaTrava | 'erro' | 'ficha' | 'parada' | 'sem-conta'
type Erro = { motivo: Motivo; frase: string }
type Estado = { tipo: 'abrindo' } | { tipo: 'saindo' } | { tipo: 'perguntar'; conta: string | null } | ({ tipo: 'erro' } & Erro)

// Lida uma vez por carregamento: se a página montar de novo, a ficha já saiu da barra.
let chegada: Chegada | undefined
function lerDaBarra(): Chegada {
    if (chegada) return chegada
    const p = new URLSearchParams(window.location.hash.slice(1))
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    const ficha = p.get('maisonToken'), destino = p.get('destino') ?? ''
    chegada = { sair: p.has('sair'), ficha, destino: Object.hasOwn(DESTINOS, destino) ? DESTINOS[destino] : '/dashboard', clinica: Number(p.get('clinica')) || 0, nome: '', cores: null, noMenu: [], acesso: null }
    if (ficha) {
        // Só para a tela e para o carimbo; quem confere de verdade é o servidor, com a mesma ficha.
        try {
            const bytes = Uint8Array.from(atob(ficha.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
            const d = JSON.parse(new TextDecoder().decode(bytes))
            chegada = { ...chegada, clinica: Number(d.clinica) || 0, nome: typeof d.nome === 'string' ? d.nome : '', cores: lerCores(d.cores), noMenu: lerNoMenu(d.noMenu), acesso: d.acesso === 'basico' ? 'basico' : null }
            // A tela da ficha vem assinada e vence o endereço. Sem nenhuma, quem só tem a agenda começa nela.
            if (ehTelaNoMenu(d.tela)) chegada.destino = DESTINOS[d.tela]
            else if (chegada.acesso) chegada.destino = destino === 'painel' ? '/trancada?de=painel' : DESTINOS[Object.hasOwn(DESTINOS, destino) ? destino : 'agenda']
        } catch (e) {
            console.warn('[entrar-maison] ficha ilegível; o servidor vai recusar', e)
        }
    }
    return chegada
}

const SEM_REDE: Erro = { motivo: 'erro', frase: 'Não consegui entrar agora. Confira a internet e tente de novo.' }
/** O que o servidor respondeu (RecusaDaMaison, em lib/sso-maison.ts), em palavras de quem usa. */
const RECUSAS: Record<string, Erro> = {
    'maison-ficha': { motivo: 'ficha', frase: 'Esta entrada venceu ou já foi usada.' },
    'maison-parada': { motivo: 'parada', frase: 'A conta da IARA desta clínica está parada. Fale com quem cuida do seu painel.' },
    'maison-sem-conta': { motivo: 'sem-conta', frase: 'Não achei a conta da IARA desta clínica. Fale com quem cuida do seu painel.' },
}
const NAO_GUARDOU: Erro = { motivo: 'erro', frase: 'Este navegador não deixou guardar a entrada. Libere os dados deste site ou use outro navegador.' }
const RECUSADA: Erro = { motivo: 'erro', frase: 'Não consegui abrir a IARA agora. O sistema oscilou.' }
const PRAZO_MS = 25_000

/** Entra e confere. Devolve a frase do erro, ou null se a sessão aberta é mesmo a da clínica da ficha. */
async function abrirSessao(c: Chegada): Promise<Erro | null> {
    // Sem isto, com o servidor oscilando, o signIn leva a página a /api/auth/error, que não abre em quadro.
    if (!await getProviders()) return SEM_REDE
    // Sem sair antes: a sessão só troca se a ficha servir. Ficha vencida não derruba a conta aberta.
    const r = await signIn('credentials', { maisonToken: c.ficha, redirect: false })
    if (!r?.ok || r.error) {
        console.warn('[entrar-maison] entrada recusada', r?.status, r?.error)
        return RECUSAS[r?.error ?? ''] ?? RECUSADA
    }
    // O signIn pode responder "ok" sem ter entrado (o token de segurança dele falhou). Vale a sessão, não a resposta.
    const s = await fetch('/api/auth/session', { cache: 'no-store' })
    if (!s.ok) throw new Error(`sessão ${s.status}`)
    const user = (await s.json())?.user
    if (!user) {
        console.error('[entrar-maison] a entrada disse ok, mas a sessão não ficou neste navegador')
        return NAO_GUARDOU
    }
    const clinica = Number(user.clinicaIdReal)
    if (clinica !== c.clinica) {
        console.error('[entrar-maison] a entrada disse ok, mas a sessão é de outra clínica', clinica, 'ficha', c.clinica)
        return RECUSADA
    }
    return null
}

let tentativa: Promise<Erro | null> | null = null
/** Entra e segue para o destino. Devolve a frase do erro, ou null se deu certo. */
function entrar(c: Chegada): Promise<Erro | null> {
    const prazo = new Promise<Erro>(resolve => setTimeout(() => { console.warn('[entrar-maison] demorou demais'); resolve(SEM_REDE) }, PRAZO_MS))
    tentativa ??= Promise.race([abrirSessao(c), prazo]).then(erro => {
        if (erro) return erro
        if (lerDentro()) {
            try {
                guardarDentro(c.clinica, c.cores, c.noMenu, c.acesso)
            } catch (e) {
                console.error('[entrar-maison] sem sessionStorage o quadro não sabe em qual clínica mexe', e)
                return NAO_GUARDOU
            }
        }
        avisarAbas('entrei')
        window.location.replace(c.destino)
        return null
    }).catch(e => {
        console.warn('[entrar-maison]', e)
        return SEM_REDE
    })
    return tentativa
}

/** Encerra só a sessão que um painel abriu, e só se for a da clínica deste painel. Login feito direto na IARA fica. */
async function encerrar(clinica: number) {
    try {
        if (!clinica) throw new Error('o painel não disse de qual clínica sair')
        const r = await fetch('/api/auth/session', { cache: 'no-store', signal: AbortSignal.timeout(PRAZO_MS) })
        if (!r.ok) throw new Error(`sessão ${r.status}`)
        const user = (await r.json())?.user
        if (user?.entrouPeloPainel && Number(user.clinicaIdReal) === clinica) {
            await signOut({ redirect: false })
            const depois = await fetch('/api/auth/session', { cache: 'no-store', signal: AbortSignal.timeout(PRAZO_MS) })
            if (!depois.ok || (await depois.json())?.user) throw new Error('a sessão continua aberta')
            avisarAbas('entrei') // as outras telas desta clínica conferem e travam
        }
        esquecerDentro()
        avisarPainel('encerrada')
    } catch (e) {
        console.error('[entrar-maison] não encerrei a sessão da IARA', e)
        avisarPainel('travada', 'erro')
    }
}

let saida: Promise<void> | null = null
/** A página pode montar duas vezes: a segunda aproveita a saída em andamento. Repetida, ela era cortada quando o painel fecha o quadro e deixava um erro falso. */
const sair = (clinica: number) => (saida ??= encerrar(clinica))

function Porta() {
    const { t } = useT()
    const [estado, setEstado] = useState<Estado>({ tipo: 'abrindo' })
    const [c, setC] = useState<Chegada | null>(null)
    const cores = c?.cores ?? null
    const pele = useMemo(() => cores && (variaveisDaClinica(cores).variaveis as React.CSSProperties), [cores])

    const seguir = (de: Chegada) => {
        setEstado({ tipo: 'abrindo' })
        entrar(de).then(erro => {
            if (!erro) return
            setEstado({ tipo: 'erro', ...erro })
            avisarPainel('travada', erro.motivo)
        })
    }

    useEffect(() => {
        let vivo = true
        const de = lerDaBarra()
        setC({ ...de, cores: de.cores ?? lerDentro()?.cores ?? null })
        if (de.sair && (saida || lerDentro())) { // com a saída pronta o carimbo já não existe
            setEstado({ tipo: 'saindo' })
            sair(de.clinica || lerDentro()?.clinica || 0)
            return
        }
        if (!de.ficha) {
            const veio = new URLSearchParams(window.location.search).get('motivo') ?? ''
            const motivo = (Object.hasOwn(FRASES, veio) ? veio : 'sem-ficha') as MotivoDaTrava
            setEstado({ tipo: 'erro', motivo, frase: FRASES[motivo] })
            avisarPainel('travada', motivo)
            return
        }
        // No quadro quem escolheu a clínica foi o painel: não pergunta.
        if (lerDentro()) { seguir(de); return }
        fetch('/api/auth/session', { cache: 'no-store', signal: AbortSignal.timeout(PRAZO_MS) })
            .then(r => (r.ok ? r.json() : Promise.reject(new Error(`sessão ${r.status}`))))
            .then(sessao => {
                if (!vivo) return
                const user = sessao?.user
                if (!user || (de.clinica && Number(user.clinicaIdReal) === de.clinica)) return seguir(de)
                setEstado({ tipo: 'perguntar', conta: String(user.name || user.email || t('sua conta')) })
            })
            .catch(e => {
                console.warn('[entrar-maison] não li a sessão aberta; pergunto antes', e)
                if (vivo) setEstado({ tipo: 'perguntar', conta: null })
            })
        return () => { vivo = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- lê a barra uma vez, ao abrir
    }, [])

    const nome = c?.nome || t('sua conta')
    const emQuadro = !!useDentro()
    return (
        <main data-pele="maison" className="min-h-screen grid place-items-center p-6 text-center" style={{ ...pele, background: 'var(--fundo-pagina)', color: 'var(--text-primary)' }}>
            <div className="max-w-md">
                <p className="title-serif text-2xl">IARA</p>
                {estado.tipo === 'abrindo' && <p data-entrando className="mt-4 text-sm" style={{ color: 'var(--text-secondary)' }}>{c?.nome ? t('Abrindo a IARA de {nome}...', { nome: c.nome }) : t('Abrindo a IARA...')}</p>}
                {estado.tipo === 'erro' && (
                    <div data-erro={estado.motivo} role="alert" className="mt-4 text-sm leading-relaxed">
                        <p className="mb-5" style={{ color: 'var(--text-secondary)' }}>{t(estado.frase)}{!emQuadro && ` ${t(VOLTAR)}`}</p>
                        {emQuadro && estado.motivo !== 'parada' && estado.motivo !== 'sem-conta' && <BotaoReabrir motivo={estado.motivo} />}
                    </div>
                )}
                {estado.tipo === 'perguntar' && c && (
                    <div data-perguntar className="mt-4 text-sm leading-relaxed">
                        <p>{estado.conta
                            ? t('Este navegador já está na IARA como {conta}. Quer abrir a IARA de {nome}?', { conta: estado.conta, nome })
                            : t('Não consegui conferir se já há outra conta aberta. Quer abrir a IARA de {nome}?', { nome })}</p>
                        <div className="flex flex-wrap justify-center gap-3 mt-5">
                            <button type="button" data-trocar onClick={() => seguir(c)} className="px-5 py-2.5 rounded-xl font-semibold cursor-pointer" style={{ background: 'var(--active-bg)', color: 'var(--active-text)' }}>{estado.conta ? t('Trocar de conta') : t('Abrir')}</button>
                            {estado.conta && <a href="/dashboard" className="px-5 py-2.5 rounded-xl" style={{ border: '1px solid var(--border-default)' }}>{t('Continuar como {conta}', { conta: estado.conta })}</a>}
                        </div>
                    </div>
                )}
            </div>
        </main>
    )
}

export default function EntrarPelaMaison() {
    return <IdiomaProvider><Porta /></IdiomaProvider>
}
