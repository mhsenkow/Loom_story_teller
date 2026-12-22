// =================================================================
// Loom — Blob chart kinds (amorphous / organic "Creative" charts)
// =================================================================
// Leaf module (no imports) so oddChartsRec can spread the list into
// ODD_CHART_KINDS without an import cycle. Renderers live in
// src/lib/canvasCharts/blob/<kind>.ts; shared geometry (force layout,
// marching squares, power diagrams, splines) in blob/blobShared.ts.
// =================================================================

export const BLOB_CHART_KINDS = [
  "gooClusters",
  "voronoiTreemap",
  "cellCulture",
  "inkBlot",
  "slimeMold",
  "densityJelly",
  "soapFoam",
  "amoeba",
  "pebbleCairn",
  "lavaLamp",
] as const;

export type BlobChartKind = (typeof BLOB_CHART_KINDS)[number];

export const BLOB_CHART_LABELS: Record<BlobChartKind, string> = {
  gooClusters: "Goo clusters",
  voronoiTreemap: "Voronoi treemap",
  cellCulture: "Petri dish",
  inkBlot: "Ink blot",
  slimeMold: "Slime mold network",
  densityJelly: "Density jelly",
  soapFoam: "Soap foam",
  amoeba: "Amoeba",
  pebbleCairn: "Pebble cairn",
  lavaLamp: "Lava lamp",
};

const BLOB_SET = new Set<string>(BLOB_CHART_KINDS);

export function isBlobChartKind(kind: string): kind is BlobChartKind {
  return BLOB_SET.has(kind);
}
