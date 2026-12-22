// =================================================================
// Loom — Lava lamp (blob chart)
// =================================================================
// An ordered X (time / numbers / source order) rises through a glowing lava
// lamp: the earliest period sits at the bottom of the glass, the latest at the
// top, and every period is a wax blob whose AREA is proportional to its value
// (mean by default). Consecutive periods that are both above the median sit
// close enough to fuse into one metaball goo (a run); quieter periods drift as
// separate droplets. Metaball fusion inflates area, so radii are calibrated
// until each blob's OWN share of the fused wax matches its target area.
//
// A color field splits the data into a row of lamps (small multiples) that
// share one area scale and one time axis.
//
// Encoding: xi = period, yi = wax measure, ci = lamp series, si unused.
// Texture (blob wander, micro-bubbles) is seeded from the data keys with
// artRandom — never Math.random — so repaints are pixel-stable.
// =================================================================
import { aggregateAxisTitle, formatAxisValue } from "../../chartAxes";
import { categoryIndex, inkHighlight, inkShadow, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import type { YAggregateOption } from "../../recs/types";
import { toNum } from "../../oddChartsRec";
import { fieldName, firstRowIndex, hitCircle, layoutFooter, notesSuppressed, oddFont, orderedKeys, plotAboveFooter, type OddEnv } from "../oddShared";
import {
  artRandom,
  artValueLabel,
  drawArtLegend,
  hashString,
  marchingSquares,
  metaballField,
  pointInPolygon,
  sampleField,
  traceSmoothPolygon,
  type Metaball,
  type Pt,
  type Rect,
} from "./blobShared";

// ---- material constants (artistic base tints, always mixed with palette / ink) ----
const WAX_HOT = "#ffd27a"; // wax nearest the bulb
const WAX_DEEP = "#5a1430"; // cooled wax at the crown
const BULB = "#fff1c2";
const METAL_LIGHT = "#eeeae2";
const METAL_MID = "#a39d92";
const METAL_DARK = "#34312c";
const GLASS_SHEEN = "#ffffff";

/** Metaball reach (radii) — must match the field used for drawing. */
const REACH = 4;

// ---- data model -----------------------------------------------------------------

type Chunk = { keys: string[]; label: string; pos: number };
type Blob = {
  chunk: number;
  key: string; // first raw key (hit match)
  label: string;
  value: number;
  periods: number;
  x: number;
  y: number;
  /** Target (area-true) radius: π r² = unitArea · value. */
  r: number;
  /** Calibrated metaball radius (fused wax) — equals r for lone droplets. */
  rb: number;
  run: number; // id of the fused wax region (−1 = lone)
  runSize: number;
  rowIndex: number | undefined;
};
type Lamp = {
  name: string | null;
  colorIndex: number;
  blobs: Blob[];
  total: number;
  dropped: string[];
};
type LampGeom = {
  cx: number;
  w: number;
  baseBottom: number;
  glassBottom: number;
  glassTop: number;
  capTop: number;
  yLo: number;
  yHi: number;
};

export type LavaLayout = {
  lamps: {
    name: string | null;
    blobs: Blob[];
    contours: { points: Pt[]; hole: boolean; area: number }[];
    rect: Rect;
    cell: number;
  }[];
  unitArea: number;
  maxAreaError: number;
};

let lastLayout: LavaLayout | null = null;
/** Most recent layout (tests measure wax areas against targets). */
export function lastLavaLampLayout(): LavaLayout | null {
  return lastLayout;
}

const memo = new Map<string, LavaLayout>();
function remember(key: string, v: LavaLayout) {
  if (memo.size >= 12) memo.delete(memo.keys().next().value as string);
  memo.set(key, v);
}

function prettyKey(k: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(k);
  if (m) return m[1]!;
  const n = Number(k);
  return k.trim() !== "" && Number.isFinite(n) ? formatAxisValue(n) : k;
}

function aggregate(vs: number[], how: YAggregateOption): number {
  if (!vs.length) return NaN;
  if (how === "count") return vs.length;
  if (how === "sum") return vs.reduce((a, b) => a + b, 0);
  if (how === "min") return vs.reduce((a, b) => (b < a ? b : a), Infinity);
  if (how === "max") return vs.reduce((a, b) => (b > a ? b : a), -Infinity);
  if (how === "median") {
    const s = [...vs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  }
  return vs.reduce((a, b) => a + b, 0) / vs.length;
}

/** How folded periods combine: totals add, extremes stay extremes, the rest average. */
function foldHow(how: YAggregateOption): YAggregateOption {
  return how === "sum" || how === "count" ? "sum" : how === "min" || how === "max" ? how : "mean";
}

const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** Glass half-width (fraction of lamp width) at height t ∈ [0,1] from the glass bottom. */
function glassHalf(t: number): number {
  return t < 0.32 ? 0.3 + 0.12 * smooth(t / 0.32) : 0.42 - 0.13 * smooth((t - 0.32) / 0.68);
}

function hwAt(g: LampGeom, y: number): number {
  return g.w * glassHalf((g.glassBottom - y) / Math.max(1, g.glassBottom - g.glassTop));
}

/** Glass outline (closed polygon, y down). */
function glassPolygon(g: LampGeom, steps = 28): Pt[] {
  const right: Pt[] = [];
  const left: Pt[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const y = g.glassBottom - t * (g.glassBottom - g.glassTop);
    const hw = g.w * glassHalf(t);
    right.push({ x: g.cx + hw, y });
    left.push({ x: g.cx - hw, y });
  }
  return [...right, ...left.reverse()];
}

function tracePoly(ctx: CanvasRenderingContext2D, poly: Pt[]) {
  ctx.moveTo(poly[0]!.x, poly[0]!.y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]!.x, poly[i]!.y);
  ctx.closePath();
}

/**
 * Own fused area per ball (field ≥ 1, each sample credited to the ball that
 * contributes most). Same reach cut as the drawing field; y-window pruning.
 */
function ownAreas(balls: Metaball[], rect: Rect, cell: number): number[] {
  const areas = new Array<number>(balls.length).fill(0);
  const ca = cell * cell;
  const ext = balls.map((b) => b.r * REACH);
  for (let y = rect.top + cell / 2; y < rect.bottom; y += cell) {
    const near: number[] = [];
    for (let k = 0; k < balls.length; k++) if (balls[k]!.r > 0 && Math.abs(balls[k]!.y - y) <= ext[k]!) near.push(k);
    if (!near.length) continue;
    for (let x = rect.left + cell / 2; x < rect.right; x += cell) {
      let s = 0;
      let best = -1;
      let bestV = -1;
      for (const k of near) {
        const b = balls[k]!;
        const dx = x - b.x;
        const dy = y - b.y;
        const d2 = dx * dx + dy * dy;
        const r2 = b.r * b.r;
        if (d2 > r2 * REACH * REACH) continue;
        const v = d2 < 1e-9 ? 1e9 : r2 / d2;
        s += v;
        if (v > bestV) {
          bestV = v;
          best = k;
        }
      }
      if (s >= 1 && best >= 0) areas[best] += ca;
    }
  }
  return areas;
}

// ---- main ----------------------------------------------------------------------------

export function drawLavaLamp(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ciIn: number,
  _si: number,
): string | void {
  lastLayout = null;
  if (xi < 0 || yi < 0) return "Lava lamp needs an order or time column and a numeric value";
  const ci = ciIn === xi ? -1 : ciIn;
  const { ink, mini } = env;
  const how: YAggregateOption = env.opts.yAggregate ?? "mean";
  const xName = fieldName(env, xi) || "period";
  const lampField = ci >= 0 ? fieldName(env, ci) || "series" : "";

  const model = orderedKeys(rows, xi, 2000, true);
  if (!model.keys.length) return "No periods to draw";
  const keyIndex = new Map(model.keys.map((k, i) => [k, i]));

  // ---- gather values per lamp × period ----
  const lampOrder = ci >= 0 ? [...categoryIndex(rows, ci).entries()].sort((a, b) => a[1] - b[1]) : [["", 0] as [string, number]];
  const lampIdx = new Map(lampOrder.map(([k], i) => [k, i]));
  const cells = lampOrder.map(() => new Map<number, number[]>());
  let missingLamp = 0;
  let noPeriod = 0;
  let anyNumeric = false;
  for (const r of rows) {
    const k = model.keyOf(r);
    const ki = keyIndex.get(k);
    const v = toNum(r[yi]);
    if (!Number.isFinite(v)) continue;
    if (ki == null) {
      noPeriod++;
      continue;
    }
    anyNumeric = true;
    let li = 0;
    if (ci >= 0) {
      const g = r[ci];
      const gi = g == null || g === "" ? undefined : lampIdx.get(String(g));
      if (gi == null) {
        missingLamp++;
        continue;
      }
      li = gi;
    }
    const m = cells[li]!;
    const arr = m.get(ki);
    if (arr) arr.push(v);
    else m.set(ki, [v]);
  }
  if (!anyNumeric) return "No numeric values to draw";

  // ---- geometry budget (needed to decide folding) ----
  const legendShown = !mini && ci >= 0 && env.opts.legendPosition !== "none";
  const footerProbe = { h: mini || notesSuppressed(env) ? 0 : 34 };
  const { plot: plot0 } = plotAboveFooter(env, footerProbe.h);
  const nameH = mini || ci < 0 ? 0 : 20;
  const lampH = Math.max(30, plot0.bottom - plot0.top - nameH);
  const glassH = lampH * 0.64;
  const minSpacing = mini ? 7 : 10;
  const maxBlobs = Math.max(1, Math.min(mini ? 14 : 40, Math.floor((glassH * 0.82) / minSpacing)));
  const per = Math.max(1, Math.ceil(model.keys.length / maxBlobs));
  const chunks: Chunk[] = [];
  for (let i = 0; i < model.keys.length; i += per) {
    const keys = model.keys.slice(i, i + per);
    const ps = model.pos.slice(i, i + per);
    const a = prettyKey(keys[0]!);
    const b = prettyKey(keys[keys.length - 1]!);
    chunks.push({
      keys,
      label: keys.length > 1 ? `${a} – ${b}` : a,
      pos: ps.reduce((s, p) => s + p, 0) / ps.length,
    });
  }
  const fold = foldHow(how);

  // ---- per-lamp blobs (aggregate, fold, keep positive) ----
  const allLamps: Lamp[] = lampOrder.map(([name, colorIndex], li) => {
    const m = cells[li]!;
    const blobs: Blob[] = [];
    const dropped: string[] = [];
    chunks.forEach((c, cidx) => {
      const vals: number[] = [];
      let first: string | null = null;
      for (let j = 0; j < c.keys.length; j++) {
        const vs = m.get(cidx * per + j);
        if (!vs?.length) continue;
        const v = aggregate(vs, how);
        if (!Number.isFinite(v)) continue;
        vals.push(v);
        if (first == null) first = c.keys[j]!;
      }
      if (!vals.length || first == null) return;
      const value = aggregate(vals, fold);
      const label = vals.length > 1 || per === 1 ? c.label : prettyKey(first);
      if (!(value > 0) || !Number.isFinite(value)) {
        dropped.push(label);
        return;
      }
      blobs.push({
        chunk: cidx,
        key: first,
        label,
        value,
        periods: vals.length,
        x: 0,
        y: 0,
        r: 0,
        rb: 0,
        run: -1,
        runSize: 1,
        rowIndex: firstRowIndex(rows, xi, first),
      });
    });
    return {
      name: ci >= 0 ? name : null,
      colorIndex,
      blobs,
      total: blobs.reduce((s, b) => s + b.value, 0),
      dropped,
    };
  });
  const droppedAll = allLamps.flatMap((l) => l.dropped);
  const withWax = allLamps.filter((l) => l.blobs.length);
  if (!withWax.length) {
    return `Lava lamp needs positive values — every ${xName} is zero or negative`;
  }

  // ---- lamp cap (largest totals kept, palette order preserved) ----
  const legendW = legendShown ? Math.min(170, Math.max(90, (plot0.right - plot0.left) * 0.22)) : 0;
  const legendLeft = legendShown && String(env.opts.legendPosition ?? "").endsWith("left");
  let gutterW = 0;
  const tickIdx: number[] = [];
  if (!mini) {
    const nt = Math.min(chunks.length, Math.max(2, Math.min(6, Math.floor(glassH / 46))));
    for (let k = 0; k < nt; k++) {
      const ci2 = nt === 1 ? 0 : Math.round((k * (chunks.length - 1)) / (nt - 1));
      if (!tickIdx.includes(ci2)) tickIdx.push(ci2);
    }
    ctx.save();
    ctx.font = oddFont(env, 10);
    let mw = ctx.measureText(xName).width;
    for (const t of tickIdx) mw = Math.max(mw, ctx.measureText(prettyKey(chunks[t]!.keys[0]!)).width);
    ctx.restore();
    gutterW = Math.min(110, Math.ceil(mw) + 14);
  }
  const areaLeft = plot0.left + gutterW + (legendLeft ? legendW : 0);
  const areaRight = plot0.right - (legendShown && !legendLeft ? legendW : 0);
  const areaW = Math.max(20, areaRight - areaLeft);
  const maxLamps = mini ? 4 : Math.max(1, Math.min(8, Math.floor(areaW / 64)));
  const kept = [...withWax].sort((a, b) => b.total - a.total).slice(0, maxLamps);
  const lamps = withWax.filter((l) => kept.includes(l));
  const moreLamps = withWax.filter((l) => !kept.includes(l));

  // ---- footer ----
  const medianAll = (() => {
    const vs = lamps.flatMap((l) => l.blobs.map((b) => b.value)).sort((a, b) => a - b);
    const m = vs.length >> 1;
    return vs.length % 2 ? vs[m]! : (vs[m - 1]! + vs[m]!) / 2;
  })();
  const measure = aggregateAxisTitle(how, fieldName(env, yi) || null);
  const notes: string[] = [];
  if (droppedAll.length) {
    const names = [...new Set(droppedAll)].slice(0, 3).join(", ");
    notes.push(
      `${droppedAll.length} zero/negative ${xName} value${droppedAll.length > 1 ? "s" : ""} not drawn (${names}${droppedAll.length > 3 ? "…" : ""})`,
    );
  }
  if (moreLamps.length) {
    notes.push(
      `+${moreLamps.length} more lamp${moreLamps.length > 1 ? "s" : ""} not shown: ${moreLamps
        .slice(0, 3)
        .map((l) => l.name)
        .join(", ")}${moreLamps.length > 3 ? "…" : ""}`,
    );
  }
  if (allLamps.length > withWax.length) notes.push(`${allLamps.length - withWax.length} ${lampField || "series"} with no positive wax`);
  if (noPeriod) notes.push(`${noPeriod} row${noPeriod > 1 ? "s" : ""} without a usable ${xName} skipped`);
  if (missingLamp) notes.push(`${missingLamp} row${missingLamp > 1 ? "s" : ""} without ${lampField}`);
  if (per > 1) notes.push(`${per} ${xName} values per blob (${fold === "sum" ? "summed" : fold})`);

  // Layout is computed after the footer height is known; the area-error note
  // is appended into the same reserved lines (2-line caption).
  const captionBase = `Blob area ∝ ${measure}${lamps.length > 1 ? ", one scale for all lamps" : ""} · wax fuses where neighbours are both above the median ${artValueLabel(medianAll)}`;
  const errText = (e: number) => ` · fused wax within ${Math.max(1, Math.round(e * 100))}% of true area`;
  // Reserve with the longest error note so the real caption never needs more lines.
  const footer0 = layoutFooter(ctx, env, {
    caption: [...notes, captionBase + errText(0.99)].join(" · "),
  });
  const { plot, footerTop } = plotAboveFooter(env, footer0.height);

  // ---- lamp geometry ----
  const n = lamps.length;
  const slot = areaW / n;
  const lh = Math.max(24, plot.bottom - plot.top - nameH);
  const lw = Math.max(10, Math.min(slot * (mini ? 0.9 : 0.82), lh * 0.42));
  const geoms: LampGeom[] = lamps.map((_, i) => {
    const cx = areaLeft + slot * (i + 0.5);
    const baseBottom = plot.top + lh;
    const baseH = lh * 0.25;
    const capH = lh * 0.09;
    const glassBottom = baseBottom - baseH;
    const glassTop = glassBottom - lh * 0.64;
    return {
      cx,
      w: lw,
      baseBottom,
      glassBottom,
      glassTop,
      capTop: glassTop - capH,
      yLo: glassBottom,
      yHi: glassTop,
    };
  });
  const g0 = geoms[0]!;
  const gh = g0.glassBottom - g0.glassTop;

  // Choose the vertical inset that gives the largest area scale.
  const allBlobs = lamps.flatMap((l) => l.blobs);
  const maxTotal = Math.max(...lamps.map((l) => l.total));
  const glassArea = (() => {
    let a = 0;
    for (let k = 0; k < 40; k++) a += 2 * lw * glassHalf((k + 0.5) / 40) * (gh / 40);
    return a;
  })();
  const unitFill = ((mini ? 0.4 : 0.36) * glassArea) / maxTotal;
  let unitArea = 0;
  let bestInset = 0.08;
  for (const insetF of [0.04, 0.08, 0.12, 0.16, 0.22, 0.3]) {
    const yLo = g0.glassBottom - insetF * gh;
    const yHi = g0.glassTop + insetF * gh;
    let u = unitFill;
    for (const b of allBlobs) {
      const pos = chunks[b.chunk]!.pos;
      const y = yLo - pos * (yLo - yHi);
      const lim = Math.max(0.5, Math.min(0.9 * hwAt(g0, y), 0.96 * (y - g0.glassTop), 0.96 * (g0.glassBottom - y)));
      u = Math.min(u, (Math.PI * lim * lim) / b.value);
    }
    if (u > unitArea * 1.001) {
      unitArea = u;
      bestInset = insetF;
    }
  }
  for (const gm of geoms) {
    gm.yLo = gm.glassBottom - bestInset * gh;
    gm.yHi = gm.glassTop + bestInset * gh;
  }

  // ---- blob placement + metaball calibration (memoized) ----
  const cell = mini ? 2 : Math.max(2, Math.min(3, gh / 110));
  const memoKey = hashString(
    [env.w, env.h, mini ? 1 : 0, plot.top, plot.bottom, areaLeft, areaRight, lw, unitArea.toFixed(6), bestInset, medianAll]
      .concat(lamps.map((l) => `${l.name}|${l.blobs.map((b) => `${b.chunk}:${b.value}`).join(",")}`))
      .join("§"),
  ).toString(36);
  let layout = memo.get(memoKey);
  if (!layout) {
    let maxErr = 0;
    const out: LavaLayout["lamps"] = lamps.map((lamp, li) => {
      const gm = geoms[li]!;
      const rnd = artRandom(hashString(`lava|${lamp.name ?? ""}|${lamp.blobs.length}`));
      const blobs = lamp.blobs.map((b) => ({ ...b }));
      let prev: Blob | null = null;
      let side = rnd() < 0.5 ? -1 : 1;
      for (const b of blobs) {
        b.r = Math.sqrt((b.value * unitArea) / Math.PI);
        b.y = gm.yLo - chunks[b.chunk]!.pos * (gm.yLo - gm.yHi);
        const room = Math.max(0, hwAt(gm, b.y) - b.r - 1);
        if (!prev) {
          b.x = gm.cx + (rnd() * 2 - 1) * room * 0.6;
        } else {
          const fuse = b.value >= medianAll && prev.value >= medianAll;
          const d = fuse ? 0.78 * (b.r + prev.r) : 1.75 * (b.r + prev.r) + 3;
          const dy = Math.abs(b.y - prev.y);
          const dx = Math.sqrt(Math.max(0, d * d - dy * dy));
          if (rnd() < 0.3) side = -side;
          let x = prev.x + side * dx;
          if (Math.abs(x - gm.cx) > room) {
            side = -side;
            x = prev.x + side * dx;
          }
          // A little lazy wander for the lone droplets.
          if (!fuse) x += (rnd() * 2 - 1) * Math.min(room * 0.25, 6);
          b.x = Math.max(gm.cx - room, Math.min(gm.cx + room, x));
        }
        b.rb = b.r;
        prev = b;
      }
      // Fused field: balls big enough to resolve on the grid; tiny ones stay exact circles.
      const minBall = cell * 2.2;
      const fusedIdx = blobs.map((b, i) => (b.r >= minBall ? i : -1)).filter((i) => i >= 0);
      const rect: Rect = {
        left: gm.cx - lw / 2 - 2,
        right: gm.cx + lw / 2 + 2,
        top: gm.glassTop - 2,
        bottom: gm.glassBottom + 2,
      };
      let balls: Metaball[] = fusedIdx.map((i) => ({
        x: blobs[i]!.x,
        y: blobs[i]!.y,
        r: blobs[i]!.r,
      }));
      const targets = fusedIdx.map((i) => Math.PI * blobs[i]!.r * blobs[i]!.r);
      const passes = mini ? 1 : 5;
      for (let p = 0; p <= passes && balls.length; p++) {
        if (p === passes) break;
        const own = ownAreas(balls, rect, cell);
        balls = balls.map((b, i) => {
          const k = own[i]! > 0 ? Math.sqrt(targets[i]! / own[i]!) : 1.15;
          return { ...b, r: b.r * Math.min(1.25, Math.max(0.75, k)) };
        });
      }
      // Run-level polish on the drawn iso-contour: scale each fused region's
      // balls together until the region's area matches the sum of its targets.
      const contourOf = (bs: Metaball[]) => (bs.length ? marchingSquares(sampleField(rect, cell, metaballField(bs, REACH)), 1) : []);
      let contours = contourOf(balls);
      for (let p = 0; p < (mini ? 0 : 2) && balls.length; p++) {
        const scale = balls.map(() => 1);
        for (const o of contours) {
          if (o.hole) continue;
          const inside = balls.map((b, k) => (pointInPolygon(b, o.points) ? k : -1)).filter((k) => k >= 0);
          if (!inside.length) continue;
          let area = o.area;
          for (const h of contours) if (h.hole && pointInPolygon(h.points[0]!, o.points)) area -= h.area;
          const target = inside.reduce((s2, k) => s2 + targets[k]!, 0);
          const f = area > 0 ? Math.min(1.15, Math.max(0.85, Math.sqrt(target / area))) : 1;
          for (const k of inside) scale[k] = f;
        }
        balls = balls.map((b, k) => ({ ...b, r: b.r * scale[k]! }));
        contours = contourOf(balls);
      }
      fusedIdx.forEach((i, k) => (blobs[i]!.rb = balls[k]!.r));
      // Runs: which outer loop holds each fused ball.
      const outers = contours.map((c, i) => ({ c, i })).filter((o) => !o.c.hole);
      const counts = new Map<number, number>();
      for (const i of fusedIdx) {
        const b = blobs[i]!;
        const hit = outers.find((o) => pointInPolygon({ x: b.x, y: b.y }, o.c.points));
        b.run = hit ? hit.i : -1;
        if (hit) counts.set(hit.i, (counts.get(hit.i) ?? 0) + 1);
      }
      for (const b of blobs) b.runSize = b.run >= 0 ? (counts.get(b.run) ?? 1) : 1;
      // Truth check on what is drawn: each wax region's area vs the sum of its blobs' targets.
      for (const o of outers) {
        const inside = fusedIdx.filter((i) => blobs[i]!.run === o.i);
        if (!inside.length) continue;
        let area = o.c.area;
        for (const h of contours) if (h.hole && pointInPolygon(h.points[0]!, o.c.points)) area -= h.area;
        const target = inside.reduce((s2, i) => s2 + Math.PI * blobs[i]!.r * blobs[i]!.r, 0);
        maxErr = Math.max(maxErr, Math.abs(area - target) / target);
      }
      return { name: lamp.name, blobs, contours, rect, cell };
    });
    layout = { lamps: out, unitArea, maxAreaError: maxErr };
    remember(memoKey, layout);
  }
  lastLayout = layout;

  // ---- paint ----
  const waxAlpha = Math.max(0.12, Math.min(1, 0.3 + 0.7 * env.alpha));
  const dark = !ink.light;
  const shadow = inkShadow(ink);
  const hi = inkHighlight(ink);
  const showValues = !mini && env.opts.showDataLabels !== false;

  layout.lamps.forEach((L, li) => {
    const gm = geoms[li]!;
    const lamp = lamps[li]!;
    const color = env.colors[lamp.colorIndex % env.colors.length] ?? env.single;
    const glass = glassPolygon(gm, mini ? 12 : 28);
    const baseHalfBot = lw * 0.5;
    const baseHalfTop = lw * glassHalf(0);
    const capHalfTop = lw * 0.15;
    const capHalfBot = lw * glassHalf(1);
    const glowC = mixColor(color, BULB, 0.45);

    // Halo glow + floor shadow
    if (!mini) {
      ctx.save();
      const midY = (gm.glassBottom + gm.glassTop) / 2;
      // Elliptical bloom that fades out inside the lamp's slot (no hard edges).
      const rx = Math.min(slot / 2, lw * 1.6);
      const ry = (gm.baseBottom - gm.capTop) * 0.62;
      ctx.translate(gm.cx, midY + gh * 0.08);
      ctx.scale(1, ry / rx);
      const halo = ctx.createRadialGradient(0, 0, lw * 0.1, 0, 0, rx);
      halo.addColorStop(0, withAlpha(glowC, dark ? 0.4 * waxAlpha : 0.2 * waxAlpha));
      halo.addColorStop(0.55, withAlpha(glowC, dark ? 0.14 * waxAlpha : 0.06 * waxAlpha));
      halo.addColorStop(1, withAlpha(glowC, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
      ctx.save();
      ctx.fillStyle = withAlpha(shadow, dark ? 0.5 : 0.14);
      ctx.beginPath();
      ctx.ellipse(gm.cx, gm.baseBottom, baseHalfBot * 1.15, Math.max(2, lw * 0.06), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Metal base (cone narrowing up to the glass seat)
    const metal = (x0: number, x1: number) => {
      const gr = ctx.createLinearGradient(x0, 0, x1, 0);
      gr.addColorStop(0, mixColor(METAL_DARK, shadow, 0.2));
      gr.addColorStop(0.28, mixColor(METAL_LIGHT, hi, 0.2));
      gr.addColorStop(0.45, METAL_MID);
      gr.addColorStop(0.8, mixColor(METAL_DARK, color, 0.12));
      gr.addColorStop(1, mixColor(METAL_DARK, shadow, 0.4));
      return gr;
    };
    ctx.fillStyle = metal(gm.cx - baseHalfBot, gm.cx + baseHalfBot);
    ctx.beginPath();
    ctx.moveTo(gm.cx - baseHalfBot, gm.baseBottom);
    ctx.quadraticCurveTo(gm.cx - baseHalfBot * 0.9, (gm.baseBottom + gm.glassBottom) / 2, gm.cx - baseHalfTop, gm.glassBottom);
    ctx.lineTo(gm.cx + baseHalfTop, gm.glassBottom);
    ctx.quadraticCurveTo(gm.cx + baseHalfBot * 0.9, (gm.baseBottom + gm.glassBottom) / 2, gm.cx + baseHalfBot, gm.baseBottom);
    ctx.closePath();
    ctx.fill();
    if (!mini) {
      ctx.strokeStyle = withAlpha(shadow, 0.35);
      ctx.lineWidth = 0.8;
      ctx.stroke();
      // Glowing vent slots show the bulb inside
      const vy = gm.glassBottom + (gm.baseBottom - gm.glassBottom) * 0.42;
      for (let k = -1; k <= 1; k++) {
        const vx = gm.cx + k * baseHalfTop * 0.55;
        const vg = ctx.createLinearGradient(vx, vy - 6, vx, vy + 6);
        vg.addColorStop(0, withAlpha(BULB, 0.95));
        vg.addColorStop(1, withAlpha(glowC, 0.5));
        ctx.fillStyle = vg;
        ctx.beginPath();
        ctx.ellipse(vx, vy, Math.max(1, lw * 0.025), Math.max(2, (gm.baseBottom - gm.glassBottom) * 0.16), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Seat ring
      ctx.fillStyle = mixColor(METAL_LIGHT, shadow, dark ? 0.15 : 0.05);
      ctx.fillRect(gm.cx - baseHalfTop * 1.08, gm.glassBottom - 1.5, baseHalfTop * 2.16, 3);
    }

    // Liquid inside the glass, lit from below
    ctx.save();
    ctx.beginPath();
    tracePoly(ctx, glass);
    ctx.clip();
    const liquid = ctx.createLinearGradient(0, gm.glassBottom, 0, gm.glassTop);
    liquid.addColorStop(0, mixColor(mixColor(color, BULB, 0.55), ink.bg, dark ? 0.35 : 0.45));
    liquid.addColorStop(0.45, mixColor(color, ink.bg, dark ? 0.68 : 0.78));
    liquid.addColorStop(1, mixColor(mixColor(color, shadow, 0.3), ink.bg, dark ? 0.72 : 0.84));
    ctx.globalAlpha = Math.max(0.35, waxAlpha);
    ctx.fillStyle = liquid;
    ctx.fillRect(gm.cx - lw, gm.glassTop - 2, lw * 2, gh + 4);
    // Bulb bloom at the bottom
    const bloom = ctx.createRadialGradient(gm.cx, gm.glassBottom + 4, 1, gm.cx, gm.glassBottom, gh * 0.55);
    bloom.addColorStop(0, withAlpha(BULB, 0.75));
    bloom.addColorStop(0.4, withAlpha(glowC, 0.25));
    bloom.addColorStop(1, withAlpha(glowC, 0));
    ctx.fillStyle = bloom;
    ctx.fillRect(gm.cx - lw, gm.glassTop, lw * 2, gh + 4);
    ctx.globalAlpha = 1;

    // Micro-bubbles (seeded texture, not data)
    if (!mini) {
      const rb = artRandom(hashString(`bubbles|${lamp.name ?? ""}`));
      const count = Math.round(gh / 9);
      for (let k = 0; k < count; k++) {
        const t = rb();
        const y = gm.glassBottom - t * gh;
        const hw = hwAt(gm, y);
        const x = gm.cx + (rb() * 2 - 1) * hw * 0.85;
        const r = 0.5 + rb() * 1.3;
        ctx.fillStyle = withAlpha(mixColor(BULB, hi, 0.3), 0.12 + 0.25 * (1 - t));
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Heating coil resting on the glass floor
      const coilY = gm.glassBottom - Math.max(3, gh * 0.018);
      const coilW = lw * glassHalf(0) * 0.85;
      const loops = 5;
      ctx.strokeStyle = withAlpha(mixColor(METAL_MID, color, 0.2), 0.75);
      ctx.lineWidth = 1;
      for (let k = 0; k < loops; k++) {
        const x = gm.cx - coilW + ((k + 0.5) / loops) * coilW * 2;
        ctx.beginPath();
        ctx.ellipse(x, coilY, (coilW / loops) * 1.15, Math.max(1.5, gh * 0.012), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // ---- wax ----
    const lit = mixColor(mixColor(color, GLASS_SHEEN, 0.2), WAX_HOT, 0.15);
    const deep = mixColor(color, WAX_DEEP, 0.3);
    const waxPath = () => {
      ctx.beginPath();
      for (const c of L.contours) traceSmoothPolygon(ctx, c.points, mini ? 4 : 5);
      for (const b of L.blobs) {
        // Droplets too small for the field grid are drawn as exact circles.
        if (!(b.r > 0) || b.r >= L.cell * 2.2) continue;
        ctx.moveTo(b.x + b.r, b.y);
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      }
    };
    const waxFill = ctx.createLinearGradient(0, gm.glassBottom, 0, gm.glassTop);
    waxFill.addColorStop(0, lit);
    waxFill.addColorStop(0.5, color);
    waxFill.addColorStop(1, deep);
    ctx.globalAlpha = waxAlpha;
    ctx.fillStyle = waxFill;
    waxPath();
    ctx.fill("evenodd");
    if (!mini) {
      // Inner light: bulb glow from below, specular sheen from the glass side.
      ctx.save();
      waxPath();
      ctx.clip("evenodd");
      for (const b of L.blobs) {
        const r = Math.max(1, b.r);
        const under = ctx.createRadialGradient(b.x, b.y + r * 0.7, 0, b.x, b.y + r * 0.5, r * 1.25);
        under.addColorStop(0, withAlpha(mixColor(BULB, color, 0.25), 0.45));
        under.addColorStop(1, withAlpha(WAX_HOT, 0));
        ctx.fillStyle = under;
        ctx.fillRect(b.x - r * 1.3, b.y - r * 1.3, r * 2.6, r * 2.6);
        const spec = ctx.createRadialGradient(b.x - r * 0.38, b.y - r * 0.42, 0, b.x - r * 0.38, b.y - r * 0.42, r * 0.55);
        spec.addColorStop(0, withAlpha(GLASS_SHEEN, 0.42));
        spec.addColorStop(1, withAlpha(GLASS_SHEEN, 0));
        ctx.fillStyle = spec;
        ctx.fillRect(b.x - r, b.y - r, r * 1.3, r * 1.3);
      }
      ctx.restore();
      ctx.strokeStyle = withAlpha(mixColor(color, WAX_DEEP, 0.55), 0.55);
      ctx.lineWidth = 1.1;
      waxPath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Refraction streaks on the glass
    if (!mini) {
      const streak = (offset: number, width: number, a: number) => {
        ctx.beginPath();
        const steps = 20;
        for (let k = 0; k <= steps; k++) {
          const t = 0.04 + (k / steps) * 0.92;
          const y = gm.glassBottom - t * gh;
          const x = gm.cx - lw * glassHalf(t) * offset;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = withAlpha(GLASS_SHEEN, a);
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.stroke();
      };
      streak(0.72, Math.max(2, lw * 0.07), dark ? 0.22 : 0.4);
      streak(0.52, Math.max(1, lw * 0.018), dark ? 0.18 : 0.3);
      streak(-0.8, Math.max(1, lw * 0.025), dark ? 0.1 : 0.2);
      ctx.lineCap = "butt";
    }
    ctx.restore();

    // Glass edge
    ctx.beginPath();
    tracePoly(ctx, glass);
    ctx.strokeStyle = withAlpha(mixColor(ink.text, color, 0.35), mini ? 0.35 : 0.5);
    ctx.lineWidth = mini ? 0.6 : 1;
    ctx.stroke();

    // Cap
    ctx.fillStyle = metal(gm.cx - capHalfBot, gm.cx + capHalfBot);
    ctx.beginPath();
    ctx.moveTo(gm.cx - capHalfBot, gm.glassTop);
    ctx.lineTo(gm.cx - capHalfTop, gm.capTop + Math.min(3, (gm.glassTop - gm.capTop) * 0.3));
    ctx.quadraticCurveTo(
      gm.cx,
      gm.capTop - Math.min(4, (gm.glassTop - gm.capTop) * 0.3),
      gm.cx + capHalfTop,
      gm.capTop + Math.min(3, (gm.glassTop - gm.capTop) * 0.3),
    );
    ctx.lineTo(gm.cx + capHalfBot, gm.glassTop);
    ctx.closePath();
    ctx.fill();

    // ---- labels + hits ----
    const summaryCols = [fieldName(env, xi), measure, ...(ci >= 0 ? [lampField] : []), "Wax"];
    const runText = (b: Blob) => (b.runSize > 1 ? `fused run of ${b.runSize} blobs` : b.r < L.cell * 2.2 ? "droplet" : "lone blob");
    const labelBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    if (showValues) {
      ctx.save();
      ctx.font = oddFont(env, 10, 600);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const ranked = [...L.blobs].sort((a, b) => b.value - a.value).slice(0, 6);
      for (const b of ranked) {
        const text = artValueLabel(b.value);
        const tw = ctx.measureText(text).width;
        if (b.r * 2 < tw + 6 || b.r < 9) continue;
        const box = {
          x0: b.x - tw / 2 - 3,
          y0: b.y - 8,
          x1: b.x + tw / 2 + 3,
          y1: b.y + 8,
        };
        if (labelBoxes.some((o) => !(box.x1 < o.x0 || box.x0 > o.x1 || box.y1 < o.y0 || box.y0 > o.y1))) continue;
        labelBoxes.push(box);
        ctx.fillStyle = withAlpha(ink.bg, 0.72);
        ctx.beginPath();
        ctx.roundRect?.(box.x0, box.y0 + 2, box.x1 - box.x0, box.y1 - box.y0 - 4, 5);
        ctx.fill();
        ctx.fillStyle = ink.text;
        ctx.fillText(text, b.x, b.y);
      }
      ctx.restore();
    }
    for (const b of L.blobs) {
      hitCircle(
        env,
        b.x,
        b.y,
        Math.max(3, b.r),
        ci >= 0
          ? [
              [xi, b.key],
              [ci, lamp.name ?? ""],
            ]
          : [[xi, b.key]],
        b.rowIndex,
        {
          columns: summaryCols,
          row: [b.label, b.value, ...(ci >= 0 ? [lamp.name] : []), runText(b)],
        },
      );
    }

    // Peak tag beside the glass (direct label of the biggest period)
    if (!mini) {
      const peak = L.blobs.reduce((a, b) => (b.value > a.value ? b : a), L.blobs[0]!);
      const side = slot / 2 - (hwAt(gm, peak.y) + 4);
      if (peak && side > 42) {
        ctx.save();
        ctx.font = oddFont(env, 10);
        const hx = gm.cx + hwAt(gm, peak.y);
        const text = `peak ${peak.label}`;
        const fits = ctx.measureText(text).width <= side - 10;
        if (fits) {
          ctx.strokeStyle = withAlpha(ink.muted, 0.6);
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(peak.x + peak.r * 0.7, peak.y);
          ctx.lineTo(hx + 6, peak.y);
          ctx.stroke();
          ctx.fillStyle = ink.muted;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(text, hx + 8, peak.y);
        }
        ctx.restore();
      }
    }

    // Lamp name under the base
    if (!mini && ci >= 0) {
      ctx.save();
      ctx.font = oddFont(env, 11, 600);
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = ink.text;
      const t = fitTextEllipsis(ctx, lamp.name ?? "", Math.max(16, slot - 18));
      const tw = ctx.measureText(t).width;
      ctx.fillText(t, gm.cx + 6, gm.baseBottom + 5);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(gm.cx + 6 - tw / 2 - 8, gm.baseBottom + 11, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // ---- time axis beside the first lamp ----
  if (!mini && tickIdx.length) {
    const gm = geoms[0]!;
    ctx.save();
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.strokeStyle = withAlpha(ink.muted, 0.55);
    ctx.lineWidth = 0.8;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    // Hug the first lamp (a lone lamp sits mid-plot, far from the gutter).
    const axisX = Math.max(areaLeft - 4, gm.cx - lw / 2 - 12);
    let lastY = Infinity;
    for (const t of tickIdx) {
      const y = gm.yLo - chunks[t]!.pos * (gm.yLo - gm.yHi);
      if (Math.abs(lastY - y) < 14) continue;
      lastY = y;
      ctx.beginPath();
      ctx.moveTo(axisX, y);
      ctx.lineTo(axisX + 5, y);
      ctx.stroke();
      // Faint tick on every lamp's glass edge
      for (const g of geoms) {
        const ex = g.cx - hwAt(g, y);
        ctx.beginPath();
        ctx.moveTo(ex - 5, y);
        ctx.lineTo(ex - 1, y);
        ctx.stroke();
      }
      ctx.fillText(fitTextEllipsis(ctx, prettyKey(chunks[t]!.keys[0]!), gutterW - 10), axisX - 2, y);
    }
    ctx.beginPath();
    ctx.moveTo(axisX + 2, gm.yLo);
    ctx.lineTo(axisX + 2, gm.yHi);
    ctx.stroke();
    ctx.font = oddFont(env, 10, 600);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = ink.text;
    ctx.fillText(fitTextEllipsis(ctx, `${xName} ↑`, gutterW - 4), axisX + 2, gm.yHi - 8);
    ctx.restore();
  }

  // ---- footer + legend ----
  if (!mini) {
    const errNote = layout.maxAreaError > 0.005 ? errText(layout.maxAreaError) : "";
    const footer = layoutFooter(ctx, env, {
      caption: [...notes, captionBase + errNote].join(" · "),
    });
    footer.draw(footerTop);
  }
  drawArtLegend(ctx, env, rows, ci);
}
