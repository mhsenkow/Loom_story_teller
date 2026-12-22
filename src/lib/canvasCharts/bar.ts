// =================================================================
// Canvas 2D bar and histogram renderers.
// (extracted from ChartView.tsx — LOOM-141 / LOOM-142)
// =================================================================

import { filterKeysByXView } from "../cartesianXView";
import { classifyKeys, formatAxisValue, formatDataValue, histogramBins, linear, niceZeroScale } from "../chartAxes";
import { DEFAULT_TOP_N, clampTopN } from "../chartFacets";
import { drawEmptyMessage, resolveChartInk } from "../chartInk";
import { contrastingInk } from "../chartLayout";
import { drawBandAxisX, drawBandAxisY, drawChartGrid, drawChartTicks } from "../chartLooks";
import { chartNumber } from "../chartNumbers";
import { type ChartRenderOpts } from "../chartRenderTypes";
import { type BarFacetHitPayload, formatTooltipNumber } from "../chartTooltip";
import { chartTypeRamp } from "../chartType";
import { type ChartSortOrder, type YAggregateOption } from "../recommendations";
import { computeAnalysis, drawAnalysisLayers } from "./analysisLayers";
import { axisFont, barPath, drawZeroLine, labelGutter, widestText } from "./axisHelpers";
import { buildComparePlan } from "./compareMode";
import { canvasThemeMuted, canvasThemeText } from "./chartTheme";
import { fillMaterialPath } from "./material";
import { aggregateValues, fieldLabel, plotOf, pushHit, setLegend, valueTitle } from "./plumbing";
import { DEFAULT_COLORS } from "./shared";
export type BarModel = { entries: [string, number][]; rowCounts: Map<string, number>; ordered: boolean };

/** Sort categorical items according to the user's explicit sort order (leaving "auto" to caller default). */
export function sortCategoryEntries<T>(
  items: T[],
  sortOrder: ChartSortOrder | null | undefined,
  getLabel: (item: T) => string,
  getValue: (item: T) => number,
): T[] {
  const out = [...items];
  switch (sortOrder) {
    case "value-asc":
      return out.sort((a, b) => getValue(a) - getValue(b));
    case "value-desc":
      return out.sort((a, b) => getValue(b) - getValue(a));
    case "label-asc":
      return out.sort((a, b) => getLabel(a).localeCompare(getLabel(b), undefined, { numeric: true }));
    case "label-desc":
      return out.sort((a, b) => getLabel(b).localeCompare(getLabel(a), undefined, { numeric: true }));
    case "source":
      return out;
    default:
      return out.sort((a, b) => getValue(b) - getValue(a));
  }
}

/** Aggregate simple bars. Ordered keys (numbers, dates) keep their order; categories rank by value (Top N). */
export function computeBarModel(
  rows: unknown[][],
  xi: number,
  yi: number,
  agg: YAggregateOption,
  topN = DEFAULT_TOP_N,
  sortOrder?: ChartSortOrder | null,
): BarModel {
  const limit = clampTopN(topN, DEFAULT_TOP_N);
  const groups = new Map<string, number[]>();
  const rowCounts = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]);
    if (!groups.has(k)) groups.set(k, []);
    rowCounts.set(k, (rowCounts.get(k) ?? 0) + 1);
    if (yi < 0 || agg === "count") groups.get(k)!.push(1);
    else {
      const v = chartNumber(r[yi]);
      if (Number.isFinite(v)) groups.get(k)!.push(v);
    }
  }
  const all = [...groups.entries()].filter(([, vals]) => vals.length > 0).map(([label, vals]) => [label, aggregateValues(vals, agg)] as [string, number]);
  if (sortOrder && sortOrder !== "auto") {
    const sorted = sortCategoryEntries(all, sortOrder, (e) => e[0], (e) => e[1]).slice(0, limit);
    return { entries: sorted, rowCounts, ordered: sortOrder === "label-asc" || sortOrder === "label-desc" || sortOrder === "source" };
  }
  const cls = classifyKeys(all.map((e) => e[0]));
  if (cls.kind !== "band" && cls.sorted.length >= 3 && cls.sorted.length <= Math.max(40, limit)) {
    const byKey = new Map(all);
    return { entries: cls.sorted.map((k) => [k, byKey.get(k) ?? 0] as [string, number]), rowCounts, ordered: true };
  }
  return { entries: all.sort((a, b) => b[1] - a[1]).slice(0, limit), rowCounts, ordered: false };
}

