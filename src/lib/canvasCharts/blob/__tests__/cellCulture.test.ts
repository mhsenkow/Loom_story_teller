/**
 * Petri dish (cellCulture): area-true cells, deterministic paint, hits per
 * cell, mini / empty / edge data, notes for dropped cells.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { cellCultureLayout } from "../cellCulture";
import { polygonArea, pointInPolygon, type BlobItem } from "../blobShared";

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

const columns = ["cell", "colony", "value", "previous", "nucleus"];
const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel"];
const rows: unknown[][] = Array.from({ length: 64 }, (_, i) => [names[i % 8], i % 3 === 0 ? "A" : "B", 4 + ((i * 17) % 40), 3, 1 + ((i * 7) % 9)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  o: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; ci?: number; si?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = o.mini ?? false;
  const w = o.w ?? (mini ? 180 : 720);
  const h = o.h ?? (mini ? 120 : 460);
  const ret = renderOddChart("cellCulture", recCtx(calls), data, columns, o.xi ?? 0, o.yi ?? 2, o.ci ?? 1, o.si ?? 4, w, h, mini ? 6 : 48, { colors, hits, axisFontSize: 13, ...o.extra }, mini);
  return { calls, hits, w, h, ret };
}

const finite = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));
const circles = (hits: HitTarget[]) => hits.filter((t): t is Extract<HitTarget, { shape: "circle" }> => t.shape === "circle");

describe("cellCulture", () => {
  it("cell membrane polygons are area-true (π r² = unit · value) and stay in the dish", () => {
    const items: BlobItem[] = Array.from({ length: 30 }, (_, i) => ({
      label: `C${i}`,
      value: 1 + ((i * 37) % 97),
      group: i % 4 === 0 ? "g0" : "g1",
      colorIndex: i % 4 === 0 ? 0 : 1,
      rowIndex: i,
    }));
    const L = cellCultureLayout(items, 300, 200, 160, false, true);
    expect(L.cells).toHaveLength(30);
    for (const c of L.cells) {
      const target = L.unitArea * c.item.value;
      expect(Math.abs(polygonArea(c.poly) - target) / target).toBeLessThan(0.01);
      for (const p of c.poly) expect(Math.hypot(p.x - 300, p.y - 200)).toBeLessThanOrEqual(160 * 1.02);
    }
    // Packing uses a meaningful share of the dish.
    const used = L.cells.reduce((a, c) => a + polygonArea(c.poly), 0);
    expect(used / (Math.PI * 160 * 160)).toBeGreaterThan(0.3);
    // Centers are not inside another cell (no swallowed cells).
    for (const a of L.cells) for (const b of L.cells) if (a !== b) expect(pointInPolygon({ x: a.x, y: a.y }, b.poly)).toBe(false);
  });

  it("draws one circle hit per cell with radius² ∝ aggregated value", () => {
    const { calls, hits } = render(rows);
    expect(finite(calls)).toBe(true);
    const cs = circles(hits);
    expect(cs).toHaveLength(8);
    const k = cs.map((t) => (t.r * t.r) / Number(t.summary?.row[1]));
    for (const v of k) expect(Math.abs(v / k[0]! - 1)).toBeLessThan(0.01);
    for (const t of cs) {
      expect(t.match[0]).toEqual([0, t.summary?.row[0]]);
      expect(t.summary?.columns.length).toBe(4);
    }
    const sums = new Map<string, number>();
    for (const r of rows) sums.set(String(r[0]), (sums.get(String(r[0])) ?? 0) + Number(r[2]));
    for (const t of cs) expect(t.summary?.row[1]).toBe(sums.get(String(t.summary?.row[0])));
    expect(texts(calls).some((s) => s.includes("Cell area"))).toBe(true);
  });

  it("is deterministic across repaints", () => {
    expect(JSON.stringify(render(rows).calls)).toBe(JSON.stringify(render(rows).calls));
  });

  it("mini draws no text, still hits, and is cheap", () => {
    const t0 = performance.now();
    const { calls, hits } = render(rows, { mini: true });
    expect(performance.now() - t0).toBeLessThan(60);
    expect(texts(calls)).toHaveLength(0);
    expect(circles(hits).length).toBe(8);
    expect(finite(calls)).toBe(true);
  });

  it("keeps names when legend is hidden and data labels are off", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls).join(" | ");
    for (const n of names) expect(t).toContain(n.slice(0, 3));
  });

  it("caps cells with Top N and names the rest; notes zero/negative cells", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 30 - i, 0, 2]);
    many.push(["Neg", "A", -4, 0, 1], ["Zero", "A", 0, 0, 1]);
    const { hits, calls } = render(many, { extra: { topN: 6 } });
    expect(circles(hits)).toHaveLength(6);
    const t = texts(calls).join(" ");
    expect(t).toMatch(/24 more cells not shown/);
    expect(t).toMatch(/2 zero\/negative cells/);
  });

  it("handles missing fields, empty, all-zero, nulls, one row and no size field", () => {
    const noX = render(rows, { xi: -1 });
    expect(noX.hits).toHaveLength(0);
    expect(texts(noX.calls).join(" ")).toMatch(/category/);
    for (const data of [[], [["A", "x", 0, 0, 0]], [["A", "x", -2, 0, 1]], [["A", null, null, null, null]]] as unknown[][][]) {
      const r = render(data);
      expect(circles(r.hits)).toHaveLength(0);
      expect(finite(r.calls)).toBe(true);
    }
    const one = render([["Solo", "A", 5, 0, 3]]);
    expect(circles(one.hits)).toHaveLength(1);
    expect(finite(one.calls)).toBe(true);
    const noSize = render(rows, { si: -1, ci: -1 });
    expect(circles(noSize.hits)).toHaveLength(8);
    expect(finite(noSize.calls)).toBe(true);
  });

  it("flags cells without a positive nucleus measure", () => {
    const data = rows.map((r) => (r[0] === "Alpha" ? [...r.slice(0, 4), -1] : r));
    expect(texts(render(data).calls).join(" ")).toMatch(/no positive nucleus value/);
  });

  it("opacity, palette and nucleus field change paint", () => {
    const base = JSON.stringify(render(rows).calls);
    expect(JSON.stringify(render(rows, { extra: { opacity: 0.25 } }).calls)).not.toBe(base);
    expect(JSON.stringify(render(rows, { extra: { colors: ["#111111", "#222222"] } }).calls)).not.toBe(base);
    expect(JSON.stringify(render(rows, { si: 3 }).calls)).not.toBe(base);
  });

  it("stays fast for 200 rows at full size", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`K${i}`, `G${i % 5}`, 1 + (i % 13), 0, 1 + (i % 4)]);
    render(big, { extra: { topN: 60 } });
    const t0 = performance.now();
    const { hits, calls } = render(big, { extra: { topN: 60 }, w: 721 });
    expect(performance.now() - t0).toBeLessThan(250);
    expect(circles(hits)).toHaveLength(60);
    expect(texts(calls).join(" ")).toMatch(/140 more cells/);
  });
  it("names tiny cells with leader tags (or numbered badges) so none go unlabeled", () => {
    const skew: unknown[][] = [["Giant", "A", 5000, 0, 1], ...Array.from({ length: 14 }, (_, i) => [`tiny${i}`, "B", 3 + i, 0, 1])];
    for (const w of [900, 420]) {
      const { calls } = render(skew, { w, extra: { legendPosition: "none", showDataLabels: false } });
      const t = texts(calls).join(" | ");
      for (let i = 0; i < 14; i++) expect(t).toContain(`tiny${i}`);
      expect(finite(calls)).toBe(true);
    }
  });
});
