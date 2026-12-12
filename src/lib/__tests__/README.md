# Vitest layout

Pure TypeScript / Worker / MCP unit tests live here (`*.test.ts`). React and browser-storage tests use sibling `src/components/__tests__/` and `*.dom.test.ts` files.

## Configs

| File | Role |
|------|------|
| `vitest.config.ts` | Default **Node** project. Includes `src/**/*.test.ts`, `mcp/src/**/*.test.ts`, `workers/**/*.test.ts`. Excludes `*.dom.test.ts`. Coverage thresholds for `src/lib` + `workers`. |
| `vitest.dom.config.ts` | **jsdom** project. Includes `src/**/*.test.tsx` and `src/**/*.dom.test.ts`. Setup: `setupDom.ts`, `setupDomIdb.ts`. |
| `vitest.probe.config.ts` | Live network probes (`workers/probes/**/*.probe.ts`). Not part of `npm test`; nightly via `npm run probe:feeds`. |

## How to run

- `make test` — `npm run test:run` (Node suite + DOM suite) then `cargo test --lib`
- `npm run test:run` — both Vitest projects (DOM with `--passWithNoTests`)
- `npm run test:node` / `test:dom` — one project only
- `npm run test:coverage` — Node suite with V8 thresholds
- `npm run probe:feeds` — probe config only (CI feed-health)

Prefer colocating pure logic tests under `src/lib/__tests__/`; keep DOM harness files named `*.dom.test.ts` so they stay out of the Node project.
