// =================================================================
// storyExtras — curated chart recipes split out of sourceStory.ts
// =================================================================
//
// ## Wiring into recommendSourceStory (src/lib/recs/sourceStory.ts)
//
// 1. Import what you need from `./storyExtras` (or this barrel).
// 2. Inside the matching `if (kind === …)` branch, append extras to the curated
//    `ChartRecommendation[]` before `finish(title, charts)` — same `mk` closure
//    that already supplies `stableLiveChartId` and encodings.
//
// **Interval / Gantt** (`intervalStories.ts` — kinds are OddChartKind `gantt`):
//   - `gdacs` → `...gdacsGanttExtras(mk)`
//   - `nws` → `...nwsGanttExtras(mk)`
//   - `fema` → `...femaGanttExtras(mk, colNames)` (no-ops when interval cols missing)
//
// **Range bar & bullet** (`rangeStories.ts`):
//   - Map each `*_RECIPES` descriptor through `mk(d.kind, d.title, …, d.sizeField)`;
//     `sizeField` is the range high end for `rangeBar` / bullet target measure.
//   - Example: `faa_airport_status` → `FAA_DELAYS_RANGE_BAR_RECIPES`, `visual_satellites`
//     → `SATELLITES_RANGE_BAR_RECIPES`, `fed_spending` → `FED_SPENDING_BULLET_RECIPES`,
//     `citibike` / bikeshare kinds → `CITIBIKE_BULLET_RECIPES` / `BIKESHARE_BULLET_RECIPES`.
//
// **Flow / wind** (`flowWindStories.ts`):
//   - Same descriptor → `mk()` pattern for `alluvial`, `windRose`, and future vector maps.
//
// 3. Confirm columns in `sourceRegistry.ts` and that `oddChartDataSupport` accepts the kind
//    for that feed before shipping; otherwise curated cards may be dropped by `guardCuratedChart`.
// 4. Optional: re-export helpers from `src/lib/recommendations.ts` if the public API should
//    expose recipe lists for tests (`sourceRegistry.test.ts`).
//
// =================================================================

export * from "./intervalStories";
export * from "./rangeStories";
export * from "./flowWindStories";