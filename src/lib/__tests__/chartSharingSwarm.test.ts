import { describe, expect, it } from "vitest";
import {
  injectAnnotationsIntoSvg,
  injectRefLinesIntoSvg,
  wrapSnapshotAsVisualSvg,
  type SvgPlotBounds,
} from "../svgExportEnrich";
import {
  chartLinkFromState,
  decodeChartLink,
  encodeChartLink,
  restoreChartRec,
  summarizeChartLinkState,
} from "../chartLink";
import { renderCompactSvgPreview } from "../../../mcp/src/tools";
import type { ChartRecommendation } from "../recommendations";
import type { ColumnInfo } from "../store";

const THEME = {
  bg: "#0f172a",
  border: "#334155",
  text: "#f8fafc",
  accent: "#38bdf8",
  warn: "#f59e0b",
};

const BOUNDS: SvgPlotBounds = {
  left: 40,
  top: 20,
  right: 380,
  bottom: 180,
  xMin: 0,
  xMax: 100,
  yMin: 0,
  yMax: 50,
};

const BASE_COLUMNS: ColumnInfo[] = [
  { name: "category", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
  { name: "value", data_type: "DOUBLE", null_count: 0, distinct_count: 20, min_value: "1", max_value: "200" },
  { name: "date", data_type: "DATE", null_count: 0, distinct_count: 20, min_value: "2024-01-01", max_value: "2024-12-31" },
  { name: "group", data_type: "VARCHAR", null_count: 0, distinct_count: 4, min_value: null, max_value: null },
];

describe("svgExportEnrich — ref lines, bands, edge clamping & XML safety", () => {
  it("injects horizontal & vertical dashed ref lines and shaded range bands with XML escaping", () => {
    const base = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4e2 2e2'><rect width='400' height='200'/></SVG>`;
    const out = injectRefLinesIntoSvg(
      base,
      [
        { axis: "y", value: 25, label: `Target <A&B>` },
        { axis: "x", value: 50, label: `Cut "mid"` },
        { axis: "y", value: 10, value2: 40, label: `Safe 'zone'` },
      ],
      BOUNDS,
      THEME,
    );
    expect(out).toContain(`class="loom-ref-lines"`);
    expect(out).toContain(`stroke-dasharray="5 4"`);
    expect(out).toContain(`fill-opacity="0.12"`);
    expect(out).toContain(`Target &lt;A&amp;B&gt; · 25`);
    expect(out).toContain(`Cut &quot;mid&quot; · 50`);
    expect(out).toContain(`Safe &apos;zone&apos; · 10–40`);
    expect(out.toLowerCase().endsWith("</svg>")).toBe(true);
  });

  it("maps y ref lines to the horizontal x scale when valueAxis is x", () => {
    const base = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"></svg>`;
    const out = injectRefLinesIntoSvg(
      base,
      [{ axis: "y", value: 50, label: "Mid" }],
      { ...BOUNDS, valueAxis: "x" },
      THEME,
    );
    // x = 40 + (50 / 100) * 340 = 210.0
    expect(out).toContain(`x1="210.0" y1="20.0" x2="210.0" y2="180.0"`);
  });

  it("returns unchanged SVG for empty, out-of-domain, or non-finite ref lines", () => {
    const base = `<svg viewBox="0 0 200 100"></svg>`;
    expect(injectRefLinesIntoSvg(base, [], BOUNDS, THEME)).toBe(base);
    expect(
      injectRefLinesIntoSvg(
        base,
        [
          { axis: "y", value: Number.NaN, label: "bad" },
          { axis: "y", value: 999, label: "outside" },
        ],
        BOUNDS,
        THEME,
      ),
    ).toBe(base);
  });

  it("clamps annotation boxes at edge coordinates (0, 1) and supports single-quoted viewBox", () => {
    const base = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 200'></SVG>`;
    const out = injectAnnotationsIntoSvg(
      base,
      [
        { id: "e0", text: "TopLeft", x: 0, y: 0, width: 0.3, fontSize: 12 },
        { id: "e1", text: "BotRight", x: 1, y: 1, width: 0.3, fontSize: 12, arrowTo: { x: 0.5, y: 0.5 } },
        { id: "bad", text: "DropNaN", x: Number.NaN, y: 0.5 },
      ],
      THEME,
    );
    expect(out).toContain(`x="0.0" y="0.0"`);
    expect(out).not.toContain("DropNaN");
    expect(out).not.toContain("NaN");
    // BotRight box width = 90 -> rx = 300 - 90 = 210.0
    expect(out).toContain(`x="210.0"`);
  });

  it("includes vector ref lines inside wrapSnapshotAsVisualSvg when bounds are given", () => {
    const svg = wrapSnapshotAsVisualSvg(
      "data:image/png;base64,AAAA",
      400,
      200,
      [{ id: "n1", text: "Note", x: 0.5, y: 0.5, tone: "accent" }],
      THEME,
      [{ axis: "y", value: 20, label: "Goal" }],
      BOUNDS,
    );
    expect(svg).toContain(`class="loom-ref-lines"`);
    expect(svg).toContain(`Goal · 20`);
    expect(svg).toContain(`class="loom-annotations"`);
  });
});

describe("chartLink — lossless roundtrip, strict clamping & summarizeChartLinkState", () => {
  const rec: ChartRecommendation = {
    id: "swarm-rec",
    kind: "bar",
    title: "Revenue by category",
    subtitle: "full params",
    score: 1,
    spec: {},
    xField: "category",
    yField: "value",
    colorField: "group",
    sortOrder: "label-desc",
    timeWindowField: "date",
    timeWindow: "custom:2024-02-01..2024-06-30",
    groupInto: 6,
    topN: 10,
    rollingWindow: 7,
    yScale: "log",
    seriesNormalize: "index100",
    normalizeBaseKey: "2024-02-01",
    layoutDirection: "right",
    channelInvert: { size: true, color: true },
    residualOverlay: true,
    anomalyHighlight: true,
    comparePrevious: true,
  };

  it("round-trips every chart parameter, annotation, ref line band, pin, focus & chartAnomaly", () => {
    const scope = JSON.stringify([rec.id, rec.kind]);
    const link = chartLinkFromState({
      selectedFile: { path: "stream://usgs", name: "USGS" },
      activeChart: rec,
      barStackMode: "percent",
      showMarginals: true,
      connectScatterTrail: true,
      appSettings: { chartAspect: "16:9", chartDevice: "tablet" },
      focusedSeries: "North",
      pinnedTooltips: [
        {
          chartId: rec.id,
          ref: { fields: [["category", "A"]] },
          columns: ["category", "value"],
          row: ["A", 42],
        },
      ],
      customRefLines: {
        [rec.id]: [
          { id: "r1", axis: "y", value: 10, value2: 30, label: "Target band" },
          { id: "r2", axis: "x", value: 5, label: "Start" },
        ],
      },
      chartAnnotations: {
        [rec.id]: [
          {
            id: "a1",
            text: "Spike",
            x: 0.2,
            y: 0.3,
            width: 0.25,
            fontSize: 13,
            arrowTo: { x: 0.4, y: 0.6 },
            tone: "warn",
          },
        ],
      },
      smartResults: {
        chartAnomaly: {
          scope,
          enabled: true,
          method: "mad",
          threshold: 3.2,
          window: 12,
          field: "value",
        },
      },
    })!;

    const encoded = encodeChartLink(link);
    const decoded = decodeChartLink(encoded)!;
    expect(decoded).toEqual(link);

    const restored = restoreChartRec(decoded, BASE_COLUMNS, [], "sales")!;
    expect(restored.sortOrder).toBe("label-desc");
    expect(restored.timeWindow).toBe("custom:2024-02-01..2024-06-30");
    expect(restored.groupInto).toBe(6);
    expect(restored.topN).toBe(10);
    expect(restored.rollingWindow).toBe(7);
    expect(restored.yScale).toBe("log");
    expect(restored.seriesNormalize).toBe("index100");
    expect(restored.normalizeBaseKey).toBe("2024-02-01");
    expect(restored.layoutDirection).toBe("right");
    expect(restored.channelInvert).toEqual({ size: true, color: true });
    expect(restored.residualOverlay).toBe(true);
    expect(restored.anomalyHighlight).toBe(true);
    expect(restored.comparePrevious).toBe(true);

    const badges = summarizeChartLinkState(decoded);
    expect(badges).toContain("Log Y");
    expect(badges).toContain("Top 10");
    expect(badges).toContain("6 groups");
    expect(badges).toContain("7-pt rolling");
    expect(badges).toContain("Index 100");
    expect(badges).toContain("Sorted Z–A");
    expect(badges).toContain("Custom range");
    expect(badges).toContain("Dir →");
    expect(badges).toContain("Inverted");
    expect(badges).toContain("100% stacked");
    expect(badges).toContain("Focus: North");
    expect(badges).toContain("1 pin");
    expect(badges).toContain("2 ref lines");
    expect(badges).toContain("1 note");
    expect(badges).toContain("Anomaly ring");
    expect(badges).toContain("16:9");
  });

  it("drops NaN/out-of-range annotation, refLine, and array analysis payloads", () => {
    const dirty = chartLinkFromState({
      selectedFile: { path: "mock://x.csv", name: "x.csv" },
      activeChart: { ...rec, topN: 999 },
      customRefLines: {
        [rec.id]: [{ id: "bad", axis: "y", value: Number.NaN, label: "nope" }],
      },
      chartAnnotations: {
        [rec.id]: [
          { id: "bad", text: "bad", x: Number.NaN, y: 0.5 },
          { id: "ok", text: "ok", x: 0.5, y: 0.5, width: 99, fontSize: 999 },
        ],
      },
    })!;
    expect(dirty.chart.topN).toBe(50);
    expect(dirty.refLines).toBeUndefined();
    expect(dirty.annotations).toHaveLength(1);
    expect(dirty.annotations![0]!.width).toBe(1);
    expect(dirty.annotations![0]!.fontSize).toBe(32);

    const raw = JSON.parse(
      Buffer.from(encodeChartLink(dirty).slice("chart=".length).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
    ) as Record<string, unknown>;
    raw.an = [{ id: "nan", text: "nan", x: null, y: 0.5 }, { id: "clamp", text: "c", x: 0.2, y: 0.8, width: 99, fontSize: 2 }];
    raw.ax = { forecast: [], anomaly: [], events: [{ id: "incomplete" }] };
    const tampered = decodeChartLink(
      `chart=${Buffer.from(JSON.stringify(raw)).toString("base64url")}`,
    )!;
    expect(tampered.annotations).toEqual([{ id: "clamp", text: "c", x: 0.2, y: 0.8, width: 1, fontSize: 8 }]);
    expect(tampered.analysis).toBeUndefined();
  });

  it("roundtrips compareMode and emits crisp mode badges", () => {
    const link = chartLinkFromState({
      selectedFile: { path: "mock://x.csv", name: "x.csv" },
      activeChart: { ...rec, compareMode: "yoy", comparePrevious: true },
    })!;
    expect(link.chart.compareMode).toBe("yoy");
    expect(link.chart.comparePrevious).toBe(true);
    const decoded = decodeChartLink(encodeChartLink(link))!;
    expect(decoded.chart.compareMode).toBe("yoy");
    expect(decoded.chart.comparePrevious).toBe(true);
    expect(summarizeChartLinkState(decoded)).toContain("YoY");
    const restored = restoreChartRec(decoded, BASE_COLUMNS, [], "x")!;
    expect(restored.compareMode).toBe("yoy");
    expect(restored.comparePrevious).toBe(true);
  });
});

describe("MCP renderCompactSvgPreview — extended chart kinds", () => {
  const profile = {
    columnNames: ["stage", "amount", "group"],
    columns: [
      { name: "stage", data_type: "VARCHAR", distinct_count: 4, null_count: 0, min_value: null, max_value: null },
      { name: "amount", data_type: "DOUBLE", distinct_count: 4, null_count: 0, min_value: "-20", max_value: "120" },
      { name: "group", data_type: "VARCHAR", distinct_count: 2, null_count: 0, min_value: null, max_value: null },
    ],
    sampleRows: [
      ["Lead & <Q1>", 120, "East"],
      ["Qualified", 80, "West"],
      ["Refund", -20, "East"],
      ["Closed", 60, "West"],
    ],
    rowCount: 4,
    sampledRows: 4,
    truncated: false,
  };

  it.each([
    ["pie", "<path "],
    ["donut", "text-anchor=\"middle\""],
    ["waterfall", "Total"],
    ["heatmap", "fill-opacity="],
    ["treemap", "<rect "],
    ["funnel", "<polygon "],
    ["lollipop", "<circle "],
  ] as const)("renders valid XML-safe SVG for %s", (kind, marker) => {
    const svg = renderCompactSvgPreview(
      { kind, title: `Preview <${kind}> & "Test"`, xField: "stage", yField: "amount", colorField: "group" },
      profile,
    );
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain(marker);
    expect(svg).toContain(`&lt;${kind}&gt; &amp; &quot;Test&quot;`);
    expect(svg).not.toContain("NaN");
  });
});

describe("workers/storyRoutes — responsive aspect-ratio framing, badges & safe links", () => {
  it("renders aspect-ratio frame, metadata badges, and neutralizes unsafe openUrl", async () => {
    const storyRoutesPath = "../../../workers/" + "storyRoutes";
    const { normalizeStoryPayload, renderStructuredStoryHtml } = (await import(
      /* @vite-ignore */ storyRoutesPath
    )) as {
      normalizeStoryPayload: (raw: Record<string, unknown>, origin: string) => Record<string, unknown>;
      renderStructuredStoryHtml: (story: Record<string, unknown>, ctx: Record<string, unknown>) => string;
    };
    const story = normalizeStoryPayload(
      {
        title: "Q4 Sales",
        subtitle: "Momentum improved across regions",
        footnote: "Source: internal ledger",
        sourceLabel: "Sales DB",
        sourceUrl: "https://example.org/sales",
        openUrl: "javascript:alert(1)",
        capturedAt: "2026-12-01T12:00:00Z",
        theme: "dark",
      },
      "https://loom.ibm.io",
    );
    const html = renderStructuredStoryHtml(
      { ...story, openUrl: "javascript:alert(1)" },
      {
        origin: "https://loom.ibm.io",
        pageUrl: "https://loom.ibm.io/plot/q4-sales/abc12345",
        oembedUrl: "https://loom.ibm.io/oembed?url=x",
        card: { url: "https://loom.ibm.io/plot/q4-sales/abc12345.jpg", type: "image/jpeg", width: 1200, height: 627 },
        figure: { url: "https://loom.ibm.io/plot/q4-sales/abc12345.fig.png", type: "image/png", width: 1080, height: 1350 },
        slides: [],
        publishedAt: new Date("2026-12-01T12:00:00Z"),
      },
    );
    expect(html).toContain(`aspect-ratio:1080 / 1350`);
    expect(html).toContain(`class="meta-badge"`);
    expect(html).toContain(`Momentum improved across regions`);
    expect(html).toContain(`Source: internal ledger`);
    expect(html).not.toContain(`javascript:alert`);
    expect(html).toContain(`href="https://loom.ibm.io/"`);
  });
});
