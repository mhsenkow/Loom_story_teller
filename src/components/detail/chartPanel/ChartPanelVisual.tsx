/**
 * Chart panel Visual section: preset/shuffle controls and per-section inspector content.
 */
"use client";

import { type ReactNode, type Dispatch, type SetStateAction } from "react";
import { ChartLookLibrary } from "@/components/ChartLookLibrary";
import { ChartColorControls } from "@/components/ChartColorControls";
import { ChartVisualInspector } from "@/components/ChartVisualInspector";
import { ChartNumberControl } from "@/components/ChartNumberControl";
import { ChartTypographyControls } from "@/components/ChartTypographyControls";
import { WordCloudControls } from "@/components/WordCloudControls";
import { ChartColorInput } from "@/components/ChartColorInput";
import { EncodingInfoTip } from "@/components/EncodingInfoTip";
import { useChartTheme } from "@/components/useChartTheme";
import { useLoomStore } from "@/lib/store";
import { type ChartVisualSectionId, type ChartDefinition } from "@/lib/chartDefinitions";
import { CHART_NUMBER_CONTROLS } from "@/lib/chartDefinitions/controls";
import { emptyChartVisualOverrides } from "@/lib/lookSettingsDefaults";
import {
  VISUAL_PRESETS,
  VISUAL_PRESET_BLURB,
  shuffleVisualOverrides,
  VISUAL_SHUFFLE_SECTIONS,
  type VisualPresetId,
  type VisualShuffleLocks,
  type VisualShuffleSection,
} from "@/lib/lookSystem";
import type { ChartVisualOverrides, ColumnInfo, QueryResult, PromptDialogConfig, AppSettings } from "@/lib/store";
import { type ChartRecommendation } from "@/lib/recommendations";
import { Y_AGGREGATE_OPTIONS } from "@/lib/recommendations";
import { resolveChartFontFamily } from "@/lib/fontCatalog";
import { getThemeUiColors, AXIS_LABEL_COLOR_SWATCHES, AXIS_LINE_COLOR_SWATCHES } from "@/lib/chartPalettes";
import { parseCustomColors } from "@/lib/chartCustomColors";
import { contrastRatio } from "@/lib/wcagColor";
import { resolveThemeChartStyle } from "@/lib/themeChartStyle";
import { chartSpacePadding } from "@/lib/chartSpace";
import { ATLAS_OPTIONS } from "@/lib/geoAtlasMeta";
import { chromeDomId } from "@/lib/chartChromeLink";
import { onRadioGroupKeyDown, radioTabIndex } from "@/lib/radioGroupKeys";
import { MARK_SHAPE_OPTIONS } from "@/lib/chartMarks";
import { CURATED_MARK_EMOJIS } from "@/lib/chartMarks";
import { type ChartCapabilities } from "@/lib/chartSupport";
import {
  Ico,
  IconToggleGroup,
  ColorSwatchGroup,
  ShuffleKeepRow,
  MARK_SHAPE_ICON,
  BLEND_MODE_OPTIONS,
} from "./chartPanelControls";

export type ChartPanelVisualProps = {
  activeChart: ChartRecommendation;
  definition: ChartDefinition;
  caps: ChartCapabilities;
  columnStats: ColumnInfo[];
  sampleRows: QueryResult | null;
  chartVisualOverrides: ChartVisualOverrides;
  effectiveTheme: ReturnType<typeof useChartTheme>;
  inheritedStyle: ReturnType<typeof resolveThemeChartStyle>;
  previewTitle: string;
  previewFont: string;
  appSettings: AppSettings;
  chartChromeFocus: { target: string; section?: string; source?: string } | null;
  visualLocks: VisualShuffleLocks;
  visualSections: Record<string, boolean>;
  setVisualSections: Dispatch<SetStateAction<Record<string, boolean>>>;
  chartAnnotations: Record<string, import("@/lib/canvasArrangement").CanvasAnnotation[]>;
  showSymbolEnc: boolean;
  isHeat: boolean;
  pushChartEditUndo: () => void;
  setChartVisualOverrides: (v: ChartVisualOverrides) => void;
  setToast: (msg: string, opts?: { undo?: boolean }) => void;
  editChartVisualOverrides: (patch: ChartVisualOverrides, groupKey?: string) => void;
  updateOverride: (
    key: keyof ChartVisualOverrides,
    value: number | string | boolean | undefined,
  ) => void;
  toggleVisualLock: (key: VisualShuffleSection) => void;
  focusChromeFromPanel: (target: import("@/lib/chartChromeLink").ChartChromeTarget) => void;
  clearChromeFromPanel: () => void;
  patchChartExtra: (patch: Parameters<typeof import("@/lib/recommendations").createChartRec>[6]) => void;
  setPromptDialog: (dialog: PromptDialogConfig | null) => void;
  addChartAnnotation: (chartId: string, text: string) => void;
  removeChartAnnotation: (chartId: string, id: string) => void;
};

