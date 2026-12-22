import { describe, expect, it, vi } from "vitest";
import { stepMarkIndex, partitionEntityHoverTargets } from "@/components/chartView/useCanvas2DInteractions";
import { layoutRefLineLabels, type OverlayRefLine } from "@/components/chartView/useAxesOverlay";
import { drawGhostWatermark } from "@/components/chartView/paintPasses";
import { formatCrosshairValue } from "@/components/chartView/ChartTooltip";
import { resolveDiscoverEntityHover, isEntityRowMatch } from "@/lib/discoverEntityHover";
import type { HitTarget } from "@/lib/chartTooltip";
import type { ChartRecommendation } from "@/lib/recommendations";

const rec = (patch: Partial<ChartRecommendation> = {}): ChartRecommendation => ({
  id: "c1",
  kind: "scatter",
  title: "Test",
  subtitle: "",
  score: 80,
  xField: "x",
  yField: "y",
  colorField: null,
  spec: {},
  ...patch,
});

describe("keyboard mark-index stepping", () => {
  it("steps forward, backward, wraps around, and jumps Home/End", () => {
    expect(stepMarkIndex(-1, 5, "ArrowRight")).toBe(0);
    expect(stepMarkIndex(-1, 5, "ArrowLeft")).toBe(4);
    expect(stepMarkIndex(4, 5, "ArrowRight")).toBe(0);
    expect(stepMarkIndex(0, 5, "ArrowLeft")).toBe(4);
    expect(stepMarkIndex(2, 5, "ArrowDown")).toBe(3);
    expect(stepMarkIndex(2, 5, "ArrowUp")).toBe(1);
    expect(stepMarkIndex(2, 5, "Home")).toBe(0);
    expect(stepMarkIndex(2, 5, "End")).toBe(4);
  });

  it("returns -1 for empty target lists or unrelated keys", () => {
    expect(stepMarkIndex(0, 0, "ArrowRight")).toBe(-1);
    expect(stepMarkIndex(1, 5, "KeyA")).toBe(-1);
  });
});

describe("entity hover match and target partitioning", () => {
  const columns = ["entity", "x", "y"];
  const rows = [
    ["USA", 1, 10],
    ["CAN", 2, 20],
    ["USA", 3, 30],
    ["MEX", 4, 40],
  ];
  const targets: HitTarget[] = rows.map((_, i) => ({
    shape: "circle",
    cx: 40 + i * 20,
    cy: 60,
    r: 6,
    match: [],
    rowIndex: i,
  }));

  it("highlights matching entity rows and dims non-matching marks", () => {
    const chart = rec({ tooltipKeyField: "entity" });
    const hover = resolveDiscoverEntityHover(chart, columns, rows, 0);
    expect(hover).toMatchObject({ field: "entity", fieldIdx: 0, value: "USA", matchCount: 2, totalCount: 4 });
    expect(isEntityRowMatch(0, hover!.value, rows[2]!)).toBe(true);
    expect(isEntityRowMatch(0, hover!.value, rows[1]!)).toBe(false);

    const { matching, dimmed } = partitionEntityHoverTargets(targets, rows, hover);
    expect(matching.map((t) => t.rowIndex)).toEqual([0, 2]);
    expect(dimmed.map((t) => t.rowIndex)).toEqual([1, 3]);
  });

  it("skips dimming when null, full-match, or exceeding the budget cap", () => {
    const chart = rec({ tooltipKeyField: "entity" });
    const hover = resolveDiscoverEntityHover(chart, columns, rows, 0);
    expect(partitionEntityHoverTargets(targets, rows, null)).toEqual({ matching: [], dimmed: [] });
    expect(partitionEntityHoverTargets(targets, rows, hover, 2)).toEqual({ matching: [], dimmed: [] });
    const sameRows = [["USA", 1, 10], ["USA", 2, 20]];
    const fullHover = resolveDiscoverEntityHover(chart, columns, sameRows, 0);
    expect(partitionEntityHoverTargets(targets.slice(0, 2), sameRows, fullHover)).toEqual({ matching: [], dimmed: [] });
  });
});

