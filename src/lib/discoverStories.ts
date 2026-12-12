// =================================================================
// Loom — Discover stories (intro scan)
// =================================================================
// Probes live feeds for “interesting right now” hooks, then hands
// chart-ready recommendations back to the onboarding modal.
// Progressive: callers can stream stories as each source finishes.
// =================================================================

import { recommend, recommendSourceStory, recommendStreamStory } from "./recommendations";
import type { ChartRecommendation } from "./recommendations";
import { discoverRecipeKey, discoverRecipeId, discoverFamily } from "./discoverChartCatalog";
import { createDiscoverAssessor, type DiscoverInsight } from "./discoverSignals";
import { balanceDiscoverPacks, keepDiscoverPackLeads, orderDiscoverStories } from "./discoverRanking";
import { discoverSnapshotFingerprint, stampDiscoverDataChanges } from "./discoverUpdates";
import type { ColumnInfo, QueryResult } from "./store";
import { applyChartTimeWindow } from "./chartTime";
import { qualifyDiscoverChart } from "./discoverChartQuality";
import { climateVsEconomy, countryPerMillion, disastersPerCapita, moneyDashboard } from "./metrics";
import { editorialDiscoverStory } from "./discoverEditorial";
import {
  ALL_SOURCE_KINDS,
  isMobileOs,
  sourceSnapshot,
  sourceStart,
  sourceStop,
  sourceStatus,
  streamSnapshot,
  streamStart,
  streamStop,
  streamStatus,
  type SourceKind,
} from "./tauri";
import type { CuratedPack } from "./curatedPacks";
import { SOURCE_BY_KIND, SOURCE_DEFS, SOURCE_EXPLORE_ROWS } from "./sourceRegistry";
import { discoverAffinityMap } from "./sourcePreferences";
import { fetchCsvTextWeb } from "./openDataCatalog";
import { parseCsvToInspectResultAsync } from "./parseCsvAsync";
import {
  DISCOVER_PACK_MAX_BYTES,
  DISCOVER_PACK_TIMEOUT_MS,
  DISCOVER_PACK_VARIANTS,
  DISCOVER_PACK_VARIANTS_MOBILE,
  curatedPackById,
  discoverPackCategory,
  discoverPackId,
  discoverPackKind,
  discoverPackPath,
  discoverPackEarlyCount,
  discoverPacksForScan,
  isDiscoverPackKind,
  thinDiscoverRows,
  type DiscoverPackKind,
} from "./discoverPacks";
export type DiscoverKind = SourceKind | "wiki" | DiscoverPackKind;

export interface DiscoverStory {
  id: string;
  kind: DiscoverKind;
  streamPath: string;
  fileName: string;
  /** Short hook — what is interesting right now */
  hook: string;
  /** Why / what chart you’ll see */
  blurb: string;
  /** Soft category chip for the modal */
  category: string;
  chartKind: string;
  chart: ChartRecommendation;
  score: number;
  stats: ColumnInfo[];
  sample: QueryResult;
  /** When this snapshot was checked, distinct from the observation dates in its rows. */
  capturedAt?: number;
  snapshotCached?: boolean;
  /** Snapshot evidence used for ranking and the card's explanation. */
  insight?: DiscoverInsight;
  quality?: number;
  /** Actual content change, separate from a successful unchanged poll. */
  dataChangedAt?: number;
  /** The feed's evidence-based headline (carries discoverHookFor's hook); leads its question group. */
  headline?: boolean;
  /** Remote CSV for a curated public table. Live feeds leave these unset. */
  sourceUrl?: string;
  sourceCredit?: string;
  sourceHome?: string;
}

/** TLDR + credit for What’s interesting data chips (hover bubble / inspect). */
export interface DiscoverSourceBrief {
  label: string;
  /** One-line “what is this feed”. */
  tldr: string;
  credit: string;
  homepage: string;
}

const WIKI_BRIEF: DiscoverSourceBrief = {
  label: "Wikipedia Live",
  tldr: "Recent edits across Wikimedia projects as they happen — titles, bots, and language editions.",
  credit: "Wikimedia recent changes · CC BY-SA",
  homepage: "https://www.wikimedia.org/",
};

export function discoverSourceBrief(kind: DiscoverKind): DiscoverSourceBrief {
  if (kind === "wiki") return WIKI_BRIEF;
  const packId = discoverPackId(kind);
  if (packId) {
    const pack = curatedPackById(packId);
    return {
      label: pack?.title ?? packId,
      tldr: pack?.blurb ?? "A public table you can chart.",
      credit: pack?.source ?? "Open data",
      homepage: pack?.url ?? "",
    };
  }
  const def = SOURCE_BY_KIND[kind as SourceKind];
  if (!def) {
    return { label: kind, tldr: "A public table you can chart.", credit: "Open data", homepage: "" };
  }
  return {
    label: def.label,
    tldr: def.description,
    credit: def.attribution,
    homepage: def.homepage,
  };
}

/** localStorage flag — after first dismiss, intro scan stays quiet until cleared. */
export const DISCOVER_SEEN_KEY = "loom-discover-v1";

/**
 * Set when the user taps “What’s interesting” so a just-mounted Onboarding
 * still opens even if it missed the `loom-discover` event (common on iPad
 * when the modal wasn’t mounted yet) and even when a last session would
 * otherwise suppress cold-start onboarding.
 */
let pendingDiscoverForce = false;
let pendingDiscoverRefresh = false;

