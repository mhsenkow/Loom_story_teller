/**
 * Unit tests for `#chart=` shareable chart links.
 */
import { describe, it, expect } from "vitest";
import {
  chartLinkFromState,
  chartLinkMatchesFile,
  chartLinkSrc,
  decodeChartLink,
  encodeChartLink,
  isPortableChartLink,
  restoreChartRec,
  type ChartLink,
} from "../chartLink";
import { b64urlDecode, b64urlEncode } from "../dive";
import { createChartRec, type ChartRecommendation } from "../recommendations";
import type { ColumnInfo } from "../store";

const col = (name: string, data_type: string): ColumnInfo => ({
  name,
  data_type,
  null_count: 0,
  distinct_count: 10,
  min_value: null,
  max_value: null,
});

const columns: ColumnInfo[] = [
  col("region", "VARCHAR"),
  col("product", "VARCHAR"),
  { ...col("revenue", "DOUBLE"), min_value: "1", max_value: "1000" },
  col("units", "INTEGER"),
  col("date", "DATE"),
];

const full: ChartLink = {
  src: "mock://sales.csv",
  chart: {
    kind: "bar",
    xField: "region",
    yField: "revenue",
    colorField: "product",
    shapeField: "product",
    yAggregate: "mean",
    tooltipFields: ["region", "revenue"],
    title: "Average revenue by region × product",
    subtitle: "stacked by product",
  },
  titleOverride: "Where the money is — café ☕",
  visual: { customColors: "#123456,#abcdef", colorPalette: "seq-blue", axisStyle: "ladder", showGrid: false, pointSize: 6, markerMode: "emoji", markEmoji: "📍" },
  barStackMode: "stacked",
  connectScatterTrail: true,
  showMarginals: true,
  chartAspect: "9:16",
  chartDevice: "mobile",
};

const payload = (encoded: string) => JSON.parse(b64urlDecode(encoded.replace(/^chart=/, ""))) as Record<string, unknown>;

