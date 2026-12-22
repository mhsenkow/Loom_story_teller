import { describe, it, expect } from "vitest";
import { searchChartKinds, CHART_KIND_CATALOG } from "@/lib/chartKindSearch";
import { ART_CHART_KINDS, type ArtChartKind } from "@/lib/artChartKinds";

// Plain-language searches people type for the pictorial "Creative" charts.
const QUERIES: Record<ArtChartKind, string[]> = {
  meadow: ["flowers garden", "flower meadow"],
  bakedPie: ["pie food baked", "dessert"],
  stainedGlass: ["stained glass church window", "cathedral"],
  constellation: ["stars night sky", "star map"],
  treeRings: ["tree rings wood growth", "dendrochronology"],
  crossStitch: ["embroidery stitch", "needlework"],
  inkWash: ["brush ink japanese", "sumi"],
  skyline: ["city buildings", "skyscrapers"],
  solarSystem: ["planets space", "orbit"],
  bookshelf: ["books library", "bookcase"],
};

describe("art chart kinds in the picker", () => {
  it.each(ART_CHART_KINDS)("%s is listed under Creative", (kind) => {
    expect(CHART_KIND_CATALOG.find((e) => e.value === kind)?.group).toBe("Creative");
  });

  it.each(ART_CHART_KINDS)("%s is found by its everyday words", (kind) => {
    for (const q of QUERIES[kind]) {
      const top = searchChartKinds(q).slice(0, 3).map((e) => e.value);
      expect(top, q).toContain(kind);
    }
  });
});
