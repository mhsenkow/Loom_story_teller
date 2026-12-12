import { describe, expect, it } from "vitest";
import {
  bearingUnitVector,
  drawVectorMapMarkers,
  findBearingColumn,
  findBearingColumnIndex,
  findSpeedColumnIndex,
} from "../canvasCharts/vectorMapDraw";

describe("vectorMapDraw", () => {
  it("finds bearing columns by name", () => {
    const cols = ["lat", "lon", "wind_speed_ms", "wind_dir"];
    expect(findBearingColumnIndex(cols)).toBe(3);
    expect(findBearingColumn(cols)).toBe("wind_dir");
    expect(findSpeedColumnIndex(cols, null, 3)).toBe(2);
  });

  it("prefers size field for speed length", () => {
    const cols = ["bearing", "speed_mph", "altitude"];
    expect(findSpeedColumnIndex(cols, "altitude", 0)).toBe(2);
  });

  it("bearing unit vectors point north and east", () => {
    const n = bearingUnitVector(0);
    expect(n.ux).toBeCloseTo(0, 5);
    expect(n.uy).toBeCloseTo(-1, 5);
    const e = bearingUnitVector(90);
    expect(e.ux).toBeCloseTo(1, 5);
    expect(e.uy).toBeCloseTo(0, 5);
  });

  it("drawVectorMapMarkers paints strokes on a mock context", () => {
    let strokes = 0;
    const ctx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => void strokes++,
      fill: () => {},
    } as unknown as CanvasRenderingContext2D;
    drawVectorMapMarkers(ctx, [
      { x: 40, y: 40, bearingDeg: 45, speed: 10, fill: "#3366cc" },
      { x: 70, y: 50, bearingDeg: 200, speed: NaN, fill: "#cc6633", rowIndex: 1 },
    ]);
    expect(strokes).toBeGreaterThan(0);
  });
});