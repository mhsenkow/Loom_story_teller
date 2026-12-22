// =================================================================
// Loom — Statistical & distribution odd Canvas 2D renderers
// =================================================================
// ECDF, sparkline grid, KDE density, Q–Q plot, connected scatter, warming stripes, error bars.
import { fitTextEllipsis } from "../chartLayout";
import { formatDateCell } from "../dateFormat";
import { aggregateAxisTitle, formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawBandAxisY, drawChartGrid, drawChartTicks, type PlotRect } from "../chartLooks";
import { categoryIndex, inkTint, radiusFromPointSize, rampColor, sequentialStops, withAlpha, type SwatchEntry } from "../chartInk";
import { toNum, agg, jitter } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import { chartTypeRamp } from "../chartType";
import {
  type OddEnv, basePlot, dot, drawPanelLegend, fieldName,
  gridLook, hitCircle, hitRect, layoutFooter, legendEntriesFor, mark, multiplesGrid,
  oddFont, orderedKeys, percentLabel, plotAboveFooter, toTime,
} from "./oddShared";

// ---- ECDF ------------------------------------------------------------------

export function drawEcdf(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, _yi: number, ci: number) {
  if (xi < 0) return "ECDF needs a numeric column";
  const series = new Map<string, number[]>();
  const catIdx = categoryIndex(rows, ci);
  for (const r of rows) {
    const v = toNum(r[xi]);
    if (!Number.isFinite(v)) continue;
    const k = ci >= 0 ? String(r[ci]) : "";
    if (ci >= 0 && !series.has(k) && series.size >= 8) continue;
    let arr = series.get(k);
    if (!arr) series.set(k, (arr = []));
    arr.push(v);
  }
  const all = [...series.values()].flat();
  if (all.length < 3) return "ECDF needs at least three numeric values";
  const { mini, ink } = env;
  const xs = niceTicks(Math.min(...all), Math.max(...all), 5, true);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * pw;
  const sy = (p: number) => plot.bottom - p * ph;
  if (!mini) {
    drawChartGrid(ctx, env.w, env.h, plot, gridLook(env));
    // Median guide
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = inkTint(ink, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.left, Math.round(sy(0.5)) + 0.5);
    ctx.lineTo(plot.right, Math.round(sy(0.5)) + 0.5);
    ctx.stroke();
    ctx.restore();
  }
  const entries: SwatchEntry[] = [];
  ctx.lineCap = env.opts.lineCap ?? "round";
  ctx.lineJoin = env.opts.lineJoin ?? "round";
  for (const [k, vals] of series) {
    vals.sort((a, b) => a - b);
    const color = ci >= 0 ? env.colors[(catIdx.get(k) ?? 0) % env.colors.length]! : env.single;
    const n = vals.length;
    ctx.strokeStyle = color;
    ctx.lineWidth = mini ? 1.2 : 2;
    ctx.globalAlpha = Math.max(0.75, env.alpha);
    ctx.beginPath();
    ctx.moveTo(plot.left, sy(0));
    ctx.lineTo(sx(vals[0]!), sy(0));
    for (let i = 0; i < n; i++) {
      const x = sx(vals[i]!);
      ctx.lineTo(x, sy(i / n));
      ctx.lineTo(x, sy((i + 1) / n));
    }
    ctx.lineTo(plot.right, sy(1));
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Hover: ~40 evenly spaced quantiles per series.
    const step = Math.max(1, Math.floor(n / 40));
    for (let i = 0; i < n; i += step) {
      const p = (i + 1) / n;
      const match: [number, string][] = [[xi, String(vals[i])]];
      if (ci >= 0) match.push([ci, k]);
      hitCircle(env, sx(vals[i]!), sy(p), 4, match, undefined, {
        columns: [...(ci >= 0 ? [fieldName(env, ci)] : []), fieldName(env, xi), "share at or below"],
        row: [...(ci >= 0 ? [k] : []), vals[i]!, percentLabel(p)],
      });
    }
    if (ci >= 0) entries.push({ label: `${k} (n=${n})`, color, shape: "line" });
  }
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, 0, 1, env.w, env.h, plot, env.look, { yFormat: (v) => `${Math.round(v * 100)}%` });
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), "share of rows ≤ value", env.look);
  if (entries.length) drawPanelLegend(ctx, env, entries, fieldName(env, ci), plot, "bottom-right");
}

