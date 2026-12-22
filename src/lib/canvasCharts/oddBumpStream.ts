// =================================================================
// Loom — Odd chart family: bump, streamgraph, horizon, spiral
// =================================================================

import { fitTextEllipsis } from "../chartLayout";
import { formatDateCell } from "../dateFormat";
import { aggregateAxisTitle, formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame } from "../chartLooks";
import { categoryIndex, dodgeLabels, inkOn, inkTint, mixColor, radiusFromPointSize, rampColor, sequentialStops, withAlpha, type SwatchEntry } from "../chartInk";
import { toNum, agg } from "../oddChartsRec";

import { chartTypeRamp } from "../chartType";
import {
  type OddEnv,
  oddFont,
  hitCircle,
  fieldName,
  basePlot,
  legendEntriesFor,
  mark,
  drawPanelLegend,
  layoutFooter,
  plotAboveFooter,
  orderedKeys,
  drawOrderedXAxis,
} from "./oddShared";
export function drawBump(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || yi < 0) return "Bump chart needs an order column and a numeric column";
  if (ci < 0) return "Bump charts rank series — choose a color (series) field";
  const model = orderedKeys(rows, xi, 20, true);
  if (model.keys.length < 2) return "Bump chart needs at least two positions to rank across";
  const { mini, ink } = env;
  const catIdx = categoryIndex(rows, ci);
  const cell = new Map<string, number[]>();
  const totals = new Map<string, number>();
  const seriesRow = new Map<string, unknown[]>();
  const rowIndexOf = new Map<unknown[], number>();
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri]!;
    const v = toNum(r[yi]);
    if (!Number.isFinite(v)) continue;
    const s = String(r[ci]);
    if (!seriesRow.has(s)) {
      seriesRow.set(s, r);
      rowIndexOf.set(r, ri);
    }
    const key = `${model.keyOf(r)}||${s}`;
    const l = cell.get(key) ?? [];
    l.push(v);
    cell.set(key, l);
    totals.set(s, (totals.get(s) ?? 0) + v);
  }
  const bumpCap = env.opts.topN != null ? Math.max(2, Math.min(16, Math.round(env.opts.topN))) : 8;
  const series = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, bumpCap).map(([s]) => s);
  if (series.length < 2) return "Bump chart needs at least two series to rank";
  const ranks = model.keys.map((x) => {
    const scored = series
      .map((s) => ({ s, v: cell.get(`${x}||${s}`) }))
      .filter((e) => e.v && e.v.length)
      .map((e) => ({ s: e.s, v: agg(e.v!, "mean") }))
      .sort((a, b) => b.v - a.v);
    const m = new Map<string, number>();
    scored.forEach((sc, i) => m.set(sc.s, i + 1));
    return m;
  });
  const deltaMode = env.opts.bumpMode === "delta";
  const values = ranks.map((m, i) => {
    if (!deltaMode || i === 0) return m;
    const prev = ranks[i - 1]!;
    const out = new Map<string, number>();
    for (const s of series) {
      const cur = m.get(s);
      const p = prev.get(s);
      if (cur != null && p != null) out.set(s, p - cur); // positive = climbed
    }
    return out;
  });
  const maxRank = series.length;
  const deltaSpan = deltaMode
    ? Math.max(1, ...values.flatMap((m) => [...m.values()].map((v) => Math.abs(v))))
    : 0;
  ctx.font = oddFont(env, 10);
  const labelW = mini ? 0 : Math.min(130, Math.max(...series.map((s) => ctx.measureText(s).width)) + 18);
  const base = basePlot(env);
  const plot = mini ? base : { ...base, left: base.left + 6, right: Math.min(base.right, env.w - labelW - 10) };
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const xAt = (i: number) => plot.left + model.pos[i]! * pw;
  const yAt = (rank: number) => plot.top + ((rank - 1) / Math.max(1, maxRank - 1)) * ph;
  const yAtDelta = (d: number) => plot.top + ((deltaSpan - d) / (2 * deltaSpan || 1)) * ph;
  if (!mini) {
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.1 : 0.12);
    ctx.lineWidth = 1;
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    if (deltaMode) {
      for (const d of [-deltaSpan, 0, deltaSpan]) {
        const y = Math.round(yAtDelta(d)) + 0.5;
        ctx.strokeStyle = d === 0 ? inkTint(ink, ink.light ? 0.32 : 0.4) : inkTint(ink, ink.light ? 0.1 : 0.12);
        ctx.lineWidth = d === 0 ? 1.25 : 1;
        ctx.beginPath();
        ctx.moveTo(plot.left, y);
        ctx.lineTo(plot.right, y);
        ctx.stroke();
        ctx.fillText(d === 0 ? "0" : d > 0 ? `↑${d}` : `↓${Math.abs(d)}`, plot.left - 8, y);
      }
    } else {
      const every = Math.max(1, Math.ceil(12 / Math.max(1, ph / Math.max(1, maxRank - 1))));
      for (let k = 1; k <= maxRank; k++) {
        const y = Math.round(yAt(k)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(plot.left, y);
        ctx.lineTo(plot.right, y);
        ctx.stroke();
        if ((k - 1) % every === 0) ctx.fillText(`#${k}`, plot.left - 8, y);
      }
    }
    drawOrderedXAxis(ctx, env, model, plot);
    drawAxisFieldLabels(
      ctx,
      env.w,
      env.h,
      env.pad,
      fieldName(env, xi),
      deltaMode ? `Δ rank by ${fieldName(env, yi)}` : `Rank by ${fieldName(env, yi)}`,
      env.look,
    );
  }
  const ends: { s: string; y: number; color: string }[] = [];
  series.forEach((s) => {
    const color = env.colors[(catIdx.get(s) ?? 0) % env.colors.length]!;
    ctx.strokeStyle = color;
    ctx.lineWidth = mini ? 1.5 : 2.5;
    ctx.lineJoin = env.opts.lineJoin ?? "round";
    ctx.globalAlpha = Math.max(0.7, env.alpha);
    ctx.beginPath();
    let pen = false;
    let last: { x: number; y: number } | null = null;
    model.keys.forEach((_, i) => {
      const v = values[i]!.get(s);
      if (v == null) {
        pen = false;
        return;
      }
      const x = xAt(i);
      const y = deltaMode ? yAtDelta(v) : yAt(v);
      if (!pen) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      pen = true;
      last = { x, y };
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (!mini) {
      const pr = radiusFromPointSize(env.opts.pointSize, 3.2);
      model.keys.forEach((_, i) => {
        const v = values[i]!.get(s);
        if (v == null) return;
        const px = xAt(i);
        const py = deltaMode ? yAtDelta(v) : yAt(v);
        mark(ctx, env, seriesRow.get(s), px, py, pr, color, 1, ink.bg);
        if (env.opts.showDataLabels && model.keys.length <= 14) {
          const lbl = deltaMode ? (v === 0 ? "0" : v > 0 ? `↑${v}` : `↓${Math.abs(v)}`) : `#${v}`;
          ctx.font = oddFont(env, 9);
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.strokeStyle = ink.bg;
          ctx.lineWidth = 3;
          ctx.strokeText(lbl, px, py - pr - 2);
          ctx.fillStyle = ink.text;
          ctx.fillText(lbl, px, py - pr - 2);
        }
      });
    }
    const sRow = seriesRow.get(s);
    const sRi = sRow ? rowIndexOf.get(sRow) : undefined;
    model.keys.forEach((key, i) => {
      const v = values[i]!.get(s);
      if (v == null) return;
      const rank = ranks[i]!.get(s);
      hitCircle(env, xAt(i), deltaMode ? yAtDelta(v) : yAt(v), mini ? 2 : radiusFromPointSize(env.opts.pointSize, 3.2), [[xi, key], [ci, s]], sRi, {
        columns: [fieldName(env, xi), fieldName(env, ci), deltaMode ? "Δ rank" : "rank"],
        row: [key, s, deltaMode ? v : (rank ?? null)],
      });
    });
    if (last) ends.push({ s, y: (last as { y: number }).y, color });
  });
  if (mini) return;
  const placed = dodgeLabels(ends.map((e) => e.y), chartTypeRamp(env.opts.axisFontSize).tick + 4, plot.top - 4, plot.bottom + 4);
  ctx.font = oddFont(env, 10);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ends.forEach((e, i) => {
    ctx.fillStyle = e.color;
    ctx.fillRect(plot.right + 8, placed[i]! - 1.5, 6, 3);
    ctx.fillStyle = ink.text;
    ctx.fillText(fitTextEllipsis(ctx, e.s, labelW - 18), plot.right + 18, placed[i]!);
  });
}

export function drawStream(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || yi < 0) return "Streamgraph needs an order column and a numeric column";
  const model = orderedKeys(rows, xi, 60, true);
  if (model.keys.length < 2) return "Streamgraph needs at least two positions";
  const { mini, ink } = env;
  const catIdx = categoryIndex(rows, ci);
  const totalsBy = new Map<string, number>();
  const cell = new Map<string, number>();
  for (const r of rows) {
    const v = toNum(r[yi]);
    if (!Number.isFinite(v) || v < 0) continue;
    const s = ci >= 0 ? String(r[ci]) : "";
    const k = `${model.keyOf(r)}||${s}`;
    cell.set(k, (cell.get(k) ?? 0) + v);
    totalsBy.set(s, (totalsBy.get(s) ?? 0) + v);
  }
  if (!totalsBy.size) return `No non-negative ${fieldName(env, yi, "values")} to stack`;
  const streamCap = env.opts.topN != null ? Math.max(2, Math.min(16, Math.round(env.opts.topN))) : 8;
  const ranked = [...totalsBy.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const top = ranked.slice(0, streamCap);
  const otherSet = new Set(ranked.slice(streamCap));
  const series = otherSet.size ? [...top, "__other"] : top;
  const grid = series.map((s) =>
    model.keys.map((x) =>
      s === "__other"
        ? [...otherSet].reduce((acc, o) => acc + (cell.get(`${x}||${o}`) ?? 0), 0)
        : cell.get(`${x}||${s}`) ?? 0,
    ),
  );
  const colorOf = (s: string) =>
    s === "__other" ? inkTint(ink, 0.35) : ci >= 0 ? env.colors[(catIdx.get(s) ?? 0) % env.colors.length]! : env.single;
  const nameOf = (s: string) => (s === "__other" ? `Other (${otherSet.size})` : s);
  const totals = model.keys.map((_, i) => grid.reduce((acc, row) => acc + row[i]!, 0));
  const maxT = Math.max(...totals);
  if (!(maxT > 0)) return "All values are zero";
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = (plot.bottom - plot.top) * 0.92;
  const midY = (plot.top + plot.bottom) / 2;
  const k = ph / maxT;
  const xAt = (i: number) => plot.left + model.pos[i]! * pw;
  const layers = series.map(() => ({ top: [] as number[], bot: [] as number[] }));
  model.keys.forEach((_, i) => {
    let y = midY - (totals[i]! * k) / 2;
    series.forEach((_, si0) => {
      layers[si0]!.top.push(y);
      y += grid[si0]![i]! * k;
      layers[si0]!.bot.push(y);
    });
  });
  series.forEach((s, si0) => {
    const L = layers[si0]!;
    ctx.beginPath();
    L.top.forEach((y, i) => (i === 0 ? ctx.moveTo(xAt(i), y) : ctx.lineTo(xAt(i), y)));
    for (let i = L.bot.length - 1; i >= 0; i--) ctx.lineTo(xAt(i), L.bot[i]!);
    ctx.closePath();
    ctx.globalAlpha = Math.max(0.7, env.alpha);
    ctx.fillStyle = colorOf(s);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = withAlpha(ink.bg, 0.6);
    ctx.lineWidth = 0.75;
    ctx.stroke();
    model.keys.forEach((key, i) => {
      const thick = L.bot[i]! - L.top[i]!;
      if (!(thick > 0.5)) return;
      const match: [number, string][] = [[xi, key]];
      if (ci >= 0 && s !== "__other") match.push([ci, s]);
      hitCircle(env, xAt(i), (L.top[i]! + L.bot[i]!) / 2, Math.max(3, Math.min(thick / 2, 10)), match, undefined, {
        columns: [fieldName(env, xi), ...(ci >= 0 ? [fieldName(env, ci)] : []), `${fieldName(env, yi)} (sum)`],
        row: [key, ...(ci >= 0 ? [nameOf(s)] : []), grid[si0]![i]!],
      });
    });
  });
  if (mini) return;
  drawOrderedXAxis(ctx, env, model, plot);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), null, env.look);
  // Scale bar: the height of a round amount (streams have no y axis).
  const nt = niceTicks(0, maxT, 3, false);
  const barV = [...nt.ticks].reverse().find((v) => v > 0 && v <= maxT * 0.9) ?? nt.ticks[nt.ticks.length - 1]!;
  if (barV > 0) {
    const bh = barV * k;
    const bx = plot.left - 10;
    const by0 = midY + bh / 2;
    ctx.strokeStyle = ink.muted;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx - 3, by0);
    ctx.lineTo(bx, by0);
    ctx.lineTo(bx, by0 - bh);
    ctx.lineTo(bx - 3, by0 - bh);
    ctx.stroke();
    ctx.save();
    ctx.translate(bx - 6, midY);
    ctx.rotate(-Math.PI / 2);
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(fitTextEllipsis(ctx, `${formatAxisValue(barV, nt.step)} ${fieldName(env, yi)}`, Math.max(40, ph)), 0, 0);
    ctx.restore();
  }
  if (env.opts.legendPosition === "none" || (series.length < 2 && ci < 0)) return;
  // Direct labels where a layer is thick enough; otherwise a legend panel.
  const canLabelAll = series.every((_, si0) => {
    const L = layers[si0]!;
    return L.bot.some((b, i) => b - L.top[i]! >= 14);
  });
  if (canLabelAll && (!env.opts.legendPosition || env.opts.legendPosition === "auto")) {
    ctx.font = oddFont(env, 10, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    series.forEach((s, si0) => {
      const L = layers[si0]!;
      let best = 0;
      L.bot.forEach((b, i) => {
        if (b - L.top[i]! > L.bot[best]! - L.top[best]!) best = i;
      });
      const x = Math.max(plot.left + 30, Math.min(plot.right - 30, xAt(best)));
      ctx.fillStyle = inkOn(colorOf(s));
      ctx.fillText(fitTextEllipsis(ctx, nameOf(s), Math.min(140, pw * 0.3)), x, (L.top[best]! + L.bot[best]!) / 2);
    });
  } else {
    drawPanelLegend(ctx, env, series.map((s) => ({ label: nameOf(s), color: colorOf(s) })), fieldName(env, ci) || undefined, plot, "top-right");
  }
}

