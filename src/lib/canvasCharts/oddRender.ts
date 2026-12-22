// =================================================================
// Loom — Odd chart render dispatcher
// =================================================================
// Maps each OddChartKind to its Canvas 2D drawer; user-facing errors return as empty-state text.
import { VIZ_CATEGORICAL } from "../chartPalettes";
import { drawEmptyMessage, inkTint, resolveChartInk } from "../chartInk";
import { chartTypeRamp } from "../chartType";
import { markSymbols } from "../markSymbols";
import type { OddChartKind, OddRenderOpts } from "../oddChartsRec";
import { ODD_NON_CARTESIAN } from "../oddChartsRec";
import { type OddCardOpts, type OddEnv } from "./oddShared";
import { drawWordCloud } from "./oddWordCloud";
import {
  drawEcdf, drawSparkGrid, drawDensity, drawQq, drawConnectedScatter, drawStripes, drawErrorBars,
} from "./oddStatistical";
import { drawBucketField, drawBeeswarm, drawChernoff, drawGlyphStar, drawFlower } from "./oddBucketGlyphs";
import { drawWaffle, drawIsotype } from "./oddProportional";
import { drawPyramid, drawSlope } from "./oddPyramidSlope";
import { drawBump, drawStream, drawHorizon, drawSpiral } from "./oddBumpStream";
import { drawRadialBar, drawChord } from "./oddRadialChord";
import { drawVoronoi } from "./oddVoronoi";
import { drawIsoBars, drawIsoScatter } from "./oddIsometric";
import { drawMosaic, drawContour } from "./oddMosaicContour";
import { drawCalendar, drawRose } from "./oddCalendarRose";
import { drawGantt } from "./oddGantt";
import { drawRangeBar } from "./oddRangeBar";
import { drawBullet } from "./oddBullet";
import { drawAlluvial } from "./oddAlluvial";
import { drawDotPlot } from "./oddDotPlot";
import { drawCombo } from "./oddCombo";
import { drawDivergingBar } from "./oddDivergingBar";
import { drawCandlestick } from "./oddCandlestick";
import { drawFan } from "./oddFan";
import { drawWindRose } from "./oddWindRose";
import { drawIcicle } from "./oddIcicle";
import {
  drawMeadow, drawBakedPie, drawStainedGlass, drawConstellation, drawTreeRings,
  drawCrossStitch, drawInkWash, drawSkyline, drawSolarSystem, drawBookshelf,
} from "./art";
import {
  drawGooClusters, drawVoronoiTreemap, drawCellCulture, drawInkBlot, drawSlimeMold,
  drawDensityJelly, drawSoapFoam, drawAmoeba, drawPebbleCairn, drawLavaLamp,
} from "./blob";

type Renderer = (
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  si: number,
) => string | void;

const RENDERERS: Record<OddChartKind, Renderer> = {
  bucketField: drawBucketField,
  beeswarm: drawBeeswarm,
  chernoff: drawChernoff,
  glyphStar: drawGlyphStar,
  waffle: drawWaffle,
  isotype: drawIsotype,
  pyramid: drawPyramid,
  slope: drawSlope,
  bump: drawBump,
  stream: drawStream,
  horizon: drawHorizon,
  spiral: drawSpiral,
  radialBar: drawRadialBar,
  chord: drawChord,
  voronoi: drawVoronoi,
  isoBars: drawIsoBars,
  isoScatter: drawIsoScatter,
  flower: drawFlower,
  mosaic: drawMosaic,
  contour: drawContour,
  calendar: drawCalendar,
  rose: drawRose,
  ecdf: drawEcdf,
  sparkGrid: drawSparkGrid,
  density: drawDensity,
  qq: drawQq,
  connectedScatter: drawConnectedScatter,
  stripes: drawStripes,
  wordCloud: drawWordCloud,
  errorBars: drawErrorBars,
  gantt: drawGantt,
  rangeBar: drawRangeBar,
  bullet: drawBullet,
  alluvial: drawAlluvial,
  dotPlot: drawDotPlot,
  combo: drawCombo,
  divergingBar: drawDivergingBar,
  candlestick: drawCandlestick,
  fan: drawFan,
  windRose: drawWindRose,
  icicle: drawIcicle,
  // Art (pictorial) kinds — src/lib/canvasCharts/art/<kind>.ts
  meadow: drawMeadow,
  bakedPie: drawBakedPie,
  stainedGlass: drawStainedGlass,
  constellation: drawConstellation,
  treeRings: drawTreeRings,
  crossStitch: drawCrossStitch,
  inkWash: drawInkWash,
  skyline: drawSkyline,
  solarSystem: drawSolarSystem,
  bookshelf: drawBookshelf,
  // Blob (organic) kinds — src/lib/canvasCharts/blob/<kind>.ts
  gooClusters: drawGooClusters,
  voronoiTreemap: drawVoronoiTreemap,
  cellCulture: drawCellCulture,
  inkBlot: drawInkBlot,
  slimeMold: drawSlimeMold,
  densityJelly: drawDensityJelly,
  soapFoam: drawSoapFoam,
  amoeba: drawAmoeba,
  pebbleCairn: drawPebbleCairn,
  lavaLamp: drawLavaLamp,
};

