// =================================================================
// Chart links — `#chart=` shareable setup (pure, no React)
// =================================================================
// Mirrors Dive's `#dive=` links for every chart: the dataset path, the
// chart kind + encodings, title/subtitle, headline override, visual
// overrides, bar stacking and stage framing ride in the URL hash as
// base64url JSON. No row data — the recipient reopens the dataset
// (stream / demo / catalog CSV) and the chart is rebuilt from columns.
// =================================================================

import { b64urlDecode, b64urlEncode } from "./dive";
import { isValidChartTimeRange, type ChartTimeRange } from "./chartTime";
import {
  CHART_KIND_OPTIONS,
  Y_AGGREGATE_OPTIONS,
  createChartRec,
  type ChartKind,
  type ChartRecommendation,
  type ChartSortOrder,
  type YAggregateOption,
} from "./recommendations";
import { resolveChartCompareMode, type ChartCompareMode } from "./recs/types";
import { CHART_ASPECTS, type ChartAspectId, type ChartDeviceId } from "./chartViewport";
import type { AppSettings, ChartViewItem, ChartVisualOverrides, ColumnInfo, FileEntry } from "./store";
import { sanitizeChartVisualOverrides } from "./chartVisualSanitize";
import { packChannelInvert, unpackChannelInvert } from "./channelInvert";
import { parseChartEmojiMap, type ChartEmojiMap } from "./chartEmoji";
import { clampGroupInto } from "./channelGroups";
import { analysisScope, type TimeSeriesAnalysis } from "./timeSeriesAnalysis";
import { chartAnalysisScope, type ChartAnomalyConfig, type ChartAnomalyMethod } from "./chartAnalysis";

export const CHART_LINK_VERSION = 1;

export type ChartLinkAnnotation = {
  id: string;
  text: string;
  x: number;
  y: number;
  width?: number;
  fontSize?: number;
  arrowTo?: { x: number; y: number };
  tone?: "neutral" | "accent" | "warn";
};

type BarStackMode = "grouped" | "stacked" | "percent";
type Primitive = string | number | boolean;

/** Chart kind + encodings, enough to rebuild the recommendation from columns. */
export interface ChartLinkChart {
  kind: ChartKind;
  xField: string;
  yField?: string;
  colorField?: string;
  sizeField?: string;
  zField?: string;
  timeField?: string;
  trailId?: string;
  rowField?: string;
  glowField?: string;
  outlineField?: string;
  opacityField?: string;
  shapeField?: string;
  emojiField?: string;
  emojiMap?: ChartEmojiMap;
  yAggregate?: YAggregateOption;
  topN?: number;
  /** Chunk color / shape into this many groups. */
  groupInto?: number;
  y2Field?: string;
  comparePrevious?: boolean;
  compareMode?: ChartCompareMode;
  rollingWindow?: 7 | 30;
  yScale?: "linear" | "log" | "symlog";
  seriesNormalize?: "index100" | "zscore";
  normalizeBaseKey?: string;
  corrMethod?: "pearson" | "spearman";
  residualOverlay?: boolean;
  anomalyHighlight?: boolean;
  bumpMode?: "rank" | "delta";
  wordCloudMode?: "cloud" | "compare" | "grid";
  pyramidScaleMode?: "auto" | "shared" | "independent";
  deltaDisplay?: "diff" | "pct";
  timeWindowField?: string;
  timeWindow?: ChartTimeRange;
  tooltipFields?: string[];
  tooltipKeyField?: string;
  /** Measure grows up / down / left / right (omit = auto). */
  layoutDirection?: "up" | "down" | "right" | "left";
  /** Category sort order for categorical charts (omit = auto). */
  sortOrder?: ChartSortOrder;
  /** Packed invert flags (`s` size, `c` color, `o` opacity, `g` glow, `l` outline, `z` depth). */
  channelInvert?: string;
  /** The recommendation's own title / subtitle (story recs carry hand-written ones). */
  title?: string;
  subtitle?: string;
}

export interface ChartLink {
  /**
   * Dataset path: `stream://…`, `mock://…`, `web://…`, `metric://…` (discover
   * cross-feed snapshot), or `file:<name>` for a local file (only the file name
   * is shared, never the sender's folder).
   */
  src: string;
  /** Remote CSV URL for catalog datasets (`web://…`) so another device can refetch it. */
  url?: string;
  chart: ChartLinkChart;
  /** Headline edited in Chart view / Share sheet. */
  titleOverride?: string;
  /** `chartVisualOverrides` — primitive values only. */
  visual?: Record<string, Primitive>;
  barStackMode?: BarStackMode;
  connectScatterTrail?: boolean;
  showMarginals?: boolean;
  chartAspect?: ChartAspectId;
  chartDevice?: ChartDeviceId;
  /** Pinned mark readouts (markFocus.ts): identity + readout snapshot. */
  pins?: ChartLinkPin[];
  /** Legend/series isolate (Pass III). */
  focusedSeries?: string | null;
  /** User reference lines: axis + value (+ optional value2 for shaded range band) + optional label. */
  refLines?: { axis: "x" | "y"; value: number; value2?: number; label?: string }[];
  /** Canvas note positions (normalized 0–1). */
  annotations?: ChartLinkAnnotation[];
  /** Line/chart analysis overlay config + optional timeline events. */
  analysis?: Pick<TimeSeriesAnalysis, "forecast" | "anomaly" | "events"> & {
    chartAnomaly?: ChartAnomalyConfig;
  };
  /**
   * When the sender captured the view (epoch seconds, key `t`). Set on shared
   * links for live sources so the recipient knows their redraw uses newer data.
   * Optional and ignored by older builds — links without it decode unchanged.
   */
  capturedAt?: number;
}

