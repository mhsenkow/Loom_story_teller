/**
 * Data-driven chart-kind extra encoding controls (5.14).
 * Keeps ChartPanelEncoding free of duplicated segmented-control boilerplate.
 */
import type { ChartCapabilities } from "@/lib/chartSupport";
import type { ChartKind, ChartRecommendation } from "@/lib/recommendations";

export type ChartExtraFieldKey = "deltaDisplay" | "pyramidScaleMode" | "wordCloudMode" | "bumpMode";

export type ChartExtraPlacement = "primary" | "seriesTools";

export interface ChartExtraOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
}

export interface ChartExtraSpec<T extends string = string> {
  readonly id: ChartExtraFieldKey;
  readonly capKey: keyof Pick<
    ChartCapabilities,
    "deltaDisplay" | "pyramidScaleMode" | "wordCloudMode" | "bumpMode"
  >;
  readonly placement: ChartExtraPlacement;
  readonly label: string;
  readonly ariaLabel: string;
  readonly defaultValue: T;
  /** When set, selecting this value persists `null` instead of the string literal. */
  readonly nullOnDefault?: boolean;
  readonly info?: {
    readonly label: string;
    readonly text: string;
  };
  readonly options: readonly ChartExtraOption<T>[];
}

export const CHART_EXTRA_SPECS: readonly ChartExtraSpec[] = [
  {
    id: "deltaDisplay",
    capKey: "deltaDisplay",
    placement: "primary",
    label: "Delta",
    ariaLabel: "Delta display",
    defaultValue: "off",
    info: {
      label: "About delta",
      text: "Annotate each row with the change from Start→End or Left→Right: signed difference (Δ) or percent change. Works on dumbbell, slope, and mirror pyramid.",
    },
    options: [
      { value: "off", label: "Off" },
      { value: "diff", label: "Δ" },
      { value: "pct", label: "%" },
    ],
  },
  {
    id: "pyramidScaleMode",
    capKey: "pyramidScaleMode",
    placement: "primary",
    label: "Scale",
    ariaLabel: "Pyramid scale mode",
    defaultValue: "auto",
    info: {
      label: "About mirror scales",
      text: "Same scale makes Left and Right bar lengths comparable. Separate scales keep each arm readable when magnitudes differ (e.g. cases vs deaths). Auto picks separate when one side is ~5× the other.",
    },
    options: [
      { value: "auto", label: "Auto" },
      { value: "shared", label: "Same" },
      { value: "independent", label: "Separate" },
    ],
  },
  {
    id: "wordCloudMode",
    capKey: "wordCloudMode",
    placement: "seriesTools",
    label: "Layout",
    ariaLabel: "Word cloud layout",
    defaultValue: "cloud",
    nullOnDefault: true,
    options: [
      { value: "cloud", label: "Cloud" },
      { value: "compare", label: "Compare" },
      { value: "grid", label: "Grid" },
    ],
  },
  {
    id: "bumpMode",
    capKey: "bumpMode",
    placement: "seriesTools",
    label: "Bump",
    ariaLabel: "Bump mode",
    defaultValue: "rank",
    options: [
      { value: "rank", label: "Rank" },
      { value: "delta", label: "Δ rank" },
    ],
  },
] as const;

export const CATEGORIES_SORTABLE_KINDS: ReadonlySet<ChartKind> = new Set([
  "bar",
  "lollipop",
  "pareto",
  "funnel",
  "pyramid",
]);

export const TRAIL_ENTITY_KINDS: ReadonlySet<ChartKind> = new Set(["globeTrail", "arcMap"]);

export const Z_CHANNEL_INFO_BY_KIND: Partial<Record<ChartKind, string>> = {
  dataCube: "Third cube axis — stacks rows × columns into depth slices.",
  quakeTerrain: "Cell height on the isometric floor — mean value per grid cell.",
};

export const DEFAULT_Z_CHANNEL_INFO = "Third spatial axis for 3D scatter (numeric).";

export function zChannelInfo(kind: ChartKind, isDataCube: boolean): string {
  if (isDataCube) return Z_CHANNEL_INFO_BY_KIND.dataCube!;
  return Z_CHANNEL_INFO_BY_KIND[kind] ?? DEFAULT_Z_CHANNEL_INFO;
}

export function getChartExtraSpecs(
  caps: ChartCapabilities,
  placement: ChartExtraPlacement,
): ChartExtraSpec[] {
  return CHART_EXTRA_SPECS.filter((spec) => spec.placement === placement && Boolean(caps[spec.capKey]));
}

export function readChartExtraValue(chart: ChartRecommendation, spec: ChartExtraSpec): string {
  return (chart[spec.id] as string | null | undefined) ?? spec.defaultValue;
}

export function patchForChartExtraValue(
  spec: ChartExtraSpec,
  value: string,
): Partial<Pick<ChartRecommendation, ChartExtraFieldKey>> {
  const next = spec.nullOnDefault && value === spec.defaultValue ? null : value;
  return { [spec.id]: next } as Partial<Pick<ChartRecommendation, ChartExtraFieldKey>>;
}
