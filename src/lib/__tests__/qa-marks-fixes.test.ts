/**
 * QA (canvas marks lane): focused regressions for chart-mark defects.
 */
import { describe, expect, it } from "vitest";
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import type { ChartRenderOpts } from "../chartRenderTypes";
import type { HitTarget } from "../chartTooltip";
import { renderFullFunnel } from "../canvasCharts/statCharts";
import { renderFullWaterfall } from "../canvasCharts/violinRadar";
import { renderFullTreemap } from "../canvasCharts/flowCharts";
import { renderFullSunburst } from "../canvasCharts/sunburst";
import { sampleContinuous } from "../chartPalettes";

function ctx(): CanvasRenderingContext2D {
  const t: Record<string, unknown> = {
    measureText: (s: string) => ({ width: String(s).length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    getLineDash: () => [],
    font: "10px sans-serif",
  };
  return new Proxy(t, {
    get: (o, p: string) => (p in o ? o[p] : () => {}),
    set: (o, p: string, v) => ((o[p] = v), true),
  }) as unknown as CanvasRenderingContext2D;
}
const base = (fieldNames: string[]): ChartRenderOpts => ({ opacity: 0.85, pointSize: 5, hits: [] as HitTarget[], fieldNames, colors: ["#6c5ce7", "#00d68f", "#ff6b6b", "#ffd93d"] });

describe("axis tick labels on 2.5× steps", () => {
  it("keeps the digit a 0.25 / 2.5k step needs", () => {
    const s = niceTicks(0, 1, 4);
    expect(s.step).toBe(0.25);
    expect(s.ticks.map((v) => formatAxisValue(v, s.step))).toEqual(["0", "0.25", "0.5", "0.75", "1"]);
    expect(formatAxisValue(1250, 250)).toBe("1.25k");
    expect(formatAxisValue(7500, 2500)).toBe("7.5k");
    expect(formatAxisValue(2_500_000, 2_500_000)).toBe("2.5M");
    // unchanged neighbours
    expect(formatAxisValue(2500, 500)).toBe("2.5k");
    expect(formatAxisValue(0.4, 0.2)).toBe("0.4");
    expect(formatAxisValue(3.14159)).toBe("3");
  });
  it("tick labels on a 2.5 step stay distinct", () => {
    const s = niceTicks(0, 10000, 4);
    const labels = s.ticks.map((v) => formatAxisValue(v, s.step));
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("compact data values promote across suffix boundaries", () => {
  it("prints 1M / 1B instead of 1000k / 1000M", () => {
    expect(formatDataValue(999_999)).toBe("1M");
    expect(formatDataValue(-999_999)).toBe("-1M");
    expect(formatDataValue(999_600_000)).toBe("1B");
    expect(formatDataValue(12345)).toBe("12.3k");
  });
});

describe("funnel", () => {
  it("does not crash when one stage has only missing values", () => {
    const o = base(["stage", "n"]);
    const rows = [["Visit", 100], ["Signup", null], ["Buy", 20]];
    expect(() => renderFullFunnel(ctx(), rows, 0, 1, -1, 640, 400, 40, o)).not.toThrow();
    expect(o.hits!.map((h) => h.summary!.row[0])).toEqual(["Visit", "Buy"]);
  });
  it("reports 'Of first stage' against the first stage, not the largest", () => {
    const o = base(["stage", "n"]);
    renderFullFunnel(ctx(), [["Leads", 50], ["Visits", 200], ["Buys", 10]], 0, 1, -1, 640, 400, 40, o);
    const pct = o.hits!.map((h) => h.summary!.row[2]);
    expect(pct).toEqual(["100.0%", "400.0%", "20.0%"]);
  });
});

describe("waterfall", () => {
  it("Total includes steps beyond the 20-step cap", () => {
    const o = base(["step", "delta"]);
    const rows = Array.from({ length: 25 }, (_, i) => [`s${String.fromCharCode(97 + i)}`, 1]);
    renderFullWaterfall(ctx(), rows, 0, 1, 640, 400, 40, o);
    const total = o.hits!.find((h) => h.summary!.row[0] === "Total")!;
    expect(total.summary!.row[1]).toBe("25");
    const rest = o.hits!.find((h) => String(h.summary!.row[0]).startsWith("Other"))!;
    expect(rest.match).toEqual([]);
  });
});

describe("treemap legend", () => {
  it("uses the tile ramp colors when a numeric nest drives the continuous palette", () => {
    const ramp = ["#000000", "#ffffff"];
    const o: ChartRenderOpts = { ...base(["name", "v", "tier"]), continuousStops: ramp };
    renderFullTreemap(ctx(), [["a", 5, 1], ["b", 4, 2], ["c", 3, 3]], 0, 1, 2, 640, 400, 40, o);
    expect(o.legend!.map((e) => e.color)).toEqual([sampleContinuous(ramp, 0), sampleContinuous(ramp, 0.5), sampleContinuous(ramp, 1)]);
  });
});

describe("sunburst child share", () => {
  it("matches the drawn arc when negative children are dropped", () => {
    const o = base(["region", "v", "kind"]);
    // A: 15 + (-5) = 10 drawn; child "x" fills A's whole wedge. B: 10.
    renderFullSunburst(ctx(), [["A", 15, "x"], ["A", -5, "y"], ["B", 6, "x"], ["B", 4, "z"]], 0, 1, 2, 640, 400, 40, o);
    for (const h of o.hits!) {
      if (h.shape !== "arc" || h.summary!.columns.length !== 4) continue;
      const pct = Number(String(h.summary!.row[3]).replace("%", ""));
      expect(pct).toBeCloseTo(((h.a1 - h.a0) / (Math.PI * 2)) * 100, 1);
    }
    const ax = o.hits!.find((h) => h.summary!.row[0] === "A" && h.summary!.row[1] === "x")!;
    expect(ax.summary!.row[3]).toBe("50.0%");
  });
});
