// Active chart paint pass (extracted from ChartView useEffect — LOOM-141)
import { drawChartAnomalies } from "@/lib/chartAnalysisOverlay";
import type { ChartAnomalyReport } from "@/lib/chartAnalysis";
import { chartDefinition } from "@/lib/chartDefinitions";
import { chartCapabilities, resolveLayoutDirection } from "@/lib/chartSupport";
import { categoryIndex, drawEmptyMessage, resolveChartInk } from "@/lib/chartInk";
import { groupChartChannels } from "@/lib/channelGroups";
import { usesScatterNavigation } from "@/lib/chartInteractionSurface";
import { chartEntranceKey, markChartEntrancePlayed, shouldPlayChartEntrance } from "@/lib/chartEntranceOnce";
import { notifyChartPainted } from "@/lib/chartPaintSignal";
import { chartFont } from "@/lib/chartType";
import { fitTextEllipsis, subsampleRowsForDensity } from "@/lib/chartLayout";
import {
  drawAxisFieldLabels,
  drawAxisFrame,
  drawChartBackground,
  drawChartSourceFootnote,
  chartTitleWrapPx,
  drawChartTitleBlock,
} from "@/lib/chartLooks";
import { densityPointBudget } from "@/lib/chartStagePixels";
import type { ChartChromeLayout } from "@/lib/chartChromeLink";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import { valueTitle } from "@/lib/canvasCharts/plumbing";
import { renderFullSunburst } from "@/lib/canvasCharts/sunburst";
import { type YScaleKind } from "@/lib/dsTransforms";
import { analysisScope, analysisUnavailable } from "@/lib/timeSeriesAnalysis";
import { smartOverlayPalette } from "@/lib/chartSmartOverlayStyle";
import { chartEntranceReveal, easeOutCubic, traceEntranceClip } from "@/lib/motion";
import { getThemeUiColors } from "@/lib/chartPalettes";
import { buildCategoricalLegendEntries } from "@/lib/chartLegend";
import { noteReadingTargets } from "@/lib/chartReading";
import { monitorRefLines } from "@/lib/monitoring/chartBridge";
import { drawReferenceLines } from "@/lib/canvasCharts/axisHelpers";
import { drawSmartOverlays } from "@/lib/canvasCharts/primitives";
import { renderFullScatter } from "@/lib/canvasCharts/scatter";
import { type BarModel, barsShouldBeHorizontal, computeBarModel, renderFullBar, renderFullHistogram } from "@/lib/canvasCharts/bar";
import { renderFullHeatmap, renderFullLine } from "@/lib/canvasCharts/lineHeatmap";
import { renderFullArea, renderFullBox, renderFullStrip } from "@/lib/canvasCharts/distributions";
import { renderFullBubble, renderFullPie } from "@/lib/canvasCharts/pieBubble";
import { renderFullLollipop, renderFullRadar, renderFullViolin, renderFullWaterfall } from "@/lib/canvasCharts/violinRadar";
import { renderFullArcDiagram, renderFullForceBubble, renderFullNetwork, renderFullSankey, renderFullTreemap } from "@/lib/canvasCharts/flowCharts";
import { renderFullCorrMatrix, renderFullDumbbell, renderFullFunnel, renderFullHexbin, renderFullParallel, renderFullPareto, renderFullRidgeline } from "@/lib/canvasCharts/statCharts";
import { offsetHitTargets } from "@/lib/canvasCharts/shared";
import { clampTopN, countFacetGroupsDropped, DEFAULT_TOP_N, FACET_MAX_PANELS, facetGroupPageCount, layoutFacetCells, partitionRowsByFacet } from "@/lib/chartFacets";
import type { CartesianXViewSpan } from "@/lib/cartesianXView";
import type { CartesianPlotRef } from "./useCartesianXInteractions";
import { computeFacetSharedScatterBounds, computeFacetSharedValueDomain } from "@/lib/chartFacetScales";
import type { YAggregateOption } from "@/lib/recommendations";
import { extractGpuScenePoints, isGpuSceneKind, isWebGpuDrawableScene, renderGpuSceneCanvas } from "@/lib/gpuScenes";
import { isGeoMapKind, isWebGpuGlobeKind, renderGeoMapCanvas } from "@/lib/geoMaps";
import type { DataCube } from "@/lib/dataCube";
import { isOddChartKind, renderOddChart } from "@/lib/oddCharts";
import type { OddCardOpts } from "@/lib/canvasCharts/oddShared";
import { buildBarFacetGrid, type Canvas2DHitContext, type HitTarget } from "@/lib/chartTooltip";
import type { ChartRecommendation } from "@/lib/recommendations";
import { useLoomStore, type SmartResults } from "@/lib/store";
import { fieldDisplayNames } from "@/lib/fieldDisplayName";
import { discoverFieldUnit } from "@/lib/discoverEditorial";
import { sourceKindFromPath } from "@/lib/sourceRegistry";
import { FRAMED_KINDS, OWN_FRAME_KINDS, SYMBOL_SERIES_KINDS, stageDpr } from "./constants";
import type { ChartStageRefs } from "./chartStageRefs";
import { buildStageChromeLayout, computeStageLayout } from "./stageLayout";
import {
  drawGhostWatermark,
  paintDataCubePass,
  paintGpuScenePass,
  resolveAndDrawLegend,
} from "./paintPasses";
import type { AtlasBundle } from "@/lib/geoAtlas";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";

