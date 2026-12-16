// QA (discover lane): every rejection in qualifyDiscoverChart must be counted in the funnel.
import { describe, expect, it } from "vitest";
import { qualifyDiscoverChart } from "../discoverChartQuality";
import type { ChartRecommendation } from "../recs/types";

const chart = (over: Partial<ChartRecommendation>): ChartRecommendation =>
  ({ id: "c", kind: "line", xField: "ts", yField: "magnitude", title: "T", subtitle: "", score: 50, ...over }) as ChartRecommendation;

describe("qualifyDiscoverChart drop accounting", () => {
  it("records a reason when unlike units share a dual-measure chart", () => {
    const drops: Record<string, number> = {};
    expect(qualifyDiscoverChart("usgs", chart({ kind: "dumbbell", xField: "place", sizeField: "depth" }), drops)).toBeNull();
    expect(Object.values(drops).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it("records a reason when unlike units share a y / y2 axis", () => {
    const drops: Record<string, number> = {};
    expect(qualifyDiscoverChart("usgs", chart({ y2Field: "depth" }), drops)).toBeNull();
    expect(Object.values(drops).reduce((a, b) => a + b, 0)).toBe(1);
  });
});
