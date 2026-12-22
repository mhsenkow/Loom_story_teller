"use client";

/**
 * Chart panel tab composer: Zustand wiring, section navigation, and Encoding / Visual / lazy Analyze bodies.
 */

import EmptyState from "../EmptyState";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useChartTheme } from "@/components/useChartTheme";
import { resolveThemeChartStyle } from "@/lib/themeChartStyle";
import { lazy, Suspense, useState, useCallback, useMemo, useEffect, type DragEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLoomStore, type ChartVisualOverrides } from "@/lib/store";
import { ChartEditToolbar } from "@/components/ChartEditToolbar";
import { chartDefinition } from "@/lib/chartDefinitions";
import {
  createChartRec,
  fitEncodingToKind,
  PART_TO_WHOLE_KINDS,
  getRandomEncoding,
  applyEncodingLocks,
  chartKindDataSupport,
  tryBuildRandomChartRec,
  randomEncodingToExtra,
  type ChartKind,
  type ChartRecommendation,
  type YAggregateOption,
  type EncodingShuffleLocks,
} from "@/lib/recommendations";
import {
  formatChartAggregationSummary,
  chartCapabilities,
  chartSupportsTrailId,
  defaultYAggregate,
  encodingChannelLabels,
  encodingDropAllowed,
  encodingPanelHints,
  encodingKindBlurb,
  type ChartLayoutDirection,
  type ChartYScaleOption,
} from "@/lib/chartSupport";
import { yFieldSupportsLogScale } from "@/lib/recs/columns";
import { semanticEmojiMap } from "@/lib/discoverMarkers";
import { chromeDomId, chromeSectionFor, type ChartChromeTarget } from "@/lib/chartChromeLink";
import { TOP_N_OPTIONS, clampTopN } from "@/lib/chartFacets";
import { clampGroupInto } from "@/lib/channelGroups";
import {
  chartTimeRangeOptions,
  pickDefaultTimeField,
  temporalColumnNames,
  timeColumnSpanMs,
  type ChartTimeRange,
} from "@/lib/chartTime";
import { isNumericColumnType } from "@/lib/dataCubeSchema";
import { chartKindLabel } from "@/lib/chartKindSearch";
import { formatVegaSpecJson } from "@/lib/vegaSpecDisplay";
import { type VisualShuffleSection } from "@/lib/lookSystem";
import { resolveChartFontFamily } from "@/lib/fontCatalog";
import { DRAG_TYPE_COLUMN, type EncodingOption } from "./chartPanel/chartPanelControls";
import ChartPanelEncoding from "./chartPanel/ChartPanelEncoding";
import ChartPanelVisual from "./chartPanel/ChartPanelVisual";
import {
  CHART_SECTIONS,
  ChartPanelLazyFallback,
  SHUFFLE_LOCK_LABEL,
} from "./chartPanel/chartPanelShell";
import { isGeoMapKind } from "@/lib/geoMapsRec";
import { isGpuSceneKind } from "@/lib/gpuScenesRec";
import { auditChartDesign } from "@/lib/chartAudit";

export { ChartPanelLazyFallback };

const AnalyzeSection = lazy(() => import("./SmartTab"));
const OverlaysSection = lazy(() => import("./OverlaysTab"));

