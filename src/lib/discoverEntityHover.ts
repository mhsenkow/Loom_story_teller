// =================================================================
// Discover entity hover helper — resolves the identity field for
// ChartStage hover emphasis on Discover-opened charts (PASS IV #61).
// =================================================================

import type { ChartRecommendation } from "./recs/types";
import { discoverEntityField } from "./thumbEntityFocus";

export interface DiscoverEntityHoverState {
  field: string;
  fieldIdx: number;
  value: string;
  matchCount: number;
  totalCount: number;
  matchingIndices: number[];
}

/**
 * Given a chart recommendation, dataset columns/rows, and the hovered row index,
 * returns the matching entity group for consistent highlight/dim behavior across
 * Discover thumbnails and the full ChartStage view.
 */
export function resolveDiscoverEntityHover(
  rec: ChartRecommendation,
  columns: readonly string[],
  rows: readonly (readonly unknown[])[],
  hoveredRowIdx: number | null | undefined,
): DiscoverEntityHoverState | null {
  if (hoveredRowIdx == null || hoveredRowIdx < 0 || hoveredRowIdx >= rows.length) {
    return null;
  }
  const field = discoverEntityField(rec);
  if (!field) return null;
  const fieldIdx = columns.indexOf(field);
  if (fieldIdx < 0) return null;
  const raw = rows[hoveredRowIdx]?.[fieldIdx];
  if (raw == null || raw === "") return null;
  const value = String(raw);
  const matchingIndices: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i]?.[fieldIdx] ?? "") === value) {
      matchingIndices.push(i);
    }
  }
  return {
    field,
    fieldIdx,
    value,
    matchCount: matchingIndices.length,
    totalCount: rows.length,
    matchingIndices,
  };
}

/** Fast predicate for ChartStage mark renderers to dim non-matching entities on hover. */
export function isEntityRowMatch(
  fieldIdx: number,
  focusValue: string | null | undefined,
  row: readonly unknown[],
): boolean {
  if (focusValue == null || fieldIdx < 0) return true;
  return String(row[fieldIdx] ?? "") === focusValue;
}