export type ChartPaintParams = {
  refs: ChartStageRefs;
  canvasSized: boolean;
  activeChart: ChartRecommendation;
  sampleRows: NonNullable<import("@/lib/store").QueryResult>;
  chartSampleRows: import("@/lib/store").QueryResult | null | undefined;
  chartFootnoteText: string | null;
  chartColorInfo: ReturnType<typeof import("@/lib/chartPalettes").describeChartColorStatus> | null;
  footnoteOpts: (themeMuted?: string, themeBorder?: string) => Record<string, unknown>;
  gpuReady: boolean;
  useWebGPUScatter: boolean;
  useWebGpuScene: boolean;
  useWebGpuGlobe: boolean;
  useWebGpuCube: boolean;
  extractScatterData: () => {
    points: import("@/lib/webgpu").GPUScatterPoint[];
    rowIndices: number[];
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
  } | null;
  continuousStops: string[];
  forceCanvasCapture: boolean;
  socialExportReady: boolean;
  getEffectiveScatterBounds: (
    sd: { xMin: number; xMax: number; yMin: number; yMax: number },
    view: { scale: number; panX: number; panY: number },
  ) => { xMin: number; xMax: number; yMin: number; yMax: number };
  scatterView: { scale: number; panX: number; panY: number };
  cartesianXView?: CartesianXViewSpan | null;
  facetPage?: number;
  cartesianPlotRef?: MutableRefObject<CartesianPlotRef | null>;
  chartRenderOpts: ChartRenderOpts;
  chartVisualOverrides: import("@/lib/chartVisualTypes").ChartVisualOverrides;
  chartTitleOverrides: Record<string, string | null>;
  smartResults: SmartResults | null;
  chartAnomalies?: ChartAnomalyReport | null;
  themeUi: ReturnType<typeof getThemeUiColors>;
  colors: string[];
  opacity: number;
  pointSize: number;
  isCompact: boolean;
  isMobile: boolean;
  containerSize: { w: number; h: number };
  sceneOrbit: { yaw: number; pitch: number; zoom: number };
  dataCube: DataCube | null;
  cubeHover: import("@/components/DataCubePivot").CubeHoverCell | null;
  cubeSlice: number | null;
  cubeTableOpen: boolean;
  cubeAnim: number;
  connectScatterTrail: boolean;
  showMarginals: boolean;
  customRefLines: Record<string, { id: string; axis: "x" | "y"; value: number; label: string }[]>;
  monitorLines: ReturnType<typeof monitorRefLines>;
  geoAtlasBundle: AtlasBundle | null;
  reducedMotion: boolean;
  fontEpoch: number;
  chartFontFamily: string;
  effectiveTheme: string;
  colorblindCharts: boolean;
  reportArrangementLayout: (layout: ChartChromeLayout) => void;
  setHitsVersion: Dispatch<SetStateAction<number>>;
  setChartDrawError: Dispatch<SetStateAction<string | null>>;
  setCubeAnim: Dispatch<SetStateAction<number>>;
};

/** Inputs of the most recent live-stage paint, for offscreen re-renders (link cards). */
export type StagePaintSnapshot = {
  chart: ChartRecommendation;
  rows: unknown[][];
  cols: string[];
  opts: ChartRenderOpts;
  themeUi: ReturnType<typeof getThemeUiColors>;
  sceneOrbit: { yaw: number; pitch: number; zoom: number };
  geoAtlasBundle: AtlasBundle | null;
  footnote: string | null;
};

let lastStagePaint: StagePaintSnapshot | null = null;

/** Last painted stage inputs, or null before the first paint. */
export function lastStagePaintInputs(): StagePaintSnapshot | null {
  return lastStagePaint;
}

