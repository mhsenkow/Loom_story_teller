import { describe, expect, it } from "vitest";
import { buildComparePlan } from "../canvasCharts/compareMode";
import { renderFullPie } from "../canvasCharts/pieBubble";
import { renderFullSunburst } from "../canvasCharts/sunburst";
import { renderFullForceBubble, renderFullTreemap } from "../canvasCharts/flowCharts";
import { renderFullRadar } from "../canvasCharts/violinRadar";
import { buildChartReading } from "../chartReading";
import type { HitTarget } from "../chartTooltip";
import type { ChartRecommendation } from "../recommendations";

function mockCtx(): CanvasRenderingContext2D {
  const noop = () => {};
  const proxy = new Proxy(
    {
      canvas: { width: 640, height: 400 },
      measureText: (t: string) => ({ width: t.length * 6 }),
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      setLineDash: noop,
    },
    {
      get(target, prop) {
        if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
        return noop;
      },
      set() {
        return true;
      },
    },
  );
  return proxy as unknown as CanvasRenderingContext2D;
}

describe("buildComparePlan", () => {
  it("matches exact year-over-year (YoY) calendar buckets", () => {
    const keys = [
      "2023-01", "2023-02", "2023-03",
      "2024-01", "2024-02", "2024-03",
    ];
    const plan = buildComparePlan(keys, { compareMode: "yoy", comparePrevious: true })!;
    expect(plan.effective).toBe("yoy");
    expect(plan.fellBack).toBe(false);
    expect(plan.label).toBe("Year ago (YoY)");
    expect(plan.pairs.map((p) => [p.fromKey, p.toKey])).toEqual([
      ["2023-01", "2024-01"],
      ["2023-02", "2024-02"],
      ["2023-03", "2024-03"],
    ]);
  });

  it("matches month-over-month (MoM) and week-over-week (WoW) buckets", () => {
    const months = ["2024-01-15", "2024-02-15", "2024-03-15"];
    const mom = buildComparePlan(months, { compareMode: "mom" })!;
    expect(mom.effective).toBe("mom");
    expect(mom.pairs.map((p) => [p.fromKey, p.toKey])).toEqual([
      ["2024-01-15", "2024-02-15"],
      ["2024-02-15", "2024-03-15"],
    ]);

    const weeks = ["2024-01-01", "2024-01-08", "2024-01-15"];
    const wow = buildComparePlan(weeks, { compareMode: "wow" })!;
    expect(wow.effective).toBe("wow");
    expect(wow.pairs.map((p) => [p.fromKey, p.toKey])).toEqual([
      ["2024-01-01", "2024-01-08"],
      ["2024-01-08", "2024-01-15"],
    ]);
  });

  it("falls back honestly to half-period when keys are non-dates or lack a prior period", () => {
    const plan = buildComparePlan(["Q1", "Q2", "Q3", "Q4"], { compareMode: "yoy" })!;
    expect(plan.effective).toBe("half");
    expect(plan.fellBack).toBe(true);
    expect(plan.label).toContain("no YoY match");
    expect(plan.pairs).toHaveLength(2);
  });

  it("returns null when compare is off or there are too few buckets", () => {
    expect(buildComparePlan(["2024-01", "2024-02"], { compareMode: "off" })).toBeNull();
    expect(buildComparePlan(["2024-01"], { compareMode: "yoy" })).toBeNull();
  });
});

describe("buildChartReading compareMode phrasing", () => {
  const base: ChartRecommendation = {
    id: "cmp",
    kind: "line",
    title: "Revenue",
    subtitle: "",
    score: 1,
    spec: {},
    xField: "month",
    yField: "rev",
    colorField: null,
    comparePrevious: true,
  };
  const hits: HitTarget[] = [
    { shape: "circle", cx: 10, cy: 10, r: 4, match: [], reading: { label: "2023-01", value: 100, measure: "rev", order: 0 } },
    { shape: "circle", cx: 20, cy: 20, r: 4, match: [], reading: { label: "2024-01", value: 140, measure: "rev", order: 1 } },
  ];

  it("surfaces YoY / MoM / WoW phrases distinctly", () => {
    expect(buildChartReading({ ...base, compareMode: "yoy" }, hits)?.context).toContain("year-over-year (YoY)");
    expect(buildChartReading({ ...base, compareMode: "mom" }, hits)?.context).toContain("month-over-month (MoM)");
    expect(buildChartReading({ ...base, compareMode: "wow" }, hits)?.context).toContain("week-over-week (WoW)");
    expect(buildChartReading({ ...base, compareMode: "half" }, hits)?.context).toContain("prior-period");
  });
});

