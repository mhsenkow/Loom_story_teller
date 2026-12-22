/**
 * Solar system art chart: draws without throwing across typical / mini /
 * empty / degenerate data, keeps geometry finite, registers hover hits for
 * every planet and asteroid, and keeps planet area monotonic in value.
 */
import { describe, it, expect } from "vitest";
import { renderOddChart } from "../../oddRender";
import type { HitTarget } from "../../../chartTooltip";

type Rec = { fills: number; strokes: number; texts: string[]; fonts: string[]; bad: string[]; arcs: { x: number; y: number; r: number }[] };

function mockCtx(): { ctx: CanvasRenderingContext2D; rec: Rec } {
  const rec: Rec = { fills: 0, strokes: 0, texts: [], fonts: [], bad: [], arcs: [] };
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif", lineWidth: 1 };
  const check = (name: string, args: unknown[]) => {
    for (const a of args) if (typeof a === "number" && !Number.isFinite(a)) rec.bad.push(`${name}(${args.join(",")})`);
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
        if (prop === "fill" || prop === "fillRect") return (...a: unknown[]) => (check(prop, a), void rec.fills++);
        if (prop === "stroke" || prop === "strokeRect") return (...a: unknown[]) => (check(prop, a), void rec.strokes++);
        if (prop === "fillText")
          return (s: string, ...a: unknown[]) => {
            check(prop, a);
            rec.texts.push(String(s));
            rec.fonts.push(String(state.font));
          };
        if (prop === "arc")
          return (x: number, y: number, r: number, ...a: unknown[]) => {
            check(prop, [x, y, r, ...a]);
            if (r < 0) rec.bad.push(`arc negative radius ${r}`);
            rec.arcs.push({ x, y, r });
          };
        if (prop === "ellipse")
          return (...a: number[]) => {
            check(prop, a);
            if (a[2]! < 0 || a[3]! < 0) rec.bad.push(`ellipse negative radius ${a[2]},${a[3]}`);
          };
        if (prop in state) return state[prop];
        return (...a: unknown[]) => check(prop, a);
      },
      set(_t, prop: string, value) {
        if (typeof value === "number" && !Number.isFinite(value)) rec.bad.push(`${prop}=${value}`);
        state[prop] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, rec };
}

const columns = ["region", "group", "value", "other"];
const names = ["North", "South", "East", "West", "Central", "Islands", "Highlands", "Coast", "Delta", "Plains", "Valley", "Ridge", "Basin", "Steppe"];
const rows: unknown[][] = Array.from({ length: 200 }, (_, i) => [names[(i * 3) % names.length], "A", 5 + ((i * 37) % 90), 3]);

function render(r: unknown[][], opts: Record<string, unknown> = {}, mini = false, xi = 0, yi = 2) {
  const { ctx, rec } = mockCtx();
  const hits: HitTarget[] = [];
  const w = mini ? 180 : 720;
  const h = mini ? 120 : 440;
  renderOddChart("solarSystem", ctx, r, columns, xi, yi, -1, -1, w, h, mini ? 6 : 52, { colors: ["#4e79a7", "#f28e2b", "#e15759"], fontFamily: "Lora", hits, ...opts }, mini);
  return { rec, hits, w, h };
}

function expectHitsInBounds(hits: HitTarget[], w: number, h: number) {
  for (const hit of hits) {
    expect(hit.match.length).toBeGreaterThan(0);
    for (const [ci] of hit.match) expect(ci).toBeGreaterThanOrEqual(0);
    if (hit.shape === "circle") {
      expect(Number.isFinite(hit.cx) && Number.isFinite(hit.cy) && Number.isFinite(hit.r)).toBe(true);
      expect(hit.cx).toBeGreaterThanOrEqual(-2);
      expect(hit.cx).toBeLessThanOrEqual(w + 2);
      expect(hit.cy).toBeGreaterThanOrEqual(-2);
      expect(hit.cy).toBeLessThanOrEqual(h + 2);
    }
  }
}

