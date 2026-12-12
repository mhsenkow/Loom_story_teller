// ChartView stage constants (LOOM-141)
import { stagePixelRatio } from "@/lib/chartStagePixels";
import { useLoomStore } from "@/lib/store";

/** WebGPU globe renderer; off until the stage path is stable on every target. */
export const GPU_GLOBE_ENABLED = false;

/** Cartesian kinds that use the shared L-frame; axis titles come from the paint dispatch. */
export const FRAMED_KINDS = new Set<string>([
  "scatter",
  "bar",
  "pareto",
  "histogram",
  "line",
  "area",
  "box",
  "bubble",
  "violin",
  "waterfall",
  "hexbin",
  "corrMatrix",
]);

/** Category-gutter kinds draw their own frame; dispatch still labels the axes. */
export const OWN_FRAME_KINDS = new Set<string>(["strip", "lollipop", "dumbbell", "ridgeline", "heatmap"]);

/** Line-like kinds that split series by the shape channel when color is unset. */
export const SYMBOL_SERIES_KINDS = new Set<string>(["line", "radar", "bump"]);

/**
 * Backing-store scale for the chart stage. Platform captures pin it so a
 * 1080px export lays out identically on every device; otherwise screen DPR,
 * capped on phone and Retina for buffer size. Canvas sizing and every draw
 * pass must agree on this value.
 */
export function stageDpr(): number {
  return stagePixelRatio(useLoomStore.getState().socialExportTarget?.pixelRatio);
}