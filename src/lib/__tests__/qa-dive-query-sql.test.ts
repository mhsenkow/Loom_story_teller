import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decodeDiveLink,
  defaultDiveQuery,
  diveToSql,
  encodeDiveLink,
  profileDiveColumns,
  runDive,
  sanitizeDiveQuery,
  sqlIdent,
  type DiveData,
  type DiveQuery,
} from "../dive";
import { buildViewCohortSql } from "../viewCohortSql";
import { rollingMean, rollingStd } from "../dsTransforms";
import type { ColumnInfo } from "../queryTypes";

describe("sqlIdent — reserved words", () => {
  it("quotes DuckDB reserved keywords used as column names", () => {
    expect(sqlIdent("order")).toBe('"order"');
    expect(sqlIdent("Group")).toBe('"Group"');
    expect(sqlIdent("from")).toBe('"from"');
    expect(sqlIdent("select")).toBe('"select"');
  });
  it("leaves ordinary names bare and escapes embedded quotes", () => {
    expect(sqlIdent("user")).toBe("user");
    expect(sqlIdent("delta")).toBe("delta");
    expect(sqlIdent('a"b')).toBe('"a""b"');
  });
  it("diveToSql groups by a reserved-word column safely", () => {
    const data: DiveData = { columns: ["order", "v"], rows: [["a", 1], ["b", 2]] };
    const profiles = profileDiveColumns(data);
    const q = { ...defaultDiveQuery(profiles), view: "table" as const, groupBy: ["order"] };
    const sql = diveToSql(q, "t", profiles);
    expect(sql).toContain('"order"');
    expect(sql).not.toMatch(/\n {2}order,/);
  });
});

describe("Dive limit / orderBy clamping", () => {
  const data: DiveData = { columns: ["k", "v"], rows: [["a", 1], ["b", 2], ["c", 3]] };
  const profiles = profileDiveColumns(data);
  const base = (): DiveQuery => ({ ...defaultDiveQuery(profiles), view: "table", groupBy: ["k"] });

  it("runDive with a NaN limit still returns groups", () => {
    const r = runDive(data, { ...base(), limit: NaN }, profiles);
    expect(r.groups.length).toBe(3);
  });
  it("diveToSql never emits a non-integer / non-positive LIMIT", () => {
    expect(diveToSql({ ...base(), limit: 0 }, "t", profiles)).toContain("LIMIT 1");
    expect(diveToSql({ ...base(), limit: -4 }, "t", profiles)).toContain("LIMIT 1");
    expect(diveToSql({ ...base(), limit: 2.7 }, "t", profiles)).toMatch(/LIMIT 2$/);
    expect(diveToSql({ ...base(), limit: NaN }, "t", profiles)).not.toContain("NaN");
  });
  it("diveToSql ORDER BY points at a real metric column", () => {
    const sql = diveToSql({ ...base(), orderBy: 7 }, "t", profiles);
    // 1 group column + 1 metric → ordinal 2.
    expect(sql).toContain("ORDER BY 2 DESC");
  });
  it("sanitizeDiveQuery clamps limit and negative orderBy", () => {
    const s = sanitizeDiveQuery({ ...base(), limit: 1e9, orderBy: -3 }, profiles);
    expect(s.limit).toBeLessThanOrEqual(10_000);
    expect(s.orderBy).toBe(0);
  });
});

describe("decodeDiveLink — malformed entries", () => {
  it("drops null / partial filters, metrics and derived columns instead of crashing later", () => {
    const hash = encodeDiveLink({
      src: "mock://x.csv",
      query: {
        metrics: [null, { agg: "count", column: null }],
        filters: [null, { op: "=" }, { column: "k", op: "=", values: [1, null] }],
        derived: [null, {}, { name: "d", expr: "v * 2" }],
        groupBy: [5, "k"],
      } as unknown as DiveQuery,
    });
    const link = decodeDiveLink(hash)!;
    expect(link.query.metrics).toEqual([{ agg: "count", column: null }]);
    expect(link.query.filters).toEqual([{ column: "k", op: "=", values: ["1"] }]);
    expect(link.query.derived).toEqual([{ name: "d", expr: "v * 2", enabled: true }]);
    expect(link.query.groupBy).toEqual(["k"]);
    const data: DiveData = { columns: ["k", "v"], rows: [["1", 1]] };
    const profiles = profileDiveColumns(data);
    expect(() => sanitizeDiveQuery(link.query, profiles)).not.toThrow();
  });
});