export function drawHorizon(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0 || yi < 0) return "Horizon needs an order column and a numeric column";
  const how = env.opts.yAggregate ?? "mean";
  const model = orderedKeys(rows, xi, 120, true);
  const sums = new Map<string, number[]>();
  for (const r of rows) {
    const v = how === "count" ? 1 : toNum(r[yi]);
    if (!Number.isFinite(v)) continue;
    const k = model.keyOf(r);
    const list = sums.get(k) ?? [];
    list.push(v);
    sums.set(k, list);
  }
  const pts = model.keys
    .map((k, i) => ({ k, pos: model.pos[i]!, v: sums.has(k) ? agg(sums.get(k)!, how) : NaN }))
    .filter((p) => Number.isFinite(p.v));
  if (pts.length < 2) return "Horizon needs at least two numeric points";
  const { mini, ink } = env;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  // Fold around zero, unless the series sits far from zero (then a round value near its middle).
  let baseline = 0;
  if ((lo > 0 && lo > hi - lo) || (hi < 0 && -hi > hi - lo)) {
    const nt = niceTicks(lo, hi, 4, false);
    const mean = pts.reduce((a, p) => a + p.v, 0) / pts.length;
    baseline = nt.ticks.reduce((best, t) => (Math.abs(t - mean) < Math.abs(best - mean) ? t : best), nt.ticks[0] ?? mean);
  }
  const maxAbs = Math.max(...pts.map((p) => Math.abs(p.v - baseline)));
  if (!(maxAbs > 0)) return "Values are flat — nothing to fold";
  const step = niceTicks(0, maxAbs, 3, true).step;
  const bands = Math.max(1, Math.min(4, Math.ceil(maxAbs / step - 1e-9)));
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const posColor = env.colors[0]!;
  const negColor = env.colors[1 % env.colors.length]!;
  const shade = (c: string, b: number) => mixColor(ink.bg, c, 0.3 + (0.7 * (b + 1)) / bands);
  const xAt = (p: number) => plot.left + p * pw;
  const hasNeg = pts.some((p) => p.v < baseline);
  for (const sign of [1, -1]) {
    if (sign < 0 && !hasNeg) continue;
    for (let b = 0; b < bands; b++) {
      ctx.beginPath();
      ctx.moveTo(xAt(pts[0]!.pos), plot.bottom);
      for (const p of pts) {
        const d = (p.v - baseline) * sign;
        const fillT = Math.max(0, Math.min(1, (d - b * step) / step));
        ctx.lineTo(xAt(p.pos), plot.bottom - fillT * ph);
      }
      ctx.lineTo(xAt(pts[pts.length - 1]!.pos), plot.bottom);
      ctx.closePath();
      ctx.fillStyle = withAlpha(shade(sign > 0 ? posColor : negColor, b), env.alpha);
      ctx.fill();
    }
  }
  // One point per drawn sample, on the top edge of its first (lightest) fold.
  for (const p of pts) {
    const fillT = Math.max(0, Math.min(1, Math.abs(p.v - baseline) / step));
    hitCircle(env, xAt(p.pos), plot.bottom - fillT * ph, 4, [[xi, p.k]], undefined, {
      columns: [fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi))],
      row: [p.k, p.v],
    });
  }
  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawOrderedXAxis(ctx, env, model, plot);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), null, env.look);
  const fmt = (v: number) => formatAxisValue(v, step);
  const entries: SwatchEntry[] = [];
  for (let b = 0; b < bands; b++) entries.push({ label: `${b === 0 ? "0" : `+${fmt(b * step)}`} to +${fmt((b + 1) * step)}`, color: shade(posColor, b) });
  if (hasNeg) for (let b = 0; b < bands; b++) entries.push({ label: `${b === 0 ? "0" : `−${fmt(b * step)}`} to −${fmt((b + 1) * step)}`, color: shade(negColor, b) });
  const base0 = baseline === 0 ? "" : ` vs ${formatDataValue(baseline)}`;
  drawPanelLegend(ctx, env, entries, `${fieldName(env, yi)}${base0}`, plot, "top-left");
}

