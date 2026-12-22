/**
 * Slime mold network: node blob area ∝ aggregated value, vein width ∝ pair
 * weight, gooey fillets only widen near nodes, hub mode without Color, notes
 * for everything left out, finite + deterministic paint, mini / edge cases.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import type { OddEnv } from "../../oddShared";
import { closedSplinePoints, polygonArea, wobblyBlob } from "../blobShared";
import { buildSlimeNetwork, veinHalfWidth } from "../slimeMold";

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

const columns = ["region", "group", "value"];
const regions = ["North", "South", "East", "West", "Central", "Isles"];
const groups = ["Alpha", "Beta", "Gamma"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [regions[i % 6], groups[(i * 7) % 3], 5 + ((i * 17) % 40)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; ci?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 720);
  const h = opts.h ?? (mini ? 120 : 460);
  renderOddChart("slimeMold", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, opts.ci ?? 1, -1, w, h, mini ? 6 : 40, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  return { calls, hits, w, h };
}

const finiteCalls = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));
const nodeHits = (hits: HitTarget[]) => hits.filter((t) => t.shape === "circle" && t.summary?.columns[2] === "Veins");
const veinHits = (hits: HitTarget[]) => hits.filter((t) => t.shape === "circle" && t.summary?.columns[2] !== "Veins");

function fakeEnv(extra: Partial<OddEnv["opts"]> = {}, mini = false): OddEnv {
  return { mini, columns, opts: { ...extra } } as unknown as OddEnv;
}

describe("slimeMold network model", () => {
  it("aggregates node totals and X × Color pair weights", () => {
    const data = [["A", "p", 2], ["A", "p", 8], ["A", "q", 5], ["B", "q", 4], ["B", "q", null]];
    const sum = buildSlimeNetwork(data, fakeEnv(), 0, 2, 1);
    expect(sum.bipartite).toBe(true);
    const node = (k: string) => sum.nodes.find((n) => n.key === k)!;
    expect(node("A").value).toBe(15);
    expect(node("q").value).toBe(9);
    const edge = (a: string, b: string, net = sum) => net.edges.find((e) => net.nodes[e.s]!.key === a && net.nodes[e.t]!.key === b)!;
    expect(edge("A", "p").value).toBe(10);
    expect(node("A").degree).toBe(2);
    const mean = buildSlimeNetwork(data, fakeEnv({ yAggregate: "mean" }), 0, 2, 1);
    expect(edge("A", "p", mean).value).toBe(5);
    const count = buildSlimeNetwork(data, fakeEnv(), 0, -1, 1);
    expect(edge("B", "q", count).value).toBe(2);
  });

  it("feeds every node from one central food source without Color", () => {
    const net = buildSlimeNetwork(rows, fakeEnv(), 0, 2, -1);
    expect(net.bipartite).toBe(false);
    const hub = net.nodes.findIndex((n) => n.side === "hub");
    expect(hub).toBe(net.nodes.length - 1);
    expect(net.edges).toHaveLength(6);
    for (const e of net.edges) {
      expect(e.t).toBe(hub);
      expect(e.value).toBe(net.nodes[e.s]!.value);
    }
  });

  it("names Top N cuts, zero/negative values and hidden links", () => {
    const many: unknown[][] = Array.from({ length: 40 }, (_, i) => [`K${i % 20}`, `G${i % 12}`, 30 - (i % 20)]);
    many.push(["Neg", "G0", -5], ["Zero", "G1", 0]);
    const net = buildSlimeNetwork(many, fakeEnv({ topN: 5 }), 0, 2, 1);
    expect(net.nodes.filter((n) => n.side === "a")).toHaveLength(5);
    expect(net.nodes.filter((n) => n.side === "b")).toHaveLength(5);
    const notes = net.notes.join(" | ");
    expect(notes).toMatch(/15 more region not shown \(Top 5\)/);
    expect(notes).toMatch(/7 more group not shown/);
    expect(notes).toMatch(/2 zero\/negative region left out/);
    expect(notes).toMatch(/links to hidden nodes/);
    expect(notes).toMatch(/zero\/negative links? left out/);
  });
});

describe("slimeMold geometry is truthful", () => {
  it("node blob area ∝ aggregated value (π r² / value constant)", () => {
    const { hits } = render(rows);
    const nodes = nodeHits(hits);
    expect(nodes).toHaveLength(6 + 3);
    const ratios = nodes.map((t) => (t.shape === "circle" ? (Math.PI * t.r * t.r) / Number(t.summary!.row[1]) : NaN));
    for (const r of ratios) expect(Math.abs(r / ratios[0]! - 1)).toBeLessThan(1e-6);
  });

  it("the drawn organic outline keeps the node's area", () => {
    for (const [r, seed] of [[12, "a:North"], [40, "b:Alpha"], [75, "a:Isles"]] as const) {
      const outline = wobblyBlob(100, 100, r, seed, { points: 40, wobble: 0.09, harmonics: 4 });
      expect(Math.abs(polygonArea(outline) / (Math.PI * r * r) - 1)).toBeLessThan(1e-6);
      // Painted as a closed spline through the outline: within 2%.
      expect(Math.abs(polygonArea(closedSplinePoints(outline, 8, 0.5)) / (Math.PI * r * r) - 1)).toBeLessThan(0.02);
    }
  });

  it("vein width ∝ pair weight (linear) and veins register hover", () => {
    const { hits } = render(rows);
    const veins = veinHits(hits);
    expect(veins.length).toBeGreaterThan(0);
    for (const t of veins) {
      expect(t.match.map((m) => m[0])).toEqual([0, 1]);
      expect(t.summary!.row.slice(0, 2)).toEqual(t.match.map((m) => m[1]));
    }
    // hit r = max(3, halfWidth + 1.5); halfWidth = value / max · veinMax / 2.
    const thick = veins.filter((t) => t.shape === "circle" && t.r > 3.01);
    const k = thick.map((t) => (t.shape === "circle" ? (t.r - 1.5) / Number(t.summary!.row[2]) : NaN));
    expect(thick.length).toBeGreaterThan(2);
    for (const r of k) expect(Math.abs(r / k[0]! - 1)).toBeLessThan(1e-6);
  });

  it("fillets only widen veins near the nodes they merge into", () => {
    const hw = 3;
    const L = 300;
    for (let u = 0; u <= L; u += 5) {
      const w = veinHalfWidth(hw, u, L, 30, 18);
      expect(w).toBeGreaterThanOrEqual(hw);
      expect(w).toBeLessThanOrEqual(hw + 30 * 0.62);
    }
    expect(veinHalfWidth(hw, L / 2, L, 30, 18)).toBe(hw);
    expect(veinHalfWidth(hw, 20, L, 30, 18)).toBeGreaterThan(hw * 1.5);
  });
});

describe("slimeMold paint", () => {
  it("draws a full-size network with finite geometry, name tags and footer", () => {
    const { calls, hits, w, h } = render(rows);
    expect(finiteCalls(calls)).toBe(true);
    for (const t of hits) {
      if (t.shape !== "circle") continue;
      expect(t.cx).toBeGreaterThanOrEqual(0);
      expect(t.cx).toBeLessThanOrEqual(w);
      expect(t.cy).toBeGreaterThanOrEqual(0);
      expect(t.cy).toBeLessThanOrEqual(h);
    }
    const t = texts(calls);
    for (const k of [...regions, ...groups]) expect(t.some((s) => s.includes(k))).toBe(true);
    expect(t.join(" ")).toMatch(/Blob area ∝/);
    const fonts = calls.filter((c) => c.op === "=font").map((c) => String(c.args[0]));
    for (const f of fonts) expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
  });

  it("legend none + data labels off still names every node, hides values", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls);
    for (const k of [...regions, ...groups]) expect(t.some((s) => s.includes(k))).toBe(true);
    const on = texts(render(rows).calls);
    expect(on.length).toBeGreaterThan(t.length);
  });

  it("mini mode draws without text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(nodeHits(hits).length).toBe(9);
    expect(finiteCalls(calls)).toBe(true);
  });

  it("is deterministic across repaints", () => {
    const a = render(rows);
    const b = render(rows);
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls));
    expect(JSON.stringify(a.hits)).toBe(JSON.stringify(b.hits));
  });

  it("returns empty-state messages and survives degenerate data", () => {
    expect(texts(render(rows, { xi: -1 }).calls).join(" ")).toMatch(/category/);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(texts(r.calls).join(" ")).toMatch(/Nothing to grow/);
      expect(r.hits).toHaveLength(0);
      expect(finiteCalls(r.calls)).toBe(true);
    }
    for (const data of [[["Only", "x", 7]], [["A", "x", 5], ["B", "y", 5], ["C", "x", 5]], [["A", null, 4], ["B", "", 3]]] as unknown[][][]) {
      for (const ci of [1, -1]) {
        const r = render(data, { ci });
        expect(texts(r.calls).join(" ")).not.toMatch(/Nothing to grow/);
        expect(finiteCalls(r.calls)).toBe(true);
        expect(nodeHits(r.hits).length).toBeGreaterThan(0);
      }
    }
  });

  it("palette, opacity and aggregation change paint", () => {
    const digest = (extra: Record<string, unknown>) => JSON.stringify(render(rows, { extra }).calls);
    expect(digest({ colors: ["#123456", "#654321"] })).not.toBe(digest({ colors: ["#ab2345", "#12abcd"] }));
    expect(digest({ opacity: 0.2 })).not.toBe(digest({ opacity: 0.9 }));
    expect(JSON.stringify(render(rows, { extra: { yAggregate: "sum" } }).hits)).not.toBe(JSON.stringify(render(rows, { extra: { yAggregate: "max" } }).hits));
  });

  it("stays fast for 200 rows (cold layout) and minis", () => {
    const big = (tag: string): unknown[][] => Array.from({ length: 200 }, (_, i) => [`${tag}${i % 40}`, `G${i % 12}`, 1 + (i % 13)]);
    render(big("warm")); // JIT warm-up
    const t0 = performance.now();
    render(big("K"));
    const full = performance.now() - t0;
    const t1 = performance.now();
    render(big("M"), { mini: true });
    const mini = performance.now() - t1;
    expect(full).toBeLessThan(150);
    expect(mini).toBeLessThan(60);
  });
});
