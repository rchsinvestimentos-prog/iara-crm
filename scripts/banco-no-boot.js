// ============================================================================
// Roda no contêiner ANTES do servidor subir (ver entrypoint.sh).
//
// 1. Executa o mesmo SQL de GET /api/setup-db (tabelas e colunas antigas).
// 2. Cria as colunas que o schema.prisma tem e o banco ainda não.
//
// Só adiciona, nunca apaga. Substitui o "prisma db push --accept-data-loss",
// que nunca chegou a rodar no contêiner (faltava o pacote @prisma/engines) e
// que, se rodasse, apagaria as tabelas da memória da IARA que não estão no
// schema.
//
// Código de saída (quem decide é o entrypoint.sh):
//   0 = banco conferido.
//   1 = não deu para conferir. O app sobe mesmo assim: o login não depende de
//       colunas novas (select mínimo em lib/auth.ts), e o entrypoint deixa
//       este script tentando ao lado (ver esperarOBanco).
//   2 = o banco RESPONDEU que falta uma coluna essencial e não deu para criar.
//       O app NÃO sobe: sem ela toda leitura de contatos falha e a IARA para
//       de atender com a cara de quem está no ar.
// ============================================================================
const fs = require('fs')
const path = require('path')
const { PrismaClient, Prisma } = require('@prisma/client')
const { executarSetupDb, sincronizarColunasDoSchema, COLUNAS_ESSENCIAIS } = require('../lib/banco/setup-db.js')

const TENTATIVAS = 3
const ESPERA_ENTRE_TENTATIVAS_MS = 5000
// Teto da conferência geral. Banco travado não pode segurar o site fora do ar.
const LIMITE_GERAL_MS = 60000
// Tempo que se insiste numa coluna essencial, com a tabela travada por outra conexão.
const LIMITE_ESSENCIAIS_MS = Number(process.env.BANCO_BOOT_LIMITE_ESSENCIAIS_MS) || 120000
const ESPERA_ESSENCIAIS_MS = 2000
const RELATORIO = process.env.BANCO_BOOT_RELATORIO || '/tmp/iara-banco-no-boot.json'
const SCHEMA = path.join(__dirname, '..', 'prisma', 'schema.prisma')

const inicio = Date.now()
const relatorio = { quando: new Date().toISOString(), ok: false, tentativas: 0, colunasAdicionadas: [], dadosMudados: [], avisos: [], erro: null, essenciais: null, essenciaisCriadas: [], erroEssencial: null }

function gravarRelatorio() {
  relatorio.duracaoMs = Date.now() - inicio
  try { fs.writeFileSync(RELATORIO, JSON.stringify(relatorio, null, 2)) } catch (e) {
    console.error(`[banco-no-boot] não consegui gravar ${RELATORIO}: ${e.message}`)
  }
}

function berrar(msg) {
  console.error('')
  console.error('❌❌❌ ' + msg)
  console.error('')
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const resumoDoErro = (e) => String((e && e.message) || e).trim().split('\n').pop().slice(0, 300)

/** Banco que aceita a conexão e não responde mais não pode pendurar o boot. */
function comPrazo(promessa, ms) {
  let relogio
  const prazo = new Promise((_, nao) => { relogio = setTimeout(() => nao(new Error(`o banco não respondeu em ${ms / 1000}s`)), ms) })
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(relogio))
}

// Uma conexão só, para os SET abaixo valerem para todos os comandos.
function urlComUmaConexao() {
  const url = process.env.DATABASE_URL || ''
  if (!url || /[?&]connection_limit=/.test(url)) return url
  return url + (url.includes('?') ? '&' : '?') + 'connection_limit=1'
}

