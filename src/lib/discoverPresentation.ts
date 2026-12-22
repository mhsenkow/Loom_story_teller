// =================================================================
// Discover presentation — settings, search and a varied opening page.
// Shared by the landing cards and filters; recommendations remain the
// source of truth for every setting applied when a story opens.
// =================================================================

import type { DiscoverStory } from "./discoverStories";
import {
  CHART_KIND_OPTIONS,
  type ChartRecommendation,
} from "./recommendations";
import {
  applyChartTimeWindow,
  chartDataTimeSpan,
  chartTimeWindowLabel,
  fieldTimeGrain,
  periodGrainOf,
  formatChartTimeSpanRange,
  pickDefaultTimeField,
} from "./chartTime";
import { discoverFamily, DISCOVER_FAMILIES, discoverQuestionKey } from "./discoverChartCatalog";
import { orderDiscoverStories } from "./discoverRanking";
import { isGeoFamilyKind } from "./geoMaps";
import { isDiscoverPackKind } from "./discoverPacks";
import { SOURCE_BY_KIND, type SourceKind } from "./sourceRegistry";
import { isPictureChartKind } from "./discoverPictureCharts";
import { freshnessForPoll, matchesCatalogSearch } from "./sourceCatalog";

/** Desktop opening page; phone uses the same constant but gallery height is tighter. */
export const DISCOVER_PAGE_SIZE = 36;

export const DISCOVER_SEARCH_SUGGESTIONS = [
  "quakes",
  "inflation",
  "flights",
  "debt",
  "carbon",
] as const;

export const DISCOVER_QUICK_JUMPS = [
  { id: "all", label: "All" },
  { id: "economy", label: "Economy" },
  { id: "climate", label: "Climate & Energy" },
  { id: "earth-space", label: "Earth & Space" },
  { id: "maps", label: "Maps" },
  { id: "3d", label: "3D & Cubes" },
  { id: "picture", label: "Picture charts" },
] as const;

export type DiscoverQuickJumpId = (typeof DISCOVER_QUICK_JUMPS)[number]["id"];

const DISCOVER_3D_KINDS = new Set<string>([
  "scatter3d",
  "dataCube",
  "globe",
  "globeTrail",
  "firefly",
  "quakeTerrain",
  "trailRibbon",
  "isoBars",
  "isoScatter",
]);

/** Fast one-tap topic / geometry filter for the Discover modal pill bar. */
export function matchesDiscoverQuickJump(
  story: DiscoverStory,
  jump: DiscoverQuickJumpId,
): boolean {
  if (jump === "all") return true;
  if (jump === "maps") return isGeoFamilyKind(story.chartKind);
  if (jump === "3d") return DISCOVER_3D_KINDS.has(story.chartKind);
  if (jump === "picture") return isPictureChartKind(story.chartKind);
  const topics = SOURCE_BY_KIND[story.kind as SourceKind]?.topics ?? [];
  const cat = story.category;
  if (jump === "economy") {
    return (
      cat === "Economy" ||
      cat === "Markets" ||
      cat === "US" ||
      topics.includes("economy") ||
      topics.includes("markets")
    );
  }
  if (jump === "climate") {
    return (
      cat === "Climate" ||
      cat === "Energy" ||
      cat === "Air" ||
      cat === "Weather" ||
      topics.includes("climate") ||
      topics.includes("energy") ||
      topics.includes("environment")
    );
  }
  if (jump === "earth-space") {
    return (
      cat === "Earth" ||
      cat === "Space" ||
      topics.includes("space") ||
      topics.includes("disasters")
    );
  }
  return true;
}

export type DiscoverFreshnessBadge = {
  tier: "live" | "daily" | "archive";
  label: "Live" | "Daily" | "Archive";
};

/** Compact scannability badge matching sourceCatalog polling cadence rules. */
export function discoverFreshnessBadge(story: DiscoverStory): DiscoverFreshnessBadge {
  if (story.kind === "wiki") return { tier: "live", label: "Live" };
  if (isDiscoverPackKind(story.kind)) return { tier: "archive", label: "Archive" };
  const def = SOURCE_BY_KIND[story.kind as SourceKind];
  if (!def) return { tier: "archive", label: "Archive" };
  const kind = freshnessForPoll(def.pollMs);
  if (kind === "live") return { tier: "live", label: "Live" };
  if (kind === "daily") return { tier: "daily", label: "Daily" };
  return { tier: "archive", label: "Archive" };
}

/**
 * Pick a high-scoring unseen story for the "Surprise me" action.
 * Prefers the top half of stories by score (avoiding the very first lead card
 * when alternatives exist) and falls back cleanly if all have been seen.
 */
