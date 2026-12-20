// LOOM-141 — ChartView orchestration (state, effects, layout)
"use client";
import EmptyState from "../EmptyState";
import { chartDefinition } from "@/lib/chartDefinitions";
import { usesCartesianXZoom, usesScatterNavigation } from "@/lib/chartInteractionSurface";
import type { CartesianXViewSpan } from "@/lib/cartesianXView";
import type { CartesianPlotRef } from "./useCartesianXInteractions";
import type { ReactNode } from "react";
import { stageDpr } from "./constants";
import { useChartPaint } from "./useChartPaint";
import { analyzeChart, chartAnalysisScope } from "@/lib/chartAnalysis";
import { useChartExport } from "./useChartExport";
import { useChartShortcuts } from "./useChartShortcuts";
import { useChartStage } from "./useChartStage";
import { useGpuRenderers } from "./useGpuRenderers";
import { getEffectiveScatterBounds, useExtractScatterData } from "./extractScatterData";
import { useAxesOverlay } from "./useAxesOverlay";
import type { GpuCubeRenderer, GpuScatterRenderer, GpuSceneRenderer } from "./chartStageRefs";
import { ChartStage } from "./ChartStage";
import type { ChartViewRuntime } from "./chartViewRuntime";
import { useDataCubeStage } from "./useDataCubeStage";
import { useChartSwapAnimation, useChartSwapRefs } from "./useChartSwapAnimation";
import { useChartRenderOpts } from "./useChartRenderOpts";
import { useChartScatterGlobeEffects } from "./useChartScatterGlobeEffects";
import { SuggestionRailHeader, SuggestionRailPanel, SuggestionsEmptyRail, SuggestionsRestoreTab } from "./SuggestionRail";
import { useChartTheme } from "@/components/useChartTheme";
import { resolveThemeChartStyle } from "@/lib/themeChartStyle";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type LoomState, useLoomStore } from "@/lib/store";
import { createChartMonitorDraft, monitorRefLines } from "@/lib/monitoring/chartBridge";
import { buildChartA11ySummary } from "@/lib/chartA11ySummary";
import { dataTableRowsFromHits } from "@/lib/chartDataTableFromHits";
import { buildChartReading } from "@/lib/chartReading";
import { type CalloutBox, type PressStart } from "@/lib/markFocus";
import { chartStageLiveMessage, chartStageStatus } from "@/lib/chartStageStatus";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { getThemeUiColors } from "@/lib/chartPalettes";
import { useMediaQuery, useMobileLiveEdit } from "@/lib/useMediaQuery";

import { recommend, tryBuildRandomChartRec } from "@/lib/recommendations";
import { type ChartChromeTarget } from "@/lib/chartChromeLink";
import { type AtlasBundle } from "@/lib/geoAtlas";
import { type CubeHoverCell } from "@/components/DataCubePivot";
import { type DataCube, type DataCubeRenderOpts } from "@/lib/dataCube";
import { ensureChartFontLoaded, resolveChartFontFamily } from "@/lib/fontCatalog";

import { VISUAL_PRESETS } from "@/lib/lookSystem";
import { useChartArrangement, useArrangeGeometryReady } from "./useChartArrangement";
import { useChartViewColors } from "./useChartViewColors";
import { useChartViewSampleSlice } from "./useChartViewSampleSlice";
import { useChartPaintEligibility } from "./useChartPaintEligibility";
import { useChartExportStateSync } from "./useChartExportStateSync";
import { useChartStageFraming } from "./useChartStageFraming";
import { useChartSuggestionHandlers } from "./useChartSuggestionHandlers";
import { useChartTitleEdit } from "./useChartTitleEdit";
import { useChartSaveView } from "./useChartSaveView";
import { useChartInteractionBundle } from "./useChartInteractionBundle";
import { useChartToolRailProps } from "./useChartToolRailProps";
import { type Canvas2DHitContext, type HitTarget } from "@/lib/chartTooltip";

