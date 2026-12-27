FROM oven/bun:1-alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build \
  && test -f /app/dist/index.html \
  && test -d /app/dist/assets \
  && test -f /app/server.js

FROM oven/bun:1-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.js ./server.js

RUN test -f /app/dist/index.html \
  && test -d /app/dist/assets \
  && test -f /app/server.js \
  && mkdir -p /app/data \
  && chmod 700 /app/data

EXPOSE 8080 10808 10804 10805

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "server.js"]