export function pickSurpriseStory(
  stories: DiscoverStory[],
  seenIds: ReadonlySet<string>,
  random: () => number = Math.random,
): DiscoverStory | null {
  if (stories.length === 0) return null;
  if (stories.length === 1) return stories[0]!;
  const sorted = [...stories].sort((a, b) => b.score - a.score);
  const topHalf = sorted.slice(0, Math.max(2, Math.ceil(sorted.length / 2)));
  const unseenTop = topHalf.filter((s) => !seenIds.has(s.id));
  const unseenAll = unseenTop.length ? unseenTop : sorted.filter((s) => !seenIds.has(s.id));
  const candidates = unseenAll.length ? unseenAll : topHalf;
  const withoutLead =
    candidates.length > 1 ? candidates.filter((s) => s.id !== stories[0]!.id) : candidates;
  const pool = withoutLead.length ? withoutLead : candidates;
  const idx = Math.floor(Math.min(0.999999, Math.max(0, random())) * pool.length);
  return pool[idx] ?? pool[0] ?? null;
}
export interface DiscoverStoryGroup {
  id: string;
  stories: DiscoverStory[];
}

/** Group the same question across chart kinds and presentation settings. */
export function groupDiscoverStories(
  stories: DiscoverStory[],
): DiscoverStoryGroup[] {
  const groups = new Map<string, DiscoverStoryGroup>();
  for (const story of stories) {
    const chart = story.chart;
    const id = discoverQuestionKey(story.kind, chart);
    const group = groups.get(id);
    if (group) group.stories.push(story);
    else groups.set(id, { id, stories: [story] });
  }
  // The feed's headline is the card for its question, even when a sibling scored higher.
  for (const g of groups.values()) {
    const i = g.stories.findIndex((s) => s.headline);
    if (i > 0) g.stories.unshift(...g.stories.splice(i, 1));
  }
  return [...groups.values()];
}
export const DISCOVER_SETTING_FILTERS = [
  { value: "all", label: "Any settings" },
  { value: "compare", label: "Comparisons & Δ" },
  { value: "facet", label: "Small multiples" },
  { value: "window", label: "Time windows" },
  { value: "stack", label: "Stacked & grouped" },
  { value: "transform", label: "Trends & transforms" },
  { value: "symbols", label: "Emoji & shapes" },
] as const;
export type DiscoverSettingFilter =
  (typeof DISCOVER_SETTING_FILTERS)[number]["value"];

export function matchesDiscoverSetting(
  chart: ChartRecommendation,
  setting: DiscoverSettingFilter,
): boolean {
  switch (setting) {
    case "symbols":
      return !!(chart.emojiField || chart.shapeField);
    case "compare":
      return !!(
        chart.y2Field ||
        chart.comparePrevious ||
        (chart.sizeField &&
          ["pyramid", "slope", "dumbbell"].includes(chart.kind)) ||
        chart.bumpMode === "delta" ||
        chart.wordCloudMode === "compare" ||
        chart.wordCloudMode === "grid"
      );
    case "facet":
      return !!chart.rowField;
    case "window":
      return !!chart.timeWindow && chart.timeWindow !== "all";
    case "stack":
      return !!chart.barStackMode;
    case "transform":
      return !!(
        chart.rollingWindow ||
        chart.seriesNormalize ||
        chart.residualOverlay ||
        chart.anomalyHighlight ||
        (chart.yScale && chart.yScale !== "linear")
      );
    default:
      return true;
  }
}

export function discoverChartLabel(kind: string): string {
  if (kind === "maps") return "Maps";
  if (kind.startsWith("family:")) return DISCOVER_FAMILIES[kind.slice(7) as keyof typeof DISCOVER_FAMILIES]?.label ?? kind;
  return (
    CHART_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? kind
  );
}

