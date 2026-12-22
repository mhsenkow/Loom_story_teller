// Gallery / interval chart kinds — discover encoding overrides and sample shape gates.
// Wired from discoverCandidates.ts (parent merges hints before createChartRec).
import { fieldLooksMonthGrain } from "./chartTime";
import { isAdditiveDiscoverMeasure } from "./discoverChartQuality";
import { isLatField, isLonField } from "./geoFields";
import {
  defaultLineAreaAggregate,
  inferType,
  isCircularColumn,
  measureColumns,
  nominalQualityBoost,
} from "./recs/columns";
import type { ChartRecommendation, YAggregateOption } from "./recs/types";
import type { ColumnInfo } from "./queryTypes";
import { ART_CHART_KINDS, isArtChartKind } from "./artChartKinds";
import { encodingHintsForArtKinds, galleryFitArtKinds } from "./discoverArtKindFit";
import { BLOB_CHART_KINDS, isBlobChartKind } from "./blobChartKinds";
import { encodingHintsForBlobKinds, galleryFitBlobKinds } from "./discoverBlobKindFit";

/** Gallery kinds whose encoding and fit gates live here (includes vectorMap). */
export const NEW_DISCOVER_GALLERY_KINDS = [
  "gantt",
  "rangeBar",
  "bullet",
  "alluvial",
  "dotPlot",
  "combo",
  "divergingBar",
  "candlestick",
  "fan",
  "windRose",
  "icicle",
  "vectorMap",
  // Art kinds: picks + gates in discoverArtKindFit.ts (one candidate each).
  ...ART_CHART_KINDS,
  // Blob kinds: picks + gates in discoverBlobKindFit.ts (one candidate each).
  ...BLOB_CHART_KINDS,
] as const;

export type NewDiscoverGalleryKind = (typeof NEW_DISCOVER_GALLERY_KINDS)[number];

const NEW_KIND_SET = new Set<string>(NEW_DISCOVER_GALLERY_KINDS);

export function isNewDiscoverGalleryKind(kind: string): kind is NewDiscoverGalleryKind {
  return NEW_KIND_SET.has(kind);
}

/** Precomputed column pools from enumerateDiscoverCharts. */
export type DiscoverNewKindContext = {
  turn: number;
  source: string;
  measures: ColumnInfo[];
  categories: ColumnInfo[];
  smallCategories: ColumnInfo[];
  time?: ColumnInfo;
  lon?: ColumnInfo;
  lat?: ColumnInfo;
  calendarDays: number;
  totalRows: number;
};

export type DiscoverNewKindEncodingHint = {
  xField: string;
  yField: string | null;
  colorField?: string | null;
  sizeField?: string | null;
  yAggregate?: YAggregateOption;
};

const TIMEISH_FIELD = /^(year|yr|month|day|week|hour|minute|doy|dow)$/i;
const BEARING_FIELD = /(^|_)(bearing|true_track|track|heading|course|wind_dir)($|_|_deg)?/i;
const SPAN_START = /(^|_)(start|begin|effective|from)(_ts|_at|_date|_time)?$/i;
const SPAN_END = /(^|_)(end|expire|expires|finish|until|to)(_ts|_at|_date|_time)?$/i;
const OHLC_NAME = /^(open|high|low|close)$/i;

function colType(c: ColumnInfo) {
  return inferType(c.data_type, c.name, c.min_value, c.max_value);
}

function nomInRange(columns: ColumnInfo[], lo: number, hi: number): ColumnInfo[] {
  return columns.filter((c) => colType(c) === "nominal" && c.distinct_count >= lo && c.distinct_count <= hi);
}

function pickTurn<T>(items: T[], turn: number): T | undefined {
  if (!items.length) return undefined;
  return items[turn % items.length];
}

function findDirectionColumn(columns: ColumnInfo[]): ColumnInfo | undefined {
  return (
    columns.find((c) => BEARING_FIELD.test(c.name)) ??
    columns.find(
      (c) =>
        colType(c) === "nominal" &&
        c.distinct_count >= 4 &&
        c.distinct_count <= 16 &&
        /dir|compass|cardinal/i.test(c.name),
    ) ??
    columns.find((c) => colType(c) === "quantitative" && /dir|bearing|track|heading/i.test(c.name))
  );
}

