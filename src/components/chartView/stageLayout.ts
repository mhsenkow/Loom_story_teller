/**
 * Pure stage layout & chrome geometry helpers extracted from paintActiveChart (5.15).
 * Safe to import and unit-test in Node without a browser canvas.
 */
import { ARRANGE_PLOT_KINDS, arrangementPlot, titleArrangementRect } from "@/lib/canvasArrangement";
import { DEFAULT_PAD } from "@/lib/canvasCharts/shared";
import type { ChartChromeLayout } from "@/lib/chartChromeLink";
import {
  FOOTNOTE_BAND_COMPACT_PX,
  FOOTNOTE_BAND_PX,
  getCaptureFrameHint,
  isCompactCaptureChrome,
  resolveChartPad,
} from "@/lib/chartLayout";
import { MIN_WRAPPED_TITLE_HEIGHT } from "@/lib/chartLooks";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import { automaticPlotBounds, pictureKindPlotBounds } from "@/lib/chartSpace";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { ChartKind } from "@/lib/recommendations";

export interface StageLayoutInput {
  kind: ChartKind;
  rowField?: string | null;
  width: number;
  heightFull: number;
  hasInfoBand: boolean;
  chromeInfoBand?: "footer" | "header";
  opts: Pick<
    ChartRenderOpts,
    "chartPadding" | "titleLayout" | "tickRotation" | "chartFrame" | "legendPosition" | "axisFontSize"
  >;
  visualOverrides: ChartVisualOverrides;
  isCompact: boolean;
  /** Optional canvas-backed title wrap measurement. Returns extra vertical pixels needed. */
  measureTitleWrapPx?: (basePadPx: number) => number;
  /**
   * Output preset height (device px) while a platform capture is framed.
   * Defaults to the capture frame hint noted by capturePlatformPng; null = live stage.
   */
  exportPresetHeight?: number | null;
}

export interface StageLayout {
  width: number;
  heightFull: number;
  infoBandOn: boolean;
  chromeBand: "footer" | "header";
  footBand: number;
  /** Plot viewport height after carving off any footer footnote band. */
  height: number;
  padArgs: {
    kind: ChartKind;
    width: number;
    height: number;
    basePad: number;
    titleLayout: ChartRenderOpts["titleLayout"];
    tickRotation: ChartRenderOpts["tickRotation"];
    chartFrame: ChartRenderOpts["chartFrame"];
    isCompact: boolean;
    legendPosition: ChartRenderOpts["legendPosition"];
    axisFontSize: ChartRenderOpts["axisFontSize"];
    sourceFootnote: boolean;
    chromeInfoBand: "footer" | "header";
  };
  basePadPx: number;
  titleWrapPx: number;
  pad: number;
  plotBounds: { left: number; top: number; right: number; bottom: number } | undefined;
  lineEndLabels: boolean | undefined;
  /**
   * Short capture presets (link cards, X) trim secondary chrome so marks keep
   * their room: no subtitle, no categorical axis field title, one-line footnote.
   */
  compactChrome: boolean;
  /** Draw the subtitle line under the title. */
  showSubtitle: boolean;
  /** Draw the axis field title on the categorical (band) axis. */
  showCategoryAxisTitle: boolean;
  /** Max footnote lines (source + time range collapse to one line when compact). */
  footnoteMaxLines: number;
}

/** Compact chrome applies to capture presets shorter than 700 device px. */
export function stageCompactChrome(exportPresetHeight?: number | null): boolean {
  if (exportPresetHeight === undefined) return isCompactCaptureChrome(getCaptureFrameHint());
  return exportPresetHeight != null && isCompactCaptureChrome({ presetWidth: 0, presetHeight: exportPresetHeight });
}

