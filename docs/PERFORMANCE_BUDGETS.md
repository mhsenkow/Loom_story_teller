# Performance budgets (LOOM-698)

**Proposed targets** — measure with `npm run build` transfer sizes, Vitest perf helpers, and manual Lighthouse on `out/` plus a local Worker. Not current production SLAs.

## Journey budgets

| Journey step | Target (desktop) | Target (phone) | Owner module |
|--------------|------------------|----------------|--------------|
| Cold load (static `/`) | First Load JS ≤ 600 kB (**CI-gated**, Next report + `bundle-budget`) | Same bundle; TTI ≤ 4 s on throttled 4G (**unmeasured on device**) | `next build`, `scripts/bundle-budget.mjs` |
| Discover scan (desktop) | ≤ 8 s for full feed scan (**live audit:** `discover-audit.json` → `coldScanMs`) | ≤ 3 s for 120-card cap (**target only;** audit does not time gallery paint) | `discoverStories.ts`, `scripts/discover-audit.mjs` |
| Browser CSV parse | ≤ 2 s for 50k cells | ≤ 1 s for 500-row sample cap | `mock-data.ts`, `webIngest.ts` |
| Chart interaction | 60 fps pan/zoom on ≤ 50k scatter points (Canvas/WebGPU) | 30 fps acceptable on dense scatter | `ChartView`, `src/lib/webgpu.ts` |
| Worker source poll | p95 ≤ 5 s upstream + parse | Same | `catalog-proxy.ts` |
| IndexedDB import | No full-table `getAll` on eviction | Same | `webFileStore.ts` |

## How to measure

- **Regression gates:** `make ci` (tsc, Vitest, build, **`bundle-budget`**); `LOOM_DISCOVER_AUDIT_LIVE=1 npm run discover:audit` when changing Discover probe scheduling or feed counts (optional, network).
- **Representative inputs:** `.loom-data` 10k-row scatter sample; live `stream://usgs` buffer; 500-row web upload.
- **Recording baselines:** Note device, build id, and `npm run build` First Load JS in PR when changing budgets.

## Current measurement notes

**Pass III note (2026-12-11):** First Load JS remains the Next production “First Load JS” line for `/` (≤ 600 kB). Phone TTI ≤ 4 s and Discover ≤ 8 s (desktop) / ≤ 3 s (120-card phone) are still **targets**, not measured SLAs on physical devices in this pass — re-measure after large Discover or chart-paint changes. IndexedDB eviction now uses memory-budget heuristics plus cursor-based index reads (no full `getAll` on hydrate). **Smart anomaly rings** repaint on every chart frame when enabled; on dense scatter (WebGPU → Canvas fallback) expect extra paint cost — cap flagged marks in the panel or hide detection if interaction feels sluggish (not an FPS SLA in CI).

**Pass IV measurement (2026-12-12):** First Load JS is **CI-gated** via `npm run bundle-budget` in `make ci` and the Tauri release workflow (≤ 600 kB). **Desktop discover cold probe time** can be recorded with `LOOM_DISCOVER_AUDIT_LIVE=1 npm run discover:audit` — the script writes `discover-audit.json` with `coldScanMs` (wall time for six parallel `/api/source/*` fetches, skipping resting feeds from `/api/health`, per-feed timeouts aligned with `discoverStories.ts`). That measures upstream + Worker latency, not chart qualification or gallery paint. Example (macOS, `loom.ibm.io`, 2026-12-12): **coldScanMs ≈ 2.8 s** for 64 registered kinds with six workers — compare to the ≤ 8 s desktop discover target; a full in-app scan can still exceed that when qualification and upstream timeouts stack. **Phone TTI** and **120-card gallery** targets in the table above remain **unmeasured on physical devices**; the audit script sets `phone120CardTarget.measured: false` explicitly. Re-run the live audit after large feed or Discover scheduling changes and note `coldScanMs` beside PRs that touch scan behavior.

## Related constraints

**Opening public tables (2026-11-12):** A full What’s interesting scan also fetches curated CSVs under 1.8 MB. The global power-plant file stays in the library. Each table is strided to 12,000 rows and keeps at most 40 chart variants on desktop, 8 on iPad and iPhone. The 120-card mobile gallery keeps at most two of those per table. Probes share the existing worker pool (6 on desktop, 3 on mobile) with a 12 second cap per table. The ≤ 8 s desktop figure above is the live-feed target; this note does not claim a new device timing for the extra downloads.

