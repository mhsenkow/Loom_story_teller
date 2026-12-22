// Canvas 2D axes/title/legend overlay above WebGPU scatter and scenes (LOOM-141).
import { useEffect, type RefObject } from "react";
import { chartFontStack } from "@/lib/fontCatalog";
import { groupChartChannels } from "@/lib/channelGroups";
import { drawAxisFieldLabels, drawAxisFrame, drawChartSourceFootnote, drawChartTitleBlock, drawLogOmittedPill } from "@/lib/chartLooks";
import { FOOTNOTE_BAND_PX, resolveChartPad } from "@/lib/chartLayout";
import { formatDataValue } from "@/lib/chartAxes";
import { buildCategoricalLegendEntries, drawLegend, roundedBox } from "@/lib/chartLegend";
import { getThemeUiColors } from "@/lib/chartPalettes";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import { drawAxisTicks, drawGridLines } from "@/lib/canvasCharts/primitives";
import { DEFAULT_PAD } from "@/lib/canvasCharts/shared";
import { plotOf } from "@/lib/canvasCharts/plumbing";
import { scaleDomain, scaleY, type YScaleKind } from "@/lib/dsTransforms";
import { drawFireflyChrome, drawOrbitSceneChrome, extractGpuScenePoints, isWebGpuDrawableScene } from "@/lib/gpuScenes";
import { isWebGpuGlobeKind } from "@/lib/geoMaps";
import { drawGhostWatermark } from "./paintPasses";
import type { ScatterDataBounds } from "./extractScatterData";
import { getEffectiveScatterBounds } from "./extractScatterData";
import { stageDpr } from "./constants";
import type { ChartRecommendation } from "@/lib/recommendations";
import { drawEmptyMessage, resolveChartInk } from "@/lib/chartInk";

