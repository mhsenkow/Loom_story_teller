/**
 * Adversarial QA suite across Loom's chart catalog, links, SVG export,
 * readings, extra encoding specs, and stage layout geometry.
 *
 * Owned by verifier-qa. Exercises contracts end-to-end against real modules
 * without mocking production behavior.
 */
import { describe, expect, it } from "vitest";
import {
  chartLinkFromState,
  decodeChartLink,
  encodeChartLink,
  restoreChartRec,
  type ChartLink,
  type ChartLinkAnnotation,
} from "../chartLink";
import {
  injectAnnotationsIntoSvg,
  wrapSnapshotAsVisualSvg,
  type SvgAnnotationTheme,
} from "../svgExportEnrich";
import { buildChartReading } from "../chartReading";
import {
  CHART_DEFINITION_LIST,
  chartDefinition,
  type ChartCapabilities,
} from "../chartDefinitions";
import { chartCapabilities } from "../chartSupport";
import {
  CATEGORIES_SORTABLE_KINDS,
  CHART_EXTRA_SPECS,
  TRAIL_ENTITY_KINDS,
  Z_CHANNEL_INFO_BY_KIND,
  getChartExtraSpecs,
  patchForChartExtraValue,
  readChartExtraValue,
  zChannelInfo,
} from "@/components/detail/chartPanel/chartExtraSpecs";
import {
  buildStageChromeLayout,
  computeStageLayout,
} from "@/components/chartView/stageLayout";
import { isValidChartTimeRange, type ChartTimeRange } from "../chartTime";
import { chartAnalysisScope } from "../chartAnalysis";
import { analysisScope } from "../timeSeriesAnalysis";
import type { ChartKind, ChartRecommendation } from "../recommendations";
import type { HitTarget } from "../chartTooltip";
import type { ColumnInfo } from "../store";
import type { CanvasAnnotation } from "../canvasArrangement";

const col = (name: string, data_type: string, min_value: string | null = null, max_value: string | null = null): ColumnInfo => ({
  name,
  data_type,
  null_count: 0,
  distinct_count: 10,
  min_value,
  max_value,
});

const SAMPLE_COLUMNS: ColumnInfo[] = [
  col("date", "DATE", "2024-01-01", "2025-12-31"),
  col("region", "VARCHAR"),
  col("product", "VARCHAR"),
  col("revenue", "DOUBLE", "1", "10000"),
  col("cost", "DOUBLE", "1", "5000"),
  col("units", "INTEGER", "1", "500"),
];

const makeChart = (kind: ChartKind, extra: Partial<ChartRecommendation> = {}): ChartRecommendation => ({
  id: `qa-${kind}`,
  kind,
  title: `QA ${kind}`,
  subtitle: `Subtitle for ${kind}`,
  score: 1,
  spec: {},
  xField: "date",
  yField: "revenue",
  colorField: "region",
  ...extra,
});

const makeHit = (
  label: string,
  value: number,
  measure = "Sum of revenue",
  order?: number,
  series?: string,
  rowIndex = 0,
): HitTarget => ({
  shape: "rect",
  x: 10,
  y: 10,
  w: 20,
  h: 40,
  match: [[0, label]],
  rowIndex,
  reading: { label, value, measure, order, series },
  summary: { columns: ["category", measure], row: [label, String(value)] },
});

const SVG_THEME: SvgAnnotationTheme = {
  bg: "#111827",
  border: "#475569",
  text: "#f8fafc",
  accent: "#38bdf8",
  warn: "#d97706",
};

const ALL_KINDS: ChartKind[] = CHART_DEFINITION_LIST.map((d) => d.kind);

const BAD_NUMBER_TOKENS = /\b(NaN|undefined|Infinity|-Infinity)\b/;