// ---- sparkline grid --------------------------------------------------------

export function drawSparkGrid(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || yi < 0) return "Sparkline grid needs an order column and a numeric column";
  const how = env.opts.yAggregate ?? "mean";
  const model = orderedKeys(rows, xi, env.mini ? 30 : 60, true);
  if (model.keys.length < 2) return "Need at least two points along the order column";
  const keyPos = new Map(model.keys.map((k, i) => [k, i]));
  const cap = env.opts.topN != null ? Math.max(2, Math.min(36, Math.round(env.opts.topN))) : env.mini ? 9 : 24;
  const panels = new Map<string, number[][]>();
  const volume = new Map<string, number>();
  for (const r of rows) {
    const v = env.opts.yAggregate === "count" ? 1 : toNum(r[yi]);
    if (!Number.isFinite(v)) continue;
    const p = keyPos.get(model.keyOf(r));
    if (p == null) continue;
    const name = ci >= 0 ? String(r[ci]) : fieldName(env, yi);
    let buckets = panels.get(name);
    if (!buckets) panels.set(name, (buckets = model.keys.map(() => [])));
    buckets[p]!.push(v);
    volume.set(name, (volume.get(name) ?? 0) + Math.abs(v));
  }
  const names = [...panels.keys()].sort((a, b) => volume.get(b)! - volume.get(a)!).slice(0, cap);
  if (!names.length) return "No numeric values to draw";
  const { mini, ink } = env;
  const series = names.map((name) =>
    panels.get(name)!.map((vs, i) => ({ i, v: vs.length ? agg(vs, how) : NaN })).filter((p) => Number.isFinite(p.v)),
  );
  const hidden = panels.size - names.length;
  const footer = layoutFooter(ctx, env, {
    caption: `${aggregateAxisTitle(how, fieldName(env, yi))} along ${fieldName(env, xi)} · each panel on its own scale${hidden > 0 ? ` · ${hidden} smaller panel${hidden === 1 ? "" : "s"} hidden` : ""}`,
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const grid = multiplesGrid(names.length, plot);
  const headH = mini ? 0 : chartTypeRamp(env.opts.axisFontSize).mark + 6;
  const n = model.keys.length;
  names.forEach((name, idx) => {
    const pts = series[idx]!;
    const gx = plot.left + (idx % grid.cols) * grid.cw;
    const gy = plot.top + Math.floor(idx / grid.cols) * grid.ch;
    const inner = { l: gx + 6, r: gx + grid.cw - 6, t: gy + headH + 4, b: gy + grid.ch - 6 };
    if (!mini) {
      ctx.strokeStyle = inkTint(ink, ink.light ? 0.1 : 0.12);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(gx + 2) + 0.5, Math.round(gy + 2) + 0.5, grid.cw - 4, grid.ch - 4);
    }
    if (pts.length < 1 || inner.b - inner.t < 6) return;
    const lo = Math.min(...pts.map((p) => p.v));
    const hi = Math.max(...pts.map((p) => p.v));
    const span = hi - lo || 1;
    const sx = (i: number) => inner.l + (n === 1 ? 0.5 : model.pos[i]!) * (inner.r - inner.l);
    const sy = (v: number) => inner.b - ((v - lo) / span) * (inner.b - inner.t);
    const color = env.colors[idx % env.colors.length]!;
    // Soft area under the line, then the line.
    ctx.beginPath();
    ctx.moveTo(sx(pts[0]!.i), inner.b);
    for (const p of pts) ctx.lineTo(sx(p.i), sy(p.v));
    ctx.lineTo(sx(pts[pts.length - 1]!.i), inner.b);
    ctx.closePath();
    ctx.fillStyle = withAlpha(color, 0.14 * env.alpha);
    ctx.fill();
    ctx.beginPath();
    pts.forEach((p, k) => (k ? ctx.lineTo(sx(p.i), sy(p.v)) : ctx.moveTo(sx(p.i), sy(p.v))));
    ctx.strokeStyle = withAlpha(color, env.alpha);
    ctx.lineWidth = mini ? 1 : 1.6;
    ctx.lineJoin = env.opts.lineJoin ?? "round";
    ctx.lineCap = env.opts.lineCap ?? "round";
    ctx.stroke();
    const lastP = pts[pts.length - 1]!;
    dot(ctx, sx(lastP.i), sy(lastP.v), mini ? 1.6 : 2.6, color, 1, mini ? null : ink.bg);
    for (const p of pts) {
      const match: [number, string][] = [];
      if (ci >= 0) match.push([ci, name]);
      hitCircle(env, sx(p.i), sy(p.v), 4, match, undefined, {
        columns: [...(ci >= 0 ? [fieldName(env, ci)] : []), fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi))],
        row: [...(ci >= 0 ? [name] : []), model.kind === "time" ? formatDateCell(model.keys[p.i]!) : model.keys[p.i]!, p.v],
      });
    }
    if (mini) return;
    ctx.font = oddFont(env, 10, 600);
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = ink.text;
    const valueText = formatDataValue(lastP.v);
    ctx.font = oddFont(env, 10);
    const valueW = ctx.measureText(valueText).width;
    ctx.font = oddFont(env, 10, 600);
    ctx.fillText(fitTextEllipsis(ctx, name, Math.max(20, grid.cw - 18 - valueW)), gx + 7, gy + 5);
    ctx.font = oddFont(env, 10);
    ctx.textAlign = "right";
    ctx.fillStyle = ink.muted;
    ctx.fillText(valueText, gx + grid.cw - 7, gy + 5);
  });
  footer.draw(footerTop);
}

