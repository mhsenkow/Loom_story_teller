// =================================================================
// Loom — Goo clusters (blob chart)
// =================================================================
// Metaballs. Every X category is a glossy jelly blob; categories that share a
// Color-field group are packed together and fuse into one gooey mass (implicit
// surface Σ r²/d², iso-contour at a fixed threshold of 1, traced by marching
// squares and smoothed with a closed Catmull-Rom spline). Without a Color
// field every blob joins one mass and gets its own palette color.
//
// Truthful: the AREA of each blob's own share of the fused mass (the samples
// where its field term dominates) is proportional to its aggregated value.
// Fusing inflates area, so every ball radius is calibrated (a few fixed
// multiplicative passes) until its own region matches the target area; the
// worst residual is printed in the footer. Hovering a blob rings its exact
// true-area circle (hitCircle at the area-true radius).
//
// Encoding: xi = blob category, yi = area measure (env.opts.yAggregate; count
// when -1), ci = fuse group (also color), si unused.
// Deterministic: seeded force layouts (fixed iteration counts) and seeded
// texture (artRandom); layouts are memoized per (data, size).
// =================================================================
import { dodgeLabels, inkOn, inkShadow, mixColor, relativeLuminance, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum } from "../../oddChartsRec";
import { basePlot, cardLabelBudget, cardLabelPx, fieldName, hitCircle, layoutFooter, oddFont, plotAboveFooter, type OddEnv } from "../oddShared";
import {
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  artValueLabel,
  blobCategoryItems,
  drawArtLegend,
  fitCirclesInto,
  forceLayout,
  hashString,
  marchingSquares,
  polygonLabelPoint,
  traceSmoothPolygon,
  type BlobItem,
  type IsoContour,
  type Pt,
  type Rect,
  type ScalarGrid,
  fontPx,
} from "./blobShared";

// ---- Artistic material constants (mixed with the palette, not UI colors) ----
/** Specular / gloss tone. */
const GLOSS = "#fffdf6";
/** Deep plum the jelly shades toward in its thick parts. */
const JELLY_DEEP = "#1d1033";
/** Field threshold of the iso-surface (a lone ball is exactly its circle). */
const THRESHOLD = 1;
/** Balls farther than REACH radii contribute nothing (keeps the field local). */
const REACH = 5;

// ---- Layout model -----------------------------------------------------------

export interface GooBall {
  /** Index into the input items. */
  index: number;
  x: number;
  y: number;
  /** Area-true radius: π·trueR² = unitArea·value (hover ring, target area). */
  trueR: number;
  /** Calibrated metaball radius (smaller: fusing inflates). */
  r: number;
  /** Own region of the fused mass (marching-squares loops, holes negative). */
  region: IsoContour[];
  /** Measured own area (px²) of `region`. */
  area: number;
  /** π·trueR². */
  target: number;
}

export interface GooMass {
  key: string;
  /** Indices into `balls`. */
  balls: number[];
  /** Silhouette loops of the fused mass (fill "evenodd"). */
  contours: IsoContour[];
  cx: number;
  cy: number;
  /** Bottom of the mass (px). */
  bottom: number;
}

export interface GooLayout {
  balls: GooBall[];
  masses: GooMass[];
  /** Largest relative |own area − target| / target over all balls. */
  maxError: number;
  /** px² per value unit. */
  unitArea: number;
}

type GroupGrid = {
  grid: ScalarGrid;
  owner: Int16Array;
  best: Float64Array;
  second: Float64Array;
};

/**
 * Field, dominant ball and runner-up on a lattice over `rect`. Ball-major
 * accumulation: each ball only visits samples within REACH radii.
 */
function sampleGroup(balls: { x: number; y: number; r: number }[], rect: Rect, cell: number): GroupGrid {
  const nx = Math.max(2, Math.ceil((rect.right - rect.left) / cell) + 1);
  const ny = Math.max(2, Math.ceil((rect.bottom - rect.top) / cell) + 1);
  const n = nx * ny;
  const values = new Float64Array(n);
  const best = new Float64Array(n);
  const second = new Float64Array(n);
  const owner = new Int16Array(n).fill(-1);
  balls.forEach((b, k) => {
    if (!(b.r > 0)) return;
    const reach = b.r * REACH;
    const r2 = b.r * b.r;
    const i0 = Math.max(0, Math.floor((b.x - reach - rect.left) / cell));
    const i1 = Math.min(nx - 1, Math.ceil((b.x + reach - rect.left) / cell));
    const j0 = Math.max(0, Math.floor((b.y - reach - rect.top) / cell));
    const j1 = Math.min(ny - 1, Math.ceil((b.y + reach - rect.top) / cell));
    const reach2 = reach * reach;
    for (let j = j0; j <= j1; j++) {
      const dy = rect.top + j * cell - b.y;
      const rem = reach2 - dy * dy;
      if (rem < 0) continue;
      // Only the chord of the reach disc on this row (the d2 test below
      // still decides the boundary samples exactly).
      const half = Math.sqrt(rem);
      const ia = Math.max(i0, Math.floor((b.x - half - rect.left) / cell));
      const ib = Math.min(i1, Math.ceil((b.x + half - rect.left) / cell));
      const row = j * nx;
      for (let i = ia; i <= ib; i++) {
        const dx = rect.left + i * cell - b.x;
        const d2 = dx * dx + dy * dy;
        if (d2 > reach2) continue;
        const v = d2 < 1e-9 ? 1e9 : r2 / d2;
        const p = row + i;
        values[p] += v;
        if (v > best[p]!) {
          second[p] = best[p]!;
          best[p] = v;
          owner[p] = k;
        } else if (v > second[p]!) second[p] = v;
      }
    }
  });
  return { grid: { nx, ny, x0: rect.left, y0: rect.top, cell, values }, owner, best, second };
}

