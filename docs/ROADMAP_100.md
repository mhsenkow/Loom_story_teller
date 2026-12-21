# Loom — Holistic Audit: 5 Big Ideas & 100 Concrete Improvements

**Audited:** `usafacts-follow-the-money` (`HEAD` `72e8f74`) · **Scope:** Web, macOS Tauri, iOS/Android shells, Cloudflare Worker, MCP Worker, Rust/DuckDB backend, Canvas/WebGPU chart engine, Discover, Explorer, Query, Dive, Monitor, Dashboards, Sharing, CI/CD.

> [!NOTE]
> Every item below is grounded in live code (file paths, symbols, and verified bugs/gaps) and formatted with **Priority (`P0`–`P2`)**, **Effort (`XS`/`S`/`M`/`L`)**, **Files**, **Fix**, and **Done when** so a smaller/cheaper model can pick up items cleanly in focused batches.

---

## Executive Summary — The 5 Big Broad Ideas

| # | Big Idea | Core Thesis | Items | `P0` Bugs / Critical |
|---|----------|-------------|-------|----------------------|
| **1** | **Zero-Friction Interactive Core** | Eliminate silent interaction traps (swallowed clicks, `inert` modal locks, Escape stack bugs, iPad focus traps, ShareSheet races) so Loom feels effortless in the first 5 minutes. | `1.01`–`1.20` | 6 |
| **2** | **Studio-Grade Visuals, Living Dashboards & Lasting Stories** | Uncap WebGPU, close authoring/serialization gaps, upgrade frozen PNG dashboards into interactive live boards, and stop shared links from dying after 7 days. | `2.01`–`2.20` | 5 |
| **3** | **True Cross-Platform Data & Analytics Parity** | Close the awkward Web-vs-Desktop split (Desktop can't open Parquet/JSON/TSV; Web can't run SQL), build the Phase 4 Metrics UI, and unify Explorer → Query → Dive → Monitor. | `3.01`–`3.20` | 6 |
| **4** | **AI-Native & Agent-Connected Loom** | Break AI out of local Ollama CORS via provider-agnostic BYOK/local support, add NL-to-Dive / SQL-fix / narrators, and turn Loom's MCP server into a live 64-feed visual gateway. | `4.01`–`4.20` | 2 |
| **5** | **Lean, Resilient & Scalable Foundation** | Collapse 17k LOC of duplicated Rust/Worker feed plumbing, break the 1k/day KV write ceiling & cron starvation, fix root CSP & SheetJS CVEs, and remove `Record<string, any>` / 106-prop debt. | `5.01`–`5.20` | 7 |

---

## Suggested Execution Batches (for a Cheaper Model)

Run `make check` (or targeted `npx vitest run ...` + `npx tsc --noEmit`) after every batch.

| Batch | Focus | Recommended Item IDs | Why First |
|-------|-------|----------------------|-----------|
| **Wave 1 — Stop the Bleeding (`P0` Quick Wins)** | High-severity live bugs, small blast radius | `1.01`, `1.02`, `1.03`, `1.04`, `1.05`, `1.19`, `2.14`, `3.01`, `3.08`, `3.11`, `4.02`, `5.05` | Fixes broken hover/clicks, modal traps, privacy leaks, broken microsite URLs, dropped TSVs, broken SQL Tab key, and missing `/` security headers in 1–2 files each. |
| **Wave 2 — Reliability, Safety & Hygiene** | Silent data loss, CVEs, lint, perf wins | `1.14`, `1.15`, `1.20`, `2.10`, `2.11`, `2.15`, `3.06`, `3.20`, `5.07`, `5.09`, `5.10`, `5.11`, `5.19` | Stops double-reading IDB on boot, fixes serialization loss in share links, removes SheetJS CVEs, cuts 115 KB from JS bundle, restores 0 ESLint warnings. |
| **Wave 3 — Everyday UX & Mobile Polish** | Daily-driver ergonomics across phone/tablet/desktop | `1.06`–`1.13`, `1.16`–`1.18`, `2.06`–`2.09`, `2.12`, `2.18`, `3.07`, `3.09`, `3.14` | Drag-and-drop upload, iPad fix, no `window.prompt()`, custom date ranges, bar sorting, persistent locks, multi-format export, Discover filter pills. |
| **Wave 4 — Charts, WebGPU & Living Dashboards** | Visual & storytelling leap | `2.01`–`2.05`, `2.13`, `2.16`, `2.17`, `2.19`, `2.20`, `3.15`–`3.17` | 250k WebGPU scatter, GPU reading/table parity, live dashboard cards, animated Reel export, true visual SVG, R2 story longevity, expanded At a glance. |
| **Wave 5 — Data Parity, Dive, Monitor & AI** | Cross-platform analytical power | `3.02`–`3.05`, `3.10`, `3.12`, `3.13`, `3.18`, `3.19`, `4.01`, `4.03`–`4.09`, `4.16`–`4.20` | Desktop Parquet/JSON/XLSX, browser SQL, Metrics UI, Dive→Chart, multi-channel monitors, provider-agnostic AI, NL-to-Dive, SQL-fix, narrators. |
| **Wave 6 — MCP Gateway & Structural Scale** | Ecosystem & long-term maintainability | `4.10`–`4.15`, `5.01`–`5.04`, `5.06`, `5.08`, `5.12`–`5.18`, `5.20` | Live-feed MCP + rendered SVG/links, Rust/Worker feed unification, KV→DO/R2 migration, cron fairness, `chartView`/`ChartPanel` refactor, signed universal macOS CI. |

---

## Big Idea 1 — Zero-Friction Interactive Core
*Eliminate silent interaction traps, modal/focus bugs, navigation dead ends, and mobile rough edges.*

