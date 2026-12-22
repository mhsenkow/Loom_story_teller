// =================================================================
// Loom — Shared helpers for art (pictorial) odd charts
// =================================================================
// Deterministic data shaping + a placeholder painter for the art kinds.
// Procedural textures MUST use `artRandom` (seeded) — never Math.random —
// so paint digests in chartDefinitions.test stay stable.
// =================================================================
import { aggregateAxisTitle, formatAxisValue } from "../../chartAxes";
import { withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import type { YAggregateOption } from "../../recs/types";
import { groupSum, toNum } from "../../oddChartsRec";
import { basePlot, drawPanelLegend, fieldName, firstRowIndex, hitRect, legendEntriesFor, oddFont, orderedKeys, type OddEnv } from "../oddShared";

/** Mulberry32 — seeded PRNG in [0, 1). Same seed → same texture every paint. */
export function artRandom(seed: number | string): () => number {
  let a = typeof seed === "number" ? seed >>> 0 : hashString(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Aggregate used by categorical art kinds: Encoding aggregate, else sum (count without a measure). */
export function artAggregate(env: OddEnv, yi: number): YAggregateOption {
  return env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
}

/** Top-N cap: Encoding Top N when set (clamped to [lo, hi]), else `fallback`. */
export function artCap(env: OddEnv, fallback: number, lo = 2, hi = 60): number {
  const n = env.opts.topN;
  return n != null && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback;
}

/**
 * Per-category totals, largest first, positive and finite only, capped.
 * `label` is the raw category string (use it for hit `match`).
 */
export function artCategoryTotals(
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  cap: number,
): { label: string; value: number }[] {
  if (xi < 0) return [];
  return groupSum(rows, xi, yi, artAggregate(env, yi))
    .filter(([k, v]) => k !== "null" && k !== "undefined" && k !== "" && Number.isFinite(v) && v > 0)
    .slice(0, Math.max(1, cap))
    .map(([label, value]) => ({ label, value }));
}

/**
 * Ordered series for time / order kinds (tree rings, ink wash): one point per
 * X key in time / numeric / source order, aggregated (mean by default).
 */
export function artOrderedSeries(
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  max = 400,
): { key: string; pos: number; value: number }[] {
  if (xi < 0 || yi < 0) return [];
  const model = orderedKeys(rows, xi, max, true);
  const how: YAggregateOption = env.opts.yAggregate ?? "mean";
  const vals = new Map<string, number[]>();
  for (const r of rows) {
    const k = model.keyOf(r);
    const v = toNum(r[yi]);
    if (!k || !Number.isFinite(v)) continue;
    const arr = vals.get(k);
    if (arr) arr.push(v);
    else vals.set(k, [v]);
  }
  const out: { key: string; pos: number; value: number }[] = [];
  model.keys.forEach((key, i) => {
    const vs = vals.get(key);
    if (!vs?.length) return;
    const value = aggregate(vs, how);
    if (Number.isFinite(value)) out.push({ key, pos: model.pos[i]!, value });
  });
  return out;
}

function aggregate(vs: number[], how: YAggregateOption): number {
  if (how === "count") return vs.length;
  if (how === "sum") return vs.reduce((a, b) => a + b, 0);
  // reduce, not spread: Math.min(...vs) throws RangeError on very large groups.
  if (how === "min") return vs.reduce((a, b) => (b < a ? b : a), Infinity);
  if (how === "max") return vs.reduce((a, b) => (b > a ? b : a), -Infinity);
  if (how === "median") {
    const s = [...vs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  }
  return vs.reduce((a, b) => a + b, 0) / vs.length;
}

/** Value label for tooltips / captions (never NaN / Infinity). */
export function artValueLabel(v: number): string {
  return Number.isFinite(v) ? formatAxisValue(v) : "";
}

/** Tooltip column title for an aggregated measure (e.g. "Sum of sales"). */
export function artMeasureTitle(env: OddEnv, yi: number): string {
  return aggregateAxisTitle(artAggregate(env, yi), fieldName(env, yi) || null);
}

/**
 * STUB painter shared by the scaffolded art kinds: labeled bars of the given
 * items plus a caption naming the art kind. Builders replace calls to this
 * with the real drawing. Registers one hitRect per bar.
 */
export function drawArtPlaceholder(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  rows: unknown[][],
  xi: number,
  yi: number,
  items: { label: string; value: number }[],
  caption: string,
): void {
  const plot = basePlot(env);
  const { ink, mini } = env;
  const capH = mini ? 0 : 22;
  const top = plot.top + capH;
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - top - (mini ? 0 : 18));
  const n = Math.max(1, items.length);
  const slot = pw / n;
  const vmax = Math.max(1e-9, ...items.map((d) => Math.abs(d.value)));
  // Frame
  ctx.strokeStyle = withAlpha(ink.border, 0.8);
  ctx.lineWidth = 1;
  ctx.strokeRect(plot.left + 0.5, plot.top + 0.5, Math.max(1, pw - 1), Math.max(1, plot.bottom - plot.top - 1));
  if (!mini) {
    ctx.fillStyle = ink.muted;
    ctx.font = oddFont(env, 12, 600);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(fitTextEllipsis(ctx, caption, pw - 12), plot.left + 6, plot.top + 4);
  }
  items.forEach((d, i) => {
    const bh = Math.max(1, (Math.abs(d.value) / vmax) * ph);
    const x = plot.left + i * slot + slot * 0.15;
    const bw = Math.max(1, slot * 0.7);
    const y = top + ph - bh;
    ctx.globalAlpha = Math.max(0.7, env.alpha);
    ctx.fillStyle = env.colors[i % env.colors.length]!;
    ctx.fillRect(x, y, bw, bh);
    ctx.globalAlpha = 1;
    hitRect(env, x, y, bw, bh, [[xi, d.label]], firstRowIndex(rows, xi, d.label), {
      columns: [fieldName(env, xi), artMeasureTitle(env, yi)],
      row: [d.label, d.value],
    });
    if (!mini && slot > 28) {
      ctx.fillStyle = ink.text;
      ctx.font = oddFont(env, 11);
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fitTextEllipsis(ctx, d.label, slot - 4), x + bw / 2, top + ph + 3);
    }
  });
}

/**
 * Color-field legend panel (no-op on minis, when ci < 0, or Visual → Legend = none).
 * Kinds whose catalog entry advertises the "legend" capability MUST call this
 * (or drawPanelLegend directly) — chartParameterEffects asserts legend changes paint.
 */
export function drawArtLegend(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  rows: unknown[][],
  ci: number,
  corner: "top-right" | "top-left" | "bottom-right" | "bottom-left" = "top-right",
): void {
  if (ci < 0) return;
  drawPanelLegend(ctx, env, legendEntriesFor(rows, ci, env.colors), fieldName(env, ci), basePlot(env), corner);
}