function ownAreas(g: GroupGrid, count: number): number[] {
  const out = new Array<number>(count).fill(0);
  const ca = g.grid.cell * g.grid.cell;
  const v = g.grid.values;
  for (let p = 0; p < v.length; p++) if (v[p]! >= THRESHOLD && g.owner[p]! >= 0) out[g.owner[p]!] += ca;
  return out;
}

function loopsArea(loops: IsoContour[]): number {
  let a = 0;
  for (const l of loops) a += l.hole ? -l.area : l.area;
  return Math.max(0, a);
}

/**
 * Grid bounding box (i0, j0, i1, j1) of every ball's own samples, in one pass
 * over the lattice (a per-ball scan was O(balls × grid)). i1 < 0 = empty.
 */
function ownerBoxes(g: GroupGrid, count: number): Int32Array {
  const { nx, ny, values } = g.grid;
  const box = new Int32Array(count * 4);
  for (let k = 0; k < count; k++) {
    box[k * 4] = nx;
    box[k * 4 + 1] = ny;
    box[k * 4 + 2] = -1;
    box[k * 4 + 3] = -1;
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const p = j * nx + i;
      const k = g.owner[p]!;
      if (k < 0 || k >= count || values[p]! < THRESHOLD) continue;
      const o = k * 4;
      if (i < box[o]!) box[o] = i;
      if (j < box[o + 1]!) box[o + 1] = j;
      if (i > box[o + 2]!) box[o + 2] = i;
      if (j > box[o + 3]!) box[o + 3] = j;
    }
  }
  return box;
}

/** Own region of ball k: field ≥ threshold AND ball k dominates. */
function ownRegion(g: GroupGrid, balls: { x: number; y: number; r: number }[], k: number, boxes: Int32Array): IsoContour[] {
  const { nx, ny, x0, y0, cell, values } = g.grid;
  let i0 = boxes[k * 4]!;
  let j0 = boxes[k * 4 + 1]!;
  let i1 = boxes[k * 4 + 2]!;
  let j1 = boxes[k * 4 + 3]!;
  if (i1 < 0) return [];
  i0 = Math.max(0, i0 - 1);
  j0 = Math.max(0, j0 - 1);
  i1 = Math.min(nx - 1, i1 + 1);
  j1 = Math.min(ny - 1, j1 + 1);
  const snx = i1 - i0 + 1;
  const sny = j1 - j0 + 1;
  const sub = new Float64Array(snx * sny);
  const b = balls[k]!;
  const r2 = b.r * b.r;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const p = j * nx + i;
      const dx = x0 + i * cell - b.x;
      const dy = y0 + j * cell - b.y;
      const d2 = dx * dx + dy * dy;
      const c = d2 < 1e-9 ? 1e9 : r2 / d2;
      const margin = g.owner[p] === k ? g.best[p]! - g.second[p]! : c - g.best[p]!;
      sub[(j - j0) * snx + (i - i0)] = Math.min(values[p]! - THRESHOLD, margin);
    }
  }
  return marchingSquares({ nx: snx, ny: sny, x0: x0 + i0 * cell, y0: y0 + j0 * cell, cell, values: sub }, 0);
}

/**
 * Gap between packed balls (local units). Small groups get a real gap so the
 * goo necks read. Large packs have fully enclosed balls whose own cell is
 * fixed by the packing (the field is saturated inside, so shrinking every
 * radius cannot shrink an interior cell). They overlap by ≈0.19·r: a hex cell
 * of spacing 1.81·r is a bit SMALLER than π·r², and calibration can always
 * grow an interior cell by taking area from the rim balls.
 */
function fusePadding(radii: number[]): number {
  if (radii.length < 8) return 11;
  const sorted = [...radii].sort((a, b) => a - b);
  return -0.095 * 2 * sorted[sorted.length >> 1]!;
}

const MEMO = new Map<string, GooLayout>();
/** Label anchor per (memoized) ball — polygonLabelPoint is the costliest paint step. */
const LABEL_POINTS = new WeakMap<GooBall, Pt & { r: number }>();
const MEMO_MAX = 24;

/**
 * Lay out goo blobs inside `rect`: per-group seeded packing, groups packed as
 * enclosing circles, uniform fit (areas stay proportional), then per-group
 * metaball calibration so each ball's own iso-region ≈ its true area.
 */
