// =================================================================
// ChartCard — Mini Preview Thumbnail
// =================================================================
// Renders a small Canvas 2D preview of a chart recommendation.
// Click to promote it to the full-size chart view.
// =================================================================

"use client";

import { fillMaterialPath } from "@/lib/canvasCharts/material";
import { useChartTheme } from "@/components/useChartTheme";
import { resolveThemeChartStyle } from "@/lib/themeChartStyle";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import { useEffect, useRef, useCallback, useMemo } from "react";
import type { ChartRecommendation } from "@/lib/recommendations";
import type { QueryResult } from "@/lib/store";
import {
  contrastingInk,
  discreteSeriesColors,
  getThemeUiColors,
  resolveChartColors,
  sampleContinuous,
  VIZ_SEMANTIC,
  type ThemeUiColors,
} from "@/lib/chartPalettes";
import { buildBarFacetGrid } from "@/lib/chartTooltip";
import { classifyKeys } from "@/lib/chartAxes";
import type { YAggregateOption } from "@/lib/recommendations";
import { useLoomStore } from "@/lib/store";
import { densityAwarePointMarks } from "@/lib/chartLayout";
import { isOddChartKind, renderOddChart, ODD_CHART_KIND_OPTIONS } from "@/lib/oddCharts";
import { isGpuSceneKind, extractGpuScenePoints, renderGpuSceneCanvas, GPU_SCENE_KIND_OPTIONS } from "@/lib/gpuScenes";
import { buildDataCube, renderDataCubeCanvas } from "@/lib/dataCube";
import { isGeoFamilyKind, isGeoMapKind, renderGeoMapCanvas, loadAtlas, GEO_MAP_KIND_OPTIONS } from "@/lib/geoMaps";
import { isAtlasLoaded } from "@/lib/geoAtlas";
import { partitionRowsByFacet, clampTopN, DEFAULT_TOP_N } from "@/lib/chartFacets";
import { cancelScheduledIdleCallback, scheduleIdleCallback } from "@/lib/idleCallback";
import { buildFlowGraph, layoutForceNetwork, layoutArcDiagram, strokeArcLink } from "@/lib/flowGraphs";
import { buildCorrMatrix, buildPareto, rollingMean, normalizeSeriesValues, scaleY, scaleDomain, type YScaleKind } from "@/lib/dsTransforms";
import { groupedChannelsForThumb, getCachedThumbBitmap, setCachedThumbBitmap, thumbBitmapCacheKey } from "@/lib/chartThumbnailCache";
import { screenDevicePixelRatio } from "@/lib/chartStagePixels";
import { aggregateValues } from "@/lib/canvasCharts/plumbing";
import { chartFont, resolveChartAxisFontSize } from "@/lib/chartType";
import { ensureChartFontLoaded, resolveChartFontFamily } from "@/lib/fontCatalog";
import { fitTextEllipsis } from "@/lib/chartLayout";
import { aggregateThumbnailRows } from "@/lib/chartThumbnailAggregation";
import { renderFullScatter } from "@/lib/canvasCharts/scatter";
import { renderFullHeatmap, renderFullLine } from "@/lib/canvasCharts/lineHeatmap";
import { renderFullHexbin } from "@/lib/canvasCharts/statCharts";
import { preferMeasureAxes } from "@/lib/canvasCharts/shared";
import { drawEmptyMessage, resolveChartInk } from "@/lib/chartInk";
import { renderFullArea } from "@/lib/canvasCharts/distributions";
import { chartNumber } from "@/lib/chartNumbers";

const FALLBACK_COLORS = discreteSeriesColors(resolveChartColors({ paletteId: "categorical" }), 8);

const KIND_LABELS: Record<string, string> = {
  scatter: "Scatter",
  bubble: "Bubble",
  hexbin: "Hexbin",
  bar: "Bar",
  lollipop: "Lollipop",
  dumbbell: "Dumbbell",
  histogram: "Histogram",
  line: "Line",
  heatmap: "Heatmap",
  strip: "Strip",
  violin: "Violin",
  ridgeline: "Ridgeline",
  box: "Box",
  area: "Area",
  pie: "Pie",
  funnel: "Funnel",
  radar: "Radar",
  parallel: "Parallel",
  waterfall: "Waterfall",
  treemap: "Treemap",
  sunburst: "Sunburst",
  choropleth: "Choropleth",
  forceBubble: "Force Bubble",
  sankey: "Sankey",
  network: "Network",
  arcDiagram: "Arc diagram",
  pareto: "Pareto",
  corrMatrix: "Correlation",
  ...Object.fromEntries(ODD_CHART_KIND_OPTIONS.map((o) => [o.value, o.label])),
  ...Object.fromEntries(GPU_SCENE_KIND_OPTIONS.map((o) => [o.value, o.label])),
  ...Object.fromEntries(GEO_MAP_KIND_OPTIONS.map((o) => [o.value, o.label])),
};

