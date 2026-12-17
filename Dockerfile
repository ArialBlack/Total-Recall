# syntax=docker/dockerfile:1
# Base stage
# The current LTS line without a pinned minor: every rebuild takes its latest security release
FROM node:24-alpine AS base
WORKDIR /app
# Prisma picks its engine by the OpenSSL it finds when installing / generating: without it, the
# engine for OpenSSL 1.1, which this Alpine doesn't have
RUN apk upgrade --no-cache && apk add --no-cache openssl

# Dependencies stage
FROM base AS deps
RUN apk add --no-cache libc6-compat
COPY package*.json ./
RUN npm ci

# Development stage
FROM base AS development
COPY --from=deps /app/node_modules ./node_modules
COPY . .
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
CMD ["npm", "run", "dev"]

# Builder stage
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate
RUN npm run build

# Production stage: the Next.js server (pages, API and the pg-boss job workers in one process)
FROM base AS production
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Migrations at start: the schema, the generated client, and the Prisma CLI of package.json
# (the standalone output has no CLI — `npx prisma` would download whatever version is latest)
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma

# Copy Next.js build output (standalone mode includes everything needed). The code stays owned by
# root: the server's user can read it but not change it
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Uploaded files (mount a volume here) and Next's cache are the only places the server writes
ENV UPLOAD_DIR=/app/uploads
RUN mkdir -p /app/uploads /app/.next/cache && chown -R nextjs:nodejs /app/uploads /app/.next/cache

COPY --chmod=755 <<'EOF' /app/start.sh
#!/bin/sh
set -e
echo "Running Prisma migrations..."
node node_modules/prisma/build/index.js migrate deploy
echo "Starting Next.js server..."
exec node server.js
EOF

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["node", "-e", "fetch('http://localhost:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["/app/start.sh"]