export function paintActiveChart(p: ChartPaintParams): (() => void) | undefined {
  const {
    refs: {
      canvas2DRef,
      rendererRef,
      sceneRendererRef,
      scatterDataRef,
      canvas2DHitRef,
      cubeFrameRef,
    },
    canvasSized,
    activeChart,
    sampleRows,
    chartSampleRows,
    chartFootnoteText,
    chartColorInfo,
    footnoteOpts,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    extractScatterData,
    getEffectiveScatterBounds,
    scatterView,
    cartesianXView,
    facetPage = 0,
    cartesianPlotRef,
    chartRenderOpts,
    chartVisualOverrides,
    chartTitleOverrides,
    smartResults,
    chartAnomalies,
    themeUi,
    colors,
    isCompact,
    isMobile,
    sceneOrbit,
    connectScatterTrail,
    showMarginals,
    customRefLines,
    monitorLines,
    geoAtlasBundle,
    reducedMotion,
    colorblindCharts,
    reportArrangementLayout: reportArrangementLayoutArg,
    setHitsVersion,
    setChartDrawError,
  } = p;
  // Alias so nested drawOneFrame never hits a TDZ / stale-bundle name miss after LOOM-141.
  const reportArrangementLayout =
    typeof reportArrangementLayoutArg === "function"
      ? reportArrangementLayoutArg
      : () => undefined;

  if (!canvasSized || !activeChart || !sampleRows) return;
  // Offscreen link cards repaint from these exact inputs (no stage mutation).
  if (chartSampleRows?.rows && chartSampleRows.columns) {
    lastStagePaint = {
      chart: activeChart,
      rows: chartSampleRows.rows as unknown[][],
      cols: chartSampleRows.columns,
      opts: chartRenderOpts,
      themeUi,
      sceneOrbit,
      geoAtlasBundle,
      footnote: chartFootnoteText,
    };
  }
  if (!usesScatterNavigation(activeChart)) scatterDataRef.current = null;
  if (activeChart.kind !== "dataCube") cubeFrameRef.current = null;

  if (activeChart.kind === "dataCube") {
    paintDataCubePass(p, reportArrangementLayout);
    return;
  }

  if (
    (useWebGpuScene && isWebGpuDrawableScene(activeChart.kind) && sceneRendererRef.current) ||
    (useWebGpuGlobe && isWebGpuGlobeKind(activeChart.kind) && sceneRendererRef.current)
  ) {
    paintGpuScenePass(p);
    return;
  }
  
  if (useWebGPUScatter) return;
  
  // Non-scatter: clear WebGPU canvas so old scatter never shows through, then draw with 2D
  rendererRef.current?.clearCanvas();
  
  // Canvas 2D for bar, histogram, line, heatmap, strip (and scatter when WebGPU unavailable)
  const canvas2D = canvas2DRef.current;
  if (!canvas2D) return;
  const ctx = canvas2D.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  
  const dpr = stageDpr();
  const cw = (canvas2D as HTMLCanvasElement).width;
  const ch = (canvas2D as HTMLCanvasElement).height;
  if (typeof cw !== "number" || typeof ch !== "number" || cw <= 0 || ch <= 0) return;
  const w = cw / dpr;
  const hFull = ch / dpr;
  const hasInfoBand = !!chartFootnoteText || !!chartColorInfo?.stops?.length;
  // The footnote band is already carved off h — renderers shouldn't reserve it again
  const opts: ChartRenderOpts = { ...chartRenderOpts, sourceFootnote: false };
  const layout = computeStageLayout({
    kind: activeChart.kind,
    rowField: activeChart.rowField,
    width: w,
    heightFull: hFull,
    hasInfoBand,
    chromeInfoBand: chartVisualOverrides.chromeInfoBand,
    opts,
    visualOverrides: chartVisualOverrides,
    isCompact,
    measureTitleWrapPx: (basePadPx) =>
      chartTitleWrapPx(
        ctx,
        w,
        basePadPx,
        chartTitleOverrides[activeChart.id] ?? activeChart.title,
        activeChart.subtitle,
        opts,
      ),
  });
  const { infoBandOn, height: h, pad } = layout;

  const rowsAll = chartSampleRows?.rows;
  const sourceCols = chartSampleRows?.columns;
  if (!Array.isArray(rowsAll) || !Array.isArray(sourceCols)) return;

  const zoomScale = usesScatterNavigation(activeChart) ? scatterView.scale : 1;
  const densityKinds =
    activeChart.kind === "scatter" || activeChart.kind === "bubble" || activeChart.kind === "parallel";
  const sourceIndices = chartSampleRows?.rowSourceIndices;
  const grouped = groupChartChannels(rowsAll, sourceCols, activeChart);
  const sub = densityKinds
    ? subsampleRowsForDensity(grouped.rows, densityPointBudget(isMobile), zoomScale, sourceIndices)
    : {
        rows: grouped.rows,
        sourceIndices,
        sampled: false,
        shown: grouped.rows.length,
        total: grouped.rows.length,
      };
  const rows = sub.rows;
  const cols = grouped.columns;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hFull);
  ctx.lineCap = opts.lineCap ?? "round";
  ctx.lineJoin = opts.lineJoin ?? "round";
  if (layout.plotBounds) {
    opts.plotBounds = layout.plotBounds;
    opts.lineEndLabels = layout.lineEndLabels;
  }
  const xIdx = cols.indexOf(activeChart.xField);
  const yIdx = activeChart.yField ? cols.indexOf(activeChart.yField) : -1;
  const symbolSeriesField = SYMBOL_SERIES_KINDS.has(activeChart.kind)
    ? (activeChart.emojiField ?? grouped.shapeField)
    : null;
  const cIdx = grouped.colorField
    ? cols.indexOf(grouped.colorField)
    : symbolSeriesField
      ? cols.indexOf(symbolSeriesField)
      : -1;
  const sizeIdx = activeChart.sizeField ? cols.indexOf(activeChart.sizeField) : -1;
  const glowIdx = activeChart.glowField ? cols.indexOf(activeChart.glowField) : -1;
  const outlineIdx = activeChart.outlineField ? cols.indexOf(activeChart.outlineField) : -1;
  const opacityIdx = activeChart.opacityField ? cols.indexOf(activeChart.opacityField) : -1;
  if (xIdx === -1 && chartCapabilities(activeChart.kind).xChannel) return;

  const flowTargetField =
    activeChart.kind === "sankey" || activeChart.kind === "network" || activeChart.kind === "arcDiagram"
      ? (activeChart.colorField ?? activeChart.yField)
      : null;
  const flowTargetIdx = flowTargetField ? cols.indexOf(flowTargetField) : -1;
  const flowWeightIdx =
    flowTargetField && activeChart.yField && activeChart.yField !== activeChart.colorField
      ? cols.indexOf(activeChart.yField)
      : -1;

  const fontFamily = opts.fontFamily ?? "Inter";
  const stNow = useLoomStore.getState();
  const sourceKind = sourceKindFromPath(stNow.selectedFile?.path);
  const columnStats = stNow.columnStats;
  const displayNames = fieldDisplayNames(cols, sourceKind);
  const disp = (field: string | null | undefined) => {
    if (!field) return field;
    const i = cols.indexOf(field);
    return i >= 0 ? displayNames[i]! : field;
  };

  const drawOneFrame = (clipProgress: number) => {
    try {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, hFull);
      drawChartBackground(ctx, w, hFull, opts.backgroundStyle, opts.themeBg, opts.markMotif);
      if (clipProgress < 1) {
        ctx.save();
        traceEntranceClip(ctx, w, hFull, clipProgress, chartEntranceReveal(activeChart.kind, w, hFull));
        ctx.clip();
      }
      ctx.globalCompositeOperation = "source-over";
  
      // Per-paint scratch: renderers register hover targets + the series they colored
      const unitFor = (field: string | null | undefined): string | null => {
        if (!field) return null;
        if (/^(year|yr|fy|fiscal_year|award_year|birth_year)$/i.test(field)) return "year";
        const fromStats = columnStats?.find((c) => c.name === field)?.unit;
        if (fromStats) return fromStats;
        const fromFeed = sourceKind ? discoverFieldUnit(sourceKind, field) : null;
        if (fromFeed) return fromFeed;
        if (/_usd$|\(usd\)|\$\)$/i.test(field)) return "USD";
        if (/_pct$|\(%\)|percent$/i.test(field)) return "%";
        return null;
      };
      const fieldFormats: ChartRenderOpts["fieldFormats"] = {};
      for (const c of columnStats ?? []) {
        if (c.displayFormat) fieldFormats[c.name] = c.displayFormat;
      }
      const hits: HitTarget[] = [];
      const ropts: ChartRenderOpts = {
        ...opts,
        sortOrder: activeChart.sortOrder ?? undefined,
        hits,
        analysis: !analysisUnavailable(activeChart) && smartResults?.analysis?.scope === analysisScope(activeChart) ? smartResults.analysis : undefined,
        fieldNames: cols,
        fieldDisplayNames: displayNames,
        xUnit: unitFor(activeChart.xField),
        yUnit: activeChart.seriesNormalize === "index100" || activeChart.seriesNormalize === "zscore" ? null : unitFor(activeChart.yField),
        fieldFormats,
        dimensionFieldIdx: xIdx,
        measureFieldIdx: yIdx,
        shapeField: grouped.shapeField,
        colorField: activeChart.kind === "heatmap" || activeChart.kind === "hexbin" ? activeChart.colorField : grouped.colorField,
        legend: null,
        scales: null,
        connectTrail: connectScatterTrail,
        showMarginals,
        rowSourceIndices: sub.sourceIndices,
        cartesianXView: cartesianXView ?? null,
        normalizeBaseKey: activeChart.normalizeBaseKey ?? null,
        corrMethod: activeChart.corrMethod ?? "pearson",
      };
  
      const barColorIdx = cIdx >= 0 && cIdx !== xIdx ? cIdx : -1;
      const barAgg: YAggregateOption = yIdx < 0 ? "count" : (opts.yAggregate ?? "sum");
      const topN = clampTopN(opts.topN, DEFAULT_TOP_N);
      const y2Idx = opts.y2Field ? cols.indexOf(opts.y2Field) : -1;
      const kind = activeChart.kind;
      const refLines = [...(customRefLines[activeChart.id] ?? []), ...monitorLines];
      const rowIdx = activeChart.rowField ? cols.indexOf(activeChart.rowField) : -1;
      const facetPanels =
        rowIdx >= 0 && (kind === "bar" || kind === "line" || kind === "area" || kind === "scatter" || kind === "bubble")
          ? partitionRowsByFacet(rows, rowIdx, FACET_MAX_PANELS, facetPage)
          : [];
      const useFacets = facetPanels.length >= 2;
      let paintedFacetCells: NonNullable<Canvas2DHitContext["facetCells"]> | undefined;
  
      let barModel: BarModel | undefined;
      let barFacetPayload: ReturnType<typeof buildBarFacetGrid> | undefined;
      if (!useFacets && activeChart.kind === "bar") {
        if (barColorIdx >= 0) {
          barFacetPayload = buildBarFacetGrid(rows, xIdx, yIdx, barColorIdx, barAgg, opts.barStackMode ?? "grouped", topN) ?? undefined;
        }
        if (!barFacetPayload) barModel = computeBarModel(rows, xIdx, yIdx, barAgg, topN, activeChart.sortOrder);
      }
      const autoBarHoriz = !!barModel && barsShouldBeHorizontal(ctx, barModel, w, h, pad, opts);
      const barLayout = resolveLayoutDirection(activeChart.layoutDirection, autoBarHoriz);
      const barHorizontal = barLayout.horizontal;
      const barReverse = barLayout.reverse;
      // Lollipop defaults horizontal; Encoding Direction can flip to vertical / reverse
      const lolliLayout = resolveLayoutDirection(activeChart.layoutDirection, true);
  
      // Only true x/y charts get the shared L-frame; band-gutter charts draw their own
      const framed = !useFacets && FRAMED_KINDS.has(kind) && !barHorizontal;
      if (framed) drawAxisFrame(ctx, w, h, pad, opts);
      if (!useFacets && (FRAMED_KINDS.has(kind) || OWN_FRAME_KINDS.has(kind))) {
        const measure = valueTitle(ropts, yIdx, kind === "line" ? "mean" : "sum");
        const scaleTag = activeChart.yScale === "log" ? " (log)" : activeChart.yScale === "symlog" ? " (symlog)" : "";
        const yTitle =
          kind === "bar" || kind === "pareto" || kind === "line" || kind === "area" || kind === "waterfall" || kind === "lollipop"
            ? `${measure}${scaleTag}`
            : kind === "histogram"
              ? `Count${scaleTag}`
            : kind === "corrMatrix"
              ? (activeChart.corrMethod ?? "pearson") === "spearman"
                ? "Spearman ρ"
                : "Pearson r"
              : `${disp(activeChart.yField) ?? ""}${scaleTag}`;
        const lolliHoriz = kind === "lollipop" && lolliLayout.horizontal;
        const xTitle = disp(activeChart.xField)!;
        if (barHorizontal || lolliHoriz) {
          // Compact capture chrome hides the category axis title (the bars name themselves).
          drawAxisFieldLabels(ctx, w, h, pad, measure, xTitle, { ...opts, categoryAxis: "y" });
        } else if (kind === "ridgeline") {
          drawAxisFieldLabels(ctx, w, h, pad, xTitle, disp(activeChart.yField), opts);
        } else if (kind === "dumbbell") {
          drawAxisFieldLabels(ctx, w, h, pad, `${disp(activeChart.yField) ?? "start"} → ${disp(activeChart.sizeField) ?? "end"}`, xTitle, opts);
        } else {
          const categoryAxis = kind === "bar" || kind === "lollipop" ? ("x" as const) : null;
          drawAxisFieldLabels(ctx, w, h, pad, xTitle, yTitle, categoryAxis ? { ...opts, categoryAxis } : opts);
        }
      }
  
      const titleText = chartTitleOverrides[activeChart.id] ?? activeChart.title;
      const drawTitle = () =>
        drawChartTitleBlock(ctx, w, h, pad, titleText, activeChart.subtitle, {
          titleX: opts.titleX, titleY: opts.titleY, titleWidth: opts.titleWidth, titleScale: opts.titleScale,
          titleLayout: opts.titleLayout,
          fontFamily,
          titleFontWeight: opts.titleFontWeight,
          titleItalic: opts.titleItalic,
          themeText: opts.themeText,
          themeMuted: opts.themeMuted,
          themeBorder: opts.themeBorder,
          axisLabelColor: opts.axisLabelColor,
          axisFontSize: opts.axisFontSize,
        });
      // Map and scene renderers fill the whole canvas first — title goes on top of them.
      const paintsOwnBackground =
        activeChart.kind === "choropleth" || isGeoMapKind(activeChart.kind) || isGpuSceneKind(activeChart.kind);
      if (!paintsOwnBackground) drawTitle();
  
      let scatterViewBounds: { xMin: number; xMax: number; yMin: number; yMax: number } | undefined;
      if (usesScatterNavigation(activeChart)) {
        const sd = extractScatterData();
        if (sd) {
          scatterViewBounds = getEffectiveScatterBounds(sd, scatterView);
          scatterDataRef.current = {
            ...sd,
            ...scatterViewBounds,
            plot: opts.plotBounds ?? { left: pad, top: pad, right: w - pad, bottom: h - pad },
            pad,
            w,
            h: hFull,
            columns: cols,
            yScale: (activeChart.yScale ?? "linear") as YScaleKind,
          };
          setHitsVersion((v) => v + 1);
        }
      }
  
      if (useFacets) {
        const sourceIndexOf = new Map<unknown[], number>(rows.map((row, index) => [row, index]));
        const seriesIndices = cIdx >= 0 ? categoryIndex(rows, cIdx) : undefined;
        const symbolIdx = cols.indexOf(activeChart.emojiField ?? grouped.shapeField ?? "");
        const symbolIndices = symbolIdx >= 0 ? categoryIndex(rows, symbolIdx) : undefined;
        const facetLegend = new Map<string, NonNullable<ChartRenderOpts["legend"]>[number]>();
        const titleBand = Math.min(56, h * 0.12);
        const facetAgg: YAggregateOption = yIdx < 0 ? "count" : (ropts.yAggregate ?? (kind === "line" ? "mean" : "sum"));
        const sharedValueDomain = computeFacetSharedValueDomain(kind, rows, xIdx, yIdx, facetAgg, rowIdx, cIdx, ropts) ?? undefined;
        const sharedScatterBounds =
          kind === "scatter" || kind === "bubble"
            ? computeFacetSharedScatterBounds(rows, xIdx, yIdx) ?? undefined
            : undefined;
        const facetDropped = countFacetGroupsDropped(rows, rowIdx);
        const facetPages = facetGroupPageCount(rows, rowIdx);
        if (facetDropped > 0) {
          ctx.fillStyle = opts.themeMuted ?? themeUi.label;
          ctx.font = chartFont(opts.axisFontSize ?? 12, fontFamily, 600);
          ctx.textAlign = "right";
          ctx.textBaseline = "top";
          const pageHint = facetPages > 1 ? ` · page ${facetPage + 1} of ${facetPages}` : "";
          ctx.fillText(`${facetDropped} more groups not shown${pageHint}`, w - pad * 0.35, pad * 0.15);
        }
        const cells = layoutFacetCells(facetPanels, pad * 0.35, titleBand, w - pad * 0.7, h - titleBand - pad * 0.35);
        const facetCells: NonNullable<Canvas2DHitContext["facetCells"]> = [];
        const miniPad = Math.max(18, Math.min(36, Math.min(cells[0]?.w ?? 80, cells[0]?.h ?? 80) * 0.18));
        const labelH = Math.max(18, (opts.axisFontSize ?? 12) + 6);
        for (let fi = 0; fi < cells.length; fi++) {
          const cell = cells[fi]!;
          const panel = facetPanels[fi]!;
          const cellHits: HitTarget[] = [];
          const cellOpts: ChartRenderOpts = {
            ...ropts,
            plotBounds: undefined,
            lineEndLabels: false,
            rowSourceIndices: undefined,
            seriesIndices,
            symbolIndices,
            hits: cellHits,
            legend: null,
            scales: null,
            ...(sharedValueDomain ? { sharedValueDomain } : {}),
            ...(sharedScatterBounds ? { sharedScatterBounds } : {}),
          };
          const cw = cell.w;
          const ch = Math.max(40, cell.h - labelH);
          ctx.save();
          ctx.beginPath();
          ctx.rect(cell.x, cell.y, cell.w, cell.h);
          ctx.clip();
          ctx.translate(cell.x, cell.y);
          ctx.fillStyle = opts.themeMuted ?? themeUi.label;
          ctx.font = chartFont(opts.axisFontSize ?? 12, fontFamily, 600);
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          const label = fitTextEllipsis(ctx, panel.key, Math.max(0, cw - 4));
          ctx.fillText(label, 2, 1);
          ctx.translate(0, labelH);
          if (kind === "bar") {
            let bf: ReturnType<typeof buildBarFacetGrid> | undefined;
            let bm: BarModel | undefined;
            if (barColorIdx >= 0) {
              bf = buildBarFacetGrid(panel.rows, xIdx, yIdx, barColorIdx, barAgg, opts.barStackMode ?? "grouped", topN) ?? undefined;
            }
            if (!bf) bm = computeBarModel(panel.rows, xIdx, yIdx, barAgg, topN, activeChart.sortOrder);
            const autoH = !!bm && barsShouldBeHorizontal(ctx, bm, cw, ch, miniPad, cellOpts);
            const lay = resolveLayoutDirection(activeChart.layoutDirection, autoH);
            renderFullBar(ctx, panel.rows, xIdx, yIdx, barColorIdx, cw, ch, miniPad, cellOpts, bf, lay.horizontal, bm, cIdx >= 0 && cIdx === xIdx, lay.reverse);
          } else if (kind === "line") {
            renderFullLine(ctx, panel.rows, xIdx, yIdx, cIdx, cw, ch, miniPad, cellOpts, y2Idx);
          } else if (kind === "area") {
            renderFullArea(ctx, panel.rows, xIdx, yIdx, cIdx, cw, ch, miniPad, cellOpts, y2Idx);
          } else if (kind === "scatter") {
            renderFullScatter(ctx, panel.rows, xIdx, yIdx, cIdx, sizeIdx, cw, ch, miniPad, cellOpts, {
              glowIdx,
              outlineIdx,
              opacityIdx,
            }, undefined, sharedScatterBounds);
          } else if (kind === "bubble") {
            renderFullBubble(ctx, panel.rows, cols, xIdx, yIdx, cIdx, sizeIdx, cw, ch, miniPad, cellOpts);
          }
          if (refLines.length && cellOpts.scales) drawReferenceLines(ctx, refLines, cellOpts.scales, cellOpts);
          if (smartResults) {
            drawSmartOverlays(ctx, cw, ch, miniPad, panel.rows, cols, xIdx, yIdx, activeChart, smartResults, {
              ...cellOpts,
              rowSourceIndices: panel.rows.map(row => {
                const local = sourceIndexOf.get(row)!;
                return sub.sourceIndices?.[local] ?? local;
              }),
            }, smartOverlayPalette(themeUi, colorblindCharts));
          }
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = opts.themeBorder ?? themeUi.border;
          ctx.lineWidth = 1;
          ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.w - 1, cell.h - 1);
          ctx.restore();
          facetCells.push({
            key: panel.key,
            rect: { x: cell.x, y: cell.y, w: cell.w, h: cell.h },
            scales: cellOpts.scales ?? undefined,
          });
          for (const hit of cellHits) {
            if (hit.analysisKey) { const key = JSON.parse(hit.analysisKey); key[0] = panel.key; hit.analysisKey = JSON.stringify(key); }
            if (hit.rowIndex != null) hit.rowIndex = sourceIndexOf.get(panel.rows[hit.rowIndex]!) ?? hit.rowIndex;
            if (hit.match.length && rowIdx >= 0) hit.match.push([rowIdx, panel.key]);
          }
          offsetHitTargets(cellHits, cell.x, cell.y + labelH);
          hits.push(...cellHits);
          for (const entry of cellOpts.legend ?? []) facetLegend.set(entry.label, entry);
          if (fi === 0 && cellOpts.scales) ropts.scales = cellOpts.scales;
        }
        ropts.legend = [...facetLegend.values()];
        drawAxisFieldLabels(ctx, w, h, pad, disp(activeChart.xField)!, disp(activeChart.yField), ropts);
        paintedFacetCells = facetCells;
      }
  
      if (!useFacets) {
        dispatchChartBody({
          ctx, activeChart, rows, cols, xIdx, yIdx, cIdx, sizeIdx, glowIdx, outlineIdx, opacityIdx, y2Idx,
          w, h, pad, opts, ropts, hits, grouped, displayNames, sceneOrbit, geoAtlasBundle,
          barColorIdx, barFacetPayload, barHorizontal, barModel, barReverse, flowWeightIdx, flowTargetIdx,
          scatterViewBounds, rowToCluster: smartResults?.clusters?.rowToCluster ?? undefined,
          sourceIndices: sub.sourceIndices,
        });
      }
      if (paintsOwnBackground) drawTitle();
      if (!useFacets && !hits.length && !paintsOwnBackground && !isOddChartKind(kind)) {
        const message = kind === "corrMatrix"
          ? "Choose at least two numeric columns with varying values"
          : ["pie", "treemap", "sunburst", "forceBubble", "funnel", "pareto"].includes(kind)
            ? "No positive totals to plot. Try Count or another measure."
            : "No valid values to plot. Check the fields and filters.";
        drawEmptyMessage(ctx, w, h, message, resolveChartInk(opts), fontFamily, false, opts.axisFontSize);
      }
  
      const baseHit: Canvas2DHitContext = {
        readingChart: activeChart,
        kind: activeChart.kind,
        frameH: hFull,
        rows: rows as (string | number | boolean | null)[][],
        columns: cols,
        rowSourceIndices: sub.sourceIndices,
        pad,
        w,
        h,
        xIdx,
        yIdx,
        cIdx: cIdx >= 0 ? cIdx : -1,
        sizeIdx: sizeIdx >= 0 ? sizeIdx : -1,
        yAggregate: opts.yAggregate ?? undefined,
        ...(activeChart.kind === "bar" && barFacetPayload ? { barFacet: barFacetPayload } : {}),
        ...(activeChart.kind === "bar" && barModel?.entries.length ? { barEntries: barModel.entries, barHorizontal } : {}),
        ...(hits.length ? { targets: hits } : {}),
      };
  
      const legendRect = resolveAndDrawLegend({
        ctx,
        activeChart,
        opts,
        ropts,
        rows: rows as (string | number | boolean | null)[][],
        cols,
        cIdx,
        groupedShapeField: grouped.shapeField,
        paintsOwnBackground,
        useFacets,
        w,
        h,
        pad,
        fontFamily,
        visualOverrides: chartVisualOverrides,
      });
      const chromeLayout = buildStageChromeLayout({
        width: w,
        height: h,
        pad,
        plotBounds: opts.plotBounds,
        scaleRect: ropts.scales?.rect ?? null,
        useFacets,
        visualOverrides: chartVisualOverrides,
        legendRect,
      });
      noteReadingTargets(activeChart, hits);
      canvas2DHitRef.current = {
        ...baseHit,
        chromeLayout,
        ...(paintedFacetCells?.length ? { facetCells: paintedFacetCells } : {}),
      };
      if (cartesianPlotRef) {
        const m = ropts.lastPlotMetrics;
        if (m && ropts.scales?.rect) {
          cartesianPlotRef.current = {
            pad,
            w,
            h,
            plot: ropts.scales.rect,
            yMin: m.yMin,
            yMax: m.yMax,
            yScale: m.yScale as import("@/lib/dsTransforms").YScaleKind | undefined,
            xKind: m.xKind,
            xDomain: m.xDomain,
          };
        } else {
          cartesianPlotRef.current = null;
        }
      }
      reportArrangementLayout(chromeLayout);
      setHitsVersion((v) => v + 1);
      // Custom reference lines ("+ Add reference line") on the renderer's own value scale
      // …plus limits from monitors watching this feed's plotted column ("🔔 ▲ name").
      if (!useFacets && refLines.length && ropts.scales) {
        drawReferenceLines(ctx, refLines, ropts.scales, opts);
      }
      drawGhostWatermark(ctx, opts, sub.total, w, h, pad, fontFamily, themeUi.text);
      if (chartAnomalies?.overlay === "marks" && chartAnomalies.flagged.length) {
        const flagged = new Set(chartAnomalies.rowIndices.map(i => chartSampleRows?.rowSourceIndices?.[i] ?? i));
        const seriesKeys = chartDefinition(activeChart.kind).analysis.basis === "series" ? new Set(chartAnomalies.flagged.flatMap(p => {
          if (!p.markKey) return [];
          const key = JSON.parse(p.markKey); key[1] = "*";
          return [p.markKey, JSON.stringify(key)];
        })) : undefined;
        drawChartAnomalies(ctx, hits, rows, flagged, sub.sourceIndices, colors[2] ?? themeUi.text, themeUi.bg, usesScatterNavigation(activeChart), seriesKeys);
      }
      if (!useFacets && smartResults) {
        drawSmartOverlays(
          ctx,
          w,
          h,
          pad,
          rows,
          cols,
          xIdx,
          yIdx,
          activeChart,
          smartResults,
          ropts,
          smartOverlayPalette(themeUi, colorblindCharts),
        );
      }
  
      if (infoBandOn) {
        drawChartSourceFootnote(ctx, w, hFull, pad, chartFootnoteText ?? "", {
          ...footnoteOpts(opts.themeMuted, opts.themeBorder),
          fontFamily,
          // Only drawn inside a platform capture: names each category color in the shared image.
          colorLegend: ropts.legend ?? buildCategoricalLegendEntries(rows, cIdx, colors),
        });
      }
  
      if (clipProgress < 1) ctx.restore();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } catch (err) {
      console.warn("Chart draw error:", err);
      setChartDrawError(err instanceof Error ? err.message : "Chart could not be drawn.");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  };
  
  setChartDrawError(null);
  const animateEntrance =
    !reducedMotion &&
    (chartVisualOverrides.animateEntrance ?? false) &&
    shouldPlayChartEntrance(
      chartEntranceKey(activeChart?.id, activeChart?.kind),
      chartVisualOverrides.animateEntrance ?? false,
    );
  if (animateEntrance) {
    let cancelled = false;
    const start = performance.now();
    const DURATION_MS = 600;
    const tick = (now: number) => {
      if (cancelled) return;
      const t = Math.min(1, (now - start) / DURATION_MS);
      drawOneFrame(easeOutCubic(t));
      if (t < 1) requestAnimationFrame(tick);
      else {
        drawOneFrame(1);
        markChartEntrancePlayed(chartEntranceKey(activeChart?.id, activeChart?.kind));
      }
    };
    requestAnimationFrame(tick);
    return () => { cancelled = true; };
  }
  
  drawOneFrame(1);
  if (chartVisualOverrides.animateEntrance && !reducedMotion) {
    markChartEntrancePlayed(chartEntranceKey(activeChart?.id, activeChart?.kind));
  }
  notifyChartPainted();
}

