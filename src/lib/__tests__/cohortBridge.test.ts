import { describe, expect, it } from "vitest";
import {
  explorerFiltersToDiveFilters,
  metricFiltersToExplorerFilters,
  parseVernacularTableFilter,
  parseVernacularTimeWindow,
} from "../cohortBridge";

describe("cohortBridge", () => {
  it("maps explorer filters to dive filters", () => {
    const f = explorerFiltersToDiveFilters({ state: ">= 10", city: "like %bos%" }, ["state", "city"]);
    expect(f).toEqual([
      { column: "state", op: ">=", values: ["10"] },
      { column: "city", op: "like", values: ["%bos%"] },
    ]);
  });

  it("round-trips metric filters to explorer strings", () => {
    expect(
      metricFiltersToExplorerFilters([
        { column: "x", op: "not-null", value: "" },
        { column: "y", op: "like", value: "foo" },
      ]),
    ).toEqual({ x: "not null", y: "like foo" });
  });

  it("parses vernacular where/since", () => {
    expect(parseVernacularTableFilter("where state is CA", ["state", "city"])).toEqual({ state: "CA" });
    expect(parseVernacularTimeWindow("show me trends since last 7 days")).toBe("7d");
  });
});