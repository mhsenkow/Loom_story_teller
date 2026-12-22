// =================================================================
// chartReading — plain-language facts from values registered at paint
// =================================================================

import type { ChartRecommendation } from "./recommendations";
import { resolveChartCompareMode } from "./recs/types";
import type { HitTarget } from "./chartTooltip";

function compareReadingPhrase(chart: ChartRecommendation): string {
  const mode = resolveChartCompareMode(chart);
  if (mode === "yoy") return " Includes year-over-year (YoY) comparison overlay.";
  if (mode === "mom") return " Includes month-over-month (MoM) comparison overlay.";
  if (mode === "wow") return " Includes week-over-week (WoW) comparison overlay.";
  if (mode === "half") return " Includes prior-period comparison overlay.";
  return "";
}

/** Synthesize lightweight hit/reading entries from scatter bounds (used when WebGPU owns drawing). */
export function scatterHitsFromBounds(
  sd: { points: { x: number; y: number }[]; rowIndices: number[] },
  xField: string,
  yField: string | null,
  rows?: unknown[][],
  columns?: string[],
  maxEntries = 5_000,
): HitTarget[] {
  const measure = yField ?? "y";
  const n = sd.points.length;
  if (!n) return [];
  const step = n > maxEntries ? n / maxEntries : 1;
  const out: HitTarget[] = [];
  const xi = columns ? columns.indexOf(xField) : -1;
  const yi = columns && yField ? columns.indexOf(yField) : -1;
  const count = Math.min(n, maxEntries);
  for (let k = 0; k < count; k++) {
    const i = Math.floor(k * step);
    const pt = sd.points[i]!;
    const rowIdx = sd.rowIndices[i] ?? i;
    const rawRow = rows?.[rowIdx];
    const label = xi >= 0 && rawRow ? String(rawRow[xi] ?? pt.x) : String(pt.x);
    out.push({
      rowIndex: rowIdx,
      shape: "circle",
      cx: pt.x,
      cy: pt.y,
      r: 3,
      match: xi >= 0 ? [[xi, label]] : [],
      reading: {
        label,
        value: pt.y,
        measure,
        order: pt.x,
      },
      summary: {
        columns: [xField, measure],
        row: [label, yi >= 0 && rawRow ? (rawRow[yi] as number | string | null) : pt.y],
      },
    });
  }
  return out;
}

export type ChartReadingFact = { title: string; label: string; value: string; hit: HitTarget };
export type ChartReading = { headline: string; context: string; guide: string; facts: ChartReadingFact[] };
type Observation = { hit: HitTarget; data: NonNullable<HitTarget["reading"]> };
const number = (value: number) =>
  Number.isFinite(value)
    ? value.toLocaleString(undefined, Math.abs(value) > 0 && Math.abs(value) < 0.01
      ? { maximumSignificantDigits: 5 } : { maximumFractionDigits: 2 })
    : "0";
const safeLabel = (label: string | undefined | null) => (label && label.trim()) || "Item";
const fact = (title: string, point: Observation): ChartReadingFact => ({
  title,
  label: safeLabel(point.data.label),
  value: number(point.data.value),
  hit: point.hit,
});
const extrema = (points: Observation[]) => {
  let high = points[0], low = points[0];
  let tied = 1;
  for (const p of points.slice(1)) {
    if (p.data.value > high.data.value) { high = p; tied = 1; }
    else if (p.data.value === high.data.value) tied++;
    if (p.data.value < low.data.value) low = p;
  }
  return { high, low, tied };
};

