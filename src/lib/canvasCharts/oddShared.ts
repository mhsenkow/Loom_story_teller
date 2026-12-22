// =================================================================
// Loom — Shared primitives for odd / creative Canvas 2D charts
// =================================================================
import { fitTextEllipsis } from "../chartLayout";
import { classifyKeys, formatAxisValue, niceTicks, timeTicks } from "../chartAxes";
import { drawBandAxisX, drawPositionedLabelsX, type ChartLookOpts, type PlotRect } from "../chartLooks";
import { categoryIndex, drawKeyPanel, drawRampKey, drawSizeKey, drawSwatchRow, inkTint, rampKeyHeight, withAlpha, type ChartInk, type SwatchEntry } from "../chartInk";
import type { OddRenderOpts } from "../oddChartsRec";
import { toNum } from "../oddChartsRec";
import { chartFont, chartTypeRamp } from "../chartType";
import { type MarkSymbols, drawMarkSymbol } from "../markSymbols";
import type { HitTarget } from "../chartTooltip";
import { NOT_A_MEASURE_NAME } from "./shared";

export function percentLabel(share: number): string {
  const p = share * 100;
  if (p > 0 && p < 1) return "<1%";
  return `${Math.round(p)}%`;
}

export function toTime(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "bigint") v = Number(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return NaN;
    if (Math.abs(v) < 1e9) return NaN;
    return Math.abs(v) < 1e11 ? v * 1000 : v;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const t = Date.parse(v.trim().replace(" ", "T"));
    return Number.isFinite(t) ? t : NaN;
  }
  return NaN;
}

/**
 * Link-card / offscreen extras for odd, art and blob renderers. Absent on the
 * live stage, so stage rendering never changes.
 */
export interface OddCardOpts {
  /** Rendering for a 1200×627 share card: no placeholder text, fewer, larger labels. */
  cardMode?: boolean;
  /** Skip encoding captions / honesty footers (the card states them elsewhere). */
  suppressNotes?: boolean;
  /** Max data labels to draw (largest first). */
  labelBudget?: number;
  /** Minimum data-label font size, in the renderer's logical px. */
  labelFontPx?: number;
}

export interface OddEnv {
  ink: ChartInk;
  font: string;
  mini: boolean;
  look: ChartLookOpts;
  colors: string[];
  /** Single-series mark color. */
  single: string;
  alpha: number;
  w: number;
  h: number;
  pad: number;
  columns: string[];
  opts: OddRenderOpts;
  symbols: MarkSymbols;
  /** opts.hits length when this render started (per-renderer cap). */
  hitStart: number;
  /** Link-card extras; undefined on the live stage. */
  card?: OddCardOpts;
}

/** True when footers / encoding notes should be skipped (link cards). */
export function notesSuppressed(env: OddEnv): boolean {
  return !!env.card?.suppressNotes;
}

/** Data-label font size: at least the card minimum when one is set. */
export function cardLabelPx(env: OddEnv, size: number): number {
  const min = env.card?.labelFontPx;
  return min && Number.isFinite(min) ? Math.max(size, min) : size;
}

/** Label budget for card mode; Infinity on the live stage. */
export function cardLabelBudget(env: OddEnv): number {
  const n = env.card?.labelBudget;
  return n != null && Number.isFinite(n) && n > 0 ? Math.round(n) : Infinity;
}

export function oddFont(env: OddEnv, size: number, weight: number | string = 400): string {
  return chartFont(Math.max(size, chartTypeRamp(env.opts.axisFontSize).mark), env.font, weight);
}

/** Per-renderer cap so dense kinds stay cheap to hit-test. */
const ODD_HIT_CAP = 2000;

export type OddSummary = NonNullable<HitTarget["summary"]>;

/** Derive a numeric HitTarget.reading from an odd chart summary when unambiguous. */
function readingFromSummary(summary: OddSummary | undefined): HitTarget["reading"] | undefined {
  if (!summary || summary.row.length < 2 || summary.columns.length < 2) return undefined;
  const label = String(summary.row[0] ?? "");
  for (let i = 1; i < summary.row.length; i++) {
    const raw = summary.row[i];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return { label, value: raw, measure: summary.columns[i] ?? "value" };
    }
  }
  return undefined;
}

