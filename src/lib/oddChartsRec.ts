// =================================================================
// Loom — Odd chart recommendations (no Canvas render)
// =================================================================

import type { ColumnInfo } from "./queryTypes";
import type { ChartKind, ChartRecommendation, YAggregateOption } from "./recommendations";
import { VIZ_CATEGORICAL } from "./chartPalettes";
import { recRandom } from "./seededRandom";
import { inferColumnType } from "./columnClassify";
import { isMeasureColumn } from "./recs/columns";
import { ART_CHART_KINDS, ART_CHART_LABELS } from "./artChartKinds";
import { BLOB_CHART_KINDS, BLOB_CHART_LABELS } from "./blobChartKinds";

export const ODD_CHART_KINDS = [
  "bucketField",
  "beeswarm",
  "chernoff",
  "glyphStar",
  "waffle",
  "isotype",
  "pyramid",
  "slope",
  "bump",
  "stream",
  "horizon",
  "spiral",
  "radialBar",
  "chord",
  "voronoi",
  "isoBars",
  "isoScatter",
  "flower",
  "mosaic",
  "contour",
  "calendar",
  "rose",
  "ecdf",
  "sparkGrid",
  "density",
  "qq",
  "connectedScatter",
  "stripes",
  "wordCloud",
  "errorBars",
  "gantt",
  "rangeBar",
  "bullet",
  "alluvial",
  "dotPlot",
  "combo",
  "divergingBar",
  "candlestick",
  "fan",
  "windRose",
  "icicle",
  ...ART_CHART_KINDS,
  ...BLOB_CHART_KINDS,
] as const;

export type OddChartKind = (typeof ODD_CHART_KINDS)[number];

export const ODD_CHART_KIND_OPTIONS: { value: OddChartKind; label: string }[] = [
  { value: "bucketField", label: "Bucket field" },
  { value: "beeswarm", label: "Beeswarm" },
  { value: "chernoff", label: "Chernoff faces" },
  { value: "glyphStar", label: "Star glyphs" },
  { value: "waffle", label: "Waffle" },
  { value: "isotype", label: "Isotype units" },
  { value: "pyramid", label: "Mirror pyramid" },
  { value: "slope", label: "Slope" },
  { value: "bump", label: "Bump ranks" },
  { value: "stream", label: "Streamgraph" },
  { value: "horizon", label: "Horizon" },
  { value: "spiral", label: "Time spiral" },
  { value: "radialBar", label: "Radial bars" },
  { value: "chord", label: "Chord" },
  { value: "voronoi", label: "Voronoi" },
  { value: "isoBars", label: "Isometric bars" },
  { value: "isoScatter", label: "Isometric scatter" },
  { value: "flower", label: "Flower petals" },
  { value: "mosaic", label: "Mosaic" },
  { value: "contour", label: "Density contour" },
  { value: "calendar", label: "Calendar heatmap" },
  { value: "rose", label: "Nightingale rose" },
  { value: "ecdf", label: "ECDF (cumulative)" },
  { value: "sparkGrid", label: "Sparkline grid" },
  { value: "density", label: "Density curve" },
  { value: "qq", label: "Q–Q plot" },
  { value: "connectedScatter", label: "Connected scatter" },
  { value: "stripes", label: "Warming stripes" },
  { value: "wordCloud", label: "Word cloud" },
  { value: "errorBars", label: "Mean ± CI dots" },
  { value: "gantt", label: "Gantt timeline" },
  { value: "rangeBar", label: "Range bars" },
  { value: "bullet", label: "Bullet" },
  { value: "alluvial", label: "Alluvial" },
  { value: "dotPlot", label: "Dot plot" },
  { value: "combo", label: "Combo bars+line" },
  { value: "divergingBar", label: "Diverging bars" },
  { value: "candlestick", label: "Candlestick" },
  { value: "fan", label: "Fan chart" },
  { value: "windRose", label: "Wind rose" },
  { value: "icicle", label: "Icicle" },
  ...ART_CHART_KINDS.map((value) => ({ value, label: ART_CHART_LABELS[value] })),
  ...BLOB_CHART_KINDS.map((value) => ({ value, label: BLOB_CHART_LABELS[value] })),
];

export function isOddChartKind(kind: string): kind is OddChartKind {
  return (ODD_CHART_KINDS as readonly string[]).includes(kind);
}

export const ODD_NON_CARTESIAN = new Set<string>([
  "bucketField",
  "chernoff",
  "glyphStar",
  "waffle",
  "isotype",
  "radialBar",
  "chord",
  "flower",
  "spiral",
  "isoBars",
  "isoScatter",
  "mosaic",
  "calendar",
  "rose",
  "sparkGrid",
  "stripes",
  "wordCloud",
  "alluvial",
  "windRose",
  "icicle",
  // Pictorial art kinds draw their own frame (no edge axes) — inkWash keeps the plot gutter for brush ticks.
  "meadow",
  "bakedPie",
  "stainedGlass",
  "constellation",
  "treeRings",
  "crossStitch",
  "skyline",
  "solarSystem",
  "bookshelf",
  // Blob (organic) kinds paint their own frame — densityJelly keeps the plot gutter for its axes.
  "gooClusters",
  "voronoiTreemap",
  "cellCulture",
  "inkBlot",
  "slimeMold",
  "soapFoam",
  "amoeba",
  "pebbleCairn",
  "lavaLamp",
]);