describe("chart links", () => {
  it("round-trips every field, with or without a leading # and alongside other params", () => {
    const enc = encodeChartLink(full);
    expect(enc).toMatch(/^chart=[A-Za-z0-9_-]+$/);
    expect(decodeChartLink(enc)).toEqual(full);
    expect(decodeChartLink(`#${enc}`)).toEqual(full);
    expect(decodeChartLink(`#foo=1&${enc}`)).toEqual(full);
  });

  it("round-trips a minimal link and carries a version", () => {
    const min: ChartLink = { src: "stream://usgs", chart: { kind: "geoPoints", xField: "lon", yField: "lat" } };
    const enc = encodeChartLink(min);
    expect(payload(enc).v).toBe(1);
    expect(decodeChartLink(enc)).toEqual(min);
  });

  it("round-trips custom legend placement and header source info in vo", () => {
    const link: ChartLink = {
      src: "mock://buoys.csv",
      chart: { kind: "scatter", xField: "wind_speed_ms", yField: "wave_height_m", colorField: "gust_ms" },
      visual: {
        legendPosition: "custom",
        legendOffsetX: 0.78,
        legendOffsetY: 0.08,
        legendWidth: 0.18,
        legendHeight: 0.4,
        chromeInfoBand: "header",
        sourceFootnote: "credit",
      },
    };
    expect(decodeChartLink(encodeChartLink(link))).toEqual(link);
    const p = payload(encodeChartLink(link));
    expect(p.vo).toMatchObject({
      legendPosition: "custom",
      legendOffsetX: 0.78,
      chromeInfoBand: "header",
    });
  });

  it("omits undefined, null-ish and default values from the payload", () => {
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: {
        id: "r1",
        kind: "scatter",
        title: "",
        subtitle: "",
        score: 1,
        spec: { big: "x".repeat(500) },
        xField: "units",
        yField: "revenue",
        colorField: null,
        sizeField: undefined,
        zField: null,
      },
      chartTitleOverrides: {},
      chartVisualOverrides: { pointSize: undefined, facetField: null },
      barStackMode: "grouped",
      connectScatterTrail: false,
      showMarginals: false,
      appSettings: { chartAspect: "free", chartDevice: "auto" },
    });
    expect(link).not.toBeNull();
    const p = payload(encodeChartLink(link!));
    expect(p).toEqual({ v: 1, src: "mock://sales.csv", c: { k: "scatter", x: "units", y: "revenue" } });
    // Specs / rows never ride along.
    expect(JSON.stringify(p)).not.toContain("xxxx");
  });

  it("rejects malformed, unknown, and future links", () => {
    expect(decodeChartLink("")).toBeNull();
    expect(decodeChartLink("#dive=abc")).toBeNull();
    expect(decodeChartLink("#chart=!!!")).toBeNull();
    expect(decodeChartLink(`#chart=${b64urlEncode("not json")}`)).toBeNull();
    expect(decodeChartLink(`#chart=${b64urlEncode("[1,2]")}`)).toBeNull();
    const bad = (o: unknown) => decodeChartLink(`#chart=${b64urlEncode(JSON.stringify(o))}`);
    expect(bad({ v: 1, src: "mock://a.csv", c: { k: "notAChart", x: "a" } })).toBeNull();
    expect(bad({ v: 1, src: "mock://a.csv", c: { k: "bar" } })).toBeNull();
    expect(bad({ v: 1, c: { k: "bar", x: "a" } })).toBeNull();
    expect(bad({ v: 99, src: "mock://a.csv", c: { k: "bar", x: "a" } })).toBeNull();
  });

  it("clamps hostile vo payloads (LOOM-672)", () => {
    const enc = `#chart=${b64urlEncode(
      JSON.stringify({
        v: 1,
        src: "mock://a.csv",
        c: { k: "scatter", x: "a", y: "b" },
        vo: {
          pointSize: 9999,
          opacity: -5,
          colorPalette: "seq-blue",
          padding: { t: -100, r: 1e9 },
        },
      }),
    )}`;
    const decoded = decodeChartLink(enc);
    expect(decoded?.visual?.colorPalette).toBe("seq-blue");
    expect(decoded?.visual?.pointSize).toBe(24);
    expect(decoded?.visual?.opacity).toBe(0);
  });

  it("drops invalid optional values instead of failing", () => {
    const enc = `chart=${b64urlEncode(
      JSON.stringify({
        v: 1,
        src: "mock://a.csv",
        u: "javascript:alert(1)",
        c: { k: "bar", x: "a", a: "mode", tf: ["a", 3] },
        vo: { colorPalette: "seq-blue", nested: { x: 1 }, __proto__x: 1 },
        bs: "sideways",
        ar: "7:3",
        dv: "watch",
      }),
    )}`;
    expect(decodeChartLink(enc)).toEqual({
      src: "mock://a.csv",
      chart: { kind: "bar", xField: "a", tooltipFields: ["a"] },
      visual: { colorPalette: "seq-blue" },
    });
  });

  it("shares only the file name for local paths, and knows what's portable", () => {
    expect(chartLinkSrc({ path: "/Users/me/data/sales.csv", name: "sales.csv" })).toBe("file:sales.csv");
    expect(chartLinkSrc({ path: "stream://wiki", name: "Wikipedia Live" })).toBe("stream://wiki");
    expect(chartLinkSrc({ path: "metric://discover-metric-fema-capita", name: "capita.csv" })).toBe(
      "metric://discover-metric-fema-capita",
    );
    expect(chartLinkMatchesFile({ src: "file:sales.csv" }, { path: "/other/dir/sales.csv", name: "sales.csv" })).toBe(true);
    expect(chartLinkMatchesFile({ src: "mock://sales.csv" }, { path: "mock://other.csv", name: "other.csv" })).toBe(false);
    expect(isPortableChartLink({ src: "stream://usgs" })).toBe(true);
    expect(isPortableChartLink({ src: "web://x.csv", url: "https://example.org/x.csv" })).toBe(true);
    expect(isPortableChartLink({ src: "web://x.csv" })).toBe(false);
    expect(isPortableChartLink({ src: "file:x.csv" })).toBe(false);
    expect(isPortableChartLink({ src: "metric://discover-metric-fema-capita" })).toBe(true);
    expect(
      chartLinkMatchesFile(
        { src: "metric://discover-metric-fema-capita" },
        { path: "metric://discover-metric-fema-capita", name: "x.csv" },
      ),
    ).toBe(true);
  });

  it("restores the same chart from columns, keeping story titles and extra channels", () => {
    const original = createChartRec("bar", columns, "region", "revenue", "product", "sales", { yAggregate: "mean", barStackMode: "stacked" })!;
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: { ...original, title: "Hand-written story title" },
      chartTitleOverrides: { [original.id]: "Edited headline" },
      barStackMode: "stacked",
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.titleOverride).toBe("Edited headline");
    const rec = restoreChartRec(decoded, columns, [], "sales")!;
    expect(rec.kind).toBe("bar");
    expect(rec.xField).toBe("region");
    expect(rec.yField).toBe("revenue");
    expect(rec.colorField).toBe("product");
    expect(rec.yAggregate).toBe("mean");
    expect(rec.title).toBe("Hand-written story title");
    expect(rec.id).toBe(original.id);
  });

  it("round-trips a Time window on the chart payload", () => {
    const original = createChartRec("bar", columns, "region", "revenue", null, "sales", {
      timeWindowField: "date",
      timeWindow: "24h",
    })!;
    expect(original.timeWindow).toBe("24h");
    expect(original.timeWindowField).toBe("date");
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: original,
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.chart.timeWindow).toBe("24h");
    expect(decoded.chart.timeWindowField).toBe("date");
    const rec = restoreChartRec(decoded, columns, [], "sales")!;
    expect(rec.timeWindow).toBe("24h");
    expect(rec.timeWindowField).toBe("date");
  });

  it("round-trips layoutDirection on the chart payload", () => {
    const original = createChartRec("bar", columns, "region", "revenue", null, "sales", {
      layoutDirection: "down",
    })!;
    expect(original.layoutDirection).toBe("down");
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: original,
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.chart.layoutDirection).toBe("down");
    const rec = restoreChartRec(decoded, columns, [], "sales")!;
    expect(rec.layoutDirection).toBe("down");
  });

  it("prefers an identical rec already in the rail (keeps its spec)", () => {
    const story: ChartRecommendation = {
      id: "story-1",
      kind: "scatter",
      title: "Quakes",
      subtitle: "",
      score: 90,
      spec: {},
      xField: "units",
      yField: "revenue",
      colorField: null,
      timeField: "date",
    };
    const link = chartLinkFromState({ selectedFile: { path: "stream://usgs", name: "USGS" }, activeChart: story })!;
    expect(restoreChartRec(link, columns, [story], "usgs")).toEqual(story);
  });

  it("keeps group into across a share link", () => {
    const tweaked = createChartRec("scatter", columns, "units", "revenue", "region", "sales", { groupInto: 10 })!;
    expect(tweaked.groupInto).toBe(10);
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: tweaked,
    })!;
    const rec = restoreChartRec(decodeChartLink(encodeChartLink(link))!, columns, [], "sales")!;
    expect(rec.groupInto).toBe(10);
  });

  it("keeps the sender's log Y and top N when the rail holds the untweaked rec", () => {
    const original = createChartRec("bar", columns, "region", "revenue", null, "sales")!;
    const tweaked = createChartRec("bar", columns, "region", "revenue", null, "sales", { yScale: "log", topN: 10 })!;
    expect(tweaked.yScale).toBe("log");
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: tweaked,
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    const rec = restoreChartRec(decoded, columns, [original], "sales")!;
    expect(rec.yScale).toBe("log");
    expect(rec.topN).toBe(10);
  });

  it("still reuses the rail rec when its options match the link", () => {
    const original = createChartRec("bar", columns, "region", "revenue", null, "sales")!;
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: original,
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    const railRec = { ...original, spec: { ...original.spec, description: "rail copy" } };
    expect(restoreChartRec(decoded, columns, [railRec], "sales")!.spec).toBe(railRec.spec);
  });

  it("returns null when the dataset lacks a column the chart uses", () => {
    const link: ChartLink = { src: "mock://a.csv", chart: { kind: "bar", xField: "region", yField: "profit" } };
    expect(restoreChartRec(link, columns, [], "a")).toBeNull();
  });

  it("sanitizes hostile visual overrides on decode", () => {
    const hostile = {
      ...full,
      visual: { pointSize: 1_000_000, chartPadding: -500, notARealKey: "x" } as ChartLink["visual"],
    };
    const decoded = decodeChartLink(encodeChartLink(hostile));
    expect(decoded).not.toBeNull();
    expect(decoded!.visual?.pointSize).toBe(24);
    expect(decoded!.visual?.chartPadding).toBe(16);
    expect(decoded!.visual).not.toHaveProperty("notARealKey");
  });

  it("carries pinned readouts for the active chart only, capped and validated", () => {
    const rec = { id: "r1", kind: "bar", title: "t", subtitle: "", score: 1, spec: {}, xField: "city", yField: "units", colorField: null } as ChartRecommendation;
    const pin = (chartId: string, v: string) => ({ chartId, ref: { fields: [["city", v]] as [string, string][] }, columns: ["city", "Sum of units"], row: [v, 12] });
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: rec,
      pinnedTooltips: [pin("r1", "Rome"), pin("other", "Oslo"), ...["a", "b", "c", "d", "e"].map((v) => pin("r1", v))],
    })!;
    expect(link.pins).toHaveLength(5);
    expect(link.pins!.every((p) => p.f[0]![1] !== "Oslo")).toBe(true);
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.pins).toEqual(link.pins);
    // Garbage in the pin list is dropped, not trusted.
    const raw = JSON.parse(b64urlDecode(encodeChartLink(link).slice("chart=".length)));
    raw.pn = [{ f: [["city", 1]], c: ["x"], r: [{}] }, "nope", ...raw.pn.slice(0, 1)];
    const tampered = decodeChartLink(`chart=${b64urlEncode(JSON.stringify(raw))}`)!;
    expect(tampered.pins).toHaveLength(1);
  });

  it("round-trips normalizeBaseKey, corrMethod, and shaded refLines.value2", () => {
    const lineRec: ChartRecommendation = {
      id: "l1",
      kind: "line",
      title: "Indexed",
      subtitle: "",
      score: 1,
      spec: {},
      xField: "day",
      yField: "val",
      colorField: null,
      seriesNormalize: "index100",
      normalizeBaseKey: "2024-01-01",
    };
    const link = chartLinkFromState({
      selectedFile: { path: "stream://debt", name: "debt" },
      activeChart: lineRec,
      customRefLines: {
        l1: [{ id: "rl-1", axis: "y", value: 10, value2: 25, label: "Target band" }],
      },
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.chart.normalizeBaseKey).toBe("2024-01-01");
    expect(decoded.refLines).toEqual([{ axis: "y", value: 10, value2: 25, label: "Target band" }]);

    const corrRec: ChartRecommendation = {
      id: "cm1",
      kind: "corrMatrix",
      title: "Corr",
      subtitle: "",
      score: 1,
      spec: {},
      xField: "a",
      yField: "b",
      colorField: null,
      corrMethod: "spearman",
    };
    const corrLink = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: corrRec,
    })!;
    expect(decodeChartLink(encodeChartLink(corrLink))!.chart.corrMethod).toBe("spearman");
  });

  it("round-trips sortOrder and custom YYYY-MM-DD..YYYY-MM-DD timeWindow", () => {
    const barRec: ChartRecommendation = {
      id: "b1",
      kind: "bar",
      title: "Sorted",
      subtitle: "",
      score: 1,
      spec: {},
      xField: "region",
      yField: "revenue",
      colorField: null,
      sortOrder: "label-asc",
      timeWindowField: "date",
      timeWindow: "custom:2024-01-01..2024-03-31",
    };
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: barRec,
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.chart.sortOrder).toBe("label-asc");
    expect(decoded.chart.timeWindow).toBe("custom:2024-01-01..2024-03-31");
    const restored = restoreChartRec(decoded, columns, [], "sales")!;
    expect(restored.sortOrder).toBe("label-asc");
    expect(restored.timeWindow).toBe("custom:2024-01-01..2024-03-31");
  });

  it("round-trips annotation arrowTo and tone", () => {
    const rec: ChartRecommendation = {
      id: "ann-chart",
      kind: "line",
      title: "Annotated",
      subtitle: "",
      score: 1,
      spec: {},
      xField: "day",
      yField: "val",
      colorField: null,
    };
    const link = chartLinkFromState({
      selectedFile: { path: "mock://sales.csv", name: "sales.csv" },
      activeChart: rec,
      chartAnnotations: {
        "ann-chart": [
          {
            id: "a1",
            text: "Peak",
            x: 0.3,
            y: 0.4,
            arrowTo: { x: 0.5, y: 0.2 },
            tone: "warn",
          },
        ],
      },
    })!;
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.annotations).toEqual([
      {
        id: "a1",
        text: "Peak",
        x: 0.3,
        y: 0.4,
        arrowTo: { x: 0.5, y: 0.2 },
        tone: "warn",
      },
    ]);
  });
});