export function canHit(env: OddEnv): HitTarget[] | null {
  const hits = env.opts.hits;
  if (!hits || hits.length - env.hitStart >= ODD_HIT_CAP) return null;
  return hits;
}

export function hitCircle(
  env: OddEnv,
  cx: number,
  cy: number,
  r: number,
  match: [number, string][],
  rowIndex?: number,
  summary?: OddSummary,
  reading?: HitTarget["reading"],
): void {
  const hits = canHit(env);
  if (!hits || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
  // Keep the focus ring on-canvas for marks hugging the edge (stream ends, mini cards).
  const fit = Math.min(r, cx, env.w - cx, cy, env.h - cy);
  hits.push({ shape: "circle", cx, cy, r: Math.max(1, fit), match, rowIndex, summary, reading: reading ?? readingFromSummary(summary) });
}

export function hitRect(
  env: OddEnv,
  x: number,
  y: number,
  w: number,
  h: number,
  match: [number, string][],
  rowIndex?: number,
  summary?: OddSummary,
  markRect?: { x: number; y: number; w: number; h: number },
  reading?: HitTarget["reading"],
): void {
  const hits = canHit(env);
  if (!hits || !(w > 0) || !(h > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  hits.push({ shape: "rect", x, y, w, h, match, rowIndex, summary, mark: markRect, reading: reading ?? readingFromSummary(summary) });
}

/** Annular sector hit target (polar charts, wind rose petals). */
export function hitArc(
  env: OddEnv,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
  match: [number, string][],
  rowIndex?: number,
  summary?: OddSummary,
  reading?: HitTarget["reading"],
): void {
  const hits = canHit(env);
  if (!hits || !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r0) || !Number.isFinite(r1)) return;
  hits.push({ shape: "arc", cx, cy, r0, r1, a0, a1, match, rowIndex, summary, reading: reading ?? readingFromSummary(summary) });
}

/** Row matching for a single drawn point: x, then color when present. */
export function rowMatch(row: readonly unknown[], xi: number, ci: number): [number, string][] {
  const m: [number, string][] = [];
  if (xi >= 0) m.push([xi, String(row[xi] ?? "")]);
  if (ci >= 0 && ci !== xi) m.push([ci, String(row[ci] ?? "")]);
  return m;
}

/** Summary for a small-multiple glyph (group label + mean per feature). */
export function groupSummary(env: OddEnv, xi: number, label: string, feats: number[], raw: number[]): OddSummary {
  return {
    columns: [fieldName(env, xi, "group"), ...feats.map((fi) => fieldName(env, fi))],
    row: [label, ...raw.map((v) => (Number.isFinite(v) ? v : null))],
  };
}

export function firstRowIndex(rows: unknown[][], xi: number, key: string): number | undefined {
  const i = rows.findIndex((r) => String(r[xi] ?? "") === key);
  return i >= 0 ? i : undefined;
}

// ---- shared helpers --------------------------------------------------------

export function fieldName(env: OddEnv, i: number, fallback = ""): string {
  return i >= 0 ? (env.opts.fieldDisplayNames?.[i] ?? env.columns[i] ?? fallback) : fallback;
}

/** Plot rect inside the pad (thumbnails use the whole card). */
export function basePlot(env: OddEnv): PlotRect {
  return env.look.plotBounds ?? { left: env.pad, top: env.pad, right: env.w - env.pad, bottom: env.h - env.pad };
}

export function gridLook(env: OddEnv): ChartLookOpts {
  return { ...env.look, themeBorder: inkTint(env.ink, env.ink.light ? 0.12 : 0.14), gridOpacity: env.opts.gridOpacity ?? 1 };
}

export function numericColumn(rows: unknown[][], i: number): boolean {
  if (i < 0) return false;
  let seen = 0;
  let ok = 0;
  for (const r of rows) {
    const v = r[i];
    if (v == null || v === "") continue;
    seen++;
    if (Number.isFinite(toNum(v))) ok++;
    if (seen >= 60) break;
  }
  return seen > 0 && ok / seen >= 0.8;
}

/** Numeric feature columns: preferred encodings first, then other numeric columns (≤ max). */
export function featureColumns(rows: unknown[][], env: OddEnv, xi: number, prefer: number[], max = 6): number[] {
  const out: number[] = [];
  for (const i of prefer) if (i >= 0 && i !== xi && !out.includes(i) && numericColumn(rows, i)) out.push(i);
  // Fill the remaining face parts / spokes with real measures only — "eye size = state fips" means nothing.
  for (let i = 0; i < env.columns.length && out.length < max; i++) {
    if (i !== xi && !out.includes(i) && !NOT_A_MEASURE_NAME.test(env.columns[i] ?? "") && numericColumn(rows, i)) out.push(i);
  }
  return out.slice(0, max);
}

/** Group means per feature, then min–max normalize each feature on its own scale. */
export function groupFeatureMatrix(
  rows: unknown[][],
  xi: number,
  feats: number[],
  maxGroups: number,
): { labels: string[]; raw: number[][]; norm: number[][] } {
  const groups = new Map<string, unknown[][]>();
  for (const r of rows) {
    const k = String(r[xi] ?? "");
    let g = groups.get(k);
    if (!g) {
      if (groups.size >= maxGroups) continue;
      g = [];
      groups.set(k, g);
    }
    g.push(r);
  }
  const labels = [...groups.keys()];
  const raw = labels.map((k) =>
    feats.map((fi) => {
      const vs = groups.get(k)!.map((r) => toNum(r[fi])).filter(Number.isFinite);
      return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : NaN;
    }),
  );
  const norm = raw.map((row) => row.slice());
  feats.forEach((_, f) => {
    const col = raw.map((r) => r[f]!).filter(Number.isFinite);
    const lo = Math.min(...col);
    const hi = Math.max(...col);
    for (const row of norm) {
      const v = row[f]!;
      row[f] = !Number.isFinite(v) ? 0.5 : hi > lo ? (v - lo) / (hi - lo) : 0.5;
    }
  });
  return { labels, raw, norm };
}

/** Grid of small multiples sized to the plot's aspect, with a label strip under each cell. */
export function multiplesGrid(n: number, plot: PlotRect): { cols: number; rows: number; cw: number; ch: number } {
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * pw) / Math.max(1, ph))) || 1));
  const rows = Math.ceil(n / cols);
  return { cols, rows, cw: pw / cols, ch: ph / rows };
}

