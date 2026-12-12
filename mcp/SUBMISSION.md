# ChatGPT plugin submission — Loom

Checklist for listing Loom in the [OpenAI plugin directory](https://developers.openai.com/apps-sdk/deploy/submission). The live MCP Worker lives in this `mcp/` package; deploy it before connecting the portal.

**MCP server URL (entry point):**

```
https://loom-mcp.mhsenkow.workers.dev/mcp
```

Auth: none (`extensions["com.openai"].auth.type` → `"none"`). No OAuth unless review requires it.

## Deploy the Worker first

```bash
# from repo root
make loft-mcp
```

Or:

```bash
cd mcp
npm install
npm run deploy
```

Confirm `GET /` lists tools and `POST /mcp` answers `tools/call`. See [README.md](./README.md).

## URLs (portal + ZIP metadata)

These routes are served by `mcp/src/index.ts` (HTML under `mcp/src/*.html`):

| Field | URL |
|-------|-----|
| Website | `https://loom.ibm.io/` |
| Support | `https://loom.ibm.io/` |
| Privacy policy | `https://loom-mcp.mhsenkow.workers.dev/privacy` |
| Terms | `https://loom-mcp.mhsenkow.workers.dev/terms` |
| Demo (chat widget) | `https://loom-mcp.mhsenkow.workers.dev/demo/chat` |
| Demo (raw MCP API) | `https://loom-mcp.mhsenkow.workers.dev/demo` |
| MCP | `https://loom-mcp.mhsenkow.workers.dev/mcp` |

## Domain verification

Portal challenge must be plain text at:

```
https://loom-mcp.mhsenkow.workers.dev/.well-known/openai-apps-challenge
```

Wire the token into this Worker, then redeploy:

```bash
cd mcp
npx wrangler secret put OPENAI_APPS_CHALLENGE
npm run deploy
# or from repo root: make loft-mcp
```

`OPENAI_APPS_CHALLENGE` is read in `src/index.ts`. Without the secret, that path returns `503`.

## Portal steps (current)

1. Build / upload the plugin **ZIP** in the [Plugins submission portal](https://developers.openai.com/apps-sdk/deploy/submission) (metadata + remote MCP URL; this repo does not ship a ready-made ZIP).
2. Under **MCPs**, connect `https://loom-mcp.mhsenkow.workers.dev/mcp`, complete domain verification, set auth to **none**, wait for the tool scan.
3. Confirm discovered tools: `profile_data`, `recommend_charts`, `list_chart_kinds`, `build_chart`, `open_loom`.
4. Fill review materials (positive/negative cases, walkthrough video) and submit the draft.

After publication, Worker tool changes are picked up by OpenAI’s MCP scans (`make loft-mcp` then **Rescan** in the portal). Metadata/skills changes still need a new ZIP.

## Listing copy

### Name

```
Loom
```

Alternative: `Loom Storyteller`

### Short description (≈80 chars)

```
Turn CSV into chart stories — recommendations + Vega-Lite specs. Data is not stored.
```

### Long description

```
Loom suggests how to visualize a table: scatter, bar, line, pie, heatmap, and more — using the same recommendation engine as loom.ibm.io.

• Paste CSV or JSON and get ranked chart ideas with Vega-Lite specs
• See which chart types your columns can support
• Build a specific chart from kind + field encodings
• Open the full Loom app for local DuckDB / WebGPU storytelling

Samples are processed in memory and discarded. For private multi-million-row work, use the desktop or web app where data stays on your device.
```

### Tags

- data visualization
- charts
- vega-lite
- analytics
- csv
- storytelling

## Privacy blurb

```
The MCP server receives CSV/JSON or column schemas only when a user (or the model) calls a Loom tool. Payloads are profiled in memory and discarded after the response. No accounts, no persistent storage of table contents. The full Loom app keeps data local (desktop DuckDB / browser session).
```

## Pre-submission test

1. ChatGPT Developer Mode → connect `https://loom-mcp.mhsenkow.workers.dev/mcp`
2. *“Recommend charts for: category,value\\nA,10\\nB,20\\nA,15”* → bar/pie-style suggestions via `recommend_charts`
3. Widget lists top ideas
4. *“Open Loom”* → `open_loom` returns a loom.ibm.io link
5. Optional: open `/demo/chat` and `/demo` on the Worker host to smoke-test without ChatGPT
