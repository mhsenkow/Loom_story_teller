// =================================================================
// Loom — Voronoi tessellation (odd chart family)
// =================================================================
import { linear, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawChartTicks } from "../chartLooks";
import { categoryIndex, withAlpha } from "../chartInk";
import { toNum } from "../oddChartsRec";

import { basePlot, dot, drawPanelLegend, fieldName, hitCircle, legendEntriesFor, type OddEnv } from "./oddShared";

// ---- Voronoi ---------------------------------------------------------------

export type Pt2 = { x: number; y: number };

/** Clip convex `poly` to sites closer to `a` than to `b`. */
export function clipCloser(poly: Pt2[], a: Pt2, b: Pt2): Pt2[] {
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const c = (nx * (a.x + b.x) + ny * (a.y + b.y)) / 2;
  const side = (p: Pt2) => nx * p.x + ny * p.y - c;
  const out: Pt2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return out;
}

export function drawVoronoi(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || yi < 0) return "Voronoi needs two numeric columns";
  let pts = rows
    .map((r, ri) => ({ x: toNum(r[xi]), y: toNum(r[yi]), c: ci >= 0 ? String(r[ci]) : "", ri }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return `No rows have numeric ${fieldName(env, xi, "x")} and ${fieldName(env, yi, "y")}`;
  const cap = env.mini ? 40 : 150;
  if (pts.length > cap) pts = Array.from({ length: cap }, (_, i) => pts[Math.round((i * (pts.length - 1)) / (cap - 1))]!);
  const { mini, ink } = env;
  const xs = niceTicks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), 5, true);
  const ys = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), 5, true);
  const plot = basePlot(env);
  const sx = linear(xs.min, xs.max, plot.left, plot.right);
  const sy = linear(ys.min, ys.max, plot.bottom, plot.top);
  const mapped = pts.map((p) => ({ x: sx(p.x), y: sy(p.y), c: p.c, ri: p.ri }));
  const catIdx = categoryIndex(rows, ci);
  const colorOf = (c: string) => (ci >= 0 ? env.colors[(catIdx.get(c) ?? 0) % env.colors.length]! : env.single);
  const rect: Pt2[] = [
    { x: plot.left, y: plot.top },
    { x: plot.right, y: plot.top },
    { x: plot.right, y: plot.bottom },
    { x: plot.left, y: plot.bottom },
  ];
  mapped.forEach((p, i) => {
    let poly = rect;
    for (let j = 0; j < mapped.length && poly.length; j++) {
      if (j === i) continue;
      const q = mapped[j]!;
      if (q.x === p.x && q.y === p.y) continue;
      poly = clipCloser(poly, p, q);
    }
    if (poly.length < 3) return;
    ctx.beginPath();
    poly.forEach((v, k) => (k === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
    ctx.closePath();
    ctx.fillStyle = withAlpha(colorOf(p.c), (ci >= 0 ? 0.32 : 0.16) * env.alpha);
    ctx.fill();
    ctx.strokeStyle = withAlpha(ink.bg, 0.9);
    ctx.lineWidth = 1;
    ctx.stroke();
  });
  for (const p of mapped) {
    dot(ctx, p.x, p.y, mini ? 1.8 : 3, colorOf(p.c), 1, ink.bg);
    const row = rows[p.ri]!;
    const match: [number, string][] = [[xi, String(row[xi])], [yi, String(row[yi])]];
    if (ci >= 0) match.push([ci, p.c]);
    hitCircle(env, p.x, p.y, mini ? 1.8 : 3, match, p.ri);
  }
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, ys.min, ys.max, env.w, env.h, plot, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), fieldName(env, yi), env.look);
  if (ci >= 0) drawPanelLegend(ctx, env, legendEntriesFor(rows, ci, env.colors), fieldName(env, ci), plot, "top-right");
}