// ----------------------------------------------------------------------------
// Mudanças de DADOS que rodam uma vez só.
//
// Cada uma tem um nome; quando roda, grava o nome em migracoes_dados junto com
// os valores de antes (para desfazer à mão, se precisar). Nos boots seguintes
// o nome já está lá e nada acontece. Tudo num comando só: ou muda e marca,
// ou não faz nada.
// ----------------------------------------------------------------------------
const UMA_VEZ = [
    {
        // 10/11/2026: plano único de R$497 (lib/planos.ts). Clínica ativa
        // gravada no nível 1 ou 2 via "sem plano ativo" na tela do plano,
        // mesmo com tudo liberado. Passa para o nível 3 com os números dele.
        // Créditos: soma a diferença deste mês (de 1.000 para 15.000, soma
        // 14.000), sem tirar nada de ninguém.
        nome: 'plano-unico-nivel-3-2026-11-10',
        sql: `
            WITH ja AS (SELECT 1 FROM migracoes_dados WHERE nome = $1),
            alvo AS (
                SELECT id, email, nivel, plano, creditos_mensais, creditos_disponiveis,
                       max_instancias_whatsapp, max_instancias_instagram
                FROM users
                WHERE nivel < 3 AND status = 'ativo' AND NOT EXISTS (SELECT 1 FROM ja)
                FOR UPDATE
            ),
            mudou AS (
                UPDATE users u SET
                    nivel = 3,
                    plano = 'premium',
                    creditos_disponiveis = COALESCE(u.creditos_disponiveis, 0)
                        + GREATEST(15000 - COALESCE(alvo.creditos_mensais, 0), 0),
                    creditos_mensais = GREATEST(COALESCE(u.creditos_mensais, 0), 15000),
                    max_instancias_whatsapp = GREATEST(COALESCE(u.max_instancias_whatsapp, 0), 2),
                    max_instancias_instagram = GREATEST(COALESCE(u.max_instancias_instagram, 0), 1)
                FROM alvo WHERE u.id = alvo.id
                RETURNING u.id
            ),
            marca AS (
                INSERT INTO migracoes_dados (nome, antes)
                SELECT $1, COALESCE((SELECT jsonb_agg(to_jsonb(alvo)) FROM alvo), '[]'::jsonb)
                WHERE NOT EXISTS (SELECT 1 FROM ja)
                ON CONFLICT (nome) DO NOTHING
                RETURNING nome
            )
            SELECT (SELECT COUNT(*) FROM marca)::int AS rodou, (SELECT COUNT(*) FROM mudou)::int AS linhas`,
    },
]

