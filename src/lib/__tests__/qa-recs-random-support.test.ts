/**
 * QA (Chart recommendations lane): when chartKindDataSupport says a kind works
 * for a schema, getRandomEncoding must return an encoding every time (the chart
 * type switch and Random button rely on it), not just on lucky draws.
 */
import { describe, expect, it } from "vitest";
import { chartKindDataSupport, getRandomEncoding } from "../recommendations";
import type { ColumnInfo } from "../queryTypes";

const C = (
  name: string,
  data_type: string,
  distinct_count: number,
  min: string | null = null,
  max: string | null = null,
): ColumnInfo => ({ name, data_type, distinct_count, min_value: min, max_value: max, null_count: 0 });

describe("getRandomEncoding honours chartKindDataSupport", () => {
  it("heatmap: two measures + only one small category still gets a density encoding", () => {
    const cols = [
      C("state", "VARCHAR", 50),
      C("pop", "BIGINT", 900, "1", "999999"),
      C("kind", "VARCHAR", 4),
      C("lat", "DOUBLE", 900, "-60", "60"),
      C("lon", "DOUBLE", 900, "-170", "170"),
    ];
    expect(chartKindDataSupport(cols, "heatmap").ok).toBe(true);
    for (let i = 0; i < 60; i++) {
      const enc = getRandomEncoding(cols, "heatmap");
      expect(enc).not.toBeNull();
      expect(cols.map((c) => c.name)).toContain(enc!.xField);
    }
  });

  it.each(["line", "area"] as const)("%s: a table with no time column uses a text X", (kind) => {
    const cols = [C("product", "VARCHAR", 12), C("sales", "DOUBLE", 500, "0", "900")];
    expect(chartKindDataSupport(cols, kind).ok).toBe(true);
    for (let i = 0; i < 30; i++) {
      const enc = getRandomEncoding(cols, kind);
      expect(enc).not.toBeNull();
      expect(enc!.xField).toBe("product");
      expect(enc!.yField).toBe("sales");
    }
  });
});
