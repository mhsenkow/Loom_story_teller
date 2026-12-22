// =================================================================
// Loom — Range bars (category × low–high segment)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawBandAxisY, drawChartGrid, drawChartTicks } from "../chartLooks";
import { withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  basePlot,
  fieldName,
  gridLook,
  hitRect,
  oddFont,
  type OddEnv,
} from "./oddShared";

/** Horizontal low–high segments per category (yi = low, si = high). */
export function drawRangeBar(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0 || si < 0) return "Range bars need a category and two numeric columns";
  const how = env.opts.yAggregate ?? "mean";
  const byCat = new Map<string, { lo: number[]; hi: number[]; ri: number }>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const k = String(r[xi] ?? "");
    if (!k) continue;
    let cur = byCat.get(k);
    if (!cur) {
      cur = { lo: [], hi: [], ri: i };
      byCat.set(k, cur);
    }
    const lo = how === "count" ? 1 : toNum(r[yi]);
    const hi = how === "count" ? 1 : toNum(r[si]);
    if (Number.isFinite(lo)) cur.lo.push(lo);
    if (Number.isFinite(hi)) cur.hi.push(hi);
  }
  const cap = env.opts.topN != null ? Math.max(2, Math.min(40, Math.round(env.opts.topN))) : env.mini ? 8 : 16;
  const rawRanked = [...byCat.entries()]
    .map(([label, v]) => {
      const lo = agg(v.lo, how);
      const hi = agg(v.hi, how);
      return { label, lo: Math.min(lo, hi), hi: Math.max(lo, hi), ri: v.ri };
    })
    .filter((p) => Number.isFinite(p.lo) && Number.isFinite(p.hi));
  const ranked = sortCategoryEntries(rawRanked, env.opts.sortOrder, (p) => p.label, (p) => p.hi)
    .slice(0, cap);
  if (!ranked.length) return "No finite low–high pairs found";

  const { mini } = env;
  const xmin = Math.min(...ranked.map((p) => p.lo));
  const xmax = Math.max(...ranked.map((p) => p.hi));
  const xs = niceTicks(xmin, xmax, 5, false);
  const base = basePlot(env);
  ctx.font = oddFont(env, 10);
  const gutter = mini
    ? 0
    : Math.min((base.right - base.left) * 0.32, Math.max(...ranked.map((p) => ctx.measureText(p.label).width)) + 12);
  const plot = { ...base, left: base.left + gutter };
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const band = (plot.bottom - plot.top) / Math.max(1, ranked.length);

  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: null });

  ranked.forEach((p, i) => {
    const cy = plot.top + (i + 0.5) * band;
    const hBar = Math.max(3, Math.min(band * 0.45, 14));
    const x0 = sx(p.lo);
    const x1 = Math.max(x0 + 2, sx(p.hi));
    ctx.strokeStyle = withAlpha(env.single, Math.max(0.7, env.alpha));
    ctx.lineWidth = hBar;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x0, cy);
    ctx.lineTo(x1, cy);
    ctx.stroke();
    ctx.fillStyle = env.single;
    ctx.beginPath();
    ctx.arc(x0, cy, Math.max(2, hBar * 0.45), 0, Math.PI * 2);
    ctx.arc(x1, cy, Math.max(2, hBar * 0.45), 0, Math.PI * 2);
    ctx.fill();
    hitRect(env, x0, cy - hBar / 2, x1 - x0, hBar, [[xi, p.label]], p.ri, {
      columns: [fieldName(env, xi), fieldName(env, yi), fieldName(env, si)],
      row: [p.label, formatDataValue(p.lo), formatDataValue(p.hi)],
    }, undefined, { label: p.label, value: p.hi - p.lo, measure: "range" });
    if (!mini && env.opts.showDataLabels && band >= 12) {
      const lbl = `${formatDataValue(p.lo)}–${formatDataValue(p.hi)}`;
      ctx.font = oddFont(env, 9);
      const tw = ctx.measureText(lbl).width;
      const lx = x1 + 6;
      if (lx + tw <= env.w - 4) {
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.strokeStyle = env.ink.bg;
        ctx.lineWidth = 3;
        ctx.strokeText(lbl, lx, cy);
        ctx.fillStyle = env.ink.text;
        ctx.fillText(lbl, lx, cy);
      }
    }
  });

  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, 0, 1, env.w, env.h, plot, env.look, {
    y: false,
    xFormat: (v) => formatAxisValue(v, xs.step),
  });
  drawBandAxisY(
    ctx,
    ranked.map((p) => p.label),
    ranked.map((_, i) => plot.top + (i + 0.5) * band),
    band,
    plot.left - 6,
    gutter - 8,
    env.look,
  );
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, `${fieldName(env, yi)}–${fieldName(env, si)}`, null, env.look);
}
