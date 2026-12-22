import { describe, expect, it } from "vitest";
import { buildChartReading } from "../chartReading";
import { buildStageChromeLayout, computeStageLayout } from "@/components/chartView/stageLayout";
import type { ChartRecommendation } from "../recommendations";
import type { HitTarget } from "../chartTooltip";

const rec = (kind: string, extra: Record<string, unknown> = {}) =>
  ({
    id: `test-${kind}`,
    kind,
    title: "Test",
    subtitle: "",
    score: 1,
    xField: "x",
    yField: "y",
    colorField: null,
    spec: {},
    ...extra,
  }) as ChartRecommendation;

const hit = (label: string, value: number, order?: number, series?: string, measure = "Value"): HitTarget => ({
  shape: "circle",
  cx: 0,
  cy: 0,
  r: 4,
  match: [[0, label]],
  reading: { label, value, order, series, measure },
  summary: { columns: ["x", measure], row: [label, value] },
});

const assertCleanReading = (reading: ReturnType<typeof buildChartReading>) => {
  expect(reading).not.toBeNull();
  const r = reading!;
  for (const text of [r.headline, r.context, r.guide]) {
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toMatch(/\bNaN\b|\bundefined\b|\bInfinity\b/);
  }
  for (const f of r.facts) {
    expect(f.title.trim().length).toBeGreaterThan(0);
    expect(f.label.trim().length).toBeGreaterThan(0);
    expect(f.value.trim().length).toBeGreaterThan(0);
    expect(f.value).not.toMatch(/\bNaN\b|\bundefined\b|\bInfinity\b/);
  }
};

describe("buildChartReading — added chart kinds", () => {
  const newKinds = [
    "candlestick",
    "bullet",
    "gantt",
    "alluvial",
    "chord",
    "wordCloud",
    "radar",
    "bump",
    "calendar",
    "calendarRose",
    "rose",
    "windRose",
  ];

  it("produces clean readings for every newly supported chart kind", () => {
    for (const kind of newKinds) {
      const reading = buildChartReading(rec(kind), [
        hit("Alpha", 42, 0, kind === "bump" ? "Alpha" : undefined, "Score"),
        hit("Beta", 18, 1, kind === "bump" ? "Beta" : undefined, "Score"),
        hit("Gamma", 60, 2, kind === "bump" ? "Gamma" : undefined, "Score"),
      ]);
      assertCleanReading(reading);
    }
  });

  it("handles share phrasing on alluvial, chord, wordCloud, and windRose", () => {
    expect(buildChartReading(rec("alluvial"), [hit("A→B", 75), hit("C→D", 25)])!.headline).toContain("75%");
    expect(buildChartReading(rec("chord"), [hit("NY–LA", 60), hit("NY–SF", 40)])!.headline).toContain("60%");
    expect(buildChartReading(rec("wordCloud"), [hit("climate", 80), hit("energy", 20)])!.headline).toContain("80%");
    expect(buildChartReading(rec("windRose"), [hit("N", 50), hit("S", 50)])!.headline).toContain("All 2 directions have the same value");
  });

  it("handles bump multi-series aligned endpoints and delta mode phrasing", () => {
    const reading = buildChartReading(rec("bump", { bumpMode: "delta" }), [
      hit("Q1", 1, 0, "A"),
      hit("Q2", 4, 1, "A"),
      hit("Q1", 3, 0, "B"),
      hit("Q2", 2, 1, "B"),
    ]);
    assertCleanReading(reading);
    expect(reading!.headline).toContain("rank shift");
  });

  it("handles degenerate zero, single-row, and blank-label inputs safely", () => {
    for (const kind of newKinds) {
      assertCleanReading(buildChartReading(rec(kind), [hit("", 0, 0)]));
      assertCleanReading(buildChartReading(rec(kind), [hit("Only", 12, 0)]));
    }
    expect(buildChartReading(rec("candlestick"), [])).toBeNull();
  });

  it("handles extreme finite values without NaN or Infinity", () => {
    const scatter = buildChartReading(rec("scatter"), [
      hit("a", 1e200, 1e200),
      hit("b", 2e200, 2e200),
      hit("c", 3e200, 3e200),
    ]);
    assertCleanReading(scatter);

    const line = buildChartReading(rec("line"), [
      hit("a", -1e308, 0),
      hit("b", 1e308, 1),
    ]);
    assertCleanReading(line);
  });

  it("handles large facet hit arrays without stack overflow", () => {
    const bigFacet: HitTarget[] = [];
    for (let i = 0; i < 20_000; i++) {
      bigFacet.push(hit(`p${i}`, i, i, i % 2 === 0 ? "East" : "West"));
    }
    assertCleanReading(buildChartReading(rec("bar", { rowField: "region" }), bigFacet));
  });

  it("falls back safely to numeric summary.row when reading is absent", () => {
    const summaryOnly: HitTarget = {
      shape: "rect",
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      match: [[0, "North"]],
      summary: { columns: ["Region", "Sales"], row: ["North", 99] },
    };
    assertCleanReading(buildChartReading(rec("bullet"), [summaryOnly]));
  });

  it("preserves single-facet and single-point comparePrevious null guards", () => {
    expect(buildChartReading(rec("bar", { rowField: "region" }), [hit("A", 5, 0, "East")])).toBeNull();
    expect(buildChartReading(rec("line", { comparePrevious: true }), [hit("A", 5, 0)])).toBeNull();
  });
});

