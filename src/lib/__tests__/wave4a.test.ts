import { describe, expect, it } from "vitest";
import { gpuPointBudget } from "../chartStagePixels";
import { buildChartReading, scatterHitsFromBounds } from "../chartReading";
import { canUseWebGpuScatter, webGpuScatterFallbackReason } from "../webGpuScatterEligibility";
import { buildDataCube } from "../dataCube";

describe("Wave 4A WebGPU & 3D Cube", () => {
  it("uncaps WebGPU scatter point budget for desktop and mobile", () => {
    expect(gpuPointBudget(false)).toBe(250_000);
    expect(gpuPointBudget(true)).toBe(50_000);
  });

  it("produces At-a-glance reading & table rows from scatter bounds without Canvas 2D hits", () => {
    const pts = [
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
      { x: 4, y: 8 },
    ];
    const hits = scatterHitsFromBounds(
      { points: pts, rowIndices: [0, 1, 2, 3] },
      "x",
      "y",
      pts.map((p) => [p.x, p.y]),
      ["x", "y"],
    );
    expect(hits).toHaveLength(4);
    const reading = buildChartReading(
      { id: "s1", kind: "scatter", title: "Line", subtitle: "", score: 1, spec: {}, xField: "x", yField: "y", colorField: null },
      hits,
    );
    expect(reading?.headline).toMatch(/r = 1\.00/);
    expect(reading?.headline).toMatch(/R² = 100%/);
  });

  it("keeps WebGPU scatter active with custom ref lines and explains real fallback reasons", () => {
    const base = {
      kind: "scatter",
      gpuReady: true,
      forceCanvasCapture: false,
      hasSmartOverlays: false,
      connectScatterTrail: false,
      showMarginals: false,
      customRefLineCount: 2,
      chart: { id: "s1" },
      overrides: {},
    };
    expect(canUseWebGpuScatter(base)).toBe(true);
    expect(webGpuScatterFallbackReason(base)).toBeNull();
    expect(webGpuScatterFallbackReason({ ...base, gpuReady: false })).toMatch(/WebGPU/i);
    expect(webGpuScatterFallbackReason({ ...base, chart: { id: "s1", residualOverlay: true } })).toMatch(/residual/i);
  });

  it("computes an unbiased DataCube median over >2048 rows via reservoir sampling", () => {
    // First 600 rows = 1, next 3,000 rows = 100 -> true median is 100 (old 512 cap gave 1).
    const rows: unknown[][] = [];
    for (let i = 0; i < 600; i++) rows.push(["A", "B", "C", 1]);
    for (let i = 0; i < 3000; i++) rows.push(["A", "B", "C", 100]);
    const cube = buildDataCube(
      rows,
      ["x", "y", "z", "v"],
      { xField: "x", yField: "y", zField: "z", valueField: "v", aggregate: "median" },
    );
    expect(cube).not.toBeNull();
    expect(cube!.cells[0]!.value).toBe(100);
  });
});
