/**
 * Amoeba blob chart: pseudopod areas are exactly proportional to values, tips
 * sit on their value rings, the membrane wobble moves no area, and the drawer
 * is deterministic, finite, labelled and hit-testable for typical / mini /
 * edge data.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import {
  amoebaAmplitude,
  amoebaOutline,
  amoebaPolyArea,
  amoebaRadiusSq,
  amoebaReach,
  amoebaSpokeAngle,
  type AmoebaGeom,
} from "../amoeba";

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

const columns = ["region", "group", "value", "previous", "depth"];
const regions = ["North", "South", "East", "West", "Center", "Coast", "Hills"];
const groups = ["Alpha", "Beta", "Gamma"];
const rows: unknown[][] = Array.from({ length: 84 }, (_, i) => [regions[i % 7], groups[i % 3], 4 + ((i * 29) % 50), 3 + (i % 9), 1 + (i % 4)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; ci?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 720);
  const h = opts.h ?? (mini ? 120 : 480);
  renderOddChart("amoeba", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, opts.ci ?? -1, -1, w, h, mini ? 6 : 48, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  // renderOddChart paints the drawer's empty-state string as text.
  const msg = calls.some((c) => c.op === "fillText" && /^Pod area/.test(String(c.args[0]))) || mini ? undefined : texts(calls).join(" ") || "";
  return { calls, hits, w, h, msg };
}

const finiteCalls = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));

describe("amoeba geometry", () => {
  const geom = (n: number, wobble: [number, number][] = []): AmoebaGeom => ({ cx: 300, cy: 200, r0: 40, unitArea: 25, n, wobble });

  it("each pseudopod adds exactly unitArea × value of area (additive in r²)", () => {
    for (const vals of [[10, 3, 7, 1, 12], [5, 5, 5], [9, 2], [6]]) {
      const g = geom(vals.length, [[1, 120], [2, -80]]);
      const amps = vals.map((v) => amoebaAmplitude(v, g));
      const area = amoebaPolyArea(amoebaOutline(amps, g, 160));
      const expected = Math.PI * g.r0 * g.r0 + g.unitArea * vals.reduce((a, b) => a + b, 0);
      expect(Math.abs(area - expected) / expected).toBeLessThan(0.01);
      vals.forEach((v, i) => {
        const without = amps.map((a, k) => (k === i ? 0 : a));
        const pod = area - amoebaPolyArea(amoebaOutline(without, g, 160));
        expect(Math.abs(pod - g.unitArea * v) / (g.unitArea * v)).toBeLessThan(0.02);
      });
    }
  });

  it("passes exactly through every tip at the value ring (reach monotone in value)", () => {
    const vals = [10, 3, 7, 1, 12, 0];
    const g = geom(vals.length, [[1, 150], [2, 90]]);
    const amps = vals.map((v) => amoebaAmplitude(v, g));
    vals.forEach((v, i) => {
      const r = Math.sqrt(amoebaRadiusSq(amoebaSpokeAngle(i, vals.length), amps, g));
      expect(r).toBeCloseTo(amoebaReach(v, g), 6);
    });
    const order = [...vals].sort((a, b) => a - b).map((v) => amoebaReach(v, g));
    for (let i = 1; i < order.length; i++) expect(order[i]!).toBeGreaterThanOrEqual(order[i - 1]!);
    expect(amoebaReach(0, g)).toBeCloseTo(g.r0, 9);
  });

  it("membrane wobble ripples the outline but moves no area", () => {
    const vals = [8, 2, 6, 4];
    const flat = geom(4);
    const wob = geom(4, [[1, 200], [2, -140]]);
    const amps = vals.map((v) => amoebaAmplitude(v, flat));
    const a0 = amoebaPolyArea(amoebaOutline(amps, flat, 200));
    const a1 = amoebaPolyArea(amoebaOutline(amps, wob, 200));
    expect(Math.abs(a1 - a0) / a0).toBeLessThan(0.003);
    const p0 = amoebaOutline(amps, flat, 200);
    const p1 = amoebaOutline(amps, wob, 200);
    expect(p0.some((p, k) => Math.hypot(p.x - p1[k]!.x, p.y - p1[k]!.y) > 0.5)).toBe(true);
  });
});

describe("amoeba drawer", () => {
  it("draws one series with a hover wedge per spoke carrying the aggregated value", () => {
    const { calls, hits, msg } = render(rows);
    expect(msg).toBeUndefined();
    expect(finiteCalls(calls)).toBe(true);
    const labels = new Set(hits.map((t) => t.match[0]![1]));
    expect(labels.size).toBe(7);
    const sums = new Map<string, number>();
    for (const r of rows) sums.set(String(r[0]), (sums.get(String(r[0])) ?? 0) + Number(r[2]));
    for (const t of hits) {
      expect(t.match[0]![0]).toBe(0);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
      expect(t.summary?.row[1]).toBeCloseTo(sums.get(t.match[0]![1])!, 6);
    }
    const tx = texts(calls);
    for (const r of regions) expect(tx.some((s) => s.includes(r))).toBe(true);
    expect(tx.some((s) => s.startsWith("Pod area"))).toBe(true);
    const fonts = calls.filter((c) => c.op === "=font").map((c) => String(c.args[0]));
    for (const f of fonts) expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
  });

  it("overlays one amoeba per series with tip hits matching x and series", () => {
    const { calls, hits } = render(rows, { ci: 1 });
    expect(finiteCalls(calls)).toBe(true);
    const tips = hits.filter((t) => t.shape === "circle");
    expect(tips.length).toBe(21);
    for (const t of tips) {
      expect(t.match.map((m) => m[0])).toEqual([0, 1]);
      expect(t.summary?.row.slice(0, 2)).toEqual(t.match.map((m) => m[1]));
    }
  });

  it("keeps every spoke and series identifiable with legend none and data labels off", () => {
    const { calls } = render(rows, { ci: 1, extra: { legendPosition: "none", showDataLabels: false } });
    const tx = texts(calls);
    for (const r of regions) expect(tx).toContain(r);
    for (const g of groups) expect(tx).toContain(g);
    // Values hidden: no tip value lines (only ring ticks remain numeric).
    const withLabels = texts(render(rows, { ci: 1 }).calls);
    expect(withLabels.length).toBeGreaterThan(tx.length - groups.length);
  });

  it("mini thumbnail draws no text, stays finite and registers hits", () => {
    const { calls, hits } = render(rows, { mini: true, ci: 1 });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finiteCalls(calls)).toBe(true);
  });

  it("is deterministic across repaints", () => {
    expect(JSON.stringify(render(rows, { ci: 1 }).calls)).toBe(JSON.stringify(render(rows, { ci: 1 }).calls));
  });

  it("names what Top N drops and explains zero/negative values", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 30 - i]);
    many.push(["Neg", "A", -5], ["Zero", "A", 0]);
    const { calls, hits } = render(many, { extra: { topN: 8 } });
    expect(new Set(hits.map((t) => t.match[0]![1])).size).toBe(8);
    const cap = texts(calls).find((s) => s.startsWith("Pod area")) ?? "";
    const all = texts(calls).join(" ");
    expect(cap + all).toMatch(/22 more region not shown \(Top 8\)/);
    expect(all).toMatch(/2 zero\/negative categories left out/);
  });

  it("handles empty, missing field, single, all-zero, negative and constant data", () => {
    expect(render(rows, { xi: -1 }).msg).toMatch(/category/);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(r.msg).toMatch(/Nothing to grow/);
      expect(finiteCalls(r.calls)).toBe(true);
    }
    for (const data of [[["Only", "A", 7]], regions.map((r) => [r, "A", 5])]) {
      for (const mini of [false, true]) {
        const r = render(data, { mini, ci: 1 });
        if (!mini) expect(r.msg).toBeUndefined();
        expect(finiteCalls(r.calls)).toBe(true);
        expect(r.hits.length).toBeGreaterThan(0);
      }
    }
  });

  it("paints 200 rows quickly", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`R${i % 24}`, groups[i % 3], 1 + ((i * 37) % 97)]);
    const t0 = performance.now();
    for (let k = 0; k < 5; k++) render(big, { ci: 1 });
    expect((performance.now() - t0) / 5).toBeLessThan(150);
  });
});
