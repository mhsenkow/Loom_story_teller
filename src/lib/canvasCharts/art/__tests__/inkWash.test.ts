/**
 * Ink wash (sumi-e line / area art chart): draws without throwing for
 * typical, mini, empty and degenerate data, never feeds non-finite geometry
 * to the context, registers in-bounds point hits, and stays deterministic.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";

const GEOM = new Set(["moveTo", "lineTo", "arc", "rect", "fillRect", "strokeRect", "quadraticCurveTo", "bezierCurveTo", "ellipse", "fillText", "createLinearGradient", "createRadialGradient"]);

function recCtx() {
  const calls: string[] = [];
  const bad: string[] = [];
  const texts: string[] = [];
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const ctx = new Proxy(state, {
    get(t, prop: string) {
      if (prop === "measureText") return (s: string) => ({ width: String(s).length * 6 });
      if (prop === "getLineDash") return () => [];
      if (prop in t) return t[prop];
      return (...args: unknown[]) => {
        calls.push(`${prop}(${args.map((a) => (typeof a === "number" ? a.toFixed(2) : String(a))).join(",")})`);
        if (GEOM.has(prop)) {
          const nums = (prop === "fillText" ? args.slice(1, 3) : args).filter((a) => typeof a === "number") as number[];
          if (nums.some((n) => !Number.isFinite(n))) bad.push(`${prop}(${args.join(",")})`);
          if (prop === "arc" && (args[2] as number) < 0) bad.push("negative arc radius");
          if (prop === "fillText") texts.push(String(args[0]));
        }
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return { addColorStop() {} };
        return undefined;
      };
    },
    set(t, prop: string, v) {
      t[prop] = v;
      if (prop === "fillStyle" || prop === "strokeStyle" || prop === "globalAlpha") calls.push(`${prop}=${String(v)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, bad, texts };
}

const columns = ["region", "group", "value", "other", "third", "lon", "lat", "when"];
const groups = ["A", "B", "C"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [
  "R" + (i % 5), groups[Math.floor(i / 20) % 3], 10 + ((i * 37) % 90), 1, 1, 0, 0, `2024-${String((i % 12) + 1).padStart(2, "0")}-01`,
]);

function render(data: unknown[][], enc: [number, number, number], mini = false, extra: Record<string, unknown> = {}) {
  const r = recCtx();
  const hits: HitTarget[] = [];
  const w = mini ? 180 : 640;
  const h = mini ? 120 : 420;
  renderOddChart("inkWash", r.ctx, data, columns, enc[0], enc[1], enc[2], -1, w, h, mini ? 6 : 56, { colors: ["#3366cc", "#dc3912", "#ff9900"], hits, ...extra }, mini);
  return { ...r, hits, w, h };
}

function expectClean(out: ReturnType<typeof render>) {
  expect(out.bad).toEqual([]);
  for (const t of out.texts) expect(t).not.toMatch(/NaN|Infinity/);
  for (const t of out.hits) {
    expect(t.shape).toBe("circle");
    if (t.shape !== "circle") continue;
    expect(Number.isFinite(t.cx) && Number.isFinite(t.cy) && Number.isFinite(t.r)).toBe(true);
    expect(t.cx - t.r).toBeGreaterThanOrEqual(-2);
    expect(t.cy - t.r).toBeGreaterThanOrEqual(-2);
    expect(t.cx + t.r).toBeLessThanOrEqual(out.w + 2);
    expect(t.cy + t.r).toBeLessThanOrEqual(out.h + 2);
    expect(t.match.length).toBeGreaterThan(0);
    for (const [c] of t.match) expect(c).toBeGreaterThanOrEqual(0);
  }
}

describe("inkWash", () => {
  it("paints multi-series wash with one hit per series point", () => {
    const out = render(rows, [7, 2, 1]);
    expectClean(out);
    // 12 months x 3 series
    expect(out.hits.length).toBe(36);
    expect(out.hits[0]!.summary?.columns.length).toBe(3);
    expect(out.calls.filter((c) => c.startsWith("fill(")).length).toBeGreaterThan(20);
    // Legend title + measure caption
    expect(out.texts).toContain("group");
    expect(out.texts.some((t) => /value/i.test(t))).toBe(true);
  });

  it("single series draws the hanko initial and peak label", () => {
    const out = render(rows, [7, 2, -1]);
    expectClean(out);
    expect(out.hits.length).toBe(12);
    expect(out.texts).toContain("V");
  });

  it("mini thumbnail draws no text but still registers hits", () => {
    const out = render(rows, [7, 2, 1], true);
    expectClean(out);
    expect(out.texts).toEqual([]);
    expect(out.hits.length).toBeGreaterThan(0);
  });

  it("returns a message for missing fields and empty / null data", () => {
    for (const [data, enc] of [
      [rows, [-1, 2, -1]],
      [rows, [7, -1, -1]],
      [[], [7, 2, 1]],
      [rows.map((r) => [...r.slice(0, 2), null, ...r.slice(3)]), [7, 2, 1]],
    ] as [unknown[][], [number, number, number]][]) {
      const out = render(data, enc);
      expect(out.bad).toEqual([]);
      expect(out.hits.length).toBe(0);
      expect(out.texts.length).toBeGreaterThan(0);
    }
  });

  it("handles single row, all-zero, constant and all-negative data", () => {
    const one = render([rows[0]!], [7, 2, 1]);
    expectClean(one);
    expect(one.hits.length).toBe(1);
    for (const v of [0, 5, -12]) {
      const out = render(rows.map((r) => [r[0], r[1], v, ...r.slice(3)]), [7, 2, 1]);
      expectClean(out);
      expect(out.hits.length).toBe(36);
    }
    const neg = render(rows.map((r) => [r[0], r[1], -Number(r[2]), ...r.slice(3)]), [7, 2, -1]);
    expectClean(neg);
    expect(neg.texts.some((t) => /zero line/.test(t))).toBe(true);
  });

  it("notes series beyond the cap instead of dropping them silently", () => {
    const many = Array.from({ length: 120 }, (_, i) => ["x", "S" + (i % 10), i, 0, 0, 0, 0, `2024-01-${String((i % 28) + 1).padStart(2, "0")}`]);
    const out = render(many, [7, 2, 1]);
    expectClean(out);
    expect(out.texts.some((t) => /\+4 more series/.test(t))).toBe(true);
  });

  it("is deterministic and honors opacity", () => {
    const a = render(rows, [7, 2, 1]).calls.join("|");
    const b = render(rows, [7, 2, 1]).calls.join("|");
    expect(a).toBe(b);
    const c = render(rows, [7, 2, 1], false, { opacity: 0.3 }).calls.join("|");
    expect(c).not.toBe(a);
  });

  it("renders 200 rows quickly", () => {
    const big = Array.from({ length: 200 }, (_, i) => ["x", groups[i % 3], Math.sin(i / 9) * 50 + 60, 0, 0, 0, 0, i]);
    const t0 = performance.now();
    const out = render(big, [7, 2, 1]);
    expectClean(out);
    expect(performance.now() - t0).toBeLessThan(250);
  });
});
