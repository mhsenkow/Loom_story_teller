// =================================================================
// Loom — Combo chart (bars for yi + line for sizeField)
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
  hitRect,
  oddFont,
  orderedKeys,
  type OddEnv,
} from "./oddShared";

/** Bars for the primary measure and a line for the secondary (sizeField). */
export function drawCombo(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Combo needs an order column and a bar measure";
  if (si < 0) return "Combo needs a second measure for the line";
  const how = env.opts.yAggregate ?? "sum";
  const model = orderedKeys(rows, xi, env.mini ? 24 : 40, true);
  if (model.keys.length < 2) return "Combo needs at least two ordered positions";

  const barVals = new Map<string, number[]>();
  const lineVals = new Map<string, number[]>();
  for (const r of rows) {
    const k = model.keyOf(r);
    const bv = how === "count" ? 1 : toNum(r[yi]);
    const lv = toNum(r[si]);
    if (Number.isFinite(bv)) {
      const list = barVals.get(k) ?? [];
      list.push(bv);
      barVals.set(k, list);
    }
    if (Number.isFinite(lv)) {
      const list = lineVals.get(k) ?? [];
      list.push(lv);
      lineVals.set(k, list);
    }
  }
  const pts = model.keys.map((k, i) => ({
    k,
    pos: model.pos[i]!,
    bar: barVals.has(k) ? agg(barVals.get(k)!, how) : NaN,
    line: lineVals.has(k) ? agg(lineVals.get(k)!, "mean") : NaN,
  }));
  const bars = pts.filter((p) => Number.isFinite(p.bar));
  const lines = pts.filter((p) => Number.isFinite(p.line));
  if (!bars.length) return "No bar values to plot";

  const { mini } = env;
  const barMax = Math.max(...bars.map((p) => p.bar), 0);
  const lineLo = lines.length ? Math.min(...lines.map((p) => p.line)) : 0;
  const lineHi = lines.length ? Math.max(...lines.map((p) => p.line)) : 1;
  const ys = niceTicks(0, Math.max(barMax, 1e-9), 5, true);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const barW = Math.max(2, (pw / Math.max(1, model.keys.length)) * 0.55);
  const sx = (pos: number) => plot.left + pos * pw;
  const syBar = (v: number) => plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * ph;
  const syLine = (v: number) => plot.bottom - ((v - lineLo) / (lineHi - lineLo || 1)) * ph;

  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: null, y: [ys.min, ys.max] });

  for (const p of bars) {
    const x = sx(p.pos) - barW / 2;
    const y = syBar(p.bar);
    const h = plot.bottom - y;
    ctx.fillStyle = withAlpha(env.single, Math.max(0.55, env.alpha * 0.85));
    ctx.fillRect(x, y, barW, Math.max(1, h));
    hitRect(env, x, y, barW, Math.max(1, h), [[xi, p.k]], undefined, {
      columns: [fieldName(env, xi), fieldName(env, yi)],
      row: [p.k, p.bar],
    });
    if (!mini && env.opts.showDataLabels && barW >= 18) {
      const lbl = formatDataValue(p.bar);
      ctx.font = oddFont(env, 9);
      if (ctx.measureText(lbl).width <= barW + 8) {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.strokeStyle = env.ink.bg;
        ctx.lineWidth = 3;
        ctx.strokeText(lbl, sx(p.pos), Math.max(plot.top + 10, y - 3));
        ctx.fillStyle = env.ink.text;
        ctx.fillText(lbl, sx(p.pos), Math.max(plot.top + 10, y - 3));
      }
    }
  }

  if (lines.length >= 2) {
    const lineColor = env.colors[1 % env.colors.length]!;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = mini ? 1.2 : 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    lines.forEach((p, i) => {
      const x = sx(p.pos);
      const y = syLine(p.line);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    for (const p of lines) {
      const x = sx(p.pos);
      const y = syLine(p.line);
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(x, y, mini ? 1.6 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      hitCircle(env, x, y, 4, [[xi, p.k]], undefined, {
        columns: [fieldName(env, xi), fieldName(env, si)],
        row: [p.k, formatDataValue(p.line)],
      });
    }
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
