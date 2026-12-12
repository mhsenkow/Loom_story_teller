import { describe, expect, it } from "vitest";
import { isCircularColumn, isMeasureColumn } from "../recs/columns";
import type { ColumnInfo } from "../queryTypes";

const col = (name: string, dt = "DOUBLE"): ColumnInfo => ({
  name,
  data_type: dt,
  null_count: 0,
  distinct_count: 50,
  min_value: "0",
  max_value: "360",
});

describe("isCircularColumn", () => {
  it("identifies wind_dir as circular", () => {
    expect(isCircularColumn("wind_dir")).toBe(true);
  });
  it("identifies bearing as circular", () => {
    expect(isCircularColumn("bearing")).toBe(true);
  });
  it("identifies true_track as circular", () => {
    expect(isCircularColumn("true_track")).toBe(true);
  });
  it("identifies raan as circular", () => {
    expect(isCircularColumn("raan")).toBe(true);
  });
  it("identifies mean_anomaly as circular", () => {
    expect(isCircularColumn("mean_anomaly")).toBe(true);
  });
  it("identifies arg_perigee as circular", () => {
    expect(isCircularColumn("arg_perigee")).toBe(true);
  });
  it("does not flag normal measures", () => {
    expect(isCircularColumn("temperature")).toBe(false);
    expect(isCircularColumn("velocity")).toBe(false);
    expect(isCircularColumn("wave_height_m")).toBe(false);
  });
});

describe("isMeasureColumn excludes circular", () => {
  it("excludes wind_dir from measures", () => {
    expect(isMeasureColumn(col("wind_dir"))).toBe(false);
  });
  it("excludes bearing from measures", () => {
    expect(isMeasureColumn(col("bearing"))).toBe(false);
  });
  it("excludes true_track from measures", () => {
    expect(isMeasureColumn(col("true_track"))).toBe(false);
  });
  it("excludes raan from measures", () => {
    expect(isMeasureColumn(col("raan"))).toBe(false);
  });
  it("keeps wave_height_m as a measure", () => {
    expect(isMeasureColumn(col("wave_height_m"))).toBe(true);
  });
  it("keeps velocity as a measure", () => {
    expect(isMeasureColumn(col("velocity"))).toBe(true);
  });
});
