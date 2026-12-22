// Art (pictorial) chart kinds — discover encoding picks and sample shape gates.
// Delegated from discoverNewKindFit.ts. Art kinds are "fun" extras: each gets
// at most ONE discover candidate (turn 0) so they never crowd out analytic charts.
import { isArtChartKind } from "./artChartKinds";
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

function bestCategory(categories: ColumnInfo[], lo: number, hi: number): ColumnInfo | undefined {
  return categories
    .filter((c) => isNominal(c) && c.distinct_count >= lo && c.distinct_count <= hi)
    .sort(
      (a, b) =>
        nominalQualityBoost(b.name) - nominalQualityBoost(a.name) ||
        a.distinct_count - b.distinct_count ||
        a.name.localeCompare(b.name),
    )[0];
}

/** Deterministic field picks for art kinds; null = skip (only turn 0 ever yields). */
export function encodingHintsForArtKinds(
  kind: string,
  columns: ColumnInfo[],
  context: DiscoverNewKindContext,
): DiscoverNewKindEncodingHint | null {
  if (!isArtChartKind(kind) || context.turn !== 0) return null;
  const { measures, categories, time, source } = context;
  const additive = measures.find((c) => isAdditiveDiscoverMeasure(source, c.name)) ?? null;
  const m0 = measures[0] ?? null;
  const m1 = measures.find((c) => c !== m0) ?? null;

  switch (kind) {
    case "bakedPie":
    case "solarSystem": {
      const x = bestCategory(categories, 3, 10);
      if (!x) return null;
      return { xField: x.name, yField: additive?.name ?? null, colorField: null, yAggregate: additive ? "sum" : "count" };
    }
    case "stainedGlass": {
      const x = bestCategory(categories, 4, 30);
      if (!x) return null;
      return { xField: x.name, yField: additive?.name ?? null, colorField: null, yAggregate: additive ? "sum" : "count" };
    }
    case "skyline":
    case "bookshelf": {
      const x = bestCategory(categories, 4, 24);
      if (!x || !m0) return null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: null,
        sizeField: m1?.name ?? null,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "meadow": {
      const x = bestCategory(categories, 3, 24);
      if (!x || !m0) return null;
      const petals = categories.find((c) => c.name !== x.name && c.distinct_count >= 2 && c.distinct_count <= 6) ?? null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: petals?.name ?? null,
        sizeField: m1?.name ?? null,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "crossStitch": {
      const x = bestCategory(categories, 3, 24);
      if (!x) return null;
      const row = categories.find((c) => c.name !== x.name && c.distinct_count >= 2 && c.distinct_count <= 16) ?? null;
      return {
        xField: x.name,
        yField: m0?.name ?? null,
        colorField: row?.name ?? null,
        yAggregate: m0 ? defaultLineAreaAggregate(m0.name, columns) : "count",
      };
    }
    case "constellation": {
      if (!m0 || !m1) return null;
      const group = categories.find((c) => c.distinct_count >= 2 && c.distinct_count <= 8) ?? null;
      const bright = measures.find((c) => c !== m0 && c !== m1) ?? null;
      return { xField: m0.name, yField: m1.name, colorField: group?.name ?? null, sizeField: bright?.name ?? null };
    }
    case "treeRings": {
      if (!time || !m0) return null;
      return { xField: time.name, yField: m0.name, colorField: null, yAggregate: defaultLineAreaAggregate(m0.name, columns) };
    }
    case "inkWash": {
      if (!time || !m0) return null;
      const series = categories.find((c) => c.distinct_count >= 2 && c.distinct_count <= 4) ?? null;
      return {
        xField: time.name,
        yField: m0.name,
        colorField: series?.name ?? null,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    default:
      return null;
  }
}

/** Sample-shape gates for art kinds (see galleryKindFit in discoverCandidates). */
export function galleryFitArtKinds(chart: ChartRecommendation, h: GalleryFitNewKindHelpers): boolean {
  if (!isArtChartKind(chart.kind)) return true;
  const dX = h.distinct(chart.xField);
  switch (chart.kind) {
    case "bakedPie":
    case "solarSystem":
      if (dX < 3 || dX > 12) return false;
      if (chart.yField && !h.isAdditiveDiscoverMeasure(h.source, chart.yField)) return false;
      return chart.yField != null || h.countsVary(chart.xField);
    case "stainedGlass":
      if (dX < 4 || dX > 40) return false;
      if (chart.yField && !h.isAdditiveDiscoverMeasure(h.source, chart.yField)) return false;
      return chart.yField != null || h.countsVary(chart.xField);
    case "skyline":
    case "bookshelf":
    case "meadow":
      return dX >= 3 && dX <= 30 && !!chart.yField && h.avgLabelLen(chart.xField) <= 28;
    case "crossStitch": {
      if (dX < 3 || dX > 30) return false;
      if (chart.colorField) {
        const dR = h.distinct(chart.colorField);
        if (dR < 2 || dR > 20 || chart.colorField === chart.xField) return false;
      }
      return true;
    }
    case "constellation":
      return !!chart.yField && h.n >= 8 && !TIMEISH_FIELD.test(chart.xField) && !TIMEISH_FIELD.test(chart.yField);
    case "treeRings":
    case "inkWash":
      return !!chart.yField && dX >= 5;
    default:
      return true;
  }
}