import { type YScaleKind } from "@/lib/dsTransforms";
export function useChartViewCore(): ReactNode | null {
  const monitors = useLoomStore((s) => s.monitors);
  const selectedFilePath = useLoomStore((s) => s.selectedFile?.path);
  const activeYField = useLoomStore((s) => s.activeChart?.yField);
  const monitorLines = useMemo(
    () => monitorRefLines(monitors, selectedFilePath, activeYField),
    [monitors, selectedFilePath, activeYField],
  );
  const chartMonitorCount = useMemo(() => {
    if (!selectedFilePath?.startsWith("stream://")) return 0;
    return monitors.filter((m) => `stream://${m.metric.source}` === selectedFilePath).length;
  }, [monitors, selectedFilePath]);
  const {
    selectedFile, sampleRows, chartRecs, activeChart, setActiveChart, setPanelTab, columnStats,
    chartVisualOverrides: savedChartVisualOverrides, aiSuggestionReason, chartTitleOverrides, setChartTitleOverride,
    setPngExportHandler, setSvgExportHandler, setSvgExportLabel, vegaSpec, smartResults, appSettings,
    setToast, chartAnnotations,
    setHoveredRowIndex,
    tooltipLink, setTooltipLink,
    pinnedTooltips, togglePinnedTooltip, setPinnedTooltips,
    customRefLines, focusedSeries, chartInteractionMode, setChartInteractionMode,
    crosshairPos, setCrosshairPos,
    lassoPoints, setLassoPoints,
    barStackMode, connectScatterTrail, showMarginals,
    rulerPins, setRulerPins,
    setPromptDialog, querySql,
    startDeepScan,
    chartChromeFocus, setChartChromeFocus, setChartPanelSection, setPanelOpen,
    inspectingFilePath,
    suggestionsRailOpen, setSuggestionsRailOpen,
    tableColumnFilters, tableFilterRowIndices, tableSortColumn, tableSortDir,
    viewTimeField, viewTimeWindow, applyBrushSelection,
  } = useLoomStore(
    useShallow((s: LoomState) => ({
      selectedFile: s.selectedFile,
      sampleRows: s.sampleRows,
      chartRecs: s.chartRecs,
      activeChart: s.activeChart,
      setActiveChart: s.setActiveChart,
      setPanelTab: s.setPanelTab,
      columnStats: s.columnStats,
      chartVisualOverrides: s.chartVisualOverrides,
      aiSuggestionReason: s.aiSuggestionReason,
      chartTitleOverrides: s.chartTitleOverrides,
      setChartTitleOverride: s.setChartTitleOverride,
      setPngExportHandler: s.setPngExportHandler,
      setSvgExportHandler: s.setSvgExportHandler,
      setSvgExportLabel: s.setSvgExportLabel,
      vegaSpec: s.vegaSpec,
      smartResults: s.smartResults,
      appSettings: s.appSettings,
      setToast: s.setToast,
      chartAnnotations: s.chartAnnotations,
      setHoveredRowIndex: s.setHoveredRowIndex,
      tooltipLink: s.tooltipLink,
      setTooltipLink: s.setTooltipLink,
      pinnedTooltips: s.pinnedTooltips,
      togglePinnedTooltip: s.togglePinnedTooltip,
      setPinnedTooltips: s.setPinnedTooltips,
      customRefLines: s.customRefLines,
      focusedSeries: s.focusedSeries,
      chartInteractionMode: s.chartInteractionMode,
      setChartInteractionMode: s.setChartInteractionMode,
      crosshairPos: s.crosshairPos,
      setCrosshairPos: s.setCrosshairPos,
      lassoPoints: s.lassoPoints,
      setLassoPoints: s.setLassoPoints,
      barStackMode: s.barStackMode,
      connectScatterTrail: s.connectScatterTrail,
      showMarginals: s.showMarginals,
      rulerPins: s.rulerPins,
      setRulerPins: s.setRulerPins,
      setPromptDialog: s.setPromptDialog,
      querySql: s.querySql,
      startDeepScan: s.startDeepScan,
      chartChromeFocus: s.chartChromeFocus,
      setChartChromeFocus: s.setChartChromeFocus,
      setChartPanelSection: s.setChartPanelSection,
      setPanelOpen: s.setPanelOpen,
      inspectingFilePath: s.inspectingFilePath,
      suggestionsRailOpen: s.suggestionsRailOpen,
      setSuggestionsRailOpen: s.setSuggestionsRailOpen,
      tableColumnFilters: s.tableColumnFilters,
      tableFilterRowIndices: s.tableFilterRowIndices,
      tableSortColumn: s.tableSortColumn,
      tableSortDir: s.tableSortDir,
      viewTimeField: s.viewTimeField,
      viewTimeWindow: s.viewTimeWindow,
      applyBrushSelection: s.applyBrushSelection,
    })),
  );

  const reducedMotion = useReducedMotion();
  const effectiveTheme = useChartTheme();
  const {
    isMobile,
    compactIdeas,
    hostSize,
    setHostSize,
    socialExportTarget,
    chartAspect,
    chartDevice,
  } = useChartStageFraming(appSettings);
  /** Touch tablets (iPad) can't hover-click to pin, so Auto readouts use the glass sheet there too. */
  const coarsePointer = useMediaQuery("(pointer: coarse)");
  const panelOpen = useLoomStore((s) => s.panelOpen);
  const socialExportReady = useLoomStore((s) => s.socialExportReady);
  const readoutsObscured = isMobile && panelOpen;
  const liveEdit = useMobileLiveEdit();

  const {
    arranging,
    arrangeReady,
    setArrangeReady,
    arrangementPreview,
    setArrangementPreview,
    arrangementLayout,
    arrangePanelWasOpen,
    finishArranging,
    toggleArranging,
    reportArrangementLayout,
    commitArrangement,
    resetArrangement,
  } = useChartArrangement(activeChart?.id, isMobile);

  const chartVisualOverrides = useMemo(
    () =>
      resolveThemeChartStyle(
        effectiveTheme,
        arrangementPreview && "visual" in arrangementPreview
          ? { ...savedChartVisualOverrides, ...arrangementPreview.visual }
          : savedChartVisualOverrides,
      ),
    [effectiveTheme, savedChartVisualOverrides, arrangementPreview],
  );

  const openChartEditor = useCallback(() => {
    setPanelTab("chart");
    if (!useLoomStore.getState().panelOpen) useLoomStore.getState().togglePanel();
  }, [setPanelTab]);

  const { colors, continuousStops, chartColorInfo, opacity, pointSize } = useChartViewColors({
    activeChart,
    columnStats,
    chartVisualOverrides,
    effectiveTheme,
    colorblindCharts: !!appSettings.colorblindCharts,
  });

  const chartFontFamily = resolveChartFontFamily(chartVisualOverrides.fontFamily, appSettings.font, appSettings.faces);

  const {
    chartSampleRows,
    chartFootnoteText,
    footnoteOpts,
    renderIssue,
    sampleHonestyLabel,
    densityHint,
    aggregationHint,
  } = useChartViewSampleSlice({
    sampleRows,
    activeChart,
    columnStats,
    tableColumnFilters,
    tableFilterRowIndices,
    tableSortColumn,
    tableSortDir,
    viewTimeField,
    viewTimeWindow,
    selectedFile,
    chartVisualOverrides,
    chartFontFamily,
    chartColorInfo,
  });

  const saveActiveChartView = useChartSaveView(
    selectedFile,
    activeChart,
    chartVisualOverrides,
    querySql,
    sampleRows,
    setPromptDialog,
    setToast,
  );

  const themeUi = useMemo(() => getThemeUiColors(effectiveTheme), [effectiveTheme]);

  const [containerSize, setContainerSize] = useState({ w: 800, h: 500 });
  const [canvasSized, setCanvasSized] = useState(false);
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
  const containerWidth = containerSize.w;
  const isCompact = containerWidth < 400;

  const chartRenderOpts = useChartRenderOpts({
    chartVisualOverrides,
    containerWidth,
    isCompact,
    colors,
    continuousStops,
    opacity,
    pointSize,
    chartFontFamily,
    themeUi,
    activeChart,
    barStackMode,
    chartFootnoteText,
    chartColorInfo,
  });

  const applyClarity = useCallback(() => {
    useLoomStore.getState().setChartVisualOverrides({ ...VISUAL_PRESETS.clarity.overrides });
    useLoomStore.getState().setToast("Applied Clarity look");
  }, []);

  const applyWorkingChart = useCallback(() => {
    const stats = columnStats ?? [];
    if (!stats.length) return;
    const tn = selectedFile?.name?.replace(/\.\w+$/, "") ?? "data";
    const first = recommend(stats, sampleRows ?? null, selectedFile?.name ?? `${tn}.csv`)[0];
    const rec = first ?? tryBuildRandomChartRec(stats, tn);
    if (rec) setActiveChart(rec);
  }, [columnStats, selectedFile, sampleRows, setActiveChart]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvas2DRef = useRef<HTMLCanvasElement>(null);
  const axesOverlayRef = useRef<HTMLCanvasElement>(null);
  const stageHostRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  useArrangeGeometryReady(arranging, containerRef, setArrangeReady);
  const rendererRef = useRef<GpuScatterRenderer | null>(null);
  const sceneRendererRef = useRef<GpuSceneRenderer | null>(null);
  const cubeRendererRef = useRef<GpuCubeRenderer | null>(null);
  const [geoAtlasBundle, setGeoAtlasBundle] = useState<AtlasBundle | null>(null);
  const [cubeHover, setCubeHover] = useState<CubeHoverCell | null>(null);
  /** Axis / title / legend under the pointer. Outline only — does not open the panel. */
  const [chromeHover, setChromeHover] = useState<ChartChromeTarget | null>(null);
  /** Focused depth layer (null = all layers / rolled up). */
  const [cubeSlice, setCubeSlice] = useState<number | null>(null);
  const [cubeTableOpen, setCubeTableOpen] = useState(false);
  /** Pivot transition: voxel start positions keyed by cubeCellKey; progress 0→1 in cubeAnim. */
  const cubeTransitionRef = useRef<{ cube: DataCube; from: Map<string, [number, number, number]> } | null>(null);
  const prevCubeRef = useRef<DataCube | null>(null);
  const [cubeAnim, setCubeAnim] = useState(1);
  const { prevChartSwapKeyRef, chartSwapAnimsRef } = useChartSwapRefs();
  /** Last cube frame (data + layout) for hover picking and PNG export. */
  const cubeFrameRef = useRef<{ cube: DataCube; opts: DataCubeRenderOpts; w: number; h: number; baseCamera: { yaw: number; pitch: number; zoom: number } } | null>(null);
  const [gpuReady, setGpuReady] = useState(false);
  const [sceneOrbit, setSceneOrbit] = useState({ yaw: 0.55, pitch: 0.35, zoom: 1 });
  const sceneOrbitDragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const scenePinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  /** Where the current press began; a click that ends a drag/brush/orbit must not pin. */
  const pointerDownAtRef = useRef<PressStart | null>(null);
  const chartAnomalyConfig = smartResults?.chartAnomaly;
  const chartAnomalies = useMemo(() => activeChart && chartSampleRows && chartAnomalyConfig?.enabled && chartAnomalyConfig.scope === chartAnalysisScope(activeChart)
    ? analyzeChart(activeChart, chartSampleRows.rows, chartSampleRows.columns, chartAnomalyConfig) : null,
    [activeChart, chartSampleRows, chartAnomalyConfig]);
  const hasChartAnomalies = !!chartAnomalies?.flagged.length && chartAnomalies.overlay !== "none";
  const hasSmartOverlays =
    smartResults &&
    (hasChartAnomalies || (smartResults.anomaly?.rowIndices?.length ?? 0) > 0 ||
      (smartResults.trend?.points?.length ?? 0) >= 2 ||
      (smartResults.forecast?.points?.length ?? 0) > 0 ||
      (smartResults.referenceLines?.lines?.length ?? 0) > 0 ||
      (smartResults.clusters && Object.keys(smartResults.clusters.rowToCluster).length > 0));
  const {
    previewCaptureActive,
    forceCanvasCapture,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    useWebGpuCube,
  } = useChartPaintEligibility({
    activeChart,
    gpuReady,
    chartVisualOverrides,
    customRefLines,
    connectScatterTrail,
    showMarginals,
    hasChartAnomalies,
    hasSmartOverlays: !!hasSmartOverlays,
    socialExportTarget,
    socialExportReady,
    arranging,
    sceneRendererRef,
    cubeRendererRef,
  });
  const { dataCube, pivotTable, swapCubeAxes, rotateCubeAxes, replaceCubeAxis } = useDataCubeStage({
    activeChart,
    chartSampleRows,
    sampleRows,
    columnStats,
    selectedFile,
    setActiveChart,
    cubeSlice,
    setCubeSlice,
    cubeTableOpen,
    reducedMotion,
    prevCubeRef,
    cubeTransitionRef,
    setCubeAnim,
  });
  const orbitEnabled = !!activeChart && chartDefinition(activeChart.kind).interactions.camera;
  const exportStateRef = useChartExportStateSync({
    activeChart,
    gpuReady,
    vegaSpec,
    chartSampleRows,
    hasChartAnomalies,
    chartVisualOverrides,
    chartFootnoteText,
    sceneOrbit,
    continuousStops,
    colors,
    opacity,
    pointSize,
  });
  const sampleRowsRef = useRef(chartSampleRows);
  sampleRowsRef.current = chartSampleRows;

  const {
    bestSuggestion,
    topSuggestions,
    suggestCycleRef,
    aiSuggesting,
    hideSuggestionsRail,
    showSuggestionsRail,
    selectRecommendation,
    handleSuggestChart,
    handleTellStory,
    handleSuggestWithAI,
    cancelSuggestWithAI,
  } = useChartSuggestionHandlers({
    chartRecs,
    columnStats,
    sampleRows,
    selectedFile,
    activeChart,
    isMobile,
    compactIdeas,
    setActiveChart,
    setPanelTab,
    setToast,
    suggestionsRailOpen,
    setSuggestionsRailOpen,
    suggestionsExpanded,
    setSuggestionsExpanded,
  });

  const [refreshKey, setRefreshKey] = useState(0);
  const [scatterTooltip, setScatterTooltip] = useState<{ clientX: number; clientY: number; rowIndex: number; row: (string | number | boolean | null)[]; columns: string[] } | null>(null);
  const [chartTooltip, setChartTooltip] = useState<{
    clientX: number;
    clientY: number;
    rowIndex: number;
    row: (string | number | boolean | null)[];
    columns: string[];
  } | null>(null);
  const scatterTooltipRef = useRef(scatterTooltip);
  scatterTooltipRef.current = scatterTooltip;
  const chartTooltipRef = useRef(chartTooltip);
  chartTooltipRef.current = chartTooltip;
  const [scatterView, setScatterView] = useState({ scale: 1, panX: 0, panY: 0 });
  const [cartesianXView, setCartesianXView] = useState<CartesianXViewSpan | null>(null);
  const [facetPage, setFacetPage] = useState(0);
  const cartesianPlotRef = useRef<CartesianPlotRef | null>(null);
  /** Zoomed/panned scatter shows "Reset view" bottom-right; the pinned chip lifts above it. */
  const scatterViewMoved = usesScatterNavigation(activeChart) && (scatterView.scale !== 1 || scatterView.panX !== 0 || scatterView.panY !== 0);
  const cartesianXViewMoved = usesCartesianXZoom(activeChart) && cartesianXView != null;
  const [brushRect, setBrushRect] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const brushStartRef = useRef<{ x: number; y: number } | null>(null);
  const brushRectRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  brushRectRef.current = brushRect;
  const lastPointerTypeRef = useRef<string>("mouse");
  const scatterDataRef = useRef<{
    points: { x: number; y: number }[];
    rowIndices: number[];
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
    pad: number;
    w: number;
    h: number;
    columns: string[];
    yScale?: YScaleKind;
    plot?: { left: number; top: number; right: number; bottom: number };
  } | null>(null);
  const canvas2DHitRef = useRef<Canvas2DHitContext | null>(null);
  const [whyReasonOpen, setWhyReasonOpen] = useState(false);
  const [chartDataTableOpen, setChartDataTableOpen] = useState(false);
  const [keyboardMarkIndex, setKeyboardMarkIndex] = useState(-1);
  /** Spoken for keyboard mark steps and pins (the tooltip card itself stays quiet). */
  const [markAnnouncement, setMarkAnnouncement] = useState("");
  /** Set by a keyboard step so only that step's readout is announced (not later hovers). */
  const announceKeyStepRef = useRef(false);
  // Mark focus (markFocus.ts): the hovered / keyboard-focused mark, drawn on its own
  // layer above the chart; pins are drawn there too so exports carry them.
  const focusLayerRef = useRef<HTMLCanvasElement>(null);
  const { chartFrameMax, chartFrameSize } = useChartStage({
    selectedFile,
    suggestionsExpanded,
    socialExportTarget,
    isMobile,
    chartAspect,
    chartDevice,
    chartVisualOverrides,
    hostSize,
    setHostSize,
    containerSize,
    setContainerSize,
    canvasSized,
    setCanvasSized,
    stageHostRef,
    containerRef,
    canvas2DRef,
    canvasRef,
    axesOverlayRef,
    focusLayerRef,
  });
  const [hoverMark, setHoverMark] = useState<HitTarget | null>(null);
  const [hitsVersion, setHitsVersion] = useState(0);
  const pinnedBoxesRef = useRef<CalloutBox[]>([]);
  const [chartDrawError, setChartDrawError] = useState<string | null>(null);
  const [fontEpoch, setFontEpoch] = useState(0);

  const displayTitle = activeChart
    ? (chartTitleOverrides[activeChart.id] ?? activeChart.title)
    : "Select a chart";

  const {
    titleEditing,
    titleEditValue,
    setTitleEditValue,
    handleTitleStartEdit,
    handleTitleSave,
    handleTitleKeyDown,
  } = useChartTitleEdit(activeChart, displayTitle, setChartTitleOverride);

  const chartA11yLabel = useMemo(
    () =>
      buildChartA11ySummary({
        chart: activeChart,
        rowCount: sampleRows?.total_rows ?? sampleRows?.rows.length ?? 0,
      }),
    [activeChart, sampleRows?.total_rows, sampleRows?.rows.length],
  );

  const loadingSample =
    !!selectedFile && inspectingFilePath === selectedFile.path && !sampleRows;
  const stageStatus = useMemo(
    () =>
      chartStageStatus({
        loadingSample,
        hasChart: !!activeChart,
        hasRows: (chartSampleRows?.rows.length ?? sampleRows?.rows.length ?? 0) > 0,
        renderError: chartDrawError,
      }),
    [loadingSample, activeChart, chartSampleRows?.rows.length, sampleRows?.rows.length, chartDrawError],
  );
  const stageLiveMessage = chartStageLiveMessage(stageStatus);

  const dataTableRows = useMemo(
    () => chartDataTableOpen ? dataTableRowsFromHits(canvas2DHitRef.current?.targets) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh when chart paints
    [activeChart?.id, refreshKey, chartDataTableOpen, hitsVersion],
  );
  const chartReading = useMemo(
    () => !chartDrawError && canvas2DHitRef.current?.readingChart === activeChart
      ? buildChartReading(activeChart, canvas2DHitRef.current.targets) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hit geometry is updated by the paint pass
    [activeChart, hitsVersion, chartDrawError],
  );
  useEffect(() => {
    setWhyReasonOpen(false);
    setKeyboardMarkIndex(-1);
    setChartDrawError(null);
  }, [activeChart?.id]);

  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts?.ready) return;
    let cancelled = false;
    const repaint = () => { if (!cancelled) setFontEpoch((n) => n + 1); };
    void document.fonts.ready.then(repaint);
    document.fonts.addEventListener("loadingdone", repaint);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener("loadingdone", repaint);
    };
  }, []);

  useEffect(() => {
    void ensureChartFontLoaded(chartFontFamily, appSettings.faces, chartVisualOverrides.titleFontWeight ?? 600);
    if (activeChart?.kind === "wordCloud")
      void ensureChartFontLoaded(chartVisualOverrides.wordCloudFont || chartFontFamily, appSettings.faces, 500);
  }, [chartFontFamily, appSettings.faces, activeChart?.kind, chartVisualOverrides.wordCloudFont, chartVisualOverrides.titleFontWeight]);

  const handleRefresh = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const canvas2D = canvas2DRef.current;
    const axesOverlay = axesOverlayRef.current;
    if (container && canvas && canvas2D && axesOverlay) {
      const { width, height } = container.getBoundingClientRect();
      if (width > 0 && height > 0) {
        const dpr = stageDpr();
        const w = Math.round(width * dpr);
        const h = Math.round(height * dpr);
        [canvas, canvas2D, axesOverlay, focusLayerRef.current].forEach((c) => {
          if (!c) return;
          c.width = w;
          c.height = h;
          c.style.width = `${width}px`;
          c.style.height = `${height}px`;
        });
        setCanvasSized(true);
      }
    }
    setRefreshKey((k) => k + 1);
  }, []);

  const extractScatterData = useExtractScatterData(chartSampleRows, activeChart);

    useGpuRenderers({
      activeChart,
      sampleRows,
      chartVisualOverrides,
      canvasSized,
      useWebGPUScatter,
      isMobile,
      isCompact,
      scatterView,
      chartRenderOpts,
      colors,
      themeUiBg: themeUi.bg,
      opacity,
      pointSize,
      canvasRef,
      canvas2DRef,
      rendererRef,
      sceneRendererRef,
      cubeRendererRef,
      scatterDataRef,
      canvas2DHitRef,
      gpuReady,
      setGpuReady,
      setGeoAtlasBundle,
      setHitsVersion,
      extractScatterData,
      getEffectiveScatterBounds,
      sampleColumns: sampleRows?.columns,
    });

    useEffect(() => {
    setFacetPage(0);
    setCartesianXView(null);
  }, [activeChart?.id]);

  useChartShortcuts({
      tooltipLink, setTooltipLink, activeChart, chartSampleRows, scatterTooltipRef, chartTooltipRef,
      getEffectiveScatterBounds, setChartInteractionMode, setToast, applyBrushSelection, setLassoPoints,
      setBrushRect, setRulerPins, setCrosshairPos, setScatterView, scatterDataRef, stageHostRef,
    });
    useChartExport({
      setPngExportHandler, setSvgExportHandler, setSvgExportLabel, vegaSpec, savedChartVisualOverrides,
      exportStateRef, canvasRef, canvas2DRef, axesOverlayRef, focusLayerRef, cubeFrameRef,
    });

  const {
    tooltipPresentation,
    stickyTooltip,
    footerBandPx,
    overlayRef,
    isPanning,
    setIsPanning,
    panStartRef,
    pinchRef,
    touchDistance,
    applyPinchZoom,
    wasDrag,
    handleScatterPointerLeave,
    handleScatterMouseDown,
    handleScatterMouseMove,
    handleScatterMouseUp,
    cartesianInteractions,
    pinMark,
    hoverRef,
    handleCanvas2DPointerMove,
    handleCanvas2DPointerLeave,
    handleMarkKeyDown,
  } = useChartInteractionBundle({
    activeChart,
    chartInteractionMode,
    chartVisualOverrides,
    isMobile,
    coarsePointer,
    lassoPoints,
    crosshairPos,
    rulerPins,
    pointSize,
    chartFootnoteText,
    chartColorInfo,
    canvasSized,
    pinnedTooltips,
    togglePinnedTooltip,
    hoverMark,
    setHoverMark,
    setChartTooltip,
    setScatterTooltip,
    setHoveredRowIndex,
    setCubeHover,
    setChartChromeFocus,
    setPanelOpen,
    setPanelTab,
    setChartPanelSection,
    chromeHover,
    setChromeHover,
    chartChromeFocus,
    keyboardMarkIndex,
    setKeyboardMarkIndex,
    chartTooltip,
    setMarkAnnouncement,
    announceKeyStepRef,
    hitsVersion,
    refreshKey,
    containerSize,
    themeUi,
    chartFontFamily,
    chartRenderOpts,
    containerRef,
    canvas2DHitRef,
    scatterDataRef,
    sampleRowsRef,
    focusLayerRef,
    pinnedBoxesRef,
    cubeFrameRef,
    sceneOrbitDragRef,
    setCrosshairPos,
    setRulerPins,
    setLassoPoints,
    setBrushRect,
    setScatterView,
    setToast,
    applyBrushSelection,
    brushStartRef,
    brushRectRef,
    pointerDownAtRef,
    cartesianXView,
    setCartesianXView,
    brushRect,
    cartesianPlotRef,
  });
  /** Scatter and the other canvases keep separate hover state. Show only the active one. */
  const hoverTip = usesScatterNavigation(activeChart) ? scatterTooltip : chartTooltip;

  useChartSwapAnimation({
      activeChart,
      socialExportReady,
      arranging,
      reducedMotion,
      useWebGPUScatter,
      useWebGpuScene,
      useWebGpuGlobe,
      useWebGpuCube,
      axesOverlayRef,
      canvasRef,
      canvas2DRef,
      prevChartSwapKeyRef,
      chartSwapAnimsRef,
    });

    useAxesOverlay({
      sceneOrbit,
      axesOverlayRef,
      canvasSized,
      activeChart,
      gpuReady,
      useWebGPUScatter,
      useWebGpuScene,
      useWebGpuGlobe,
      extractScatterData,
      scatterView,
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
    });

    useChartScatterGlobeEffects({ activeChart, sampleRows, setScatterView, setSceneOrbit });

  useChartPaint({
    refs: {
      canvasRef, canvas2DRef, axesOverlayRef, focusLayerRef, stageHostRef, containerRef, overlayRef,
      rendererRef, sceneRendererRef, cubeRendererRef, scatterDataRef, canvas2DHitRef, cubeFrameRef,
      cubeTransitionRef, exportStateRef, sampleRowsRef, scatterTooltipRef, chartTooltipRef, brushStartRef,
      brushRectRef, panStartRef, pinchRef, pointerDownAtRef, sceneOrbitDragRef, scenePinchRef,
      lastPointerTypeRef, pinnedBoxesRef, suggestCycleRef, prevChartSwapKeyRef, chartSwapAnimsRef,
      arrangePanelWasOpen, prevCubeRef, announceKeyStepRef,
    },
    canvasSized,
    activeChart: activeChart!,
    sampleRows: sampleRows!,
    chartSampleRows,
    chartFootnoteText,
    chartColorInfo,
    footnoteOpts,
    gpuReady,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    useWebGpuCube,
    extractScatterData,
    continuousStops,
    forceCanvasCapture,
    socialExportReady,
    getEffectiveScatterBounds,
    scatterView,
    cartesianXView,
    facetPage,
    cartesianPlotRef,
    chartRenderOpts,
    chartVisualOverrides,
    chartTitleOverrides,
    smartResults,
    chartAnomalies,
    themeUi,
    colors,
    opacity,
    pointSize,
    isCompact,
    isMobile,
    containerSize,
    sceneOrbit,
    dataCube,
    cubeHover,
    cubeSlice,
    cubeTableOpen,
    cubeAnim,
    connectScatterTrail,
    showMarginals,
    customRefLines,
    monitorLines,
    geoAtlasBundle,
    reducedMotion,
    fontEpoch,
    chartFontFamily,
    effectiveTheme,
    colorblindCharts: !!appSettings.colorblindCharts,
    refreshKey,
    reportArrangementLayout,
    setHitsVersion,
    setChartDrawError,
    setCubeAnim,
  });

  const chartToolRailProps = useChartToolRailProps({
    whyReasonOpen,
    setWhyReasonOpen,
    activeChart,
    aiSuggestionReason,
    sampleRows,
    columnStats,
    selectedFilePath: selectedFile?.path,
    chartMonitorCount,
    chartDataTableOpen,
    setChartDataTableOpen,
    socialExportTarget,
    arranging,
    toggleArranging,
    handleRefresh,
    saveActiveChartView,
    createChartMonitorDraft,
    handleTitleStartEdit,
  });

  // --- Empty states ---
  if (!selectedFile) return null;

  const suggestionHeader = (
    <SuggestionRailHeader
      isMobile={isMobile}
      suggestionsExpanded={suggestionsExpanded}
      chartRecsCount={chartRecs.length}
      columnStatsLength={columnStats.length}
      hasSampleRows={!!sampleRows}
      bestSuggestion={bestSuggestion}
      topSuggestionsCount={topSuggestions.length}
      topSuggestionsFirstTitle={topSuggestions[0]?.title}
      aiSuggesting={aiSuggesting}
      onToggleExpanded={() => setSuggestionsExpanded(!suggestionsExpanded)}
      onHideRail={hideSuggestionsRail}
      onStartDeepScan={startDeepScan}
      onOpenChartEditor={openChartEditor}
      onSuggestChart={handleSuggestChart}
      onTellStory={handleTellStory}
      onSuggestWithAI={handleSuggestWithAI}
      onCancelSuggestWithAI={cancelSuggestWithAI}
    />
  );

  const suggestionsRestoreTab =
    (!suggestionsRailOpen || (compactIdeas && !suggestionsExpanded)) && !socialExportReady && !liveEdit && !arranging ? (
      <SuggestionsRestoreTab
        isMobile={isMobile}
        chartRecsCount={chartRecs.length}
        onShowRail={showSuggestionsRail}
        onOpenChartEditor={openChartEditor}
      />
    ) : null;

  if (chartRecs.length === 0) {
    return (
      <div className="flex h-full animate-enter flex-col md:flex-row">
        <SuggestionsEmptyRail
          suggestionsRailOpen={suggestionsRailOpen}
          restoreTab={suggestionsRestoreTab}
          header={suggestionHeader}
        />
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
          <EmptyState title="Your next chart starts here" action={<button type="button" onClick={openChartEditor} className="loom-btn-primary">Open Chart editor</button>}>Pick what goes on the chart in Fields, in the Chart panel.</EmptyState>
        </div>
      </div>
    );
  }

  const mobileRail = isMobile && !suggestionsExpanded;
  const showSuggestionsPanel = suggestionsRailOpen && (!compactIdeas || suggestionsExpanded) && !socialExportReady && !liveEdit && !arranging;

  return (
    <div className={`flex h-full animate-enter ${suggestionsExpanded || isMobile ? "flex-col" : ""} ${mobileRail ? "loom-chart-reading-room" : ""}`}>
      {/* Recommendation panel — desktop left rail, mobile bottom rail, or full browse grid */}
      {showSuggestionsPanel ? (
        <SuggestionRailPanel
          suggestionsExpanded={suggestionsExpanded}
          mobileRail={mobileRail}
          chartRecs={chartRecs}
          sampleRows={sampleRows}
          columnStats={columnStats}
          activeChartId={activeChart?.id}
          header={suggestionHeader}
          onSelectRec={selectRecommendation}
        />
      ) : (
        suggestionsRestoreTab
      )}

      <ChartStage
        d={
          {
            socialExportReady,
            liveEdit,
            suggestionsExpanded,
            titleEditing,
            titleEditValue,
            setTitleEditValue,
            handleTitleSave,
            handleTitleKeyDown,
            displayTitle,
            activeChart,
            isMobile,
            chartInteractionMode,
            densityHint,
            setChartInteractionMode,
            applyClarity,
            stageHostRef,
            chartAspect,
            socialExportTarget,
            arranging,
            resetArrangement,
            finishArranging,
            stageLiveMessage,
            markAnnouncement,
            loadingSample,
            chartDrawError,
            chartDataTableOpen,
            dataTableRows,
            chartReading,
            setChartDataTableOpen,
            chartToolRailProps,
            containerRef,
            chartA11yLabel,
            handleMarkKeyDown,
            orbitEnabled,
            sceneOrbit,
            sceneOrbitDragRef,
            cubeFrameRef,
            setSceneOrbit,
            cubeHover,
            setCubeSlice,
            scenePinchRef,
            touchDistance,
            chartFrameSize,
            themeUi,
            canvasRef,
            canvas2DRef,
            axesOverlayRef,
            focusLayerRef,
            useWebGPUScatter,
            useWebGpuScene,
            useWebGpuGlobe,
            useWebGpuCube,
            renderIssue,
            applyWorkingChart,
            setPanelTab,
            overlayRef,
            isPanning,
            handleScatterMouseMove,
            handleScatterPointerLeave,
            brushStartRef,
            panStartRef,
            setIsPanning,
            setCrosshairPos,
            handleScatterMouseDown,
            handleScatterMouseUp,
            pinchRef,
            applyPinchZoom,
            scatterDataRef,
            setScatterView,
            lastPointerTypeRef,
            wasDrag,
            scatterTooltip,
            chartTooltip,
            chartFootnoteText,
            chartColorInfo,
            pinMark,
            hoverMark,
            handleCanvas2DPointerMove,
            pointerDownAtRef,
            handleCanvas2DPointerLeave,
            canvas2DHitRef,
            chromeHover,
            chartChromeFocus,
            dataCube,
            previewCaptureActive,
            chartFontFamily,
            chartRenderOpts,
            continuousStops,
            chartVisualOverrides,
            cubeSlice,
            cubeTableOpen,
            pivotTable,
            swapCubeAxes,
            rotateCubeAxes,
            replaceCubeAxis,
            setCubeTableOpen,
            setCubeHover,
            setChartTooltip,
            containerSize,
            brushRect,
            lassoPoints,
            crosshairPos,
            sampleRows,
            footerBandPx,
            rulerPins,
            setRulerPins,
            pinnedTooltips,
            setPinnedTooltips,
            scatterViewMoved,
            scatterView,
            cartesianXViewMoved,
            setCartesianXView,
            facetPage,
            setFacetPage,
            cartesianInteractions,
            cartesianPlotRef,
            getEffectiveScatterBounds,
            chartAnnotations,
            arrangementPreview,
            setArrangementPreview,
            arrangeReady,
            arrangementLayout,
            commitArrangement,
            chartFrameMax,
            showMarginals,
            readoutsObscured,
            tooltipPresentation,
            hoverTip,
            tooltipLink,
            hoverRef,
            stickyTooltip,
            setScatterTooltip,
            setHoveredRowIndex,
            appSettings,
            chartDevice,
            sampleHonestyLabel,
            aggregationHint,
            setTooltipLink,
            gpuReady,
            forceCanvasCapture,
            hasSmartOverlays: !!hasSmartOverlays,
          } satisfies ChartViewRuntime
        }
      />

    </div>
  );
}
