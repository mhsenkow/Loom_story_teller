# Loom Tauri backend (`src-tauri`)

Rust shell for Loom. Desktop builds own DuckDB and live/poll data; mobile is a thin web-parity shell. Product map and IPC conventions: [AGENTS.md](../AGENTS.md). Deep dive: [DOCS.md](../DOCS.md).

## Desktop vs mobile

| Target | Entry | Data |
|--------|--------|------|
| **Desktop** (`#[cfg(not(mobile))]`) | `lib.rs` → DuckDB + full command set | Folder scan, SQL, Wikipedia SSE, polled sources |
| **iOS / Android** (`#[cfg(mobile)]`) | `lib.rs` → `mobile.rs` only | No DuckDB; UI uses web ingest / Worker feeds |

Frontend must use `isDesktop()` before DuckDB IPC. Typed wrappers live in `src/lib/tauri.ts` (components never call `invoke` directly).

## Module map (`src/`)

| Module | Role |
|--------|------|
| `main.rs` | Binary entry → `loom_lib::run()` |
| `lib.rs` | App builder, plugins, managed state; registers handlers; picks desktop vs `mobile` |
| `commands.rs` | `#[tauri::command]` IPC surface (files, query, stream/source control, dialogs) |
| `db.rs` | In-process DuckDB (`LoomDb`): scan, schema, analytic SQL |
| `stream.rs` | Wikimedia SSE → DuckDB table `wiki_stream` |
| `sources.rs` | Poll feeds into DuckDB (mirrors `src/lib/sourceRegistry.ts`) |
| `mobile.rs` | Mobile entry + safe `open_external_url`; no DuckDB / stream / sources |

Supporting desktop-only helpers (also `not(mobile)`): `query_engine.rs`, `sql_policy.rs`, `path_gate.rs`, `http_client.rs`, plus `sources_extra.rs` / tests next to sources.

## Adding an IPC command

1. Implement `#[tauri::command]` in `commands.rs` (or related module).
2. Register in `lib.rs` `generate_handler!`.
3. Add a typed wrapper in `src/lib/tauri.ts`.

See the “Adding a feature” checklist in [AGENTS.md](../AGENTS.md).
