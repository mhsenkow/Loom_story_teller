/**
 * Goo clusters (metaballs): draws for typical / mini / edge data, keeps the
 * own iso-region of every fused blob area-true, registers one true-area hover
 * circle per blob, and is deterministic across repaints.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { gooLayout } from "../gooClusters";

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
const regions = ["North", "South", "East", "West", "Central", "Islands", "Coast", "Hills"];
const groups = ["Alpha", "Alpha", "Beta", "Beta", "Beta", "Gamma", "Alpha", "Gamma"];
const rows: unknown[][] = Array.from({ length: 64 }, (_, i) => [regions[i % 8], groups[i % 8], 5 + ((i * 17) % 40)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; ci?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 720);
  const h = opts.h ?? (mini ? 120 : 460);
  const msg = renderOddChart("gooClusters", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, opts.ci ?? 1, -1, w, h, mini ? 6 : 48, { colors, hits, axisFontSize: 13, ...opts.extra }, mini);
  return { calls, hits, w, h, msg };
}

function finiteCalls(calls: Call[]): boolean {
  return calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
}

function texts(calls: Call[]): string[] {
  return calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));
}

describe("gooClusters", () => {
  it("draws one true-area hover circle per blob, with the aggregated value", () => {
    const { calls, hits, w, h } = render(rows);
    expect(finiteCalls(calls)).toBe(true);
    const circles = hits.filter((t) => t.shape === "circle");
    expect(circles).toHaveLength(8);
    for (const t of circles) {
      if (t.shape !== "circle") continue;
      expect(t.match[0]![0]).toBe(0);
      expect(t.match[1]![0]).toBe(1);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
      expect(t.cx).toBeGreaterThan(0);
      expect(t.cx).toBeLessThan(w);
      expect(t.cy).toBeGreaterThan(0);
      expect(t.cy).toBeLessThan(h);
    }
    // Circle AREA ∝ value: r² / value is constant.
    const ratios = circles.map((t) => (t.shape === "circle" ? (t.r * t.r) / Number(t.summary?.row[1]) : 0));
    for (const q of ratios) expect(q / ratios[0]!).toBeCloseTo(1, 2);
    expect(texts(calls).some((s) => s.includes("North"))).toBe(true);
    expect(texts(calls).join(" ")).toMatch(/calibrated to ±/);
  });

  it("calibrates fused metaballs so each own region's area matches its target", () => {
    const items = [
      { label: "a", value: 100, group: "g" },
      { label: "b", value: 60, group: "g" },
      { label: "c", value: 30, group: "g" },
      { label: "d", value: 12, group: "g" },
      { label: "e", value: 80, group: "h" },
      { label: "f", value: 40, group: "h" },
      { label: "solo", value: 50, group: "k" },
    ];
    const L = gooLayout(items, { left: 0, top: 0, right: 640, bottom: 400 });
    expect(L.balls).toHaveLength(items.length);
    for (const b of L.balls) {
      // Target is the area-true circle; measured is the marching-squares region.
      expect(b.target).toBeCloseTo(L.unitArea * items[b.index]!.value, 3);
      expect(Math.abs(b.area - b.target) / b.target).toBeLessThan(0.06);
      // Fusing inflates area, so calibrated radii shrink (or stay for a lone ball).
      expect(b.r).toBeLessThanOrEqual(b.trueR * 1.02);
    }
    expect(L.maxError).toBeLessThan(0.06);
    // Monotonic: bigger value → bigger measured own area.
    const sorted = [...L.balls].sort((p, q) => items[p.index]!.value - items[q.index]!.value);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.area).toBeGreaterThan(sorted[i - 1]!.area);
    // Three groups → three separate masses; same-group balls fuse into one loop.
    expect(L.masses).toHaveLength(3);
    const g = L.masses.find((m) => m.key === "g")!;
    expect(g.contours.filter((c) => !c.hole)).toHaveLength(1);
    // A lone ball is exactly its circle at threshold 1.
    const solo = L.balls.find((b) => items[b.index]!.label === "solo")!;
    expect(solo.r).toBeCloseTo(solo.trueR, 6);
  });

  it("keeps a dense pack (enclosed interior blobs) area-true", () => {
    const items = Array.from({ length: 18 }, (_, i) => ({ label: `P${i}`, value: 300 + ((i * 37) % 120), group: "pack" }));
    const L = gooLayout(items, { left: 0, top: 0, right: 700, bottom: 420 });
    expect(L.masses).toHaveLength(1);
    expect(L.maxError).toBeLessThan(0.06);
    for (const b of L.balls) expect(Math.abs(b.area - b.target) / b.target).toBeLessThan(0.06);
  });

  it("one shared mass without a color field", () => {
    const { hits, calls } = render(rows, { ci: -1 });
    expect(hits.filter((t) => t.shape === "circle")).toHaveLength(8);
    expect(hits.every((t) => t.match.length === 1)).toBe(true);
    expect(texts(calls).join(" ")).toMatch(/one mass/);
  });

  it("mini mode draws without text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBe(8);
    expect(finiteCalls(calls)).toBe(true);
  });

  it("is deterministic across repaints", () => {
    const a = render(rows);
    const b = render(rows);
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls));
    expect(JSON.stringify(a.hits)).toBe(JSON.stringify(b.hits));
  });

  it("returns empty-state messages and never paints NaN", () => {
    const noX = render(rows, { xi: -1 });
    expect(noX.hits).toHaveLength(0);
    expect(texts(noX.calls).join(" ")).toMatch(/category/);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(texts(r.calls).join(" ")).toMatch(/Nothing to draw/);
      expect(finiteCalls(r.calls)).toBe(true);
    }
  });

  it("handles a single blob", () => {
    const { hits, calls } = render([["Only", "A", 7]]);
    expect(finiteCalls(calls)).toBe(true);
    expect(hits).toHaveLength(1);
  });

  it("caps at Top N, names what was dropped and notes negatives", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, i % 3 ? "A" : "B", 30 - i]);
    many.push(["Neg", "A", -5]);
    const { hits, calls } = render(many, { extra: { topN: 6 } });
    expect(hits).toHaveLength(6);
    const t = texts(calls).join(" | ");
    expect(t).toMatch(/24 more/);
    expect(t).toMatch(/Top 6/);
    expect(t).toMatch(/zero\/negative/);
  });

  it("keeps blobs identifiable with legend none + data labels off", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls);
    for (const r of regions) expect(t.some((s) => s.startsWith(r.slice(0, 3)))).toBe(true);
    // Group names are drawn under the masses instead of in a legend.
    expect(t).toContain("Alpha");
  });

  it("opacity changes paint", () => {
    const lo = render(rows, { extra: { opacity: 0.2 } }).calls.filter((c) => c.op === "=globalAlpha").map((c) => c.args[0]);
    const hi = render(rows, { extra: { opacity: 0.9 } }).calls.filter((c) => c.op === "=globalAlpha").map((c) => c.args[0]);
    expect(lo).not.toEqual(hi);
  });

  it("stays fast for 200 rows (full) and mini", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`K${i % 40}`, ["A", "B", "C", "D"][i % 4], 1 + (i % 13)]);
    render(big); // warm JIT
    const fresh: unknown[][] = big.map((r) => [r[0], r[1], Number(r[2]) + 0.5]);
    const t0 = performance.now();
    render(fresh, { w: 900, h: 560 });
    expect(performance.now() - t0).toBeLessThan(250);
    const t1 = performance.now();
    render(big.map((r) => [r[0], r[1], Number(r[2]) + 0.25]), { mini: true });
    expect(performance.now() - t1).toBeLessThan(60);
  });
});
