// Desktop / mobile chart tool rails and scatter mode bar (LOOM-141).
"use client";
import { useState, type ReactNode } from "react";
import {
  CellIconBtn,
  ChartCellRail,
  IconArrange,
  IconDataTable,
  IconBell,
  IconEditTitle,
  IconRefresh,
  IconSave,
  IconWhy,
} from "@/components/ChartCellChrome";
import type { ChartRecommendation } from "@/lib/recommendations";
import type { ChartAspectId } from "@/lib/chartViewport";
import { useLoomStore } from "@/lib/store";
import { ChartSocialRail } from "./ChartSocialRail";
import { AiStylizeDialog } from "@/components/AiStylizeDialog";

const QUICK_ASPECTS: { id: ChartAspectId; label: string }[] = [
  { id: "free", label: "Free" },
  { id: "16:9", label: "16:9" },
  { id: "square", label: "1:1" },
  { id: "9:16", label: "9:16" },
];

function countActiveTweaks(c: ChartRecommendation | null): number {
  if (!c) return 0;
  return [
    c.topN != null,
    c.groupInto != null,
    !!c.yScale && c.yScale !== "linear",
    !!c.rollingWindow,
    !!c.seriesNormalize,
    !!c.comparePrevious,
    !!c.sortOrder && c.sortOrder !== "auto",
    !!c.timeWindow && c.timeWindow !== "all",
    !!c.residualOverlay,
    !!c.anomalyHighlight,
    !!c.rowField,
    !!c.y2Field,
    c.bumpMode === "delta",
    !!c.wordCloudMode && c.wordCloudMode !== "cloud",
    !!c.deltaDisplay && c.deltaDisplay !== "off",
    !!c.pyramidScaleMode && c.pyramidScaleMode !== "auto",
  ].filter(Boolean).length;
}

function IconAiStylize(): ReactNode {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" focusable="false">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 20l9-9M14.5 4.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8zM19 10l.5 1 1 .5-1 .5-.5 1-.5-1-1-.5 1-.5z" />
    </svg>
  );
}

export type ScatterModeBarProps = {
  isMobile: boolean;
  chartInteractionMode: string;
  densityHint: string | null;
  onSetMode: (mode: "pan" | "crosshair" | "select" | "lasso") => void;
  onApplyClarity: () => void;
};

export function ScatterModeBar(props: ScatterModeBarProps): ReactNode {
  const { isMobile, chartInteractionMode, densityHint, onSetMode, onApplyClarity } = props;
  return (
    <div className="flex items-center gap-1 px-3 py-1 border-b border-loom-border/50 bg-transparent" role="group" aria-label="Chart interaction mode">
      {([
        { mode: "pan" as const, label: "Pan", tip: "Drag to pan · pinch to zoom · Shift+drag brush" },
        { mode: "crosshair" as const, label: "Cross", tip: "Read values · tap to pin ruler" },
        ...(isMobile
          ? [{ mode: "select" as const, label: "Select", tip: "Drag to brush-select points" }]
          : [{ mode: "lasso" as const, label: "Lasso", tip: "Draw to select points (G)" }]),
      ]).map(({ mode, label, tip }) => (
        <button
          key={mode}
          type="button"
          onClick={() => onSetMode(mode)}
          aria-pressed={chartInteractionMode === mode}
          aria-label={`${label}: ${tip}`}
          title={tip}
          className={`px-2 py-1 text-2xs rounded min-h-8 sm:min-h-0 ${chartInteractionMode === mode ? "bg-loom-accent/25 text-loom-text border border-loom-accent/50" : "text-loom-muted border border-transparent hover:border-loom-border"}`}
        >
          {label}
        </button>
      ))}
      {densityHint && (
        <>
          <span
            className="ml-auto loom-badge text-2xs text-loom-accent border-loom-accent/30 max-w-[140px] truncate"
            role="status"
            title="Point size and opacity scale down when many rows would overplot. Zoom in to reveal more points."
          >
            {densityHint}
          </span>
          <button
            type="button"
            onClick={onApplyClarity}
            className="px-2 py-1 text-2xs font-medium rounded border border-loom-accent/50 bg-loom-accent/10 text-loom-accent min-h-8"
            aria-label="Apply Clarity preset: smaller marks, lower opacity, no stroke"
            title="One-click Clarity preset: small marks, low opacity, no stroke"
          >
            Clarity
          </button>
        </>
      )}
    </div>
  );
}

