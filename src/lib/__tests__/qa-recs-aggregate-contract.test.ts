/**
 * QA (Chart recommendations lane): the Canvas painter aggregates with
 * `rec.yAggregate ?? defaultYAggregate(kind)` (sum for area / pie), so a rec
 * whose Vega spec says "mean" must carry that aggregate, and part-of-whole recs
 * must not sum rates.
 */
import { describe, expect, it } from "vitest";
import { recommend } from "../recommendations";
import { defaultYAggregate } from "../chartSupport";
import type { ColumnInfo } from "../queryTypes";

const C = (
  name: string,
  data_type: string,
  distinct_count: number,
  min: string | null = null,
  max: string | null = null,
): ColumnInfo => ({ name, data_type, distinct_count, min_value: min, max_value: max, null_count: 0 });

const cols: ColumnInfo[] = [
  C("date", "DATE", 300, "2024-01-01", "2024-12-31"),
  C("unemployment_rate", "DOUBLE", 400, "2.1", "14.7"),
  C("sales", "DOUBLE", 900, "0", "50000"),
  C("region", "VARCHAR", 5),
];

function specYAggregate(spec: object, channel: "y" | "theta"): string | undefined {
  const enc = (spec as { encoding?: Record<string, { aggregate?: string }> }).encoding;
  return enc?.[channel]?.aggregate;
}

describe("recommendSeeded aggregate contract", () => {
  it("area recs paint with the same aggregate their spec declares", () => {
    const areas = recommend(cols, null, "econ.csv", null).filter(
      (r) => r.kind === "area" && r.id.startsWith("area-"),
    );
    expect(areas.length).toBeGreaterThan(0);
    for (const r of areas) {
      const declared = specYAggregate(r.spec, "y");
      if (!declared) continue;
      expect(r.yAggregate ?? defaultYAggregate(r.kind)).toBe(declared);
    }
    const rateArea = areas.find((r) => r.yField === "unemployment_rate");
    expect(rateArea).toBeDefined();
    expect(rateArea!.yAggregate ?? defaultYAggregate("area")).toBe("mean");
  });

  it("pie recs never sum a rate column into shares", () => {
    const rateFirst: ColumnInfo[] = [
      C("unemployment_rate", "DOUBLE", 400, "2.1", "14.7"),
      C("region", "VARCHAR", 5),
    ];
    const pies = recommend(rateFirst, null, "rates.csv", null).filter((r) => r.kind === "pie");
    expect(pies.length).toBeGreaterThan(0);
    for (const p of pies) {
      const agg = p.yField ? (p.yAggregate ?? defaultYAggregate("pie")) : "count";
      expect(p.yField === "unemployment_rate" && agg === "sum").toBe(false);
    }
  });
});
