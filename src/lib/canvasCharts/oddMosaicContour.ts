// =================================================================
// Loom — Mosaic tile & density contour charts
// =================================================================
import { aggregateAxisTitle, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawChartTicks } from "../chartLooks";
import { categoryIndex, drawRampKey, drawSwatchRow, inkOn, rampColor, sequentialStops, withAlpha } from "../chartInk";
import { fitTextEllipsis } from "../chartLayout";
import { chartTypeRamp } from "../chartType";
import { toNum } from "../oddChartsRec";
import { addDensityCell, densityValue, type DensityCell } from "./densityCells";
import { basePlot, fieldName, hitRect, oddFont, percentLabel, type OddEnv } from "./oddShared";
export function drawMosaic(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || ci < 0) return "Mosaic needs two category columns";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const xs = [...new Set(rows.map((r) => String(r[xi])))].slice(0, 10);
  const catIdx = categoryIndex(rows, ci);
  const ys = [...catIdx.keys()].slice(0, 8);
  const cells = new Map<string, DensityCell>();
  rows.forEach((r, i) => {
    const a = String(r[xi]);
    const b = String(r[ci]);
    if (xs.includes(a) && ys.includes(b)) addDensityCell(cells, JSON.stringify([a, b]), r[yi], i);
  });
  const cell = new Map<string, number>();
  for (const [key, stats] of cells) {
    const value = densityValue(stats, yi < 0 ? "count" : how);
    if (value != null && value > 0) cell.set(key, value);
  }
  const colTotals = xs.map((a) => ys.reduce((s, b) => s + (cell.get(JSON.stringify([a, b])) ?? 0), 0));
  const grand = colTotals.reduce((a, b) => a + b, 0);
  if (!(grand > 0)) return "No positive values to mosaic";
  const { mini, ink } = env;
  const legend = ys.map((b) => ({ label: b, color: env.colors[(catIdx.get(b) ?? 0) % env.colors.length]! }));
  const base = basePlot(env);
  const showLegend = !mini && env.opts.legendPosition !== "none";
  const legH = !showLegend ? 0 : drawSwatchRow(ctx, legend, 0, 0, base.right - base.left, ink, env.font, { axisFontSize: env.opts.axisFontSize, measureOnly: true, maxRows: 2 });
  const plot = mini ? base : { ...base, bottom: Math.min(base.bottom, env.h - 6 - legH - 22) };
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  let xCursor = plot.left;
  const gap = mini ? 1 : 2;
  xs.forEach((a, ai) => {
    const colW = (colTotals[ai]! / grand) * pw;
    if (colW <= 0) return;
    let yCursor = plot.top;
    const colTotal = colTotals[ai]! || 1;
    ys.forEach((b) => {
      const v = cell.get(JSON.stringify([a, b])) ?? 0;
      const segH = (v / colTotal) * ph;
      if (segH <= 0) return;
      const color = env.colors[(catIdx.get(b) ?? 0) % env.colors.length]!;
      ctx.fillStyle = color;
      ctx.globalAlpha = Math.max(0.8, env.alpha);
      ctx.fillRect(xCursor, yCursor, Math.max(0, colW - gap), Math.max(0, segH - gap));
      ctx.globalAlpha = 1;
      hitRect(env, xCursor, yCursor, Math.max(1, colW - gap), Math.max(1, segH - gap), [[xi, a], [ci, b]], undefined, {
        columns: [fieldName(env, xi), fieldName(env, ci), aggregateAxisTitle(how, fieldName(env, yi) || null), "Share"],
        row: [a, b, formatDataValue(v), percentLabel(v / colTotal)],
      });
      if (!mini && colW - gap >= 30 && segH - gap >= 14) {
        ctx.font = oddFont(env, 10);
        ctx.fillStyle = inkOn(color);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(percentLabel(v / colTotal), xCursor + (colW - gap) / 2, yCursor + (segH - gap) / 2);
      }
      yCursor += segH;
    });
    if (!mini && colW >= 18) {
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fitTextEllipsis(ctx, a, colW - 4), xCursor + colW / 2, plot.bottom + 4);
    }
    xCursor += colW;
  });
  if (mini) return;
  ctx.font = oddFont(env, 10);
  ctx.fillStyle = ink.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const p of [0, 0.25, 0.5, 0.75, 1]) ctx.fillText(`${Math.round(p * 100)}%`, plot.left - 6, plot.bottom - p * ph);
  ctx.save();
  ctx.translate(Math.max(chartTypeRamp(env.opts.axisFontSize).tick, plot.left - ctx.measureText("100%").width - chartTypeRamp(env.opts.axisFontSize).tick - 12), (plot.top + plot.bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillText(fitTextEllipsis(ctx, `Share within ${fieldName(env, xi)} · width = ${aggregateAxisTitle(how, fieldName(env, yi) || null).toLowerCase()}`, ph), 0, 0);
  ctx.restore();
  if (showLegend) drawSwatchRow(ctx, legend, plot.left, plot.bottom + 20, pw, ink, env.font, { axisFontSize: env.opts.axisFontSize, maxRows: 2, align: "center" });
}

// ---- contour ---------------------------------------------------------------

/** Marching-squares segments for one threshold on a scalar grid (grid[j][i]). */
export function isoSegments(grid: number[][], th: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const gh = grid.length;
  const gw = grid[0]?.length ?? 0;
  const lerp = (a: number, b: number) => (a === b ? 0.5 : (th - a) / (b - a));
  for (let j = 0; j < gh - 1; j++) {
    for (let i = 0; i < gw - 1; i++) {
      const a = grid[j]![i]!;
      const b = grid[j]![i + 1]!;
      const c = grid[j + 1]![i + 1]!;
      const d = grid[j + 1]![i]!;
      const code = (a > th ? 8 : 0) | (b > th ? 4 : 0) | (c > th ? 2 : 0) | (d > th ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top: [number, number] = [i + lerp(a, b), j];
      const right: [number, number] = [i + 1, j + lerp(b, c)];
      const bottom: [number, number] = [i + lerp(d, c), j + 1];
      const left: [number, number] = [i, j + lerp(a, d)];
      const seg = (p: [number, number], q: [number, number]) => out.push([p[0], p[1], q[0], q[1]]);
      switch (code) {
        case 1: case 14: seg(left, bottom); break;
        case 2: case 13: seg(bottom, right); break;
        case 3: case 12: seg(left, right); break;
        case 4: case 11: seg(top, right); break;
        case 6: case 9: seg(top, bottom); break;
        case 7: case 8: seg(left, top); break;
        case 5: seg(left, top); seg(bottom, right); break;
        case 10: seg(top, right); seg(left, bottom); break;
      }
    }
  }
  return out;
}

export function drawContour(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0 || yi < 0) return "Contour needs two numeric columns";
  const pts = rows
    .map((r) => ({ x: toNum(r[xi]), y: toNum(r[yi]) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .slice(0, env.mini ? 400 : 4000);
  if (pts.length < 4) return "Contour needs at least four numeric points";
  const { mini, ink } = env;
  const xs = niceTicks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), 5, true);
  const ys = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), 5, true);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const gw = mini ? 30 : Math.max(24, Math.min(80, Math.round(pw / 8)));
  const gh = mini ? 22 : Math.max(18, Math.min(60, Math.round(ph / 8)));
  const grid = Array.from({ length: gh + 1 }, () => new Array<number>(gw + 1).fill(0));
  const sigma = Math.max(1.2, Math.min(gw, gh) / 14);
  const reach = Math.ceil(sigma * 2.5);
  for (const p of pts) {
    const gx = ((p.x - xs.min) / (xs.max - xs.min || 1)) * gw;
    const gy = (1 - (p.y - ys.min) / (ys.max - ys.min || 1)) * gh;
    const i0 = Math.round(gx);
    const j0 = Math.round(gy);
    for (let jj = j0 - reach; jj <= j0 + reach; jj++) {
      for (let ii = i0 - reach; ii <= i0 + reach; ii++) {
        if (ii < 0 || jj < 0 || ii > gw || jj > gh) continue;
        grid[jj]![ii]! += Math.exp(-((ii - gx) ** 2 + (jj - gy) ** 2) / (2 * sigma * sigma));
      }
    }
  }
  let gmax = 0;
  for (const row of grid) for (const v of row) gmax = Math.max(gmax, v);
  if (!(gmax > 0)) return "No point density to draw";
  const stops = sequentialStops(ink, env.opts.continuousStops);
  const colorAt = (t: number) => rampColor(stops, t);
  const cellW = pw / gw;
  const cellH = ph / gh;
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const t = (grid[j]![i]! + grid[j]![i + 1]! + grid[j + 1]![i]! + grid[j + 1]![i + 1]!) / (4 * gmax);
      if (t < 0.04) continue;
      ctx.fillStyle = withAlpha(colorAt(t), env.alpha);
      ctx.fillRect(plot.left + i * cellW, plot.top + j * cellH, cellW + 0.6, cellH + 0.6);
    }
  }
  // No points are drawn: register coarse density blocks (4×4 cells) as summary rects.
  const blk = 4;
  for (let j = 0; j < gh; j += blk) {
    for (let i = 0; i < gw; i += blk) {
      const j1 = Math.min(gh, j + blk);
      const i1 = Math.min(gw, i + blk);
      let sum = 0;
      let n = 0;
      for (let jj = j; jj <= j1; jj++) for (let ii = i; ii <= i1; ii++) { sum += grid[jj]![ii]!; n++; }
      const t = sum / (n * gmax);
      if (t < 0.04) continue;
      const x0v = xs.min + (i / gw) * (xs.max - xs.min);
      const x1v = xs.min + (i1 / gw) * (xs.max - xs.min);
      const y1v = ys.max - (j / gh) * (ys.max - ys.min);
      const y0v = ys.max - (j1 / gh) * (ys.max - ys.min);
      hitRect(env, plot.left + i * cellW, plot.top + j * cellH, (i1 - i) * cellW, (j1 - j) * cellH, [], undefined, {
        columns: [fieldName(env, xi), fieldName(env, yi), "Density"],
        row: [`${formatDataValue(x0v)}–${formatDataValue(x1v)}`, `${formatDataValue(y0v)}–${formatDataValue(y1v)}`, percentLabel(t)],
      });
    }
  }
  const levels = [0.2, 0.4, 0.6, 0.8];
  for (const th of levels) {
    const segs = isoSegments(grid.map((r) => r.map((v) => v / gmax)), th);
    ctx.strokeStyle = th >= 0.6 ? inkOn(colorAt(th)) : withAlpha(ink.text, 0.45);
    ctx.globalAlpha = env.alpha;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of segs) {
      ctx.moveTo(plot.left + x0 * cellW, plot.top + y0 * cellH);
      ctx.lineTo(plot.left + x1 * cellW, plot.top + y1 * cellH);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, ys.min, ys.max, env.w, env.h, plot, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), fieldName(env, yi), env.look);
  const kw = Math.max(90, Math.min(150, pw * 0.3));
  drawRampKey(ctx, {
    x: plot.right - kw - 6,
    y: plot.top + 6,
    width: kw,
    min: 0,
    max: 1,
    colorAt,
    title: "Point density",
    endLabels: ["Sparse", "Dense"],
    ink,
    axisFontSize: env.opts.axisFontSize, fontFamily: env.font,
    panel: true,
  });
}

