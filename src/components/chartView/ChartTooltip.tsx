// Hover tooltip and crosshair readout cards (LOOM-141).
"use client";
import type { ReactNode } from "react";
import { ChartTooltipCard } from "@/components/ChartTooltipCard";
import type { ChartTooltipPresentation } from "@/lib/chartTooltipMode";
import { formatAxisValue } from "@/lib/chartAxes";
import type { HitTarget } from "@/lib/chartTooltip";
import type { MarkRef } from "@/lib/markFocus";
import { sameMark } from "@/lib/markFocus";

export type HoverTooltipTip = {
  clientX: number;
  clientY: number;
  rowIndex: number;
  row: (string | number | boolean | null)[];
  columns: string[];
};

export type ChartHoverTooltipProps = {
  visible: boolean;
  tip: HoverTooltipTip;
  presentation: ChartTooltipPresentation;
  fontFamily: string;
  axisFontSize: number;
  tooltipLink: { field: string; value: string } | null;
  hoverMark: HitTarget | null;
  hoverRef: MarkRef | null;
  activeChartId: string | undefined;
  pinnedTooltips: { chartId: string; ref: MarkRef }[];
  stickyTooltip: boolean;
  stageRect: DOMRect | null;
  onPin: () => void;
  onFilterMark?: () => void;
  onDismiss?: () => void;
  entityBadge?: { field: string; value: string; matchCount: number; totalCount: number } | null;
  comparisonBadge?: string | null;
  showKeyHint?: boolean;
};

export function ChartHoverTooltip(props: ChartHoverTooltipProps): ReactNode {
  const {
    visible,
    tip,
    presentation,
    fontFamily,
    axisFontSize,
    tooltipLink,
    hoverMark,
    hoverRef,
    activeChartId,
    pinnedTooltips,
    stickyTooltip,
    stageRect,
    onPin,
    onDismiss,
  } = props;

  if (!visible) return null;

  const markPinned =
    !!hoverRef && pinnedTooltips.some((t) => t.chartId === activeChartId && sameMark(t.ref, hoverRef));

  return (
    <ChartTooltipCard
      fontFamily={fontFamily}
      axisFontSize={axisFontSize}
      tip={tip}
      presentation={presentation}
      link={tooltipLink}
      announce={false}
      onPin={hoverMark ? onPin : undefined}
      onFilterMark={props.onFilterMark}
      markPinned={markPinned}
      stageRect={stageRect}
      entityBadge={props.entityBadge}
      comparisonBadge={props.comparisonBadge}
      showKeyHint={props.showKeyHint}
      onDismiss={stickyTooltip ? onDismiss : undefined}
    />
  );
}

export type CrosshairTooltipProps = {
  crosshairPos: { dataX: number; dataY: number; screenX: number; screenY: number };
  sx: number;
  sy: number;
  xField: string | undefined;
  yField: string | undefined;
  xTypeHint: string;
  fontFamily: string;
  axisFontSize: number;
};

export function formatCrosshairValue(dataX: number, xTypeHint: string): string {
  return xTypeHint.includes("timestamp") || xTypeHint.includes("date") || dataX > 1e11
    ? new Date(dataX).toISOString().replace("T", " ").slice(0, 19)
    : formatAxisValue(dataX);
}

export function CrosshairTooltip(props: CrosshairTooltipProps): ReactNode {
  const { crosshairPos, sx, sy, xField, yField, xTypeHint, fontFamily, axisFontSize } = props;
  const xValue = formatCrosshairValue(crosshairPos.dataX, xTypeHint);
  const yValue = formatAxisValue(crosshairPos.dataY);

  return (
    <>
      <div
        className="absolute pointer-events-none z-[5] motion-reduce:transition-none"
        style={{ left: sx, top: 0, width: 1, height: "100%", borderLeft: "1px dashed color-mix(in srgb, var(--loom-accent) 65%, transparent)", boxShadow: "0 0 0 0.5px color-mix(in srgb, var(--loom-bg) 55%, transparent)" }}
        aria-hidden="true"
      />
      <div
        className="absolute pointer-events-none z-[5] motion-reduce:transition-none"
        style={{ left: 0, top: sy, width: "100%", height: 1, borderTop: "1px dashed color-mix(in srgb, var(--loom-accent) 65%, transparent)", boxShadow: "0 0 0 0.5px color-mix(in srgb, var(--loom-bg) 55%, transparent)" }}
        aria-hidden="true"
      />
      <span
        className="absolute pointer-events-none z-[6] -translate-x-1/2 bottom-1 px-1.5 py-0.5 rounded bg-loom-surface/95 border border-loom-accent/40 text-2xs font-mono tabular-nums text-loom-text"
        style={{ left: sx }}
        aria-hidden="true"
      >
        {xValue}
      </span>
      <span
        className="absolute pointer-events-none z-[6] -translate-y-1/2 left-1 px-1.5 py-0.5 rounded bg-loom-surface/95 border border-loom-accent/40 text-2xs font-mono tabular-nums text-loom-text"
        style={{ top: sy }}
        aria-hidden="true"
      >
        {yValue}
      </span>
      <ChartTooltipCard
        tip={{
          clientX: crosshairPos.screenX,
          clientY: crosshairPos.screenY,
          rowIndex: -1,
          columns: [xField ?? "x", yField ?? "y"],
          row: [xValue, yValue],
        }}
        presentation="compact"
        fontFamily={fontFamily}
        axisFontSize={axisFontSize}
        announce={false}
      />
    </>
  );
}