export interface OddRenderOpts {
  /** Stage plot rect (picture kinds get asymmetric bounds from chartSpace.pictureKindPlotBounds). */
  plotBounds?: { left: number; top: number; right: number; bottom: number };
  /** Category sort order for categorical odd charts (pyramid). */
  sortOrder?: import("./recs/types").ChartSortOrder | null;
  axisStyle?: string;
  axisLineColor?: string;
  axisLineWidth?: number;
  showGrid?: boolean;
  gridStyle?: string;
  gridOpacity?: number;
  tickCount?: number;
  /** Reader-facing names parallel to columns (axes, legends, captions). Never used for lookup. */
  fieldDisplayNames?: string[];
  lineCap?: CanvasLineCap;
  lineJoin?: CanvasLineJoin;
  colors: string[];
  opacity?: number;
  fontFamily?: string;
  axisLabelColor?: string;
  axisFontSize?: number;
  /** Visual → tick label rotation (degrees) for continuous X ticks. */
  tickRotation?: number;
  themeText?: string;
  themeMuted?: string;
  themeBorder?: string;
  showDataLabels?: boolean;
  pointSize?: number;
  /** Point marks: one shape / emoji for all, or per category (see markSymbols). */
  markShape?: string;
  markerMode?: "shape" | "emoji";
  markEmoji?: string;
  shapeField?: string | null;
  emojiField?: string | null;
  emojiMap?: import("./chartEmoji").ChartEmojiMap | null;
  continuousStops?: string[];
  yAggregate?: YAggregateOption | null;
  /** Theme background (for halos / contrast); falls back to the document theme. */
  themeBg?: string;
  /** "none" suppresses the renderer's own color legend; otherwise it draws one when a color field is encoded. */
  legendPosition?: string | null;
  /** Cap categories (waffle / radial / iso bars) when Encoding Top N is set. */
  topN?: number | null;
  /** Bump: absolute rank or Δrank over time. */
  bumpMode?: "rank" | "delta" | null;
  /** Word cloud layout. Null and "cloud" are the single spiral. */
  wordCloudMode?: "cloud" | "compare" | "grid" | null;
  /** Face for the words themselves. Empty uses the chart font. */
  wordCloudFont?: string | null;
  /** Spiral from the center, horizontal rows, or vertical columns. */
  wordCloudArrange?: "spiral" | "rows" | "columns" | null;
  /** Largest-word size, 0.6–1.6. */
  wordCloudScale?: number | null;
  wordCloudWeight?: "ranked" | "even" | "heavy" | null;
  wordCloudGap?: number;
  wordCloudSizing?: "sqrt" | "linear" | "log";
  /** Pyramid: shared vs independent arm domains (auto picks by magnitude ratio). */
  pyramidScaleMode?: "auto" | "shared" | "independent" | null;
  /** Show signed Δ or % between Left/Right or Start/End. */
  deltaDisplay?: "off" | "diff" | "pct" | null;
  /** Bar grow / iso floor orientation (Encoding → Direction). */
  layoutDirection?: "auto" | "up" | "down" | "right" | "left" | null;
  channelInvert?: import("./channelInvert").ChannelInvert;
  /** Registered hover targets (LOOM-020). */
  hits?: import("./chartTooltip").HitTarget[];
}

type ColType = "quantitative" | "nominal" | "temporal";

/**
 * Same classifier as the main recommender (columnClassify) so odd charts agree on
 * what is a date: whole-number `year` columns are time, and plural names such as
 * `districts` / `reports` are categories (the old /ts$/ name test called them dates).
 */
