// =================================================================
// ChartRenderOpts — per-paint canvas renderer configuration
// =================================================================
// Shared by ChartView and extracted canvas chart modules (LOOM-142).
// =================================================================

import type { PlotRect } from "./chartLooks";
import type { HitTarget } from "./chartTooltip";
import type { ChartSortOrder, YAggregateOption } from "./recommendations";
import type { ChartCompareMode } from "./recs/types";

export interface ChartRenderOpts {
  /** Category sort order for bar, lollipop, pareto, funnel, pyramid. */
  sortOrder?: ChartSortOrder | null;
  analysis?: import("./timeSeriesAnalysis").TimeSeriesAnalysis;
  /** Thumbnail paint uses the same marks without axis/grid chrome. */
  mini?: boolean;
  plotBounds?: PlotRect;
  plotX?: number;
  plotY?: number;
  plotWidth?: number;
  plotHeight?: number;
  legendOffsetX?: number;
  legendOffsetY?: number;
  legendWidth?: number;
  legendHeight?: number;
  titleX?: number;
  titleY?: number;
  titleWidth?: number;
  titleScale?: number;
  colors: string[];
  continuousStops?: string[];
  opacity: number;
  opacityUserSet?: boolean;
  pointSize: number;
  fontFamily?: string;
  titleFontWeight?: number;
  titleItalic?: boolean;
  tickRotation?: number;
  axisFontSize?: number;
  markShape?: string;
  markerMode?: "shape" | "emoji";
  markEmoji?: string;
  shapeField?: string | null;
  emojiField?: string | null;
  emojiMap?: import("./chartEmoji").ChartEmojiMap | null;
  markMaterial?: "flat" | "glaze" | "satin" | "ink" | "etched";
  markStroke?: boolean;
  markStrokeWidth?: number;
  markStrokeColor?: string;
  markJitter?: number;
  sizeScale?: number;
  /** High values draw as the low end of the named channels. */
  channelInvert?: import("./channelInvert").ChannelInvert;
  barCornerRadius?: number;
  lineStrokeStyle?: string;
  lineCurveSmooth?: boolean;
  lineWidth?: number;
  lineCap?: "round" | "butt" | "square";
  lineJoin?: "round" | "bevel" | "miter";
  axisLineColor?: string;
  axisLineWidth?: number;
  gridStyle?: string;
  gridOpacity?: number;
  tickCount?: number;
  axisLabelColor?: string;
  showGrid?: boolean;
  chartPadding?: number;
  spaceUse?: "auto" | "fill" | "roomy";
  rowSourceIndices?: number[];
  /** Shared category order across small multiples; never persisted in a recipe. */
  seriesIndices?: ReadonlyMap<string, number>;
  symbolIndices?: ReadonlyMap<string, number>;
  legendPosition?: string;
  /** Automatic endpoint keys may reserve space unless the plot was manually arranged. */
  lineEndLabels?: boolean;
  showDataLabels?: boolean;
  backgroundStyle?: string;
  blendMode?: string;
  glowEnabled?: boolean;
  glowIntensity?: number;
  chartDetail?: string;
  markMotif?: string;
  axisStyle?: string;
  emphasisStyle?: string;
  ghostEnabled?: boolean;
  ghostWeight?: string;
  ghostPlace?: string;
  titleLayout?: string;
  chartFrame?: string;
  sourceFootnote?: boolean;
  chromeInfoBand?: "footer" | "header";
  sourceFootnoteAlign?: "left" | "center" | "right";
  themeBg?: string;
  themeText?: string;
  themeMuted?: string;
  themeBorder?: string;
  yAggregate?: YAggregateOption | null;
  barStackMode?: "grouped" | "stacked" | "percent";
  topN?: number | null;
  y2Field?: string | null;
  comparePrevious?: boolean | null;
  compareMode?: ChartCompareMode | null;
  rollingWindow?: 7 | 30 | null;
  yScale?: "linear" | "log" | "symlog" | null;
  seriesNormalize?: "index100" | "zscore" | null;
  residualOverlay?: boolean | null;
  anomalyHighlight?: boolean | null;
  layoutDirection?: "auto" | "up" | "down" | "right" | "left" | null;
  bumpMode?: "rank" | "delta" | null;
  wordCloudMode?: "cloud" | "compare" | "grid" | null;
  wordCloudFont?: string | null;
  wordCloudArrange?: "spiral" | "rows" | "columns" | null;
  wordCloudScale?: number | null;
  wordCloudWeight?: "ranked" | "even" | "heavy" | null;
  wordCloudGap?: number;
  wordCloudSizing?: "sqrt" | "linear" | "log";
  pyramidScaleMode?: "auto" | "shared" | "independent" | null;
  /** Dual-measure delta ink: off / signed diff / percent. */
  deltaDisplay?: "off" | "diff" | "pct" | null;
  hits?: HitTarget[];
  fieldNames?: string[];
  /** Reader-facing names parallel to fieldNames (axes, legends, tooltips). Never used for lookup. */
  fieldDisplayNames?: string[];
  /** Optional unit metadata for X/Y ticks and data labels (e.g. "USD", "%", "°C", "year"). */
  xUnit?: string | null;
  yUnit?: string | null;
  fieldFormats?: Partial<Record<string, import("./chartTooltip").TooltipDisplayFormat>>;
  measureFieldIdx?: number;
  dimensionFieldIdx?: number;
  /** Optional focused series names (legend click-to-isolate); non-matching series dim to low alpha. */
  /** Optional click-to-isolate series name (or list) — dims other series on multi-series charts. */
  focusedSeries?: string | string[] | null;
  /** Discover thumb: dim marks whose identity column value !== value. */
  entityFocus?: { fieldIdx: number; value: string } | null;
  /** Numeric heat measure for heatmap / hexbin; absent means row count. */
  colorField?: string | null;
  legend?: { label: string; color: string; shape?: string; glyph?: string }[] | null;
  scales?: { x?: (v: number) => number; y?: (v: number) => number; valueAxis?: "x" | "y"; rect: PlotRect } | null;
  connectTrail?: boolean;
  showMarginals?: boolean;
  /** Facet panels: one shared measure domain (LOOM-116). */
  sharedValueDomain?: { min: number; max: number };
  /** Facet scatter/bubble: shared numeric bounds (LOOM-116). */
  sharedScatterBounds?: { xMin: number; xMax: number; yMin: number; yMax: number };
  /** Normalized 0–1 window along the plotted X model (cartesian brush-zoom). */
  cartesianXView?: { lo: number; hi: number } | null;
  /** Index-100 base bucket key along X. */
  normalizeBaseKey?: string | null;
  /** Pearson vs Spearman for corrMatrix renders. */
  corrMethod?: "pearson" | "spearman" | null;
  /** Filled by cartesian renderers for crosshair / brush-zoom overlay. */
  lastPlotMetrics?: {
    yMin: number;
    yMax: number;
    xKind: "band" | "number" | "time";
    xDomain: [number, number] | null;
    yScale?: "linear" | "log" | "symlog" | null;
  };
}
