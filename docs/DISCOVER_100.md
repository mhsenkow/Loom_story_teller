# First look — 100 improvements

Work plan for **What's interesting right now** (Discover). Each item names the file, the change, and when it is done. Line numbers are from the 2026-11-22 audit and may drift; search for the named function.

## Status (2026-11-22)

Landed in this pass (verified with `tsc` + focused Vitest):

- **Funnel:** `DiscoverFeedFunnel` + Settings → Discover funnel (dev), probe timings / slowest feeds, `npm run discover:audit`
- **Keep more charts:** mobile gallery **256**, softer question/family penalties (−14 / −3), family floor (≤4 families/feed), preferKinds + primary assessor rescue
- **Cards:** full mini line/area, empty messages, heatmap/hexbin/dumbbell fallbacks, pie Other, thumb bitmap cache, analysis chip, taller phone thumbs, "N ways" badge
- **Recipes:** many thin feeds gained time/map/compare charts (usgs, buoys, aq, pageviews, faa, climate, steam, nobel, pokemon, recalls, …)
- **Hooks:** usgs tsunami/deep, hn velocity, debt crossing / anomaly, climate extremes; `preferKinds` on usgs/debt
- **Cross-feed foundation:** `joinKeys.ts`, `metrics.ts` (disasters per capita, country per-million, climate×economy, money dashboard) + tests
- **Columns:** `isCircularColumn` excludes bearings/angles from measures

Landed in the follow-up (same day):

- **Drop reasons:** `qualifyDiscoverChart` records `bad_emoji`, `derived_pair`, `non_additive`, and the other gates. The assessor records `squashed`, `cornered`, `short_trend`, and the rest via `dropReason()`. A squashed or cornered chart is retried once on a log scale.
- **Scan:** resting feeds keep cached stories prefixed “From earlier”. Slow feeds (`opensky`, `firms`, `aurora`, USAFacts, FEMA, World Bank) get 15–20s. Kinds that timed out last scan run later. Append feeds with fewer than 3 timestamps don’t lead with a line or area.
- **Gallery:** first visit doesn’t hide sources until a scan finishes. A thin scan (more than 8 unavailable feeds) does not count as a fresh same-day cache. Progressive updates merge into the cache instead of waiting for it. Sparse correlation matrices and one-slice pies leave the first 12. Subject filter uses feed topics. Lead cards show two variant thumbs and the measure’s unit.
- **Cards:** line thumbs draw `analysisPreset` (forecast / anomaly). Tall hero line and area cards draw axes. Force bubbles start on a fixed golden angle.
- **Hooks:** USGS PAGER alert and felt reports, FIRMS night / confidence, weather’s coldest city, crypto market-cap leader, World Bank GDP per person, space-weather Kp crossing, state income leads with the inflation-adjusted change when it is large.
- **Cross-feed:** `discoverMetricStories` adds declarations per million, GDACS alerts per million, temperature vs unemployment, and card delinquency beside jobs and interest.
- **USGS columns:** `felt`, `cdi`, `mmi`, `alert` append in the registry, the web parser, and Rust. Desktop drops a drifted `usgs_quakes` table and recreates it.
- **Cache:** daily discover algorithm is 7, so an older same-day gallery refreshes.

Still open: entity highlight on thumbs; EONET keeping every geometry; NWS alert centroids; FEMA page size (Worker subrequest budget); a full pixel-ink pass over every ChartCard drawer; live `discover:audit` against the Worker (the script still writes a scaffold).

---

## What the audit found

All 64 feeds (plus Wikipedia) have a hook. Charts are lost **after** they are generated, in five places:

1. **Quality gates drop charts without a reason.** `qualifyDiscoverChart` and `createDiscoverAssessor` return `null`, and `buildDiscoverStorySteps` just skips the chart (`discoverStories.ts` ~351, ~401). Nobody can see what was dropped or why.
2. **Caps and diversity trim the pool.** Mobile keeps 120 stories in total. `maxPerSource` is `0.2 × limit`. The ranker subtracts 28 points from each repeated question (`discoverRanking.ts` ~80).
3. **Cards hide variants.** `groupDiscoverStories` folds every chart that answers the same question into one card with a dropdown.
4. **Cards draw less than the opened chart.** `ChartCard` has its own simpler drawers (e.g. `drawLine` ~1067). They draw no axes, units, forecasts, or anomalies, and many failure paths leave the canvas blank. On phones the chart area is about 88 px tall.
5. **Thin curated sets for some feeds.** `faa_delays`, `buoys`, `aurora`, `pageviews`, `starlink`, `gdacs`, `mbta`, `nyc_parking`, and `steam` have only 3–4 curated charts despite rich columns. 16 chart kinds are never curated.