export function inferType(
  dt: string,
  colName?: string,
  minVal?: string | null,
  maxVal?: string | null,
): ColType {
  return inferColumnType(dt, colName, minVal, maxVal);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function jitter(seed: string, i: number): number {
  const h = hash(`${seed}:${i}`);
  return (h % 10000) / 10000;
}

export function agg(vals: number[], how: YAggregateOption = "sum"): number {
  if (vals.length === 0) return 0;
  if (how === "count") return vals.length;
  if (how === "mean") return vals.reduce((a, b) => a + b, 0) / vals.length;
  if (how === "median") {
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  if (how === "min") return Math.min(...vals);
  if (how === "max") return Math.max(...vals);
  return vals.reduce((a, b) => a + b, 0);
}

export function numColsOf(columns: ColumnInfo[]) {
  return columns.filter((c) => inferType(c.data_type, c.name, c.min_value, c.max_value) === "quantitative");
}
export function nomColsOf(columns: ColumnInfo[]) {
  return columns.filter((c) => inferType(c.data_type, c.name, c.min_value, c.max_value) === "nominal");
}
export function timeColsOf(columns: ColumnInfo[]) {
  return columns.filter((c) => inferType(c.data_type, c.name, c.min_value, c.max_value) === "temporal");
}

function pick<T>(arr: T[]): T | undefined {
  return arr[Math.floor(recRandom() * arr.length)];
}

export function groupSum(
  rows: unknown[][],
  xi: number,
  yi: number,
  how: YAggregateOption = "sum",
): [string, number][] {
  const m = new Map<string, number[]>();
  for (const r of rows) {
    const k = String(r[xi] ?? "");
    if (!m.has(k)) m.set(k, []);
    const value = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
    if (Number.isFinite(value)) m.get(k)!.push(value);
  }
  return [...m.entries()]
    .filter(([, vs]) => vs.length > 0)
    .map(([k, vs]) => [k, agg(vs, how)] as [string, number])
    .sort((a, b) => b[1] - a[1]);
}

/** Per-word totals for each Compare-by group, plus each group's overall weight. */
export function wordTotalsByGroup(
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  how: YAggregateOption = "sum",
): { byWord: Map<string, Map<string, number>>; groupWeight: Map<string, number> } {
  const raw = new Map<string, Map<string, number[]>>();
  for (const r of rows) {
    const word = String(r[xi] ?? "");
    const group = String(r[ci] ?? "");
    if (!word.trim() || word === "null" || !group.trim() || group === "null") continue;
    const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
    if (!Number.isFinite(v)) continue;
    let groups = raw.get(word);
    if (!groups) raw.set(word, (groups = new Map()));
    const bucket = groups.get(group);
    if (bucket) bucket.push(v);
    else groups.set(group, [v]);
  }
  const byWord = new Map<string, Map<string, number>>();
  const groupWeight = new Map<string, number>();
  for (const [word, groups] of raw) {
    const summed = new Map<string, number>();
    for (const [group, vs] of groups) {
      const n = agg(vs, how);
      if (!(n > 0)) continue;
      summed.set(group, n);
      groupWeight.set(group, (groupWeight.get(group) ?? 0) + n);
    }
    if (summed.size) byWord.set(word, summed);
  }
  return { byWord, groupWeight };
}

/** Groups with the largest totals, heaviest first. */
export function topGroupsByWeight(weight: Map<string, number>, cap: number): string[] {
  return [...weight.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(0, cap))
    .map(([name]) => name);
}

/** One group's words, heaviest first. A word can belong to more than one group. */
export function wordsForCloudGroup(
  byWord: Map<string, Map<string, number>>,
  group: string,
): [string, number][] {
  return [...byWord.entries()]
    .map(([word, totals]) => [word, totals.get(group) ?? 0] as [string, number])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/**
 * Two clouds when Compare by is not a small set of groups (a market-cap
 * column has one value per name). Higher half on the left, lower on the right.
 * Size stays the group's total; the split uses that total, or the numeric
 * group label when every label is a number.
 */
export function splitWordCloudHalves(
  byWord: Map<string, Map<string, number>>,
): { higher: [string, number][]; lower: [string, number][] } {
  const ranked: { word: string; size: number; stat: number }[] = [];
  for (const [word, groups] of byWord) {
    let size = 0;
    const keyNums: number[] = [];
    for (const [group, v] of groups) {
      size += v;
      const n = Number(String(group).replace(/,/g, ""));
      if (Number.isFinite(n)) keyNums.push(n);
    }
    if (!(size > 0)) continue;
    const stat = keyNums.length === groups.size && keyNums.length > 0 ? Math.max(...keyNums) : size;
    ranked.push({ word, size, stat });
  }
  ranked.sort((a, b) => b.stat - a.stat || b.size - a.size || a.word.localeCompare(b.word));
  const mid = Math.ceil(ranked.length / 2);
  const toPairs = (list: typeof ranked): [string, number][] =>
    list
      .map((w) => [w.word, w.size] as [string, number])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { higher: toPairs(ranked.slice(0, mid)), lower: toPairs(ranked.slice(mid)) };
}

/** A low-cardinality column to compare a word cloud against. Two values → Compare; 3–8 → Grid. */
export function wordCloudCompareColumn(
  columns: ColumnInfo[],
  wordField: string,
): { name: string; mode: "compare" | "grid" } | null {
  const groups = nomColsOf(columns).filter(
    (c) => c.name !== wordField && c.distinct_count >= 2 && c.distinct_count <= 8,
  );
  const two = groups.find((c) => c.distinct_count === 2);
  if (two) return { name: two.name, mode: "compare" };
  const grid = [...groups].sort((a, b) => a.distinct_count - b.distinct_count || a.name.localeCompare(b.name))[0];
  return grid ? { name: grid.name, mode: "grid" } : null;
}

/** Strict numeric parse: null / "" / non-numeric strings are NaN (Number(null) would be 0). */
export function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/,/g, ""));
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

// ---------------------------------------------------------------------------
// Spec / encoding helpers (called from recommendations.ts)
// ---------------------------------------------------------------------------

export function oddChartDataSupport(
  columns: ColumnInfo[],
  kind: OddChartKind,
): { ok: boolean; reason: string } {
  const num = numColsOf(columns);
  const nom = nomColsOf(columns);
  const time = timeColsOf(columns);
  const nomN = (lo: number, hi: number) => nom.filter((c) => c.distinct_count >= lo && c.distinct_count <= hi);

  switch (kind) {
    case "bucketField":
    case "beeswarm":
      return nomN(2, 12).length >= 1 && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a bucket category (2–12) + numeric" };
    case "chernoff":
    case "glyphStar":
    case "flower":
      return nomN(2, 16).length >= 1 && num.length >= 3
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–16) + ≥3 numeric features" };
    case "waffle":
    case "isotype":
    case "radialBar":
    case "isoBars":
      return nomN(2, 20).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–20)" };
    case "pyramid":
    case "slope":
      return nomN(2, 20).length >= 1 && num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category + two numeric measures" };
    case "bump":
    case "stream":
    case "horizon":
    case "spiral":
      return (time.length > 0 || nom.length > 0) && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a time/order column + numeric" };
    case "chord":
    case "mosaic":
      return nom.filter((c) => c.distinct_count >= 2 && c.distinct_count <= 12).length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need two categories (2–12 each)" };
    case "voronoi":
    case "isoScatter":
    case "contour":
      return num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need ≥2 numeric columns" };
    case "calendar":
      return time.length > 0
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a date column" };
    case "rose":
      return nomN(2, 40).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40)" };
    case "ecdf":
      return num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a numeric column" };
    case "sparkGrid":
    case "stripes":
      return (time.length > 0 || nom.length > 0) && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a time/order column + numeric" };
    case "density":
    case "qq":
      return num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a numeric column" };
    case "connectedScatter":
      return num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need ≥2 numeric columns" };
    case "wordCloud":
      return nom.filter((c) => c.distinct_count >= 5).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a text column with at least five distinct values" };
    case "errorBars":
      return nomN(2, 40).length >= 1 && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40) + numeric" };
    case "gantt":
      return nomN(2, 40).length >= 1 && (time.length >= 1 || num.length >= 1)
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40) + a time or numeric span" };
    case "rangeBar":
      return nomN(2, 40).length >= 1 && num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40) + two numeric measures" };
    case "bullet":
      return nomN(2, 40).length >= 1 && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40) + a numeric value" };
    case "alluvial":
      return nom.filter((c) => c.distinct_count >= 2 && c.distinct_count <= 20).length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need two categories (2–20 each)" };
    case "dotPlot":
      return nomN(2, 40).length >= 1 && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40) + numeric" };
    case "combo":
      return (time.length > 0 || nom.length > 0) && num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a time/order column + two numeric measures" };
    case "divergingBar":
      return nomN(2, 40).length >= 1 && num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40) + two numeric measures" };
    case "candlestick":
      return time.length >= 1 && num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a date column + ≥2 numeric (open/close…)" };
    case "fan":
      return (time.length > 0 || nom.length > 0) && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a time/order column + numeric" };
    case "windRose":
      return num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a numeric direction or speed column" };
    case "icicle":
      return nom.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category column" };
    // ---- art kinds -------------------------------------------------------
    case "bakedPie":
    case "solarSystem":
      return nomN(2, 40).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40)" };
    case "stainedGlass":
    case "skyline":
    case "bookshelf":
    case "meadow":
      return nomN(2, 60).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–60)" };
    case "crossStitch":
      return nomN(2, 40).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40)" };
    case "constellation":
      return num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need ≥2 numeric columns" };
    case "treeRings":
    case "inkWash":
      return (time.length > 0 || nom.length > 0) && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a time/order column + numeric" };
    // ---- blob kinds ------------------------------------------------------
    case "gooClusters":
    case "soapFoam":
    case "slimeMold":
      return nomN(2, 40).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–40)" };
    case "voronoiTreemap":
    case "cellCulture":
      return nomN(2, 60).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (2–60)" };
    case "inkBlot":
    case "amoeba":
    case "pebbleCairn":
      return nomN(3, 30).length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a category (3–30)" };
    case "densityJelly":
      return num.length >= 2
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need ≥2 numeric columns" };
    case "lavaLamp":
      return (time.length > 0 || nom.length > 0) && num.length >= 1
        ? { ok: true, reason: "" }
        : { ok: false, reason: "Need a time/order column + numeric" };
    default:
      return { ok: false, reason: "Unknown odd chart" };
  }
}

