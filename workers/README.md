# Loom catalog Worker

Cloudflare Worker that serves the static Next.js export (`ASSETS`) and the public API for catalogs, live feeds, CSV proxy, published stories, monitors, and social. Entry: [`catalog-proxy.ts`](./catalog-proxy.ts). Config: [`../wrangler.jsonc`](../wrangler.jsonc) (`main`, KV, Durable Objects, cron).

Deeper architecture: [DOCS.md](../DOCS.md) (Worker section). Promotion and env policy: [DEPLOYMENT_GATES.md](../docs/DEPLOYMENT_GATES.md), [WORKER_ENVIRONMENTS.md](../docs/WORKER_ENVIRONMENTS.md).

## What it does

| Surface | Role |
|---------|------|
| Static UI | `out/` via `ASSETS`; SPA fallback; Worker-first for `/api/*`, `/s/*`, … |
| Catalogs | `/api/catalog/us\|uk` — Data.gov / data.gov.uk search |
| CSV proxy | `/api/fetch-csv` — SSRF-guarded, origin-gated |
| Live feeds | `/api/source/<kind>` — cached upstream proxies (64 kinds in `sourceRegistry`) |
| Stories | `/api/stories`, `/s/<id>` — publish / open shared charts (KV `LOOM_STORIES`) |
| Health | `/api/health` — feed ok / degraded / resting |
| Monitors | `/api/monitors` + cron `*/5 * * * *` → [`monitorCron.ts`](./monitorCron.ts) |
| Social | `/api/social/*` → Durable Object [`socialHub.ts`](./socialHub.ts) |

Policy helpers (cache schema, clamps, story limits): `src/lib/workerCatalogPolicy.ts`. Origin allowlist: [`allowedOrigins.ts`](./allowedOrigins.ts).

## Source health

[`sourceHealth.ts`](./sourceHealth.ts) records every real upstream attempt from `handleSource`. Outcomes live in one KV key (`srch:_all`), written on ok↔failing flips, a second consecutive failure, or every 6 hours while steady. `/api/health` maps streaks/age to **ok / degraded / resting** (cached ~30 min). The app skips resting kinds in Discover/Digest and labels them in Directory. Nightly: `npm run probe:feeds`.

## USAFacts transforms

[`usafacts.ts`](./usafacts.ts) (re-exported via [`sourceTransforms.ts`](./sourceTransforms.ts)) holds **pure** column transforms for `usafacts_*` feeds — no fetch/cache. Network (gateway POST, memo, retry, KV last-good) stays in `catalog-proxy.ts`; desktop mirrors the same columns in Rust. Before changing a series, ACS variable, or column, read [USAFACTS.md](../docs/USAFACTS.md) and bump `SOURCE_CACHE_KIND_REV` when payloads change.

## Deploy

```bash
make loft       # check-ts + check-worker + test, then npm run deploy → loom.ibm.io
make loft-dry   # dry-run (no upload)
make check-worker   # tsc -p workers/tsconfig.json
```

`wrangler.jsonc` binds production vs preview KV (`id` / `preview_id`). Preview must not write production story IDs or secrets — see WORKER_ENVIRONMENTS. Local full-stack: `npm run build` then `wrangler dev` (static `serve out` alone has no `/api/*`).

MCP / ChatGPT plugin is a **separate** Worker under `mcp/` (`make loft-mcp`).
