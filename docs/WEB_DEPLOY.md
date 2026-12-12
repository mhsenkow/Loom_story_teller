# Web deploy (Cloudflare)

How Loom’s static web UI reaches production (`loom.ibm.io`).

## `make loft`

From the repo root:

```bash
make loft       # check-ts + check-worker + test, then npm run deploy
make loft-dry   # dry-run (build + package, no upload)
```

`loft` gates on TypeScript, Worker typecheck, and Vitest, then runs `npm run deploy` (Next production build → Wrangler upload). Production host: `https://loom.ibm.io` (also `*.workers.dev`).

MCP / ChatGPT plugin is a **separate** Worker: `make loft-mcp` (see `mcp/`).

## `wrangler.jsonc`

Root [`wrangler.jsonc`](../wrangler.jsonc) configures the catalog Worker:

| Setting | Role |
|---------|------|
| `main` | `workers/catalog-proxy.ts` — `/api/*`, stories, feeds, monitors |
| `assets.directory` | `./out` — static Next export, bound as `ASSETS` |
| `assets.run_worker_first` | Worker handles `/api/*`, `/s/*`, `/p/*`, … before SPA fallback |
| `kv_namespaces` | Story KV (`id` / `preview_id`) |
| `routes` | Custom domain `loom.ibm.io` |

Local full stack: `npm run build` then `wrangler dev`. Serving `out/` alone has no `/api/*`.

## Static export (no Next API routes)

[`next.config.mjs`](../next.config.mjs) sets `output: "export"`. The frontend is a static site in `out/` — **no runtime Next.js API routes**. Browser APIs live on the Worker (`/api/source/*`, `/api/fetch-csv`, publish, health). Do not add `src/app/api/` handlers expecting a Next server.

## Related

- [WORKER_ENVIRONMENTS.md](./WORKER_ENVIRONMENTS.md) — production vs preview KV / secrets
- [DEPLOYMENT_GATES.md](./DEPLOYMENT_GATES.md) — checks before promote
- [workers/README.md](../workers/README.md) — Worker surfaces