export function ChartCard({
  rec,
  data,
  isActive,
  onClick,
  compact = false,
  hero = false,
  micro = false,
  nativeTitle = true,
  previewOnly = false,
}: {
  rec: ChartRecommendation;
  data: QueryResult | null;
  isActive: boolean;
  onClick: () => void;
  /** Narrow fixed-width card for mobile horizontal rails */
  compact?: boolean;
  /** Large preview for deep-scan swipe deck */
  hero?: boolean;
  /** Shape-first thumb — denser canvas, thinner chrome (What’s interesting / dense rails) */
  micro?: boolean;
  /** Browser tooltip on hover — off when a sibling Data chip owns the TLDR. */
  nativeTitle?: boolean;
  /** Non-interactive canvas for a story card that owns its own text and action. */
  previewOnly?: boolean;
}) {
  const theme = useChartTheme();
  const themeStyle = useMemo(() => resolveThemeChartStyle(theme), [theme]);
  const colorblind = useLoomStore((s) => s.appSettings.colorblindCharts);
  const appFont = useLoomStore((s) => s.appSettings.font);
  const faces = useLoomStore((s) => s.appSettings.faces);
  const fontOverride = useLoomStore((s) => s.chartVisualOverrides.fontFamily);
  const textSize = useLoomStore((s) => s.chartVisualOverrides.axisFontSize);
  const fontFamily = resolveChartFontFamily(fontOverride, appFont, faces);
  const axisFontSize = resolveChartAxisFontSize(textSize);
  useEffect(() => { ensureChartFontLoaded(fontFamily, faces); }, [fontFamily, faces]);
  const { COLORS, SEQ, ui } = useMemo(() => {
    const resolved = resolveChartColors({
      paletteId: "auto",
      theme,
      colorblind: !!colorblind,
      chartKind: rec.kind,
    });
    const colors = resolved.continuous
      ? resolved.colors
      : discreteSeriesColors(resolved, 8);
    const themeUi = getThemeUiColors(theme);
    // Magnitude ramp (heatmap / hexbin / density maps). Oriented so the
    // densest cells carry the most contrast against the card background:
    // dark→light on dark themes, light→dark on light themes.
    const seqBase = resolved.continuous
      ? resolved.colors
      : resolveChartColors({ paletteId: "auto", theme, colorblind: !!colorblind, chartKind: "heatmap" }).colors;
    const bgIsLight = contrastingInk(themeUi.bg) !== "#ffffff";
    return {
      COLORS: colors.length >= 4 ? colors : FALLBACK_COLORS,
      SEQ: bgIsLight ? [...seqBase].reverse() : seqBase,
      ui: themeUi,
    };
  }, [theme, colorblind, rec.kind]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const container = containerRef.current;
    const width = container?.offsetWidth ?? canvas.getBoundingClientRect().width;
    const height = container?.offsetHeight ?? canvas.getBoundingClientRect().height;
    if (width <= 0 || height <= 0) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = screenDevicePixelRatio();
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);

    // Item 38: reuse cached bitmap when the card scrolls back into view.
    const cacheKey = thumbBitmapCacheKey(rec.id, theme, pw, ph);
    const cached = getCachedThumbBitmap(cacheKey);
    if (cached) {
      canvas.width = pw;
      canvas.height = ph;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.drawImage(cached, 0, 0);
      return;
    }

    canvas.width = pw;
    canvas.height = ph;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);

    const w = width;
    const h = height;
    // Micro thumbs skip chrome padding — just the marks, shrunk to fit
    const pad = micro ? 3 : hero ? 8 : 6;

    ctx.clearRect(0, 0, w, h);

    const xIdx = data.columns.indexOf(rec.xField);
    const yIdx = rec.yField ? data.columns.indexOf(rec.yField) : -1;
    const rowIdx = rec.rowField ? data.columns.indexOf(rec.rowField) : -1;
    const y2Idx = rec.y2Field ? data.columns.indexOf(rec.y2Field) : -1;
    const topN = rec.topN != null ? clampTopN(rec.topN) : null;

    // corrMatrix / radar / parallel draw from all columns — they don't need a resolved X.
    const xOptional =
      rec.kind === "corrMatrix" || rec.kind === "radar" || rec.kind === "parallel";
    if (xIdx === -1 && !xOptional) return;

    const pointPreview = ["scatter", "bubble", "strip"].includes(rec.kind)
      || isGeoFamilyKind(rec.kind) || isGpuSceneKind(rec.kind);
    const grouped = groupedChannelsForThumb(data, rec, pointPreview ? 1500 : Infinity);
    const rows = grouped.rows;
    const seriesField = grouped.colorField ?? (["line", "radar", "bump"].includes(rec.kind) ? rec.emojiField ?? grouped.shapeField : null);
    const cIdx = seriesField ? grouped.columns.indexOf(seriesField) : -1;
    if (!rows.length) return;

    const paintPanel = (
      panelRows: unknown[][],
      ox: number,
      oy: number,
      pw: number,
      ph: number,
      panelPad = pad,
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, pw, ph);
      ctx.clip();
      ctx.translate(ox, oy);
      paintKind(ctx, panelRows, {
        themeStyle,
        kind: rec.kind,
        xIdx,
        yIdx,
        cIdx,
        y2Idx,
        sizeIdx: rec.sizeField ? data.columns.indexOf(rec.sizeField) : -1,
        columns: grouped.columns,
        w: pw,
        h: ph,
        pad: panelPad,
        colors: COLORS,
        seq: SEQ,
        ui,
        fontFamily,
        axisFontSize,
        topN,
        comparePrevious: !!rec.comparePrevious,
        yAggregate: rec.yAggregate ?? null,
        yScale: rec.yScale ?? "linear",
        barStackMode: rec.barStackMode ?? null,
        rollingWindow: rec.rollingWindow ?? null,
        seriesNormalize: rec.seriesNormalize ?? null,
        residualOverlay: !!rec.residualOverlay,
        anomalyHighlight: !!rec.anomalyHighlight,
        analysis: rec.kind === "line" && rec.analysisPreset ? {
          scope: rec.id,
          forecast: rec.analysisPreset.forecast
            ? { enabled: true, horizon: rec.analysisPreset.forecast.horizon, horizonMonths: rec.analysisPreset.forecast.horizonMonths, method: rec.analysisPreset.forecast.method, season: rec.analysisPreset.forecast.season }
            : undefined,
          anomaly: rec.analysisPreset.anomaly
            ? { enabled: true, window: rec.analysisPreset.anomaly.window, threshold: rec.analysisPreset.anomaly.threshold }
            : undefined,
        } : undefined,
        bumpMode: rec.bumpMode ?? null,
        wordCloudMode: rec.wordCloudMode ?? null,
        pyramidScaleMode: rec.pyramidScaleMode,
        deltaDisplay: rec.deltaDisplay,
        // Terrain Height is Z; older recs may still carry it on sizeField.
        zField: rec.zField ?? (rec.kind === "quakeTerrain" ? rec.sizeField : null),
        timeField: rec.timeField,
        trailId: rec.trailId,
        sizeField: rec.sizeField,
        xField: rec.xField,
        yField: rec.yField,
        colorField: grouped.colorField,
        layoutDirection: rec.layoutDirection,
        pointEncoding: { ...rec, colorField: grouped.colorField, shapeField: grouped.shapeField },
        hero,
      });
      ctx.restore();
    };

    if (rowIdx >= 0 && (rec.kind === "bar" || rec.kind === "line" || rec.kind === "area" || rec.kind === "scatter" || rec.kind === "bubble")) {
      const panels = partitionRowsByFacet(rows, rowIdx, hero ? 6 : micro ? 4 : 4);
      if (panels.length >= 2) {
        const cols = panels.length <= 2 ? panels.length : 2;
        const rowsN = Math.ceil(panels.length / cols);
        const gap = micro ? 1 : 2;
        const cw = (w - gap * (cols - 1)) / cols;
        const ch = (h - gap * (rowsN - 1)) / rowsN;
        const labelH = micro ? 0 : (hero ? axisFontSize : 11) + 5;
        panels.forEach((p, i) => {
          const c = i % cols;
          const r = Math.floor(i / cols);
          const x = c * (cw + gap);
          const y = r * (ch + gap);
          if (!micro) {
            // Tiny facet label strip (full cards only — micro is shapes-only)
            ctx.fillStyle = ui.muted;
            ctx.globalAlpha = 0.85;
            ctx.font = chartFont(hero ? axisFontSize : 11, fontFamily, 600);
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            const label = fitTextEllipsis(ctx, p.key, cw - 4);
            ctx.fillText(label, x + 2, y + 1);
            ctx.globalAlpha = 1;
          }
          paintPanel(p.rows, x, y + labelH, cw, Math.max(12, ch - labelH), micro ? 2 : 3);
        });
        return;
      }
    }

    paintPanel(rows, 0, 0, w, h, pad);

    // Item 38: cache the bitmap for fast redraw when the card re-enters viewport.
    if (typeof createImageBitmap === "function") {
      createImageBitmap(canvas).then((bmp) => setCachedThumbBitmap(cacheKey, bmp)).catch(() => {});
    }
  }, [rec, data, hero, micro, COLORS, SEQ, ui, fontFamily, axisFontSize, themeStyle, theme]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let visible = false;
    let idle = 0;
    let cancelled = false;
    const scheduleDraw = () => {
      if (!visible || cancelled) return;
      cancelScheduledIdleCallback(idle);
      idle = scheduleIdleCallback(() => draw(), { timeout: 120 });
    };
    // Discover thumbs paint geo kinds before ChartView has loaded TopoJSON.
    if (isGeoFamilyKind(rec.kind) && !isAtlasLoaded("world")) {
      void loadAtlas("world").then(() => {
        if (!cancelled) scheduleDraw();
      });
    }
    if (rec.kind === "choropleth" && !isAtlasLoaded("us")) {
      void loadAtlas("us").then(() => {
        if (!cancelled) scheduleDraw();
      });
    }
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        if (visible) scheduleDraw();
      },
      { rootMargin: "80px" },
    );
    io.observe(container);
    const ro = new ResizeObserver(() => scheduleDraw());
    ro.observe(container);
    document.fonts?.addEventListener("loadingdone", scheduleDraw);
    return () => {
      cancelled = true;
      io.disconnect();
      ro.disconnect();
      document.fonts?.removeEventListener("loadingdone", scheduleDraw);
      cancelScheduledIdleCallback(idle);
    };
  }, [draw, rec.kind]);

  if (previewOnly) {
    return (
      <div ref={containerRef} aria-hidden="true" className={`relative w-full loom-plot-surface ${micro ? "h-14" : hero ? "h-28 sm:h-52" : "h-28 sm:h-36"}`}>
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 w-full h-full" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={hero ? -1 : undefined}
      aria-hidden={hero || undefined}
      aria-pressed={hero ? undefined : isActive}
      title={
        hero || !nativeTitle
          ? undefined
          : rec.subtitle
            ? `${rec.title} — ${rec.subtitle}`
            : rec.title
      }
      className={`
        group flex flex-col overflow-hidden text-left min-w-0
        border bg-loom-elevated
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loom-accent
        ${hero ? "pointer-events-none border-0 ring-0 shadow-none rounded-[var(--radius-lg)] hover:border-transparent" : "loom-lift rounded-[var(--radius-md)] hover:shadow-loom"}
        ${!hero && isActive ? "border-loom-accent ring-2 ring-loom-accent/40 shadow-loom" : !hero ? "border-loom-border hover:border-loom-accent/50" : ""}
        ${compact ? "w-[152px] shrink-0 snap-start rounded-[var(--radius-sm)]" : "w-full"}
      `}
      style={
        hero
          ? undefined
          : {
              // Skip paint for off-screen idea thumbs (phone rail + dense grids).
              contentVisibility: "auto",
              containIntrinsicSize: compact
                ? "152px 120px"
                : micro
                  ? "200px 120px"
                  : "220px 160px",
            }
      }
    >
      <div
        ref={containerRef}
        className={`relative w-full loom-plot-surface ${
          hero
            ? "aspect-[4/3] min-h-[180px] max-h-[42vh] sm:min-h-[220px] sm:max-h-[280px] rounded-t-[var(--radius-lg)]"
            : micro
              ? "aspect-[5/4] min-h-[88px] max-h-[140px] sm:min-h-[96px] sm:max-h-[120px]"
              : compact
                ? "aspect-[5/3] min-h-[72px] max-h-[96px] rounded-t-[var(--radius-sm)]"
                : "aspect-[4/3] min-h-[80px] max-h-[160px]"
        }`}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full"
        />
        {micro && (
          <span
              className={`
              absolute bottom-1 left-1 z-[1] max-w-[85%] truncate px-1 py-px text-2xs font-mono font-semibold rounded
              loom-plot-caption backdrop-blur-[2px] pointer-events-none text-loom-label
              ${kindColor(rec.kind)}
            `}
          >
            {KIND_LABELS[rec.kind] ?? rec.kind}
          </span>
        )}
      </div>
      <div className={`flex flex-col gap-0.5 text-left ${hero ? "px-4 py-3" : micro ? "px-2 py-1.5" : compact ? "px-2 py-1.5" : "px-2.5 py-2"}`}>
        {(!compact || hero) && !micro && (
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`
              inline-block max-w-full truncate px-1.5 py-0.5 text-2xs font-mono font-semibold rounded
              ${kindColor(rec.kind)}
            `}>
              {KIND_LABELS[rec.kind] ?? rec.kind}
            </span>
            {!hero && isActive && (
              <span className="ml-auto shrink-0 text-2xs font-medium text-loom-accent">Showing</span>
            )}
          </div>
        )}
        <p className={`font-medium text-loom-text leading-tight ${hero ? "text-sm line-clamp-2" : micro || compact ? "text-2xs line-clamp-2" : "text-xs line-clamp-2"}`}>{rec.title}</p>
        {!micro && (!compact || hero) && rec.subtitle && <p className={`text-loom-muted ${hero ? "text-xs line-clamp-2" : "text-2xs truncate"}`}>{rec.subtitle}</p>}
        {(micro || (!compact || hero)) &&
          (rec.rowField ||
            rec.topN ||
            rec.y2Field ||
            rec.comparePrevious ||
            rec.rollingWindow ||
            rec.seriesNormalize ||
            (rec.yScale && rec.yScale !== "linear") ||
            rec.residualOverlay ||
            rec.anomalyHighlight ||
            rec.bumpMode === "delta" ||
            (rec.wordCloudMode && rec.wordCloudMode !== "cloud") ||
            rec.kind === "pareto" ||
            rec.kind === "corrMatrix" ||
            (rec.timeWindow && rec.timeWindow !== "all")) && (
          <div className="flex flex-wrap gap-1 mt-0.5">
            {rec.rowField && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label truncate max-w-full">
                {micro ? `× ${rec.rowField}` : `Facet · ${rec.rowField}`}
              </span>
            )}
            {rec.topN != null && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                Top {rec.topN}
              </span>
            )}
            {rec.y2Field && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label truncate max-w-full">
                vs {rec.y2Field}
              </span>
            )}
            {rec.comparePrevious && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                vs earlier
              </span>
            )}
            {rec.rollingWindow && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                roll {rec.rollingWindow}
              </span>
            )}
            {rec.seriesNormalize === "index100" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                index 100
              </span>
            )}
            {rec.seriesNormalize === "zscore" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                z-score
              </span>
            )}
            {rec.yScale && rec.yScale !== "linear" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                {rec.yScale} Y
              </span>
            )}
            {rec.residualOverlay && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                residuals
              </span>
            )}
            {rec.anomalyHighlight && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                anomalies
              </span>
            )}
            {rec.bumpMode === "delta" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                Δ rank
              </span>
            )}
            {rec.wordCloudMode === "compare" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                Compare
              </span>
            )}
            {rec.wordCloudMode === "grid" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                Grid
              </span>
            )}
            {rec.kind === "pareto" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                80/20
              </span>
            )}
            {rec.kind === "corrMatrix" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label" title="Pearson linear correlation — ranks and outliers can disagree with Spearman">
                Pearson · not Spearman
              </span>
            )}
            {rec.timeWindow && rec.timeWindow !== "all" && (
              <span className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label">
                {rec.timeWindow}
              </span>
            )}
          </div>
        )}
      </div>
    </button>
  );
}

