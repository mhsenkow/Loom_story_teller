// =================================================================
// Loom — Art chart kinds (pictorial / esoteric "Creative" charts)
// =================================================================
// Leaf module (no imports) so oddChartsRec can spread the list into
// ODD_CHART_KINDS without an import cycle. Renderers live in
// src/lib/canvasCharts/art/<kind>.ts.
// =================================================================

export const ART_CHART_KINDS = [
  "meadow",
  "bakedPie",
  "stainedGlass",
  "constellation",
  "treeRings",
  "crossStitch",
  "inkWash",
  "skyline",
  "solarSystem",
  "bookshelf",
] as const;

export type ArtChartKind = (typeof ART_CHART_KINDS)[number];

export const ART_CHART_LABELS: Record<ArtChartKind, string> = {
  meadow: "Flower meadow",
  bakedPie: "Baked pie",
  stainedGlass: "Stained glass",
  constellation: "Constellations",
  treeRings: "Tree rings",
  crossStitch: "Cross-stitch",
  inkWash: "Ink wash",
  skyline: "City skyline",
  solarSystem: "Solar system",
  bookshelf: "Bookshelf",
};

const ART_SET = new Set<string>(ART_CHART_KINDS);

export function isArtChartKind(kind: string): kind is ArtChartKind {
  return ART_SET.has(kind);
}
