import { CHART_DEFINITION_LIST } from "../chartDefinitions";
// =================================================================
// Chart kind / recommendation types shared by every recs module.
// (split from recommendations.ts — LOOM-195; public API re-exported there)
// =================================================================

import { type GeoMapKind } from "../geoMapsRec";
import { type GpuSceneKind } from "../gpuScenesRec";
import { type OddChartKind } from "../oddChartsRec";

export type ChartKind =
  | "scatter"
  | "bar"
  | "histogram"
  | "line"
  | "heatmap"
  | "strip"
  | "box"
  | "area"
  | "pie"
  | "bubble"
  | "violin"
  | "radar"
  | "waterfall"
  | "lollipop"
  | "dumbbell"
  | "ridgeline"
  | "hexbin"
  | "funnel"
  | "parallel"
  | "treemap"
  | "sunburst"
  | "choropleth"
  | "forceBubble"
  | "sankey"
  | "network"
  | "arcDiagram"
  | "pareto"
  | "corrMatrix"
  | OddChartKind
  | GpuSceneKind
  | GeoMapKind;

/** Aggregation for Y (or theta) encoding — sum, average, median, count, min, max. */
export type YAggregateOption = "sum" | "mean" | "median" | "count" | "min" | "max";

export const Y_AGGREGATE_OPTIONS: { value: YAggregateOption; label: string }[] = [
  { value: "sum", label: "Sum" },
  { value: "mean", label: "Average" },
  { value: "median", label: "Median" },
  { value: "count", label: "Count" },
  { value: "min", label: "Min" },
  { value: "max", label: "Max" },
];

export type ChartSortOrder = "auto" | "value-desc" | "value-asc" | "label-asc" | "label-desc" | "source";

export const CHART_SORT_ORDERS: { value: ChartSortOrder; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "value-desc", label: "Value ↓" },
  { value: "value-asc", label: "Value ↑" },
  { value: "label-asc", label: "Label A–Z" },
  { value: "label-desc", label: "Label Z–A" },
  { value: "source", label: "Source order" },
];

/** Comparison overlay mode for ordered line / area / bar charts. */
export type ChartCompareMode = "off" | "half" | "yoy" | "mom" | "wow";

export const CHART_COMPARE_MODES: readonly {
  readonly value: ChartCompareMode;
  readonly label: string;
  readonly short: string;
  readonly title: string;
}[] = [
  { value: "off", label: "Off", short: "Off", title: "No comparison overlay" },
  { value: "half", label: "Earlier half", short: "Prev ½", title: "Overlay the earlier half of ordered X as a ghost comparison" },
  { value: "yoy", label: "Year over year", short: "YoY", title: "Compare against the prior year period (falls back to earlier half when span is shorter)" },
  { value: "mom", label: "Month over month", short: "MoM", title: "Compare against the prior month period (falls back to earlier half when span is shorter)" },
  { value: "wow", label: "Week over week", short: "WoW", title: "Compare against the prior week period (falls back to earlier half when span is shorter)" },
];

/** Resolve effective comparison mode while honoring legacy `comparePrevious`. */
export function resolveChartCompareMode(
  chart: Pick<ChartRecommendation, "compareMode" | "comparePrevious">,
): ChartCompareMode {
  if (
    chart.compareMode === "off" ||
    chart.compareMode === "half" ||
    chart.compareMode === "yoy" ||
    chart.compareMode === "mom" ||
    chart.compareMode === "wow"
  ) {
    return chart.compareMode;
  }
  return chart.comparePrevious ? "half" : "off";
}

/** Display options for chart-type selector (dot/line/rect/pie etc). */
export const CHART_KIND_OPTIONS: { value: ChartKind; label: string }[] = CHART_DEFINITION_LIST.map(({kind, label}) => ({value: kind, label}));