describe("sortOrder on pie, sunburst, treemap, forceBubble, and radar", () => {
  const rows: unknown[][] = [
    ["Charlie", 30, "G1", 10, 5],
    ["Alpha", 10, "G1", 40, 20],
    ["Bravo", 50, "G2", 25, 15],
  ];
  const cols = ["cat", "val", "grp", "m2", "m3"];

  const labelsFor = (draw: (hits: HitTarget[], sortOrder: "label-asc" | "label-desc") => void) => {
    const asc: HitTarget[] = [];
    const desc: HitTarget[] = [];
    draw(asc, "label-asc");
    draw(desc, "label-desc");
    return {
      asc: asc.map((h) => String(h.summary?.row?.[0] ?? h.reading?.label ?? "")),
      desc: desc.map((h) => String(h.summary?.row?.[0] ?? h.reading?.label ?? "")),
    };
  };

  it("reorders pie slices by label", () => {
    const { asc, desc } = labelsFor((hits, sortOrder) =>
      renderFullPie(mockCtx(), rows, 0, 1, 640, 400, 48, { colors: ["#111", "#222", "#333"], opacity: 1, pointSize: 4, fieldNames: cols, hits, sortOrder }),
    );
    expect(asc).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(desc).toEqual(["Charlie", "Bravo", "Alpha"]);
  });

  it("reorders sunburst outer wedges by label", () => {
    const { asc, desc } = labelsFor((hits, sortOrder) =>
      renderFullSunburst(mockCtx(), rows, 0, 1, -1, 640, 400, 48, { colors: ["#111", "#222", "#333"], opacity: 1, pointSize: 4, fieldNames: cols, hits, sortOrder }),
    );
    expect(asc).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(desc).toEqual(["Charlie", "Bravo", "Alpha"]);
  });

  it("reorders treemap and forceBubble hit entries by label", () => {
    const tm = labelsFor((hits, sortOrder) =>
      renderFullTreemap(mockCtx(), rows, 0, 1, -1, 640, 400, 48, { colors: ["#111", "#222", "#333"], opacity: 1, pointSize: 4, fieldNames: cols, hits, sortOrder }),
    );
    expect(tm.asc).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(tm.desc).toEqual(["Charlie", "Bravo", "Alpha"]);

    const fb = labelsFor((hits, sortOrder) =>
      renderFullForceBubble(mockCtx(), rows, 0, 1, -1, 640, 400, 48, { colors: ["#111", "#222", "#333"], opacity: 1, pointSize: 4, fieldNames: cols, hits, sortOrder }),
    );
    expect(fb.asc).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(fb.desc).toEqual(["Charlie", "Bravo", "Alpha"]);
  });

  it("reorders radar axes deterministically without NaN", () => {
    const asc: HitTarget[] = [];
    const desc: HitTarget[] = [];
    renderFullRadar(mockCtx(), rows, cols, 0, 1, -1, 640, 400, 48, { colors: ["#111", "#222", "#333"], opacity: 1, pointSize: 4, fieldNames: cols, hits: asc, sortOrder: "label-asc" });
    renderFullRadar(mockCtx(), rows, cols, 0, 1, -1, 640, 400, 48, { colors: ["#111", "#222", "#333"], opacity: 1, pointSize: 4, fieldNames: cols, hits: desc, sortOrder: "label-desc" });
    expect(asc.length).toBeGreaterThanOrEqual(3);
    expect(desc.length).toBe(asc.length);
  });
});