function kindColor(kind: string): string {
  // Theme-aware tint via chart palette tokens (see globals.css --chart-*)
  const n =
    kind === "scatter" || kind === "bubble" || kind === "forceBubble" || kind === "hexbin" ? 1
    :     kind === "bar" || kind === "pareto" || kind === "lollipop" || kind === "waterfall" || kind === "dumbbell" || kind === "funnel" ? 2
    : kind === "histogram" || kind === "area" ? 3
    : kind === "line" || kind === "parallel" ? 4
    : kind === "heatmap" || kind === "treemap" || kind === "corrMatrix" ? 5
    : kind === "strip" || kind === "box" || kind === "violin" || kind === "ridgeline" ? 6
    : kind === "pie" || kind === "sunburst" || kind === "radar" ? 7
    : kind === "choropleth" || kind === "sankey" || kind === "network" || kind === "arcDiagram" || isGeoFamilyKind(kind) ? 8
    : 0;
  if (!n) return "bg-loom-muted/20 text-loom-muted";
  return `loom-kind-${n}`;
}

// --- Mini renderers (simple, fast, no labels) ---

type PaintArgs = {
  themeStyle: ChartVisualOverrides;
  pointEncoding: ChartRecommendation;
  kind: string;
  xIdx: number;
  yIdx: number;
  cIdx: number;
  y2Idx: number;
  sizeIdx: number;
  columns: string[];
  w: number;
  h: number;
  pad: number;
  colors: string[];
  seq: string[];
  ui: ThemeUiColors;
  fontFamily: string;
  axisFontSize: number;
  topN: number | null;
  comparePrevious: boolean;
  yAggregate: YAggregateOption | null;
  yScale: YScaleKind;
  barStackMode?: "grouped" | "stacked" | "percent" | null;
  rollingWindow?: 7 | 30 | null;
  seriesNormalize?: "index100" | "zscore" | null;
  residualOverlay?: boolean;
  anomalyHighlight?: boolean;
  analysis?: import("@/lib/timeSeriesAnalysis").TimeSeriesAnalysis;
  bumpMode?: "rank" | "delta" | null;
  wordCloudMode?: "cloud" | "compare" | "grid" | null;
  pyramidScaleMode?: ChartRecommendation["pyramidScaleMode"];
  deltaDisplay?: ChartRecommendation["deltaDisplay"];
  zField?: string | null;
  timeField?: string | null;
  trailId?: string | null;
  sizeField?: string | null;
  xField: string;
  yField: string | null;
  colorField: string | null;
  layoutDirection?: "auto" | "up" | "down" | "right" | "left" | null;
  hero: boolean;
};

/**
 * Item 33 — renderer audit:
 * Full mini renderers: scatter, heatmap, hexbin, line, area, geo, dataCube, gpuScene, oddCharts.
 * Custom card drawers: bar, pareto, corrMatrix, histogram, strip, box, pie, bubble, violin,
 *   radar, waterfall, lollipop, dumbbell, ridgeline, funnel, parallel, treemap, sunburst,
 *   forceBubble, sankey, network, arcDiagram.
 * Adding a new kind should use the full renderer in mini mode when available.
 */
function paintKind(ctx: CanvasRenderingContext2D, rows: unknown[][], a: PaintArgs) {
  ctx.lineCap = a.themeStyle.lineCap ?? "round";
  ctx.lineJoin = a.themeStyle.lineJoin ?? "round";
  const { kind, xIdx, cIdx, y2Idx, sizeIdx, w, h, pad, colors: COLORS, seq: SEQ, ui } = a;
  // Item 34: empty-state helper available to every branch.
  const showEmpty = (reason: string) =>
    drawEmptyMessage(ctx, w, h, reason, resolveChartInk({ themeBg: ui.bg, themeText: ui.text, themeMuted: ui.label, themeBorder: ui.border }), a.fontFamily, true);
  let yIdx = a.yIdx;
  if (a.yAggregate && ["pareto", "pie", "waterfall", "lollipop", "treemap", "sunburst", "forceBubble", "funnel", "sankey", "network", "arcDiagram"].includes(kind)) {
    const aggregated = aggregateThumbnailRows(rows, xIdx, yIdx, cIdx, a.yAggregate, ["sankey", "network", "arcDiagram"].includes(kind));
    rows = aggregated.rows;
    yIdx = aggregated.valueIndex;
  }
  if (kind === "scatter" && yIdx >= 0) {
    renderFullScatter(ctx, rows, xIdx, yIdx, cIdx, sizeIdx, w, h, pad, {
      markShape: a.themeStyle.markShape,
      colors: COLORS,
        lineCap: a.themeStyle.lineCap, lineJoin: a.themeStyle.lineJoin, opacity: 0.72, pointSize: a.pointEncoding.emojiField ? 12 : 6,
      mini: true, fieldNames: a.columns, fontFamily: a.fontFamily,
      themeText: ui.text, themeMuted: ui.muted, themeBorder: ui.border,
      showGrid: false, legendPosition: "none", yScale: a.yScale,
      residualOverlay: a.residualOverlay, anomalyHighlight: a.anomalyHighlight,
      shapeField: a.pointEncoding.shapeField, emojiField: a.pointEncoding.emojiField,
      emojiMap: a.pointEncoding.emojiMap, channelInvert: a.pointEncoding.channelInvert ?? undefined,
    }, {
      glowIdx: a.columns.indexOf(a.pointEncoding.glowField ?? ""),
      outlineIdx: a.columns.indexOf(a.pointEncoding.outlineField ?? ""),
      opacityIdx: a.columns.indexOf(a.pointEncoding.opacityField ?? ""),
    });
  } else if (kind === "bar") {
    drawBar(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS, a.topN, a.barStackMode ?? "grouped", a.yAggregate, a.yScale, a.themeStyle.barCornerRadius, a.themeStyle, ui.text);
  } else if (kind === "pareto") {
    drawPareto(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, a.topN);
  } else if (kind === "corrMatrix") {
    drawCorrMatrixThumb(ctx, rows, a.columns, w, h, pad, SEQ);
  } else if (kind === "histogram") {
    drawHistogram(ctx, rows, xIdx, w, h, pad, COLORS);
  } else if (kind === "line") {
    // Item 31: full mini line — dates, rolling bands, anomaly highlights.
    const lineChrome = a.hero && a.h >= 140;
    renderFullLine(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, {
      mini: !lineChrome,
      showGrid: lineChrome,
      analysis: a.analysis,
      colors: COLORS,
      continuousStops: SEQ,
      opacity: 1,
      pointSize: 5,
      fieldNames: a.columns,
      colorField: a.columns[cIdx],
      yAggregate: a.yAggregate,
      yScale: a.yScale,
      comparePrevious: a.comparePrevious,
      rollingWindow: a.rollingWindow,
      seriesNormalize: a.seriesNormalize,
      anomalyHighlight: a.anomalyHighlight,
      themeBg: ui.bg,
      themeBorder: ui.border,
      lineWidth: a.themeStyle.lineWidth,
      lineCap: a.themeStyle.lineCap,
      lineJoin: a.themeStyle.lineJoin,
    }, y2Idx);
  } else if (kind === "heatmap") {
    // Item 35: heatmap without Y → fall back to a histogram of X.
    if (yIdx >= 0) renderFullHeatmap(ctx, rows, xIdx, yIdx, w, h, pad, { mini: true, colors: SEQ, continuousStops: SEQ, opacity: 1, pointSize: 5, fieldNames: a.columns, colorField: a.columns[cIdx], yAggregate: a.yAggregate, themeBg: ui.bg, themeBorder: ui.border });
    else drawHistogram(ctx, rows, xIdx, w, h, pad, COLORS);
  } else if (kind === "strip" && yIdx >= 0) {
    drawStrip(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS);
  } else if (kind === "box" && yIdx >= 0) {
    drawBox(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, ui);
  } else if (kind === "area") {
    // Item 32: full mini area renderer for parity with the opened chart.
    const areaChrome = a.hero && a.h >= 140;
    renderFullArea(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, {
      mini: !areaChrome,
      showGrid: areaChrome,
      colors: COLORS,
      continuousStops: SEQ,
      opacity: 1,
      pointSize: 5,
      fieldNames: a.columns,
      colorField: a.columns[cIdx],
      yAggregate: a.yAggregate,
      yScale: a.yScale,
      comparePrevious: a.comparePrevious,
      rollingWindow: a.rollingWindow,
      seriesNormalize: a.seriesNormalize,
      themeBg: ui.bg,
      themeBorder: ui.border,
    }, y2Idx);
  } else if (kind === "pie") {
    drawPie(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, a.themeStyle, ui.text, a.topN);
  } else if (kind === "bubble" && yIdx >= 0) {
    drawBubble(ctx, rows, xIdx, yIdx, cIdx, sizeIdx, w, h, pad, COLORS, a.yScale);
  } else if (kind === "violin" && yIdx >= 0) {
    drawViolin(ctx, rows, xIdx, yIdx, w, h, pad, COLORS);
  } else if (kind === "radar") {
    drawRadar(ctx, rows, a.columns, xIdx, yIdx, cIdx, w, h, pad, COLORS, ui);
  } else if (kind === "waterfall") {
    drawWaterfall(ctx, rows, xIdx, yIdx, w, h, pad, COLORS);
  } else if (kind === "lollipop") {
    drawLollipop(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, a.topN);
  } else if (kind === "dumbbell" && yIdx >= 0) {
    // Item 36: dumbbell without a second measure → show empty message.
    if (sizeIdx >= 0) drawDumbbell(ctx, rows, xIdx, yIdx, sizeIdx, w, h, pad, COLORS, a.yAggregate);
    else showEmpty("Needs two measures");
  } else if (kind === "ridgeline" && yIdx >= 0) {
    drawRidgeline(ctx, rows, xIdx, yIdx, w, h, pad, COLORS);
  } else if (kind === "hexbin") {
    // Item 35: hexbin without Y → fall back to histogram of X.
    if (yIdx >= 0) renderFullHexbin(ctx, rows, xIdx, yIdx, w, h, pad, { mini: true, colors: SEQ, continuousStops: SEQ, opacity: 1, pointSize: 5, fieldNames: a.columns, colorField: a.columns[cIdx], yAggregate: a.yAggregate, themeBg: ui.bg });
    else drawHistogram(ctx, rows, xIdx, w, h, pad, COLORS);
  } else if (kind === "funnel") {
    drawFunnel(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, a.topN);
  } else if (kind === "parallel") {
    drawParallel(ctx, rows, a.columns, cIdx, w, h, pad, COLORS, ui);
  } else if (kind === "treemap") {
    drawTreemap(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS, a.topN);
  } else if (kind === "sunburst") {
    drawSunburst(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS, ui, a.topN);
  } else if (kind === "forceBubble") {
    drawForceBubble(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS, a.topN);
  } else if (kind === "sankey") {
    drawSankey(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS);
  } else if (kind === "network") {
    drawNetwork(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS);
  } else if (kind === "arcDiagram") {
    drawArcDiagram(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, COLORS);
  } else if (isGeoFamilyKind(kind)) {
    const geoKind = kind === "choropleth" ? "choropleth" as const : kind;
    if (geoKind === "choropleth" || isGeoMapKind(geoKind)) {
      renderGeoMapCanvas(
        geoKind,
        ctx,
        rows,
        a.columns,
        {
          xField: a.xField,
          yField: a.yField,
          colorField: a.colorField,
          sizeField: a.sizeField,
        },
        w,
        h,
        pad,
        {
          colors: COLORS,
        lineCap: a.themeStyle.lineCap, lineJoin: a.themeStyle.lineJoin,
          opacity: 0.85,
          pointSize: 3.2,
          mini: true,
          themeBg: "rgba(0,0,0,0)",
          fontFamily: a.fontFamily,
          axisFontSize: a.hero ? a.axisFontSize : 11,
          themeText: ui.text,
          themeBorder: ui.border,
          themeMuted: ui.muted,
          continuousStops: SEQ,
          shapeField: a.pointEncoding.shapeField,
          emojiField: a.pointEncoding.emojiField,
          emojiMap: a.pointEncoding.emojiMap,
          channelInvert: a.pointEncoding.channelInvert ?? undefined,
        },
      );
    }
  } else if (kind === "dataCube") {
    const cube = buildDataCube(rows, a.columns, {
      xField: a.xField,
      yField: a.yField,
      zField: a.zField,
      valueField: a.sizeField,
      aggregate: a.yAggregate,
    });
    if (cube) {
      renderDataCubeCanvas(ctx, cube, w, h, {
        ramp: COLORS,
        opacity: 0.9,
        camera: { yaw: 0.62, pitch: 0.42, zoom: a.hero ? 1 : 1.12 },
        themeBg: "rgba(0,0,0,0)",
        fontFamily: a.fontFamily,
          axisFontSize: a.hero ? a.axisFontSize : 11,
          themeText: ui.text,
        themeMuted: ui.muted,
        themeBorder: ui.border,
        mini: !a.hero,
        showLegend: a.hero,
      });
    }
  } else if (isGpuSceneKind(kind)) {
    const packed = extractGpuScenePoints(rows, a.columns, {
      xField: a.xField,
      yField: a.yField,
      zField: a.zField,
      colorField: a.colorField,
      sizeField: a.sizeField,
      timeField: a.timeField,
      trailId: a.trailId,
    }, 1200);
    if (packed) {
      renderGpuSceneCanvas(kind, ctx, packed, w, h, pad, {
        colors: COLORS,
        lineCap: a.themeStyle.lineCap, lineJoin: a.themeStyle.lineJoin,
        opacity: 0.85,
        pointSize: 2.6,
        continuousStops: SEQ,
        layoutDirection: a.layoutDirection,
        themeBg: "rgba(0,0,0,0)",
        fontFamily: a.fontFamily,
          axisFontSize: a.hero ? a.axisFontSize : 11,
          themeText: ui.text,
        themeMuted: ui.muted,
        themeBorder: ui.border,
      });
    }
  } else if (isOddChartKind(kind)) {
    renderOddChart(
      kind,
      ctx,
      rows,
      a.columns,
      xIdx,
      yIdx,
      cIdx,
      sizeIdx,
      w,
      h,
      pad,
      {
        colors: COLORS,
        lineCap: a.themeStyle.lineCap, lineJoin: a.themeStyle.lineJoin,
        opacity: 0.85,
        pointSize: 2.5,
        continuousStops: SEQ,
        axisLabelColor: ui.muted,
        fontFamily: a.fontFamily,
          axisFontSize: a.hero ? a.axisFontSize : 11,
          themeText: ui.text,
        themeMuted: ui.muted,
        themeBorder: ui.border,
        yAggregate: a.yAggregate,
        topN: a.topN,
        legendPosition: "none",
        bumpMode: a.bumpMode ?? undefined,
        wordCloudMode: a.wordCloudMode ?? undefined,
        pyramidScaleMode: a.pyramidScaleMode ?? undefined,
        deltaDisplay: a.deltaDisplay ?? undefined,
        layoutDirection: a.layoutDirection,
      },
      true,
    );
  }
}