export function legendEntriesFor(rows: unknown[][], ci: number, colors: string[]): SwatchEntry[] {
  return [...categoryIndex(rows, ci).entries()].map(([label, i]) => ({ label, color: colors[i % colors.length]! }));
}

/** Symbol key when marks vary by a shape / emoji column, else the color key. */
export function markLegendEntries(rows: unknown[][], env: OddEnv, ci: number): { entries: SwatchEntry[]; title: string | undefined } | null {
  const catIdx = categoryIndex(rows, ci);
  const colorOf = (row: readonly unknown[]) =>
    ci >= 0 ? env.colors[(catIdx.get(String(row[ci])) ?? 0) % env.colors.length]! : env.single;
  const symbolic = env.symbols.legend(colorOf);
  if (symbolic) {
    return {
      entries: symbolic.map((e) => ({ label: e.label, color: e.color, glyph: e.glyph, mark: e.shape })),
      title: env.opts.emojiField ?? env.opts.shapeField ?? undefined,
    };
  }
  return ci >= 0 ? { entries: legendEntriesFor(rows, ci, env.colors), title: fieldName(env, ci) } : null;
}

/** A point mark: the encoded symbol when marks are customized, else a dot. */
export function mark(ctx: CanvasRenderingContext2D, env: OddEnv, row: readonly unknown[] | undefined, x: number, y: number, r: number, fill: string, alpha: number, halo: string | null) {
  if (!env.symbols.active) {
    dot(ctx, x, y, r, fill, alpha, halo);
    return;
  }
  const symbol = env.symbols.of(row);
  drawMarkSymbol(ctx, symbol, x, y, symbol.glyph ? Math.max(r * 1.4, 4.5) : r * 1.15, fill, symbol.glyph ? 1 : alpha, halo);
}

