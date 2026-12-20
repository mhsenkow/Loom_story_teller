/**
 * Chart panel Fields / encoding section: chart type, channels, series tools, Vega spec.
 */
"use client";

import { type DragEvent, useEffect, useMemo, useState } from "react";
import { yFieldSupportsLogScale } from "@/lib/recs/columns";
import { ChartKindPicker } from "@/components/ChartKindPicker";
import { EncodingInfoTip } from "@/components/EncodingInfoTip";
import {
  CHART_SORT_ORDERS,
  createChartRec,
  Y_AGGREGATE_OPTIONS,
  chartKindDataSupport,
  type ChartKind,
  type ChartRecommendation,
  type ChartSortOrder,
  type YAggregateOption,
  type EncodingShuffleLocks,
} from "@/lib/recommendations";
import { getDataBackedRecommendationReason } from "@/lib/recommendationEvidence";
import {
  encodingChannelLabels,
  encodingDirectionTip,
  encodingDirectionTitle,
  encodingPanelHints,
  CHART_LAYOUT_DIRECTIONS,
  CHART_Y_SCALE_OPTIONS,
  yLogScaleBlockedReason,
  type ChartLayoutDirection,
  type ChartYScaleOption,
  type ChartCapabilities,
  chartSupportsTrailId,
} from "@/lib/chartSupport";
import { chromeDomId, type ChartChromeTarget } from "@/lib/chartChromeLink";
import { CHART_TOOLTIP_MODES, type ChartTooltipMode } from "@/lib/chartTooltipMode";
import { TOP_N_OPTIONS, clampTopN, DEFAULT_TOP_N } from "@/lib/chartFacets";
import { GROUP_INTO_CHOICES } from "@/lib/channelGroups";
import {
  CHART_TIME_RANGES,
  applyChartTimeWindow,
  formatCustomTimeRange,
  isCustomTimeRange,
  parseCustomTimeRange,
  type ChartTimeRange,
} from "@/lib/chartTime";
import { chartNumber } from "@/lib/chartNumbers";
import type { ColumnInfo, QueryResult, ChartVisualOverrides } from "@/lib/store";
import type { ChartDefinition } from "@/lib/chartDefinitions";
import {
  EncodingSelectSlot,
  EncodingSlot,
  EncodingSectionLabel,
  ShuffleKeepRow,
  EmptySeriesColorSwatch,
  EmojiAssignments,
  SaveChartViewButton,
  IconToggleGroup,
  Ico,
  type EncodingOption,
} from "./chartPanelControls";
import { SpecParityBadge } from "../SpecParityBadge";

export type ChartPanelEncodingProps = {
  activeChart: ChartRecommendation;
  definition: ChartDefinition;
  caps: ChartCapabilities;
  columnStats: ColumnInfo[];
  sampleRows: QueryResult | null;
  vegaSpec: unknown;
  columnStatsLength: number;
  rowCount: number;
  totalRows: number;
  aggSummary: string;
  channelLabels: ReturnType<typeof encodingChannelLabels>;
  showX: boolean;
  showY: boolean;
  showColor: boolean;
  showSize: boolean;
  showZ: boolean;
  sizeInPrimary: boolean;
  kindBlurb: string | null;
  isDataCube: boolean;
  zChannelLabel: string;
  cubeAggregate: YAggregateOption;
  showAggregate: boolean;
  isHeat: boolean;
  aggregateField: string | null;
  effectiveAggregate: YAggregateOption;
  showRow: boolean;
  showTopN: boolean;
  groupIntoValue: number | null;
  groupFieldNote: string | null;
  showCompareY: boolean;
  showMarkPoints: boolean;
  showSymbolEnc: boolean;
  showOpacityEnc: boolean;
  showGlowOutline: boolean;
  splitField: string | null;
  splitCompatible: boolean;
  splitMode: "color" | "facet" | "both" | null;
  numericCols: ColumnInfo[];
  nominalForRow: ColumnInfo[];
  colType: (name: string) => string;
  timeColNames: string[];
  timeFieldActive: string | null;
  timeIdx: number;
  timeSpanMs: number;
  timeRangeChoices: ReturnType<typeof import("@/lib/chartTime").chartTimeRangeOptions>;
  timeWindowActive: ChartTimeRange;
  allColOptions: EncodingOption[];
  numericOptions: EncodingOption[];
  rowOptions: EncodingOption[];
  xColOptions: EncodingOption[];
  yColOptions: EncodingOption[];
  sizeColOptions: EncodingOption[];
  zColOptions: EncodingOption[];
  tooltipSelectedCount: number;
  extraChannelCount: number;
  panelHints: ReturnType<typeof encodingPanelHints>;
  showSeriesTools: boolean;
  xDistinct: number;
  topNChoices: ReadonlyArray<(typeof TOP_N_OPTIONS)[number]>;
  tableName: string;
  aiSuggestionReason: string | null;
  barStackMode: "grouped" | "stacked" | "percent";
  connectScatterTrail: boolean;
  showMarginals: boolean;
  lockedColorField: string | null;
  customRefLines: Record<string, { id: string; axis: "x" | "y"; value: number; value2?: number; label: string }[]>;
  chartVisualOverrides: ChartVisualOverrides;
  gateOptions: (slot: "x" | "y" | "color" | "size" | "z", opts: EncodingOption[]) => EncodingOption[];
  updateOverride: (key: keyof ChartVisualOverrides, value: number | string | boolean | undefined) => void;
  encodingLocks: EncodingShuffleLocks;
  dragOverSlot: "x" | "y" | "color" | "size" | "z" | null;
  activeChartOpen: boolean;
  vegaOpen: boolean;
  chartWhyOpen: boolean;
  tooltipOpen: boolean;
  refLineOpen: boolean;
  refLineAxis: "y" | "x";
  refLineValue: string;
  refLineLabel: string;
  moreChannelsOpen: boolean;
  specExpanded: boolean;
  specCopyOk: boolean;
  specJson: string;
  chartChromeFocus: { target: ChartChromeTarget; section?: string; source?: string } | null;
  kindSupport: (kind: ChartKind) => ReturnType<typeof chartKindDataSupport>;
  kindPreview: (kind: ChartKind) => ChartRecommendation | null;
  extraFromChart: () => Parameters<typeof createChartRec>[6];
  commitRec: (rec: ChartRecommendation, toastMsg?: string) => void;
  handleDragEnter: (slot: "x" | "y" | "color" | "size" | "z") => () => void;
  handleDragOver: (slot: "x" | "y" | "color" | "size" | "z") => (e: DragEvent) => void;
  handleDragLeave: () => void;
  handleDrop: (slot: "x" | "y" | "color" | "size" | "z") => (e: DragEvent) => void;
  applyEncoding: (slot: "x" | "y" | "color", colName: string) => boolean;
  applyEncodingExtra: (slot: "size" | "z" | "row" | "glow" | "outline" | "opacity" | "shape" | "emoji" | "y2", colName: string) => boolean;
  applySplitMode: (mode: "color" | "facet" | "both") => void;
  applyGroupInto: (n: number | null) => void;
  applyTopN: (n: number) => void;
  applyComparePrevious: (on: boolean) => void;
  applyTimeWindow: (next: { field?: string | null; range?: ChartTimeRange | null }) => void;
  applyTrailId: (colName: string | null) => void;
  patchChartExtra: (patch: Parameters<typeof createChartRec>[6]) => void;
  applyLayoutDirection: (dir: ChartLayoutDirection) => void;
  applyYScale: (scale: ChartYScaleOption) => void;
  applyChartType: (kind: ChartKind, prebuilt?: ChartRecommendation | null) => void;
  applyYAggregate: (agg: YAggregateOption) => void;
  applyTooltipFields: (fields: string[]) => void;
  applyTooltipKeyField: (col: string | null) => void;
  handleRandomize: () => void;
  handleRandomizeEncoding: () => void;
  toggleChannelInvert: (key: "size" | "color" | "opacity" | "glow" | "outline" | "z") => void;
  toggleEncodingLock: (key: keyof EncodingShuffleLocks) => void;
  handleCopySpec: () => void;
  focusChromeFromPanel: (target: ChartChromeTarget) => void;
  clearChromeFromPanel: () => void;
  setActiveChartOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  setVegaOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  setChartWhyOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  setTooltipOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  setRefLineOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  setRefLineAxis: (v: "y" | "x") => void;
  setRefLineValue: (v: string) => void;
  setRefLineLabel: (v: string) => void;
  setMoreChannelsOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  setSpecExpanded: (v: boolean | ((o: boolean) => boolean)) => void;
  setBarStackMode: (mode: "grouped" | "stacked" | "percent") => void;
  setConnectScatterTrail: (on: boolean) => void;
  setShowMarginals: (on: boolean) => void;
  setLockedColorField: (field: string | null) => void;
  addCustomRefLine: (chartId: string, axis: "x" | "y", value: number, label: string, value2?: number) => void;
  removeCustomRefLine: (chartId: string, id: string) => void;
  setToast: (msg: string, opts?: { undo?: boolean }) => void;
};

