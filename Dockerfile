# =================================================================
# Loom — Docker Image (static web UI only)
# =================================================================
# Multi-stage build: Next.js static export (`npm run build` → `out/`),
# then `serve` on port 3000. No Tauri, no DuckDB, no Cloudflare Worker.
#
# /api/* (catalog, fetch-csv, live sources, stories, feedback) is NOT
# in this image — use `wrangler dev` or the deployed Worker (loom.ibm.io).
# See docs/DOCKER.md and README “Web UI without API”.
#
# Prefer Makefile targets over raw docker/compose:
#   make shuttle        # compose up --build (foreground)
#   make shuttle-build  # image only
#   make shuttle-down   # stop
#   make shuttle-shell  # shell into loom-web
# =================================================================

FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --production=false

COPY . .
RUN npm run build

# --- Serve stage ---
FROM node:24-alpine AS runner

WORKDIR /app

RUN npm install -g serve@14

COPY --from=builder /app/out ./out

RUN chown -R node:node /app

USER node

EXPOSE 3000

CMD ["serve", "out", "-l", "3000", "-s"]
