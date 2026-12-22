/**
 * Pebble cairn: area-true stones (polygon area = value × unitArea), physically
 * plausible stacking (each stone rests on the one below, no overlap), honest
 * notes, identifiable marks with legend / labels off, deterministic paint.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { closedSplinePoints, polygonArea, type Pt } from "../blobShared";
import { pebbleCairnLayout, type PebbleLayout } from "../pebbleCairn";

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

const columns = ["stone", "group", "value"];
const names = ["Granite", "Slate", "Sandstone", "Jasper", "Basalt", "Serpentine", "Quartzite"];
const rows: unknown[][] = Array.from({ length: 42 }, (_, i) => [names[i % 7], "A", 3 + ((i * 17) % 40) * (1 + (i % 7))]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(data: unknown[][], opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; extra?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 760);
  const h = opts.h ?? (mini ? 120 : 480);
  renderOddChart("pebbleCairn", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, -1, -1, w, h, mini ? 6 : 56, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  return { calls, hits, w, h };
}

const finite = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));

const layoutOpts = { mini: false, measure: (s: string) => s.length * 7, lineH: 18, lines: 2, groundH: 40 };
const rect = { left: 40, top: 30, right: 840, bottom: 520 };

/** Vertical extent of a polygon on the line x (null when x misses it). */
function column(poly: Pt[], x: number): [number, number] | null {
  let top = Infinity;
  let bot = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    if ((p.x - x) * (q.x - x) > 0 || p.x === q.x) continue;
    const y = p.y + ((x - p.x) / (q.x - p.x)) * (q.y - p.y);
    top = Math.min(top, y);
    bot = Math.max(bot, y);
  }
  return top <= bot ? [top, bot] : null;
}

function xRange(poly: Pt[]): [number, number] {
  return [Math.min(...poly.map((p) => p.x)), Math.max(...poly.map((p) => p.x))];
}

function geometric(n: number, r: number) {
  return Array.from({ length: n }, (_, i) => ({ label: `Stone ${i + 1}`, value: Math.round(1000 * Math.pow(r, i)) + 1 }));
}

function checkAreas(layout: PebbleLayout, tol: number) {
  for (const s of layout.stones) {
    const target = s.value * layout.unitArea;
    expect(Math.abs(polygonArea(s.poly) - target) / target).toBeLessThan(tol);
    // The drawn curve (closed spline through the outline) keeps the area too.
    expect(Math.abs(polygonArea(closedSplinePoints(s.poly, 6)) - target) / target).toBeLessThan(0.02);
  }
}

