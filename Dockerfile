# ── RITCO Financial Suite ────────────────────────────────────────
# Multi-stage: dependencies resolved separately so application edits
# do not invalidate the dependency layer.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund 2>/dev/null || npm install --omit=dev --no-audit --no-fund

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=4317 \
    HOST=0.0.0.0 \
    DB_DRIVER=postgres \
    TRUST_PROXY=1 \
    LOG_LEVEL=info
WORKDIR /app

# run unprivileged
RUN addgroup -g 10001 -S app && adduser -u 10001 -S app -G app

COPY --from=deps /app/node_modules ./node_modules
COPY --chown=app:app package.json ./
COPY --chown=app:app index.html ./
COPY --chown=app:app assets ./assets
COPY --chown=app:app server ./server
COPY --chown=app:app README.md ./

USER app
EXPOSE 4317

HEALTHCHECK --interval=20s --timeout=4s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4317/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/server.js"]
