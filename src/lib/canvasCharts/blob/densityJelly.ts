// =================================================================
// Loom — Density jelly (blob chart)
// =================================================================
// Two numeric fields → 2-D Gaussian KDE (Scott bandwidth per axis, in px)
// → highest-density-region iso-contours at the levels that hold the densest
// 75% / 50% / 25% of points → stacked translucent gummy slabs: each tier a
// smooth blob with a darker extruded side wall, a lit gradient top face, an
// inner rim light / shade, a specular gloss and (full size) seeded sugar
// bubbles. An optional color field gives one jelly per group, overlaid.
//
// Truthfulness: each tier's top face sits exactly on its true contour (the
// extrusion only extends *below* it), and the tier's region holds ≈ q of its
// group's points — measured and reported in hover (share inside) and tested.
// Faint dots show every point; axes stay present (plot gutter from oddRender).
//
// Encoding: xi = numeric X, yi = numeric Y, ci = jelly group, si unused.
// Procedural texture uses artRandom (seeded) — never Math.random.
// =================================================================
import { formatDataValue, niceTicks } from "../../chartAxes";
import { categoryIndex, inkHighlight, inkShadow, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { drawAxisFieldLabels, drawAxisFrame, drawChartTicks } from "../../chartLooks";
import { toNum } from "../../oddChartsRec";
import { basePlot, fieldName, hitCircle, oddFont, type OddEnv } from "../oddShared";
import {
  artRandom,
  closedSplinePoints,
  drawArtLegend,
  gridValueAt,
  hashString,
  kde2dGrid,
  marchingSquares,
  pointInPolygon,
  polygonBBox,
  polygonLabelPoint,
  polygonSignedArea,
  resampleClosed,
  scottBandwidth,
  type Pt,
  type Rect,
  type ScalarGrid,
} from "./blobShared";

/** HDR tiers, outer → inner: the region holding the densest q of points. */
export const JELLY_QUANTILES = [0.75, 0.5, 0.25] as const;
/** Max groups that get their own jelly (largest by point count); the rest stay as dots. */
export const JELLY_MAX_GROUPS = 6;
/** A group needs this many points for a meaningful density. */
export const JELLY_MIN_POINTS = 5;
/** KDE sample cap (deterministic stride subsample beyond it; noted in the chart). */
const KDE_POINT_CAP = 3000;
const DOT_CAP_FULL = 4000;
const DOT_CAP_MINI = 300;
const POINT_HIT_CAP = 1500;

// Material constants (mixed with palette / theme ink, never used raw as UI color).
const GLOSS_WHITE = "#ffffff";
const SUGAR_WHITE = "#fffaf0";

// ---- layout (pure, testable) ---------------------------------------------------

export interface JellyLoop {
  /** Smoothed closed loop (what is drawn and hit-tested). */
  points: Pt[];
  hole: boolean;
}

export interface JellyTier {
  /** Target share of points inside (0.25 = densest quarter). */
  q: number;
  /** Density threshold. */
  level: number;
  loops: JellyLoop[];
  /** Signed area of the raw iso-region (outer minus holes), px². */
  area: number;
  /** Measured share of the group's points whose density ≥ level. */
  share: number;
}

export interface JellyShape {
  tiers: JellyTier[];
  /** Highest-density grid point. */
  peak: Pt;
  hx: number;
  hy: number;
  grid: ScalarGrid;
}

function gridCell(rect: Rect, mini: boolean): number {
  const span = Math.min(rect.right - rect.left, rect.bottom - rect.top);
  return mini ? Math.max(4, Math.min(10, span / 22)) : Math.max(3.5, Math.min(8, span / 75));
}

/** Deterministic stride subsample (keeps first/last, evenly spaced). */
function strideSample<T>(arr: T[], cap: number): T[] {
  if (arr.length <= cap) return arr;
  const out: T[] = [];
  const step = arr.length / cap;
  for (let k = 0; k < cap; k++) out.push(arr[Math.floor(k * step)]!);
  return out;
}

/**
 * KDE + HDR tiers for one cloud of pixel-space points inside `rect`.
 * Returns null when there are too few points.
 */
export function jellyShape(points: Pt[], rect: Rect, mini = false): JellyShape | null {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 3) return null;
  const cell = gridCell(rect, mini);
  const w = rect.right - rect.left;
  const h = rect.bottom - rect.top;
  const sample = strideSample(pts, KDE_POINT_CAP);
  const clampBw = (bw: number, span: number) => {
    const lo = cell * 1.4;
    const hi = Math.max(lo, span * 0.22);
    return Number.isFinite(bw) && bw > 0 ? Math.max(lo, Math.min(hi, bw)) : Math.max(lo, span * 0.06);
  };
  const hx = clampBw(scottBandwidth(sample.map((p) => p.x)), w);
  const hy = clampBw(scottBandwidth(sample.map((p) => p.y)), h);
  const grid = kde2dGrid(sample, rect, cell, hx, hy);
  let peakV = -Infinity;
  let peakI = 0;
  grid.values.forEach((v, i) => {
    if (v > peakV) {
      peakV = v;
      peakI = i;
    }
  });
  if (!(peakV > 0)) return null;
  const peak = { x: grid.x0 + (peakI % grid.nx) * grid.cell, y: grid.y0 + Math.floor(peakI / grid.nx) * grid.cell };
  // Densities at every point (all points, not just the sample) → HDR levels.
  const dens = pts.map((p) => gridValueAt(grid, p.x, p.y)).sort((a, b) => b - a);
  const spacing = mini ? 8 : 6;
  const tiers: JellyTier[] = [];
  let prevLevel = 0;
  for (const q of JELLY_QUANTILES) {
    let level = dens[Math.min(dens.length - 1, Math.max(0, Math.ceil(q * dens.length) - 1))]!;
    // Nested and strictly below the peak, so every tier draws something.
    level = Math.min(Math.max(level, prevLevel * 1.0001), peakV * 0.985);
    if (!(level > 0)) level = peakV * (1 - q);
    prevLevel = level;
    const raw = marchingSquares(grid, level);
    let area = 0;
    const loops: JellyLoop[] = [];
    for (const c of raw) {
      area += c.hole ? -c.area : c.area;
      if (c.area < cell * cell * 0.6 && !c.hole) continue;
      const smooth = c.points.length > 6 ? closedSplinePoints(resampleClosed(c.points, spacing), 3) : c.points;
      loops.push({ points: smooth, hole: c.hole });
    }
    let inside = 0;
    for (const d of dens) if (d >= level) inside++;
    tiers.push({ q, level, loops, area: Math.max(0, area), share: inside / dens.length });
  }
  return { tiers, peak, hx, hy, grid };
}

