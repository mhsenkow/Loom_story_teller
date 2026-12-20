import { findChartDefinition } from "./chartDefinitions";
// =================================================================
// WebGPU scatter eligibility — one predicate for draw + PNG export
// =================================================================

import type { ChartRecommendation } from "./recommendations";
import type { ChartVisualOverrides } from "./store";

export interface WebGpuScatterEligibilityInput {
  kind: string | undefined;
  gpuReady: boolean;
  /** Story/social capture must use Canvas 2D (readback races). */
  forceCanvasCapture: boolean;
  hasSmartOverlays: boolean;
  connectScatterTrail: boolean;
  showMarginals: boolean;
  customRefLineCount: number;
  chart: Pick<
    ChartRecommendation,
    "id" | "glowField" | "outlineField" | "opacityField" | "shapeField" | "emojiField" | "rowField" | "residualOverlay" | "anomalyHighlight"
  > | null;
  overrides: Pick<
    ChartVisualOverrides,
    | "plotX"
    | "titleX"
    | "titleY"
    | "titleWidth"
    | "titleScale"
    | "legendOffsetX"
    | "legendOffsetY"
    | "legendWidth"
    | "legendHeight"
    | "markShape"
    | "markerMode"
    | "markStroke"
    | "markJitter"
    | "glowEnabled"
    | "blendMode"
  >;
}

export function webGpuScatterFallbackReason(input: WebGpuScatterEligibilityInput): string | null {
  if (!input.kind || findChartDefinition(input.kind)?.render.gpu !== "scatter") return null;
  if (!input.gpuReady) return "WebGPU not active on this device/context — using Canvas 2D.";
  if (input.forceCanvasCapture) return "Using Canvas 2D for reliable image capture.";
  if (input.hasSmartOverlays) return "Using Canvas 2D for forecast/analysis overlays.";
  if (input.connectScatterTrail) return "Using Canvas 2D to draw connected scatter trails.";
  if (input.showMarginals) return "Using Canvas 2D to draw marginal distributions.";
  if (input.overrides.plotX != null) return "Using Canvas 2D for custom arranged plot box.";
  if ((input.overrides.markShape ?? "circle") !== "circle") return "Using Canvas 2D for custom point shapes.";
  if ((input.overrides.markerMode ?? "shape") !== "shape") return "Using Canvas 2D for emoji markers.";
  if (input.overrides.markStroke) return "Using Canvas 2D for outlined marks.";
  if ((input.overrides.markJitter ?? 0) > 0) return "Using Canvas 2D for jittered marks.";
  if (input.overrides.glowEnabled) return "Using Canvas 2D for point glow effects.";
  if (input.overrides.blendMode && input.overrides.blendMode !== "source-over") return "Using Canvas 2D for custom blend mode.";
  const chart = input.chart;
  if (chart?.glowField) return "Using Canvas 2D for data-driven glow channel.";
  if (chart?.outlineField) return "Using Canvas 2D for data-driven outline channel.";
  if (chart?.opacityField) return "Using Canvas 2D for data-driven opacity channel.";
  if (chart?.shapeField) return "Using Canvas 2D for data-driven shape channel.";
  if (chart?.emojiField) return "Using Canvas 2D for data-driven emoji channel.";
  if (chart?.rowField) return "Using Canvas 2D for small-multiple facets.";
  if (chart?.residualOverlay) return "Using Canvas 2D for regression residual stems.";
  if (chart?.anomalyHighlight) return "Using Canvas 2D for anomaly highlight rings.";
  return null;
}

export function canUseWebGpuScatter(input: WebGpuScatterEligibilityInput): boolean {
  // Title, legend, and custom reference lines are drawn by axesOverlay over WebGPU;
  // only a custom plot-box override shifts the GPU point viewport and requires Canvas 2D.
  if (input.overrides.plotX != null) return false;
  const chart = input.chart;
  return (
    !!input.kind && findChartDefinition(input.kind)?.render.gpu === "scatter" &&
    input.gpuReady &&
    !input.forceCanvasCapture &&
    !input.hasSmartOverlays &&
    !input.connectScatterTrail &&
    !input.showMarginals &&
    (input.overrides.markShape ?? "circle") === "circle" &&
    (input.overrides.markerMode ?? "shape") === "shape" &&
    !input.overrides.markStroke &&
    !(input.overrides.markJitter ?? 0) &&
    !input.overrides.glowEnabled &&
    (!input.overrides.blendMode || input.overrides.blendMode === "source-over") &&
    !chart?.glowField &&
    !chart?.outlineField &&
    !chart?.opacityField &&
    !chart?.shapeField &&
    !chart?.emojiField &&
    !chart?.rowField &&
    !chart?.residualOverlay &&
    !chart?.anomalyHighlight
  );
}
