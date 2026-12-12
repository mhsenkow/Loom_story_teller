// =================================================================
// Discover thumb entity emphasis — dim non-leader marks when an identity
// column is set on the chart recipe (tooltipKeyField / trail).
// =================================================================

import { chartNumber } from "./chartNumbers";
import type { ChartRecommendation } from "./recs/types";

export function discoverEntityField(rec: ChartRecommendation): string | null {
  return rec.tooltipKeyField ?? rec.trailId ?? null;
}

/** Leading entity by summed measure (or row count) along the identity column. */
export function thumbLeaderEntity(
  rec: ChartRecommendation,
  columns: string[],
  rows: unknown[][],
): string | null {
  const field = discoverEntityField(rec);
  if (!field) return null;
  const idx = columns.indexOf(field);
  if (idx < 0) return null;
  const yIdx = rec.yField ? columns.indexOf(rec.yField) : -1;
  const totals = new Map<string, number>();
  for (const r of rows) {
    const key = String(r[idx] ?? "");
    if (!key) continue;
    if (yIdx < 0) {
      totals.set(key, (totals.get(key) ?? 0) + 1);
      continue;
    }
    const v = chartNumber(r[yIdx]);
    if (!Number.isFinite(v)) continue;
    totals.set(key, (totals.get(key) ?? 0) + v);
  }
  if (!totals.size) return null;
  return [...totals.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}