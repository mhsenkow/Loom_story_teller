/**
 * Tree rings (art chart): draws without throwing for typical / mini /
 * degenerate data, registers one in-bounds annulus hit per ring, ring width
 * grows with value, honors opacity, and never emits NaN geometry or labels.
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
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [
  ["North", "South", "East"][i % 3],
  ["A", "B", "C"][i % 3],
  10 + ((i * 37) % 90),
  5 + ((i * 13) % 40),
  1 + ((i * 7) % 9),
  -74,
  40.7,
  `2024-${String((i % 12) + 1).padStart(2, "0")}-01`,
]);

function render(data: unknown[][], opts: Record<string, unknown> = {}, w = 720, h = 440, pad = 52, enc: [number, number] = [7, 2], mini = w < 300) {
  const { ctx, rec } = mockCtx();
  const hits: HitTarget[] = [];
  renderOddChart("treeRings", ctx, data, columns, enc[0], enc[1], -1, -1, w, h, pad, { hits, fieldNames: columns, axisFontSize: 16, ...opts } as never, mini);
  return { rec, hits, w, h };
}

function arcs(hits: HitTarget[]) {
  return hits.filter((t): t is Extract<HitTarget, { shape: "arc" }> => t.shape === "arc");
}

function inBounds(hits: HitTarget[], w: number, h: number) {
  for (const t of arcs(hits)) {
    for (const v of [t.cx, t.cy, t.r0, t.r1]) expect(Number.isFinite(v)).toBe(true);
    expect(t.r0).toBeGreaterThanOrEqual(0);
    expect(t.r1).toBeGreaterThan(t.r0);
    expect(t.cx - t.r1).toBeGreaterThanOrEqual(-2);
    expect(t.cy - t.r1).toBeGreaterThanOrEqual(-2);
    expect(t.cx + t.r1).toBeLessThanOrEqual(w + 2);
    expect(t.cy + t.r1).toBeLessThanOrEqual(h + 2);
    expect(t.match.length).toBeGreaterThan(0);
    for (const [col] of t.match) expect(col).toBeGreaterThanOrEqual(0);
  }
}

describe("treeRings", () => {
  it("draws one ring per period with labels, notes and in-bounds hits", () => {
    const { rec, hits, w, h } = render(rows);
    expect(rec.bad).toEqual([]);
    expect(rec.fills + rec.strokes).toBeGreaterThan(20);
    expect(arcs(hits)).toHaveLength(12);
    inBounds(hits, w, h);
    expect(rec.texts.some((t) => t.startsWith("Widest"))).toBe(true);
    expect(rec.texts.some((t) => t.startsWith("Narrowest"))).toBe(true);
    expect(rec.texts.some((t) => /One ring per when/.test(t))).toBe(true);
    for (const f of rec.fonts) expect(Number(/(\d+(?:\.\d+)?)px/.exec(f)?.[1])).toBeGreaterThanOrEqual(15);
    expect(rec.texts.filter((t) => /NaN|Infinity|undefined/.test(t))).toEqual([]);
    const s = arcs(hits)[0]!.summary!;
    expect(s.columns).toHaveLength(2);
    expect(s.row[0]).toBe("2024-01-01");
  });

  it("orders rings pith → bark and widens monotonically with value", () => {
    const data = [5, 1, 3, 9, 2].map((v, i) => ["r", "A", v, 0, 0, 0, 0, `2024-0${i + 1}-01`]);
    const a = arcs(render(data).hits);
    expect(a.map((t) => t.match[0]![1])).toEqual(["2024-01-01", "2024-02-01", "2024-03-01", "2024-04-01", "2024-05-01"]);
    for (let i = 1; i < a.length; i++) expect(a[i]!.r0).toBeCloseTo(a[i - 1]!.r1, 6);
    const width = (t: (typeof a)[number]) => t.r1 - t.r0;
    const byVal = [...a].sort((p, q) => Number(p.summary!.row[1]) - Number(q.summary!.row[1]));
    for (let i = 1; i < byVal.length; i++) expect(width(byVal[i]!)).toBeGreaterThan(width(byVal[i - 1]!));
  });

  it("mini: draws, registers hits, no text", () => {
    const { rec, hits, w, h } = render(rows, {}, 180, 120, 6);
    expect(rec.fills).toBeGreaterThan(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(rec.texts).toEqual([]);
    inBounds(hits, w, h);
  });

  it("merges many periods into capped rings with a note (no silent drop)", () => {
    const many = Array.from({ length: 300 }, (_, i) => ["r", "A", 1 + (i % 17), 0, 0, 0, 0, `band-${String(i).padStart(3, "0")}`]);
    const { rec, hits, w, h } = render(many);
    const a = arcs(hits);
    expect(a.length).toBeLessThanOrEqual(80);
    expect(a.length).toBeGreaterThan(10);
    expect(rec.texts.some((t) => /300 periods merged/.test(t))).toBe(true);
    expect(String(a[0]!.summary!.row[0])).toMatch(/–/);
    inBounds(hits, w, h);
    expect(rec.bad).toEqual([]);
  });

  it("draws ≤0 periods as scars and says so", () => {
    const data = [5, -3, 4, 0, 6].map((v, i) => ["r", "A", v, 0, 0, 0, 0, `2024-0${i + 1}-01`]);
    const { rec, hits } = render(data);
    expect(arcs(hits)).toHaveLength(5);
    expect(rec.texts.some((t) => /2 rings ≤ 0 drawn as thin dark scars/.test(t))).toBe(true);
    expect(rec.bad).toEqual([]);
  });

  it("honors opacity", () => {
    const lo = render(rows, { opacity: 0.2, opacityUserSet: true }).rec.alphas;
    const hi = render(rows, { opacity: 0.9, opacityUserSet: true }).rec.alphas;
    expect(lo).not.toEqual(hi);
  });

  it("is deterministic across repaints", () => {
    const a = render(rows);
    const b = render(rows);
    expect(JSON.stringify(a.hits)).toEqual(JSON.stringify(b.hits));
    expect(a.rec.texts).toEqual(b.rec.texts);
  });

  const mk = (n: number, f: (i: number) => unknown) =>
    Array.from({ length: n }, (_, i) => ["r", "A", f(i), 0, 0, 0, 0, `2024-${String((i % 12) + 1).padStart(2, "0")}-01`]);
  const cases: [string, unknown[][]][] = [
    ["empty", []],
    ["single row", mk(1, () => 5)],
    ["all zero", mk(12, () => 0)],
    ["all negative", mk(12, (i) => -1 - i)],
    ["all null", mk(12, () => null)],
    ["constant", mk(12, () => 7)],
    ["huge", mk(12, (i) => 1e300 * (i + 1))],
  ];
  for (const [name, data] of cases) {
    for (const mini of [false, true]) {
      it(`degenerate: ${name}${mini ? " (mini)" : ""}`, () => {
        const w = mini ? 180 : 720;
        const h = mini ? 120 : 440;
        let out: ReturnType<typeof render> | undefined;
        expect(() => (out = render(data, {}, w, h, mini ? 6 : 52))).not.toThrow();
        expect(out!.rec.bad).toEqual([]);
        expect(out!.rec.texts.filter((t) => /NaN|Infinity|undefined/.test(t))).toEqual([]);
        inBounds(out!.hits, w, h);
      });
    }
  }

  it("missing fields return an explanation instead of drawing", () => {
    const { rec, hits } = render(rows, {}, 720, 440, 52, [7, -1]);
    expect(hits).toEqual([]);
    expect(rec.texts.join(" ")).toMatch(/order column and a numeric value/);
  });
});
