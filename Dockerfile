# ============================================
# Dockerfile — Painel SaaS IARA
# Multi-stage build para Next.js standalone
# Deploy: EasyPanel (Hetzner)
# ============================================

# --- Stage 1: Dependencies ---
FROM node:20-alpine AS deps
RUN apk add --no-cache openssl
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

# --- Stage 2: Builder ---
FROM node:20-alpine AS builder
RUN apk add --no-cache openssl
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Prisma 5: DATABASE_URL como build arg
ARG DATABASE_URL
ENV DATABASE_URL=${DATABASE_URL}

# Gerar Prisma Client
RUN npx prisma generate

# Build Next.js (standalone)
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# --- Stage 3: Runner (produção) ---
FROM node:20-alpine AS runner
RUN apk add --no-cache openssl
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV UPLOADS_DIR=/app/uploads

# Criar user não-root
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copiar arquivos necessários do build
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Copiar Prisma (schema + engine)
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/.bin/prisma ./node_modules/.bin/prisma

# Conferência do banco no boot (entrypoint.sh): script + módulo com o SQL.
# Ficam fora do bundle do Next, por isso são copiados à parte.
COPY --from=builder /app/scripts/banco-no-boot.js ./scripts/banco-no-boot.js
COPY --from=builder /app/lib/banco/setup-db.js ./lib/banco/setup-db.js

# Criar diretório de uploads com permissões corretas
RUN mkdir -p /app/uploads && chown -R nextjs:nodejs /app/uploads
VOLUME /app/uploads

USER nextjs

# Copiar entrypoint
COPY --from=builder --chown=nextjs:nodejs /app/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh

EXPOSE 3000

# A atualização liga o contêiner novo antes de desligar o antigo. Sem isto o
# Docker dá o novo por pronto assim que o processo nasce, ainda conferindo o
# banco, e já tira o antigo do ar. Com isto, só quando o app responde.
# /login não consulta o banco: banco fora não pode reiniciar o app em círculo.
# start-period cobre o pior boot (até 120s + 60s + 120s de scripts/banco-no-boot.js).
HEALTHCHECK --interval=15s --timeout=10s --start-period=330s --retries=8 \
  CMD wget -q -T 8 -O /dev/null "http://127.0.0.1:${PORT:-3000}/login" || exit 1

CMD ["./entrypoint.sh"]
