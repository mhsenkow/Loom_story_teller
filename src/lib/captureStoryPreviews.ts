// =================================================================
// Loom — Story dashboard chart previews
// =================================================================

import { useLoomStore } from "./store";
import { waitForChartPaint } from "./chartPaintSignal";
import {
  afterPaint,
  blobToDataUrl,
  looksLikeFailedCapture,
  runSerializedCapture,
  waitForPngHandler,
} from "./captureHelpers";

async function captureOne(viewId: string, attempts = 2): Promise<boolean> {
  return runSerializedCapture(async () => {
    const getState = useLoomStore.getState;
    const paintReady = waitForChartPaint(1500);
    getState().applyChartView(viewId);
    const hasHandler = await waitForPngHandler(4000);
    if (!hasHandler) return false;

    const kind = getState().activeChart?.kind;
    const fallbackTimeout = kind === "scatter" || kind === "bubble" ? 1200 : 800;

    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt === 0) {
        await paintReady;
      } else {
        await waitForChartPaint(fallbackTimeout);
      }
      await afterPaint();
      const handler = getState().pngExportHandler;
      if (!handler) continue;
      try {
        const blob = await handler();
        if (!blob) continue;
        if (await looksLikeFailedCapture(blob)) continue;
        const dataUrl = await blobToDataUrl(blob);
        getState().setChartViewSnapshot(viewId, dataUrl);
        return true;
      } catch {
        // retry
      }
    }
    return false;
  });
}

export async function captureChartViewPreview(viewId: string): Promise<boolean> {
  const getState = useLoomStore.getState;
  const prev = getState();
  const prevViewMode = prev.viewMode;
  const prevDashboardsExpanded = prev.dashboardsExpanded;
  const prevSelectedFile = prev.selectedFile;
  const prevColumnStats = prev.columnStats;
  const prevSampleRows = prev.sampleRows;
  const prevActiveChart = prev.activeChart;
  getState().setDashboardsExpanded(false);
  getState().setViewMode("chart");
  getState().setPreviewCapture({
    dashboardId: prev.activeDashboardId ?? "",
    current: 0,
    total: 1,
    label: "Capturing preview…",
  });
  await afterPaint();
  try {
    return await captureOne(viewId, 3);
  } finally {
    getState().setPreviewCapture(null);
    useLoomStore.setState({
      viewMode: prevViewMode,
      dashboardsExpanded: prevDashboardsExpanded,
      selectedFile: prevSelectedFile,
      columnStats: prevColumnStats,
      sampleRows: prevSampleRows,
      activeChart: prevActiveChart,
      vegaSpec: prevActiveChart?.spec ?? null,
    });
  }
}

export async function captureStoryDashboardPreviews(dashboardId: string): Promise<void> {
  const getState = useLoomStore.getState;
  const dashboard = getState().dashboards.find((d) => d.id === dashboardId);
  const chartIds = dashboard?.slots.filter((s) => s.viewType === "chart").map((s) => s.viewId) ?? [];
  if (chartIds.length === 0) return;

  const prev = getState();
  const prevViewMode = prev.viewMode;
  const prevDashboardsExpanded = prev.dashboardsExpanded;
  const prevSelectedFile = prev.selectedFile;
  const prevColumnStats = prev.columnStats;
  const prevSampleRows = prev.sampleRows;
  const prevActiveChart = prev.activeChart;

  getState().setDashboardsExpanded(false);
  getState().setViewMode("chart");
  getState().setPreviewCapture({
    dashboardId,
    current: 0,
    total: chartIds.length,
    label: "Preparing story previews…",
  });

  try {
    await afterPaint();

    let ok = 0;
    for (let i = 0; i < chartIds.length; i++) {
      const cid = chartIds[i]!;
      const name =
        getState().chartViews.find((v) => v.id === cid)?.name ?? `Chart ${i + 1}`;
      getState().setPreviewCapture({
        dashboardId,
        current: i + 1,
        total: chartIds.length,
        label: `Capturing ${i + 1}/${chartIds.length}: ${name}`,
      });
      getState().setToast(`Capturing previews ${i + 1}/${chartIds.length}…`);
      if (await captureOne(cid, 2)) ok++;
    }

    if (ok < chartIds.length) {
      getState().setToast(
        `Story ready — ${ok}/${chartIds.length} previews captured. Retry any blank tiles.`,
      );
    } else {
      getState().setToast(`Story ready — ${ok} chart previews`);
    }
  } finally {
    getState().setPreviewCapture(null);
    useLoomStore.setState({
      viewMode: prevViewMode,
      dashboardsExpanded: prevDashboardsExpanded,
      selectedFile: prevSelectedFile,
      columnStats: prevColumnStats,
      sampleRows: prevSampleRows,
      activeChart: prevActiveChart,
      vegaSpec: prevActiveChart?.spec ?? null,
    });
  }
}