/** Horizontal bands when the stage is portrait or category names can't sit flat under their bars. */
export function barsShouldBeHorizontal(ctx: CanvasRenderingContext2D, model: BarModel, w: number, h: number, pad: number, opts?: ChartRenderOpts): boolean {
  const n = model.entries.length;
  if (n === 0) return false;
  if (h > w * 1.05) return true;
  if (model.ordered) return false;
  const band = (w - 2 * pad) / n;
  const widest = widestText(ctx, model.entries.map((e) => e[0]), axisFont(opts));
  return widest > band - 6;
}

export function renderFullBar(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  w: number,
  h: number,
  pad: number,
  opts?: ChartRenderOpts,
  facet?: BarFacetHitPayload | null,
  horizontal = false,
  model?: BarModel,
  colorByCategory = false,
  reverse = false,
) {
  const cols = opts?.colors ?? DEFAULT_COLORS;
  const alpha = opts?.opacity ?? 0.85;
  const focusList = opts?.focusedSeries
    ? Array.isArray(opts.focusedSeries) ? opts.focusedSeries : [opts.focusedSeries]
    : null;
  const cornerR = opts?.barCornerRadius ?? 3;
  const showDataLabels = opts?.showDataLabels ?? false;
  const axisLabelColor = canvasThemeMuted(opts);
  const rect = plotOf(w, h, pad, opts);
  const chartW = rect.right - rect.left;
  const xName = fieldLabel(opts, xi, "category");
  const vTitle = valueTitle(opts, yi);
  const vBarDir = (val: number): "up" | "down" => ((val >= 0) !== reverse ? "up" : "down");
  const hBarDir = (val: number): "right" | "left" => ((val >= 0) !== reverse ? "right" : "left");

  if (facet && ci >= 0 && facet.grid.length > 0 && facet.subLabels.length > 0) {
    const { xLabels, subLabels, grid, stackMode } = facet;
    const nx = xLabels.length;
    const ns = subLabels.length;
    const gutter = horizontal && !opts?.plotBounds ? labelGutter(ctx, xLabels, w, pad, opts) : 0;
    const bounds = { ...rect, left: rect.left + gutter };
    const band = (horizontal ? bounds.bottom - bounds.top : bounds.right - bounds.left) / nx;
    const cName = fieldLabel(opts, ci, "group");
    const colorOf = (i: number) => cols[(opts?.seriesIndices?.get(subLabels[i]!) ?? i) % cols.length]!;
    setLegend(opts, subLabels.map((label, si) => ({ label, color: colorOf(si) })));
    const plotted = stackMode === "percent" ? grid.map(row => {
      const total = row.reduce((sum, v) => sum + Math.abs(v), 0) || 1;
      return row.map(v => v / total * 100);
    }) : grid;
    let lo = 0, hi = 0;
    for (const row of plotted) {
      if (stackMode === "grouped") for (const v of row) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      else {
        lo = Math.min(lo, row.reduce((sum, v) => sum + Math.min(0, v), 0));
        hi = Math.max(hi, row.reduce((sum, v) => sum + Math.max(0, v), 0));
      }
    }
    if (opts?.sharedValueDomain && stackMode !== "percent") { lo = opts.sharedValueDomain.min; hi = opts.sharedValueDomain.max; }
    const scale = niceZeroScale(lo, hi, opts?.tickCount ?? 5);
    const start = horizontal ? bounds.left : bounds.bottom;
    const end = horizontal ? bounds.right : bounds.top;
    const M = linear(scale.min, scale.max, reverse ? end : start, reverse ? start : end);
    if (opts) opts.scales = { ...(horizontal ? { x: M } : { y: M }), valueAxis: horizontal ? "x" : "y", rect: bounds };
    drawChartGrid(ctx, w, h, bounds, opts, horizontal ? { x: [scale.min, scale.max], y: null } : { x: null, y: [scale.min, scale.max] });
    const centers: number[] = [];
    for (let gi = 0; gi < nx; gi++) {
      const xk = xLabels[gi]!;
      const center = (horizontal ? bounds.top : bounds.left) + (gi + 0.5) * band;
      centers.push(center);
      const breadth = stackMode === "grouped" ? band * 0.8 / ns : Math.min(band * 0.72, 96);
      let positive = 0, negative = 0;
      const total = grid[gi]!.reduce((sum, v) => sum + Math.abs(v), 0) || 1;
      let lastPos = -1, lastNeg = -1;
      if (stackMode !== "grouped") {
        for (let si = 0; si < ns; si++) {
          const stacked = plotted[gi]![si]!;
          if (stacked > 0) lastPos = si;
          else if (stacked < 0) lastNeg = si;
        }
      }
      for (let si = 0; si < ns; si++) {
        const raw = grid[gi]![si]!;
        const val = plotted[gi]![si]!;
        const base = stackMode === "grouped" ? 0 : val < 0 ? negative : positive;
        if (val < 0) negative += val; else positive += val;
        const cross = stackMode === "grouped" ? center - band * 0.4 + si * breadth : center - breadth / 2;
        const p0 = M(base), p1 = M(base + val);
        const length = Math.abs(p1 - p0);
        if (length < 0.25) continue;
        const x = horizontal ? Math.min(p0, p1) : cross + 0.5;
        const y = horizontal ? cross + 0.5 : Math.min(p0, p1);
        const bw = horizontal ? length : Math.max(1, breadth - 1);
        const bh = horizontal ? Math.max(1, breadth - 1) : length;
        const dimmed = Boolean(focusList?.length && !focusList.includes(subLabels[si]!));
        ctx.fillStyle = colorOf(si);
        ctx.globalAlpha = dimmed ? alpha * 0.15 : alpha;
        ctx.beginPath();
        if (stackMode === "grouped") barPath(ctx, x, y, bw, bh, cornerR, horizontal ? hBarDir(val) : vBarDir(val));
        else if ((si === lastPos && val > 0) || (si === lastNeg && val < 0)) {
          barPath(ctx, x, y, bw, bh, cornerR, horizontal ? hBarDir(val) : vBarDir(val));
        } else ctx.rect(x, y, bw, bh);
        fillMaterialPath(ctx, y, y + bh, opts);
        if (showDataLabels && bw >= 24 && bh >= 16) {
          const text = stackMode === "percent" ? `${Math.round(val)}%` : formatDataValue(raw);
          ctx.font = axisFont(opts);
          if (ctx.measureText(text).width + 8 <= bw) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = contrastingInk(colorOf(si));
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(text, x + bw / 2, y + bh / 2);
          }
        }
        pushHit(opts, {
          shape: "rect", x, y, w: bw, h: bh,
          match: [[xi, xk], [ci, subLabels[si]!]],
          summary: {
            columns: [xName, cName, vTitle, ...(stackMode === "percent" ? ["Share of magnitude"] : [])],
            row: [xk, subLabels[si]!, formatTooltipNumber(raw), ...(stackMode === "percent" ? [`${(raw / total * 100).toFixed(1)}%`] : [])],
          },
        });
      }
    }
    ctx.globalAlpha = 1;
    if (scale.min <= 0 && scale.max >= 0) {
      if (horizontal) drawZeroLine(ctx, M(0), bounds.top, M(0), bounds.bottom, opts);
      else drawZeroLine(ctx, bounds.left, M(0), bounds.right, M(0), opts);
    }
    const percent = stackMode === "percent" ? (v: number) => `${Math.round(v)}%` : undefined;
    if (horizontal) {
      drawChartTicks(ctx, scale.min, scale.max, 0, 1, w, h, bounds, opts, { y: false, xFormat: percent });
      drawBandAxisY(ctx, xLabels, centers, band, bounds.left - 8, Math.max(30, bounds.left - 24), opts);
    } else {
      drawChartTicks(ctx, 0, 1, scale.min, scale.max, w, h, bounds, opts, { x: false, yFormat: percent });
      drawBandAxisX(ctx, xLabels, centers, band, w, h, bounds, opts, "nominal");
    }
    return;
  }

  const bm = model ?? computeBarModel(rows, xi, yi, yi < 0 ? "count" : (opts?.yAggregate ?? "sum"));
  let entries = bm.entries;
  if (opts?.cartesianXView && entries.length > 1) {
    const keep = new Set(filterKeysByXView(entries.map((e) => e[0]), opts.cartesianXView));
    entries = entries.filter((e) => keep.has(e[0]));
  }
  if (entries.length === 0) {
    drawEmptyMessage(
      ctx,
      w,
      h,
      "No groups to plot",
      resolveChartInk(opts ?? {}),
      opts?.fontFamily ?? "Inter",
      !!opts?.mini,
      opts?.axisFontSize,
    );
    return;
  }
  const n = entries.length;
  const vals = entries.map((e) => e[1]);
  // Ordered bars: ghost the prior comparison period (half / YoY / MoM / WoW) onto matching bars.
  const comparePlan = bm.ordered ? buildComparePlan(entries.map((e) => e[0]), opts) : null;
  const ghostCompare = comparePlan
    ? comparePlan.pairs.map((p) => ({
        at: p.toIdx,
        fromLabel: p.fromKey,
        val: entries[p.fromIdx]![1],
      }))
    : [];
  let vMin = Math.min(0, ...vals, ...ghostCompare.map((g) => g.val));
  let vMax = Math.max(0, ...vals, ...ghostCompare.map((g) => g.val));
  if (opts?.sharedValueDomain) {
    vMin = opts.sharedValueDomain.min;
    vMax = opts.sharedValueDomain.max;
  }
  const colorOf = (i: number) => (colorByCategory ? cols[(opts?.seriesIndices?.get(entries[i]![0]) ?? i) % cols.length]! : cols[0]!);
  const agg: YAggregateOption = yi < 0 ? "count" : (opts?.yAggregate ?? "sum");
  const summaryFor = (label: string, val: number) => {
    const rowsIn = bm.rowCounts.get(label) ?? 0;
    return agg === "count"
      ? { columns: [xName, vTitle], row: [label, formatTooltipNumber(val)] }
      : { columns: [xName, vTitle, "Rows"], row: [label, formatTooltipNumber(val), formatTooltipNumber(rowsIn)] };
  };
  if (colorByCategory) setLegend(opts, []);
  if (ghostCompare.length && comparePlan) {
    setLegend(opts, [
      { label: vTitle, color: cols[0]! },
      { label: comparePlan.label, color: axisLabelColor },
    ]);
  }

  if (horizontal) {
    // Category names read left-to-right in a gutter; values sit at the bar ends.
    const band = (rect.bottom - rect.top) / n;
    const labelW = labelGutter(ctx, entries.map((e) => e[0]), w, pad, opts);
    const valueFont = axisFont(opts);
    const valueRoom = widestText(ctx, vals.map(formatDataValue), valueFont) + 10;
    // Negative bars put their value labels on the left; keep them off the category names.
    const needLeft = reverse ? vMax > 0 : vMin < 0;
    const x0 = rect.left + labelW + (needLeft ? valueRoom : 0);
    const plotW = Math.max(8, rect.right - x0 - valueRoom);
    const hScale = niceZeroScale(vMin, vMax, opts?.tickCount ?? 5);
    const hiV = hScale.max > hScale.min ? hScale.max : hScale.min + 1;
    const X = reverse
      ? linear(hScale.min, hiV, x0 + plotW, x0)
      : linear(hScale.min, hiV, x0, x0 + plotW);
    const hRect = { left: x0, top: rect.top, right: x0 + plotW, bottom: rect.bottom };
    if (opts) opts.scales = { x: X, valueAxis: "x", rect: hRect };
    drawChartGrid(ctx, w, h, hRect, opts, { x: [hScale.min, hiV], y: null });
    const barT = Math.max(2, Math.min(band * 0.72, 30));
    const labelEvery = Math.max(1, Math.ceil((chartTypeRamp(opts?.axisFontSize).tick + 4) / Math.max(1, band)));
    const centers: number[] = [];
    for (const g of ghostCompare) {
      const yMid = rect.top + band * (g.at + 0.5);
      const xa = X(0);
      const xb = X(g.val);
      const left = Math.min(xa, xb);
      const len = Math.max(g.val === 0 ? 0 : 1, Math.abs(xb - xa));
      ctx.fillStyle = axisLabelColor;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      if (g.val !== 0) barPath(ctx, left, yMid - barT / 2, len, barT, cornerR, hBarDir(g.val));
      else ctx.rect(left, yMid - barT / 2, len, barT);
      fillMaterialPath(ctx, yMid - barT / 2, yMid - barT / 2 + barT, opts);
    }
    entries.forEach(([label, val], i) => {
      const yMid = rect.top + band * (i + 0.5);
      centers.push(yMid);
      const xa = X(0);
      const xb = X(val);
      const left = Math.min(xa, xb);
      const len = Math.max(val === 0 ? 0 : 1, Math.abs(xb - xa));
      const dimmedH = Boolean(focusList?.length && colorByCategory && !focusList.includes(label));
      ctx.fillStyle = colorOf(i);
      ctx.globalAlpha = dimmedH ? alpha * 0.15 : alpha;
      ctx.beginPath();
      if (val !== 0) barPath(ctx, left, yMid - barT / 2, len, barT, cornerR, hBarDir(val));
      else ctx.rect(left, yMid - barT / 2, len, barT);
      fillMaterialPath(ctx, yMid - barT / 2, yMid - barT / 2 + barT, opts);
      ctx.globalAlpha = 1;
      ctx.fillStyle = axisLabelColor;
      ctx.font = valueFont;
      ctx.textBaseline = "middle";
      const tipRight = (val >= 0) !== reverse;
      ctx.textAlign = tipRight ? "left" : "right";
      if (i % labelEvery === 0) ctx.fillText(formatDataValue(val), tipRight ? left + len + 5 : left - 5, yMid);
      pushHit(opts, {
        shape: "rect", x: rect.left, y: rect.top + band * i, w: rect.right - rect.left, h: band,
        mark: { x: Math.min(left, left + len), y: yMid - barT / 2, w: Math.abs(len), h: barT },
        match: [[xi, label]],
        summary: summaryFor(label, val),
        reading: { label, value: val, measure: vTitle },
      });
    });
    ctx.textBaseline = "alphabetic";
    // Baseline at zero + clean bottom value ticks
    drawZeroLine(ctx, X(0), rect.top, X(0), rect.bottom, opts);
    drawChartTicks(ctx, hScale.min, hiV, 0, 1, w, h, hRect, { ...opts, scales: { x: X, valueAxis: "x" } }, { y: false });
    drawBandAxisY(ctx, entries.map((e) => e[0]), centers, band, rect.left + labelW - 8, labelW - 10, opts);
    ctx.globalAlpha = 1;
    return;
  }

  const scale = niceZeroScale(vMin, vMax, opts?.tickCount ?? 5);
  const Y = reverse
    ? linear(scale.min, scale.max, rect.top, rect.bottom)
    : linear(scale.min, scale.max, rect.bottom, rect.top);
  if (opts) opts.scales = { y: Y, valueAxis: "y", rect };
  drawChartGrid(ctx, w, h, rect, opts, { x: null, y: [scale.min, scale.max] });
  const band = chartW / n;
  const barW = Math.max(1, Math.min(band * (n > 24 ? 0.86 : 0.72), 96));
  const centers: number[] = [];
  for (const g of ghostCompare) {
    const cx = rect.left + band * (g.at + 0.5);
    const y0 = Y(0);
    const y1 = Y(g.val);
    const top = Math.min(y0, y1);
    const bh = Math.max(g.val === 0 ? 0 : 1, Math.abs(y1 - y0));
    ctx.fillStyle = axisLabelColor;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    barPath(ctx, cx - barW / 2, top, barW, bh, cornerR, vBarDir(g.val));
    fillMaterialPath(ctx, top, top + bh, opts);
  }
  entries.forEach(([label, val], i) => {
    const cx = rect.left + band * (i + 0.5);
    centers.push(cx);
    const y0 = Y(0);
    const y1 = Y(val);
    const top = Math.min(y0, y1);
    const bh = Math.max(val === 0 ? 0 : 1, Math.abs(y1 - y0));
    const dimmedV = Boolean(focusList?.length && colorByCategory && !focusList.includes(label));
    ctx.fillStyle = colorOf(i);
    ctx.globalAlpha = dimmedV ? alpha * 0.15 : alpha;
    ctx.beginPath();
    barPath(ctx, cx - barW / 2, top, barW, bh, cornerR, vBarDir(val));
    fillMaterialPath(ctx, top, top + bh, opts);
    if (showDataLabels) {
      const lbl = formatDataValue(val);
      ctx.globalAlpha = 1;
      ctx.fillStyle = canvasThemeText(opts);
      ctx.font = axisFont(opts, 10);
      if (ctx.measureText(lbl).width <= band + 2) {
        ctx.textAlign = "center";
        const tipAtLow = (val >= 0) !== reverse;
        ctx.textBaseline = tipAtLow ? "bottom" : "top";
        ctx.fillText(lbl, cx, tipAtLow ? Math.max(rect.top + 10, top - 3) : Math.min(rect.bottom - 10, top + bh + 3));
      }
    }
    pushHit(opts, {
      shape: "rect", x: rect.left + band * i, y: rect.top, w: band, h: rect.bottom - rect.top,
      mark: { x: rect.left + band * (i + 0.5) - barW / 2, y: Math.min(Y(0), Y(val)), w: barW, h: Math.max(val === 0 ? 0 : 1, Math.abs(Y(val) - Y(0))) },
      match: [[xi, label]],
      summary: summaryFor(label, val),
      reading: { label, value: val, measure: vTitle },
    });
  });
  ctx.globalAlpha = 1;
  ctx.textBaseline = "alphabetic";
  if (scale.min <= 0 && scale.max >= 0) drawZeroLine(ctx, rect.left, Y(0), rect.right, Y(0), opts);
  const evCfg = opts?.analysis;
  const keyCls = classifyKeys(entries.map((e) => e[0]));
  if (evCfg?.events?.some((e) => e.visible) && keyCls.kind !== "band" && keyCls.values.length >= 2) {
    const xmin = keyCls.values[0]!;
    const xmax = keyCls.values[keyCls.values.length - 1]!;
    const Xev = (x: number) => rect.left + ((x - xmin) / (xmax - xmin || 1)) * chartW;
    drawAnalysisLayers(
      ctx,
      computeAnalysis([], evCfg),
      evCfg,
      keyCls.kind,
      Xev,
      (v: number) => Y(v),
      rect,
      opts!,
    );
  }
  if (opts) {
    opts.lastPlotMetrics = {
      yMin: scale.min,
      yMax: scale.max,
      xKind: keyCls.kind,
      xDomain: keyCls.kind !== "band" && keyCls.values.length >= 2 ? [keyCls.values[0]!, keyCls.values[keyCls.values.length - 1]!] : null,
      yScale: "linear",
    };
  }
  drawChartTicks(ctx, 0, 1, scale.min, scale.max, w, h, rect, opts, { x: false });
  drawBandAxisX(ctx, entries.map((e) => e[0]), centers, band, w, h, rect, opts, bm.ordered ? "ordered" : "nominal");
}

