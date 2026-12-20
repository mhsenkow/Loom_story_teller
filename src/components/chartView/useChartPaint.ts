// Wires the active-chart paint pass (LOOM-141).
import { useEffect, useRef } from "react";
import { paintActiveChart, type ChartPaintParams } from "./paintActiveChart";
import {
  dataCubeChartView,
  drawDataCubeBackLayer,
  drawDataCubeFrontLayer,
  renderDataCubeCanvas,
} from "@/lib/dataCube";
import { drawChartSourceFootnote } from "@/lib/chartLooks";
import { stageDpr } from "./constants";

export type UseChartPaintArgs = ChartPaintParams & {
  sampleRows: ChartPaintParams["sampleRows"] | null | undefined;
  chartVisualOverrides: ChartPaintParams["chartVisualOverrides"] & {
    animateEntrance?: boolean;
    sizeScale?: number;
    sourceFootnoteAlign?: string;
  };
  refreshKey: number;
};

/** Run full canvas/GPU paint when stage data or visuals change. */
export function useChartPaint(args: UseChartPaintArgs): void {
  const {
    canvasSized,
    activeChart,
    sampleRows,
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
    continuousStops,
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
    colorblindCharts,
    forceCanvasCapture,
    socialExportReady,
    refreshKey,
    refs,
    reportArrangementLayout,
    setHitsVersion,
    setChartDrawError,
    setCubeAnim,
  } = args;

  const cubeHoverRef = useRef(cubeHover);
  cubeHoverRef.current = cubeHover;

  // Lightweight cell-hover repaint for DataCube so hovering doesn't re-run the
  // full stage paint (and never touches non-DataCube charts).
  useEffect(() => {
    if (activeChart?.kind !== "dataCube") return;
    const frame = refs.cubeFrameRef.current;
    const canvas2D = refs.canvas2DRef.current;
    if (!frame || !canvas2D) return;
    const ctx = canvas2D.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const dpr = stageDpr();
    const optsWithHover = { ...frame.opts, hovered: cubeHover };
    frame.opts = optsWithHover;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (useWebGpuCube && refs.cubeRendererRef.current && refs.axesOverlayRef.current) {
      const octx = refs.axesOverlayRef.current.getContext("2d");
      if (octx) {
        const view = dataCubeChartView(frame.cube, frame.w, frame.h, optsWithHover);
        ctx.fillStyle = themeUi.bg;
        ctx.fillRect(0, 0, frame.w, frame.h);
        const far = drawDataCubeBackLayer(ctx, frame.cube, view, optsWithHover);
        refs.cubeRendererRef.current.render(frame.cube, view, continuousStops, opacity, optsWithHover);
        octx.clearRect(0, 0, refs.axesOverlayRef.current.width, refs.axesOverlayRef.current.height);
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawDataCubeFrontLayer(octx, frame.cube, view, far, optsWithHover);
        if (chartFootnoteText || chartColorInfo?.stops?.length) {
          drawChartSourceFootnote(octx, frame.w, frame.h, 24, chartFootnoteText ?? "", {
            ...footnoteOpts(themeUi.label, themeUi.border),
          });
        }
        octx.setTransform(1, 0, 0, 1, 0, 0);
      }
    } else {
      renderDataCubeCanvas(ctx, frame.cube, frame.w, frame.h, optsWithHover);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hover-only fast path for DataCube
  }, [cubeHover, activeChart?.kind]);

  useEffect(() => {
    if (!canvasSized || !activeChart || !sampleRows) return;
    return paintActiveChart({
      refs,
      canvasSized,
      activeChart,
      sampleRows,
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
      cubeHover: cubeHoverRef.current,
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
      colorblindCharts,
      reportArrangementLayout,
      setHitsVersion,
      setChartDrawError,
      setCubeAnim,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- LOOM-617: omit hover/export-only fields so crosshair moves do not rerun the full draw/GPU path.
  }, [
    canvasSized,
    activeChart,
    chartSampleRows,
    chartFootnoteText,
    chartColorInfo,
    footnoteOpts,
    gpuReady,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    extractScatterData,
    getEffectiveScatterBounds,
    scatterView,
    cartesianXView,
    facetPage,
    cartesianPlotRef,
    chartRenderOpts,
    chartVisualOverrides.animateEntrance,
    chartVisualOverrides.sizeScale,
    chartVisualOverrides.sourceFootnoteAlign,
    refreshKey,
    chartTitleOverrides,
    smartResults,
    chartAnomalies,
    themeUi,
    colors,
    opacity,
    pointSize,
    isCompact,
    isMobile,
    containerSize.w,
    containerSize.h,
    sceneOrbit,
    dataCube,
    useWebGpuCube,
    continuousStops,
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
    forceCanvasCapture,
    socialExportReady,
    sampleRows,
    // refs.* are stable React refs — do not depend on the bag object (new each render).
    chartFontFamily,
    effectiveTheme,
    colorblindCharts,
    chartVisualOverrides,
    reportArrangementLayout,
    setHitsVersion,
    setChartDrawError,
    setCubeAnim,
  ]);
}