function numericRange(rows: unknown[][], idx: number): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const r of rows) {
    const v = chartNumber(r[idx]);
    if (!isNaN(v)) { min = Math.min(min, v); max = Math.max(max, v); }
  }
  if (min === max) { min -= 1; max += 1; }
  return [min, max];
}

/** Order x keys like the axis would: numerically when both parse, else natural text order (ISO dates sort correctly). */
function compareXKeys(a: string, b: string): number {
  const na = Number(a), nb = Number(b);
  if (a !== "" && b !== "" && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b, undefined, { numeric: true });
}

/** Mean of y per distinct x (or row count when there is no y), sorted along x — mirrors the full line/area renderers. */
function seriesByX(rows: unknown[][], xi: number, yi: number, aggregate?: YAggregateOption | null): number[] {
  const byX = new Map<string, number[]>();
  for (const row of rows) {
    const key = String(row[xi]);
    if (yi >= 0 && (row[yi] == null || row[yi] === "")) continue;
    const value = yi >= 0 ? chartNumber(row[yi]) : 1;
    if (!Number.isFinite(value)) continue;
    const group = byX.get(key) ?? [];
    group.push(value);
    byX.set(key, group);
  }
  return [...byX.entries()]
    .sort((a, b) => compareXKeys(a[0], b[0]))
    .map(([, group]) => aggregateValues(group, yi < 0 ? "count" : aggregate ?? "mean"));
}

function groupRows(rows: unknown[][], ci: number, limit: number): unknown[][][] {
  const groups = new Map<string, unknown[][]>();
  for (const r of rows) {
    const k = String(r[ci]);
    const list = groups.get(k);
    if (list) list.push(r);
    else groups.set(k, [r]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length).slice(0, limit);
}

function strokeSeries(ctx: CanvasRenderingContext2D, ys: number[], yMin: number, yMax: number, w: number, h: number, pad: number, yScale: YScaleKind = "linear") {
  ctx.beginPath();
  ys.forEach((y, i) => {
    const sx = pad + (i / Math.max(ys.length - 1, 1)) * (w - 2 * pad);
    const sy = h - pad - scaleY(y, yMin, yMax, yScale) * (h - 2 * pad);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
}

function drawPareto(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  w: number,
  h: number,
  pad: number,
  colors: string[],
  topN: number | null,
) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const byCat = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]);
    if (yi < 0) byCat.set(k, (byCat.get(k) ?? 0) + 1);
    else {
      const v = chartNumber(r[yi]);
      if (!isNaN(v)) byCat.set(k, (byCat.get(k) ?? 0) + v);
    }
  }
  const bins = buildPareto([...byCat.entries()].map(([label, value]) => ({ label, value }))).slice(0, topN ?? 12);
  if (!bins.length) return;
  const maxV = Math.max(...bins.map((b) => b.value));
  const band = (w - 2 * pad) / bins.length;
  const barW = Math.max(2, band * 0.7);
  bins.forEach((b, i) => {
    const x = pad + i * band + (band - barW) / 2;
    const bh = ((b.value / (maxV || 1)) * (h - 2 * pad));
    ctx.fillStyle = COL[0]!;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(x, h - pad - bh, barW, bh);
  });
  ctx.globalAlpha = 1;
  ctx.strokeStyle = COL[1] ?? COL[0]!;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  bins.forEach((b, i) => {
    const x = pad + (i + 0.5) * band;
    const y = h - pad - (b.cumulativePct / 100) * (h - 2 * pad);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function drawCorrMatrixThumb(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  columns: string[],
  w: number,
  h: number,
  pad: number,
  colors: string[],
) {
  const idxs: number[] = [];
  const labels: string[] = [];
  for (let i = 0; i < columns.length && labels.length < 6; i++) {
    let hits = 0;
    const probe = Math.min(rows.length, 24);
    for (let r = 0; r < probe; r++) if (Number.isFinite(Number(rows[r]![i]))) hits++;
    if (probe > 0 && hits / probe >= 0.5) {
      idxs.push(i);
      labels.push(columns[i]!);
    }
  }
  const matrix = buildCorrMatrix(rows, idxs, labels);
  if (!matrix || matrix.labels.length < 2) return;
  const n = matrix.labels.length;
  const cellW = (w - 2 * pad) / n;
  const cellH = (h - 2 * pad) / n;
  const stops = colors.length ? colors : FALLBACK_COLORS;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const corr = matrix.matrix[r]![c]!;
      ctx.fillStyle = sampleContinuous(stops, (corr + 1) / 2);
      ctx.globalAlpha = 0.4 + Math.abs(corr) * 0.6;
      ctx.fillRect(pad + c * cellW + 0.5, pad + r * cellH + 0.5, Math.max(1, cellW - 1), Math.max(1, cellH - 1));
    }
  }
  ctx.globalAlpha = 1;
}

function fillBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, style: ChartVisualOverrides, themeText: string) {
  ctx.beginPath();
  if (!radius || typeof ctx.roundRect !== "function") ctx.rect(x, y, w, h);
  else ctx.roundRect(x, y, w, h, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));
  fillMaterialPath(ctx, y, y + h, { markMaterial: style.markMaterial, lineJoin: style.lineJoin, lineWidth: style.lineWidth, themeText });
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  w: number,
  h: number,
  pad: number,
  colors: string[],
  topN: number | null = null,
  stackMode: "grouped" | "stacked" | "percent" = "grouped",
  aggregate?: YAggregateOption | null,
  yScale: YScaleKind = "linear",
  radius = 0,
  style: ChartVisualOverrides = {},
  themeText = "#808080",
) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const plotH = h - 2 * pad;
  const chartW = w - 2 * pad;
  const barColorIdx = ci >= 0 && ci !== xi ? ci : -1;
  const agg: YAggregateOption = yi < 0 ? "count" : aggregate ?? "sum";
  const limit = topN ?? DEFAULT_TOP_N;
  const facet = barColorIdx >= 0 ? buildBarFacetGrid(rows, xi, yi, barColorIdx, agg, stackMode, limit) : null;

  if (facet && facet.grid.length > 0 && facet.subLabels.length > 0) {
    const { xLabels, subLabels, grid } = facet;
    const nx = xLabels.length;
    const ns = subLabels.length;
    const groupW = chartW / nx;
    if (stackMode === "grouped") {
      let maxVal = 0;
      for (let gi = 0; gi < nx; gi++) {
        for (let si = 0; si < ns; si++) maxVal = Math.max(maxVal, grid[gi]![si]!);
      }
      if (maxVal <= 0) return;
      const innerW = Math.max(1, (groupW - 4) / ns);
      for (let gi = 0; gi < nx; gi++) {
        for (let si = 0; si < ns; si++) {
          const val = grid[gi]![si]!;
          const barH = (val / maxVal) * plotH;
          const x = pad + gi * groupW + 2 + si * innerW;
          ctx.fillStyle = COL[si % COL.length];
          ctx.globalAlpha = 0.85;
          fillBar(ctx, x, h - pad - barH, Math.max(1, innerW - 1), barH, radius, style, themeText);
        }
      }
    } else {
      let maxStack = 0;
      const totals = xLabels.map((_, gi) => {
        let t = 0;
        for (let si = 0; si < ns; si++) t += grid[gi]![si]!;
        maxStack = Math.max(maxStack, t);
        return t;
      });
      if (maxStack <= 0) return;
      const barW = Math.max(2, groupW * 0.65);
      for (let gi = 0; gi < nx; gi++) {
        const total = totals[gi]! || 1;
        let acc = 0;
        let lastSi = -1;
        for (let si = 0; si < ns; si++) if (grid[gi]![si]! > 0) lastSi = si;
        const x = pad + gi * groupW + (groupW - barW) / 2;
        for (let si = 0; si < ns; si++) {
          const val = grid[gi]![si]!;
          if (val <= 0) continue;
          const share = stackMode === "percent" ? val / total : val / maxStack;
          const segH = share * plotH;
          ctx.fillStyle = COL[si % COL.length];
          ctx.globalAlpha = 0.85;
          fillBar(ctx, x, h - pad - acc - segH, barW, segH, si === lastSi ? radius : 0, style, themeText);
          acc += segH;
        }
      }
    }
    ctx.globalAlpha = 1;
    return;
  }

  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const key = String(row[xi]);
    if (yi >= 0 && (row[yi] == null || row[yi] === "")) continue;
    const value = yi < 0 ? 1 : chartNumber(row[yi]);
    if (!Number.isFinite(value)) continue;
    const group = groups.get(key) ?? [];
    group.push(value);
    groups.set(key, group);
  }
  const all = [...groups.entries()].map(([key, values]) => [key, aggregateValues(values, agg)] as [string, number]);
  // Same rule as the full bar (computeBarModel): months / years / numbers keep their order,
  // categories rank by value — "jobs added each month" must not read as a leaderboard.
  const keys = classifyKeys(all.map((e) => e[0]));
  const entries = keys.kind !== "band" && keys.sorted.length >= 3 && keys.sorted.length <= Math.max(40, limit)
    ? (() => { const byKey = new Map(all); return keys.sorted.map((k) => [k, byKey.get(k) ?? 0] as [string, number]); })()
    : all.sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (entries.length === 0) return;
  const values = entries.map((entry) => entry[1]);
  const { min, max } = scaleDomain(yScale === "log" ? Math.min(...values) : Math.min(0, ...values), Math.max(0, ...values), yScale);
  const baseline = yScale === "log" ? min : 0;
  const zeroY = h - pad - scaleY(baseline, min, max, yScale) * plotH;
  const barW = Math.max(2, (w - 2 * pad) / entries.length - 2);

  entries.forEach(([, val], i) => {
    const y = h - pad - scaleY(val, min, max, yScale) * plotH;
    const x = pad + i * ((w - 2 * pad) / entries.length);
    ctx.fillStyle = COL[0];
    ctx.globalAlpha = 0.8;
    fillBar(ctx, x, Math.min(y, zeroY), barW, Math.max(1, Math.abs(zeroY - y)), radius, style, themeText);
  });
  ctx.globalAlpha = 1;
}

function drawHistogram(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const [min, max] = numericRange(rows, xi);
  const bins = 20;
  const counts = new Array(bins).fill(0);
  for (const r of rows) {
    const v = chartNumber(r[xi]);
    if (isNaN(v)) continue;
    const b = Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins));
    counts[b]++;
  }
  const maxC = Math.max(...counts, 1);
  const barW = (w - 2 * pad) / bins;

  counts.forEach((c, i) => {
    const barH = (c / maxC) * (h - 2 * pad);
    ctx.fillStyle = COL[0];
    ctx.globalAlpha = 0.8;
    ctx.fillRect(pad + i * barW, h - pad - barH, Math.max(1, barW - 1), barH);
  });
  ctx.globalAlpha = 1;
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  w: number,
  h: number,
  pad: number,
  colors: string[],
  y2Idx = -1,
  comparePrevious = false,
  rollingWindow: 7 | 30 | null = null,
  seriesNormalize: "index100" | "zscore" | null = null,
  aggregate?: YAggregateOption | null,
  yScale: YScaleKind = "linear",
  lineWidth = 1.75,
  lineCap: CanvasLineCap = "round",
  lineJoin: CanvasLineJoin = "round",
) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const transform = (ys: number[]) => {
    let v = ys;
    if (rollingWindow) v = rollingMean(v, rollingWindow);
    if (seriesNormalize) v = normalizeSeriesValues(v, seriesNormalize);
    return v;
  };
  const series = (ci >= 0 && ci !== xi
    ? groupRows(rows, ci, 6).map((g) => seriesByX(g, xi, yi, aggregate))
    : [seriesByX(rows, xi, yi, aggregate)]).map(transform);
  const extras: { ys: number[]; dashed: boolean; color: string }[] = [];
  if (y2Idx >= 0 && y2Idx !== yi) {
    extras.push({
      ys: transform(seriesByX(rows, xi, y2Idx, aggregate)),
      dashed: true,
      color: COL[Math.min(1, COL.length - 1)]!,
    });
  }
  if (comparePrevious && series[0] && series[0].length >= 4) {
    const mid = Math.floor(series[0].length / 2);
    extras.push({
      ys: series[0].slice(0, mid),
      dashed: true,
      color: COL[0]!,
    });
  }
  const all = [...series.flat(), ...extras.flatMap((e) => e.ys)].filter((v) => Number.isFinite(v));
  if (all.length === 0) return;
  const { min: yMin, max: yMax } = scaleDomain(Math.min(...all), Math.max(...all), yScale);
  ctx.lineWidth = lineWidth;
  ctx.lineCap = lineCap;
  ctx.lineJoin = lineJoin;
  ctx.globalAlpha = 0.9;
  series.forEach((ys, i) => {
    if (ys.length === 0) return;
    ctx.strokeStyle = COL[i % COL.length];
    ctx.setLineDash([]);
    strokeSeries(ctx, ys, yMin, yMax, w, h, pad, yScale);
    ctx.stroke();
  });
  extras.forEach((e) => {
    if (e.ys.length < 2) return;
    ctx.strokeStyle = e.color;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.25;
    ctx.setLineDash(e.dashed ? [3, 2] : []);
    strokeSeries(ctx, e.ys, yMin, yMax, w, h, pad, yScale);
    ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function drawStrip(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, ci: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const [xMin, xMax] = numericRange(rows, xi);
  const yLabels = [...new Set(rows.map(r => String(r[yi])))].slice(0, 12);
  const bandH = (h - 2 * pad) / yLabels.length;
  const ciLabels = ci >= 0 ? [...new Set(rows.map(r => String(r[ci])))] : null;

  for (const r of rows) {
    const x = chartNumber(r[xi]);
    if (isNaN(x)) continue;
    const yIdx = yLabels.indexOf(String(r[yi]));
    if (yIdx < 0) continue;
    const sx = pad + ((x - xMin) / (xMax - xMin)) * (w - 2 * pad);
    const sy = pad + yIdx * bandH + bandH / 2;
    const colorIdx = ciLabels && ci >= 0 ? Math.max(0, ciLabels.indexOf(String(r[ci]))) : 0;
    ctx.beginPath();
    ctx.moveTo(sx, sy - bandH * 0.3);
    ctx.lineTo(sx, sy + bandH * 0.3);
    ctx.strokeStyle = COL[colorIdx % COL.length];
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function quartiles(sorted: number[]): { q1: number; q2: number; q3: number } {
  const n = sorted.length;
  if (n === 0) return { q1: 0, q2: 0, q3: 0 };
  const q2 = n % 2 === 1 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
  const lo = sorted.slice(0, Math.floor(n / 2));
  const hi = sorted.slice(Math.ceil(n / 2));
  const q1 = lo.length % 2 === 1 ? lo[(lo.length - 1) / 2]! : (lo[lo.length / 2 - 1]! + lo[lo.length / 2]!) / 2;
  const q3 = hi.length % 2 === 1 ? hi[(hi.length - 1) / 2]! : (hi[hi.length / 2 - 1]! + hi[hi.length / 2]!) / 2;
  return { q1, q2, q3 };
}

function drawBox(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, colors: string[], ui: ThemeUiColors) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const v = chartNumber(r[yi]);
    if (isNaN(v)) continue;
    const k = String(r[xi]);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(v);
  }
  const entries = [...groups.entries()].slice(0, 8).map(([label, vals]) => {
    const s = [...vals].sort((a, b) => a - b);
    return { label, ...quartiles(s), min: s[0] ?? 0, max: s[s.length - 1] ?? 0 };
  });
  if (entries.length === 0) return;
  const allVals = entries.flatMap(e => [e.min, e.max]);
  const min = Math.min(...allVals);
  const max = Math.max(...allVals);
  const range = max - min || 1;
  const boxW = Math.max(2, (w - 2 * pad) / entries.length - 2);
  const plotH = h - 2 * pad;

  entries.forEach((box, i) => {
    const cx = pad + (i + 0.5) * ((w - 2 * pad) / entries.length);
    const toY = (v: number) => h - pad - ((v - min) / range) * plotH;
    ctx.fillStyle = COL[0];
    ctx.globalAlpha = 0.6;
    ctx.fillRect(cx - boxW / 2, toY(box.q3), boxW, toY(box.q1) - toY(box.q3));
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = ui.muted;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - boxW / 2, toY(box.q3), boxW, toY(box.q1) - toY(box.q3));
    ctx.beginPath();
    ctx.moveTo(cx, toY(box.min)); ctx.lineTo(cx, toY(box.q1));
    ctx.moveTo(cx, toY(box.q3)); ctx.lineTo(cx, toY(box.max));
    // Median tick
    ctx.moveTo(cx - boxW / 2, toY(box.q2)); ctx.lineTo(cx + boxW / 2, toY(box.q2));
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

function drawArea(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  w: number,
  h: number,
  pad: number,
  colors: string[],
  y2Idx = -1,
  comparePrevious = false,
  rollingWindow: 7 | 30 | null = null,
  seriesNormalize: "index100" | "zscore" | null = null,
  aggregate?: YAggregateOption | null,
  yScale: YScaleKind = "linear",
) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const transform = (ys: number[]) => {
    let v = ys;
    if (rollingWindow) v = rollingMean(v, rollingWindow);
    if (seriesNormalize) v = normalizeSeriesValues(v, seriesNormalize);
    return v;
  };
  const series = (ci >= 0 && ci !== xi
    ? groupRows(rows, ci, 4).map((g) => seriesByX(g, xi, yi, aggregate))
    : [seriesByX(rows, xi, yi, aggregate)]).map(transform);
  const overlays: number[][] = [];
  if (y2Idx >= 0 && y2Idx !== yi) overlays.push(transform(seriesByX(rows, xi, y2Idx, aggregate)));
  if (comparePrevious && series[0] && series[0].length >= 4) {
    overlays.push(series[0].slice(0, Math.floor(series[0].length / 2)));
  }
  const all = [...series.flat(), ...overlays.flat()].filter((v) => Number.isFinite(v));
  if (all.length === 0) return;
  // Area marks are anchored at zero like the full chart (or the min when all-negative).
  const { min: yMin, max: yMax } = scaleDomain(
    seriesNormalize || yScale === "log" ? Math.min(...all) : Math.min(0, ...all),
    seriesNormalize ? Math.max(...all) : Math.max(0, ...all), yScale,
  );
  series.forEach((ys, j) => {
    if (ys.length === 0) return;
    const color = COL[j % COL.length];
    strokeSeries(ctx, ys, yMin, yMax, w, h, pad, yScale);
    ctx.lineTo(w - pad, h - pad);
    ctx.lineTo(pad, h - pad);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = series.length > 1 ? 0.35 : 0.45;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([]);
    strokeSeries(ctx, ys, yMin, yMax, w, h, pad, yScale);
    ctx.stroke();
  });
  overlays.forEach((ys, oi) => {
    if (ys.length < 2) return;
    ctx.strokeStyle = COL[(series.length + oi) % COL.length]!;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 2]);
    strokeSeries(ctx, ys, yMin, yMax, w, h, pad, yScale);
    ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function drawPie(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, colors: string[], style: ChartVisualOverrides, themeText: string, topN: number | null = null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]);
    const v = yi >= 0 ? chartNumber(r[yi]) : 1;
    if (yi >= 0 && isNaN(v)) continue;
    groups.set(k, (groups.get(k) ?? 0) + (yi >= 0 ? v : 1));
  }
  // Item 39: use rec.topN and fold the tail into an "Other" bin.
  const limit = topN ?? 6;
  const sorted = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, limit);
  const otherVal = sorted.slice(limit).reduce((s, [, v]) => s + v, 0);
  const entries = otherVal > 0 ? [...top, ["Other", otherVal] as [string, number]] : top;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total === 0) return;
  const cx = w / 2, cy = h / 2;
  const radius = Math.min(w, h) / 2 - pad;
  let start = -Math.PI / 2;
  entries.forEach(([, val], i) => {
    const sweep = (val / total) * Math.PI * 2;
    ctx.fillStyle = COL[i % COL.length];
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, start + sweep);
    ctx.closePath();
    fillMaterialPath(ctx, cy - radius, cy + radius, { markMaterial: style.markMaterial, lineJoin: style.lineJoin, themeText });
    start += sweep;
  });
  ctx.globalAlpha = 1;
}

