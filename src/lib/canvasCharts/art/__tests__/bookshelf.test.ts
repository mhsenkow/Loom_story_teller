/**
 * Bookshelf art chart: draws without throwing for typical / mini / empty /
 * edge data, keeps geometry finite, registers one hit per book, and is
 * deterministic across repaints.
 */
import { describe, it, expect } from "vitest";
import { renderOddChart } from "../../oddRender";
import type { HitTarget } from "../../../chartTooltip";
import type { OddRenderOpts } from "../../../oddChartsRec";

type Rec = { fills: number; strokes: number; texts: string[]; nums: number[]; ops: string[] };

function mockCtx(): { ctx: CanvasRenderingContext2D; rec: Rec } {
  const rec: Rec = { fills: 0, strokes: 0, texts: [], nums: [], ops: [] };
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const record = (name: string) => (...args: unknown[]) => {
    for (const a of args) if (typeof a === "number") rec.nums.push(a);
    rec.ops.push(`${name}(${args.map((a) => (typeof a === "number" ? a.toFixed(2) : String(a))).join(",")})`);
    if (name === "fillText") rec.texts.push(String(args[0]));
    if (name === "fill" || name === "fillRect") rec.fills++;
    if (name === "stroke" || name === "strokeRect") rec.strokes++;
  };
  const ctx = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "measureText") return (s: string) => ({ width: String(s).length * 6 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
        if (prop in state) return state[prop];
        return record(prop);
      },
      set(_t, prop: string, value) {
        state[prop] = value;
        rec.ops.push(`${prop}=${String(value)}`);
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, rec };
}

const columns = ["genre", "group", "sales", "pages"];
const genres = ["Mystery", "Science Fiction", "Poetry", "History", "Biography", "Cooking", "Fantasy", "Travel"];
const rows: unknown[][] = Array.from({ length: 40 }, (_, i) => [genres[i % genres.length], "A", 10 + ((i * 37) % 90), 100 + ((i * 53) % 400)]);

function render(data: unknown[][], opts: Partial<OddRenderOpts> = {}, mini = false, w = 640, h = 420, si = 3) {
  const { ctx, rec } = mockCtx();
  const hits: HitTarget[] = [];
  renderOddChart(
    "bookshelf",
    ctx,
    data,
    columns,
    0,
    2,
    -1,
    si,
    mini ? 180 : w,
    mini ? 120 : h,
    mini ? 6 : 56,
    { colors: ["#4e79a7", "#f28e2b", "#e15759"], fontFamily: "Lora", axisFontSize: 16, hits, ...opts },
    mini,
  );
  return { rec, hits };
}

function expectFinite(rec: Rec, hits: HitTarget[], w = 640, h = 420) {
  for (const n of rec.nums) expect(Number.isFinite(n)).toBe(true);
  for (const t of rec.texts) expect(t).not.toMatch(/NaN|Infinity|undefined/);
  for (const hit of hits) {
    if (hit.shape !== "rect") continue;
    expect(hit.x).toBeGreaterThanOrEqual(-2);
    expect(hit.y).toBeGreaterThanOrEqual(-2);
    expect(hit.x + hit.w).toBeLessThanOrEqual(w + 2);
    expect(hit.y + hit.h).toBeLessThanOrEqual(h + 2);
    expect(hit.match.length).toBeGreaterThan(0);
    expect(hit.match[0]![0]).toBe(0);
  }
}

describe("bookshelf art chart", () => {
  it("paints books with one hit per category and readable labels", () => {
    const { rec, hits } = render(rows);
    expect(rec.fills + rec.strokes).toBeGreaterThan(20);
    expect(hits).toHaveLength(genres.length);
    expect(new Set(hits.map((h) => h.match[0]![1]))).toEqual(new Set(genres));
    const sci = hits.find((h) => h.match[0]![1] === "Science Fiction")!;
    expect(sci.summary?.columns).toEqual(["genre", "Sum of sales", "Mean of pages"]);
    expect(rec.texts.some((t) => t.includes("Spine height"))).toBe(true);
    expectFinite(rec, hits);
  });

  it("maps value monotonically to spine height", () => {
    const { hits } = render(rows, {}, false, 640, 420, -1);
    const byVal = hits
      .filter((h): h is Extract<HitTarget, { shape: "rect" }> => h.shape === "rect")
      .map((h) => ({ v: Number(h.summary!.row[1]), y: h.y, bottom: h.y + h.h }));
    // Same shelf (single row here): bigger value ⇒ top no lower.
    byVal.sort((a, b) => a.v - b.v);
    for (let i = 1; i < byVal.length; i++) {
      if (byVal[i]!.bottom !== byVal[i - 1]!.bottom) continue;
      expect(byVal[i]!.y).toBeLessThanOrEqual(byVal[i - 1]!.y + 0.5);
    }
  });

  it("draws a simplified mini without text and still registers hits", () => {
    const { rec, hits } = render(rows, {}, true);
    expect(rec.fills).toBeGreaterThan(0);
    expect(rec.texts).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expectFinite(rec, hits, 180, 120);
  });

  it("returns an empty-state message for empty / all-null / non-positive data", () => {
    for (const data of [[], [[null, null, null, null]], [["A", "x", 0, 1], ["B", "x", -5, 1]]]) {
      const { rec, hits } = render(data as unknown[][]);
      expect(hits).toHaveLength(0);
      expect(rec.texts.length).toBeGreaterThan(0);
      expectFinite(rec, hits);
    }
  });

  it("handles one book and constant values", () => {
    for (const data of [[["Solo", "x", 5, 2]], genres.map((g) => [g, "x", 7, 7])]) {
      const { rec, hits } = render(data);
      expect(hits.length).toBe(data.length);
      expectFinite(rec, hits);
    }
  });

  it("notes capped and non-positive books instead of dropping them silently", () => {
    const data = [...rows, ["Debt", "A", -500, 1]];
    const { rec, hits } = render(data, { topN: 3 });
    expect(hits).toHaveLength(3);
    const notes = rec.texts.join(" | ");
    expect(notes).toMatch(/\+5 more not shelved/);
    expect(notes).toMatch(/1 with zero or negative/);
  });

  it("wraps many books onto several shelves within the hit cap", () => {
    const many = Array.from({ length: 200 }, (_, i) => [`Book ${i}`, "A", 1 + (i % 37), 10 + (i % 5)]);
    const t0 = performance.now();
    const { rec, hits } = render(many, { topN: 60 }, false, 900, 600);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(hits.length).toBeGreaterThan(10);
    const floors = new Set(hits.map((h) => (h.shape === "rect" ? Math.round(h.y + h.h) : 0)));
    expect(floors.size).toBeGreaterThan(1);
    expect(rec.texts.some((t) => /more not shelved/.test(t))).toBe(true);
    expectFinite(rec, hits, 900, 600);
  });

  it("is deterministic and honors opacity, light and dark ink", () => {
    const a = render(rows).rec.ops.join(";");
    const b = render(rows).rec.ops.join(";");
    expect(a).toBe(b);
    const faint = render(rows, { opacity: 0.3 }).rec.ops.join(";");
    expect(faint).not.toBe(a);
    const dark = render(rows, { themeBg: "#14161c", themeText: "#eeeeee" }).rec.ops.join(";");
    const light = render(rows, { themeBg: "#ffffff", themeText: "#111111" }).rec.ops.join(";");
    expect(dark).not.toBe(light);
  });
});