export default function ChartPanelEncoding(p: ChartPanelEncodingProps) {
  const {
    activeChart,
    caps,
    columnStats,
    sampleRows,
    rowCount,
    totalRows,
    aggSummary,
    channelLabels,
    showX,
    showY,
    showColor,
    showSize,
    showZ,
    sizeInPrimary,
    kindBlurb,
    isDataCube,
    zChannelLabel,
    cubeAggregate,
    showAggregate,
    isHeat,
    aggregateField,
    effectiveAggregate,
    showRow,
    showTopN,
    groupIntoValue,
    groupFieldNote,
    showCompareY,
    showMarkPoints: _showMarkPoints,
    showSymbolEnc,
    showOpacityEnc,
    showGlowOutline,
    splitField,
    splitCompatible,
    splitMode,
    numericOptions,
    gateOptions,
    tableName,
    xDistinct,
    chartVisualOverrides,
    updateOverride,
    colType,
    timeColNames,
    timeFieldActive,
    timeRangeChoices,
    timeWindowActive,
    xColOptions,
    yColOptions,
    sizeColOptions,
    zColOptions,
    rowOptions,
    allColOptions,
    tooltipSelectedCount,
    extraChannelCount,
    panelHints,
    showSeriesTools,
    topNChoices,
    aiSuggestionReason,
    barStackMode,
    connectScatterTrail,
    showMarginals,
    lockedColorField,
    customRefLines,
    encodingLocks,
    dragOverSlot,
    activeChartOpen,
    vegaOpen,
    chartWhyOpen,
    tooltipOpen,
    refLineOpen,
    refLineAxis,
    refLineValue,
    refLineLabel,
    moreChannelsOpen,
    specExpanded,
    specCopyOk,
    specJson,
    chartChromeFocus,
    kindSupport,
    kindPreview,
    extraFromChart,
    commitRec,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    applyEncoding,
    applyEncodingExtra,
    applySplitMode,
    applyGroupInto,
    applyTopN,
    applyComparePrevious,
    applyTimeWindow,
    applyTrailId,
    patchChartExtra,
    applyLayoutDirection,
    applyYScale,
    applyChartType,
    applyYAggregate,
    applyTooltipFields,
    applyTooltipKeyField,
    handleRandomize,
    handleRandomizeEncoding,
    toggleChannelInvert,
    toggleEncodingLock,
    handleCopySpec,
    focusChromeFromPanel,
    clearChromeFromPanel,
    setActiveChartOpen,
    setVegaOpen,
    setChartWhyOpen,
    setTooltipOpen,
    setRefLineOpen,
    setRefLineAxis,
    setRefLineValue,
    setRefLineLabel,
    setMoreChannelsOpen,
    setSpecExpanded,
    setBarStackMode: _setBarStackMode,
    setConnectScatterTrail,
    setShowMarginals,
    setLockedColorField,
    addCustomRefLine,
    removeCustomRefLine,
    setToast: _setToast,
  } = p;
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [showCustomDates, setShowCustomDates] = useState(false);
  const parsedCustom = parseCustomTimeRange(timeWindowActive);
  useEffect(() => {
    if (parsedCustom) {
      setCustomStart(parsedCustom.start);
      setCustomEnd(parsedCustom.end);
      setShowCustomDates(true);
    }
  }, [parsedCustom?.start, parsedCustom?.end]); // eslint-disable-line react-hooks/exhaustive-deps -- sync only when bounds change
  const canSortCategories = ["bar", "lollipop", "pareto", "funnel", "pyramid"].includes(activeChart.kind);
  const colorLocked = Boolean(encodingLocks.color || lockedColorField);

  const showTrailEntity =
    chartSupportsTrailId(activeChart.kind) &&
    (activeChart.kind === "globeTrail" || activeChart.kind === "arcMap");
  const trailColOptions = rowOptions;

  const yLogBlocked = useMemo(
    () => yLogScaleBlockedReason(activeChart.yField, columnStats),
    [activeChart.yField, columnStats],
  );
  const logScaleAllowed = yFieldSupportsLogScale(activeChart.yField, columnStats);

  const [dropAnnounce, setDropAnnounce] = useState("");
  useEffect(() => {
    if (!dragOverSlot) {
      setDropAnnounce("");
      return;
    }
    const slotLabels: Record<NonNullable<typeof dragOverSlot>, string> = {
      x: channelLabels.x,
      y: channelLabels.y,
      color: channelLabels.color,
      size: channelLabels.size,
      z: zChannelLabel,
    };
    setDropAnnounce(`Release to assign column to ${slotLabels[dragOverSlot]}`);
  }, [dragOverSlot, channelLabels, zChannelLabel]);

  const pyramidScaleControls =
    caps.pyramidScaleMode ? (
      <div className="flex flex-col gap-1.5 pl-0.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-2xs text-loom-muted shrink-0">Scale</span>
          <EncodingInfoTip
            label="About mirror scales"
            text="Same scale makes Left and Right bar lengths comparable. Separate scales keep each arm readable when magnitudes differ (e.g. cases vs deaths). Auto picks separate when one side is ~5× the other."
          />
          <div className="loom-seg" role="group" aria-label="Pyramid scale mode">
            {(
              [
                ["auto", "Auto"],
                ["shared", "Same"],
                ["independent", "Separate"],
              ] as const
            ).map(([mode, label]) => {
              const cur = activeChart.pyramidScaleMode ?? "auto";
              const on = cur === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={on}
                  onClick={() => patchChartExtra({ pyramidScaleMode: mode })}
                  className="loom-inspector-choice"
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        {activeChart.yField && activeChart.sizeField && activeChart.kind === "pyramid" && (
          <button
            type="button"
            className="self-start min-h-8 px-2.5 text-2xs rounded-md text-loom-muted border border-loom-border hover:border-loom-accent/40 hover:text-loom-text"
            onClick={() => {
              const rec = createChartRec(
                activeChart.kind,
                columnStats,
                activeChart.xField,
                activeChart.sizeField ?? null,
                activeChart.colorField,
                tableName,
                {
                  ...extraFromChart(),
                  sizeField: activeChart.yField ?? null,
                },
              );
              if (rec) commitRec(rec, "Swapped Left ↔ Right");
            }}
          >
            Swap Left ↔ Right
          </button>
        )}
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {dropAnnounce}
      </div>
      {/* Encoding */}
      <div className="loom-card overflow-hidden">
        <div className="space-y-2.5 px-2.5 py-3">
            {(() => {
              const curSupport = chartKindDataSupport(columnStats, activeChart.kind);
              if (!curSupport.ok) {
                return (
                  <div role="alert" className="rounded-md border border-loom-warning/40 bg-loom-warning/10 px-2.5 py-2 text-2xs text-loom-warning-text">
                    <span className="font-medium">Doesn’t fit this table:</span> {curSupport.reason}
                  </div>
                );
              }
              return null;
            })()}

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <div className="flex-1 min-w-0">
                  <ChartKindPicker
                    value={activeChart.kind}
                    support={kindSupport}
                    previewFor={kindPreview}
                    previewData={sampleRows ?? null}
                    onChange={(v, previewed) => {
                      if (!chartKindDataSupport(columnStats, v).ok) return;
                      applyChartType(v, previewed);
                    }}
                  />
                </div>
                {kindBlurb ? (
                  <EncodingInfoTip label="About this chart type" text={kindBlurb} />
                ) : null}
                <button
                  type="button"
                  onClick={handleRandomizeEncoding}
                  className="loom-btn-ghost h-8 w-8 p-0 shrink-0 border border-loom-border"
                  title="Shuffle fields — respects kept channels below. Chart type stays."
                  aria-label="Shuffle fields"
                >
                  <span aria-hidden className="text-sm leading-none">⟳</span>
                </button>
                <button
                  type="button"
                  onClick={handleRandomize}
                  className="loom-btn-ghost h-8 w-8 p-0 shrink-0 border border-loom-border hover:text-loom-accent"
                  title="Random chart — respects kept channels below."
                  aria-label="Randomize chart"
                >
                  <span aria-hidden className="text-sm leading-none">✦</span>
                </button>
              </div>
            </div>

            <ShuffleKeepRow
              tip="Only affects Shuffle fields (⟳) and Random chart (✦). Kept channels stay put; the rest reshuffle."
              chips={(
                [
                  { id: "kind", label: "Type", show: true as boolean },
                  { id: "x", label: channelLabels.x, show: showX },
                  { id: "y", label: channelLabels.y, show: showY },
                  { id: "color", label: channelLabels.color, show: showColor },
                  { id: "size", label: channelLabels.size, show: showSize },
                  { id: "z", label: zChannelLabel, show: showZ },
                ] as const
              )
                .filter((c) => c.show)
                .map((c) => ({
                  id: c.id,
                  label: c.label,
                  on: !!encodingLocks[c.id as keyof EncodingShuffleLocks],
                  onToggle: () => toggleEncodingLock(c.id as keyof EncodingShuffleLocks),
                }))}
            />

            <EncodingSectionLabel>Channels</EncodingSectionLabel>
            <div className="space-y-2">
              {showX && (
              <EncodingSlot
                label={channelLabels.x}
                value={activeChart.xField}
                options={xColOptions}
                typeHint={colType(activeChart.xField)}
                isDropActive={dragOverSlot === "x"}
                onDragEnter={handleDragEnter("x")}
                onDragOver={handleDragOver("x")}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop("x")}
                onChange={(v) => applyEncoding("x", v)}
                chromeTarget="x"
                chromeActive={chartChromeFocus?.target === "x"}
                  onChromeEnter={focusChromeFromPanel}
                  onChromeLeave={clearChromeFromPanel}
                />
              )}

              {showY && (
                <>
                  <EncodingSlot
                    label={channelLabels.y}
                    value={activeChart.yField ?? ""}
                    options={yColOptions}
                    allowEmpty
                    emptyLabel="—"
                    typeHint={activeChart.yField ? colType(activeChart.yField) : undefined}
                    isDropActive={dragOverSlot === "y"}
                    onDragEnter={handleDragEnter("y")}
                    onDragOver={handleDragOver("y")}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop("y")}
                    onChange={(v) => applyEncoding("y", v)}
                    chromeTarget="y"
                    chromeActive={chartChromeFocus?.target === "y"}
                    onChromeEnter={focusChromeFromPanel}
                    onChromeLeave={clearChromeFromPanel}
                  />
                  {showAggregate && !isHeat && (
                    <EncodingSelectSlot label="Agg" htmlFor="loom-y-agg" title="Aggregate">
                      <select
                        id="loom-y-agg"
                        value={effectiveAggregate}
                        onChange={(e) => applyYAggregate(e.target.value as YAggregateOption)}
                        className="loom-input loom-panel-select flex-1 w-full"
                        title="How values are summarized"
                      >
                        {Y_AGGREGATE_OPTIONS.map((opt) => (
                          <option
                            key={opt.value}
                            value={opt.value}
                            disabled={!activeChart.yField && opt.value !== "count"}
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </EncodingSelectSlot>
                  )}
                </>
              )}

              {showColor && !(activeChart.kind === "pyramid" || activeChart.kind === "slope") && (
                <EncodingSlot
                  label={channelLabels.color}
                  value={activeChart.colorField ?? ""}
                  options={gateOptions("color", isHeat ? numericOptions : allColOptions)}
                  allowEmpty
                  emptyLabel={isHeat ? "Row count" : "None"}
                  typeHint={activeChart.colorField ? colType(activeChart.colorField) : undefined}
                  isDropActive={dragOverSlot === "color"}
                  onDragEnter={handleDragEnter("color")}
                  onDragOver={handleDragOver("color")}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop("color")}
                  onChange={(v) => {
                    applyEncoding("color", v === "" ? "__none__" : v);
                    if (v && (lockedColorField || encodingLocks.color)) setLockedColorField(v);
                  }}
                  lock={activeChart.colorField ? {
                    on: colorLocked,
                    hint: colorLocked ? "Unlock color field" : "Lock color field across chart switches",
                    onToggle: () => toggleEncodingLock("color"),
                  } : null}
                  chromeTarget="color"
                  chromeActive={chartChromeFocus?.target === "color"}
                  onChromeEnter={focusChromeFromPanel}
                  onChromeLeave={clearChromeFromPanel}
                  invert={activeChart.colorField ? {
                    on: !!activeChart.channelInvert?.color,
                    hint: activeChart.channelInvert?.color
                      ? "Color is inverted — a high value uses the low end of the ramp"
                      : "Invert color — a high value uses the low end of the ramp",
                    onToggle: () => toggleChannelInvert("color"),
                  } : null}
                  trailing={
                    <>
                    {!activeChart.colorField && (
                      <p className="text-2xs text-loom-muted flex items-center gap-1.5 pl-0.5 pt-0.5">
                        <EmptySeriesColorSwatch />
                        <span>Single series uses the theme color until you map a field</span>
                      </p>
                    )}
                    {activeChart.kind === "bar" ? (
                      <div className="flex items-center gap-1.5 flex-wrap pl-0.5 pt-0.5">
                          <>
                            <span className="text-2xs text-loom-muted shrink-0">Layout</span>
                            <div className="loom-seg" role="group" aria-label="Bar layout">
                              {(["grouped", "stacked", "percent"] as const).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  aria-pressed={barStackMode === m}
                                  onClick={() => {
                                    if (columnStats.length === 0) return;
                                    const rec = createChartRec(
                                      activeChart.kind,
                                      columnStats,
                                      activeChart.xField,
                                      activeChart.yField,
                                      activeChart.colorField,
                                      tableName,
                                      { ...extraFromChart(), barStackMode: m },
                                    );
                                    if (rec) commitRec(rec);
                                  }}
                                  className="loom-seg-item loom-seg-btn capitalize"
                                >
                                  {m}
                                </button>
                              ))}
                            </div>
                          </>
                      </div>
                    ) : null}
                    </>
                  }
                />
              )}
              {caps.groupChannels && (
                <div className="space-y-1 pl-0.5">
                  <div className="flex items-center gap-2">
                    <label className="text-2xs text-loom-muted shrink-0 flex items-center gap-1" htmlFor="loom-group-into">
                      Group into
                      <EncodingInfoTip
                        label="About grouping"
                        text="Chunk a color or shape field that has many values. Numbers become ranges — a hundred values can become 10 bands. Categories keep the largest names and roll the rest into Other."
                      />
                    </label>
                    <select
                      id="loom-group-into"
                      value={groupIntoValue ?? ""}
                      onChange={(e) => applyGroupInto(e.target.value === "" ? null : Number(e.target.value))}
                      className="loom-input loom-panel-select flex-1"
                      title="How many groups color and shape collapse into"
                    >
                      <option value="">Each value</option>
                      {GROUP_INTO_CHOICES.map((n) => (
                        <option key={n} value={n}>
                          {n} groups
                        </option>
                      ))}
                      {groupIntoValue != null && !(GROUP_INTO_CHOICES as readonly number[]).includes(groupIntoValue) && (
                        <option value={groupIntoValue}>{groupIntoValue} groups</option>
                      )}
                    </select>
                  </div>
                  {groupFieldNote && (
                    <p className="text-2xs text-loom-muted pl-0.5">{groupFieldNote}</p>
                  )}
                </div>
              )}
              {isHeat && (
                <EncodingSelectSlot label="Heat agg" htmlFor="loom-heat-agg" title="How each cell summarizes its heat measure">
                  <select id="loom-heat-agg" value={effectiveAggregate} onChange={(e) => applyYAggregate(e.target.value as YAggregateOption)} className="loom-input loom-panel-select flex-1 w-full">
                    {Y_AGGREGATE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value} disabled={!aggregateField && opt.value !== "count"}>{opt.label}</option>)}
                  </select>
                </EncodingSelectSlot>
              )}
              {showRow && (
                <EncodingSlot
                  label="Facet"
                  value={activeChart.rowField ?? ""}
                  options={rowOptions}
                  allowEmpty
                  emptyLabel="None"
                  typeHint={activeChart.rowField ? colType(activeChart.rowField) : undefined}
                  onChange={(v) => applyEncodingExtra("row", v === "" ? "__none__" : v)}
                  info="Small multiples — one panel per category (max 8). Color overlays series in one plot; Facet splits panels."
                />
              )}
              {showRow && splitCompatible && splitField && (
                <div className="space-y-1 pl-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-2xs text-loom-muted shrink-0 flex items-center gap-1">
                      Split
                      <EncodingInfoTip
                        label="About Split"
                        text="Same field as Color or Facet — Color overlays, Facet splits panels, Both colors within each facet."
                      />
                    </span>
                    <div className="loom-seg" role="group" aria-label="Color versus facet split">
                      {(
                        [
                          ["color", "Color"],
                          ["facet", "Facet"],
                          ["both", "Both"],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={splitMode === mode}
                          onClick={() => applySplitMode(mode)}
                          className="loom-inspector-choice"
                          title={
                            mode === "color"
                              ? "Overlay series by color in one plot"
                              : mode === "facet"
                                ? "Small multiples (one panel per value)"
                                : "Color within each facet panel"
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {showTopN && (
                <div className="space-y-1 pl-0.5">
                  <div className="flex items-center gap-2">
                    <label className="text-2xs text-loom-muted shrink-0 flex items-center gap-1" htmlFor="loom-top-n">
                      Top N
                      <EncodingInfoTip
                        label="About Top N"
                        text="Keep the largest categories by value; the rest roll into Other or drop, depending on the chart."
                      />
                    </label>
                    <select
                      id="loom-top-n"
                      value={clampTopN(activeChart.topN, DEFAULT_TOP_N)}
                      onChange={(e) => applyTopN(Number(e.target.value))}
                      className="loom-input loom-panel-select flex-1"
                      title="How many categories to keep (ranked by value)"
                    >
                      {(topNChoices.length > 0 ? topNChoices : TOP_N_OPTIONS).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                          {xDistinct > 0 && opt.value >= xDistinct ? " (all)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              {canSortCategories && (
                <div className="flex items-center gap-2 pl-0.5">
                  <label className="text-2xs text-loom-muted shrink-0" htmlFor="loom-sort-order">
                    Sort
                  </label>
                  <select
                    id="loom-sort-order"
                    value={activeChart.sortOrder ?? "auto"}
                    onChange={(e) => {
                      const val = e.target.value as ChartSortOrder;
                      patchChartExtra({ sortOrder: val === "auto" ? null : val });
                    }}
                    className="loom-input loom-panel-select flex-1"
                    title="Order categories by value, label, or source order"
                  >
                    {CHART_SORT_ORDERS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {caps.layoutDirection && (
                // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover highlights chart chrome; controls inside are buttons
                <div
                  id={chromeDomId("direction")}
                  className={`space-y-1 pl-0.5 rounded-md transition-colors ${
                    chartChromeFocus?.target === "direction" ? "ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1 -ml-1" : ""
                  }`}
                  onMouseEnter={() => focusChromeFromPanel("direction")}
                  onMouseLeave={clearChromeFromPanel}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-2xs text-loom-muted shrink-0 flex items-center gap-1">
                      Direction
                      <EncodingInfoTip
                        label="About Direction"
                        text={encodingDirectionTip(activeChart.kind)}
                      />
                    </span>
                    <div className="loom-seg" role="group" aria-label="Chart direction">
                      {CHART_LAYOUT_DIRECTIONS.map((d) => {
                        const cur = activeChart.layoutDirection ?? "auto";
                        const on = cur === d.value;
                        return (
                          <button
                            key={d.value}
                            type="button"
                            onClick={() => applyLayoutDirection(d.value)}
                            className="loom-inspector-choice"
                            title={encodingDirectionTitle(activeChart.kind, d.value)}
                            aria-pressed={on}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              {caps.yScale && (
                // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover highlights chart chrome; controls inside are buttons
                <div
                  id={chromeDomId("yScale")}
                  className={`flex items-center gap-1.5 flex-wrap pl-0.5 rounded-md transition-colors ${
                    chartChromeFocus?.target === "yScale" ? "ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1 -ml-1" : ""
                  }`}
                  onMouseEnter={() => focusChromeFromPanel("yScale")}
                  onMouseLeave={clearChromeFromPanel}
                >
                  <span className="text-2xs text-loom-muted shrink-0 flex items-center gap-1">
                    Y scale
                    <EncodingInfoTip
                      label="About Y scale"
                      text="Log and symlog stretch tall ranges so small values stay readable. Symlog keeps zero; log needs positive values."
                    />
                  </span>
                  <div className="loom-seg" role="group" aria-label="Y axis scale">
                    {CHART_Y_SCALE_OPTIONS.map((s) => {
                      const cur = activeChart.yScale ?? "linear";
                      const on = cur === s.value;
                      const logDisabled = s.value === "log" && !logScaleAllowed;
                      return (
                        <button
                          key={s.value}
                          type="button"
                          disabled={logDisabled}
                          onClick={() => applyYScale(s.value)}
                          className="loom-inspector-choice disabled:opacity-45 disabled:cursor-not-allowed"
                          title={logDisabled && yLogBlocked ? yLogBlocked : s.title}
                          aria-pressed={on}
                          aria-disabled={logDisabled || undefined}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                  {yLogBlocked ? (
                    <p className="text-2xs text-loom-muted leading-snug w-full basis-full pl-0.5" role="status">
                      {yLogBlocked}
                    </p>
                  ) : null}
                </div>
              )}
              {showCompareY && (
                <EncodingSlot
                  label="Compare Y"
                  value={activeChart.y2Field ?? ""}
                  options={numericOptions.filter((o) => o.value !== activeChart.yField)}
                  allowEmpty
                  emptyLabel="None"
                  typeHint={activeChart.y2Field ? colType(activeChart.y2Field) : undefined}
                  onChange={(v) => applyEncodingExtra("y2", v === "" ? "__none__" : v)}
                />
              )}
              {caps.comparePrevious && (
                <label className="flex items-center gap-1.5 text-2xs text-loom-muted cursor-pointer pl-0.5">
                  <input
                    type="checkbox"
                    aria-label="Overlay earlier half (compare)"
                    checked={!!activeChart.comparePrevious}
                    onChange={(e) => applyComparePrevious(e.target.checked)}
                    className="rounded border-loom-border accent-loom-accent"
                  />
                  Overlay earlier half (compare)
                  <EncodingInfoTip
                    label="About earlier-half compare"
                    text="Splits ordered categories or time along X in half and draws the earlier half as a ghost overlay on the later half — a quick before/after without a second measure."
                  />
                </label>
              )}
              {caps.deltaDisplay && (
                <div className="flex items-center gap-1.5 flex-wrap pl-0.5">
                  <span className="text-2xs text-loom-muted shrink-0">Delta</span>
                  <EncodingInfoTip
                    label="About delta"
                    text="Annotate each row with the change from Start→End or Left→Right: signed difference (Δ) or percent change. Works on dumbbell, slope, and mirror pyramid."
                  />
                  <div className="loom-seg" role="group" aria-label="Delta display">
                    {(
                      [
                        ["off", "Off"],
                        ["diff", "Δ"],
                        ["pct", "%"],
                      ] as const
                    ).map(([mode, label]) => {
                      const cur = activeChart.deltaDisplay ?? "off";
                      const on = cur === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={on}
                          onClick={() => patchChartExtra({ deltaDisplay: mode })}
                          className="loom-inspector-choice"
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {pyramidScaleControls}
              {timeColNames.length > 0 && (
                <>
                  <EncodingSlot
                    label="Time"
                    value={timeFieldActive ?? ""}
                    options={timeColNames.map((n) => ({ value: n, label: n }))}
                    allowEmpty
                    emptyLabel="None"
                    typeHint={timeFieldActive ? colType(timeFieldActive) : undefined}
                    onChange={(v) =>
                      applyTimeWindow({
                        field: v === "" || v === "__none__" ? null : v,
                        range: v === "" || v === "__none__" ? "all" : timeWindowActive,
                      })
                    }
                  />
                  <div className="flex items-center gap-1.5 flex-wrap pl-0.5">
                    <span className="text-2xs text-loom-muted shrink-0">Window</span>
                    <div className="flex gap-1 flex-wrap">
                      {timeRangeChoices.filter((r) => !isCustomTimeRange(r)).map((r) => {
                        const spec = CHART_TIME_RANGES.find((x) => x.value === r);
                        const on = timeWindowActive === r && !showCustomDates;
                        return (
                          <button
                            key={r}
                            type="button"
                            aria-pressed={on}
                            disabled={!timeFieldActive && r !== "all"}
                            onClick={() => {
                              setShowCustomDates(false);
                              applyTimeWindow({ field: timeFieldActive, range: r });
                            }}
                            className="loom-inspector-choice"
                            title={spec?.label ?? r}
                          >
                            {spec?.short ?? r}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={showCustomDates || isCustomTimeRange(timeWindowActive)}
                        disabled={!timeFieldActive}
                        onClick={() => setShowCustomDates((v) => !v)}
                        className="loom-inspector-choice"
                        title="Custom date range"
                      >
                        Custom
                      </button>
                    </div>
                  </div>
                  {(showCustomDates || isCustomTimeRange(timeWindowActive)) && timeFieldActive && (
                    <div className="flex items-center gap-1.5 pl-0.5 flex-wrap">
                      <label className="text-2xs text-loom-muted flex items-center gap-1">
                        <span className="sr-only">Start date</span>
                        <input
                          type="date"
                          aria-label="Start date"
                          value={customStart}
                          onChange={(e) => {
                            const s = e.target.value;
                            setCustomStart(s);
                            const next = formatCustomTimeRange(s, customEnd);
                            if (next) applyTimeWindow({ field: timeFieldActive, range: next });
                          }}
                          className="loom-input text-2xs py-0.5 px-1.5"
                        />
                      </label>
                      <span className="text-2xs text-loom-muted" aria-hidden>–</span>
                      <label className="text-2xs text-loom-muted flex items-center gap-1">
                        <span className="sr-only">End date</span>
                        <input
                          type="date"
                          aria-label="End date"
                          value={customEnd}
                          onChange={(e) => {
                            const end = e.target.value;
                            setCustomEnd(end);
                            const next = formatCustomTimeRange(customStart, end);
                            if (next) applyTimeWindow({ field: timeFieldActive, range: next });
                          }}
                          className="loom-input text-2xs py-0.5 px-1.5"
                        />
                      </label>
                    </div>
                  )}
                  {!timeFieldActive && (
                    <p className="text-2xs text-loom-muted pl-0.5">
                      Pick a Time column above to enable window chips (Last 24h, 7d, …).
                    </p>
                  )}
                  {timeWindowActive !== "all" && sampleRows && (
                    <p className="text-2xs text-loom-muted pl-0.5">
                      {(() => {
                        const slice = applyChartTimeWindow(sampleRows.rows, sampleRows.columns, {
                          timeWindowField: timeFieldActive,
                          timeWindow: timeWindowActive,
                        });
                        if (!slice.filtered) {
                          return "Window uses the wall clock for live data, or the newest sample time for historical files.";
                        }
                        const modeHint =
                          slice.mode === "forward"
                            ? "upcoming from now"
                            : slice.mode === "wall"
                              ? "wall clock"
                              : "from newest sample";
                        return `Showing ${slice.kept.toLocaleString()} / ${slice.total.toLocaleString()} rows (${modeHint})`;
                      })()}
                    </p>
                  )}
                </>
              )}
              {showTrailEntity && (
                <EncodingSlot
                  label="Trail entity"
                  value={activeChart.trailId ?? ""}
                  options={trailColOptions}
                  allowEmpty
                  emptyLabel="Color / row order"
                  typeHint={activeChart.trailId ? colType(activeChart.trailId) : undefined}
                  onChange={(v) => applyTrailId(v === "" ? null : v)}
                  info="Groups path segments by entity (flight id, vessel, …). Sort along Time when set; otherwise row order within each group."
                />
              )}
              {showZ && (
                <EncodingSlot
                  label={zChannelLabel}
                  value={activeChart.zField ?? ""}
                  options={zColOptions}
                  allowEmpty={!isDataCube}
                  emptyLabel="Auto"
                  typeHint={activeChart.zField ? colType(activeChart.zField) : undefined}
                  isDropActive={dragOverSlot === "z"}
                  onDragEnter={handleDragEnter("z")}
                  onDragOver={handleDragOver("z")}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop("z")}
                  onChange={(v) => applyEncodingExtra("z", v === "" ? "__none__" : v)}
                  invert={activeChart.zField ? {
                    on: !!activeChart.channelInvert?.z,
                    hint: activeChart.channelInvert?.z
                      ? "Depth is inverted — a high value sits at the low end"
                      : "Invert depth — a high value sits at the low end",
                    onToggle: () => toggleChannelInvert("z"),
                  } : null}
                  info={
                    isDataCube
                      ? "Third cube axis — stacks rows × columns into depth slices."
                      : activeChart.kind === "quakeTerrain"
                        ? "Cell height on the isometric floor — mean value per grid cell."
                        : "Third spatial axis for 3D scatter (numeric)."
                  }
                />
              )}
              {showSize && sizeInPrimary && (
                <>
                  <EncodingSlot
                    label={channelLabels.size}
                    value={activeChart.sizeField ?? ""}
                    options={sizeColOptions}
                    allowEmpty
                    emptyLabel={isDataCube ? "Row count" : "None"}
                    typeHint={activeChart.sizeField ? colType(activeChart.sizeField) : undefined}
                    isDropActive={dragOverSlot === "size"}
                    onDragEnter={handleDragEnter("size")}
                    onDragOver={handleDragOver("size")}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop("size")}
                    onChange={(v) => applyEncodingExtra("size", v === "" ? "__none__" : v)}
                    invert={activeChart.kind !== "connectedScatter" && (activeChart.sizeField || isDataCube) ? {
                      on: !!activeChart.channelInvert?.size,
                      always: isDataCube && !activeChart.sizeField,
                      hint: activeChart.channelInvert?.size
                        ? "Size is inverted — a large number draws a small mark"
                        : "Invert size — a large number draws a small mark",
                      onToggle: () => toggleChannelInvert("size"),
                    } : null}
                    chromeTarget="size"
                    chromeActive={chartChromeFocus?.target === "size"}
                    onChromeEnter={focusChromeFromPanel}
                    onChromeLeave={clearChromeFromPanel}
                  />
                  {isDataCube && (
                    <EncodingSelectSlot label="Agg" htmlFor="loom-cube-agg" title="Aggregate">
                      <select
                        id="loom-cube-agg"
                        value={cubeAggregate}
                        onChange={(e) => applyYAggregate(e.target.value as YAggregateOption)}
                        disabled={!activeChart.sizeField}
                        className="loom-input loom-panel-select flex-1 w-full"
                        title="How each cell's rows are summarized"
                      >
                        {Y_AGGREGATE_OPTIONS.filter((opt) => opt.value !== "count" || !activeChart.sizeField).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </EncodingSelectSlot>
                  )}
                </>
              )}
            </div>

            {(showSize || showGlowOutline || showOpacityEnc || showSymbolEnc) && (
              <div className="space-y-2">
                <button
                  type="button"
                  aria-expanded={moreChannelsOpen}
                  aria-controls="loom-more-channels-panel"
                  onClick={() => setMoreChannelsOpen((o) => !o)}
                  className="flex w-full items-center justify-between text-2xs text-loom-muted hover:text-loom-text py-1"
                >
                  <span>
                    More channels
                    {extraChannelCount > 0
                      ? ` · ${[
                          showSize && !sizeInPrimary && activeChart.sizeField ? channelLabels.size : null,
                          showGlowOutline && activeChart.glowField ? "Glow" : null,
                          showGlowOutline && activeChart.outlineField ? "Outline" : null,
                          showOpacityEnc && activeChart.opacityField ? "Opacity" : null,
                          showSymbolEnc && activeChart.shapeField ? "Shape" : null,
                          showSymbolEnc && activeChart.emojiField ? "Emoji" : null,
                        ]
                          .filter(Boolean)
                          .join(", ")}`
                      : ""}
                  </span>
                  <span aria-hidden>{moreChannelsOpen ? "▼" : "▶"}</span>
                </button>
                {moreChannelsOpen && (
                  <div id="loom-more-channels-panel" className="space-y-2">
                    {showSize && !sizeInPrimary && (
                      <EncodingSlot
                        label={channelLabels.size}
                        value={activeChart.sizeField ?? ""}
                        options={sizeColOptions}
                        allowEmpty
                        typeHint={activeChart.sizeField ? colType(activeChart.sizeField) : undefined}
                        isDropActive={dragOverSlot === "size"}
                        onDragEnter={handleDragEnter("size")}
                        onDragOver={handleDragOver("size")}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop("size")}
                        onChange={(v) => applyEncodingExtra("size", v === "" ? "__none__" : v)}
                        invert={activeChart.sizeField ? {
                          on: !!activeChart.channelInvert?.size,
                          hint: activeChart.channelInvert?.size
                            ? "Size is inverted — a large number draws a small mark"
                            : "Invert size — a large number draws a small mark",
                          onToggle: () => toggleChannelInvert("size"),
                        } : null}
                      />
                    )}
                    {showGlowOutline && (
                      <>
                        <EncodingSlot
                          label="Glow"
                          value={activeChart.glowField ?? ""}
                          options={allColOptions}
                          allowEmpty
                          onChange={(v) => applyEncodingExtra("glow", v === "" ? "__none__" : v)}
                          invert={activeChart.glowField ? {
                            on: !!activeChart.channelInvert?.glow,
                            hint: activeChart.channelInvert?.glow
                              ? "Glow is inverted — a high value glows less"
                              : "Invert glow — a high value glows less",
                            onToggle: () => toggleChannelInvert("glow"),
                          } : null}
                          info="Column turns glow on/off or scales intensity per point (scatter)."
                        />
                        <EncodingSlot
                          label="Outline"
                          value={activeChart.outlineField ?? ""}
                          options={allColOptions}
                          allowEmpty
                          onChange={(v) => applyEncodingExtra("outline", v === "" ? "__none__" : v)}
                          invert={activeChart.outlineField ? {
                            on: !!activeChart.channelInvert?.outline,
                            hint: activeChart.channelInvert?.outline
                              ? "Outline is inverted — a high value draws a thinner stroke"
                              : "Invert outline — a high value draws a thinner stroke",
                            onToggle: () => toggleChannelInvert("outline"),
                          } : null}
                          info="Column turns stroke on/off or scales outline width per point."
                        />
                      </>
                    )}
                    {showOpacityEnc && (
                      <EncodingSlot
                        label="Opacity"
                        value={activeChart.opacityField ?? ""}
                        options={allColOptions}
                        allowEmpty
                        onChange={(v) => applyEncodingExtra("opacity", v === "" ? "__none__" : v)}
                        invert={activeChart.opacityField ? {
                          on: !!activeChart.channelInvert?.opacity,
                          hint: activeChart.channelInvert?.opacity
                            ? "Opacity is inverted — a high value draws faint"
                            : "Invert opacity — a high value draws faint",
                          onToggle: () => toggleChannelInvert("opacity"),
                        } : null}
                        info="Per-point opacity from a column (separate from Visual → Opacity)."
                      />
                    )}
                    {showSymbolEnc && (
                      <>
                        <EncodingSlot
                          label="Shape by category"
                          value={activeChart.shapeField ?? ""}
                          options={allColOptions}
                          allowEmpty
                          onChange={(v) => applyEncodingExtra("shape", v === "" ? "__none__" : v)}
                          info="Cycles distinct values through the marker palette. Selecting this clears Emoji from column."
                        />
                        <EncodingSlot
                          label="Emoji from column"
                          value={activeChart.emojiField ?? ""}
                          options={allColOptions}
                          allowEmpty
                          onChange={(v) => applyEncodingExtra("emoji", v === "" ? "__none__" : v)}
                          info="Each category keeps its own symbol. Picking a column clears Shape by category."
                        />
                        {activeChart.emojiField && sampleRows && (
                          <EmojiAssignments
                            field={activeChart.emojiField}
                            rows={sampleRows.rows}
                            columns={sampleRows.columns}
                            map={activeChart.emojiMap ?? null}
                            onAssign={(emojiMap) =>
                              patchChartExtra({
                                emojiField: activeChart.emojiField,
                                emojiMap,
                                shapeField: null,
                              })
                            }
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {showSeriesTools && (
              <div className="space-y-2 border-t border-loom-border/70 pt-2">
                <EncodingSectionLabel>Series tools</EncodingSectionLabel>
                {caps.rollingWindow && (
                  <div className="flex items-center gap-1.5 flex-wrap pl-0.5">
                    <span className="text-2xs text-loom-muted shrink-0">Rolling</span>
                    <div className="loom-seg" role="group" aria-label="Rolling mean window">
                      {(
                        [
                          [null, "Off"],
                          [7, "7"],
                          [30, "30"],
                        ] as const
                      ).map(([w, label]) => {
                        const on = (activeChart.rollingWindow ?? null) === w;
                        return (
                          <button
                            key={label}
                            type="button"
                            aria-pressed={on}
                            onClick={() => patchChartExtra({ rollingWindow: w })}
                            className="loom-inspector-choice"
                            title={w ? `${w}-point rolling mean along X` : "No rolling mean"}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {caps.seriesNormalize && (
                  <div className="flex items-center gap-1.5 flex-wrap pl-0.5">
                    <span className="text-2xs text-loom-muted shrink-0">Normalize</span>
                    <div className="loom-seg" role="group" aria-label="Series normalize">
                      {(
                        [
                          [null, "Off"],
                          ["index100", "Index 100"],
                          ["zscore", "Z-score"],
                        ] as const
                      ).map(([mode, label]) => {
                        const on = (activeChart.seriesNormalize ?? null) === mode;
                        return (
                          <button
                            key={label}
                            type="button"
                            aria-pressed={on}
                            onClick={() => patchChartExtra({ seriesNormalize: mode })}
                            className="loom-inspector-choice"
                            title={
                              mode === "index100"
                                ? "Rebase each series so the first point is 100"
                                : mode === "zscore"
                                  ? "Z-score each series for a common scale"
                                  : "Raw values"
                            }
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {caps.residualOverlay && (
                  <label className="flex items-center gap-1.5 text-2xs text-loom-muted cursor-pointer pl-0.5 min-h-8">
                    <input
                      type="checkbox"
                      aria-label="Residual stems"
                      checked={!!activeChart.residualOverlay}
                      onChange={(e) => patchChartExtra({ residualOverlay: e.target.checked })}
                      className="rounded border-loom-border accent-loom-accent"
                    />
                    <span className="flex items-center gap-1">
                      Residual stems
                      <EncodingInfoTip
                        label="About residual stems"
                        text="Draws a stem from each point to a linear fit — useful for spotting curvature and outliers."
                      />
                    </span>
                  </label>
                )}
                {caps.anomalyHighlight && (
                  <label className="flex items-center gap-1.5 text-2xs text-loom-muted cursor-pointer pl-0.5 min-h-8">
                    <input
                      type="checkbox"
                      aria-label="Highlight anomalies"
                      checked={!!activeChart.anomalyHighlight}
                      onChange={(e) => patchChartExtra({ anomalyHighlight: e.target.checked })}
                      className="rounded border-loom-border accent-loom-accent"
                    />
                    <span className="flex items-center gap-1">
                      Highlight anomalies
                      <EncodingInfoTip
                        label="About anomalies"
                        text="Emphasizes points with large |z| relative to the series — high or low outliers."
                      />
                    </span>
                  </label>
                )}
                {caps.wordCloudMode && (
                  <div className="flex items-center gap-1.5 flex-wrap pl-0.5">
                    <span className="text-2xs text-loom-muted shrink-0">Layout</span>
                    <div className="loom-seg" role="group" aria-label="Word cloud layout">
                      {(
                        [
                          ["cloud", "Cloud"],
                          ["compare", "Compare"],
                          ["grid", "Grid"],
                        ] as const
                      ).map(([mode, label]) => {
                        const cur = activeChart.wordCloudMode ?? "cloud";
                        const on = cur === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={on}
                            onClick={() => patchChartExtra({ wordCloudMode: mode === "cloud" ? null : mode })}
                            className="loom-inspector-choice"
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {caps.bumpMode && (
                  <div className="flex items-center gap-1.5 flex-wrap pl-0.5">
                    <span className="text-2xs text-loom-muted shrink-0">Bump</span>
                    <div className="loom-seg" role="group" aria-label="Bump mode">
                      {(
                        [
                          ["rank", "Rank"],
                          ["delta", "Δ rank"],
                        ] as const
                      ).map(([mode, label]) => {
                        const cur = activeChart.bumpMode ?? "rank";
                        const on = cur === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={on}
                            onClick={() => patchChartExtra({ bumpMode: mode })}
                            className="loom-inspector-choice"
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {panelHints.length > 0 && (
              <div className="space-y-1.5" role="status" aria-live="polite">
                {panelHints.map((h) => (
                  <div
                    key={h.id}
                    role={h.level === "error" ? "alert" : undefined}
                    className={`rounded-md border px-2.5 py-2 text-2xs leading-snug flex flex-col gap-1.5 ${
                      h.level === "error"
                        ? "border-loom-error/40 bg-loom-error/10 text-loom-error"
                        : h.level === "warn"
                          ? "border-loom-warning/40 bg-loom-warning/10 text-loom-warning-text"
                          : "border-loom-border bg-loom-elevated/50 text-loom-muted"
                    }`}
                  >
                    <span>{h.message}</span>
                    {h.fix && (
                      <button
                        type="button"
                        onClick={() => {
                          const patch = { ...h.fix!.patch } as NonNullable<Parameters<typeof createChartRec>[6]>;
                          if (patch.barStackMode === null) patch.barStackMode = undefined;
                          const rec = createChartRec(
                            activeChart.kind,
                            columnStats,
                            activeChart.xField,
                            activeChart.yField,
                            activeChart.colorField,
                            tableName,
                            { ...extraFromChart(), ...patch },
                          );
                          if (rec) commitRec(rec, `Applied: ${h.fix!.label}`);
                        }}
                        className="self-start text-2xs font-medium px-2 py-0.5 rounded border border-loom-accent/40 bg-loom-accent/10 text-loom-accent hover:bg-loom-accent/20"
                      >
                        {h.fix.label}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-loom-border/70 pt-2 space-y-2">
              <button
                type="button"
                aria-expanded={tooltipOpen}
                aria-controls="loom-tooltip-panel"
                onClick={() => setTooltipOpen((o) => !o)}
                className="flex w-full items-center justify-between text-2xs text-loom-muted hover:text-loom-text py-1"
              >
                <span>
                  Tooltip
                  {chartVisualOverrides.tooltipMode && chartVisualOverrides.tooltipMode !== "auto"
                    ? ` · ${chartVisualOverrides.tooltipMode}`
                    : " · on"}
                  {tooltipSelectedCount > 0
                    ? ` · ${tooltipSelectedCount} fields`
                    : ""}
                </span>
                <span aria-hidden>{tooltipOpen ? "▼" : "▶"}</span>
              </button>
              {tooltipOpen && (
                <div id="loom-tooltip-panel" className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1 min-w-0">
                      <IconToggleGroup
                        label="Style"
                        value={(chartVisualOverrides.tooltipMode ?? "auto") as ChartTooltipMode}
                        onChange={(v) => updateOverride("tooltipMode", v === "auto" ? undefined : v)}
                        options={CHART_TOOLTIP_MODES.map((m) => ({
                          value: m.value,
                          label: m.title,
                          icon:
                            m.value === "auto"
                              ? Ico.tipAuto
                              : m.value === "hover"
                                ? Ico.tipHover
                                : m.value === "glass"
                                  ? Ico.tipGlass
                                  : m.value === "dock"
                                    ? Ico.tipDock
                                    : m.value === "compact"
                                      ? Ico.tipCompact
                                      : Ico.tipOff,
                        }))}
                      />
                    </div>
                    <EncodingInfoTip
                      label="About tooltip style"
                      text={
                        (chartVisualOverrides.tooltipMode ?? "auto") === "auto"
                          ? "Auto: float on desktop, frosted sheet on phone — so a finger doesn’t cover the readout."
                          : (CHART_TOOLTIP_MODES.find((m) => m.value === chartVisualOverrides.tooltipMode)?.title ??
                            "Choose how hover readouts appear.")
                      }
                    />
                  </div>
                  {!caps.tooltipHover && (
                    <p className="text-2xs text-loom-muted leading-snug flex items-center gap-1">
                      No hover on this type
                      <EncodingInfoTip
                        label="About tooltips for this type"
                        text="Hover tooltips aren’t available for this chart type yet — field picks still save for share and when you switch kinds."
                      />
                    </p>
                  )}
                  <p className="text-2xs text-loom-muted pl-0.5">Show in tooltip</p>
                  <div className="flex flex-wrap gap-1.5">
                    {columnStats.map((c) => {
                      const on = activeChart.tooltipFields?.includes(c.name) ?? false;
                      return (
                        <button
                          key={c.name}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            const cur = new Set(activeChart.tooltipFields ?? []);
                            if (on) cur.delete(c.name);
                            else cur.add(c.name);
                            applyTooltipFields([...cur]);
                          }}
                          className={`min-h-8 max-w-full px-2 py-1 rounded-md text-2xs border text-left leading-snug break-words transition-colors ${
                            on
                              ? "border-loom-accent/50 bg-loom-accent/15 text-loom-text"
                              : "border-loom-border text-loom-muted hover:border-loom-accent/30 hover:text-loom-text"
                          }`}
                          title={c.data_type}
                          aria-label={on ? `Remove ${c.name} from tooltip` : `Add ${c.name} to tooltip`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => applyTooltipFields([])}
                      className="text-2xs text-loom-muted hover:text-loom-text"
                      aria-label="Clear tooltip field picks — use the chart’s encoding fields"
                    >
                      Use the chart’s own fields
                    </button>
                  </div>
                  <EncodingSlot
                    label="Link"
                    value={activeChart.tooltipKeyField ?? ""}
                    options={allColOptions}
                    allowEmpty
                    emptyLabel="Same as X"
                    onChange={(v) => applyTooltipKeyField(v === "" ? null : v)}
                    info="Link key is used when you press L on the chart to filter by a value."
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 min-w-0">
              <p className="text-2xs text-loom-muted tabular-nums truncate min-w-0 flex-1" title={`${rowCount.toLocaleString()} rows · ${aggSummary}`}>
                {rowCount.toLocaleString()}
                {totalRows > rowCount ? ` / ${totalRows.toLocaleString()}` : ""} rows · {aggSummary}
              </p>
              <div className="shrink-0">
                <SaveChartViewButton />
              </div>
            </div>
          </div>
      </div>

      {/* Active chart — toggles & annotations */}
      <div className="loom-card overflow-hidden">
        <button
          type="button"
          aria-expanded={activeChartOpen}
          aria-controls="loom-active-chart-panel"
          onClick={() => setActiveChartOpen((o) => !o)}
          className="w-full flex items-center justify-between px-2.5 py-2 text-left hover:bg-loom-elevated/50 transition-colors"
        >
          <span className="text-xs font-semibold text-loom-text">Active chart</span>
          <span className="text-loom-muted text-xs" aria-hidden>{activeChartOpen ? "▼" : "▶"}</span>
        </button>
        {activeChartOpen && (
          <div id="loom-active-chart-panel" className="space-y-2 px-2.5 pb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="loom-badge capitalize">{activeChart.kind}</span>
              <button
                type="button"
                className="text-2xs text-loom-muted hover:text-loom-text border-b border-dotted border-loom-muted/40"
                aria-expanded={chartWhyOpen}
                onClick={() => setChartWhyOpen((o) => !o)}
              >
                Why this chart?
              </button>
            </div>
            {chartWhyOpen && (
              <p className="text-2xs text-loom-label leading-snug" role="note">
                {aiSuggestionReason ?? getDataBackedRecommendationReason(activeChart, sampleRows, columnStats)}
              </p>
            )}
            {caps.scatterExtras && (
              <div className="mt-2 space-y-1">
                <label className="flex items-center gap-1.5 text-2xs text-loom-muted cursor-pointer">
                  <input type="checkbox" checked={connectScatterTrail} onChange={(e) => setConnectScatterTrail(e.target.checked)} className="rounded border-loom-border accent-loom-accent" aria-label="Connect points (trail)" />
                  Connect points (trail)
                </label>
                <label className="flex items-center gap-1.5 text-2xs text-loom-muted cursor-pointer">
                  <input type="checkbox" checked={showMarginals} onChange={(e) => setShowMarginals(e.target.checked)} className="rounded border-loom-border accent-loom-accent" aria-label="Marginal distributions" />
                  Marginal distributions
                </label>
              </div>
            )}
            {/* Custom reference lines — inline builder with Mean / Median / Zero presets */}
            {caps.referenceLines && (
            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setRefLineOpen((o) => !o)}
                  aria-expanded={refLineOpen}
                  className="text-2xs text-loom-muted hover:text-loom-text font-medium"
                >
                  {refLineOpen ? "− Hide reference line builder" : "+ Add reference line"}
                </button>
                {(customRefLines[activeChart.id]?.length ?? 0) > 0 && (
                  <span className="text-2xs text-loom-muted tabular-nums">
                    {customRefLines[activeChart.id]!.length} active
                  </span>
                )}
              </div>
              {refLineOpen && (() => {
                const field = refLineAxis === "y" ? activeChart.yField : activeChart.xField;
                const colIdx = field && sampleRows ? sampleRows.columns.indexOf(field) : -1;
                const nums =
                  colIdx >= 0 && sampleRows
                    ? sampleRows.rows
                        .map((r) => chartNumber(r[colIdx]))
                        .filter((n) => Number.isFinite(n))
                        .sort((a, b) => a - b)
                    : [];
                const meanVal = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
                const medianVal = nums.length
                  ? nums.length % 2 === 1
                    ? nums[nums.length >> 1]!
                    : (nums[(nums.length >> 1) - 1]! + nums[nums.length >> 1]!) / 2
                  : null;
                const minVal = nums.length ? nums[0]! : null;
                const maxVal = nums.length ? nums[nums.length - 1]! : null;
                const commitRef = (valNum: number, lbl: string, val2?: number) => {
                  if (!Number.isFinite(valNum)) return;
                  addCustomRefLine(
                    activeChart.id,
                    refLineAxis,
                    valNum,
                    lbl.trim() || `${refLineAxis.toUpperCase()}=${valNum}`,
                    val2,
                  );
                  setRefLineValue("");
                  setRefLineLabel("");
                };
                return (
                  <div className="rounded border border-loom-border/80 bg-loom-surface/70 p-2 space-y-1.5">
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setRefLineAxis("y")}
                        className={`text-2xs px-1.5 py-0.5 rounded border ${refLineAxis === "y" ? "border-loom-accent bg-loom-accent/15 text-loom-accent" : "border-loom-border text-loom-muted"}`}
                      >
                        Y axis
                      </button>
                      <button
                        type="button"
                        onClick={() => setRefLineAxis("x")}
                        className={`text-2xs px-1.5 py-0.5 rounded border ${refLineAxis === "x" ? "border-loom-accent bg-loom-accent/15 text-loom-accent" : "border-loom-border text-loom-muted"}`}
                      >
                        X axis
                      </button>
                      {meanVal != null && (
                        <button
                          type="button"
                          onClick={() => commitRef(chartNumber(meanVal!.toPrecision(6)), "Mean")}
                          className="text-2xs px-1.5 py-0.5 rounded border border-loom-border text-loom-text hover:border-loom-accent"
                        >
                          + Mean
                        </button>
                      )}
                      {medianVal != null && (
                        <button
                          type="button"
                          onClick={() => commitRef(chartNumber(medianVal!.toPrecision(6)), "Median")}
                          className="text-2xs px-1.5 py-0.5 rounded border border-loom-border text-loom-text hover:border-loom-accent"
                        >
                          + Median
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => commitRef(0, "Zero")}
                        className="text-2xs px-1.5 py-0.5 rounded border border-loom-border text-loom-text hover:border-loom-accent"
                      >
                        + 0
                      </button>
                      {minVal != null && maxVal != null && minVal !== maxVal && (
                        <button
                          type="button"
                          onClick={() => commitRef(minVal, `Range ${minVal}–${maxVal}`, maxVal)}
                          className="text-2xs px-1.5 py-0.5 rounded border border-loom-border text-loom-text hover:border-loom-accent"
                        >
                          + Range
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="any"
                        value={refLineValue}
                        onChange={(e) => setRefLineValue(e.target.value)}
                        placeholder="Value"
                        aria-label="Reference line value"
                        className="loom-input w-20 text-2xs py-0.5 px-1.5 font-mono"
                      />
                      <input
                        type="text"
                        value={refLineLabel}
                        onChange={(e) => setRefLineLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && refLineValue.trim() !== "") {
                            commitRef(Number(refLineValue), refLineLabel);
                          }
                        }}
                        placeholder="Label (e.g. Target)"
                        aria-label="Reference line label"
                        className="loom-input flex-1 min-w-0 text-2xs py-0.5 px-1.5"
                      />
                      <button
                        type="button"
                        disabled={refLineValue.trim() === "" || !Number.isFinite(Number(refLineValue))}
                        onClick={() => commitRef(Number(refLineValue), refLineLabel)}
                        className="text-2xs px-2 py-0.5 rounded border border-loom-accent bg-loom-accent/15 text-loom-accent font-medium disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                );
              })()}
              {activeChart.seriesNormalize === "index100" && activeChart.xField && sampleRows && (() => {
                const xi = sampleRows.columns.indexOf(activeChart.xField);
                if (xi < 0) return null;
                const keys = [...new Set(sampleRows.rows.map((r) => String(r[xi] ?? "")))].filter(Boolean).slice(0, 40);
                return (
                  <label className="block text-2xs text-loom-muted mt-1">
                    Index 100 base
                    <select
                      className="loom-input w-full mt-0.5 text-2xs"
                      aria-label="Index 100 base date"
                      value={activeChart.normalizeBaseKey ?? ""}
                      onChange={(e) =>
                        patchChartExtra({ normalizeBaseKey: e.target.value.trim() || null })
                      }
                    >
                      <option value="">First finite point</option>
                      {keys.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })()}
              {activeChart.kind === "corrMatrix" && (
                <div className="flex items-center gap-1 flex-wrap mt-1">
                  <span className="text-2xs text-loom-muted">Correlation</span>
                  {(
                    [
                      ["pearson", "Pearson"],
                      ["spearman", "Spearman"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={(activeChart.corrMethod ?? "pearson") === m}
                      onClick={() => patchChartExtra({ corrMethod: m })}
                      className="text-2xs px-1.5 py-0.5 rounded border border-loom-border text-loom-text hover:border-loom-accent"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {(customRefLines[activeChart.id] ?? []).map((l) => (
                <div key={l.id} className="flex items-center justify-between text-2xs text-loom-text mt-0.5">
                  <span className="font-mono">{l.axis.toUpperCase()}={l.value} <span className="font-sans text-loom-muted">{l.label}</span></span>
                  <button type="button" onClick={() => removeCustomRefLine(activeChart.id, l.id)} aria-label={`Remove reference line ${l.label}`} className="text-loom-muted hover:text-loom-text px-1">×</button>
                </div>
              ))}
            </div>
            )}
          </div>
        )}
      </div>

      {/* Vega-Lite spec — under Encoding */}
      <div className="loom-card overflow-hidden">
        <button
          type="button"
          aria-expanded={vegaOpen}
          aria-controls="loom-vega-spec-panel"
          onClick={() => setVegaOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-loom-elevated/50 rounded transition-colors"
        >
          <span className="text-xs font-semibold text-loom-text">Vega-Lite spec</span>
          <span className="flex items-center gap-1.5 shrink-0">
            <SpecParityBadge kind={activeChart.kind} />
            <span className="text-loom-muted text-xs" aria-hidden>{vegaOpen ? "▼" : "▶"}</span>
          </span>
        </button>
        {vegaOpen && (
          <div id="loom-vega-spec-panel" className="space-y-2 px-2 pb-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSpecExpanded(!specExpanded)}
                className="text-2xs text-loom-muted hover:text-loom-accent transition-colors"
              >
                {specExpanded ? "Collapse JSON" : "Expand JSON"}
              </button>
              <button
                type="button"
                onClick={handleCopySpec}
                className="text-2xs px-2 py-1 rounded border border-loom-border hover:border-loom-accent text-loom-muted hover:text-loom-text transition-colors"
              >
                {specCopyOk ? "Copied" : "Copy JSON"}
              </button>
            </div>
            {specExpanded && (
              <pre className="text-2xs font-mono text-loom-muted bg-loom-bg rounded p-2 overflow-x-auto max-h-48 overflow-y-auto whitespace-pre-wrap break-all">
                {specJson}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
