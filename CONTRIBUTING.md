# Contributing to Loom

Practical guide for humans working in this repo. For agent-oriented maps, see [AGENTS.md](AGENTS.md). Architecture depth lives in [DOCS.md](DOCS.md). Product overview and full command tables: [README.md](README.md).

## Prerequisites

From the README Quick start:

- **macOS 14+** (Sonoma); Apple Silicon recommended
- **Rust** 1.75+ (`rustup`)
- **Node.js** 24.x (e.g. `nvm`)
- **Tauri CLI**: `cargo install tauri-cli`
- **Docker** optional (containerized web UI)

First-time setup:

```bash
make setup    # npm + cargo deps
make spool    # sample CSV/Parquet in .loom-data
make spin     # Tauri + Next.js (+ Ollama if available)
```

Then **Choose folder** → `.loom-data` (or any CSV/Parquet folder) → open a file → **Chart**.

Run `make` / `make help` for every weaving-metaphor target.

## Day-to-day commands

| Command | Use when |
|--------|----------|
| `make spin` | Full desktop dev (Tauri + Next hot reload) |
| `make thread` | Frontend-only (no Rust) — UI / web-parity work |
| `make check` | Local gate: TypeScript, Worker, Rust, Vitest (+ coverage) |
| `make test` | Unit tests (Vitest + Rust lib tests) |
| `make ci` | Full PR gate (mirrors GitHub CI: preflight, tsc, Worker, MCP, tests, build, cargo) |

Also useful: `make warp` (Rust type-check), `make fmt` (Prettier + rustfmt), `make spool` / `make spool-small` for sample data.

Before release tags, prefer `make ci` on a clean tree (`git clone` + `npm ci`) — no reliance on untracked local files.

## Architecture pointers

Read in this order when changing behavior:

1. **[DOCS.md](DOCS.md)** — data flow, Zustand slices, chart pipeline, add-IPC recipe
2. **[AGENTS.md](AGENTS.md)** — conventions, directory map, feature checklist
3. **`src/lib/tauri.ts`** — sole typed IPC bridge; UI must not call `invoke()` directly
4. **`src/lib/store.ts`** — Zustand is the only shared client state
5. **`src-tauri/src/lib.rs`** — command registration and managed Rust state

Conventions that matter for most PRs:

- **IPC:** Rust `#[tauri::command]` → register in `lib.rs` → wrapper in `tauri.ts`
- **State:** extend `store.ts`; do not add a parallel global store
- **Charts:** Vega-Lite specs are portable; WebGPU is for eligible high-density scatter only
- **Theming:** CSS variables / tokens in `src/styles/globals.css` — avoid hard-coded hex
- **Static export:** no runtime Next.js API routes (`output: "export"`)

## Pull requests

Before opening or updating a PR:

1. Run **`make check`** locally. Use **`make ci`** when touching Workers, MCP, build, or release paths.
2. Name the user-visible outcome and which runtime(s) change (desktop / web / iOS / Worker).
3. If behavior is user-visible: update **[README.md](README.md)** when needed, and add a user-facing note to the top release in **`src/lib/changelog.ts`**.
4. Internal design changes → update **[DOCS.md](DOCS.md)**. Platform limits → [docs/CAPABILITY_MATRIX.md](docs/CAPABILITY_MATRIX.md).
5. Pure logic → focused Vitest under `src/lib/__tests__`. Worker/MCP TypeScript: `make check-worker` / `make check-mcp` as appropriate.

Feature wiring checklist (data → IPC → store → UI → docs) is in [AGENTS.md](AGENTS.md).

## Platform notes

| Runtime | Data path | Notes |
|---------|-----------|--------|
| **Desktop (Tauri)** | DuckDB in-process | Folder scan, SQL, native dialogs; use `isDesktop()` for DuckDB IPC only |
| **Browser / web** | Uploads, IndexedDB, in-memory buffers, Cloudflare Worker | No DuckDB; live feeds via `/api/source/*`; size-capped CSV |
| **iOS (Tauri shell)** | Web-parity | `mobile.rs` has no DuckDB; same frontend web path. See [docs/MOBILE_IOS.md](docs/MOBILE_IOS.md) |
| **Android (Capacitor)** | Web-parity | No DuckDB. Dev: `make phone`. See [docs/MOBILE_ANDROID.md](docs/MOBILE_ANDROID.md) |

Published stories and catalog CSV proxy go through the Worker — treat as a public boundary (CSP, origin checks, data opt-in).

## Naming

- React: `PascalCase.tsx` in `src/components/`
- Lib modules: `camelCase.ts` in `src/lib/`
- Rust: `snake_case` files and functions