function drawBubble(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, ci: number, si: number, w: number, h: number, pad: number, colors: string[], yScale: YScaleKind = "linear") {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const [xMin, xMax] = numericRange(rows, xi);
  const [rawMin, rawMax] = numericRange(rows, yi);
  const { min: yMin, max: yMax } = scaleDomain(rawMin, rawMax, yScale);
  const [sMin, sMax] = si >= 0 ? numericRange(rows, si) : [0, 1];
  const sRange = sMax - sMin || 1;
  const xRange = xMax - xMin || 1;
  const plotW = Math.max(1, w - 2 * pad);
  const plotH = Math.max(1, h - 2 * pad);
  let nValid = 0;
  for (const r of rows) {
    if (!isNaN(chartNumber(r[xi])) && !isNaN(chartNumber(r[yi]))) nValid++;
  }
  const marks = densityAwarePointMarks({
    n: nValid,
    plotW,
    plotH,
    hasSizeEncoding: si >= 0,
    pointSize: 10,
  });
  const { minR, maxR, opacity: alpha, drawStroke } = marks;
  const catMap = new Map<string, number>();
  let nextCat = 0;

  type B = { sx: number; sy: number; r: number; cat: number };
  const bubbles: B[] = [];
  for (const r of rows) {
    const x = chartNumber(r[xi]), y = chartNumber(r[yi]);
    if (isNaN(x) || isNaN(y)) continue;
    let cat = 0;
    if (ci >= 0) {
      const k = String(r[ci]);
      if (!catMap.has(k)) catMap.set(k, nextCat++);
      cat = catMap.get(k)!;
    }
    let radius = (minR + maxR) / 2;
    if (si >= 0) {
      const s = chartNumber(r[si]);
      if (!isNaN(s)) radius = minR + Math.sqrt((s - sMin) / sRange) * (maxR - minR);
    }
    const sx = pad + ((x - xMin) / xRange) * plotW;
    const sy = h - pad - scaleY(y, yMin, yMax, yScale) * plotH;
    bubbles.push({ sx, sy, r: radius, cat });
  }
  bubbles.sort((a, b) => b.r - a.r);
  for (const b of bubbles) {
    ctx.fillStyle = COL[b.cat % COL.length];
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(b.sx, b.sy, b.r, 0, Math.PI * 2);
    ctx.fill();
    if (drawStroke) {
      ctx.globalAlpha = Math.min(alpha + 0.2, 0.8);
      ctx.strokeStyle = COL[b.cat % COL.length];
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawViolin(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const v = chartNumber(r[yi]);
    if (isNaN(v)) continue;
    const k = String(r[xi]);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(v);
  }
  const entries = [...groups.entries()].slice(0, 8);
  if (entries.length === 0) return;
  const allVals = entries.flatMap(([, vs]) => vs);
  const gMin = Math.min(...allVals);
  const gMax = Math.max(...allVals);
  const range = gMax - gMin || 1;
  const bandW = (w - 2 * pad) / entries.length;
  const bins = 12;
  entries.forEach(([, vals], gi) => {
    const counts = new Array(bins).fill(0);
    for (const v of vals) {
      const b = Math.min(bins - 1, Math.floor(((v - gMin) / range) * bins));
      counts[b]++;
    }
    const maxC = Math.max(...counts, 1);
    const cx = pad + (gi + 0.5) * bandW;
    const halfW = bandW * 0.35;
    ctx.fillStyle = COL[0];
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    for (let b = 0; b < bins; b++) {
      const y = h - pad - (b / bins) * (h - 2 * pad);
      const dx = (counts[b] / maxC) * halfW;
      if (b === 0) ctx.moveTo(cx - dx, y);
      else ctx.lineTo(cx - dx, y);
    }
    for (let b = bins - 1; b >= 0; b--) {
      const y = h - pad - (b / bins) * (h - 2 * pad);
      ctx.lineTo(cx + (counts[b] / maxC) * halfW, y);
    }
    ctx.closePath();
    ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawRadar(ctx: CanvasRenderingContext2D, rows: unknown[][], columnNames: string[], _xi: number, _yi: number, ci: number, w: number, h: number, pad: number, colors: string[], ui: ThemeUiColors) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  if (!rows.length || !columnNames.length) return;

  const numericAxes: number[] = [];
  for (let c = 0; c < columnNames.length; c++) {
    if (c === ci) continue;
    const sample = rows.slice(0, 20);
    const numCount = sample.filter(r => !isNaN(chartNumber(r[c])) && r[c] !== null && r[c] !== "" && typeof r[c] !== "boolean").length;
    if (numCount >= sample.length * 0.5) numericAxes.push(c);
  }
  if (numericAxes.length < 3) return;
  const axes = preferMeasureAxes(numericAxes, columnNames).slice(0, 6);
  const n = axes.length;
  const ranges = axes.map(c => numericRange(rows, c));

  const cx = w / 2, cy = h / 2;
  const radius = Math.min(w, h) / 2 - pad - 4;

  ctx.strokeStyle = ui.muted;
  ctx.lineWidth = 0.5;
  ctx.globalAlpha = 0.35;
  for (let ring = 1; ring <= 3; ring++) {
    const r = radius * (ring / 3);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const angle = (Math.PI * 2 * (i % n)) / n - Math.PI / 2;
      if (i === 0) ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      else ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    }
    ctx.closePath();
    ctx.stroke();
  }

  for (let i = 0; i < n; i++) {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const groups = new Map<string, unknown[][]>();
  if (ci >= 0) {
    for (const r of rows) {
      const k = String(r[ci]);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r as unknown[]);
    }
  } else {
    groups.set("all", rows as unknown[][]);
  }

  let gi = 0;
  for (const [, gRows] of [...groups.entries()].slice(0, 4)) {
    const means = axes.map((c, ai) => {
      const vals = gRows.map(r => chartNumber(r[c])).filter(v => !isNaN(v));
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const [mn, mx] = ranges[ai];
      return mx === mn ? 0.5 : (avg - mn) / (mx - mn);
    });
    ctx.fillStyle = COL[gi % COL.length];
    ctx.globalAlpha = 0.2;
    ctx.beginPath();
    means.forEach((v, i) => {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      const r = Math.max(0.04, v) * radius;
      if (i === 0) ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      else ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    });
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = COL[gi % COL.length];
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1;
    ctx.stroke();

    means.forEach((v, i) => {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      const r = Math.max(0.04, v) * radius;
      ctx.fillStyle = COL[gi % COL.length];
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, 1.5, 0, Math.PI * 2);
      ctx.fill();
    });

    gi++;
  }
  ctx.globalAlpha = 1;
}

function drawWaterfall(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, _colors: string[]) {
  const groups = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]);
    const v = yi >= 0 ? chartNumber(r[yi]) : 1;
    groups.set(k, (groups.get(k) ?? 0) + (isNaN(v) ? 0 : v));
  }
  const entries = [...groups.entries()].slice(0, 12);
  if (entries.length === 0) return;
  let running = 0;
  const bars: { start: number; end: number; value: number }[] = [];
  for (const [, val] of entries) {
    bars.push({ start: running, end: running + val, value: val });
    running += val;
  }
  const allY = bars.flatMap(b => [b.start, b.end]);
  const yMin = Math.min(0, ...allY);
  const yMax = Math.max(...allY);
  const range = yMax - yMin || 1;
  const barW = Math.max(3, (w - 2 * pad) / bars.length - 2);
  const toY = (v: number) => h - pad - ((v - yMin) / range) * (h - 2 * pad);
  bars.forEach((bar, i) => {
    const x = pad + i * ((w - 2 * pad) / bars.length);
    const top = Math.min(toY(bar.start), toY(bar.end));
    const bottom = Math.max(toY(bar.start), toY(bar.end));
    ctx.fillStyle = bar.value >= 0 ? VIZ_SEMANTIC.positive : VIZ_SEMANTIC.negative;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(x, top, barW, Math.max(1, bottom - top));
  });
  ctx.globalAlpha = 1;
}

