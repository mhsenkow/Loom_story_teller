# Docker (static web UI)

Run Loom’s Next.js static export in a container — no Tauri shell, no DuckDB.

## Quick start

```bash
make shuttle
```

Opens the UI at [http://localhost:3000](http://localhost:3000) (`docker compose up --build`).

| Target | What it does |
|--------|----------------|
| `make shuttle` | Build and run (foreground) |
| `make shuttle-build` | Build image only |
| `make shuttle-down` | Stop containers |
| `make shuttle-shell` | Shell into `loom-web` |

## What this is / isn’t

- **Is:** production-style static files from `out/`, served with `serve` on port 3000.
- **Isn’t:** the Cloudflare Worker. `/api/*` (catalog, CSV proxy, live sources, published stories, feedback) needs `wrangler dev` or the deployed Worker (`loom.ibm.io`). See README “Web UI without API”.

Compose service name: `loom-web`. Files: `Dockerfile`, `docker-compose.yml`.
