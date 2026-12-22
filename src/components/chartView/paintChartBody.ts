// Offscreen chart-body paint for link cards (src/lib/linkCard.ts). Split from
// paintActiveChart so the card-only path stays out of the first-load bundle.
import { chartCapabilities, resolveLayoutDirection } from "@/lib/chartSupport";
import { groupChartChannels } from "@/lib/channelGroups";
import { resolveChartMargins, subsampleRowsForDensity } from "@/lib/chartLayout";
import { drawAxisFieldLabels, drawAxisFrame, drawChartBackground, drawChartTitleBlock } from "@/lib/chartLooks";
import { densityPointBudget } from "@/lib/chartStagePixels";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import { valueTitle } from "@/lib/canvasCharts/plumbing";
import { type BarModel, barsShouldBeHorizontal, computeBarModel } from "@/lib/canvasCharts/bar";
import { clampTopN, DEFAULT_TOP_N } from "@/lib/chartFacets";
import type { YAggregateOption } from "@/lib/recommendations";
import { isGpuSceneKind } from "@/lib/gpuScenes";
import { isGeoMapKind } from "@/lib/geoMaps";
import { isOddChartKind } from "@/lib/oddCharts";
import type { OddCardOpts } from "@/lib/canvasCharts/oddShared";
import { buildBarFacetGrid, type HitTarget } from "@/lib/chartTooltip";
import type { ChartRecommendation } from "@/lib/recommendations";
import { fieldDisplayNames } from "@/lib/fieldDisplayName";
import { FRAMED_KINDS, OWN_FRAME_KINDS, SYMBOL_SERIES_KINDS } from "./constants";
import type { AtlasBundle } from "@/lib/geoAtlas";
import { dispatchChartBody } from "./paintActiveChart";

/** Pixel rectangle in the target canvas's backing store. */
export type ChartBodyRect = { x: number; y: number; w: number; h: number };

export type PaintChartBodyInput = {
  chart: ChartRecommendation;
  rows: unknown[][];
  cols: string[];
  /** Where to paint, in backing-store pixels of ctx's canvas. */
  rect: ChartBodyRect;
  /** Backing pixels per logical chart pixel (the live stage passes stageDpr()). */
  dpr: number;
  opts: ChartRenderOpts;
  /** "none": marks + axes only (cards). "stage": also background and title block. */
  chrome: "none" | "stage";
  /** Uniform pad override (logical px). */
  pad?: number;
  sceneOrbit?: { yaw: number; pitch: number; zoom: number };
  geoAtlasBundle?: AtlasBundle | null;
  oddExtra?: OddCardOpts;
  title?: string;
  /** Feed kind for friendly field names (defaults to none). */
  sourceKind?: string | null;
  /** Mirror the left axis gutter on the right so the plot centre is the body centre (cards). */
  centerPlot?: boolean;
};

export type PaintChartBodyResult = {
  hits: HitTarget[];
  legend: ChartRenderOpts["legend"];
  /** True when nothing data-bearing was drawn (placeholder state). */
  empty: boolean;
  emptyMessage?: string;
  /** Logical plot rect inside the body (pad or plotBounds). */
  plot: { left: number; top: number; right: number; bottom: number };
  w: number;
  h: number;
};

/** Kinds whose renderers honour opts.plotBounds (so cards can use asymmetric axis gutters). */
const CARD_PLOT_BOUNDS_KINDS = new Set(["bar", "histogram", "line", "area", "scatter", "bubble"]);

/**
 * Paint a chart's body offscreen at any size and scale. Does not read the live
 * stage (no stageDpr, refs or store writes) — the link-card renderer calls this.
 */
