import { describe, it, expect } from "vitest";
import {
  estimateSampleBytes,
  estimateSampleCells,
  shouldEvictWebSample,
  trimWebFileCacheToBudget,
} from "../webMemoryBudget";

describe("webMemoryBudget", () => {
  it("estimates cells and bytes", () => {
    const sample = {
      columns: ["a", "b"],
      types: ["VARCHAR", "INTEGER"],
      rows: [["x", 1]],
      total_rows: 1,
    };
    expect(estimateSampleCells(sample)).toBe(2);
    expect(estimateSampleBytes(sample)).toBeGreaterThan(0);
  });

  it("trims inactive cache entries when over budget", () => {
    const big = (n: number) => ({
      columns: ["a", "b"],
      types: ["INTEGER", "INTEGER"],
      rows: Array.from({ length: n }, (_, i) => [i, i + 1]),
      total_rows: n,
    });
    const cache = {
      "web://active.csv": { stats: [], sample: big(800_000) },
      "web://old1.csv": { stats: [], sample: big(800_000) },
      "web://old2.csv": { stats: [], sample: big(800_000) },
    };
    const trimmed = trimWebFileCacheToBudget(cache, "web://active.csv");
    expect(trimmed["web://active.csv"]).toBeDefined();
    expect(Object.keys(trimmed).length).toBeLessThan(3);
  });

  it("never evicts active path", () => {
    expect(
      shouldEvictWebSample({
        path: "web://a",
        activePath: "web://a",
        cells: 9_999_999,
        bytes: 99_999_999,
      }),
    ).toBe(false);
  });
});