/** Clear the dismiss flag and ask Onboarding to scan again. */
export function requestDiscoverScan(opts?: { refresh?: boolean }): void {
  if (typeof window === "undefined") return;
  pendingDiscoverForce = true;
  pendingDiscoverRefresh = opts?.refresh === true;
  try {
    window.localStorage.removeItem(DISCOVER_SEEN_KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event("loom-discover"));
}

/** True once per explicit Discover request (button / menu). */
export function consumeDiscoverForceRequest(): boolean {
  if (!pendingDiscoverForce) return false;
  pendingDiscoverForce = false;
  return true;
}

/** Test helper — reset the pending force flag. */
export function clearDiscoverForceRequest(): void {
  pendingDiscoverForce = false;
  pendingDiscoverRefresh = false;
}

export function consumeDiscoverRefreshRequest(): boolean {
  const refresh = pendingDiscoverRefresh;
  pendingDiscoverRefresh = false;
  return refresh;
}

/** All poll sources (same set as Sidebar live cards). */
const SCAN_KINDS: readonly SourceKind[] = ALL_SOURCE_KINDS;

/** Cap on stories shown in the discover grid (primary + alts across every feed); ≥ feeds × variants. */
export const DISCOVER_STORY_LIMIT = 12_000;

/** iPad / iPhone / Android — fewer cards so the grid stays snappy. */
/** Mobile gallery cap — raised so feeds keep more chart kinds on phone/iPad. */
export const DISCOVER_STORY_LIMIT_MOBILE = 256;

/** How many chart variants to keep per live source (kinds + encodings). */
export const VARIANTS_PER_SOURCE = 160;

/** Consider the same breadth on mobile; only the final gallery is capped. */
export const VARIANTS_PER_SOURCE_MOBILE = VARIANTS_PER_SOURCE;

/** Story cap for the current device (120 on iPad/phone, full set on desktop). */
export function discoverStoryLimit(): number {
  return isMobileOs() ? DISCOVER_STORY_LIMIT_MOBILE : DISCOVER_STORY_LIMIT;
}

function variantsPerSource(): number {
  return isMobileOs() ? VARIANTS_PER_SOURCE_MOBILE : VARIANTS_PER_SOURCE;
}

/** Session cache so closing What’s interesting and reopening stays instant. */
let discoverStoryCache: DiscoverStory[] | null = null;
let discoverCacheSavedAt: number | null = null;

/** Sources discover started for probing — stopped after scan unless retained. */
const discoverStartedSources = new Map<SourceKind, symbol>();
let discoverStartedWiki: symbol | null = null;
const activeDiscoverScans = new Set<symbol>();
const retainedDiscoverFeeds = new Set<DiscoverKind>();

/** Keep a probed feed running after the user picks it from discover. */
export function retainDiscoverFeed(kind: DiscoverKind): void {
  if (activeDiscoverScans.size) retainedDiscoverFeeds.add(kind);
  if (kind === "wiki") discoverStartedWiki = null;
  else if (!isDiscoverPackKind(kind)) discoverStartedSources.delete(kind);
}

export async function stopDiscoverProbes(owner?: symbol): Promise<void> {
  const kinds = [...discoverStartedSources.entries()]
    .filter(([, session]) => !owner || session === owner).map(([kind]) => kind);
  for (const kind of kinds) discoverStartedSources.delete(kind);
  const stopWiki = discoverStartedWiki && (!owner || discoverStartedWiki === owner);
  if (stopWiki) discoverStartedWiki = null;
  await Promise.allSettled([
    ...kinds.map((kind) => sourceStop(kind)),
    ...(stopWiki ? [streamStop()] : []),
  ]);
}

async function finishDiscoverProbes(owner: symbol): Promise<void> {
  await stopDiscoverProbes(owner);
  activeDiscoverScans.delete(owner);
  if (!activeDiscoverScans.size) retainedDiscoverFeeds.clear();
}

export function getDiscoverStoryCache(): DiscoverStory[] | null {
  return discoverStoryCache;
}

export function getDiscoverCacheSavedAt(): number | null {
  return discoverCacheSavedAt;
}

export function setDiscoverStoryCache(stories: DiscoverStory[], savedAt: number | null = Date.now()): void {
  discoverStoryCache = stories.length ? stories : null;
  discoverCacheSavedAt = stories.length ? savedAt : null;
}

export function clearDiscoverStoryCache(): void {
  discoverStoryCache = null;
  discoverCacheSavedAt = null;
}

/** Per-feed funnel collected during the latest buildDiscoverStorySteps call. */
export type DiscoverFeedFunnel = {
  generated: number;
  qualified: number;
  assessed: number;
  kept: number;
  qualifyDrops: Record<string, number>;
  assessDrops: Record<string, number>;
};

const lastBuildFunnel = new Map<string, DiscoverFeedFunnel>();
export function getLastBuildFunnels(): Record<string, DiscoverFeedFunnel> {
  return Object.fromEntries(lastBuildFunnel);
}

function emptyFunnel(): DiscoverFeedFunnel {
  return { generated: 0, qualified: 0, assessed: 0, kept: 0, qualifyDrops: {}, assessDrops: {} };
}

/** Sample for a chart’s Time window — hooks should match what the chart will show. */
function sampleForChart(chart: ChartRecommendation, sample: QueryResult): QueryResult {
  if (!chart.timeWindow || chart.timeWindow === "all" || !chart.timeWindowField) return sample;
  const slice = applyChartTimeWindow(sample.rows, sample.columns, chart);
  if (!slice.filtered || slice.kept === 0) return sample;
  return { ...sample, rows: slice.rows, total_rows: slice.kept };
}

/** Drop time-windowed charts that keep zero rows in the live sample. */
function chartHasRowsInWindow(chart: ChartRecommendation, sample: QueryResult): boolean {
  if (!chart.timeWindow || chart.timeWindow === "all" || !chart.timeWindowField) return true;
  const slice = applyChartTimeWindow(sample.rows, sample.columns, chart);
  return !slice.filtered || slice.kept > 0;
}

function pickPreferredChart(
  charts: ChartRecommendation[],
  preferKind?: string,
  preferField?: string,
): ChartRecommendation | null {
  if (!charts.length) return null;
  // A hook about one measure ("Rental vacancy: highest since 2014") opens on a chart of that measure.
  if (preferField) {
    const ofField = charts.filter((c) => c.yField === preferField);
    const sameKind = ofField.filter((c) => !preferKind || c.kind === preferKind);
    // That measure on its own, ideally with its forecast / anomaly layers ready, before a comparison.
    const solo = (c: ChartRecommendation) => !c.y2Field && !c.colorField && !c.seriesNormalize;
    const hit = sameKind.find((c) => solo(c) && c.analysisPreset) ?? sameKind.find(solo) ?? sameKind[0] ?? ofField[0];
    if (hit) return hit;
  }
  if (preferKind) {
    const hit = charts.find((c) => c.kind === preferKind);
    if (hit) return hit;
  }
  return charts[0]!;
}

import { discoverHookFor } from "./discoverHooks";
export { discoverHookFor } from "./discoverHooks";


const FILE_NAMES: Record<SourceKind | "wiki", string> = {
  ...(Object.fromEntries(SOURCE_DEFS.map((d) => [d.kind, d.fileName])) as Record<SourceKind, string>),
  wiki: "Wikipedia Live",
};

function discoverFileName(kind: DiscoverKind): string {
  if (isDiscoverPackKind(kind)) return curatedPackById(discoverPackId(kind) ?? "")?.title ?? kind;
  return FILE_NAMES[kind] ?? kind;
}

function discoverOpenPath(kind: DiscoverKind): string {
  const packId = discoverPackId(kind);
  return packId ? discoverPackPath(packId) : `stream://${kind}`;
}

type ProbeStatus = "ok" | "empty" | "error" | "timeout";

/** Wait until a feed has rows (or give up). Cold starts often need >220ms. */
async function waitForSourceRows(
  kind: SourceKind,
  maxWaitMs = 6_000,
  signal?: AbortSignal,
  checkedAfter?: number,
): Promise<Awaited<ReturnType<typeof sourceSnapshot>> | null> {
  const started = Date.now();
  let delay = kind === "iss" || kind === "opensky" || kind === "countries" ? 400 : 250;
  while (Date.now() - started < maxWaitMs && !signal?.aborted) {
    const snap = await sourceSnapshot(kind, SOURCE_EXPLORE_ROWS);
    if (snap.sample.rows.length) {
      if (checkedAfter == null) return snap;
      const status = await sourceStatus(kind);
      const captured = status.last_success_at ?? (status.last_ok_at != null ? status.last_ok_at * 1000 : undefined);
      if ((captured == null && !status.snapshot_stale) || (captured != null && captured >= checkedAfter) || status.last_error) return snap;
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(900, Math.round(delay * 1.35));
  }
  return null;
}

const APPEND_FEEDS = new Set<string>(["iss", "opensky", "github_events", "bluesky", "bgp"]);

const DISCOVER_TIMEOUT_MS: Partial<Record<SourceKind, number>> = {
  opensky: 18_000,
  firms: 18_000,
  aurora: 15_000,
  fema: 15_000,
  world_bank: 15_000,
  usafacts_states: 20_000,
  usafacts_nation: 18_000,
  usafacts_state_jobs: 18_000,
  usafacts_budget: 18_000,
  usafacts_budget_lines: 18_000,
  usafacts_household: 18_000,
};

/** Minute-precision stamps. A single snapshot of many rows counts as one moment. */
function distinctTimestamps(sample: QueryResult): number {
  const i = sample.columns.findIndex((c) => /^(ts|time|timestamp|created_at|date_utc|acq_ts)$/i.test(c));
  if (i < 0) return 99;
  const seen = new Set<string>();
  for (const row of sample.rows) {
    const v = row[i];
    if (v == null || v === "") continue;
    seen.add(String(v).slice(0, 16));
    if (seen.size >= 3) return 3;
  }
  return seen.size;
}

function metricChart(
  id: string,
  kind: ChartRecommendation["kind"],
  title: string,
  xField: string,
  yField: string,
): ChartRecommendation {
  return { id, kind, title, subtitle: title, score: 76, spec: {}, xField, yField, colorField: null };
}

function metricColumnStats(columns: string[], types: string[], rows: QueryResult["rows"]): ColumnInfo[] {
  return columns.map((name, idx) => {
    let nullCount = 0;
    const seen = new Set<string>();
    let minVal: string | null = null;
    let maxVal: string | null = null;
    let minNum = Infinity;
    let maxNum = -Infinity;
    const isNum = /DOUBLE|INT|FLOAT|DECIMAL|NUMERIC/i.test(types[idx] ?? "");
    for (const row of rows) {
      const v = row[idx];
      if (v == null || v === "") {
        nullCount++;
        continue;
      }
      const s = String(v);
      seen.add(s);
      if (isNum) {
        const n = Number(v);
        if (Number.isFinite(n)) {
          if (n < minNum) minNum = n;
          if (n > maxNum) maxNum = n;
        }
      } else {
        if (minVal == null || s < minVal) minVal = s;
        if (maxVal == null || s > maxVal) maxVal = s;
      }
    }
    return {
      name,
      data_type: types[idx] ?? "VARCHAR",
      null_count: nullCount,
      distinct_count: seen.size,
      min_value: isNum ? (Number.isFinite(minNum) ? String(minNum) : null) : minVal,
      max_value: isNum ? (Number.isFinite(maxNum) ? String(maxNum) : null) : maxVal,
    };
  });
}

function metricStory(
  donor: DiscoverStory,
  id: string,
  hook: string,
  blurb: string,
  chart: ChartRecommendation,
  columns: string[],
  types: string[],
  rows: QueryResult["rows"],
): DiscoverStory {
  return {
    ...donor,
    id,
    streamPath: `metric://${id}`,
    fileName: `${chart.title}.csv`,
    hook,
    blurb,
    chartKind: chart.kind,
    chart,
    headline: true,
    quality: 76,
    score: Math.max(donor.score, 82),
    stats: metricColumnStats(columns, types, rows),
    sample: { columns, types, rows, total_rows: rows.length },
  };
}

/**
 * Cross-feed charts. Each one is a count or a pairing, and the blurb says so
 * when a shared trend would be easy to misread as a cause.
 */
export function discoverMetricStories(stories: DiscoverStory[]): DiscoverStory[] {
  const first = (kind: string) => stories.find((s) => s.kind === kind);
  const out: DiscoverStory[] = [];
  const fema = first("fema");
  const states = first("usafacts_states");
  if (fema && states) {
    const joined = disastersPerCapita(fema.sample, states.sample);
    const latest = joined.rows.reduce((m, r) => Math.max(m, r.year), 0);
    const rows = joined.rows
      .filter((r) => r.year === latest && r.population > 0)
      .sort((a, b) => b.perMillion - a.perMillion)
      .slice(0, 40)
      .map((r) => [r.stateFips, Math.round(r.perMillion * 10) / 10]);
    if (joined.matchRate >= 0.35 && rows.length >= 5) {
      out.push(metricStory(
        fema,
        "discover-metric-fema-capita",
        `Disaster declarations per million residents (${latest})`,
        "FEMA declarations joined to state population. A higher bar is more declarations for the number of people, not a more dangerous state.",
        metricChart("metric-fema-capita", "bar", "Declarations per million", "state_fips", "per_million"),
        ["state_fips", "per_million"],
        ["VARCHAR", "DOUBLE"],
        rows,
      ));
    }
  }
  const climate = first("climate");
  const nation = first("usafacts_nation");
  if (climate && nation) {
    const joined = climateVsEconomy(climate.sample, nation.sample);
    const rows = joined.rows
      .filter((r) => Number.isFinite(r.year))
      .sort((a, b) => a.year - b.year)
      .map((r) => [r.year, Math.round(r.anomalyC * 100) / 100, Math.round(r.unemploymentRate * 100) / 100]);
    if (joined.matchRate >= 0.35 && rows.length >= 8) {
      out.push(metricStory(
        climate,
        "discover-metric-climate-economy",
        "Temperature anomaly and US unemployment, same years",
        `${joined.note} Each point is one year.`,
        metricChart("metric-climate-economy", "scatter", "Anomaly vs unemployment", "anomaly_c", "unemployment_rate"),
        ["year", "anomaly_c", "unemployment_rate"],
        ["INTEGER", "DOUBLE", "DOUBLE"],
        rows,
      ));
    }
  }
  const gdacs = first("gdacs");
  const world = first("world_bank");
  if (gdacs && world) {
    const joined = countryPerMillion(gdacs.sample, "country", null, "count", world.sample, "country_code", "population");
    const rows = joined.rows
      .filter((r) => r.population > 0 && r.perMillion > 0)
      .sort((a, b) => b.perMillion - a.perMillion)
      .slice(0, 40)
      .map((r) => [r.countryIso3, Math.round(r.perMillion * 10) / 10]);
    if (joined.matchRate >= 0.3 && rows.length >= 5) {
      out.push(metricStory(
        gdacs,
        "discover-metric-gdacs-per-million",
        "Disaster alerts per million people",
        "GDACS alerts joined to World Bank population. A country with more people can have more alerts without being hit harder.",
        metricChart("metric-gdacs-per-million", "bar", "Alerts per million", "country", "per_million"),
        ["country", "per_million"],
        ["VARCHAR", "DOUBLE"],
        rows,
      ));
    }
  }
  const budget = first("usafacts_budget");
  const household = first("usafacts_household");
  if (nation && budget && household) {
    const joined = moneyDashboard(nation.sample, budget.sample, household.sample);
    const rows = joined.rows
      .filter((r) => r.cardDelinquencyPct != null)
      .map((r) => [r.month, r.cardDelinquencyPct, r.unemploymentRate, r.netInterestB]);
    const latest = [...joined.rows].reverse().find((r) => r.unemploymentRate != null || r.netInterestB != null);
    if (rows.length >= 6) {
      const aside = [
        latest?.unemploymentRate != null ? `unemployment ${latest.unemploymentRate.toFixed(1)}%` : "",
        latest?.netInterestB != null ? `debt interest $${latest.netInterestB.toFixed(0)}B` : "",
      ].filter(Boolean).join(" · ");
      out.push(metricStory(
        household,
        "discover-metric-money",
        "Card delinquency over the same months as jobs and interest",
        aside
          ? `Household card delinquency. Latest alongside it: ${aside}. These move together on a calendar, not because one causes the next.`
          : "Household card delinquency on the months shared with the jobs and budget series.",
        metricChart("metric-money", "line", "Card delinquency", "month", "card_delinquency_pct"),
        ["month", "card_delinquency_pct", "unemployment_rate", "net_interest_b"],
        ["VARCHAR", "DOUBLE", "DOUBLE", "DOUBLE"],
        rows,
      ));
    }
  }
  return out;
}

/** Build hooks and variants against the exact snapshot that opens on click. */
function* buildDiscoverStorySteps(
  kind: DiscoverKind,
  stats: ColumnInfo[],
  sample: QueryResult,
  candidates: ChartRecommendation[],
  maxVariants = VARIANTS_PER_SOURCE,
  snapshot: {
    capturedAt?: number;
    snapshotCached?: boolean;
    sourceUrl?: string;
    sourceCredit?: string;
    sourceHome?: string;
    category?: string;
  } = {},
): Generator<void, DiscoverStory[]> {
  const windowHasRows = new Map<string, boolean>();
  const hasRows = (chart: ChartRecommendation) => {
    const key = `${chart.timeWindowField ?? ""}|${chart.timeWindow ?? "all"}`;
    if (!windowHasRows.has(key)) windowHasRows.set(key, chartHasRowsInWindow(chart, sample));
    return windowHasRows.get(key)!;
  };
  const funnel = emptyFunnel();
  funnel.generated = candidates.length;
  const charts = candidates.map((chart) => {
    const q = qualifyDiscoverChart(kind, chart, funnel.qualifyDrops);
    return q;
  }).filter((chart): chart is ChartRecommendation => !!chart).filter((chart) => {
    const fields = [chart.xField, chart.yField, chart.colorField, chart.sizeField,
      chart.rowField, chart.y2Field, chart.timeWindowField, chart.zField, chart.timeField,
      chart.trailId, chart.shapeField, chart.emojiField, chart.opacityField, chart.glowField, chart.outlineField];
    const ok = fields.every((field) => !field || sample.columns.includes(field)) && hasRows(chart);
    if (!ok) funnel.qualifyDrops["missing_field_or_empty_window"] = (funnel.qualifyDrops["missing_field_or_empty_window"] ?? 0) + 1;
    return ok;
  });
  funnel.qualified = charts.length;
  if (!sample.rows.length || !charts.length || maxVariants <= 0) {
    lastBuildFunnel.set(kind, funnel);
    return [];
  }
  const seed = discoverHookFor(kind, sample, charts[0]!);
  const preferKinds = seed.preferKinds?.length
    ? seed.preferKinds
    : seed.preferKind
      ? [seed.preferKind]
      : [];
  let primaryChart = pickPreferredChart(charts, preferKinds[0], seed.preferField)!;
  const primary = discoverHookFor(kind, sampleForChart(primaryChart, sample), primaryChart);
  const makeStory = (chart: ChartRecommendation, index: number): DiscoverStory => editorialDiscoverStory({
    id: `discover-${kind}${index ? `-alt${index}` : ""}`,
    kind,
    streamPath: discoverOpenPath(kind),
    fileName: discoverFileName(kind),
    sourceUrl: snapshot.sourceUrl,
    sourceCredit: snapshot.sourceCredit,
    sourceHome: snapshot.sourceHome,
    hook: index ? chart.title : primary.hook,
    blurb: index ? chart.subtitle || primary.blurb : primary.blurb,
    category: snapshot.category ?? primary.category,
    chartKind: chart.kind,
    chart,
    score: primary.score,
    stats,
    sample,
    ...snapshot,
  });
  const assess = createDiscoverAssessor(stats, sample, kind);
  const noteDrop = (why: string) => {
    const key = why || "rejected";
    funnel.assessDrops[key] = (funnel.assessDrops[key] ?? 0) + 1;
  };
  /** A heavy tail on a linear axis is a wall. Try log once before giving up. */
  const rescueLog = (chart: ChartRecommendation, evidence: ReturnType<typeof assess>) => {
    if (evidence) return { chart, evidence };
    const why = assess.dropReason() || "rejected";
    if ((why === "squashed" || why === "cornered") && chart.yScale !== "log" && chart.yField) {
      const retry = { ...chart, id: `${chart.id}:log`, yScale: "log" as const };
      const next = assess(retry);
      if (next) return { chart: retry, evidence: next };
    }
    return { chart, evidence, why };
  };
  const used = new Set<string>();
  const unwindowed = new Set(
    charts.filter((c) => !c.timeWindow || c.timeWindow === "all").map((c) => discoverRecipeKey({ ...c, timeWindow: undefined, timeWindowField: undefined })),
  );
  const all: DiscoverStory[] = [];
  let considered = 0;
  const primaryRescued = rescueLog(primaryChart, assess(primaryChart));
  primaryChart = primaryRescued.chart;
  let primaryEvidence = primaryRescued.evidence;
  funnel.assessed += 1;
  // Item 7: if the preferred chart fails the assessor, try another of the same kind.
  if (!primaryEvidence && primaryChart.kind) {
    noteDrop(assess.dropReason() || "primary_rejected");
    for (const alt of charts) {
      if (alt.kind !== primaryChart.kind) continue;
      if (alt.id === primaryChart.id || alt === primaryChart) continue;
      const pair = rescueLog(alt, assess(alt));
      funnel.assessed += 1;
      if (pair.evidence) {
        primaryChart = pair.chart;
        primaryEvidence = pair.evidence;
        break;
      }
      noteDrop(assess.dropReason() || "same_kind_rejected");
    }
  }
  for (const chart of [primaryChart, ...charts.filter((c) => c !== primaryChart && c.id !== primaryChart.id)]) {
    if (considered++ % 24 === 0) yield;
    const key = discoverRecipeKey(chart);
    if (used.has(key)) continue;
    used.add(key);
    // "Last 24 hours" of a feed that only holds a day of rows is the same chart again.
    if (
      chart !== primaryChart &&
      chart.timeWindow &&
      chart.timeWindow !== "all" &&
      unwindowed.has(discoverRecipeKey({ ...chart, timeWindow: undefined, timeWindowField: undefined })) &&
      applyChartTimeWindow(sample.rows, sample.columns, chart).rows.length === sample.rows.length
    )
      continue;
    const isPrimary = chart === primaryChart || chart.id === primaryChart.id;
    let drawn = chart;
    let evidence = isPrimary ? primaryEvidence : assess(chart);
    if (!isPrimary) {
      funnel.assessed += 1;
      if (!evidence) {
        const why = assess.dropReason() || "rejected";
        const pair = rescueLog(chart, evidence);
        if (!pair.evidence) {
          noteDrop(why);
          continue;
        }
        drawn = pair.chart;
        evidence = pair.evidence;
      }
    } else if (!evidence) {
      continue;
    }
    if (!evidence) continue;
    const story = makeStory(drawn, isPrimary ? 0 : 1);
    story.quality = evidence.quality;
    story.insight = evidence.insight;
    story.score = Math.round(primary.score * 0.3 + drawn.score * 0.3
      + evidence.quality * 0.25 + evidence.insight.strength * 15);
    if (isPrimary) {
      story.headline = true;
      story.score += 5;
    }
    // IDs depend on the recipe, not a changing rank or completion order.
    story.id = `discover-${kind}-${drawn.id}-${discoverRecipeId(drawn)}`;
    all.push(story);
  }
  // Item 8: ensure each preferred kind keeps at least one story when possible.
  for (const pk of preferKinds.slice(1)) {
    if (all.some((s) => s.chartKind === pk)) continue;
    const candidate = charts.find((c) => c.kind === pk && !used.has(discoverRecipeKey(c)));
    if (!candidate) continue;
    const pair = rescueLog(candidate, assess(candidate));
    funnel.assessed += 1;
    if (!pair.evidence) {
      noteDrop(assess.dropReason() || "rejected");
      continue;
    }
    const evidence = pair.evidence;
    const story = makeStory(pair.chart, 1);
    story.quality = evidence.quality;
    story.insight = evidence.insight;
    story.score = Math.round(primary.score * 0.3 + pair.chart.score * 0.3
      + evidence.quality * 0.25 + evidence.insight.strength * 15) + 2;
    story.id = `discover-${kind}-${pair.chart.id}-${discoverRecipeId(pair.chart)}`;
    all.push(story);
  }
  // A brand-new append feed has one timestamp. A line of that is a dot, so a map or bar leads.
  if (APPEND_FEEDS.has(kind) && distinctTimestamps(sample) < 3) {
    const head = all.find((s) => s.headline);
    if (head && (head.chartKind === "line" || head.chartKind === "area")) {
      const alt = all.find((s) => s !== head && s.chartKind !== "line" && s.chartKind !== "area");
      if (alt) {
        head.headline = false;
        alt.headline = true;
        alt.score += 8;
      }
    }
  }
  const ranked = [...all].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  // Lead with the finding, not the chart recipe: the best story for each finding takes it
  // as its headline ("Wildfires: 98% of all events"); the feed's own hook stays as written,
  // and other charts of the same finding keep their chart title so cards don't repeat.
  const told = new Set<string>();
  for (const story of ranked) if (story.headline && story.insight?.headline) told.add(story.insight.headline);
  for (const story of ranked) {
    if (story.headline) continue;
    // A finding nobody has told yet, else the question the chart answers, else its own title.
    const lead = [story.insight?.headline, story.insight?.question].find((text) => text && !told.has(text));
    if (!lead) continue;
    told.add(lead);
    const plotted = story.hook;
    story.hook = lead;
    story.blurb = story.chart.subtitle ? `${plotted} · ${story.blurb}` : plotted;
  }
  const bestByKind = new Map<string, DiscoverStory>();
  for (const story of ranked) if (!bestByKind.has(story.chartKind)) bestByKind.set(story.chartKind, story);
  // Preserve every viable kind when it fits, before spending slots on settings.
  const representatives = [...bestByKind.values()];
  // The headline hook is the landing page's best text — never lose it to a sibling of the same kind.
  const head = all.find((s) => s.headline);
  if (head && !representatives.some((s) => s.id === head.id)) {
    // When every slot is already a kind representative, the headline takes its own kind's slot.
    const sameKind = representatives.findIndex((s) => s.chartKind === head.chartKind);
    if (representatives.length >= maxVariants && sameKind >= 0) representatives[sameKind] = head;
    else representatives.unshift(head);
  }
  const represented = new Set(representatives.map((s) => s.id));
  let kept: DiscoverStory[];
  if (representatives.length <= maxVariants) {
    kept = [...representatives, ...orderDiscoverStories(all.filter((s) => !represented.has(s.id)), (s) => s.score, maxVariants - representatives.length)]
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  } else {
    // More kinds than slots: rank everything — but the headline still keeps a slot.
    kept = orderDiscoverStories(all, (s) => s.score, maxVariants);
    if (head && kept.length && !kept.some((s) => s.id === head.id)) kept[kept.length - 1] = head;
  }
  funnel.kept = kept.length;
  lastBuildFunnel.set(kind, funnel);
  return kept;
}

export function buildDiscoverStories(...args: Parameters<typeof buildDiscoverStorySteps>): DiscoverStory[] {
  const work = buildDiscoverStorySteps(...args);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

/** Feed probes yield during qualification so the broader search does not hold taps. */
export async function buildDiscoverStoriesAsync(
  args: Parameters<typeof buildDiscoverStorySteps>, signal?: AbortSignal,
): Promise<DiscoverStory[]> {
  const work = buildDiscoverStorySteps(...args);
  let step = work.next();
  while (!step.done) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (signal?.aborted) return [];
    step = work.next();
  }
  return step.value;
}

async function probeKindWithStatus(
  kind: SourceKind,
  signal: AbortSignal,
  owner: symbol,
): Promise<{ stories: DiscoverStory[]; status: ProbeStatus }> {
  try {
    if (signal?.aborted) return { stories: [], status: "empty" };
    if (discoverStartedSources.has(kind)) discoverStartedSources.set(kind, owner);
    const status = await sourceStatus(kind);
    const startedAt = Date.now();
    if (signal?.aborted) return { stories: [], status: "empty" };
    // Load-once feeds keep a running flag but no timer. Recheck them daily,
    // preserving their buffer and the user's connection after this probe.
    const lastCapture = status.snapshot_captured_at ?? status.last_success_at ?? (status.last_ok_at != null ? status.last_ok_at * 1000 : undefined);
    const restartOnce = status.running && SOURCE_BY_KIND[kind].pollMs === 0
      && (lastCapture == null || startedAt - lastCapture >= 86_400_000);
    if (restartOnce) await sourceStop(kind);
    if (!status.running || restartOnce) {
      if (!status.running && !retainedDiscoverFeeds.has(kind)) discoverStartedSources.set(kind, owner);
      await sourceStart(kind);
    }
    if (signal.aborted) {
      await stopDiscoverProbes(owner);
      return { stories: [], status: "empty" };
    }
    const snap = await waitForSourceRows(kind, 6_000, signal, !status.running || restartOnce ? startedAt - 1000 : undefined);
    if (!snap || signal?.aborted) return { stories: [], status: "empty" };
    const currentStatus = await sourceStatus(kind);
    const story = recommendSourceStory(kind, snap.stats, snap.sample, {
      discoverProbe: true,
      chartLimit: DISCOVER_STORY_LIMIT,
    });
    const stories = await buildDiscoverStoriesAsync([kind, snap.stats, snap.sample, story.charts, variantsPerSource(), {
      capturedAt: currentStatus.snapshot_captured_at ?? currentStatus.last_success_at ?? (currentStatus.last_ok_at != null ? currentStatus.last_ok_at * 1000 : Date.now()),
      snapshotCached: currentStatus.snapshot_stale === true || !!currentStatus.last_error,
    }], signal);
    return { stories, status: currentStatus.last_error ? "error" : stories.length ? "ok" : "empty" };
  } catch {
    return { stories: [], status: "error" };
  }
}

async function waitForWikiRows(maxWaitMs = 6_000, signal?: AbortSignal, previous?: QueryResult): Promise<Awaited<ReturnType<typeof streamSnapshot>> | null> {
  const started = Date.now();
  let delay = 400;
  while (Date.now() - started < maxWaitMs && !signal?.aborted) {
    const snap = await streamSnapshot(SOURCE_EXPLORE_ROWS);
    if (snap.sample.rows.length && (!previous || discoverSnapshotFingerprint(snap.sample) !== discoverSnapshotFingerprint(previous))) return snap;
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(900, Math.round(delay * 1.35));
  }
  return null;
}

async function probeWikiWithStatus(signal: AbortSignal, owner: symbol): Promise<{ stories: DiscoverStory[]; status: ProbeStatus }> {
  try {
    if (signal?.aborted) return { stories: [], status: "empty" };
    if (discoverStartedWiki) discoverStartedWiki = owner;
    const status = await streamStatus();
    if (signal?.aborted) return { stories: [], status: "empty" };
    if (!status.running) {
      if (!retainedDiscoverFeeds.has("wiki")) discoverStartedWiki = owner;
      await streamStart();
    }
    if (signal.aborted) {
      await stopDiscoverProbes(owner);
      return { stories: [], status: "empty" };
    }
    // A reconnected SSE stream may still contain yesterday's buffer. Wait for
    // an inserted event rather than stopping the probe before the first event.
    const previous = !status.running ? (await streamSnapshot(SOURCE_EXPLORE_ROWS)).sample : undefined;
    const snap = await waitForWikiRows(6_000, signal, previous);
    if (!snap || signal?.aborted) return { stories: [], status: "empty" };
    const story = recommendStreamStory(snap.stats, snap.sample, { discoverProbe: true });
    const stories = await buildDiscoverStoriesAsync(["wiki", snap.stats, snap.sample, story.charts, variantsPerSource(), { capturedAt: Date.now() }], signal);
    return { stories, status: stories.length ? "ok" : "empty" };
  } catch {
    return { stories: [], status: "error" };
  }
}

async function probeCuratedPack(pack: CuratedPack, signal: AbortSignal): Promise<DiscoverStory[]> {
  if (signal.aborted) return [];
  const fetched = await fetchCsvTextWeb(pack.url, { maxBytes: DISCOVER_PACK_MAX_BYTES });
  if (signal.aborted || !fetched.text.trim()) return [];
  const parsed = await parseCsvToInspectResultAsync(`${pack.id}.csv`, fetched.text);
  const sample = thinDiscoverRows(parsed.sample, SOURCE_EXPLORE_ROWS);
  if (!sample.rows.length || signal.aborted) return [];
  const charts = recommend(parsed.stats, sample, pack.title);
  const stories = await buildDiscoverStoriesAsync(
    [
      discoverPackKind(pack.id),
      parsed.stats,
      sample,
      charts,
      Math.min(variantsPerSource(), isMobileOs() ? DISCOVER_PACK_VARIANTS_MOBILE : DISCOVER_PACK_VARIANTS),
      {
        capturedAt: Date.now(),
        sourceUrl: pack.url,
        sourceCredit: pack.source,
        sourceHome: pack.url,
        category: discoverPackCategory(pack),
      },
    ],
    signal,
  );
  const lead = stories.find((story) => story.headline) ?? stories[0];
  if (lead) lead.score = Math.max(lead.score, 78);
  return stories;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    promise
      .then((v) => {
        clearTimeout(t);
        resolve(v);
      })
      .catch(() => {
        clearTimeout(t);
        resolve(null);
      });
  });
}

