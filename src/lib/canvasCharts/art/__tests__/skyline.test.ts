/**
 * City skyline (art chart): draws without throwing for typical / mini /
 * degenerate data, registers one in-bounds hit per building, honors opacity,
 * and never emits NaN geometry or labels.
 */
import { describe, it, expect } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";

type Rec = { fills: number; strokes: number; texts: string[]; bad: string[]; alphas: number[]; fonts: string[] };

function mockCtx(): { ctx: CanvasRenderingContext2D; rec: Rec } {
  const rec: Rec = { fills: 0, strokes: 0, texts: [], bad: [], alphas: [], fonts: [] };
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif", globalAlpha: 1 };
  const check = (name: string, args: unknown[]) => {
    if (args.some((a) => typeof a === "number" && !Number.isFinite(a))) rec.bad.push(name);
    if (name === "arc" && typeof args[2] === "number" && args[2] < 0) rec.bad.push("arc-neg");
  };
  const ctx = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "measureText") return (s: string) => ({ width: String(s).length * 7 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient")
          return (...a: unknown[]) => {
            check(prop, a);
            return gradient;
          };
        if (prop === "fillText")
          return (s: string, ...a: unknown[]) => {
            check(prop, a);
            rec.texts.push(String(s));
            rec.fonts.push(String(state.font));
          };
        if (prop === "fill" || prop === "fillRect")
          return (...a: unknown[]) => {
            check(prop, a);
            rec.fills++;
            rec.alphas.push(Number(state.globalAlpha));
          };
        if (prop === "stroke" || prop === "strokeRect")
          return (...a: unknown[]) => {
            check(prop, a);
            rec.strokes++;
          };
        if (prop in state) return state[prop];
        return (...a: unknown[]) => check(prop, a);
      },
      set(_t, prop: string, value) {
        state[prop] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, rec };
}

const columns = ["region", "group", "value", "other", "third", "longitude", "latitude", "when"];
const regions = ["North", "South", "East", "West", "Central"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [
  regions[i % regions.length],
  ["A", "B", "C"][i % 3],
  10 + ((i * 37) % 90),
  5 + ((i * 13) % 40),
  1 + ((i * 7) % 9),
  -74,
  40.7,
  `2024-${String((i % 12) + 1).padStart(2, "0")}-01`,
]);

function render(data: unknown[][], opts: Record<string, unknown> = {}, w = 720, h = 440, pad = 52, enc: [number, number, number, number] = [0, 2, -1, 3], mini = false) {
  const { ctx, rec } = mockCtx();
  const hits: HitTarget[] = [];
  renderOddChart("skyline", ctx, data, columns, enc[0], enc[1], enc[2], enc[3], w, h, pad, { hits, fieldNames: columns, axisFontSize: 16, ...opts } as never, mini);
  return { rec, hits, w, h };
}

function inBounds(hits: HitTarget[], w: number, h: number) {
  for (const t of hits) {
    if (t.shape !== "rect") continue;
    expect(Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.w) && Number.isFinite(t.h)).toBe(true);
    expect(t.x).toBeGreaterThanOrEqual(-2);
    expect(t.y).toBeGreaterThanOrEqual(-2);
    expect(t.x + t.w).toBeLessThanOrEqual(w + 2);
    expect(t.y + t.h).toBeLessThanOrEqual(h + 2);
    expect(t.match.length).toBeGreaterThan(0);
    expect(t.match[0]![0]).toBeGreaterThanOrEqual(0);
  }
}

describe("skyline", () => {
  it("paints a full-size city with one hit per building", () => {
    const { rec, hits, w, h } = render(rows);
    expect(rec.bad).toEqual([]);
    expect(rec.fills + rec.strokes).toBeGreaterThan(50);
    expect(hits.length).toBe(regions.length);
    inBounds(hits, w, h);
    expect(rec.texts).toEqual(expect.arrayContaining(regions));
    expect(rec.texts.some((t) => /NaN|Infinity|undefined/.test(t))).toBe(false);
    for (const f of rec.fonts) expect(Number(/(\d+(?:\.\d+)?)px/.exec(f)?.[1])).toBeGreaterThanOrEqual(15);
    const s = hits[0]!.summary!;
    expect(s.columns.length).toBe(3); // label, measure, lit-windows measure
  });

  it("building heights are monotonic in value", () => {
    const { hits } = render(rows);
    const byVal = hits.map((t) => ({ v: Number(t.summary!.row[1]), h: t.shape === "rect" ? t.h : 0 })).sort((a, b) => a.v - b.v);
    for (let i = 1; i < byVal.length; i++) expect(byVal[i]!.h).toBeGreaterThanOrEqual(byVal[i - 1]!.h);
  });

  it("draws a mini thumbnail without text and with hits", () => {
    const { rec, hits, w, h } = render(rows, {}, 180, 120, 6, [0, 2, -1, 3], true);
    expect(rec.texts).toEqual([]);
    expect(rec.fills).toBeGreaterThan(0);
    expect(hits.length).toBeGreaterThan(0);
    inBounds(hits, w, h);
  });

  it("returns an empty-state message for empty and missing-field data", () => {
    const e = render([]);
    expect(e.hits.length).toBe(0);
    expect(e.rec.texts.join(" ")).toMatch(/skyline/i);
    const neg = render(rows.map((r) => [r[0], r[1], -Math.abs(Number(r[2])), r[3]]));
    expect(neg.rec.texts.join(" ")).toMatch(/zero or negative/);
    expect(neg.rec.bad).toEqual([]);
  });

  it("handles single row, constant, null and zero data", () => {
    for (const data of [
      [["Solo", "A", 5, 2]],
      regions.map((r) => [r, "A", 7, 7]),
      regions.map((r) => [r, "A", null, null]),
      regions.map((r) => [r, "A", 0, 0]),
    ]) {
      const { rec, hits, w, h } = render(data as unknown[][]);
      expect(rec.bad).toEqual([]);
      expect(rec.texts.some((t) => /NaN|Infinity|undefined/.test(t))).toBe(false);
      inBounds(hits, w, h);
    }
  });

  it("notes buildings beyond Top N and non-positive categories", () => {
    const many = Array.from({ length: 200 }, (_, i) => [`B${i % 40}`, "A", (i % 40) - 3, i % 7]);
    const { rec, hits } = render(many, { topN: 10 });
    expect(hits.length).toBe(10);
    const all = rec.texts.join(" ");
    expect(all).toMatch(/\+26 more/);
    expect(all).toMatch(/4 ≤ 0 hidden/);
  });

  it("opacity changes mark alpha", () => {
    const a = render(rows, { opacity: 0.3 });
    const b = render(rows, { opacity: 1 });
    expect(a.rec.alphas.join()).not.toEqual(b.rec.alphas.join());
  });

  it("works without a secondary measure and with count", () => {
    const { rec, hits } = render(rows, {}, 720, 440, 52, [0, -1, -1, -1]);
    expect(rec.bad).toEqual([]);
    expect(hits.length).toBe(regions.length);
    expect(hits[0]!.summary!.columns.length).toBe(2);
  });

  it("renders 200 categories quickly", () => {
    const many = Array.from({ length: 200 }, (_, i) => [`Cat${i}`, "A", 1 + (i % 50), i % 9]);
    const t0 = performance.now();
    const { rec } = render(many, { topN: 60 }, 1200, 600, 52);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(rec.bad).toEqual([]);
  });
});