export type OverlayRefLine = { id: string; axis: "x" | "y"; value: number; value2?: number; label: string };
export type RefLinePillLayout = {
  id: string;
  axis: "x" | "y";
  pos: number;
  band: [number, number] | null;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Compute collision-safe ref-line and shaded-band label boxes clamped strictly inside `rect`. */
export function layoutRefLineLabels(
  lines: OverlayRefLine[],
  scaleX: ((v: number) => number) | null | undefined,
  scaleYFn: ((v: number) => number) | null | undefined,
  valueAxis: "x" | "y",
  rect: { left: number; top: number; right: number; bottom: number },
  measureWidth: (text: string) => number,
  pillH: number,
  gap = 3,
): RefLinePillLayout[] {
  const inset = 4;
  const minX = rect.left + inset;
  const maxX = rect.right - inset;
  const minY = rect.top + inset;
  const maxY = rect.bottom - inset;
  const placed: RefLinePillLayout[] = [];
  const overlaps = (x: number, y: number, w: number, h: number) =>
    placed.some((p) => x < p.x + p.w + gap && x + w + gap > p.x && y < p.y + p.h + gap && y + h + gap > p.y);

  for (const line of lines) {
    const axis = line.axis === "y" ? valueAxis : valueAxis === "x" ? "y" : "x";
    const scale = axis === "x" ? scaleX : scaleYFn;
    if (!scale || !Number.isFinite(line.value)) continue;
    let band: [number, number] | null = null;
    let text = `${line.label || "Ref"} · ${formatDataValue(line.value)}`;
    if (line.value2 != null && Number.isFinite(line.value2)) {
      const lo = Math.min(line.value, line.value2);
      const hi = Math.max(line.value, line.value2);
      const p0 = scale(lo);
      const p1 = scale(hi);
      const a = Math.max(axis === "x" ? rect.left : rect.top, Math.min(p0, p1));
      const b = Math.min(axis === "x" ? rect.right : rect.bottom, Math.max(p0, p1));
      if (b - a >= 1) {
        band = [a, b];
        text = `${line.label || "Band"} · ${formatDataValue(lo)}–${formatDataValue(hi)}`;
      }
    }
    const pos = scale(line.value);
    const inBounds = axis === "x" ? pos >= rect.left - 0.5 && pos <= rect.right + 0.5 : pos >= rect.top - 0.5 && pos <= rect.bottom + 0.5;
    if (!inBounds && !band) continue;
    const w = Math.min(Math.max(24, maxX - minX), measureWidth(text) + 10);
    const h = Math.min(pillH, Math.max(12, maxY - minY));
    const clampX = (x: number) => Math.max(minX, Math.min(maxX - w, x));
    const clampY = (y: number) => Math.max(minY, Math.min(maxY - h, y));
    let x = axis === "x" ? clampX(pos + 4) : clampX(maxX - w);
    let y = axis === "x" ? clampY(minY) : clampY(pos - h - 2);
    if (band && axis === "y") y = clampY((band[0] + band[1] - h) / 2);
    if (band && axis === "x") x = clampX((band[0] + band[1] - w) / 2);
    const step = h + gap;
    let tries = 0;
    while (overlaps(x, y, w, h) && tries++ < 12) {
      const down = clampY(y + step);
      const up = clampY(y - step);
      if (down !== y && !overlaps(x, down, w, h)) y = down;
      else if (up !== y && !overlaps(x, up, w, h)) y = up;
      else if (axis === "x") {
        const right = clampX(x + w + gap);
        const left = clampX(x - w - gap);
        if (right !== x && !overlaps(right, y, w, h)) x = right;
        else if (left !== x && !overlaps(left, y, w, h)) x = left;
        else y = down;
      } else {
        const left = clampX(x - Math.max(24, w * 0.5) - gap);
        if (left !== x && !overlaps(left, y, w, h)) x = left;
        else y = down === y ? up : down;
      }
    }
    placed.push({ id: line.id, axis, pos, band, text, x, y, w, h });
  }
  return placed;
}

function drawOverlayRefLines(
  ctx: CanvasRenderingContext2D,
  lines: OverlayRefLine[],
  scales: NonNullable<ChartRenderOpts["scales"]>,
  opts: ChartRenderOpts,
  ui: { bg: string; text: string; border: string },
) {
  const { rect } = scales;
  const font = `10px ${chartFontStack(opts.fontFamily)}`;
  ctx.save();
  ctx.font = font;
  const pills = layoutRefLineLabels(lines, scales.x, scales.y, scales.valueAxis ?? "y", rect, (t) => ctx.measureText(t).width, Math.max(16, (opts.axisFontSize ?? 11) + 5));
  for (const p of pills) {
    if (p.band) {
      const [a, b] = p.band;
      ctx.fillStyle = ui.text;
      ctx.globalAlpha = 0.08;
      if (p.axis === "x") ctx.fillRect(a, rect.top, b - a, rect.bottom - rect.top);
      else ctx.fillRect(rect.left, a, rect.right - rect.left, b - a);
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = ui.border;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      if (p.axis === "x") { ctx.moveTo(a, rect.top); ctx.lineTo(a, rect.bottom); ctx.moveTo(b, rect.top); ctx.lineTo(b, rect.bottom); }
      else { ctx.moveTo(rect.left, a); ctx.lineTo(rect.right, a); ctx.moveTo(rect.left, b); ctx.lineTo(rect.right, b); }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const rp = Math.round(p.pos) + 0.5;
    if (p.axis === "x" ? p.pos >= rect.left - 0.5 && p.pos <= rect.right + 0.5 : p.pos >= rect.top - 0.5 && p.pos <= rect.bottom + 0.5) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = ui.text;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (p.axis === "x") { ctx.moveTo(rp, rect.top); ctx.lineTo(rp, rect.bottom); }
      else { ctx.moveTo(rect.left, rp); ctx.lineTo(rect.right, rp); }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = ui.bg;
    ctx.beginPath();
    roundedBox(ctx, p.x, p.y, p.w, p.h, 4);
    ctx.fill();
    ctx.strokeStyle = ui.border;
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = ui.text;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(p.text, p.x + 5, p.y + p.h / 2, Math.max(8, p.w - 10));
  }
  ctx.restore();
}

export type UseAxesOverlayArgs = {
  axesOverlayRef: RefObject<HTMLCanvasElement | null>;
  canvasSized: boolean;
  activeChart: ChartRecommendation | null;
  gpuReady: boolean;
  useWebGPUScatter: boolean;
  useWebGpuScene: boolean;
  useWebGpuGlobe: boolean;
  extractScatterData: () => ScatterDataBounds | null;
  scatterView: { scale: number; panX: number; panY: number };
  sceneOrbit: { yaw: number; pitch: number; zoom: number };
  chartRenderOpts: ChartRenderOpts;
  refreshKey: number;
  effectiveTheme: string;
  isCompact: boolean;
  chartTitleOverrides: Record<string, string | null | undefined>;
  containerSize: { w: number; h: number };
  selectedFile: unknown;
  sampleRows: { rows: unknown[][]; columns: string[] } | null | undefined;
  chartSampleRows: { rows: unknown[][]; columns: string[] } | null | undefined;
  chartFootnoteText: string | null;
  chartColorInfo: { stops?: unknown[] } | null;
  footnoteOpts: (themeMuted?: string, themeBorder?: string) => Record<string, unknown>;
  fontEpoch: number;
  chartVisualOverrides: {
    chromeInfoBand?: string;
    legendOffsetX?: number;
    legendOffsetY?: number;
    legendWidth?: number;
    legendHeight?: number;
  };
  customRefLines: Record<string, OverlayRefLine[]>;
  focusedSeries: string | null;
  crosshairPos?: { dataX: number; dataY: number; screenX: number; screenY: number } | null;
  reducedMotion?: boolean;
};

export function useAxesOverlay(args: UseAxesOverlayArgs) {
  const {
    axesOverlayRef,
    canvasSized,
    activeChart,
    gpuReady,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    extractScatterData,
    scatterView,
    sceneOrbit,
    chartRenderOpts,
    refreshKey,
    effectiveTheme,
    isCompact,
    chartTitleOverrides,
    containerSize,
    selectedFile,
    sampleRows,
    chartSampleRows,
    chartFootnoteText,
    chartColorInfo,
    footnoteOpts,
    fontEpoch,
    chartVisualOverrides,
    customRefLines,
    focusedSeries,
    crosshairPos,
    reducedMotion,
  } = args;

  useEffect(() => {
    const overlay = axesOverlayRef.current;
    if (!overlay) return;
    if (activeChart?.kind === "dataCube") return;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    const dpr = stageDpr();
    const w = overlay.width / dpr;
    const h = overlay.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const paintFootnote = () => {
      if (!chartFootnoteText && !chartColorInfo?.stops?.length) return;
      const ui = getThemeUiColors(effectiveTheme);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawChartSourceFootnote(ctx, w, h, 24, chartFootnoteText ?? "", {
        ...footnoteOpts(ui.label, ui.border),
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };

    if (
      canvasSized &&
      activeChart &&
      ((useWebGpuScene && isWebGpuDrawableScene(activeChart.kind)) ||
        (useWebGpuGlobe && isWebGpuGlobeKind(activeChart.kind)))
    ) {
      const scenePad = resolveChartPad({
        kind: activeChart.kind,
        width: w,
        height: h,
        basePad: chartRenderOpts.chartPadding ?? DEFAULT_PAD,
        titleLayout: chartRenderOpts.titleLayout,
        tickRotation: chartRenderOpts.tickRotation,
        chartFrame: chartRenderOpts.chartFrame,
        isCompact,
        legendPosition: chartRenderOpts.legendPosition,
        axisFontSize: chartRenderOpts.axisFontSize,
        sourceFootnote: chartRenderOpts.sourceFootnote,
        chromeInfoBand: chartRenderOpts.chromeInfoBand,
      });
      const ui = getThemeUiColors(effectiveTheme);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if ((activeChart.kind === "firefly" || activeChart.kind === "scatter3d") && sampleRows) {
        const flyRows = chartSampleRows?.rows ?? sampleRows.rows;
        const flyCols = chartSampleRows?.columns ?? sampleRows.columns;
        const groupedFly = groupChartChannels(flyRows, flyCols, activeChart);
        const packed = extractGpuScenePoints(groupedFly.rows, groupedFly.columns, {
          xField: activeChart.xField ?? "",
          yField: activeChart.yField ?? null,
          zField: activeChart.zField,
          colorField: groupedFly.colorField,
          sizeField: activeChart.sizeField,
          timeField: activeChart.timeField,
          invertZ: !!activeChart.channelInvert?.z,
        });
        if (packed) {
          (activeChart.kind === "scatter3d" ? drawOrbitSceneChrome : drawFireflyChrome)(
            ctx,
            packed,
            w,
            h -
              ((chartFootnoteText || chartColorInfo?.stops?.length) &&
              (chartVisualOverrides.chromeInfoBand ?? "footer") === "footer"
                ? FOOTNOTE_BAND_PX
                : 0),
            scenePad,
            {
              ...chartRenderOpts,
              ...sceneOrbit,
              fontFamily: chartRenderOpts.fontFamily,
              axisFontSize: chartRenderOpts.axisFontSize,
              themeText: ui.text,
              themeMuted: ui.label,
              themeBorder: ui.border,
              themeBg: ui.bg,
            },
          );
        } else {
          drawEmptyMessage(
            ctx,
            w,
            h,
            "No numeric values to show in this scene",
            resolveChartInk({ themeBg: ui.bg, themeText: ui.text, themeMuted: ui.label, themeBorder: ui.border }),
            chartFontStack(chartRenderOpts.fontFamily),
            false,
            chartRenderOpts.axisFontSize,
          );
        }
      }
      const titleText = chartTitleOverrides[activeChart.id] ?? activeChart.title;
      drawChartTitleBlock(ctx, w, h, scenePad, titleText, activeChart.subtitle ?? undefined, {
        titleX: chartRenderOpts.titleX,
        titleY: chartRenderOpts.titleY,
        titleWidth: chartRenderOpts.titleWidth,
        titleScale: chartRenderOpts.titleScale,
        titleLayout: chartRenderOpts.titleLayout,
        fontFamily: chartRenderOpts.fontFamily,
        titleFontWeight: chartRenderOpts.titleFontWeight,
        titleItalic: chartRenderOpts.titleItalic,
        themeText: ui.text,
        themeMuted: ui.label,
        themeBorder: ui.border,
        axisLabelColor: chartRenderOpts.axisLabelColor,
        axisFontSize: chartRenderOpts.axisFontSize,
      });
      paintFootnote();
      drawGhostWatermark(ctx, chartRenderOpts, sampleRows?.rows.length ?? 0, w, h, scenePad, chartFontStack(chartRenderOpts.fontFamily), ui.text);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }

    if (!canvasSized || !activeChart || activeChart.kind !== "scatter" || !gpuReady || !useWebGPUScatter) return;
    const sd = extractScatterData();
    if (!sd) {
      const ui = getThemeUiColors(effectiveTheme);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const message =
        activeChart.yScale === "log"
          ? "Log scale requires positive Y values"
          : "No points to plot";
      drawEmptyMessage(
        ctx,
        w,
        h,
        message,
        resolveChartInk({ themeBg: ui.bg, themeText: ui.text, themeMuted: ui.label, themeBorder: ui.border }),
        chartFontStack(chartRenderOpts.fontFamily),
        false,
        chartRenderOpts.axisFontSize,
      );
      paintFootnote();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    const overlayPad = resolveChartPad({
      kind: "scatter",
      width: w,
      height: h,
      basePad: chartRenderOpts.chartPadding ?? DEFAULT_PAD,
      titleLayout: chartRenderOpts.titleLayout,
      tickRotation: chartRenderOpts.tickRotation,
      chartFrame: chartRenderOpts.chartFrame,
      isCompact,
      legendPosition: chartRenderOpts.legendPosition,
      axisFontSize: chartRenderOpts.axisFontSize,
      sourceFootnote: chartRenderOpts.sourceFootnote,
      chromeInfoBand: chartRenderOpts.chromeInfoBand,
    });
    const eff = getEffectiveScatterBounds(sd, scatterView);
    const yScaleKind = (activeChart.yScale ?? "linear") as YScaleKind;
    let yMin = eff.yMin;
    let yMax = eff.yMax;
    if (yScaleKind !== "linear") {
      const d = scaleDomain(yMin, yMax, yScaleKind);
      yMin = d.min;
      yMax = d.max;
    }
    const ui = getThemeUiColors(effectiveTheme);
    const overlayOpts: ChartRenderOpts = {
      ...chartRenderOpts,
      chartPadding: overlayPad,
      themeBg: ui.bg,
      themeText: ui.text,
      themeMuted: ui.label,
      themeBorder: ui.border,
      yScale: yScaleKind === "linear" ? undefined : yScaleKind,
    };
    const toSX = (v: number) =>
      overlayPad + ((v - eff.xMin) / (eff.xMax - eff.xMin || 1)) * (w - 2 * overlayPad);
    const toSY = (v: number) => {
      if (yScaleKind !== "linear") {
        return h - overlayPad - scaleY(v, yMin, yMax, yScaleKind) * (h - 2 * overlayPad);
      }
      return h - overlayPad - ((v - yMin) / (yMax - yMin || 1)) * (h - 2 * overlayPad);
    };
    overlayOpts.scales = { x: toSX, y: toSY, valueAxis: "y", rect: plotOf(w, h, overlayPad) };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawAxisFrame(ctx, w, h, overlayPad, overlayOpts);
    drawAxisFieldLabels(ctx, w, h, overlayPad, activeChart.xField ?? "", activeChart.yField, overlayOpts);
    const titleText = chartTitleOverrides[activeChart.id] ?? activeChart.title;
    drawChartTitleBlock(ctx, w, h, overlayPad, titleText, activeChart.subtitle ?? undefined, {
      titleX: overlayOpts.titleX,
      titleY: overlayOpts.titleY,
      titleWidth: overlayOpts.titleWidth,
      titleScale: overlayOpts.titleScale,
      titleLayout: overlayOpts.titleLayout,
      fontFamily: overlayOpts.fontFamily,
      titleFontWeight: overlayOpts.titleFontWeight,
      titleItalic: overlayOpts.titleItalic,
      themeText: ui.text,
      themeMuted: ui.label,
      themeBorder: ui.border,
      axisLabelColor: overlayOpts.axisLabelColor,
      axisFontSize: overlayOpts.axisFontSize,
    });
    if (chartFootnoteText || chartColorInfo?.stops?.length) {
      drawChartSourceFootnote(ctx, w, h, overlayPad, chartFootnoteText ?? "", {
        ...footnoteOpts(ui.label, ui.border),
        fontFamily: overlayOpts.fontFamily,
      });
    }
    if (overlayOpts.showGrid) {
      drawGridLines(ctx, eff.xMin, eff.xMax, yMin, yMax, w, h, overlayPad, overlayOpts);
    }
    drawAxisTicks(ctx, eff.xMin, eff.xMax, yMin, yMax, w, h, overlayPad, overlayOpts);
    const refLines = activeChart ? customRefLines[activeChart.id] ?? [] : [];
    if (refLines.length && overlayOpts.scales) {
      drawOverlayRefLines(ctx, refLines, overlayOpts.scales, overlayOpts, ui);
    }
    if (crosshairPos && overlayOpts.scales) {
      const { rect } = overlayOpts.scales;
      const cx = toSX(crosshairPos.dataX);
      const cy = toSY(crosshairPos.dataY);
      if (cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom) {
        const staticMotion = reducedMotion ?? (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
        ctx.clip();
        ctx.setLineDash(staticMotion ? [] : [4, 3]);
        ctx.strokeStyle = ui.bg;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cx, rect.top); ctx.lineTo(cx, rect.bottom);
        ctx.moveTo(rect.left, cy); ctx.lineTo(rect.right, cy);
        ctx.stroke();
        ctx.strokeStyle = ui.accent;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
    drawGhostWatermark(ctx, overlayOpts, sd.points.length, w, h, overlayPad, chartFontStack(overlayOpts.fontFamily), ui.text);
    if (sd.droppedLogCount) {
      const plot = plotOf(w, h, overlayPad);
      drawLogOmittedPill(ctx, plot, sd.droppedLogCount, overlayOpts);
    }
    const legendRows = chartSampleRows?.rows ?? sampleRows?.rows ?? [];
    const legendCols = chartSampleRows?.columns ?? sampleRows?.columns ?? [];
    const groupedLegend = groupChartChannels(legendRows, legendCols, activeChart);
    const cIdx = groupedLegend.colorField ? groupedLegend.columns.indexOf(groupedLegend.colorField) : -1;
    const legendEntries = buildCategoricalLegendEntries(groupedLegend.rows, cIdx, chartRenderOpts.colors);
    const legendPos = chartRenderOpts.legendPosition ?? "auto";
    if (legendPos !== "none" && legendEntries && legendEntries.length > 1) {
      drawLegend(
        ctx,
        legendEntries,
        legendPos,
        w,
        h,
        overlayPad,
        chartFontStack(overlayOpts.fontFamily),
        ui.bg,
        ui.border,
        ui.text,
        activeChart.colorField ?? undefined,
        [],
        {
          x: chartVisualOverrides.legendOffsetX,
          y: chartVisualOverrides.legendOffsetY,
          width: chartVisualOverrides.legendWidth,
          height: chartVisualOverrides.legendHeight,
        },
        overlayOpts.axisFontSize,
      );
    }
    if (focusedSeries) {
      const unitBits = [chartRenderOpts.xUnit, chartRenderOpts.yUnit].filter(Boolean).join(" · ");
      const label = `Series focus: ${focusedSeries}${unitBits ? ` · ${unitBits}` : ""}`;
      ctx.save();
      ctx.font = `${overlayOpts.axisFontSize ?? 11}px ${chartFontStack(overlayOpts.fontFamily)}`;
      const pillW = Math.min(Math.max(40, w - 2 * overlayPad), ctx.measureText(label).width + 14);
      const pillH = Math.max(18, (overlayOpts.axisFontSize ?? 11) + 6);
      const py = Math.max(4, h - Math.max(22, overlayPad * 0.6) - 2);
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = ui.bg;
      ctx.beginPath();
      roundedBox(ctx, overlayPad, py, pillW, pillH, 4);
      ctx.fill();
      ctx.strokeStyle = ui.border;
      ctx.lineWidth = 0.75;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = ui.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, overlayPad + 7, py + pillH / 2, Math.max(12, pillW - 14));
      ctx.restore();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }, [
    canvasSized,
    activeChart,
    gpuReady,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    extractScatterData,
    scatterView,
    sceneOrbit,
    chartRenderOpts,
    refreshKey,
    effectiveTheme,
    isCompact,
    chartTitleOverrides,
    containerSize.w,
    containerSize.h,
    selectedFile,
    sampleRows,
    chartSampleRows,
    chartFootnoteText,
    chartColorInfo,
    footnoteOpts,
    fontEpoch,
    chartVisualOverrides,
    axesOverlayRef,
    customRefLines,
    focusedSeries,
    crosshairPos,
    reducedMotion,
  ]);
}