export default function ChartPanelVisual(props: ChartPanelVisualProps) {
  const {
    activeChart,
    definition,
    caps,
    columnStats,
    sampleRows,
    chartVisualOverrides,
    effectiveTheme,
    inheritedStyle,
    previewTitle,
    previewFont,
    appSettings,
    chartChromeFocus,
    visualLocks,
    visualSections,
    setVisualSections,
    chartAnnotations,
    showSymbolEnc,
    isHeat,
    pushChartEditUndo,
    setChartVisualOverrides,
    setToast,
    editChartVisualOverrides,
    updateOverride,
    toggleVisualLock,
    focusChromeFromPanel,
    clearChromeFromPanel,
    patchChartExtra,
    setPromptDialog,
    addChartAnnotation,
    removeChartAnnotation,
  } = props;

  const themeBg = getThemeUiColors(effectiveTheme).bg;
  const customColors = parseCustomColors(chartVisualOverrides.customColors);
  const minCustomContrast = customColors?.length
    ? Math.min(...customColors.map((c) => contrastRatio(c, themeBg)))
    : null;
  const notesForChart = chartAnnotations[activeChart.id] ?? [];

  const visualSectionContent: Record<ChartVisualSectionId, () => ReactNode> = {
    personal: () => (<>
              <ChartLookLibrary />
            </>),
    design: () => (<>
              <div className="flex items-center gap-1 mb-0.5">
                <p className="text-2xs text-loom-muted leading-snug flex-1 min-w-0">
                  Presets replace the whole look. Shuffle randomizes sections you haven’t kept.
                </p>
                <EncodingInfoTip
                  label="About design system"
                  text="Tufte / Bauhaus / Newspaper / Military (and friends) replace ink, axes, and atmosphere. Keep chips below only affect Shuffle look — same idea as Fields Keep for ✦/⟳."
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(VISUAL_PRESETS) as VisualPresetId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    title={VISUAL_PRESET_BLURB[id]}
                    onClick={() => {
                      pushChartEditUndo();
                      setChartVisualOverrides({ ...VISUAL_PRESETS[id].overrides });
                      setToast(`Applied ${VISUAL_PRESETS[id].name} look`, { undo: true });
                    }}
                    className={`px-2.5 py-1.5 min-h-9 text-2xs rounded border ${
                      id === "tufte" || id === "bauhaus" || id === "newspaper" || id === "military"
                        ? "border-loom-accent/50 text-loom-text bg-loom-accent/5 hover:bg-loom-accent/12"
                        : id === "clarity"
                          ? "border-loom-accent/60 text-loom-accent bg-loom-accent/10 hover:bg-loom-accent/15"
                          : "border-loom-border text-loom-text hover:border-loom-accent hover:bg-loom-accent/10"
                    }`}
                  >
                    {VISUAL_PRESETS[id].name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    pushChartEditUndo();
                    setChartVisualOverrides(emptyChartVisualOverrides());
                    setToast("Reset visual overrides", { undo: true });
                  }}
                  className="px-2.5 py-1.5 min-h-9 text-2xs rounded border border-loom-border text-loom-muted hover:text-loom-text"
                >
                  Reset visual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushChartEditUndo();
                    const next = shuffleVisualOverrides(chartVisualOverrides, visualLocks);
                    setChartVisualOverrides(next);
                    const kept = VISUAL_SHUFFLE_SECTIONS.filter((s) => visualLocks[s.id]).map((s) => s.label);
                    setToast(
                      kept.length
                        ? `Shuffled look · kept ${kept.join(", ")}`
                        : "Shuffled look · color + design",
                      { undo: true },
                    );
                  }}
                  className="px-2.5 py-1.5 min-h-9 text-2xs rounded border border-loom-accent/50 text-loom-accent hover:bg-loom-accent/10"
                  title="Randomize Visual sections that aren’t marked Keep"
                >
                  Shuffle look
                </button>
              </div>
              <ShuffleKeepRow
                tip="Only affects Shuffle look. Kept sections stay; the rest reshuffle. Same pattern as Fields Keep for field shuffle / random chart."
                chips={VISUAL_SHUFFLE_SECTIONS.map((s) => ({
                  id: s.id,
                  label: s.label,
                  on: !!visualLocks[s.id],
                  onToggle: () => toggleVisualLock(s.id),
                }))}
              />
            </>),
    color: () => (<>
              <ChartColorControls chart={activeChart} columns={columnStats} rows={sampleRows} visual={chartVisualOverrides} theme={effectiveTheme} colorblind={!!appSettings.colorblindCharts} onChange={editChartVisualOverrides} />
              {minCustomContrast != null && (
                <p
                  role="status"
                  className={`text-2xs rounded-md border px-2 py-1.5 leading-snug ${
                    minCustomContrast < 3
                      ? "border-loom-warning/40 bg-loom-warning/10 text-loom-warning-text"
                      : "border-loom-border/60 bg-loom-elevated/40 text-loom-muted"
                  }`}
                >
                  {minCustomContrast < 3
                    ? `Low contrast (${minCustomContrast.toFixed(1)}:1 vs background) — pick a stronger shade for readability (≥3:1 marks, ≥4.5:1 text).`
                    : `Custom palette contrast OK (${minCustomContrast.toFixed(1)}:1 min vs background).`}
                </p>
              )}
            </>),
    look: () => (<>
              {activeChart && ["bar", "pie"].includes(activeChart.kind) && <label className="block text-2xs text-loom-muted">Mark material
                <select aria-label="Mark material" className="loom-input loom-panel-select w-full" value={chartVisualOverrides.markMaterial ?? "auto"} onChange={(event) => updateOverride("markMaterial", event.target.value === "auto" ? undefined : event.target.value as ChartVisualOverrides["markMaterial"])}>
                  <option value="auto">Follow theme · {inheritedStyle.markMaterial}</option>
                  <option value="flat">Flat</option><option value="glaze">Glaze</option><option value="satin">Satin</option><option value="ink">Printed edge</option><option value="etched">Etched edge</option>
                </select>
              </label>}

              <IconToggleGroup
                label="Detail"
                value={chartVisualOverrides.chartDetail ?? "viz"}
                onChange={(v) => updateOverride("chartDetail", v)}
                options={[
                  { value: "plain", label: "Plain", icon: Ico.plain },
                  { value: "viz", label: "Viz", icon: Ico.viz },
                  { value: "deep", label: "Deep", icon: Ico.deep },
                ]}
              />
              {caps.markMotif && (
                // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover highlights chart chrome; controls inside are buttons
                <div
                  id={chromeDomId("marks")}
                  className={chartChromeFocus?.target === "marks" ? "rounded-md ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1" : ""}
                  onMouseEnter={() => focusChromeFromPanel("marks")}
                  onMouseLeave={clearChromeFromPanel}
                >
                  <IconToggleGroup
                    label="Mark motif"
                    value={chartVisualOverrides.markMotif ?? "dots"}
                    onChange={(v) => updateOverride("markMotif", v)}
                    options={[
                      { value: "dots", label: "Dots", icon: Ico.dots },
                      { value: "squares", label: "Squares", icon: Ico.squares },
                      { value: "ticks", label: "Ticks", icon: Ico.ticks },
                      { value: "bar", label: "Bar", icon: Ico.bar },
                      { value: "ring", label: "Ring", icon: Ico.ring },
                    ]}
                  />
                </div>
              )}
              {caps.cartesian && (
                // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover highlights chart chrome; controls inside are buttons
                <div
                  id={chromeDomId("axes")}
                  className={chartChromeFocus?.target === "axes" ? "rounded-md ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1" : ""}
                  onMouseEnter={() => focusChromeFromPanel("axes")}
                  onMouseLeave={clearChromeFromPanel}
                >
                  <IconToggleGroup
                    label="Axis style"
                    value={chartVisualOverrides.axisStyle ?? "rule"}
                    onChange={(v) => updateOverride("axisStyle", v)}
                    options={[
                      { value: "rule", label: "Rule", icon: Ico.rule },
                      { value: "ladder", label: "Ladder", icon: Ico.ladder },
                      { value: "mercury", label: "Mercury", icon: Ico.mercury },
                      { value: "spine", label: "Spine", icon: Ico.spine },
                      { value: "index", label: "Index", icon: Ico.index },
                      { value: "tape", label: "Tape", icon: Ico.tape },
                    ]}
                  />
                </div>
              )}
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover highlights chart chrome; controls inside are buttons */}
              <div
                id={chromeDomId("title")}
                className={chartChromeFocus?.target === "title" ? "rounded-md ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1" : ""}
                onMouseEnter={() => focusChromeFromPanel("title")}
                onMouseLeave={clearChromeFromPanel}
              >
                <IconToggleGroup
                  label="Title layout"
                  value={chartVisualOverrides.titleLayout ?? "pair"}
                  onChange={(v) => updateOverride("titleLayout", v)}
                  options={[
                    { value: "pair", label: "Pair", icon: Ico.pair },
                    { value: "stack", label: "Stack", icon: Ico.stack },
                    { value: "spine", label: "Spine", icon: Ico.titleSpine },
                    { value: "caption", label: "Caption", icon: Ico.caption },
                    { value: "ticket", label: "Ticket", icon: Ico.ticket },
                    { value: "slab", label: "Slab", icon: Ico.slab },
                  ]}
                />
              </div>
              <IconToggleGroup
                label="Frame"
                value={chartVisualOverrides.chartFrame ?? "focus"}
                onChange={(v) => updateOverride("chartFrame", v)}
                options={[
                  { value: "hero", label: "Hero", icon: Ico.hero },
                  { value: "compact", label: "Compact", icon: Ico.compact },
                  { value: "focus", label: "Focus", icon: Ico.focus },
                ]}
              />
              <div className="space-y-1.5">
                <p className="text-2xs text-loom-muted flex items-center gap-1">
                  Source / time info
                  <EncodingInfoTip
                    label="About source info"
                    text="Drawn on the chart (and in Share / PNG). Includes source credit, an automatic date range when a time column exists, and the color ramp."
                  />
                </p>
                <select
                  className="loom-input loom-panel-select w-full"
                  value={chartVisualOverrides.sourceFootnote ?? "credit"}
                  onChange={(e) =>
                    updateOverride(
                      "sourceFootnote",
                      e.target.value as "off" | "name" | "credit" | "full",
                    )
                  }
                  aria-label="Source footnote detail"
                >
                  <option value="off">Off</option>
                  <option value="name">Name only</option>
                  <option value="credit">Name + credit</option>
                  <option value="full">Full lineage</option>
                </select>
                {(chartVisualOverrides.sourceFootnote ?? "credit") !== "off" && (
                  <>
                    <label className="block text-2xs text-loom-muted">
                      Place
                      <select
                        className="loom-input loom-panel-select w-full"
                        value={chartVisualOverrides.chromeInfoBand ?? "footer"}
                        onChange={(e) =>
                          updateOverride(
                            "chromeInfoBand",
                            e.target.value === "header" ? "header" : "footer",
                          )
                        }
                        aria-label="Source info placement"
                      >
                        <option value="footer">Footer (under chart)</option>
                        <option value="header">Header (under title)</option>
                      </select>
                    </label>
                    <IconToggleGroup
                      label="Align"
                      value={chartVisualOverrides.sourceFootnoteAlign ?? "left"}
                      onChange={(v) => updateOverride("sourceFootnoteAlign", v)}
                      options={[
                        { value: "left", label: "Left", icon: Ico.alignLeft },
                        { value: "center", label: "Center", icon: Ico.alignCenter },
                        { value: "right", label: "Right", icon: Ico.alignRight },
                      ]}
                    />
                  </>
                )}
              </div>
              <details className="rounded-md border border-loom-border/40 px-2 py-1.5">
                <summary className="text-2xs text-loom-muted cursor-pointer">Advanced · ghost overlay</summary>
                <label className="flex items-center gap-2 text-2xs text-loom-muted cursor-pointer min-h-8 mt-1">
                  <input
                    type="checkbox"
                    aria-label="Ghost overlay"
                    checked={chartVisualOverrides.ghostEnabled ?? false}
                    onChange={(e) => updateOverride("ghostEnabled", e.target.checked)}
                    className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                  />
                  Ghost overlay
                </label>
                {chartVisualOverrides.ghostEnabled && (
                  <div className="space-y-2.5 pl-0.5">
                    <IconToggleGroup
                      label="Ghost weight"
                      value={chartVisualOverrides.ghostWeight ?? "soft"}
                      onChange={(v) => updateOverride("ghostWeight", v)}
                      options={[
                        { value: "whisper", label: "Whisper", icon: Ico.whisper },
                        { value: "soft", label: "Soft", icon: Ico.soft },
                        { value: "firm", label: "Firm", icon: Ico.firm },
                      ]}
                    />
                    <IconToggleGroup
                      label="Ghost place"
                      value={chartVisualOverrides.ghostPlace ?? "se"}
                      onChange={(v) => updateOverride("ghostPlace", v)}
                      options={[
                        { value: "nw", label: "Top left", icon: Ico.nw },
                        { value: "ne", label: "Top right", icon: Ico.ne },
                        { value: "sw", label: "Bottom left", icon: Ico.sw },
                        { value: "se", label: "Bottom right", icon: Ico.se },
                      ]}
                    />
                  </div>
                )}
              </details>
            </>),
    cloud: () => (<>
                <WordCloudControls value={chartVisualOverrides} chartFamily={previewFont}
                  wordField={activeChart.xField || "Words"}
                  sizeLabel={!activeChart.yField || activeChart.yAggregate === "count" ? "row count" : `${(Y_AGGREGATE_OPTIONS.find((option) => option.value === (activeChart.yAggregate ?? "sum"))?.label ?? "sum").toLowerCase()} of ${activeChart.yField}`}
                  mode={activeChart.wordCloudMode ?? "cloud"} limit={activeChart.topN ?? 80}
                  onLimit={(topN) => patchChartExtra({ topN })}
                  onEdit={editChartVisualOverrides} />
              </>),
    type: () => (<>

              <ChartTypographyControls value={chartVisualOverrides} family={previewFont}
                appFamily={resolveChartFontFamily(undefined, appSettings.font, appSettings.faces)}
                title={previewTitle} subtitle={`${activeChart?.xField ?? "Category Aa"}${activeChart?.yField ? ` · ${activeChart.yField}` : ""}`}
                inheritedWeight={inheritedStyle.titleFontWeight ?? 600} onEdit={editChartVisualOverrides} />
              {caps.tickLabelRotation ? (
                <div className="space-y-1">
                  <IconToggleGroup
                    label="X tick label angle"
                    value={chartVisualOverrides.tickRotation ?? 0}
                    onChange={(v) => updateOverride("tickRotation", v)}
                    options={[
                      { value: 0, label: "0°", icon: Ico.rot0 },
                      { value: 30, label: "30°", icon: Ico.rot30 },
                      { value: 45, label: "45°", icon: Ico.rot45 },
                      { value: 60, label: "60°", icon: Ico.rot60 },
                      { value: 90, label: "90°", icon: Ico.rot90 },
                    ]}
                  />
                  <p className="text-2xs text-loom-muted leading-snug">
                    Angles numeric labels along the bottom X axis. Category names and bar end-labels are separate.
                  </p>
                </div>
              ) : caps.cartesian ? (
                <p className="text-2xs text-loom-muted leading-snug rounded-md border border-loom-border/50 bg-loom-elevated/30 px-2 py-1.5">
                  {activeChart.kind === "bar" || activeChart.kind === "pareto" || activeChart.kind === "lollipop" || activeChart.kind === "waterfall"
                    ? "This chart uses category names + value labels on marks — no rotatable X tick numbers."
                    : "X tick label angle doesn’t apply to this chart type."}
                </p>
              ) : null}
                </>),
    map: () => (<>
                <div>
                  <span className="block text-2xs text-loom-muted mb-1">Geography</span>
                  <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Basemap">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={(chartVisualOverrides.geoAtlas ?? "auto") === "auto"}
                      title="Pick from the region column or chart kind"
                      onClick={() => updateOverride("geoAtlas", "auto")}
                      className={`min-h-8 rounded border px-2 text-2xs text-left ${
                        (chartVisualOverrides.geoAtlas ?? "auto") === "auto"
                          ? "border-loom-accent bg-loom-accent/15 text-loom-text"
                          : "border-loom-border text-loom-muted hover:text-loom-text"
                      }`}
                    >
                      Auto
                    </button>
                    {ATLAS_OPTIONS.map((option) => {
                      const selected = chartVisualOverrides.geoAtlas === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          title={option.description}
                          onClick={() => updateOverride("geoAtlas", option.value)}
                          className={`min-h-8 rounded border px-2 text-2xs text-left ${
                            selected
                              ? "border-loom-accent bg-loom-accent/15 text-loom-text"
                              : "border-loom-border text-loom-muted hover:text-loom-text"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-2xs text-loom-muted mt-1.5 leading-snug">
                    Globes and lat/lon maps default to the full world. Switch to US states or counties when the story is domestic.
                  </p>
                </div>
              </>),
    marks: () => (<>

              {caps.pointMarker && (
                <>
                  <ChartNumberControl control={CHART_NUMBER_CONTROLS.pointSize} value={chartVisualOverrides.pointSize ?? CHART_NUMBER_CONTROLS.pointSize.defaultValue} onChange={value => updateOverride("pointSize", value)} />
                  <div>
                    <span className="block text-2xs text-loom-muted mb-1">Marker</span>
                    <div className="grid grid-cols-7 gap-1" role="radiogroup" aria-label="Mark shape" onKeyDown={onRadioGroupKeyDown}>
                      {MARK_SHAPE_OPTIONS.map((shape, shapeIdx) => {
                        const shapeMode = (chartVisualOverrides.markerMode ?? "shape") === "shape";
                        const selected =
                          shapeMode &&
                          (chartVisualOverrides.markShape ?? inheritedStyle.markShape ?? "circle") === shape.value;
                        return (
                          <button
                            key={shape.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={shape.label}
                            tabIndex={radioTabIndex(selected, shapeIdx, shapeMode)}
                            title={shape.label}
                            onClick={() => editChartVisualOverrides({ markerMode: "shape", markShape: shape.value })}
                            className={`h-8 rounded border text-base leading-none ${
                              selected
                                ? "border-loom-accent bg-loom-accent/15 text-loom-text"
                                : "border-loom-border text-loom-muted hover:text-loom-text"
                            }`}
                          >
                            <span aria-hidden>{MARK_SHAPE_ICON[shape.value]}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-8 gap-1 mt-2" role="radiogroup" aria-label="Emoji marker" onKeyDown={onRadioGroupKeyDown}>
                      {CURATED_MARK_EMOJIS.map((emoji, emojiIdx) => {
                        const selected =
                          chartVisualOverrides.markerMode === "emoji" &&
                          chartVisualOverrides.markEmoji === emoji;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={`Emoji marker ${emoji}`}
                            tabIndex={radioTabIndex(
                              selected,
                              emojiIdx,
                              chartVisualOverrides.markerMode === "emoji" &&
                                (CURATED_MARK_EMOJIS as readonly string[]).includes(chartVisualOverrides.markEmoji ?? ""),
                            )}
                            onClick={() => editChartVisualOverrides({ markerMode: "emoji", markEmoji: emoji })}
                            className={`h-8 rounded border text-base leading-none ${
                              selected
                                ? "border-loom-accent bg-loom-accent/15"
                                : "border-loom-border hover:bg-loom-elevated"
                            }`}
                          >
                            {emoji}
                          </button>
                        );
                      })}
                    </div>
                    {showSymbolEnc && (
                      <p className="text-2xs text-loom-muted mt-1.5 leading-snug">
                        One marker for every point. For a symbol per category, use Fields → Emoji or Shape from column.
                      </p>
                    )}
                  </div>
                </>
              )}
              {caps.markPoints && (
                <>
                  <label className="flex items-center gap-2 text-2xs text-loom-muted cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Mark outline"
                      checked={chartVisualOverrides.markStroke ?? false}
                      onChange={(e) => updateOverride("markStroke", e.target.checked)}
                      className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                    />
                    Mark outline
                  </label>
                  {chartVisualOverrides.markStroke && (
                    <div className="space-y-2">
                      <div>
                        <span className="block text-2xs text-loom-muted mb-0.5">Stroke width</span>
                        <input aria-label="Stroke width"
                          type="number"
                          min={0.5}
                          max={3}
                          step={0.5}
                          value={chartVisualOverrides.markStrokeWidth ?? 1}
                          onChange={(e) => updateOverride("markStrokeWidth", Number(e.target.value) || undefined)}
                          className="loom-input w-full text-xs h-8 py-0"
                        />
                      </div>
                      <p className="text-2xs text-loom-muted">Outline color{!chartVisualOverrides.markStrokeColor || chartVisualOverrides.markStrokeColor === "auto" ? " · follows each mark" : " · custom"}</p>
                      <ChartColorInput label="Outline color" value={chartVisualOverrides.markStrokeColor && chartVisualOverrides.markStrokeColor !== "auto" ? chartVisualOverrides.markStrokeColor : getThemeUiColors(effectiveTheme).text} onChange={(color) => updateOverride("markStrokeColor", color)} />
                      {chartVisualOverrides.markStrokeColor &&
                        chartVisualOverrides.markStrokeColor !== "auto" &&
                        contrastRatio(chartVisualOverrides.markStrokeColor, themeBg) < 3 && (
                          <p role="status" className="text-2xs text-loom-warning-text">
                            Outline contrast is low ({contrastRatio(chartVisualOverrides.markStrokeColor, themeBg).toFixed(1)}:1 vs background).
                          </p>
                        )}
                      <button type="button" className="loom-btn-ghost text-2xs min-h-9" onClick={() => updateOverride("markStrokeColor", undefined)}>Match mark color</button>
                    </div>
                  )}
                  <div className="loom-slider-row">
                    <span className="truncate text-2xs text-loom-muted">Jitter (px)</span>
                    <input aria-label="Jitter (px)"
                      type="range"
                      min={0}
                      max={10}
                      value={chartVisualOverrides.markJitter ?? 0}
                      onChange={(e) => updateOverride("markJitter", Number(e.target.value))}
                    />
                    <span className="loom-slider-value">{chartVisualOverrides.markJitter ?? 0}</span>
                  </div>
                  <div>
                    <span className="block text-2xs text-loom-muted mb-1">Size scale</span>
                    <input aria-label="Size scale"
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.1}
                      value={chartVisualOverrides.sizeScale ?? 1}
                      onChange={(e) => updateOverride("sizeScale", Number(e.target.value))}
                      className="w-full h-1.5 rounded-full appearance-none bg-loom-elevated accent-loom-accent"
                    />
                    <span className="text-2xs font-mono text-loom-muted ml-2">
                      {(chartVisualOverrides.sizeScale ?? 1).toFixed(1)}×
                      {activeChart.sizeField && (() => {
                        const s = chartVisualOverrides.sizeScale ?? 1;
                        return (
                          <span className="ml-1 text-loom-muted/80" title="Size range multiplier (smallest to largest)">
                            {" "}(range {(0.4 * s).toFixed(1)}× – {(1.2 * s).toFixed(1)}×)
                          </span>
                        );
                      })()}
                    </span>
                  </div>
                </>
              )}
              {caps.barMarks && (
                <ChartNumberControl control={CHART_NUMBER_CONTROLS.barCornerRadius} value={chartVisualOverrides.barCornerRadius ?? inheritedStyle.barCornerRadius ?? CHART_NUMBER_CONTROLS.barCornerRadius.defaultValue} onChange={value => updateOverride("barCornerRadius", value)} />
              )}
              {caps.lineMarks && (
                <>
                  <IconToggleGroup
                    label="Line style"
                    value={chartVisualOverrides.lineStrokeStyle ?? "solid"}
                    onChange={(v) => updateOverride("lineStrokeStyle", v)}
                    options={[
                      { value: "solid", label: "Solid", icon: Ico.solid },
                      { value: "dashed", label: "Dashed", icon: Ico.dashed },
                      { value: "dotted", label: "Dotted", icon: Ico.dotted },
                    ]}
                  />
                  <details className="rounded-md border border-loom-border/40 px-2 py-1.5">
                    <summary className="text-2xs text-loom-muted cursor-pointer">Advanced · line endings</summary>
                    <div className="grid grid-cols-2 gap-2 mt-1">
                      <label className="text-2xs text-loom-label">Line endings
                        <select aria-label="Line endings" className="loom-input loom-panel-select w-full" value={chartVisualOverrides.lineCap ?? "theme"}
                          onChange={(e) => updateOverride("lineCap", e.target.value === "theme" ? undefined : e.target.value as "round" | "butt" | "square")}>
                          <option value="theme">Follow theme</option><option value="round">Rounded</option><option value="butt">Flat</option><option value="square">Square</option>
                        </select>
                      </label>
                      <label className="text-2xs text-loom-label">Line corners
                        <select aria-label="Line corners" className="loom-input loom-panel-select w-full" value={chartVisualOverrides.lineJoin ?? "theme"}
                          onChange={(e) => updateOverride("lineJoin", e.target.value === "theme" ? undefined : e.target.value as "round" | "bevel" | "miter")}>
                          <option value="theme">Follow theme</option><option value="round">Rounded</option><option value="bevel">Beveled</option><option value="miter">Sharp</option>
                        </select>
                      </label>
                    </div>
                  </details>
                  <label className="flex items-center gap-2 text-2xs text-loom-muted cursor-pointer min-h-8">
                    <input
                      type="checkbox"
                      aria-label="Smooth curve"
                      checked={chartVisualOverrides.lineCurveSmooth ?? false}
                      onChange={(e) => updateOverride("lineCurveSmooth", e.target.checked)}
                      className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                    />
                    Smooth curve
                  </label>
                </>
              )}
              </>),
    axes: () => (<>

              <ColorSwatchGroup
                label="Axis line color"
                value={chartVisualOverrides.axisLineColor ?? "theme"}
                onChange={(v) => updateOverride("axisLineColor", v === "theme" ? undefined : v)}
                options={AXIS_LINE_COLOR_SWATCHES}
              />
              <div className="loom-slider-row">
                <span className="truncate text-2xs text-loom-muted">Axis line width</span>
                <input aria-label="Axis line width"
                  type="range"
                  min={0.5}
                  max={4}
                  step={0.5}
                  value={chartVisualOverrides.axisLineWidth ?? 1}
                  onChange={(e) => updateOverride("axisLineWidth", Number(e.target.value))}
                />
                <span className="loom-slider-value">{chartVisualOverrides.axisLineWidth ?? 1}</span>
              </div>
              {caps.grid && <><IconToggleGroup
                label="Grid style"
                value={chartVisualOverrides.gridStyle ?? inheritedStyle.gridStyle ?? "solid"}
                onChange={(v) => updateOverride("gridStyle", v)}
                options={[
                  { value: "solid", label: "Solid", icon: Ico.solid },
                  { value: "dashed", label: "Dashed", icon: Ico.dashed },
                  { value: "dotted", label: "Dotted", icon: Ico.dotted },
                  { value: "none", label: "None", icon: Ico.none },
                ]}
              />
              <ChartNumberControl control={CHART_NUMBER_CONTROLS.gridOpacity} value={chartVisualOverrides.gridOpacity ?? inheritedStyle.gridOpacity ?? CHART_NUMBER_CONTROLS.gridOpacity.defaultValue} onChange={value => updateOverride("gridOpacity", value)} /></>}
              <div className="loom-slider-row">
                <span className="truncate text-2xs text-loom-muted">Tick count</span>
                <input aria-label="Tick count"
                  type="range"
                  min={3}
                  max={10}
                  value={chartVisualOverrides.tickCount ?? 5}
                  onChange={(e) => updateOverride("tickCount", Number(e.target.value))}
                />
                <span className="loom-slider-value">{chartVisualOverrides.tickCount ?? 5}</span>
              </div>
              <ColorSwatchGroup
                label="Axis label color"
                value={chartVisualOverrides.axisLabelColor ?? "theme"}
                onChange={(v) => updateOverride("axisLabelColor", v === "theme" ? undefined : v)}
                options={AXIS_LABEL_COLOR_SWATCHES}
              />
              {chartVisualOverrides.axisLabelColor &&
                chartVisualOverrides.axisLabelColor !== "theme" &&
                contrastRatio(chartVisualOverrides.axisLabelColor, themeBg) < 4.5 && (
                  <p role="status" className="text-2xs text-loom-warning-text leading-snug">
                    Axis label contrast is {contrastRatio(chartVisualOverrides.axisLabelColor, themeBg).toFixed(1)}:1 vs background — aim for ≥4.5:1.
                  </p>
                )}

              {caps.grid && <label
                id={chromeDomId("grid")}
                className={`flex items-center gap-2 text-2xs text-loom-muted cursor-pointer rounded-md ${
                  chartChromeFocus?.target === "grid" ? "ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1" : ""
                }`}
                onMouseEnter={() => focusChromeFromPanel("grid")}
                onMouseLeave={clearChromeFromPanel}
              >
                <input
                  type="checkbox"
                  aria-label="Show grid"
                  checked={chartVisualOverrides.showGrid ?? (chartVisualOverrides.chartDetail !== "plain")}
                  onChange={(e) => updateOverride("showGrid", e.target.checked)}
                  className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                />
                Show grid
              </label>}
            </>),
    layout: () => (<>
              <div>
                <label htmlFor="chart-space-use" className="block text-2xs text-loom-muted mb-1">Space use</label>
                <select id="chart-space-use" className="loom-input loom-panel-select w-full" value={chartVisualOverrides.spaceUse ?? "auto"} onChange={(e) => updateOverride("spaceUse", e.target.value === "auto" ? undefined : e.target.value as "fill" | "roomy")}>
                  <option value="auto">Auto · use available room</option>
                  <option value="fill">Fill · larger plot</option>
                  <option value="roomy">Roomy · more breathing room</option>
                </select>
                <p className="text-2xs text-loom-muted mt-1">Keeps room for readable labels. Fixed aspect ratios, device previews, and manual sizing still apply.</p>
                {(chartVisualOverrides.canvasWidth != null || chartVisualOverrides.canvasHeight != null || chartVisualOverrides.plotWidth != null) && (
                  <button type="button" className="mt-1 text-xs text-loom-accent underline underline-offset-2" onClick={() => editChartVisualOverrides({ canvasWidth: undefined, canvasHeight: undefined, plotX: undefined, plotY: undefined, plotWidth: undefined, plotHeight: undefined })}>Restore automatic sizing</button>
                )}
              </div>
              <div>
                <span className="block text-2xs text-loom-muted mb-1">Chart padding (px)</span>
                <input aria-label="Chart padding (px)"
                  type="range"
                  min={16}
                  max={96}
                  value={chartSpacePadding(chartVisualOverrides.spaceUse, 800, chartVisualOverrides.chartPadding, chartVisualOverrides.chartFrame)}
                  aria-valuetext={chartVisualOverrides.chartPadding == null ? "Auto, adapts to available space" : `${chartVisualOverrides.chartPadding} pixels`}
                  onChange={(e) => updateOverride("chartPadding", Number(e.target.value))}
                  className="w-full h-1.5 rounded-full appearance-none bg-loom-elevated accent-loom-accent"
                />
                <span className="text-2xs tabular-nums text-loom-muted">{chartVisualOverrides.chartPadding ?? "Auto"}</span>
                {chartVisualOverrides.chartPadding != null && <button type="button" onClick={() => updateOverride("chartPadding", undefined)} className="ml-2 text-xs text-loom-accent underline underline-offset-2">Auto padding</button>}
              </div>
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover highlights chart chrome; controls inside are native inputs */}
              <div
                id={chromeDomId("legend")}
                className={chartChromeFocus?.target === "legend" || chartChromeFocus?.target === "color" ? "rounded-md ring-2 ring-loom-accent/50 bg-loom-accent/10 p-1" : ""}
                onMouseEnter={() => focusChromeFromPanel("legend")}
                onMouseLeave={clearChromeFromPanel}
              >
                <div className="flex items-center gap-1 text-2xs text-loom-muted mb-1">
                  Legend / key
                  <EncodingInfoTip
                    label="About legend"
                    text="Use the Arrange icon in the chart tools (beside Refresh), then drag the key (handles resize). Placement is saved in the share link. Or pick a corner here."
                  />
                </div>
                <select aria-label="Legend position"
                  value={chartVisualOverrides.legendPosition ?? "auto"}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "custom") {
                      editChartVisualOverrides({ legendPosition: "custom" });
                    } else {
                      editChartVisualOverrides({
                        legendPosition: v,
                        legendOffsetX: undefined,
                        legendOffsetY: undefined,
                        legendWidth: undefined,
                        legendHeight: undefined,
                      });
                    }
                  }}
                  className="loom-input loom-panel-select w-full"
                  disabled={!caps.legend}
                >
                  {(isHeat ? [["auto", "Show color scale"], ["none", "Hide color scale"]] : [
                    ["auto", activeChart?.kind === "line" ? "Auto (line ends when they fit)" : "Auto (emptiest corner)"],
                    ["custom", "Custom (drag on chart)"],
                    ["top-right", "Top right"],
                    ["top-left", "Top left"],
                    ["bottom-right", "Bottom right"],
                    ["bottom-left", "Bottom left"],
                    ["none", "None"],
                  ]).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                {caps.legend && (chartVisualOverrides.legendPosition ?? "auto") === "custom" && (
                  <button
                    type="button"
                    className="text-2xs text-loom-muted hover:text-loom-text mt-1"
                    onClick={() => {
                      editChartVisualOverrides({
                        legendPosition: "auto",
                        legendOffsetX: undefined,
                        legendOffsetY: undefined,
                        legendWidth: undefined,
                        legendHeight: undefined,
                      });
                    }}
                  >
                    Reset to auto
                  </button>
                )}
                {!caps.legend && (
                  <p className="text-2xs text-loom-muted mt-0.5 leading-snug">
                    This chart type doesn’t draw a separate legend key.
                  </p>
                )}
              </div>
              {caps.dataLabels && (
                <label className="flex items-center gap-2 text-2xs text-loom-muted cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Data labels"
                    checked={chartVisualOverrides.showDataLabels ?? (chartVisualOverrides.chartDetail === "deep")}
                    onChange={(e) => updateOverride("showDataLabels", e.target.checked)}
                    className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                  />
                  Data labels
                </label>
              )}
            </>),
    atmosphere: () => (<>

              <div>
                <span className="block text-2xs text-loom-muted mb-1">Background</span>
                <select aria-label="Background"
                  value={chartVisualOverrides.backgroundStyle ?? "default"}
                  onChange={(e) => updateOverride("backgroundStyle", e.target.value)}
                  className="loom-input loom-panel-select w-full"
                >
                  {["default", "tufte", "newsprint", "bauhaus", "carbon", "blueprint", "ruled", "gradient", "paper", "transparent"].map((b) => (
                    <option key={b} value={b}>
                      {b === "default" ? "Default"
                        : b === "tufte" ? "Tufte clean"
                        : b === "newsprint" ? "Newsprint"
                        : b === "bauhaus" ? "Bauhaus blocks"
                        : b === "carbon" ? "Carbon hatch"
                        : b === "blueprint" ? "Blueprint"
                        : b === "ruled" ? "Ruled notebook"
                        : b === "gradient" ? "Gradient vignette"
                        : b === "paper" ? "Paper grain"
                        : "Transparent"}
                    </option>
                  ))}
                </select>
              </div>
              {(activeChart.kind === "scatter" || activeChart.kind === "bubble") && (
                <details className="rounded-md border border-loom-border/40 px-2 py-1.5">
                  <summary className="text-2xs text-loom-muted cursor-pointer">Advanced · blend mode</summary>
                  <span className="block text-2xs text-loom-muted mb-1 mt-1">Blend mode</span>
                  <select aria-label="Blend mode"
                    value={chartVisualOverrides.blendMode ?? "source-over"}
                    onChange={(e) => updateOverride("blendMode", e.target.value as GlobalCompositeOperation)}
                    className="loom-input loom-panel-select w-full"
                  >
                    {BLEND_MODE_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </details>
              )}
              {caps.markPoints && (
                <>
                  <label className="flex items-center gap-2 text-2xs text-loom-muted cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Glow on marks"
                      checked={chartVisualOverrides.glowEnabled ?? false}
                      onChange={(e) => updateOverride("glowEnabled", e.target.checked)}
                      className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                    />
                    Glow on marks
                  </label>
                  {chartVisualOverrides.glowEnabled && (
                    <div className="loom-slider-row">
                      <span className="truncate text-2xs text-loom-muted">Glow intensity</span>
                      <input aria-label="Glow intensity"
                        type="range"
                        min={1}
                        max={20}
                        value={chartVisualOverrides.glowIntensity ?? 8}
                        onChange={(e) => updateOverride("glowIntensity", Number(e.target.value))}
                      />
                      <span className="loom-slider-value">{chartVisualOverrides.glowIntensity ?? 8}</span>
                    </div>
                  )}
                </>
              )}
              <label className="flex items-center gap-2 text-2xs text-loom-muted cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Animate entrance"
                  checked={chartVisualOverrides.animateEntrance ?? false}
                  onChange={(e) => updateOverride("animateEntrance", e.target.checked)}
                  className="rounded border-loom-border bg-loom-elevated accent-loom-accent"
                />
                Animate entrance
              </label>

              <ChartNumberControl control={CHART_NUMBER_CONTROLS.opacity} value={chartVisualOverrides.opacity ?? CHART_NUMBER_CONTROLS.opacity.defaultValue} onChange={value => updateOverride("opacity", value)} />
            </>),
    notes: () => (<>

                <button
                  type="button"
                  onClick={() => {
                    setPromptDialog({
                      title: "Annotation text",
                      defaultValue: "",
                      onConfirm: (text) => {
                        if (text?.trim()) addChartAnnotation(activeChart.id, text.trim());
                      }
                    });
                  }}
                  className="w-full px-2 py-1 text-2xs rounded border border-loom-border text-loom-text hover:border-loom-accent"
                >
                  Add note
                </button>
                {notesForChart.length === 0 && (
                  <p className="text-2xs text-loom-muted leading-snug">
                    No notes yet — add a callout pinned to this chart.
                  </p>
                )}
                {notesForChart.map((a) => (
                  <div key={a.id} className="space-y-1 text-2xs text-loom-text bg-loom-elevated/50 rounded px-2 py-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate min-w-0 font-medium">{a.text}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setPromptDialog({
                              title: "Edit note",
                              defaultValue: a.text,
                              confirmLabel: "Save",
                              onConfirm: (next) => {
                                if (next?.trim()) {
                                  useLoomStore.getState().updateChartAnnotation(activeChart.id, a.id, { text: next.trim() });
                                }
                              },
                            });
                          }}
                          className="text-loom-accent hover:underline"
                          aria-label={`Edit note: ${a.text}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => removeChartAnnotation(activeChart.id, a.id)}
                          className="text-loom-muted hover:text-loom-text"
                          aria-label={`Remove note: ${a.text}`}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Note tone">
                      {(["neutral", "accent", "warn"] as const).map((tone) => (
                        <button
                          key={tone}
                          type="button"
                          aria-pressed={(a.tone ?? "neutral") === tone}
                          onClick={() => useLoomStore.getState().updateChartAnnotation(activeChart.id, a.id, { tone })}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] ${
                            (a.tone ?? "neutral") === tone
                              ? "border-loom-accent bg-loom-accent/15 text-loom-accent"
                              : "border-loom-border text-loom-muted hover:text-loom-text"
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`h-1.5 w-1.5 rounded-full ${
                              tone === "accent"
                                ? "bg-loom-accent"
                                : tone === "warn"
                                  ? "bg-loom-warning"
                                  : "bg-loom-muted"
                            }`}
                          />
                          {tone === "neutral" ? "Neutral" : tone === "accent" ? "Accent" : "Warn"}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-pressed={Boolean(a.arrowTo)}
                        onClick={() => {
                          const hasArrow = Boolean(a.arrowTo);
                          useLoomStore.getState().updateChartAnnotation(activeChart.id, a.id, {
                            arrowTo: hasArrow ? null : { x: Math.min(0.95, a.x + 0.14), y: Math.min(0.95, a.y + 0.14) },
                          });
                        }}
                        className="ml-auto px-1.5 py-0.5 rounded border border-loom-border text-[10px] text-loom-muted hover:text-loom-text"
                      >
                        {a.arrowTo ? "Clear arrow" : "Add arrow"}
                      </button>
                    </div>
                    {a.arrowTo && (
                      <p className="text-[10px] text-loom-muted tabular-nums">
                        Arrow → {Math.round(a.arrowTo.x * 100)}%, {Math.round(a.arrowTo.y * 100)}% · drag in Arrange mode
                      </p>
                    )}
                  </div>
                ))}
              </>),
  };

  return (
    <div>
      <div className="loom-card overflow-hidden">
        <div className="space-y-4 px-2.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-loom-muted">Your chart, your style</span>
              <div className="flex gap-1">
                <button type="button" onClick={() => setVisualSections(Object.fromEntries(definition.inspector.visualSections.map(({ id }) => [id, true])))} className="loom-btn-ghost min-h-9 px-1.5 text-2xs">Expand all</button>
                <button type="button" onClick={() => setVisualSections(Object.fromEntries(definition.inspector.visualSections.map(({ id }) => [id, false])))} className="loom-btn-ghost min-h-9 px-1.5 text-2xs">Collapse all</button>
              </div>
            </div>
            <ChartVisualInspector definition={definition} open={visualSections}
              onToggle={(id, next) => setVisualSections(previous => ({ ...previous, [id]: next }))}
              content={visualSectionContent} />


          </div>
      </div>
    </div>
  );
}
