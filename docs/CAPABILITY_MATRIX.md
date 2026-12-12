# Platform capability matrix (LOOM-616)

**Last verified:** 2026-12-12 — claims checked against [README.md](../README.md), [AGENTS.md](../AGENTS.md), [DOCS.md](../DOCS.md), [MOBILE_IOS.md](./MOBILE_IOS.md), [MOBILE_ANDROID.md](./MOBILE_ANDROID.md), [MONITORING.md](./MONITORING.md), and the current `isDesktop()` / web-ingest / Worker paths. Physical iOS / Android / Safari GPU and StatusBar journeys remain checklist items in [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md) (Pass III 2026-12-11); rows below mark those as **verify** rather than certified.

Cells use short status words. Longer caveats sit under each table.

---

## Platform roles

| Runtime | Shell | Data plane |
|---------|-------|------------|
| **macOS Tauri** | Desktop app | **DuckDB** in-process: folder scan, SQL, stream/source tables (`isDesktop()`) |
| **iOS Tauri** | App Store / TestFlight (`make tablet`) | **Web-parity** — `mobile.rs`, no DuckDB; uploads + Worker APIs |
| **Android Capacitor** | Play Store (`make phone`) | **Web-parity** — same static export; no DuckDB |
| **Browser (Chromium)** | loom.ibm.io / local static | **Web-parity** — IndexedDB uploads, Worker feeds, in-memory buffers |
| **Browser (Safari)** | Same static UI | **Web-parity** — same code path; API support varies (FS Access, WebGPU, Push) |

Experimental Capacitor iOS (`ios/`) is not the App Store owner — see [MOBILE_IOS.md](./MOBILE_IOS.md). Do not treat it as a separate release column here.

---

## Data, SQL, and imports

| Capability | macOS Tauri | iOS Tauri | Android Capacitor | Chromium | Safari |
|------------|-------------|-----------|-------------------|----------|--------|
| DuckDB / folder SQL | **Yes** — CSV built-in; no unsigned extension autoinstall | **No** — web-parity | **No** — web-parity | **No** — Query uses mock / desktop-only SQL message | **No** — same as Chromium |
| Free-form Query SQL | DuckDB over mounted files + live tables | Not available (web path) | Not available | Not available | Not available |
| Dive (filter / group) | Yes — up to ~30k DuckDB sample | Yes — web buffers / upload samples | Yes — same | Yes — same | Yes — same |
| Own-data import | Folder mount via native dialog; **CSV** queryable. Parquet / JSON / XLSX appear in scan but need signed helpers (Gatekeeper) | Picker: CSV, TSV, JSON, NDJSON/JSONL, Parquet, XLSX (size-capped) | Same as iOS | Same as iOS | Same as iOS |
| Linked folder | Native folder mount (not FS Access) | **Limited** — file picker; full directory handle **verify** | **Limited** — picker / SAF; **verify** on device | **Yes** — `showDirectoryPicker` (Chrome / Edge) | **Partial** — Safari 17.4+; **verify** |
| IndexedDB upload cache | Not primary own-data store (DuckDB folders). Discover / other IDB caches may still run — **verify** scope | **Yes** — soft 24-entry LRU + memory-budget eviction; bookmarks & recipe inputs protected | Same as iOS | Same as iOS | Same; private mode may block |
| Data library / bookmarks | Yes — local metadata | Yes | Yes | Yes | Yes |
| Two-source lookup | Bounded TS join over inspected rows | Same over web buffers / uploads | Same | Same | Same |
| Combination refresh | Rebuild on open; no continuous refresh / no SQL engine | Same | Same | Same | Same |

**Notes**

- Gate: UI uses `isDesktop()` only for DuckDB IPC; `isTauri()` covers macOS **and** iOS shells. Android Capacitor is not Tauri.
- Web ingest registry: `src/lib/webFormats.ts` / `webIngest.ts`. Caps and truncation differ from desktop DuckDB full-file reads.
- Desktop DuckDB: `SET autoinstall_known_extensions = false` (and related) — never network-install unsigned helpers.

---

## Live feeds and monitoring