export type ChartToolRailProps = {
  orientation: "horizontal" | "vertical";
  whyReasonOpen: boolean;
  whyReasonText: string;
  onCloseWhy: () => void;
  onRefresh: () => void;
  showSave: boolean;
  onSave: () => void;
  showMonitor: boolean;
  monitorDisabledReason?: string;
  chartMonitorCount: number;
  onMonitor: () => void;
  chartDataTableOpen: boolean;
  onToggleDataTable: () => void;
  onToggleWhy: () => void;
  showArrange: boolean;
  arranging: boolean;
  onToggleArranging: () => void;
  onEditTitle: () => void;
  wrapperClassName?: string;
  whyPanelClassName?: string;
};

export function ChartToolRail(props: ChartToolRailProps): ReactNode {
  const {
    orientation,
    whyReasonOpen,
    whyReasonText,
    onCloseWhy,
    onRefresh,
    showSave,
    onSave,
    showMonitor,
    monitorDisabledReason,
    chartMonitorCount,
    onMonitor,
    chartDataTableOpen,
    onToggleDataTable,
    onToggleWhy,
    showArrange,
    arranging,
    onToggleArranging,
    onEditTitle,
    wrapperClassName,
    whyPanelClassName,
  } = props;
  const [stylizeOpen, setStylizeOpen] = useState(false);
  const chartAspect = useLoomStore((s) => s.appSettings.chartAspect ?? "free");
  const setAppSettings = useLoomStore((s) => s.setAppSettings);
  const activeChart = useLoomStore((s) => s.activeChart);
  const setPanelTab = useLoomStore((s) => s.setPanelTab);
  const setPanelOpen = useLoomStore((s) => s.setPanelOpen);
  const tweakCount = countActiveTweaks(activeChart);

  const quickFraming = (
    <div
      className={`flex ${orientation === "vertical" ? "flex-col items-stretch" : "flex-row items-center"} gap-0.5 p-1 rounded-lg border border-loom-border/80 bg-[color-mix(in_srgb,var(--loom-surface)_92%,transparent)] backdrop-blur-md shadow-sm`}
      role="group"
      aria-label="Quick chart framing"
    >
      {QUICK_ASPECTS.map((opt) => {
        const active = chartAspect === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setAppSettings((prev) => ({ ...prev, chartAspect: opt.id }))}
            aria-pressed={active}
            title={`Frame chart as ${opt.label}`}
            className={`px-1.5 py-0.5 text-2xs rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loom-accent/60 ${
              active
                ? "border-loom-accent/60 bg-loom-accent/15 text-loom-accent font-semibold"
                : "border-transparent text-loom-muted hover:text-loom-text hover:bg-loom-elevated/80"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
      {tweakCount > 0 && (
        <button
          type="button"
          onClick={() => {
            setPanelTab("chart");
            setPanelOpen(true);
          }}
          title={`${tweakCount} active chart tweak${tweakCount === 1 ? "" : "s"} — open Encoding`}
          aria-label={`Open Encoding (${tweakCount} active tweak${tweakCount === 1 ? "" : "s"})`}
          className="px-1.5 py-0.5 text-2xs font-medium rounded border border-loom-accent/50 bg-loom-accent/10 text-loom-accent hover:bg-loom-accent/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loom-accent/60"
        >
          {tweakCount}×
        </button>
      )}
      {orientation === "vertical" && (
        <span
          className="mt-0.5 text-center text-2xs text-loom-muted/80 font-mono select-none"
          title="Press [ or ] to cycle charts"
        >
          [ / ]
        </span>
      )}
    </div>
  );

  const whyPanel = whyReasonOpen ? (
    <div className={whyPanelClassName ?? "rounded-lg border border-loom-border bg-loom-surface/95 p-2.5 shadow-sm"} role="note">
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="text-2xs font-medium text-loom-text">Why this chart</span>
        <button type="button" className="text-loom-muted hover:text-loom-text text-xs leading-none px-1" onClick={onCloseWhy} aria-label="Close chart explanation">
          ×
        </button>
      </div>
      <p className="text-2xs text-loom-muted leading-snug">{whyReasonText}</p>
    </div>
  ) : null;

  const rail = (
    <ChartCellRail orientation={orientation}>
      <CellIconBtn label="Redraw chart" title="Redraw chart" onClick={onRefresh}>
        <IconRefresh />
      </CellIconBtn>
      {showSave && (
        <CellIconBtn label="Save chart view" title="Save this chart for dashboards" onClick={onSave}>
          <IconSave />
        </CellIconBtn>
      )}
      {showMonitor ? (
        <CellIconBtn
          label="Monitor this chart"
          title={
            chartMonitorCount
              ? `Watching ${chartMonitorCount} monitor${chartMonitorCount === 1 ? "" : "s"} on this feed. Click to add another`
              : "Get alerted when this chart does something unusual"
          }
          pressed={chartMonitorCount > 0}
          onClick={onMonitor}
        >
          <IconBell />
        </CellIconBtn>
      ) : monitorDisabledReason ? (
        <CellIconBtn
          label="Monitor unavailable"
          title={monitorDisabledReason}
          disabled
          onClick={() => {}}
        >
          <IconBell />
        </CellIconBtn>
      ) : null}
      <CellIconBtn label="Data table" title="Show chart values as a table" pressed={chartDataTableOpen} onClick={onToggleDataTable}>
        <IconDataTable />
      </CellIconBtn>
      <CellIconBtn label="Why this chart" title="Why this chart?" pressed={whyReasonOpen} onClick={onToggleWhy}>
        <IconWhy />
      </CellIconBtn>
      {showArrange && (
        <CellIconBtn
          label={arranging ? "Done arranging" : "Arrange chart layout"}
          title={arranging ? "Finish arranging" : "Move title, legend, and plot on the canvas"}
          pressed={arranging}
          onClick={onToggleArranging}
        >
          <IconArrange />
        </CellIconBtn>
      )}
      <CellIconBtn label="Edit chart title" title="Edit title" onClick={onEditTitle}>
        <IconEditTitle />
      </CellIconBtn>
      <CellIconBtn label="AI stylize" title="AI stylize — turn this chart into a pie, watercolor, stained glass…" pressed={stylizeOpen} onClick={() => setStylizeOpen(true)}>
        <IconAiStylize />
      </CellIconBtn>
    </ChartCellRail>
  );
  const stylizeDialog = <AiStylizeDialog open={stylizeOpen} onClose={() => setStylizeOpen(false)} />;

  if (orientation === "horizontal") {
    return (
      <div className={wrapperClassName ?? "loom-chart-tools flex flex-col items-stretch gap-1.5"}>
        {whyPanel}
        <div className="flex flex-wrap justify-end items-start gap-1.5">
          {quickFraming}
          <ChartSocialRail orientation="horizontal" />
          {rail}
        </div>
        {stylizeDialog}
      </div>
    );
  }

  return (
    <div className={wrapperClassName ?? "loom-chart-tools flex flex-col gap-1.5 self-start items-start shrink-0"}>
      {whyPanel}
      {rail}
      {quickFraming}
      <ChartSocialRail orientation="vertical" />
      {stylizeDialog}
    </div>
  );
}

/** Convenience helper for recommendation reason text. */
export function chartWhyReasonText(activeChart: ChartRecommendation | null, aiSuggestionReason: string | null, fallback: (c: ChartRecommendation) => string): string {
  if (!activeChart) return "";
  return aiSuggestionReason ?? fallback(activeChart);
}
