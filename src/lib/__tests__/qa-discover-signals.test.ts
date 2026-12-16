// QA (discover lane): the assessor memo must not reuse a verdict across charts that differ
// in fields the assessor actually reads (trail id / time field on trail maps).
import { describe, expect, it } from "vitest";
import { createDiscoverAssessor } from "../discoverSignals";
import type { ChartRecommendation } from "../recs/types";
import type { QueryResult } from "../queryTypes";

const rows: QueryResult["rows"] = [];
for (let p = 0; p < 3; p++)
  for (let t = 0; t < 5; t++)
    rows.push([
      `row-${p}-${t}`,
      `plane-${p}`,
      new Date(Date.UTC(2026, 0, 1, t)).toISOString(),
      `2026-01-0${(t % 2) + 1}`,
      -100 + p * 10 + t * 2,
      30 + p * 3 + t,
    ]);
const sample: QueryResult = {
  columns: ["row_id", "callsign", "ts", "day", "longitude", "latitude"],
  types: ["VARCHAR", "VARCHAR", "TIMESTAMP", "VARCHAR", "DOUBLE", "DOUBLE"],
  rows,
  total_rows: rows.length,
};
const trail = (trailId: string, timeField = "ts"): ChartRecommendation =>
  ({
    id: `trail-${trailId}-${timeField}`,
    kind: "globeTrail",
    xField: "longitude",
    yField: "latitude",
    trailId,
    timeField,
    colorField: undefined,
    title: "Trails",
    subtitle: "",
    score: 60,
  }) as unknown as ChartRecommendation;

describe("discover assessor memo", () => {
  it("re-assesses a trail map when only the trail id changes", () => {
    const fresh = createDiscoverAssessor([], sample, "opensky");
    const expected = fresh(trail("callsign"));
    expect(expected).not.toBeNull();
    const assess = createDiscoverAssessor([], sample, "opensky");
    expect(assess(trail("row_id"))).toBeNull();
    expect(assess(trail("callsign"))).toEqual(expected);
  });

  it("re-assesses a trail map when only the time field changes", () => {
    const assess = createDiscoverAssessor([], sample, "opensky");
    expect(assess(trail("callsign", "day"))).toBeNull();
    expect(assess(trail("callsign", "ts"))).not.toBeNull();
  });
});
