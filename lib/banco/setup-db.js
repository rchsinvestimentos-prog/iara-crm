// ============================================================================
// Banco: tabelas e colunas que o app precisa, garantidas sem apagar nada.
//
// JavaScript puro (CommonJS) de propósito: quem usa é a rota /api/setup-db
// (Next) E o script scripts/banco-no-boot.js, que roda com node puro no
// contêiner antes do servidor subir, sem TypeScript.
//
// Tudo aqui é ADITIVO: CREATE ... IF NOT EXISTS e ADD COLUMN IF NOT EXISTS.
// Nunca remove coluna, nunca remove tabela, nunca muda tipo. Isso importa
// porque 7 tabelas da memória da IARA (historico_conversas, memoria_clientes,
// status_conversa, cache_respostas, feedback_iara, fila_recontato,
// webhook_debug_log) NÃO estão no schema.prisma — um "prisma db push" as
// apagaria. Por isso o boot não usa mais db push.
// ============================================================================

// Colunas sem as quais a IARA não atende: o Prisma lê todas as colunas de uma
// tabela, então uma que falta derruba qualquer leitura dela.
const COLUNAS_ESSENCIAIS = [{ tabela: 'contatos', coluna: 'idioma', tipo: 'VARCHAR(5)' }, { tabela: 'follow_up_configs', coluna: 'horas_delay', tipo: 'INTEGER' }]

/**
 * O SQL que a rota /api/setup-db sempre rodou, movido para cá sem mudança.
 * Recebe um PrismaClient. Devolve { results }. Se der erro fora dos blocos
 * protegidos, lança o erro com `error.results` preenchido.
 * @param {any} prisma
 * @returns {Promise<{ results: string[] }>}
 */
