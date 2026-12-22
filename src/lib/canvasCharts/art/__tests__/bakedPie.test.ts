/**
 * Baked pie art chart: draws for typical / mini / edge data, registers
 * per-slice hits, keeps geometry finite, and is deterministic across repaints.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";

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

const columns = ["flavor", "group", "value"];
const flavors = ["Cherry", "Blueberry", "Apple", "Pumpkin", "Lime"];
const rows: unknown[][] = Array.from({ length: 40 }, (_, i) => [flavors[i % 5], "A", 5 + ((i * 17) % 40)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(data: unknown[][], opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; extra?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 640);
  const h = opts.h ?? (mini ? 120 : 420);
  renderOddChart("bakedPie", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, -1, -1, w, h, mini ? 6 : 56, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  return { calls, hits, w, h };
}

function finiteCalls(calls: Call[]): boolean {
  return calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
}

function texts(calls: Call[]): string[] {
  return calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));
}

describe("bakedPie", () => {
  it("draws a full-size pie with one arc hit per slice", () => {
    const { calls, hits, w, h } = render(rows);
    expect(finiteCalls(calls)).toBe(true);
    const arcs = hits.filter((t) => t.shape === "arc");
    expect(arcs).toHaveLength(5);
    for (const t of hits) {
      expect(t.match.length).toBeGreaterThan(0);
      expect(t.match[0]![0]).toBe(0);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
    }
    for (const t of arcs) {
      if (t.shape !== "arc") continue;
      expect(t.cx - t.r1).toBeGreaterThanOrEqual(-2);
      expect(t.cx + t.r1).toBeLessThanOrEqual(w + 2);
      expect(t.cy - t.r1).toBeGreaterThanOrEqual(-2);
      expect(t.cy + t.r1).toBeLessThanOrEqual(h + 2);
    }
    // Angles are proportional to values (monotonic truthfulness).
    const spans = arcs.map((t) => (t.shape === "arc" ? t.a1 - t.a0 : 0));
    const vals = arcs.map((t) => Number(t.summary?.row[1]));
    for (let i = 1; i < spans.length; i++) expect(spans[i]! <= spans[i - 1]! + 1e-9).toBe(vals[i]! <= vals[i - 1]!);
    expect(texts(calls).some((s) => s.includes("Cherry"))).toBe(true);
    expect(texts(calls).some((s) => s.includes("%"))).toBe(true);
    // Fonts respect the theme minimum.
    const fonts = calls.filter((c) => c.op === "=font").map((c) => String(c.args[0]));
    for (const f of fonts) expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
  });

  it("mini mode draws without text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finiteCalls(calls)).toBe(true);
  });

  it("is deterministic across repaints", () => {
    const a = render(rows).calls;
    const b = render(rows).calls;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("returns empty-state messages for missing field / no positive data", () => {
    const calls: Call[] = [];
    const ctx = recCtx(calls);
    const hits: HitTarget[] = [];
    renderOddChart("bakedPie", ctx, rows, columns, -1, 2, -1, -1, 640, 420, 56, { colors, hits }, false);
    expect(hits).toHaveLength(0);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(finiteCalls(r.calls)).toBe(true);
    }
  });

  it("handles a single slice as a whole pie", () => {
    const { hits, calls } = render([["Only", "A", 7]]);
    expect(finiteCalls(calls)).toBe(true);
    const arc = hits.find((t) => t.shape === "arc");
    expect(arc && arc.shape === "arc" ? arc.a1 - arc.a0 : 0).toBeCloseTo(Math.PI * 2, 5);
  });

  it("lumps slices past Top N into an 'N more' slice and notes negatives", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 30 - i]);
    many.push(["Neg", "A", -5]);
    const { hits, calls } = render(many, { extra: { topN: 6 } });
    expect(hits.filter((t) => t.shape === "arc")).toHaveLength(6);
    const t = texts(calls).join(" | ");
    expect(t).toMatch(/24 more/);
    expect(t).toMatch(/zero\/negative/);
  });

  it("notes hidden slices for non-additive aggregates", () => {
    const many: unknown[][] = Array.from({ length: 20 }, (_, i) => [`K${i}`, "A", 30 - i]);
    const { calls } = render(many, { extra: { topN: 5, yAggregate: "mean" } });
    expect(texts(calls).join(" ")).toMatch(/15 more not shown/);
  });

  it("opacity changes paint", () => {
    const lo = render(rows, { extra: { opacity: 0.2 } }).calls.filter((c) => c.op === "=globalAlpha").map((c) => c.args[0]);
    const hi = render(rows, { extra: { opacity: 0.9 } }).calls.filter((c) => c.op === "=globalAlpha").map((c) => c.args[0]);
    expect(lo).not.toEqual(hi);
  });

  it("stays fast for 200 rows", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`K${i % 40}`, "A", 1 + (i % 13)]);
    const t0 = performance.now();
    render(big);
    expect(performance.now() - t0).toBeLessThan(250);
  });
});