/** Vertical legend in a translucent panel at a plot corner. */
export function drawPanelLegend(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  entries: SwatchEntry[],
  title: string | undefined,
  plot: PlotRect,
  corner: "top-right" | "top-left" | "bottom-right" | "bottom-left" = "top-right",
): { x: number; y: number; w: number; h: number } | null {
  if (env.mini || entries.length === 0 || env.opts.legendPosition === "none") return null;
  // Visual → Legend corner overrides the renderer's preferred corner.
  const lp = env.opts.legendPosition;
  if (lp === "top-right" || lp === "top-left" || lp === "bottom-right" || lp === "bottom-left") corner = lp;
  const lineH = chartTypeRamp(env.opts.axisFontSize).legend + 6;
  const availableRows = Math.max(1, Math.floor((plot.bottom - plot.top - 20) / lineH) - (title ? 1 : 0));
  const maxRows = Math.min(entries.length <= 12 ? entries.length : 8, entries.length <= availableRows ? availableRows : Math.max(1, availableRows - 1));
  const shown = entries.slice(0, maxRows);
  const extra = entries.length - shown.length;
  ctx.save();
  ctx.font = oddFont(env, 10);
  const maxText = Math.min(150, Math.max(12, plot.right - plot.left - 44), Math.max(60, (plot.right - plot.left) * 0.32));
  let textW = Math.max(...shown.map((e) => ctx.measureText(e.label).width), extra > 0 ? ctx.measureText(`+${extra} more`).width : 0);
  if (title) {
    ctx.font = oddFont(env, 10, 600);
    textW = Math.max(textW, ctx.measureText(title).width);
  }
  textW = Math.min(maxText, textW);
  const bw = Math.ceil(8 + 9 + 6 + textW + 8);
  const bh = (shown.length + (extra > 0 ? 1 : 0) + (title ? 1 : 0)) * lineH + 8;
  const x = corner.endsWith("right") ? plot.right - bw - 6 : plot.left + 6;
  const y = corner.startsWith("top") ? plot.top + 6 : plot.bottom - bh - 6;
  drawKeyPanel(ctx, x, y, bw, bh, env.ink);
  let cy = y + 4 + lineH / 2;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (title) {
    ctx.font = oddFont(env, 10, 600);
    ctx.fillStyle = env.ink.text;
    ctx.fillText(fitTextEllipsis(ctx, title, bw - 16), x + 8, cy);
    cy += lineH;
  }
  ctx.font = oddFont(env, 10);
  for (const e of shown) {
    ctx.fillStyle = e.color;
    if (e.glyph || e.mark) {
      drawMarkSymbol(ctx, { glyph: e.glyph ?? null, shape: e.mark ?? "circle" }, x + 12.5, cy, 4.5, e.color, 1);
      ctx.font = oddFont(env, 10);
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
    } else if (e.shape === "line") ctx.fillRect(x + 8, cy - 1.5, 9, 3);
    else ctx.fillRect(x + 8, cy - 4.5, 9, 9);
    ctx.fillStyle = env.ink.muted;
    ctx.fillText(fitTextEllipsis(ctx, e.label, textW), x + 23, cy);
    cy += lineH;
  }
  if (extra > 0) {
    ctx.fillStyle = env.ink.muted;
    ctx.fillText(`+${extra} more`, x + 23, cy);
  }
  ctx.restore();
  return { x, y, w: bw, h: bh };
}

type FooterSpec = {
  swatches?: SwatchEntry[];
  size?: { min: number; max: number; radiusOf: (v: number) => number; title?: string; fill?: string };
  ramp?: { min: number; max: number; colorAt: (t: number) => string; title?: string; endLabels?: [string, string] };
  caption?: string;
};

/**
 * Keys under a non-axis chart: size key, ramp and swatches side by side,
 * caption below. `height` is what to reserve; `draw(top)` paints.
 */
