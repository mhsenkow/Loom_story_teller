import { describe, expect, it } from "vitest";
import { buildChartReading } from "../chartReading";
import { X_LINK_WEIGHT, xShareHref } from "../socialExport";
import type { HitTarget } from "../chartTooltip";

function mkHit(label: string, value: number, measure = "val", extra?: { series?: string; order?: number }): HitTarget {
  return {
    shape: "rect",
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    match: [],
    reading: { label, value, measure, ...extra },
  };
}

describe("Wave 4B At-a-glance readings & social share", () => {
  it("supports extended chart kinds (lollipop, pareto, funnel, treemap, heatmap, waterfall)", () => {
    const base = { id: "c", title: "T", subtitle: "", score: 1, spec: {}, xField: "k", yField: "v", colorField: null };
    const hits = [mkHit("A", 50), mkHit("B", 30), mkHit("C", 15), mkHit("D", 5)];

    for (const kind of ["lollipop", "pareto", "treemap", "heatmap", "pyramid", "dataCube", "dumbbell"] as const) {
      const r = buildChartReading({ ...base, kind }, hits);
      expect(r, `kind=${kind}`).not.toBeNull();
    }

    const barReading = buildChartReading({ ...base, kind: "bar" }, hits)!;
    expect(barReading.facts.some((f) => f.title === "Top-3 share" && f.value === "95%")).toBe(true);

    const wf = buildChartReading({ ...base, kind: "waterfall" }, [mkHit("Start", 100), mkHit("Drop", -30)])!;
    expect(wf.headline).toMatch(/Net change.*70/);

    const funnel = buildChartReading({ ...base, kind: "funnel" }, [mkHit("Visit", 200), mkHit("Buy", 50)])!;
    expect(funnel.headline).toMatch(/25% retained/);
  });

  it("summarizes faceted charts and comparison overlays", () => {
    const base = { id: "c", title: "T", subtitle: "", score: 1, spec: {}, xField: "k", yField: "v", colorField: null };
    const faceted = buildChartReading(
      { ...base, kind: "bar", rowField: "region" },
      [
        mkHit("Q1", 120, "sales", { series: "North" }),
        mkHit("Q1", 40, "sales", { series: "South" }),
      ],
    )!;
    expect(faceted.headline).toMatch(/North leads facets/);
    expect(faceted.facts.some((f) => f.title.includes("Top facet"))).toBe(true);

    const cmp = buildChartReading(
      { ...base, kind: "line", comparePrevious: true },
      [
        mkHit("Jan", 10, "sales", { order: 1 }),
        mkHit("Feb", 20, "sales", { order: 2 }),
      ],
    )!;
    expect(cmp.context).toMatch(/prior-period/i);
  });

  it("uses X_LINK_WEIGHT (23) when clipping X share composer captions", () => {
    expect(X_LINK_WEIGHT).toBe(23);
    const href = xShareHref("Check out this chart", "https://loom.ibm.io/plot/a-very-long-slug/" + "a".repeat(32));
    expect(href).toContain("https%3A%2F%2Floom.ibm.io%2Fplot%2F");
  });
});