export function drawSpiral(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (yi < 0) return "Time spiral needs a numeric column";
  type P = { y: number; c: string; x: string; ri: number };
  let pts: P[] = rows
    .map((r, i) => ({ y: toNum(r[yi]), c: ci >= 0 ? String(r[ci]) : "", x: xi >= 0 ? String(r[xi]) : String(i + 1), ri: i }))
    .filter((p) => Number.isFinite(p.y));
  if (xi >= 0) {
    const model = orderedKeys(rows, xi, 100000);
    const rank = new Map(model.keys.map((k, i) => [k, i]));
    pts = pts.filter((p) => rank.has(p.x)).sort((a, b) => rank.get(a.x)! - rank.get(b.x)!);
  }
  const cap = env.mini ? 80 : 240;
  if (pts.length > cap) pts = Array.from({ length: cap }, (_, i) => pts[Math.round((i * (pts.length - 1)) / (cap - 1))]!);
  if (pts.length < 3) return "Need at least three values for a spiral";
  const { mini, ink } = env;
  const lo = Math.min(...pts.map((p) => p.y));
  const hi = Math.max(...pts.map((p) => p.y));
  const span = hi - lo || 1;
  const stops = sequentialStops(ink, env.opts.continuousStops);
  const colorAt = (t: number) => rampColor(stops, 0.15 + 0.85 * t);
  const catIdx = categoryIndex(rows, ci);
  const footer = layoutFooter(ctx, env, ci >= 0
    ? { swatches: legendEntriesFor(rows, ci, env.colors), caption: `Line width = ${fieldName(env, yi)}` }
    : { ramp: { min: lo, max: hi, colorAt: (t) => colorAt(t), title: `${fieldName(env, yi)} (color + width)` } });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const cx = (plot.left + plot.right) / 2;
  const cy = (plot.top + plot.bottom) / 2;
  const maxR = Math.max(10, Math.min(plot.right - plot.left, plot.bottom - plot.top) / 2 - (mini ? 2 : 8));
  const turns = Math.max(1, Math.min(5, Math.ceil(pts.length / 36)));
  const posOf = (i: number) => {
    const t = i / (pts.length - 1);
    const ang = -Math.PI / 2 + t * Math.PI * 2 * turns;
    const rad = maxR * (0.12 + t * 0.88);
    return { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad };
  };
  // Faint guide rings so the coil reads as turns.
  ctx.strokeStyle = inkTint(ink, 0.1);
  ctx.lineWidth = 1;
  for (let k = 1; k <= turns; k++) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * (0.12 + (0.88 * k) / turns), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineCap = env.opts.lineCap ?? "round";
  for (let i = 1; i < pts.length; i++) {
    const a = posOf(i - 1);
    const b = posOf(i);
    const t = (pts[i]!.y - lo) / span;
    ctx.strokeStyle = ci >= 0 ? env.colors[(catIdx.get(pts[i]!.c) ?? 0) % env.colors.length]! : colorAt(t);
    ctx.lineWidth = (mini ? 1 : 1.5) + t * (mini ? 4 : 8);
    ctx.globalAlpha = Math.max(0.75, env.alpha);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  pts.forEach((p, i) => {
    const at = posOf(i);
    const t = (p.y - lo) / span;
    const match: [number, string][] = [];
    if (xi >= 0) match.push([xi, p.x]);
    if (ci >= 0) match.push([ci, p.c]);
    match.push([yi, String(rows[p.ri]![yi])]);
    hitCircle(env, at.x, at.y, Math.max(3, ((mini ? 1 : 1.5) + t * (mini ? 4 : 8)) / 2), match, p.ri, {
      columns: [
        ...(xi >= 0 ? [fieldName(env, xi)] : []),
        ...(ci >= 0 ? [fieldName(env, ci)] : []),
        fieldName(env, yi),
      ],
      row: [
        ...(xi >= 0 ? [p.x] : []),
        ...(ci >= 0 ? [p.c] : []),
        formatDataValue(p.y),
      ],
    });
  });
  if (!mini && xi >= 0) {
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textBaseline = "middle";
    const s = posOf(0);
    const e = posOf(pts.length - 1);
    // ISO timestamps read as "2026-10-13 22:47", not "2026-10-13T22:47:39.280Z"; years stay as-is
    const when = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? formatDateCell(v) : v);
    ctx.textAlign = "center";
    ctx.fillText(fitTextEllipsis(ctx, `start ${when(pts[0]!.x)}`, maxR), s.x, s.y - 12);
    ctx.textAlign = e.x >= cx ? "left" : "right";
    ctx.fillText(fitTextEllipsis(ctx, `end ${when(pts[pts.length - 1]!.x)}`, Math.max(40, env.w / 2 - 10)), e.x + (e.x >= cx ? 8 : -8), e.y);
  }
  footer.draw(footerTop);
}