function drawLollipop(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, colors: string[], topN: number | null = null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]);
    const v = yi >= 0 ? chartNumber(r[yi]) : 1;
    groups.set(k, (groups.get(k) ?? 0) + (isNaN(v) ? 0 : v));
  }
  const entries = [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, topN ?? 10);
  if (entries.length === 0) return;
  const maxVal = Math.max(...entries.map(e => e[1]), 1);
  const bandH = (h - 2 * pad) / entries.length;
  entries.forEach(([, val], i) => {
    const cy = pad + (i + 0.5) * bandH;
    const endX = pad + (val / maxVal) * (w - 2 * pad);
    ctx.strokeStyle = COL[0];
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(pad, cy);
    ctx.lineTo(endX, cy);
    ctx.stroke();
    ctx.fillStyle = COL[0];
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(endX, cy, Math.max(2, Math.min(3, bandH * 0.35)), 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawTreemap(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, _ci: number, w: number, h: number, pad: number, colors: string[], topN: number | null = null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number>();
  for (const r of rows) { const k = String(r[xi]); const v = yi >= 0 ? chartNumber(r[yi]) : 1; groups.set(k, (groups.get(k) ?? 0) + (isNaN(v) ? 0 : Math.abs(v))); }
  const entries = [...groups.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, topN ?? 20);
  if (entries.length === 0) return;
  type R = { x: number; y: number; w: number; h: number; idx: number };
  const rects: R[] = [];
  const layout = (items: [string, number][], x0: number, y0: number, w0: number, h0: number) => {
    if (items.length === 0 || w0 <= 0 || h0 <= 0) return;
    if (items.length === 1) { rects.push({ x: x0, y: y0, w: w0, h: h0, idx: entries.indexOf(items[0]) }); return; }
    const total = items.reduce((s, [, v]) => s + v, 0); if (total <= 0) return;
    let cum = 0, si = 0;
    for (let i = 0; i < items.length; i++) { cum += items[i][1]; if (cum >= total / 2) { si = i; break; } }
    si = Math.max(0, Math.min(items.length - 2, si));
    const left = items.slice(0, si + 1), right = items.slice(si + 1);
    const ratio = left.reduce((s, [, v]) => s + v, 0) / total;
    if (w0 >= h0) { layout(left, x0, y0, w0 * ratio, h0); layout(right, x0 + w0 * ratio, y0, w0 * (1 - ratio), h0); }
    else { layout(left, x0, y0, w0, h0 * ratio); layout(right, x0, y0 + h0 * ratio, w0, h0 * (1 - ratio)); }
  };
  layout(entries, pad, pad, w - 2 * pad, h - 2 * pad);
  for (const r of rects) { ctx.fillStyle = COL[r.idx % COL.length]; ctx.globalAlpha = 0.75; ctx.fillRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); }
  ctx.globalAlpha = 1;
}

function drawSunburst(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, _ci: number, w: number, h: number, pad: number, colors: string[], ui: ThemeUiColors, topN: number | null = null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number>();
  for (const r of rows) { const k = String(r[xi]); const v = yi >= 0 ? chartNumber(r[yi]) : 1; groups.set(k, (groups.get(k) ?? 0) + (isNaN(v) ? 0 : Math.abs(v))); }
  const entries = [...groups.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, topN ?? 12);
  if (entries.length === 0) return;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const cx = w / 2, cy = h / 2, outerR = Math.min(w, h) / 2 - pad - 2, innerR = outerR * 0.4;
  let angle = -Math.PI / 2;
  entries.forEach(([, val], i) => {
    const sweep = (val / total) * Math.PI * 2;
    ctx.fillStyle = COL[i % COL.length]; ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.arc(cx, cy, outerR, angle, angle + sweep); ctx.arc(cx, cy, innerR, angle + sweep, angle, true); ctx.closePath(); ctx.fill();
    angle += sweep;
  });
  ctx.globalAlpha = 1;
  // Thin separators between segments in the card background colour
  ctx.strokeStyle = ui.bg; ctx.lineWidth = 1;
  angle = -Math.PI / 2;
  for (const [, val] of entries) {
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR); ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR); ctx.stroke();
    angle += (val / total) * Math.PI * 2;
  }
}