export function layoutFooter(ctx: CanvasRenderingContext2D, env: OddEnv, spec: FooterSpec): { height: number; draw: (top: number) => void } {
  if (env.mini || notesSuppressed(env)) return { height: 0, draw: () => {} };
  // Legend → None hides keys; the caption still explains the encoding.
  if (env.opts.legendPosition === "none") spec = { caption: spec.caption };
  const left = env.pad * 0.5 + 4;
  const maxW = env.w - 2 * left;
  const sizeH = spec.size ? 6 + (spec.size.title ? 14 : 0) + Math.max(3, spec.size.radiusOf(spec.size.max)) * 2 + 4 + 12 + 4 : 0;
  const rampW = spec.ramp ? Math.max(90, Math.min(180, maxW * 0.36)) : 0;
  const rampH = spec.ramp ? rampKeyHeight(!!spec.ramp.title, false, env.opts.axisFontSize) : 0;
  const swW = Math.max(60, maxW - (spec.size ? 130 : 0) - (rampW ? rampW + 16 : 0));
  const swH = spec.swatches?.length ? drawSwatchRow(ctx, spec.swatches, 0, 0, swW, env.ink, env.font, { axisFontSize: env.opts.axisFontSize, measureOnly: true, maxRows: 2 }) : 0;
  let capLines: string[] = [];
  if (spec.caption) {
    ctx.save();
    ctx.font = oddFont(env, 10);
    capLines = wrapText(ctx, spec.caption, maxW, 2);
    ctx.restore();
  }
  const blockH = Math.max(sizeH, rampH, swH);
  const height = blockH + (capLines.length ? capLines.length * 13 + (blockH ? 4 : 0) : 0);
  const draw = (top: number) => {
    let x = left;
    if (spec.size) {
      const box = drawSizeKey(ctx, {
        x,
        bottom: top + sizeH,
        min: spec.size.min,
        max: spec.size.max,
        radiusOf: spec.size.radiusOf,
        title: spec.size.title,
        ink: env.ink,
        axisFontSize: env.opts.axisFontSize, fontFamily: env.font,
        fill: spec.size.fill,
        panel: false,
        maxWidth: 160,
      });
      if (box) x += box.w + 16;
    }
    if (spec.ramp) {
      drawRampKey(ctx, { x, y: top, width: rampW, min: spec.ramp.min, max: spec.ramp.max, colorAt: spec.ramp.colorAt, title: spec.ramp.title, endLabels: spec.ramp.endLabels, ink: env.ink, axisFontSize: env.opts.axisFontSize, fontFamily: env.font });
      x += rampW + 16;
    }
    if (spec.swatches?.length) {
      drawSwatchRow(ctx, spec.swatches, x, top, Math.max(60, env.w - left - x), env.ink, env.font, { axisFontSize: env.opts.axisFontSize, maxRows: 2 });
    }
    if (capLines.length) {
      ctx.save();
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      capLines.forEach((line, i) => ctx.fillText(line, left, top + blockH + (blockH ? 4 : 0) + i * 13));
      ctx.restore();
    }
  };
  return { height, draw };
}

/** Plot for a non-axis chart with a footer reserved under it. */
export function plotAboveFooter(env: OddEnv, footerH: number): { plot: PlotRect; footerTop: number } {
  const base = basePlot(env);
  if (!footerH) return { plot: base, footerTop: env.h };
  const bottom = Math.min(base.bottom, env.h - 6 - footerH - 8);
  return { plot: { ...base, bottom: Math.max(base.top + 40, bottom) }, footerTop: env.h - 6 - footerH };
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(next).width <= maxW || !cur) {
      cur = next;
      continue;
    }
    lines.push(cur);
    cur = word;
    if (lines.length === maxLines - 1) break;
  }
  const consumed = lines.join(" ").split(" ").filter(Boolean).length;
  const rest = words.slice(consumed).join(" ");
  if (rest) lines.push(fitTextEllipsis(ctx, rest, maxW));
  return lines.slice(0, maxLines);
}

/** Area-true radius scale for a size column (null when missing / constant). */
export function sizeScaleOf(rows: unknown[][], si: number, rMin: number, rMax: number, invert = false) {
  if (si < 0) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) {
    const v = toNum(r[si]);
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi > lo)) return null;
  const zeroBased = lo >= 0;
  const radiusOf = (v: number) => {
    if (!Number.isFinite(v)) return rMin;
    const raw = zeroBased ? Math.max(0, v) / hi : (v - lo) / (hi - lo);
    const t = invert ? 1 - Math.max(0, Math.min(1, raw)) : Math.max(0, Math.min(1, raw));
    return Math.max(rMin, rMax * Math.sqrt(t));
  };
  return { min: lo, max: hi, radiusOf };
}

export function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, alpha: number, halo: string | null) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.globalAlpha = 1;
  if (halo) {
    ctx.strokeStyle = withAlpha(halo, 0.8);
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }
}