export interface ChartLinkPin {
  /** MarkRef fields: column → value. */
  f: [string, string][];
  /** Readout columns / values as pinned. */
  c: string[];
  r: (string | number | boolean | null)[];
}

const MAX_LINK_PINS = 5;

// ---------------------------------------------------------------------------
// Build from app state
// ---------------------------------------------------------------------------

export interface ChartLinkState {
  selectedFile: Pick<FileEntry, "path" | "name" | "sourceUrl"> | null;
  activeChart: ChartRecommendation | null;
  chartTitleOverrides?: Record<string, string>;
  chartVisualOverrides?: ChartVisualOverrides;
  barStackMode?: BarStackMode;
  connectScatterTrail?: boolean;
  showMarginals?: boolean;
  appSettings?: Pick<AppSettings, "chartAspect" | "chartDevice">;
  pinnedTooltips?: { chartId: string; ref: { fields: [string, string][] }; columns: string[]; row: (string | number | boolean | null)[] }[];
  focusedSeries?: string | null;
  customRefLines?: Record<string, { id: string; axis: "x" | "y"; value: number; value2?: number; label: string }[]>;
  chartAnnotations?: Record<string, ChartLinkAnnotation[]>;
  smartResults?: { analysis?: TimeSeriesAnalysis | null; chartAnomaly?: ChartAnomalyConfig | null } | null;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

/** Dataset path as shared: local files keep only their name. */
export function chartLinkSrc(file: Pick<FileEntry, "path" | "name">): string {
  const p = file.path;
  if (/^(stream|mock|web|metric):\/\//.test(p)) return p;
  return `file:${file.name || p.split(/[\\/]/).pop() || p}`;
}

/** Can a recipient on another device reopen this dataset without the sender's files? */
export function isPortableChartLink(link: Pick<ChartLink, "src" | "url">): boolean {
  return (
    link.src.startsWith("stream://") ||
    link.src.startsWith("mock://") ||
    link.src.startsWith("metric://") ||
    (link.src.startsWith("web://") && !!link.url)
  );
}

/** Live / polled sources redraw from whatever the feed says now, not the sender's rows. */
export function isLiveChartLink(link: Pick<ChartLink, "src">): boolean {
  return link.src.startsWith("stream://");
}

/** Earliest / latest plausible capture times (2020 … 2100), epoch seconds. */
const MIN_CAPTURE_T = 1_577_836_800;
const MAX_CAPTURE_T = 4_102_444_800;

/** Parse a `t` value: whole epoch seconds in a sane range, else undefined. */
export function parseChartLinkCaptureTime(v: unknown): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const t = Math.floor(v);
  return t >= MIN_CAPTURE_T && t <= MAX_CAPTURE_T ? t : undefined;
}

/**
 * Stamp a link that is about to be shared. Only live sources get `t` —
 * a static file or snapshot looks the same whenever it is opened.
 */
export function stampChartLinkCapture(link: ChartLink, now: Date = new Date()): ChartLink {
  if (!isLiveChartLink(link)) return link;
  const t = parseChartLinkCaptureTime(now.getTime() / 1000);
  return t ? { ...link, capturedAt: t } : link;
}

/**
 * Recipient banner for a live link that carries `t`: their redraw is today's
 * feed, not the sender's picture. Null when the link isn't live or unstamped.
 */
export function chartLinkCaptureNote(
  link: Pick<ChartLink, "src" | "capturedAt">,
  now: Date = new Date(),
  locale?: string,
): string | null {
  if (!isLiveChartLink(link) || !link.capturedAt) return null;
  const when = new Date(link.capturedAt * 1000);
  const sameYear = when.getFullYear() === now.getFullYear();
  const date = when.toLocaleString(locale, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
  return `Live data — the sender’s view was from ${date}. You’re seeing the feed as it is now.`;
}

/** Does the open file satisfy this link's dataset? */
export function chartLinkMatchesFile(link: Pick<ChartLink, "src">, file: Pick<FileEntry, "path" | "name"> | null): boolean {
  if (!file) return false;
  if (link.src === file.path) return true;
  if (link.src.startsWith("metric://") && file.path.startsWith("metric://")) {
    return link.src === file.path;
  }
  return link.src.startsWith("file:") && link.src.slice(5) === file.name;
}

/** Short label for the dataset a link needs ("USGS Quakes" style labels live in the UI). */
export function chartLinkDatasetLabel(link: Pick<ChartLink, "src">): string {
  return link.src.replace(/^(stream|mock|web|metric):\/\//, "").replace(/^file:/, "");
}

function cleanVisual(v: ChartVisualOverrides | undefined): Record<string, Primitive> | undefined {
  const sanitized = sanitizeChartVisualOverrides(v);
  if (!sanitized) return undefined;
  const out: Record<string, Primitive> = {};
  for (const [k, val] of Object.entries(sanitized)) {
    if (typeof val === "string" || typeof val === "boolean" || (typeof val === "number" && Number.isFinite(val))) {
      out[k] = val;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

const LINK_OPTION_FIELDS = [
  "topN",
  "groupInto",
  "comparePrevious",
  "compareMode",
  "rollingWindow",
  "yScale",
  "seriesNormalize",
  "normalizeBaseKey",
  "corrMethod",
  "residualOverlay",
  "anomalyHighlight",
  "bumpMode",
  "wordCloudMode",
  "pyramidScaleMode",
  "deltaDisplay",
  "sortOrder",
] as const;
type LinkOptionField = (typeof LINK_OPTION_FIELDS)[number];

/** Scalar chart options a link carries; defaults collapse to undefined so links stay short. */
function linkChartOptions(
  rec: Pick<ChartRecommendation, LinkOptionField> | Pick<ChartLinkChart, LinkOptionField>,
): Pick<ChartLinkChart, LinkOptionField> {
  const compareMode = resolveChartCompareMode(rec);
  return {
    topN:
      typeof rec.topN === "number" && Number.isFinite(rec.topN)
        ? Math.max(3, Math.min(50, Math.round(rec.topN)))
        : undefined,
    groupInto: clampGroupInto(rec.groupInto) ?? undefined,
    comparePrevious: compareMode !== "off" || undefined,
    compareMode: compareMode !== "off" ? compareMode : undefined,
    rollingWindow: rec.rollingWindow === 7 || rec.rollingWindow === 30 ? rec.rollingWindow : undefined,
    yScale: rec.yScale && rec.yScale !== "linear" ? rec.yScale : undefined,
    seriesNormalize: rec.seriesNormalize === "index100" || rec.seriesNormalize === "zscore" ? rec.seriesNormalize : undefined,
    normalizeBaseKey: str(rec.normalizeBaseKey)?.slice(0, 120),
    corrMethod: rec.corrMethod === "spearman" ? "spearman" : undefined,
    residualOverlay: rec.residualOverlay || undefined,
    anomalyHighlight: rec.anomalyHighlight || undefined,
    bumpMode: rec.bumpMode === "delta" || rec.bumpMode === "rank" ? rec.bumpMode : undefined,
    wordCloudMode: rec.wordCloudMode === "compare" || rec.wordCloudMode === "grid" ? rec.wordCloudMode : undefined,
    pyramidScaleMode:
      rec.pyramidScaleMode === "shared" ||
      rec.pyramidScaleMode === "independent" ||
      rec.pyramidScaleMode === "auto"
        ? rec.pyramidScaleMode
        : undefined,
    deltaDisplay: rec.deltaDisplay === "diff" || rec.deltaDisplay === "pct" ? rec.deltaDisplay : undefined,
    sortOrder:
      rec.sortOrder === "value-desc" ||
      rec.sortOrder === "value-asc" ||
      rec.sortOrder === "label-asc" ||
      rec.sortOrder === "label-desc" ||
      rec.sortOrder === "source"
        ? rec.sortOrder
        : undefined,
  };
}

/** Snapshot the current chart setup as a link (null when there is no chart or dataset). */
export function chartLinkFromState(s: ChartLinkState): ChartLink | null {
  const rec = s.activeChart;
  const file = s.selectedFile;
  if (!rec || !file || !rec.xField) return null;
  const src = chartLinkSrc(file);
  const chart: ChartLinkChart = {
    kind: rec.kind,
    xField: rec.xField,
    yField: str(rec.yField),
    colorField: str(rec.colorField),
    sizeField: str(rec.sizeField),
    zField: str(rec.zField),
    timeField: str(rec.timeField),
    trailId: str(rec.trailId),
    rowField: str(rec.rowField),
    glowField: str(rec.glowField),
    outlineField: str(rec.outlineField),
    opacityField: str(rec.opacityField),
    shapeField: str(rec.shapeField),
    emojiField: str(rec.emojiField),
    emojiMap: parseChartEmojiMap(rec.emojiMap),
    yAggregate: rec.yAggregate ?? undefined,
    y2Field: str(rec.y2Field),
    ...linkChartOptions(rec),
    timeWindowField: str(rec.timeWindowField),
    timeWindow: rec.timeWindow && rec.timeWindow !== "all" && isValidChartTimeRange(rec.timeWindow) ? rec.timeWindow : undefined,
    tooltipFields: rec.tooltipFields?.length ? [...rec.tooltipFields] : undefined,
    tooltipKeyField: str(rec.tooltipKeyField),
    layoutDirection:
      rec.layoutDirection === "up" ||
      rec.layoutDirection === "down" ||
      rec.layoutDirection === "right" ||
      rec.layoutDirection === "left"
        ? rec.layoutDirection
        : undefined,
    channelInvert: packChannelInvert(rec.channelInvert),
    title: str(rec.title),
    subtitle: str(rec.subtitle),
  };
  const titleOverride = str(s.chartTitleOverrides?.[rec.id]);
  return {
    src,
    url: src.startsWith("web://") ? str(file.sourceUrl) : undefined,
    chart,
    titleOverride: titleOverride && titleOverride !== rec.title ? titleOverride : undefined,
    visual: cleanVisual(s.chartVisualOverrides),
    barStackMode: s.barStackMode && s.barStackMode !== "grouped" ? s.barStackMode : undefined,
    connectScatterTrail: s.connectScatterTrail || undefined,
    showMarginals: s.showMarginals || undefined,
    chartAspect: s.appSettings?.chartAspect && s.appSettings.chartAspect !== "free" ? s.appSettings.chartAspect : undefined,
    chartDevice: s.appSettings?.chartDevice && s.appSettings.chartDevice !== "auto" ? s.appSettings.chartDevice : undefined,
    pins: linkPins(s.pinnedTooltips, rec.id),
    focusedSeries: s.focusedSeries?.trim() ? s.focusedSeries.trim().slice(0, 80) : undefined,
    refLines: (() => {
      const lines = s.customRefLines?.[rec.id];
      if (!lines?.length) return undefined;
      const out = lines
        .filter((r) => Number.isFinite(r.value))
        .slice(0, 8)
        .map((r) => ({
          axis: r.axis === "x" ? ("x" as const) : ("y" as const),
          value: r.value,
          ...(r.value2 != null && Number.isFinite(r.value2) ? { value2: r.value2 } : {}),
          ...(r.label?.trim() ? { label: r.label.trim().slice(0, 60) } : {}),
        }));
      return out.length ? out : undefined;
    })(),
    annotations: (() => {
      const list = s.chartAnnotations?.[rec.id];
      if (!list?.length) return undefined;
      const out = list
        .filter((a) => Number.isFinite(a.x) && Number.isFinite(a.y))
        .slice(0, 8)
        .map((a) => ({
          id: a.id.slice(0, 40),
          text: a.text.slice(0, 400),
          x: Math.max(0, Math.min(1, a.x)),
          y: Math.max(0, Math.min(1, a.y)),
          ...(a.width != null && Number.isFinite(a.width) ? { width: Math.max(0.05, Math.min(1, a.width)) } : {}),
          ...(a.fontSize != null && Number.isFinite(a.fontSize) ? { fontSize: Math.max(8, Math.min(32, a.fontSize)) } : {}),
          ...(a.arrowTo && Number.isFinite(a.arrowTo.x) && Number.isFinite(a.arrowTo.y)
            ? { arrowTo: { x: Math.max(0, Math.min(1, a.arrowTo.x)), y: Math.max(0, Math.min(1, a.arrowTo.y)) } }
            : {}),
          ...(a.tone && a.tone !== "neutral" ? { tone: a.tone } : {}),
        }));
      return out.length ? out : undefined;
    })(),
    analysis: (() => {
      const a = s.smartResults?.analysis;
      const ca = s.smartResults?.chartAnomaly;
      const out: NonNullable<ChartLink["analysis"]> = {};
      if (a && a.scope === analysisScope(rec)) {
        if (a.forecast) out.forecast = a.forecast;
        if (a.anomaly) out.anomaly = a.anomaly;
        if (a.events?.length) out.events = a.events.slice(0, 12).map((e) => ({ ...e, label: e.label.slice(0, 80) }));
      }
      if (
        ca &&
        ca.scope === chartAnalysisScope(rec) &&
        (ca.method === "mad" || ca.method === "iqr" || ca.method === "z-score" || ca.method === "trailing") &&
        Number.isFinite(ca.threshold) &&
        ca.threshold >= 1 &&
        ca.threshold <= 6 &&
        Number.isInteger(ca.window) &&
        ca.window >= 5 &&
        ca.window <= 50
      ) {
        out.chartAnomaly = {
          scope: ca.scope,
          enabled: !!ca.enabled,
          method: ca.method,
          threshold: ca.threshold,
          window: ca.window,
          ...(ca.field ? { field: ca.field.slice(0, 80) } : {}),
        };
      }
      return Object.keys(out).length ? out : undefined;
    })(),
  };
}

/** Snapshot a saved `ChartViewItem` as a link (independent of whatever chart is currently active). */
export function chartLinkFromChartView(cv: Pick<ChartViewItem, "filePath" | "fileName" | "chart" | "visualOverrides">): ChartLink | null {
  return chartLinkFromState({
    selectedFile: { path: cv.filePath, name: cv.fileName },
    activeChart: cv.chart,
    chartVisualOverrides: cv.visualOverrides,
  });
}

const clip = (v: string, n = 120) => (v.length > n ? v.slice(0, n) : v);

function linkPins(pins: ChartLinkState["pinnedTooltips"], chartId: string): ChartLinkPin[] | undefined {
  const mine = (pins ?? []).filter((p) => p.chartId === chartId).slice(-MAX_LINK_PINS);
  if (!mine.length) return undefined;
  return mine.map((p) => ({
    f: p.ref.fields.slice(0, 6).map(([k, v]) => [clip(k, 80), clip(v)] as [string, string]),
    c: p.columns.slice(0, 6).map((c) => clip(c, 80)),
    r: p.row.slice(0, 6).map((v) => (typeof v === "string" ? clip(v) : v)),
  }));
}

function parseLinkPins(raw: unknown): ChartLinkPin[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cell = (v: unknown) =>
    v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))
      ? v
      : typeof v === "string"
        ? clip(v)
        : undefined;
  const out: ChartLinkPin[] = [];
  for (const p of raw.slice(0, MAX_LINK_PINS)) {
    if (!p || typeof p !== "object") continue;
    const { f, c, r } = p as Record<string, unknown>;
    if (!Array.isArray(f) || !Array.isArray(c) || !Array.isArray(r)) continue;
    const fields = f.filter((e): e is [string, string] => Array.isArray(e) && e.length === 2 && typeof e[0] === "string" && typeof e[1] === "string").slice(0, 6);
    const cols = c.filter((x): x is string => typeof x === "string").slice(0, 6);
    if (r.length < cols.length) continue;
    const row = r.slice(0, cols.length).map(cell);
    if (!fields.length || !cols.length || row.some((v) => v === undefined)) continue;
    out.push({ f: fields, c: cols, r: row as ChartLinkPin["r"] });
  }
  return out.length ? out : undefined;
}

// ---------------------------------------------------------------------------
// Wire format (short keys, defaults and undefined omitted)
// ---------------------------------------------------------------------------

/** Link field ↔ wire key. */
const CHART_KEYS: [keyof ChartLinkChart, string][] = [
  ["kind", "k"],
  ["xField", "x"],
  ["yField", "y"],
  ["colorField", "c"],
  ["sizeField", "s"],
  ["zField", "z"],
  ["timeField", "t"],
  ["trailId", "tr"],
  ["rowField", "r"],
  ["glowField", "g"],
  ["outlineField", "o"],
  ["opacityField", "op"],
  ["shapeField", "sh"],
  ["emojiField", "em"],
  ["emojiMap", "emv"],
  ["yAggregate", "a"],
  ["topN", "tn"],
  ["groupInto", "gi"],
  ["y2Field", "y2"],
  ["comparePrevious", "cp"],
  ["compareMode", "cm2"],
  ["rollingWindow", "rw"],
  ["yScale", "ys"],
  ["seriesNormalize", "sn"],
  ["normalizeBaseKey", "nb"],
  ["corrMethod", "cm"],
  ["residualOverlay", "ro"],
  ["anomalyHighlight", "ah"],
  ["bumpMode", "bm"],
  ["wordCloudMode", "wm"],
  ["pyramidScaleMode", "ps"],
  ["deltaDisplay", "dd"],
  ["timeWindowField", "twf"],
  ["timeWindow", "tw"],
  ["tooltipFields", "tf"],
  ["tooltipKeyField", "tk"],
  ["layoutDirection", "ld"],
  ["sortOrder", "so"],
  ["channelInvert", "inv"],
  ["title", "ti"],
  ["subtitle", "st"],
];

const TOP_KEYS: [Exclude<keyof ChartLink, "chart">, string][] = [
  ["src", "src"],
  ["url", "u"],
  ["titleOverride", "h"],
  ["visual", "vo"],
  ["barStackMode", "bs"],
  ["connectScatterTrail", "ct"],
  ["showMarginals", "mg"],
  ["chartAspect", "ar"],
  ["chartDevice", "dv"],
  ["pins", "pn"],
  ["focusedSeries", "fs"],
  ["refLines", "rl"],
  ["annotations", "an"],
  ["analysis", "ax"],
  ["capturedAt", "t"],
];

function compact(entries: [string, unknown][]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of entries) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    if (Array.isArray(v) && !v.length) continue;
    out[k] = v;
  }
  return out;
}

/** `chart=…` (no leading #). */
export function encodeChartLink(link: ChartLink): string {
  const c = compact(CHART_KEYS.map(([f, k]) => [k, link.chart[f]]));
  const top = compact(TOP_KEYS.map(([f, k]) => [k, link[f]]));
  return `chart=${b64urlEncode(JSON.stringify({ v: CHART_LINK_VERSION, ...top, c }))}`;
}

const KINDS = new Set<string>(CHART_KIND_OPTIONS.map((o) => o.value));
const AGGS = new Set<string>(Y_AGGREGATE_OPTIONS.map((o) => o.value));
const ASPECTS = new Set<string>(CHART_ASPECTS.map((a) => a.id));
const DEVICES = new Set<string>(["auto", "mobile", "tablet", "desktop"]);
const STACKS = new Set<string>(["grouped", "stacked", "percent"]);
const SORT_ORDERS = new Set<string>(["value-desc", "value-asc", "label-asc", "label-desc", "source"]);
const LAYOUT_DIRS = new Set<string>(["up", "down", "right", "left"]);

const field = (v: unknown, max = 200): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined);

/** Parse `#chart=…` (with or without the leading #). Returns null when absent, malformed, or unknown. */
export function decodeChartLink(hash: string): ChartLink | null {
  const m = hash.replace(/^#/, "").match(/(?:^|&)chart=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  let obj: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(b64urlDecode(m[1]!));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    obj = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof obj.v !== "number" || obj.v > CHART_LINK_VERSION) return null;
  const c = obj.c;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const cr = c as Record<string, unknown>;
  const src = field(obj.src, 2048);
  const kind = field(cr.k, 40);
  const xField = field(cr.x);
  if (!src || !kind || !KINDS.has(kind) || !xField) return null;

  const chart: ChartLinkChart = { kind: kind as ChartKind, xField };
  for (const [f, k] of CHART_KEYS) {
    if (
      f === "kind" ||
      f === "xField" ||
      f === "yAggregate" ||
      f === "tooltipFields" ||
      f === "emojiMap" ||
      f === "topN" ||
      f === "groupInto" ||
      f === "comparePrevious" ||
      f === "compareMode" ||
      f === "rollingWindow" ||
      f === "yScale" ||
      f === "seriesNormalize" ||
      f === "normalizeBaseKey" ||
      f === "corrMethod" ||
      f === "residualOverlay" ||
      f === "anomalyHighlight" ||
      f === "bumpMode" ||
      f === "wordCloudMode" ||
      f === "pyramidScaleMode" ||
      f === "deltaDisplay" ||
      f === "timeWindow" ||
      f === "layoutDirection" ||
      f === "sortOrder"
    ) {
      continue;
    }
    const v = field(cr[k], f === "title" || f === "subtitle" ? 300 : 200);
    if (v) chart[f] = v;
  }
  if (typeof cr.a === "string" && AGGS.has(cr.a)) chart.yAggregate = cr.a as YAggregateOption;
  const emojiMap = parseChartEmojiMap(cr.emv);
  if (emojiMap?.field === chart.emojiField) chart.emojiMap = emojiMap;
  if (typeof cr.tn === "number" && Number.isFinite(cr.tn)) chart.topN = Math.max(3, Math.min(50, Math.round(cr.tn)));
  const grouped = clampGroupInto(typeof cr.gi === "number" ? cr.gi : null);
  if (grouped) chart.groupInto = grouped;
  if (cr.cp === true) chart.comparePrevious = true;
  if (cr.cm2 === "half" || cr.cm2 === "yoy" || cr.cm2 === "mom" || cr.cm2 === "wow") {
    chart.compareMode = cr.cm2;
    chart.comparePrevious = true;
  }
  if (cr.rw === 7 || cr.rw === 30) chart.rollingWindow = cr.rw;
  if (cr.ys === "log" || cr.ys === "symlog" || cr.ys === "linear") chart.yScale = cr.ys;
  if (cr.sn === "index100" || cr.sn === "zscore") chart.seriesNormalize = cr.sn;
  const nb = field(cr.nb, 120);
  if (nb) chart.normalizeBaseKey = nb;
  if (cr.cm === "spearman" || cr.cm === "pearson") chart.corrMethod = cr.cm;
  if (cr.ro === true) chart.residualOverlay = true;
  if (cr.ah === true) chart.anomalyHighlight = true;
  if (cr.bm === "delta" || cr.bm === "rank") chart.bumpMode = cr.bm;
  if (cr.wm === "cloud" || cr.wm === "compare" || cr.wm === "grid") chart.wordCloudMode = cr.wm;
  if (cr.ps === "shared" || cr.ps === "independent" || cr.ps === "auto") chart.pyramidScaleMode = cr.ps;
  if (cr.dd === "diff" || cr.dd === "pct") chart.deltaDisplay = cr.dd;
  if (typeof cr.tw === "string" && isValidChartTimeRange(cr.tw) && cr.tw !== "all") {
    chart.timeWindow = cr.tw;
  }
  if (typeof cr.so === "string" && SORT_ORDERS.has(cr.so)) {
    chart.sortOrder = cr.so as ChartSortOrder;
  }
  if (typeof cr.ld === "string" && LAYOUT_DIRS.has(cr.ld)) {
    chart.layoutDirection = cr.ld as ChartLinkChart["layoutDirection"];
  }
  if (Array.isArray(cr.tf)) {
    const tf = cr.tf.filter((t): t is string => typeof t === "string" && t.length > 0 && t.length <= 200).slice(0, 40);
    if (tf.length) chart.tooltipFields = tf;
  }

  const link: ChartLink = { src, chart };
  const url = field(obj.u, 2048);
  if (url && /^https?:\/\//i.test(url)) link.url = url;
  const h = field(obj.h, 300);
  if (h) link.titleOverride = h;
  if (obj.vo && typeof obj.vo === "object" && !Array.isArray(obj.vo)) {
    const visual = cleanVisual(obj.vo as ChartVisualOverrides);
    if (visual) link.visual = visual;
  }
  if (typeof obj.bs === "string" && STACKS.has(obj.bs) && obj.bs !== "grouped") link.barStackMode = obj.bs as BarStackMode;
  if (obj.ct === true) link.connectScatterTrail = true;
  if (obj.mg === true) link.showMarginals = true;
  if (typeof obj.ar === "string" && ASPECTS.has(obj.ar)) link.chartAspect = obj.ar as ChartAspectId;
  if (typeof obj.dv === "string" && DEVICES.has(obj.dv)) link.chartDevice = obj.dv as ChartDeviceId;
  const capturedAt = parseChartLinkCaptureTime(obj.t);
  if (capturedAt) link.capturedAt = capturedAt;
  const pins = parseLinkPins(obj.pn);
  if (pins) link.pins = pins;
  if (typeof obj.fs === "string" && obj.fs.trim()) link.focusedSeries = obj.fs.trim().slice(0, 80);
  if (Array.isArray(obj.rl)) {
    const lines: NonNullable<ChartLink["refLines"]> = [];
    for (const raw of obj.rl.slice(0, 8)) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      if ((r.axis !== "x" && r.axis !== "y") || typeof r.value !== "number" || !Number.isFinite(r.value)) continue;
      lines.push({
        axis: r.axis,
        value: r.value,
        ...(typeof r.value2 === "number" && Number.isFinite(r.value2) ? { value2: r.value2 } : {}),
        ...(typeof r.label === "string" && r.label.trim() ? { label: r.label.trim().slice(0, 60) } : {}),
      });
    }
    if (lines.length) link.refLines = lines;
  }
  if (Array.isArray(obj.an)) {
    const anns: ChartLinkAnnotation[] = [];
    for (const raw of obj.an.slice(0, 8)) {
      if (!raw || typeof raw !== "object") continue;
      const a = raw as Record<string, unknown>;
      if (typeof a.id !== "string" || typeof a.text !== "string") continue;
      if (typeof a.x !== "number" || !Number.isFinite(a.x) || typeof a.y !== "number" || !Number.isFinite(a.y)) continue;
      const ar = a.arrowTo as { x?: unknown; y?: unknown } | undefined;
      const arrowTo =
        ar && typeof ar.x === "number" && Number.isFinite(ar.x) && typeof ar.y === "number" && Number.isFinite(ar.y)
          ? { x: Math.max(0, Math.min(1, ar.x)), y: Math.max(0, Math.min(1, ar.y)) }
          : undefined;
      const tone = a.tone === "accent" || a.tone === "warn" ? a.tone : undefined;
      anns.push({
        id: a.id.slice(0, 40),
        text: a.text.slice(0, 400),
        x: Math.max(0, Math.min(1, a.x)),
        y: Math.max(0, Math.min(1, a.y)),
        ...(typeof a.width === "number" && Number.isFinite(a.width) ? { width: Math.max(0.05, Math.min(1, a.width)) } : {}),
        ...(typeof a.fontSize === "number" && Number.isFinite(a.fontSize) ? { fontSize: Math.max(8, Math.min(32, a.fontSize)) } : {}),
        ...(arrowTo ? { arrowTo } : {}),
        ...(tone ? { tone } : {}),
      });
    }
    if (anns.length) link.annotations = anns;
  }
  if (obj.ax && typeof obj.ax === "object" && !Array.isArray(obj.ax)) {
    const ax = obj.ax as Record<string, unknown>;
    const analysis: NonNullable<ChartLink["analysis"]> = {};
    if (ax.forecast && typeof ax.forecast === "object" && !Array.isArray(ax.forecast)) {
      analysis.forecast = ax.forecast as NonNullable<ChartLink["analysis"]>["forecast"];
    }
    if (ax.anomaly && typeof ax.anomaly === "object" && !Array.isArray(ax.anomaly)) {
      analysis.anomaly = ax.anomaly as NonNullable<ChartLink["analysis"]>["anomaly"];
    }
    if (Array.isArray(ax.events)) {
      const events = ax.events
        .filter((e): e is { id: string; label: string; start: string; end: string; visible: boolean } =>
          !!e &&
          typeof e === "object" &&
          !Array.isArray(e) &&
          typeof (e as Record<string, unknown>).id === "string" &&
          typeof (e as Record<string, unknown>).label === "string" &&
          typeof (e as Record<string, unknown>).start === "string" &&
          typeof (e as Record<string, unknown>).end === "string" &&
          typeof (e as Record<string, unknown>).visible === "boolean")
        .slice(0, 12)
        .map((e) => ({ ...e, label: e.label.slice(0, 80) }));
      if (events.length) analysis.events = events;
    }
    if (ax.chartAnomaly && typeof ax.chartAnomaly === "object" && !Array.isArray(ax.chartAnomaly)) {
      const ca = ax.chartAnomaly as Record<string, unknown>;
      const validMethod =
        ca.method === "mad" || ca.method === "iqr" || ca.method === "z-score" || ca.method === "trailing"
          ? (ca.method as ChartAnomalyMethod)
          : null;
      if (
        validMethod &&
        typeof ca.enabled === "boolean" &&
        typeof ca.threshold === "number" &&
        Number.isFinite(ca.threshold) &&
        ca.threshold >= 1 &&
        ca.threshold <= 6 &&
        typeof ca.window === "number" &&
        Number.isInteger(ca.window) &&
        ca.window >= 5 &&
        ca.window <= 50
      ) {
        analysis.chartAnomaly = {
          scope: typeof ca.scope === "string" ? ca.scope.slice(0, 200) : "",
          enabled: ca.enabled,
          method: validMethod,
          threshold: ca.threshold,
          window: ca.window,
          ...(typeof ca.field === "string" && ca.field.trim() ? { field: ca.field.trim().slice(0, 80) } : {}),
        };
      }
    }
    if (Object.keys(analysis).length) link.analysis = analysis;
  }
  return link;
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

const ENCODING_FIELDS = [
  "xField",
  "yField",
  "colorField",
  "sizeField",
  "zField",
  "timeField",
  "trailId",
  "rowField",
  "glowField",
  "outlineField",
  "opacityField",
  "shapeField",
  "emojiField",
  "y2Field",
  "timeWindowField",
] as const;

const norm = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : v);

/**
 * Rebuild the shared chart against the open dataset's columns. Prefers an
 * identical rec already in the rail (keeps story specs), then `createChartRec`
 * (same path the Encoding panel uses), then a bare field-driven rec. Null when
 * the dataset is missing a column the chart needs.
 */
export function restoreChartRec(
  link: Pick<ChartLink, "chart" | "barStackMode">,
  columns: ColumnInfo[],
  recs: ChartRecommendation[],
  tableName: string,
): ChartRecommendation | null {
  const c = link.chart;
  const names = new Set(columns.map((col) => col.name));
  const used = [...ENCODING_FIELDS.map((f) => c[f]), c.tooltipKeyField].filter((f): f is string => !!f);
  if (!names.size || used.some((f) => !names.has(f))) return null;

  // Options (top N, log Y, rolling, …) must match too, or the rail rec would
  // silently drop the sender's tweaks; a mismatch falls through to createChartRec.
  const wantOpts = linkChartOptions(c);
  const same = recs.find((r) => {
    if (r.kind !== c.kind) return false;
    if (!ENCODING_FIELDS.every((f) => norm(r[f]) === norm(c[f]))) return false;
    if (c.yAggregate && norm(r.yAggregate) !== c.yAggregate) return false;
    const opts = linkChartOptions(r);
    return LINK_OPTION_FIELDS.every((f) => opts[f] === wantOpts[f]);
  });
  let rec: ChartRecommendation | null = same ?? null;
  if (!rec) {
    rec = createChartRec(c.kind, columns, c.xField, c.yField ?? null, c.colorField ?? null, tableName, {
      sizeField: c.sizeField ?? null,
      zField: c.zField ?? null,
      timeField: c.timeField ?? null,
      trailId: c.trailId ?? null,
      rowField: c.rowField ?? null,
      glowField: c.glowField ?? null,
      outlineField: c.outlineField ?? null,
      opacityField: c.opacityField ?? null,
      shapeField: c.shapeField ?? null,
      emojiField: c.emojiField ?? null,
      emojiMap: c.emojiMap,
      yAggregate: c.yAggregate ?? null,
      topN: c.topN ?? null,
      groupInto: c.groupInto ?? null,
      y2Field: c.y2Field ?? null,
      comparePrevious: c.comparePrevious ?? null,
      compareMode: c.compareMode ?? null,
      rollingWindow: c.rollingWindow ?? null,
      yScale: c.yScale ?? null,
      seriesNormalize: c.seriesNormalize ?? null,
      normalizeBaseKey: c.normalizeBaseKey ?? null,
      corrMethod: c.corrMethod ?? null,
      residualOverlay: c.residualOverlay ?? null,
      anomalyHighlight: c.anomalyHighlight ?? null,
      bumpMode: c.bumpMode ?? null,
      wordCloudMode: c.wordCloudMode ?? null,
      pyramidScaleMode: c.pyramidScaleMode ?? null,
      deltaDisplay: c.deltaDisplay ?? null,
      timeWindowField: c.timeWindowField ?? null,
      timeWindow: c.timeWindow ?? null,
      tooltipFields: c.tooltipFields ?? null,
      tooltipKeyField: c.tooltipKeyField ?? null,
      layoutDirection: c.layoutDirection ?? null,
      sortOrder: c.sortOrder ?? null,
      barStackMode: link.barStackMode ?? "grouped",
    });
  }
  if (!rec) {
    rec = {
      id: `link-${c.kind}-${c.xField}-${c.yField ?? "n"}-${c.colorField ?? "n"}`,
      kind: c.kind,
      title: c.title ?? c.xField,
      subtitle: c.subtitle ?? "",
      score: 0,
      spec: {},
      xField: c.xField,
      yField: c.yField ?? null,
      colorField: c.colorField ?? null,
    };
  }
  // Overlay the shared encodings so channels createChartRec ignores for this
  // kind (e.g. a story scatter's time field) still come back.
  const out: ChartRecommendation = { ...rec };
  out.emojiMap = parseChartEmojiMap(c.emojiMap);
  for (const f of ENCODING_FIELDS) {
    if (f === "xField") continue;
    const v = c[f];
    if (v !== undefined) (out as unknown as Record<string, unknown>)[f] = v;
  }
  if (c.yAggregate) out.yAggregate = c.yAggregate;
  if (c.topN != null) out.topN = c.topN;
  if (c.groupInto) out.groupInto = c.groupInto;
  if (c.comparePrevious) out.comparePrevious = c.comparePrevious;
  if (c.compareMode) {
    out.compareMode = c.compareMode;
    if (c.compareMode !== "off") out.comparePrevious = true;
  }
  if (c.rollingWindow) out.rollingWindow = c.rollingWindow;
  if (c.yScale) out.yScale = c.yScale;
  if (c.seriesNormalize) out.seriesNormalize = c.seriesNormalize;
  if (c.normalizeBaseKey) out.normalizeBaseKey = c.normalizeBaseKey;
  if (c.corrMethod) out.corrMethod = c.corrMethod;
  if (c.residualOverlay) out.residualOverlay = c.residualOverlay;
  if (c.anomalyHighlight) out.anomalyHighlight = c.anomalyHighlight;
  if (c.bumpMode) out.bumpMode = c.bumpMode;
  if (c.pyramidScaleMode) out.pyramidScaleMode = c.pyramidScaleMode;
  if (c.deltaDisplay) out.deltaDisplay = c.deltaDisplay;
  if (c.tooltipFields) out.tooltipFields = c.tooltipFields;
  if (c.tooltipKeyField) out.tooltipKeyField = c.tooltipKeyField;
  if (c.layoutDirection) out.layoutDirection = c.layoutDirection;
  if (c.sortOrder) out.sortOrder = c.sortOrder;
  const inverted = unpackChannelInvert(c.channelInvert);
  if (inverted) out.channelInvert = inverted;
  if (c.title) out.title = c.title;
  if (c.subtitle !== undefined) out.subtitle = c.subtitle;
  if (c.timeWindow) out.timeWindow = c.timeWindow;
  if (c.wordCloudMode) out.wordCloudMode = c.wordCloudMode;
  return out;
}

/** Crisp human-readable badge labels summarizing everything riding in a ChartLink. */
export function summarizeChartLinkState(link: ChartLink | null | undefined): string[] {
  if (!link) return [];
  const c = link.chart;
  const badges: string[] = [];
  if (c.yScale === "log") badges.push("Log Y");
  else if (c.yScale === "symlog") badges.push("Symlog Y");
  if (c.topN != null) badges.push(`Top ${c.topN}`);
  if (c.groupInto) badges.push(`${c.groupInto} groups`);
  if (c.rollingWindow) badges.push(`${c.rollingWindow}-pt rolling`);
  if (c.seriesNormalize === "index100") badges.push("Index 100");
  else if (c.seriesNormalize === "zscore") badges.push("Z-score");
  if (c.compareMode === "yoy") badges.push("YoY");
  else if (c.compareMode === "mom") badges.push("MoM");
  else if (c.compareMode === "wow") badges.push("WoW");
  else if (c.compareMode === "half") badges.push("Prev ½");
  else if (c.comparePrevious) badges.push("vs earlier");
  if (c.sortOrder === "value-desc") badges.push("Sorted desc");
  else if (c.sortOrder === "value-asc") badges.push("Sorted asc");
  else if (c.sortOrder === "label-asc") badges.push("Sorted A–Z");
  else if (c.sortOrder === "label-desc") badges.push("Sorted Z–A");
  else if (c.sortOrder === "source") badges.push("Source order");
  if (c.timeWindow && c.timeWindow !== "all") {
    badges.push(c.timeWindow.startsWith("custom:") ? "Custom range" : `Window ${c.timeWindow}`);
  }
  if (c.layoutDirection) {
    const dir = c.layoutDirection === "up" ? "↑" : c.layoutDirection === "down" ? "↓" : c.layoutDirection === "right" ? "→" : "←";
    badges.push(`Dir ${dir}`);
  }
  if (c.channelInvert) badges.push("Inverted");
  if (c.residualOverlay) badges.push("Residuals");
  if (c.anomalyHighlight) badges.push("Outliers");
  if (c.deltaDisplay === "pct") badges.push("Delta %");
  else if (c.deltaDisplay === "diff") badges.push("Delta Δ");
  if (link.barStackMode === "stacked") badges.push("Stacked");
  else if (link.barStackMode === "percent") badges.push("100% stacked");
  if (link.showMarginals) badges.push("Marginals");
  if (link.connectScatterTrail) badges.push("Trail");
  if (link.focusedSeries) badges.push(`Focus: ${clip(link.focusedSeries, 18)}`);
  if (link.pins?.length) badges.push(`${link.pins.length} pin${link.pins.length === 1 ? "" : "s"}`);
  if (link.refLines?.length) badges.push(`${link.refLines.length} ref line${link.refLines.length === 1 ? "" : "s"}`);
  if (link.annotations?.length) badges.push(`${link.annotations.length} note${link.annotations.length === 1 ? "" : "s"}`);
  if (link.analysis?.chartAnomaly?.enabled) badges.push("Anomaly ring");
  if (link.analysis?.forecast?.enabled) badges.push("Forecast");
  if (link.analysis?.anomaly?.enabled) badges.push("Series anomaly");
  if (link.analysis?.events?.length) badges.push(`${link.analysis.events.length} event${link.analysis.events.length === 1 ? "" : "s"}`);
  if (link.chartAspect && link.chartAspect !== "free") badges.push(link.chartAspect);
  return badges;
}
