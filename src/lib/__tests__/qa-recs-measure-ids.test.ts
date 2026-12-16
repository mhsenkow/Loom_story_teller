/**
 * QA (Chart recommendations lane): identifier columns are numeric but never
 * measures, whatever their casing (CSV headers are often CamelCase or spaced).
 */
import { describe, expect, it } from "vitest";
import { isMeasureColumn, recommend } from "../recommendations";
import type { ColumnInfo } from "../queryTypes";

const N = (name: string, distinct = 500): ColumnInfo => ({
  name,
  data_type: "BIGINT",
  null_count: 0,
  distinct_count: distinct,
  min_value: "1",
  max_value: "99999",
});

describe("isMeasureColumn identifier names", () => {
  it.each(["CustomerID", "OrderId", "Customer ID", "zipCode", "Zip Code", "PostalCode", "StoreKey", "SalesRank", "DisasterNumber", "Case No"])(
    "%s is not a measure",
    (name) => {
      expect(isMeasureColumn(N(name))).toBe(false);
    },
  );

  it.each(["Sales", "UnitPrice", "NumberOfEmployees", "Quantity", "TotalCost", "Idle Minutes", "Keynote Views"])(
    "%s stays a measure",
    (name) => {
      expect(isMeasureColumn(N(name))).toBe(true);
    },
  );

  it("does not sum CustomerID by region in recommend()", () => {
    const cols: ColumnInfo[] = [
      N("CustomerID", 1000),
      N("Sales", 900),
      { name: "Region", data_type: "VARCHAR", null_count: 0, distinct_count: 5, min_value: null, max_value: null },
    ];
    const recs = recommend(cols, null, "orders.csv", null);
    expect(recs.length).toBeGreaterThan(0);
    // dataCube's Y is a binned dimension, not a measure (its id filter lives in dataCubeSchema).
    for (const r of recs.filter((x) => x.kind !== "dataCube")) {
      expect([r.yField, r.sizeField, r.y2Field], `${r.kind} ${r.id}`).not.toContain("CustomerID");
    }
  });
});
