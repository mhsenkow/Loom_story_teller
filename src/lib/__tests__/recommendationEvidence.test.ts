import { describe, expect, it } from "vitest";
import { getDataBackedRecommendationReason } from "../recommendationEvidence";
import type { ChartRecommendation } from "../recommendations";

describe("recommendationEvidence", () => {
  it("appends row count and correlation for scatter", () => {
    const rec: ChartRecommendation = {
      id: "s1",
      kind: "scatter",
      title: "A vs B",
      subtitle: "test",
      score: 80,
      spec: {},
      xField: "x",
      yField: "y",
      colorField: null,
    };
    const sample = {
      columns: ["x", "y"],
      types: ["DOUBLE", "DOUBLE"],
      rows: Array.from({ length: 20 }, (_, i) => [i, i * 2]),
      total_rows: 20,
    };
    const reason = getDataBackedRecommendationReason(rec, sample, []);
    expect(reason).toMatch(/20 rows/);
    expect(reason).toMatch(/r/i);
  });
});