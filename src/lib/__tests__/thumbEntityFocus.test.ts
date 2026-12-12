import { describe, expect, it } from "vitest";
import { discoverEntityField, thumbLeaderEntity } from "../thumbEntityFocus";
import type { ChartRecommendation } from "../recs/types";

describe("thumbEntityFocus", () => {
  it("picks the identity field and leading entity by measure", () => {
    const rec = {
      id: "t",
      kind: "scatter",
      title: "t",
      subtitle: "",
      score: 1,
      spec: {},
      xField: "x",
      yField: "y",
      colorField: null,
      tooltipKeyField: "name",
    } satisfies ChartRecommendation;
    expect(discoverEntityField(rec)).toBe("name");
    const leader = thumbLeaderEntity(rec, ["name", "x", "y"], [
      ["A", 1, 10],
      ["B", 2, 50],
      ["A", 3, 5],
    ]);
    expect(leader).toBe("B");
  });
});