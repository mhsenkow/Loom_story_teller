# Holistic Pass IV — systemic product fixes

**Current pointer:** [NEXT_STEPS.md](NEXT_STEPS.md). Tick open stretch / deferred boxes here; summarize landings on NEXT_STEPS. Do not reopen closed IV-1…IV-6 batches without Done-when evidence.

**Living planning docs:** [NEXT_STEPS.md](NEXT_STEPS.md) (current pointer) · [PASS_IV.md](PASS_IV.md) (this checklist) · [PARSER_COVERAGE_INVENTORY.md](PARSER_COVERAGE_INVENTORY.md) (parser / fixture map; FEMA subrequest note for #34)

Work plan after Wave A (quality/ops) and Wave B (architecture). Each item names the change and when it is done. Tick boxes as they land; run `make check` after each batch.

**Batches:** IV-1 Discover · IV-2 SpecParity · IV-3 Encoding/Visual · IV-4 Feeds · IV-5 Cross-feed · IV-6 Perf/changelog

---

## IV-1 — Discover honesty + ChartCard ink

1. [x] Entity highlight on Discover thumbs when `tooltipKeyField` / entity field is set (`ChartCard.tsx`).
2. [x] EONET: keep every geometry point as rows (or expose trail) instead of latest-only collapse — update parser + registry note + test.
3. [ ] NWS alerts: compute centroid lat/lon for polygon alerts so map charts place marks (`sourceParsers` / transforms) — pure `geometryCentroidLonLat` + `nwsAlertCentroid` helpers exported in `src/lib/sourceParsers.ts`; table schema wiring awaits NWS column rev bump.
4. [x] ChartCard line/area drawers: draw axes + units on tall hero cards (extend existing tall-card path).
5. [x] ChartCard heatmap/hexbin empty path: never leave blank canvas — draw “no cells” ink.
6. [x] ChartCard pie: label “Other” slice consistently with opened chart.
7. [x] `discover:audit` script hits live Worker (or local wrangler) and writes timings — finish scaffold in `package.json` / scripts.
8. [x] Resting feeds: Directory + Digest show last-ok age, not only “resting”.
9. [x] Discover drop funnel: surface top drop reasons in Settings → Discover funnel (dev).
10. [x] PreferKinds rescue: ensure at least one map/scatter for geo feeds after caps.
11. [x] Thumb bitmap cache: invalidate when analysisPreset changes.
12. [x] Mobile gallery: keep variant badge accurate after progressive merge.

## IV-2 — Portable Spec honesty

13. [x] Export/share UI: show SpecParity tier badge (native / stand-in / none) from `chartDefinitions`.
14. [x] SVG export footnote when tier is stand-in or none (`useChartExport` / ExportTab).
15. [x] MCP `build_chart` result includes `portable` + `limitation` fields.
16. [x] Copy in ShareSheet: “Vega-Lite stand-in” vs “portable native” one-liner.
17. [x] Unit test: every `ChartKind` has an `svg.portable` entry.
18. [x] Docs: refresh `PORTABLE_SPEC_PARITY` generation note or link from README.

## IV-3 — Encoding / Visual cohesion (post ChartPanel split)

19. [x] Fields tab: lock/shuffle row keyboard parity on all slots (`chartPanelControls`).
20. [x] Visual: expand/collapse all respects kind’s `inspector.visualSections` only.
21. [x] Pyramid / slope deltaDisplay controls stay in sync with Discover expand variants.
22. [x] Log-scale toggle disabled + explained when negatives present.
23. [x] Color channel: empty swatch uses theme token, not hard-coded hex.
24. [x] Encoding drag-drop: announce drop target via `aria-dropeffect` / live region.
25. [x] Randomize encoding: preserve locks after ChartPanel split (regression test).
26. [x] Visual “design” section opens by default for new kinds.
27. [x] Analyze lazy boundary: error fallback if SmartTab fails to load.
28. [x] Overlays lazy boundary: same error fallback.

## IV-4 — Parser fixtures + resting / degraded feeds

29. [x] Golden fixtures: FIRMS VIIRS CSV, NWIS IV, Starlink GP, Lobsters (Wave A).
30. [x] Degraded Worker payload: empty `{columns,rows}` still yields zero rows without throw (test).
31. [x] Directory labels resting kinds with `sourceHealth` status chip.
32. [x] Discover scan skips resting kinds (already) — add toast when >30% resting.
33. [x] USAFacts: bump-safe column rev comment when fixtures change.
34. [x] FEMA: document Worker subrequest budget vs page size in [PARSER_COVERAGE_INVENTORY.md](PARSER_COVERAGE_INVENTORY.md).
35. [x] Lobsters/HN: tag column never breaks chart recipes (string join test).
36. [x] Starlink: debris filter parity documented in fixture test name.
37. [x] Feed health: `/api/health` degraded copy in Directory tooltip.

## IV-5 — Cross-feed metric stories

38. [x] Discover metric stories: FEMA declarations per 1M (states) already — add income vs disasters card if missing.
39. [x] COVID deaths per million vs life expectancy metric story.
40. [x] CO₂ per $ GDP metric story (World Bank join).
41. [x] Warming vs US unemployment long-view metric (with correlation caveat in insight).
42. [x] Metric stories respect preference boosts via member refs.
43. [x] Metric story cards show “two feeds” badge.
44. [x] Unit tests for new metrics in `metrics.test.ts`.
45. [x] Changelog entries for user-visible metric stories.

## IV-6 — Perf measurement + polish

46. [x] `discover:audit` records cold-scan ms; document in PERFORMANCE_BUDGETS.
47. [x] Mark First Load JS row as CI-gated (already) in PERFORMANCE_BUDGETS.
48. [x] Close 2 “unmeasured” Discover rows with script-measured notes (desktop cold / phone 120-card target status).
49. [x] Changelog release “Pass IV” user-facing bullets.
50. [x] NEXT_STEPS: active pointer; remaining open items summarized there and ticked here; architecture debt marked closed.
51. [x] IMPROVEMENTS.md already redirects (Wave A).
52. [x] `make check` green on clean-ish tree after Pass IV.
53. [x] SpecParity badge unit smoke.
54. [x] ChartPanel composer stays lean after IV-3 (1232 lines vs 4069 pre-split; shell helpers extracted).
55. [x] useChartViewCore stays &lt;1200 after IV tweaks.
56. [x] No new ESLint warnings (max-warnings=0).
57. [x] MCP check still green after portable fields.
58. [x] Source column parity suite still green.
59. [x] Canvas theme helpers used for any new ChartCard ink (IV-6 batch: no new ink).
60. [x] Pass IV doc status section updated when batches close.

### Stretch (same pass if time)

61. [ ] Entity highlight also in ChartStage hover for Discover-opened charts — `resolveDiscoverEntityHover` + `isEntityRowMatch` exported in `src/lib/discoverEntityHover.ts` ready for `ChartStage` wiring.
62. [x] EONET trail chart kind recipe in sourceStory (`trailRibbon` + `globeTrail` using `timeField: "ts"`, `trailId: "id"`).
63. [x] NWS severity × area choropleth-ish bar fallback when no centroid (`sourceStory.ts` stacked bar + `nwsSeverityAreaFallback` helper in `sourceParsers.ts`).
64. [ ] Export honesty for WebGPU scenes (none/stand-in).
65. [ ] Collections starter US states Discover hook only (no Query builder).
66. [x] Phone TTI note: “still unmeasured on device” remains honest.
67. [x] VoteControl a11y regression covered by DOM test (`src/components/__tests__/VoteControl.dom.test.tsx`).
68. [ ] ShareSheet SpecParity copy i18n-ready (string constant).
69. [x] Digest skips resting with same health helper as Discover (`isFeedResting` in `FeedBrowser.tsx` and `discoverStories.ts`, tested in `sourceHealth.test.ts`).
70. [ ] One MCP demo seed uses a stand-in kind and shows limitation text.

---

## Status

**Systemic Triple Pass closed 2026-12-12.** Wave A (lint `--max-warnings=0`, MCP `mcpEntry`, CI/docs/coverage/fixtures), Wave B (ChartPanel split, `useChartViewCore` &lt;1200, oddCharts families, canvas theme, column parity), Wave C Pass IV batches IV-1…IV-6. `make check` green.

**Still open (stretch / deferred):** #3 NWS schema column bump (centroid helper landed); #61 ChartStage wiring (`discoverEntityHover.ts` helper landed); stretch 64–65, 68, 70. Tracked on [NEXT_STEPS.md](NEXT_STEPS.md); tick boxes here when Done-when is met.
