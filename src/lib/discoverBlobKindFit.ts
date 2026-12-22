// Blob (organic) chart kinds — discover encoding picks and sample shape gates.
// Delegated from discoverNewKindFit.ts. Like the art kinds, blob kinds are
// "fun" extras: each gets at most ONE discover candidate (turn 0) so they never
// crowd out analytic charts.
import { isBlobChartKind } from "./blobChartKinds";
import { isAdditiveDiscoverMeasure } from "./discoverChartQuality";
import { defaultLineAreaAggregate, inferType, nominalQualityBoost } from "./recs/columns";
import type { ChartRecommendation } from "./recs/types";
import type { ColumnInfo } from "./queryTypes";
import type {
  DiscoverNewKindContext,
  DiscoverNewKindEncodingHint,
  GalleryFitNewKindHelpers,
} from "./discoverNewKindFit";

const TIMEISH_FIELD = /^(year|yr|month|day|week|hour|minute|doy|dow)$/i;

function isNominal(c: ColumnInfo) {
  return inferType(c.data_type, c.name, c.min_value, c.max_value) === "nominal";
}

function bestCategory(categories: ColumnInfo[], lo: number, hi: number, skip?: string): ColumnInfo | undefined {
  return categories
    .filter((c) => c.name !== skip && isNominal(c) && c.distinct_count >= lo && c.distinct_count <= hi)
    .sort(
      (a, b) =>
        nominalQualityBoost(b.name) - nominalQualityBoost(a.name) ||
        a.distinct_count - b.distinct_count ||
        a.name.localeCompare(b.name),
    )[0];
}

/** Deterministic field picks for blob kinds; null = skip (only turn 0 ever yields). */
export function encodingHintsForBlobKinds(
  kind: string,
  columns: ColumnInfo[],
  context: DiscoverNewKindContext,
): DiscoverNewKindEncodingHint | null {
  if (!isBlobChartKind(kind) || context.turn !== 0) return null;
  const { measures, categories, time, source } = context;
  const additive = measures.find((c) => isAdditiveDiscoverMeasure(source, c.name)) ?? null;
  const m0 = measures[0] ?? null;
  const m1 = measures.find((c) => c !== m0) ?? null;
  const sumOrCount = (x: ColumnInfo, colorField: string | null = null, sizeField: string | null = null): DiscoverNewKindEncodingHint => ({
    xField: x.name,
    yField: additive?.name ?? null,
    colorField,
    sizeField,
    yAggregate: additive ? "sum" : "count",
  });

  switch (kind) {
    case "gooClusters":
    case "voronoiTreemap": {
      const x = bestCategory(categories, 4, 30);
      if (!x) return null;
      const group = bestCategory(categories, 2, 6, x.name) ?? null;
      return sumOrCount(x, group?.name ?? null);
    }
    case "cellCulture": {
      const x = bestCategory(categories, 4, 40);
      if (!x) return null;
      const colony = bestCategory(categories, 2, 6, x.name) ?? null;
      const nucleus = measures.find((c) => c !== additive) ?? null;
      return sumOrCount(x, colony?.name ?? null, additive ? nucleus?.name ?? null : null);
    }
    case "inkBlot":
    case "soapFoam":
    case "pebbleCairn": {
      const x = bestCategory(categories, 3, kind === "soapFoam" ? 24 : 12);
      if (!x) return null;
      return sumOrCount(x);
    }
    case "amoeba": {
      const x = bestCategory(categories, 4, 14);
      if (!x || !m0) return null;
      const series = bestCategory(categories, 2, 4, x.name) ?? null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: series?.name ?? null,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "slimeMold": {
      const x = bestCategory(categories, 3, 16);
      if (!x) return null;
      const other = bestCategory(categories, 2, 16, x.name);
      if (!other) return null;
      return sumOrCount(x, other.name);
    }
    case "densityJelly": {
      if (!m0 || !m1) return null;
      const group = categories.find((c) => c.distinct_count >= 2 && c.distinct_count <= 4) ?? null;
      return { xField: m0.name, yField: m1.name, colorField: group?.name ?? null };
    }
    case "lavaLamp": {
      if (!time || !m0) return null;
      return { xField: time.name, yField: m0.name, colorField: null, yAggregate: defaultLineAreaAggregate(m0.name, columns) };
    }
    default:
      return null;
  }
}

/** Sample-shape gates for blob kinds (see galleryKindFit in discoverCandidates). */
export function galleryFitBlobKinds(chart: ChartRecommendation, h: GalleryFitNewKindHelpers): boolean {
  if (!isBlobChartKind(chart.kind)) return true;
  const dX = h.distinct(chart.xField);
  const additiveOk = !chart.yField || h.isAdditiveDiscoverMeasure(h.source, chart.yField);
  switch (chart.kind) {
    case "gooClusters":
    case "voronoiTreemap":
    case "cellCulture":
    case "soapFoam":
      if (dX < 3 || dX > 40 || !additiveOk) return false;
      return chart.yField != null || h.countsVary(chart.xField);
    case "inkBlot":
    case "pebbleCairn":
      if (dX < 3 || dX > 16 || !additiveOk) return false;
      return chart.yField != null || h.countsVary(chart.xField);
    case "amoeba":
      return dX >= 3 && dX <= 16 && !!chart.yField && h.avgLabelLen(chart.xField) <= 28;
    case "slimeMold": {
      if (!chart.colorField || chart.colorField === chart.xField) return false;
      const dC = h.distinct(chart.colorField);
      return dX >= 2 && dX <= 24 && dC >= 2 && dC <= 24 && additiveOk;
    }
    case "densityJelly":
      return !!chart.yField && h.n >= 30 && !TIMEISH_FIELD.test(chart.xField) && !TIMEISH_FIELD.test(chart.yField);
    case "lavaLamp":
      return !!chart.yField && dX >= 5;
    default:
      return true;
  }
}
