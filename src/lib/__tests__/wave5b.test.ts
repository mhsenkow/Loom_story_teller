import { describe, expect, it } from "vitest";
import { parseNaturalLanguageDive } from "../diveNl";
import { expandCatalogQuery, filterCatalog, matchesCatalogSearch, sourceCatalog } from "../sourceCatalog";
import { auditChartDesign } from "../chartAudit";
import { searchCommandPalette } from "../commandPalette";
import type { DiveColumnProfile } from "../dive";
import type { ChartRecommendation } from "../recommendations";

const diveCols: DiveColumnProfile[] = [
  { name: "city", kind: "category", distinct: 50, top: ["NYC", "LA"] },
  { name: "aqi", kind: "number", distinct: 120, top: [] },
  { name: "ts", kind: "time", distinct: 1000, top: [] },
];

describe("Wave 5B — NL-to-Dive parser (4.05)", () => {
  it("parses top-N, aggregate, metric, groupBy, numeric filter, and range", () => {
    const patch = parseNaturalLanguageDive("top 10 city by p95 aqi where aqi > 50 over the last 7 days", diveCols);
    expect(patch).not.toBeNull();
    expect(patch?.limit).toBe(10);
    expect(patch?.orderDir).toBe("desc");
    expect(patch?.range).toBe("7d");
    expect(patch?.groupBy).toEqual(["city"]);
    expect(patch?.metrics).toEqual([{ agg: "p95", column: "aqi" }]);
    expect(patch?.filters).toEqual([{ column: "aqi", op: ">", values: ["50"] }]);
  });

  it("returns null when no columns or Dive clauses match", () => {
    expect(parseNaturalLanguageDive("hello world", diveCols)).toBeNull();
  });
});

describe("Wave 5B — CommandPalette Ask your data (4.07)", () => {
  it("surfaces chart:ask for natural-language chart prompts", () => {
    const hits = searchCommandPalette("show revenue by region as bar", { columns: ["region", "revenue"] });
    const ask = hits.find((h) => h.id === "chart:ask");
    expect(ask).toBeDefined();
    expect(ask?.nlAsk).toBe("show revenue by region as bar");
  });
});

describe("Wave 5B — semantic catalog search (4.18)", () => {
  it("expands synonyms and finds matching feeds", () => {
    const groups = expandCatalogQuery("quakes");
    expect(groups[0]).toContain("usgs");
    expect(matchesCatalogSearch("USGS Earthquake feed", "quakes")).toBe(true);
    expect(matchesCatalogSearch("OpenSky aircraft states", "flights")).toBe(true);
    expect(matchesCatalogSearch("UK grid carbon intensity", "emissions")).toBe(true);

    const all = sourceCatalog();
    const quakes = filterCatalog(all, { query: "quakes" });
    expect(quakes.some((e) => e.ref === "feed:usgs")).toBe(true);
  });
});

describe("Wave 5B — chart critique & accessibility checker (4.19)", () => {
  const cols = [
    { name: "category", data_type: "VARCHAR", distinct_count: 24, null_count: 0, min_value: null, max_value: null },
    { name: "amount", data_type: "DOUBLE", distinct_count: 200, null_count: 0, min_value: "1", max_value: "5000" },
  ];

  it("flags bar non-linear baseline, high cardinality, low contrast, and missing unit", () => {
    const barChart: ChartRecommendation = {
      id: "c1",
      kind: "bar",
      title: "Amount by category",
      subtitle: "",
      xField: "category",
      yField: "amount",
      colorField: "category",
      yScale: "log",
      score: 0.9,
      spec: {},
    };
    const issues = auditChartDesign(barChart, cols, { customColors: "#0a0e1a" }, "dark");
    const ids = issues.map((i) => i.id);
    expect(ids).toContain("bar-non-linear-baseline");
    expect(ids).toContain("high-color-cardinality");
    expect(ids).toContain("low-contrast-palette");
    expect(ids).toContain("missing-unit-context");
    expect(issues.find((i) => i.id === "bar-non-linear-baseline")?.fixPatch?.chart?.yScale).toBe("linear");
    expect(issues.find((i) => i.id === "high-color-cardinality")?.fixPatch?.chart?.groupInto).toBe(8);
  });

  it("suggests log scale on skewed scatter/line charts", () => {
    const lineChart: ChartRecommendation = {
      id: "c2",
      kind: "line",
      title: "Amount trend",
      subtitle: "USD",
      xField: "category",
      yField: "amount",
      colorField: null,
      score: 0.9,
      spec: {},
    };
    const issues = auditChartDesign(lineChart, cols, {}, "dark");
    expect(issues.map((i) => i.id)).toContain("heavy-tail-skew");
    expect(issues.find((i) => i.id === "heavy-tail-skew")?.fixPatch?.chart?.yScale).toBe("log");
  });
});
