import { findChartDefinition } from "./chartDefinitions";
// Scatter navigation needs one coordinate plane; facets use their painted marks.
export function usesScatterNavigation(chart: { kind: string; rowField?: string | null } | null | undefined): boolean {
  return !!chart && !chart.rowField && findChartDefinition(chart.kind)?.interactions.navigation === "scatter";
}

/** Line / area / bar without facets: horizontal brush-zoom on X. */
export function usesCartesianXZoom(
  chart: { kind: string; rowField?: string | null } | null | undefined,
): boolean {
  if (!chart || chart.rowField) return false;
  const k = chart.kind;
  return k === "line" || k === "area" || k === "bar";
}