/** Everything the per-kind body dispatch reads; shared by the live stage and offscreen cards. */
export type ChartBodyDispatchArgs = {
  ctx: CanvasRenderingContext2D;
  activeChart: ChartRecommendation;
  rows: unknown[][];
  cols: string[];
  xIdx: number;
  yIdx: number;
  cIdx: number;
  sizeIdx: number;
  glowIdx: number;
  outlineIdx: number;
  opacityIdx: number;
  y2Idx: number;
  w: number;
  h: number;
  pad: number;
  opts: ChartRenderOpts;
  ropts: ChartRenderOpts;
  hits: HitTarget[];
  grouped: { colorField: string | null; shapeField: string | null };
  displayNames: string[];
  sceneOrbit: { yaw: number; pitch: number; zoom: number };
  geoAtlasBundle: AtlasBundle | null;
  barColorIdx: number;
  barFacetPayload: ReturnType<typeof buildBarFacetGrid> | undefined;
  barHorizontal: boolean;
  barModel: BarModel | undefined;
  barReverse: boolean;
  flowWeightIdx: number;
  flowTargetIdx: number;
  scatterViewBounds: { xMin: number; xMax: number; yMin: number; yMax: number } | undefined;
  rowToCluster: Record<number, number> | undefined;
  sourceIndices: number[] | undefined;
  /** Extra odd/art/blob options (link cards: cardMode, suppressNotes, label budget). */
  oddExtra?: OddCardOpts;
};

