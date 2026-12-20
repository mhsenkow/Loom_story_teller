import { describe, expect, it } from "vitest";
import { applyPrepSteps, inferColumnType } from "../dataPrep";
import type { QueryResult } from "../queryTypes";

const sample: QueryResult = {
  columns: ["city", "amount", "flag"],
  types: ["VARCHAR", "VARCHAR", "VARCHAR"],
  rows: [
    ["NYC", "10.5", "true"],
    ["LA", null, "false"],
    ["NYC", "10.5", "true"],
  ],
  total_rows: 3,
};

describe("dataPrep", () => {
  it("infers accurate column types from evaluated values", () => {
    expect(inferColumnType([1, 2, null, 3])).toBe("INTEGER");
    expect(inferColumnType([1, 2.5, null])).toBe("DOUBLE");
    expect(inferColumnType([true, false, null])).toBe("BOOLEAN");
    expect(inferColumnType(["2024-01-15", "2024-01-16T08:30:00Z"])).toBe("TIMESTAMP");
    expect(inferColumnType(["high", "low"])).toBe("VARCHAR");
    expect(inferColumnType([null, ""])).toBe("VARCHAR");
  });

  it("applies rename, cast, fillNull, dedupe, calc (string type!), and drop", () => {
    const res = applyPrepSteps(sample, [
      { kind: "rename", from: "amount", to: "price" },
      { kind: "cast", column: "price", toType: "DOUBLE" },
      { kind: "fillNull", column: "price", value: "0" },
      { kind: "dedupe" },
      { kind: "calc", name: "tier", expr: "CASE WHEN price > 5 THEN 'high' ELSE 'low' END" },
      { kind: "drop", column: "flag" },
    ]);
    expect(res.errors).toEqual([]);
    expect(res.sample.columns).toEqual(["city", "price", "tier"]);
    expect(res.sample.types).toEqual(["VARCHAR", "DOUBLE", "VARCHAR"]);
    expect(res.sample.rows).toEqual([
      ["NYC", 10.5, "high"],
      ["LA", 0, "low"],
    ]);
  });
});