async function executarSetupDb(prisma) {

  /** @type {string[]} */
  const results = []

  // ============================================
  // TABELA: historico_conversas (memória das conversas da IARA)
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS historico_conversas (
        id SERIAL PRIMARY KEY,
        user_id INT,
        telefone_cliente VARCHAR(50),
        role VARCHAR(20),
        content TEXT,
        push_name VARCHAR(200),
        origem VARCHAR(30) DEFAULT 'whatsapp',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `)
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS idx_historico_user_tel
      ON historico_conversas (user_id, telefone_cliente, created_at DESC)
    `)
    results.push('✅ Tabela historico_conversas garantida')
  } catch (e) {
    results.push(`⚠️ historico_conversas: ${e.message?.slice(0, 80)}`)
  }

  // ============================================
  // TABELA: memoria_clientes
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS memoria_clientes (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL,
        telefone_cliente VARCHAR(50) NOT NULL,
        resumo_geral TEXT,
        procedimentos_realizados TEXT[] DEFAULT '{}',
        tags TEXT[] DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, telefone_cliente)
      )
    `)
    results.push('✅ Tabela memoria_clientes garantida')
  } catch (e) {
    results.push(`⚠️ memoria_clientes: ${e.message?.slice(0, 80)}`)
  }

  // ============================================
  // TABELA: status_conversa (pausas)
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS status_conversa (
        id SERIAL PRIMARY KEY,
        telefone_cliente VARCHAR(50) NOT NULL,
        user_id INT NOT NULL,
        pausa_ate TIMESTAMPTZ,
        motivo VARCHAR(100),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(telefone_cliente, user_id)
      )
    `)
    results.push('✅ Tabela status_conversa garantida')
  } catch (e) {
    results.push(`⚠️ status_conversa: ${e.message?.slice(0, 80)}`)
  }

  // ============================================
  // TABELA: cache_respostas
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS cache_respostas (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL,
        hash_mensagem VARCHAR(32) NOT NULL,
        resposta TEXT,
        modelo VARCHAR(100),
        hits INT DEFAULT 0,
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, hash_mensagem)
      )
    `)
    results.push('✅ Tabela cache_respostas garantida')
  } catch (e) {
    results.push(`⚠️ cache_respostas: ${e.message?.slice(0, 80)}`)
  }

  // ============================================
  // TABELA: feedback_iara
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS feedback_iara (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL,
        regra TEXT NOT NULL,
        origem VARCHAR(50) DEFAULT 'manual',
        ativo BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `)
    results.push('✅ Tabela feedback_iara garantida')
  } catch (e) {
    results.push(`⚠️ feedback_iara: ${e.message?.slice(0, 80)}`)
  }

  // ============================================
  // TABELA: fila_recontato
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS fila_recontato (
        id SERIAL PRIMARY KEY,
        telefone VARCHAR(50),
        instancia VARCHAR(200),
        nome_cliente VARCHAR(200),
        user_id INT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `)
    results.push('✅ Tabela fila_recontato garantida')
  } catch (e) {
    results.push(`⚠️ fila_recontato: ${e.message?.slice(0, 80)}`)
  }

  // ============================================
  // TABELA: webhook_debug_log
  // ============================================
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS webhook_debug_log (
        id SERIAL PRIMARY KEY,
        payload TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `)
    results.push('✅ Tabela webhook_debug_log garantida')
  } catch (e) {
    results.push(`⚠️ webhook_debug_log: ${e.message?.slice(0, 80)}`)
  }

  try {
    // Verificar se a tabela profissionais existe
    const tableCheck = await prisma.$queryRawUnsafe(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'profissionais'
      ) as exists
    `)

    if (!tableCheck[0]?.exists) {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "profissionais" (
          "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
          "clinica_id" INTEGER NOT NULL,
          "nome" VARCHAR(200) NOT NULL,
          "tratamento" VARCHAR(50),
          "bio" TEXT,
          "especialidade" VARCHAR(200),
          "diferenciais" TEXT,
          "whatsapp" VARCHAR(30),
          "cursos" JSONB DEFAULT '[]',
          "redes_sociais_prof" JSONB DEFAULT '{}',
          "horario_semana" VARCHAR(50),
          "almoco_semana" VARCHAR(50),
          "atende_sabado" BOOLEAN,
          "horario_sabado" VARCHAR(50),
          "almoco_sabado" VARCHAR(50),
          "atende_domingo" BOOLEAN,
          "horario_domingo" VARCHAR(50),
          "almoco_domingo" VARCHAR(50),
          "intervalo_atendimento" INTEGER,
          "google_calendar_token" TEXT,
          "google_calendar_refresh_token" TEXT,
          "google_calendar_id" VARCHAR(200) DEFAULT 'primary',
          "google_token_expires" TIMESTAMP(3),
          "ausencias" JSONB DEFAULT '[]',
          "link_agendamento" VARCHAR(100),
          "foto_url" VARCHAR(500),
          "chave_pix" VARCHAR(200),
          "link_pagamento" VARCHAR(500),
          "is_dono" BOOLEAN NOT NULL DEFAULT false,
          "ativo" BOOLEAN NOT NULL DEFAULT true,
          "ordem" INTEGER NOT NULL DEFAULT 0,
          "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "profissionais_pkey" PRIMARY KEY ("id")
        )
      `)
      results.push('✅ Tabela profissionais criada')

      // Criar índice
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "profissionais_clinica_id_idx" ON "profissionais"("clinica_id")
      `)
      results.push('✅ Índice clinica_id criado')

      // Criar unique constraint no link_agendamento
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "profissionais_link_agendamento_key" ON "profissionais"("link_agendamento")
      `)
      results.push('✅ Unique index link_agendamento criado')

      // Adicionar FK para clinicas
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "profissionais" 
        ADD CONSTRAINT "profissionais_clinica_id_fkey" 
        FOREIGN KEY ("clinica_id") REFERENCES "clinicas"("id") 
        ON DELETE RESTRICT ON UPDATE CASCADE
      `).catch(() => results.push('⚠️ FK clinica_id já existia ou tabela clinicas não encontrada'))
      results.push('✅ FK clinica_id adicionada')

    } else {
      results.push('ℹ️ Tabela profissionais já existe')
    }

    // Verificar se coluna profissionalId existe na tabela procedimentos
    const procColCheck = await prisma.$queryRawUnsafe(`
      SELECT EXISTS (
        SELECT FROM information_schema.columns 
        WHERE table_name = 'procedimentos' 
        AND column_name = 'profissional_id'
      ) as exists
    `)

    if (!procColCheck[0]?.exists) {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "procedimentos" ADD COLUMN IF NOT EXISTS "profissional_id" TEXT
      `)
      results.push('✅ Coluna profissional_id adicionada em procedimentos')

      await prisma.$executeRawUnsafe(`
        ALTER TABLE "procedimentos" 
        ADD CONSTRAINT "procedimentos_profissional_id_fkey" 
        FOREIGN KEY ("profissional_id") REFERENCES "profissionais"("id") 
        ON DELETE SET NULL ON UPDATE CASCADE
      `).catch(() => results.push('⚠️ FK profissional_id em procedimentos já existia'))
    } else {
      results.push('ℹ️ Coluna profissional_id já existe em procedimentos')
    }

    // Verificar coluna pos_procedimento em procedimentos
    const posColCheck = await prisma.$queryRawUnsafe(`
      SELECT EXISTS (
        SELECT FROM information_schema.columns 
        WHERE table_name = 'procedimentos' 
        AND column_name = 'pos_procedimento'
      ) as exists
    `)

    if (!posColCheck[0]?.exists) {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "procedimentos" ADD COLUMN IF NOT EXISTS "pos_procedimento" TEXT
      `)
      results.push('✅ Coluna pos_procedimento adicionada em procedimentos')
    } else {
      results.push('ℹ️ Coluna pos_procedimento já existe em procedimentos')
    }

    // ============================================
    // Apple Calendar columns on users table
    // ============================================
    try {
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "apple_calendar_email" VARCHAR(200)`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "apple_calendar_password" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "apple_calendar_url" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "calendar_provider" VARCHAR(20) DEFAULT 'google'`)
      results.push('✅ Colunas Apple Calendar em users garantidas')
    } catch (e) {
      results.push(`⚠️ Apple Calendar cols (users): ${e.message?.slice(0, 80)}`)
    }

    // Apple Calendar columns on profissionais table
    try {
      await prisma.$executeRawUnsafe(`ALTER TABLE "profissionais" ADD COLUMN IF NOT EXISTS "apple_calendar_email" VARCHAR(200)`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "profissionais" ADD COLUMN IF NOT EXISTS "apple_calendar_password" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "profissionais" ADD COLUMN IF NOT EXISTS "apple_calendar_url" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "profissionais" ADD COLUMN IF NOT EXISTS "calendar_provider" VARCHAR(20) DEFAULT 'google'`)
      results.push('✅ Colunas Apple Calendar em profissionais garantidas')
    } catch (e) {
      results.push(`⚠️ Apple Calendar cols (profissionais): ${e.message?.slice(0, 80)}`)
    }

    // ============================================
    // TABELA: modelos_anamnese
    // ============================================
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "modelos_anamnese" (
          "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
          "clinica_id" INTEGER NOT NULL,
          "titulo" TEXT NOT NULL,
          "perguntas" JSONB NOT NULL,
          "procedimento_ids" JSONB DEFAULT '[]',
          "mensagem_envio" TEXT,
          "horas_antecedencia" INTEGER DEFAULT 24,
          "ativo" BOOLEAN NOT NULL DEFAULT true,
          "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "modelos_anamnese_pkey" PRIMARY KEY ("id")
        )
      `)
      results.push('✅ Tabela modelos_anamnese garantida')
    } catch (e) {
      results.push(`⚠️ modelos_anamnese: ${e.message?.slice(0, 80)}`)
    }

    // ============================================
    // TABELA: fichas_preenchidas
    // ============================================
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "fichas_preenchidas" (
          "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
          "clinica_id" INTEGER NOT NULL,
          "contato_id" INTEGER NOT NULL,
          "titulo" TEXT NOT NULL,
          "respostas" JSONB NOT NULL,
          "assinatura_png" TEXT NOT NULL,
          "selfie_png" TEXT,
          "data_signature" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
          "data_assinatura" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "ip_origem" VARCHAR(50) NOT NULL,
          "user_agent" VARCHAR(500) NOT NULL,
          "hash_integridade" VARCHAR(64) NOT NULL,
          "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "fichas_preenchidas_pkey" PRIMARY KEY ("id")
        )
      `)
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "fichas_preenchidas" ADD COLUMN IF NOT EXISTS "selfie_png" TEXT;
      `)
      results.push('✅ Tabela fichas_preenchidas garantida (com selfie)')
    } catch (e) {
      results.push(`⚠️ fichas_preenchidas: ${e.message?.slice(0, 80)}`)
    }

    // ============================================
    // TABELA: follow_up_configs
    // ============================================
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "follow_up_configs" (
          "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
          "clinica_id" INTEGER NOT NULL,
          "tipo" VARCHAR(50) NOT NULL,
          "ativo" BOOLEAN NOT NULL DEFAULT true,
          "mensagem" TEXT NOT NULL,
          "dias_delay" INTEGER,
          "horas_delay" INTEGER,
          "procedimento_ids" JSONB DEFAULT '[]',
          "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "follow_up_configs_pkey" PRIMARY KEY ("id")
        )
      `)
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "follow_up_configs_clinica_id_tipo_key" ON "follow_up_configs"("clinica_id", "tipo")
      `)
      await prisma.$executeRawUnsafe(`ALTER TABLE "follow_up_configs" ADD COLUMN IF NOT EXISTS "horas_delay" INTEGER`)
      results.push('✅ Tabela follow_up_configs garantida')
    } catch (e) {
      results.push(`⚠️ follow_up_configs: ${e.message?.slice(0, 80)}`)
    }

    // ============================================
    // COLUNAS: contatos (ia_pausada, resumo_clinico, etc)
    // ============================================
    try {
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "ia_pausada" BOOLEAN DEFAULT false`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "resumo_clinico" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "foto_url" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT '{}'`)
      // Colunas que existiam no schema.prisma mas nunca chegaram ao banco: o
      // 'prisma db push' do boot roda com os erros escondidos (2>/dev/null),
      // então a falha passa despercebida até uma rota quebrar em produção.
      // Foi o que derrubou /api/cron/retornos com "column contatos.pacotes
      // does not exist".
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "pacotes" JSONB DEFAULT '[]'::jsonb`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "memoria_ia" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "cpf" VARCHAR(14)`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "data_nascimento" TIMESTAMPTZ`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "retorno_data" TIMESTAMPTZ`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "retorno_mensagem" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "retorno_enviado" BOOLEAN DEFAULT false`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "contatos" ADD COLUMN IF NOT EXISTS "ultimo_contato" TIMESTAMPTZ`)

      // Horário próprio da IARA. A tela de Atendimento salvava início e fim
      // há meses em campos que não existiam: o horário era descartado em
      // silêncio e o motor seguia usando o horário da clínica.
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "horario_iara_inicio" VARCHAR(5)`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "horario_iara_fim" VARCHAR(5)`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "horarios_iara" TEXT`)

      // Sinal antes de agendar: por procedimento, com o tempo de reserva
      // definido pela clínica.
      await prisma.$executeRawUnsafe(`ALTER TABLE "procedimentos" ADD COLUMN IF NOT EXISTS "exige_sinal" BOOLEAN DEFAULT false`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "procedimentos" ADD COLUMN IF NOT EXISTS "valor_sinal" DECIMAL`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "cobrar_para_agendar" BOOLEAN DEFAULT false`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "valor_sinal_padrao" DECIMAL`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mensagem_sinal" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "link_pagamento_sinal" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "minutos_reserva_sinal" INTEGER DEFAULT 30`)
      results.push('✅ Colunas adicionais em contatos garantidas')
    } catch (e) {
      results.push(`⚠️ Colunas adicionais em contatos: ${e.message?.slice(0, 80)}`)
    }

    // Colunas que derrubam a IARA se faltarem. Cada uma no seu try: a falha de
    // um ALTER acima não pode pular estas. No boot, quem insiste até conseguir
    // é o garantirEssencial de scripts/banco-no-boot.js.
    for (const { tabela, coluna, tipo } of COLUNAS_ESSENCIAIS) {
      try {
        await prisma.$executeRawUnsafe(`ALTER TABLE "${tabela}" ADD COLUMN IF NOT EXISTS "${coluna}" ${tipo}`)
        results.push(`✅ Coluna essencial ${tabela}.${coluna} garantida`)
      } catch (e) {
        console.error(`[setup-db] coluna essencial ${tabela}.${coluna} NÃO foi criada:`, e)
        results.push(`⚠️ Coluna essencial ${tabela}.${coluna} NÃO foi criada: ${e.message?.trim().split('\n').pop().slice(0, 160)}`)
      }
    }

    await garantirTabelasQueFaltavam(prisma, results)
    await garantirTabelasDaMeta(prisma, results)

    // Qual clínica é de qual assinante da Maison (lib/conta-maison.ts). Fora do schema.prisma, como as da Meta.
    try {
      await prisma.$executeRawUnsafe(CRIAR_CONTAS_MAISON)
      results.push('✅ Tabela contas_maison garantida')
    } catch (e) {
      console.error('[setup-db] contas_maison NÃO foi criada:', e)
      results.push(`⚠️ contas_maison: ${String((e && e.message) || e).trim().split('\n').pop().slice(0, 160)}`)
    }

    return { results }
  } catch (error) {
    error.results = results
    throw error
  }
}