describe("runDive — calendar day buckets across DST", () => {
  let prev: string | undefined;
  beforeEach(() => {
    prev = process.env.TZ;
    process.env.TZ = "America/New_York";
  });
  afterEach(() => {
    process.env.TZ = prev;
  });
  it("puts each day's rows in that day's bucket after spring forward", () => {
    const days = ["06", "07", "08", "09", "10", "11"];
    const data: DiveData = { columns: ["ts", "v"], rows: days.map((d) => [`2026-03-${d} 00:30:00`, 1]) };
    const profiles = profileDiveColumns(data);
    const q: DiveQuery = { ...defaultDiveQuery(profiles), timeColumn: "ts", bucket: "1d", view: "timeseries" };
    const r = runDive(data, q, profiles);
    expect(r.buckets.length).toBe(6);
    expect(r.series[0]!.points).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

const stats: ColumnInfo[] = [
  { name: "name", data_type: "VARCHAR", null_count: 0, distinct_count: 1, min_value: null, max_value: null },
  { name: "score", data_type: "DOUBLE", null_count: 0, distinct_count: 1, min_value: "0", max_value: "10" },
  { name: "order", data_type: "VARCHAR", null_count: 0, distinct_count: 1, min_value: null, max_value: null },
];
const cohort = (f: Record<string, string>, extra: object = {}) =>
  buildViewCohortSql({ table: "loom_active", columnStats: stats, tableColumnFilters: f, ...extra });

describe("buildViewCohortSql mirrors Explorer filter semantics", () => {
  it("does not read numeric syntax on text columns (Explorer substring-matches there)", () => {
    const sql = cohort({ name: "2024" });
    expect(sql).not.toContain("name = 2024");
    expect(sql).toContain("ILIKE '%2024%'");
  });
  it("keeps numeric parsing on numeric columns", () => {
    expect(cohort({ score: "> 5" })).toContain("score > 5");
  });
  it("'!term' excludes substrings (not exact) and keeps empty cells", () => {
    const sql = cohort({ name: "!bot" });
    expect(sql).not.toContain("name <> 'bot'");
    expect(sql).toContain("name IS NULL OR NOT");
    expect(sql).toContain("ILIKE '%bot%'");
  });
  it("comma lists are OR'd substring terms", () => {
    const sql = cohort({ name: "ca, ny" });
    expect(sql).toContain("ILIKE '%ca%'");
    expect(sql).toContain("ILIKE '%ny%'");
    expect(sql).toContain(" OR ");
  });
  it("escapes LIKE wildcards in typed text", () => {
    const sql = cohort({ name: "50%_off" });
    expect(sql).toContain("'%50\\%\\_off%' ESCAPE '\\'");
  });
  it("accepts Explorer's null spellings", () => {
    expect(cohort({ name: "!null" })).toContain("name IS NOT NULL");
    expect(cohort({ name: "is null" })).toContain("name IS NULL");
  });
  it("quotes reserved-word columns and clamps the limit", () => {
    const sql = cohort({ order: "x" }, { limit: NaN, tableSortColumn: "order", tableSortDir: "asc" });
    expect(sql).toContain('CAST("order" AS VARCHAR)');
    expect(sql).toContain('ORDER BY "order" ASC');
    expect(sql).toContain("LIMIT 10000");
    expect(cohort({}, { limit: 5e6 })).toContain("LIMIT 10000");
  });
});

describe("rolling transforms skip gaps instead of poisoning the rest", () => {
  it("rollingMean recovers after a NaN leaves the window", () => {
    const out = rollingMean([1, NaN, 3, 5, 7], 2);
    expect(out[0]).toBe(1);
    expect(out[1]).toBe(1);
    expect(out[2]).toBe(3);
    expect(out[3]).toBe(4);
    expect(out[4]).toBe(6);
  });
  it("rollingMean is NaN only when the window has no finite values", () => {
    expect(rollingMean([NaN, NaN, 2], 2)).toEqual([NaN, NaN, 2]);
  });
  it("rollingStd recovers after a NaN", () => {
    const out = rollingStd([1, NaN, 3, 5], 2);
    expect(out.every((v, i) => i === 0 || Number.isFinite(v))).toBe(true);
    expect(out[3]).toBeCloseTo(1, 10);
  });
});