// ---- density curve ---------------------------------------------------------

/** Gaussian KDE on an even grid; Silverman bandwidth. */
export function kde(vals: number[], lo: number, hi: number, n: number): number[] {
  const m = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / m;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, m - 1));
  const sorted = [...vals].sort((a, b) => a - b);
  const iqr = (sorted[Math.floor(m * 0.75)] ?? 0) - (sorted[Math.floor(m * 0.25)] ?? 0);
  const spread = Math.min(sd || Infinity, iqr > 0 ? iqr / 1.34 : Infinity);
  const bw = Math.max(1e-9, 0.9 * (Number.isFinite(spread) ? spread : (hi - lo) / 10 || 1) * m ** -0.2);
  const out = new Array<number>(n).fill(0);
  const k = 1 / (m * bw * Math.sqrt(2 * Math.PI));
  for (let i = 0; i < n; i++) {
    const x = lo + ((hi - lo) * i) / (n - 1);
    let s = 0;
    for (const v of vals) {
      const z = (x - v) / bw;
      if (z > -5 && z < 5) s += Math.exp(-0.5 * z * z);
    }
    out[i] = s * k;
  }
  return out;
}

export function seriesBy(rows: unknown[][], vi: number, ci: number, max = 8): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const r of rows) {
    const v = toNum(r[vi]);
    if (!Number.isFinite(v)) continue;
    const k = ci >= 0 ? String(r[ci]) : "";
    if (ci >= 0 && !out.has(k) && out.size >= max) continue;
    let arr = out.get(k);
    if (!arr) out.set(k, (arr = []));
    arr.push(v);
  }
  return out;
}