- [x] **1.01** `[P0 | S | ChartStage]` **Unblock hover tooltips, pins & clicks on Line, Area, and Bar charts**
  - **Files:** [ChartStage.tsx](../src/components/chartView/ChartStage.tsx#L645-L687), [useChartShortcuts.ts](../src/components/chartView/useChartShortcuts.ts#L82)
  - **Fix:** Unify the Canvas 2D interaction layer (`zIndex: 2`) and the `usesCartesianXZoom` overlay (`zIndex: 3`, which currently swallows all pointer events) into a single pointer handler; enable `C`/`V`/`Esc` shortcuts when `usesCartesianXZoom(activeChart)` is true and show a compact zoom/crosshair pill.
  - **Done when:** Hovering/clicking bars, lines, and areas shows tooltips, pins marks, and focuses axes while Shift+drag X-zoom and `C` crosshair still work.

- [x] **1.02** `[P0 | S | A11y/Modals]` **Fix `syncShellInert` marking containers of open modals as `inert`**
  - **Files:** [shellInert.ts](../src/lib/shellInert.ts#L14-L23), [page.tsx](../src/app/page.tsx#L1158-L1236)
  - **Fix:** Skip any `[data-loom-shell-inertible]` element that contains an active `[aria-modal="true"]` (`modals.some((m) => el.contains(m))`), or portal `Dialog`/`CommandPalette` to `document.body`; also mark `<main>` inertible (skipping when `focusedSlot` is open inside it).
  - **Done when:** Opening `CommandPalette`, mobile `Sidebar`, or mobile `DetailPanel` never sets `inert` on its own ancestor, and `<main>` is inert behind modals (DOM test).

- [x] **1.03** `[P0 | S | Modals]` **Add LIFO stack to `Dialog.tsx` so Escape only closes the topmost modal**
  - **Files:** [Dialog.tsx](../src/components/ui/Dialog.tsx#L78-L92), [CommunityThread.tsx](../src/components/CommunityThread.tsx#L61)
  - **Fix:** Track open dialog IDs in a module-level LIFO stack so only the topmost mounted `Dialog` handles `Escape` and Tab focus trapping.
  - **Done when:** Pressing `Escape` inside `CommunityThread` over `Onboarding` closes only `CommunityThread` (DOM test).

- [x] **1.04** `[P0 | XS | Navigation]` **Prevent `⌘K` / `Ctrl+K` from opening `CommandPalette` invisibly behind higher-z modals**
  - **Files:** [SuiteMenu.tsx](../src/components/SuiteMenu.tsx#L100-L108), [CommandPalette.tsx](../src/components/CommandPalette.tsx#L574)
  - **Fix:** Guard `SuiteMenu`'s `⌘K` listener with `!document.querySelector('[aria-modal="true"]')` (or raise `CommandPalette` z-index above `220` if intentionally allowed over modals).
  - **Done when:** Pressing `⌘K` while Discover, What's New, or CommunityThread is open never traps focus behind the visible dialog.

- [x] **1.05** `[P0 | XS | Navigation]` **Leave expanded Dashboard when switching view tabs or pressing `1`–`5` / `⌘K`**
  - **Files:** [TopBar.tsx](../src/components/TopBar.tsx#L179-L184), [page.tsx](../src/app/page.tsx#L907-L921), [CommandPalette.tsx](../src/components/CommandPalette.tsx#L173-L178)
  - **Fix:** Clear `dashboardsExpanded: false` inside `setViewMode` (or in all view-switching handlers).
  - **Done when:** Clicking Explorer/Chart/Query/Dive/Monitor or pressing `1`–`5` immediately exits `DashboardCanvas` to the chosen view.

- [x] **1.06** `[P1 | S | Ingest UX]` **Add window-level drag-and-drop file upload and visible dropzone**
  - **Files:** [page.tsx](../src/app/page.tsx), [DataRegionView.tsx](../src/components/sidebar/DataRegionView.tsx#L314-L354), [StartHere.tsx](../src/components/StartHere.tsx)
  - **Fix:** Add a window-level `dragover`/`drop` overlay (ignoring internal drag payloads) that routes dropped CSV/TSV/JSON/NDJSON/Parquet/XLSX files into `ingestBrowserFiles` (web) or native inspect (desktop), plus an explicit drop target in `Add data`.
  - **Done when:** Dragging a CSV/Parquet file from Finder/Explorer onto Loom shows a drop overlay and loads the file without navigating away.

- [x] **1.07** `[P1 | S | iPad/Tablet]` **Fix iPad Pro landscape (`1100px–1399px`) Sidebar modal-vs-inline mismatch**
  - **Files:** [Sidebar.tsx](../src/components/Sidebar.tsx#L104-L152), [DataRegionView.tsx](../src/components/sidebar/DataRegionView.tsx#L241), [shellLayout.ts](../src/lib/shellLayout.ts#L26-L49)
  - **Fix:** Drive Sidebar's overlay positioning, backdrop visibility, and close `×` button from `sidebarOverlays` (or `[data-shell-mode]`) instead of hardcoded `min-[1100px]` CSS breakpoints.
  - **Done when:** Touch tablets at 1133–1366px render Sidebar consistently as a dismissible overlay with backdrop and close button.

- [x] **1.08** `[P1 | S | Mobile/A11y]` **Replace all 6 blocking `window.prompt()` / `window.confirm()` calls with accessible dialogs**
  - **Files:** [DashboardsTab.tsx](../src/components/detail/DashboardsTab.tsx#L660-L680), [ExportTab.tsx](../src/components/detail/ExportTab.tsx#L397), [CommunityThread.tsx](../src/components/CommunityThread.tsx#L212), [CommunitySettings.tsx](../src/components/detail/CommunitySettings.tsx#L76), [WebSessionResume.tsx](../src/components/WebSessionResume.tsx#L131)
  - **Fix:** Route every native prompt/confirm through `setPromptDialog` or a shared accessible confirm `Dialog` component.
  - **Done when:** Zero `window.prompt` or `window.confirm` calls remain in `src/components/`, and KPI/Note creation + destructive confirms work in WKWebView/Capacitor.

- [x] **1.09** `[P1 | S | Navigation]` **Add persistent Discover entry on Desktop & Web + expand `CommandPalette` destinations**
  - **Files:** [FilesView.tsx](../src/components/sidebar/FilesView.tsx#L93-L101), [TopBar.tsx](../src/components/TopBar.tsx#L167-L172), [commandPalette.ts](../src/lib/commandPalette.ts#L89-L189), [CommandPalette.tsx](../src/components/CommandPalette.tsx)
  - **Fix:** Remove the `isWeb` gate blocking Discover in Desktop `FilesView`, add a subtle persistent Discover trigger, and register `Discover`, `Data library`, `Collections`, `Combinations`, and `Dashboards` in `CommandPalette`.
  - **Done when:** Desktop and web users can jump to Discover, Library, Collections, Combinations, and Dashboards from anywhere via UI or `⌘K`.

- [x] **1.10** `[P2 | XS | Navigation]` **Sync `tabsShowShortNames()` breakpoint with `TopBar.tsx` tab labels**
  - **Files:** [viewModes.ts](../src/lib/viewModes.ts#L19-L23), [TopBar.tsx](../src/components/TopBar.tsx#L187-L189)
  - **Fix:** Align `tabsShowShortNames()` to `1279.98px` (or lower TopBar's full-label breakpoint to `lg:1024px` where tabs fit cleanly).
  - **Done when:** Toasts, Shortcuts help, and TopBar buttons always use the exact same view names at every viewport width.

- [x] **1.11** `[P1 | XS | Mobile]` **Keep DetailPanel / Settings / Help reachable on empty phone Chart view**
  - **Files:** [TopBar.tsx](../src/components/TopBar.tsx#L331-L355)
  - **Fix:** Keep the DetailPanel toggle (or compact phone utility trigger) visible in TopBar on Chart view whenever `!selectedFile || !activeChart`.
  - **Done when:** A phone user landing on empty Chart view can reach Settings, Theme, Dashboards, and Help in one tap without switching view tabs.

- [x] **1.12** `[P1 | S | Mobile]` **Enable mobile live-edit sheet on compact & landscape phones + add "Peek chart" toggle**
  - **Files:** [useMediaQuery.ts](../src/lib/useMediaQuery.ts#L116-L122), [DetailPanel.tsx](../src/components/DetailPanel.tsx#L130-L143)
  - **Fix:** Lower `useMobileLiveEdit` height threshold from `740px` to `560px` with adaptive sheet height (`clamp(11rem, 42dvh, 18rem)`) and add a compact "Peek chart" button in the modal sheet header for very short viewports.
  - **Done when:** iPhone SE (667px) and compact Android viewports keep live chart previews visible while editing Fields/Visual.

- [x] **1.13** `[P2 | XS | Startup UX]` **Eliminate `StartHere` flash during `WebSessionResume` reconnection**
  - **Files:** [WebSessionResume.tsx](../src/components/WebSessionResume.tsx#L221-L244), [startupIntent.ts](../src/lib/startupIntent.ts#L47-L55)
  - **Fix:** Show an immediate lightweight `"Reconnecting to {name}…"` status bar with a `"Start fresh"` cancel button while `WebSessionResume` probes and loads the prior stream.
  - **Done when:** Returning web users see reconnection progress rather than an interactive empty state that abruptly swaps 1–5s later.

- [x] **1.14** `[P1 | M | Bookmarks]` **Unify split-brain bookmarks (`Discover ⋯ Save` vs `SaveButton` → Collections) & add collection picker**
  - **Files:** [SourcePrefControls.tsx](../src/components/SourcePrefControls.tsx#L52-L92), [DiscoverStoryCard.tsx](../src/components/DiscoverStoryCard.tsx#L287), [dataLibrarySlice.ts](../src/lib/store/dataLibrarySlice.ts#L183-L209), [uiSlice.ts](../src/lib/store/uiSlice.ts#L181-L188)
  - **Fix:** Route `DiscoverStoryCard`'s Save action and `SaveButton` through one canonical collection/saved state so `FeedBrowser`, `YourSourcesSettings`, and `Collections` stay in sync; open a compact collection checklist popover (+ `+ New collection`) when tapping `SaveButton` with existing collections instead of silently appending/removing from all.
  - **Done when:** Saving from Discover immediately appears in Collections and `FeedBrowser` Saved filter, and users can choose which collection(s) a source belongs to.

- [x] **1.15** `[P1 | XS | Discover]` **Persist Discover `subjectFilter` and fix false `onlyHiddenSourcesLeft` empty state**
  - **Files:** [Onboarding.tsx](../src/components/Onboarding.tsx#L221-L342), [Onboarding.tsx](../src/components/Onboarding.tsx#L885-L891), [discoverBrowseState.ts](../src/lib/discoverBrowseState.ts#L10-L75)
  - **Fix:** Add `subjectFilter` to `DiscoverBrowseState` read/write and add `subjectFilter === "all"` to `onlyHiddenSourcesLeft`.
  - **Done when:** Returning via `← Stories` restores the active subject filter, and an empty subject filter displays "Clear filters" instead of blaming hidden sources.

- [x] **1.16** `[P1 | S | Discover]` **Surface active collapsed Discover filter pills, top search, and clickable card source/topic tags**
  - **Files:** [Onboarding.tsx](../src/components/Onboarding.tsx#L1203-L1384), [DiscoverStoryCard.tsx](../src/components/DiscoverStoryCard.tsx#L148-L156)
  - **Fix:** Render removable active filter chips in the Discover header whenever `filtersActive && !filtersOpen`, surface search near the masthead, and let clicking a card's source/topic eyebrow filter the gallery to that feed or topic (`DISCOVER_100` #24).
  - **Done when:** Users always see which filters are active, can clear any filter in one tap, and can tap a card's feed label to see all kept charts from that source.

- [x] **1.17** `[P1 | S | Community]` **Keep `CommunityStrip` sort tabs visible when active & add "Open chart →" in `CommunityThread`**
  - **Files:** [Onboarding.tsx](../src/components/Onboarding.tsx#L882-L1455), [CommunityStrip.tsx](../src/components/CommunityStrip.tsx#L76-L101), [CommunityThread.tsx](../src/components/CommunityThread.tsx#L55-L225)
  - **Fix:** Keep community sort tabs (`Recommended`, `Favorites`, `Most discussed`, `Divisive`, `Least liked`) mounted when a community sort is active; render an `"Open chart →"` button in `CommunityThread` whenever `open.link` exists (supporting `wiki` and curated packs), add report confirmation toast, and optionally include the voter token in workspace backup.
  - **Done when:** Browsing community sorts never hides the sort tabs, and clicking any item in `CommunityStrip` can open its live chart cleanly.

- [x] **1.18** `[P1 | S | Sidebar/Library]` **Wire ignored `FilesView` recovery props, fix cramped `DetailPanel` library button & mobile Expand button**
  - **Files:** [FilesView.tsx](../src/components/sidebar/FilesView.tsx#L28-L33), [DetailPanel.tsx](../src/components/DetailPanel.tsx#L44-L50), [DataRegionView.tsx](../src/components/sidebar/DataRegionView.tsx#L207-L235)
  - **Fix:** Render linked-folder reconnect and folder-scan cancel UI in `FilesView`; call `setDataSourcesExpanded(true)` in `DetailPanel`'s `EmptyDatasetState`; add a persistent `+ Add data` CTA in `DataRegionView`'s header; hide desktop `Expand`/`Collapse` when `sidebarOverlays` is true.
  - **Done when:** Blocked linked folders and long scans are recoverable from the sidebar, and opening Data library from `DetailPanel` opens full-width.

- [x] **1.19** `[P0 | S | ShareSheet]` **Fix `ShareSheet` privacy & preview races (`includeData`, burn-in toggles, title blur)**
  - **Files:** [ShareSheet.tsx](../src/components/ShareSheet.tsx#L264-L268), [ShareSheet.tsx](../src/components/ShareSheet.tsx#L781-L821)
  - **Fix:** Include `exportBurnIn.includeTimestamp`, `exportBurnIn.includeHandle`, and debounced `handleText` in the capture `useEffect`; call `setLink(null)` whenever `includeData` or burn-in options change (preventing accidental sharing of a data-bearing URL after unchecking); commit `draftTitle` synchronously before `handleShare`/`handleSave`.
  - **Done when:** Unchecking `Include data` immediately invalidates any prior published link, burn-in toggles update the PNG preview, and editing title + clicking Share immediately uses the new title (DOM test).

- [x] **1.20** `[P1 | S | A11y & Reset]` **Add keyboard column assignment in `PreviewFooter` & fix destructive `Clear retained browser data` scope**
  - **Files:** [PreviewFooter.tsx](../src/components/PreviewFooter.tsx#L303-L318), [SettingsTab.tsx](../src/components/detail/SettingsTab.tsx#L235-L240), [uiSlice.ts](../src/lib/store/uiSlice.ts#L43-L61), [uiSlice.ts](../src/lib/store/uiSlice.ts#L210-L226)
  - **Fix:** Add keyboard-accessible column assign (`Shift+Enter` or inline trigger) in `PreviewFooter`; split or align `Clear retained browser data` so its confirmation copy matches exactly what is cleared (and if resetting all local data, also reset in-memory `monitorSlice` so `MonitorRunner` cannot re-write wiped monitors).
  - **Done when:** Keyboard users can assign columns from Preview, and resetting browser data neither surprises users nor leaves stale monitors in Zustand.

---

## Big Idea 2 — Studio-Grade Visuals, Living Dashboards & Lasting Stories
*Unlock Loom's real WebGPU performance, close authoring & export fidelity gaps, and turn Dashboards + Shares into first-class artifacts.*

- [x] **2.01** `[P1 | S | WebGPU]` **Uncap WebGPU scatter point budget (250k desktop / 50k mobile instead of 4,500)**
  - **Files:** [useGpuRenderers.ts](../src/components/chartView/useGpuRenderers.ts#L163-L168), [chartStagePixels.ts](../src/lib/chartStagePixels.ts#L77-L79)
  - **Fix:** Introduce `gpuPointBudget(isMobile)` (`250_000` desktop / `50_000` mobile) for `useGpuRenderers.ts`, keeping `densityPointBudget` strictly for Canvas 2D fallback and spatial hover indexing.
  - **Done when:** A 50k–250k scatter dataset renders all points in WebGPU without thinning down to 4,500.

- [x] **2.02** `[P1 | S | WebGPU]` **Restore "At a glance" (`ChartReading`) and "Chart data table" when WebGPU scatter is active**
  - **Files:** [useGpuRenderers.ts](../src/components/chartView/useGpuRenderers.ts#L292), [useChartViewCore.tsx](../src/components/chartView/useChartViewCore.tsx#L404-L413), [chartReading.ts](../src/lib/chartReading.ts#L33-L58)
  - **Fix:** Feed `buildChartReading` and `dataTableRowsFromHits` from `scatterDataRef.current` when `useWebGPUScatter` is active and `canvas2DHitRef.current` is null.
  - **Done when:** WebGPU-accelerated scatter charts show Pearson `r` / `R²` in At a glance and populate "See the numbers".

- [x] **2.03** `[P1 | S | WebGPU]` **Fix WebGPU VRAM leak & shared canvas context contention on chart-kind switches**
  - **Files:** [useGpuRenderers.ts](../src/components/chartView/useGpuRenderers.ts#L184-L248), [webgpuCube.ts](../src/lib/webgpuCube.ts#L142-L150), [webgpuScenes.ts](../src/lib/webgpuScenes.ts#L199-L223)
  - **Fix:** Destroy and null inactive GPU renderers (releasing vertex/storage buffers and `depth24plus` textures) inside the `[activeChart?.kind]` effect before initializing a different GPU renderer on the shared canvas.
  - **Done when:** Cycling `scatter` → `scatter3d` → `dataCube` → `scatter` releases old GPU resources and never shows stale buffers or context errors.

- [x] **2.04** `[P1 | M | WebGPU]` **Eliminate the 13-feature WebGPU fallback cliff for overlays & surface GPU status tooltip**
  - **Files:** [webGpuScatterEligibility.ts](../src/lib/webGpuScatterEligibility.ts#L40-L70), [useChartPaintEligibility.ts](../src/components/chartView/useChartPaintEligibility.ts#L72-L97), [useAxesOverlay.ts](../src/components/chartView/useAxesOverlay.ts)
  - **Fix:** Paint custom reference lines, residual trend lines, and anomaly highlight rings onto `axesOverlayRef` (already layered above WebGPU) so enabling them no longer drops WebGPU scatter to Canvas 2D; show a clear reason tooltip on the stage `"Standard"`/`"Accelerated"` badge when Canvas fallback is active.
  - **Done when:** Adding a reference line or anomaly highlight on dense scatter preserves WebGPU rendering, and users can see why any chart fell back to Standard.

- [x] **2.05** `[P1 | S | 3D Cube]` **Fix DataCube 3D WebGPU hover wiping the source footnote/color ramp + unbiased median**
  - **Files:** [useChartPaint.ts](../src/components/chartView/useChartPaint.ts#L86-L116), [dataCube.ts](../src/lib/dataCube.ts#L292)
  - **Fix:** Re-invoke `drawChartSourceFootnote` inside the WebGPU `dataCube` hover fast path after `octx.clearRect`, and replace the 512-item first-seen truncation in `Acc.add` with reservoir sampling or full-cell median within sample caps.
  - **Done when:** Hovering voxels keeps the credit/ramp band visible and median voxel values aren't biased toward the first 512 rows.

- [x] **2.06** `[P1 | S | Chart Editor]` **Add category sort order control (`auto | value-desc | value-asc | label-asc | label-desc | source`)**
  - **Files:** [recs/types.ts](../src/lib/recs/types.ts#L55-L147), [bar.ts](../src/lib/canvasCharts/bar.ts#L25-L48), [ChartPanelEncoding.tsx](../src/components/detail/chartPanel/ChartPanelEncoding.tsx), [chartLink.ts](../src/lib/chartLink.ts)
  - **Fix:** Add `sortOrder` to `ChartRecommendation` + `chartLink.ts`, expose a Sort control in `ChartPanelEncoding` for categorical kinds (`bar`, `lollipop`, `pareto`, `funnel`, `pyramid`), and honor it in `computeBarModel` and sibling renderers.
  - **Done when:** Users can sort categorical charts ascending, descending, alphabetically, or by source order and share the sorted link.

- [x] **2.07** `[P1 | S | Chart Editor]` **Add custom date range picker (`start..end`) to Time Window & `ViewCohortBar`**
  - **Files:** [chartTime.ts](../src/lib/chartTime.ts#L14-L25), [ChartPanelEncoding.tsx](../src/components/detail/chartPanel/ChartPanelEncoding.tsx#L878-L924), [ViewCohortBar.tsx](../src/components/ViewCohortBar.tsx)
  - **Fix:** Extend `ChartTimeRange` to accept custom ISO date bounds (`custom:YYYY-MM-DD..YYYY-MM-DD`), add two compact `<input type="date">` inputs when Custom is chosen, and serialize custom ranges in `chartLink.ts`.
  - **Done when:** Users can isolate any historical quarter/incident window directly from Chart or Explorer without writing SQL.

- [x] **2.08** `[P1 | S | Chart Editor]` **Persist `encodingLocks` & `visualLocks` in Zustand and unify `lockedColorField`**
  - **Files:** [ChartPanelTab.tsx](../src/components/detail/ChartPanelTab.tsx#L186-L194), [chartSlice.ts](../src/lib/store/chartSlice.ts#L102), [chartPanelControls.tsx](../src/components/detail/chartPanel/chartPanelControls.tsx)
  - **Fix:** Move `encodingLocks` and `visualLocks` into `chartSlice` (persisted across chart switches on the same dataset, pruned only when a locked column disappears on dataset switch) and expose an explicit lock button on `EncodingSlot` unified with `lockedColorField`.
  - **Done when:** Clicking another chart suggestion preserves active locks and users can lock/unlock Color directly on the Color slot.

- [x] **2.09** `[P1 | S | History]` **Complete Chart Undo/Redo snapshots & add action labels (50-step stack)**
  - **Files:** [chartEditHistory.ts](../src/lib/chartEditHistory.ts#L4-L18), [chartSlice.ts](../src/lib/store/chartSlice.ts#L91-L128), [chartSlice.ts](../src/lib/store/chartSlice.ts#L416)
  - **Fix:** Add `pinnedTooltips`, `focusedSeries`, and `smartResults` (`analysis`/`chartAnomaly`) to `ChartEditSnapshot`; push undo snapshots in `setActiveChart` (same dataset), `setVegaSpec`, and `swipeViz` instead of wiping history; raise limit to 50 with a short `label` displayed in Undo/Redo tooltips.
  - **Done when:** Picking a suggestion, pinning marks, or tweaking analysis is cleanly undoable/redoable with descriptive labels.

- [x] **2.10** `[P0 | M | Saved Views]` **Fix `ChartViewItem` state loss, fake `columnStats`, and silent 30-item eviction orphaning dashboards**
  - **Files:** [store/types.ts](../src/lib/store/types.ts#L77-L93), [saveChartView.ts](../src/lib/saveChartView.ts#L23-L59), [pointerViewsSlice.ts](../src/lib/store/pointerViewsSlice.ts#L70-L231)
  - **Fix:** Persist title overrides, annotations, ref lines, pins, display toggles, and analysis config on `ChartViewItem`; compute real `columnStats` from `v.snapshotData` on `applyChartView`; protect dashboard-referenced `ChartViewItem`s from the 30-item truncation in `addChartView` and `createStoryDashboard`.
  - **Done when:** Reopening any saved chart view restores annotations/titles/pins with accurate column stats, and creating new story dashboards never orphans slots on older boards.

- [x] **2.11** `[P0 | S | Share Links]` **Fix silent serialization drops in `chartLink.ts` (`normalizeBaseKey`, `corrMethod`, `refLines[].value2`)**
  - **Files:** [chartLink.ts](../src/lib/chartLink.ts#L266-L359), [ChartPanelEncoding.tsx](../src/components/detail/chartPanel/ChartPanelEncoding.tsx#L1648-L1730)
  - **Fix:** Serialize `normalizeBaseKey`, `corrMethod`, and `refLines[].value2` (shaded reference ranges) in `chartLink.ts`, and add a Vitest roundtrip contract test asserting every `ChartRecommendation` authoring option is covered by `CHART_KEYS`.
  - **Done when:** Sharing a Spearman correlation matrix, custom-base Index-100 line, or shaded reference range restores identically on open.

- [x] **2.12** `[P1 | M | Storytelling]` **Upgrade chart annotations: data-space anchors, leader arrows, tones & inline editing**
  - **Files:** [ChartPanelVisual.tsx](../src/components/detail/chartPanel/ChartPanelVisual.tsx#L912-L939), [canvasArrangement.ts](../src/lib/canvasArrangement.ts#L29-L36), [canvasAnnotationDraw.ts](../src/lib/canvasAnnotationDraw.ts#L8-L43), [ChartStage.tsx](../src/components/chartView/ChartStage.tsx#L926-L937)
  - **Fix:** Support optional data-space `anchor: { dataX, dataY }` (falling back to normalized `x, y`), optional `arrowTo` leader line + accent tone, and double-click / panel inline text editing.
  - **Done when:** Callout notes stay pinned to their data points across resizes/aspect changes, can draw arrows, and edit in place.

- [x] **2.13** `[P2 | M | Interactivity]` **Enable click / Shift+click cross-filtering on bars, pies, heatmaps, and histograms**
  - **Files:** [ChartStage.tsx](../src/components/chartView/ChartStage.tsx#L586-L696), [ChartHoverTooltip.tsx](../src/components/chartView/ChartHoverTooltip.tsx), [ViewCohortBar.tsx](../src/components/ViewCohortBar.tsx)
  - **Fix:** Add a `"Filter by mark"` action in `ChartHoverTooltip` and Shift+click support on any hit target carrying `hit.match`, syncing into `tableColumnFilters` / `applyBrushSelection` with a removable chip in `ViewCohortBar`.
  - **Done when:** Clicking a bar/slice/cell with Shift+click filters both the chart and Explorer table cleanly.

- [x] **2.14** `[P0 | S | Dashboards]` **Fix Dashboard Microsite Export wrong chart URLs & unify `ExportTab` / `DashboardsTab` slot builders**
  - **Files:** [DashboardsTab.tsx](../src/components/detail/DashboardsTab.tsx#L158-L221), [ExportTab.tsx](../src/components/detail/ExportTab.tsx#L265-L445), [exportStoryCarousel.ts](../src/lib/exportStoryCarousel.ts#L89-L103), [dashboardMicrosite.ts](../src/lib/dashboardMicrosite.ts)
  - **Fix:** Build a single `buildMicrositeSlotsForDashboard(state, dash)` helper that generates each slot's `chartOpenUrl` from its own `ChartViewItem` (not `st.activeChart`), pulls `tableHtml` from the slot's saved snapshot (not `st.sampleRows`), preserves `takeaway`/`colSpan`/`noteBody`/`kpiValue` across both HTML export and Worker publish, and renders KPI/Note cards as styled PNG slides in carousel ZIPs.
  - **Done when:** Every chart card in an exported or published dashboard links to its own chart, and KPI/Note slots appear as slides in carousel ZIPs (unit test).

- [x] **2.15** `[P1 | M | Dashboards]` **Unify Dashboard Refresh semantics & render chart thumbnails offscreen**
  - **Files:** [DashboardsTab.tsx](../src/components/detail/DashboardsTab.tsx#L518), [page.tsx](../src/app/page.tsx#L203-L231), [dashboardRefresh.ts](../src/lib/dashboardRefresh.ts#L15-L43), [captureStoryPreviews.ts](../src/lib/captureStoryPreviews.ts#L66-L112)
  - **Fix:** Share one `refreshDashboard(id)` action between `DashboardsTab` and `DashboardCanvas`; update query slot results in place without spawning orphan `querySnapshots`; recapture chart previews on an offscreen canvas rather than collapsing the board and flashing views on screen.
  - **Done when:** Clicking Refresh in either tab updates feeds, queries, and previews seamlessly without hijacking the workspace.

- [x] **2.16** `[P1 | L | Dashboards]` **Upgrade `DashboardCanvas` to live interactive cards, inline KPI editing, touch reorder & `Share board`**
  - **Files:** [page.tsx](../src/app/page.tsx#L340-L612), [ChartCard.tsx](../src/components/ChartCard.tsx)
  - **Fix:** Render live lightweight canvases (with hover tooltips and optional `dashboardCrossFilter`) inside `DashboardCanvas` slots (keeping PNG snapshots as instant fallback), allow inline editing of both `kpiLabel` and `kpiValue`, support flexible card height (`auto` for KPI/Note instead of rigid `aspect-[4/3]`), add Move ←/→ / Remove / Rename buttons for touch & keyboard, and add a `Share board` button in the header.
  - **Done when:** Users can hover values on dashboard cards, reorder/edit KPIs on touchscreens, and share a dashboard straight from the board header.

- [x] **2.17** `[P2 | M | Video Export]` **Composite all stage layers & animate Short Video (Reel) exports**
  - **Files:** [ExportTab.tsx](../src/components/detail/ExportTab.tsx#L407-L441), [socialExport.ts](../src/lib/socialExport.ts#L540-L581)
  - **Fix:** Composite `canvas2D`, WebGPU `canvasRef`, `axesOverlay`, `focusLayer`, annotations, and burn-in onto an offscreen recording canvas per frame, driving a 6-second entrance reveal for 2D charts or smooth 360° yaw orbit for 3D scenes/cubes/globes.
  - **Done when:** Video exports include WebGPU marks, axes, and titles and produce animated reels instead of 6 static seconds.

- [x] **2.18** `[P2 | S | Personalization]` **Add swatches + single-look export/share to `ChartLookLibrary` & "Save chart to collection" in Discover**
  - **Files:** [ChartLookLibrary.tsx](../src/components/ChartLookLibrary.tsx#L1-L96), [DiscoverStoryCard.tsx](../src/components/DiscoverStoryCard.tsx#L284-L290)
  - **Fix:** Show a 4-color swatch strip + font badge on each look row with Copy/Import look JSON (or `#look=` share link); add a one-tap `"Save chart to collection"` action in `DiscoverStoryCard`'s `⋯` menu.
  - **Done when:** Saved looks are visually scannable and shareable individually, and Discover charts can be collected in one tap.

- [x] **2.19** `[P2 | M | Export]` **Add "True visual SVG" path for stand-in/annotated charts + enrich native Vega SVG**
  - **Files:** [useChartExport.ts](../src/components/chartView/useChartExport.ts#L253-L334), [ExportTab.tsx](../src/components/detail/ExportTab.tsx)
  - **Fix:** Add an SVG-backed Canvas 2D recording context option (`True visual SVG`) so all 82 chart kinds (including odd charts, annotations, and arrangements) export crisp vector SVGs matching the screen, while injecting custom reference lines & annotations into native Vega-Lite SVG exports.
  - **Done when:** Users exporting SVG from waterfall, treemap, word cloud, or annotated bar charts get an accurate vector SVG matching the canvas.

- [x] **2.20** `[P0 | M | Sharing]` **Extend story longevity (R2 + 410 page), add caption/embed/Markdown & fix native-shell `/api/stories` auth**
  - **Files:** [catalog-proxy.ts](../workers/catalog-proxy.ts#L313-L325), [catalog-proxy.ts](../workers/catalog-proxy.ts#L2267-L2515), [ShareSheet.tsx](../src/components/ShareSheet.tsx#L182-L1075), [socialExport.ts](../src/lib/socialExport.ts#L269-L277)
  - **Fix:** Move published stories & screenshots to R2 with 90–365 day TTL + styled HTML 410 expiry page ("Open Loom"); disclose link lifespan in `ShareSheet`; add editable post caption, `"Copy Markdown / Embed"` button, `X_LINK_WEIGHT` (23-char) accurate counter, Mastodon instance quick-picks, and Desktop/Android NeoSpace handoff; allow approved native shell origins (`tauri.localhost`, `capacitor://localhost`) in `storyMutationAuthorized` without requiring `Sec-Fetch-Site`.
  - **Done when:** Shared links don't silently vanish after 7 days with plain-text 404s, native shells publish cleanly without `403`, and blog/social copy tools are accurate.

---

## Big Idea 3 — True Cross-Platform Data & Analytics Parity
*Close the Web/Desktop capability inversion and turn Explorer → Query → Dive → Monitor into one seamless analytical workbench.*

- [x] **3.01** `[P0 | S | Rust/DuckDB]` **Fix silent `.tsv` drop bug & cap unbounded synchronous CSV scans in `LoomDb::scan_folder`**
  - **Files:** [db.rs](../src-tauri/src/db.rs#L197-L246)
  - **Fix:** Add `"tsv"` to `probe_file` (same `read_csv_auto` branch as CSV); cap `walk_folder_files` recursion depth (8) and file count (2,000) with a truncation notice; avoid full-table `SELECT COUNT(*)` on every CSV at mount time (estimate or compute lazily on inspect).
  - **Done when:** `.tsv` files appear and open in Desktop folders, and mounting large directories completes in <1s without freezing (Cargo test).

- [x] **3.02** `[P1 | L | Desktop Parity]` **Restore Parquet, JSON/NDJSON, XLSX & SQLite support on Desktop macOS**
  - **Files:** [db.rs](../src-tauri/src/db.rs#L24-L60), [Cargo.toml](../src-tauri/Cargo.toml#L34), [webIngest.ts](../src/lib/webIngest.ts)
  - **Fix:** Upgrade `duckdb` crate to enable static `parquet`/`json` extensions (or add Rust `parquet`/`calamine`/`serde_json` loaders streaming via DuckDB `Appender`, with an immediate frontend `webIngest` fallback when DuckDB reports `NEEDS_HELPER_MSG`).
  - **Done when:** Opening `.parquet`, `.json`, `.ndjson`, and `.xlsx` files on Desktop works seamlessly instead of failing with "Open a CSV for now".

- [x] **3.03** `[P1 | S | Rust/DuckDB]` **Persist Desktop DuckDB (`loom.duckdb`) across app restarts**
  - **Files:** [db.rs](../src-tauri/src/db.rs#L173-L195), [lib.rs](../src-tauri/src/lib.rs)
  - **Fix:** Open a file-backed DuckDB in `app.path().app_data_dir()/loom.duckdb` (falling back to in-memory only on disk error), run schema-drift repair on startup, and expose a "Clear cached feed tables" action in Settings.
  - **Done when:** Collected `wiki_stream` and poll-feed histories survive macOS app restarts.

- [x] **3.04** `[P1 | L | Web SQL]` **Add on-demand browser SQL execution for Web, iOS & Android (+ `combination://` SQL)**
  - **Files:** [QueryView.tsx](../src/components/QueryView.tsx#L177-L247), [tauri.ts](../src/lib/tauri.ts#L116-L135), [CAPABILITY_MATRIX.md](./CAPABILITY_MATRIX.md)
  - **Fix:** Lazy-load `@duckdb/duckdb-wasm` in a dedicated Web Worker (zero impact on First Load JS) when users enter QueryView on non-desktop runtimes, registering the active dataset / live buffer / `combination://` snapshot as `loom_active` (and register `combination://` on desktop too).
  - **Done when:** Users on `loom.ibm.io`, iPad, and Android can execute `SELECT / WHERE / GROUP BY / JOIN` queries against loaded data and combinations.

- [ ] **3.05** `[P1 | L | Metrics UI]` **Ship Phase 4 Query Collection scope & Cross-Feed Metrics Builder UI**
  - **Files:** [metrics.ts](../src/lib/metrics.ts#L1-L266), [QueryView.tsx](../src/components/QueryView.tsx), [DATA_FEED_COLLECTIONS_PLAN.md](./DATA_FEED_COLLECTIONS_PLAN.md#L260-L291)
  - **Fix:** Add a **Metrics** builder mode in `QueryView` / Data Library over `runMetric` and `metricToSqlForSources` (pick 2+ feeds/files, aggregate per alias, canonical join grain, formula editor, live match-rate diagnostics), outputting chartable/shareable `metric://` datasets.
  - **Done when:** Users can build "FEMA declarations per 1M residents by state" in UI on web & desktop, see match rates, and chart it directly.

- [x] **3.06** `[P0 | M | Explorer]` **Fix calculated-column `"DOUBLE"` type bug & add replayable inline data-prep transforms**
  - **Files:** [ExplorerView.tsx](../src/components/ExplorerView.tsx#L524-L568), [ExplorerView.tsx](../src/components/ExplorerView.tsx#L1006-L1062)
  - **Fix:** Infer calculated-column types from evaluated values instead of hardcoding `"DOUBLE"` (`:547`); add lightweight inline prep actions (rename, cast type, drop column, fill null / trim, dedupe rows, manual unpivot) stored as a replayable per-dataset prep recipe persisted with `tablePrefsByPath`.
  - **Done when:** String/date/boolean calculated columns keep their real types, and simple column cleanup survives reload and flows into Charts/Dive.

- [x] **3.07** `[P1 | S | Explorer/Export]` **Add multi-format data export (Excel CSV, JSON, NDJSON), real Parquet row counts & `SOURCE_EXPLORE_ROWS` parity**
  - **Files:** [csvExport.ts](../src/lib/csvExport.ts#L32-L48), [ExplorerView.tsx](../src/components/ExplorerView.tsx#L895-L997), [webIngest.ts](../src/lib/webIngest.ts#L325-L336), [webStreams.ts](../src/lib/webStreams.ts#L184), [WebSessionResume.tsx](../src/components/WebSessionResume.tsx#L106)
  - **Fix:** Expose `CSV (UTF-8)`, `CSV (Excel BOM)`, `JSON`, and `NDJSON` in Explorer & Query; read real Parquet `num_rows` metadata in `parseParquetBuffer`; add a clickable cap-details popover in Explorer explaining active row/cell/byte budgets; replace hardcoded `500` snapshot defaults with `SOURCE_EXPLORE_ROWS`.
  - **Done when:** Excel opens exported UTF-8 CSVs cleanly, Parquet shows true total rows, and resumed live sessions don't silently drop to 500 rows.

- [x] **3.08** `[P0 | S | Query Editor]` **Fix `SqlEditor.tsx` Tab bug, restore SQL keyword autocomplete & fix caret `insertAtCursor`**
  - **Files:** [SqlEditor.tsx](../src/components/SqlEditor.tsx#L86-L129), [QueryView.tsx](../src/components/QueryView.tsx#L136-L141)
  - **Fix:** Remove the `Tab` `onKeyDown` hack appending spaces to the end of the query (use CodeMirror `acceptCompletion`/`indentWithTab`); merge deduplicated column/table completions *with* `@codemirror/lang-sql` keyword/DuckDB function completions instead of overriding; expose an `EditorView` ref so schema clicks insert at the active cursor.
  - **Done when:** `Tab` accepts completions/indents at cursor, SQL keywords autocomplete, and schema clicks insert at the caret.

- [x] **3.09** `[P1 | S | Query & Views]` **Add `{{param:default}}` SQL parameters, per-dataset SQL drafts, query timing & full view provenance**
  - **Files:** [QueryView.tsx](../src/components/QueryView.tsx#L95-L202), [persist.ts](../src/lib/persist.ts#L255-L319), [tableSlice.ts](../src/lib/store/tableSlice.ts#L104-L120), [querySlice.ts](../src/lib/store/querySlice.ts#L11-L55)
  - **Fix:** Parse `{{param:default}}` placeholders in `QueryView` into inline parameter inputs; keep unsaved SQL drafts per dataset and show `elapsedMs`; persist `filePath` + `fileName` on `QueryViewItem` (auto-opening the source on apply) and persist `filePath`, `sortColumn`, `sortDir`, and `querySql` on `TableViewItem`; badge charted SQL outputs with an "Edit SQL" jump-back.
  - **Done when:** Saved Query & Table views retain their file, sort, and SQL across reloads, and reusable parameterized queries run without hand-editing literals.

- [x] **3.10** `[P1 | M | Dive]` **Add Dive → Chart promotion, `"dive"` Dashboard slots & persisted Saved Dive views**
  - **Files:** [DiveView.tsx](../src/components/DiveView.tsx#L230-L435), [DiveView.tsx](../src/components/DiveView.tsx#L908-L976), [persist.ts](../src/lib/persist.ts#L323), [workspaceBackup.ts](../src/lib/workspaceBackup.ts)
  - **Fix:** Add `"Open in Chart"` in Dive (promoting 1–2D time series or grouped tables into a styled `ChartRecommendation`); add `diveViews: DiveViewItem[]` persisted in `persist.ts` + `workspaceBackup.ts`; add `"dive"` as a supported Dashboard slot type.
  - **Done when:** Any Dive investigation can be saved by name, opened directly in Chart for styling/sharing, or pinned to a Dashboard.

- [x] **3.11** `[P0 | XS | Dive→Monitor]` **Fix Dive → Monitor handoff dropping filters & mapping `p50`/`p95`/`distinct` to `"mean"`**
  - **Files:** [DiveView.tsx](../src/components/DiveView.tsx#L937-L976), [dive.ts](../src/lib/dive.ts#L48-L63)
  - **Fix:** Build a dedicated `monitorDraftFromDive(query, path, columnStats)` mapper translating `p50 → median`, `p95 → p95`, `distinct → distinct`, converting Dive's own `query.filters` (not Explorer's `tableColumnFilters`) into `MetricFilter[]`, and explicitly warning when derived columns or multi-group slices cannot map 1:1.
  - **Done when:** Clicking Monitor from a filtered `p95` Dive creates a filtered `p95` monitor draft (unit test).

- [x] **3.12** `[P1 | M | Dive]` **Add Desktop "Exact via DuckDB" mode in Dive + sampling badges & live derived-column preview**
  - **Files:** [diveSource.ts](../src/lib/diveSource.ts#L24-L92), [DiveView.tsx](../src/components/DiveView.tsx#L504-L509), [DiveView.tsx](../src/components/DiveView.tsx#L1076-L1126)
  - **Fix:** On Desktop when `totalRows > 30_000`, offer an "Exact via DuckDB" toggle running `diveToSql()` directly; prominently badge sampled `COUNT`/`SUM`/`p99` totals everywhere; add click-to-insert column/function chips and a 3-row live value preview to Dive's `DerivedRow` and Explorer's `+ Column` bar.
  - **Done when:** Large desktop files aggregate accurately via DuckDB in Dive, and derived-column expressions preview evaluated values before commit.

- [x] **3.13** `[P1 | M | Library/Joins]` **Upgrade Combinations & `My data`: catalog feeds, 2-column composite joins, Edit, Refresh & Delete**
  - **Files:** [DataCombinationBuilder.tsx](../src/components/DataCombinationBuilder.tsx#L168-L292), [DataLibraryAssets.tsx](../src/components/DataLibraryAssets.tsx#L71-L233), [DataLibraryAssets.tsx](../src/components/DataLibraryAssets.tsx#L419-L520), [dataLibraryRuntime.ts](../src/lib/dataLibraryRuntime.ts#L103-L140)
  - **Fix:** Populate `DataCombinationBuilder` with searchable `sourceCatalog()` feeds/packs; support optional 2-column composite join keys (e.g., `state` + `year`); add Edit/Duplicate/last-run match stats on saved recipes and an inline "Refresh combination" pill when viewing `combination://`; add Delete (with protection badge), Refresh, and synced timestamp to `My data` cards.
  - **Done when:** Users can join any two catalog/local datasets on `state + year`, edit saved recipes, and delete or refresh uploaded/remote files in `My data`.

- [x] **3.14** `[P1 | S | Collections/Import]` **Fix Collections chart cap/expiry surprises & expose full multi-file batch import outcomes**
  - **Files:** [DataCollections.tsx](../src/components/DataCollections.tsx#L579-L592), [dataLibrarySlice.ts](../src/lib/store/dataLibrarySlice.ts#L127-L185), [useSidebarController.ts](../src/components/sidebar/useSidebarController.ts#L198-L287), [webBatchImport.ts](../src/lib/webBatchImport.ts#L28-L40)
  - **Fix:** Replace `.slice(0, 3)` in `DataCollections` with a searchable chart picker; warn/block instead of silently dropping the 25th piece; add a grace/restore banner for expiring collections; record unsupported files in `batchSummary.skipped` and display a dismissible multi-file import outcomes panel listing every loaded, skipped, and failed file with reasons.
  - **Done when:** Any saved chart can be added to a collection, no items drop silently, and mixed batch uploads clearly report every file's outcome.

- [x] **3.15** `[P1 | M | Analytics]` **Consolidate the 3 fragmented analysis UIs & persist analysis configs in links/views**
  - **Files:** [SmartTab.tsx](../src/components/detail/SmartTab.tsx#L89-L343), [ChartAnalysisCard.tsx](../src/components/detail/ChartAnalysisCard.tsx#L160), [chartLink.ts](../src/lib/chartLink.ts#L285-L293)
  - **Fix:** Consolidate legacy `SmartTab` cards into `ChartAnalysisCard`/`AnalysisCards`, serialize `chartAnomaly`, `trend`, and `clusters` into `chartLink.ts` and `ChartViewItem`, and update UI footers so persistence claims match reality.
  - **Done when:** One unified Analyze UI governs anomaly/forecast/trend/clusters and shared links preserve active anomaly rings & trend lines.

- [x] **3.16** `[P1 | M | Analytics]` **Upgrade forecasting & benchmarking: regularize irregular dates, plot on area/bar/scatter, scatter `R²` & calendar YoY/MoM**
  - **Files:** [chartAnalysis.ts](../src/lib/chartAnalysis.ts#L230-L255), [ChartAnalysisCard.tsx](../src/components/detail/ChartAnalysisCard.tsx#L142-L159), [SmartTab.tsx](../src/components/detail/SmartTab.tsx#L55-L183), [ChartPanelEncoding.tsx](../src/components/detail/chartPanel/ChartPanelEncoding.tsx#L842-L856)
  - **Fix:** Add an optional resample/regularize step (`daily | weekly | monthly`) in `chartForecast` so market/sensor gaps don't fail forecasting; allow plotting forecasts on `area`/`bar`/`scatter`; display `r`/`R²`/slope on `scatter` charts (not just `line`) with optional per-series regression; extend `comparePrevious` to `"off" | "half" | "yoy" | "mom" | "wow"`.
  - **Done when:** Weekday-only financial series forecast cleanly, scatter trends show `R²`, and temporal charts support true YoY/MoM overlays.

- [x] **3.17** `[P2 | M | Chart Reading]` **Expand "At a glance" (`ChartReading`) beyond 7 kinds + add facet & comparison summaries**
  - **Files:** [chartReading.ts](../src/lib/chartReading.ts#L26-L128), [ChartReading.tsx](../src/components/ChartReading.tsx)
  - **Fix:** Add reading builders for `lollipop`, `dumbbell`, `slope`, `waterfall`, `pareto`, `funnel`, `treemap`, `heatmap`, `pyramid`, and `dataCube`; support facet summaries ("Top/bottom facet") and `comparePrevious` Δ% readouts; add top-3 concentration share and overall slope/CAGR on bar/line readings.
  - **Done when:** At least 17 core chart kinds plus faceted/comparison charts produce accurate, pinnable At a glance cards.

- [ ] **3.18** `[P1 | M | Monitor]` **Expand Monitor sources (files, URLs, SQL) + multi-channel webhook routing & dry-run tests**
  - **Files:** [MonitorView.tsx](../src/components/MonitorView.tsx#L177-L180), [ConnectPanel.tsx](../src/components/monitor/ConnectPanel.tsx#L96-L177), [MonitorEditor.tsx](../src/components/monitor/MonitorEditor.tsx#L457-L492), [cloudSync.ts](../src/lib/monitoring/cloudSync.ts#L36-L75)
  - **Fix:** Extend `MetricSpec` with `sourceType?: "feed" | "file" | "url" | "sql"` for in-app monitoring of local files, remote CSVs, and desktop SQL; upgrade single device webhook to named multi-channel configs (`channels: CloudChannel[]`) with per-monitor routing; add `"Test system notification"` in `ConnectPanel` and `"Run test check"` dry-run in `MonitorEditor`.
  - **Done when:** Setting Slack doesn't overwrite ntfy, desktop users can monitor local CSVs/SQL, and users can test OS notifications and checks before saving.

- [ ] **3.19** `[P1 | M | Monitor]` **Upgrade Monitor triage (bulk actions, Snooze, Undo), compound scorecards & resilient cloud sync**
  - **Files:** [MonitorView.tsx](../src/components/MonitorView.tsx#L71-L437), [monitorSlice.ts](../src/lib/store/monitorSlice.ts#L144-L154), [MonitorRunner.tsx](../src/components/MonitorRunner.tsx#L41-L59), [MonitorEditor.tsx](../src/components/monitor/MonitorEditor.tsx#L442-L497)
  - **Fix:** Add bulk Acknowledge/Expected, quick Snooze (`1h/6h/24h`), history search/filter/pagination, and Undo toast on `reviewAlert` (reverting auto-learned `ExpectedWindow`s); add scorecard Pause/Rename/Export + optional `allOf`/`anyOf` composite rules; show inline 15-min clamp note when `Always on` is enabled, persistent Cloud Sync status + Retry button, and exportable/transferable device pairing token.
  - **Done when:** Noisy alerts can be snoozed or bulk-triaged with undo, scorecards act as real units, and always-on sync errors or token loss are visible and recoverable.

- [x] **3.20** `[P0 | M | Persistence]` **Fix `webFileStore.ts` double-read bug, add Storage Manager, upgrade `workspaceBackup` v2 & cross-tab sync**
  - **Files:** [webFileStore.ts](../src/lib/webFileStore.ts#L211-L378), [workspaceBackup.ts](../src/lib/workspaceBackup.ts#L46-L370), [WorkspaceBackupControls.tsx](../src/components/WorkspaceBackupControls.tsx#L82-L122), [HydrateStore.tsx](../src/components/HydrateStore.tsx#L107-L139), [SettingsTab.tsx](../src/components/detail/SettingsTab.tsx#L218-L241)
  - **Fix:** Actually populate `stagedHydrationPayloads` in `loadWebFileIndex()` (or split IDB `meta` vs `payloads` stores) and surface `QuotaExceededError` via toast; add a Storage Usage & per-file IDB cache manager in Settings; bump `workspaceBackup` to v2 (adding Monitors, App Settings, Dive views, pre-import Merge/Replace dry-run modal reporting skipped/cap-dropped items, and refreshing live `tablePrefs`); reconcile `storage` events across tabs for views, dashboards, snippets, and monitors.
  - **Done when:** Startup reads IDB once (not twice), users see exact storage footprint & backup diffs, and two open tabs never clobber dashboards or monitors.

---

## Big Idea 4 — AI-Native & Agent-Connected Loom
*Unlock any local or cloud LLM inside Loom and evolve Loom's MCP server into a live 64-feed visual gateway for AI agents.*

- [x] **4.01** `[P1 | M | AI Core]` **Refactor `ollama.ts` into provider-agnostic `aiProvider.ts` (Ollama, OpenAI-compat, Anthropic/Gemini BYOK)**
  - **Files:** [ollama.ts](../src/lib/ollama.ts#L1-L336), [SettingsTab.tsx](../src/components/detail/SettingsTab.tsx#L250-L335)
  - **Fix:** Support selectable providers: (1) Ollama native, (2) OpenAI-compatible (`/v1/chat/completions` + optional Bearer key — works with LM Studio, llama.cpp, OpenAI, OpenRouter, Groq), (3) Anthropic/Gemini BYOK (stored optionally in `sessionStorage` or `localStorage` with clear privacy note).
  - **Done when:** Web and desktop users can connect LM Studio, llama.cpp, OpenAI, Gemini, or Claude without hitting local Ollama CORS walls.

- [x] **4.02** `[P0 | XS | AI/SQL]` **Fix `CommandPalette` NL-to-SQL bug passing filename instead of `loom_active` / source table**
  - **Files:** [CommandPalette.tsx](../src/components/CommandPalette.tsx#L225-L248), [QueryView.tsx](../src/components/QueryView.tsx#L90-L95)
  - **Fix:** Extract shared `activeSqlTableName(filePath)` used by both `QueryView` and `CommandPalette`, and pass AI-generated SQL through `validateQuery()` before populating the editor.
  - **Done when:** Running NL-to-SQL from `⌘K` generates valid SQL referencing `loom_active`, `wiki_stream`, or the active feed table name.

- [x] **4.03** `[P1 | S | AI Core]` **Enable structured JSON mode, abortable requests & connection/model tester in AI settings**
  - **Files:** [ollama.ts](../src/lib/ollama.ts#L231-L336), [SettingsTab.tsx](../src/components/detail/SettingsTab.tsx#L250-L335)
  - **Fix:** Send structured JSON mode (`format: "json"` / `response_format: { type: "json_object" }`), pass `AbortSignal` with a visible Cancel button + status indicator during generation, and add a `"Test connection"` button in Settings reporting latency and available models.
  - **Done when:** Small local models stop failing with `bad_json` on markdown fences and long AI requests can be cancelled cleanly.

- [x] **4.04** `[P1 | S | AI/SQL]` **Add one-click `"Fix SQL with AI"` recovery beside `queryError` in `QueryView`**
  - **Files:** [QueryView.tsx](../src/components/QueryView.tsx), [ollama.ts](../src/lib/ollama.ts)
  - **Fix:** When DuckDB returns an error and an AI provider is configured, offer a `"Fix with AI"` button that sends the failing SQL, exact DuckDB error message, and schema to return a corrected query preview.
  - **Done when:** Syntax or column-type errors in QueryView can be repaired in one click.

- [x] **4.05** `[P1 | M | AI/Dive]` **Add NL-to-Dive (`generateDiveFromAi`) & upgrade local heuristic parser for Web/Mobile**
  - **Files:** [QueryView.tsx](../src/components/QueryView.tsx#L422-L447), [DiveView.tsx](../src/components/DiveView.tsx), [dive.ts](../src/lib/dive.ts)
  - **Fix:** Add an AI translator that maps plain English directly into a validated `DiveQuery` (time window, filters, groupBy, metrics, compare), and upgrade the non-AI local heuristic to parse equality/numeric/time filters and offer `"Open in Dive"` on web/mobile.
  - **Done when:** Asking `"top 10 cities by p95 AQI over the last 7 days"` opens a populated Dive view on web, mobile, and desktop.

- [x] **4.06** `[P1 | S | AI Storytelling]` **Add grounded AI Chart Narrator (headline, takeaway & anomaly explainer)**
  - **Files:** [ChartReading.tsx](../src/components/ChartReading.tsx), [ShareSheet.tsx](../src/components/ShareSheet.tsx), [chartAnalysis.ts](../src/lib/chartAnalysis.ts)
  - **Fix:** Add an opt-in `"Draft headline & takeaway"` action fed strictly with exact `ChartReading` + `chartAnalysis` computed statistics (never raw guesses) to draft chart titles, ShareSheet captions, and Dashboard slot takeaways.
  - **Done when:** Authors can generate grounded, editable editorial headlines/takeaways in one click with undo.

- [x] **4.07** `[P1 | S | AI Charting]` **Add `"Ask your data"` natural-language chart prompt in `ChartView` & `CommandPalette`**
  - **Files:** [useChartSuggestionHandlers.ts](../src/components/chartView/useChartSuggestionHandlers.ts), [CommandPalette.tsx](../src/components/CommandPalette.tsx)
  - **Fix:** Surface a lightweight prompt input (`"Show revenue vs margin by region as a bubble chart"`) that feeds the configured AI provider (or local column-matching fallback) to generate and apply a `ChartRecommendation` as one undoable step.
  - **Done when:** Users can describe a chart in natural language and see it applied immediately with `⌘Z` undo.

- [x] **4.08** `[P2 | S | AI Monitor]` **Add AI Monitor Rule Assistant in `QuickWatch`**
  - **Files:** [QuickWatch.tsx](../src/components/monitor/QuickWatch.tsx), [MonitorEditor.tsx](../src/components/monitor/MonitorEditor.tsx)
  - **Fix:** Let users describe an alert in plain English (`"Notify me when magnitude > 6 in California so I check USGS"`), translating it into a validated `MonitorDraft` (feed, metric, filter, rule, decision text) previewed immediately on `MonitorPreviewChart`.
  - **Done when:** Plain-English monitor descriptions pre-fill QuickWatch with live simulated alert markers.

- [x] **4.09** `[P2 | S | AI Data Prep]` **Add AI Derived-Column (`diveExpr`) & Join-Key Suggester**
  - **Files:** [DiveView.tsx](../src/components/DiveView.tsx#L1076-L1126), [ExplorerView.tsx](../src/components/ExplorerView.tsx#L1029-L1062), [DataCombinationBuilder.tsx](../src/components/DataCombinationBuilder.tsx)
  - **Fix:** Add a `"Write formula from description"` trigger in the derived-column editor (validated against `parseDiveExpr` + previewed on 3 rows) and automatic join-key rationale hints in `DataCombinationBuilder`.
  - **Done when:** Users can type `"ratio of debt to income in percent"` and get a syntax-verified `diveExpr` formula with live preview.

- [x] **4.10** `[P1 | M | MCP]` **Expose Loom's 64 Live Feeds as MCP tools & resources**
  - **Files:** [mcp/src/index.ts](../mcp/src/index.ts#L127-L291), [mcp/src/tools.ts](../mcp/src/tools.ts)
  - **Fix:** Add `list_live_feeds` (filterable by topic/geo), `query_live_feed` (fetches `/api/source/<kind>`, supports filter/sort/top-N/summary), and MCP Resource template `loom://feeds/<kind>`.
  - **Done when:** Claude, ChatGPT, and Cursor agents can inspect and chart live earthquakes, flights, weather, and USAFacts feeds directly through Loom MCP.

- [x] **4.11** `[P2 | M | MCP]` **Expose Open Data Catalog Search (`search_open_data`) in MCP**
  - **Files:** [mcp/src/index.ts](../mcp/src/index.ts), [publicCatalogs.ts](../src/lib/publicCatalogs.ts), [curatedPacks.ts](../src/lib/curatedPacks.ts)
  - **Fix:** Add a `search_open_data` tool querying curated packs, TidyTuesday, Socrata, and Data.gov/UK (with dataset metadata and direct Loom open URLs).
  - **Done when:** AI agents can search public datasets and hand users a direct Loom chart link.

- [x] **4.12** `[P1 | M | MCP]` **Upgrade MCP `build_chart` & `open_loom` to return rendered SVG + stateful `#chart=` deep links**
  - **Files:** [mcp/src/tools.ts](../mcp/src/tools.ts#L196-L232), [mcp/src/index.ts](../mcp/src/index.ts#L261-L289)
  - **Fix:** Compile portable specs to SVG (or publish a preview via `/api/stories`) returning an MCP visual output block alongside a stateful `#chart=...` deep link that opens Loom pre-loaded with the exact chart and encoding instead of bare `https://loom.ibm.io/`.
  - **Done when:** Non-ChatGPT MCP clients (Claude Desktop, Cursor) receive both a viewable chart artifact and a 1-click stateful Loom URL.

- [x] **4.13** `[P2 | S | MCP]` **Add `whats_interesting` MCP tool surfacing top live-feed signals**
  - **Files:** [mcp/src/index.ts](../mcp/src/index.ts), [discoverHooks.ts](../src/lib/discoverHooks.ts)
  - **Fix:** Expose a read-only MCP tool that pulls healthy cached feeds (or a pre-computed Worker summary) and returns top signal-scored findings with Loom chart links.
  - **Done when:** Agents can answer "What's interesting in global live data right now?" with grounded Loom charts.

- [x] **4.14** `[P1 | S | MCP Ops]` **Bind custom domain `mcp.loom.ibm.io` & replace in-memory `mcpRateBuckets` with Cloudflare Rate Limiting**
  - **Files:** [mcp/wrangler.jsonc](../mcp/wrangler.jsonc#L1-L18), [mcp/src/index.ts](../mcp/src/index.ts#L295-L364), [mcp/README.md](../mcp/README.md#L6-L8)
  - **Fix:** Add custom domain route `mcp.loom.ibm.io` before external plugin directories lock in `mhsenkow.workers.dev`; replace isolate-local `mcpRateBuckets` `Map` with Cloudflare's native Rate Limiting binding.
  - **Done when:** MCP serves on `mcp.loom.ibm.io/mcp` with distributed edge rate limiting.

- [x] **4.15** `[P1 | S | MCP Security]` **Harden MCP `/preview` CSP (remove `'unsafe-inline'`) & add `mcp/src` to ESLint**
  - **Files:** [mcp/src/index.ts](../mcp/src/index.ts#L18-L82), [mcp/src/index.ts](../mcp/src/index.ts#L390-L409), [package.json](../package.json#L25)
  - **Fix:** Deliver `/preview` seed JSON inside `<script type="application/json" id="seed">` read by an external script so `'unsafe-inline'` can be removed from `/preview` CSP; add `mcp/src/env.d.ts` for `*.html` text modules (deleting all 5 `@ts-expect-error`s) and include `mcp/src` in `npm run lint`.
  - **Done when:** `mcp/src` lints with zero warnings/suppressions and `/preview` enforces strict `script-src 'self'`.

- [ ] **4.16** `[P2 | M | Pass IV Finish]` **Close remaining Pass IV stretch items (NWS centroids, EONET trails, entity hover, stand-in MCP seed)**
  - **Files:** [PASS_IV.md](./PASS_IV.md#L16-L103), [sourceParsers.ts](../src/lib/sourceParsers.ts), [sourceStory.ts](../src/lib/recs/sourceStory.ts), [ChartStage.tsx](../src/components/chartView/ChartStage.tsx)
  - **Fix:** Finish open Pass IV items: compute NWS polygon centroids (+ bump `SOURCE_CACHE_KIND_REV`) and severity×area fallback, add EONET trail recipe, wire Discover entity highlight into `ChartStage` hover, align Digest resting helper with Discover, add `VoteControl` a11y DOM test, and add a stand-in MCP demo seed showing limitation text.
  - **Done when:** Every remaining open box in `docs/PASS_IV.md` is ticked with passing tests.

- [x] **4.17** `[P2 | S | Signals]` **Wire `seriesSignals.ts` (`trendCrossing`, `extremeSince`, `recentAnomaly`) across all time-series hooks**
  - **Files:** [discoverHooks.ts](../src/lib/discoverHooks.ts), [seriesSignals.ts](../src/lib/seriesSignals.ts)
  - **Fix:** Apply `extremeSince`, `recentAnomaly`, and threshold-crossing forecasts (`trendCrossing`) to `climate`, `debt`, `ukcarbon`, `fx`, `spaceweather`, and `usafacts_state_jobs` hooks (e.g., "Debt on pace to cross \$40T by …"), formatting all values via `formatDiscoverValue`.
  - **Done when:** Non-USAFacts feeds automatically surface threshold-crossing and record-since headlines with unit tests.

- [x] **4.18** `[P2 | S | Discover Search]` **Upgrade Discover & Catalog search with synonym/topic/unit matching & query suggestions**
  - **Files:** [sourceCatalog.ts](../src/lib/sourceCatalog.ts), [Onboarding.tsx](../src/components/Onboarding.tsx), [FeedBrowser.tsx](../src/components/sidebar/FeedBrowser.tsx)
  - **Fix:** Add lightweight semantic synonym/alias expansion (e.g. `"inflation" → cpi/usafacts_nation`, `"quakes" → usgs`, `"flights" → opensky`, `"housing" → houston/starts/rent`) and match column display labels & units during Discover and Data Library search.
  - **Done when:** Natural search terms find relevant feeds and stories even when the exact column/source title differs.

- [x] **4.19** `[P2 | S | Chart QA]` **Add one-click Chart Critique & Accessibility Checker in `ChartPanelTab`**
  - **Files:** [chartSupport.ts](../src/lib/chartSupport.ts), [wcagColor.ts](../src/lib/wcagColor.ts), [ChartPanelTab.tsx](../src/components/detail/ChartPanelTab.tsx)
  - **Fix:** Build a deterministic `auditChartDesign(chart, stats, visualOverrides, theme)` checker flagging truncated bar baselines, >12 color categories, low WCAG contrast custom palettes, heavy-tail skew needing log scale, or missing units — with one-click `"Fix"` buttons (and optional AI narrative polish).
  - **Done when:** Authors can run a 1-click quality/accessibility check on any chart and apply fixes with undo.

- [x] **4.20** `[P2 | XS | AI Ergonomics]` **Add reusable Saved AI Prompt Library (backed up cleanly without API keys)**
  - **Files:** [workspaceBackup.ts](../src/lib/workspaceBackup.ts), [QueryView.tsx](../src/components/QueryView.tsx), [SettingsTab.tsx](../src/components/detail/SettingsTab.tsx)
  - **Fix:** Let users save favorite plain-English prompt templates (for SQL, Dive, chart ideas, or editorial style) locally and include them in `workspaceBackup` v2 while strictly excluding all API keys/tokens.
  - **Done when:** Prompt templates persist across reloads and backups with a unit test confirming zero secrets ever enter backup JSON.

---

## Big Idea 5 — Lean, Resilient & Scalable Foundation
*Eliminate massive maintenance duplication, remove Worker/KV scaling ceilings, harden security & dependencies, and clean up architectural hotspots.*

- [ ] **5.01** `[P1 | L | Architecture]` **Collapse ~17,300 LOC of duplicated Rust/Worker feed plumbing**
  - **Files:** [sources.rs](../src-tauri/src/sources.rs), [sources_extra.rs](../src-tauri/src/sources_extra.rs), [sourceRegistry.ts](../src/lib/sourceRegistry.ts)
  - **Fix:** Route Desktop poll feeds through `https://loom.ibm.io/api/source/<kind>` (normalized columnar JSON + edge cache, already proven for `bluesky`/`bgp`/`pokemon`/`met`) by default, keeping direct Rust fetchers only where local access is strictly needed; drive Rust table DDL/ingest from a shared JSON manifest generated from `sourceRegistry.ts`.
  - **Done when:** Adding or updating a poll feed happens in one TypeScript place instead of both Rust and Worker, cutting `sources*.rs` by >70%.

- [ ] **5.02** `[P1 | M | Worker]` **Split 2,900-line `workers/catalog-proxy.ts` monolith & pre-aggregate heavy fan-out feeds**
  - **Files:** [catalog-proxy.ts](../workers/catalog-proxy.ts#L1-L2900), [wrangler.jsonc](../wrangler.jsonc)
  - **Fix:** Decompose `catalog-proxy.ts` into domain route modules (`workers/routes/{sources,stories,monitors,catalog,feedback,social}.ts`); pre-refresh heavy multi-subrequest feeds (`usafacts_*`, `world_bank`, `bikeshare`, `pokemon`, `fema`) via scheduled cron into R2/KV so user requests spend 0 upstream subrequests and stay far under Cloudflare's 50-subrequest cap.
  - **Done when:** `catalog-proxy.ts` is a thin (<250-line) router and heavy feeds serve from durable cache even on `*.workers.dev` previews.

- [ ] **5.03** `[P0 | L | Worker Scale]` **Break the single `LOOM_STORIES` KV 1,000 writes/day ceiling**
  - **Files:** [wrangler.jsonc](../wrangler.jsonc#L13-L19), [catalog-proxy.ts](../workers/catalog-proxy.ts#L436-L477), [monitorCron.ts](../workers/monitorCron.ts)
  - **Fix:** Move rate limiting (`rl:*`) off KV onto Cloudflare's native Rate Limiting binding; move monitor bundles (`mon:*`) to a SQLite Durable Object (or D1); move published story payloads & screenshots to **R2**.
  - **Done when:** 100+ always-on monitor devices and story publishes run without approaching KV write limits or interfering with feed health.

- [x] **5.04** `[P0 | M | Monitor Cron]` **Fix `workers/monitorCron.ts` device starvation & sequential 8s webhook-timeout DoS**
  - **Files:** [monitorCron.ts](../workers/monitorCron.ts#L166-L274)
  - **Fix:** Persist the KV list cursor across cron ticks (or schedule per-device via DO Alarms / Cloudflare Queues so high-hash devices never starve past 250 devices / 20s); evaluate devices with bounded concurrency (`p-limit`) and dispatch webhooks via `ctx.waitUntil` or a Queue with a 3s timeout.
  - **Done when:** 3 slow webhook endpoints cannot stall the cron tick, and every device gets fair evaluation order (unit test with simulated cursor & slow webhook).

- [x] **5.05** `[P0 | XS | Security]` **Fix missing security headers & report-only `'unsafe-eval'` CSP on root app shell `/`**
  - **Files:** [public/_headers](../public/_headers#L20-L27), [wrangler.jsonc](../wrangler.jsonc#L11), [securityHeaders.ts](../src/lib/securityHeaders.ts#L5-L30)
  - **Fix:** Add all `BASELINE_SECURITY_HEADERS` (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and an enforcing `Content-Security-Policy` (dropping `'unsafe-eval'`) to `public/_headers` matching `securityHeaders.ts`, plus a CI test verifying parity.
  - **Done when:** `GET /` serves enforcing CSP and full baseline security headers directly from Cloudflare Assets.

- [x] **5.06** `[P0 | M | Security]` **Harden Worker & Desktop security boundaries (timing-safe auth, SSRF, DuckDB sandbox, HTML sanitize)**
  - **Files:** [sql_policy.rs](../src-tauri/src/sql_policy.rs#L92-L109), [commands.rs](../src-tauri/src/commands.rs#L277-L320), [catalog-proxy.ts](../workers/catalog-proxy.ts#L291-L325), [monitorCron.ts](../workers/monitorCron.ts#L116-L128), [socialRoutes.ts](../workers/socialRoutes.ts#L144)
  - **Fix:** (1) Use SHA-256 + `crypto.subtle.timingSafeEqual` for all admin bearer checks; (2) deprecate arbitrary client `payload.html` regex sanitization in favor of `renderStructuredStoryHtml` only; (3) restrict `ntfy` webhooks to `ntfy.sh` (or explicit verified host) and add challenge/strict rate caps on generic JSON webhooks; (4) check paren balance on `SpanKind::Code` only in `sql_policy.rs` and apply `SET enable_external_access = false` on cloned user-query connections; (5) add private-IP SSRF guard and eliminate double-`unique_csv_path` TOCTOU race in desktop `save_csv_to_folder`.
  - **Done when:** All 5 security hardenings have targeted unit/Cargo tests passing.

- [x] **5.07** `[P0 | S | Desktop Feedback]` **Stop desktop feedback from committing binary PNGs to `main` via GitHub Contents API**
  - **Files:** [commands.rs](../src-tauri/src/commands.rs#L942-L990)
  - **Fix:** Route desktop feedback + screenshots through the Worker's `POST /api/feedback` (storing images in R2) and delete `upload_feedback_screenshot` so desktop never needs `contents:write` or bloats git history.
  - **Done when:** Desktop feedback creates a clean GitHub issue via Worker without touching repo files.

- [ ] **5.08** `[P1 | M | Social Scale]` **Add `SocialHub` moderation queue, Turnstile enforcement, debounced summaries & row pruning**
  - **Files:** [socialStore.ts](../workers/socialStore.ts#L140-L364), [socialRoutes.ts](../workers/socialRoutes.ts#L141-L152)
  - **Fix:** Add authenticated `GET /api/social/moderate/queue` listing reported/flagged comments; enforce Turnstile on comments/reports in production; replace per-vote `cachedSummary = null` invalidation with a 30s dirty-flag refresh; add retention pruning on old `items`/`votes`/`comments`/`reports`.
  - **Done when:** Moderators can inspect reported items via API, vote bursts don't trigger full SQLite table scans, and DO storage stays bounded.

- [x] **5.09** `[P0 | M | Dependencies]` **Replace abandoned `xlsx@0.18.5` (High CVEs) & add `npm audit` to CI**
  - **Files:** [package.json](../package.json#L103), [webIngest.ts](../src/lib/webIngest.ts#L381-L412), [.github/workflows/ci.yml](../.github/workflows/ci.yml)
  - **Fix:** Migrate `.xlsx` parsing off `xlsx@0.18.5` (Prototype Pollution CVE-2023-30533, ReDoS CVE-2024-22363) to `read-excel-file`, `exceljs`, or a minimal `fflate`+XML reader; add `npm audit --omit=dev --audit-level=high` to CI.
  - **Done when:** `xlsx@0.18.5` is removed, `.xlsx` multi-sheet tests pass, and `npm audit --omit=dev --audit-level=high` exits 0.

- [x] **5.10** `[P1 | S | Code Quality]` **Burn down 35 ESLint warnings, lock `--max-warnings=0`, align `eslint-config-next` & promote a11y/store rules**
  - **Files:** [package.json](../package.json#L25), [eslint.config.mjs](../eslint.config.mjs#L20-L48), [FeedBrowser.tsx](../src/components/sidebar/FeedBrowser.tsx#L609)
  - **Fix:** Fix all 35 remaining ESLint warnings, set `--max-warnings=0` in `package.json` (matching `docs/NEXT_STEPS.md`), align `eslint-config-next` version with `next`, and promote `no-restricted-syntax` (`useLoomStore()` whole-store subscriptions) and `jsx-a11y/*` to `"error"`.
  - **Done when:** `npm run lint` passes with `--max-warnings=0` and zero warnings.

- [x] **5.11** `[P1 | XS | Bundle Perf]` **Stop eagerly bundling 115 KB `changelog.ts` into core client chunks**
  - **Files:** [changelog.ts](../src/lib/changelog.ts), [ErrorBoundary.tsx](../src/components/ErrorBoundary.tsx#L9), [CommandPalette.tsx](../src/components/CommandPalette.tsx#L42), [SettingsTab.tsx](../src/components/detail/SettingsTab.tsx#L20), [WhatsNew.tsx](../src/components/WhatsNew.tsx#L21)
  - **Fix:** Re-point `ErrorBoundary`, `CommandPalette`, and `SettingsTab` to `appEvents.ts` (exporting only a tiny `LATEST_RELEASE_ID` constant) and dynamically `import("@/lib/changelog")` strictly inside `WhatsNew` when opened.
  - **Done when:** `changelog.ts` is absent from initial route chunks and First Load JS drops measurably in `npm run bundle-budget`.

- [ ] **5.12** `[P2 | M | CSS/Font Perf]` **Split 200 KB render-blocking CSS (`fonts.css` 80 KB + `globals.css` 120 KB)**
  - **Files:** [layout.tsx](../src/app/layout.tsx#L9-L10), [fonts.css](../src/styles/fonts.css), [globals.css](../src/styles/globals.css)
  - **Fix:** Keep only default `Inter` latin `@font-face` rules in initial `fonts.css` and dynamically inject `/fonts/<family>.css` when a user picks another typeface or opens the font specimen browser; split `globals.css` into core layout vs lazy theme stylesheets.
  - **Done when:** Initial render-blocking CSS drops >50% while all 16 bundled fonts and 10 themes continue to work offline.

- [ ] **5.13** `[P1 | M | Type Safety]` **Eliminate `ChartViewRuntime = Record<string, any>` & clean up `useChartPaint.ts` 52-dep effect**
  - **Files:** [chartViewRuntime.ts](../src/components/chartView/chartViewRuntime.ts#L3), [useChartViewCore.tsx](../src/components/chartView/useChartViewCore.tsx), [ChartStage.tsx](../src/components/chartView/ChartStage.tsx), [useChartPaint.ts](../src/components/chartView/useChartPaint.ts#L166-L236)
  - **Fix:** Replace `Record<string, any>` with a concrete typed interface grouped into 4–5 cohesive sub-objects (`stage`, `gpu`, `interactions`, `overlays`, `cube`); split `ChartStage.tsx` into `StageCanvasStack`, `StageOverlays`, `StageStatusBar`, and `StageDataTable`; simplify `useChartPaint` dependencies and remove `exhaustive-deps` suppression.
  - **Done when:** Renaming any field in `useChartViewCore` triggers a `tsc` compile error immediately.

- [ ] **5.14** `[P2 | M | Maintainability]` **Decompose 4,953-LOC `ChartPanel` & 106-prop `ChartPanelEncoding.tsx` via `CHART_EXTRA_SPECS`**
  - **Files:** [ChartPanelEncoding.tsx](../src/components/detail/chartPanel/ChartPanelEncoding.tsx#L55-L183), [ChartPanelTab.tsx](../src/components/detail/ChartPanelTab.tsx#L213-L524)
  - **Fix:** Create a single schema-driven `CHART_EXTRA_SPECS` metadata map driving `extraFromChart`, `extrasForKind`, and `chartLink.ts`, and split `ChartPanelEncoding` into slice-connected sub-cards (`PrimaryChannelsCard`, `SeriesToolsCard`, `TooltipConfigCard`, `RefLinesCard`, `VegaSpecCard`).
  - **Done when:** `ChartPanelEncoding` drops below 20 props and adding a new encoding extra requires editing 1 spec entry instead of 7 files.

- [ ] **5.15** `[P2 | M | Maintainability]` **Decompose 1,274-LOC `paintActiveChart.ts` & extract single shared `computeStageLayout()`**
  - **Files:** [paintActiveChart.ts](../src/components/chartView/paintActiveChart.ts#L1-L1274), [useAxesOverlay.ts](../src/components/chartView/useAxesOverlay.ts), [useChartExport.ts](../src/components/chartView/useChartExport.ts)
  - **Fix:** Extract a single pure `computeStageLayout()` shared across `paintActiveChart`, `useAxesOverlay`, `useGpuRenderers`, and `useChartExport`; replace the 28-branch paint switch with a typed `ChartKind` renderer registry; pass `columnStats`/`sourceKind` explicitly instead of calling `useLoomStore.getState()` mid-paint (`:456`).
  - **Done when:** Layout padding/footnote geometry is computed in one place and `paintActiveChart` contains zero direct store reads.

- [ ] **5.16** `[P2 | S | Store Architecture]` **Clean up Zustand `store/index.ts` `as never` slice wiring & module-global mutable state**
  - **Files:** [store/index.ts](../src/lib/store/index.ts#L19-L30), [store/types.ts](../src/lib/store/types.ts), [chartSlice.ts](../src/lib/store/chartSlice.ts#L76-L88), [socialSlice.ts](../src/lib/store/socialSlice.ts#L68-L78)
  - **Fix:** Wire slices with Zustand's standard `StateCreator<LoomState, [], [], Slice>` without `as unknown as LoomState` / `undefined as never`; co-locate slice types with each slice file; move module-level mutable tokens/maps (`deepScanGeneration`, `voteFlow`, `summaryInflight`) into store-scoped controller state so tests stay isolated.
  - **Done when:** Zero `as never` casts remain in `store/index.ts` and parallel tests cannot leak `socialSlice`/`chartSlice` state.

- [x] **5.17** `[P1 | S | Platform Hygiene]` **Resolve conflicting iOS shell ownership, clean desktop CSP & sync stale docs (`70` → `82` chart kinds)**
  - **Files:** [AGENTS.md](../AGENTS.md#L62), [NEXT_STEPS.md](./NEXT_STEPS.md#L20), [tauri.conf.json](../src-tauri/tauri.conf.json#L25), [README.md](../README.md)
  - **Fix:** Officially retire the unused iOS shell (aligning `AGENTS.md`, `NEXT_STEPS.md`, and `MOBILE_IOS.md` on one App Store owner), strip personal dev origin `bruh.mhsenkow.workers.dev` from `tauri.conf.json` CSP, add a CI guard verifying `keystore.properties`/`*.mobileprovision` stay gitignored, and update docs reflecting all 82 chart kinds.
  - **Done when:** One canonical iOS build path is documented, desktop CSP contains only production origins, and docs match the 82-kind catalog.

- [x] **5.18** `[P2 | S | PWA & Deep Links]` **Complete PWA offline routing, cap `loom-share-v1`, expand `manifest.webmanifest` & add Universal/App Links**
  - **Files:** [sw.js](../public/sw.js#L110-L149), [manifest.webmanifest](../public/manifest.webmanifest#L31-L41)
  - **Fix:** Serve cached `/` for all offline SPA routes (excluding `/api/`, `/s/`, `/plot/`, `/w/`); enforce size cap + post-ingest cleanup on `loom-share-v1`; expand `share_target.accept` to include `.tsv`, `.parquet`, `.xlsx`, `.ndjson` and add PWA `shortcuts` + `file_handlers`; add `public/.well-known/apple-app-site-association` and `assetlinks.json` for native deep links.
  - **Done when:** Offline reloads work on any SPA path, OS Share Sheets accept all 6 Loom formats, and mobile links open the installed native app.

- [x] **5.19** `[P0 | S | Observability]` **Log Worker `requestId` errors, add opt-in client crash reporting & alert on nightly `feed-health.yml` failures**
  - **Files:** [catalog-proxy.ts](../workers/catalog-proxy.ts#L2865-L2867), [ErrorBoundary.tsx](../src/components/ErrorBoundary.tsx#L27-L60), [feed-health.yml](../.github/workflows/feed-health.yml#L1-L27)
  - **Fix:** Log structured `{ event: "worker_error", requestId, path, err, stack }` in `catalog-proxy.ts:2865` instead of discarding the caught error; add an opt-in, privacy-safe crash beacon in `ErrorBoundary` (no dataset rows); add an automatic GitHub issue create/update step when nightly `feed-health.yml` fails.
  - **Done when:** Every 502 `requestId` maps to a real stack trace in Cloudflare logs, and broken feeds trigger automatic triage notifications.

- [x] **5.20** `[P1 | M | CI & Releases]` **Raise coverage floor (30% → 60%), expand Playwright matrix & sign/notarize universal macOS releases**
  - **Files:** [vitest.config.ts](../vitest.config.ts#L13-L19), [ci.yml](../.github/workflows/ci.yml#L98-L154), [release-tauri.yml](../.github/workflows/release-tauri.yml#L19-L64)
  - **Fix:** Raise Vitest coverage thresholds incrementally (30% → 55% → 65%) and include `src/components/**` + `mcp/src/**`; add Chromium and `test:mobile` Playwright jobs to `ci.yml`; configure Apple Developer ID signing + notarization secrets and universal (`universal-apple-darwin`) build in `release-tauri.yml`.
  - **Done when:** CI catches component/Chromium/mobile regressions automatically and tagged macOS releases open without Gatekeeper "Open Anyway" warnings.
