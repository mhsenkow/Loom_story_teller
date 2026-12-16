/**
 * QA (Chart recommendations lane): recommend() is seeded per schema so the
 * Suggestions rail and rec ids stay stable; odd / geo / GPU-scene encodings
 * must draw from the same seeded RNG. Odd charts must also type columns the
 * same way as the main recommender.
 */
import { describe, expect, it } from "vitest";
import { recommend } from "../recommendations";
import { getOddRandomEncoding, oddChartDataSupport, timeColsOf, numColsOf } from "../oddChartsRec";
import type { ColumnInfo } from "../queryTypes";

const C = (
  name: string,
  data_type: string,
  distinct_count: number,
  min: string | null = null,
  max: string | null = null,
): ColumnInfo => ({ name, data_type, distinct_count, min_value: min, max_value: max, null_count: 0 });

const cols: ColumnInfo[] = [
  C("state", "VARCHAR", 50),
  C("pop", "BIGINT", 900, "1", "999999"),
  C("income", "DOUBLE", 500, "0", "100"),
  C("score", "DOUBLE", 500, "0", "100"),
  C("date", "DATE", 300, "2024-01-01", "2024-12-31"),
  C("lat", "DOUBLE", 900, "-60", "60"),
  C("lon", "DOUBLE", 900, "-170", "170"),
  C("kind", "VARCHAR", 4),
  C("grp", "VARCHAR", 6),
];

describe("recommend() determinism", () => {
  it("returns the same rec ids and encodings on every call for one schema", () => {
    const sig = () =>
      recommend(cols, null, "t.csv", null).map(
        (r) => `${r.id}|${r.xField}|${r.yField}|${r.colorField}|${r.sizeField ?? ""}`,
      );
    const first = sig();
    for (let i = 0; i < 6; i++) expect(sig()).toEqual(first);
  });
});

describe("odd chart column typing", () => {
  it("does not treat plural nominal names ending in -ts as dates", () => {
    const schema = [C("districts", "VARCHAR", 30), C("reports", "VARCHAR", 12), C("value", "DOUBLE", 90, "0", "9")];
    expect(timeColsOf(schema)).toEqual([]);
    expect(oddChartDataSupport(schema, "calendar").ok).toBe(false);
    expect(oddChartDataSupport(schema, "candlestick").ok).toBe(false);
  });

  it("treats a whole-number year column as time, not a numeric feature", () => {
    const schema = [C("year", "BIGINT", 20, "2000", "2020"), C("value", "DOUBLE", 90, "0", "9")];
    expect(numColsOf(schema).map((c) => c.name)).toEqual(["value"]);
    expect(timeColsOf(schema).map((c) => c.name)).toEqual(["year"]);
  });

  it("does not pick an id column as a measure when real measures exist", () => {
    const schema = [
      C("id", "BIGINT", 1000, "1", "1000"),
      C("kind", "VARCHAR", 4),
      C("date", "DATE", 300, "2024-01-01", "2024-12-31"),
      C("pop", "BIGINT", 900, "1", "999999"),
      C("income", "DOUBLE", 500, "0", "100"),
      C("score", "DOUBLE", 500, "0", "100"),
    ];
    for (let i = 0; i < 40; i++) {
      for (const kind of ["chernoff", "bump", "errorBars", "slope"] as const) {
        const enc = getOddRandomEncoding(schema, kind);
        expect(enc).not.toBeNull();
        expect([enc!.yField, enc!.sizeField, enc!.colorField]).not.toContain("id");
      }
    }
  });
});

import { getGeoMapRandomEncoding } from "../geoMapsRec";

describe("geo map encodings", () => {
  const geo: ColumnInfo[] = [
    C("id", "BIGINT", 1000, "1", "1000"),
    C("year", "BIGINT", 20, "2000", "2020"),
    C("state", "VARCHAR", 50),
    C("lat", "DOUBLE", 900, "-60", "60"),
    C("lon", "DOUBLE", 900, "-170", "170"),
    C("magnitude", "DOUBLE", 90, "0", "9"),
  ];
  it("sizes markers and fills regions by a measure, not an id or year", () => {
    for (let i = 0; i < 40; i++) {
      for (const kind of ["geoPoints", "geoBubbles", "globe", "geoHex", "choropleth"] as const) {
        const enc = getGeoMapRandomEncoding(geo, kind)!;
        expect(enc).not.toBeNull();
        expect(["id", "year"]).not.toContain(enc.sizeField ?? "");
        expect(["id", "year"]).not.toContain(enc.yField ?? "");
      }
    }
  });
});

import { getGpuRandomEncoding } from "../gpuScenesRec";

describe("data cube random encoding", () => {
  it("never aggregates an id column as the cube value", () => {
    const cube: ColumnInfo[] = [
      C("order_id", "BIGINT", 5000, "1", "5000"),
      C("region", "VARCHAR", 5),
      C("channel", "VARCHAR", 4),
      C("tier", "VARCHAR", 3),
      C("revenue", "DOUBLE", 4000, "0", "90000"),
    ];
    for (let i = 0; i < 40; i++) {
      const enc = getGpuRandomEncoding(cube, "dataCube");
      expect(enc).not.toBeNull();
      expect(enc!.sizeField).not.toBe("order_id");
    }
  });
});
