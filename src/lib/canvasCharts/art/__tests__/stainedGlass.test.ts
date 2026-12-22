import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { squarify } from "../stainedGlass";

type Rec = { fills: number; strokes: number; texts: string[]; fonts: string[]; bad: number; alphas: number[] };

/** Proxy 2D context that records paint calls and flags non-finite geometry. */
function mockCtx(): { ctx: CanvasRenderingContext2D; rec: Rec } {
  const rec: Rec = { fills: 0, strokes: 0, texts: [], fonts: [], bad: 0, alphas: [] };
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif", globalAlpha: 1 };
  const check = (...a: unknown[]) => {
    for (const v of a) if (typeof v === "number" && !Number.isFinite(v)) rec.bad++;
  };
  const ctx = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "measureText") return (s: string) => ({ width: String(s).length * 7 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return (...a: unknown[]) => (check(...a), gradient);
        if (prop === "fill" || prop === "fillRect") return (...a: unknown[]) => (check(...a), rec.fills++, rec.alphas.push(state.globalAlpha as number));
        if (prop === "stroke" || prop === "strokeRect") return (...a: unknown[]) => (check(...a), rec.strokes++);
        if (prop === "fillText") return (s: string, ...a: unknown[]) => (check(...a), rec.texts.push(String(s)));
        if (prop === "arc") return (x: number, y: number, r: number, ...a: unknown[]) => {
          check(x, y, r, ...a);
          if (r < 0) rec.bad++;
        };
        if (prop in state) return state[prop];
        return (...a: unknown[]) => check(...a);
      },
      set(_t, prop: string, value) {
        if (prop === "font") rec.fonts.push(String(value));
        state[prop] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, rec };
}

const columns = ["region", "group", "value", "other"];
const regions = ["North", "South", "East", "West", "Central"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [regions[i % 5], ["A", "B", "C"][i % 3], 10 + ((i * 37) % 90), i]);

function draw(data: unknown[][], opts: Record<string, unknown> = {}, mini = false, enc: [number, number, number] = [0, 2, -1]) {
  const { ctx, rec } = mockCtx();
  const hits: HitTarget[] = [];
  const w = mini ? 180 : 720;
  const h = mini ? 120 : 480;
  renderOddChart("stainedGlass", ctx, data, columns, enc[0], enc[1], enc[2], -1, w, h, mini ? 6 : 52, { colors: ["#3366cc", "#dc3912", "#ff9900"], hits, axisFontSize: 16, ...opts }, mini);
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

describe("squarify", () => {
  it("tiles the rect with areas proportional to values", () => {
    const vals = [50, 25, 12, 8, 5];
    const r = { x: 10, y: 20, w: 300, h: 200 };
    const out = squarify(vals, r);
    const total = vals.reduce((a, b) => a + b, 0);
    out.forEach((q, i) => expect(q.w * q.h).toBeCloseTo((vals[i]! / total) * r.w * r.h, 3));
    for (const q of out) {
      expect(q.x).toBeGreaterThanOrEqual(r.x - 1e-6);
      expect(q.y).toBeGreaterThanOrEqual(r.y - 1e-6);
      expect(q.x + q.w).toBeLessThanOrEqual(r.x + r.w + 1e-6);
      expect(q.y + q.h).toBeLessThanOrEqual(r.y + r.h + 1e-6);
    }
  });
  it("handles degenerate input", () => {
    expect(squarify([], { x: 0, y: 0, w: 10, h: 10 })).toEqual([]);
    expect(squarify([1, 2], { x: 0, y: 0, w: 0, h: 10 }).every((q) => q.w === 0 && q.h === 0)).toBe(true);
  });
});

describe("stained glass drawer", () => {
  it("paints panes, labels and one hit per category at full size", () => {
    const { rec, hits, w, h } = draw(rows);
    expect(rec.fills + rec.strokes).toBeGreaterThan(20);
    expect(rec.bad).toBe(0);
    expect(hits.length).toBe(5);
    inBounds(hits, w, h);
    expect(hits.map((t) => t.match[0]![1]).sort()).toEqual([...regions].sort());
    expect(hits[0]!.summary?.columns).toEqual(["region", "Sum of value"]);
    expect(rec.texts.some((t) => t.includes("Pane area"))).toBe(true);
    for (const f of rec.fonts) if (/\d+px/.test(f) && !f.startsWith("10px")) expect(Number(/(\d+(?:\.\d+)?)px/.exec(f)![1])).toBeGreaterThanOrEqual(15);
  });

  it("is deterministic across repaints", () => {
    const a = draw(rows).rec;
    const b = draw(rows).rec;
    expect(a.fills).toBe(b.fills);
    expect(a.texts).toEqual(b.texts);
  });

  it("draws a simplified mini without text and still registers hits", () => {
    const { rec, hits, w, h } = draw(rows, {}, true);
    expect(rec.fills).toBeGreaterThan(0);
    expect(rec.texts.length).toBe(0);
    expect(hits.length).toBeGreaterThan(0);
    inBounds(hits, w, h);
  });

  it("returns empty-state messages for missing / unusable data", () => {
    const { rec } = draw([]);
    expect(rec.texts.join(" ")).toMatch(/glass/i);
    const neg = draw(rows.map((r) => [r[0], r[1], -Math.abs(Number(r[2])), r[3]]));
    expect(neg.hits.length).toBe(0);
    expect(neg.rec.texts.join(" ")).toMatch(/positive/i);
    const nul = draw(rows.map((r) => [r[0], r[1], null, r[3]]));
    expect(nul.rec.bad).toBe(0);
    const noX = draw(rows, {}, false, [-1, 2, -1]);
    expect(noX.rec.texts.join(" ")).toMatch(/category/i);
  });

  it("handles single row, all-zero and constant data without bad geometry", () => {
    for (const data of [[["Only", "A", 5, 1]], rows.map((r) => [r[0], r[1], 0, r[3]]), rows.map((r) => [r[0], r[1], 7, r[3]])]) {
      for (const mini of [false, true]) {
        const { rec, hits, w, h } = draw(data, {}, mini);
        expect(rec.bad).toBe(0);
        inBounds(hits, w, h);
        for (const t of rec.texts) expect(t).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it("caps many panes with an 'N more' note and notes omitted negatives", () => {
    const many = Array.from({ length: 200 }, (_, i) => [`Cat${i}`, "A", i % 50 === 3 ? -5 : 1 + (i % 17), i]);
    const t0 = performance.now();
    const { rec, hits } = draw(many, { topN: 20 });
    expect(performance.now() - t0).toBeLessThan(250);
    expect(hits.length).toBe(20);
    const note = rec.texts.join(" ");
    expect(note).toMatch(/more not shown/);
    expect(note).toMatch(/zero\/negative/);
  });

  it("nests panes under a group and adds the group to hit matches", () => {
    const { hits, rec } = draw(rows, {}, false, [0, 2, 1]);
    expect(rec.bad).toBe(0);
    expect(hits.length).toBe(15);
    for (const t of hits) expect(t.match.map((m) => m[0])).toEqual([0, 1]);
  });

  it("honors opacity on the glass", () => {
    const a = draw(rows, { opacity: 0.3 }).rec.alphas;
    expect(a).toContain(0.3);
  });

  it("works on light and dark ink", () => {
    for (const themeBg of ["#ffffff", "#0b0d12"]) {
      const { rec, hits } = draw(rows, { themeBg, themeText: themeBg === "#ffffff" ? "#111111" : "#eeeeee" });
      expect(rec.bad).toBe(0);
      expect(hits.length).toBe(5);
    }
  });
});
