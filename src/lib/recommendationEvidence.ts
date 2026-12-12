// =================================================================
// recommendationEvidence — data-backed “why this chart” for uploads
// =================================================================
// Uses the loaded sample (and column stats) to append measured lines
// to generic kind reasons — same spirit as Discover evidence, no LLM.
// =================================================================

import type { ColumnInfo, QueryResult } from "./queryTypes";
import type { ChartRecommendation } from "./recommendations";
import { getRecommendationReason } from "./recs/expand";
import { pearsonAbs, sampleNumericPair } from "./recs/columns";
import { defaultYAggregate } from "./chartSupport";

function topCategoryShare(
  sample: QueryResult,
  field: string,
): { label: string; share: number; n: number } | null {
  const ci = sample.columns.indexOf(field);
  if (ci < 0) return null;
  const counts = new Map<string, number>();
  let n = 0;
  for (const row of sample.rows) {
    const v = row[ci];
    if (v == null || v === "") continue;
    const k = String(v);
    counts.set(k, (counts.get(k) ?? 0) + 1);
    n++;
  }
  if (n < 3) return null;
  let bestK = "";
  let best = 0;
  for (const [k, c] of counts) {
    if (c > best) {
      best = c;
      bestK = k;
    }
  }
  return { label: bestK, share: best / n, n };
}

function scatterRho(sample: QueryResult, xField: string, yField: string | null): number | null {
  if (!yField) return null;
  const pair = sampleNumericPair(sample, xField, yField, 400);
  if (!pair) return null;
  const r = pearsonAbs(pair.xs, pair.ys);
  return r > 0.05 ? r : null;
}

/** Base kind reason plus optional measured evidence from the current sample. */
export function getDataBackedRecommendationReason(
  rec: ChartRecommendation,
  sample: QueryResult | null | undefined,
  stats: ColumnInfo[],
): string {
  const base = getRecommendationReason(rec);
  if (!sample?.rows?.length) return base;

  const bits: string[] = [];
  const n = sample.total_rows != null && sample.total_rows > sample.rows.length
    ? `${sample.rows.length.toLocaleString()} of ${sample.total_rows.toLocaleString()} rows`
  : sample.truncated
    ? `${sample.rows.length.toLocaleString()} rows (truncated sample)`
    : `${sample.rows.length.toLocaleString()} rows`;

  if (rec.kind === "scatter" || rec.kind === "bubble") {
    const rho = scatterRho(sample, rec.xField, rec.yField);
    if (rho != null) bits.push(`|r| ≈ ${rho.toFixed(2)} on ${n}`);
    else bits.push(n);
  } else if (
    rec.kind === "bar" ||
    rec.kind === "lollipop" ||
    rec.kind === "pareto" ||
    rec.kind === "pie"
  ) {
    const leader = topCategoryShare(sample, rec.xField);
    if (leader && leader.share >= 0.08) {
      const pct = Math.round(leader.share * 100);
      bits.push(`Top “${leader.label.slice(0, 32)}” ≈ ${pct}% of ${leader.n.toLocaleString()} rows`);
    } else bits.push(n);
  } else if (rec.kind === "corrMatrix") {
    const cols = (rec.tooltipFields?.length ? rec.tooltipFields : stats.map((c) => c.name)).slice(0, 8);
    bits.push(`Pearson r · ${cols.length} measures · ${n} (not Spearman)`);
  } else if (rec.kind === "line" || rec.kind === "area") {
    bits.push(rec.y2Field ? `Dual-axis overlay · ${n}` : n);
  } else {
    bits.push(n);
  }

  const agg = rec.yAggregate ?? defaultYAggregate(rec.kind);
  if (agg && agg !== "count" && rec.yField) bits.push(`${agg} of ${rec.yField}`);

  return bits.length ? `${base} — ${bits.join(" · ")}` : base;
}