/** Compute canvas padding, footnote band carve-out, and arranged plot bounds for one chart frame. */
export function computeStageLayout(input: StageLayoutInput): StageLayout {
  const {
    kind,
    rowField,
    width,
    heightFull,
    hasInfoBand,
    chromeInfoBand,
    opts,
    visualOverrides,
    isCompact,
    measureTitleWrapPx,
    exportPresetHeight,
  } = input;

  const compactChrome = stageCompactChrome(exportPresetHeight);
  const infoBandOn = hasInfoBand;
  const chromeBand = chromeInfoBand ?? "footer";
  const footBand =
    infoBandOn && chromeBand === "footer" ? (compactChrome ? FOOTNOTE_BAND_COMPACT_PX : FOOTNOTE_BAND_PX) : 0;
  const height = Math.max(0, heightFull - footBand);

  const padArgs = {
    kind,
    width,
    height,
    basePad: opts.chartPadding ?? DEFAULT_PAD,
    titleLayout: opts.titleLayout,
    tickRotation: opts.tickRotation,
    chartFrame: opts.chartFrame,
    isCompact,
    legendPosition: opts.legendPosition,
    axisFontSize: opts.axisFontSize,
    sourceFootnote: infoBandOn && chromeBand === "header",
    chromeInfoBand: chromeBand,
  };

  const basePadPx = resolveChartPad(padArgs);
  // Compact chrome has no subtitle, so the title never needs the wrap lift.
  const titleWrapPx =
    compactChrome || height < MIN_WRAPPED_TITLE_HEIGHT || !measureTitleWrapPx ? 0 : measureTitleWrapPx(basePadPx);
  const pad = titleWrapPx ? resolveChartPad({ ...padArgs, titleWrapPx }) : basePadPx;

  let plotBounds: StageLayout["plotBounds"];
  let lineEndLabels: boolean | undefined;
  if (ARRANGE_PLOT_KINDS.has(kind) && !rowField) {
    const arranged = arrangementPlot(width, height, visualOverrides);
    plotBounds = arranged ?? automaticPlotBounds({ ...padArgs, titleWrapPx }, visualOverrides.spaceUse);
    lineEndLabels = !arranged;
  } else {
    // Picture kinds: title band on top, footnote band below, small side gutters.
    const arranged = arrangementPlot(width, height, visualOverrides);
    plotBounds = arranged ?? pictureKindPlotBounds({ ...padArgs, titleWrapPx }, visualOverrides.spaceUse);
  }

  return {
    width,
    heightFull,
    infoBandOn,
    chromeBand,
    footBand,
    height,
    padArgs,
    basePadPx,
    titleWrapPx,
    pad,
    plotBounds,
    lineEndLabels,
    compactChrome,
    showSubtitle: !compactChrome,
    showCategoryAxisTitle: !compactChrome,
    footnoteMaxLines: compactChrome ? 1 : 3,
  };
}

export interface StageChromeLayoutInput {
  width: number;
  height: number;
  pad: number;
  plotBounds?: { left: number; top: number; right: number; bottom: number };
  scaleRect?: { left: number; top: number; right: number; bottom: number } | null;
  useFacets: boolean;
  visualOverrides: ChartVisualOverrides;
  legendRect: ({ x: number; y: number; w: number; h: number } & { swatches?: ChartChromeLayout["legendSwatches"] }) | null;
}

/** Build the unified chrome hit/arrangement layout from computed stage geometry and renderer output. */
export function buildStageChromeLayout(input: StageChromeLayoutInput): ChartChromeLayout {
  const { width, height, pad, plotBounds, scaleRect, useFacets, visualOverrides, legendRect } = input;
  const actualPlot =
    !useFacets && scaleRect
      ? scaleRect
      : (plotBounds ?? { left: pad, top: pad, right: width - pad, bottom: height - pad });
  const editPlot = plotBounds ?? { left: pad, top: pad, right: width - pad, bottom: height - pad };
  return {
    plot: {
      x: actualPlot.left,
      y: actualPlot.top,
      w: actualPlot.right - actualPlot.left,
      h: actualPlot.bottom - actualPlot.top,
    },
    plotEdit: {
      x: editPlot.left,
      y: editPlot.top,
      w: editPlot.right - editPlot.left,
      h: editPlot.bottom - editPlot.top,
    },
    title: titleArrangementRect(width, height, pad, visualOverrides),
    legend: legendRect
      ? { x: legendRect.x, y: legendRect.y, w: legendRect.w, h: legendRect.h }
      : null,
    legendSwatches: legendRect?.swatches,
    xAxis: { x: pad, y: height - pad, w: Math.max(0, width - 2 * pad), h: pad },
    yAxis: { x: 0, y: pad, w: pad, h: Math.max(0, height - 2 * pad) },
  };
}