/**
 * Paint one chart kind's marks into (0,0,w,h) on an already-transformed context.
 * Returns the odd renderer's empty-state message when it reported one.
 */
export function dispatchChartBody(a: ChartBodyDispatchArgs): string | undefined {
  const {
    ctx, activeChart, xIdx, yIdx, cIdx, sizeIdx, glowIdx, outlineIdx, opacityIdx, y2Idx,
    w, h, pad, opts, ropts, hits, grouped, displayNames, sceneOrbit, geoAtlasBundle,
    barColorIdx, barFacetPayload, barHorizontal, barModel, barReverse, flowWeightIdx, flowTargetIdx,
    scatterViewBounds, oddExtra,
  } = a;
  const rows = a.rows as (string | number | boolean | null)[][];
  const cols = a.cols;
  const smartResults = a.rowToCluster ? { clusters: { rowToCluster: a.rowToCluster } } : null;
  const sub = { sourceIndices: a.sourceIndices };
  let oddMessage: string | undefined = undefined;
  switch (activeChart.kind) {
        case "scatter":
          renderFullScatter(ctx, rows, xIdx, yIdx, cIdx, sizeIdx, w, h, pad, ropts, {
            glowIdx,
            outlineIdx,
            opacityIdx,
          }, smartResults?.clusters?.rowToCluster ?? undefined, scatterViewBounds);
          if (!usesScatterNavigation(activeChart) && sub.sourceIndices) {
            const localIndex = new Map<number, number>(sub.sourceIndices.map((source: number, i: number) => [source, i]));
            for (const hit of hits) if (hit.rowIndex != null) hit.rowIndex = localIndex.get(hit.rowIndex) ?? hit.rowIndex;
          }
          break;
        case "bar": renderFullBar(ctx, rows, xIdx, yIdx, barColorIdx, w, h, pad, ropts, barFacetPayload, barHorizontal, barModel, cIdx >= 0 && cIdx === xIdx, barReverse); break;
        case "histogram": renderFullHistogram(ctx, rows, xIdx, w, h, pad, ropts); break;
        case "line": renderFullLine(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts, y2Idx); break;
        case "heatmap": renderFullHeatmap(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "strip":
          renderFullStrip(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts, { opacityIdx });
          break;
        case "box": renderFullBox(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "area": renderFullArea(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts, y2Idx); break;
        case "pie": renderFullPie(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "bubble": renderFullBubble(ctx, rows, cols, xIdx, yIdx, cIdx, sizeIdx, w, h, pad, ropts); break;
        case "violin": renderFullViolin(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "radar": renderFullRadar(ctx, rows, cols, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "waterfall": renderFullWaterfall(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "lollipop": renderFullLollipop(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "dumbbell": renderFullDumbbell(ctx, rows, xIdx, yIdx, sizeIdx, cIdx, w, h, pad, ropts); break;
        case "ridgeline": renderFullRidgeline(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "hexbin": renderFullHexbin(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "funnel": renderFullFunnel(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "parallel": renderFullParallel(ctx, rows, cols, cIdx, w, h, pad, ropts); break;
        case "treemap": renderFullTreemap(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "sunburst": renderFullSunburst(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "choropleth":
          renderGeoMapCanvas(
            "choropleth",
            ctx,
            rows,
            cols,
            {
              xField: activeChart.xField,
              yField: activeChart.yField,
              colorField: grouped.colorField,
              sizeField: activeChart.sizeField,
            },
            w,
            h,
            pad,
            {
              colors: opts.colors,
                lineCap: opts.lineCap, lineJoin: opts.lineJoin,
              opacity: opts.opacity,
              fontFamily: opts.fontFamily,
                axisFontSize: opts.axisFontSize,
              themeText: opts.themeText,
              themeMuted: opts.themeMuted,
              themeBorder: opts.themeBorder,
              themeBg: opts.themeBg,
              pointSize: opts.pointSize,
              markShape: opts.markShape,
              markerMode: opts.markerMode,
              markEmoji: opts.markEmoji,
              shapeField: grouped.shapeField,
              emojiField: activeChart.emojiField,
                emojiMap: activeChart.emojiMap,
                yAggregate: opts.yAggregate,
                continuousStops: opts.continuousStops,
                channelInvert: opts.channelInvert,
                timeField: activeChart.timeField,
                trailId: activeChart.trailId,
                yaw: sceneOrbit.yaw,
                pitch: sceneOrbit.pitch,
                zoom: sceneOrbit.zoom,
                hits,
                atlas: geoAtlasBundle,
              },
            );
          break;
        case "forceBubble": renderFullForceBubble(ctx, rows, xIdx, yIdx, cIdx, w, h, pad, ropts); break;
        case "sankey": renderFullSankey(ctx, rows, xIdx, flowWeightIdx, flowTargetIdx, w, h, pad, ropts); break;
        case "network": renderFullNetwork(ctx, rows, xIdx, flowWeightIdx, flowTargetIdx, w, h, pad, ropts); break;
        case "arcDiagram": renderFullArcDiagram(ctx, rows, xIdx, flowWeightIdx, flowTargetIdx, w, h, pad, ropts); break;
        case "pareto": renderFullPareto(ctx, rows, xIdx, yIdx, w, h, pad, ropts); break;
        case "corrMatrix": renderFullCorrMatrix(ctx, rows, cols, w, h, pad, ropts); break;
        default:
          if (isGeoMapKind(activeChart.kind)) {
            renderGeoMapCanvas(
              activeChart.kind,
              ctx,
              rows,
              cols,
              {
                xField: activeChart.xField,
                yField: activeChart.yField,
                colorField: grouped.colorField,
                sizeField: activeChart.sizeField,
              },
              w,
              h,
              pad,
              {
                colors: opts.colors,
                lineCap: opts.lineCap, lineJoin: opts.lineJoin,
                opacity: opts.opacity,
                fontFamily: opts.fontFamily,
                axisFontSize: opts.axisFontSize,
                themeText: opts.themeText,
                themeMuted: opts.themeMuted,
                themeBorder: opts.themeBorder,
                themeBg: opts.themeBg,
                pointSize: opts.pointSize,
                markShape: opts.markShape,
                markerMode: opts.markerMode,
                markEmoji: opts.markEmoji,
                shapeField: grouped.shapeField,
                emojiField: activeChart.emojiField,
                emojiMap: activeChart.emojiMap,
                yAggregate: opts.yAggregate,
                continuousStops: opts.continuousStops,
                channelInvert: opts.channelInvert,
                timeField: activeChart.timeField,
                trailId: activeChart.trailId,
                yaw: sceneOrbit.yaw,
                pitch: sceneOrbit.pitch,
                zoom: sceneOrbit.zoom,
                hits,
                atlas: geoAtlasBundle,
              },
            );
          } else if (isGpuSceneKind(activeChart.kind)) {
            const packed = extractGpuScenePoints(
              rows,
              cols,
              {
                xField: activeChart.xField,
                yField: activeChart.yField,
                // Terrain Height is Z; older shares may still carry it on sizeField.
                zField:
                  activeChart.zField ??
                  (activeChart.kind === "quakeTerrain" ? activeChart.sizeField : null),
                colorField: grouped.colorField,
                sizeField: activeChart.sizeField,
                timeField: activeChart.timeField,
                trailId: activeChart.trailId,
                invertSize: !!activeChart.channelInvert?.size,
        invertZ: !!activeChart.channelInvert?.z,
              },
            );
            if (packed) {
              renderGpuSceneCanvas(activeChart.kind, ctx, packed, w, h, pad, {
                ...opts,
                colors: opts.colors,
                lineCap: opts.lineCap, lineJoin: opts.lineJoin,
                opacity: opts.opacity,
                fontFamily: opts.fontFamily,
                axisFontSize: opts.axisFontSize,
                themeText: opts.themeText,
                themeMuted: opts.themeMuted,
                themeBorder: opts.themeBorder,
                themeBg: opts.themeBg,
                pointSize: opts.pointSize,
                continuousStops: opts.continuousStops,
                channelInvert: opts.channelInvert,
                layoutDirection: activeChart.layoutDirection,
                yaw: sceneOrbit.yaw,
                pitch: sceneOrbit.pitch,
                zoom: sceneOrbit.zoom,
                hits,
              });
            }
          } else if (isOddChartKind(activeChart.kind)) {
            oddMessage = renderOddChart(
              activeChart.kind,
              ctx,
              rows,
              cols,
              xIdx,
              yIdx,
              cIdx,
              sizeIdx,
              w,
              h,
              pad,
              {
                colors: opts.colors,
                lineCap: opts.lineCap, lineJoin: opts.lineJoin,
                opacity: opts.opacity,
                fontFamily: opts.fontFamily,
                axisFontSize: opts.axisFontSize,
                tickRotation: opts.tickRotation,
                axisStyle: opts.axisStyle,
                axisLineColor: opts.axisLineColor,
                axisLineWidth: opts.axisLineWidth,
                showGrid: opts.showGrid,
                gridStyle: opts.gridStyle,
                gridOpacity: opts.gridOpacity,
                tickCount: opts.tickCount,
                axisLabelColor: opts.axisLabelColor,
                themeText: opts.themeText,
                themeMuted: opts.themeMuted,
                themeBorder: opts.themeBorder,
                showDataLabels: opts.showDataLabels,
                pointSize: opts.pointSize,
                markShape: opts.markShape,
                markerMode: opts.markerMode,
                markEmoji: opts.markEmoji,
                shapeField: grouped.shapeField,
                emojiField: activeChart.emojiField,
                emojiMap: activeChart.emojiMap,
                continuousStops: opts.continuousStops,
                channelInvert: opts.channelInvert,
                yAggregate: opts.yAggregate,
                themeBg: opts.themeBg,
                legendPosition: opts.legendPosition,
                topN: opts.topN,
                bumpMode: opts.bumpMode ?? activeChart.bumpMode ?? undefined,
                wordCloudMode: opts.wordCloudMode ?? activeChart.wordCloudMode ?? undefined,
                wordCloudFont: opts.wordCloudFont,
                wordCloudArrange: opts.wordCloudArrange,
                wordCloudScale: opts.wordCloudScale,
                wordCloudWeight: opts.wordCloudWeight,
                wordCloudGap: opts.wordCloudGap,
                wordCloudSizing: opts.wordCloudSizing,
                pyramidScaleMode: opts.pyramidScaleMode ?? activeChart.pyramidScaleMode ?? undefined,
                deltaDisplay: opts.deltaDisplay ?? activeChart.deltaDisplay ?? undefined,
                layoutDirection: activeChart.layoutDirection,
                sortOrder: activeChart.sortOrder ?? undefined,
                fieldDisplayNames: displayNames,
                plotBounds: opts.plotBounds,
                hits,
                ...(oddExtra ?? {}),
              },
              false,
            );
          } else {
            throw new Error(`No Canvas adapter registered for ${activeChart.kind}`);
          }
          break;
      }
  return oddMessage || undefined;
}