describe("computeStageLayout — responsive aspect clamping", () => {
  const viewports = [
    { name: "zero", width: 0, heightFull: 0 },
    { name: "tiny phone", width: 200, heightFull: 120 },
    { name: "phone 320x240", width: 320, heightFull: 240 },
    { name: "phone 390x640", width: 390, heightFull: 640 },
    { name: "tablet 768x1024", width: 768, heightFull: 1024 },
    { name: "desktop 1440x900", width: 1440, heightFull: 900 },
    { name: "ultrawide 2560x1440", width: 2560, heightFull: 1440 },
    { name: "nan/negative", width: Number.NaN, heightFull: -50 },
  ];

  for (const vp of viewports) {
    it(`keeps plot bounds clamped and non-negative for ${vp.name}`, () => {
      for (const kind of ["bar", "line", "candlestick", "wordCloud", "radar"] as const) {
        const layout = computeStageLayout({
          kind,
          width: vp.width,
          heightFull: vp.heightFull,
          hasInfoBand: true,
          opts: {},
          visualOverrides: {},
          isCompact: vp.width < 640,
        });
        expect(layout.width).toBeGreaterThanOrEqual(0);
        expect(layout.heightFull).toBeGreaterThanOrEqual(0);
        expect(layout.height).toBeGreaterThanOrEqual(0);
        expect(layout.pad).toBeGreaterThanOrEqual(0);
        expect(layout.pad * 2).toBeLessThanOrEqual(Math.min(layout.width, layout.height) + 1);
        if (layout.plotBounds) {
          expect(layout.plotBounds.left).toBeGreaterThanOrEqual(0);
          expect(layout.plotBounds.top).toBeGreaterThanOrEqual(0);
          expect(layout.plotBounds.right).toBeGreaterThanOrEqual(layout.plotBounds.left);
          expect(layout.plotBounds.bottom).toBeGreaterThanOrEqual(layout.plotBounds.top);
          expect(layout.plotBounds.right).toBeLessThanOrEqual(layout.width);
          expect(layout.plotBounds.bottom).toBeLessThanOrEqual(layout.height);
        }
        const chrome = buildStageChromeLayout({
          width: layout.width,
          height: layout.height,
          pad: layout.pad,
          plotBounds: layout.plotBounds,
          useFacets: false,
          visualOverrides: {},
          legendRect: null,
        });
        expect(chrome.plot.w).toBeGreaterThanOrEqual(0);
        expect(chrome.plot.h).toBeGreaterThanOrEqual(0);
        expect(chrome.plotEdit!.w).toBeGreaterThanOrEqual(0);
        expect(chrome.plotEdit!.h).toBeGreaterThanOrEqual(0);
        expect(chrome.xAxis!.w).toBeGreaterThanOrEqual(0);
        expect(chrome.yAxis!.h).toBeGreaterThanOrEqual(0);
      }
    });
  }
});
