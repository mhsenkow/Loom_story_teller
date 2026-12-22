/**
 * Soap foam blob chart: drawn bubble AREA tracks value (measured polygon
 * areas vs targets), cells do not overlap, every bubble is identifiable with
 * the legend and data labels off, and painting is deterministic and fast.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { pointInPolygon, polygonArea, polygonLabelPoint } from "../blobShared";
import { roundConvex, soapFoamLayout } from "../soapFoam";

type Call = { op: string; args: unknown[] };

function recCtx(calls: Call[]): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "measureText") return (s: string) => ({ width: String(s).length * 7 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
        if (prop in state) return state[prop];
        return (...args: unknown[]) => {
          calls.push({ op: prop, args });
        };
      },
      set(_t, prop: string, value) {
        state[prop] = value;
        calls.push({ op: `=${prop}`, args: [value] });
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
}

const columns = ["region", "group", "value"];
const names = ["North", "South", "East", "West", "Central", "Isles", "Coast", "Delta", "Uplands", "Basin", "Plains", "Fjords"];
const rows: unknown[][] = Array.from({ length: 96 }, (_, i) => [names[i % names.length], "A", 4 + ((i * 17) % 40) + (i % names.length === 0 ? 30 : 0)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 640);
  const h = opts.h ?? (mini ? 120 : 420);
  renderOddChart("soapFoam", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, -1, -1, w, h, mini ? 6 : 56, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  return { calls, hits, w, h };
}

const finiteCalls = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));

function totals(data: unknown[][]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of data) m.set(String(r[0]), (m.get(String(r[0])) ?? 0) + Number(r[2]));
  return m;
}

describe("soapFoam layout (truthfulness)", () => {
  const box = { left: 40, top: 40, right: 600, bottom: 400 };
  for (const n of [1, 2, 5, 12, 30, 60]) {
    it(`drawn cell areas are ∝ value for ${n} bubble(s)`, () => {
      const values = Array.from({ length: n }, (_, i) => Math.round(5000 / Math.pow(i + 1, 0.85)) + 3);
      const L = soapFoamLayout(values, box, { seed: `t${n}` });
      expect(L.cells).toHaveLength(n);
      // Every target is unit · value.
      const unit = L.targets[0]! / values[0]!;
      L.targets.forEach((t, i) => expect(t / values[i]!).toBeCloseTo(unit, 6));
      // Measured drawn areas match targets.
      L.cells.forEach((c, i) => {
        const a = polygonArea(c);
        expect(Math.abs(a - L.targets[i]!) / L.targets[i]!).toBeLessThan(0.02);
        expect(a).toBeCloseTo(L.areas[i]!, 6);
      });
      expect(L.maxError).toBeLessThan(0.02);
      // Larger value → larger bubble.
      for (let i = 1; i < n; i++) if (values[i]! < values[i - 1]!) expect(polygonArea(L.cells[i]!)).toBeLessThan(polygonArea(L.cells[i - 1]!) * 1.03);
      // Inside the box.
      for (const c of L.cells) {
        for (const p of c) {
          expect(p.x).toBeGreaterThanOrEqual(box.left - 0.5);
          expect(p.x).toBeLessThanOrEqual(box.right + 0.5);
          expect(p.y).toBeGreaterThanOrEqual(box.top - 0.5);
          expect(p.y).toBeLessThanOrEqual(box.bottom + 0.5);
        }
      }
      // Cells don't overlap: each cell's label point lies in no other cell.
      L.cells.forEach((c, i) => {
        const lp = polygonLabelPoint(c);
        L.cells.forEach((d, j) => {
          if (i !== j) expect(pointInPolygon(lp, d)).toBe(false);
        });
      });
    });
  }

  it("mini layouts stay within a few percent", () => {
    const values = Array.from({ length: 14 }, (_, i) => 100 / (i + 1));
    const L = soapFoamLayout(values, { left: 6, top: 6, right: 174, bottom: 114 }, { mini: true, seed: "m" });
    expect(L.maxError).toBeLessThan(0.08);
  });

  it("roundConvex rounds corners and keeps area close", () => {
    const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const r = roundConvex(sq, 10);
    // Opening a square by ρ removes (4 − π)ρ² at the corners.
    expect(polygonArea(r)).toBeCloseTo(10000 - (4 - Math.PI) * 100, -1);
  });
});

describe("soapFoam render", () => {
  it("draws one polygon hit per bubble with aggregated values and every name", () => {
    const { calls, hits, w, h } = render(rows);
    expect(finiteCalls(calls)).toBe(true);
    const sums = totals(rows);
    const keys = new Set(hits.map((t) => t.match[0]![1]));
    expect(keys.size).toBe(names.length);
    for (const t of hits) {
      expect(t.shape).toBe("rect");
      expect(t.match[0]![0]).toBe(0);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
      expect(Number(t.summary?.row[1])).toBeCloseTo(sums.get(t.match[0]![1])!, 6);
      if (t.shape === "rect") {
        expect(t.x).toBeGreaterThanOrEqual(-2);
        expect(t.y).toBeGreaterThanOrEqual(-2);
        expect(t.x + t.w).toBeLessThanOrEqual(w + 2);
        expect(t.y + t.h).toBeLessThanOrEqual(h + 2);
      }
    }
    const t = texts(calls).join(" | ");
    for (const n of names) expect(t).toContain(n);
    expect(t).toMatch(/Bubble area/);
    expect(t).toMatch(/area error/);
  });

  it("keeps every bubble identifiable with legend none + data labels off", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls);
    for (const n of names) expect(t.some((s) => s.includes(n))).toBe(true);
    // Values hidden (no bare value text from the data).
    const sums = [...totals(rows).values()].map((v) => String(v));
    expect(t.filter((s) => sums.includes(s))).toHaveLength(0);
  });

  it("mini draws without text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finiteCalls(calls)).toBe(true);
  });

  it("is deterministic across repaints", () => {
    expect(JSON.stringify(render(rows).calls)).toBe(JSON.stringify(render(rows).calls));
  });

  it("returns empty states and notes zero / negative bubbles", () => {
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(finiteCalls(r.calls)).toBe(true);
    }
    const r = render([...rows, ["Sunk", "A", -50]]);
    expect(texts(r.calls).join(" ")).toMatch(/1 zero\/negative left out \(Sunk\)/);
  });

  it("handles a single bubble", () => {
    const { hits, calls } = render([["Only", "A", 7]]);
    expect(finiteCalls(calls)).toBe(true);
    expect(new Set(hits.map((t) => t.match[0]![1]))).toEqual(new Set(["Only"]));
  });

  it("lumps bubbles past Top N into an 'N more' bubble; notes them for mean", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 30 - i]);
    const sum = render(many, { extra: { topN: 6 } });
    expect(new Set(sum.hits.map((t) => t.match[0]![1])).size).toBe(6);
    expect(texts(sum.calls).join(" | ")).toMatch(/24 more/);
    const mean = render(many, { extra: { topN: 5, yAggregate: "mean" } });
    expect(texts(mean.calls).join(" ")).toMatch(/25 more not shown/);
  });

  it("opacity and palette change paint", () => {
    const styles = (c: Call[]) => JSON.stringify(c.filter((x) => x.op === "=fillStyle" || x.op === "=strokeStyle"));
    expect(styles(render(rows, { extra: { opacity: 0.2 } }).calls)).not.toBe(styles(render(rows, { extra: { opacity: 0.9 } }).calls));
    expect(styles(render(rows, { extra: { colors: ["#111111", "#eeeeee"] } }).calls)).not.toBe(styles(render(rows).calls));
  });

  it("stays fast for 200 rows (full) and minis", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`Perf${i % 40}`, "A", 1 + ((i * 7) % 13)]);
    const t0 = performance.now();
    render(big);
    const full = performance.now() - t0;
    const t1 = performance.now();
    render(big.map((r) => [`${r[0]}m`, r[1], r[2]]), { mini: true });
    const mini = performance.now() - t1;
    expect(full).toBeLessThan(250);
    expect(mini).toBeLessThan(60);
  });
});