export function gooLayout(
  items: Pick<BlobItem, "label" | "value" | "group">[],
  rect: Rect,
  opts: { mini?: boolean; passes?: number } = {},
): GooLayout {
  const key = [
    rect.left.toFixed(1),
    rect.top.toFixed(1),
    rect.right.toFixed(1),
    rect.bottom.toFixed(1),
    opts.mini ? 1 : 0,
    opts.passes ?? "",
    hashString(items.map((d) => `${d.label}\u0001${d.value}\u0001${d.group ?? ""}`).join("\u0002")),
  ].join("|");
  const hit = MEMO.get(key);
  if (hit) return hit;
  const res = computeLayout(items, rect, opts);
  if (MEMO.size >= MEMO_MAX) MEMO.delete(MEMO.keys().next().value!);
  MEMO.set(key, res);
  return res;
}

function computeLayout(items: Pick<BlobItem, "label" | "value" | "group">[], rect: Rect, opts: { mini?: boolean; passes?: number }): GooLayout {
  const empty: GooLayout = { balls: [], masses: [], maxError: 0, unitArea: 0 };
  const vmax = items.reduce((a, d) => (d.value > a ? d.value : a), 0);
  if (!(vmax > 0) || !Number.isFinite(vmax)) return empty;
  // Local units: the largest ball has radius 100.
  const LOCAL = 100;
  const localR = items.map((d) => (d.value > 0 && Number.isFinite(d.value) ? LOCAL * Math.sqrt(d.value / vmax) : 0));

  const groups = new Map<string, number[]>();
  items.forEach((d, i) => {
    if (!(localR[i]! > 0)) return;
    const g = d.group ?? "";
    const arr = groups.get(g);
    if (arr) arr.push(i);
    else groups.set(g, [i]);
  });
  if (!groups.size) return empty;

  // 1) Pack each group: touching-ish circles with gaps small enough to fuse.
  type G = { key: string; idx: number[]; local: Pt[]; R: number };
  const gs: G[] = [];
  for (const [g, idx] of groups) {
    const seed = `goo:${g}:${idx.map((i) => items[i]!.label).join(",")}`;
    const pos =
      idx.length === 1
        ? [{ x: 0, y: 0 }]
        : forceLayout(
            idx.map((i) => ({ r: localR[i]! })),
            { cx: 0, cy: 0, seed, iterations: Math.min(260, 90 + idx.length * 8), padding: fusePadding(idx.map((i) => localR[i]!)), centerStrength: 0.09, groupStrength: 0 },
          );
    let mx = 0;
    let my = 0;
    let wsum = 0;
    idx.forEach((i, k) => {
      const w = localR[i]! * localR[i]!;
      mx += pos[k]!.x * w;
      my += pos[k]!.y * w;
      wsum += w;
    });
    mx /= wsum;
    my /= wsum;
    const local = pos.map((p) => ({ x: p.x - mx, y: p.y - my }));
    let R = 0;
    idx.forEach((i, k) => (R = Math.max(R, Math.hypot(local[k]!.x, local[k]!.y) + localR[i]!)));
    gs.push({ key: g, idx, local, R: R * 1.04 + 6 });
  }

  // 2) Pack groups (enclosing circles) with a visible moat between masses.
  const w = Math.max(1, rect.right - rect.left);
  const h = Math.max(1, rect.bottom - rect.top);
  const maxR = gs.reduce((a, g) => Math.max(a, g.R), 0);
  const gpos =
    gs.length === 1
      ? [{ x: 0, y: 0 }]
      : forceLayout(
          gs.map((g) => ({ r: g.R })),
          {
            cx: 0,
            cy: 0,
            seed: `goo-groups:${gs.map((g) => g.key).join(",")}`,
            iterations: Math.min(320, 140 + gs.length * 6),
            padding: maxR * 0.05 + 6,
            centerStrength: 0.14,
            groupStrength: 0,
            aspect: w >= h ? { x: Math.max(0.35, h / w), y: 1 } : { x: 1, y: Math.max(0.35, w / h) },
          },
        );
  // Fit the union of the actual balls (plus a goo/glow halo), not the loose
  // enclosing circles, so the masses use the room they have.
  const union = gs.flatMap((g, k) => g.idx.map((i, q) => ({ x: gpos[k]!.x + g.local[q]!.x, y: gpos[k]!.y + g.local[q]!.y, r: localR[i]! * 1.08 + 3 })));
  const fit = fitCirclesInto(union, rect, 0, Infinity);
  const s = fit.scale;
  const unitArea = (Math.PI * (LOCAL * s) * (LOCAL * s)) / vmax;

  const balls: GooBall[] = [];
  const masses: GooMass[] = [];
  let maxError = 0;
  const passes = opts.passes ?? (opts.mini ? 3 : 12);
  gs.forEach((g, k) => {
    const center = fit.apply({ x: gpos[k]!.x, y: gpos[k]!.y, r: g.R });
    const local = g.idx.map((i, q) => ({ x: center.x + g.local[q]!.x * s, y: center.y + g.local[q]!.y * s, r: localR[i]! * s }));
    const targets = local.map((b) => Math.PI * b.r * b.r);
    const minR = local.reduce((a, b) => Math.min(a, b.r), Infinity);
    const bigR = local.reduce((a, b) => Math.max(a, b.r), 0);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const b of local) {
      x0 = Math.min(x0, b.x - b.r);
      y0 = Math.min(y0, b.y - b.r);
      x1 = Math.max(x1, b.x + b.r);
      y1 = Math.max(y1, b.y + b.r);
    }
    const area = (x1 - x0) * (y1 - y0);
    const cell = opts.mini
      ? Math.max(1, Math.min(3, Math.sqrt(area / 2500)))
      : Math.max(1, Math.min(4, minR / 3.2, Math.sqrt(area / 9000)) , Math.sqrt(area / 60000));
    const m = bigR * 0.3 + 2 * cell;
    const grect: Rect = { left: x0 - m, top: y0 - m, right: x1 + m, bottom: y1 + m };
    let cur = local.map((b) => ({ ...b }));
    let gg = sampleGroup(cur, grect, cell);
    if (cur.length > 1) {
      // Damped multiplicative passes (neighbours are coupled through the
      // field, so full √(target/own) steps oscillate in dense packs); keep
      // the best pass seen.
      let best = { cur, gg, worst: Infinity };
      for (let p = 0; p <= passes; p++) {
        const own = ownAreas(gg, cur.length);
        let worst = 0;
        own.forEach((a, i) => (worst = Math.max(worst, Math.abs(a - targets[i]!) / targets[i]!)));
        if (worst < best.worst) best = { cur, gg, worst };
        if (worst < 0.01 || p === passes) break;
        const damp = p < 2 ? 0.5 : p < 6 ? 0.4 : 0.3;
        cur = cur.map((b, i) => {
          const a = own[i]!;
          const f = a > 0 ? Math.pow(targets[i]! / a, damp) : 1.2;
          return { ...b, r: b.r * Math.min(1.25, Math.max(0.75, f)) };
        });
        gg = sampleGroup(cur, grect, cell);
      }
      cur = best.cur;
      gg = best.gg;
    }
    const contours = marchingSquares(gg.grid, THRESHOLD);
    const massBalls: number[] = [];
    let bottom = -Infinity;
    for (const c of contours) for (const p of c.points) bottom = Math.max(bottom, p.y);
    const boxes = ownerBoxes(gg, cur.length);
    cur.forEach((b, q) => {
      const region = ownRegion(gg, cur, q, boxes);
      const a = region.length ? loopsArea(region) : Math.PI * b.r * b.r;
      const target = targets[q]!;
      maxError = Math.max(maxError, Math.abs(a - target) / target);
      massBalls.push(balls.length);
      balls.push({ index: g.idx[q]!, x: b.x, y: b.y, trueR: local[q]!.r, r: b.r, region, area: a, target });
    });
    masses.push({ key: g.key, balls: massBalls, contours, cx: center.x, cy: center.y, bottom: Number.isFinite(bottom) ? bottom : center.y + center.r });
  });
  return { balls, masses, maxError: Number.isFinite(maxError) ? maxError : 0, unitArea };
}

