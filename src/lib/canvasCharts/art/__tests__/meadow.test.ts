/**
 * Flower meadow (art chart): draws without throwing for typical / mini /
 * degenerate data, registers one in-bounds hit per flower, keeps stem
 * height monotonic in the value, honors opacity + legend, notes dropped
 * flowers, and never emits NaN geometry or labels.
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
    if (name === "ellipse" && ((args[2] as number) < 0 || (args[3] as number) < 0)) rec.bad.push("ellipse-neg");
    if (name === "createRadialGradient" && ((args[2] as number) < 0 || (args[5] as number) < 0)) rec.bad.push("gradient-neg");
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

function render(
  data: unknown[][],
  opts: Record<string, unknown> = {},
  enc: [number, number, number, number] = [0, 2, 1, 3],
  mini = false,
  w = mini ? 180 : 720,
  h = mini ? 120 : 440,
) {
  const { ctx, rec } = mockCtx();
  const hits: HitTarget[] = [];
  renderOddChart("meadow", ctx, data, columns, enc[0], enc[1], enc[2], enc[3], w, h, mini ? 6 : 52, { hits, fieldNames: columns, axisFontSize: 16, ...opts } as never, mini);
  return { rec, hits, w, h };
}

function checkHits(hits: HitTarget[], w: number, h: number) {
  for (const t of hits) {
    expect(t.shape).toBe("circle");
    if (t.shape !== "circle") continue;
    expect(Number.isFinite(t.cx) && Number.isFinite(t.cy) && Number.isFinite(t.r)).toBe(true);
    expect(t.cx).toBeGreaterThanOrEqual(-2);
    expect(t.cy).toBeGreaterThanOrEqual(-2);
    expect(t.cx).toBeLessThanOrEqual(w + 2);
    expect(t.cy).toBeLessThanOrEqual(h + 2);
    expect(t.match.length).toBeGreaterThan(0);
    expect(t.match[0]![0]).toBeGreaterThanOrEqual(0);
    expect(t.summary?.columns.length).toBe(t.summary?.row.length);
  }
}

describe("meadow", () => {
  it("plants one flower per category with tooltip-ready hits", () => {
    const { rec, hits, w, h } = render(rows);
    expect(hits).toHaveLength(regions.length);
    checkHits(hits, w, h);
    expect(new Set(hits.map((t) => t.match[0]![1]))).toEqual(new Set(regions));
    expect(rec.fills + rec.strokes).toBeGreaterThan(3);
    expect(rec.bad).toEqual([]);
    for (const f of rec.fonts) expect(Number(/(\d+(?:\.\d+)?)px/.exec(f)?.[1] ?? 0)).toBeGreaterThanOrEqual(15);
    // Plant tags name every flower.
    for (const r of regions) expect(rec.texts).toContain(r);
  });

  it("stem height is monotonic in the value (taller value → higher bloom)", () => {
    const data = [
      ["North", "A", 10],
      ["South", "A", 40],
      ["East", "A", 90],
    ].map((r) => [...r, 1, 1, 0, 0, "2024-01-01"]);
    const { hits } = render(data, {}, [0, 2, -1, -1]);
    const y = (k: string) => {
      const t = hits.find((x) => x.match[0]![1] === k)!;
      return t.shape === "circle" ? t.cy : NaN;
    };
    expect(y("East")).toBeLessThan(y("South"));
    expect(y("South")).toBeLessThan(y("North"));
  });

  it("thumbnail: draws, skips text, still registers hits", () => {
    const { rec, hits, w, h } = render(rows, {}, [0, 2, 1, 3], true);
    expect(rec.fills + rec.strokes).toBeGreaterThan(0);
    expect(rec.texts).toEqual([]);
    expect(hits.length).toBeGreaterThan(0);
    checkHits(hits, w, h);
  });

  it("caps many flowers with an N more note instead of dropping silently", () => {
    const many = Array.from({ length: 80 }, (_, i) => [`F${i}`, "A", i + 1, 1, 1, 0, 0, "2024-01-01"]);
    const { rec, hits, w, h } = render(many, { topN: 20 });
    expect(hits).toHaveLength(20);
    checkHits(hits, w, h);
    expect(rec.texts.some((t) => /\+60 more/.test(t))).toBe(true);
    expect(rec.bad).toEqual([]);
  });

  it("notes zero / negative categories it cannot grow", () => {
    const data = [
      ["North", "A", 10],
      ["South", "A", -5],
    ].map((r) => [...r, 1, 1, 0, 0, "2024-01-01"]);
    const { rec, hits } = render(data, {}, [0, 2, -1, -1]);
    expect(hits).toHaveLength(1);
    expect(rec.texts.some((t) => /zero or negative/.test(t))).toBe(true);
  });

  it("honors opacity", () => {
    const a = render(rows, { opacity: 0.3 }).rec.alphas;
    const b = render(rows, { opacity: 0.9 }).rec.alphas;
    expect(a).not.toEqual(b);
  });

  it("draws a color legend unless legend is hidden", () => {
    const shown = render(rows).rec.texts;
    const hidden = render(rows, { legendPosition: "none" }).rec.texts;
    expect(shown).toContain("group");
    expect(hidden).not.toContain("group");
  });

  it("is deterministic across repaints", () => {
    const a = render(rows);
    const b = render(rows);
    expect(a.rec.fills).toBe(b.rec.fills);
    expect(a.hits.map((t) => (t.shape === "circle" ? [t.cx, t.cy, t.r] : []))).toEqual(b.hits.map((t) => (t.shape === "circle" ? [t.cx, t.cy, t.r] : [])));
  });

  const mk = (n: number, f: (i: number) => unknown) =>
    Array.from({ length: n }, (_, i) => [["North", "South", "East"][i % 3], ["A", "B"][i % 2], f(i), f(i), 1, 0, 0, "2024-01-01"]);
  const degenerate: [string, unknown[][]][] = [
    ["empty", []],
    ["single row", mk(1, () => 5)],
    ["all zero", mk(12, () => 0)],
    ["all negative", mk(12, (i) => -1 - i)],
    ["all null", mk(12, () => null)],
    ["constant", mk(12, () => 7)],
    ["huge", mk(9, (i) => 1e300 * (i + 1))],
  ];
  for (const mini of [false, true]) {
    it.each(degenerate)(`degenerate %s (mini=${mini})`, (_name, data) => {
      const { rec, hits, w, h } = render(data, {}, [0, 2, 1, 3], mini);
      expect(rec.bad).toEqual([]);
      expect(rec.texts.filter((t) => /NaN|Infinity|undefined/.test(t))).toEqual([]);
      checkHits(hits, w, h);
    });
  }

  it("no x field → empty-state message, no hits", () => {
    const { hits } = render(rows, {}, [-1, 2, -1, -1]);
    expect(hits).toHaveLength(0);
  });
});
