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
  type ThemeUiColors,
} from "@/lib/chartPalettes";
import { buildBarFacetGrid } from "@/lib/chartTooltip";
import type { YAggregateOption } from "@/lib/recommendations";
import { useLoomStore } from "@/lib/store";
import { isOddChartKind, renderOddChart, ODD_CHART_KIND_OPTIONS } from "@/lib/oddCharts";
import { isGpuSceneKind, extractGpuScenePoints, renderGpuSceneCanvas, GPU_SCENE_KIND_OPTIONS } from "@/lib/gpuScenes";
import { buildDataCube, renderDataCubeCanvas } from "@/lib/dataCube";
import { isGeoFamilyKind, isGeoMapKind, renderGeoMapCanvas, loadAtlas, GEO_MAP_KIND_OPTIONS } from "@/lib/geoMaps";
import { isAtlasLoaded } from "@/lib/geoAtlas";
import { partitionRowsByFacet, clampTopN, DEFAULT_TOP_N } from "@/lib/chartFacets";
import { cancelScheduledIdleCallback, scheduleIdleCallback } from "@/lib/idleCallback";
import { buildFlowGraph, layoutForceNetwork, layoutArcDiagram, strokeArcLink } from "@/lib/flowGraphs";
import { buildPareto, type YScaleKind } from "@/lib/dsTransforms";
import { groupedChannelsForThumb, getCachedThumbBitmap, setCachedThumbBitmap, thumbBitmapCacheKey } from "@/lib/chartThumbnailCache";
import { screenDevicePixelRatio } from "@/lib/chartStagePixels";
import { chartFont, resolveChartAxisFontSize } from "@/lib/chartType";
import { ensureChartFontLoaded, resolveChartFontFamily } from "@/lib/fontCatalog";
import { fitTextEllipsis } from "@/lib/chartLayout";
import { aggregateThumbnailRows } from "@/lib/chartThumbnailAggregation";
import { renderFullScatter } from "@/lib/canvasCharts/scatter";
import { renderFullHeatmap, renderFullLine } from "@/lib/canvasCharts/lineHeatmap";
import {
  renderFullCorrMatrix,
  renderFullDumbbell,
  renderFullHexbin,
  renderFullParallel,
} from "@/lib/canvasCharts/statCharts";
import { drawEmptyMessage, resolveChartInk } from "@/lib/chartInk";
import { renderFullArea } from "@/lib/canvasCharts/distributions";
import { type BarModel, barsShouldBeHorizontal, computeBarModel, renderFullBar } from "@/lib/canvasCharts/bar";
import { renderFullBubble } from "@/lib/canvasCharts/pieBubble";
import { renderFullLollipop, renderFullRadar, renderFullWaterfall } from "@/lib/canvasCharts/violinRadar";
import { renderFullForceBubble, renderFullTreemap } from "@/lib/canvasCharts/flowCharts";
import { renderFullSunburst } from "@/lib/canvasCharts/sunburst";
import { resolveLayoutDirection } from "@/lib/chartSupport";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import { pieSlices } from "@/lib/canvasCharts/pieBubble";
import { chartNumber } from "@/lib/chartNumbers";
import { discoverEntityField, thumbLeaderEntity } from "@/lib/thumbEntityFocus";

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
  yUnit = null,
}: {
  rec: ChartRecommendation;
  data: QueryResult | null;
  isActive: boolean;
  onClick: () => void;
  /** Narrow fixed-width card for mobile horizontal rails */
  compact?: boolean;
  /** Large preview for deep-scan swipe deck */
  hero?: boolean;
  /** Shape-first thumb — denser canvas, thinner chrome (What's interesting / dense rails) */
  micro?: boolean;
  /** Browser tooltip on hover — off when a sibling Data chip owns the TLDR. */
  nativeTitle?: boolean;
  /** Non-interactive canvas for a story card that owns its own text and action. */
  previewOnly?: boolean;
  /** Hero axis caption — from SOURCE_BY_KIND units on Discover cards. */
  yUnit?: string | null;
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
    const analysisStamp = rec.analysisPreset ? JSON.stringify(rec.analysisPreset) : "";
    const cacheKey = thumbBitmapCacheKey(rec.id, theme, pw, ph, analysisStamp);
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

    const entityField = discoverEntityField(rec);
    const entityIdx = entityField ? grouped.columns.indexOf(entityField) : -1;
    const leaderEntity = thumbLeaderEntity(rec, grouped.columns, rows);
    const thumbFocus = leaderEntity && entityIdx >= 0
      ? entityIdx === cIdx || entityIdx === xIdx
        ? leaderEntity
        : null
      : null;
    const thumbEntityFocus =
      leaderEntity && entityIdx >= 0 && entityIdx !== cIdx
        ? { fieldIdx: entityIdx, value: leaderEntity }
        : null;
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
        sortOrder: rec.sortOrder ?? null,
        pointEncoding: { ...rec, colorField: grouped.colorField, shapeField: grouped.shapeField },
        hero,
        focusedSeries: thumbFocus,
        entityFocus: thumbEntityFocus,
        yUnit: hero ? yUnit : null,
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
  }, [rec, data, hero, micro, yUnit, COLORS, SEQ, ui, fontFamily, axisFontSize, themeStyle, theme]);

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
        className={`relative w-full overflow-hidden loom-plot-surface ${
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
        {(micro || compact) && (
          <span
            className={`
              absolute bottom-1 left-1 z-[1] max-w-[78%] truncate px-1.5 py-px text-2xs font-mono font-semibold rounded
              loom-plot-caption backdrop-blur-[2px] pointer-events-none text-loom-label border border-loom-border/40
              ${kindColor(rec.kind)}
            `}
          >
            {KIND_LABELS[rec.kind] ?? rec.kind}
          </span>
        )}
        {(rec.comparePrevious || (rec.yScale && rec.yScale !== "linear") || rec.topN != null) && (
          <span
            className="absolute top-1 right-1 z-[1] max-w-[58%] truncate px-1.5 py-px text-2xs font-medium rounded loom-plot-caption backdrop-blur-[2px] pointer-events-none text-loom-label border border-loom-border/60"
          >
            {rec.comparePrevious ? "vs earlier" : rec.yScale === "log" ? "Log Y" : rec.yScale === "symlog" ? "Symlog Y" : `Top ${rec.topN}`}
          </span>
        )}
      </div>
      <div className={`flex flex-col gap-0.5 text-left ${hero ? "px-4 py-3" : micro ? "px-2 py-1.5" : compact ? "px-2 py-1.5" : "px-2.5 py-2"}`}>
        {(!compact || hero) && !micro && (
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`
              inline-block max-w-full truncate px-1.5 py-0.5 text-2xs font-mono font-semibold rounded border border-loom-border/40
              ${kindColor(rec.kind)}
            `}>
              {KIND_LABELS[rec.kind] ?? rec.kind}
            </span>
            {!hero && isActive && (
              <span className="ml-auto shrink-0 text-2xs font-semibold text-loom-accent">Showing</span>
            )}
          </div>
        )}
        <p className={`font-medium text-loom-text leading-tight transition-colors group-hover:text-loom-accent ${hero ? "text-sm line-clamp-2" : micro || compact ? "text-2xs line-clamp-2" : "text-xs line-clamp-2"}`}>{rec.title}</p>
        {!micro && (!compact || hero) && rec.subtitle && <p className={`text-loom-label/90 ${hero ? "text-xs line-clamp-2" : "text-2xs truncate"}`}>{rec.subtitle}</p>}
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
              <span
                className="text-2xs px-1 py-px rounded border border-loom-border/80 text-loom-label"
                title={
                  (rec.corrMethod ?? "pearson") === "spearman"
                    ? "Spearman rank correlation — robust to outliers; differs from Pearson on linear relationships"
                    : "Pearson linear correlation — ranks and outliers can disagree with Spearman"
                }
              >
                {(rec.corrMethod ?? "pearson") === "spearman" ? "Spearman ρ" : "Pearson r"}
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
    : kind === "bar" || kind === "pareto" || kind === "lollipop" || kind === "waterfall" || kind === "dumbbell" || kind === "funnel" || kind === "bullet" || kind === "gantt" ? 2
    : kind === "histogram" || kind === "area" || kind === "candlestick" ? 3
    : kind === "line" || kind === "parallel" || kind === "bump" ? 4
    : kind === "heatmap" || kind === "treemap" || kind === "corrMatrix" || kind === "calendar" || kind === "wordCloud" ? 5
    : kind === "strip" || kind === "box" || kind === "violin" || kind === "ridgeline" || kind === "windRose" || kind === "rose" ? 6
    : kind === "pie" || kind === "sunburst" || kind === "radar" ? 7
    : kind === "choropleth" || kind === "sankey" || kind === "network" || kind === "arcDiagram" || kind === "alluvial" || kind === "chord" || isGeoFamilyKind(kind) ? 8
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
  sortOrder?: import("@/lib/recs/types").ChartSortOrder | null;
  hero: boolean;
  focusedSeries?: string | null;
  entityFocus?: { fieldIdx: number; value: string } | null;
  yUnit?: string | null;
};

function thumbRenderOpts(a: PaintArgs, miniChrome = false): ChartRenderOpts {
  return {
    mini: !miniChrome,
    showGrid: miniChrome,
    legendPosition: "none",
    colors: a.colors,
    continuousStops: a.seq,
    opacity: 0.85,
    pointSize: 5,
    fieldNames: a.columns,
    colorField: a.cIdx >= 0 ? a.columns[a.cIdx] : undefined,
    yAggregate: a.yAggregate,
    yScale: a.yScale,
    yUnit: a.yUnit ?? undefined,
    themeBg: a.ui.bg,
    themeBorder: a.ui.border,
    themeText: a.ui.text,
    themeMuted: a.ui.muted,
    fontFamily: a.fontFamily,
    axisFontSize: a.axisFontSize,
    lineCap: a.themeStyle.lineCap,
    lineJoin: a.themeStyle.lineJoin,
    lineWidth: a.themeStyle.lineWidth,
    barCornerRadius: a.themeStyle.barCornerRadius,
    topN: a.topN,
    layoutDirection: a.layoutDirection,
    sortOrder: a.sortOrder ?? undefined,
    focusedSeries: a.focusedSeries ?? undefined,
    entityFocus: a.entityFocus ?? undefined,
    corrMethod: a.pointEncoding.corrMethod ?? undefined,
  };
}

/**
 * Item 33 — renderer audit:
 * Full mini renderers: scatter, heatmap, hexbin, line, area, bar, bubble, corrMatrix, radar,
 *   waterfall, lollipop, dumbbell, parallel, treemap, sunburst, forceBubble, geo, dataCube,
 *   gpuScene, oddCharts.
 * Custom card drawers: pareto, histogram, strip, box, pie, violin, ridgeline, funnel,
 *   sankey, network, arcDiagram.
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
      focusedSeries: a.focusedSeries ?? undefined,
      entityFocus: a.entityFocus ?? undefined,
    }, {
      glowIdx: a.columns.indexOf(a.pointEncoding.glowField ?? ""),
      outlineIdx: a.columns.indexOf(a.pointEncoding.outlineField ?? ""),
      opacityIdx: a.columns.indexOf(a.pointEncoding.opacityField ?? ""),
    });
  } else if (kind === "bar") {
    const ropts = thumbRenderOpts(a);
    const barColorIdx = cIdx >= 0 && cIdx !== xIdx ? cIdx : -1;
    const barAgg = yIdx < 0 ? "count" as const : (a.yAggregate ?? "sum");
    const topN = clampTopN(a.topN, DEFAULT_TOP_N);
    const barFacetPayload =
      barColorIdx >= 0
        ? buildBarFacetGrid(rows, xIdx, yIdx, barColorIdx, barAgg, a.barStackMode ?? "grouped", topN) ?? undefined
        : undefined;
    let barModel: BarModel | undefined;
    if (!barFacetPayload) barModel = computeBarModel(rows, xIdx, yIdx, barAgg, topN, a.sortOrder);
    const autoBarHoriz = !!barModel && barsShouldBeHorizontal(ctx, barModel, w, h, pad, ropts);
    const barLayout = resolveLayoutDirection(a.layoutDirection, autoBarHoriz);
    renderFullBar(
      ctx,
      rows,
      xIdx,
      yIdx,
      barColorIdx,
      w,
      h,
      pad,
      ropts,
      barFacetPayload,
      barLayout.horizontal,
      barModel,
      cIdx >= 0 && cIdx === xIdx,
      barLayout.reverse,
    );
  } else if (kind === "pareto") {
    drawPareto(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, a.topN);
  } else if (kind === "corrMatrix") {
    renderFullCorrMatrix(ctx, rows, a.columns, w, h, pad, thumbRenderOpts(a));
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
      yUnit: a.yUnit ?? undefined,
      comparePrevious: a.comparePrevious,
      rollingWindow: a.rollingWindow,
      seriesNormalize: a.seriesNormalize,
      anomalyHighlight: a.anomalyHighlight,
      focusedSeries: a.focusedSeries ?? undefined,
      themeBg: ui.bg,
      themeBorder: ui.border,
      themeText: ui.text,
      themeMuted: ui.muted,
      fontFamily: a.fontFamily,
      axisFontSize: a.axisFontSize,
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
      yUnit: a.yUnit ?? undefined,
      comparePrevious: a.comparePrevious,
      rollingWindow: a.rollingWindow,
      seriesNormalize: a.seriesNormalize,
      focusedSeries: a.focusedSeries ?? undefined,
      themeBg: ui.bg,
      themeBorder: ui.border,
      themeText: ui.text,
      themeMuted: ui.muted,
      fontFamily: a.fontFamily,
      axisFontSize: a.axisFontSize,
    }, y2Idx);
  } else if (kind === "pie") {
    drawPie(ctx, rows, xIdx, yIdx, w, h, pad, COLORS, a.themeStyle, ui.text, a.topN, a.yAggregate, a.focusedSeries);
  } else if (kind === "bubble" && yIdx >= 0) {
    renderFullBubble(ctx, rows, a.columns, xIdx, yIdx, cIdx, sizeIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "violin" && yIdx >= 0) {
    drawViolin(ctx, rows, xIdx, yIdx, w, h, pad, COLORS);
  } else if (kind === "radar") {
    renderFullRadar(ctx, rows, a.columns, xIdx, yIdx, cIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "waterfall") {
    renderFullWaterfall(ctx, rows, xIdx, yIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "lollipop") {
    renderFullLollipop(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "dumbbell" && yIdx >= 0) {
    // Item 36: dumbbell without a second measure → show empty message.
    if (sizeIdx >= 0) renderFullDumbbell(ctx, rows, xIdx, yIdx, sizeIdx, cIdx, w, h, pad, thumbRenderOpts(a));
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
    renderFullParallel(ctx, rows, a.columns, cIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "treemap") {
    renderFullTreemap(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "sunburst") {
    renderFullSunburst(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, thumbRenderOpts(a));
  } else if (kind === "forceBubble") {
    renderFullForceBubble(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, thumbRenderOpts(a));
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
          timeField: a.timeField,
          trailId: a.trailId,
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
    sortOrder: a.sortOrder ?? undefined,
        shapeField: a.pointEncoding.shapeField,
        emojiField: a.pointEncoding.emojiField,
        emojiMap: a.pointEncoding.emojiMap,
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
  if (entries.length === 0) {
    drawEmptyMessage(ctx, w, h, "No groups to plot", resolveChartInk({ themeBg: ui.bg, themeText: ui.text, themeMuted: ui.muted, themeBorder: ui.border }), undefined, true);
    return;
  }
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

function drawPie(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  w: number,
  h: number,
  pad: number,
  colors: string[],
  style: ChartVisualOverrides,
  themeText: string,
  topN: number | null = null,
  aggregate: YAggregateOption | null = null,
  entityHighlight: string | null = null,
) {
  const COL = colors.length ? colors : FALLBACK_COLORS;
  const agg: YAggregateOption = yi < 0 ? "count" : aggregate ?? "sum";
  let entries = pieSlices(rows, xi, yi, agg);
  const limit = topN != null ? clampTopN(topN) : null;
  if (limit != null && entries.length > limit) {
    const head = entries.slice(0, Math.max(1, limit - 1));
    const tail = entries.slice(Math.max(1, limit - 1));
    entries = [
      ...head,
      {
        label: `Other (${tail.length})`,
        value: tail.reduce((s, e) => s + e.value, 0),
        other: tail.map((e) => e.label),
      },
    ];
  }
  const total = entries.reduce((s, e) => s + e.value, 0);
  if (total === 0) return;
  const cx = w / 2, cy = h / 2;
  const radius = Math.min(w, h) / 2 - pad;
  let start = -Math.PI / 2;
  entries.forEach((entry, i) => {
    const val = entry.value;
    const sweep = (val / total) * Math.PI * 2;
    ctx.fillStyle = COL[i % COL.length];
    const dim =
      entityHighlight &&
      entry.label !== entityHighlight &&
      !entry.other.includes(entityHighlight);
    ctx.globalAlpha = dim ? 0.18 : 0.85;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, start + sweep);
    ctx.closePath();
    fillMaterialPath(ctx, cy - radius, cy + radius, { markMaterial: style.markMaterial, lineJoin: style.lineJoin, themeText });
    start += sweep;
  });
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
  if (entries.length === 0) {
    drawEmptyMessage(ctx, w, h, "No groups to plot", resolveChartInk({}), undefined, true);
    return;
  }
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
  const stageOrder: string[] = [];
  const seenStage = new Set<string>();
  for (const r of rows) {
    const k = String(r[xi]);
    if (!seenStage.has(k)) {
      seenStage.add(k);
      stageOrder.push(k);
    }
    const v = yi >= 0 ? chartNumber(r[yi]) : 1;
    groups.set(k, (groups.get(k) ?? 0) + (isNaN(v) ? 0 : Math.abs(v)));
  }
  const keys = stageOrder.slice(0, topN ?? 8);
  const entries = keys.map((k) => [k, groups.get(k)!] as const).filter(([, v]) => v > 0);
  if (!entries.length) return;
  const maxVal = Math.max(...entries.map(([, v]) => v));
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