export default function ChartPanelTab() {
  const {
    activeChart,
    vegaSpec,
    sampleRows,
    columnStats,
    chartVisualOverrides,
    setChartVisualOverrides,
    editChartVisualOverrides,
    setActiveChart,
    editActiveChart,
    selectedFile,
    aiSuggestionReason,
    chartAnnotations,
    addChartAnnotation,
    removeChartAnnotation,
    barStackMode,
    setBarStackMode,
    connectScatterTrail,
    setConnectScatterTrail,
    showMarginals,
    setShowMarginals,
    customRefLines,
    addCustomRefLine,
    removeCustomRefLine,
    setPromptDialog,
    setToast,
    appSettings,
    chartPanelSection,
    setChartPanelSection,
    chartChromeFocus,
    setChartChromeFocus,
    pushChartEditUndo,
    lockedColorField,
    setLockedColorField,
    encodingLocks,
    setEncodingLocks,
    visualLocks,
    setVisualLocks,
  } = useLoomStore(
    useShallow((s) => ({
      activeChart: s.activeChart,
      vegaSpec: s.vegaSpec,
      sampleRows: s.sampleRows,
      columnStats: s.columnStats,
      chartVisualOverrides: s.chartVisualOverrides,
      setChartVisualOverrides: s.setChartVisualOverrides,
      editChartVisualOverrides: s.editChartVisualOverrides,
      setActiveChart: s.setActiveChart,
      editActiveChart: s.editActiveChart,
      selectedFile: s.selectedFile,
      aiSuggestionReason: s.aiSuggestionReason,
      chartAnnotations: s.chartAnnotations,
      addChartAnnotation: s.addChartAnnotation,
      removeChartAnnotation: s.removeChartAnnotation,
      barStackMode: s.barStackMode,
      setBarStackMode: s.setBarStackMode,
      connectScatterTrail: s.connectScatterTrail,
      setConnectScatterTrail: s.setConnectScatterTrail,
      showMarginals: s.showMarginals,
      setShowMarginals: s.setShowMarginals,
      customRefLines: s.customRefLines,
      addCustomRefLine: s.addCustomRefLine,
      removeCustomRefLine: s.removeCustomRefLine,
      setPromptDialog: s.setPromptDialog,
      setToast: s.setToast,
      appSettings: s.appSettings,
      chartPanelSection: s.chartPanelSection,
      setChartPanelSection: s.setChartPanelSection,
      chartChromeFocus: s.chartChromeFocus,
      setChartChromeFocus: s.setChartChromeFocus,
      pushChartEditUndo: s.pushChartEditUndo,
      lockedColorField: s.lockedColorField,
      setLockedColorField: s.setLockedColorField,
      encodingLocks: s.encodingLocks,
      setEncodingLocks: s.setEncodingLocks,
      visualLocks: s.visualLocks,
      setVisualLocks: s.setVisualLocks,
    })),
  );
  const previewTitle = useLoomStore((s) => s.activeChart ? s.chartTitleOverrides[s.activeChart.id] ?? s.activeChart.title : "Your chart title");
  const effectiveTheme = useChartTheme();
  const inheritedStyle = resolveThemeChartStyle(effectiveTheme);
  const previewFont = resolveChartFontFamily(chartVisualOverrides.fontFamily, appSettings.font, appSettings.faces);
  const [specExpanded, setSpecExpanded] = useState(true);
  const [specCopyOk, setSpecCopyOk] = useState(false);
  const [dragOverSlot, setDragOverSlot] = useState<"x" | "y" | "color" | "size" | "z" | null>(null);
  const [activeChartOpen, setActiveChartOpen] = useState(true);

  const focusChromeFromPanel = useCallback(
    (target: ChartChromeTarget) => {
      setChartChromeFocus({ section: chromeSectionFor(target), target, source: "panel" });
    },
    [setChartChromeFocus],
  );
  const clearChromeFromPanel = useCallback(() => {
    const cur = useLoomStore.getState().chartChromeFocus;
    if (cur?.source === "panel") setChartChromeFocus(null);
  }, [setChartChromeFocus]);

  const [vegaOpen, setVegaOpen] = useState(false);
  const [chartWhyOpen, setChartWhyOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(true);
  const [refLineOpen, setRefLineOpen] = useState(false);
  const [refLineAxis, setRefLineAxis] = useState<"y" | "x">("y");
  const [refLineValue, setRefLineValue] = useState("");
  const [refLineLabel, setRefLineLabel] = useState("");
  const [moreChannelsOpen, setMoreChannelsOpen] = useState(() =>
    Boolean(
      activeChart?.sizeField ||
        activeChart?.glowField ||
        activeChart?.outlineField ||
        activeChart?.opacityField ||
        activeChart?.shapeField ||
        activeChart?.emojiField,
    ),
  );
  const [visualSections, setVisualSections] = useState<Record<string, boolean>>({});

  // Open visual sections for the active kind; design stays expanded when the kind changes.
  useEffect(() => {
    const kind = activeChart?.kind;
    if (!kind) return;
    const def = chartDefinition(kind);
    const ids = new Set<string>(def.inspector.visualSections.map((s) => s.id));
    setVisualSections((prev) => {
      const pruned = Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id)));
      const next = { ...pruned };
      for (const section of def.inspector.visualSections) {
        if (!(section.id in next)) {
          next[section.id] = section.defaultOpen;
        }
      }
      if (def.inspector.visualSections.some((s) => s.id === "design")) {
        next.design = true;
      }
      return next;
    });
  }, [activeChart]);

  // Chart click on an axis / title → switch tab and scroll the matching control into view.
  // Hover only outlines the chart; it does not open or scroll the panel.
  useEffect(() => {
    if (!chartChromeFocus || chartChromeFocus.source !== "chart") return;
    const sections: Partial<Record<ChartChromeTarget, string>> = { color: "color", marks: "look", axes: "look", grid: "axes", title: "look", legend: "layout" };
    const section = sections[chartChromeFocus.target];
    if (section) setVisualSections((prev) => ({ ...prev, [section]: true }));
    const t = window.setTimeout(() => {
      document.getElementById(chromeDomId(chartChromeFocus.target))?.scrollIntoView({ block: "nearest", behavior: appSettings.reducedMotion ? "auto" : "smooth" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [chartChromeFocus, appSettings.reducedMotion]);
  const [lazySectionsMounted, setLazySectionsMounted] = useState(() => new Set<string>());

  useEffect(() => {
    setLazySectionsMounted((prev) => {
      if (prev.has(chartPanelSection)) return prev;
      const next = new Set(prev);
      next.add(chartPanelSection);
      return next;
    });
  }, [chartPanelSection]);

  const toggleEncodingLock = useCallback((key: keyof EncodingShuffleLocks) => {
    const nextOn = !encodingLocks[key];
    setEncodingLocks((prev) => ({ ...prev, [key]: nextOn }));
    if (key === "color") {
      setLockedColorField(nextOn ? (activeChart?.colorField ?? null) : null);
    }
  }, [encodingLocks, setEncodingLocks, setLockedColorField, activeChart?.colorField]);

  const toggleVisualLock = useCallback((key: VisualShuffleSection) => {
    setVisualLocks((prev) => ({ ...prev, [key]: !prev[key] }));
  }, [setVisualLocks]);

  const tableName = selectedFile?.name?.replace(/\.\w+$/, "") ?? "";

  const extraFromChart = useCallback(
    () => ({
      sizeField: activeChart?.sizeField ?? null,
      zField: activeChart?.zField ?? null,
      timeField: activeChart?.timeField ?? null,
      trailId: activeChart?.trailId ?? null,
      rowField: activeChart?.rowField ?? null,
      glowField: activeChart?.glowField ?? null,
      outlineField: activeChart?.outlineField ?? null,
      opacityField: activeChart?.opacityField ?? null,
      shapeField: activeChart?.shapeField ?? null,
      emojiField: activeChart?.emojiField ?? null,
      emojiMap: activeChart?.emojiMap,
      yAggregate: activeChart?.yAggregate ?? null,
      topN: activeChart?.topN ?? null,
      groupInto: activeChart?.groupInto ?? null,
      y2Field: activeChart?.y2Field ?? null,
      comparePrevious: activeChart?.comparePrevious ?? null,
      compareMode: activeChart?.compareMode ?? null,
      rollingWindow: activeChart?.rollingWindow ?? null,
      yScale: activeChart?.yScale ?? null,
      seriesNormalize: activeChart?.seriesNormalize ?? null,
      normalizeBaseKey: activeChart?.normalizeBaseKey ?? null,
      corrMethod: activeChart?.corrMethod ?? null,
      residualOverlay: activeChart?.residualOverlay ?? null,
      anomalyHighlight: activeChart?.anomalyHighlight ?? null,
      bumpMode: activeChart?.bumpMode ?? null,
      wordCloudMode: activeChart?.wordCloudMode ?? null,
      pyramidScaleMode: activeChart?.pyramidScaleMode ?? null,
      deltaDisplay: activeChart?.deltaDisplay ?? null,
      timeWindowField: activeChart?.timeWindowField ?? null,
      timeWindow: activeChart?.timeWindow ?? null,
      tooltipFields: activeChart?.tooltipFields,
      tooltipKeyField: activeChart?.tooltipKeyField ?? null,
      layoutDirection: activeChart?.layoutDirection ?? null,
      sortOrder: activeChart?.sortOrder ?? null,
      barStackMode,
    }),
    [
      activeChart?.sizeField,
      activeChart?.zField,
      activeChart?.timeField,
      activeChart?.trailId,
      activeChart?.rowField,
      activeChart?.glowField,
      activeChart?.outlineField,
      activeChart?.opacityField,
      activeChart?.shapeField,
      activeChart?.emojiField,
      activeChart?.yAggregate,
      activeChart?.emojiMap,
      activeChart?.topN,
      activeChart?.groupInto,
      activeChart?.y2Field,
      activeChart?.comparePrevious,
      activeChart?.compareMode,
      activeChart?.rollingWindow,
      activeChart?.yScale,
      activeChart?.seriesNormalize,
      activeChart?.normalizeBaseKey,
      activeChart?.corrMethod,
      activeChart?.residualOverlay,
      activeChart?.anomalyHighlight,
      activeChart?.bumpMode,
      activeChart?.wordCloudMode,
      activeChart?.pyramidScaleMode,
      activeChart?.deltaDisplay,
      activeChart?.timeWindowField,
      activeChart?.timeWindow,
      activeChart?.tooltipFields,
      activeChart?.tooltipKeyField,
      activeChart?.layoutDirection,
      activeChart?.sortOrder,
      barStackMode,
    ],
  );

  const commitRec = useCallback(
    (rec: NonNullable<ReturnType<typeof createChartRec>>, toastMsg?: string) => {
      editActiveChart(rec);
      if (toastMsg) setToast(toastMsg, { undo: true });
    },
    [editActiveChart, setToast],
  );

  const handleDragEnter = useCallback((slot: "x" | "y" | "color" | "size" | "z") => () => setDragOverSlot(slot), []);
  const handleDragOver = useCallback((slot: "x" | "y" | "color" | "size" | "z") => (e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDragOverSlot(slot);
  }, []);
  const handleDragLeave = useCallback(() => setDragOverSlot(null), []);

  const updateOverride = useCallback(
    (key: keyof ChartVisualOverrides, value: number | string | boolean | undefined) => {
      editChartVisualOverrides({ [key]: value }, typeof value === "number" ? key : undefined);
    },
    [editChartVisualOverrides],
  );

  const handleCopySpec = useCallback(() => {
    if (!vegaSpec) return;
    const json = JSON.stringify(vegaSpec, null, 2);
    navigator.clipboard.writeText(json).then(() => {
      setSpecCopyOk(true);
      setTimeout(() => setSpecCopyOk(false), 1500);
    });
  }, [vegaSpec]);

  const applyEncoding = useCallback(
    (slot: "x" | "y" | "color", colName: string): boolean => {
      if (!activeChart || columnStats.length === 0) return false;
      const resolved =
        colName === "" || colName === "__none__"
          ? null
          : colName;
      if (resolved) {
        const col = columnStats.find((c) => c.name === resolved);
        const gate = encodingDropAllowed(activeChart.kind, slot, col);
        if (!gate.ok) {
          setToast(gate.reason);
          return false;
        }
      }
      const newX = slot === "x" ? (resolved ?? activeChart.xField) : activeChart.xField;
      const newY = slot === "y" ? resolved : activeChart.yField;
      const newColor = slot === "color" ? resolved : activeChart.colorField;
      if (slot === "x" && !resolved) return false;
      const extra = extraFromChart();
      if (slot === "color" && (activeChart.kind === "heatmap" || activeChart.kind === "hexbin") && !activeChart.colorField && newColor) extra.yAggregate = "mean";
      const rec = createChartRec(activeChart.kind, columnStats, newX, newY, newColor, tableName, extra);
      if (!rec) return false;
      commitRec(rec);
      return true;
    },
    [activeChart, columnStats, tableName, extraFromChart, setToast, commitRec],
  );

  const applyEncodingExtra = useCallback(
    (slot: "size" | "z" | "row" | "glow" | "outline" | "opacity" | "shape" | "emoji" | "y2", colName: string): boolean => {
      if (!activeChart || columnStats.length === 0) return false;
      const sizeField = slot === "size" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.sizeField ?? null);
      const zField = slot === "z" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.zField ?? null);
      const rowField = slot === "row" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.rowField ?? null);
      const glowField = slot === "glow" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.glowField ?? null);
      const outlineField = slot === "outline" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.outlineField ?? null);
      const opacityField = slot === "opacity" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.opacityField ?? null);
      const selectedSymbol = colName === "__none__" || colName === "" ? null : colName;
      const shapeField = slot === "shape" ? selectedSymbol : slot === "emoji" && selectedSymbol ? null : (activeChart.shapeField ?? null);
      const emojiField = slot === "emoji" ? selectedSymbol : slot === "shape" && selectedSymbol ? null : (activeChart.emojiField ?? null);
      const y2Field = slot === "y2" ? (colName === "__none__" || colName === "" ? null : colName) : (activeChart.y2Field ?? null);
      // Dual-measure kinds need two distinct numeric ends
      if (
        slot === "size" &&
        sizeField &&
        sizeField === activeChart.yField &&
        (activeChart.kind === "dumbbell" || activeChart.kind === "pyramid" || activeChart.kind === "slope")
      ) {
        setToast("Pick a different column for the second measure");
        return false;
      }
      if (slot === "size" && sizeField) {
        const gate = encodingDropAllowed(activeChart.kind, "size", columnStats.find((c) => c.name === sizeField));
        if (!gate.ok) {
          setToast(gate.reason);
          return false;
        }
      }
      if (slot === "z" && zField) {
        const gate = encodingDropAllowed(activeChart.kind, "z", columnStats.find((c) => c.name === zField));
        if (!gate.ok) {
          setToast(gate.reason);
          return false;
        }
      }
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        {
          ...extraFromChart(),
          sizeField,
          zField,
          rowField,
          glowField,
          outlineField,
          opacityField,
          shapeField: emojiField ? null : shapeField,
          emojiField: shapeField ? null : emojiField,
          emojiMap:
            !emojiField || shapeField
              ? null
              : activeChart.emojiMap?.field === emojiField
                ? activeChart.emojiMap
                : semanticEmojiMap(emojiField) ?? null,
          y2Field,
        },
      );
      if (!rec) return false;
      commitRec(rec);
      return true;
    },
    [activeChart, columnStats, tableName, extraFromChart, setToast, commitRec],
  );

  const handleDrop = useCallback(
    (slot: "x" | "y" | "color" | "size" | "z") => (e: DragEvent) => {
      e.preventDefault();
      setDragOverSlot(null);
      const colName = e.dataTransfer.getData(DRAG_TYPE_COLUMN) || e.dataTransfer.getData("text/plain");
      if (!colName || !activeChart || columnStats.length === 0) return;
      const col = columnStats.find((c) => c.name === colName);
      const gate = encodingDropAllowed(activeChart.kind, slot, col);
      if (!gate.ok) {
        setToast(gate.reason);
        return;
      }
      if (slot === "size" || slot === "z") {
        if (!applyEncodingExtra(slot, colName)) return;
        const labels = encodingChannelLabels(activeChart.kind);
        const slotLabel =
          slot === "size" ? labels.size : activeChart.kind === "dataCube" ? "Depth" : "Z";
        setToast(`Mapped ${colName} → ${slotLabel}`, { undo: true });
        return;
      }
      if (applyEncoding(slot, colName)) {
        const labels = encodingChannelLabels(activeChart.kind);
        const slotLabel = slot === "x" ? labels.x : slot === "y" ? labels.y : labels.color;
        setToast(`Mapped ${colName} → ${slotLabel}`, { undo: true });
      }
    },
    [activeChart, columnStats, setToast, applyEncoding, applyEncodingExtra],
  );

  const applySplitMode = useCallback(
    (mode: "color" | "facet" | "both") => {
      if (!activeChart || columnStats.length === 0) return;
      const splitField = activeChart.colorField ?? activeChart.rowField;
      if (!splitField) return;
      let colorField: string | null = activeChart.colorField;
      let rowField: string | null = activeChart.rowField ?? null;
      if (mode === "color") {
        colorField = splitField;
        rowField = null;
      } else if (mode === "facet") {
        colorField = null;
        rowField = splitField;
      } else {
        colorField = splitField;
        rowField = splitField;
      }
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        colorField,
        tableName,
        { ...extraFromChart(), rowField },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyGroupInto = useCallback(
    (n: number | null) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), groupInto: clampGroupInto(n) },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyTopN = useCallback(
    (n: number) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), topN: clampTopN(n) },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyTrailId = useCallback(
    (colName: string | null) => {
      if (!activeChart || columnStats.length === 0) return;
      const trailId = colName === "" || colName === "__none__" ? null : colName;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), trailId },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyComparePrevious = useCallback(
    (on: boolean) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        {
          ...extraFromChart(),
          comparePrevious: on,
          compareMode: on ? (activeChart.compareMode && activeChart.compareMode !== "off" ? activeChart.compareMode : "half") : "off",
        },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyTimeWindow = useCallback(
    (next: { field?: string | null; range?: ChartTimeRange | null }) => {
      if (!activeChart || columnStats.length === 0) return;
      const field =
        next.field !== undefined
          ? next.field
          : (activeChart.timeWindowField ?? pickDefaultTimeField(columnStats, activeChart));
      let range = next.range !== undefined ? next.range : (activeChart.timeWindow ?? "all");
      if (!field) range = "all";
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        {
          ...extraFromChart(),
          timeWindowField: field,
          timeWindow: range && range !== "all" ? range : null,
          ...(chartSupportsTrailId(activeChart.kind) ? { timeField: field ?? null } : {}),
        },
      );
      if (rec) commitRec(rec);
      // Shared cohort — Explorer + Chart ViewCohortBar stay in sync
      useLoomStore.getState().setViewTimeWindow(
        field,
        (range && range !== "all" ? range : "all") as ChartTimeRange,
      );
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  /** Drop Encoding extras the target kind cannot render (stale Facet / Top N / Compare). */
  const extrasForKind = useCallback(
    (kind: ChartKind, base: ReturnType<typeof extraFromChart>) => {
      const caps = chartCapabilities(kind);
      return {
        ...base,
        rowField: caps.facetRow ? base.rowField : null,
        topN: caps.topN ? base.topN : null,
        groupInto: caps.groupChannels ? base.groupInto : null,
        y2Field: caps.compareY ? base.y2Field : null,
        comparePrevious: caps.comparePrevious ? base.comparePrevious : null,
        compareMode: caps.comparePrevious ? base.compareMode : null,
        deltaDisplay: caps.deltaDisplay ? base.deltaDisplay : null,
        // Pass null explicitly so bubble/dumbbell don't auto-fill on kind switch
        sizeField: caps.sizeChannel ? base.sizeField : null,
        zField: caps.zChannel ? base.zField : null,
        glowField: caps.glowOutline ? base.glowField : null,
        outlineField: caps.glowOutline ? base.outlineField : null,
        opacityField: caps.opacityChannel ? base.opacityField : null,
        shapeField: caps.symbolChannel ? base.shapeField : null,
        emojiField: caps.symbolChannel ? base.emojiField : null,
        layoutDirection: caps.layoutDirection ? base.layoutDirection : null,
        yScale: caps.yScale ? base.yScale : null,
        rollingWindow: caps.rollingWindow ? base.rollingWindow : null,
        seriesNormalize: caps.seriesNormalize ? base.seriesNormalize : null,
        residualOverlay: caps.residualOverlay ? base.residualOverlay : null,
        anomalyHighlight: caps.anomalyHighlight ? base.anomalyHighlight : null,
        bumpMode: caps.bumpMode ? base.bumpMode : null,
        wordCloudMode: caps.wordCloudMode ? base.wordCloudMode : null,
        pyramidScaleMode: caps.pyramidScaleMode ? base.pyramidScaleMode : null,
        corrMethod: kind === "corrMatrix" ? base.corrMethod : null,
        timeWindowField: caps.xChannel ? base.timeWindowField : null,
        timeWindow: caps.xChannel ? base.timeWindow : null,
        trailId: isGeoMapKind(kind) || isGpuSceneKind(kind) ? base.trailId : null,
        tooltipFields: caps.tooltipHover ? base.tooltipFields : undefined,
        tooltipKeyField: caps.tooltipHover ? base.tooltipKeyField : null,
        // Slices of averages / maxima don't add up to a whole — part-to-whole kinds sum
        yAggregate:
          PART_TO_WHOLE_KINDS.has(kind) && base.yAggregate && base.yAggregate !== "sum" && base.yAggregate !== "count"
            ? null
            : base.yAggregate,
      };
    },
    [],
  );

  const patchChartExtra = useCallback(
    (patch: Parameters<typeof createChartRec>[6]) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), ...patch },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyLayoutDirection = useCallback(
    (dir: ChartLayoutDirection) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), layoutDirection: dir === "auto" ? null : dir },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyYScale = useCallback(
    (scale: ChartYScaleOption) => {
      if (!activeChart || columnStats.length === 0) return;
      if (scale === "log" && !yFieldSupportsLogScale(activeChart.yField, columnStats)) {
        setToast("Log needs positive values — try Symlog");
        return;
      }
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), yScale: scale === "linear" ? null : scale },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec, setToast],
  );

  /** The chart a switch to `kind` builds: fitted encoding, then random retries when it can't. */
  const buildRecForKind = useCallback(
    (kind: ChartKind): ChartRecommendation | null => {
      if (!activeChart || columnStats.length === 0) return null;
      const lockedColorField = useLoomStore.getState().lockedColorField;
      const fit = fitEncodingToKind(kind, columnStats, activeChart, { lockedColorField });
      const sanitized = extrasForKind(kind, extraFromChart());
      let rec = createChartRec(kind, columnStats, fit.xField, fit.yField, fit.colorField, tableName, sanitized);
      if (!rec) {
        for (let i = 0; i < 24; i++) {
          const enc = getRandomEncoding(columnStats, kind);
          if (!enc) break;
          const extra: Parameters<typeof createChartRec>[6] = {
            ...sanitized,
            ...randomEncodingToExtra(enc),
          };
          // Re-sanitize after random extras (which may set facet/topN/compare).
          const cleaned = extrasForKind(kind, { ...extraFromChart(), ...extra });
          rec = createChartRec(kind, columnStats, enc.xField, enc.yField, enc.colorField, tableName, cleaned);
          if (rec) break;
        }
      }
      return rec;
    },
    [activeChart, columnStats, tableName, extraFromChart, extrasForKind],
  );

  const applyChartType = useCallback(
    (kind: ChartKind, prebuilt?: ChartRecommendation | null) => {
      const rec = prebuilt ?? buildRecForKind(kind);
      if (rec) commitRec(rec);
      else setToast(`Can’t build a ${kind} chart from these columns`);
    },
    [buildRecForKind, setToast, commitRec],
  );

  const kindSupport = useCallback((kind: ChartKind) => chartKindDataSupport(columnStats, kind), [columnStats]);

  /** Gallery tile preview — the gallery hands the same chart back on pick. */
  const kindPreview = buildRecForKind;

  const applyYAggregate = useCallback(
    (agg: YAggregateOption) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), yAggregate: agg },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyTooltipFields = useCallback(
    (fields: string[]) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), tooltipFields: fields.length > 0 ? fields : undefined },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const applyTooltipKeyField = useCallback(
    (col: string | null) => {
      if (!activeChart || columnStats.length === 0) return;
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        activeChart.xField,
        activeChart.yField,
        activeChart.colorField,
        tableName,
        { ...extraFromChart(), tooltipKeyField: col === null ? undefined : col },
      );
      if (rec) commitRec(rec);
    },
    [activeChart, columnStats, tableName, extraFromChart, commitRec],
  );

  const handleRandomize = useCallback(() => {
    if (columnStats.length === 0) return;
    const keep = activeChart
      ? {
          kind: activeChart.kind,
          xField: activeChart.xField,
          yField: activeChart.yField,
          colorField: activeChart.colorField,
          sizeField: activeChart.sizeField ?? null,
          zField: activeChart.zField ?? null,
        }
      : undefined;
    const rec = tryBuildRandomChartRec(columnStats, tableName, { locks: encodingLocks, keep });
    if (rec) {
      const locked = Object.entries(encodingLocks)
        .filter(([, v]) => v)
        .map(([k]) => SHUFFLE_LOCK_LABEL[k as keyof EncodingShuffleLocks] ?? k);
      const kindLabel = chartKindLabel(rec.kind);
      commitRec(
        rec,
        locked.length
          ? `Random · ${kindLabel} (kept ${locked.join(", ")})`
          : `Random · ${kindLabel}`,
      );
    } else {
      setToast("Couldn’t build a random chart — try Dive to slice rows or Query for SQL");
    }
  }, [columnStats, tableName, setToast, encodingLocks, activeChart, commitRec]);

  const handleRandomizeEncoding = useCallback(() => {
    if (columnStats.length === 0 || !activeChart) return;
    if (!chartKindDataSupport(columnStats, activeChart.kind).ok) {
      setToast(`This table can’t support ${chartKindLabel(activeChart.kind)} — pick another type`);
      return;
    }
    const keep = {
      xField: activeChart.xField,
      yField: activeChart.yField,
      colorField: activeChart.colorField,
      sizeField: activeChart.sizeField ?? null,
      zField: activeChart.zField ?? null,
    };
    for (let i = 0; i < 48; i++) {
      const drawn = getRandomEncoding(columnStats, activeChart.kind);
      if (!drawn) continue;
      const enc = applyEncodingLocks(drawn, encodingLocks, keep);
      const extra: Parameters<typeof createChartRec>[6] = {
        ...extraFromChart(),
        ...randomEncodingToExtra(enc),
      };
      const rec = createChartRec(
        activeChart.kind,
        columnStats,
        enc.xField,
        enc.yField,
        enc.colorField,
        tableName,
        extra,
      );
      if (rec) {
        const bits = [
          rec.xField,
          rec.yField,
          encodingLocks.color ? null : rec.colorField,
          rec.rowField ? `split by ${rec.rowField}` : null,
          rec.topN ? `top ${rec.topN}` : null,
          rec.y2Field ? `vs ${rec.y2Field}` : null,
          rec.comparePrevious ? "vs earlier" : null,
          rec.rollingWindow ? `${rec.rollingWindow}-pt average` : null,
          rec.seriesNormalize === "index100" ? "index 100" : rec.seriesNormalize === "zscore" ? "z-score" : null,
          rec.yScale && rec.yScale !== "linear" ? `${rec.yScale} Y` : null,
          rec.residualOverlay ? "residuals" : null,
          rec.anomalyHighlight ? "anomalies" : null,
          rec.bumpMode === "delta" ? "Δ rank" : null,
          rec.wordCloudMode === "compare" ? "compare clouds" : rec.wordCloudMode === "grid" ? "cloud grid" : null,
          rec.kind === "pyramid" && rec.pyramidScaleMode === "shared"
            ? "same scale"
            : rec.kind === "pyramid" && rec.pyramidScaleMode === "independent"
              ? "separate scales"
              : null,
          rec.deltaDisplay === "diff" ? "Δ" : rec.deltaDisplay === "pct" ? "%" : null,
        ].filter(Boolean);
        commitRec(rec, `Shuffled · ${bits.join(" × ")}`);
        return;
      }
    }
    setToast("Couldn’t shuffle fields for this chart type");
  }, [columnStats, tableName, activeChart, extraFromChart, setToast, encodingLocks, commitRec]);

  const toggleChannelInvert = useCallback((key: "size" | "color" | "opacity" | "glow" | "outline" | "z") => {
    if (!activeChart) return;
    const cur = { ...(activeChart.channelInvert ?? {}) };
    if (cur[key]) delete cur[key];
    else cur[key] = true;
    pushChartEditUndo();
    setActiveChart({ ...activeChart, channelInvert: Object.keys(cur).length ? cur : null });
  }, [activeChart, pushChartEditUndo, setActiveChart]);

  const specJson = useMemo(
    () => (vegaOpen && activeChart && vegaSpec ? formatVegaSpecJson(vegaSpec) : "{}"),
    [vegaOpen, vegaSpec, activeChart],
  );

  const auditIssues = useMemo(
    () => (activeChart ? auditChartDesign(activeChart, columnStats, chartVisualOverrides, effectiveTheme) : []),
    [activeChart, columnStats, chartVisualOverrides, effectiveTheme],
  );

  if (!activeChart) {
    return (
      <EmptyState title="No chart selected">Pick a suggestion from the Chart view to start shaping your data.</EmptyState>
    );
  }
  const rowCount = sampleRows?.rows.length ?? 0;
  const totalRows = sampleRows?.total_rows ?? rowCount;
  const aggSummary = formatChartAggregationSummary(activeChart);
  const definition = chartDefinition(activeChart.kind);
  const caps = definition.capabilities;
  const channelLabels = encodingChannelLabels(activeChart.kind);
  const showX = caps.xChannel;
  const showY = caps.yChannel;
  const showColor = caps.colorChannel;
  const showSize = caps.sizeChannel;
  const showZ = caps.zChannel;
  const sizeInPrimary = definition.channels.size.primary;
  const kindBlurb = encodingKindBlurb(activeChart.kind);
  const isDataCube = activeChart.kind === "dataCube";
  const zChannelLabel = definition.channels.z.label;
  const cubeAggregate: YAggregateOption = activeChart.sizeField ? (activeChart.yAggregate ?? "sum") : "count";
  const showAggregate = caps.aggregate;
  const isHeat = activeChart.kind === "heatmap" || activeChart.kind === "hexbin";
  const aggregateField = isHeat ? activeChart.colorField : activeChart.yField;
  const effectiveAggregate: YAggregateOption = !aggregateField
    ? "count"
    : (activeChart.yAggregate ?? defaultYAggregate(activeChart.kind));
  const showRow = caps.facetRow;
  const showTopN = caps.topN;
  const groupIntoValue = clampGroupInto(activeChart.groupInto);
  const groupFieldNote = (() => {
    if (!caps.groupChannels) return null;
    const names = [
      caps.colorChannel && activeChart.kind !== "heatmap" && activeChart.kind !== "hexbin" ? activeChart.colorField : null,
      activeChart.shapeField,
    ].filter((name): name is string => !!name);
    const crowded = [...new Set(names)]
      .map((name) => ({ name, n: columnStats.find((c) => c.name === name)?.distinct_count ?? 0 }))
      .filter((g) => g.n > (groupIntoValue ?? 12));
    if (crowded.length === 0) return null;
    return crowded.map((g) => `${g.name} has ${g.n} values`).join(" · ");
  })();
  const showCompareY = caps.compareY;
  const showMarkPoints = caps.markPoints;
  const showSymbolEnc = caps.symbolChannel;
  const showOpacityEnc = caps.opacityChannel;
  const showGlowOutline = caps.glowOutline;
  const splitField = activeChart.colorField ?? activeChart.rowField ?? null;
  /** Split chips only make sense when Color and Facet share (or could share) one field. */
  const splitCompatible =
    !!splitField &&
    (!activeChart.colorField ||
      !activeChart.rowField ||
      activeChart.colorField === activeChart.rowField);
  const splitMode: "color" | "facet" | "both" | null = !splitCompatible
    ? null
    : activeChart.colorField && activeChart.rowField
      ? "both"
      : activeChart.rowField
        ? "facet"
        : "color";
  const numericCols = columnStats.filter((c) => isNumericColumnType(c.data_type ?? ""));
  const nominalForRow = columnStats.filter((c) => {
    if (numericCols.some((n) => n.name === c.name)) return false;
    const d = c.distinct_count ?? 0;
    if (d < 2 || d > 30) return false;
    // Don't facet by the same field already on X or Y
    if (c.name === activeChart.xField || c.name === activeChart.yField) return false;
    return true;
  });

  const colType = (name: string) => columnStats.find((c) => c.name === name)?.data_type ?? "";
  const timeColNames = temporalColumnNames(columnStats);
  const timeFieldActive = activeChart.timeWindowField ?? pickDefaultTimeField(columnStats, activeChart);
  const timeIdx = sampleRows && timeFieldActive ? sampleRows.columns.indexOf(timeFieldActive) : -1;
  const timeSpanMs =
    sampleRows && timeIdx >= 0 ? timeColumnSpanMs(sampleRows.rows, timeIdx) : 0;
  const timeRangeChoices = chartTimeRangeOptions(timeSpanMs);
  const timeWindowActive = activeChart.timeWindow ?? "all";
  const allColOptions: EncodingOption[] = columnStats.map((c) => ({
    value: c.name,
    label: c.name,
    type: c.data_type,
  }));
  const numericOptions: EncodingOption[] = numericCols.map((c) => ({
    value: c.name,
    label: c.name,
    type: c.data_type,
  }));
  const rowOptions: EncodingOption[] = nominalForRow.map((c) => ({
    value: c.name,
    label: c.name,
    type: c.data_type,
  }));
  /** Disable columns that encodingDropAllowed would reject for this slot. */
  const gateOptions = (slot: "x" | "y" | "color" | "size" | "z", opts: EncodingOption[]): EncodingOption[] =>
    opts.map((o) => {
      const gate = encodingDropAllowed(
        activeChart.kind,
        slot,
        columnStats.find((c) => c.name === o.value),
      );
      if (gate.ok) return o;
      return { ...o, disabled: true, label: `${o.label} · skip` };
    });
  const xColOptions = gateOptions("x", allColOptions);
  const yColOptions = gateOptions("y", allColOptions);
  const sizeColOptions = gateOptions("size", activeChart.kind === "connectedScatter" || !numericOptions.length ? allColOptions : numericOptions);
  const zColOptions = gateOptions("z", isDataCube ? allColOptions : numericOptions);
  const tooltipSelectedCount = activeChart.tooltipFields?.length ?? 0;
  const extraChannelCount = [
    showMarkPoints && activeChart.sizeField,
    showGlowOutline && activeChart.glowField,
    showGlowOutline && activeChart.outlineField,
    showOpacityEnc && activeChart.opacityField,
    showSymbolEnc && activeChart.shapeField,
    showSymbolEnc && activeChart.emojiField,
  ].filter(Boolean).length;
  const panelHints = encodingPanelHints(activeChart, columnStats).filter((h) => {
    if (h.id === "y-skew-suggest-log") return caps.yScale;
    if (h.id === "compare-y-scale-mismatch") return caps.seriesNormalize || caps.compareY;
    if (h.id === "non-additive-sum") return caps.aggregate;
    if (h.id.startsWith("topn-")) return caps.topN;
    if (h.id === "color-high-cardinality") return caps.groupChannels;
    return true;
  });
  const showSeriesTools = definition.inspector.seriesTools;
  const xDistinct = columnStats.find((c) => c.name === activeChart.xField)?.distinct_count ?? 0;
  const topNChoices = TOP_N_OPTIONS.filter((opt) => xDistinct <= 0 || opt.value <= Math.max(xDistinct, 10));

  return (
    <div className="flex flex-col min-h-0">
      {/* Chart authoring sections share one sticky navigation strip. */}
      <div className="sticky top-0 z-10 bg-loom-surface">
      {(chartPanelSection === "encoding" || chartPanelSection === "visual") && <ChartEditToolbar />}
      {auditIssues.length > 0 && (
        <details className="border-b border-loom-border bg-loom-surface px-2.5 py-1.5 text-2xs">
          <summary className="cursor-pointer select-none flex items-center justify-between gap-2 text-loom-muted hover:text-loom-text">
            <span>Chart critique</span>
            <span className={`px-1.5 py-0.5 rounded font-medium tabular-nums ${auditIssues.some((i) => i.severity === "warn") ? "bg-loom-warning/20 text-loom-text" : "bg-loom-elevated text-loom-muted"}`}>
              {auditIssues.length} {auditIssues.length === 1 ? "note" : "notes"}
            </span>
          </summary>
          <ul className="mt-1.5 space-y-1.5 pb-1">
            {auditIssues.map((issue) => (
              <li key={issue.id} className="rounded border border-loom-border/60 bg-loom-elevated p-2 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-loom-text">{issue.title}</span>
                  {issue.fixPatch && issue.fixLabel && (
                    <button
                      type="button"
                      className="loom-btn-ghost text-2xs px-1.5 py-0.5 shrink-0 border border-loom-accent/40 text-loom-accent"
                      onClick={() => {
                        pushChartEditUndo();
                        if (issue.fixPatch?.chart) {
                          setActiveChart({ ...activeChart, ...issue.fixPatch.chart });
                        }
                        if (issue.fixPatch?.visual) {
                          editChartVisualOverrides({ ...chartVisualOverrides, ...issue.fixPatch.visual });
                        }
                        setToast(`Applied: ${issue.fixLabel}`);
                      }}
                    >
                      {issue.fixLabel}
                    </button>
                  )}
                </div>
                <p className="text-loom-muted leading-snug">{issue.detail}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div
        role="tablist"
        aria-label="Chart panel sections"
        className="loom-chart-section-tabs flex items-center gap-0.5 px-2 py-1.5 border-b border-loom-border bg-loom-surface shrink-0"
      >
        <div className="flex items-center gap-0.5 bg-loom-elevated rounded-md p-0.5 w-full">
          {CHART_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              role="tab"
              id={`chart-section-${sec.id}`}
              aria-controls={`chart-section-panel-${sec.id}`}
              aria-selected={chartPanelSection === sec.id}
              tabIndex={chartPanelSection === sec.id ? 0 : -1}
              onClick={() => setChartPanelSection(sec.id)}
              onKeyDown={(e) => {
                if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
                  e.preventDefault();
                  const index = CHART_SECTIONS.findIndex(s => s.id === sec.id);
                  const nextIndex = e.key === "Home" ? 0 : e.key === "End" ? CHART_SECTIONS.length - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + CHART_SECTIONS.length) % CHART_SECTIONS.length;
                  const next = CHART_SECTIONS[nextIndex].id;
                  setChartPanelSection(next);
                  queueMicrotask(() => document.getElementById(`chart-section-${next}`)?.focus());
                }
              }}
              className={`
                flex-1 min-w-0 h-8 inline-flex items-center justify-center gap-1 px-1.5 text-2xs font-medium rounded transition-colors
                ${chartPanelSection === sec.id
                  ? "bg-loom-surface text-loom-text shadow-sm border border-loom-border"
                  : "text-loom-muted hover:text-loom-text border border-transparent"}
              `}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={sec.path} /></svg>
              <span className="truncate">{sec.label}</span>
            </button>
          ))}
        </div>
      </div>
      </div>

      <div
        role="tabpanel"
        id="chart-section-panel-encoding"
        aria-labelledby="chart-section-encoding"
        hidden={chartPanelSection !== "encoding"}
        inert={chartPanelSection !== "encoding" ? true : undefined}
        className={`${chartPanelSection === "encoding" ? "flex" : "hidden"} flex-col gap-3 p-3`}
      >
        <ChartPanelEncoding
          activeChart={activeChart}
          definition={definition}
          caps={caps}
          columnStats={columnStats}
          sampleRows={sampleRows}
          vegaSpec={vegaSpec}
          columnStatsLength={columnStats.length}
          rowCount={rowCount}
          totalRows={totalRows}
          aggSummary={aggSummary}
          channelLabels={channelLabels}
          showX={showX}
          showY={showY}
          showColor={showColor}
          showSize={showSize}
          showZ={showZ}
          sizeInPrimary={sizeInPrimary}
          kindBlurb={kindBlurb}
          isDataCube={isDataCube}
          zChannelLabel={zChannelLabel}
          cubeAggregate={cubeAggregate}
          showAggregate={showAggregate}
          isHeat={isHeat}
          aggregateField={aggregateField}
          effectiveAggregate={effectiveAggregate}
          showRow={showRow}
          showTopN={showTopN}
          groupIntoValue={groupIntoValue}
          groupFieldNote={groupFieldNote}
          showCompareY={showCompareY}
          showMarkPoints={showMarkPoints}
          showSymbolEnc={showSymbolEnc}
          showOpacityEnc={showOpacityEnc}
          showGlowOutline={showGlowOutline}
          splitField={splitField}
          splitCompatible={splitCompatible}
          splitMode={splitMode}
          numericCols={numericCols}
          nominalForRow={nominalForRow}
          colType={colType}
          timeColNames={timeColNames}
          timeFieldActive={timeFieldActive}
          timeIdx={timeIdx}
          timeSpanMs={timeSpanMs}
          timeRangeChoices={timeRangeChoices}
          timeWindowActive={timeWindowActive}
          allColOptions={allColOptions}
          numericOptions={numericOptions}
          rowOptions={rowOptions}
          xColOptions={xColOptions}
          yColOptions={yColOptions}
          sizeColOptions={sizeColOptions}
          zColOptions={zColOptions}
          tooltipSelectedCount={tooltipSelectedCount}
          extraChannelCount={extraChannelCount}
          panelHints={panelHints}
          showSeriesTools={showSeriesTools}
          xDistinct={xDistinct}
          topNChoices={topNChoices}
          tableName={tableName}
          gateOptions={gateOptions}
          chartVisualOverrides={chartVisualOverrides}
          updateOverride={updateOverride}
          aiSuggestionReason={aiSuggestionReason}
          barStackMode={barStackMode}
          connectScatterTrail={connectScatterTrail}
          showMarginals={showMarginals}
          lockedColorField={lockedColorField}
          customRefLines={customRefLines}
          encodingLocks={encodingLocks}
          dragOverSlot={dragOverSlot}
          activeChartOpen={activeChartOpen}
          vegaOpen={vegaOpen}
          chartWhyOpen={chartWhyOpen}
          tooltipOpen={tooltipOpen}
          refLineOpen={refLineOpen}
          refLineAxis={refLineAxis}
          refLineValue={refLineValue}
          refLineLabel={refLineLabel}
          moreChannelsOpen={moreChannelsOpen}
          specExpanded={specExpanded}
          specCopyOk={specCopyOk}
          specJson={specJson}
          chartChromeFocus={chartChromeFocus}
          kindSupport={kindSupport}
          kindPreview={kindPreview}
          extraFromChart={extraFromChart}
          commitRec={commitRec}
          handleDragEnter={handleDragEnter}
          handleDragOver={handleDragOver}
          handleDragLeave={handleDragLeave}
          handleDrop={handleDrop}
          applyEncoding={applyEncoding}
          applyEncodingExtra={applyEncodingExtra}
          applySplitMode={applySplitMode}
          applyGroupInto={applyGroupInto}
          applyTopN={applyTopN}
          applyComparePrevious={applyComparePrevious}
          applyTimeWindow={applyTimeWindow}
          applyTrailId={applyTrailId}
          patchChartExtra={patchChartExtra}
          applyLayoutDirection={applyLayoutDirection}
          applyYScale={applyYScale}
          applyChartType={applyChartType}
          applyYAggregate={applyYAggregate}
          applyTooltipFields={applyTooltipFields}
          applyTooltipKeyField={applyTooltipKeyField}
          handleRandomize={handleRandomize}
          handleRandomizeEncoding={handleRandomizeEncoding}
          toggleChannelInvert={toggleChannelInvert}
          toggleEncodingLock={toggleEncodingLock}
          handleCopySpec={handleCopySpec}
          focusChromeFromPanel={focusChromeFromPanel}
          clearChromeFromPanel={clearChromeFromPanel}
          setActiveChartOpen={setActiveChartOpen}
          setVegaOpen={setVegaOpen}
          setChartWhyOpen={setChartWhyOpen}
          setTooltipOpen={setTooltipOpen}
          setRefLineOpen={setRefLineOpen}
          setRefLineAxis={setRefLineAxis}
          setRefLineValue={setRefLineValue}
          setRefLineLabel={setRefLineLabel}
          setMoreChannelsOpen={setMoreChannelsOpen}
          setSpecExpanded={setSpecExpanded}
          setBarStackMode={setBarStackMode}
          setConnectScatterTrail={setConnectScatterTrail}
          setShowMarginals={setShowMarginals}
          setLockedColorField={setLockedColorField}
          addCustomRefLine={addCustomRefLine}
          removeCustomRefLine={removeCustomRefLine}
          setToast={setToast}
        />
      </div>
      <div
        role="tabpanel"
        id="chart-section-panel-visual"
        aria-labelledby="chart-section-visual"
        hidden={chartPanelSection !== "visual"}
        inert={chartPanelSection !== "visual" ? true : undefined}
        className={`${chartPanelSection === "visual" ? "flex" : "hidden"} flex-col gap-3 p-3`}
      >
        <ChartPanelVisual
          activeChart={activeChart}
          definition={definition}
          caps={caps}
          columnStats={columnStats}
          sampleRows={sampleRows}
          chartVisualOverrides={chartVisualOverrides}
          effectiveTheme={effectiveTheme}
          inheritedStyle={inheritedStyle}
          previewTitle={previewTitle}
          previewFont={previewFont}
          appSettings={appSettings}
          chartChromeFocus={chartChromeFocus}
          visualLocks={visualLocks}
          visualSections={visualSections}
          setVisualSections={setVisualSections}
          chartAnnotations={chartAnnotations}
          showSymbolEnc={showSymbolEnc}
          isHeat={isHeat}
          pushChartEditUndo={pushChartEditUndo}
          setChartVisualOverrides={setChartVisualOverrides}
          setToast={setToast}
          editChartVisualOverrides={editChartVisualOverrides}
          updateOverride={updateOverride}
          toggleVisualLock={toggleVisualLock}
          focusChromeFromPanel={focusChromeFromPanel}
          clearChromeFromPanel={clearChromeFromPanel}
          patchChartExtra={patchChartExtra}
          setPromptDialog={setPromptDialog}
          addChartAnnotation={addChartAnnotation}
          removeChartAnnotation={removeChartAnnotation}
        />
      </div>
      <div
        role="tabpanel"
        id="chart-section-panel-analyze"
        aria-labelledby="chart-section-analyze"
        hidden={chartPanelSection !== "analyze"}
        inert={chartPanelSection !== "analyze" ? true : undefined}
        className="p-3"
      >
        {lazySectionsMounted.has("analyze") ? (
          <Suspense fallback={<div className="text-xs text-loom-muted" role="status" aria-live="polite">Loading analyze…</div>}>
            <ErrorBoundary
              resetKeys={["analyze"]}
              fallback={<ChartPanelLazyFallback label="Analyze" />}
            >
              <AnalyzeSection />
            </ErrorBoundary>
          </Suspense>
        ) : null}
      </div>
      <div
        role="tabpanel"
        id="chart-section-panel-overlays"
        aria-labelledby="chart-section-overlays"
        hidden={chartPanelSection !== "overlays"}
        inert={chartPanelSection !== "overlays" ? true : undefined}
        className="p-3"
      >
        {lazySectionsMounted.has("overlays") ? (
          <Suspense fallback={<div className="text-xs text-loom-muted" role="status" aria-live="polite">Loading overlays…</div>}>
            <ErrorBoundary
              resetKeys={["overlays"]}
              fallback={<ChartPanelLazyFallback label="Overlays" />}
            >
              <OverlaysSection />
            </ErrorBoundary>
          </Suspense>
        ) : null}
      </div>
    </div>
  );
}
