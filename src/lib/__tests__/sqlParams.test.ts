import { describe, expect, it } from "vitest";
import { extractSqlParams, interpolateSqlParams } from "../sqlParams";
import { queryResultToCsv, queryResultToJson, queryResultToNdjson } from "../csvExport";

describe("sqlParams", () => {
  it("extracts deduplicated {{param:default}} placeholders", () => {
    const sql = "SELECT * FROM t WHERE year >= {{year:2020}} AND state = {{state}} AND year <= {{year:2025}}";
    expect(extractSqlParams(sql)).toEqual([
      { name: "year", defaultValue: "2020" },
      { name: "state", defaultValue: "" },
    ]);
  });

  it("interpolates supplied values and falls back to defaults", () => {
    const sql = "SELECT * FROM t WHERE year >= {{year:2020}} AND state = '{{state:NY}}'";
    expect(interpolateSqlParams(sql, { year: "2022" })).toBe("SELECT * FROM t WHERE year >= 2022 AND state = 'NY'");
    expect(interpolateSqlParams(sql, { year: "2023", state: "CA" })).toBe("SELECT * FROM t WHERE year >= 2023 AND state = 'CA'");
  });
});

describe("multi-format data export", () => {
  const sample = {
    columns: ["city", "value"],
    types: ["VARCHAR", "DOUBLE"],
    rows: [
      ["Rome", 12],
      ["Oslo", null],
    ],
    total_rows: 2,
  };

  it("exports UTF-8 Excel BOM CSV with CRLF", () => {
    const out = queryResultToCsv(sample, "excel");
    expect(out.startsWith("\uFEFF")).toBe(true);
    expect(out).toBe("\uFEFFcity,value\r\nRome,12\r\nOslo,");
  });

  it("exports JSON array of records", () => {
    expect(JSON.parse(queryResultToJson(sample))).toEqual([
      { city: "Rome", value: 12 },
      { city: "Oslo", value: null },
    ]);
  });

  it("exports NDJSON lines", () => {
    const lines = queryResultToNdjson(sample).split("\n").map((l) => JSON.parse(l));
    expect(lines).toEqual([
      { city: "Rome", value: 12 },
      { city: "Oslo", value: null },
    ]);
  });
});