## Changelog

### Chart editor refinement (2026-10-14)

History is bounded to 20 snapshots in each direction and contains no dataset rows. Rapid numeric adjustments reuse a checkpoint (600 ms window), avoiding a deep snapshot on each slider tick. Named looks are capped at 20 and write to storage only when the library reference changes. Collapsed visual sections mount on demand. These changes stay outside parsing and canvas draw loops; check the Next First Load JS report against the 600 kB target when building.

Local macOS production build `2026-10-15T00:07:39.168Z` reported **366 kB First Load JS** for `/` (previous pass: 365 kB), within the proposed 600 kB budget. This is a bundle-size comparison, not a frame-rate or mobile timing measurement.

### Discovery landing refinement (2026-10-15)

The gallery initially mounts 24 previews, adds 24 within 240 px of the scroll area's bottom (or through the fallback button), and retains the existing 120-story mobile cap. Offscreen previews defer drawing. Flow, Tiles, and List use CSS layout; Masonry observes natural card heights without rebalancing earlier stories on append. Only the first page uses diversity interleaving (at most 24 passes over candidates). Full source snapshots (up to `SOURCE_EXPLORE_ROWS`) are shared between variants rather than copied, aligning headlines with the opened data. Aggregate thumbnails use all snapshot rows; dense point previews retain a 1,500-point cap. Their row cache uses weak snapshot keys so an expired scan can be collected. This trades a larger per-feed probe for fewer mounted canvases and accurate aggregation; the scan timing targets above still require device measurements.

Daily picks persist in IndexedDB with one snapshot per feed. Warm opens skip scanning and recommendation generation; chart activation uses prepared alternatives and starts reconnecting only after activation. Stale refreshes preserve the existing gallery. Background scans use six concurrent probes on desktop / three on mobile, yield between feeds, and batch progressive updates (150 ms after the first batch). This favors interaction responsiveness over the old all-at-once cold-scan target; the full cold sweep can take longer than eight seconds when upstreams time out. Returning/shared charts get five seconds before background warming begins. These are scheduling changes, not measured FPS or latency guarantees.

Local macOS production build `2026-10-16T01:35:16.663Z` reported **379 kB First Load JS** for `/`, within the proposed 600 kB budget. Desktop and 390 CSS px phone layouts were checked locally; these checks do not establish throttled mobile timing targets.

Further discovery upkeep uses the source registry's cadence (minimum one minute, one day for load-once feeds), refreshes at most six due feeds per check (half reserved for the oldest catalog feeds, the rest prioritizing visible feeds), and backs off failed checks for five minutes. Partial scans merge only newer captures and retain the mobile cap. Related recipes share one card/canvas instead of mounting duplicate perspectives, while the exact selected recommendation remains intact. Refresh results wait behind an update control while browsing. Scroll writes stay in refs; session storage holds only bounded browse preferences. The return button lazy-loads the discovery module rather than expanding the initial navigation bundle.

The follow-up production build `2026-10-16T01:58:31.325Z` reported **380 kB First Load JS** for `/` (+1 kB from the first landing refinement), still within the 600 kB target.

Canvas Arrange mode previews pointer changes at most once per animation frame and commits history only on release. It adds no dataset copies. Customized scatter plot bounds use the existing density-capped Canvas path to keep marks, axes, hit testing and PNG capture aligned. Ordinary charts keep their existing renderer outside Arrange mode.

### Typography refinement (2026-10-16)

Font resolution and contrast correction run on small text/legend sets, outside row parsing and aggregation. The former opt-in external font downloads were replaced by bundled fonts in the November refinement below. Font completion triggers a canvas repaint so measured labels use the loaded face. Larger text uses the existing density limits and label thinning; this adds no dataset copies. Font-stack lookup is constant-time. Shared text fitting has an allocation-free ASCII segmentation path and a bounded cache of 128 Unicode labels (at most 512 UTF-16 units each); measured widths are never reused across fonts. Readout geometry observes only the tooltip element, and remeasures wrapped content or viewport/font changes. Cube fitting projects eight corners, independently of dataset size; collision checks operate only on the thinned axis labels. Check the production bundle below against the same 600 kB budget; visual checks are not frame-rate measurements.

Typography production build `2026-10-16T12:10:33.598Z` reported **383 kB First Load JS** for `/` (+3 kB from the last discovery pass), within the proposed 600 kB budget.

### Chart space use (2026-10-16)

