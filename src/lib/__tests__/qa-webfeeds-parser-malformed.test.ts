import { describe, expect, it } from "vitest";
import { parseSourceRows } from "../sourceParsers";
import { SOURCE_DEFS } from "../sourceRegistry";

/** One bad element in an otherwise-good upstream list must not take the whole feed down. */
const MALFORMED_BODIES: unknown[] = [
  null,
  undefined,
  0,
  "oops",
  [],
  [null],
  [null, 1, "x"],
  {},
  { features: [null, 5] },
  { hits: [null] },
  { cities: [null] },
  { cities: [{ name: "X", hourly: null }] },
  { results: [null] },
  { events: [null] },
  { events: [{ id: "e", geometry: [null] }] },
  { data: [null] },
  { data: { "202001": null } },
  { stations: [null] },
  { items: [{ year: "2026", month: "01", day: "01", articles: [null] }] },
  { DisasterDeclarationsSummaries: [null] },
  { rows: [null] },
  { states: [null] },
  { columns: [], rows: [null] },
  { rates: { "2026-01-01": null } },
  [["time_tag", "Kp"], null],
  [{ time_tag: "2026-01-01T00:00:00", Kp: 3 }, null],
];

describe("parseSourceRows — malformed payload elements never throw", () => {
  for (const def of SOURCE_DEFS) {
    it(`${def.kind} tolerates null / non-object list elements`, () => {
      for (const body of MALFORMED_BODIES) {
        let rows: unknown[][] = [];
        expect(() => {
          rows = parseSourceRows(def.kind, body);
        }, `${def.kind} body=${JSON.stringify(body)}`).not.toThrow();
        for (const r of rows) expect(r.length).toBe(def.columns.length);
      }
    });
  }

  it("usgs keeps good quakes when one has an unparseable time", () => {
    const rows = parseSourceRows("usgs", {
      features: [
        { id: "a", properties: { mag: 2, time: "not-a-time" }, geometry: { coordinates: [1, 2, 3] } },
        { id: "b", properties: { mag: 3, time: 1_700_000_000_000 }, geometry: { coordinates: [1, 2, 3] } },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]![3]).toBeNull();
    expect(rows[1]![3]).toBe(new Date(1_700_000_000_000).toISOString());
  });

  it("iss skips non-numeric coordinates and tolerates a bad timestamp", () => {
    const rows = parseSourceRows("iss", [
      { latitude: "abc", longitude: 10, timestamp: 1_700_000_000 },
      { latitude: 1, longitude: 2, timestamp: "garbage" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]![1]).toBe(1);
    expect(typeof rows[0]![0]).toBe("string");
  });

  it("opensky tolerates an out-of-range contact time", () => {
    const st = ["abc123", "CS1", "US", 0, 1e20, 10, 20, 1000, false, 200, 90];
    expect(() => parseSourceRows("opensky", { time: 1_700_000_000, states: [st] })).not.toThrow();
  });
});