export function renderOddChart(
  kind: OddChartKind,
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  columns: string[],
  xi: number,
  yi: number,
  ci: number,
  si: number,
  w: number,
  h: number,
  pad: number,
  opts: OddRenderOpts & OddCardOpts,
  mini = false,
): string | undefined {
  const fn = RENDERERS[kind];
  if (!fn) return undefined;
  const ink = resolveChartInk(opts);
  const font = opts.fontFamily ?? "Inter";
  const colors = opts.colors?.length ? opts.colors : VIZ_CATEGORICAL;
  const env: OddEnv = {
    ink,
    font,
    mini,
    colors,
    single: colors[0]!,
    alpha: opts.opacity ?? 0.85,
    w,
    h,
    pad,
    columns,
    opts,
    symbols: markSymbols(opts, columns, rows),
    hitStart: opts.hits?.length ?? 0,
    card: opts.cardMode || opts.suppressNotes || opts.labelBudget != null || opts.labelFontPx != null
      ? { cardMode: opts.cardMode, suppressNotes: opts.suppressNotes, labelBudget: opts.labelBudget, labelFontPx: opts.labelFontPx }
      : undefined,
    look: {
      fontFamily: font,
      axisLabelColor: ink.muted,
      themeMuted: ink.muted,
      themeText: ink.text,
      themeBorder: ink.border,
      axisLineColor: opts.axisLineColor ?? inkTint(ink, 0.38),
      axisLineWidth: opts.axisLineWidth,
      axisStyle: opts.axisStyle,
      showGrid: opts.showGrid,
      gridStyle: opts.gridStyle,
      gridOpacity: opts.gridOpacity,
      tickCount: opts.tickCount,
      axisFontSize: chartTypeRamp(opts.axisFontSize).tick,
      tickRotation: opts.tickRotation,
    },
  };
  if (!mini && (!ODD_NON_CARTESIAN.has(kind) || kind === "mosaic" || kind === "isoBars")) {
    const labelRoom = chartTypeRamp(opts.axisFontSize).tick * 4 + 24;
    env.look.plotBounds = { left: Math.min(w * 0.3, Math.max(pad, labelRoom)), top: pad, right: w - pad, bottom: h - pad };
  } else if (!mini && opts.plotBounds) {
    // Picture kinds: the stage hands asymmetric bounds (title band on top, thin footer gap).
    env.look.plotBounds = { ...opts.plotBounds };
  }
  ctx.save();
  let message: string | void;
  try {
    message = fn(ctx, rows, env, xi, yi, ci, si);
  } finally {
    ctx.restore();
  }
  // Card mode reports the empty state to the caller (a text-only card) instead of
  // painting the placeholder sentence into the share image.
  if (message && !opts.cardMode) drawEmptyMessage(ctx, w, h, message, ink, font, mini, opts.axisFontSize);
  return message || undefined;
}
