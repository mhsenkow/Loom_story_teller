import { describe, it, expect } from "vitest";
import { extractScatterDataFromRows, getEffectiveScatterBounds } from "@/components/chartView/extractScatterData";
import { gpuScatterPadArgs, gpuScatterRenderYRange } from "@/components/chartView/useGpuRenderers";
import { resolveGpuScatterPads } from "../chartPlotRect";
import { resolveChartPad } from "../chartLayout";
import { scaleDomain, scaleY } from "../dsTransforms";
import type { ChartRecommendation } from "../recommendations";
import type { ChartRenderOpts } from "../chartRenderTypes";

function chart(extra: Partial<ChartRecommendation>): ChartRecommendation {
  return { id: "c", kind: "scatter", title: "t", spec: {}, xField: "x", yField: "y", ...extra } as ChartRecommendation;
}

describe("extractScatterDataFromRows — log Y bounds", () => {
  const rows = { columns: ["x", "y"], rows: [[0, 1], [1, 10], [2, 1000]] as unknown[][] };

  it("keeps the padded log domain positive and below the smallest point", () => {
    const sd = extractScatterDataFromRows(rows, chart({ yScale: "log" }))!;
    expect(sd.yMin).toBeGreaterThan(0);
    expect(sd.yMin).toBeLessThan(1);
    expect(sd.yMax).toBeGreaterThan(1000);
    // The domain every consumer derives must still contain y = 1 (not clip it).
    const d = scaleDomain(sd.yMin, sd.yMax, "log");
    const t = scaleY(1, d.min, d.max, "log");
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(1);
  });

  it("single positive value on log Y gets a non-degenerate positive domain", () => {
    const sd = extractScatterDataFromRows({ columns: ["x", "y"], rows: [[3, 5]] }, chart({ yScale: "log" }))!;
    expect(sd.yMin).toBeGreaterThan(0);
    expect(sd.yMin).toBeLessThan(5);
    expect(sd.yMax).toBeGreaterThan(5);
  });

  it("linear Y keeps the 5% linear pad", () => {
    const sd = extractScatterDataFromRows(rows, chart({}))!;
    expect(sd.yMin).toBeCloseTo(1 - 49.95);
    expect(sd.yMax).toBeCloseTo(1000 + 49.95);
  });

  it("falls back to xField/yField when spec.encoding is absent and drops non-finite cells", () => {
    const sd = extractScatterDataFromRows(
      { columns: ["x", "y"], rows: [[1, 2], [null, 3], ["NaN", 4], [Infinity, 5], [2, 4]] },
      chart({}),
    )!;
    expect(sd.points.length).toBe(2);
    expect(sd.rowIndices).toEqual([0, 4]);
    expect(Number.isFinite(sd.xMax)).toBe(true);
  });

  it("returns null when the field is missing from columns", () => {
    expect(extractScatterDataFromRows({ columns: ["a", "b"], rows: [[1, 2]] }, chart({}))).toBeNull();
  });
});

describe("GPU scatter — log Y zoom maps into pre-normalized space", () => {
  it("unzoomed view renders [0,1]", () => {
    const d = scaleDomain(0.5, 2000, "log");
    const r = gpuScatterRenderYRange({ yMin: d.min, yMax: d.max, yScaleKind: "log" }, { yMin: 0.5, yMax: 2000 });
    expect(r.min).toBeCloseTo(0);
    expect(r.max).toBeCloseTo(1);
  });

  it("zoomed view on log Y matches the axes overlay mapping", () => {
    const sd = { xMin: 0, xMax: 10, yMin: 1, yMax: 1001 };
    const full = scaleDomain(sd.yMin, sd.yMax, "log");
    const eff = getEffectiveScatterBounds(sd, { scale: 2, panX: 0, panY: 0 });
    const r = gpuScatterRenderYRange({ yMin: full.min, yMax: full.max, yScaleKind: "log" }, eff);
    // Point at value v: GPU stores scaleY(v, full), renderer normalizes by r.
    const v = 400;
    const gpuT = (scaleY(v, full.min, full.max, "log") - r.min) / (r.max - r.min);
    const zd = scaleDomain(eff.yMin, eff.yMax, "log");
    const overlayT = scaleY(v, zd.min, zd.max, "log");
    expect(gpuT).toBeCloseTo(overlayT, 6);
    expect(r.max - r.min).not.toBeCloseTo(1); // zoom actually changes the range
  });

  it("linear passes the effective range through", () => {
    expect(gpuScatterRenderYRange({ yMin: 0, yMax: 1, yScaleKind: "linear" }, { yMin: -3, yMax: 7 })).toEqual({ min: -3, max: 7 });
  });
});

describe("GPU scatter pad matches the axes overlay pad", () => {
  it("honours chromeInfoBand: header", () => {
    const opts: ChartRenderOpts = {
      chartPadding: 48,
      titleLayout: "pair",
      sourceFootnote: true,
      chromeInfoBand: "header",
    } as ChartRenderOpts;
    const w = 900;
    const h = 560;
    const gpu = resolveGpuScatterPads(gpuScatterPadArgs(w, h, 2, opts, false));
    const overlay = resolveChartPad({
      kind: "scatter",
      width: w,
      height: h,
      basePad: 48,
      titleLayout: "pair",
      sourceFootnote: true,
      chromeInfoBand: "header",
      isCompact: false,
    });
    expect(gpu.padCss).toBe(overlay);
    // Sanity: header vs footer really yields a different pad here, so dropping the arg would misalign.
    const footer = resolveChartPad({
      kind: "scatter", width: w, height: h, basePad: 48, titleLayout: "pair", sourceFootnote: true, chromeInfoBand: "footer", isCompact: false,
    });
    expect(footer).not.toBe(overlay);
  });
});