export function getOddRandomEncoding(
  columns: ColumnInfo[],
  kind: OddChartKind,
): { xField: string; yField: string | null; colorField: string | null; sizeField?: string | null } | null {
  const numAll = numColsOf(columns);
  // Ids / codes / ranks are numeric but not measures; use them only when there aren't enough real ones.
  const measures = numAll.filter((c) => isMeasureColumn(c));
  const need =
    kind === "chernoff" || kind === "glyphStar" || kind === "flower" ? 3
    : kind === "pyramid" || kind === "slope" || kind === "voronoi" || kind === "contour" ||
      kind === "connectedScatter" || kind === "isoScatter" || kind === "rangeBar" ||
      kind === "divergingBar" || kind === "combo" || kind === "candlestick" || kind === "densityJelly" ? 2
    : 1;
  const num = measures.length >= need ? measures : numAll;
  const nom = nomColsOf(columns);
  const time = timeColsOf(columns);
  const nomN = (lo: number, hi: number) => nom.filter((c) => c.distinct_count >= lo && c.distinct_count <= hi);

  switch (kind) {
    case "bucketField":
    case "beeswarm": {
      const x = pick(nomN(2, 12));
      const y = pick(num);
      if (!x || !y) return null;
      const color = pick(nom.filter((c) => c.name !== x.name && c.distinct_count <= 10)) ?? null;
      const size = num.length >= 2 && recRandom() > 0.4
        ? pick(num.filter((c) => c.name !== y.name)) ?? null
        : null;
      return { xField: x.name, yField: y.name, colorField: color?.name ?? null, sizeField: size?.name ?? null };
    }
    case "chernoff":
    case "glyphStar":
    case "flower": {
      const x = pick(nomN(2, 16));
      if (!x || num.length < 3) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      return {
        xField: x.name,
        yField: shuffled[0]!.name,
        colorField: shuffled[1]!.name,
        sizeField: shuffled[2]!.name,
      };
    }
    case "waffle":
    case "isotype":
    case "radialBar":
    case "isoBars": {
      const x = pick(nomN(2, 20));
      if (!x) return null;
      const y = num.length > 0 ? pick(num)! : null;
      const color = pick(nom.filter((c) => c.name !== x.name && c.distinct_count <= 8)) ?? null;
      return { xField: x.name, yField: y?.name ?? null, colorField: color?.name ?? null };
    }
    case "pyramid":
    case "slope": {
      const x = pick(nomN(2, 20));
      if (!x || num.length < 2) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      return {
        xField: x.name,
        yField: shuffled[0]!.name,
        colorField: null,
        sizeField: shuffled[1]!.name,
      };
    }
    case "bump":
    case "stream": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      const color = pick(nomN(2, 10).filter((c) => c.name !== x.name)) ?? null;
      return { xField: x.name, yField: y.name, colorField: color?.name ?? null };
    }
    case "horizon":
    case "spiral": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      return { xField: x.name, yField: y.name, colorField: null };
    }
    case "chord":
    case "mosaic": {
      const pool = nom.filter((c) => c.distinct_count >= 2 && c.distinct_count <= 12);
      const a = pick(pool);
      if (!a) return null;
      const b = pick(pool.filter((c) => c.name !== a.name));
      if (!b) return null;
      const y = num.length ? pick(num)! : null;
      return { xField: a.name, yField: y?.name ?? null, colorField: b.name };
    }
    case "voronoi":
    case "contour": {
      if (num.length < 2) return null;
      const a = pick(num)!;
      const b = pick(num.filter((c) => c.name !== a.name))!;
      return { xField: a.name, yField: b.name, colorField: null };
    }
    case "calendar": {
      const x = pick(time);
      if (!x) return null;
      const y = num.length && recRandom() > 0.25 ? pick(num)! : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: null };
    }
    case "rose": {
      const x = pick(nomN(2, 24)) ?? pick(nomN(2, 40));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const color = recRandom() > 0.5 ? pick(nomN(2, 6).filter((c) => c.name !== x.name)) ?? null : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: color?.name ?? null };
    }
    case "ecdf": {
      const x = pick(num);
      if (!x) return null;
      const color = recRandom() > 0.35 ? pick(nomN(2, 6)) ?? null : null;
      return { xField: x.name, yField: null, colorField: color?.name ?? null };
    }
    case "sparkGrid": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      const color = pick(nomN(2, 24).filter((c) => c.name !== x.name)) ?? null;
      return { xField: x.name, yField: y.name, colorField: color?.name ?? null };
    }
    case "density": {
      const x = pick(num);
      if (!x) return null;
      const color = recRandom() > 0.4 ? pick(nomN(2, 5)) ?? null : null;
      return { xField: x.name, yField: null, colorField: color?.name ?? null };
    }
    case "qq": {
      const x = pick(num);
      return x ? { xField: x.name, yField: null, colorField: null } : null;
    }
    case "connectedScatter": {
      if (num.length < 2) return null;
      const a = pick(num)!;
      const b = pick(num.filter((c) => c.name !== a.name))!;
      const order = pick(time) ?? null;
      return { xField: a.name, yField: b.name, colorField: null, sizeField: order?.name ?? null };
    }
    case "stripes": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      return { xField: x.name, yField: y.name, colorField: null };
    }
    case "wordCloud": {
      const x = pick(nom.filter((c) => c.distinct_count >= 5));
      if (!x) return null;
      const y = num.length && recRandom() > 0.5 ? pick(num)! : null;
      const color = recRandom() > 0.45
        ? pick(nom.filter((c) => c.name !== x.name && c.distinct_count >= 2 && c.distinct_count <= 8)) ?? null
        : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: color?.name ?? null };
    }
    case "errorBars": {
      const x = pick(nomN(2, 40));
      const y = pick(num);
      if (!x || !y) return null;
      return { xField: x.name, yField: y.name, colorField: null };
    }
    case "isoScatter": {
      if (num.length < 2) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      const color = pick(nomN(2, 10)) ?? null;
      return {
        xField: shuffled[0]!.name,
        yField: shuffled[1]!.name,
        colorField: color?.name ?? null,
        sizeField: shuffled[2]?.name ?? null,
      };
    }
    case "gantt": {
      const x = pick(nomN(2, 40));
      const y = pick(time.length ? time : num);
      if (!x || !y) return null;
      const sizePool = [...time, ...num].filter((c) => c.name !== y.name);
      const size = sizePool.length ? pick(sizePool) ?? null : null;
      return { xField: x.name, yField: y.name, colorField: null, sizeField: size?.name ?? null };
    }
    case "rangeBar":
    case "bullet":
    case "divergingBar": {
      const x = pick(nomN(2, 40));
      if (!x || num.length < (kind === "bullet" ? 1 : 2)) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      return {
        xField: x.name,
        yField: shuffled[0]!.name,
        colorField: null,
        sizeField: shuffled[1]?.name ?? null,
      };
    }
    case "alluvial": {
      const pool = nom.filter((c) => c.distinct_count >= 2 && c.distinct_count <= 20);
      const a = pick(pool);
      if (!a) return null;
      const b = pick(pool.filter((c) => c.name !== a.name));
      if (!b) return null;
      const y = num.length ? pick(num)! : null;
      return { xField: a.name, yField: y?.name ?? null, colorField: b.name };
    }
    case "dotPlot": {
      const x = pick(nomN(2, 40));
      const y = pick(num);
      if (!x || !y) return null;
      const color = pick(nomN(2, 8).filter((c) => c.name !== x.name)) ?? null;
      return { xField: x.name, yField: y.name, colorField: color?.name ?? null };
    }
    case "combo": {
      const x = pick(time.length ? time : nom);
      if (!x || num.length < 2) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      return {
        xField: x.name,
        yField: shuffled[0]!.name,
        colorField: null,
        sizeField: shuffled[1]!.name,
      };
    }
    case "candlestick": {
      const x = pick(time);
      if (!x || num.length < 2) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      return {
        xField: x.name,
        yField: shuffled[0]!.name,
        colorField: null,
        sizeField: shuffled[1]?.name ?? null,
      };
    }
    case "fan": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      const hi = pick(num.filter((c) => c.name !== y.name)) ?? null;
      return { xField: x.name, yField: y.name, colorField: null, sizeField: hi?.name ?? null };
    }
    case "windRose": {
      const dirCol =
        numAll.find((c) => /dir|bearing|track|heading/i.test(c.name)) ??
        nom.find((c) => /dir|bearing|track|heading/i.test(c.name)) ??
        pick(num);
      if (!dirCol) return null;
      const speed =
        pick(num.filter((c) => c.name !== dirCol.name && /speed|wind|vel|force|mag/i.test(c.name))) ??
        pick(num.filter((c) => c.name !== dirCol.name)) ??
        null;
      return { xField: dirCol.name, yField: speed?.name ?? null, colorField: null };
    }
    case "icicle": {
      const leaf = pick(nom);
      if (!leaf) return null;
      const nest = pick(nom.filter((c) => c.name !== leaf.name && c.distinct_count >= 2 && c.distinct_count <= 20)) ?? null;
      const y = num.length ? pick(num)! : null;
      return { xField: leaf.name, yField: y?.name ?? null, colorField: nest?.name ?? null };
    }
    // ---- art kinds -------------------------------------------------------
    case "bakedPie":
    case "solarSystem": {
      const x = pick(nomN(2, 12)) ?? pick(nomN(2, 40));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: null };
    }
    case "stainedGlass": {
      const x = pick(nomN(2, 30)) ?? pick(nomN(2, 60));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: null };
    }
    case "skyline":
    case "bookshelf": {
      const x = pick(nomN(2, 30)) ?? pick(nomN(2, 60));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const second = y && recRandom() > 0.5 ? pick(num.filter((c) => c.name !== y.name)) ?? null : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: null, sizeField: second?.name ?? null };
    }
    case "meadow": {
      const x = pick(nomN(2, 30)) ?? pick(nomN(2, 60));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const color = recRandom() > 0.5 ? pick(nomN(2, 8).filter((c) => c.name !== x.name)) ?? null : null;
      const size = y && recRandom() > 0.5 ? pick(num.filter((c) => c.name !== y.name)) ?? null : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: color?.name ?? null, sizeField: size?.name ?? null };
    }
    case "crossStitch": {
      const x = pick(nomN(2, 24)) ?? pick(nomN(2, 40));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const row = recRandom() > 0.35 ? pick(nomN(2, 16).filter((c) => c.name !== x.name)) ?? null : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: row?.name ?? null };
    }
    case "constellation": {
      if (num.length < 2) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      const group = pick(nomN(2, 10)) ?? null;
      return {
        xField: shuffled[0]!.name,
        yField: shuffled[1]!.name,
        colorField: group?.name ?? null,
        sizeField: shuffled[2]?.name ?? null,
      };
    }
    case "treeRings": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      return { xField: x.name, yField: y.name, colorField: null };
    }
    case "inkWash": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      const series = recRandom() > 0.5 ? pick(nomN(2, 4).filter((c) => c.name !== x.name)) ?? null : null;
      return { xField: x.name, yField: y.name, colorField: series?.name ?? null };
    }
    // ---- blob kinds ------------------------------------------------------
    case "gooClusters":
    case "voronoiTreemap":
    case "cellCulture": {
      const x = pick(nomN(3, 30)) ?? pick(nomN(2, 40));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const group = recRandom() > 0.35 ? pick(nomN(2, 8).filter((c) => c.name !== x.name)) ?? null : null;
      const size = kind === "cellCulture" && y && recRandom() > 0.5 ? pick(num.filter((c) => c.name !== y.name)) ?? null : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: group?.name ?? null, sizeField: size?.name ?? null };
    }
    case "inkBlot":
    case "pebbleCairn":
    case "soapFoam": {
      const x = pick(nomN(3, 16)) ?? pick(nomN(2, 30));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: null };
    }
    case "amoeba": {
      const x = pick(nomN(3, 16)) ?? pick(nomN(3, 30));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const series = recRandom() > 0.5 ? pick(nomN(2, 4).filter((c) => c.name !== x.name)) ?? null : null;
      return { xField: x.name, yField: y?.name ?? null, colorField: series?.name ?? null };
    }
    case "slimeMold": {
      const x = pick(nomN(3, 20)) ?? pick(nomN(2, 40));
      if (!x) return null;
      const y = num.length ? pick(num)! : null;
      const other = pick(nomN(2, 20).filter((c) => c.name !== x.name)) ?? null;
      return { xField: x.name, yField: y?.name ?? null, colorField: other?.name ?? null };
    }
    case "densityJelly": {
      if (num.length < 2) return null;
      const shuffled = [...num].sort(() => recRandom() - 0.5);
      const group = recRandom() > 0.5 ? pick(nomN(2, 4)) ?? null : null;
      return { xField: shuffled[0]!.name, yField: shuffled[1]!.name, colorField: group?.name ?? null };
    }
    case "lavaLamp": {
      const x = pick(time.length ? time : nom);
      const y = pick(num);
      if (!x || !y) return null;
      const series = recRandom() > 0.6 ? pick(nomN(2, 4).filter((c) => c.name !== x.name)) ?? null : null;
      return { xField: x.name, yField: y.name, colorField: series?.name ?? null };
    }
    default:
      return null;
  }
}