function drawForceBubble(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, ci: number, w: number, h: number, pad: number, colors: string[], topN: number | null = null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, { val: number; cat: string }>();
  for (const r of rows) {
    const k = String(r[xi]); const v = yi >= 0 ? chartNumber(r[yi]) : 1; const cat = ci >= 0 ? String(r[ci]) : "";
    const prev = groups.get(k);
    if (prev) prev.val += (isNaN(v) ? 0 : v); else groups.set(k, { val: isNaN(v) ? 0 : v, cat });
  }
  const entries = [...groups.entries()].map(([, g]) => g).filter(g => g.val > 0).sort((a, b) => b.val - a.val).slice(0, topN ?? 20);
  if (entries.length === 0) return;
  const maxVal = Math.max(...entries.map(e => e.val));
  const catLabels = ci >= 0 ? [...new Set(entries.map(e => e.cat))] : [];
  const cx = w / 2, cy = h / 2, maxR = Math.min(w, h) / 2 - pad - 2;
  type C = { x: number; y: number; r: number; cat: string };
  const circles: C[] = entries.map((e, i) => {
    const ang = i * 2.399963229728653;
    const rad = 4 + (i % 7);
    return { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad, r: Math.max(2, Math.sqrt(e.val / maxVal) * maxR * 0.45), cat: e.cat };
  });
  for (let it = 0; it < 40; it++) {
    for (let i = 0; i < circles.length; i++) {
      circles[i].x += (cx - circles[i].x) * 0.04; circles[i].y += (cy - circles[i].y) * 0.04;
      for (let j = i + 1; j < circles.length; j++) {
        const dx = circles[j].x - circles[i].x, dy = circles[j].y - circles[i].y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const minD = circles[i].r + circles[j].r + 1;
        if (dist < minD) { const o = (minD - dist) / 2; circles[i].x -= (dx / dist) * o; circles[i].y -= (dy / dist) * o; circles[j].x += (dx / dist) * o; circles[j].y += (dy / dist) * o; }
      }
    }
  }
  for (const c of circles) {
    const idx = ci >= 0 ? catLabels.indexOf(c.cat) : 0;
    ctx.fillStyle = COL[Math.max(0, idx) % COL.length]; ctx.globalAlpha = 0.65;
    ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSankey(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, ci: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const tIdx = ci >= 0 ? ci : yi; if (tIdx < 0) return;
  const flows = new Map<string, number>(), srcSet = new Set<string>(), tgtSet = new Set<string>();
  for (const r of rows) {
    const s = String(r[xi]), t = String(r[tIdx]), v = yi >= 0 && tIdx !== yi ? chartNumber(r[yi]) : 1;
    if (yi >= 0 && tIdx !== yi && isNaN(v)) continue;
    const key = `${s}\0${t}`; flows.set(key, (flows.get(key) ?? 0) + Math.abs(yi >= 0 && tIdx !== yi ? v : 1));
    srcSet.add(s); tgtSet.add(t);
  }
  const sources = [...srcSet].slice(0, 6), targets = [...tgtSet].slice(0, 6);
  if (!sources.length || !targets.length) return;
  const sT = new Map<string, number>(), tT = new Map<string, number>();
  for (const [k, v] of flows) { const [s, t] = k.split("\0"); sT.set(s, (sT.get(s) ?? 0) + v); tT.set(t, (tT.get(t) ?? 0) + v); }
  const total = [...sT.values()].reduce((a, b) => a + b, 0) || 1;
  const lx = pad + 2, rx = w - pad - 2, plotH = h - 2 * pad, sc = plotH / total;
  let sy = pad; const sY = new Map<string, { y: number; h: number }>();
  for (const s of sources) { const sh = Math.max(2, (sT.get(s) ?? 0) * sc); sY.set(s, { y: sy, h: sh }); sy += sh + 1; }
  const totalT = [...tT.values()].reduce((a, b) => a + b, 0) || 1; const scT = plotH / totalT;
  let ty = pad; const tY = new Map<string, { y: number; h: number }>();
  for (const t of targets) { const th = Math.max(2, (tT.get(t) ?? 0) * scT); tY.set(t, { y: ty, h: th }); ty += th + 1; }
  const sO = new Map<string, number>(), tO = new Map<string, number>();
  for (const s of sources) sO.set(s, 0); for (const t of targets) tO.set(t, 0);
  for (const [k, v] of [...flows.entries()].sort((a, b) => b[1] - a[1])) {
    const [s, t] = k.split("\0"); const sr = sY.get(s), tr = tY.get(t); if (!sr || !tr) continue;
    const so = sO.get(s) ?? 0, to = tO.get(t) ?? 0, bh = Math.max(1, v * sc), bht = Math.max(1, v * scT);
    ctx.fillStyle = COL[sources.indexOf(s) % COL.length]; ctx.globalAlpha = 0.3;
    ctx.beginPath(); const mx = (lx + 3 + rx) / 2;
    ctx.moveTo(lx + 3, sr.y + so); ctx.bezierCurveTo(mx, sr.y + so, mx, tr.y + to, rx, tr.y + to);
    ctx.lineTo(rx, tr.y + to + bht); ctx.bezierCurveTo(mx, tr.y + to + bht, mx, sr.y + so + bh, lx + 3, sr.y + so + bh);
    ctx.closePath(); ctx.fill();
    sO.set(s, so + bh); tO.set(t, to + bht);
  }
  for (const [i, s] of sources.entries()) { const r = sY.get(s)!; ctx.fillStyle = COL[i % COL.length]; ctx.globalAlpha = 0.9; ctx.fillRect(lx, r.y, 3, r.h); }
  for (const [i, t] of targets.entries()) { const r = tY.get(t)!; ctx.fillStyle = COL[i % COL.length]; ctx.globalAlpha = 0.7; ctx.fillRect(rx, r.y, 3, r.h); }
  ctx.globalAlpha = 1;
}

function drawNetwork(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, ci: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const tIdx = ci >= 0 ? ci : -1;
  if (tIdx < 0) return;
  const graph = buildFlowGraph(rows, xi, tIdx, yi >= 0 && yi !== tIdx ? yi : -1, { maxNodes: 18, maxEdges: 40 });
  if (!graph) return;
  const { nodes, edges } = layoutForceNetwork(graph, w, h, pad, { mini: true, iterations: 35 });
  const colorOf = new Map(nodes.map((n, i) => [n.id, COL[i % COL.length]!] as const));
  for (const e of edges) {
    ctx.strokeStyle = colorOf.get(e.source) ?? COL[0]!;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = e.width;
    ctx.beginPath();
    ctx.moveTo(e.x1, e.y1);
    ctx.lineTo(e.x2, e.y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.85;
  for (const n of nodes) {
    ctx.fillStyle = colorOf.get(n.id) ?? COL[0]!;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawArcDiagram(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, ci: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const tIdx = ci >= 0 ? ci : -1;
  if (tIdx < 0) return;
  const graph = buildFlowGraph(rows, xi, tIdx, yi >= 0 && yi !== tIdx ? yi : -1, { maxNodes: 16, maxEdges: 36 });
  if (!graph) return;
  const { nodes, edges } = layoutArcDiagram(graph, w, h, pad, { mini: true });
  const colorOf = new Map(nodes.map((n, i) => [n.id, COL[i % COL.length]!] as const));
  for (const e of edges) {
    ctx.strokeStyle = colorOf.get(e.source) ?? COL[0]!;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = e.width;
    strokeArcLink(ctx, e.x1, e.y1, e.x2, e.y2);
  }
  ctx.globalAlpha = 0.9;
  for (const n of nodes) {
    ctx.fillStyle = colorOf.get(n.id) ?? COL[0]!;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawDumbbell(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, si: number, w: number, h: number, pad: number, colors: string[], aggregate?: YAggregateOption | null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, { a: number[]; b: number[] }>();
  for (const r of rows) {
    const k = String(r[xi]);
    const a = chartNumber(r[yi]);
    const b = chartNumber(r[si]);
    if (isNaN(a) || isNaN(b)) continue;
    if (!groups.has(k)) groups.set(k, { a: [], b: [] });
    groups.get(k)!.a.push(a);
    groups.get(k)!.b.push(b);
  }
  const entries = [...groups.entries()].map(([label, g]) => ({
    label,
    a: aggregateValues(g.a, aggregate ?? "mean"),
    b: aggregateValues(g.b, aggregate ?? "mean"),
  })).sort((a, b) => Math.abs(b.b - b.a) - Math.abs(a.b - a.a)).slice(0, 20);
  if (!entries.length) return;
  let minV = Infinity, maxV = -Infinity;
  for (const e of entries) { minV = Math.min(minV, e.a, e.b); maxV = Math.max(maxV, e.a, e.b); }
  if (minV === maxV) { minV -= 1; maxV += 1; }
  const range = maxV - minV;
  const bandH = (h - 2 * pad) / entries.length;
  entries.forEach((e, i) => {
    const cy = pad + (i + 0.5) * bandH;
    const x0 = pad + ((e.a - minV) / range) * (w - 2 * pad);
    const x1 = pad + ((e.b - minV) / range) * (w - 2 * pad);
    // Connector in a neutral, endpoints in the two series colours (start / end)
    ctx.strokeStyle = COL[0]; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.35;
    ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(x1, cy); ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = COL[0];
    ctx.beginPath(); ctx.arc(x0, cy, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COL[1 % COL.length];
    ctx.beginPath(); ctx.arc(x1, cy, 2.5, 0, Math.PI * 2); ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawRidgeline(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, colors: string[]) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = String(r[yi]); const v = chartNumber(r[xi]);
    if (isNaN(v)) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(v);
  }
  const entries = [...groups.entries()].slice(0, 6);
  if (!entries.length) return;
  const all = entries.flatMap(([, vs]) => vs);
  const gMin = Math.min(...all), gMax = Math.max(...all), range = gMax - gMin || 1;
  const bins = 16;
  const bandH = (h - 2 * pad) / entries.length;
  entries.forEach(([, vals], gi) => {
    const counts = new Array(bins).fill(0);
    for (const v of vals) counts[Math.min(bins - 1, Math.floor(((v - gMin) / range) * bins))]++;
    const maxC = Math.max(...counts, 1);
    const baseline = pad + (gi + 1) * bandH - 2;
    ctx.beginPath(); ctx.moveTo(pad, baseline);
    for (let b = 0; b < bins; b++) {
      const x = pad + ((b + 0.5) / bins) * (w - 2 * pad);
      ctx.lineTo(x, baseline - (counts[b] / maxC) * bandH * 0.8);
    }
    ctx.lineTo(w - pad, baseline); ctx.closePath();
    ctx.fillStyle = COL[0]; ctx.globalAlpha = 0.5; ctx.fill();
    ctx.strokeStyle = COL[0]; ctx.globalAlpha = 0.9; ctx.lineWidth = 1; ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

function drawFunnel(ctx: CanvasRenderingContext2D, rows: unknown[][], xi: number, yi: number, w: number, h: number, pad: number, colors: string[], topN: number | null = null) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const groups = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]); const v = yi >= 0 ? chartNumber(r[yi]) : 1;
    groups.set(k, (groups.get(k) ?? 0) + (isNaN(v) ? 0 : Math.abs(v)));
  }
  const entries = [...groups.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, topN ?? 8);
  if (!entries.length) return;
  const maxVal = entries[0]![1];
  const minW = (w - 2 * pad) * 0.2, maxW = w - 2 * pad;
  const bandH = (h - 2 * pad) / entries.length;
  entries.forEach(([, val], i) => {
    const next = entries[i + 1];
    const topW = minW + (val / maxVal) * (maxW - minW);
    const botW = next ? minW + (next[1] / maxVal) * (maxW - minW) : topW * 0.7;
    const y0 = pad + i * bandH, y1 = y0 + bandH - 2, cx = w / 2;
    ctx.beginPath();
    ctx.moveTo(cx - topW / 2, y0); ctx.lineTo(cx + topW / 2, y0);
    ctx.lineTo(cx + botW / 2, y1); ctx.lineTo(cx - botW / 2, y1);
    ctx.closePath();
    ctx.fillStyle = COL[0]; ctx.globalAlpha = 0.9 - (i / Math.max(entries.length, 1)) * 0.45; ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawParallel(ctx: CanvasRenderingContext2D, rows: unknown[][], columnNames: string[], ci: number, w: number, h: number, pad: number, colors: string[], ui: ThemeUiColors) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const axes: { idx: number; min: number; max: number }[] = [];
  for (let c = 0; c < columnNames.length; c++) {
    if (c === ci) continue;
    const [min, max] = numericRange(rows, c);
    const ok = rows.slice(0, 20).some(r => !isNaN(chartNumber(r[c])));
    if (!ok) continue;
    axes.push({ idx: c, min, max });
  }
  {
    const keep = new Set(preferMeasureAxes(axes.map((a) => a.idx), columnNames));
    axes.splice(0, axes.length, ...axes.filter((a) => keep.has(a.idx)).slice(0, 5));
  }
  if (axes.length < 3) return;
  const xs = axes.map((_, i) => pad + (i / (axes.length - 1)) * (w - 2 * pad));
  ctx.strokeStyle = ui.muted; ctx.lineWidth = 1; ctx.globalAlpha = 0.5;
  for (const x of xs) { ctx.beginPath(); ctx.moveTo(x, pad); ctx.lineTo(x, h - pad); ctx.stroke(); }
  const stride = Math.max(1, Math.floor(rows.length / 80));
  const catIdx = new Map<string, number>();
  for (let ri = 0; ri < rows.length; ri += stride) {
    const r = rows[ri]!;
    let colorIdx = 0;
    if (ci >= 0) {
      const k = String(r[ci]);
      if (!catIdx.has(k)) catIdx.set(k, catIdx.size);
      colorIdx = catIdx.get(k)! % COL.length;
    }
    ctx.strokeStyle = COL[colorIdx]; ctx.lineWidth = 1; ctx.globalAlpha = 0.35;
    ctx.beginPath();
    axes.forEach((ax, i) => {
      const v = chartNumber(r[ax.idx]); if (isNaN(v)) return;
      const t = (v - ax.min) / (ax.max - ax.min || 1);
      const y = h - pad - t * (h - 2 * pad);
      if (i === 0) ctx.moveTo(xs[i]!, y); else ctx.lineTo(xs[i]!, y);
    });
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