export function paintChartBody(ctx: CanvasRenderingContext2D, input: PaintChartBodyInput): PaintChartBodyResult {
  const { chart, rect, chrome } = input;
  const dpr = input.dpr > 0 && Number.isFinite(input.dpr) ? input.dpr : 1;
  const w = rect.w / dpr;
  const h = rect.h / dpr;
  const opts: ChartRenderOpts = { ...input.opts, sourceFootnote: false, hits: undefined, legend: null, scales: null };
  const kind = chart.kind;
  const densityKinds = kind === "scatter" || kind === "bubble" || kind === "parallel";
  const grouped = groupChartChannels(input.rows, input.cols, chart);
  const sub = densityKinds
    ? subsampleRowsForDensity(grouped.rows, densityPointBudget(false), 1, undefined)
    : { rows: grouped.rows, sourceIndices: undefined as number[] | undefined };
  const rows = sub.rows;
  const cols = grouped.columns;
  const idx = (f: string | null | undefined) => (f ? cols.indexOf(f) : -1);
  const xIdx = idx(chart.xField);
  const yIdx = idx(chart.yField);
  const symbolSeriesField = SYMBOL_SERIES_KINDS.has(kind) ? (chart.emojiField ?? grouped.shapeField) : null;
  const cIdx = grouped.colorField ? idx(grouped.colorField) : symbolSeriesField ? idx(symbolSeriesField) : -1;
  const sizeIdx = idx(chart.sizeField);
  const flowTargetField =
    kind === "sankey" || kind === "network" || kind === "arcDiagram" ? (chart.colorField ?? chart.yField) : null;
  const flowTargetIdx = idx(flowTargetField);
  const flowWeightIdx =
    flowTargetField && chart.yField && chart.yField !== chart.colorField ? idx(chart.yField) : -1;
  const displayNames = fieldDisplayNames(cols, input.sourceKind ?? null);
  const disp = (field: string | null | undefined) => {
    if (!field) return field;
    const i = cols.indexOf(field);
    return i >= 0 ? displayNames[i]! : field;
  };
  const fontFamily = opts.fontFamily ?? "Inter";
  const fs = Math.max(11, opts.axisFontSize ?? 12);
  const framedKind = FRAMED_KINDS.has(kind) || OWN_FRAME_KINDS.has(kind);
  let pad = input.pad ?? 0;
  if (input.pad == null) {
    if (framedKind) {
      const m = resolveChartMargins({ kind, width: w, height: h, basePad: 16, titleLayout: "caption", axisFontSize: fs, legendPosition: "none" });
      pad = Math.round(Math.max(m.bottom, Math.min(m.left, w * 0.12), 24));
      if (CARD_PLOT_BOUNDS_KINDS.has(kind) && !chart.rowField) {
        opts.plotBounds = {
          left: Math.min(w * 0.3, Math.max(m.left, fs * 4 + 12)),
          top: fs * 0.8,
          right: w - Math.max(16, fs * 1.5),
          bottom: h - m.bottom,
        };
        if (input.centerPlot) opts.plotBounds.right = w - opts.plotBounds.left;
      }
    } else {
      pad = isOddChartKind(kind) ? 6 : 12;
    }
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, rect.x, rect.y);
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.lineCap = opts.lineCap ?? "round";
  ctx.lineJoin = opts.lineJoin ?? "round";
  if (chrome === "stage") drawChartBackground(ctx, w, h, opts.backgroundStyle, opts.themeBg, opts.markMotif);
  const hits: HitTarget[] = [];
  const ropts: ChartRenderOpts = {
    ...opts,
    sortOrder: chart.sortOrder ?? undefined,
    hits,
    fieldNames: cols,
    fieldDisplayNames: displayNames,
    dimensionFieldIdx: xIdx,
    measureFieldIdx: yIdx,
    shapeField: grouped.shapeField,
    colorField: kind === "heatmap" || kind === "hexbin" ? chart.colorField : grouped.colorField,
    legend: null,
    scales: null,
    rowSourceIndices: sub.sourceIndices,
    cartesianXView: null,
    normalizeBaseKey: chart.normalizeBaseKey ?? null,
    corrMethod: chart.corrMethod ?? "pearson",
  };
  const barColorIdx = cIdx >= 0 && cIdx !== xIdx ? cIdx : -1;
  const barAgg: YAggregateOption = yIdx < 0 ? "count" : (opts.yAggregate ?? "sum");
  const topN = clampTopN(opts.topN, DEFAULT_TOP_N);
  let barModel: BarModel | undefined;
  let barFacetPayload: ReturnType<typeof buildBarFacetGrid> | undefined;
  if (kind === "bar") {
    if (barColorIdx >= 0) {
      barFacetPayload = buildBarFacetGrid(rows, xIdx, yIdx, barColorIdx, barAgg, opts.barStackMode ?? "grouped", topN) ?? undefined;
    }
    if (!barFacetPayload) barModel = computeBarModel(rows, xIdx, yIdx, barAgg, topN, chart.sortOrder);
  }
  const autoBarHoriz = !!barModel && barsShouldBeHorizontal(ctx, barModel, w, h, pad, opts);
  const barLayout = resolveLayoutDirection(chart.layoutDirection, autoBarHoriz);
  const lolliLayout = resolveLayoutDirection(chart.layoutDirection, true);
  const framed = FRAMED_KINDS.has(kind) && !barLayout.horizontal;
  let emptyMessage: string | undefined;
  try {
    if (framed) drawAxisFrame(ctx, w, h, pad, opts);
    if (framedKind) {
      const measure = valueTitle(ropts, yIdx, kind === "line" ? "mean" : "sum");
      const yTitle =
        kind === "bar" || kind === "pareto" || kind === "line" || kind === "area" || kind === "waterfall" || kind === "lollipop"
          ? measure
          : kind === "histogram"
            ? "Count"
            : kind === "corrMatrix"
              ? (chart.corrMethod ?? "pearson") === "spearman" ? "Spearman ρ" : "Pearson r"
              : `${disp(chart.yField) ?? ""}`;
      const xTitle = disp(chart.xField) ?? "";
      if (barLayout.horizontal || (kind === "lollipop" && lolliLayout.horizontal)) drawAxisFieldLabels(ctx, w, h, pad, measure, xTitle, opts);
      else if (kind === "ridgeline") drawAxisFieldLabels(ctx, w, h, pad, xTitle, disp(chart.yField), opts);
      else if (kind === "dumbbell") drawAxisFieldLabels(ctx, w, h, pad, `${disp(chart.yField) ?? "start"} → ${disp(chart.sizeField) ?? "end"}`, xTitle, opts);
      else drawAxisFieldLabels(ctx, w, h, pad, xTitle, yTitle, opts);
    }
    if (chrome === "stage" && input.title) {
      drawChartTitleBlock(ctx, w, h, pad, input.title, chart.subtitle, {
        titleLayout: opts.titleLayout, fontFamily, titleFontWeight: opts.titleFontWeight,
        themeText: opts.themeText, themeMuted: opts.themeMuted, themeBorder: opts.themeBorder,
        axisLabelColor: opts.axisLabelColor, axisFontSize: opts.axisFontSize,
      });
    }
    if (chart.kind === "dataCube" || (chartCapabilities(kind).xChannel && xIdx === -1)) {
      emptyMessage = "Chart fields are missing";
    } else {
      emptyMessage = dispatchChartBody({
        ctx, activeChart: chart, rows, cols, xIdx, yIdx, cIdx, sizeIdx,
        glowIdx: idx(chart.glowField), outlineIdx: idx(chart.outlineField), opacityIdx: idx(chart.opacityField),
        y2Idx: opts.y2Field ? cols.indexOf(opts.y2Field) : -1,
        w, h, pad, opts, ropts, hits, grouped, displayNames,
        sceneOrbit: input.sceneOrbit ?? { yaw: 0.55, pitch: 0.35, zoom: 1 },
        geoAtlasBundle: input.geoAtlasBundle ?? null,
        barColorIdx, barFacetPayload, barHorizontal: barLayout.horizontal, barModel, barReverse: barLayout.reverse,
        flowWeightIdx, flowTargetIdx, scatterViewBounds: undefined, rowToCluster: undefined,
        sourceIndices: sub.sourceIndices,
        oddExtra: input.oddExtra,
      });
    }
  } catch (err) {
    emptyMessage = err instanceof Error ? err.message : "Chart could not be drawn.";
  } finally {
    ctx.restore();
  }
  const paintsOwnBackground = kind === "choropleth" || isGeoMapKind(kind) || isGpuSceneKind(kind);
  const empty = !!emptyMessage || (!hits.length && !paintsOwnBackground && !isOddChartKind(kind));
  const plot = opts.plotBounds ?? { left: pad, top: pad, right: w - pad, bottom: h - pad };
  return { hits, legend: ropts.legend ?? null, empty, emptyMessage, plot, w, h };
}