/** Ordered x keys (numbers / dates sorted by value, plain categories in data order). */
type OrderedModel = {
  keys: string[];
  pos: number[];
  kind: "number" | "time" | "band";
  domain: [number, number] | null;
  /** Which key a row lands in (raw value, or its bucket when `bucket` is on). */
  keyOf: (r: unknown[]) => string;
};

/**
 * Ordered X positions. Past `max` distinct values a band axis keeps an even
 * sample; a numeric / time axis either samples too or — with `bucket` — folds
 * every row into `max` equal-width ranges so nothing is dropped (event feeds
 * have a unique timestamp per row, and a sample kept ~1 row in 6).
 */
export function orderedKeys(rows: unknown[][], xi: number, max: number, bucket = false): OrderedModel {
  const seen: string[] = [];
  const set = new Set<string>();
  for (const r of rows) {
    const k = String(r[xi]);
    if (!set.has(k)) {
      set.add(k);
      seen.push(k);
    }
  }
  const raw = (r: unknown[]) => String(r[xi]);
  const cls = classifyKeys(seen);
  let keys = cls.kind === "band" ? seen.filter((k) => k !== "null" && k !== "undefined" && k !== "") : cls.sorted;
  let values = cls.kind === "band" ? keys.map((_, i) => i) : cls.values;
  if (bucket && cls.kind !== "band" && keys.length > max) {
    const lo = values[0]!;
    const hi = values[values.length - 1]!;
    const width = (hi - lo) / max || 1;
    const starts = Array.from({ length: max }, (_, i) => lo + i * width);
    const bucketKeys = starts.map((t) => (cls.kind === "time" ? new Date(t).toISOString() : String(t)));
    const valueOf = new Map(cls.sorted.map((k, i) => [k, cls.values[i]!]));
    const keyOf = (r: unknown[]) => {
      const v = valueOf.get(raw(r));
      if (v == null) return "";
      return bucketKeys[Math.min(max - 1, Math.max(0, Math.floor((v - lo) / width)))]!;
    };
    // Only buckets that hold rows, positioned at their centers
    const used = new Set(rows.map(keyOf));
    const kept = bucketKeys.map((k, i) => ({ k, center: starts[i]! + width / 2 })).filter((b) => used.has(b.k));
    return {
      keys: kept.map((b) => b.k),
      pos: kept.map((b) => (b.center - lo) / (hi - lo || 1)),
      kind: cls.kind,
      domain: [lo, hi],
      keyOf,
    };
  }
  if (keys.length > max) {
    // Even sample that keeps the first and last key.
    const idx = Array.from({ length: max }, (_, i) => Math.round((i * (keys.length - 1)) / (max - 1)));
    keys = idx.map((i) => keys[i]!);
    values = idx.map((i) => values[i]!);
  }
  if (cls.kind === "band" || keys.length < 2) {
    const n = Math.max(1, keys.length);
    return { keys, pos: keys.map((_, i) => (n === 1 ? 0.5 : i / (n - 1))), kind: "band", domain: null, keyOf: raw };
  }
  const lo = values[0]!;
  const hi = values[values.length - 1]!;
  return { keys, pos: values.map((v) => (v - lo) / (hi - lo || 1)), kind: cls.kind, domain: [lo, hi], keyOf: raw };
}

export function drawOrderedXAxis(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  model: OrderedModel,
  plot: PlotRect,
) {
  const pw = plot.right - plot.left;
  if (model.kind === "band" || !model.domain) {
    const centers = model.pos.map((p) => plot.left + p * pw);
    drawBandAxisX(ctx, model.keys, centers, pw / Math.max(1, model.keys.length), env.w, env.h, plot, env.look, "ordered");
    return;
  }
  const [lo, hi] = model.domain;
  const count = Math.max(2, Math.min(7, Math.floor(pw / 70)));
  let items: { x: number; label: string }[];
  if (model.kind === "time") {
    const tt = timeTicks(lo, hi, count);
    items = tt.ticks.map((t) => ({ x: plot.left + ((t - lo) / (hi - lo || 1)) * pw, label: tt.format(t) }));
  } else {
    const nt = niceTicks(lo, hi, count, false);
    items = nt.ticks.map((v) => ({ x: plot.left + ((v - lo) / (hi - lo || 1)) * pw, label: formatAxisValue(v, nt.step) }));
  }
  drawPositionedLabelsX(ctx, items, env.w, env.h, plot, env.look);
}