export interface DiscoverScanSummary {
  failedKinds: SourceKind[];
  emptyKinds: SourceKind[];
  timedOutKinds: SourceKind[];
  /** Feeds the Worker reports as down for hours — skipped instead of probed. */
  restingKinds: SourceKind[];
  wikiFailed: boolean;
  wikiTimedOut: boolean;
  /** Per-feed chart funnel from the latest build (generated → kept). */
  feedFunnels: Record<string, DiscoverFeedFunnel>;
  /** Slowest probes in the latest scan. */
  slowestFeeds: { kind: string; ms: number }[];
}

let lastDiscoverScanSummary: DiscoverScanSummary = {
  failedKinds: [],
  emptyKinds: [],
  timedOutKinds: [],
  restingKinds: [],
  wikiFailed: false,
  wikiTimedOut: false,
  feedFunnels: {},
  slowestFeeds: [],
};

export function getDiscoverScanSummary(): DiscoverScanSummary {
  return lastDiscoverScanSummary;
}

export interface ScanDiscoverOptions {
  limit?: number;
  includeWiki?: boolean;
  signal?: AbortSignal;
  /** Restrict upkeep to due feeds; a full daily sweep still uses every source. */
  kinds?: readonly DiscoverKind[];
  /** Partial refreshes merge with the gallery before committing. */
  commitCache?: boolean;
  /** Called as each story arrives (progressive UI). */
  onStory?: (story: DiscoverStory, soFar: DiscoverStory[]) => void;
}

