// Chart-kind swap entrance on canvas layers (LOOM-141).
import { useEffect, useRef } from "react";
import type { MutableRefObject, RefObject } from "react";
import { playChartSwap } from "@/lib/motion";
import type { ChartRecommendation } from "@/lib/recommendations";

export type UseChartSwapAnimationArgs = {
  activeChart: ChartRecommendation | null;
  socialExportReady: boolean;
  arranging: boolean;
  reducedMotion: boolean;
  useWebGPUScatter: boolean;
  useWebGpuScene: boolean;
  useWebGpuGlobe: boolean;
  useWebGpuCube: boolean;
  axesOverlayRef: RefObject<HTMLCanvasElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  canvas2DRef: RefObject<HTMLCanvasElement | null>;
  prevChartSwapKeyRef: MutableRefObject<string | null>;
  chartSwapAnimsRef: MutableRefObject<Animation[]>;
};

export function useChartSwapAnimation(args: UseChartSwapAnimationArgs) {
  const {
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
  } = args;

  const chartSwapKey = activeChart
    ? [activeChart.id, activeChart.kind, activeChart.xField, activeChart.yField].join("\u0001")
    : "";

  useEffect(() => {
    const prev = prevChartSwapKeyRef.current;
    prevChartSwapKeyRef.current = chartSwapKey;
    if (prev === null || !chartSwapKey || prev === chartSwapKey) return;
    if (socialExportReady || arranging) return;
    for (const a of chartSwapAnimsRef.current) a.cancel();
    const gpu = useWebGPUScatter || useWebGpuScene || useWebGpuGlobe || useWebGpuCube;
    chartSwapAnimsRef.current = playChartSwap(
      gpu ? [axesOverlayRef.current, canvasRef.current, canvas2DRef.current] : [canvas2DRef.current],
      reducedMotion,
    );
    return () => {
      for (const a of chartSwapAnimsRef.current) a.cancel();
      chartSwapAnimsRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replay only when the chart key changes
  }, [chartSwapKey]);
}

export function useChartSwapRefs() {
  return {
    prevChartSwapKeyRef: useRef<string | null>(null),
    chartSwapAnimsRef: useRef<Animation[]>([]),
  };
}