/** Human-readable settings, including the variants that share one chart kind. */
export function discoverChartSettings(chart: ChartRecommendation): string[] {
  const settings: string[] = [];
  if (chart.timeWindow && chart.timeWindow !== "all") {
    // Year / month columns read as "Latest year" / "Last 12 months", not "1y".
    const grain = fieldTimeGrain(chart.timeWindowField);
    settings.push(`Window · ${(grain && chartTimeWindowLabel(chart.timeWindow, "sample", grain)) || chart.timeWindow}`);
  }
  if (chart.rowField) settings.push(`Facet · ${chart.rowField}`);
  if (chart.shapeField) settings.push(`Shapes · ${chart.shapeField}`);
  if (chart.emojiField) settings.push(`Emoji · ${chart.emojiField}`);
  if (chart.zField) settings.push(`Depth · ${chart.zField}`);
  if (chart.timeField) settings.push(`Time · ${chart.timeField}`);
  if (chart.trailId) settings.push(`Trails · ${chart.trailId}`);
  if (chart.layoutDirection && chart.layoutDirection !== "auto") settings.push(`Direction · ${chart.layoutDirection}`);
  if (chart.channelInvert && Object.values(chart.channelInvert).some(Boolean)) settings.push("Inverted channels");
  if (chart.topN != null) settings.push(`Top ${chart.topN}`);
  if (chart.barStackMode === "stacked") settings.push("Stacked");
  if (chart.barStackMode === "percent") settings.push("100% stacked");
  if (chart.barStackMode === "grouped") settings.push("Grouped");
  if (chart.yAggregate)
    settings.push(chart.yAggregate === "mean" ? "Average" : chart.yAggregate);
  if (chart.y2Field) settings.push(`Compare · ${chart.y2Field}`);
  if (chart.comparePrevious) settings.push("Earlier-half comparison");
  if (chart.deltaDisplay === "diff") settings.push("Δ difference");
  if (chart.deltaDisplay === "pct") settings.push("% difference");
  if (chart.pyramidScaleMode)
    settings.push(
      chart.pyramidScaleMode === "shared"
        ? "Same scale"
        : chart.pyramidScaleMode === "independent"
          ? "Separate scales"
          : "Auto scales",
    );
  if (chart.rollingWindow)
    settings.push(`Rolling average · ${chart.rollingWindow}`);
  if (chart.yScale && chart.yScale !== "linear")
    settings.push(`${chart.yScale} scale`);
  if (chart.seriesNormalize === "index100") settings.push("Indexed to 100");
  if (chart.seriesNormalize === "zscore") settings.push("Z-score");
  if (chart.residualOverlay) settings.push("Residuals");
  if (chart.anomalyHighlight) settings.push("Anomalies");
  if (chart.bumpMode === "delta") settings.push("Δ rank");
  if (chart.wordCloudMode === "compare") settings.push("Word comparison");
  if (chart.wordCloudMode === "grid") settings.push("Word cloud grid");
  return settings;
}

export function matchesDiscoverSearch(
  story: DiscoverStory,
  query: string,
): boolean {
  if (!query.trim()) return true;
  const haystack = [
    story.hook,
    story.blurb,
    story.category,
    story.fileName,
    story.kind,
    story.insight?.label,
    story.insight?.detail,
    DISCOVER_FAMILIES[discoverFamily(story.chartKind)].label,
    DISCOVER_FAMILIES[discoverFamily(story.chartKind)].prompt,
    discoverChartLabel(story.chartKind),
    story.chart.xField,
    story.chart.yField,
    story.chart.sizeField,
    story.chart.colorField,
    story.chart.y2Field,
    story.chart.zField,
    story.chart.rowField,
    ...discoverChartSettings(story.chart),
  ].join(" ");
  return matchesCatalogSearch(haystack, query);
}

/**
 * Interleave sources and chart kinds even when the entire pool fits the cap.
 * `scoreOf` lets display add per-source affinity without touching `story.score`
 * (the cached daily scan stays preference-free).
 */
export function rankDiscoverStories(
  stories: DiscoverStory[],
  scoreOf: (story: DiscoverStory) => number = (story) => story.score,
): DiscoverStory[] {
  return orderDiscoverStories(stories, scoreOf);
}

export function discoverEvidence(story: DiscoverStory): {
  coverage: string;
  shortCoverage: string;
  period: string | null;
  cached: boolean;
} {
  const timed = applyChartTimeWindow(
    story.sample.rows,
    story.sample.columns,
    story.chart,
  );
  const count = timed.rows.length;
  const total = story.sample.total_rows;
  const coverage = timed.filtered
    ? `${count.toLocaleString()} rows in window`
    : total > count
      ? `${count.toLocaleString()} of ${total.toLocaleString()} rows`
      : `${count.toLocaleString()} rows`;
  const shortCoverage = timed.filtered
    ? `${count.toLocaleString()} in window`
    : total > count
      ? `${count.toLocaleString()}/${total.toLocaleString()} rows`
      : `${count.toLocaleString()} rows`;
  const field =
    story.chart.timeWindowField ??
    pickDefaultTimeField(story.stats, story.chart);
  const span = chartDataTimeSpan(timed.rows, story.sample.columns, field);
  const window = chartTimeWindowLabel(
    story.chart.timeWindow,
    timed.mode ?? undefined,
    fieldTimeGrain(field),
  );
  return {
    coverage,
    shortCoverage,
    period: span && field ? formatChartTimeSpanRange(span.minMs, span.maxMs, periodGrainOf(timed.rows, story.sample.columns, field)) : window,
    cached: story.snapshotCached === true,
  };
}
