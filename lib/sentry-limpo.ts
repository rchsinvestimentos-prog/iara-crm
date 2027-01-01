import type { Breadcrumb, ErrorEvent, Event } from '@sentry/nextjs'

/**
 * A IARA guarda ficha de saúde, e o Sentry é um serviço de fora. O que sai daqui é montado de novo, só com o que está nesta
 * lista: tipo do erro, arquivo, linha, tela (sem parâmetros) e navegador. O que não está escrito aqui não sai, mesmo que
 * uma versão nova do Sentry passe a recolher mais coisa. Conferido com a versão 10.43 (tests/contas/sentry-sem-paciente.ts).
 */

const RETIRADO = '(texto retirado: podia ter dado de paciente)'

type Span = NonNullable<Event['spans']>[number]
type TransactionEvent = Event & { type: 'transaction' }

/** Número de telefone, e-mail, código de ficha ou de link dentro de um endereço. */
const pareceCodigo = (p: string) => /\d{3}|@|%/.test(p) || p.length > 24
/** Endereços em que o pedaço seguinte é de alguém: o link da clínica, o horário, a ficha. */
const DE_ALGUEM = new Set(['a', 'agendar', 'agendamento', 'anamnese', 'agenda', 'triagem'])

/** "/a/clinica/agendamento/cmb1?nome=Lola#x" → "/a/[id]/agendamento/[id]". Arquivo do site (/_next/…) fica como está. */
export function enderecoLimpo(endereco: unknown): string {
    if (typeof endereco !== 'string') return ''
    const semBusca = endereco.split(/[?#\s]/)[0]
    const m = /^((?:https?:)?\/\/)(?:[^/@]*@)?([^/]*)(\/.*)?$/i.exec(semBusca), casa = m ? m[1] + m[2] : '', caminho = m ? m[3] || '' : semBusca
    if (/^(data|blob|javascript):/i.test(semBusca)) return semBusca.split(':')[0] + ':'
    if (caminho.includes('/_next/')) return casa + caminho
    const partes = caminho.split('/')
    return (casa + partes.map((p, i) => (p && !p.startsWith('[') && !p.startsWith(':') && (pareceCodigo(p) || DE_ALGUEM.has(partes[i - 1] ?? ''))) ? '[id]' : p).join('/')).slice(0, 300)
}

/** O arquivo em que o erro aconteceu. Na página montada no servidor ele é o próprio endereço da tela: aí vale a limpeza de endereço. */
function arquivoLimpo(arquivo: unknown): string | undefined {
    if (typeof arquivo !== 'string') return undefined
    const semBusca = arquivo.split(/[?#]/)[0]
    return (/\.[cm]?[jt]sx?$/.test(semBusca) || /^node:|^<|^\[native/.test(semBusca) ? semBusca : enderecoLimpo(semBusca)).slice(0, 300) || undefined
}

/** "GET https://…/x?y" e "/x?y": só o verbo e o endereço limpo. Qualquer outro texto não sai. */
function nomeLimpo(nome: unknown): string {
    const m = typeof nome === 'string' ? /^(?:(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|middleware)\s+)?((?:https?:\/)?\/\S*)/i.exec(nome) : null
    return m ? [m[1], enderecoLimpo(m[2])].filter(Boolean).join(' ') : '(sem nome)'
}

/** O texto de um erro do próprio JavaScript ajuda e é quase sempre fixo; entre aspas pode vir o que a pessoa escreveu. O nosso e o do banco trazem nome e telefone: não saem. */
function mensagemLimpa(tipo: string, texto: unknown): string {
    if (typeof texto !== 'string') return RETIRADO
    if (tipo === 'TypeError' && /^Cannot (?:read|set) properties of (?:undefined|null) \((?:reading|setting) '[\w$]{1,40}'\)$/.test(texto)) return texto
    if (['TypeError', 'ReferenceError', 'RangeError'].includes(tipo) && /^(?:[\w$.]{1,60} is not (?:defined|a function|iterable|a constructor)|Invalid (?:time value|array length|date)|Maximum call stack size exceeded|Failed to fetch(?: \([\w.:-]+\))?|Load failed|fetch failed|NetworkError when attempting to fetch resource\.|Assignment to constant variable\.)$/.test(texto)) return texto
    if (/Hydration|hydrat|Minified React error #\d+/.test(texto)) return /Minified React error #\d+/.exec(texto)?.[0] ?? 'Hydration'
    const codigo = /\b(P\d{4})\b/.exec(texto)?.[1]
    return codigo ? `${codigo} ${RETIRADO}` : RETIRADO
}

/** Só o que é palavra fixa do Sentry, número ou verdadeiro/falso. */
const DADOS = ['sentry.op', 'sentry.origin', 'sentry.source', 'sentry.sample_rate', 'http.request.method', 'http.method', 'http.response.status_code', 'http.status_code', 'type']
function dadosLimpos(dados: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
    const saida: Record<string, string | number | boolean> = {}
    for (const k of DADOS) {
        const v = dados?.[k]
        if (typeof v === 'number' || typeof v === 'boolean') saida[k] = v
        else if (typeof v === 'string' && /^[\w.:-]{1,60}$/.test(v)) saida[k] = v
    }
    if (dados?.['http.route']) saida['http.route'] = enderecoLimpo(dados['http.route'])
    return saida
}

export function spanLimpo(s: Span): Span {
    return {
        span_id: s.span_id, trace_id: s.trace_id, parent_span_id: s.parent_span_id, segment_id: s.segment_id, is_segment: s.is_segment,
        start_timestamp: s.start_timestamp, timestamp: s.timestamp, status: s.status === 'ok' || !s.status ? s.status : 'internal_error', op: s.op, origin: s.origin,
        measurements: s.measurements, exclusive_time: s.exclusive_time,
        // O nome de um toque na tela traz o texto do botão ("Ligar para Lola"): só endereço passa.
        description: nomeLimpo(s.description), data: dadosLimpos(s.data),
    }
}

/** O caminho até o erro: a hora, o tipo e, para pedido ou troca de tela, o endereço limpo. O console fica de fora inteiro. */
export function migalhaLimpa(m: Breadcrumb): Breadcrumb | null {
    if (!m.category || m.category === 'console') return null
    const d = m.data || {}, data: Record<string, string | number> = {}
    if (d.url) data.url = enderecoLimpo(d.url)
    if (m.category === 'navigation') { data.from = enderecoLimpo(d.from); data.to = enderecoLimpo(d.to) }
    if (typeof d.method === 'string' && /^[A-Z]{3,7}$/.test(d.method)) data.method = d.method
    if (typeof d.status_code === 'number') data.status_code = d.status_code
    return { type: m.type, category: m.category, level: m.level, timestamp: m.timestamp, ...(Object.keys(data).length ? { data } : {}) }
}

/** Nome e versão. Nada de endereço, parâmetro ou estado. */
const CONTEXTOS: Record<string, string[]> = {
    browser: ['name', 'version'], os: ['name', 'version'], runtime: ['name', 'version'], device: ['family', 'model', 'brand', 'arch'], app: ['app_start_time'],
    trace: ['trace_id', 'span_id', 'parent_span_id', 'op', 'origin'], nextjs: ['router_kind', 'route_type', 'render_source'],
}

function limpar(e: Event): Event {
    const contexts: Record<string, Record<string, unknown>> = {}
    for (const [nome, campos] of Object.entries(CONTEXTOS)) {
        const c = e.contexts?.[nome] as Record<string, unknown> | undefined
        if (c) contexts[nome] = Object.fromEntries(campos.filter(k => typeof c[k] === 'string' || typeof c[k] === 'number').map(k => [k, c[k]]))
    }
    if (contexts.trace && e.contexts?.trace) contexts.trace.data = dadosLimpos(e.contexts.trace.data as Record<string, unknown> | undefined)
    const rota = (e.contexts?.nextjs as Record<string, unknown> | undefined)?.router_path
    if (rota && contexts.nextjs) contexts.nextjs.router_path = enderecoLimpo(rota)

    const dsc = e.sdkProcessingMetadata?.dynamicSamplingContext as Record<string, unknown> | undefined
    return {
        event_id: e.event_id, timestamp: e.timestamp, start_timestamp: e.start_timestamp, type: e.type, level: e.level, platform: e.platform,
        release: e.release, dist: e.dist, environment: e.environment, sdk: e.sdk, debug_meta: e.debug_meta,
        ...(e.transaction ? { transaction: nomeLimpo(e.transaction), transaction_info: e.transaction_info } : {}),
        ...(e.request ? { request: { method: e.request.method, url: enderecoLimpo(e.request.url) } } : {}),
        ...(e.message || e.logentry ? { message: RETIRADO } : {}),
        ...(e.exception?.values ? { exception: { values: e.exception.values.map(v => {
            const tipo = /^[\w$.]{1,60}$/.test(v.type || '') ? v.type! : 'Error'
            return {
                type: tipo, value: mensagemLimpa(tipo, v.value),
                mechanism: v.mechanism && { type: v.mechanism.type, handled: v.mechanism.handled, synthetic: v.mechanism.synthetic },
                stacktrace: v.stacktrace && { frames: v.stacktrace.frames?.map(f => ({
                    filename: arquivoLimpo(f.filename), abs_path: arquivoLimpo(f.abs_path), function: f.function, module: f.module,
                    lineno: f.lineno, colno: f.colno, in_app: f.in_app, platform: f.platform, debug_id: f.debug_id,
                })) },
            }
        }) } } : {}),
        contexts,
        ...(e.breadcrumbs ? { breadcrumbs: e.breadcrumbs.map(migalhaLimpa).filter(m => !!m) } : {}),
        ...(e.spans ? { spans: e.spans.map(spanLimpo) } : {}),
        ...(e.measurements ? { measurements: e.measurements } : {}),
        // Não vai no evento, mas o Sentry escreve o nome da tela no envelope com o que está aqui.
        sdkProcessingMetadata: { ...e.sdkProcessingMetadata, normalizedRequest: undefined, ...(dsc ? { dynamicSamplingContext: { ...dsc, ...(dsc.transaction ? { transaction: nomeLimpo(dsc.transaction) } : {}) } } : {}) },
    }
}

/** Se a limpeza tropeçar, sai só que houve um erro: nunca o original. */
function seguro(e: Event): Event {
    try { return limpar(e) } catch { return { event_id: e.event_id, timestamp: e.timestamp, type: e.type, level: 'error', platform: e.platform, message: 'sentry-limpo falhou' } }
}

/** O que os três arquivos de configuração têm em comum. */
export const SEM_DADO_DE_PACIENTE = {
    sendDefaultPii: false,
    enableLogs: false,
    enableMetrics: false,
    beforeSend: (e: ErrorEvent) => seguro(e) as ErrorEvent,
    beforeSendTransaction: (e: TransactionEvent) => seguro(e) as TransactionEvent,
    beforeSendSpan: spanLimpo,
    beforeBreadcrumb: migalhaLimpa,
    beforeSendLog: () => null,
}