export function buildOddChartRec(
  kind: OddChartKind,
  columns: ColumnInfo[],
  xField: string,
  yField: string | null,
  colorField: string | null,
  tableName: string,
  extra?: {
    sizeField?: string | null;
    yAggregate?: YAggregateOption | null;
  },
): ChartRecommendation | null {
  const support = oddChartDataSupport(columns, kind);
  if (!support.ok) return null;
  const num = numColsOf(columns);
  const nom = nomColsOf(columns);
  const sizeField = extra?.sizeField ?? null;
  const yAggregate = extra?.yAggregate ?? null;
  const colors = VIZ_CATEGORICAL;
  const id = `odd-${kind}-${xField}-${yField ?? "n"}-${colorField ?? "n"}-${sizeField ?? "n"}`;

  const titles: Record<OddChartKind, { title: string; subtitle: string }> = {
    bucketField: {
      title: yField ? `${yField} scattered in ${xField} fields` : `Dots in ${xField} fields`,
      subtitle: "one patch per category, one dot per row",
    },
    beeswarm: {
      title: yField ? `${yField} beeswarm by ${xField}` : `Beeswarm by ${xField}`,
      subtitle: "every row is a dot, so you see the whole spread",
    },
    chernoff: {
      title: `Chernoff faces by ${xField}`,
      subtitle: "one face per group — its features follow the numbers",
    },
    glyphStar: {
      title: `Star glyphs by ${xField}`,
      subtitle: "one star per group — longer points mean higher values",
    },
    waffle: {
      title: yField ? `${yField} waffle by ${xField}` : `Waffle of ${xField}`,
      subtitle: "100 squares, one per percent",
    },
    isotype: {
      title: yField ? `${yField} units by ${xField}` : `Unit chart of ${xField}`,
      subtitle: "count the icons — each is a share of the total",
    },
    pyramid: {
      title: sizeField ? `${yField} ↔ ${sizeField} by ${xField}` : `Pyramid by ${xField}`,
      subtitle: "two sides, back to back",
    },
    slope: {
      title: sizeField ? `${yField} → ${sizeField}` : `Slope by ${xField}`,
      subtitle: "steeper lines changed more",
    },
    bump: {
      title: yField ? `Rank bumps of ${yField}` : `Bump chart`,
      subtitle: "who climbs and who slips in the ranking",
    },
    stream: {
      title: yField ? `Stream of ${yField}` : `Streamgraph`,
      subtitle: "how the mix swells and thins over time",
    },
    horizon: {
      title: yField ? `Horizon of ${yField}` : `Horizon chart`,
      subtitle: "darker bands mean higher values",
    },
    spiral: {
      title: yField ? `Spiral of ${yField}` : `Time spiral`,
      subtitle: "time spirals outward, so cycles line up",
    },
    radialBar: {
      title: yField ? `${yField} on a wheel` : `Radial bars of ${xField}`,
      subtitle: "bars on a wheel — longer reaches further out",
    },
    chord: {
      title: colorField ? `${xField} ↔ ${colorField}` : `Chord of ${xField}`,
      subtitle: "thicker ribbons link what goes together most",
    },
    voronoi: {
      title: yField ? `${xField} × ${yField} territories` : `Voronoi`,
      subtitle: "each point owns the area closest to it",
    },
    isoBars: {
      title: yField ? `Isometric ${yField} by ${xField}` : `Isometric bars`,
      subtitle: "taller blocks mean more",
    },
    isoScatter: {
      title: yField ? `Isometric ${xField} · ${yField}` : `Isometric scatter`,
      subtitle: "a third measure adds depth",
    },
    flower: {
      title: `Flower garden by ${xField}`,
      subtitle: "one flower per group — bigger petals mean higher values",
    },
    mosaic: {
      title: colorField ? `${xField} × ${colorField} mosaic` : `Mosaic of ${xField}`,
      subtitle: "wider and taller blocks hold a bigger share",
    },
    contour: {
      title: yField ? `Density of ${xField} × ${yField}` : `Contour`,
      subtitle: "peaks show where points cluster",
    },
    calendar: {
      title: yField ? `${yField} by day` : `Activity by day`,
      subtitle: "a year of days — weekdays down, weeks across",
    },
    rose: {
      title: yField ? `${yField} rose by ${xField}` : `Rose of ${xField}`,
      subtitle: "bigger wedges mean more",
    },
    ecdf: {
      title: colorField ? `How ${xField} accumulates by ${colorField}` : `How ${xField} accumulates`,
      subtitle: "how quickly values add up from low to high",
    },
    sparkGrid: {
      title: colorField ? `${yField} over ${xField} for each ${colorField}` : `${yField} over ${xField}`,
      subtitle: "one small line per group — compare the shapes",
    },
    density: {
      title: colorField ? `Distribution of ${xField} by ${colorField}` : `Distribution of ${xField}`,
      subtitle: "peaks show the most common values",
    },
    qq: {
      title: `Is ${xField} normally distributed?`,
      subtitle: "Q–Q plot — points on the line mean a bell curve",
    },
    connectedScatter: {
      title: yField ? `${xField} and ${yField} over ${sizeField ?? "time"}` : `Connected scatter`,
      subtitle: "a path through two measures — where it went, step by step",
    },
    stripes: {
      title: yField ? `${yField} stripes over ${xField}` : `Stripes`,
      subtitle: "one band per period — warm above average, cool below",
    },
    wordCloud: {
      title: yField ? `${xField} sized by ${yField}` : `Most common ${xField}`,
      subtitle: "bigger words appear more",
    },
    errorBars: {
      title: yField ? `Average ${yField} by ${xField}` : `Averages by ${xField}`,
      subtitle: "averages with their margin of error — overlapping bars may not differ",
    },
    gantt: {
      title: yField ? `${xField} timeline · ${yField}` : `Gantt of ${xField}`,
      subtitle: "bars span start to end for each row",
    },
    rangeBar: {
      title: sizeField && yField ? `${yField}–${sizeField} by ${xField}` : `Ranges by ${xField}`,
      subtitle: "each bar shows a low–high interval",
    },
    bullet: {
      title: yField ? `${yField} vs target by ${xField}` : `Bullets by ${xField}`,
      subtitle: "value bars with a target mark",
    },
    alluvial: {
      title: colorField ? `${xField} → ${colorField}` : `Alluvial of ${xField}`,
      subtitle: "flows between two category stages",
    },
    dotPlot: {
      title: yField ? `${yField} by ${xField}` : `Dot plot of ${xField}`,
      subtitle: "one ranked row of dots per category",
    },
    combo: {
      title: sizeField && yField ? `${yField} bars + ${sizeField} line` : `Combo by ${xField}`,
      subtitle: "bars for one measure, a line for another",
    },
    divergingBar: {
      title: sizeField && yField ? `${yField} ↔ ${sizeField} by ${xField}` : `Diverging bars by ${xField}`,
      subtitle: "two measures grow left and right from center",
    },
    candlestick: {
      title: yField ? `${yField} candles over ${xField}` : `Candlesticks`,
      subtitle: "open–close bodies with high–low whiskers",
    },
    fan: {
      title: yField ? `Fan of ${yField} over ${xField}` : `Fan chart`,
      subtitle: "a central line with a translucent uncertainty band",
    },
    windRose: {
      title: yField ? `${yField} by direction` : `Wind rose of ${xField}`,
      subtitle: "polar bins of direction — longer petals mean more",
    },
    icicle: {
      title: colorField ? `${colorField} → ${xField} icicle` : `Icicle of ${xField}`,
      subtitle: "nested rectangles — parent above, leaves below",
    },
    meadow: {
      title: yField ? `A meadow of ${xField}` : `Meadow of ${xField}`,
      subtitle: yField ? `taller stems mean more ${yField}` : "taller stems mean more rows",
    },
    bakedPie: {
      title: yField ? `${yField} pie by ${xField}` : `Pie of ${xField}`,
      subtitle: "fresh from the oven — bigger slices hold a bigger share",
    },
    stainedGlass: {
      title: yField ? `${yField} in stained glass` : `Stained glass of ${xField}`,
      subtitle: "each pane's area is its share of the whole",
    },
    constellation: {
      title: yField ? `${xField} × ${yField} constellations` : `Constellations`,
      subtitle: colorField ? `stars of the same ${colorField} join into a constellation` : "brighter stars carry bigger values",
    },
    treeRings: {
      title: yField ? `${yField} growth rings` : `Tree rings of ${xField}`,
      subtitle: "one ring per period — wider rings were bigger years",
    },
    crossStitch: {
      title: colorField ? `${xField} × ${colorField} sampler` : `${xField} cross-stitch`,
      subtitle: "darker thread means a higher value",
    },
    inkWash: {
      title: yField ? `${yField} in ink over ${xField}` : `Ink wash of ${xField}`,
      subtitle: "a brush line with its wash beneath",
    },
    skyline: {
      title: yField ? `${yField} skyline by ${xField}` : `Skyline of ${xField}`,
      subtitle: "taller towers mean more",
    },
    solarSystem: {
      title: yField ? `${yField} solar system` : `Solar system of ${xField}`,
      subtitle: "bigger planets hold more — closest orbits rank highest",
    },
    bookshelf: {
      title: yField ? `${yField} bookshelf by ${xField}` : `Bookshelf of ${xField}`,
      subtitle: "taller spines mean more",
    },
    gooClusters: {
      title: yField ? `${yField} goo by ${xField}` : `Goo clusters of ${xField}`,
      subtitle: colorField ? `blobs of the same ${colorField} melt together — bigger blobs hold more` : "bigger blobs hold more",
    },
    voronoiTreemap: {
      title: yField ? `${yField} as living cells` : `Voronoi treemap of ${xField}`,
      subtitle: colorField ? `grouped by ${colorField} — each cell's area is its share` : "each cell's area is its share of the whole",
    },
    cellCulture: {
      title: yField ? `${yField} in a petri dish` : `Petri dish of ${xField}`,
      subtitle: colorField ? `colonies of ${colorField} — bigger cells hold more` : "bigger cells hold more",
    },
    inkBlot: {
      title: yField ? `What do you see in ${yField}?` : `Ink blot of ${xField}`,
      subtitle: "each lobe's area is its share — mirrored like a Rorschach card",
    },
    slimeMold: {
      title: colorField ? `${xField} ↔ ${colorField} slime network` : `Slime mold of ${xField}`,
      subtitle: "thicker veins carry more — bigger nodes gather more",
    },
    densityJelly: {
      title: yField ? `${xField} × ${yField} density jelly` : `Density jelly`,
      subtitle: "stacked layers hold the densest 25%, 50% and 75% of points",
    },
    soapFoam: {
      title: yField ? `${yField} soap foam by ${xField}` : `Soap foam of ${xField}`,
      subtitle: "bigger bubbles hold more",
    },
    amoeba: {
      title: yField ? `${yField} amoeba by ${xField}` : `Amoeba of ${xField}`,
      subtitle: colorField ? `one amoeba per ${colorField} — longer pseudopods mean more` : "longer pseudopods mean more",
    },
    pebbleCairn: {
      title: yField ? `${yField} pebble cairn` : `Pebble cairn of ${xField}`,
      subtitle: "bigger stones hold more — the heaviest sits at the bottom",
    },
    lavaLamp: {
      title: yField ? `${yField} lava lamp over ${xField}` : `Lava lamp of ${xField}`,
      subtitle: "wax rises through time — bigger blobs were bigger periods",
    },
  };

  const meta = titles[kind];
  if (!meta) return null;

  // Light validation of required slots
  if ((kind === "pyramid" || kind === "slope" || kind === "rangeBar" || kind === "divergingBar") && (!yField || !sizeField)) {
    const alt = num.find((c) => c.name !== yField)?.name;
    if (!yField || !alt) return null;
  }
  if (kind === "bullet" && !yField) {
    if (!num[0]) return null;
  }
  if ((kind === "chord" || kind === "mosaic" || kind === "alluvial") && (!colorField || !nom.some((c) => c.name === colorField))) {
    return null;
  }
  if ((kind === "voronoi" || kind === "isoScatter" || kind === "contour" || kind === "sparkGrid" || kind === "connectedScatter" || kind === "stripes" || kind === "errorBars" || kind === "gantt" || kind === "candlestick" || kind === "fan" || kind === "combo" || kind === "constellation" || kind === "treeRings" || kind === "inkWash" || kind === "densityJelly" || kind === "lavaLamp") && !yField) return null;

  // Gantt size is an end timestamp — never invent a measure (longitude etc.) as a span.
  const sizeKinds = new Set<OddChartKind>(["pyramid", "slope", "rangeBar", "bullet", "divergingBar", "combo", "candlestick", "fan"]);
  const enc: Record<string, unknown> = {
    x: { field: xField, type: "nominal" },
  };
  if (yField) enc.y = { field: yField, type: kind === "gantt" ? "temporal" : "quantitative" };
  if (colorField) enc.color = { field: colorField, type: "nominal", scale: { range: colors } };
  if (sizeField) enc.size = { field: sizeField, type: kind === "gantt" ? "temporal" : "quantitative" };

  void tableName;
  void yAggregate;

  // Explicit null means "cleared" — only auto-fill when the slot was omitted.
  const autoSize =
    sizeField !== undefined && sizeField !== null
      ? sizeField
      : sizeField === null
        ? null
        : sizeKinds.has(kind)
          ? // Compare like with like: a time-ish number (year) makes a meaningless second side
            (num.find((c) => c.name !== yField && !/^(year|yr|month|day|week|hour)$/i.test(c.name)) ??
              num.find((c) => c.name !== yField))?.name ?? null
          : undefined;

  // Keep in sync with chartDefinitions catalog `svg.vegaMark` for each kind.
  const markByKind: Partial<Record<OddChartKind, string>> = {
    rangeBar: "rule",
    alluvial: "rect",
    icicle: "rect",
  };
  return {
    id,
    kind: kind as ChartKind,
    title: meta.title,
    subtitle: meta.subtitle,
    score: 62,
    spec: {
      $schema: "https://vega.github.io/schema/vega-lite/v5.json",
      mark: { type: markByKind[kind] ?? "circle", opacity: 0.75 },
      encoding: enc,
      width: "container",
      height: "container",
    },
    xField,
    yField: yField ?? (kind === "pyramid" || kind === "slope" || kind === "bullet" ? num[0]?.name ?? null : null),
    colorField,
    sizeField: autoSize,
    yAggregate: ["waffle", "isotype", "radialBar", "isoBars", "chord", "mosaic", "pyramid", "calendar", "rose", "wordCloud", "alluvial", "bullet", "icicle", "divergingBar", "windRose",
      "meadow", "bakedPie", "stainedGlass", "crossStitch", "skyline", "solarSystem", "bookshelf",
      "gooClusters", "voronoiTreemap", "cellCulture", "inkBlot", "slimeMold", "soapFoam", "amoeba", "pebbleCairn"].includes(kind)
      ? (!yField ? "count" : (yAggregate ?? "sum"))
      : kind === "sparkGrid" || kind === "stripes" || kind === "treeRings" || kind === "inkWash" || kind === "lavaLamp"
        ? (yAggregate ?? "mean")
        : undefined,
  };
}