export function drawDensity(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, _yi: number, ci: number) {
  if (xi < 0) return "Density needs a numeric column";
  const series = [...seriesBy(rows, xi, ci).entries()].filter(([, v]) => v.length >= 3);
  if (!series.length) return "Density needs at least three numeric values";
  const all = series.flatMap(([, v]) => v);
  const { mini } = env;
  const xs = niceTicks(Math.min(...all), Math.max(...all), 5, true);
  const N = mini ? 60 : 160;
  const curves = series.map(([k, v]) => ({ k, n: v.length, vals: v, d: kde(v, xs.min, xs.max, N) }));
  const peak = Math.max(...curves.flatMap((c) => c.d));
  if (!(peak > 0)) return "Values are identical — no spread to draw";
  const ys = niceTicks(0, peak, 4, true);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * pw;
  const sy = (d: number) => plot.bottom - (d / (ys.max || 1)) * ph;
  const catIdx = categoryIndex(rows, ci);
  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: [ys.min, ys.max] });
  const entries: SwatchEntry[] = [];
  ctx.lineJoin = env.opts.lineJoin ?? "round";
  for (const c of curves) {
    const color = ci >= 0 ? env.colors[(catIdx.get(c.k) ?? 0) % env.colors.length]! : env.single;
    const xAt = (i: number) => sx(xs.min + ((xs.max - xs.min) * i) / (N - 1));
    // Soft fill fading to the baseline, then the curve.
    const grad = ctx.createLinearGradient(0, plot.top, 0, plot.bottom);
    // Many overlapping groups: lines only (fills would stack into a wash).
    grad.addColorStop(0, withAlpha(color, (curves.length > 1 ? 0.24 : 0.42) * env.alpha));
    grad.addColorStop(1, withAlpha(color, 0.03));
    if (curves.length <= 3) {
      ctx.beginPath();
      ctx.moveTo(xAt(0), plot.bottom);
      c.d.forEach((d, i) => ctx.lineTo(xAt(i), sy(d)));
      ctx.lineTo(xAt(N - 1), plot.bottom);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.beginPath();
    c.d.forEach((d, i) => (i ? ctx.lineTo(xAt(i), sy(d)) : ctx.moveTo(xAt(i), sy(d))));
    ctx.strokeStyle = withAlpha(color, env.alpha);
    ctx.lineWidth = mini ? 1.2 : 2;
    ctx.stroke();
    // Rug of raw values along the floor.
    if (!mini && curves.length <= 3 && c.vals.length <= 600) {
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const v of c.vals) {
        ctx.moveTo(Math.round(sx(v)) + 0.5, plot.bottom);
        ctx.lineTo(Math.round(sx(v)) + 0.5, plot.bottom - 5);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const sorted = [...c.vals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    for (let i = 0; i < N; i += Math.max(1, Math.floor(N / 40))) {
      const xv = xs.min + ((xs.max - xs.min) * i) / (N - 1);
      hitCircle(env, xAt(i), sy(c.d[i]!), 4, ci >= 0 ? [[ci, c.k]] : [], undefined, {
        columns: [...(ci >= 0 ? [fieldName(env, ci)] : []), fieldName(env, xi), "density", "rows", "median"],
        row: [...(ci >= 0 ? [c.k] : []), formatDataValue(xv), formatDataValue(c.d[i]!), c.n, median],
      });
    }
    if (ci >= 0) entries.push({ label: `${c.k} (n=${c.n})`, color, shape: "line" });
  }
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, ys.min, ys.max, env.w, env.h, plot, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), "density", env.look);
  if (entries.length) drawPanelLegend(ctx, env, entries, fieldName(env, ci), plot, "top-right");
}

// ---- Q–Q plot --------------------------------------------------------------

/** Inverse standard normal CDF (Acklam's rational approximation). */
export function normalQuantile(p: number): number {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p > 1 - lo) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
}

