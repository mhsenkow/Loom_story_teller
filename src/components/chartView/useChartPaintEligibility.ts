// WebGPU vs Canvas paint eligibility for scatter, scenes, globe, cube (LOOM-141).
import type { MutableRefObject } from "react";
import { useLoomStore } from "@/lib/store";
import { canUseWebGpuScatter } from "@/lib/webGpuScatterEligibility";
import { isWebGpuDrawableScene } from "@/lib/gpuScenes";
import { isWebGpuGlobeKind } from "@/lib/geoMaps";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { ChartRecommendation } from "@/lib/recommendations";
import { GPU_GLOBE_ENABLED } from "./constants";
import type { GpuCubeRenderer, GpuSceneRenderer } from "./chartStageRefs";

export type UseChartPaintEligibilityArgs = {
  activeChart: ChartRecommendation | null;
  gpuReady: boolean;
  chartVisualOverrides: ChartVisualOverrides;
  customRefLines: Record<string, { id: string; axis: "x" | "y"; value: number; value2?: number; label: string }[]>;
  connectScatterTrail: boolean;
  showMarginals: boolean;
  hasChartAnomalies: boolean;
  hasSmartOverlays: boolean;
  socialExportTarget: ReturnType<typeof useLoomStore.getState>["socialExportTarget"];
  socialExportReady: boolean;
  arranging: boolean;
  sceneRendererRef: MutableRefObject<GpuSceneRenderer | null>;
  cubeRendererRef: MutableRefObject<GpuCubeRenderer | null>;
};

export function useChartPaintEligibility(args: UseChartPaintEligibilityArgs) {
  const {
    activeChart,
    gpuReady,
    chartVisualOverrides,
    customRefLines,
    connectScatterTrail,
    showMarginals,
    hasChartAnomalies,
    hasSmartOverlays,
    socialExportTarget,
    socialExportReady,
    arranging,
    sceneRendererRef,
    cubeRendererRef,
  } = args;

  const previewCaptureActive = useLoomStore((s) => !!s.previewCapture);

  // Canvas readback for capture, social export, arrangement, or manual plot crop.
  const forceCanvasCapture =
    previewCaptureActive ||
    !!socialExportTarget ||
    socialExportReady ||
    arranging ||
    chartVisualOverrides.plotX != null;

  const customRefLineCount = activeChart
    ? (customRefLines[activeChart.id]?.length ?? 0)
    : 0;

  const useWebGPUScatter = canUseWebGpuScatter({
    kind: activeChart?.kind,
    gpuReady,
    forceCanvasCapture,
    hasSmartOverlays,
    connectScatterTrail,
    showMarginals,
    customRefLineCount,
    chart: activeChart,
    overrides: chartVisualOverrides,
  });

  const useWebGpuScene =
    !!activeChart &&
    isWebGpuDrawableScene(activeChart.kind) &&
    gpuReady &&
    !forceCanvasCapture &&
    !hasChartAnomalies &&
    !!sceneRendererRef.current;

  const useWebGpuGlobe =
    GPU_GLOBE_ENABLED &&
    !!activeChart &&
    isWebGpuGlobeKind(activeChart.kind) &&
    !activeChart.emojiField &&
    !activeChart.shapeField &&
    chartVisualOverrides.markerMode !== "emoji" &&
    (!chartVisualOverrides.markShape || chartVisualOverrides.markShape === "circle") &&
    gpuReady &&
    !forceCanvasCapture &&
    !hasChartAnomalies &&
    !!sceneRendererRef.current;

  const useWebGpuCube =
    activeChart?.kind === "dataCube" &&
    gpuReady &&
    !forceCanvasCapture &&
    !hasChartAnomalies &&
    !!cubeRendererRef.current;

  return {
    previewCaptureActive,
    forceCanvasCapture,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    useWebGpuCube,
  };
}