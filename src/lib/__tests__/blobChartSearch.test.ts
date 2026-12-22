import { describe, it, expect } from "vitest";
import { searchChartKinds, CHART_KIND_CATALOG } from "@/lib/chartKindSearch";
import { BLOB_CHART_KINDS, type BlobChartKind } from "@/lib/blobChartKinds";
import { oddChartDataSupport } from "@/lib/oddChartsRec";

// Plain-language searches people type for the organic "Creative" charts.
const QUERIES: Record<BlobChartKind, string[]> = {
  gooClusters: ["goo blobs", "metaballs", "blob goo metaball"],
  voronoiTreemap: ["voronoi treemap", "weighted voronoi", "voronoi treemap cells"],
  cellCulture: ["petri dish", "bacteria colonies", "petri dish cells bacteria"],
  inkBlot: ["rorschach", "ink blot", "rorschach ink blot"],
  slimeMold: ["slime mold", "physarum", "slime mold network"],
  densityJelly: ["density jelly", "gummy", "density jelly contour"],
  soapFoam: ["soap bubbles", "foam", "soap bubbles foam"],
  amoeba: ["amoeba", "pseudopods", "amoeba radial blob"],
  pebbleCairn: ["pebbles stones", "cairn", "pebbles stones cairn"],
  lavaLamp: ["lava lamp", "wax blobs"],
};

describe("blob chart kinds in the picker", () => {
  it.each(BLOB_CHART_KINDS)("%s is listed under Creative", (kind) => {
    expect(CHART_KIND_CATALOG.find((e) => e.value === kind)?.group).toBe("Creative");
  });

  it.each(BLOB_CHART_KINDS)("%s is found by its everyday words", (kind) => {
    for (const q of QUERIES[kind]) {
      const top = searchChartKinds(q).slice(0, 3).map((e) => e.value);
      expect(top, q).toContain(kind);
    }
  });

  it.each(BLOB_CHART_KINDS)("%s has a data-support rule", (kind) => {
    const cols = [
      { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
      { name: "value", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "0", max_value: "100" },
      { name: "other", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "0", max_value: "100" },
    ];
    const res = oddChartDataSupport(cols as never, kind);
    expect(res.reason).not.toBe("Unknown odd chart");
  });
});
