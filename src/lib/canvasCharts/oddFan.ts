// =================================================================
// Loom — Fan chart (central line + translucent high band)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawChartGrid, drawChartTicks } from "../chartLooks";
import { withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import {
  basePlot,
  drawOrderedXAxis,
  fieldName,
  gridLook,
  hitCircle,
  oddFont,
  orderedKeys,
  type OddEnv,
} from "./oddShared";

/** Line for y with a translucent band up to sizeField (hi). */
export function drawFan(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Fan chart needs an order column and a numeric measure";
  const how = env.opts.yAggregate ?? "mean";
  const model = orderedKeys(rows, xi, env.mini ? 40 : 80, true);
  if (model.keys.length < 2) return "Fan chart needs at least two ordered positions";

  const mid = new Map<string, number[]>();
  const hi = new Map<string, number[]>();
  for (const r of rows) {
    const k = model.keyOf(r);
    const v = how === "count" ? 1 : toNum(r[yi]);
    if (Number.isFinite(v)) {
      const list = mid.get(k) ?? [];
      list.push(v);
      mid.set(k, list);
    }
    if (si >= 0) {
      const h = toNum(r[si]);
      if (Number.isFinite(h)) {
        const list = hi.get(k) ?? [];
        list.push(h);
        hi.set(k, list);
      }
    }
  }
  const pts = model.keys
    .map((k, i) => {
      const m = mid.has(k) ? agg(mid.get(k)!, how) : NaN;
      const h = hi.has(k) ? agg(hi.get(k)!, how) : NaN;
      const lo = Number.isFinite(h) ? Math.min(m, h) : m;
      const high = Number.isFinite(h) ? Math.max(m, h) : m;
      return { k, pos: model.pos[i]!, m, lo, hi: high };
    })
    .filter((p) => Number.isFinite(p.m));
  if (pts.length < 2) return "Fan needs at least two numeric points";

  const { mini } = env;
  const ymin = Math.min(...pts.map((p) => p.lo));
  const ymax = Math.max(...pts.map((p) => p.hi));
  const ys = niceTicks(ymin, ymax, 5, false);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const sx = (pos: number) => plot.left + pos * pw;
  const sy = (v: number) => plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * ph;

  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: null, y: [ys.min, ys.max] });

  if (si >= 0 && pts.some((p) => p.hi !== p.lo)) {
    ctx.fillStyle = withAlpha(env.single, Math.min(0.28, env.alpha * 0.4));
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = sx(p.pos);
      const y = sy(p.hi);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i]!;
      ctx.lineTo(sx(p.pos), sy(p.lo));
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = env.single;
  ctx.lineWidth = mini ? 1.2 : 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = sx(p.pos);
    const y = sy(p.m);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  for (const p of pts) {
    hitCircle(env, sx(p.pos), sy(p.m), 4, [[xi, p.k]], undefined, {
      columns: [fieldName(env, xi), fieldName(env, yi), si >= 0 ? fieldName(env, si) : "high"],
      row: [p.k, p.m, si >= 0 ? p.hi : null],
    });
  }
  if (!mini && env.opts.showDataLabels && pts.length > 0) {
    ctx.font = oddFont(env, 9, 600);
    ctx.textBaseline = "bottom";
    const endpoints = pts.length === 1 ? [pts[0]!] : [pts[0]!, pts[pts.length - 1]!];
    endpoints.forEach((p, idx) => {
      const lbl = formatDataValue(p.m);
      const px = sx(p.pos);
      const py = Math.max(plot.top + 11, sy(p.m) - 6);
      ctx.textAlign = idx === 0 ? "left" : "right";
      ctx.strokeStyle = env.ink.bg;
      ctx.lineWidth = 3;
      ctx.strokeText(lbl, px, py);
      ctx.fillStyle = env.ink.text;
      ctx.fillText(lbl, px, py);
    });
  }

  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, 0, 1, ys.min, ys.max, env.w, env.h, plot, env.look, {
    x: false,
    yFormat: (v) => formatAxisValue(v, ys.step),
  });
  drawOrderedXAxis(ctx, env, model, plot);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), fieldName(env, yi), env.look);
}