function findSpeedColumn(columns: ColumnInfo[], skip: Set<string>): ColumnInfo | undefined {
  return measureColumns(columns).find(
    (c) => !skip.has(c.name) && /speed|wind|vel|force|mag|mph|ms$/i.test(c.name),
  );
}

function findSpanStart(columns: ColumnInfo[]): ColumnInfo | undefined {
  const temporal = columns.filter((c) => colType(c) === "temporal");
  return (
    temporal.find((c) => SPAN_START.test(c.name)) ??
    temporal[0] ??
    columns.find((c) => colType(c) === "quantitative" && SPAN_START.test(c.name))
  );
}

function findSpanEnd(columns: ColumnInfo[], start?: ColumnInfo): ColumnInfo | undefined {
  const skip = new Set(start ? [start.name] : []);
  const temporal = columns.filter((c) => !skip.has(c.name) && colType(c) === "temporal");
  return (
    temporal.find((c) => SPAN_END.test(c.name)) ??
    temporal[0] ??
    columns.find(
      (c) => !skip.has(c.name) && colType(c) === "quantitative" && SPAN_END.test(c.name),
    )
  );
}

const OHLC_FULL = ["open", "high", "low", "close"] as const;

function hasOhlcHeaders(columns: ColumnInfo[]): boolean {
  const names = new Set(columns.map((c) => c.name.toLowerCase()));
  if (OHLC_FULL.every((n) => names.has(n))) return true;
  return names.has("open") && names.has("close");
}

/**
 * Deterministic field picks for new gallery kinds. Returns null when the table
 * cannot support that kind on this turn (caller should `continue`).
 */