/** Even-odd containment over a tier's loops. */
export function insideTier(tier: JellyTier, p: Pt): boolean {
  let inside = false;
  for (const l of tier.loops) if (pointInPolygon(p, l.points)) inside = !inside;
  return inside;
}

// ---- memo ------------------------------------------------------------------------

type GroupModel = {
  key: string;
  label: string;
  colorIndex: number;
  /** Point indices into the drawable point list. */
  members: number[];
  shape: JellyShape | null;
  /** The pooled all-points jelly. */
  pool?: boolean;
};

type Model = { groups: GroupModel[]; pooled: boolean };

const MEMO = new Map<number, Model>();
const MEMO_MAX = 8;

function numHash(nums: number[], seed: number): number {
  let h = seed >>> 0 || 2166136261;
  for (const v of nums) {
    h ^= Math.round(v * 8) | 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// ---- paint helpers ------------------------------------------------------------------

function traceLoops(ctx: CanvasRenderingContext2D, loops: JellyLoop[], dx = 0, dy = 0): void {
  for (const l of loops) {
    const p = l.points;
    if (p.length < 3) continue;
    ctx.moveTo(p[0]!.x + dx, p[0]!.y + dy);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i]!.x + dx, p[i]!.y + dy);
    ctx.closePath();
  }
}

