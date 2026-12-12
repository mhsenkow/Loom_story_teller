import { chartNumber } from "../chartNumbers";
// =================================================================
// Canvas 2D scatter renderer.
// (extracted from ChartView.tsx — LOOM-141 / LOOM-142)
// =================================================================

import { fieldLabel, formatAxisTooltip, plotOf, pushHit, setLegend } from "./plumbing";
import { canvasThemeMuted } from "./chartTheme";
import { drawLogOmittedPill } from "../chartLooks";
import { densityAwarePointMarks } from "../chartLayout";
import { type ChartRenderOpts } from "../chartRenderTypes";
import { formatTooltipNumber } from "../chartTooltip";
import { type YScaleKind, anomalyRowIndices, residualYs, scaleDomain, scaleY } from "../dsTransforms";
import { drawScatterMarginals, drawScatterTrail } from "./axisHelpers";
import { type PointVisualOverrides, drawAxisTicks, drawEmojiMark, drawGridLines, drawMark, encodingNorm, jitter, numRange } from "./primitives";
import { DEFAULT_COLORS } from "./shared";
import { directedUnit } from "../channelInvert";
import { markSymbols } from "../markSymbols";
import { drawEmptyMessage, resolveChartInk } from "../chartInk";

export function renderFullScatter(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  sizeIdx: number,
  w: number,
  h: number,
  pad: number,
  opts?: ChartRenderOpts,
  encodingIndices?: { glowIdx: number; outlineIdx: number; opacityIdx: number },
  clusterByRow?: Record<number, number>,
  viewBounds?: { xMin: number; xMax: number; yMin: number; yMax: number },
) {
  if (yi < 0) return;
  const cols = opts?.colors ?? DEFAULT_COLORS;
  const [dataXMin, dataXMax] = numRange(rows, xi);
  const [dataYMin, dataYMax] = numRange(rows, yi);
  const xs = rows.map((r) => chartNumber(r[xi]));
  const ysRaw = rows.map((r) => chartNumber(r[yi]));
  const fit = opts?.residualOverlay ? residualYs(xs, ysRaw) : null;
  const plotYs = fit
    ? ysRaw.map((y, i) => (Number.isFinite(y) ? fit.residuals[i]! : NaN))
    : ysRaw;
  let dataYMin2 = dataYMin;
  let dataYMax2 = dataYMax;
  if (fit) {
    const finite = plotYs.filter((v) => Number.isFinite(v));
    dataYMin2 = finite.length ? Math.min(...finite) : -1;
    dataYMax2 = finite.length ? Math.max(...finite) : 1;
    if (dataYMin2 === dataYMax2) {
      dataYMin2 -= 1;
      dataYMax2 += 1;
    }
  }
  const sharedBounds = fit ? undefined : viewBounds ?? opts?.sharedScatterBounds;
  const xMin = sharedBounds?.xMin ?? dataXMin;
  const xMax = sharedBounds?.xMax ?? dataXMax;
  let yMin = sharedBounds?.yMin ?? dataYMin2;
  let yMax = sharedBounds?.yMax ?? dataYMax2;
  const yScaleKind = (opts?.yScale ?? "linear") as YScaleKind;
  if (yScaleKind === "log" && !fit && !sharedBounds) {
    const positive = plotYs.filter(v => v > 0);
    if (!positive.length) {
      if (!opts?.mini) {
        drawEmptyMessage(
          ctx,
          w,
          h,
          "Log scale needs positive Y values",
          resolveChartInk(opts ?? {}),
          opts?.fontFamily ?? "Inter",
          false,
          opts?.axisFontSize,
        );
      }
      return;
    }
    yMin = Math.min(...positive);
    yMax = Math.max(...positive);
  }
  if (yScaleKind !== "linear" && !fit) {
    const d = scaleDomain(yMin, yMax, yScaleKind);
    yMin = d.min;
    yMax = d.max;
  }
  const [sizeMin, sizeMax] = sizeIdx >= 0 ? numRange(rows, sizeIdx) : [0, 1];
  const sizeRange = sizeMax - sizeMin || 1;
  const catMap = new Map<string, number>(opts?.seriesIndices);
  let next = catMap.size;
  const rowSource = opts?.rowSourceIndices;
  const sampleIdxOf = (ri: number) => rowSource?.[ri] ?? ri;
  const anom = opts?.anomalyHighlight ? new Set(anomalyRowIndices(rows, yi)) : null;

  const glowIdx = encodingIndices?.glowIdx ?? -1;
  const outlineIdx = encodingIndices?.outlineIdx ?? -1;
  const opacityIdx = encodingIndices?.opacityIdx ?? -1;
  const getGlowNorm = glowIdx >= 0 ? encodingNorm(rows, glowIdx) : null;
  const getOutlineNorm = outlineIdx >= 0 ? encodingNorm(rows, outlineIdx) : null;
  const getOpacityNorm = opacityIdx >= 0 ? encodingNorm(rows, opacityIdx) : null;
  const glowIntensity = opts?.glowIntensity ?? 8;

  const rect = plotOf(w, h, pad, opts);
  const plotW = Math.max(1, rect.right - rect.left);
  const plotH = Math.max(1, rect.bottom - rect.top);
  let nValid = 0;
  let droppedLog = 0;
  for (let i = 0; i < rows.length; i++) {
    const x = chartNumber(rows[i]![xi]);
    const y = plotYs[i]!;
    if (!isNaN(x) && Number.isFinite(y) && !(yScaleKind === "log" && !fit && y <= 0)) nValid++;
    else if (!isNaN(x) && Number.isFinite(y) && yScaleKind === "log" && !fit && y <= 0) droppedLog++;
  }
  const focusList = opts?.focusedSeries
    ? Array.isArray(opts.focusedSeries) ? opts.focusedSeries : [opts.focusedSeries]
    : null;
  const marks = densityAwarePointMarks({
    n: nValid,
    plotW,
    plotH,
    hasSizeEncoding: sizeIdx >= 0,
    sizeScale: opts?.sizeScale ?? 1,
    pointSize: opts?.pointSize ?? 12,
    opacity: opts?.opacity ?? 0.7,
    opacityUserSet: opts?.opacityUserSet,
  });
  const baseAlpha = marks.opacity;
  const baseRadius = marks.minR;
  const maxSizeRadius = marks.maxR;

  const toSX = (v: number) => rect.left + ((v - xMin) / (xMax - xMin || 1)) * plotW;
  const toSY = (v: number) => {
    if (yScaleKind !== "linear" && !fit) {
      const t = scaleY(v, yMin, yMax, yScaleKind);
      return rect.bottom - t * plotH;
    }
    return rect.bottom - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  };
  if (opts) opts.scales = { x: toSX, y: toSY, valueAxis: "y", rect: plotOf(w, h, pad, opts) };
  if (!opts?.mini) drawGridLines(ctx, xMin, xMax, yMin, yMax, w, h, pad, opts);
  if (opts?.showMarginals && !fit) drawScatterMarginals(ctx, rows, xi, yi, xMin, xMax, yMin, yMax, w, h, pad, opts);
  if (opts?.connectTrail && !fit) drawScatterTrail(ctx, rows, xi, yi, ci, toSX, toSY, opts);

  // Residual mode: zero line; otherwise optional fit line under residual stems
  if (fit) {
    const zy = toSY(0);
    ctx.save();
    ctx.strokeStyle = canvasThemeMuted(opts);
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(rect.left, zy);
    ctx.lineTo(rect.right, zy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  const symbols = markSymbols(opts, opts?.fieldNames, rows, nValid);
  const jitterPx = opts?.markJitter ?? 0;
  let pointIdx = 0;
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri]!;
    const x = chartNumber(r[xi]);
    const y = plotYs[ri]!;
    if (isNaN(x) || !Number.isFinite(y) || (yScaleKind === "log" && !fit && y <= 0)) continue;
    let cat = 0;
    let seriesLabel = "";
    if (ci >= 0) {
      const k = String(r[ci]);
      seriesLabel = k;
      if (!catMap.has(k)) catMap.set(k, next++);
      cat = catMap.get(k)!;
    }
    const entityDim =
      opts?.entityFocus != null &&
      String(r[opts.entityFocus.fieldIdx] ?? "") !== opts.entityFocus.value;
    const dimmed =
      entityDim ||
      Boolean(focusList?.length && seriesLabel && !focusList.includes(seriesLabel));
    let radius = baseRadius;
    if (sizeIdx >= 0) {
      const s = chartNumber(r[sizeIdx]);
      if (!isNaN(s)) {
        const t = directedUnit((s - sizeMin) / sizeRange, opts?.channelInvert?.size);
        radius = baseRadius + Math.sqrt(t) * (maxSizeRadius - baseRadius);
      }
    } else {
      radius = (baseRadius + maxSizeRadius) / 2;
    }
    let sx = toSX(x);
    let sy = toSY(y);
    if (jitterPx > 0) {
      sx += jitter(pointIdx * 2, jitterPx);
      sy += jitter(pointIdx * 2 + 1, jitterPx);
    }
    pointIdx++;

    const sourceIndex = sampleIdxOf(ri);
    const useCluster = clusterByRow != null && clusterByRow[sourceIndex] !== undefined;
    const fillColor = useCluster
      ? cols[(clusterByRow[sourceIndex] ?? 0) % cols.length]
      : cols[cat % cols.length];

    let pointOverrides: PointVisualOverrides | undefined;
    if (getGlowNorm || getOutlineNorm || getOpacityNorm) {
      const gNorm = getGlowNorm ? directedUnit(getGlowNorm(r), opts?.channelInvert?.glow) : 0;
      const oNorm = getOutlineNorm ? directedUnit(getOutlineNorm(r), opts?.channelInvert?.outline) : 0;
      const pNorm = getOpacityNorm ? directedUnit(getOpacityNorm(r), opts?.channelInvert?.opacity) : 1;
      pointOverrides = {
        alpha: getOpacityNorm != null ? Math.max(0.15, baseAlpha * (0.3 + 0.7 * pNorm)) : undefined,
        glow: getGlowNorm != null ? (gNorm > 0.05 ? gNorm * glowIntensity : 0) : undefined,
        stroke: getOutlineNorm != null ? oNorm > 0.3 : undefined,
        strokeWidth: getOutlineNorm != null && oNorm > 0.3 ? 0.5 + oNorm * 2 : undefined,
      };
    }

    const symbol = symbols.of(r);
    const drawAlpha = dimmed ? Math.min(0.12, baseAlpha * 0.2) : (pointOverrides?.alpha ?? baseAlpha);
    if (symbol.glyph) {
      drawEmojiMark(ctx, symbol.glyph, sx, sy, radius, drawAlpha);
    } else {
      drawMark(ctx, symbol.shape, sx, sy, radius, fillColor, drawAlpha, opts, pointOverrides);
    }
    if (anom?.has(ri)) {
      ctx.strokeStyle = fillColor;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(sx, sy, radius + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (opts?.hits) {
      const cols2 = [fieldLabel(opts, xi), fit ? `${fieldLabel(opts, yi)} residual` : fieldLabel(opts, yi)];
      const vals: (string | number | null)[] = [formatAxisTooltip(opts, xi, x), formatAxisTooltip(opts, yi, y)];
      if (ci >= 0) { cols2.unshift(fieldLabel(opts, ci)); vals.unshift(String(r[ci])); }
      pushHit(opts, {
        shape: "circle", cx: sx, cy: sy, r: Math.max(4, radius),
        match: [[xi, String(r[xi])], [yi, String(r[yi])]],
        rowIndex: sampleIdxOf(ri),
        summary: { columns: cols2, row: vals },
        reading: {
          label: ci >= 0 ? String(r[ci]) : formatTooltipNumber(x),
          value: y,
          measure: fieldLabel(opts, yi),
          order: x,
          series: ci >= 0 ? String(r[ci]) : undefined,
        },
      });
    }
  }
  ctx.globalAlpha = 1;
  const symbolLegend = symbols.legend((row) => cols[ci >= 0 ? (catMap.get(String(row[ci])) ?? 0) % cols.length : 0]!);
  if (symbolLegend) {
    setLegend(opts, symbolLegend);
  } else if (ci >= 0 && !clusterByRow) {
    setLegend(opts, [...catMap.entries()].map(([label, i]) => ({ label, color: cols[i % cols.length]! })));
  }
  if (!opts?.mini) {
    drawAxisTicks(ctx, xMin, xMax, yMin, yMax, w, h, pad, opts);
    drawLogOmittedPill(ctx, plotOf(w, h, pad, opts), droppedLog, opts);
  }
}
