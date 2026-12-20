// =================================================================
// pointerViewsSlice — interaction chrome + saved chart views (LOOM-552)
// =================================================================

import type { ChartRecommendation } from "../recommendations";
import type { ChartVisualOverrides } from "../chartVisualTypes";
import type {
  ChartViewItem,
  DashboardItem,
  DashboardLayoutTemplate,
  DashboardSlot,
  LoomState,
  PinnedMark,
  QueryResult,
} from "./types";
import { chartActivationPatch } from "./coreSlice";
import { newLoomId } from "../loomId";
import { sameMark } from "../markFocus";
import { statsFromData } from "../mock-data";
import { putChartViewThumbnail, removeChartViewThumbnail } from "../chartViewThumbnails";

/** Keep every chart view referenced by a dashboard slot; trim only unreferenced views to `max`. */
export function pruneChartViews(
  views: ChartViewItem[],
  dashboards: DashboardItem[],
  max = 30,
): ChartViewItem[] {
  const pinnedIds = new Set<string>();
  for (const d of dashboards) {
    for (const slot of d.slots) {
      if (slot.viewType === "chart") pinnedIds.add(slot.viewId);
    }
  }
  const kept: ChartViewItem[] = [];
  let unpinnedCount = 0;
  for (const v of views) {
    if (pinnedIds.has(v.id)) {
      kept.push(v);
    } else if (unpinnedCount < max) {
      kept.push(v);
      unpinnedCount++;
    }
  }
  return kept;
}

export function pointerViewsInitialState() {
  return {
    hoveredRowIndex: null as number | null,
    tooltipLink: null as { field: string; value: string } | null,
    pinnedTooltips: [] as LoomState["pinnedTooltips"],
    chartInteractionMode: "pan" as LoomState["chartInteractionMode"],
    crosshairPos: null as LoomState["crosshairPos"],
    rulerPins: [] as { x: number; y: number }[],
    lassoPoints: [] as { x: number; y: number }[],
  };
}

type Setter = (partial: Partial<LoomState> | ((s: LoomState) => Partial<LoomState>)) => void;

