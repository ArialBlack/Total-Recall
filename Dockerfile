# syntax=docker/dockerfile:1
# Base stage
FROM node:22.22-alpine AS base
WORKDIR /app
# Prisma picks its engine by the OpenSSL it finds when installing / generating: without it, the
# engine for OpenSSL 1.1, which this Alpine doesn't have
RUN apk add --no-cache openssl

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
RUN apk add --no-cache curl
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

# Copy Next.js build output (standalone mode includes everything needed)
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Uploaded files: mount a volume here
ENV UPLOAD_DIR=/app/uploads
RUN mkdir -p /app/uploads && chown -R nextjs:nodejs /app/uploads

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
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD curl -fsS http://localhost:3000/api/health > /dev/null || exit 1
CMD ["/app/start.sh"]
