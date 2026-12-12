# Playwright e2e

Browser journeys against the static export preview (`npm run preview`). Specs live in this folder; configs are at the repo root.

## Prerequisites

```bash
npx playwright install chromium webkit   # CI also needs --with-deps webkit
npm run build                            # preview serves out/
```

Set `LOOM_E2E=1` so configs start the preview webServer (default `http://127.0.0.1:3000`). Override with `LOOM_E2E_BASE_URL` if needed.

## Configs

| File | Projects | Specs | Notes |
|------|----------|-------|-------|
| `playwright.config.ts` | `iphone` (iPhone 14) | all of `e2e/` | Default CI path; workers=1 |
| `playwright.mobile.config.ts` | Pixel 7 Chromium + iPhone 14 WebKit | `mobile-refinement`, `chart-quality` | Emulated viewports only — not physical devices |
| `playwright.gpu.config.ts` | Chromium via `channel: "chrome"`, headed | `webgpu-hardware`, `three-d`, `chart-analysis` | Needs real GPU; `LOOM_GPU_HARDWARE=1` |

## npm scripts

```bash
npm run test:e2e       # LOOM_E2E=1 playwright test  (default config)
npm run test:mobile    # -c playwright.mobile.config.ts
npm run test:gpu:app   # -c playwright.gpu.config.ts + LOOM_GPU_HARDWARE=1
```

`npm run test:gpu` is unrelated: it runs `scripts/verify-webgpu.mjs`, not these specs.

## Makefile / CI

Local `make check` / `make ci` do **not** run Playwright. The GitHub `e2e` job builds, then `LOOM_E2E=1 npm run test:e2e`, and uploads `playwright-report/`.

## Specs (quick map)

- `phone-share.spec.ts`, `typography.spec.ts` — default phone journeys
- `chart-quality.spec.ts` — editor / viewport quality (also mobile config)
- `mobile-refinement.spec.ts` — analysis refinement on mobile projects
- `chart-analysis.spec.ts`, `three-d.spec.ts` — analysis / 3D (also GPU config)
- `webgpu-hardware.spec.ts` — real WebGPU pixels; skipped without `LOOM_GPU_HARDWARE`