export function createPointerViewsSlice(set: Setter) {
  return {
    setPngExportHandler: (fn: (() => Promise<Blob | null>) | null) => set({ pngExportHandler: fn }),
    setSvgExportHandler: (fn: (() => Promise<string | null>) | null) => set({ svgExportHandler: fn }),
    setSvgExportLabel: (label: string | null) => set({ svgExportLabel: label }),
    // Same index → return state unchanged so pointer moves within one mark don't notify subscribers.
    setHoveredRowIndex: (idx: number | null) => set((s) => (s.hoveredRowIndex === idx ? s : { hoveredRowIndex: idx })),
    setTooltipLink: (link: { field: string; value: string } | null) => set({ tooltipLink: link }),
    togglePinnedTooltip: (pin: Omit<PinnedMark, "id">) =>
      set((s) => {
        const existing = s.pinnedTooltips.find((t) => t.chartId === pin.chartId && sameMark(t.ref, pin.ref));
        if (existing) return { pinnedTooltips: s.pinnedTooltips.filter((t) => t !== existing) };
        // Five pins per chart keeps the callouts readable.
        const mine = s.pinnedTooltips.filter((t) => t.chartId === pin.chartId);
        const drop = mine.length >= 5 ? mine[0] : null;
        return { pinnedTooltips: [...s.pinnedTooltips.filter((t) => t !== drop), { ...pin, id: newLoomId("pt-") }] };
      }),
    setPinnedTooltips: (pins: PinnedMark[]) => set({ pinnedTooltips: pins }),
    removePinnedTooltip: (id: string) =>
      set((s) => ({ pinnedTooltips: s.pinnedTooltips.filter((t) => t.id !== id) })),
    setPinnedCaption: (id: string, caption: string) =>
      set((s) => ({
        pinnedTooltips: s.pinnedTooltips.map((t) =>
          t.id === id ? { ...t, caption: caption.trim().slice(0, 120) || undefined } : t,
        ),
      })),
    clearPinnedTooltips: () => set({ pinnedTooltips: [] }),
    setChartInteractionMode: (mode: LoomState["chartInteractionMode"]) =>
      set({ chartInteractionMode: mode }),
    setCrosshairPos: (pos: LoomState["crosshairPos"]) => set({ crosshairPos: pos }),
    setRulerPins: (pins: { x: number; y: number }[]) => set({ rulerPins: pins }),
    setLassoPoints: (points: { x: number; y: number }[]) => set({ lassoPoints: points }),
    setChartViews: (views: ChartViewItem[]) =>
      set((s) => ({ chartViews: pruneChartViews(views, s.dashboards, 30) })),
    addChartView: (
      name: string,
      filePath: string,
      fileName: string,
      chart: ChartRecommendation,
      visualOverrides: ChartVisualOverrides,
      querySql?: string | null,
      snapshotData?: QueryResult,
      snapshotImageDataUrl?: string | null,
    ): string | null => {
      const id = newLoomId("cv-");
      const image = snapshotImageDataUrl ?? null;
      let ok = false;
      set((s) => {
        try {
          ok = true;
          const titleOverride = s.chartTitleOverrides[chart.id] ?? null;
          const annotations = s.chartAnnotations[chart.id];
          const refLines = s.customRefLines[chart.id];
          const pins = s.pinnedTooltips.filter((p) => p.chartId === chart.id);
          const nextItem: ChartViewItem = {
            id,
            name: name.trim() || "Chart view",
            filePath,
            fileName,
            chart: JSON.parse(JSON.stringify(chart)) as ChartRecommendation,
            visualOverrides: JSON.parse(JSON.stringify(visualOverrides)) as ChartVisualOverrides,
            querySql,
            snapshotData,
            snapshotImageDataUrl: image,
            ...(titleOverride ? { titleOverride } : {}),
            ...(annotations?.length ? { annotations: JSON.parse(JSON.stringify(annotations)) } : {}),
            ...(refLines?.length ? { refLines: JSON.parse(JSON.stringify(refLines)) } : {}),
            ...(pins.length ? { pins: JSON.parse(JSON.stringify(pins)) } : {}),
            ...(s.focusedSeries ? { focusedSeries: s.focusedSeries } : {}),
            ...(s.barStackMode !== "grouped" ? { barStackMode: s.barStackMode } : {}),
            ...(s.connectScatterTrail ? { connectScatterTrail: true } : {}),
            ...(s.showMarginals ? { showMarginals: true } : {}),
            ...(s.smartResults?.analysis ? { analysis: JSON.parse(JSON.stringify(s.smartResults.analysis)) } : {}),
            ...(s.smartResults?.chartAnomaly ? { chartAnomaly: JSON.parse(JSON.stringify(s.smartResults.chartAnomaly)) } : {}),
          };
          return {
            chartViews: pruneChartViews([nextItem, ...s.chartViews], s.dashboards, 30),
          };
        } catch {
          return s;
        }
      });
      if (ok && image) void putChartViewThumbnail(id, image).catch(() => {});
      return ok ? id : null;
    },
    createStoryDashboard: (
      filePath: string,
      fileName: string,
      storyTitle: string,
      charts: ChartRecommendation[],
      sampleData?: QueryResult | null,
    ): string | null => {
      if (charts.length === 0) return null;
      const now = Date.now();
      const dbId = newLoomId("db-");
      const snapshotData =
        sampleData?.columns && sampleData?.rows
          ? {
              columns: sampleData.columns,
              types: sampleData.types ?? sampleData.columns.map(() => "VARCHAR"),
              rows: sampleData.rows,
              total_rows: sampleData.total_rows ?? sampleData.rows.length,
            }
          : undefined;
      set((s) => {
        try {
          const newChartViews: ChartViewItem[] = [];
          const slots: DashboardSlot[] = [];
          for (const rec of charts) {
            const id = newLoomId("cv-");
            newChartViews.push({
              id,
              name: (rec.title || `${rec.kind} chart`).trim(),
              filePath,
              fileName,
              chart: JSON.parse(JSON.stringify(rec)) as ChartRecommendation,
              visualOverrides: JSON.parse(JSON.stringify(s.chartVisualOverrides)) as ChartVisualOverrides,
              querySql: null,
              snapshotData,
              snapshotImageDataUrl: null,
            });
            slots.push({ id: newLoomId("ds-"), viewType: "chart", viewId: id });
          }
          const isStream = filePath.startsWith("stream://");
          const layoutTemplate: DashboardLayoutTemplate = isStream
            ? "stream"
            : charts.length <= 2
              ? "2x1"
              : charts.length <= 4
                ? "2x2"
                : "3x2";
          const newDashboard: DashboardItem = {
            id: dbId,
            name: storyTitle.trim() || "Untitled story",
            slots,
            layoutTemplate,
            refreshInterval: "manual",
            lastRefreshedAt: now,
          };
          const nextDashboards = [newDashboard, ...s.dashboards].slice(0, 20);
          return {
            chartViews: pruneChartViews([...newChartViews, ...s.chartViews], nextDashboards, 30),
            dashboards: nextDashboards,
            activeDashboardId: dbId,
          };
        } catch {
          return s;
        }
      });
      return dbId;
    },
    removeChartView: (id: string) => {
      set((s) => ({
        chartViews: s.chartViews.filter((v) => v.id !== id),
        dashboards: s.dashboards.map((d) => ({
          ...d,
          slots: d.slots.filter((slot) => !(slot.viewType === "chart" && slot.viewId === id)),
        })),
      }));
      void removeChartViewThumbnail(id).catch(() => {});
    },
    setChartViewSnapshot: (viewId: string, dataUrl: string | null) => {
      set((s) => ({
        chartViews: s.chartViews.map((v) =>
          v.id === viewId ? { ...v, snapshotImageDataUrl: dataUrl } : v,
        ),
      }));
      if (dataUrl) void putChartViewThumbnail(viewId, dataUrl).catch(() => {});
      else void removeChartViewThumbnail(viewId).catch(() => {});
    },
    applyChartView: (id: string) =>
      set((s) => {
        const v = s.chartViews.find((x) => x.id === id);
        if (!v) return s;
        const file =
          s.files.find((f) => f.path === v.filePath) ??
          (v.filePath
            ? {
                path: v.filePath,
                name: v.fileName || v.filePath.split("/").pop() || "data",
                extension: v.filePath.includes(".")
                  ? v.filePath.split(".").pop() || "csv"
                  : v.filePath.startsWith("stream://")
                    ? "stream"
                    : "csv",
                row_count: v.snapshotData?.total_rows ?? 0,
                size_bytes: 0,
              }
            : null);
        const computedStats = v.snapshotData
          ? statsFromData({
              columns: v.snapshotData.columns,
              types: v.snapshotData.types?.length
                ? v.snapshotData.types
                : v.snapshotData.columns.map(() => "VARCHAR"),
              rows: v.snapshotData.rows,
            })
          : null;
        return {
          ...chartActivationPatch(v.chart, s.smartResults),
          chartVisualOverrides: v.visualOverrides,
          viewMode: "chart" as const,
          dashboardsExpanded: false,
          ...(file ? { selectedFile: file } : {}),
          ...(v.snapshotData && computedStats
            ? {
                sampleRows: v.snapshotData,
                columnStats: computedStats,
              }
            : {}),
          ...(v.querySql ? { querySql: v.querySql } : {}),
          ...(v.titleOverride !== undefined
            ? {
                chartTitleOverrides: v.titleOverride
                  ? { ...s.chartTitleOverrides, [v.chart.id]: v.titleOverride }
                  : s.chartTitleOverrides,
              }
            : {}),
          ...(v.annotations?.length
            ? { chartAnnotations: { ...s.chartAnnotations, [v.chart.id]: v.annotations } }
            : {}),
          ...(v.refLines?.length
            ? { customRefLines: { ...s.customRefLines, [v.chart.id]: v.refLines } }
            : {}),
          ...(v.pins?.length
            ? {
                pinnedTooltips: [
                  ...s.pinnedTooltips.filter((p) => p.chartId !== v.chart.id),
                  ...v.pins,
                ],
              }
            : {}),
          ...(v.focusedSeries !== undefined ? { focusedSeries: v.focusedSeries } : {}),
          ...(v.barStackMode ? { barStackMode: v.barStackMode } : {}),
          ...(v.connectScatterTrail !== undefined ? { connectScatterTrail: v.connectScatterTrail } : {}),
          ...(v.showMarginals !== undefined ? { showMarginals: v.showMarginals } : {}),
          ...(v.analysis || v.chartAnomaly
            ? {
                smartResults: {
                  ...s.smartResults,
                  ...(v.analysis ? { analysis: v.analysis } : {}),
                  ...(v.chartAnomaly ? { chartAnomaly: v.chartAnomaly } : {}),
                },
              }
            : {}),
        };
      }),
  };
}