export function drawQq(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number) {
  if (xi < 0) return "Q–Q plot needs a numeric column";
  let vals = rows.map((r) => toNum(r[xi])).filter(Number.isFinite).sort((a, b) => a - b);
  if (vals.length < 5) return "Q–Q plot needs at least five numeric values";
  const cap = env.mini ? 200 : 1500;
  if (vals.length > cap) vals = Array.from({ length: cap }, (_, i) => vals[Math.round((i * (vals.length - 1)) / (cap - 1))]!);
  const n = vals.length;
  const pts = vals.map((v, i) => ({ z: normalQuantile((i + 0.5) / n), v }));
  const { mini, ink } = env;
  const xs = niceTicks(pts[0]!.z, pts[n - 1]!.z, 5, true);
  const ys = niceTicks(vals[0]!, vals[n - 1]!, 5, true);
  const plot = basePlot(env);
  const sx = (z: number) => plot.left + ((z - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const sy = (v: number) => plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * (plot.bottom - plot.top);
  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: [ys.min, ys.max] });
  // Reference line through the quartiles (robust to tails).
  const q1 = vals[Math.floor(n * 0.25)]!;
  const q3 = vals[Math.floor(n * 0.75)]!;
  const z1 = normalQuantile(0.25);
  const slope = (q3 - q1) / (2 * -z1 || 1);
  const icpt = q1 - slope * z1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.right - plot.left, plot.bottom - plot.top);
  ctx.clip();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = inkTint(ink, 0.55);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(sx(xs.min), sy(icpt + slope * xs.min));
  ctx.lineTo(sx(xs.max), sy(icpt + slope * xs.max));
  ctx.stroke();
  ctx.restore();
  const r = mini ? 1.6 : Math.max(2, Math.min(4, 180 / Math.sqrt(n)));
  // Points far from the line glow in the second palette color.
  const resid = pts.map((p) => Math.abs(p.v - (icpt + slope * p.z)));
  const rs = [...resid].sort((a, b) => a - b);
  const cut = rs[Math.floor(rs.length * 0.9)] ?? Infinity;
  const off = env.colors[1 % env.colors.length]!;
  pts.forEach((p, i) => {
    const far = resid[i]! > cut && resid[i]! > (q3 - q1) * 0.25;
    dot(ctx, sx(p.z), sy(p.v), r, far ? off : env.single, env.alpha, mini ? null : ink.bg);
    if (i % Math.max(1, Math.floor(n / 300)) === 0 || far) {
      hitCircle(env, sx(p.z), sy(p.v), Math.max(r, 4), [[xi, String(p.v)]], undefined, {
        columns: [fieldName(env, xi), "normal quantile", "percentile", "vs normal line"],
        row: [p.v, formatDataValue(p.z), percentLabel((i + 0.5) / n), formatDataValue(p.v - (icpt + slope * p.z))],
      });
    }
  });
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, ys.min, ys.max, env.w, env.h, plot, env.look, { xFormat: (v) => `${v > 0 ? "+" : ""}${formatAxisValue(v, xs.step)}σ` });
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, "Normal quantile", fieldName(env, xi), env.look);
  drawPanelLegend(ctx, env, [
    { label: "Normal line", color: inkTint(ink, 0.55), shape: "line" },
    { label: "Farthest 10%", color: off },
  ], undefined, plot, "top-left");
}

// ---- connected scatter -----------------------------------------------------

