import { describe, expect, it } from "vitest";
import { buildWebSqlLimited, escapeSqlIdent } from "../webSql";
import { combineData, parseDataLibrary } from "../dataLibrary";
import { parsePersistedDashboards } from "../persistValidation";
import { compileDiveExpr } from "../diveExpr";

describe("Wave 6C — browser SQL helpers (3.04)", () => {
  it("escapes identifiers and wraps SELECT queries without trailing LIMIT", () => {
    expect(escapeSqlIdent(`col "a"`)).toBe(`"col ""a"""`);
    expect(buildWebSqlLimited("SELECT * FROM loom_active;", 100)).toBe(
      "SELECT * FROM (SELECT * FROM loom_active) AS _loom_sub LIMIT 100",
    );
    expect(buildWebSqlLimited("SELECT * FROM loom_active LIMIT 25", 100)).toBe(
      "SELECT * FROM loom_active LIMIT 25",
    );
  });
});

describe("Wave 6C — 2-column composite joins (3.13)", () => {
  it("matches rows strictly on both primary and secondary join keys", () => {
    const left = {
      columns: ["state", "year", "pop"],
      types: ["VARCHAR", "INTEGER", "INTEGER"],
      rows: [
        ["CA", 2023, 100],
        ["CA", 2024, 110],
        ["NY", 2024, 90],
      ],
      total_rows: 3,
    };
    const right = {
      columns: ["state", "year", "jobs"],
      types: ["VARCHAR", "INTEGER", "INTEGER"],
      rows: [
        ["CA", 2023, 50],
        ["CA", 2024, 55],
      ],
      total_rows: 2,
    };
    const res = combineData(left, right, "state", "state", "left", {
      leftKey2: "year",
      rightKey2: "year",
    });
    expect(res.matched).toBe(2);
    expect(res.unmatched).toBe(1);
    expect(res.sample.rows[0]).toContain(50);
    expect(res.sample.rows[1]).toContain(55);

    const parsed = parseDataLibrary({
      assets: [],
      combinations: [
        {
          id: "combo-1",
          name: "State + Year",
          left: { ref: "feed:usafacts_states", name: "States" },
          right: { ref: "feed:usafacts_state_jobs", name: "Jobs" },
          leftKey: "state",
          rightKey: "state",
          leftKey2: "year",
          rightKey2: "year",
          mode: "left",
          createdAt: 1,
        },
      ],
      collections: [],
    });
    expect(parsed.combinations[0]?.leftKey2).toBe("year");
    expect(parsed.combinations[0]?.rightKey2).toBe("year");
  });
});

describe("Wave 6C — Dashboard dive slots persistence (3.10)", () => {
  it("preserves dive, kpi, and note slots with metadata", () => {
    const out = parsePersistedDashboards([
      {
        id: "d1",
        name: "Ops",
        slots: [
          { id: "s1", viewType: "dive", viewId: "dv1", diveLink: "dive=abc", kpiLabel: "Quakes Dive" },
          { id: "s2", viewType: "kpi", viewId: "k1", kpiValue: "42", kpiLabel: "Total" },
          { id: "s3", viewType: "note", viewId: "n1", noteBody: "Hello" },
        ],
      },
    ]);
    expect(out[0]?.slots).toHaveLength(3);
    expect(out[0]?.slots[0]).toMatchObject({ viewType: "dive", diveLink: "dive=abc", kpiLabel: "Quakes Dive" });
  });
});

describe("Wave 6C — live derived column preview (3.12)", () => {
  it("evaluates compiled expression on sample rows", () => {
    const compiled = compileDiveExpr("round((a / b) * 100, 1)", ["a", "b"]);
    const rows = [
      [1, 4],
      [3, 4],
    ];
    expect(rows.map((r) => compiled.evaluate(r))).toEqual([25, 75]);
  });
});