function loopsBBox(loops: JellyLoop[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of loops) {
    if (l.hole) continue;
    const b = polygonBBox(l.points);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return Number.isFinite(x0) && x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

const TIER_NAMES: Record<number, string> = { 0.75: "densest 75%", 0.5: "densest 50%", 0.25: "densest 25%" };
function tierName(q: number): string {
  return TIER_NAMES[q] ?? `densest ${Math.round(q * 100)}%`;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/** Paint one tier as a gummy slab: drop shadow (base tier), wall, lit top, rim, gloss. */
function paintSlab(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  tier: JellyTier,
  k: number,
  base: string,
  thick: number,
  seed: number,
  /** 1 = a lone jelly; lower when several overlap so the ones beneath show through. */
  gel = 1,
  inner?: JellyTier,
): void {
  if (!tier.loops.length) return;
  const bb = loopsBBox(tier.loops);
  if (!bb) return;
  const { ink, mini } = env;
  const alpha = Math.max(0.05, Math.min(1, env.alpha));
  const shade = inkShadow(ink);
  const hi = inkHighlight(ink);
  // Outer tiers paler (more bg), inner tiers saturated — a gummy core.
  const top = mixColor(base, ink.bg, [0.34, 0.18, 0.02][k] ?? 0);
  const wall = mixColor(mixColor(base, shade, ink.light ? 0.38 : 0.3), ink.bg, [0.2, 0.08, 0][k] ?? 0);

  // Contact shadow under the whole jelly.
  if (k === 0 && !mini) {
    ctx.save();
    ctx.globalAlpha = alpha * (ink.light ? 0.28 : 0.55);
    ctx.shadowColor = withAlpha(shade, ink.light ? 0.5 : 0.8);
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = thick + 4;
    ctx.fillStyle = withAlpha(shade, 0.35);
    ctx.beginPath();
    traceLoops(ctx, tier.loops, 0, thick * 0.6);
    ctx.fill("evenodd");
    ctx.restore();
  }

  // Side wall: the slab extruded downward (top face stays on the true contour).
  // Clipped to *outside* the face so only the visible skirt paints, and all
  // offset copies go in one nonzero path so translucent walls never double up.
  ctx.save();
  ctx.beginPath();
  ctx.rect(bb.x - 4, bb.y - 4, bb.w + 8, bb.h + thick + 8);
  traceLoops(ctx, tier.loops);
  ctx.clip("evenodd");
  ctx.globalAlpha = Math.min(1, alpha * 0.95 + 0.05) * (0.5 + 0.5 * gel);
  const steps = Math.max(1, Math.ceil(thick / 1.2));
  const wg = ctx.createLinearGradient(0, bb.y + bb.h * 0.5, 0, bb.y + bb.h + thick);
  wg.addColorStop(0, mixColor(wall, hi, 0.08));
  wg.addColorStop(1, mixColor(wall, shade, 0.22));
  ctx.fillStyle = wg;
  ctx.beginPath();
  for (let s = 1; s <= steps; s++) traceLoops(ctx, tier.loops, 0, (thick * s) / steps);
  ctx.fill("nonzero");
  ctx.restore();

  // Top face: vertical light gradient across the tier's bbox.
  ctx.save();
  ctx.globalAlpha = alpha * (0.8 + 0.08 * k) * (0.6 + 0.4 * gel);
  const g = ctx.createLinearGradient(bb.x, bb.y, bb.x + bb.w * 0.35, bb.y + bb.h);
  g.addColorStop(0, mixColor(top, hi, 0.35));
  g.addColorStop(0.55, top);
  g.addColorStop(1, mixColor(top, shade, 0.12));
  ctx.fillStyle = g;
  ctx.beginPath();
  traceLoops(ctx, tier.loops);
  // Only the ring outside the next tier: each pixel gets one face per jelly.
  if (inner?.loops.length) traceLoops(ctx, inner.loops);
  ctx.fill("evenodd");

  // Inner rim light / shade (clipped to the face): lit upper-left, shaded lower-right.
  ctx.beginPath();
  traceLoops(ctx, tier.loops);
  ctx.clip("evenodd");
  if (!mini) {
    ctx.lineJoin = "round";
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = withAlpha(GLOSS_WHITE, ink.light ? 0.75 : 0.45);
    ctx.lineWidth = 3;
    ctx.beginPath();
    traceLoops(ctx, tier.loops, 2, 2.6);
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = withAlpha(shade, 0.6);
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    traceLoops(ctx, tier.loops, -2.2, -2.8);
    ctx.stroke();
  }
  // Specular gloss near the upper-left of the tier.
  const rnd = artRandom(seed);
  const gx = bb.x + bb.w * (0.28 + rnd() * 0.12);
  const gy = bb.y + bb.h * (0.22 + rnd() * 0.1);
  const gr = Math.max(4, Math.min(bb.w, bb.h) * 0.42);
  const spec = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
  spec.addColorStop(0, withAlpha(GLOSS_WHITE, ink.light ? 0.55 : 0.32));
  spec.addColorStop(0.45, withAlpha(GLOSS_WHITE, ink.light ? 0.16 : 0.08));
  spec.addColorStop(1, withAlpha(GLOSS_WHITE, 0));
  ctx.globalAlpha = alpha;
  ctx.fillStyle = spec;
  ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);

  // Sugar bubbles suspended in the gel (seeded, full size only).
  if (!mini) {
    const count = Math.min(26, Math.floor((bb.w * bb.h) / 1400));
    for (let i = 0; i < count; i++) {
      const p = { x: bb.x + rnd() * bb.w, y: bb.y + rnd() * bb.h };
      const r = 0.7 + rnd() * rnd() * 2.6;
      if (!insideTier(tier, p)) continue;
      ctx.globalAlpha = alpha * (0.25 + rnd() * 0.35);
      ctx.fillStyle = withAlpha(mixColor(SUGAR_WHITE, top, 0.25), 0.8);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = withAlpha(GLOSS_WHITE, 0.9);
      ctx.beginPath();
      ctx.arc(p.x - r * 0.35, p.y - r * 0.35, Math.max(0.35, r * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Crisp contour edge so tiers read as levels, plus a lit lip on the top edge.
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha + 0.1);
  ctx.strokeStyle = withAlpha(mixColor(base, shade, ink.light ? 0.45 : 0.15), mini ? 0.5 : 0.7);
  ctx.lineWidth = mini ? 0.6 : 0.9;
  ctx.beginPath();
  traceLoops(ctx, tier.loops);
  ctx.stroke();
  if (!mini) {
    ctx.strokeStyle = withAlpha(mixColor(top, hi, 0.6), ink.light ? 0.5 : 0.35);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    traceLoops(ctx, tier.loops, 0, -0.9);
    ctx.stroke();
  }
  ctx.restore();
}

/** Name tag floating above `tagY`, with a leader to the anchor (x, y). */
function drawTag(ctx: CanvasRenderingContext2D, env: OddEnv, text: string, x: number, y: number, tagY: number, color: string, plot: Rect): void {
  ctx.save();
  ctx.font = oddFont(env, 10, 600);
  const label = fitTextEllipsis(ctx, text, 140);
  const tw = ctx.measureText(label).width;
  const bw = tw + 16;
  const bh = 18;
  const bx = Math.max(plot.left + 2, Math.min(plot.right - bw - 2, x - bw / 2));
  const by = Math.max(plot.top + 2, Math.min(plot.bottom - bh - 2, Math.min(y - 8, tagY) - bh - 6));
  ctx.strokeStyle = withAlpha(env.ink.text, 0.45);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(Math.max(bx + 4, Math.min(bx + bw - 4, x)), by + bh);
  ctx.stroke();
  ctx.fillStyle = withAlpha(env.ink.bg, 0.88);
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(bx + 7, by + bh / 2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = env.ink.text;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, bx + 12, by + bh / 2 + 0.5);
  ctx.restore();
}

/** Stacked-slab key explaining the tiers (top-left, opposite the color legend). */
function drawTierKey(ctx: CanvasRenderingContext2D, env: OddEnv, plot: Rect, base: string, compact: boolean): { h: number } {
  const { ink } = env;
  ctx.save();
  ctx.font = oddFont(env, 10);
  const lines = JELLY_QUANTILES.map((q) => `${q === 0.25 ? "core: " : ""}${tierName(q)} of points`);
  if (compact) {
    const text = `Layers hold the densest 75% · 50% · 25% of points`;
    const fitted = fitTextEllipsis(ctx, text, plot.right - plot.left - 16);
    const tw = ctx.measureText(fitted).width;
    ctx.fillStyle = withAlpha(ink.bg, 0.82);
    ctx.fillRect(plot.left + 6, plot.top + 6, tw + 12, 18);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fitted, plot.left + 12, plot.top + 15);
    ctx.restore();
    return { h: 22 };
  }
  const lineH = 19;
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
  ctx.font = oddFont(env, 10, 600);
  const title = "Jelly layers";
  const w = Math.min(plot.right - plot.left - 12, Math.ceil(Math.max(tw, ctx.measureText(title).width) + 44));
  const h = lineH * (lines.length + 1) + 8;
  const x = plot.left + 6;
  const y = plot.top + 6;
  ctx.fillStyle = withAlpha(ink.bg, 0.86);
  ctx.strokeStyle = withAlpha(ink.border, 0.9);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink.text;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(fitTextEllipsis(ctx, title, w - 16), x + 8, y + 4 + lineH / 2);
  ctx.font = oddFont(env, 10);
  const shade = inkShadow(ink);
  JELLY_QUANTILES.forEach((q, k) => {
    const cy = y + 4 + lineH * (k + 1.5);
    const sw = 20 - k * 4;
    const sx = x + 8 + (20 - sw) / 2;
    const top = mixColor(base, ink.bg, [0.42, 0.22, 0.04][k] ?? 0);
    ctx.fillStyle = mixColor(base, shade, ink.light ? 0.38 : 0.55);
    ctx.beginPath();
    ctx.roundRect(sx, cy - 4, sw, 10, 4);
    ctx.fill();
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.roundRect(sx, cy - 6, sw, 9, 4);
    ctx.fill();
    ctx.fillStyle = ink.muted;
    ctx.fillText(fitTextEllipsis(ctx, lines[k]!, w - 44), x + 34, cy);
  });
  ctx.restore();
  return { h: h + 4 };
}

// ---- drawer ---------------------------------------------------------------------------

export function drawDensityJelly(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Density jelly needs numeric X and Y columns";
  const { mini, ink } = env;
  const all = rows
    .map((r, i) => ({ x: toNum(r?.[xi]), y: toNum(r?.[yi]), i }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const skipped = rows.length - all.length;
  if (all.length < 3) return "Density jelly needs at least 3 rows with numeric X and Y";
  const plot = basePlot(env);
  if (!(plot.right - plot.left > 8) || !(plot.bottom - plot.top > 8)) return;

  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const p of all) {
    if (p.x < xMin) xMin = p.x;
    if (p.x > xMax) xMax = p.x;
    if (p.y < yMin) yMin = p.y;
    if (p.y > yMax) yMax = p.y;
  }
  const xs = niceTicks(xMin, xMax, 5, true);
  const ys = niceTicks(yMin, yMax, 5, true);
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const sy = (v: number) => plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * (plot.bottom - plot.top);
  const px: Pt[] = all.map((p) => ({ x: sx(p.x), y: sy(p.y) }));

  // ---- groups (memoized per data + size) ----
  const gIdx = ci >= 0 ? categoryIndex(rows, ci) : null;
  const keyOf = (rowIndex: number) => (ci >= 0 ? String(rows[rowIndex]?.[ci] ?? "") : "");
  const memoKey = numHash(
    [plot.left, plot.top, plot.right, plot.bottom, mini ? 1 : 0, ci, ...px.flatMap((p) => [p.x, p.y])],
    gIdx ? hashString([...gIdx.keys()].join("\u0001") + all.map((p) => keyOf(p.i)).join("\u0001")) : 7,
  );
  let model = MEMO.get(memoKey);
  if (!model) {
    const byKey = new Map<string, number[]>();
    all.forEach((p, k) => {
      const key = keyOf(p.i);
      const list = byKey.get(key);
      if (list) list.push(k);
      else byKey.set(key, [k]);
    });
    let groups: GroupModel[] = [...byKey.entries()]
      .map(([key, members]) => ({ key, label: key, colorIndex: gIdx ? (gIdx.get(key) ?? 0) : 0, members, shape: null as JellyShape | null }))
      .sort((a, b) => b.members.length - a.members.length || a.colorIndex - b.colorIndex);
    let pooled = false;
    const eligible = groups.filter((g) => g.members.length >= JELLY_MIN_POINTS).slice(0, JELLY_MAX_GROUPS);
    if (ci >= 0 && eligible.length) {
      for (const g of eligible) g.shape = jellyShape(g.members.map((k) => px[k]!), plot, mini);
    } else {
      // No color field, or every group too small: one pooled jelly of all points.
      pooled = ci >= 0;
      const pool: GroupModel = { key: "", label: "All points", colorIndex: 0, members: all.map((_, k) => k), shape: null, pool: true };
      pool.shape = jellyShape(px, plot, mini);
      groups = ci >= 0 ? [pool, ...groups] : [pool];
    }
    model = { groups, pooled };
    if (MEMO.size >= MEMO_MAX) MEMO.delete(MEMO.keys().next().value!);
    MEMO.set(memoKey, model);
  }
  const { groups, pooled } = model;
  const jellies = groups.filter((g) => g.shape);
  const colorOf = (g: GroupModel) => (ci >= 0 && !g.pool ? env.colors[g.colorIndex % env.colors.length]! : env.single);
  const thick = mini ? 2 : Math.max(3, Math.min(7, (plot.bottom - plot.top) / 70));

  // ---- jelly slabs ----
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.right - plot.left, plot.bottom - plot.top);
  ctx.clip();
  // Biggest jelly at the bottom so smaller ones sit on top.
  const outerArea = (g: GroupModel) => g.shape?.tiers[0]?.area ?? 0;
  // Jellies that overlap another go translucent so the ones beneath show through.
  const boxes = new Map(jellies.map((g) => [g, loopsBBox(g.shape!.tiers[0]!.loops)]));
  const overlaps = (g: GroupModel) => {
    const a = boxes.get(g);
    if (!a) return false;
    for (const [o, b] of boxes) {
      if (o === g || !b) continue;
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return true;
    }
    return false;
  };
  for (const g of [...jellies].sort((a, b) => outerArea(b) - outerArea(a) || a.colorIndex - b.colorIndex)) {
    const base = colorOf(g);
    const seed = hashString(`jelly:${g.label}`);
    const tiers = g.shape!.tiers;
    const gel = overlaps(g) ? 0.55 : 1;
    tiers.forEach((t, k) => paintSlab(ctx, env, t, k, base, thick * (k === 0 ? 1.25 : 1), seed + k * 7919, gel, tiers[k + 1]));
  }

  // ---- faint data points (tier-aware hover) ----
  const dotCap = mini ? DOT_CAP_MINI : DOT_CAP_FULL;
  const dots = strideSample(all.map((p, k) => ({ p, k })), dotCap);
  const groupOfPoint = new Map<number, GroupModel>();
  for (const g of groups) if (!g.pool || ci < 0) for (const k of g.members) groupOfPoint.set(k, g);
  const pool = jellies.find((g) => g.pool);
  const dotR = mini ? 1.1 : all.length > 1500 ? 1.2 : 1.8;
  const xName = fieldName(env, xi);
  const yName = fieldName(env, yi);
  const cName = fieldName(env, ci);
  let pointHits = 0;
  for (const { p, k } of dots) {
    const g = groupOfPoint.get(k);
    const c = g ? colorOf(g) : env.single;
    const q = px[k]!;
    ctx.globalAlpha = Math.min(1, 0.25 + env.alpha * 0.45);
    ctx.fillStyle = mixColor(c, ink.text, ink.light ? 0.45 : 0.55);
    ctx.beginPath();
    ctx.arc(q.x, q.y, dotR, 0, Math.PI * 2);
    ctx.fill();
    if (pointHits >= POINT_HIT_CAP) continue;
    pointHits++;
    const shape = (g?.shape ?? pool?.shape) || null;
    let layer = "outside the densest 75%";
    if (shape) {
      const d = gridValueAt(shape.grid, q.x, q.y);
      for (const t of shape.tiers) if (d >= t.level) layer = `inside ${tierName(t.q)}`;
    }
    const row = rows[p.i]!;
    const match: [number, string][] = [[xi, String(row[xi] ?? "")], [yi, String(row[yi] ?? "")]];
    if (ci >= 0) match.push([ci, String(row[ci] ?? "")]);
    hitCircle(env, q.x, q.y, Math.max(3, dotR + 2), match, p.i, {
      columns: ci >= 0 ? [xName, yName, cName, "Jelly layer"] : [xName, yName, "Jelly layer"],
      row: ci >= 0 ? [p.x, p.y, String(row[ci] ?? ""), layer] : [p.x, p.y, layer],
    });
  }
  ctx.globalAlpha = 1;

  // ---- per-jelly core hit (density peak) + direct labels ----
  const legendHidden = env.opts.legendPosition === "none";
  for (const g of jellies) {
    const s = g.shape!;
    const core = s.tiers[s.tiers.length - 1]!;
    const outer = core.loops.filter((l) => !l.hole).sort((a, b) => Math.abs(polygonSignedArea(b.points)) - Math.abs(polygonSignedArea(a.points)))[0];
    const lp = outer ? polygonLabelPoint(outer.points, 8) : { ...s.peak, r: 6 };
    const match: [number, string][] = ci >= 0 && !g.pool ? [[ci, g.key]] : [];
    hitCircle(env, lp.x, lp.y, Math.max(6, lp.r), match, undefined, {
      columns: [ci >= 0 ? cName || "Group" : "Jelly", "Points", ...s.tiers.map((t) => `Share in ${tierName(t.q)}`), `Peak ${xName}`, `Peak ${yName}`],
      row: [
        g.label,
        g.members.length,
        ...s.tiers.map((t) => pct(t.share)),
        formatDataValue(xs.min + ((s.peak.x - plot.left) / (plot.right - plot.left || 1)) * (xs.max - xs.min)),
        formatDataValue(ys.min + ((plot.bottom - s.peak.y) / (plot.bottom - plot.top || 1)) * (ys.max - ys.min)),
      ],
    });
    if (!mini && ci >= 0 && !g.pool && (legendHidden || jellies.length > 1 || pooled)) {
      ctx.save();
      ctx.globalAlpha = 1;
      const coreBox = loopsBBox(core.loops);
      drawTag(ctx, env, g.label, lp.x, lp.y, coreBox ? coreBox.y : lp.y, colorOf(g), plot);
      ctx.restore();
    }
  }
  ctx.restore();

  if (mini) return;

  // ---- axes ----
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, ys.min, ys.max, env.w, env.h, plot, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, xName, yName, env.look);

  // ---- keys ----
  const keyBase = jellies.length === 1 ? colorOf(jellies[0]!) : mixColor(env.single, ink.muted, 0.35);
  drawTierKey(ctx, env, plot, keyBase, legendHidden);
  drawArtLegend(ctx, env, rows, ci);

  // ---- notes (never drop silently) ----
  const notes: string[] = [];
  if (skipped > 0) notes.push(`${skipped} row${skipped === 1 ? "" : "s"} without numeric X/Y skipped`);
  if (ci >= 0) {
    const dotsOnly = groups.filter((g) => !g.shape && !g.pool);
    if (pooled) notes.push(`groups too small for their own jelly — one jelly of all ${all.length} points`);
    else if (dotsOnly.length) {
      const names = dotsOnly.slice(0, 3).map((g) => g.label).join(", ");
      notes.push(`${dotsOnly.length} group${dotsOnly.length === 1 ? "" : "s"} shown as dots only (${names}${dotsOnly.length > 3 ? ", …" : ""}; < ${JELLY_MIN_POINTS} points or past top ${JELLY_MAX_GROUPS})`);
    }
  }
  if (all.length > KDE_POINT_CAP) notes.push(`density from ${KDE_POINT_CAP.toLocaleString("en-US")} evenly sampled of ${all.length.toLocaleString("en-US")} points`);
  if (all.length > DOT_CAP_FULL) notes.push(`${DOT_CAP_FULL.toLocaleString("en-US")} of ${all.length.toLocaleString("en-US")} points drawn as dots`);
  if (notes.length) {
    ctx.save();
    ctx.font = oddFont(env, 10);
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    const maxW = plot.right - plot.left - 16;
    notes.forEach((n, i) => {
      const t = fitTextEllipsis(ctx, n, maxW);
      const y = plot.bottom - 6 - (notes.length - 1 - i) * 15;
      ctx.fillStyle = withAlpha(ink.bg, 0.8);
      ctx.fillRect(plot.left + 6, y - 14, ctx.measureText(t).width + 8, 15);
      ctx.fillStyle = ink.muted;
      ctx.fillText(t, plot.left + 10, y);
    });
    ctx.restore();
  }
}