export function oddRecommendationReason(kind: OddChartKind): string {
  const map: Record<OddChartKind, string> = {
    bucketField: "Split the canvas into category regions; scatter dots inside with size & color",
    beeswarm: "One dot per row along a value axis — no overlap stacking",
    chernoff: "Cartoon faces whose features encode several numerics at once",
    glyphStar: "Star polygons — each axis is a different numeric feature",
    waffle: "Part-to-whole as a tidy 10×10 grid of cells",
    isotype: "Unit marks — count the icons, feel the magnitude",
    pyramid: "Two opposing bars — same or separate scales for A-vs-B mirrors",
    slope: "Two measures as a diagonal — rise or fall at a glance",
    bump: "Ranking over time — who climbs, who slips",
    stream: "Stacked organic ribbons over an ordered axis",
    horizon: "Band-folded time series — dense without tall axes",
    spiral: "Time curls outward so cycles sit next to cycles",
    radialBar: "Bars on a circle — polar drama for categories",
    chord: "Arcs of relationship between two category sets",
    voronoi: "Tessellate the plane so every point owns a cell",
    isoBars: "Isometric 3D-looking bars on a diamond floor",
    isoScatter: "Pseudo-3D scatter with depth from a third measure",
    flower: "A garden of multivariate blooms — one flower per group",
    mosaic: "Rectangle areas show joint category shares",
    contour: "Smooth density hills where observations cluster",
    calendar: "Every day as a cell — weekly rhythms and busy stretches pop",
    rose: "Polar wedges whose area tracks value — stack a second category inside",
    ecdf: "Cumulative distribution — compare medians and tails across groups without binning",
    sparkGrid: "One tiny trend per group — compare shapes, not just totals",
    density: "A smooth curve of the distribution — no bin-size guessing, compare groups by overlap",
    qq: "Check normality: sample quantiles vs a bell curve; bends reveal skew and heavy tails",
    connectedScatter: "Two measures traced through time — loops, reversals and drift jump out",
    stripes: "Ed Hawkins-style stripes — a long series as one band of warm and cool",
    wordCloud: "Category labels sized by count or value — compare two groups or lay out one cloud per group",
    errorBars: "Group means with 95% intervals over the raw dots — honest comparisons",
    gantt: "Intervals on a timeline — each category owns a lane from start to end",
    rangeBar: "Low–high segments per category — see spread without a full box plot",
    bullet: "Performance vs a target — thin bar to value, tick at the goal",
    alluvial: "Flows between two category stages — thicker bands carry more weight",
    dotPlot: "Ranked categories with dots at their values — clean comparisons",
    combo: "Bars for one measure and a line for another on a shared ordered axis",
    divergingBar: "Two measures grow left and right from a shared spine",
    candlestick: "Open–close bodies with whiskers — OHLC at a glance",
    fan: "Central forecast line with a translucent high–low band",
    windRose: "Polar bins of direction — petal length tracks frequency or speed",
    icicle: "Rectangular hierarchy — nest above, leaves below, sized by value",
    meadow: "A field of flowers — stem height tracks value, blooms size and color by extra fields",
    bakedPie: "A pie chart that looks baked — each slice its own filling, sized by share",
    stainedGlass: "Categories as stained-glass panes — pane area tracks value",
    constellation: "Points as stars on a night sky — groups join into constellations",
    treeRings: "A series as growth rings — wide rings were big periods",
    crossStitch: "A heatmap embroidered on cloth — one stitch per cell, darker means more",
    inkWash: "A sumi-e brush line with an ink wash beneath — trend as painting",
    skyline: "Bars as a city skyline at dusk — taller towers mean more",
    solarSystem: "Categories as planets — size tracks value, orbit order tracks rank",
    bookshelf: "Bars as books on a shelf — taller spines mean more",
    gooClusters: "Gooey metaballs — blob area tracks value, groups melt together",
    voronoiTreemap: "A treemap of organic cells — each cell's area is its share",
    cellCulture: "Cells in a petri dish — cell area tracks value, colonies cluster by group",
    inkBlot: "A mirrored Rorschach blot — each lobe's area is its share",
    slimeMold: "A slime-mold network — veins thicken where two categories co-occur",
    densityJelly: "2-D density as stacked jelly layers — where the points crowd",
    soapFoam: "Soap bubbles packed into foam — bubble area tracks value",
    amoeba: "A radar chart grown into an amoeba — pseudopods reach toward big values",
    pebbleCairn: "River pebbles stacked into a cairn — stone area tracks value",
    lavaLamp: "A time series as rising lava-lamp wax — blob area tracks each period",
  };
  return map[kind] ?? "An unconventional view that fits your columns";
}
