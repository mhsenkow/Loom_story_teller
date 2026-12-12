import { describe, expect, it } from "vitest";
import { describeViewCohort, resetViewCohortPatch } from "../viewCohort";
import { buildViewCohortSql } from "../viewCohortSql";

describe("describeViewCohort", () => {
  it("summarizes an empty cohort", () => {
    const d = describeViewCohort({
      tableColumnFilters: {},
      tableFilterRowIndices: null,
      tableSortColumn: null,
      tableSortDir: null,
      selectedRowIndices: [],
      viewTimeWindow: "all",
      viewTimeField: null,
      lockedColorField: null,
    });
    expect(d.active).toBe(false);
    expect(d.summary).toBe("Full sample");
  });

  it("lists brush, filter, sort, and time", () => {
    const d = describeViewCohort({
      tableColumnFilters: { site: "will" },
      tableFilterRowIndices: [1, 2, 3],
      tableSortColumn: "cfs",
      tableSortDir: "desc",
      selectedRowIndices: [1],
      viewTimeWindow: "7d",
      viewTimeField: "ts",
      lockedColorField: "site",
    });
    expect(d.active).toBe(true);
    expect(d.summary).toMatch(/brushed/);
    expect(d.summary).toMatch(/filter/);
    expect(d.summary).toMatch(/sort/);
    expect(d.summary).toMatch(/7d/);
    expect(d.summary).toMatch(/color locked/);
  });
});

describe("buildViewCohortSql", () => {
  it("maps filters and sort to a SELECT", () => {
    const sql = buildViewCohortSql({
      table: "loom_active",
      columnStats: [
        { name: "state", data_type: "VARCHAR", null_count: 0, distinct_count: 1, min_value: null, max_value: null },
        { name: "score", data_type: "DOUBLE", null_count: 0, distinct_count: 1, min_value: "0", max_value: "10" },
      ],
      tableColumnFilters: { state: "CA", score: "> 5" },
      tableSortColumn: "score",
      tableSortDir: "desc",
      limit: 100,
    });
    expect(sql).toContain("FROM loom_active");
    expect(sql).toContain("state");
    expect(sql).toContain("> 5");
    expect(sql).toContain("ORDER BY");
    expect(sql).toContain("LIMIT 100");
  });
});

describe("resetViewCohortPatch", () => {
  it("clears filters without inventing a color lock", () => {
    const p = resetViewCohortPatch();
    expect(p.tableColumnFilters).toEqual({});
    expect(p.tableFilterRowIndices).toBeNull();
    expect(p.viewTimeWindow).toBe("all");
    expect(p.selectedRowIndices).toEqual([]);
  });
});
