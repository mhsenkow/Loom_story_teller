// =================================================================
// chartTooltipLayout — viewport-aware tooltip box placement
// =================================================================
// Clamps width/height to the viewport and nudges hover, glass, and dock
// readouts so wrapped text stays on screen after measure.
// =================================================================

import type { ChartTooltipPresentation } from "./chartTooltipMode";

const VIEWPORT_GUTTER = 8;
const HOVER_WIDTH = 280;
const HOVER_WIDTH_COMPACT = 240;
const GLASS_WIDTH = 320;
const GLASS_DOCK_MAX_HEIGHT_RATIO = 0.65;
const GLASS_ANCHOR_Y_RATIO = 0.62;
const DOCK_MIN_WIDTH = 160;
const DOCK_STAGE_WIDTH_FALLBACK = 496;
const DOCK_STAGE_INSET = 16;
const HOVER_OFFSET = 12;
const HOVER_FLIP_GAP = 20;
const HOVER_FLIP_ABOVE_OFFSET = 8;

type ChartTooltipLayoutInput = {
  presentation: ChartTooltipPresentation;
  x: number;
  y: number;
  viewportWidth: number;
  viewportHeight: number;
  height: number;
  stage?: Pick<DOMRect, "left" | "top" | "width" | "height" | "bottom"> | null;
};

type ChartTooltipLayoutBox = {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
};

/** Position and size the tooltip panel from pointer coords and measured height. */
export function chartTooltipLayout({
  presentation,
  x,
  y,
  viewportWidth,
  viewportHeight,
  height,
  stage,
}: ChartTooltipLayoutInput): ChartTooltipLayoutBox {
  const gutter = VIEWPORT_GUTTER;
  const availableWidth = Math.max(1, viewportWidth - gutter * 2);
  const cappedByViewport =
    presentation === "glass" || presentation === "dock"
      ? viewportHeight * GLASS_DOCK_MAX_HEIGHT_RATIO
      : Infinity;
  const maxHeight = Math.max(1, Math.min(viewportHeight - gutter * 2, cappedByViewport));
  const width = Math.min(
    availableWidth,
    presentation === "dock"
      ? Math.max(DOCK_MIN_WIDTH, (stage?.width ?? DOCK_STAGE_WIDTH_FALLBACK) - DOCK_STAGE_INSET)
      : presentation === "glass"
        ? GLASS_WIDTH
        : presentation === "compact"
          ? HOVER_WIDTH_COMPACT
          : HOVER_WIDTH,
  );
  const h = Math.min(maxHeight, Math.max(0, height));
  const clampX = (left: number) => Math.max(gutter, Math.min(left, viewportWidth - width - gutter));
  const clampY = (top: number) => Math.max(gutter, Math.min(top, viewportHeight - h - gutter));
  if (presentation === "dock") {
    return {
      left: clampX((stage?.left ?? 0) + gutter),
      top: clampY((stage?.bottom ?? viewportHeight) - h - gutter),
      width,
      maxHeight,
    };
  }
  if (presentation === "glass") {
    return {
      left: clampX((stage ? stage.left + stage.width / 2 : x) - width / 2),
      top: clampY((stage ? stage.top + stage.height * GLASS_ANCHOR_Y_RATIO : y) - h / 2),
      width,
      maxHeight,
    };
  }
  return {
    left: clampX(x + width + HOVER_FLIP_GAP > viewportWidth ? x - width - HOVER_OFFSET : x + HOVER_OFFSET),
    top: clampY(y + h + HOVER_FLIP_GAP > viewportHeight ? y - h - HOVER_FLIP_ABOVE_OFFSET : y + HOVER_OFFSET),
    width,
    maxHeight,
  };
}