export function drawConnectedScatter(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, _ci: number, si: number) {
  if (xi < 0 || yi < 0) return "Connected scatter needs two numeric columns";
  type P = { x: number; y: number; o: number; label: string; ri: number };
  // No Order chosen: follow a date column when the table has one, else row order.
  if (si < 0) {
    for (let c = 0; c < env.columns.length && si < 0; c++) {
      if (c === xi || c === yi) continue;
      const sample = rows.slice(0, 30).map((r) => r[c]);
      if (sample.length && sample.filter((v) => typeof v !== "number" && Number.isFinite(toTime(v))).length >= sample.length * 0.8) si = c;
    }
  }
  let pts: P[] = [];
  rows.forEach((r, i) => {
    const x = toNum(r[xi]);
    const y = toNum(r[yi]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const raw = si >= 0 ? r[si] : i;
    const t = si >= 0 ? (Number.isFinite(toTime(raw)) ? toTime(raw) : toNum(raw)) : i;
    if (!Number.isFinite(t)) return;
    pts.push({ x, y, o: t, label: si >= 0 ? String(raw) : String(i + 1), ri: i });
  });
  if (pts.length < 3) return "Need at least three points to connect";
  pts.sort((a, b) => a.o - b.o);
  // Many rows per step: average each order value into one point.
  const byO = new Map<number, P[]>();
  for (const p of pts) {
    let g = byO.get(p.o);
    if (!g) byO.set(p.o, (g = []));
    g.push(p);
  }
  pts = [...byO.values()].map((g) => ({ ...g[0]!, x: g.reduce((s, p) => s + p.x, 0) / g.length, y: g.reduce((s, p) => s + p.y, 0) / g.length }));
  // A long order reads as noise: fold it into ~40 equal steps, averaging each.
  const steps = env.mini ? 24 : 40;
  if (pts.length > steps * 1.5) {
    const lo = pts[0]!.o;
    const width = (pts[pts.length - 1]!.o - lo) / steps || 1;
    const bins = new Map<number, P[]>();
    for (const p of pts) {
      const b = Math.min(steps - 1, Math.floor((p.o - lo) / width));
      let g = bins.get(b);
      if (!g) bins.set(b, (g = []));
      g.push(p);
    }
    pts = [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => ({
      ...g[0]!,
      x: g.reduce((s, p) => s + p.x, 0) / g.length,
      y: g.reduce((s, p) => s + p.y, 0) / g.length,
    }));
  }
  const { mini, ink } = env;
  const xs = niceTicks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), 5, true);
  const ys = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), 5, true);
  const plot = basePlot(env);
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const sy = (v: number) => plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * (plot.bottom - plot.top);
  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: [ys.min, ys.max] });
  const stops = sequentialStops(ink, env.opts.continuousStops);
  const colorAt = (i: number) => rampColor(stops, 0.25 + 0.75 * (i / Math.max(1, pts.length - 1)));
  ctx.lineCap = env.opts.lineCap ?? "round";
  ctx.lineJoin = env.opts.lineJoin ?? "round";
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    ctx.strokeStyle = colorAt(i);
    ctx.globalAlpha = Math.max(0.6, env.alpha);
    ctx.lineWidth = mini ? 1 : 1.8;
    ctx.beginPath();
    ctx.moveTo(sx(a.x), sy(a.y));
    ctx.lineTo(sx(b.x), sy(b.y));
    ctx.stroke();
    // Small chevron mid-segment shows travel direction.
    const len = Math.hypot(sx(b.x) - sx(a.x), sy(b.y) - sy(a.y));
    if (!mini && len > 22 && pts.length <= 120) {
      const ang = Math.atan2(sy(b.y) - sy(a.y), sx(b.x) - sx(a.x));
      const mx = (sx(a.x) + sx(b.x)) / 2;
      const my = (sy(a.y) + sy(b.y)) / 2;
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(ang) * 4, my + Math.sin(ang) * 4);
      ctx.lineTo(mx + Math.cos(ang + 2.5) * 4, my + Math.sin(ang + 2.5) * 4);
      ctx.lineTo(mx + Math.cos(ang - 2.5) * 4, my + Math.sin(ang - 2.5) * 4);
      ctx.closePath();
      ctx.fillStyle = colorAt(i);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  const r = mini ? 1.6 : radiusFromPointSize(env.opts.pointSize, pts.length > 150 ? 2.2 : 3.4);
  pts.forEach((p, i) => {
    mark(ctx, env, rows[p.ri], sx(p.x), sy(p.y), i === 0 || i === pts.length - 1 ? r * 1.5 : r, colorAt(i), 1, mini ? null : ink.bg);
    hitCircle(env, sx(p.x), sy(p.y), Math.max(r, 4), [[xi, String(rows[p.ri]![xi])], [yi, String(rows[p.ri]![yi])]], p.ri, {
      columns: [si >= 0 ? `${fieldName(env, si)} (from)` : "step", `${fieldName(env, xi)} (mean)`, `${fieldName(env, yi)} (mean)`],
      row: [/^\d{4}-\d{2}-\d{2}/.test(p.label) ? formatDateCell(p.label) : p.label, p.x, p.y],
    });
  });
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, ys.min, ys.max, env.w, env.h, plot, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), fieldName(env, yi), env.look);
  // Label the journey's ends.
  const when = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? formatDateCell(v) : v);
  ctx.font = oddFont(env, 10, 600);
  ctx.textBaseline = "bottom";
  const s0 = pts[0]!;
  const s1 = pts[pts.length - 1]!;
  const crowded = Math.abs(sy(s0.y) - sy(s1.y)) < 18 && Math.abs(sx(s0.x) - sx(s1.x)) < 170;
  for (const [p, tag] of [[s0, "start"], [s1, "end"]] as const) {
    const x = sx(p.x);
    const below = crowded && tag === "end";
    ctx.textBaseline = below ? "top" : "bottom";
    const y = below ? sy(p.y) + r * 1.5 + 3 : sy(p.y) - r * 1.5 - 3;
    const text = fitTextEllipsis(ctx, `${tag} · ${when(p.label)}`, 160);
    ctx.textAlign = x > (plot.left + plot.right) / 2 ? "right" : "left";
    ctx.strokeStyle = ink.bg;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = ink.text;
    ctx.fillText(text, x, y);
  }
}

// ---- warming stripes -------------------------------------------------------

