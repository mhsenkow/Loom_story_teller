// =================================================================
// Loom — Pure geographic atlas metadata (no topojson-client / d3-geo)
// =================================================================

/** Basemap atlas. Lon/lat charts default to world; choropleths pick from the data. */
export type AtlasKind = "world" | "worldDetail" | "us" | "usCounties";

export const ATLAS_OPTIONS: {
  value: AtlasKind;
  label: string;
  description: string;
}[] = [
  { value: "world", label: "World", description: "Countries — clear globe and world maps" },
  { value: "worldDetail", label: "World detail", description: "Countries at higher resolution" },
  { value: "us", label: "US states", description: "United States with Alaska & Hawaii insets" },
  { value: "usCounties", label: "US counties", description: "County polygons for detailed US fills" },
];

export function isUsAtlasKind(kind: AtlasKind): boolean {
  return kind === "us" || kind === "usCounties";
}