Auto framing removes the implicit device-width cap and duplicate outer padding. Space policy and per-side plot bounds are constant-time geometry, recomputed on existing resize/style changes. They add no dataset scans or row copies. Wider canvases can increase raster pixel work on large displays; density and DPR/export policies are unchanged.

Chart-space production build `2026-10-16T12:22:35.835Z` reported **383 kB First Load JS** for `/`, unchanged at the reported precision. Verified Auto at 2,098 CSS px on a wide display, an explicit 390 px Phone frame, and the 390 px phone editor.

### Broader discovery consideration (2026-10-16)

Candidate generation visits the complete chart catalog and all source measures/pairs before qualification and the 160-recipe per-feed retention limit. Mobile considers the same pool before selecting its 120-story cache. Snapshot rows remain shared. Window slices, numeric profiles and analysis results are reused across presentation variants. Probe qualification yields every 24 candidates, allowing input and paints between batches. The gallery groups analytical questions before ranking, then applies diversity to every page; only 24 previews mount initially. Per-page ranking examines a 96-item lookahead plus the best remaining representative of every source, chart kind and family, rather than rescanning the entire gallery for each pick. More candidates increase scan CPU and recipe cache size; cold-sweep/device timing targets still need measurement. Quality checks exclude thin histories, flat/null measures, invalid transforms and invented geographic paths before previews mount.

Local macOS synthetic stress checks: 8,000 rows across 1,508 candidate recipes took about **35 ms** to generate and **309 ms** of synchronous qualification/selection CPU, retaining 160 recipes across 56 viable kinds. Live probes split qualification into yielding batches; the numbers above measure the synchronous helper, not a phone or network scan. Ordering 3,168 analytical questions across 36 simulated sources took about **68 ms**, down from 2,890 ms before the bounded ranking change. The production export reports **402 kB First Load JS** for `/`, within the 600 kB target. The gallery was inspected at 1,440 × 1,000 and 390 × 844 CSS px with synthetic cached snapshots; no horizontal overflow or page errors were observed. These checks do not establish live-feed latency or device FPS.

### Expressive discovery and rolling upkeep (2026-10-16)

Source-aware emoji and category-shape variants reuse existing snapshots and renderers. Emoji candidates are rejected above 1,200 points per panel, matching native renderer limits; dense geometric previews retain their existing cap. Check-time-independent snapshot fingerprints are computed once per immutable snapshot with weak memoization. Quiet polls retain chart/sample references. Upkeep scans bounded batches across all sources while the app/tab is active, including missing sources, and backs off failures. Browsing stages real updates; closed apps do not poll. These changes add candidate qualification and content hashing work; device scan timing remains to be measured.

Final expressive-discovery export `2026-10-17T01:14:37.227Z` reports **405 kB First Load JS** for `/` (+3 kB from the broader-discovery pass), within the 600 kB target. Cached-fixture browser checks at 1,440 × 1,000 and 390 × 844 CSS px confirm mapped emoji in thumbnails and opened charts, readable condition legends, and no horizontal overflow or page errors. These are fixture checks, not a live upstream or physical-device latency measurement.

### Analyze/Overlays first draft

Layers reuse displayed line buckets, capped forecast horizons (50), trailing windows (50), and event counts (20). Forecast fitting sorts the plotted series; anomaly detection costs O(n × window × log window), with no network calls or new row cache. Analysis runs during line repaint; device frame timing remains unmeasured. Panel eligibility checks are memoized against input/filter changes. This does not change parser budgets.

### Chart fidelity refinement (2026-10-20)

Numeric validation is constant-time per value. Heatmap and hexbin measures retain count/sum/min/max per occupied cell, without storing a second copy of its observations. Hexbins now aggregate all loaded chart rows instead of display-subsampling them, so counts and measures match the supplied data; this adds linear work on large samples. Shared facet domains aggregate each displayed panel before drawing. Scatter and bubble retain density caps. A local production export reported **433 kB First Load JS** for `/`, within the proposed 600 kB budget; device frame timing remains unmeasured.

### Color inspector (2026-10-21)

Custom palette parsing is bounded to 16 hex stops, outside per-mark loops. Distinct-value counting runs only while the Color section is mounted and is memoized by the rows/field; it adds one linear scan and a set of unique keys, without copying row payloads. SVG color rewriting walks the spec at export time only. No new render loop or dependency is introduced. Physical-device frame timing remains unmeasured.