async function rodarUmaVez(prisma) {
    await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS migracoes_dados (
            nome VARCHAR(120) PRIMARY KEY,
            rodada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            antes JSONB
        )
    `)
    for (const m of UMA_VEZ) {
        try {
            const [r] = await prisma.$queryRawUnsafe(m.sql, m.nome)
            if (r && r.rodou) {
                console.log(`[banco-no-boot] 🔁 ${m.nome}: ${r.linhas} linha(s) mudada(s)`)
                relatorio.dadosMudados.push(`${m.nome}: ${r.linhas}`)
            }
        } catch (e) {
            // Não derruba o boot (nada foi gravado: é um comando só), mas grita.
            const msg = `${m.nome} FALHOU: ${String((e && e.message) || e).split('\n').pop().slice(0, 200)}`
            berrar(`[banco-no-boot] ${msg}`)
            relatorio.avisos.push(msg)
        }
    }
}

// ----------------------------------------------------------------------------
// Colunas essenciais: as que derrubam a IARA se faltarem.
//
// Na conferência geral, uma tabela travada vira aviso e a vida segue. Aqui não:
// insiste até criar, mostra cada erro e devolve o que o banco disse por último:
//   'tem' | 'falta' | 'sem_tabela' (banco novo) | 'nao_sei' (banco não respondeu)
// Se a coluna já existe (todo boot normal), é uma leitura só, sem trava.
// ----------------------------------------------------------------------------
async function garantirEssencial({ tabela, coluna, tipo }, leiturasSemResposta) {
  const nome = `${tabela}.${coluna}`
  const fim = Date.now() + LIMITE_ESSENCIAIS_MS
  let estado = 'nao_sei'
  let semResposta = 0
  for (let n = 1; ; n++) {
    const prisma = new PrismaClient({ datasources: { db: { url: urlComUmaConexao() } } })
    try {
      const [r] = await comPrazo(prisma.$queryRawUnsafe(`
        SELECT to_regclass($1) IS NOT NULL AS tabela,
               EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass($1) AND attname = $2 AND NOT attisdropped) AS coluna
      `, tabela, coluna), 15000)
      semResposta = 0
      estado = !r.tabela ? 'sem_tabela' : r.coluna ? 'tem' : 'falta'
      if (estado !== 'falta') return estado
      await comPrazo((async () => {
        // Mesmo motivo de umaTentativa(): esperar pela trava enfileira as leituras da tabela.
        await prisma.$executeRawUnsafe(`SET lock_timeout = '3s'`)
        await prisma.$executeRawUnsafe(`SET statement_timeout = '20s'`)
        await prisma.$executeRawUnsafe(`ALTER TABLE "${tabela}" ADD COLUMN IF NOT EXISTS "${coluna}" ${tipo}`)
      })(), 25000)
      console.log(`[banco-no-boot] ➕ coluna essencial ${nome} criada (tentativa ${n})`)
      relatorio.essenciaisCriadas.push(nome)
      return 'tem'
    } catch (e) {
      relatorio.erroEssencial = `${nome}: ${resumoDoErro(e)}`
      console.error(`[banco-no-boot] coluna essencial ${nome}, tentativa ${n} falhou: ${resumoDoErro(e)}`)
      // Sem nenhuma resposta do banco não dá para dizer que a coluna falta.
      if (estado === 'nao_sei' && ++semResposta >= leiturasSemResposta) return estado
    } finally {
      prisma.$disconnect().catch(() => {})
    }
    if (Date.now() + ESPERA_ESSENCIAIS_MS >= fim) return estado
    await esperar(ESPERA_ESSENCIAIS_MS)
  }
}

/** Confere todas; o pior estado vence. */
async function garantirEssenciais(leiturasSemResposta) {
  const estados = []
  for (const c of COLUNAS_ESSENCIAIS) estados.push(await garantirEssencial(c, leiturasSemResposta))
  return ['falta', 'nao_sei', 'sem_tabela'].find((e) => estados.includes(e)) || 'tem'
}

async function umaTentativa() {
  const prisma = new PrismaClient({ datasources: { db: { url: urlComUmaConexao() } } })
  try {
    await prisma.$queryRawUnsafe('SELECT 1')
    // Durante o deploy o contêiner antigo ainda atende. ALTER TABLE precisa de
    // trava exclusiva e, enquanto espera por ela, enfileira as leituras da
    // tabela — inclusive o login. Espera no máximo 3s; se não conseguir, vira
    // aviso e a coluna fica para o próximo boot ou GET /api/setup-db.
    await prisma.$executeRawUnsafe(`SET lock_timeout = '3s'`)
    await prisma.$executeRawUnsafe(`SET statement_timeout = '20s'`)

    const { results } = await executarSetupDb(prisma)
    for (const r of results) if (r.startsWith('⚠️')) relatorio.avisos.push(r)

    let schemaTexto = ''
    try { schemaTexto = fs.readFileSync(SCHEMA, 'utf8') } catch {
      relatorio.avisos.push(`schema.prisma não encontrado em ${SCHEMA} — colunas criadas com o tipo básico`)
    }
    const { adicionadas, avisos } = await sincronizarColunasDoSchema(prisma, Prisma.dmmf, schemaTexto)
    relatorio.colunasAdicionadas.push(...adicionadas)
    relatorio.avisos.push(...avisos)

    await rodarUmaVez(prisma)
  } finally {
    await prisma.$disconnect().catch(() => {})
  }
}

async function conferenciaGeral() {
  for (let n = 1; n <= TENTATIVAS; n++) {
    relatorio.tentativas = n
    relatorio.avisos = []
    relatorio.colunasAdicionadas = []
    relatorio.dadosMudados = []
    try {
      await umaTentativa()
      relatorio.ok = true
      relatorio.erro = null
      break
    } catch (e) {
      relatorio.erro = resumoDoErro(e)
      console.error(`[banco-no-boot] tentativa ${n}/${TENTATIVAS} falhou: ${relatorio.erro}`)
      if (n < TENTATIVAS) await esperar(ESPERA_ENTRE_TENTATIVAS_MS)
    }
  }
}

function naoSubir() {
  gravarRelatorio()
  berrar(`[banco-no-boot] FALTA coluna essencial no banco e não consegui criar em ${LIMITE_ESSENCIAIS_MS / 1000}s: ${relatorio.erroEssencial}`)
  process.exit(2)
}

async function main() {
  // Primeiro as essenciais: com a tabela travada, a conferência geral gastaria
  // o tempo dela inteiro esperando trava e o app subiria sem a coluna.
  relatorio.essenciais = await garantirEssenciais(1)
  if (relatorio.essenciais === 'falta') return naoSubir()

  let relogio
  const terminou = await Promise.race([
    conferenciaGeral().then(() => true),
    new Promise((r) => { relogio = setTimeout(() => r(false), LIMITE_GERAL_MS) }),
  ])
  clearTimeout(relogio)
  if (!terminou) {
    relatorio.ok = false
    relatorio.erro = `tempo esgotado (${LIMITE_GERAL_MS / 1000}s)`
  }

  // De novo no fim: banco novo (a tabela não existia) ou banco que não respondia.
  if (relatorio.essenciais !== 'tem') {
    relatorio.essenciais = await garantirEssenciais(3)
    if (relatorio.essenciais === 'falta') return naoSubir()
    if (relatorio.essenciais !== 'tem') {
      relatorio.ok = false
      relatorio.erro = `coluna essencial não confirmada (${relatorio.essenciais}): ${relatorio.erroEssencial || 'a tabela não existe'}`
    }
  }

  if (relatorio.colunasAdicionadas.length) {
    console.log(`[banco-no-boot] ➕ ${relatorio.colunasAdicionadas.length} coluna(s) criada(s):`)
    for (const c of relatorio.colunasAdicionadas) console.log(`   + ${c}`)
  }
  if (relatorio.avisos.length) {
    console.warn(`[banco-no-boot] ⚠️ ${relatorio.avisos.length} aviso(s):`)
    for (const a of relatorio.avisos) console.warn(`   ! ${a}`)
  }

  gravarRelatorio()
  if (!relatorio.ok) {
    berrar(`[banco-no-boot] NÃO consegui conferir o banco (${relatorio.tentativas} de ${TENTATIVAS} tentativas): ${relatorio.erro}`)
    process.exit(1)
  }
  console.log(`[banco-no-boot] ✅ banco conferido em ${Date.now() - inicio}ms (tentativa ${relatorio.tentativas})`)
  process.exit(0)
}

// "node scripts/banco-no-boot.js essenciais": o entrypoint deixa rodando ao lado
// do app quando ele subiu com o banco fora do ar. Quando o banco voltar, cria a
// coluna que faltar, em vez de esperar o próximo boot.
async function esperarOBanco() {
  while ((await garantirEssenciais(1)) !== 'tem') await esperar(15000)
  console.log('[banco-no-boot] ✅ banco respondeu: colunas essenciais conferidas')
  process.exit(0)
}

(process.argv[2] === 'essenciais' ? esperarOBanco() : main()).catch((e) => {
  relatorio.erro = resumoDoErro(e)
  berrar(`[banco-no-boot] erro inesperado: ${relatorio.erro}`)
  gravarRelatorio()
  process.exit(relatorio.essenciais === 'falta' ? 2 : 1)
})
