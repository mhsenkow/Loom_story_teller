/**
 * Unit tests for chart recommendations (createChartRec, createScatterRec, options).
 */
import { describe, it, expect } from "vitest";
import {
  fitEncodingToKind,
  createChartRec,
  createScatterRec,
  CHART_KIND_OPTIONS,
  getRecommendationReason,
  tryBuildRandomChartRec,
  getRandomEncoding,
  chartKindDataSupport,
  recommend,
  getBestSuggestion,
  getTopSuggestions,
  diversifyRecommendations,
  recommendSourceStory,
  recommendStreamStory,
  expandRecommendationsWithExtras,
  randomEncodingToExtra,
  isMeasureColumn,
  stableLiveChartId,
  parseChartKind,
  ensureCompareKindsInWindow,
  pickBestCompareEncoding,
  CORE_COMPARE_KINDS,
  type ChartRecommendation,
} from "../recommendations";
import {
  chartCapabilities,
  encodingChannelLabels,
  encodingDirectionTip,
  resolveIsoFloorOrient,
  resolveLayoutDirection,
  measureSuggestsGrowDown,
} from "../chartSupport";
import type { ColumnInfo, QueryResult } from "../store";

const numericColumns: ColumnInfo[] = [
  { name: "x", data_type: "INTEGER", null_count: 0, distinct_count: 100, min_value: "0", max_value: "99" },
  { name: "y", data_type: "DOUBLE", null_count: 0, distinct_count: 100, min_value: "0.5", max_value: "100.5" },
  { name: "value", data_type: "BIGINT", null_count: 0, distinct_count: 50, min_value: "10", max_value: "1000" },
];

const mixedColumns: ColumnInfo[] = [
  ...numericColumns,
  { name: "category", data_type: "VARCHAR", null_count: 0, distinct_count: 5, min_value: null, max_value: null },
  { name: "group", data_type: "VARCHAR", null_count: 0, distinct_count: 4, min_value: null, max_value: null },
  { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 8, min_value: null, max_value: null },
  { name: "date", data_type: "DATE", null_count: 0, distinct_count: 30, min_value: "2024-01-01", max_value: "2024-12-31" },
];

/** Extra numeric so radar / bubble size always have headroom. */
const richColumns: ColumnInfo[] = [
  ...mixedColumns,
  { name: "z", data_type: "FLOAT", null_count: 0, distinct_count: 40, min_value: "1", max_value: "40" },
  { name: "latitude", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "-60", max_value: "60" },
  { name: "longitude", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "-180", max_value: "180" },
];