There is also unused potential. `seriesSignals` is used only by the USAFacts hooks, and `trendCrossing` is not called outside tests. `smartAnalytics` is never used by hooks. `joinKeys` are declared on feeds, but no story uses them (`joinKeys.ts` and `metrics.ts` don't exist yet).

## Suggested Composer batches

| Batch | Items | Why first |
|-------|-------|-----------|
| 1 — See the funnel | 1–6 | Shows exactly where charts are lost before tuning anything |
| 2 — Stop losing charts | 7–20 | Biggest jump in variety with no new charts written |
| 3 — Cards that read | 31–54 | Makes existing charts look as good as when opened |
| 4 — Show what's there | 21–30 | Surfaces the hidden variants |
| 5 — Feed recipes | 55–74 | Fills the thin feeds |
| 6 — Better headlines | 75–86 | More interesting hooks |
| 7 — More data | 87–94 | Unlocks new stories upstream |
| 8 — Cross-feed | 95–100 | Per-capita and long-view stories |

After each batch, run `make check`. Add the item's test under `src/lib/__tests__`. If users will notice the change, add a line to `src/lib/changelog.ts`.

---

## A. See the funnel (1–6)

1. **Drop reasons instead of null.** Make `qualifyDiscoverChart` (`discoverChartQuality.ts`) and `createDiscoverAssessor` (`discoverSignals.ts`) return `{ ok: false, reason }`. Tally the reasons per kind in `DiscoverScanSummary`. *Done when* a scan summary lists, per feed, how many charts were generated, qualified, assessed, kept, and shown, plus the top drop reasons.
2. **Discover funnel panel.** Add a "Discover funnel" section to `detail/SettingsTab.tsx`, visible only in dev or behind a flag, that renders the item 1 summary as a table. *Done when* you can see why `faa_delays` shows one card.
3. **Coverage floor test.** In `discoverCoverage.test.ts`, run every `SOURCE_KINDS` fixture through `buildDiscoverStorySteps` and assert at least 4 distinct `chartKind`s and at least 3 chart families. *Done when* a cap or threshold regression fails CI.
4. **Pixel-ink test for cards.** Paint every discover fixture chart through `ChartCard`'s `paintKind` at 88×140 and 208×280 with a canvas mock. Fail if a chart draws nothing and shows no empty message. *Done when* silent blank cards fail CI.
5. **Per-feed scan timing.** Record time to the first row, whether the feed timed out, and whether it was resting, for each feed in `scanDiscoverStories`. List the 10 slowest in the summary.
6. **`npm run discover:audit`.** Add a Node script that scans against the live Worker and writes `discover-audit.json` with the funnel per feed. Run it before and after each batch.

## B. Stop losing charts (7–20)

7. **Rescue the preferred chart.** When the assessor drops the hook's `preferKind` chart, try the next curated chart of the same kind before giving the headline to something else (`buildDiscoverStorySteps`, ~401).
8. **Several preferred kinds per hook.** Add `preferKinds: ChartKind[]` to `DiscoverHookResult` and make sure each preferred kind keeps at least one story (`discoverHooks.ts`, `pickPreferredChart`).
9. **Raise the mobile cap.** Change `DISCOVER_STORY_LIMIT_MOBILE` (120) to `max(240, kinds × 4)`. Check the result against `PERFORMANCE_BUDGETS.md`; cards paint lazily, so the cost is mostly memory.
10. **Keep a minimum of families per feed.** Before trimming to `maxPerSource` (`applyDiversityFilters`, ~819), keep the best story from each of up to 4 chart families per feed.
11. **Soften the repeat penalties.** In `orderDiscoverStories`, lower the question penalty from −28 to −14 and the family penalty from −5 to −3. Snapshot-test the first 24 results.
12. **Fill compare kinds after the assessor.** `ensureCompareKindsInWindow` runs before the assessor, so compare kinds it adds can still be dropped. Run it again on the survivors (`sourceStory.ts` ~501).
13. **Remove dead code.** Delete the unreachable `discoverProbe` branch in `finish` (`sourceStory.ts` ~502). Rename `chartLimit` and `VARIANTS_PER_SOURCE` so it's clear which limit applies.
14. **Mark broken feeds on desktop.** In `sourceHealth.ts`, treat a feed with 3 or more `last_error`s in a row as resting, so desktop stops spending 10 s on each broken feed.
15. **Resting feeds show cached stories.** Instead of skipping resting feeds entirely, show their stories from the daily cache with a "from earlier" label (`discoverStories.ts` ~697).
16. **Per-feed timeouts.** Add an optional `discoverTimeoutMs` to `SourceDef` and give `opensky`, `firms`, `aurora`, and `usafacts_*` 15–20 s (the default is 10 s).
17. **Wait for history on append feeds.** For `iss`, `opensky`, `github_events`, `bluesky`, and `bgp`, require at least 3 distinct timestamps before a time chart can lead. Otherwise queue the feed for a later refresh via `planDiscoverRefresh`.
18. **Smarter scan order.** Replace the fixed six-feed priority list (`discoverStories.ts` ~694) with an order based on last scan's yield and how slow the feed is, so late feeds aren't starved.
19. **Log-scale escape hatch.** When a heavy-tail measure fails the squash or corner check, always try a log-scale variant: `crypto` market cap, `steam` players, `lobbying` amount, `vehicle_recalls` affected, `asteroids` diameter (`discoverSignals.ts` ~244, ~273).
20. **Calendar charts for monthly data.** The calendar fill rule (≥14 days, fill ≥ 0.2) removes monthly series. Make month and year grain use a fill rule over months (`discoverCandidates.ts` ~424).

## C. Show what's already there (21–30)

21. **"N ways to see this" badge.** On `DiscoverStoryCard`, show how many variants a question group has. Tapping it opens the variant menu.
22. **Variant strip on lead cards.** For headline and featured cards, show the next 2 variants as small thumbnails under the main chart.
23. **Bigger first page.** Raise `DISCOVER_PAGE_SIZE` from 24 to 36 on desktop and load the next page when the browser is idle.
24. **More from this feed.** Tapping the feed name on a card shows every kept variant for that feed.
25. **Refresh after a bad scan.** In `isDiscoverCacheFresh`, if the last scan had more than 8 empty or timed-out feeds, allow a refresh the same day.
26. **Update the gallery while merging with the cache.** The `onStory` path in `Onboarding.tsx` (~365) skips progressive updates during a cache merge; show the new cards as they arrive.
27. **Don't hide anything on the first visit.** Apply "hide" preferences only after the first full scan, so new users see everything.
28. **Spotlight on strong insights.** Let `insight.strength` qualify a card for the spotlight as well as the 72 quality floor (`discoverRanking.ts` ~289).
29. **Keep near-empty charts off the first screen.** Move charts that will look sparse in a thumbnail (a 2×2 correlation matrix, a radar with fewer than 4 axes, a pie with one slice) out of the first 12 cards.
30. **Topic shelves.** Optionally group the gallery by registry `topics` (Earth, Money, Space, Cities, People) so the variety is visible at a glance.

## D. Cards that match the opened chart (31–46)

31. **Line thumbnails use the full renderer.** Replace `ChartCard.drawLine` with `renderFullLine(..., { mini: true })` from `canvasCharts/lineHeatmap.ts`. This brings dates, rolling bands, and anomaly highlights to the card.
32. **Same for area charts.** Replace the card's area drawer with the full area renderer in mini mode.
33. **Audit the rest.** For each kind `ChartCard` redraws on its own, either use the full renderer in mini mode or document why not. Add a list in `chartDefinitions` so the duplication can't grow back.
34. **No silent blanks.** Every early `return` after `clearRect` in `paintKind` should call `drawEmptyMessage` with a short reason, as `oddCharts.ts` already does.
35. **Heatmap and hexbin without Y.** When Y is missing, draw a histogram of X instead of a blank (~618).
36. **Dumbbell without a second measure.** Drop these at qualify time with a reason; don't draw them blank (~638).
37. **Stable force bubbles.** Replace `Math.random()` in the card's `forceBubble` (~1644) with the deterministic golden-angle layout from `flowCharts.ts`.
38. **Use the thumbnail cache.** `getCachedThumbBitmap` and `setCachedThumbBitmap` (`chartThumbnailCache.ts`) are never called. Cache the bitmap after the first paint and reuse it when the card scrolls back into view.
39. **Pie respects `topN`.** Replace the hard-coded 6 slices with `rec.topN` and add an "Other" slice.
40. **Treemap "Other".** Group the tail into one "Other" tile instead of dropping it.
41. **Sunburst hierarchy.** Pass the color field so the card shows the inner and outer rings like `canvasCharts/sunburst.ts`.
42. **Parallel coordinates use the chart's fields.** Use the recommendation's measures, not the first numeric columns.
43. **Correlation matrix column types.** Use the column types from the story, not a peek at the first 24 rows (~899).
44. **Compare-previous shows two periods.** Draw the earlier and later periods in two colors, not a dashed first half of the same line (~1105).
45. **Smarter point sampling.** When capping points at 1500, sample within each color group and always keep the top and bottom few by measure, so rare classes and outliers survive.
46. **Rank before sampling.** For ranked category charts, take the top N by measure before thinning rows, so the leaders are never sampled out (`groupedChannelsForThumb`).

## E. Tell the story on the card (47–54)

47. **Show forecasts and anomalies on the card.** When `chart.analysisPreset` is set, draw `drawAnalysisLayers` on the thumbnail. Today these layers appear only after the chart is opened.
48. **Analysis chip.** Show a small "Forecast" or "Anomaly" chip when the preset exists.
49. **Mark the insight.** Circle and label the point the headline talks about: the peak, the latest value, or the outlier from `story.insight`.
50. **Units on lead cards.** Add a corner caption with the latest or peak value, formatted with `formatDiscoverValue` and the unit from `SOURCE_BY_KIND[kind].units`.
51. **Light axes on hero cards.** When the card is at least 160 px tall, show 2–3 Y ticks and the first and last dates.
52. **Make the headline match the chart.** When the hook's text is about a different field than the chart shows (`discoverStories.ts` ~422), pick the chart that matches the hook's field or use that chart's own headline.
53. **Highlight the entity.** Emphasize the entity the hook names (the biggest quake, the richest state, the top coin) and dim the rest.
54. **Phone height.** Raise phone previews from 5.5rem to about 8rem in `globals.css` (~397–422), and hide the chart-kind chip when the chart is shorter than 6rem.

## F. Feed recipes (55–74)

All of these go in `recommendSourceStory` in `src/lib/recs/sourceStory.ts`. Extend `sourceRegistry.test.ts` so every new field exists.

55. **`faa_delays`** (bars only today): scatter of average vs maximum delay by airport; bar of delay reason; color by `trend`.
56. **`buoys`** (no time chart): wave height and wind over `ts` by station; wind-direction rose; air vs water temperature scatter; pressure lows on a map.
57. **`aq`** (`ts` never used): AQI and PM2.5 over time by city; ozone vs NO₂ scatter.
58. **`aurora`**: probability density on a hex map; north vs south hemisphere comparison; probability over `ts` when there is history.
59. **`usgs`** (maps only): magnitude over time; bar by `mag_type` and network; depth vs magnitude scatter; tsunami-flag highlight.
60. **`starlink` and `satellites`**: inclination vs eccentricity scatter; bar of orbital shells; mean motion over `epoch`.
61. **`gdacs` and `eonet`**: event timeline on start time; severity by event type; globe and hex map.
62. **`mbta`**: vehicle count over time; occupancy and status bars; map sized by speed (drop the bearing scatter).
63. **`nyc_parking`**: tickets and fines over `issue_date`; choropleth of `plate_state`; violation by precinct.
64. **`pageviews`** (`day` never used): views over days; rank movement (bump) for the top articles.
65. **`opensky`**: altitude vs speed scatter; bar by origin country; on-ground share.
66. **`citibike` and `bikeshare`**: e-bike vs classic dumbbell; how full stations are over `ts`; city comparison.
67. **`pokemon`** (9 stats unused): radar and parallel coordinates over stats; treemap of primary → secondary type.
68. **`steam`**: positive vs negative reviews dumbbell; discount vs review score scatter.
69. **`nobel`**: choropleth by birth country; birth year vs award year scatter; treemap of category × country.
70. **`internet_outages` and `radio`**: choropleth on `country_code`.
71. **`launches` and `spacex`**: calendar and line of launches over time; orbital vs suborbital bar; success-rate area.
72. **`climate`**: warming stripes and horizon chart on `anomaly_c`; year × month heatmap.
73. **Event feeds with no time chart** (`asteroids`, `arxiv`, `lobbying`, `fda_recalls`, `vehicle_recalls`, `fema`, `met`, `books`): add a count-over-time chart on each feed's date field.
74. **`usafacts_budget`**: tax composition charts (individual, corporate, payroll, customs) as stream, treemap, and share-of-receipts views.

## G. Better headlines (75–86)

All in `src/lib/discoverHooks.ts` unless noted.

75. **Series signals beyond USAFacts.** Use `extremeSince` and `recentAnomaly` in the `climate`, `debt`, `ukcarbon`, `fx`, `spaceweather`, and `usafacts_state_jobs` hooks.
76. **Threshold-crossing headlines.** Wire in `trendCrossing` (not called outside tests): "Debt on pace to cross $40T by …", "Kp heading to storm level", "Unemployment trending toward 5%".
77. **`usgs`**: lead with felt, tsunami, or deep quakes when they are more newsworthy than the biggest magnitude.
78. **`meteo`**: coldest city, biggest 24-hour swing, and wind peak as well as the hottest city.
79. **`aq`**: headline the multi-pollutant picture and cases where AQI disagrees with PM2.5.
80. **`crypto`**: only count movers with real volume; mention rank changes.
81. **`hn`**: rank by velocity (points per hour) and comments-to-points ratio as well as raw points.
82. **`firms`**: use day/night and confidence (already in the data) and say when it's fire season.
83. **`usafacts_states`**: lead with whichever is most extreme: income, poverty, or what income buys at local prices (`income_local_usd`).
84. **`world_bank`**: the biggest year-over-year mover, not only the highest life expectancy.
85. **Units in every hook.** Format values with `formatDiscoverValue` and `discoverFieldUnit` (`discoverEditorial.ts`), not hand-written `°C` and `$`.
86. **Use the assessor's evidence.** When the assessor finds outliers beyond 2.5σ, let the hook mention them, and turn the seasonal boost (`applySeasonalBoost`) into a phrase in the blurb.

## H. More data upstream (87–94)

Apply each change in both `workers/sourceTransforms.ts` (or `src/lib/sourceParsers.ts`) and `src-tauri/src/sources.rs`. Bump `SOURCE_CACHE_KIND_REV` whenever columns change.

87. **USGS**: keep `felt`, `cdi`, `mmi`, and `alert`.
88. **EONET**: keep the whole track (one row per point with an event id) instead of only the latest point, so storms can trail.
89. **NWS**: keep a centroid from the polygon so alerts can be mapped; raise the 150-alert cap if the Worker's budget allows.
90. **Buoys**: keep dew point, visibility, and average wave period (`ndbcLatestObs`).
91. **OpenSky via ADSB**: fill `origin_country` (it is forced to `""` today) and keep `vertical_rate`.
92. **FEMA**: raise `$top=200` or add a history pack so yearly and per-state trends are real.
93. **Angles aren't amounts.** In `columns.ts` and `columnClassify.ts`, treat `wind_dir`, `bearing`, `true_track`, `raan`, and `mean_anomaly` as circular: no sums or means, and prefer a rose chart.
94. **Prefer the feed's time field.** In `discoverCandidates.ts`, when a feed's grain is `event` or `reading`, prefer its own time field for line and area candidates so thin feeds still get a time chart.

## I. Cross-feed stories (95–100)

These follow Phases 3–5 in `docs/DATA_FEED_COLLECTIONS_PLAN.md`.

95. **`src/lib/joinKeys.ts`.** Map each join key to a canonical value: state → FIPS, country → ISO3, plus year, month, and date. Report the match rate and unmatched samples, reusing the aliases in `geoAtlas.ts`.
96. **`src/lib/metrics.ts`.** Aggregate each input to a shared grain, join, then evaluate a formula. Add `metricToSql` for desktop.
97. **Disasters per capita.** Join `fema` with `usafacts_states` (state and year) to get declarations per 1M residents. Show it as a choropleth and an income-vs-disasters scatter in Discover.
98. **Per-million by country.** Join `gdacs`, `covid`, and `internet_outages` with `countries` or `world_bank` population.
99. **The long view.** Join `climate` with `usafacts_nation` by year (warming vs unemployment), with a note that correlation is not causation.
100. **The money dashboard.** Join `usafacts_nation`, `usafacts_budget`, and `usafacts_household` by month: rates vs interest costs vs delinquencies. Add it as a Discover story of kind `metric`.