export function buildChartReading(chart: ChartRecommendation | null, targets: HitTarget[] | undefined): ChartReading | null {
  if (!chart || chart.y2Field) return null;
  const supported = [
    "bar", "line", "area", "pie", "histogram", "scatter", "box",
    "lollipop", "dumbbell", "slope", "waterfall", "pareto", "funnel",
    "treemap", "heatmap", "pyramid", "dataCube",
    "candlestick", "bullet", "gantt", "alluvial", "chord",
    "wordCloud", "radar", "bump", "calendar", "rose", "calendarRose", "windRose",
  ];
  if (!supported.includes(chart.kind)) return null;
  const points: Observation[] = [];
  for (const hit of targets ?? []) {
    if (hit.auxiliary) continue;
    if (hit.reading) {
      if (Number.isFinite(hit.reading.value)) points.push({ hit, data: hit.reading });
      continue;
    }
    const row = hit.summary?.row;
    const cols = hit.summary?.columns;
    if (row && cols && row.length >= 2) {
      const val = row[1];
      if (typeof val === "number" && Number.isFinite(val)) {
        points.push({ hit, data: { label: safeLabel(String(row[0] ?? "")), value: val, measure: cols[1] || "Value" } });
      }
    }
  }
  if (!points.length || points.some(p => p.data.measure !== points[0].data.measure)) return null;
  const measure = (points[0].data.measure && points[0].data.measure.trim()) || "Value";
  if (chart.rowField) {
    const byFacet = new Map<string, Observation[]>();
    for (const p of points) {
      const k = p.data.series ?? "Facet";
      if (!byFacet.has(k)) byFacet.set(k, []);
      byFacet.get(k)!.push(p);
    }
    const totals = [...byFacet.entries()]
      .map(([label, obs]) => {
        let max = obs[0]!.data.value;
        for (let i = 1; i < obs.length; i++) if (obs[i]!.data.value > max) max = obs[i]!.data.value;
        return { label, obs, max };
      })
      .sort((a, b) => b.max - a.max);
    if (totals.length >= 2) {
      const top = totals[0]!;
      const bottom = totals.at(-1)!;
      const topPt = extrema(top.obs).high;
      const lowPt = extrema(bottom.obs).high;
      return {
        headline: `${top.label} leads facets in ${measure} (peak ${number(top.max)}); ${bottom.label} peaks lowest (${number(bottom.max)}).`,
        context: `${measure} across ${totals.length} facets · ${points.length.toLocaleString()} plotted observations.`,
        guide: `Compare panels side by side on ${chart.rowField}.`,
        facts: [fact(`Top facet (${top.label})`, topPt), fact(`Lowest facet (${bottom.label})`, lowPt)],
      };
    }
    return null;
  }
  if (chart.comparePrevious && points.length < 2) return null;
  if (chart.kind === "scatter") {
    const pairs = points.filter((p) => Number.isFinite(p.data.order));
    if (pairs.length < 3) return null;
    const n = pairs.length;
    // Scale-safe mean and Pearson r so extreme finite values (e.g. 1e200) never overflow to NaN/Infinity.
    let minX = pairs[0]!.data.order!, maxX = minX, minY = pairs[0]!.data.value, maxY = minY;
    for (let i = 1; i < n; i++) {
      const px = pairs[i]!.data.order!, py = pairs[i]!.data.value;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const spanX = maxX - minX, spanY = maxY - minY;
    let r = 0;
    if (spanX > 0 && spanY > 0 && Number.isFinite(spanX) && Number.isFinite(spanY)) {
      const xs = pairs.map((p) => (p.data.order! - minX) / spanX);
      const ys = pairs.map((p) => (p.data.value - minY) / spanY);
      const meanX = xs.reduce((s, v) => s + v, 0) / n;
      const meanY = ys.reduce((s, v) => s + v, 0) / n;
      let num = 0, dx2 = 0, dy2 = 0;
      for (let i = 0; i < n; i++) {
        const dx = xs[i]! - meanX, dy = ys[i]! - meanY;
        num += dx * dy;
        dx2 += dx * dx;
        dy2 += dy * dy;
      }
      const denom = Math.sqrt(dx2) * Math.sqrt(dy2);
      r = denom > 0 && Number.isFinite(num / denom) ? Math.max(-1, Math.min(1, num / denom)) : 0;
    }
    const r2 = r * r;
    const strength = Math.abs(r) >= 0.7 ? "Strong" : Math.abs(r) >= 0.4 ? "Moderate" : Math.abs(r) >= 0.2 ? "Weak" : "Very weak";
    const dir = Math.abs(r) < 0.1 ? "no linear" : r > 0 ? "positive" : "negative";
    const { high, low } = extrema(pairs);
    return {
      headline: `${strength} ${dir} association between ${chart.xField} and ${measure} (r = ${r.toFixed(2)}, R² = ${(r2 * 100).toFixed(0)}%, n = ${n.toLocaleString()}).`,
      context: `${measure} vs ${chart.xField} · ${n.toLocaleString()} plotted points. Pearson correlation measures linear fit only.`,
      guide: "Look for clusters, curves, or isolated outliers that can pull a linear correlation up or down.",
      facts: [fact(`Highest ${measure}`, high), ...(low !== high ? [fact(`Lowest ${measure}`, low)] : [])],
    };
  }
  if (chart.kind === "box") {
    const { high, low, tied } = extrema(points);
    return {
      headline:
        tied > 1
          ? `${tied} groups share the highest median ${measure} (${number(high.data.value)}).`
          : `${high.data.label} has the highest median ${measure} at ${number(high.data.value)}.`,
      context: `${measure} · ${points.length.toLocaleString()} groups shown. Boxes span Q1–Q3 around the median.`,
      guide: "Compare center lines for typical values and box height for the middle 50% spread.",
      facts: [fact("Highest median", high), ...(low !== high ? [fact("Lowest median", low)] : [])],
    };
  }
  if (chart.kind === "line" || chart.kind === "area" || chart.kind === "slope") {
    const groups = new Map<string, Observation[]>();
    for (const p of points) {
      if (chart.kind !== "slope" && !Number.isFinite(p.data.order)) return null;
      const key = p.data.series ?? "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(p);
    }
    for (const group of groups.values()) {
      if (group.every((p) => Number.isFinite(p.data.order))) {
        group.sort((a, b) => a.data.order! - b.data.order!);
      }
    }
    const compareNote = compareReadingPhrase(chart);
    const context = `${measure} · ${points.length.toLocaleString()} plotted values. Based on the visible chart, after filters and transformations.${compareNote}`;
    const guide = `Read ${chart.xField} from left to right. Higher positions mean larger values. A change between the first and last points does not describe every change in between.`;
    if (groups.size > 1) {
      const ends = [...groups.values()].map(group => group.at(-1)!);
      const aligned = ends.every(p => p.data.order === ends[0].data.order && p.data.label === ends[0].data.label);
      const { high, tied } = extrema(ends);
      return {
        headline: aligned
          ? tied === 1 ? `${high.data.series} finishes highest at ${number(high.data.value)} (${high.data.label}).` : `${tied} series share the highest final value: ${number(high.data.value)} (${high.data.label}).`
          : `${groups.size} series are shown, with different ending ${chart.xField} values.`,
        context, guide,
        facts: (aligned ? [...ends].sort((a, b) => b.data.value - a.data.value) : ends).slice(0, 3).map(p => ({ ...fact(p.data.series || "Series", p), label: `Last shown: ${p.data.label}` })),
      };
    }
    const ordered = [...groups.values()][0];
    const first = ordered[0], last = ordered.at(-1)!;
    const { high } = extrema(ordered);
    const delta = last.data.value - first.data.value;
    const direction = delta > 0 ? "rose" : "fell";
    const pctRaw = first.data.value > 0 && last.data.value >= 0 && delta !== 0 && Number.isFinite(delta)
      ? (delta / first.data.value) * 100
      : NaN;
    const percent = chart.seriesNormalize !== "zscore" && Number.isFinite(pctRaw)
      ? ` (${number(Math.abs(pctRaw))}% ${delta > 0 ? "higher" : "lower"})` : "";
    const headline = ordered.length === 1 ? `One plotted value: ${number(first.data.value)} at ${safeLabel(first.data.label)}.`
      : delta === 0 ? `${measure} starts and ends at ${number(first.data.value)}.`
      : !Number.isFinite(delta) ? `${measure} shifted from ${number(first.data.value)} to ${number(last.data.value)}.`
      : `${measure} ${direction} from ${number(first.data.value)} to ${number(last.data.value)}${percent}.`;
    return { headline, context, guide, facts: ordered.length === 1 ? [fact("Shown value", first)] : [fact("First shown", first), fact("Last shown", last), fact("Highest point", high)] };
  }
  if (chart.kind === "candlestick") {
    const ordered = points.every((p) => Number.isFinite(p.data.order))
      ? [...points].sort((a, b) => a.data.order! - b.data.order!)
      : points;
    const { high, low } = extrema(ordered);
    const first = ordered[0]!, last = ordered.at(-1)!;
    const delta = last.data.value - first.data.value;
    const headline = ordered.length === 1
      ? `${safeLabel(first.data.label)}: ${measure} at ${number(first.data.value)}.`
      : delta === 0
        ? `${measure} starts and ends at ${number(first.data.value)} (range ${number(low.data.value)}–${number(high.data.value)}).`
        : `${measure} moved ${delta > 0 ? "up" : "down"} from ${number(first.data.value)} to ${number(last.data.value)} (range ${number(low.data.value)}–${number(high.data.value)}).`;
    return {
      headline,
      context: `${measure} · ${ordered.length.toLocaleString()} intervals shown. Based on plotted values after filters.`,
      guide: "Bodies span open to close; wicks mark high and low across each interval.",
      facts: ordered.length === 1 ? [fact("Shown interval", first)] : [fact("Highest", high), fact("Lowest", low)],
    };
  }
  if (chart.kind === "bump") {
    const isDelta = chart.bumpMode === "delta";
    const seriesSet = new Map<string, Observation[]>();
    for (const p of points) {
      const key = p.data.series ?? "";
      if (!seriesSet.has(key)) seriesSet.set(key, []);
      seriesSet.get(key)!.push(p);
    }
    if (seriesSet.size > 1 && points.every((p) => Number.isFinite(p.data.order))) {
      for (const g of seriesSet.values()) g.sort((a, b) => a.data.order! - b.data.order!);
      const ends = [...seriesSet.values()].map((g) => g.at(-1)!);
      const aligned = ends.every((p) => p.data.order === ends[0]!.data.order && p.data.label === ends[0]!.data.label);
      const { high, tied } = extrema(ends);
      const leader = safeLabel(high.data.series || high.data.label);
      return {
        headline: aligned
          ? tied === 1
            ? `${leader} ${isDelta ? "posts the largest rank shift" : "finishes on top"} at ${number(high.data.value)} (${safeLabel(high.data.label)}).`
            : `${tied} series share the ${isDelta ? "largest rank shift" : "top ending value"}: ${number(high.data.value)}.`
          : `${seriesSet.size} series shown across rank trajectories with different ending periods.`,
        context: `${measure} · ${points.length.toLocaleString()} plotted ${isDelta ? "rank changes" : "rank positions"}.`,
        guide: isDelta ? "Positive values mean climbs; negative values mean drops." : "Follow each line from left to right to spot climbs and slips.",
        facts: (aligned ? [...ends].sort((a, b) => b.data.value - a.data.value) : ends).slice(0, 3).map((p) => fact(safeLabel(p.data.series || p.data.label), p)),
      };
    }
  }
  const { high, low, tied } = extrema(points);
  const nounMap: Record<string, string> = {
    pie: "slices",
    histogram: "occupied ranges",
    treemap: "tiles",
    heatmap: "cells",
    dataCube: "voxels",
    funnel: "stages",
    waterfall: "steps",
    pareto: "categories",
    lollipop: "categories",
    dumbbell: "pairs",
    pyramid: "groups",
    bullet: "metrics",
    gantt: "intervals",
    alluvial: "flows",
    chord: "connections",
    wordCloud: "terms",
    radar: "axes",
    bump: "positions",
    calendar: "periods",
    calendarRose: "periods",
    rose: "directions",
    windRose: "directions",
  };
  const noun = nounMap[chart.kind] ?? "categories";
  let headline = tied === points.length && points.length > 1 ? `All ${points.length} ${noun} have the same value: ${number(high.data.value)}.`
    : tied > 1 ? `${tied} ${noun} share the highest value: ${number(high.data.value)}.`
    : `${safeLabel(high.data.label)} is highest at ${number(high.data.value)}.`;
  let guide = "Compare the marks. The values describe the items shown, which may be a subset of your data.";
  const extraFacts: ChartReadingFact[] = [];
  const shareKinds: Record<string, string> = {
    pie: "slice",
    treemap: "share",
    alluvial: "flow",
    chord: "connection",
    wordCloud: "term",
    windRose: "direction",
    rose: "direction",
  };
  const kindGuides: Record<string, string> = {
    pie: "Each slice is part of the displayed total. The Other slice combines smaller categories. Only positive slice values are included.",
    treemap: "Each mark is part of the displayed total.",
    bullet: "Compare each bar against its target tick and qualitative bands.",
    gantt: "Read bars left to right along the timeline to compare start, end, and duration.",
    alluvial: "Band thickness shows the magnitude flowing between stages.",
    chord: "Thicker arcs indicate stronger connections between categories.",
    wordCloud: "Larger labels represent higher frequency or magnitude.",
    radar: "Compare distances from the center across each axis.",
    calendar: "Brighter cells mark higher activity across calendar periods.",
    calendarRose: "Longer petals mark busier periods around the cycle.",
    windRose: "Petal length reflects frequency or magnitude in each direction.",
    rose: "Petal length reflects frequency or magnitude in each sector.",
    bump: "Compare positions across the series to spot climbs and drops.",
  };
  if (shareKinds[chart.kind]) {
    const total = points.reduce((sum, p) => sum + p.data.value, 0);
    if (total > 0 && Number.isFinite(total) && tied === 1) {
      headline = `${safeLabel(high.data.label)} is the largest ${shareKinds[chart.kind]}: ${number(high.data.value / total * 100)}% of the displayed total.`;
    }
    if (kindGuides[chart.kind]) guide = kindGuides[chart.kind]!;
  } else if (kindGuides[chart.kind]) {
    guide = kindGuides[chart.kind]!;
  } else if (chart.kind === "histogram") {
    headline = tied === 1 ? `${safeLabel(high.data.label)} is the busiest range, with ${number(high.data.value)} observations.` : `${tied} ranges tie for the most observations: ${number(high.data.value)} each.`;
    guide = "Each bar counts observations in a range. Taller bars mean more observations, not larger individual values.";
  } else if (points.length >= 4 && points.every((p) => p.data.value >= 0)) {
    const total = points.reduce((sum, p) => sum + p.data.value, 0);
    if (total > 0) {
      const top3 = [...points].sort((a, b) => b.data.value - a.data.value).slice(0, 3);
      const share = (top3.reduce((s, p) => s + p.data.value, 0) / total) * 100;
      extraFacts.push({ title: "Top-3 share", label: top3.map((p) => safeLabel(p.data.label)).join(", "), value: `${number(share)}%`, hit: top3[0]!.hit });
    }
  }
  if (chart.kind === "waterfall") {
    const net = points.reduce((sum, p) => sum + p.data.value, 0);
    headline = `Net change across ${points.length} steps: ${number(net)} (largest step: ${safeLabel(high.data.label)} at ${number(high.data.value)}).`;
    guide = "Read left to right to see how positive and negative steps combine into the net total.";
  } else if (chart.kind === "funnel" && points.length >= 2 && points[0]!.data.value > 0) {
    const retained = (points.at(-1)!.data.value / points[0]!.data.value) * 100;
    headline = `${safeLabel(points[0]!.data.label)} → ${safeLabel(points.at(-1)!.data.label)}: ${number(retained)}% retained (${number(points.at(-1)!.data.value)} of ${number(points[0]!.data.value)}).`;
    guide = "Each stage compares against the starting stage and the step before it.";
  }
  return {
    headline,
    context: `${measure} · ${points.length.toLocaleString()} ${noun} shown. Based on the visible chart, after filters and aggregation.${compareReadingPhrase(chart)}`,
    guide,
    facts: [fact(tied > 1 ? "Joint highest" : chart.kind === "histogram" ? "Busiest range" : "Highest", high), ...(low !== high ? [fact("Lowest", low)] : []), ...extraFacts],
  };
}

// ---- Last painted marks (for share captions / alt text) -----------------
// The share sheet lives outside the chart stage, so the paint pass notes its
// hit targets here; buildChartReading can then describe the exact marks drawn.
let lastPainted: { chart: ChartRecommendation; targets: HitTarget[] } | null = null;

/** Called by the paint pass after hit targets are registered. */
export function noteReadingTargets(chart: ChartRecommendation | null | undefined, targets: HitTarget[] | undefined): void {
  lastPainted = chart && targets ? { chart, targets } : null;
}

/** Hit targets from the most recent paint of this chart (same object or same id + encoding), else null. */
export function readingTargetsFor(chart: ChartRecommendation | null | undefined): HitTarget[] | null {
  if (!chart || !lastPainted) return null;
  const p = lastPainted.chart;
  if (p === chart) return lastPainted.targets;
  const same = p.id === chart.id && p.kind === chart.kind && p.xField === chart.xField && p.yField === chart.yField && p.colorField === chart.colorField && p.yAggregate === chart.yAggregate;
  return same ? lastPainted.targets : null;
}