The color-inspector production export reported **460 kB First Load JS** for `/`, within the proposed 600 kB budget. Browser checks at 1,280 × 720 and 390 × 844 verified custom swatches, matching chart/legend colors, and usable phone input rows.

After integrating the October 22 polish changes, the combined production export reports **464 kB First Load JS** for `/`, still within the proposed 600 kB budget.

### Data library (2026-10-23)

Personal assets and the combination builder load on demand. Discover mounts only the selected catalog; government results start with 12 cards, and the feed digest mounts six source cards in the expanded library. Responsive grids use CSS without canvas previews or new observers. Bookmarks and recipes persist metadata only. The lookup engine builds a map of the second source and scans the first (linear in input rows, plus output-cell copying), rejecting results above one million cells. Source loading retains existing row budgets; there is no new background recomputation loop. Local macOS production export `2026-10-23T18:19:29.125Z` reports **468 kB First Load JS** for `/`, within the proposed 600 kB budget. Wide and 340px library layouts were inspected in the browser. These checks do not establish physical-device latency or frame-rate guarantees.

### Combination reliability (2026-10-26)

Joins retain linear lookup/scan cost and the one-million-output-cell cap. Each emitted row allocates one schema-sized array; unmatched inner-join rows allocate none. Storage cleanup reads protection metadata only above its 24-entry threshold. These changes do not affect chart render loops; device timings have not been measured.

### Durable upload validation (2026-10-26)

Reopening now validates each stored cell in O(cells) time without copying row arrays, in addition to existing schema/width checks. Legacy protection expands at most two storage candidates per reference, only during eviction. No chart rendering work is added; device hydration timing remains unmeasured.

### Chart reading (2026-10-27)

Renderers attach exact numeric metadata to existing hit targets. Reading generation scans displayed targets, sorts line observations within series (O(n log n)), and emits at most three fact cards. It runs after paint, not on hover; it does not scan source rows or call a model/network service. Table projection now refreshes after paint only while the table is open. No new library or animation loop is introduced. Desktop/phone browser checks use the static production app and demo data; physical-device timings remain unmeasured.

### Line endpoint keys (2026-10-27)

Text measurement and collision placement operate on at most ten displayed series, with O(s log s) placement and no additional row scan. Labels reuse the transformed line endpoints and existing Canvas paint/export lifecycle; no animation, dependency, or background work is added. Physical-device timings remain unmeasured.

Line-end-key production export `2026-10-27T23:51:01.533Z` reports **494 kB First Load JS** for `/`, within the proposed 600 kB budget (combined working tree, including existing Android changes). Real Chromium Canvas fixtures were inspected in light and dark colors; focused tests cover narrow-chart fallback, long names, crowded endpoints, explicit placements, normalized values and log-invalid observations. These are renderer checks, not full app journey or physical-device timing measurements.

Chart-reading production export `2026-10-28T00:09:48.546Z` (October 27 local time) reports **494 kB First Load JS** for `/`, unchanged at the reported precision. Production-browser checks at 1,440 × 1,000 and 390 × 844 verified disclosure, pin/unpin state, table opening, table/reading refresh after Sum → Average, and temporary phone-thumbnail hiding/restoration. No page errors or horizontal document overflow appeared. Phone reading mode keeps the Ideas/Edit header and temporarily hides thumbnails through CSS, without changing the saved rail preference.

### Bundled typography and word clouds (2026-11-05)

The 16 licensed WOFF2 families add about 4.5 MiB of static assets across all scripts and styles, outside the JavaScript budget. CSS unicode ranges and on-demand loading avoid fetching every family at startup; opening the specimen browser intentionally loads the catalog specimens. Font promises deduplicate by family/weight and failures are retryable. No font CDN or runtime package dependency was added. Web revisits cache used font files; native apps ship the complete catalog. Word-cloud fitting makes at most three bounded measurement passes across the already capped candidates; packing retains the existing 150-word and 900-attempt limits. No dataset copies or row parsing changes. Coverage captions use totals already computed for aggregation.

Production verification `2026-11-05T17:41:40.270Z`: Next reports **495 kB First Load JS** for `/`, below the 600 kB budget. This includes the current workspace’s other in-progress features; no isolated size delta is claimed.

### Chart catalog quality pass (2026-11-11)