const CRIAR_CONTAS_MAISON = `
  CREATE TABLE IF NOT EXISTS contas_maison (
    cid TEXT PRIMARY KEY,
    clinica_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`

// ─── Tabelas do schema que nunca foram criadas em produção ─────────────────
//
// Descobertas pelo boot em 12/09/2026: o schema.prisma tem estes modelos, mas
// o banco de produção não tem as tabelas (o db push do boot nunca rodou). O
// pipeline tentava gravar a mídia da paciente no prontuário e falhava calado.
// SQL gerado por `prisma migrate diff --from-empty --to-schema-datamodel`,
// trocado para IF NOT EXISTS. Chave estrangeira em comando separado: se
// falhar (banco de produção diferente do schema), a tabela fica criada e o
// erro vira aviso.
const TABELAS_QUE_FALTAVAM = [
  {
    "tabela": "midia_contatos",
    "create": "CREATE TABLE IF NOT EXISTS \"midia_contatos\" (\n    \"id\" TEXT NOT NULL DEFAULT gen_random_uuid()::text,\n    \"contato_id\" INTEGER NOT NULL,\n    \"clinica_id\" INTEGER NOT NULL,\n    \"tipo\" VARCHAR(20) NOT NULL DEFAULT 'imagem',\n    \"url\" TEXT NOT NULL,\n    \"thumbnail_url\" TEXT,\n    \"titulo\" VARCHAR(255),\n    \"anotacoes\" TEXT,\n    \"created_at\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n\n    CONSTRAINT \"midia_contatos_pkey\" PRIMARY KEY (\"id\")\n)",
    "indices": [
      "CREATE INDEX IF NOT EXISTS \"midia_contatos_contato_id_idx\" ON \"midia_contatos\"(\"contato_id\")",
      "CREATE INDEX IF NOT EXISTS \"midia_contatos_clinica_id_idx\" ON \"midia_contatos\"(\"clinica_id\")"
    ],
    "fks": [
      {
        "nome": "midia_contatos_contato_id_fkey",
        "sql": "ALTER TABLE \"midia_contatos\" ADD CONSTRAINT \"midia_contatos_contato_id_fkey\" FOREIGN KEY (\"contato_id\") REFERENCES \"contatos\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE"
      },
      {
        "nome": "midia_contatos_clinica_id_fkey",
        "sql": "ALTER TABLE \"midia_contatos\" ADD CONSTRAINT \"midia_contatos_clinica_id_fkey\" FOREIGN KEY (\"clinica_id\") REFERENCES \"users\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE"
      }
    ]
  },
  {
    "tabela": "campanhas",
    "create": "CREATE TABLE IF NOT EXISTS \"campanhas\" (\n    \"id\" TEXT NOT NULL DEFAULT gen_random_uuid()::text,\n    \"clinica_id\" INTEGER NOT NULL,\n    \"nome\" TEXT NOT NULL,\n    \"mensagem\" TEXT NOT NULL,\n    \"filtro_etapa\" TEXT,\n    \"status\" TEXT NOT NULL DEFAULT 'rascunho',\n    \"total_envios\" INTEGER NOT NULL DEFAULT 0,\n    \"total_erros\" INTEGER NOT NULL DEFAULT 0,\n    \"created_at\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n\n    CONSTRAINT \"campanhas_pkey\" PRIMARY KEY (\"id\")\n)",
    "indices": [
      "CREATE INDEX IF NOT EXISTS \"campanhas_clinica_id_idx\" ON \"campanhas\"(\"clinica_id\")"
    ],
    "fks": [
      {
        "nome": "campanhas_clinica_id_fkey",
        "sql": "ALTER TABLE \"campanhas\" ADD CONSTRAINT \"campanhas_clinica_id_fkey\" FOREIGN KEY (\"clinica_id\") REFERENCES \"users\"(\"id\") ON DELETE RESTRICT ON UPDATE CASCADE"
      }
    ]
  },
  {
    "tabela": "campanha_envios",
    "create": "CREATE TABLE IF NOT EXISTS \"campanha_envios\" (\n    \"id\" TEXT NOT NULL DEFAULT gen_random_uuid()::text,\n    \"campanha_id\" TEXT NOT NULL,\n    \"telefone\" TEXT NOT NULL,\n    \"nome\" TEXT,\n    \"status\" TEXT NOT NULL DEFAULT 'pendente',\n    \"enviado_em\" TIMESTAMP(3),\n    \"created_at\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n\n    CONSTRAINT \"campanha_envios_pkey\" PRIMARY KEY (\"id\")\n)",
    "indices": [
      "CREATE INDEX IF NOT EXISTS \"campanha_envios_campanha_id_idx\" ON \"campanha_envios\"(\"campanha_id\")"
    ],
    "fks": [
      {
        "nome": "campanha_envios_campanha_id_fkey",
        "sql": "ALTER TABLE \"campanha_envios\" ADD CONSTRAINT \"campanha_envios_campanha_id_fkey\" FOREIGN KEY (\"campanha_id\") REFERENCES \"campanhas\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE"
      }
    ]
  },
  {
    "tabela": "avaliacoes",
    "create": "CREATE TABLE IF NOT EXISTS \"avaliacoes\" (\n    \"id\" TEXT NOT NULL DEFAULT gen_random_uuid()::text,\n    \"clinica_id\" INTEGER NOT NULL,\n    \"contato_id\" INTEGER,\n    \"telefone\" VARCHAR(50) NOT NULL,\n    \"nome\" VARCHAR(200),\n    \"nota\" INTEGER NOT NULL,\n    \"comentario\" TEXT,\n    \"google_review_enviado\" BOOLEAN NOT NULL DEFAULT false,\n    \"created_at\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n\n    CONSTRAINT \"avaliacoes_pkey\" PRIMARY KEY (\"id\")\n)",
    "indices": [
      "CREATE INDEX IF NOT EXISTS \"avaliacoes_clinica_id_idx\" ON \"avaliacoes\"(\"clinica_id\")"
    ],
    "fks": [
      {
        "nome": "avaliacoes_clinica_id_fkey",
        "sql": "ALTER TABLE \"avaliacoes\" ADD CONSTRAINT \"avaliacoes_clinica_id_fkey\" FOREIGN KEY (\"clinica_id\") REFERENCES \"users\"(\"id\") ON DELETE RESTRICT ON UPDATE CASCADE"
      }
    ]
  },
  {
    "tabela": "fila_cron",
    "create": "CREATE TABLE IF NOT EXISTS \"fila_cron\" (\n    \"id\" TEXT NOT NULL DEFAULT gen_random_uuid()::text,\n    \"tipo\" VARCHAR(50) NOT NULL,\n    \"payload\" JSONB NOT NULL,\n    \"status\" VARCHAR(20) NOT NULL DEFAULT 'pendente',\n    \"tentativas\" INTEGER NOT NULL DEFAULT 0,\n    \"erro\" TEXT,\n    \"agendado_para\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"created_at\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"updated_at\" TIMESTAMP(3) NOT NULL,\n\n    CONSTRAINT \"fila_cron_pkey\" PRIMARY KEY (\"id\")\n)",
    "indices": [
      "CREATE INDEX IF NOT EXISTS \"fila_cron_status_agendado_para_idx\" ON \"fila_cron\"(\"status\", \"agendado_para\")"
    ],
    "fks": []
  },
  {
    "tabela": "marcacoes_esteticas",
    "create": "CREATE TABLE IF NOT EXISTS \"marcacoes_esteticas\" (\n    \"id\" TEXT NOT NULL DEFAULT gen_random_uuid()::text,\n    \"contato_id\" INTEGER NOT NULL,\n    \"clinica_id\" INTEGER NOT NULL,\n    \"data_marcacao\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"titulo\" VARCHAR(255),\n    \"pontos\" JSONB NOT NULL,\n    \"modelo\" VARCHAR(50) NOT NULL DEFAULT 'face',\n    \"created_at\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n\n    CONSTRAINT \"marcacoes_esteticas_pkey\" PRIMARY KEY (\"id\")\n)",
    "indices": [],
    "fks": [
      {
        "nome": "marcacoes_esteticas_contato_id_fkey",
        "sql": "ALTER TABLE \"marcacoes_esteticas\" ADD CONSTRAINT \"marcacoes_esteticas_contato_id_fkey\" FOREIGN KEY (\"contato_id\") REFERENCES \"contatos\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE"
      }
    ]
  }
]