export interface ChartRecommendation {
  id: string;
  kind: ChartKind;
  title: string;
  subtitle: string;
  score: number;
  spec: object;
  xField: string;
  yField: string | null;
  colorField: string | null;
  /** Optional size encoding (scatter, strip). */
  sizeField?: string | null;
  /** Optional Z / depth encoding (scatter3d, terrain, iso). */
  zField?: string | null;
  /** Optional time encoding (trails, weave weft, firefly pulse). */
  timeField?: string | null;
  /** Optional entity id for trail ribbons. */
  trailId?: string | null;
  /** Optional row facet / small multiples (bar, line, area, scatter). */
  rowField?: string | null;
  /** Optional glow encoding (scatter): column drives glow on/off or intensity. */
  glowField?: string | null;
  /** Optional outline encoding (scatter): column drives stroke on/off or width. */
  outlineField?: string | null;
  /** Optional opacity encoding (scatter, strip): column drives per-point opacity. */
  opacityField?: string | null;
  /** Optional nominal field that cycles point shapes by category. */
  shapeField?: string | null;
  /** Optional field whose first grapheme is drawn as each point's emoji. */
  emojiField?: string | null;
  /** Semantic emoji for codes/categories, bound to its original column. */
  emojiMap?: import("../chartEmoji").ChartEmojiMap | null;
  /** Aggregation for Y (or theta) when chart type uses it: bar, line, area, pie. */
  yAggregate?: YAggregateOption | null;
  /** Cap categories by value rank (bar and similar). Null = default. */
  topN?: number | null;
  /**
   * Chunk color and shape into this many groups. Numbers become ranges;
   * categories keep the largest and roll the rest into Other. Null = each value.
   */
  groupInto?: number | null;
  /** Second numeric measure drawn as a dashed overlay (line / area). */
  y2Field?: string | null;
  /** Overlay the earlier half of a time series as “previous” (line / area). */
  comparePrevious?: boolean | null;
  /** Comparison period mode; keeps `comparePrevious` synced as `mode !== "off"`. */
  compareMode?: ChartCompareMode | null;
  /** Bar + Color: grouped (dodge), stacked, or 100% stacked. */
  barStackMode?: "grouped" | "stacked" | "percent" | null;
  /** Rolling mean window on line / area (points along X). */
  rollingWindow?: 7 | 30 | null;
  /** Y axis scale for magnitude charts. */
  yScale?: "linear" | "log" | "symlog" | null;
  /** Rebase multi-series line/area for fair compare. */
  seriesNormalize?: "index100" | "zscore" | null;
  /** Index-100 base bucket key along X (defaults to first finite point). */
  normalizeBaseKey?: string | null;
  /** Correlation matrix: Pearson (linear) or Spearman (rank). */
  corrMethod?: "pearson" | "spearman" | null;
  /** Scatter: draw residual stems vs linear fit. */
  residualOverlay?: boolean | null;
  /** Scatter/line: ring z-score outlier rows on the measure. */
  anomalyHighlight?: boolean | null;
  /** Bump: plot Δrank instead of absolute rank. */
  bumpMode?: "rank" | "delta" | null;
  /** Word cloud: one spiral, a two-sided comparison, or one cloud per group. */
  wordCloudMode?: "cloud" | "compare" | "grid" | null;
  /** Pyramid: shared / independent / auto arm scales. */
  pyramidScaleMode?: "auto" | "shared" | "independent" | null;
  /** Dual-measure / compare: show signed Δ or % change on marks. */
  deltaDisplay?: "off" | "diff" | "pct" | null;
  /** Timestamp column used to slice rows (independent of X). */
  timeWindowField?: string | null;
  /** Keep rows in this window, counted back from the newest value, or a custom YYYY-MM-DD..YYYY-MM-DD range. */
  timeWindow?: import("../chartTime").ChartTimeRange | null;
  /** Category sort order for bar, lollipop, pareto, funnel, pyramid. */
  sortOrder?: ChartSortOrder | null;
  /** Explicit tooltip column names; when unset, encoding fields are used. */
  tooltipFields?: string[] | null;
  /** Identity column for cross-chart tooltip link / lock (L key). */
  tooltipKeyField?: string | null;
  /** Bar-like layout: measure grows up / down / left / right (null = auto). */
  layoutDirection?: "auto" | "up" | "down" | "right" | "left" | null;
  /** High values draw as the low end of size, color, opacity, glow, outline, or depth. */
  channelInvert?: import("../channelInvert").ChannelInvert | null;
  /**
   * Analysis layers a story opens with (single-series line charts): a forecast band and / or
   * anomaly rings, applied once when the chart becomes active and the person hasn't set their own.
   */
  analysisPreset?: {
    forecast?: { horizon: number; horizonMonths?: number; method: import("../timeSeriesAnalysis").ForecastMethod; season?: number };
    anomaly?: { window: number; threshold: number };
  } | null;
}