describe("collision-safe reference line and band labels", () => {
  const rect = { left: 40, top: 30, right: 340, bottom: 230 };
  const scaleX = (v: number) => rect.left + (v / 100) * (rect.right - rect.left);
  const scaleY = (v: number) => rect.bottom - (v / 100) * (rect.bottom - rect.top);
  const measure = (t: string) => t.length * 6;

  it("keeps labels strictly inside plot bounds and separates overlapping pills", () => {
    const lines: OverlayRefLine[] = [
      { id: "r1", axis: "y", value: 98, label: "Top Limit" },
      { id: "r2", axis: "y", value: 97, label: "Near Limit" },
      { id: "r3", axis: "y", value: 2, label: "Floor" },
    ];
    const pills = layoutRefLineLabels(lines, scaleX, scaleY, "y", rect, measure, 16, 3);
    expect(pills).toHaveLength(3);
    for (const p of pills) {
      expect(p.x).toBeGreaterThanOrEqual(rect.left + 4);
      expect(p.x + p.w).toBeLessThanOrEqual(rect.right - 4);
      expect(p.y).toBeGreaterThanOrEqual(rect.top + 4);
      expect(p.y + p.h).toBeLessThanOrEqual(rect.bottom - 4);
    }
    const [a, b] = pills;
    const overlaps = a!.x < b!.x + b!.w && a!.x + a!.w > b!.x && a!.y < b!.y + b!.h && a!.y + a!.h > b!.y;
    expect(overlaps).toBe(false);
  });

  it("formats shaded bands with value ranges and respects horizontal valueAxis", () => {
    const lines: OverlayRefLine[] = [{ id: "b1", axis: "y", value: 20, value2: 40, label: "Target" }];
    const pills = layoutRefLineLabels(lines, scaleX, scaleY, "x", rect, measure, 16, 3);
    expect(pills).toHaveLength(1);
    expect(pills[0]!.axis).toBe("x");
    expect(pills[0]!.band).not.toBeNull();
    expect(pills[0]!.text).toContain("Target");
    expect(pills[0]!.text).toContain("20–40");
  });
});

describe("ghost watermark and crosshair formatting", () => {
  it("guards invalid sizes/counts and paints haloed text when enabled", () => {
    const fillText = vi.fn();
    const strokeText = vi.fn();
    const ctx = new Proxy(
      { fillText, strokeText, globalAlpha: 1 },
      { get: (t, k: string) => (t as Record<string, unknown>)[k] ?? (() => {}), set: (t, k: string, v) => { (t as Record<string, unknown>)[k] = v; return true; } },
    ) as unknown as CanvasRenderingContext2D;
    drawGhostWatermark(ctx, { ghostEnabled: false, colors: [], opacity: 1, pointSize: 6 }, 500, 400, 300, 32, "Inter", "#111");
    drawGhostWatermark(ctx, { ghostEnabled: true, colors: [], opacity: 1, pointSize: 6 }, 0, 400, 300, 32, "Inter", "#111");
    drawGhostWatermark(ctx, { ghostEnabled: true, colors: [], opacity: 1, pointSize: 6 }, 500, 80, 60, 10, "Inter", "#111");
    expect(fillText).not.toHaveBeenCalled();

    drawGhostWatermark(ctx, { ghostEnabled: true, themeBg: "#fff", themeText: "#111", colors: [], opacity: 1, pointSize: 6 }, 1200, 400, 300, 32, "Inter", "#111");
    expect(strokeText).toHaveBeenCalledTimes(2);
    expect(fillText).toHaveBeenCalledWith("1200", expect.any(Number), expect.any(Number));
    expect(fillText).toHaveBeenCalledWith("rows", expect.any(Number), expect.any(Number));
  });

  it("formats numeric and timestamp crosshair values cleanly", () => {
    expect(formatCrosshairValue(42.5, "DOUBLE")).toBe("42.5");
    expect(formatCrosshairValue(Date.UTC(2026, 0, 2, 3, 4, 5), "TIMESTAMP")).toBe("2026-01-02 03:04:05");
  });
});