export function renderFullHistogram(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, w: number, h: number, pad: number, opts?: ChartRenderOpts) {
  const cols = opts?.colors ?? DEFAULT_COLORS;
  const alpha = opts?.opacity ?? 0.85;
  const values = rows.map((r) => chartNumber(r[xi]));
  const bins = histogramBins(values);
  if (!bins) return;
  const cornerR = opts?.barCornerRadius ?? 3;
  const rect = plotOf(w, h, pad, opts);
  const maxC = Math.max(1, ...bins.counts);
  const ys = niceZeroScale(0, maxC, opts?.tickCount ?? 5);
  const X = linear(bins.lo, bins.hi, rect.left, rect.right);
  const Y = linear(ys.min, ys.max, rect.bottom, rect.top);
  if (opts) opts.scales = { x: X, y: Y, valueAxis: "y", rect };
  drawChartGrid(ctx, w, h, rect, opts, { x: null, y: [ys.min, ys.max] });

  // Representative row per bin for the tooltip
  const firstRow = new Array<number>(bins.counts.length).fill(-1);
  values.forEach((v, ri) => {
    if (!Number.isFinite(v)) return;
    const bi = Math.min(bins.counts.length - 1, Math.max(0, Math.floor((v - bins.lo) / bins.step + 1e-9)));
    if (firstRow[bi]! < 0) firstRow[bi] = ri;
  });
  const name = fieldLabel(opts, xi);
  bins.counts.forEach((c, i) => {
    const a = bins.lo + i * bins.step;
    const b = a + bins.step;
    const x0 = X(a);
    const x1 = X(b);
    const top = Y(c);
    const bw = Math.max(1, x1 - x0 - 1);
    const bh = Math.max(1, rect.bottom - top);
    ctx.fillStyle = cols[0]!;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    barPath(ctx, x0 + 0.5, top, bw, bh, cornerR, "up");
    fillMaterialPath(ctx, top, top + bh, opts);
    if (firstRow[i]! >= 0) {
      pushHit(opts, {
        shape: "rect", x: x0, y: rect.top, w: x1 - x0, h: rect.bottom - rect.top,
        match: [],
        rowIndex: firstRow[i]!,
        reading: { label: `${formatAxisValue(a, bins.step)} – ${formatAxisValue(b, bins.step)}`, value: c, measure: "Count" },
        summary: {
          columns: [name, "Count"],
          row: [`${formatAxisValue(a, bins.step)} – ${formatAxisValue(b, bins.step)}`, formatTooltipNumber(c)],
        },
      });
    }
  });
  ctx.globalAlpha = 1;
  drawChartTicks(ctx, bins.lo, bins.hi, ys.min, ys.max, w, h, rect, opts);
}