| Capability | macOS Tauri | iOS Tauri | Android Capacitor | Chromium | Safari |
|------------|-------------|-----------|-------------------|----------|--------|
| Poll feeds (64 kinds) | Rust poll → DuckDB tables; **bluesky / bgp / pokemon / met** (and some others) via Worker | Worker `/api/source/<kind>` → in-memory buffer | Worker → buffer | Worker → buffer | Worker → buffer |
| Wikipedia SSE | Rust → DuckDB `wiki_stream` | EventSource / web path → buffer | Same as iOS | Same as iOS | Same as iOS |
| Monitors (in-app schedule) | Yes while app open | Yes while app open | Yes while app open | Yes; hidden tabs throttle timers | Same |
| Monitor notifications | Tauri notification plugin | Tauri notification plugin | Web Notifications (when allowed) | Web Notifications | Web Notifications (16.4+; Home Screen app on iOS Safari) |
| Always-on monitors | Worker cron → ntfy / Slack / Discord / webhook | Same delivery channels | Same | Same **+ Web Push** when VAPID configured | Same **+ Web Push** (16.4+, Home Screen; **verify** keys / permission) |
| Community votes + comments | Worker `/api/social/*` (SocialHub DO) | Same | Same | Same | Same — public live-feed charts; device token in localStorage; no account |
| Monitor moments (share / NeoSpace) | Share link + image; NeoSpace handoff from web UI | Same web share path | Same | Yes | Yes |

**Notes**

- Feed count and schemas: `src/lib/sourceRegistry.ts` (64). Health / resting feeds: Worker `/api/health` + `sourceHealth.ts`.
- Always-on evaluation is always the Worker cron (`workers/monitorCron.ts`, ~5 min). Web Push is an extra **browser** channel (`workers/webPush.ts`), not a substitute for ntfy/webhook on native shells.

---

## Charts, GPU, and sharing

| Capability | macOS Tauri | iOS Tauri | Android Capacitor | Chromium | Safari |
|------------|-------------|-----------|-------------------|----------|--------|
| Vega-Lite | Spec brain + SVG export | Same | Same | Same | Same |
| On-screen charts | Canvas 2D + gated WebGPU | Same rules | Canvas 2D (+ WebGPU if WebView allows) | Same | Same |
| WebGPU scatter | When eligibility rules pass; shapes / emoji / overlays → Canvas | Same rules; device GPU **verify** | Same; GPU rare in WebView — **verify** | Same | Same; GPU often unavailable — **verify** |
| Public story link | Optional data upload via Worker | Same | Same | Same | Same |
| Share sheet / export PNG | Native + web fallbacks | Web Share / iOS share sheet | Web Share / download | Download / Web Share | Web Share when available |

**Notes**

- WebGPU eligibility: high-density **scatter** only when mark/overlay rules in `chartView/` allow (see README WebGPU section). The **data cube** may use WebGPU when available; Canvas fallback for exports/thumbnails.
- Headed Mac Chrome GPU checks (`npm run test:gpu`) do **not** certify physical iOS/Android adapters.

---

## Typography and detection

**Bundled typography:** All platforms ship the same 16 named fonts. Native builds include every font asset; browsers load faces from Loom as needed and cache used files for offline revisits. PNG captures retain rendered lettering. SVG carries `font-family` references and needs those fonts in the external viewer.

**Feature detection:** UI uses `isDesktop()`, `isTauri()`, `navigator.maxTouchPoints`, and checks in `webFolderPick.ts` before showing unsupported controls.

**Fallback copy:** When a capability is missing, Sidebar and Query show the messages documented in [DOCS.md](../DOCS.md) (browser ingestion / desktop-only SQL).

**Browserslist:** Derived from this matrix after `npm run build`; do not claim support for APIs not listed here.

---

## Chart analysis (shared TypeScript)

**Recorded 2026-11-16:** Source-measure anomaly evidence and ordered-source forecast previews apply across chart kinds. Native mark outlines cover bar, line, area, scatter, bubble, scatter3d, firefly, and dataCube. Other kinds report source-row / frequency evidence (not derived-bin, graph-topology, or geographic anomalies). Highlighted accelerated charts use Canvas fallback; PNG retains outlines. Analysis settings and preview tables are **not** in saved views, published links, or SVG.

**Validation:** Chrome on macOS. No new physical iOS / Android / Safari validation claimed — **verify** on device before release notes that assert those platforms.

---

## Mobile layout (emulation vs device)

**Recorded 2026-11-16:** Phone/tablet layouts and touch controls were exercised in Chromium and WebKit viewport emulation on macOS (landscape, nested explanations, reduced motion, simulated keyboard occlusion). Illustrations are inline SVG using theme tokens (no external assets).

**Physical devices:** StatusBar / safe-area / Discover timing and share-export Photos prompts are tracked in [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md) — re-validate after shell chrome or share-export changes. Emulation ≠ device sign-off.