Label fitting uses existing capped chart marks and short tick lists. Network labels try four positions per displayed node against the bounded graph; no dataset-scale layout work was added. Count/missing-value fixes reuse existing aggregation passes. Responsive Ideas/editor decisions use media queries and the existing stage observer; there is no new render timer, animation loop, data copy, or runtime dependency. The 70-kind audit exercises 1,610 renderer invocations, including dark colors, large text, thumbnails and dense categories. Production browser checks cover six viewport sizes plus typography, sharing and undo. Physical-device GPU timing remains unmeasured. See [CHART_QUALITY_AUDIT.md](./CHART_QUALITY_AUDIT.md) for the integration checkpoint and exact coverage.

Final combined-tree export `2026-11-12T00:57:03.919Z` (November 11 local time) reports **501 kB First Load JS** for `/`, below 600 kB. This includes concurrent social/editorial work; no isolated size delta is claimed. All 11 production browser tests passed, and the final container-sized Ideas gallery passed a further six-viewport check.

### 3D quality (2026-11-12)

Orbit scatter shares an O(n log n) projected-depth sort (at most 8,000 scene points) with its accelerated upload and hover list. Axis chrome is constant-size work per orbit frame. Cube picking remains O(occupied cells), using ray/box intersections rather than distance circles. No dependency or continuous animation loop is added. The isolated combined build reports 501 kB First Load JS, within the 600 kB budget. Hardware GPU and physical-device frame times remain unmeasured.

### Chart control pass (2026-11-16)

Size/opacity and grid changes reuse existing render passes and density caps, with no animation loop, dependency, or extra row cache. Chord/Mosaic retain count, valid count, sum, min and max per occupied category pair (O(rows + pairs)), replacing their sum-only maps. Parameter recording is test-only. These checks establish correctness, not physical-device frame timing.

### Mac GPU baseline (2026-11-16)

Apple M2 Ultra, headed Chrome 157.0.8103.52, Apple Metal adapter (not fallback), production build `2026-11-16T15:02:03.395Z`. At 50k scatter points and an 800×600 backing store, 120 samples after 10 warmups measured CPU submission-to-GPU-completion p50/p95 of **1.4/2.5 ms** and animation-frame intervals of **16.7/18.6 ms**. This is a renderer fixture measurement, not app input latency or a guarantee for mobile/other hardware. The empty-data fix adds one clear submission only when asked to render an empty frame; no new animation loop. Reproduce with `npm run test:gpu`; methodology and coverage are in [CHART_QUALITY_AUDIT.md](./CHART_QUALITY_AUDIT.md).

### Chart definition migration (2026-11-16)

The 70 immutable definitions are built once at module initialization; runtime lookups are constant-time and never scan dataset rows. Inspector content remains lazy behind disclosures. The catalog removes renderer imports from capability/field/export policy helpers, and its Worker/Node bundle test rejects UI, store, Canvas and Tauri imports. Rendering algorithms, density budgets, allocations per mark and animation scheduling are unchanged; command-recording baselines verify the same paint for every kind. The earlier hardware measurements are a baseline, not a fresh timing guarantee for this refactor.

### Chart analysis expansion (2026-11-16)

Statistical observations and scores are memoized by recipe, filtered sample and analysis configuration, outside the paint/camera loop. MAD/IQR sorting is O(n log n) per measure/cohort; cube provenance reuses the binning implementation. Mark lookup caches sets by field signature rather than searching all outlier rows for every mark. Active outlines use Canvas fallback for scatter/scene/cube and return to acceleration when hidden. This can lower dense-chart frame rates while detection is visible; the earlier GPU timing does not cover this path. No dependency or background timer was added. Production build `2026-11-16T17:18:26.047Z` reports **446 kB First Load JS** for `/`, unchanged at the reported precision. Mac browser checks verify functionality, not a new performance guarantee.

### Mobile interaction refinement (2026-11-16)

Inline empty-state SVGs use existing theme colors and brief CSS transform/opacity entrances; no image downloads, timers, animation libraries or continuous effects. Analysis tables render at most 20 flagged rows or 50 forecast rows in their own scroll region. The sheet consumes the existing VisualViewport subscription and moves only when viewport metrics change. Partial numeric drafts commit on blur/Enter, reducing repeated statistical recomputation while typing. Reduced motion skips illustration/result entrances. Browser tests measure usability and layout, not physical-device frame timing.

Final mobile build `2026-11-16T18:13:52.343Z` reports **447 kB First Load JS** for `/` (previous analysis pass 446 kB), within the 600 kB target. The 24 Chromium/WebKit journeys pass; no physical-mobile performance claim is made.
