import { describe, expect, it } from "vitest";
import { injectAnnotationsIntoSvg, wrapSnapshotAsVisualSvg } from "../svgExportEnrich";
import { chartForecast } from "../chartAnalysis";
import { chartLinkFromState, decodeChartLink, encodeChartLink } from "../chartLink";
import { recordCompositeReel } from "../socialExport";
import type { ChartRecommendation } from "../recommendations";

const THEME = { bg: "#111827", border: "#475569", text: "#f8fafc", accent: "#38bdf8", warn: "#f59e0b" };

describe("Wave 4C — SVG enrichment & visual fallback (2.19)", () => {
  it("injects annotations with XML escaping and leader arrow into native SVG", () => {
    const base = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="400" height="200"/></svg>`;
    const enriched = injectAnnotationsIntoSvg(
      base,
      [
        {
          id: "a1",
          text: `Spike <Q3> & "Peak"`,
          x: 0.5,
          y: 0.25,
          width: 0.3,
          fontSize: 12,
          tone: "accent",
          arrowTo: { x: 0.75, y: 0.5 },
        },
      ],
      THEME,
    );
    expect(enriched).toContain(`class="loom-annotations"`);
    expect(enriched).toContain(`Spike &lt;Q3&gt; &amp; &quot;Peak&quot;`);
    expect(enriched).toContain(`<line x1="200.0" y1="50.0" x2="300.0" y2="100.0"`);
    expect(enriched).toContain(`<circle cx="300.0" cy="100.0" r="3"`);
    expect(enriched).toContain(THEME.accent);
    expect(enriched.endsWith("</svg>")).toBe(true);
  });

  it("returns original SVG when annotations are empty or closing tag is missing", () => {
    const base = `<svg viewBox="0 0 100 100"></svg>`;
    expect(injectAnnotationsIntoSvg(base, [], THEME)).toBe(base);
    expect(injectAnnotationsIntoSvg(`<svg>`, [{ id: "a", text: "x", x: 0.5, y: 0.5 }], THEME)).toBe(`<svg>`);
  });

  it("wraps canvas snapshot data URL as visual SVG with annotations", () => {
    const svg = wrapSnapshotAsVisualSvg(
      "data:image/png;base64,AAA&BBB",
      0,
      320,
      [{ id: "n1", text: "Note '1'", x: 0.2, y: 0.8, tone: "warn" }],
      THEME,
    );
    expect(svg).toContain(`viewBox="0 0 1 320"`);
    expect(svg).toContain(`href="data:image/png;base64,AAA&amp;BBB"`);
    expect(svg).toContain(`Note &apos;1&apos;`);
    expect(svg).toContain(THEME.warn);
  });
});

describe("Wave 4C — regularized forecasting (3.16)", () => {
  it("fails on weekday-only series without regularization and succeeds with daily/weekly", () => {
    // 10 weekdays across two weeks (skips Sat/Sun)
    const rows: unknown[][] = [
      ["2025-01-06", 10],
      ["2025-01-07", 12],
      ["2025-01-08", 14],
      ["2025-01-09", 16],
      ["2025-01-10", 18],
      ["2025-01-13", 24],
      ["2025-01-14", 26],
      ["2025-01-15", 28],
      ["2025-01-16", 30],
      ["2025-01-17", 32],
    ];
    const cols = ["date", "value"];

    const raw = chartForecast(rows, cols, "date", "value", "mean", 3, "line", 7, true, "none");
    expect(raw.forecast).toBeNull();
    expect(raw.reason).toMatch(/irregular/i);

    const daily = chartForecast(rows, cols, "date", "value", "mean", 3, "line", 7, true, "daily");
    expect(daily.reason).toBeNull();
    expect(daily.forecast).not.toBeNull();
    expect(daily.points.length).toBe(12); // Jan 6..Jan 17 inclusive
    // Saturday Jan 11 interpolated between 18 (Fri) and 24 (Mon) -> 20
    expect(daily.points[5]!.y).toBeCloseTo(20, 6);
    expect(daily.points[6]!.y).toBeCloseTo(22, 6);

    // 8 weekly observations with a skipped week
    const weeklyRows: unknown[][] = [
      ["2025-01-06", 10],
      ["2025-01-13", 12],
      ["2025-01-20", 14],
      // skip 2025-01-27
      ["2025-02-03", 18],
      ["2025-02-10", 20],
      ["2025-02-17", 22],
      ["2025-02-24", 24],
      ["2025-03-03", 26],
    ];
    const weekly = chartForecast(weeklyRows, cols, "date", "value", "mean", 2, "line", 4, true, "weekly");
    expect(weekly.reason).toBeNull();
    expect(weekly.forecast).not.toBeNull();
    expect(weekly.points.length).toBe(9);
    expect(weekly.points[3]!.y).toBeCloseTo(16, 6);
  });
});

describe("Wave 4C — chartLink chartAnomaly roundtrip (3.15)", () => {
  const rec: ChartRecommendation = {
    id: "rec-1",
    kind: "bar",
    title: "Sales by day",
    subtitle: "",
    xField: "day",
    yField: "sales",
    colorField: null,
    score: 0.9,
    spec: {},
  };

  it("encodes and decodes valid chartAnomaly config", () => {
    const scope = JSON.stringify([rec.id, rec.kind]);
    const link = chartLinkFromState({
      selectedFile: { path: "stream://wiki", name: "wiki" },
      activeChart: rec,
      smartResults: {
        chartAnomaly: {
          scope,
          enabled: true,
          method: "mad",
          threshold: 3.5,
          window: 10,
          field: "sales",
        },
      },
    });
    expect(link?.analysis?.chartAnomaly).toEqual({
      scope,
      enabled: true,
      method: "mad",
      threshold: 3.5,
      window: 10,
      field: "sales",
    });

    const decoded = decodeChartLink(encodeChartLink(link!));
    expect(decoded?.analysis?.chartAnomaly).toEqual({
      scope,
      enabled: true,
      method: "mad",
      threshold: 3.5,
      window: 10,
      field: "sales",
    });
  });

  it("drops chartAnomaly when scope mismatches or fields are invalid", () => {
    const wrongScope = chartLinkFromState({
      selectedFile: { path: "stream://wiki", name: "wiki" },
      activeChart: rec,
      smartResults: {
        chartAnomaly: {
          scope: JSON.stringify(["other", "line"]),
          enabled: true,
          method: "iqr",
          threshold: 2,
          window: 10,
        },
      },
    });
    expect(wrongScope?.analysis?.chartAnomaly).toBeUndefined();

    const base = chartLinkFromState({
      selectedFile: { path: "stream://wiki", name: "wiki" },
      activeChart: rec,
    })!;
    const badEncoded = encodeChartLink({
      ...base,
      analysis: {
        chartAnomaly: {
          scope: "x",
          enabled: true,
          method: "bogus" as "mad",
          threshold: 99,
          window: 2,
        },
      },
    });
    expect(decodeChartLink(badEncoded)?.analysis?.chartAnomaly).toBeUndefined();
  });
});

describe("Wave 4C — composite reel export guard (2.17)", () => {
  it("returns null safely when MediaRecorder / DOM canvas are unavailable", async () => {
    const res = await recordCompositeReel([], { durationMs: 500 });
    expect(res).toBeNull();
  });
});