export function drawStripes(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0 || yi < 0) return "Stripes need an order column and a numeric column";
  const maxKeys =
    env.opts.topN != null
      ? Math.max(2, Math.min(240, Math.round(env.opts.topN)))
      : env.mini
        ? 40
        : 90;
  const model = orderedKeys(rows, xi, maxKeys, true);
  const sums = new Map<string, number[]>();
  for (const r of rows) {
    const v = env.opts.yAggregate === "count" ? 1 : toNum(r[yi]);
    if (!Number.isFinite(v)) continue;
    const k = model.keyOf(r);
    let arr = sums.get(k);
    if (!arr) sums.set(k, (arr = []));
    arr.push(v);
  }
  const how = env.opts.yAggregate ?? "mean";
  const pts = model.keys.map((k) => ({ k, v: sums.has(k) ? agg(sums.get(k)!, how) : NaN })).filter((p) => Number.isFinite(p.v));
  if (pts.length < 3) return "Stripes need at least three ordered values";
  const { mini, ink } = env;
  const mean = pts.reduce((a, p) => a + p.v, 0) / pts.length;
  // Scale to ±2.5σ (capped at the extreme) so typical swings show real color.
  const sd = Math.sqrt(pts.reduce((a, p) => a + (p.v - mean) ** 2, 0) / pts.length);
  const dev = Math.min(Math.max(...pts.map((p) => Math.abs(p.v - mean))), 2.5 * sd) || 1;
  // Diverging around the series mean: the palette's first color below, its last above,
  // through a neutral middle — any palette (auto is Cool–Warm) reads as cooler vs warmer.
  const cs = env.opts.continuousStops?.length ? env.opts.continuousStops : env.colors;
  const stops = [cs[0]!, inkTint(ink, 0.78), cs[cs.length - 1]!];
  const colorAt = (v: number) => rampColor(stops, 0.5 + (0.5 * (v - mean)) / dev);
  const measure = aggregateAxisTitle(how, fieldName(env, yi));
  const footer = layoutFooter(ctx, env, {
    ramp: { min: mean - dev, max: mean + dev, colorAt, title: `${measure} vs its average (${formatDataValue(mean)})`, endLabels: ["below", "above"] },
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const bottom = mini ? plot.bottom : plot.bottom - 16;
  const sw = (plot.right - plot.left) / pts.length;
  pts.forEach((p, i) => {
    const x = plot.left + i * sw;
    ctx.fillStyle = withAlpha(colorAt(p.v), env.alpha);
    ctx.fillRect(Math.floor(x), plot.top, Math.ceil(sw) + 0.5, bottom - plot.top);
    hitRect(env, x, plot.top, sw, bottom - plot.top, [], undefined, {
      columns: [fieldName(env, xi), measure, "vs average"],
      row: [model.kind === "time" ? formatDateCell(p.k) : p.k, p.v, `${p.v >= mean ? "+" : ""}${formatDataValue(p.v - mean)}`],
    }, { x, y: plot.top, w: sw, h: bottom - plot.top });
  });
  if (!mini) {
    const when = (v: string) => (model.kind === "time" ? formatDateCell(v).slice(0, 10) : v);
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(fitTextEllipsis(ctx, when(pts[0]!.k), 140), plot.left, bottom + 4);
    ctx.textAlign = "right";
    ctx.fillText(fitTextEllipsis(ctx, when(pts[pts.length - 1]!.k), 140), plot.right, bottom + 4);
  }
  footer.draw(footerTop);
}


// ---- mean ± CI dot plot ----------------------------------------------------

export function drawErrorBars(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || yi < 0) return "Needs a category and a numeric column";
  const groups = new Map<string, { vals: number[]; ris: number[]; ri: number }>();
  rows.forEach((r, i) => {
    const v = toNum(r[yi]);
    if (!Number.isFinite(v)) return;
    const k = String(r[xi] ?? "");
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { vals: [], ris: [], ri: i }));
    g.vals.push(v);
    g.ris.push(i);
  });
  const cap = env.opts.topN != null ? Math.max(2, Math.min(40, Math.round(env.opts.topN))) : 20;
  const rawStats = [...groups.entries()]
    .map(([k, g]) => {
      const n = g.vals.length;
      const mean = g.vals.reduce((a, b) => a + b, 0) / n;
      const sd = n > 1 ? Math.sqrt(g.vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
      const half = n > 1 ? 1.96 * (sd / Math.sqrt(n)) : 0;
      return { k, n, mean, lo: mean - half, hi: mean + half, vals: g.vals, ris: g.ris, ri: g.ri };
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, cap);
  const stats = sortCategoryEntries(rawStats, env.opts.sortOrder, (s) => s.k, (s) => s.mean);
  if (!stats.length) return "No numeric values per group";
  const { mini, ink } = env;
  const all = stats.flatMap((s) => [s.lo, s.hi, ...(mini ? [] : s.vals)]);
  const xs = niceTicks(Math.min(...all), Math.max(...all), 5, true);
  const base = basePlot(env);
  ctx.font = oddFont(env, 10);
  const gutter = mini ? 0 : Math.min((base.right - base.left) * 0.3, Math.max(...stats.map((s) => ctx.measureText(s.k).width)) + 12);
  const plot: PlotRect = { ...base, left: base.left + gutter };
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const band = (plot.bottom - plot.top) / stats.length;
  const catIdx = categoryIndex(rows, ci);
  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: null });
  const grand = stats.reduce((a, s) => a + s.mean * s.n, 0) / stats.reduce((a, s) => a + s.n, 0);
  if (!mini) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = inkTint(ink, 0.4);
    ctx.beginPath();
    ctx.moveTo(Math.round(sx(grand)) + 0.5, plot.top);
    ctx.lineTo(Math.round(sx(grand)) + 0.5, plot.bottom);
    ctx.stroke();
    ctx.restore();
  }
  const r = Math.max(2, Math.min(radiusFromPointSize(env.opts.pointSize, 6), band * 0.22));
  stats.forEach((s, i) => {
    const cy = plot.top + (i + 0.5) * band;
    // Color splits the raw dots; the estimate stays in ink so it reads over them.
    const color = ci >= 0 ? ink.text : env.single;
    const dotColor = (j: number) => (ci >= 0 ? env.colors[(catIdx.get(String(rows[s.ris[j]!]![ci])) ?? 0) % env.colors.length]! : color);
    // Raw values as a faint jittered strip behind the estimate.
    if (!mini && s.vals.length <= 300) {
      s.vals.forEach((v, j) => {
        const jy = cy + (jitter(s.k, j) - 0.5) * band * 0.55;
        ctx.fillStyle = withAlpha(dotColor(j), (ci >= 0 ? 0.5 : 0.22) * env.alpha);
        ctx.beginPath();
        ctx.arc(sx(v), jy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.strokeStyle = withAlpha(color, env.alpha);
    ctx.lineWidth = mini ? 1.2 : 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx(s.lo), cy);
    ctx.lineTo(sx(s.hi), cy);
    ctx.moveTo(sx(s.lo), cy - r * 0.8);
    ctx.lineTo(sx(s.lo), cy + r * 0.8);
    ctx.moveTo(sx(s.hi), cy - r * 0.8);
    ctx.lineTo(sx(s.hi), cy + r * 0.8);
    ctx.stroke();
    mark(ctx, env, rows[s.ri], sx(s.mean), cy, r, color, env.alpha, mini ? null : ink.bg);
    hitRect(env, plot.left, cy - band / 2, plot.right - plot.left, band, [[xi, s.k]], s.ri, {
      columns: [fieldName(env, xi), `${fieldName(env, yi)} (mean)`, "95% CI", "rows"],
      row: [s.k, s.mean, `${formatDataValue(s.lo)} – ${formatDataValue(s.hi)}`, s.n],
    }, { x: sx(s.lo) - r, y: cy - r, w: sx(s.hi) - sx(s.lo) + 2 * r, h: 2 * r });
    if (!mini && env.opts.showDataLabels) {
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const lx = sx(s.hi) + r + 4;
      if (lx < plot.right - 24) ctx.fillText(formatDataValue(s.mean), lx, cy);
    }
  });
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, 0, 1, env.w, env.h, plot, env.look, { y: false });
  drawBandAxisY(ctx, stats.map((s) => s.k), stats.map((_, i) => plot.top + (i + 0.5) * band), band, plot.left - 6, gutter - 8, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, `${fieldName(env, yi)} · mean with 95% interval`, null, env.look);
  if (ci >= 0 && stats.some((st) => st.vals.length <= 300)) drawPanelLegend(ctx, env, legendEntriesFor(rows, ci, env.colors), fieldName(env, ci), plot, "bottom-right");
}