export function encodingHintsForNewKinds(
  kind: string,
  columns: ColumnInfo[],
  context: DiscoverNewKindContext,
): DiscoverNewKindEncodingHint | null {
  if (!isNewDiscoverGalleryKind(kind)) return null;
  if (isArtChartKind(kind)) return encodingHintsForArtKinds(kind, columns, context);
  if (isBlobChartKind(kind)) return encodingHintsForBlobKinds(kind, columns, context);

  const { turn, measures, categories, smallCategories, time, lon, lat } = context;
  const nomSmall = nomInRange(smallCategories.length ? smallCategories : categories, 2, 40);
  const nomFlow = nomInRange(categories, 2, 20);
  const m0 = pickTurn(measures, turn);
  const m1 = measures.find((c) => c !== m0) ?? measures[(turn + 1) % Math.max(1, measures.length)];

  switch (kind) {
    case "gantt": {
      const x = pickTurn(nomSmall, turn);
      const start = findSpanStart(columns) ?? time;
      if (!x || !start) return null;
      const end = findSpanEnd(columns, start);
      // End is optional — oddGantt falls back to a short default duration.
      return {
        xField: x.name,
        yField: start.name,
        colorField: null,
        sizeField: end && end.name !== start.name ? end.name : null,
      };
    }
    case "rangeBar": {
      const x = pickTurn(nomSmall, turn);
      if (!x || !m0 || !m1 || m0.name === m1.name) return null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: categories.find((c) => c.distinct_count <= 10 && c.name !== x.name)?.name ?? null,
        sizeField: m1.name,
      };
    }
    case "bullet": {
      const x = pickTurn(nomSmall, turn);
      if (!x || !m0) return null;
      const target = m1 && m1.name !== m0.name ? m1 : null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: null,
        sizeField: target?.name ?? null,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "alluvial": {
      const pool = nomFlow.length >= 2 ? nomFlow : nomInRange(categories, 2, 20);
      const a = pickTurn(pool, turn);
      if (!a) return null;
      const b = pool.find((c) => c.name !== a.name);
      if (!b) return null;
      const weight = measures.find((c) => isAdditiveDiscoverMeasure(context.source, c.name));
      return {
        xField: a.name,
        yField: weight?.name ?? null,
        colorField: b.name,
        yAggregate: weight ? "sum" : "count",
      };
    }
    case "dotPlot": {
      const x = pickTurn(nomSmall, turn);
      if (!x || !m0) return null;
      const series =
        categories.find((c) => c.name !== x.name && c.distinct_count >= 2 && c.distinct_count <= 8) ??
        null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: series?.name ?? null,
        yAggregate: "mean",
      };
    }
    case "combo": {
      const x = time ?? pickTurn(categories.filter((c) => c.distinct_count >= 3), turn);
      if (!x || !m0 || !m1 || m0.name === m1.name) return null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: null,
        sizeField: m1.name,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "divergingBar": {
      const x = pickTurn(nomSmall, turn);
      if (!x || !m0 || !m1 || m0.name === m1.name) return null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: null,
        sizeField: m1.name,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "candlestick": {
      if (!time) return null;
      if (hasOhlcHeaders(columns)) {
        const open = columns.find((c) => c.name.toLowerCase() === "open");
        const close = columns.find((c) => c.name.toLowerCase() === "close");
        if (!open || !close) return null;
        return {
          xField: time.name,
          yField: close.name,
          colorField: null,
          sizeField: open.name,
          yAggregate: "mean",
        };
      }
      if (!m0 || !m1 || m0.name === m1.name) return null;
      return {
        xField: time.name,
        yField: m0.name,
        colorField: null,
        sizeField: m1.name,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "fan": {
      const x = time ?? pickTurn(categories.filter((c) => c.distinct_count >= 4), turn);
      if (!x || !m0) return null;
      const hi = m1 && m1.name !== m0.name ? m1 : null;
      return {
        xField: x.name,
        yField: m0.name,
        colorField: null,
        sizeField: hi?.name ?? null,
        yAggregate: defaultLineAreaAggregate(m0.name, columns),
      };
    }
    case "windRose": {
      // Prefer a true direction column; otherwise a compact category (or last-resort measure)
      // so feeds like meteo still get a rose-style gallery card.
      const dir =
        findDirectionColumn(columns) ??
        pickTurn(nomSmall, turn) ??
        pickTurn(measures, turn);
      if (!dir) return null;
      const speed = findSpeedColumn(columns, new Set([dir.name])) ?? (m0 && m0.name !== dir.name ? m0 : null);
      return {
        xField: dir.name,
        yField: speed?.name ?? null,
        colorField: categories.find((c) => c.distinct_count <= 8 && c.name !== dir.name)?.name ?? null,
        yAggregate: speed ? "mean" : "count",
      };
    }
    case "icicle": {
      const leaf = pickTurn(
        categories
          .filter((c) => c.distinct_count >= 2)
          .sort(
            (a, b) =>
              nominalQualityBoost(b.name) - nominalQualityBoost(a.name) ||
              a.name.localeCompare(b.name),
          ),
        turn,
      );
      if (!leaf) return null;
      const nest = categories.find(
        (c) =>
          c.name !== leaf.name && c.distinct_count >= 2 && c.distinct_count <= 20,
      );
      const weight = measures.find((c) => isAdditiveDiscoverMeasure(context.source, c.name));
      return {
        xField: leaf.name,
        yField: weight?.name ?? null,
        colorField: nest?.name ?? null,
        yAggregate: weight ? "sum" : "count",
      };
    }
    case "vectorMap": {
      const lonCol = lon ?? columns.find((c) => isLonField(c.name));
      const latCol = lat ?? columns.find((c) => isLatField(c.name));
      if (!lonCol || !latCol) return null;
      const bearing =
        columns.find((c) => BEARING_FIELD.test(c.name) && isCircularColumn(c.name)) ??
        columns.find((c) => BEARING_FIELD.test(c.name));
      if (!bearing) return null;
      const speed = findSpeedColumn(columns, new Set([lonCol.name, latCol.name, bearing.name]));
      return {
        xField: lonCol.name,
        yField: latCol.name,
        colorField: speed?.name ?? null,
        sizeField: bearing.name,
      };
    }
    default:
      return null;
  }
}

export type GalleryFitNewKindHelpers = {
  distinct: (f: string | null | undefined) => number;
  n: number;
  avgLabelLen: (f: string) => number;
  dayCover: (f: string) => { days: number; fill: number };
  numericLabels: (f: string) => boolean;
  countsVary: (f: string) => boolean;
  source: string;
  isAdditiveDiscoverMeasure: (source: string, field: string) => boolean;
};

/** Sample-shape quality gates for new gallery kinds (see galleryKindFit in discoverCandidates). */
export function galleryFitNewKinds(
  chart: ChartRecommendation,
  h: GalleryFitNewKindHelpers,
): boolean {
  if (!isNewDiscoverGalleryKind(chart.kind)) return true;
  if (isArtChartKind(chart.kind)) return galleryFitArtKinds(chart, h);
  if (isBlobChartKind(chart.kind)) return galleryFitBlobKinds(chart, h);

  const dX = h.distinct(chart.xField);
  const perGroup = h.n / Math.max(1, dX);

  switch (chart.kind) {
    case "gantt": {
      if (dX < 2 || dX > 40 || h.avgLabelLen(chart.xField) > 32) return false;
      if (!chart.yField) return false;
      return perGroup >= 1;
    }
    case "rangeBar": {
      if (dX < 2 || dX > 40 || !chart.yField || !chart.sizeField || chart.yField === chart.sizeField) {
        return false;
      }
      return h.avgLabelLen(chart.xField) <= 32;
    }
    case "bullet": {
      if (dX < 2 || dX > 40 || !chart.yField) return false;
      return perGroup >= 1 && h.avgLabelLen(chart.xField) <= 32;
    }
    case "alluvial": {
      if (!chart.colorField || chart.colorField === chart.xField) return false;
      const dR = h.distinct(chart.colorField);
      if (dX < 2 || dX > 20 || dR < 2 || dR > 20) return false;
      if (chart.yField && !h.isAdditiveDiscoverMeasure(h.source, chart.yField)) return false;
      return h.n >= dX && h.n >= dR;
    }
    case "dotPlot": {
      if (dX < 2 || dX > 40 || !chart.yField) return false;
      return perGroup >= 2 && h.avgLabelLen(chart.xField) <= 32;
    }
    case "combo": {
      if (!chart.yField || !chart.sizeField || chart.yField === chart.sizeField) return false;
      const d = dX;
      if (d < 3) return false;
      if (TIMEISH_FIELD.test(chart.yField) || TIMEISH_FIELD.test(chart.sizeField)) return false;
      return true;
    }
    case "divergingBar": {
      if (dX < 2 || dX > 40 || !chart.yField || !chart.sizeField || chart.yField === chart.sizeField) {
        return false;
      }
      return h.avgLabelLen(chart.xField) <= 28;
    }
    case "candlestick": {
      if (!chart.yField) return false;
      if (fieldLooksMonthGrain(chart.xField) || /(^|_)(year|yr|month)($|_)/i.test(chart.xField)) {
        return dX >= 6 && dX <= 366;
      }
      const c = h.dayCover(chart.xField);
      return c.days >= 4 && c.fill >= 0.15;
    }
    case "fan": {
      if (!chart.yField) return false;
      const periods = fieldLooksMonthGrain(chart.xField) ? dX : h.dayCover(chart.xField).days;
      return periods >= 4;
    }
    case "windRose": {
      if (!chart.xField || h.numericLabels(chart.xField)) return false;
      const dDir = h.distinct(chart.xField);
      if (dDir < 3 && h.n < 12) return false;
      if (chart.yField && !h.countsVary(chart.xField) && h.n / Math.max(1, dDir) < 2) return false;
      return true;
    }
    case "icicle": {
      if (dX < 2 || dX > 40) return false;
      if (chart.colorField && chart.colorField === chart.xField) return false;
      if (chart.colorField) {
        const dNest = h.distinct(chart.colorField);
        if (dNest < 2 || dNest > 20) return false;
      }
      if (chart.yField && !h.isAdditiveDiscoverMeasure(h.source, chart.yField)) return false;
      return true;
    }
    case "vectorMap": {
      if (!isLonField(chart.xField) || !isLatField(chart.yField ?? "")) return false;
      if (!chart.sizeField || !BEARING_FIELD.test(chart.sizeField)) return false;
      return h.n >= 5;
    }
    default:
      return true;
  }
}

/** True when a column name looks like an OHLC slot (for candlestick hints). */
export function isOhlcMeasureName(name: string): boolean {
  return OHLC_NAME.test(name.trim());
}