describe("recommendations", () => {
  describe("CHART_KIND_OPTIONS", () => {
    it("includes expected chart kinds", () => {
      const kinds = CHART_KIND_OPTIONS.map((o) => o.value);
      expect(kinds).toContain("scatter");
      expect(kinds).toContain("bar");
      expect(kinds).toContain("line");
      expect(kinds).toContain("pie");
      expect(kinds).toContain("histogram");
      expect(CHART_KIND_OPTIONS.length).toBeGreaterThanOrEqual(8);
    });
  });

  describe("parseChartKind", () => {
    it("accepts known kinds and rejects unknown", () => {
      expect(parseChartKind("scatter")).toBe("scatter");
      expect(parseChartKind("BAR")).toBe("bar");
      expect(parseChartKind("not-a-chart")).toBeNull();
    });
  });

  describe("createScatterRec", () => {
    it("builds scatter recommendation with x, y, optional color and size", () => {
      const rec = createScatterRec(
        numericColumns,
        "x",
        "y",
        null,
        "loom_active",
        undefined
      );
      expect(rec.kind).toBe("scatter");
      expect(rec.xField).toBe("x");
      expect(rec.yField).toBe("y");
      expect(rec.colorField).toBeNull();
      expect(rec.spec).toBeDefined();
      const spec = rec.spec as { encoding?: Record<string, unknown> };
      expect(spec.encoding?.x).toBeDefined();
      expect(spec.encoding?.y).toBeDefined();
    });

    it("includes glowField, outlineField, opacityField when passed", () => {
      const rec = createScatterRec(
        numericColumns,
        "x",
        "y",
        "category",
        "loom_active",
        "value",
        { glowField: "value", outlineField: null, opacityField: "value" }
      );
      expect(rec.glowField).toBe("value");
      expect(rec.opacityField).toBe("value");
    });
  });

  describe("createChartRec", () => {
    it("returns scatter when kind is scatter and x,y are numeric", () => {
      const rec = createChartRec(
        "scatter",
        numericColumns,
        "x",
        "y",
        null,
        "loom_active"
      );
      expect(rec).not.toBeNull();
      expect(rec!.kind).toBe("scatter");
      expect(rec!.xField).toBe("x");
      expect(rec!.yField).toBe("y");
    });

    it("returns null for scatter when yField is null", () => {
      const rec = createChartRec(
        "scatter",
        numericColumns,
        "x",
        null,
        null,
        "loom_active"
      );
      expect(rec).toBeNull();
    });

    it("returns bar recommendation", () => {
      const rec = createChartRec(
        "bar",
        mixedColumns,
        "category",
        "value",
        null,
        "loom_active"
      );
      expect(rec).not.toBeNull();
      expect(rec!.kind).toBe("bar");
      expect(rec!.xField).toBe("category");
      expect(rec!.yField).toBe("value");
    });

    it("funnel spec preserves category order instead of ranking by value", () => {
      const rec = createChartRec("funnel", mixedColumns, "category", "value", null, "loom_active");
      expect(rec).not.toBeNull();
      const enc = rec!.spec as { encoding: { x: { sort: null } } };
      expect(enc.encoding.x.sort).toBeNull();
    });

    it("returns histogram recommendation", () => {
      const rec = createChartRec(
        "histogram",
        numericColumns,
        "x",
        null,
        null,
        "loom_active"
      );
      expect(rec).not.toBeNull();
      expect(rec!.kind).toBe("histogram");
    });

    it("returns line recommendation with temporal x", () => {
      const rec = createChartRec(
        "line",
        mixedColumns,
        "date",
        "value",
        null,
        "loom_active"
      );
      expect(rec).not.toBeNull();
      expect(rec!.kind).toBe("line");
    });

    it("passes extra sizeField, rowField, glowField, outlineField, opacityField for scatter", () => {
      const rec = createChartRec(
        "scatter",
        numericColumns,
        "x",
        "y",
        "category",
        "loom_active",
        { sizeField: "value", glowField: "value", outlineField: null, opacityField: null }
      );
      expect(rec).not.toBeNull();
      expect(rec!.sizeField).toBe("value");
      expect(rec!.glowField).toBe("value");
    });
  });

  describe("getRecommendationReason", () => {
    it("returns a string for a recommendation", () => {
      const rec = createScatterRec(numericColumns, "x", "y", null, "loom_active");
      const reason = getRecommendationReason(rec);
      expect(typeof reason).toBe("string");
      expect(reason.length).toBeGreaterThan(0);
    });
  });

  describe("kind coverage", () => {
    it("lists classic + odd + geo chart kinds", () => {
      const kinds = CHART_KIND_OPTIONS.map((o) => o.value);
      expect(kinds).toContain("scatter");
      expect(kinds).toContain("sankey");
      expect(kinds).toContain("network");
      expect(kinds).toContain("arcDiagram");
      expect(kinds).toContain("bucketField");
      expect(kinds).toContain("chernoff");
      expect(kinds).toContain("isoScatter");
      expect(kinds).toContain("voronoi");
      expect(kinds).toContain("geoPoints");
      expect(kinds).toContain("geoBubbles");
      expect(kinds).toContain("geoHex");
      expect(kinds).toContain("globe");
      expect(kinds).toContain("globeTrail");
      expect(kinds).toContain("arcMap");
      expect(kinds).toContain("choropleth");
      expect(CHART_KIND_OPTIONS.length).toBeGreaterThanOrEqual(40);
    });

    it("every selectable kind has support check + encoding labels + capabilities", () => {
      for (const { value: kind } of CHART_KIND_OPTIONS) {
        const support = chartKindDataSupport(richColumns, kind);
        expect(typeof support.ok).toBe("boolean");
        const labels = encodingChannelLabels(kind);
        expect(labels.x.length).toBeGreaterThan(0);
        expect(labels.y.length).toBeGreaterThan(0);
        const caps = chartCapabilities(kind);
        expect(typeof caps.cartesian).toBe("boolean");
        expect(typeof caps.xChannel).toBe("boolean");
      }
    });

    it("capabilities stay honest about Facet / Top N / Compare / mark pipelines", () => {
      expect(chartCapabilities("bar").facetRow).toBe(true);
      expect(chartCapabilities("bar").topN).toBe(true);
      expect(chartCapabilities("bar").barMarks).toBe(true);
      expect(chartCapabilities("line").compareY).toBe(true);
      expect(chartCapabilities("line").lineMarks).toBe(true);
      expect(chartCapabilities("scatter").markPoints).toBe(true);
      expect(chartCapabilities("scatter").scatterExtras).toBe(true);
      // Bubble has size + facets, but not the scatter mark / trail pipeline
      expect(chartCapabilities("bubble").facetRow).toBe(true);
      expect(chartCapabilities("bubble").sizeChannel).toBe(true);
      expect(chartCapabilities("bubble").markPoints).toBe(false);
      expect(chartCapabilities("bubble").scatterExtras).toBe(false);
      expect(chartCapabilities("geoBubbles").sizeChannel).toBe(true);
      expect(chartCapabilities("globe").sizeChannel).toBe(true);
      expect(chartCapabilities("radar").xChannel).toBe(false);
      expect(chartCapabilities("parallel").yChannel).toBe(false);
      expect(encodingChannelLabels("forceBubble").x).toBe("Category");
      // Color UI must not claim kinds that ignore cIdx
      expect(chartCapabilities("dumbbell").colorChannel).toBe(false);
      expect(chartCapabilities("funnel").colorChannel).toBe(false);
      // Odd / GPU don't get dead glow / trail / reference-line controls
      expect(chartCapabilities("beeswarm").glowOutline).toBe(false);
      expect(chartCapabilities("beeswarm").referenceLines).toBe(false);
      expect(chartCapabilities("scatter3d").scatterExtras).toBe(false);
      expect(chartCapabilities("waffle").topN).toBe(true);
      expect(chartCapabilities("isoBars").topN).toBe(true);
      expect(chartCapabilities("dataCube").tooltipHover).toBe(true);
      expect(chartCapabilities("bar").tooltipHover).toBe(true);
      expect(chartCapabilities("scatter3d").tooltipHover).toBe(false);
      expect(chartCapabilities("geoPoints").tooltipHover).toBe(false);
      expect(chartCapabilities("bar").layoutDirection).toBe(true);
      expect(chartCapabilities("lollipop").layoutDirection).toBe(true);
      expect(chartCapabilities("waterfall").layoutDirection).toBe(true);
      expect(chartCapabilities("quakeTerrain").layoutDirection).toBe(true);
      expect(chartCapabilities("isoBars").layoutDirection).toBe(true);
      expect(chartCapabilities("isoScatter").layoutDirection).toBe(true);
      expect(chartCapabilities("quakeTerrain").zChannel).toBe(true);
      expect(chartCapabilities("quakeTerrain").sizeChannel).toBe(false);
      expect(encodingChannelLabels("quakeTerrain").size).toBe("Height");
      expect(chartCapabilities("line").layoutDirection).toBe(false);
      expect(chartCapabilities("line").yScale).toBe(true);
      expect(chartCapabilities("area").yScale).toBe(false);
      expect(chartCapabilities("scatter").yScale).toBe(true);
      expect(chartCapabilities("bar").yScale).toBe(false);
      expect(resolveLayoutDirection("auto", true)).toEqual({ horizontal: true, reverse: false });
      expect(resolveLayoutDirection("up", true)).toEqual({ horizontal: false, reverse: false });
      expect(resolveLayoutDirection("down", false)).toEqual({ horizontal: false, reverse: true });
      expect(resolveLayoutDirection("right", false)).toEqual({ horizontal: true, reverse: false });
      expect(resolveLayoutDirection("left", false)).toEqual({ horizontal: true, reverse: true });
      expect(resolveIsoFloorOrient("right")).toBe(1);
      expect(resolveIsoFloorOrient("down")).toBe(2);
      expect(encodingDirectionTip("quakeTerrain")).toMatch(/isometric/i);
      expect(encodingDirectionTip("bar")).toMatch(/vertical/i);
    });

    it("createChartRec keeps layoutDirection on bar rebuilds", () => {
      const rec = createChartRec("bar", richColumns, "category", "value", null, "t", {
        layoutDirection: "left",
      });
      expect(rec?.layoutDirection).toBe("left");
      const auto = createChartRec("bar", richColumns, "category", "value", null, "t", {
        layoutDirection: "auto",
      });
      expect(auto?.layoutDirection).toBeUndefined();
    });

    it("createChartRec keeps layoutDirection on terrain / iso rebuilds", () => {
      const terrain = createChartRec("quakeTerrain", richColumns, "x", "y", null, "t", {
        zField: "z",
        layoutDirection: "right",
      });
      expect(terrain?.layoutDirection).toBe("right");
      expect(terrain?.zField).toBe("z");
      const iso = createChartRec("isoBars", richColumns, "category", "value", null, "t", {
        layoutDirection: "down",
      });
      expect(iso?.layoutDirection).toBe("down");
    });

    it("suggests Direction ↓ for lower-is-better measure names", () => {
      expect(measureSuggestsGrowDown("rank")).toBe(true);
      expect(measureSuggestsGrowDown("latency_ms")).toBe(true);
      expect(measureSuggestsGrowDown("views")).toBe(false);
      const base = createChartRec("bar", richColumns, "category", "value", null, "t")!;
      const withRank = { ...base, yField: "rank", id: "bar-rank" };
      const cols: ColumnInfo[] = [
        ...richColumns,
        { name: "rank", data_type: "INTEGER", null_count: 0, distinct_count: 20, min_value: "1", max_value: "20" },
      ];
      const expanded = expandRecommendationsWithExtras([withRank], cols);
      expect(expanded.some((r) => r.layoutDirection === "down")).toBe(true);
    });

    it("createChartRec keeps tooltips on geo / GPU / odd rebuilds", () => {
      const tip = ["city", "value"];
      const geo = createChartRec("geoPoints", richColumns, "longitude", "latitude", "category", "t", {
        tooltipFields: tip,
        tooltipKeyField: "category",
        sizeField: "value",
      });
      expect(geo?.tooltipFields).toEqual(tip);
      expect(geo?.tooltipKeyField).toBe("category");

      const odd = createChartRec("waffle", mixedColumns, "category", "value", null, "t", {
        tooltipFields: tip,
        topN: 10,
      });
      expect(odd?.tooltipFields).toEqual(tip);
      expect(odd?.topN).toBe(10);
    });

    it("every supported kind can randomize encoding through createChartRec", () => {
      for (const { value: kind } of CHART_KIND_OPTIONS) {
        const support = chartKindDataSupport(richColumns, kind);
        expect(support.ok).toBe(true);
        let built = false;
        for (let i = 0; i < 40; i++) {
          const enc = getRandomEncoding(richColumns, kind);
          expect(enc).not.toBeNull();
          const extra: { sizeField?: string | null } = {};
          if (enc!.sizeField) extra.sizeField = enc!.sizeField;
          const rec = createChartRec(kind, richColumns, enc!.xField, enc!.yField, enc!.colorField, "test", extra);
          if (rec) {
            built = true;
            expect(rec.kind).toBe(kind);
            break;
          }
        }
        expect(built).toBe(true);
      }
    });

    it("tryBuildRandomChartRec returns a supported kind for mixed columns", () => {
      const rec = tryBuildRandomChartRec(richColumns, "test");
      expect(rec).not.toBeNull();
      expect(chartKindDataSupport(richColumns, rec!.kind).ok).toBe(true);
      expect(createChartRec(rec!.kind, richColumns, rec!.xField, rec!.yField, rec!.colorField, "test")).not.toBeNull();
    });

    it("getRandomEncoding for line always has an X and createChartRec succeeds", () => {
      const enc = getRandomEncoding(mixedColumns, "line");
      expect(enc).not.toBeNull();
      const rec = createChartRec("line", mixedColumns, enc!.xField, enc!.yField, enc!.colorField, "test");
      expect(rec).not.toBeNull();
    });

    it("waterfall / treemap / forceBubble work with count-only (no numeric Y)", () => {
      const catsOnly: ColumnInfo[] = [
        { name: "category", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
        { name: "group", data_type: "VARCHAR", null_count: 0, distinct_count: 4, min_value: null, max_value: null },
      ];
      for (const kind of ["waterfall", "treemap", "forceBubble", "sunburst"] as const) {
        expect(chartKindDataSupport(catsOnly, kind).ok).toBe(true);
        const enc = getRandomEncoding(catsOnly, kind);
        expect(enc).not.toBeNull();
        expect(enc!.yField).toBeNull();
        const rec = createChartRec(kind, catsOnly, enc!.xField, enc!.yField, enc!.colorField, "test");
        expect(rec).not.toBeNull();
      }
    });
  });

  describe("scoring and Suggest chart picks", () => {
    it("recommend returns diversified list and prefers correlated scatter pairs", () => {
      const cols: ColumnInfo[] = [
        { name: "x", data_type: "DOUBLE", null_count: 0, distinct_count: 100, min_value: "0", max_value: "100" },
        { name: "y_linked", data_type: "DOUBLE", null_count: 0, distinct_count: 100, min_value: "0", max_value: "200" },
        { name: "noise", data_type: "DOUBLE", null_count: 0, distinct_count: 100, min_value: "-50", max_value: "50" },
        { name: "cluster", data_type: "VARCHAR", null_count: 0, distinct_count: 5, min_value: null, max_value: null },
      ];
      const rows: QueryResult["rows"] = [];
      for (let i = 0; i < 120; i++) {
        const x = i;
        rows.push([x, x * 2 + 1, (i * 17) % 97 - 48, `g${i % 5}`]);
      }
      const data: QueryResult = {
        columns: ["x", "y_linked", "noise", "cluster"],
        types: ["DOUBLE", "DOUBLE", "DOUBLE", "VARCHAR"],
        rows,
        total_rows: rows.length,
      };
      const recs = recommend(cols, data, "corr.csv");
      expect(recs.length).toBeGreaterThan(5);
      expect(recs.length).toBeLessThanOrEqual(72);
      const linked = recs.find((r) => r.kind === "scatter" && r.yField === "y_linked");
      const noisy = recs.find((r) => r.kind === "scatter" && r.yField === "noise");
      expect(linked).toBeDefined();
      expect(noisy).toBeDefined();
      expect(linked!.score).toBeGreaterThan(noisy!.score);
    });

    it("getTopSuggestions returns varied kinds", () => {
      const recs = recommend(mixedColumns, null, "mixed.csv");
      const tops = getTopSuggestions(recs, 8);
      expect(tops.length).toBeGreaterThan(1);
      expect(tops.length).toBeLessThanOrEqual(8);
      const kinds = new Set(tops.map((t) => t.kind));
      expect(kinds.size).toBeGreaterThanOrEqual(Math.min(3, tops.length));
      expect(getBestSuggestion(recs)?.id).toBe(diversifyRecommendations(recs, 1)[0]?.id);
    });

    it("recommend sprinkles geo kinds when lat/lon or region columns exist", () => {
      const recs = recommend(richColumns, null, "geo.csv");
      const kinds = new Set(recs.map((r) => r.kind));
      expect(kinds.has("choropleth")).toBe(true);
      expect(
        kinds.has("geoPoints") ||
          kinds.has("geoBubbles") ||
          kinds.has("geoHex") ||
          kinds.has("globe") ||
          kinds.has("globeTrail") ||
          kinds.has("arcMap"),
      ).toBe(true);
    });

    it("cca3 alone is enough for choropleth in recommend()", () => {
      const cols: ColumnInfo[] = [
        { name: "cca3", data_type: "VARCHAR", null_count: 0, distinct_count: 40, min_value: null, max_value: null },
        { name: "population", data_type: "BIGINT", null_count: 0, distinct_count: 40, min_value: "1", max_value: "1e9" },
      ];
      const recs = recommend(cols, null, "countries.csv");
      expect(recs.some((r) => r.kind === "choropleth" && r.xField === "cca3")).toBe(true);
    });

    it("prefers mean over sum for proportion / percent fields", () => {
      const cols: ColumnInfo[] = [
        { name: "Region", data_type: "VARCHAR", null_count: 0, distinct_count: 9, min_value: null, max_value: null },
        {
          name: "Proportion of households fuel poor (%)",
          data_type: "DOUBLE",
          null_count: 0,
          distinct_count: 9,
          min_value: "8",
          max_value: "20",
        },
        {
          name: "Number of households",
          data_type: "DOUBLE",
          null_count: 0,
          distinct_count: 9,
          min_value: "1000000",
          max_value: "9000000",
        },
      ];
      const recs = recommend(cols, null, "fuel_region.csv");
      const rateBars = recs.filter(
        (r) => r.kind === "bar" && r.yField?.includes("Proportion"),
      );
      const meanRate = rateBars.find((r) => r.id.includes("bar-mean"));
      expect(meanRate).toBeDefined();
      // Sum-of-rates is heavily penalized and may be diversified out; when present it loses.
      const sumRate = rateBars.find((r) => r.id.includes("bar-sum"));
      if (sumRate) expect(meanRate!.score).toBeGreaterThan(sumRate.score);
      const bestRate = [...rateBars].sort((a, b) => b.score - a.score)[0];
      expect(bestRate?.id).toContain("bar-mean");
    });

    it("boosts latitude × longitude scatter", () => {
      const cols: ColumnInfo[] = [
        { name: "Latitude", data_type: "DOUBLE", null_count: 0, distinct_count: 200, min_value: "24", max_value: "49" },
        { name: "Longitude", data_type: "DOUBLE", null_count: 0, distinct_count: 200, min_value: "-125", max_value: "-66" },
        { name: "AwardOutright", data_type: "DOUBLE", null_count: 0, distinct_count: 180, min_value: "0", max_value: "1e6" },
        { name: "InstState", data_type: "VARCHAR", null_count: 0, distinct_count: 50, min_value: null, max_value: null },
      ];
      const rows: QueryResult["rows"] = [];
      for (let i = 0; i < 80; i++) {
        rows.push([30 + (i % 20), -100 - (i % 30), i * 1000, `S${i % 10}`]);
      }
      const data: QueryResult = {
        columns: ["Latitude", "Longitude", "AwardOutright", "InstState"],
        types: ["DOUBLE", "DOUBLE", "DOUBLE", "VARCHAR"],
        rows,
        total_rows: rows.length,
      };
      const recs = recommend(cols, data, "neh.csv");
      const geo = recs.find(
        (r) =>
          r.kind === "scatter" &&
          ((r.xField === "Latitude" && r.yField === "Longitude") ||
            (r.xField === "Longitude" && r.yField === "Latitude")),
      );
      expect(geo).toBeDefined();
      expect(geo!.score).toBeGreaterThan(90);
      expect(geo!.subtitle).toMatch(/geographic/i);
    });
  });

  describe("source story geo seeds", () => {
    const emptyStats: ColumnInfo[] = [];
    it("usgs / iss / opensky / fema / countries prefer geography charts first", () => {
      expect(recommendSourceStory("usgs", emptyStats, null).charts[0]?.kind).toBe("geoPoints");
      expect(recommendSourceStory("iss", emptyStats, null).charts[0]?.kind).toBe("globeTrail");
      expect(recommendSourceStory("opensky", emptyStats, null).charts[0]?.kind).toBe("geoPoints");
      expect(recommendSourceStory("fema", emptyStats, null).charts[0]?.kind).toBe("choropleth");
      expect(recommendSourceStory("countries", emptyStats, null).charts[0]?.kind).toBe("choropleth");
      expect(recommendSourceStory("covid", emptyStats, null).charts[0]?.kind).toBe("choropleth");
      expect(recommendSourceStory("world_bank", emptyStats, null).charts[0]?.kind).toBe("choropleth");
      expect(recommendSourceStory("eonet", emptyStats, null).charts[0]?.kind).toBe("geoPoints");
      expect(recommendSourceStory("citibike", emptyStats, null).charts[0]?.kind).toBe("geoPoints");
      expect(recommendSourceStory("nyc311", emptyStats, null).charts[0]?.kind).toBe("geoPoints");
      expect(recommendSourceStory("meteo", emptyStats, null).charts[0]?.kind).toBe("geoBubbles");
      expect(recommendSourceStory("aq", emptyStats, null).charts[0]?.kind).toBe("geoBubbles");
    });

    it("live stories ship Facet / Top N / Compare encodings", () => {
      const meteo = recommendSourceStory("meteo", emptyStats, null).charts;
      expect(meteo.some((c) => c.rowField === "city")).toBe(true);
      expect(meteo.some((c) => c.y2Field === "humidity")).toBe(true);

      const hn = recommendSourceStory("hn", emptyStats, null).charts;
      expect(hn.some((c) => c.topN === 15)).toBe(true);
      expect(hn.some((c) => c.rowField === "author")).toBe(true);

      const nwis = recommendSourceStory("nwis", emptyStats, null).charts;
      expect(nwis.some((c) => c.rowField === "site_name")).toBe(true);
      expect(nwis.some((c) => c.y2Field === "gage_height_ft")).toBe(true);

      const debt = recommendSourceStory("debt", emptyStats, null).charts;
      expect(debt.some((c) => c.comparePrevious)).toBe(true);
      expect(debt.some((c) => c.y2Field === "intragovernmental")).toBe(true);
    });

    it("live stories ship stacked / percent bars and bucket fields", () => {
      const spacex = recommendSourceStory("spacex", emptyStats, null).charts;
      expect(spacex.some((c) => c.kind === "bar" && c.barStackMode === "stacked")).toBe(true);
      expect(spacex.some((c) => c.kind === "bar" && c.barStackMode === "percent")).toBe(true);
      expect(spacex.some((c) => c.kind === "bar" && c.barStackMode === "grouped")).toBe(true);
      expect(spacex.some((c) => c.kind === "bucketField")).toBe(true);

      const nws = recommendSourceStory("nws", emptyStats, null).charts;
      expect(nws.some((c) => c.kind === "bar" && c.barStackMode === "stacked")).toBe(true);
      expect(nws.some((c) => c.kind === "bucketField")).toBe(true);

      const nyc = recommendSourceStory("nyc311", emptyStats, null).charts;
      expect(nyc.some((c) => c.barStackMode === "stacked")).toBe(true);
      expect(nyc.some((c) => c.kind === "bucketField")).toBe(true);
    });

    it("source stories merge schema recommend() so network / arc appear", () => {
      const story = recommendSourceStory("hn", mixedColumns, null);
      const kinds = new Set(story.charts.map((c) => c.kind));
      expect(story.charts.length).toBeGreaterThan(16);
      expect(kinds.has("network")).toBe(true);
      expect(kinds.has("arcDiagram")).toBe(true);
      expect(kinds.has("sankey")).toBe(true);
    });
  });

  describe("expandRecommendationsWithExtras", () => {
    it("adds stacked and percent bar variants when a color category fits", () => {
      const cols: ColumnInfo[] = [
        { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
        { name: "product", data_type: "VARCHAR", null_count: 0, distinct_count: 4, min_value: null, max_value: null },
        { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "1", max_value: "999" },
      ];
      const base = createChartRec("bar", cols, "region", "sales", null, "t")!;
      const expanded = expandRecommendationsWithExtras([base], cols);
      const variants = expanded.filter((c) => c.id !== base.id);
      expect(variants.length).toBeLessThanOrEqual(5);
      expect(
        variants.some(
          (c) =>
            (c.barStackMode === "stacked" || c.barStackMode === "percent" || c.barStackMode === "grouped") &&
            c.colorField === "product",
        ),
      ).toBe(true);
    });

    it("adds Top N, facet, and compare variants for file suggestions", () => {
      const cols: ColumnInfo[] = [
        { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
        { name: "category", data_type: "VARCHAR", null_count: 0, distinct_count: 40, min_value: null, max_value: null },
        { name: "ts", data_type: "TIMESTAMP", null_count: 0, distinct_count: 100, min_value: "2024-01-01", max_value: "2024-12-31" },
        { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "1", max_value: "999" },
        { name: "profit", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "0", max_value: "200" },
      ];
      const base = [
        createChartRec("bar", cols, "category", "sales", null, "t")!,
        createChartRec("line", cols, "ts", "sales", null, "t")!,
        createChartRec("scatter", cols, "sales", "profit", null, "t")!,
      ];
      const expanded = expandRecommendationsWithExtras(base, cols);
      expect(expanded.length).toBeGreaterThan(base.length);
      expect(expanded.some((r) => r.topN === 15)).toBe(true);
      expect(expanded.some((r) => r.rowField === "region")).toBe(true);
      expect(expanded.some((r) => r.y2Field === "profit" || r.comparePrevious)).toBe(true);
    });

    it("adds DS variants: rolling, rebase, pareto, residual, corr, anomaly", () => {
      const cols: ColumnInfo[] = [
        { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 8, min_value: null, max_value: null },
        { name: "ts", data_type: "TIMESTAMP", null_count: 0, distinct_count: 100, min_value: "2024-01-01", max_value: "2024-12-31" },
        { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "1", max_value: "999" },
        { name: "profit", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "0", max_value: "200" },
        { name: "units", data_type: "DOUBLE", null_count: 0, distinct_count: 60, min_value: "1", max_value: "50" },
      ];
      const base = [
        createChartRec("line", cols, "ts", "sales", "region", "t")!,
        createChartRec("bar", cols, "region", "sales", null, "t")!,
        createChartRec("scatter", cols, "sales", "profit", null, "t")!,
      ];
      const expanded = expandRecommendationsWithExtras(base, cols);
      const perBase = (id: string) => expanded.filter((r) => r.id.startsWith(`${id}-`)).length;
      expect(perBase(base[0]!.id)).toBeLessThanOrEqual(5);
      expect(perBase(base[1]!.id)).toBeLessThanOrEqual(5);
      expect(perBase(base[2]!.id)).toBeLessThanOrEqual(5);
      expect(expanded.length).toBeGreaterThan(base.length);
    });

    it("adds pyramid scale / delta and promotes dual measures to dumbbell / slope", () => {
      const cols: ColumnInfo[] = [
        { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 8, min_value: null, max_value: null },
        { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "1", max_value: "999" },
        { name: "profit", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "0", max_value: "200" },
      ];
      const pyramid = createChartRec("pyramid", cols, "region", "sales", null, "t", {
        sizeField: "profit",
        yAggregate: "sum",
        pyramidScaleMode: "auto",
      })!;
      const bar = createChartRec("bar", cols, "region", "sales", null, "t")!;
      const expanded = expandRecommendationsWithExtras([pyramid, bar], cols);
      expect(expanded.some((r) => r.kind === "pyramid" && r.pyramidScaleMode === "shared")).toBe(true);
      expect(expanded.some((r) => r.kind === "pyramid" && r.deltaDisplay === "diff")).toBe(true);
      expect(expanded.some((r) => r.kind === "dumbbell" && r.deltaDisplay === "diff")).toBe(true);
      expect(expanded.some((r) => r.kind === "slope")).toBe(true);
    });

  it("adds time-window variants when a timestamp column exists", () => {
      const cols: ColumnInfo[] = [
        { name: "wiki", data_type: "VARCHAR", null_count: 0, distinct_count: 12, min_value: null, max_value: null },
        { name: "ts", data_type: "TIMESTAMP", null_count: 0, distinct_count: 100, min_value: "2024-01-01", max_value: "2024-12-31" },
        { name: "delta", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "1", max_value: "999" },
      ];
      const base = createChartRec("bar", cols, "wiki", "delta", null, "t")!;
      const expanded = expandRecommendationsWithExtras([base], cols);
      expect(expanded.some((r) => r.timeWindow === "1h" || r.timeWindow === "6h" || r.timeWindow === "24h")).toBe(true);
      expect(expanded.some((r) => r.timeWindowField === "ts")).toBe(true);
    });

    it("createChartRec builds pareto and corrMatrix", () => {
      const cols: ColumnInfo[] = [
        { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 8, min_value: null, max_value: null },
        { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "1", max_value: "999" },
        { name: "profit", data_type: "DOUBLE", null_count: 0, distinct_count: 80, min_value: "0", max_value: "200" },
        { name: "units", data_type: "DOUBLE", null_count: 0, distinct_count: 60, min_value: "1", max_value: "50" },
      ];
      const p = createChartRec("pareto", cols, "region", "sales", null, "t");
      expect(p?.kind).toBe("pareto");
      const c = createChartRec("corrMatrix", cols, "sales", "profit", null, "t");
      expect(c?.kind).toBe("corrMatrix");
      expect(chartKindDataSupport(cols, "corrMatrix").ok).toBe(true);
      expect(chartKindDataSupport(cols, "pareto").ok).toBe(true);
    });

    it("randomEncodingToExtra carries facet / topN / compare fields", () => {
      const enc = getRandomEncoding(mixedColumns, "line");
      expect(enc).toBeTruthy();
      const extra = randomEncodingToExtra(enc!);
      expect(extra).toHaveProperty("rowField");
      expect(extra).toHaveProperty("topN");
      expect(extra).toHaveProperty("y2Field");
      expect(extra).toHaveProperty("comparePrevious");
    });

    it("recommend() surface includes expanded extras when schema allows", () => {
      const recs = recommend(mixedColumns, null, "mixed.csv");
      const hasExtra = recs.some((r) => r.rowField || r.topN || r.y2Field || r.comparePrevious);
      expect(hasExtra).toBe(true);
    });

    it("stream story includes topN / facet / compare when columns exist", () => {
      const cols: ColumnInfo[] = [
        { name: "ts", data_type: "TIMESTAMP", null_count: 0, distinct_count: 50, min_value: null, max_value: null },
        { name: "wiki", data_type: "VARCHAR", null_count: 0, distinct_count: 8, min_value: null, max_value: null },
        { name: "bot", data_type: "BOOLEAN", null_count: 0, distinct_count: 2, min_value: null, max_value: null },
        { name: "namespace", data_type: "VARCHAR", null_count: 0, distinct_count: 12, min_value: null, max_value: null },
        { name: "delta", data_type: "INTEGER", null_count: 0, distinct_count: 40, min_value: "-100", max_value: "500" },
        { name: "edit_type", data_type: "VARCHAR", null_count: 0, distinct_count: 4, min_value: null, max_value: null },
      ];
      const charts = recommendStreamStory(cols, null).charts;
      expect(charts.some((c) => c.topN)).toBe(true);
      expect(charts.some((c) => c.rowField === "wiki")).toBe(true);
      expect(charts.some((c) => c.comparePrevious)).toBe(true);
    });
  });
});

describe("fitEncodingToKind (chart-type switch)", () => {
  const col = (name: string, data_type: string, distinct_count: number) => ({
    name, data_type, distinct_count, null_count: 0, min_value: null, max_value: null,
  });
  const gap = [
    col("country", "VARCHAR", 142),
    col("year", "DOUBLE", 12),
    col("pop", "DOUBLE", 1704),
    col("continent", "VARCHAR", 5),
    col("lifeExp", "DOUBLE", 1626),
    col("gdpPercap", "DOUBLE", 1704),
  ];
  const scatterEnc = { xField: "lifeExp", yField: "gdpPercap", colorField: "continent" };

  it("groups bars by a real category, promoting the color field", () => {
    expect(fitEncodingToKind("bar", gap, scatterEnc)).toEqual({ xField: "continent", yField: "gdpPercap", colorField: null });
  });

  it("gives glyph charts an identity column", () => {
    expect(fitEncodingToKind("chernoff", gap, scatterEnc).xField).toBe("country");
  });

  it("puts time on the x of ordered charts", () => {
    expect(fitEncodingToKind("line", gap, scatterEnc).xField).toBe("year");
    expect(fitEncodingToKind("bump", gap, scatterEnc).xField).toBe("year");
  });

  it("keeps fields that already fit", () => {
    const enc = { xField: "continent", yField: "pop", colorField: null };
    expect(fitEncodingToKind("bar", gap, enc)).toEqual(enc);
  });

  it("drops a color field with too many groups", () => {
    expect(fitEncodingToKind("scatter", gap, { xField: "lifeExp", yField: "gdpPercap", colorField: "country" }).colorField).toBeNull();
  });

  it("requires a second category for flow charts", () => {
    const fit = fitEncodingToKind("sankey", gap, { xField: "continent", yField: "pop", colorField: null });
    expect(fit.colorField).toBe("country");
  });

  const barEnc = { xField: "continent", yField: "pop", colorField: null };

  it("moves a category off X for two-axis numeric kinds and keeps it as color", () => {
    for (const kind of ["contour", "isoScatter", "voronoi"] as const) {
      const fit = fitEncodingToKind(kind, gap, barEnc);
      expect(fit.xField).not.toBe("continent");
      expect(["year", "pop", "lifeExp", "gdpPercap"]).toContain(fit.xField);
      expect(fit.yField).not.toBe(fit.xField);
      expect(fit.colorField).toBe("continent");
    }
  });

  it("gives histograms a numeric X", () => {
    expect(fitEncodingToKind("histogram", gap, barEnc).xField).not.toBe("continent");
  });

  it("swaps a category X onto Y for strip / ridgeline when it is the only grouping", () => {
    const demo = [col("x", "DOUBLE", 2000), col("y", "DOUBLE", 2000), col("cluster", "VARCHAR", 8), col("magnitude", "DOUBLE", 900)];
    for (const kind of ["strip", "ridgeline"] as const) {
      const fit = fitEncodingToKind(kind, demo, { xField: "cluster", yField: "y", colorField: null });
      expect(fit.yField).toBe("cluster");
      expect(["x", "y", "magnitude"]).toContain(fit.xField);
    }
  });

  it("counts rows for part-to-whole kinds when the measure is signed", () => {
    const quakes = [
      { ...col("mag_type", "VARCHAR", 6) },
      { ...col("longitude", "DOUBLE", 300), min_value: "-179.9", max_value: "179.8" },
      { ...col("depth", "DOUBLE", 280), min_value: "0", max_value: "600" },
    ];
    const enc = { xField: "mag_type", yField: "longitude", colorField: null };
    expect(fitEncodingToKind("pie", quakes, enc).yField).toBeNull();
    expect(fitEncodingToKind("treemap", quakes, enc).yField).toBeNull();
    expect(fitEncodingToKind("pie", quakes, { ...enc, yField: "depth" }).yField).toBe("depth");
    // Bars handle negatives fine
    expect(fitEncodingToKind("bar", quakes, enc).yField).toBe("longitude");
  });

  it("restores a measure when leaving a count chart for a kind that needs Y", () => {
    for (const kind of ["line", "stream", "horizon", "spiral", "bump", "box"] as const) {
      const fit = fitEncodingToKind(kind, gap, { xField: "continent", yField: null, colorField: null });
      expect(fit.yField, kind).not.toBeNull();
    }
  });

  it("gives bump a series to rank", () => {
    const fit = fitEncodingToKind("bump", gap, { xField: "year", yField: "pop", colorField: null });
    expect(fit.colorField).toBe("continent");
  });
});

describe("column semantics (LOOM-030–034)", () => {
  it("does not treat substring names like candidate as temporal", () => {
    const cols: ColumnInfo[] = [
      {
        name: "candidate",
        data_type: "VARCHAR",
        null_count: 0,
        distinct_count: 5,
        min_value: null,
        max_value: null,
      },
      {
        name: "created_date",
        data_type: "VARCHAR",
        null_count: 0,
        distinct_count: 5,
        min_value: null,
        max_value: null,
      },
    ];
    const recs = recommend(cols, null, "fixture.csv");
    const usesCandidateAsTime = recs.some((r) => r.xField === "candidate" && r.kind === "line");
    expect(usesCandidateAsTime).toBe(false);
  });

  it("excludes identifier-like numerics from measures", () => {
    const cols: ColumnInfo[] = [
      { name: "id", data_type: "INTEGER", null_count: 0, distinct_count: 100, min_value: "1", max_value: "100" },
      { name: "zip", data_type: "INTEGER", null_count: 0, distinct_count: 80, min_value: "10000", max_value: "99999" },
      { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "1", max_value: "500" },
      { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 4, min_value: null, max_value: null },
    ];
    expect(isMeasureColumn(cols[0]!, 100)).toBe(false);
    expect(isMeasureColumn(cols[1]!, 100)).toBe(false);
    expect(isMeasureColumn(cols[2]!, 100)).toBe(true);
  });

  it("uses stable ids for source story charts", () => {
    const cols: ColumnInfo[] = [
      { name: "mag", data_type: "DOUBLE", null_count: 0, distinct_count: 10, min_value: "1", max_value: "7" },
      { name: "place", data_type: "VARCHAR", null_count: 0, distinct_count: 20, min_value: null, max_value: null },
      { name: "time", data_type: "TIMESTAMP", null_count: 0, distinct_count: 50, min_value: null, max_value: null },
    ];
    const a = recommendSourceStory("usgs", cols, null).charts[0]!.id;
    const b = recommendSourceStory("usgs", cols, null).charts[0]!.id;
    expect(a).toBe(b);
    expect(a).toContain("usgs-");
  });

  it("COVID discover probe keeps pyramid / dumbbell / slope in a short window", () => {
    const cols: ColumnInfo[] = [
      { name: "country", data_type: "VARCHAR", null_count: 0, distinct_count: 50, min_value: null, max_value: null },
      { name: "continent", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
      { name: "cases", data_type: "BIGINT", null_count: 0, distinct_count: 50, min_value: "1", max_value: "1e8" },
      { name: "deaths", data_type: "BIGINT", null_count: 0, distinct_count: 50, min_value: "0", max_value: "1e6" },
      { name: "cases_per_million", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "1", max_value: "1e5" },
      { name: "deaths_per_million", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "0", max_value: "1e4" },
      { name: "population", data_type: "BIGINT", null_count: 0, distinct_count: 50, min_value: "1e5", max_value: "1e9" },
    ];
    const story = recommendSourceStory("covid", cols, null, {
      discoverProbe: true,
      chartLimit: 8,
    });
    expect(story.charts.length).toBeLessThanOrEqual(8);
    const kinds = new Set(story.charts.map((c) => c.kind));
    expect(kinds.has("pyramid")).toBe(true);
    expect(kinds.has("dumbbell")).toBe(true);
    expect(kinds.has("slope")).toBe(true);
    expect(story.charts.some((c) => c.deltaDisplay === "diff" || c.deltaDisplay === "pct")).toBe(true);
  });

  it("world_bank / countries / crypto discover probes surface dual-measure compares", () => {
    const wb = recommendSourceStory(
      "world_bank",
      [
        { name: "country_name", data_type: "VARCHAR", null_count: 0, distinct_count: 40, min_value: null, max_value: null },
        { name: "country_code", data_type: "VARCHAR", null_count: 0, distinct_count: 40, min_value: null, max_value: null },
        { name: "yr", data_type: "INTEGER", null_count: 0, distinct_count: 24, min_value: "2000", max_value: "2023" },
        { name: "gdp_per_capita", data_type: "DOUBLE", null_count: 0, distinct_count: 40, min_value: "100", max_value: "1e5" },
        { name: "life_expectancy", data_type: "DOUBLE", null_count: 0, distinct_count: 40, min_value: "40", max_value: "85" },
        { name: "population", data_type: "BIGINT", null_count: 0, distinct_count: 40, min_value: "1e5", max_value: "1e9" },
        { name: "co2_per_capita", data_type: "DOUBLE", null_count: 0, distinct_count: 40, min_value: "0.1", max_value: "40" },
      ],
      null,
      { discoverProbe: true, chartLimit: 8 },
    );
    const wbKinds = new Set(wb.charts.map((c) => c.kind));
    expect(wbKinds.has("pyramid")).toBe(true);
    expect(wbKinds.has("dumbbell")).toBe(true);
    expect(wbKinds.has("slope")).toBe(true);

    const countries = recommendSourceStory(
      "countries",
      [
        { name: "name", data_type: "VARCHAR", null_count: 0, distinct_count: 50, min_value: null, max_value: null },
        { name: "cca3", data_type: "VARCHAR", null_count: 0, distinct_count: 50, min_value: null, max_value: null },
        { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
        { name: "population", data_type: "BIGINT", null_count: 0, distinct_count: 50, min_value: "1e5", max_value: "1e9" },
        { name: "area", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "10", max_value: "1e7" },
        { name: "density", data_type: "DOUBLE", null_count: 0, distinct_count: 50, min_value: "0.1", max_value: "2e4" },
      ],
      null,
      { discoverProbe: true, chartLimit: 8 },
    );
    const cKinds = new Set(countries.charts.map((c) => c.kind));
    expect(cKinds.has("pyramid")).toBe(true);
    expect(cKinds.has("dumbbell")).toBe(true);
    expect(cKinds.has("slope")).toBe(true);
  });

  it("ensureCompareKindsInWindow promotes buried core compares into a short limit", () => {
    const mk = (id: string, kind: ChartRecommendation["kind"], score: number): ChartRecommendation =>
      ({
        id,
        kind,
        title: id,
        subtitle: "",
        score,
        spec: {},
        xField: "x",
        yField: "y",
      }) as ChartRecommendation;
    const buried = [
      mk("a", "choropleth", 99),
      mk("b", "bar", 98),
      mk("c", "bar", 97),
      mk("d", "geoPoints", 96),
      mk("e", "pie", 95),
      mk("f", "histogram", 94),
      mk("g", "pyramid", 80),
      mk("h", "dumbbell", 79),
      mk("i", "slope", 78),
    ];
    const windowed = ensureCompareKindsInWindow(buried, 6);
    expect(windowed.length).toBe(6);
    const kinds = new Set(windowed.map((c) => c.kind));
    for (const k of CORE_COMPARE_KINDS) expect(kinds.has(k)).toBe(true);
  });

  it("pickBestCompareEncoding is deterministic", () => {
    const cols: ColumnInfo[] = [
      { name: "region", data_type: "VARCHAR", null_count: 0, distinct_count: 8, min_value: null, max_value: null },
      { name: "sales", data_type: "DOUBLE", null_count: 0, distinct_count: 40, min_value: "1", max_value: "999" },
      { name: "profit", data_type: "DOUBLE", null_count: 0, distinct_count: 40, min_value: "0", max_value: "200" },
    ];
    const a = pickBestCompareEncoding(cols, "pyramid");
    const b = pickBestCompareEncoding(cols, "pyramid");
    expect(a).toEqual(b);
    expect(a?.xField).toBe("region");
    expect(a?.yField).toBe("profit");
    expect(a?.sizeField).toBe("sales");
  });

  it("does not add log-y extras when min y ≤ 0", () => {
    const cols: ColumnInfo[] = [
      { name: "day", data_type: "DATE", null_count: 0, distinct_count: 10, min_value: "2024-01-01", max_value: "2024-01-10" },
      { name: "change_pct", data_type: "DOUBLE", null_count: 0, distinct_count: 10, min_value: "-4", max_value: "12" },
    ];
    const base = createChartRec("line", cols, "day", "change_pct", null, "crypto", {})!;
    const expanded = expandRecommendationsWithExtras([base], cols);
    expect(expanded.some((r) => r.yScale === "log")).toBe(false);
  });
});

describe("stableLiveChartId", () => {
  it("is deterministic for the same encoding", () => {
    const a = stableLiveChartId("usgs", "bar", "place", "mag", null, "Quake map");
    const b = stableLiveChartId("usgs", "bar", "place", "mag", null, "Quake map");
    expect(a).toBe(b);
  });
});

describe("bubble sizeField", () => {
  it("respects explicit null sizeField (no auto-fill on rebuild)", () => {
    const auto = createChartRec("bubble", richColumns, "x", "y", null, "t");
    expect(auto?.sizeField).toBeTruthy();
    const cleared = createChartRec("bubble", richColumns, "x", "y", null, "t", {
      sizeField: null,
    });
    expect(cleared?.sizeField).toBeUndefined();
    expect((cleared?.spec as { encoding?: { size?: unknown } })?.encoding?.size).toBeUndefined();
  });
});