describe("pebbleCairn layout", () => {
  it("stone area is exactly value × unitArea (cairn mode)", () => {
    const items = geometric(9, 0.7);
    const layout = pebbleCairnLayout(items, rect, layoutOpts);
    expect(layout.mode).toBe("cairn");
    expect(layout.stones).toHaveLength(9);
    checkAreas(layout, 1e-6);
    // Monotone: bigger value, bigger stone.
    for (let i = 1; i < layout.stones.length; i++) {
      expect(polygonArea(layout.stones[i]!.poly)).toBeLessThanOrEqual(polygonArea(layout.stones[i - 1]!.poly) + 1e-6);
    }
  });

  it("stone area stays proportional in beach rows (many pebbles)", () => {
    const layout = pebbleCairnLayout(geometric(36, 0.9), rect, layoutOpts);
    expect(layout.mode).toBe("beach");
    checkAreas(layout, 1e-6);
    for (const s of layout.stones) for (const p of s.poly) {
      expect(p.x).toBeGreaterThanOrEqual(rect.left - 1);
      expect(p.x).toBeLessThanOrEqual(rect.right + 1);
      expect(p.y).toBeGreaterThanOrEqual(rect.top - 1);
      expect(p.y).toBeLessThanOrEqual(rect.bottom + 1);
    }
  });

  it("stacks are physically plausible: each stone rests on one below, no overlaps, balanced", () => {
    for (const n of [2, 5, 9, 16, 24]) {
      const layout = pebbleCairnLayout(geometric(n, 0.8), rect, layoutOpts);
      const stones = layout.stones;
      for (const s of stones) {
        for (const p of s.poly) {
          expect(p.x).toBeGreaterThanOrEqual(rect.left - 1);
          expect(p.x).toBeLessThanOrEqual(rect.right + 1);
          expect(p.y).toBeGreaterThanOrEqual(rect.top - 1);
        }
        if (s.restsOn < 0) {
          // Base stones stand on the ground line.
          expect(Math.abs(Math.max(...s.poly.map((p) => p.y)) - layout.groundY)).toBeLessThan(0.5);
          continue;
        }
        const below = stones[s.restsOn]!;
        expect(below.stack).toBe(s.stack);
        expect(below.value).toBeGreaterThanOrEqual(s.value); // largest at the base
        // Touching: the smallest vertical gap to the supporting stone is ~0.
        const [l1, r1] = xRange(s.poly);
        const [l2, r2] = xRange(below.poly);
        let minGap = Infinity;
        for (let k = 1; k < 60; k++) {
          const x = Math.max(l1, l2) + ((Math.min(r1, r2) - Math.max(l1, l2)) * k) / 60;
          const a = column(s.poly, x);
          const b = column(below.poly, x);
          if (a && b) minGap = Math.min(minGap, b[0] - a[1]);
        }
        expect(minGap).toBeGreaterThan(-0.5);
        expect(minGap).toBeLessThan(1);
        // Balanced: the centroid sits over the supporting stone.
        expect(s.centroid.x).toBeGreaterThan(l2);
        expect(s.centroid.x).toBeLessThan(r2);
      }
      // No two stones in a cairn overlap.
      for (let i = 0; i < stones.length; i++) {
        for (let j = i + 1; j < stones.length; j++) {
          const A = stones[i]!;
          const B = stones[j]!;
          if (A.stack !== B.stack) continue;
          const [la, ra] = xRange(A.poly);
          const [lb, rb] = xRange(B.poly);
          const lo = Math.max(la, lb);
          const hi = Math.min(ra, rb);
          for (let k = 1; k < 40 && hi > lo; k++) {
            const x = lo + ((hi - lo) * k) / 40;
            const a = column(A.poly, x);
            const b = column(B.poly, x);
            if (!a || !b) continue;
            const overlap = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
            expect(overlap).toBeLessThan(0.5);
          }
        }
      }
    }
  });

  it("is deterministic", () => {
    const a = pebbleCairnLayout(geometric(12, 0.8), rect, layoutOpts);
    const b = pebbleCairnLayout(geometric(12, 0.8), rect, layoutOpts);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("pebbleCairn drawer", () => {
  it("draws one stone per category with hover summaries and engraved names", () => {
    const { calls, hits } = render(rows);
    expect(finite(calls)).toBe(true);
    const labels = new Set(hits.map((t) => t.match[0]![1]));
    expect(labels.size).toBe(7);
    for (const t of hits) {
      expect(t.match[0]![0]).toBe(0);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
      expect(typeof t.summary?.row[1]).toBe("number");
    }
    const t = texts(calls);
    for (const n of names) expect(t.some((s) => s.includes(n.slice(0, 4)))).toBe(true);
    const fonts = calls.filter((c) => c.op === "=font").map((c) => String(c.args[0]));
    for (const f of fonts) expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
  });

  it("mini draws no text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finite(calls)).toBe(true);
  });

  it("keeps every stone named with legend none and data labels off", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls).join(" | ");
    for (const n of names) expect(t).toContain(n.slice(0, 4));
    expect(t).not.toMatch(/\b\d{2,}\b(?! more)/);
  });

  it("notes Top N drops and zero / negative categories", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 60 - i]);
    many.push(["Neg", "A", -5], ["Zero", "A", 0]);
    const { calls, hits } = render(many, { extra: { topN: 6 } });
    expect(new Set(hits.map((h) => h.match[0]![1])).size).toBe(6);
    const t = texts(calls).join(" ");
    expect(t).toMatch(/24 more not shown/);
    expect(t).toMatch(/2 zero\/negative/);
  });

  it("aggregation changes the stones", () => {
    const sum = render(rows).hits.map((h) => h.summary?.row[1]);
    const mean = render(rows, { extra: { yAggregate: "mean" } }).hits.map((h) => h.summary?.row[1]);
    const count = render(rows, { extra: { yAggregate: "count" } }).hits.map((h) => h.summary?.row[1]);
    expect(sum).not.toEqual(mean);
    expect(count.every((v) => v === 6)).toBe(true);
  });

  it("returns empty-state messages and never paints NaN", () => {
    const missing = render(rows, { xi: -1 });
    expect(missing.hits).toHaveLength(0);
    expect(texts(missing.calls).join(" ")).toMatch(/category/);
    expect(texts(render([["A", "x", -3]]).calls).join(" ")).toMatch(/zero or negative/);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(finite(r.calls)).toBe(true);
    }
    const one = render([["Only", "A", 7]]);
    expect(finite(one.calls)).toBe(true);
    expect(one.hits.length).toBeGreaterThan(0);
  });

  it("opacity and palette change paint; repaint is identical", () => {
    const digest = (extra: Record<string, unknown>) => JSON.stringify(render(rows, { extra }).calls);
    expect(digest({ opacity: 0.3 })).not.toBe(digest({ opacity: 0.9 }));
    expect(JSON.stringify(render(rows, { extra: { colors: ["#000000", "#ffffff"] } }).calls)).not.toBe(digest({}));
    expect(digest({})).toBe(digest({}));
  });

  it("stays fast for 200 rows (full) and mini", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`K${i % 40}`, "A", 1 + (i % 13)]);
    render(big);
    const t0 = performance.now();
    render(big);
    const full = performance.now() - t0;
    const t1 = performance.now();
    render(big, { mini: true });
    const mini = performance.now() - t1;
    expect(full).toBeLessThan(150);
    expect(mini).toBeLessThan(40);
  });
});