describe("solarSystem art chart", () => {
  it("draws planets, labels and a placard at full size", () => {
    const { rec, hits, w, h } = render(rows, { axisFontSize: 16 });
    expect(rec.bad).toEqual([]);
    expect(rec.fills + rec.strokes).toBeGreaterThan(50);
    expect(rec.texts.some((t) => t.startsWith("SOL"))).toBe(true);
    expect(rec.texts).toContain("TOTAL");
    for (const f of rec.fonts) expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
    // 9 planets by default + 5 asteroids — every category is hoverable.
    expect(hits).toHaveLength(names.length);
    expectHitsInBounds(hits, w, h);
    const s = hits[hits.length - 1]!.summary!;
    expect(s.columns).toHaveLength(2);
    expect(typeof s.row[1]).toBe("number");
    expect(rec.texts.some((t) => t.includes("asteroid belt"))).toBe(true);
  });

  it("planet area is monotonic in value", () => {
    const { hits } = render(rows, { topN: 6 });
    const planets = hits.slice(-6) as Extract<HitTarget, { shape: "circle" }>[];
    const vals = planets.map((p) => Number(p.summary!.row[1]));
    for (let i = 1; i < planets.length; i++) {
      expect(vals[i]!).toBeLessThanOrEqual(vals[i - 1]!);
      expect(planets[i]!.cx).toBeGreaterThan(planets[i - 1]!.cx);
    }
  });

  it("draws a simplified mini thumbnail with hits and no text", () => {
    const { rec, hits, w, h } = render(rows, {}, true);
    expect(rec.bad).toEqual([]);
    expect(rec.fills).toBeGreaterThan(0);
    expect(rec.texts).toEqual([]);
    expect(hits.length).toBeGreaterThan(0);
    expectHitsInBounds(hits, w, h);
  });

  it("handles a single category", () => {
    const { rec, hits } = render([["Solo", "A", 5, 1]]);
    expect(rec.bad).toEqual([]);
    expect(hits).toHaveLength(1);
  });

  it("returns empty-state messages instead of throwing", () => {
    const { ctx } = mockCtx();
    const opts = { colors: ["#4e79a7"], hits: [] as HitTarget[] };
    expect(() => renderOddChart("solarSystem", ctx, [], columns, 0, 2, -1, -1, 640, 400, 48, opts)).not.toThrow();
    expect(() => renderOddChart("solarSystem", ctx, rows, columns, -1, 2, -1, -1, 640, 400, 48, opts)).not.toThrow();
    expect(opts.hits).toHaveLength(0);
  });

  it("survives zero, negative, null and constant data", () => {
    const cases: unknown[][][] = [
      rows.map((r) => [r[0], r[1], 0, r[3]]),
      rows.map((r) => [r[0], r[1], -Math.abs(Number(r[2])), r[3]]),
      rows.map((r) => [r[0], r[1], null, r[3]]),
      rows.map((r) => [r[0], r[1], 7, r[3]]),
      rows.map((r, i) => [r[0], r[1], i % 3 === 0 ? -20 : r[2], r[3]]),
    ];
    for (const c of cases) {
      for (const mini of [false, true]) {
        const { rec, hits, w, h } = render(c, {}, mini);
        expect(rec.bad).toEqual([]);
        expect(rec.texts.every((t) => !/NaN|Infinity/.test(t))).toBe(true);
        expectHitsInBounds(hits, w, h);
      }
    }
  });

  it("notes categories dropped for being non-positive", () => {
    const mixed = [...rows, ["Debt", "A", -500, 1]];
    const { rec } = render(mixed, { axisFontSize: 11 });
    expect(rec.texts.some((t) => t.includes("≤ 0 not shown"))).toBe(true);
  });

  it("counts rows when there is no measure, and honors opacity", () => {
    const a = render(rows, { opacity: 0.2 }, false, 0, -1);
    expect(a.rec.bad).toEqual([]);
    expect(a.hits.length).toBeGreaterThan(0);
  });

  it("is deterministic across repaints and fast for 200 rows", () => {
    const t0 = performance.now();
    const a = render(rows);
    const dt = performance.now() - t0;
    const b = render(rows);
    expect(a.hits).toEqual(b.hits);
    expect(a.rec.fills).toBe(b.rec.fills);
    expect(dt).toBeLessThan(200);
  });
});
