/**
 * QA (geocube lane): atlas join aliases, lon/lat field detection, choropleth aggregation.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { loadAtlas, getWorldAtlas, findFeatureIndex } from "../geoAtlas";
import { isLonField, isLatField } from "../geoFields";
import { renderGeoMapCanvas, globeCameraForData } from "../geoMaps";
import type { HitTarget } from "../chartTooltip";

function mockCtx(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  return new Proxy({}, {
    get(_t, prop: string) {
      if (prop === "measureText") return (s: string) => ({ width: String(s).length * 6 });
      if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
      if (prop in state) return state[prop];
      return () => {};
    },
    set(_t, prop: string, value) {
      state[prop] = value;
      return true;
    },
  }) as CanvasRenderingContext2D;
}

beforeAll(async () => {
  const g = globalThis as unknown as { Path2D?: unknown };
  if (!g.Path2D) g.Path2D = class {};
  await loadAtlas("world");
  await loadAtlas("us");
});

describe("world atlas aliases", () => {
  it("joins formal names whose Natural Earth name is the short form", () => {
    const world = getWorldAtlas();
    const russia = findFeatureIndex(world, "Russia");
    expect(russia).toBeGreaterThanOrEqual(0);
    expect(findFeatureIndex(world, "Russian Federation")).toBe(russia);
    const mk = findFeatureIndex(world, "Macedonia");
    expect(mk).toBeGreaterThanOrEqual(0);
    expect(findFeatureIndex(world, "North Macedonia")).toBe(mk);
  });

  it("joins Kosovo by ISO code even though its feature has no numeric id", () => {
    const world = getWorldAtlas();
    const kosovo = findFeatureIndex(world, "Kosovo");
    expect(kosovo).toBeGreaterThanOrEqual(0);
    expect(findFeatureIndex(world, "XKX")).toBe(kosovo);
    expect(findFeatureIndex(world, "XK")).toBe(kosovo);
  });
});

describe("lon/lat field detection", () => {
  it("does not read text columns such as long_name as longitude", () => {
    expect(isLonField("long_name")).toBe(false);
    expect(isLonField("long_description")).toBe(false);
    expect(isLonField("pickup_long")).toBe(true);
    expect(isLonField("start_lng")).toBe(true);
    expect(isLatField("pickup_lat")).toBe(true);
  });

  it("resolves the real longitude column when a long_name column comes first", () => {
    const columns = ["long_name", "latitude", "longitude", "x"];
    const rows = [
      ["Tokyo", 35.68, 139.69, 1],
      ["Osaka", 34.69, 135.5, 2],
    ];
    const cam = globeCameraForData(rows, columns, "x", null);
    expect(cam).not.toBeNull();
    // Facing Japan: yaw ≈ 137.6° east.
    expect((cam!.yaw * 180) / Math.PI).toBeGreaterThan(130);
  });
});

describe("choropleth aggregation", () => {
  it("aggregates max over a very large region group without overflowing the call stack", () => {
    const n = 200_000;
    const rows: unknown[][] = new Array(n);
    for (let i = 0; i < n; i++) rows[i] = ["USA", i];
    const hits: HitTarget[] = [];
    expect(() =>
      renderGeoMapCanvas("choropleth", mockCtx(), rows, ["country_code", "value"], { xField: "country_code", yField: "value" }, 640, 400, 40, {
        colors: ["#336699"],
        opacity: 0.9,
        yAggregate: "max",
        hits,
        atlas: getWorldAtlas(),
      }),
    ).not.toThrow();
    const usa = hits.find((h) => h.reading?.label === "United States of America");
    expect(usa?.reading?.value).toBe(n - 1);
  });
});
