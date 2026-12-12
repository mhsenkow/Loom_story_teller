# Next steps (current pointer)

**Start here.** This file is the active shortlist after the 2026-10-12 backlog close (699/700 Done-when met) and the 2026-12-12 systemic Triple Pass. Update it as items land; keep Pass IV ticks in [PASS_IV.md](PASS_IV.md).

**Living planning docs:** [NEXT_STEPS.md](NEXT_STEPS.md) (this file — current pointer) · [PASS_IV.md](PASS_IV.md) (Pass IV checklist + stretch) · [PARSER_COVERAGE_INVENTORY.md](PARSER_COVERAGE_INVENTORY.md) (parser / fixture map)

**Shipped in this wave (log):** security hardening (share opt-in, Worker story isolation, fetch-csv/SSRF, SQL policy, path gates, MCP XSS); web ingest race/tombstones + workspace backup; store/Sidebar/DetailPanel splits; canvasCharts extraction; Vitest 3 + CI/PWA/iOS shell docs; portable SpecParity + upstream/offline/dependency audits; **LOOM-141** thin `ChartView.tsx` (12 lines) + `src/components/chartView/*` — paint, export, shortcuts, stage/GPU/scatter hooks, `extractScatterData`, `useCanvas2DInteractions`, `useAxesOverlay`, `ChartStage`, cube/swap/render-opt hooks. **`useChartViewCore.tsx` under 1.2k lines** (~1,067; was ~2,942). Removed stale `.ChartView.source.tsx`. **Architecture Wave B is closed** (ChartPanel split, chartView hooks, MCP `mcpEntry`, ESLint 0). **Pass IV systemic batches IV-1…IV-6 are closed** (2026-12-12). Remaining product ticks are Pass IV stretch / deferred only — track and check boxes in [PASS_IV.md](PASS_IV.md); summarize landings here.

## Must-do for code health

0. **Live crash (fixed 2026-10-12)** — `useVisualViewport` returned a new object every `getSnapshot` → React #185 via always-mounted `Dialog`; store `readInitialShellDrawers()` mismatched SSR → #418. CSP Report-Only removed from `<meta>` (invalid) and kept on `_headers` with Cloudflare Insights hosts. SW caches are now build-id scoped so a bad shell cannot stick across deploys (hard-reload / “Reload Loom” if an old tab still shows the crash).

1. **ESLint warning budget** — **Done (triple pass):** `--max-warnings=0`. Keep at zero; do not raise the ceiling. New modules must add zero warnings.

2. **CI on clean tree**  
   Run `make ci` from a clean checkout before the next tag (LOOM-089). Confirm no reliance on untracked local-only assets. Playwright e2e stays **GitHub CI only** (`LOOM_E2E=1`); local `make ci` does not run Playwright by design.

## Product / platform follow-ups

4. **iOS App Store** — Keep TestFlight / Archive on the Capacitor shell path (`docs/MOBILE_ACCEPTANCE.md`); do not commit `.mobileprovision` or `.ipa`.
5. **MCP Worker** — **Done (triple pass):** MCP imports `src/lib/recs/mcpEntry` (Worker-safe; no Discover/`store`). `make check-mcp` / `make loft-mcp` typecheck clean with DOM lib omitted from MCP `tsconfig` (stubs in `mcp/src/loom-dom-names.d.ts`).
6. **Desktop Tauri release** — Tag workflow now mirrors PR gates (lint, MCP check, clippy, bundle-budget) before `tauri-action`.

## Remaining from Pass IV (stretch / deferred)

Systemic Pass IV is closed. Open items stay in [PASS_IV.md](PASS_IV.md) Status — do not re-open IV-1…IV-6 batches:

- **#3** NWS polygon centroids (schema bump)
- **Stretch 61–65, 67–70** (entity ChartStage hover, EONET trail recipe, NWS severity fallback, WebGPU export honesty, Collections US-states Discover hook, VoteControl a11y DOM test, ShareSheet SpecParity string constant, Digest resting helper parity, MCP stand-in demo seed)

Parser / golden-fixture map (including FEMA subrequest note from IV-4 #34): [PARSER_COVERAGE_INVENTORY.md](PARSER_COVERAGE_INVENTORY.md).

## Honest deferrals (from backlog notes)

Items marked **Deferred** in `docs/LOOM_700_IMPROVEMENTS_2026-10-12.md` stay deferred until platform capability exists (e.g. full DuckDB on iOS). Do not re-check them without Done-when evidence.

## Quick verify after next landing

```bash
make check          # tsc + lint + worker + cargo + Vitest (+ coverage thresholds)
make ci             # full local gate incl. MCP + build + budget
make loft           # web → https://loom.ibm.io/
# optional: make loft-mcp
```
