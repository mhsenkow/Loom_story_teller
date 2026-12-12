// =================================================================
// Canvas chart renderer plumbing (hits, labels, aggregation)
// =================================================================

import type { PlotRect } from "../chartLooks";
import { aggregateAxisTitle } from "../chartAxes";
import type { YAggregateOption } from "../recommendations";
import { formatTooltipNumber, type HitTarget, type TooltipDisplayFormat } from "../chartTooltip";
import type { ChartRenderOpts } from "../chartRenderTypes";

export function aggregateValues(values: number[], agg: YAggregateOption): number {
  if (agg === "count") return values.length;
  if (agg === "median") {
    const finite = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!finite.length) return 0;
    const mid = finite.length >> 1;
    return finite.length % 2 === 1 ? finite[mid]! : (finite[mid - 1]! + finite[mid]!) / 2;
  }
  let count = 0, sum = 0, min = Infinity, max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    count++;
    sum += value;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (!count) return 0;
  return agg === "mean" ? sum / count : agg === "min" ? min : agg === "max" ? max : sum;
}

export function pushHit(opts: ChartRenderOpts | undefined, t: HitTarget): void {
  opts?.hits?.push(t);
}

export function fieldLabel(opts: ChartRenderOpts | undefined, idx: number, fallback = "value"): string {
  const name = idx >= 0 ? (opts?.fieldDisplayNames?.[idx] ?? opts?.fieldNames?.[idx]) : undefined;
  return (name ?? fallback).replaceAll("\u0000", "");
}

export function valueTitle(opts: ChartRenderOpts | undefined, yi: number, fallbackAgg: YAggregateOption = "sum"): string {
  if (opts?.seriesNormalize === "index100") return "Index (first non-zero = 100)";
  if (opts?.seriesNormalize === "zscore") return "Z-score (standard deviations from mean)";
  const agg: YAggregateOption = yi < 0 ? "count" : (opts?.yAggregate ?? fallbackAgg);
  return aggregateAxisTitle(agg, yi >= 0 ? fieldLabel(opts, yi) : null);
}

export function setLegend(
  opts: ChartRenderOpts | undefined,
  entries: { label: string; color: string; shape?: string; glyph?: string }[],
): void {
  if (opts) opts.legend = entries;
}

export function plotOf(w: number, h: number, pad: number, opts?: ChartRenderOpts): PlotRect {
  return opts?.plotBounds ? { ...opts.plotBounds } : { left: pad, top: pad, right: w - pad, bottom: h - pad };
}

export function fieldDisplayFormat(opts: ChartRenderOpts | undefined, fieldIdx: number): TooltipDisplayFormat | undefined {
  const name = fieldIdx >= 0 ? opts?.fieldNames?.[fieldIdx] : undefined;
  return name ? opts?.fieldFormats?.[name] : undefined;
}

export function formatAxisTooltip(
  opts: ChartRenderOpts | undefined,
  fieldIdx: number,
  v: number,
): string {
  const fmt = fieldDisplayFormat(opts, fieldIdx);
  const unit =
    fieldIdx === opts?.measureFieldIdx ? opts?.yUnit
    : fieldIdx === opts?.dimensionFieldIdx ? opts?.xUnit
    : null;
  return formatTooltipNumber(v, unit, fmt);
}