// ---------------------------------------------------------------------------
// 1. Lossless chartLink roundtrip across all chart params
// ---------------------------------------------------------------------------
describe("chartLink full parameter roundtrip QA", () => {
  it("preserves every chart parameter, custom timeWindow, annotations, refLines, focus, pins, and analysis.chartAnomaly", () => {
    const customWindow: ChartTimeRange = "custom:2024-03-01..2024-09-30";
    expect(isValidChartTimeRange(customWindow)).toBe(true);

    const rec = makeChart("bar", {
      xField: "region",
      yField: "revenue",
      colorField: "product",
      sizeField: "units",
      yAggregate: "mean",
      sortOrder: "label-desc",
      timeWindowField: "date",
      timeWindow: customWindow,
      groupInto: 6,
      topN: 12,
      rollingWindow: 7,
      seriesNormalize: "index100",
      normalizeBaseKey: "2024-03",
      layoutDirection: "right",
      yScale: "symlog",
      corrMethod: "spearman",
      residualOverlay: true,
      anomalyHighlight: true,
      bumpMode: "delta",
      wordCloudMode: "compare",
      pyramidScaleMode: "independent",
      deltaDisplay: "pct",
      channelInvert: { size: true, color: true, opacity: false, glow: true },
      tooltipFields: ["region", "revenue", "units"],
      tooltipKeyField: "region",
    });

    const annotations: ChartLinkAnnotation[] = [
      {
        id: "ann-accent",
        text: "Peak Q3 <spike> & \"surge\"",
        x: 0.72,
        y: 0.25,
        width: 0.3,
        fontSize: 14,
        arrowTo: { x: 0.65, y: 0.48 },
        tone: "accent",
      },
      {
        id: "ann-warn",
        text: "Outlier drop",
        x: 0.15,
        y: 0.85,
        width: 0.22,
        fontSize: 11,
        arrowTo: { x: 0.1, y: 0.9 },
        tone: "warn",
      },
      {
        id: "ann-neutral",
        text: "Baseline note",
        x: 0.5,
        y: 0.5,
        tone: "neutral",
      },
    ];

    const refLines = [
      { id: "rf-band", axis: "y" as const, value: 100, value2: 250, label: "Target band" },
      { id: "rf-x", axis: "x" as const, value: 4, label: "Midpoint" },
    ];

    const pins = [
      {
        chartId: rec.id,
        ref: { fields: [["region", "North"]] as [string, string][] },
        columns: ["region", "revenue"],
        row: ["North", 420.5] as (string | number | boolean | null)[],
      },
      {
        chartId: rec.id,
        ref: { fields: [["region", "South"]] as [string, string][] },
        columns: ["region", "revenue"],
        row: ["South", 180] as (string | number | boolean | null)[],
      },
    ];

    const chartAnomalyScope = chartAnalysisScope(rec);
    const tsScope = analysisScope(rec);

    const built = chartLinkFromState({
      selectedFile: { path: "stream://usgs", name: "usgs" },
      activeChart: rec,
      chartTitleOverrides: { [rec.id]: "Custom QA Title" },
      barStackMode: "percent",
      connectScatterTrail: true,
      showMarginals: true,
      appSettings: { chartAspect: "16:9", chartDevice: "tablet" },
      pinnedTooltips: pins,
      focusedSeries: "Widgets",
      customRefLines: { [rec.id]: refLines },
      chartAnnotations: { [rec.id]: annotations },
      smartResults: {
        analysis: {
          scope: tsScope,
          forecast: { enabled: true, horizon: 7, method: "holt" } as never,
          anomaly: { enabled: true, method: "zscore", threshold: 3 } as never,
          events: [{ id: "ev-1", label: "Launch", start: "2024-05-01", end: "2024-05-02", visible: true }],
        },
        chartAnomaly: {
          scope: chartAnomalyScope,
          enabled: true,
          method: "mad",
          threshold: 3.5,
          window: 14,
          field: "revenue",
        },
      },
    });

    expect(built).not.toBeNull();
    const encoded = encodeChartLink(built!);
    expect(encoded.startsWith("chart=")).toBe(true);
    const decoded = decodeChartLink(`#${encoded}`);
    expect(decoded).not.toBeNull();

    // Chart encoding params
    expect(decoded!.chart.kind).toBe("bar");
    expect(decoded!.chart.sortOrder).toBe("label-desc");
    expect(decoded!.chart.timeWindowField).toBe("date");
    expect(decoded!.chart.timeWindow).toBe(customWindow);
    expect(decoded!.chart.groupInto).toBe(6);
    expect(decoded!.chart.topN).toBe(12);
    expect(decoded!.chart.rollingWindow).toBe(7);
    expect(decoded!.chart.seriesNormalize).toBe("index100");
    expect(decoded!.chart.normalizeBaseKey).toBe("2024-03");
    expect(decoded!.chart.layoutDirection).toBe("right");
    expect(decoded!.chart.yScale).toBe("symlog");
    expect(decoded!.chart.corrMethod).toBe("spearman");
    expect(decoded!.chart.residualOverlay).toBe(true);
    expect(decoded!.chart.anomalyHighlight).toBe(true);
    expect(decoded!.chart.bumpMode).toBe("delta");
    expect(decoded!.chart.wordCloudMode).toBe("compare");
    expect(decoded!.chart.pyramidScaleMode).toBe("independent");
    expect(decoded!.chart.deltaDisplay).toBe("pct");
    expect(decoded!.chart.channelInvert).toBe(built!.chart.channelInvert);
    expect(decoded!.chart.tooltipFields).toEqual(["region", "revenue", "units"]);
    expect(decoded!.chart.tooltipKeyField).toBe("region");

    // Top-level overlays & framing
    expect(decoded!.titleOverride).toBe("Custom QA Title");
    expect(decoded!.barStackMode).toBe("percent");
    expect(decoded!.connectScatterTrail).toBe(true);
    expect(decoded!.showMarginals).toBe(true);
    expect(decoded!.chartAspect).toBe("16:9");
    expect(decoded!.chartDevice).toBe("tablet");
    expect(decoded!.focusedSeries).toBe("Widgets");

    // Ref lines including range band value2
    expect(decoded!.refLines).toEqual([
      { axis: "y", value: 100, value2: 250, label: "Target band" },
      { axis: "x", value: 4, label: "Midpoint" },
    ]);

    // Annotations with arrowTo + tone ("neutral" collapses to omitted default)
    expect(decoded!.annotations).toHaveLength(3);
    expect(decoded!.annotations![0]).toMatchObject({
      id: "ann-accent",
      text: "Peak Q3 <spike> & \"surge\"",
      x: 0.72,
      y: 0.25,
      width: 0.3,
      fontSize: 14,
      arrowTo: { x: 0.65, y: 0.48 },
      tone: "accent",
    });
    expect(decoded!.annotations![1]).toMatchObject({
      id: "ann-warn",
      arrowTo: { x: 0.1, y: 0.9 },
      tone: "warn",
    });
    expect(decoded!.annotations![2]!.tone).toBeUndefined();

    // Pins
    expect(decoded!.pins).toHaveLength(2);
    expect(decoded!.pins![0]).toEqual({
      f: [["region", "North"]],
      c: ["region", "revenue"],
      r: ["North", 420.5],
    });

    // analysis.chartAnomaly + events
    expect(decoded!.analysis?.chartAnomaly).toEqual({
      scope: chartAnomalyScope,
      enabled: true,
      method: "mad",
      threshold: 3.5,
      window: 14,
      field: "revenue",
    });
    expect(decoded!.analysis?.events).toHaveLength(1);

    // Restore back into a ChartRecommendation
    const restored = restoreChartRec(decoded!, SAMPLE_COLUMNS, [], "usgs");
    expect(restored).not.toBeNull();
    expect(restored!.sortOrder).toBe("label-desc");
    expect(restored!.timeWindow).toBe(customWindow);
    expect(restored!.groupInto).toBe(6);
    expect(restored!.layoutDirection).toBe("right");
    expect(restored!.channelInvert?.size).toBe(true);
    expect(restored!.channelInvert?.color).toBe(true);
    expect(restored!.channelInvert?.glow).toBe(true);
    expect(restored!.wordCloudMode).toBe("compare");
  });

  it("drops invalid chartAnomaly thresholds, unknown sortOrders, and malformed timeWindows on decode", () => {
    const raw: ChartLink = {
      src: "mock://demo.csv",
      chart: {
        kind: "bar",
        xField: "region",
        yField: "revenue",
        sortOrder: "bogus" as never,
        layoutDirection: "diagonal" as never,
        timeWindow: "custom:bad-date:also-bad" as ChartTimeRange,
      },
      analysis: {
        chartAnomaly: {
          scope: "bar:region:revenue",
          enabled: true,
          method: "mad",
          threshold: 99, // out of [1, 6]
          window: 2, // out of [5, 50]
        },
      },
    };
    const decoded = decodeChartLink(`#${encodeChartLink(raw)}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.chart.sortOrder).toBeUndefined();
    expect(decoded!.chart.layoutDirection).toBeUndefined();
    expect(decoded!.chart.timeWindow).toBeUndefined();
    expect(decoded!.analysis?.chartAnomaly).toBeUndefined();
  });

  it("caps pins (5), refLines (8), and annotations (8) and clamps coordinates in valid range", () => {
    const anns = Array.from({ length: 12 }, (_, i) => ({
      id: `a-${i}`,
      text: `Note ${i}`,
      x: i === 0 ? -5 : i === 1 ? 5 : 0.5,
      y: i === 0 ? -2 : i === 1 ? 3 : 0.5,
      arrowTo: { x: 10, y: -10 },
      tone: "accent" as const,
    }));
    const lines = Array.from({ length: 12 }, (_, i) => ({
      id: `l-${i}`,
      axis: "y" as const,
      value: i * 10,
      label: `L${i}`,
    }));
    const pins = Array.from({ length: 8 }, (_, i) => ({
      chartId: "qa-bar",
      ref: { fields: [["region", `R${i}`]] as [string, string][] },
      columns: ["region", "revenue"],
      row: [`R${i}`, i] as (string | number | boolean | null)[],
    }));
    const built = chartLinkFromState({
      selectedFile: { path: "mock://demo.csv", name: "demo.csv" },
      activeChart: makeChart("bar", { xField: "region" }),
      chartAnnotations: { "qa-bar": anns },
      customRefLines: { "qa-bar": lines },
      pinnedTooltips: pins,
    });
    const decoded = decodeChartLink(`#${encodeChartLink(built!)}`);
    expect(decoded!.annotations).toHaveLength(8);
    expect(decoded!.annotations![0]!.x).toBe(0);
    expect(decoded!.annotations![0]!.y).toBe(0);
    expect(decoded!.annotations![1]!.x).toBe(1);
    expect(decoded!.annotations![1]!.y).toBe(1);
    expect(decoded!.annotations![0]!.arrowTo).toEqual({ x: 1, y: 0 });
    expect(decoded!.refLines).toHaveLength(8);
    expect(decoded!.pins).toHaveLength(5);
  });

  it("handles all valid sortOrder values and all 4 non-auto layoutDirections", () => {
    const sorts = ["value-desc", "value-asc", "label-asc", "label-desc", "source"] as const;
    const dirs = ["up", "down", "right", "left"] as const;
    for (const sortOrder of sorts) {
      for (const layoutDirection of dirs) {
        const built = chartLinkFromState({
          selectedFile: { path: "mock://s.csv", name: "s.csv" },
          activeChart: makeChart("bar", { xField: "region", sortOrder, layoutDirection }),
        });
        const decoded = decodeChartLink(`#${encodeChartLink(built!)}`);
        expect(decoded!.chart.sortOrder).toBe(sortOrder);
        expect(decoded!.chart.layoutDirection).toBe(layoutDirection);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 2. svgExportEnrich XML-escaping & annotation/arrow rendering on edge coords
// ---------------------------------------------------------------------------
describe("svgExportEnrich XML escaping & edge coordinate QA", () => {
  const baseSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500"><rect x="0" y="0" width="800" height="500" fill="#000"/></svg>`;

  it("XML-escapes &, <, >, \", and ' inside annotation text and theme attributes", () => {
    const maliciousText = `<script>alert("xss" & 'evil')</script> A > B`;
    const anns: CanvasAnnotation[] = [
      { id: "xss", text: maliciousText, x: 0.5, y: 0.5, tone: "accent", arrowTo: { x: 0.75, y: 0.75 } },
    ];
    const evilTheme: SvgAnnotationTheme = {
      bg: `#111" onclick="bad`,
      border: "#475569",
      text: "#fff",
      accent: `#38bdf8'<>`,
    };
    const out = injectAnnotationsIntoSvg(baseSvg, anns, evilTheme);
    expect(out).not.toContain("<script>");
    expect(out).not.toContain('onclick="bad');
    expect(out).toContain("&lt;script&gt;alert(&quot;xss&quot; &amp; &apos;evil&apos;)&lt;/script&gt; A &gt; B");
    expect(out).toContain("&quot; onclick=&quot;bad");
    expect(out).toContain("#38bdf8&apos;&lt;&gt;");
    expect(out.endsWith("</svg>")).toBe(true);
  });

  it("renders annotations and leader arrows cleanly across edge coordinates (0, 0.5, 1)", () => {
    const coords = [0, 0.5, 1];
    const anns: CanvasAnnotation[] = [];
    let idx = 0;
    for (const x of coords) {
      for (const y of coords) {
        anns.push({
          id: `edge-${idx++}`,
          text: `(${x},${y})`,
          x,
          y,
          width: 0.2,
          fontSize: 12,
          arrowTo: { x: 1 - x, y: 1 - y },
          tone: idx % 3 === 0 ? "warn" : idx % 2 === 0 ? "accent" : "neutral",
        });
      }
    }
    const out = injectAnnotationsIntoSvg(baseSvg, anns, SVG_THEME);
    expect(out).toContain('<g class="loom-annotations">');
    expect(out).toContain("</g></svg>");
    expect(out).not.toMatch(BAD_NUMBER_TOKENS);
    // Every annotation gets a rect, text, arrow line, and endpoint dot
    expect((out.match(/<rect /g) ?? []).length).toBe(1 + anns.length);
    expect((out.match(/<text /g) ?? []).length).toBe(anns.length);
    expect((out.match(/<line /g) ?? []).length).toBe(anns.length);
    expect((out.match(/<circle /g) ?? []).length).toBe(anns.length);
    // Tone colors are reflected
    expect(out).toContain(SVG_THEME.accent!);
    expect(out).toContain(SVG_THEME.warn!);
    expect(out).toContain(SVG_THEME.border);
  });

  it("returns original SVG unchanged when annotation list is empty or </svg> is missing", () => {
    expect(injectAnnotationsIntoSvg(baseSvg, [], SVG_THEME)).toBe(baseSvg);
    const broken = "<svg><rect/></g>";
    expect(
      injectAnnotationsIntoSvg(broken, [{ id: "a", text: "hi", x: 0.5, y: 0.5 }], SVG_THEME),
    ).toBe(broken);
  });

  it("escapes data URLs and clamps zero/negative dimensions in wrapSnapshotAsVisualSvg", () => {
    const out = wrapSnapshotAsVisualSvg(
      `data:image/png;base64,ABC&"<>'`,
      0,
      -50,
      [{ id: "n1", text: "Snap & go", x: 0.5, y: 0.5 }],
      SVG_THEME,
    );
    expect(out).toContain('viewBox="0 0 1 1"');
    expect(out).toContain('width="1" height="1"');
    expect(out).toContain("ABC&amp;&quot;&lt;&gt;&apos;");
    expect(out).toContain("Snap &amp; go");
    expect(out).not.toMatch(BAD_NUMBER_TOKENS);
  });

  it("uses SVG viewBox dimensions over smaller width/height attributes", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 500" width="200" height="100"></svg>`;
    const out = injectAnnotationsIntoSvg(
      svg,
      [{ id: "vb", text: "center", x: 0.5, y: 0.5, arrowTo: { x: 1, y: 1 } }],
      SVG_THEME,
    );
    expect(out).toContain('x1="500.0" y1="250.0" x2="1000.0" y2="500.0"');
  });
});

// ---------------------------------------------------------------------------
// 3. buildChartReading safety across every chart kind in the catalog
// ---------------------------------------------------------------------------
describe("buildChartReading safety across all chart kinds", () => {
  const assertCleanReading = (kind: ChartKind, label: string, targets: HitTarget[] | undefined, extra: Partial<ChartRecommendation> = {}) => {
    const rec = makeChart(kind, extra);
    const reading = buildChartReading(rec, targets);
    if (reading === null) return;
    const fields = [reading.headline, reading.context, reading.guide];
    for (const text of fields) {
      expect(typeof text, `${kind}/${label} non-string text`).toBe("string");
      expect(text.trim().length, `${kind}/${label} empty text`).toBeGreaterThan(0);
      expect(text, `${kind}/${label} bad numeric token: ${text}`).not.toMatch(BAD_NUMBER_TOKENS);
    }
    for (const f of reading.facts) {
      expect(f.title.trim().length, `${kind}/${label} empty fact title`).toBeGreaterThan(0);
      expect(f.label.trim().length, `${kind}/${label} empty fact label`).toBeGreaterThan(0);
      expect(f.value.trim().length, `${kind}/${label} empty fact value`).toBeGreaterThan(0);
      expect(f.title, `${kind}/${label} bad fact title: ${f.title}`).not.toMatch(BAD_NUMBER_TOKENS);
      expect(f.label, `${kind}/${label} bad fact label: ${f.label}`).not.toMatch(BAD_NUMBER_TOKENS);
      expect(f.value, `${kind}/${label} bad fact value: ${f.value}`).not.toMatch(BAD_NUMBER_TOKENS);
    }
  };

  it("never emits NaN, undefined, Infinity, or empty text for any registered chart kind across edge datasets", () => {
    const scenarios: [string, HitTarget[] | undefined][] = [
      ["undefined", undefined],
      ["empty", []],
      ["single", [makeHit("Alpha", 42, "Sum of revenue", 0, "S1", 0)]],
      ["zero", [makeHit("Alpha", 0, "Sum of revenue", 0), makeHit("Beta", 0, "Sum of revenue", 1)]],
      ["negative", [makeHit("Alpha", -15.5, "Sum of revenue", 0), makeHit("Beta", -3.2, "Sum of revenue", 1)]],
      ["mixed", [makeHit("Alpha", -10, "Sum of revenue", 0), makeHit("Beta", 0, "Sum of revenue", 1), makeHit("Gamma", 25, "Sum of revenue", 2), makeHit("Delta", 100, "Sum of revenue", 3)]],
      ["multi-series", [
        makeHit("Jan", 10, "Sum of revenue", 0, "North", 0),
        makeHit("Feb", 20, "Sum of revenue", 1, "North", 1),
        makeHit("Jan", 30, "Sum of revenue", 0, "South", 2),
        makeHit("Feb", 15, "Sum of revenue", 1, "South", 3),
      ]],
      ["non-finite-mixed", [
        makeHit("Valid", 12, "Sum of revenue", 0),
        makeHit("NaN", Number.NaN, "Sum of revenue", 1),
        makeHit("Inf", Number.POSITIVE_INFINITY, "Sum of revenue", 2),
        makeHit("NegInf", Number.NEGATIVE_INFINITY, "Sum of revenue", 3),
      ]],
      ["tiny-decimals", [
        makeHit("A", 0.00001234, "Rate", 0),
        makeHit("B", 0.00009876, "Rate", 1),
        makeHit("C", 0.00005, "Rate", 2),
      ]],
      ["mismatched-measures", [
        makeHit("A", 10, "Revenue", 0),
        makeHit("B", 20, "Cost", 1),
      ]],
      ["constant-scatter", [
        makeHit("1", 5, "Sum of revenue", 1),
        makeHit("2", 5, "Sum of revenue", 2),
        makeHit("3", 5, "Sum of revenue", 3),
        makeHit("4", 5, "Sum of revenue", 4),
      ]],
    ];

    for (const kind of ALL_KINDS) {
      for (const [label, targets] of scenarios) {
        assertCleanReading(kind, label, targets);
      }
      // Single-facet rowField guard must return null
      expect(
        buildChartReading(makeChart(kind, { rowField: "region" }), [
          makeHit("Jan", 10, "Sum of revenue", 0, "OnlyFacet"),
          makeHit("Feb", 20, "Sum of revenue", 1, "OnlyFacet"),
        ]),
        `${kind} single-facet rowField should return null`,
      ).toBeNull();
      // Single-point comparePrevious guard must return null
      expect(
        buildChartReading(makeChart(kind, { comparePrevious: true }), [
          makeHit("Jan", 10, "Sum of revenue", 0),
        ]),
        `${kind} single-point comparePrevious should return null`,
      ).toBeNull();
      // y2Field dual-measure charts return null
      expect(
        buildChartReading(makeChart(kind, { y2Field: "cost" }), [
          makeHit("Jan", 10, "Sum of revenue", 0),
          makeHit("Feb", 20, "Sum of revenue", 1),
        ]),
        `${kind} y2Field should return null`,
      ).toBeNull();
    }
  });

  it("handles multi-facet rowField readings without NaN or empty output", () => {
    const targets = [
      makeHit("Jan", 10, "Sum of revenue", 0, "East"),
      makeHit("Feb", 50, "Sum of revenue", 1, "East"),
      makeHit("Jan", 5, "Sum of revenue", 0, "West"),
      makeHit("Feb", 12, "Sum of revenue", 1, "West"),
    ];
    const r = buildChartReading(makeChart("bar", { rowField: "region" }), targets);
    expect(r).not.toBeNull();
    expect(r!.headline).toContain("East leads facets");
    expect(r!.headline).not.toMatch(BAD_NUMBER_TOKENS);
  });
});

// ---------------------------------------------------------------------------
// 4. chartExtraSpecs / chartCapabilities / chartDefinitions consistency
// ---------------------------------------------------------------------------
describe("chartExtraSpecs & chartCapabilities catalog consistency QA", () => {
  it("covers the full chart catalog with unique valid definitions", () => {
    expect(ALL_KINDS.length).toBeGreaterThanOrEqual(82);
    const seen = new Set<string>();
    for (const def of CHART_DEFINITION_LIST) {
      expect(seen.has(def.kind), `Duplicate definition: ${def.kind}`).toBe(false);
      seen.add(def.kind);
      expect(def.label.trim().length, `Empty label for ${def.kind}`).toBeGreaterThan(0);
      expect(def.exports.svg.portable).toMatch(/^(native|stand-in|none)$/);
      expect(def.defaultAggregate).toMatch(/^(sum|mean)$/);
      expect(chartDefinition(def.kind)).toBe(def);
    }
  });

  it("keeps every CHART_EXTRA_SPECS entry aligned with ChartCapabilities across all kinds", () => {
    const validIds = new Set<string>();
    for (const spec of CHART_EXTRA_SPECS) {
      expect(validIds.has(spec.id), `Duplicate extra spec id: ${spec.id}`).toBe(false);
      validIds.add(spec.id);
      expect(spec.options.length).toBeGreaterThanOrEqual(2);
      expect(spec.options.some((o) => o.value === spec.defaultValue)).toBe(true);
      expect(spec.label.trim().length).toBeGreaterThan(0);
      expect(spec.ariaLabel.trim().length).toBeGreaterThan(0);

      // Verify nullOnDefault patch behavior (rollingWindow maps "7"/"30" -> numeric 7/30)
      const defaultPatch = patchForChartExtraValue(spec, spec.defaultValue);
      expect(defaultPatch[spec.id]).toBe(spec.nullOnDefault ? null : spec.defaultValue);
      const nonDefault = spec.options.find((o) => o.value !== spec.defaultValue)!;
      const expectedPatched = spec.id === "rollingWindow" ? Number(nonDefault.value) : nonDefault.value;
      expect(patchForChartExtraValue(spec, nonDefault.value)[spec.id]).toBe(expectedPatched);

      // Verify readChartExtraValue falls back to defaultValue
      const blankRec = makeChart("bar");
      expect(readChartExtraValue(blankRec, spec)).toBe(spec.defaultValue);
    }

    for (const kind of ALL_KINDS) {
      const caps = chartCapabilities(kind);
      const primary = getChartExtraSpecs(caps, "primary");
      const compare = getChartExtraSpecs(caps, "compare");
      const series = getChartExtraSpecs(caps, "seriesTools");
      const expected = CHART_EXTRA_SPECS.filter((s) => Boolean(caps[s.capKey as keyof ChartCapabilities]));
      expect([...primary, ...compare, ...series].map((s) => s.id).sort()).toEqual(expected.map((s) => s.id).sort());
    }
  });

  it("validates CATEGORIES_SORTABLE_KINDS, TRAIL_ENTITY_KINDS, and zChannelInfo against registered kinds", () => {
    const allKindSet = new Set<string>(ALL_KINDS);
    for (const kind of CATEGORIES_SORTABLE_KINDS) {
      expect(allKindSet.has(kind), `Unknown sortable kind: ${kind}`).toBe(true);
      const caps = chartCapabilities(kind);
      // radar sorts numeric spoke axes rather than an xChannel category.
      if (kind !== "radar") {
        expect(caps.xChannel, `Sortable kind ${kind} lacks xChannel`).toBe(true);
      }
    }
    for (const kind of TRAIL_ENTITY_KINDS) {
      expect(allKindSet.has(kind), `Unknown trail kind: ${kind}`).toBe(true);
    }
    for (const kind of Object.keys(Z_CHANNEL_INFO_BY_KIND) as ChartKind[]) {
      expect(allKindSet.has(kind), `Unknown zChannelInfo kind: ${kind}`).toBe(true);
      expect(zChannelInfo(kind, kind === "dataCube").length).toBeGreaterThan(0);
    }
    expect(zChannelInfo("scatter", false)).toContain("3D");
    expect(zChannelInfo("scatter", true)).toContain("cube");
  });

  it("ensures extra-spec capabilities are claimed only by compatible kinds", () => {
    const withDelta = ALL_KINDS.filter((k) => chartCapabilities(k).deltaDisplay);
    expect(withDelta).toEqual(expect.arrayContaining(["dumbbell", "pyramid", "slope"]));
    const withPyramidScale = ALL_KINDS.filter((k) => chartCapabilities(k).pyramidScaleMode);
    expect(withPyramidScale).toContain("pyramid");
    const withWordCloud = ALL_KINDS.filter((k) => chartCapabilities(k).wordCloudMode);
    expect(withWordCloud).toContain("wordCloud");
    const withBump = ALL_KINDS.filter((k) => chartCapabilities(k).bumpMode);
    expect(withBump).toContain("bump");
  });
});

// ---------------------------------------------------------------------------
// 5. computeStageLayout bounds safety across phone / tablet / desktop
// ---------------------------------------------------------------------------
describe("computeStageLayout bounds safety on extreme viewports QA", () => {
  const VIEWPORTS: { name: string; width: number; heightFull: number; isCompact: boolean }[] = [
    { name: "phone 320x240", width: 320, heightFull: 240, isCompact: true },
    { name: "tablet 768x1024", width: 768, heightFull: 1024, isCompact: false },
    { name: "ultrawide 2560x1440", width: 2560, heightFull: 1440, isCompact: false },
  ];

  const KINDS: ChartKind[] = [
    "bar",
    "line",
    "area",
    "histogram",
    "scatter",
    "pie",
    "treemap",
    "candlestick",
    "bullet",
    "gantt",
    "alluvial",
    "pyramid",
    "dataCube",
    "meadow",
    "gooClusters",
  ];

  for (const vp of VIEWPORTS) {
    it(`produces finite non-negative geometry for representative kinds at ${vp.name}`, () => {
      for (const kind of KINDS) {
        const layout = computeStageLayout({
          kind,
          width: vp.width,
          heightFull: vp.heightFull,
          hasInfoBand: true,
          chromeInfoBand: "footer",
          opts: {
            chartPadding: undefined,
            titleLayout: "stacked",
            tickRotation: undefined,
            chartFrame: vp.isCompact ? "compact" : "focus",
            legendPosition: "auto",
            axisFontSize: 12,
          },
          visualOverrides: {},
          isCompact: vp.isCompact,
          exportPresetHeight: null,
        });

        expect(Number.isFinite(layout.height), `${kind}@${vp.name} height finite`).toBe(true);
        expect(layout.height, `${kind}@${vp.name} height >= 0`).toBeGreaterThanOrEqual(0);
        expect(layout.height, `${kind}@${vp.name} height <= heightFull`).toBeLessThanOrEqual(vp.heightFull);
        expect(Number.isFinite(layout.pad), `${kind}@${vp.name} pad finite`).toBe(true);
        expect(layout.pad, `${kind}@${vp.name} pad >= 0`).toBeGreaterThanOrEqual(0);
        expect(layout.footBand, `${kind}@${vp.name} footBand >= 0`).toBeGreaterThanOrEqual(0);

        if (layout.plotBounds) {
          const b = layout.plotBounds;
          expect(Number.isFinite(b.left) && Number.isFinite(b.right), `${kind}@${vp.name} x finite`).toBe(true);
          expect(Number.isFinite(b.top) && Number.isFinite(b.bottom), `${kind}@${vp.name} y finite`).toBe(true);
          expect(b.right, `${kind}@${vp.name} right > left`).toBeGreaterThan(b.left);
          expect(b.bottom, `${kind}@${vp.name} bottom > top`).toBeGreaterThan(b.top);
          expect(b.left, `${kind}@${vp.name} left >= 0`).toBeGreaterThanOrEqual(0);
          expect(b.top, `${kind}@${vp.name} top >= 0`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${kind}@${vp.name} right <= width`).toBeLessThanOrEqual(vp.width);
          expect(b.bottom, `${kind}@${vp.name} bottom <= height`).toBeLessThanOrEqual(layout.height);
        }

        const chrome = buildStageChromeLayout({
          width: layout.width,
          height: layout.height,
          pad: layout.pad,
          plotBounds: layout.plotBounds,
          scaleRect: null,
          useFacets: false,
          visualOverrides: {},
          legendRect: null,
        });
        expect(chrome.plot.w, `${kind}@${vp.name} chrome plot w >= 0`).toBeGreaterThanOrEqual(0);
        expect(chrome.plot.h, `${kind}@${vp.name} chrome plot h >= 0`).toBeGreaterThanOrEqual(0);
        expect(chrome.xAxis?.w ?? 0, `${kind}@${vp.name} chrome xAxis w >= 0`).toBeGreaterThanOrEqual(0);
        expect(chrome.yAxis?.h ?? 0, `${kind}@${vp.name} chrome yAxis h >= 0`).toBeGreaterThanOrEqual(0);
      }
    });
  }

  it("trims secondary chrome for short capture presets (<700px)", () => {
    const compact = computeStageLayout({
      kind: "bar",
      width: 1200,
      heightFull: 630,
      hasInfoBand: true,
      opts: { chartPadding: 44, titleLayout: "stacked", tickRotation: undefined, chartFrame: "focus", legendPosition: "auto", axisFontSize: 12 },
      visualOverrides: {},
      isCompact: false,
      exportPresetHeight: 630,
    });
    expect(compact.compactChrome).toBe(true);
    expect(compact.showSubtitle).toBe(false);
    expect(compact.showCategoryAxisTitle).toBe(false);
    expect(compact.footnoteMaxLines).toBe(1);

    const tall = computeStageLayout({
      kind: "bar",
      width: 1200,
      heightFull: 1200,
      hasInfoBand: true,
      opts: { chartPadding: 44, titleLayout: "stacked", tickRotation: undefined, chartFrame: "focus", legendPosition: "auto", axisFontSize: 12 },
      visualOverrides: {},
      isCompact: false,
      exportPresetHeight: 1200,
    });
    expect(tall.compactChrome).toBe(false);
    expect(tall.showSubtitle).toBe(true);
    expect(tall.footnoteMaxLines).toBe(3);
  });
});
