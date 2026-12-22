/**
 * Cross-stitch art chart: heatmap (column × row) and waffle (one category)
 * modes draw stitches, register in-bounds hits, and survive degenerate data.
 */
import { describe, it, expect } from "vitest";
import { renderOddChart } from "../../oddRender";
import type { HitTarget } from "../../../chartTooltip";
import { relativeLuminance } from "../../../chartInk";
import { __crossStitchInternals } from "../crossStitch";
import type { OddEnv } from "../../oddShared";

type Rec = { ctx: CanvasRenderingContext2D; fills: number; strokes: number; texts: string[]; bad: string[] };

function mockCtx(): Rec {
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const rec: Rec = { ctx: null as unknown as CanvasRenderingContext2D, fills: 0, strokes: 0, texts: [], bad: [] };
  rec.ctx = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "measureText") return (s: string) => ({ width: String(s).length * 6 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
        if (prop in state) return state[prop];
        return (...args: unknown[]) => {
          if (prop === "fill" || prop === "fillRect") rec.fills++;
          if (prop === "stroke" || prop === "strokeRect") rec.strokes++;
          if (prop === "fillText") rec.texts.push(String(args[0]));
          for (const a of args) if (typeof a === "number" && !Number.isFinite(a)) rec.bad.push(`${prop}(${args.join(",")})`);
          if ((prop === "arc" || prop === "ellipse") && args.slice(2, prop === "arc" ? 3 : 4).some((r) => typeof r === "number" && r < 0)) rec.bad.push(`${prop} negative radius`);
        };
      },
      set(_t, prop: string, value) {
        state[prop] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return rec;
}

const columns = ["region", "group", "value", "other", "third", "longitude", "latitude", "when"];
const regions = ["North", "South", "East", "West", "Central"];
const groups = ["A", "B", "C"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [regions[i % 5], groups[i % 3], 10 + ((i * 37) % 90), 5, 1, 0, 0, "2024-01-01"]);

function draw(data: unknown[][], enc: [number, number, number], mini = false, extra: Record<string, unknown> = {}) {
  const rec = mockCtx();
  const hits: HitTarget[] = [];
  const w = mini ? 180 : 640;
  const h = mini ? 120 : 420;
  renderOddChart("crossStitch", rec.ctx, data, columns, enc[0], enc[1], enc[2], -1, w, h, mini ? 6 : 56, { colors: ["#3366cc", "#dc3912", "#ff9900"], hits, ...extra }, mini);
  return { rec, hits, w, h };
}

function inBounds(hits: HitTarget[], w: number, h: number) {
  for (const t of hits) {
    expect(t.shape).toBe("rect");
    if (t.shape !== "rect") continue;
    for (const v of [t.x, t.y, t.w, t.h]) expect(Number.isFinite(v)).toBe(true);
    expect(t.x).toBeGreaterThanOrEqual(-2);
    expect(t.y).toBeGreaterThanOrEqual(-2);
    expect(t.x + t.w).toBeLessThanOrEqual(w + 2);
    expect(t.y + t.h).toBeLessThanOrEqual(h + 2);
    expect(t.match.length).toBeGreaterThan(0);
  }
}

describe("crossStitch", () => {
  it("heatmap: one hit per (column, row) cell with a tooltip summary", () => {
    const { rec, hits, w, h } = draw(rows, [0, 2, 1]);
    expect(rec.bad).toEqual([]);
    expect(rec.fills + rec.strokes).toBeGreaterThan(50);
    // 5 regions × 3 groups, but i%5 and i%3 pair every combination over 60 rows.
    expect(hits.length).toBe(15);
    inBounds(hits, w, h);
    const t = hits[0]!;
    expect(t.match.map(([c]) => c).sort()).toEqual([0, 1]);
    expect(t.summary?.columns.length).toBe(3);
    expect(rec.texts).toContain("North");
    expect(rec.texts.some((s) => s.startsWith("Peak:"))).toBe(true);
  });

  it("waffle: 100 blocks, shares in the legend", () => {
    const { rec, hits, w, h } = draw(rows, [0, 2, -1]);
    expect(rec.bad).toEqual([]);
    expect(hits.length).toBe(100);
    inBounds(hits, w, h);
    expect(rec.texts.some((s) => s.includes("1 block"))).toBe(true);
  });

  it("waffle groups categories beyond Top N as 'more' and says so", () => {
    const many = Array.from({ length: 40 }, (_, i) => [`K${i}`, "A", 1 + i, 0, 0, 0, 0, ""]);
    const { rec, hits } = draw(many, [0, 2, -1], false, { topN: 5 });
    expect(rec.bad).toEqual([]);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(100); // grey "more" blocks carry no row match
    expect(rec.texts.some((s) => s.includes("more"))).toBe(true);
  });

  it("minis draw and register hits without text", () => {
    for (const ci of [1, -1]) {
      const { rec, hits, w, h } = draw(rows, [0, 2, ci], true);
      expect(rec.bad).toEqual([]);
      expect(rec.fills + rec.strokes).toBeGreaterThan(0);
      expect(hits.length).toBeGreaterThan(0);
      expect(rec.texts).toEqual([]);
      inBounds(hits, w, h);
    }
  });

  it("handles empty, single, all-null, all-negative, constant and many-item data", () => {
    const cases: [unknown[][], [number, number, number]][] = [
      [[], [0, 2, 1]],
      [[], [0, 2, -1]],
      [[["Solo", "A", 5, 0, 0, 0, 0, ""]], [0, 2, 1]],
      [[["Solo", "A", 5, 0, 0, 0, 0, ""]], [0, 2, -1]],
      [rows.map((r) => [r[0], r[1], null, 0, 0, 0, 0, ""]), [0, 2, 1]],
      [rows.map((r) => [r[0], r[1], null, 0, 0, 0, 0, ""]), [0, 2, -1]],
      [rows.map((r) => [r[0], r[1], -Number(r[2]), 0, 0, 0, 0, ""]), [0, 2, 1]],
      [rows.map((r) => [r[0], r[1], -Number(r[2]), 0, 0, 0, 0, ""]), [0, 2, -1]],
      [rows.map((r) => [r[0], r[1], 0, 0, 0, 0, 0, ""]), [0, 2, 1]],
      [rows.map((r) => [r[0], r[1], 7, 0, 0, 0, 0, ""]), [0, 2, 1]],
      [Array.from({ length: 200 }, (_, i) => [`C${i % 40}`, `R${i % 17}`, i, 0, 0, 0, 0, ""]), [0, 2, 1]],
      [rows, [0, -1, 1]],
      [rows, [0, -1, -1]],
    ];
    for (const [data, enc] of cases) {
      for (const mini of [false, true]) {
        const { rec, hits, w, h } = draw(data, enc, mini);
        expect(rec.bad).toEqual([]);
        for (const s of rec.texts) expect(s).not.toMatch(/NaN|Infinity/);
        inBounds(hits, w, h);
      }
    }
  });

  it("all-negative heatmap explains the ramp", () => {
    const neg = rows.map((r) => [r[0], r[1], -Number(r[2]), 0, 0, 0, 0, ""]);
    const { rec, hits } = draw(neg, [0, 2, 1]);
    expect(hits.length).toBe(15);
    expect(rec.texts.some((s) => s.includes("negatives"))).toBe(true);
  });

  it("is fast enough for 200 rows at full size", () => {
    const big = Array.from({ length: 200 }, (_, i) => [`C${i % 12}`, `R${i % 10}`, i, 0, 0, 0, 0, ""]);
    const t0 = performance.now();
    draw(big, [0, 2, 1]);
    expect(performance.now() - t0).toBeLessThan(200);
  });

  it("thread ramp contrast against the cloth grows monotonically", () => {
    for (const light of [true, false]) {
      const env = {
        single: "#3366cc",
        ink: light
          ? { bg: "#ffffff", text: "#111111", muted: "#666666", border: "#dddddd", light: true }
          : { bg: "#101014", text: "#f2f2f2", muted: "#999999", border: "#333333", light: false },
      } as unknown as OddEnv;
      const cloth = __crossStitchInternals.clothColor(env);
      const lc = relativeLuminance(cloth);
      let prev = -1;
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const d = Math.abs(relativeLuminance(__crossStitchInternals.threadRamp(env, cloth, t)) - lc);
        expect(d).toBeGreaterThanOrEqual(prev - 1e-3);
        prev = d;
      }
    }
  });
});
