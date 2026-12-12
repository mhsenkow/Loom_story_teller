# `scripts/`

Maintenance and release helpers for Loom. Prefer **Makefile** targets (`make` / `make help`) when an entrypoint exists; use these files directly only for one-offs or when no Make alias wraps them.

Related: root `package.json` scripts often mirror the same commands (e.g. `npm run spool`, `npm run preflight`).

## Preferred entrypoints (Makefile)

| Make target | Invokes |
|-------------|---------|
| `make spool` / `spool-small` / `spool-mega` | `generate_data.py` |
| `make preflight` | `preflight-runtimes.sh` |
| `make check` / `make ci` | include `preflight-runtimes.sh`, `bundle-budget.mjs`, iOS checks |
| `make bundle-budget` | `bundle-budget.mjs` |
| `make phone` / `phone-weave` / `phone-sync` | `android-play-aab.sh` |
| `make tablet-weave` / `tablet-xcode` | Tauri iOS build / Xcode (see also `ios-submit.sh`) |
| `make ios-release-preflight` | `ios-release-preflight.sh` |
| `make weave-mas` | `mas-build.sh` |

Run `make` for the full command list.

## Catalog (23)

### Sample data & build

| Script | Purpose |
|--------|---------|
| `generate_data.py` | Generate synthetic CSV/Parquet datasets into `.loom-data/` (`--size small` / default / `mega`). |
| `write-build-id.mjs` | After `next build`, write `out/build-id.txt` and stamp `BUILD_ID` into `out/sw.js`. |
| `bundle-budget.mjs` | Measure first-load JS size from the static export (`out/index.html` / Next manifests). |
| `preflight-runtimes.sh` | Fail fast if Node/npm/Rust versions drift from CI (`.nvmrc`). |

### Discover / codegen / docs housekeeping

| Script | Purpose |
|--------|---------|
| `discover-audit.mjs` | Write `discover-audit.json` (registry funnel scaffold; `LOOM_DISCOVER_AUDIT_LIVE=1` probes Worker sources). |
| `extract-discover-hooks.mjs` | One-off: split `discoverHookFor` if-chain into `discoverHooks.ts` (LOOM-184). |
| `generate-analysis-source.mjs` | Emit inspectable forecast/anomaly source strings into `timeSeriesAnalysisSource.ts`. |
| `generate-vapid.mjs` | Generate VAPID keys for web push and print `wrangler secret put` commands (nothing written to disk). |
| `mark-loom-completions.mjs` | Mark selected LOOM checklist items completed in `docs/LOOM_700_IMPROVEMENTS_*.md`. |
| `loom-batch-mark.mjs` | Batch-mark many LOOM checklist items completed/blocked in that same improvements doc. |

### Store media & icons

| Script | Purpose |
|--------|---------|
| `prepare-app-icons.mjs` | Build Any / Dark / Tinted App Icon variants from `brand/loom-icon-1024.png`. |
| `capture-ios-store-screenshots.mjs` | Capture iPhone/iPad App Store screenshots at real mobile viewports (Playwright). |
| `build-app-previews.mjs` | Encode App Store preview videos (H.264 + AAC) from screenshot sequences. |
| `upload-store-media.mjs` | Upload iOS/Mac screenshots and preview videos to App Store Connect. |
| `draft-macos-asc.mjs` | Draft Mac App Store Connect listing (localization, review notes, screenshot set). |

### Desktop / mobile release

| Script | Purpose |
|--------|---------|
| `mas-build.sh` | Build and sign a Mac App Store `.pkg` (sandbox + user-selected folders). |
| `android-play-aab.sh` | Build Play Store AAB (`sync` / default build / `open` Android Studio). |
| `ios-submit.sh` | iOS App Store / TestFlight helper (`build` / `open` / `upload`). |
| `ios-version-check.sh` | Preflight bundle id + marketing version alignment across configs. |
| `ios-cli-check.sh` | Validate npm/Makefile → Tauri iOS CLI forwarding. |
| `ios-release-preflight.sh` | Mobile RC provenance + signing preflight (runs version + CLI checks). |

### WebGPU

| Script | Purpose |
|--------|---------|
| `verify-webgpu.mjs` | Opt-in headed Chrome hardware audit of WebGPU renderers (`npm run test:gpu`). |
| `fixtures/webgpuHardware.ts` | Browser fixture bundled by `verify-webgpu.mjs` (real-device Canvas readback checks). |