/** Scan feeds in bounded, yielding batches; return a diverse set of ideas. */
export async function scanDiscoverStories(
  limitOrOpts: number | ScanDiscoverOptions = {},
): Promise<DiscoverStory[]> {
  const opts: ScanDiscoverOptions =
    typeof limitOrOpts === "number" ? { limit: limitOrOpts } : limitOrOpts;
  const limit = opts.limit ?? discoverStoryLimit();
  const includeWiki = opts.includeWiki !== false;
  const owner = Symbol("discover-scan");
  activeDiscoverScans.add(owner);
  const controller = new AbortController();
  const abort = () => controller.abort();
  opts.signal?.addEventListener("abort", abort, { once: true });
  if (opts.signal?.aborted) controller.abort();
  const isAborted = () => controller.signal.aborted;
  const collected: DiscoverStory[] = [];
  const summary: DiscoverScanSummary = {
    failedKinds: [],
    emptyKinds: [],
    timedOutKinds: [],
    restingKinds: [],
    wikiFailed: false,
    wikiTimedOut: false,
    feedFunnels: {},
    slowestFeeds: [],
  };
  lastBuildFunnel.clear();

  // Loved feeds survive the mobile cap and are probed first; hidden ones go last.
  const packList = typeof window === "undefined" ? [] : discoverPacksForScan(opts.kinds);
  const affinity = discoverAffinityMap([...SCAN_KINDS, "wiki", ...packList.map((pack) => discoverPackKind(pack.id))]);
  let pendingFlush: DiscoverStory[] = [];
  let flushScheduled = false;
  const flushPending = () => {
    flushScheduled = false;
    if (isAborted()) {
      pendingFlush = [];
      return;
    }
    if (!pendingFlush.length) return;
    const batch = pendingFlush;
    pendingFlush = [];
    for (const story of batch) collected.push(story);
    collected.sort((a, b) => b.score - a.score);
    const last = batch[batch.length - 1]!;
    opts.onStory?.(last, applyDiversityFilters(collected, limit, affinity));
  };
  const pushMany = (batch: DiscoverStory[]) => {
    if (isAborted()) return;
    if (!batch.length) return;
    pendingFlush.push(...batch);
    if (flushScheduled) return;
    flushScheduled = true;
    setTimeout(flushPending, collected.length ? 150 : 16);
  };

  // Skip feeds that have been failing for hours: each would only burn a 10 s
  // probe slot and a timeout. Health is advisory — unreachable means scan all.
  const { loadFeedHealth, isFeedResting } = await import("./sourceHealth");
  const health = await loadFeedHealth({ timeoutMs: 2_500 });
  const priority: readonly SourceKind[] = ["usgs", "hn", "meteo", "crypto", "spaceweather", "countries"];
  const orderedKinds = [...SCAN_KINDS].filter((kind) => {
    if (opts.kinds && !opts.kinds.includes(kind)) return false;
    if (isFeedResting(kind, health)) {
      summary.restingKinds.push(kind);
      const earlier = (getDiscoverStoryCache() ?? []).filter((story) => story.kind === kind);
      if (earlier.length) {
        pushMany(earlier.map((story) => ({
          ...story,
          blurb: story.blurb.startsWith("From earlier") ? story.blurb : `From earlier · ${story.blurb}`,
        })));
      }
      return false;
    }
    return true;
  }).sort((a, b) => {
    const order = (kind: SourceKind) => { const index = priority.indexOf(kind); return index < 0 ? priority.length : index; };
    const slow = lastDiscoverScanSummary.timedOutKinds;
    const late = (kind: SourceKind) => (slow.includes(kind) ? 1 : 0);
    return late(a) - late(b) || (affinity[b] ?? 0) - (affinity[a] ?? 0) || order(a) - order(b);
  });
  const feedTimings: { kind: string; ms: number }[] = [];
  const jobs: (() => Promise<void>)[] = orderedKinds.map((k) => async () => {
    if (isAborted()) return;
    const t0 = Date.now();
    const result = await withTimeout(probeKindWithStatus(k, controller.signal, owner), DISCOVER_TIMEOUT_MS[k] ?? 10_000);
    feedTimings.push({ kind: k, ms: Date.now() - t0 });
    if (isAborted()) return;
    if (result === null) {
      summary.timedOutKinds.push(k);
      return;
    }
    if (result.status === "error") summary.failedKinds.push(k);
    else if (result.status === "empty") summary.emptyKinds.push(k);
    pushMany(result.stories);
  });
  if (includeWiki && (!opts.kinds || opts.kinds.includes("wiki"))) {
    jobs.push(
      async () => {
        if (isAborted()) return;
        const result = await withTimeout(probeWikiWithStatus(controller.signal, owner), 10_000);
        if (isAborted()) return;
        if (result === null) {
          summary.wikiTimedOut = true;
          return;
        }
        if (result.status === "error") summary.wikiFailed = true;
        pushMany(result.stories);
      },
    );
  }
  if (packList.length) {
    const earlyIds = new Set(discoverPacksForScan().slice(0, discoverPackEarlyCount()).map((pack) => pack.id));
    const early = packList.filter((pack) => earlyIds.has(pack.id));
    const later = packList.filter((pack) => !early.some((item) => item.id === pack.id));
    const packJob = (pack: CuratedPack) => async () => {
      if (isAborted()) return;
      const stories = await withTimeout(probeCuratedPack(pack, controller.signal), DISCOVER_PACK_TIMEOUT_MS);
      if (isAborted() || !stories?.length) return;
      pushMany(stories);
    };
    const earlyJobs = early.map(packJob);
    const laterJobs = later.map(packJob);
    const mixed: (() => Promise<void>)[] = [];
    const waves = Math.max(jobs.length, earlyJobs.length);
    for (let i = 0; i < waves; i++) {
      if (earlyJobs[i]) mixed.push(earlyJobs[i]!);
      if (jobs[i]) mixed.push(jobs[i]!);
    }
    jobs.splice(0, jobs.length, ...mixed, ...laterJobs);
  }
  let nextJob = 0;
  const worker = async () => {
    while (!isAborted() && nextJob < jobs.length) {
      const job = jobs[nextJob++]!;
      await job();
      // Let taps, search and canvas paints run between completed feed jobs.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  await Promise.all(Array.from({ length: isMobileOs() ? 3 : 6 }, worker));
  opts.signal?.removeEventListener("abort", abort);
  if (isAborted()) {
    pendingFlush = [];
    await finishDiscoverProbes(owner);
    return [];
  }
  flushPending();
  if (!isAborted()) {
    for (const story of discoverMetricStories(collected)) collected.push(story);
  }
  controller.abort();
  await finishDiscoverProbes(owner);
  summary.feedFunnels = { ...getLastBuildFunnels() };
  summary.slowestFeeds = [...feedTimings].sort((a, b) => b.ms - a.ms).slice(0, 10);
  lastDiscoverScanSummary = summary;

  // Apply diversity filters before picking top stories (scores stay preference-free for the cache)
  const top = applyDiversityFilters(collected, limit, affinity);
  if (opts.commitCache !== false) setDiscoverStoryCache(top);
  if (top.length && opts.commitCache !== false) {
    void import("./discoverDailyCache").then(({ writeDiscoverDailyCache }) => writeDiscoverDailyCache(top));
  }
  return top;
}

/** Keep failed feeds and daily-sweep age; a partial check must not claim a full scan. */
export async function refreshDiscoverStories(
  stories: DiscoverStory[], kinds: readonly DiscoverKind[], signal?: AbortSignal,
): Promise<DiscoverStory[]> {
  if (!kinds.length) return stories;
  const updates = await scanDiscoverStories({ kinds, signal, commitCache: false });
  if (signal?.aborted || !updates.length) return stories;
  const captured = new Map<DiscoverKind, number>();
  for (const story of stories) captured.set(story.kind, Math.max(captured.get(story.kind) ?? 0, story.capturedAt ?? 0));
  const newer = updates.filter((story) => (story.capturedAt ?? 0) > (captured.get(story.kind) ?? 0));
  if (!newer.length) return stories;
  const changed = new Set(newer.map((story) => story.kind));
  const merged = [...stories.filter((story) => !changed.has(story.kind)), ...newer];
  const stamped = stampDiscoverDataChanges(stories, merged).map((story, i) => changed.has(story.kind) ? story : merged[i]!);
  const packKinds = [...new Set(stories.map((story) => story.kind).filter(isDiscoverPackKind))];
  return applyDiversityFilters(stamped, discoverStoryLimit(), discoverAffinityMap([...SCAN_KINDS, "wiki", ...packKinds]));
}

/**
 * Rank stories for Discover with soft diversity caps.
 * Quotas are relative to the *output* limit (not the huge candidate pool),
 * so one feed with dozens of chart variants can't flood the grid.
 * `affinity` (per feed kind, from sourcePreferences) only decides *which*
 * stories make the cut; returned stories keep their own scores and order.
 */
export function applyDiversityFilters(
  stories: DiscoverStory[],
  limit: number,
  affinity: Partial<Record<string, number>> = {},
): DiscoverStory[] {
  if (!stories.length || limit <= 0) return [];
  const byScore = (a: DiscoverStory, b: DiscoverStory) => b.score - a.score;
  const rank = (story: DiscoverStory) => story.score + (affinity[story.kind] ?? 0);
  const sorted = [...stories].sort((a, b) => rank(b) - rank(a));
  if (stories.length <= limit) return balanceDiscoverPacks(sorted, sorted, limit).sort(byScore);

  const maxPerSource = Math.max(2, Math.ceil(limit * 0.2));
  // Item 10: keep up to 4 chart families per feed before the soft source cap trims.
  const familySeed: DiscoverStory[] = [];
  const familiesBySource = new Map<string, Set<string>>();
  for (const story of sorted) {
    const fam = discoverFamily(story.chartKind);
    const seen = familiesBySource.get(story.kind) ?? new Set<string>();
    if (seen.size >= 4 || seen.has(fam)) continue;
    seen.add(fam);
    familiesBySource.set(story.kind, seen);
    familySeed.push(story);
  }
  const selected = orderDiscoverStories(
    [...familySeed, ...sorted.filter((s) => !familySeed.some((f) => f.id === s.id))],
    rank,
    limit,
    maxPerSource,
  );
  if (selected.length < limit) {
    const used = new Set(selected.map((s) => s.id));
    selected.push(...orderDiscoverStories(sorted.filter((s) => !used.has(s.id)), rank, limit - selected.length));
  }
  return balanceDiscoverPacks(keepDiscoverPackLeads(selected, sorted, limit), sorted, limit).sort(byScore);
}
