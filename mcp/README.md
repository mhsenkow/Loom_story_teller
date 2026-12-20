# Loom MCP / ChatGPT plugin Worker

Remote MCP for [loom.ibm.io](https://loom.ibm.io/) — chart profiling and recommendations for ChatGPT, Claude, and Cursor. Same Worker-safe recommendation brain as the app (`src/lib/recs/mcpEntry`), not the catalog UI Worker.

**Entry point (connect here):**

```
https://mcp.loom.ibm.io/mcp
```

(Legacy alias: `https://loom-mcp.mhsenkow.workers.dev/mcp`.) Rate limited at the edge via Cloudflare `MCP_RATE_LIMITER` binding (60 req / min / IP).

ChatGPT Developer Mode, Claude connectors, and Cursor `mcp-remote` all use that `/mcp` URL. Directory listing copy and domain verification: [SUBMISSION.md](./SUBMISSION.md).

## Layout

| Path | Role |
|------|------|
| `src/index.ts` | Worker fetch router + MCP tool registration |
| `src/tools.ts` / `src/profile.ts` | Tool handlers + CSV/JSON profiling + compact SVG previews |
| `src/feeds.ts` | 64 live feeds (`list_live_feeds`, `query_live_feed`), catalog search & signal discovery |
| `src/widget.html` | ChatGPT Apps SDK chart widget |
| `src/demo.html`, `src/demo-chat.html` | Public demos (`/demo`, `/demo/chat`) |
| `src/privacy.html`, `src/terms.html` | `/privacy`, `/terms` for submission |
| `wrangler.jsonc` | Cloudflare Worker `loom-mcp` |
| `package.json` | `dev` / `deploy` / `check` scripts |

Shared chart logic: [`../src/lib/recs/mcpEntry.ts`](../src/lib/recs/mcpEntry.ts) (do **not** import the app `recommendations` barrel — it pulls Discover/store).

## Tools

| Tool | Description |
|------|-------------|
| `profile_data` | Infer columns / types from CSV or JSON |
| `recommend_charts` | Ranked chart ideas with field encodings (+ ChatGPT widget) |
| `list_chart_kinds` | Which Loom chart kinds this schema can support |
| `build_chart` | One Vega-Lite chart + standalone SVG preview + stateful `#chart=` deep link |
| `list_live_feeds` | Browse Loom's 64 live and polled open-data feeds (with semantic search) |
| `query_live_feed` | Fetch, filter, sort, and deep-link any live feed (`loom://feeds/{kind}` resource) |
| `search_open_data` | Search curated open-data packs and live feeds |
| `whats_interesting` | Surface top signal-scored findings from healthy live feeds |
| `open_loom` | Stateful deep link (`#chart=...` or `?source=...`) to the full Loom app |

CSV/JSON is processed in memory for the request only (capped ~500 rows / 400 KB) — nothing is stored.

## Develop

From repo root:

```bash
make thread-mcp      # wrangler dev → http://127.0.0.1:8787/mcp
```

Or:

```bash
cd mcp
npm install
npm run dev          # http://127.0.0.1:8787/mcp
```

Typecheck: `make check-mcp` (or `cd mcp && npm run check`). Included in `make ci`.

## Deploy

```bash
make loft-mcp        # check-mcp → cd mcp && npm install && npm run deploy
```

Or:

```bash
cd mcp
npm run deploy       # → loom-mcp.mhsenkow.workers.dev
```

Workers config is `mcp/wrangler.jsonc` only. Do not deploy this package with the web UI `make loft` / root `wrangler.jsonc`.

## Verify

```bash
curl -sS https://loom-mcp.mhsenkow.workers.dev/

curl -sS -X POST https://loom-mcp.mhsenkow.workers.dev/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"recommend_charts","arguments":{"csv":"x,y,cat\n1,2,a\n3,4,b\n5,1,a","limit":4}}}'
```

Local demos after `make thread-mcp`: `/demo`, `/demo/chat`, `/preview`, `/privacy`, `/terms`.

## ChatGPT (Developer Mode)

1. Enable **Developer Mode** in ChatGPT settings.
2. Add MCP server: `https://loom-mcp.mhsenkow.workers.dev/mcp`
3. Prompt: *“Recommend charts for this CSV: …”*
4. Expect `recommend_charts` + suggestion widget.

**Directory / plugin submission:** [SUBMISSION.md](./SUBMISSION.md).

## Cursor / Claude Desktop

```json
{
  "mcpServers": {
    "loom": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://loom-mcp.mhsenkow.workers.dev/mcp"]
    }
  }
}
```