/** @param {any} prisma @param {string[]} results */
async function garantirTabelasQueFaltavam(prisma, results) {
  for (const t of TABELAS_QUE_FALTAVAM) {
    try {
      await prisma.$executeRawUnsafe(t.create)
      for (const sql of t.indices) await prisma.$executeRawUnsafe(sql)
    } catch (e) {
      results.push(`⚠️ ${t.tabela}: ${String((e && e.message) || e).split('\n').pop().slice(0, 160)}`)
      continue
    }
    let fksOk = true
    for (const fk of t.fks) {
      try {
        const existe = await prisma.$queryRawUnsafe(`SELECT 1 FROM pg_constraint WHERE conname = '${fk.nome}'`)
        if (!existe.length) await prisma.$executeRawUnsafe(fk.sql)
      } catch (e) {
        fksOk = false
        results.push(`⚠️ ${t.tabela} (${fk.nome}): ${String((e && e.message) || e).split('\n').pop().slice(0, 160)}`)
      }
    }
    results.push(`✅ Tabela ${t.tabela} garantida${fksOk ? '' : ' (sem alguma chave estrangeira)'}`)
  }
}

// ─── Tabelas da Meta (Instagram e WhatsApp oficial) ────────────────────────
//
// Ficam fora do schema.prisma, como config_instagram sempre ficou (o callback
// do Instagram criava a tabela na primeira conexão). Aqui elas passam a
// existir desde o boot, com as colunas que o código lê.
//
// - config_instagram.meta_user_id: id do usuário do Facebook no app, que a
//   Meta manda quando a pessoa remove o app ou pede para apagar os dados.
// - whatsapp_oficial: um número conectado pela API oficial (Cloud API).
//   access_token é o token do sistema que a Meta entrega no cadastro.
// - pedidos_exclusao_dados: cada pedido de exclusão de dados — do formulário
//   público (/legal/exclusao-de-dados) ou da Meta — com o código que a
//   pessoa usa para acompanhar.
/** @param {any} prisma @param {string[]} results */
async function garantirTabelasDaMeta(prisma, results) {
  const comandos = [
    ['config_instagram', `CREATE TABLE IF NOT EXISTS config_instagram (id SERIAL PRIMARY KEY, user_id INT NOT NULL UNIQUE)`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS ig_account_id VARCHAR(100)`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS ig_username VARCHAR(100)`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS page_id VARCHAR(100)`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS meta_access_token TEXT`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS meta_token_expires TIMESTAMPTZ`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS ativo BOOLEAN DEFAULT true`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`],
    ['config_instagram', `ALTER TABLE config_instagram ADD COLUMN IF NOT EXISTS meta_user_id VARCHAR(100)`],
    ['whatsapp_oficial', `CREATE TABLE IF NOT EXISTS whatsapp_oficial (
      id SERIAL PRIMARY KEY,
      user_id INT NOT NULL,
      waba_id VARCHAR(100) NOT NULL,
      phone_number_id VARCHAR(100) NOT NULL UNIQUE,
      business_id VARCHAR(100),
      numero VARCHAR(40),
      nome_verificado VARCHAR(200),
      access_token TEXT NOT NULL,
      coexistencia BOOLEAN NOT NULL DEFAULT false,
      pin VARCHAR(6),
      status VARCHAR(20) NOT NULL DEFAULT 'conectado',
      ultimo_erro TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`],
    ['whatsapp_oficial', `CREATE INDEX IF NOT EXISTS whatsapp_oficial_user_id_idx ON whatsapp_oficial (user_id)`],
    ['pedidos_exclusao_dados', `CREATE TABLE IF NOT EXISTS pedidos_exclusao_dados (
      codigo VARCHAR(40) PRIMARY KEY,
      origem VARCHAR(20) NOT NULL,
      email VARCHAR(255),
      telefone VARCHAR(40),
      motivo TEXT,
      meta_user_id VARCHAR(100),
      registros_afetados INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`],
  ]
  const falhas = new Set()
  for (const [tabela, sql] of comandos) {
    try {
      await prisma.$executeRawUnsafe(sql)
    } catch (e) {
      falhas.add(tabela)
      results.push(`⚠️ ${tabela}: ${String((e && e.message) || e).split('\n').pop().slice(0, 160)}`)
    }
  }
  for (const tabela of ['config_instagram', 'whatsapp_oficial', 'pedidos_exclusao_dados']) {
    if (!falhas.has(tabela)) results.push(`✅ Tabela ${tabela} garantida`)
  }
}

// ─── Colunas novas do schema.prisma ────────────────────────────────────────
//
// Campo novo no schema sem coluna no banco derruba toda tela que lê aquele
// modelo (e já derrubou o login de todas as clínicas em 11/09 e 12/09/2026).
// Aqui a lista de campos vem do próprio Prisma Client (Prisma.dmmf), que é
// exatamente o que o app vai pedir ao banco. O tipo nativo (@db.VarChar etc.)
// não vem no dmmf, então é lido do texto do schema.prisma.

const TIPO_BASE = {
  String: 'text',
  Boolean: 'boolean',
  Int: 'integer',
  BigInt: 'bigint',
  Float: 'double precision',
  Decimal: 'decimal(65,30)',
  DateTime: 'timestamp(3)',
  Json: 'jsonb',
  Bytes: 'bytea',
}

const TIPO_NATIVO = {
  Text: 'text', VarChar: 'varchar', Char: 'char', Uuid: 'uuid',
  Integer: 'integer', SmallInt: 'smallint', BigInt: 'bigint', Oid: 'oid',
  Decimal: 'decimal', Money: 'money', Real: 'real', DoublePrecision: 'double precision',
  Boolean: 'boolean', Bit: 'bit', VarBit: 'varbit',
  Date: 'date', Time: 'time', Timetz: 'timetz', Timestamp: 'timestamp', Timestamptz: 'timestamptz',
  Json: 'json', JsonB: 'jsonb', ByteA: 'bytea', Xml: 'xml', Inet: 'inet', Citext: 'citext',
}

/** { Modelo: { campo: { nome: 'VarChar', args: '200' } } } a partir do texto do schema. */
function lerTiposNativos(schemaTexto) {
  const mapa = {}
  let modelo = null
  for (const linhaCrua of String(schemaTexto || '').split('\n')) {
    const linha = linhaCrua.replace(/\/\/.*$/, '').trim()
    const abre = linha.match(/^model\s+(\w+)\s*\{/)
    if (abre) { modelo = abre[1]; mapa[modelo] = {}; continue }
    if (linha.startsWith('}')) { modelo = null; continue }
    if (!modelo || !linha || linha.startsWith('@@')) continue
    const campo = linha.match(/^(\w+)\s+\S+/)
    const nativo = linha.match(/@db\.(\w+)(?:\(([^)]*)\))?/)
    if (campo && nativo) mapa[modelo][campo[1]] = { nome: nativo[1], args: nativo[2] }
  }
  return mapa
}

function aspas(nome) {
  return '"' + String(nome).replace(/"/g, '""') + '"'
}

/** Tipo SQL da coluna, ou null se não souber (aí a coluna não é criada). */
function tipoSqlDoCampo(campo, nativo) {
  let tipo = null
  if (nativo && TIPO_NATIVO[nativo.nome]) {
    const args = (nativo.args || '').trim()
    if (args && !/^[0-9 ,]+$/.test(args)) return null
    tipo = TIPO_NATIVO[nativo.nome] + (args ? `(${args.replace(/\s+/g, '')})` : '')
  } else {
    tipo = TIPO_BASE[campo.type] || null
  }
  if (!tipo) return null
  return campo.isList ? tipo + '[]' : tipo
}

/** Trecho DEFAULT, '' quando não há, ou null quando não dá para criar com segurança. */
function defaultSqlDoCampo(campo) {
  if (!campo.hasDefaultValue || campo.default === undefined) return ''
  const d = campo.default
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    if (d.name === 'now') return 'CURRENT_TIMESTAMP'
    if (d.name === 'dbgenerated' && d.args && d.args[0]) return String(d.args[0])
    if (d.name === 'autoincrement') return null
    // uuid(), cuid() e afins são gerados pelo Prisma Client, não pelo banco.
    return ''
  }
  if (Array.isArray(d)) return d.length === 0 ? "'{}'" : null
  if (typeof d === 'boolean' || typeof d === 'number') return String(d)
  if (typeof d === 'string') return "'" + d.replace(/'/g, "''") + "'"
  return null
}

/**
 * Cria no banco as colunas que o schema.prisma tem e o banco não.
 * Só ADD COLUMN IF NOT EXISTS. Tabela inexistente vira aviso (não cria).
 *
 * @param {any} prisma                  PrismaClient
 * @param {any} dmmf                    Prisma.dmmf do @prisma/client
 * @param {string} schemaTexto          conteúdo de prisma/schema.prisma (pode ser vazio)
 * @param {{ simular?: boolean }} [opcoes]  simular: só lista, não altera nada
 * @returns {Promise<{ adicionadas: string[], avisos: string[] }>}
 */
async function sincronizarColunasDoSchema(prisma, dmmf, schemaTexto, opcoes) {
  const simular = !!(opcoes && opcoes.simular)
  const adicionadas = []
  const avisos = []
  const nativos = lerTiposNativos(schemaTexto)

  const linhas = await prisma.$queryRawUnsafe(
    `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`
  )
  const existentes = new Map()
  for (const l of linhas) {
    if (!existentes.has(l.table_name)) existentes.set(l.table_name, new Set())
    existentes.get(l.table_name).add(l.column_name)
  }

  for (const modelo of dmmf.datamodel.models) {
    const tabela = modelo.dbName || modelo.name
    const colunas = existentes.get(tabela)
    if (!colunas) {
      avisos.push(`tabela ${tabela} (modelo ${modelo.name}) não existe no banco — não foi criada automaticamente`)
      continue
    }
    for (const campo of modelo.fields) {
      if (campo.kind !== 'scalar' && campo.kind !== 'enum') continue
      const coluna = campo.dbName || campo.name
      if (colunas.has(coluna)) continue

      const nome = `${tabela}.${coluna}`
      const tipo = campo.kind === 'scalar' ? tipoSqlDoCampo(campo, (nativos[modelo.name] || {})[campo.name]) : null
      if (!tipo) { avisos.push(`${nome}: tipo ${campo.type} não suportado — criar à mão`); continue }
      const padrao = defaultSqlDoCampo(campo)
      if (padrao === null) { avisos.push(`${nome}: valor padrão não suportado — criar à mão`); continue }

      let sql = `ALTER TABLE ${aspas(tabela)} ADD COLUMN IF NOT EXISTS ${aspas(coluna)} ${tipo}`
      if (padrao) sql += ` DEFAULT ${padrao}`
      // NOT NULL só com valor padrão: sem ele as linhas que já existem
      // ficariam nulas e o ALTER falharia.
      if (campo.isRequired && padrao) sql += ' NOT NULL'
      else if (campo.isRequired) avisos.push(`${nome}: obrigatório no schema mas criado como opcional (sem valor padrão)`)

      if (simular) { adicionadas.push(`${nome} (simulado: ${sql})`); continue }
      try {
        await prisma.$executeRawUnsafe(sql)
        adicionadas.push(nome)
      } catch (e) {
        avisos.push(`${nome}: ${String((e && e.message) || e).split('\n').pop().slice(0, 160)}`)
      }
    }
  }
  return { adicionadas, avisos }
}

module.exports = {
  COLUNAS_ESSENCIAIS,
  executarSetupDb,
  sincronizarColunasDoSchema,
  // exportados para teste
  lerTiposNativos,
  tipoSqlDoCampo,
  defaultSqlDoCampo,
}
