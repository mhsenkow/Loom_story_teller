import { describe, expect, it } from "vitest";
import { monitorDraftFromDive } from "../monitoring/fromDive";
import type { DiveQuery } from "../dive";

function baseQuery(overrides?: Partial<DiveQuery>): DiveQuery {
  return {
    timeColumn: "ts",
    range: "24h",
    bucket: "auto",
    filters: [],
    groupBy: [],
    metrics: [{ agg: "avg", column: "magnitude" }],
    compare: "none",
    limit: 10,
    orderBy: 0,
    view: "timeseries",
    ...overrides,
  };
}

describe("monitorDraftFromDive", () => {
  it("preserves p50 -> median, p95 -> p95, and distinct aggregates", () => {
    const p50 = monitorDraftFromDive(baseQuery({ metrics: [{ agg: "p50", column: "magnitude" }] }), "stream://usgs", null);
    expect("draft" in p50 && p50.draft.metric.agg).toBe("median");

    const p95 = monitorDraftFromDive(baseQuery({ metrics: [{ agg: "p95", column: "magnitude" }] }), "stream://usgs", null);
    expect("draft" in p95 && p95.draft.metric.agg).toBe("p95");

    const distinct = monitorDraftFromDive(baseQuery({ metrics: [{ agg: "distinct", column: "place" }] }), "stream://usgs", null);
    expect("draft" in distinct && distinct.draft.metric.agg).toBe("distinct");
  });

  it("translates Dive filters and warns on groupBy, derived columns, and unsupported percentiles", () => {
    const res = monitorDraftFromDive(
      baseQuery({
        metrics: [{ agg: "p99", column: "magnitude" }],
        filters: [
          { column: "place", op: "contains", values: ["Alaska"] },
          { column: "magnitude", op: ">=", values: ["3"] },
          { column: "custom_col", op: "=", values: ["x"] },
        ],
        groupBy: ["place"],
        derived: [{ name: "custom_col", expr: "lower(place)", enabled: true }],
      }),
      "stream://usgs",
      null,
      "Big Alaska quakes",
    );
    expect("draft" in res).toBe(true);
    if (!("draft" in res)) return;
    expect(res.draft.metric.agg).toBe("avg");
    expect(res.draft.metric.lookbackMinutes).toBe(1440);
    expect(res.draft.metric.filters).toEqual([
      { column: "place", op: "contains", value: "Alaska" },
      { column: "magnitude", op: ">=", value: "3" },
    ]);
    expect(res.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it("rejects non-feed paths", () => {
    const res = monitorDraftFromDive(baseQuery(), "web://upload.csv", null);
    expect("error" in res).toBe(true);
  });
});