// ---- Painting ------------------------------------------------------------------

function traceLoops(ctx: CanvasRenderingContext2D, loops: IsoContour[], spacing: number): void {
  ctx.beginPath();
  for (const l of loops) {
    if (l.points.length < 3) continue;
    traceSmoothPolygon(ctx, l.points, spacing);
  }
}

export function drawGooClusters(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Goo clusters needs a category column";
  const gi = ci === xi ? -1 : ci;
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0).length;
  const nonPositive = all.length - positive;
  const cap = artCap(env, env.mini ? 16 : 30);
  const items = blobCategoryItems(rows, env, xi, yi, gi, cap);
  if (!items.length) return all.length ? "Nothing to draw: every blob is zero or negative" : "Nothing to draw: no category values";
  const { ink, mini } = env;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const showValues = !mini && env.opts.showDataLabels !== false;
  const measure = artMeasureTitle(env, yi);

  // ---- Footer + legend room -------------------------------------------------
  const notes: string[] = [];
  const hidden = positive - items.length;
  if (hidden > 0) notes.push(`${hidden} more not shown (Top ${cap})`);
  if (nonPositive > 0) notes.push(`${nonPositive} zero/negative left out`);
  const base = basePlot(env);
  // Link cards tag each mass with its group instead of a corner legend (no overlap with tags).
  const cardMode = !!env.card?.cardMode;
  const legendOn = !mini && gi >= 0 && env.opts.legendPosition !== "none" && !cardMode;
  let legendW = 0;
  const lp = env.opts.legendPosition;
  const legendLeft = lp === "top-left" || lp === "bottom-left";
  if (legendOn && base.right - base.left > 380) {
    ctx.save();
    ctx.font = oddFont(env, 10);
    const groups = [...new Set(items.map((d) => d.group ?? ""))];
    const tw = Math.max(fieldName(env, gi).length * 6, ...groups.slice(0, 12).map((g) => ctx.measureText(g).width));
    ctx.restore();
    legendW = Math.min(170, Math.max(70, tw + 44));
  }
  // Provisional footer (error % filled in after layout; same line count).
  const captionFor = (err: number) => {
    const fuse = gi >= 0 ? `blobs sharing ${fieldName(env, gi) || "a group"} fuse` : "all blobs share one mass";
    const fit = err >= 0.0005 ? ` · fused areas calibrated to ±${(err * 100).toFixed(err < 0.1 ? 1 : 0)}%` : "";
    return [`Blob area ∝ ${measure}; ${fuse}${fit}`, ...notes].join(" · ");
  };
  const footer0 = layoutFooter(ctx, env, { caption: mini ? undefined : captionFor(0.123) });
  const { plot } = plotAboveFooter(env, footer0.height);
  const labelGutter = mini ? 1 : Math.min(70, Math.max(24, (plot.right - plot.left) * 0.08));
  const rect: Rect = {
    left: plot.left + (legendLeft ? legendW : 0) + labelGutter,
    top: plot.top + (mini ? 1 : 10),
    right: plot.right - (legendLeft ? 0 : legendW) - labelGutter,
    bottom: plot.bottom - (mini ? 1 : gi >= 0 && !legendOn ? 22 : 10),
  };
  if (rect.right - rect.left < 20 || rect.bottom - rect.top < 20) return "Not enough room to draw the goo";

  const layout = gooLayout(items, rect, { mini });
  if (!layout.balls.length) return "Nothing to draw: no positive values";

  const colorOf = (d: BlobItem, rankInGroup: number) => {
    const baseColor = env.colors[d.colorIndex % Math.max(1, env.colors.length)] ?? env.single;
    if (gi < 0) {
      // Palette wraps: lift every other cycle so neighbours never twin.
      const cycle = Math.floor(d.colorIndex / Math.max(1, env.colors.length));
      return cycle % 2 ? mixColor(baseColor, GLOSS, 0.32) : baseColor;
    }
    // Same hue within a mass; alternate lightness so neighbours separate.
    const t = ((rankInGroup % 3) - 1) * 0.1;
    return t > 0 ? mixColor(baseColor, GLOSS, t) : t < 0 ? mixColor(baseColor, JELLY_DEEP, -t) : baseColor;
  };
  const ballColor = new Map<number, string>();
  for (const m of layout.masses) m.balls.forEach((b, k) => ballColor.set(b, colorOf(items[layout.balls[b]!.index]!, k)));

  const k = mini ? 0.35 : Math.max(0.6, Math.min(1.4, Math.sqrt((rect.right - rect.left) * (rect.bottom - rect.top)) / 420));
  const spacing = mini ? 3 : 5;
  const shadowInk = inkShadow(ink);

  /** Card mode: group tags already painted, so outside name tags can steer clear. */
  const groupTagBoxes: { x: number; y: number; w: number; h: number }[] = [];
  for (const mass of layout.masses) {
    const loops = mass.contours.filter((c) => c.points.length >= 3);
    if (!loops.length) continue;
    const first = items[layout.balls[mass.balls[0]!]!.index]!;
    const massColor = ballColor.get(mass.balls[0]!) ?? env.single;

    // a0) Caustic: light focused through the jelly pools on the floor (down-right).
    if (!mini) {
      let bx0 = Infinity;
      let bx1 = -Infinity;
      for (const l of loops) for (const p of l.points) {
        bx0 = Math.min(bx0, p.x);
        bx1 = Math.max(bx1, p.x);
      }
      const rw = Math.max(8, (bx1 - bx0) * 0.5);
      const px = mass.cx + rw * 0.28;
      const py = mass.bottom - rw * 0.05;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(1, 0.32);
      const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, rw);
      cg.addColorStop(0, withAlpha(mixColor(massColor, GLOSS, ink.light ? 0.15 : 0.35), (ink.light ? 0.4 : 0.32) * alpha));
      cg.addColorStop(0.55, withAlpha(massColor, 0.12 * alpha));
      cg.addColorStop(1, withAlpha(massColor, 0));
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, rw, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // a) Contact shadow + subsurface glow halo.
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = mixColor(massColor, JELLY_DEEP, 0.25);
    if (!mini) {
      ctx.shadowColor = withAlpha(shadowInk, ink.light ? 0.3 : 0.7);
      ctx.shadowBlur = 18 * k;
      ctx.shadowOffsetX = 2 * k;
      ctx.shadowOffsetY = 9 * k;
    }
    traceLoops(ctx, loops, spacing);
    ctx.fill("evenodd");
    if (!mini) {
      ctx.shadowColor = withAlpha(massColor, ink.light ? 0.35 : 0.65);
      ctx.shadowBlur = 26 * k;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.fill("evenodd");
    }
    ctx.restore();

    // b) Inside the silhouette: per-blob jelly bodies.
    ctx.save();
    traceLoops(ctx, loops, spacing);
    ctx.clip("evenodd");
    for (const bi of mass.balls) {
      const b = layout.balls[bi]!;
      const color = ballColor.get(bi)!;
      const R = b.trueR;
      const g = ctx.createRadialGradient(b.x - R * 0.32, b.y - R * 0.38, R * 0.05, b.x, b.y, R * 1.45);
      g.addColorStop(0, mixColor(color, GLOSS, 0.42));
      g.addColorStop(0.45, color);
      g.addColorStop(1, mixColor(color, JELLY_DEEP, 0.5));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = g;
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.5;
      if (b.region.length) {
        ctx.beginPath();
        for (const l of b.region) if (l.points.length >= 3) traceSmoothPolygon(ctx, l.points, spacing);
        ctx.fill("evenodd");
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    if (!mini) {
      // c) Membranes between blobs (own-region seams).
      if (mass.balls.length > 1) {
        ctx.lineWidth = 1.1 * k;
        for (const bi of mass.balls) {
          const b = layout.balls[bi]!;
          ctx.strokeStyle = withAlpha(mixColor(ballColor.get(bi)!, JELLY_DEEP, 0.55), 0.38 * alpha + 0.1);
          ctx.beginPath();
          for (const l of b.region) if (l.points.length >= 3) traceSmoothPolygon(ctx, l.points, spacing);
          ctx.stroke();
        }
      }

      // d) Subsurface core glow + suspended micro-bubbles (seeded per label).
      for (const bi of mass.balls) {
        const b = layout.balls[bi]!;
        const d = items[b.index]!;
        const color = ballColor.get(bi)!;
        const R = b.trueR;
        const core = ctx.createRadialGradient(b.x + R * 0.12, b.y + R * 0.2, 0, b.x + R * 0.12, b.y + R * 0.2, R * 0.75);
        core.addColorStop(0, withAlpha(mixColor(color, GLOSS, 0.55), 0.38 * alpha));
        core.addColorStop(1, withAlpha(color, 0));
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(b.x + R * 0.12, b.y + R * 0.2, R * 0.75, 0, Math.PI * 2);
        ctx.fill();
        const rnd = artRandom(hashString(`bubbles:${d.label}`));
        const nb = Math.min(7, Math.floor((Math.PI * R * R) / 1400));
        for (let q = 0; q < nb; q++) {
          const a = rnd() * Math.PI * 2;
          const rr = Math.sqrt(rnd()) * R * 0.62;
          const br = (0.8 + rnd() * 2.6) * k;
          const bx = b.x + Math.cos(a) * rr;
          const by = b.y + Math.sin(a) * rr;
          ctx.strokeStyle = withAlpha(GLOSS, 0.32);
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = withAlpha(GLOSS, 0.55);
          ctx.beginPath();
          ctx.arc(bx - br * 0.35, by - br * 0.35, Math.max(0.4, br * 0.3), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // e) Fresnel darkening along the inside of the silhouette.
      ctx.save();
      traceLoops(ctx, loops, spacing);
      ctx.shadowColor = withAlpha(mixColor(massColor, JELLY_DEEP, 0.7), 0.75);
      ctx.shadowBlur = 14 * k;
      ctx.strokeStyle = withAlpha(mixColor(massColor, JELLY_DEEP, 0.6), 0.55);
      ctx.lineWidth = 3 * k;
      ctx.stroke();
      ctx.restore();

      // f) Rim light (top-left) and bounce light (bottom-right): offset strokes inside the clip.
      ctx.save();
      ctx.translate(1.8 * k, 2.4 * k);
      traceLoops(ctx, loops, spacing);
      ctx.strokeStyle = withAlpha(GLOSS, 0.6);
      ctx.shadowColor = withAlpha(GLOSS, 0.8);
      ctx.shadowBlur = 4 * k;
      ctx.lineWidth = 2 * k;
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(-2.5 * k, -3.5 * k);
      traceLoops(ctx, loops, spacing);
      ctx.strokeStyle = withAlpha(mixColor(massColor, GLOSS, 0.5), 0.3);
      ctx.shadowColor = withAlpha(mixColor(massColor, GLOSS, 0.6), 0.5);
      ctx.shadowBlur = 8 * k;
      ctx.lineWidth = 3 * k;
      ctx.stroke();
      ctx.restore();
    }

    // g) Specular highlights: soft lobe + pin-point.
    for (const bi of mass.balls) {
      const b = layout.balls[bi]!;
      const R = b.trueR;
      if (R < 3) continue;
      const hx = b.x - R * 0.36;
      const hy = b.y - R * 0.42;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(-0.62);
      ctx.scale(1, 0.55);
      const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.42);
      sg.addColorStop(0, withAlpha(GLOSS, 0.85));
      sg.addColorStop(0.35, withAlpha(GLOSS, 0.45));
      sg.addColorStop(0.7, withAlpha(GLOSS, 0.1));
      sg.addColorStop(1, withAlpha(GLOSS, 0));
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (!mini) {
        ctx.fillStyle = withAlpha(GLOSS, 0.92);
        ctx.beginPath();
        ctx.arc(b.x - R * 0.47, b.y - R * 0.5, Math.max(0.8, R * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore(); // clip

    // h) Crisp membrane outline.
    ctx.strokeStyle = withAlpha(mixColor(massColor, JELLY_DEEP, 0.45), mini ? 0.5 : 0.7);
    ctx.lineWidth = mini ? 0.6 : 1.1;
    traceLoops(ctx, loops, spacing);
    ctx.stroke();

    // i) Group tag under the mass when the legend is off (marks stay identifiable).
    if (!mini && gi >= 0 && !legendOn && first.group != null) {
      ctx.font = oddFont(env, cardMode ? cardLabelPx(env, 10) * 0.86 : 10, 600);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const tag = fitTextEllipsis(ctx, first.group, Math.max(60, (rect.right - rect.left) / Math.max(1, layout.masses.length)));
      const tagY = Math.min(plot.bottom - 12, mass.bottom + 5);
      ctx.fillText(tag, mass.cx, tagY);
      if (cardMode) {
        const tw = ctx.measureText(tag).width;
        groupTagBoxes.push({ x: mass.cx - tw / 2, y: tagY, w: tw, h: fontPx(ctx.font) + 2 });
      }
    }
  }

  // ---- Hits: true-area circle per blob (the hover ring shows the true area) ----
  const cols = [fieldName(env, xi), measure, ...(gi >= 0 ? [fieldName(env, gi)] : [])];
  for (const b of layout.balls) {
    const d = items[b.index]!;
    const match: [number, string][] = [[xi, d.label]];
    if (gi >= 0 && d.group != null) match.push([gi, d.group]);
    hitCircle(env, b.x, b.y, Math.max(1, b.trueR), match, d.rowIndex, {
      columns: cols,
      row: [d.label, d.value, ...(gi >= 0 ? [d.group] : [])],
    });
  }

  // ---- Labels: inside big blobs, leader lines for small ones -----------------
  if (!mini) {
    const nameFont = oddFont(env, cardLabelPx(env, 11), 650);
    const valFont = oddFont(env, cardLabelPx(env, 10) * (env.card?.labelFontPx ? 0.86 : 1));
    const nameH = fontPx(nameFont);
    // Card mode: only the largest blobs carry tags (label budget).
    const budget = cardLabelBudget(env);
    const labelled = new Set(
      Number.isFinite(budget)
        ? layout.balls
            .map((b) => b.index)
            .sort((i, j) => items[j]!.value - items[i]!.value || i - j)
            .slice(0, budget)
        : layout.balls.map((b) => b.index),
    );
    const valH = fontPx(valFont);
    type Out = { b: (typeof layout.balls)[number]; text: string; side: 1 | -1; ax: number; ay: number; ex: number; ey: number; y: number };
    const outs: Out[] = [];
    const insideBoxes: { x: number; y: number; w: number; h: number }[] = [...groupTagBoxes];
    const center = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
    for (const b of layout.balls) {
      if (!labelled.has(b.index)) continue;
      const d = items[b.index]!;
      const color = ballColor.get(layout.balls.indexOf(b)) ?? env.single;
      let lpnt = LABEL_POINTS.get(b);
      if (!lpnt) {
        const main = b.region.filter((l) => !l.hole).sort((p, q) => q.area - p.area)[0];
        // ≤ 64 vertices is plenty for a label anchor (cost is grid² × edges).
        const pts = main && main.points.length > 64 ? main.points.filter((_, i) => i % Math.ceil(main.points.length / 64) === 0) : main?.points;
        lpnt = pts && pts.length >= 3 ? polygonLabelPoint(pts, 10) : { x: b.x, y: b.y, r: b.r };
        LABEL_POINTS.set(b, lpnt);
      }
      const roomW = lpnt.r * 1.85;
      ctx.font = nameFont;
      const nameW = ctx.measureText(d.label).width;
      const needH = showValues ? nameH + valH + 2 : nameH;
      const fitted = fitTextEllipsis(ctx, d.label, roomW);
      // Inside when the blob is tall enough and keeps most of the name readable.
      const kept = fitted.endsWith("…") ? (fitted.length - 1) / Math.max(1, d.label.length) : 1;
      const inside = lpnt.r * 2 >= needH + 4 && roomW >= Math.min(nameW, 42) && (kept >= 0.75 || nameW <= roomW);
      if (inside) {
        const txt = fitted;
        const textInk = inkOn(color);
        const darkText = relativeLuminance(textInk) < 0.4;
        const halo = darkText ? withAlpha(mixColor(color, GLOSS, 0.5), 0.45) : withAlpha(mixColor(color, JELLY_DEEP, 0.55), 0.5);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const ny = lpnt.y - (showValues ? valH / 2 + 1 : 0);
        const insideW = ctx.measureText(txt).width;
        insideBoxes.push({ x: lpnt.x - insideW / 2, y: ny - nameH / 2, w: insideW, h: (showValues ? nameH + valH + 2 : nameH) });
        ctx.lineJoin = "round";
        ctx.lineWidth = 3;
        ctx.strokeStyle = halo;
        ctx.strokeText(txt, lpnt.x, ny);
        ctx.fillStyle = textInk;
        ctx.fillText(txt, lpnt.x, ny);
        if (showValues) {
          ctx.font = valFont;
          const vt = fitTextEllipsis(ctx, artValueLabel(d.value), roomW);
          ctx.strokeText(vt, lpnt.x, lpnt.y + nameH / 2 + 1);
          ctx.fillText(vt, lpnt.x, lpnt.y + nameH / 2 + 1);
        }
      } else {
        const mass = layout.masses.find((m) => m.balls.includes(layout.balls.indexOf(b)))!;
        let dx = b.x - (mass.balls.length > 1 ? mass.cx : center.x);
        let dy = b.y - (mass.balls.length > 1 ? mass.cy : center.y);
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) {
          dx = 1;
          dy = -0.6;
        }
        const L = Math.hypot(dx, dy);
        dx /= L;
        dy /= L;
        const side: 1 | -1 = dx >= 0 ? 1 : -1;
        const text = showValues ? `${d.label} · ${artValueLabel(d.value)}` : d.label;
        outs.push({
          b,
          text,
          side,
          ax: b.x + dx * b.trueR * 0.7,
          ay: b.y + dy * b.trueR * 0.7,
          ex: b.x + dx * (b.trueR + 14),
          ey: b.y + dy * (b.trueR + 14),
          y: b.y + dy * (b.trueR + 14),
        });
      }
    }
    ctx.font = nameFont;
    for (const side of [-1, 1] as const) {
      const group = outs.filter((o) => o.side === side);
      if (!group.length) continue;
      const ys = dodgeLabels(group.map((o) => o.ey), nameH + 3, plot.top + nameH / 2, plot.bottom - nameH / 2);
      group.forEach((o, i) => (o.y = ys[i]!));
    }
    for (const o of outs) {
      const tx = o.ex + o.side * 8;
      const maxW = o.side > 0 ? env.w - tx - 4 : tx - 4;
      const txt = fitTextEllipsis(ctx, o.text, Math.max(30, maxW));
      const tw = ctx.measureText(txt).width;
      if (cardMode) {
        // Cards nudge an outside tag clear of tags inside blobs (and of each other);
        // if no nearby slot is free the tag is dropped rather than overprinted.
        const bx0 = o.side > 0 ? tx - 3 : tx - tw - 3;
        const over = (a: { x: number; y: number; w: number; h: number }, q: { x: number; y: number; w: number; h: number }) =>
          a.x < q.x + q.w && q.x < a.x + a.w && a.y < q.y + q.h && q.y < a.y + a.h;
        const blobs = layout.balls.filter((q) => q !== o.b).map((q) => ({ x: q.x - q.trueR, y: q.y - q.trueR, w: q.trueR * 2, h: q.trueR * 2 }));
        const hits = (y: number, avoidBlobs: boolean) => {
          const box = { x: bx0, y: y - nameH / 2 - 2, w: tw + 6, h: nameH + 4 };
          return box.y < plot.top || box.y + box.h > plot.bottom ||
            insideBoxes.some((q) => over(box, q)) || (avoidBlobs && blobs.some((q) => over(box, q)));
        };
        const step = nameH + 6;
        const ys = [0, -1, 1, -2, 2, -3, 3, -4, 4].map((k) => o.y + k * step);
        const slot = ys.find((y) => !hits(y, true)) ?? ys.find((y) => !hits(y, false));
        if (slot == null) continue;
        o.y = slot;
        insideBoxes.push({ x: bx0, y: o.y - nameH / 2 - 2, w: tw + 6, h: nameH + 4 });
      }
      ctx.strokeStyle = withAlpha(ink.text, 0.45);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(o.ax, o.ay);
      ctx.lineTo(o.ex, o.y);
      ctx.lineTo(tx - o.side * 2, o.y);
      ctx.stroke();
      ctx.fillStyle = withAlpha(ink.text, 0.7);
      ctx.beginPath();
      ctx.arc(o.ax, o.ay, 1.8, 0, Math.PI * 2);
      ctx.fill();
      const bx = o.side > 0 ? tx - 3 : tx - tw - 3;
      ctx.fillStyle = withAlpha(ink.bg, 0.78);
      ctx.fillRect(bx, o.y - nameH / 2 - 2, tw + 6, nameH + 4);
      ctx.fillStyle = ink.text;
      ctx.textAlign = o.side > 0 ? "left" : "right";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, tx, o.y);
    }
  }

  if (!cardMode) drawArtLegend(ctx, env, rows, gi, legendLeft ? "top-left" : "top-right");
  if (!mini) {
    const footer = layoutFooter(ctx, env, { caption: captionFor(layout.maxError) });
    footer.draw(env.h - 6 - footer.height);
  }
}
