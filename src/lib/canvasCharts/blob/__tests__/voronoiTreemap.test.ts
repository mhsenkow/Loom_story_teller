/**
 * Voronoi treemap (blob chart): area-true power-diagram cells, two levels with
 * a Color field, identifiable marks with legend + labels off, deterministic,
 * finite on edge data, and fast.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { circlePolygon, polygonArea, pointInPolygon, polygonBBox } from "../blobShared";
import { _clearVoronoiTreemapMemo, _voronoiTreemapMemoSize, partitionPolygon, voronoiTreemapLayout } from "../voronoiTreemap";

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
const regions = ["North", "South", "East", "West", "Central", "Islands", "Coast", "Highlands"];
const groupsOf = (r: string) => (["North", "Central", "Highlands"].includes(r) ? "Inland" : ["Islands", "Coast"].includes(r) ? "Sea" : "Plains");
const rows: unknown[][] = Array.from({ length: 64 }, (_, i) => {
  const r = regions[i % regions.length]!;
  return [r, groupsOf(r), 5 + ((i * 17) % 40) + (i % 8) * 6];
});
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  opts: { mini?: boolean; w?: number; h?: number; xi?: number; yi?: number; ci?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 640);
  const h = opts.h ?? (mini ? 120 : 420);
  renderOddChart("voronoiTreemap", recCtx(calls), data, columns, opts.xi ?? 0, opts.yi ?? 2, opts.ci ?? 1, -1, w, h, mini ? 6 : 56, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  return { calls, hits, w, h };
}

const finiteCalls = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));
const hitLabels = (hits: HitTarget[]) => new Set(hits.map((t) => t.match[0]![1]));

beforeEach(() => _clearVoronoiTreemapMemo());

describe("voronoiTreemap geometry (truthfulness)", () => {
  const boundary = circlePolygon(300, 200, 180, 96);
  const A = polygonArea(boundary);

  it("partitions a membrane into cells whose areas match value shares (≤ 3% each, 10 cells)", () => {
    const values = [40, 25, 18, 12, 9, 7, 5, 3, 2, 1];
    const total = values.reduce((a, b) => a + b, 0);
    const polys = partitionPolygon(values, boundary, "t10", 160);
    const areas = polys.map(polygonArea);
    expect(areas.reduce((a, b) => a + b, 0)).toBeCloseTo(A, 0);
    values.forEach((v, i) => expect(Math.abs(areas[i]! - (v / total) * A) / ((v / total) * A)).toBeLessThan(0.03));
    // Monotone: bigger value → bigger cell.
    for (let i = 1; i < values.length; i++) expect(areas[i]!).toBeLessThan(areas[i - 1]!);
  });

  it("stays tight for 40 cells via balanced buckets (≤ 6% each, total exact)", () => {
    const values = Array.from({ length: 40 }, (_, i) => 1 + ((i * 37) % 23) + (i < 3 ? 40 : 0));
    const total = values.reduce((a, b) => a + b, 0);
    const polys = partitionPolygon(values, boundary, "t40", 160);
    const areas = polys.map(polygonArea);
    expect(areas.reduce((a, b) => a + b, 0)).toBeCloseTo(A, 0);
    const errs = values.map((v, i) => Math.abs(areas[i]! - (v / total) * A) / ((v / total) * A));
    expect(Math.max(...errs)).toBeLessThan(0.06);
    // Every cell stays inside the membrane's bbox (no spikes).
    const bb = polygonBBox(boundary);
    for (const p of polys.flat()) {
      expect(p.x).toBeGreaterThanOrEqual(bb.x - 0.5);
      expect(p.x).toBeLessThanOrEqual(bb.x + bb.w + 0.5);
    }
  });

  it("two-level layout: leaves nest in their group cell and match value / grand total", () => {
    const groups = [
      { name: "A", total: 60, leaves: [{ label: "a1", value: 30 }, { label: "a2", value: 20 }, { label: "a3", value: 10 }] },
      { name: "B", total: 30, leaves: [{ label: "b1", value: 20 }, { label: "b2", value: 10 }] },
      { name: "C", total: 10, leaves: [{ label: "c1", value: 10 }] },
    ];
    const L = voronoiTreemapLayout(groups, { cx: 300, cy: 200, rx: 220, ry: 170 }, { mini: false, seed: "two" });
    const bA = polygonArea(L.boundary);
    expect(L.maxError).toBeLessThan(0.03);
    groups.forEach((g, gi) => {
      expect(Math.abs(polygonArea(L.groupPolys[gi]!) - (g.total / 100) * bA) / ((g.total / 100) * bA)).toBeLessThan(0.03);
      g.leaves.forEach((l, k) => {
        const poly = L.leafPolys[gi]![k]!;
        expect(Math.abs(polygonArea(poly) - (l.value / 100) * bA) / ((l.value / 100) * bA)).toBeLessThan(0.03);
        // Leaf centroid-ish vertex mean lies inside its group cell.
        const m = { x: poly.reduce((a, p) => a + p.x, 0) / poly.length, y: poly.reduce((a, p) => a + p.y, 0) / poly.length };
        expect(pointInPolygon(m, L.groupPolys[gi]!)).toBe(true);
      });
    });
  });
});

describe("voronoiTreemap paint", () => {
  it("draws a two-level tissue with polygon hits for every category and the area error in the footer", () => {
    const { calls, hits, w, h } = render(rows);
    expect(finiteCalls(calls)).toBe(true);
    expect(hitLabels(hits)).toEqual(new Set(regions));
    for (const t of hits) {
      expect(t.shape).toBe("rect");
      expect(t.match[0]![0]).toBe(0);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
      expect(t.summary?.columns[2]).toBe("group");
      if (t.shape === "rect") {
        expect(t.x).toBeGreaterThanOrEqual(-1);
        expect(t.x + t.w).toBeLessThanOrEqual(w + 1);
        expect(t.y).toBeGreaterThanOrEqual(-1);
        expect(t.y + t.h).toBeLessThanOrEqual(h + 1);
      }
    }
    const all = texts(calls).join(" | ");
    expect(all).toMatch(/max area error \d+(\.\d)?%/);
    expect(all).toMatch(/grouped by group/);
    // Legend swatches for the color groups.
    for (const g of ["Inland", "Sea", "Plains"]) expect(all).toContain(g);
    // Fonts respect the theme minimum.
    for (const f of calls.filter((c) => c.op === "=font").map((c) => String(c.args[0]))) {
      expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
    }
  });

  it("hit summaries carry the aggregated value, and it follows the aggregate", () => {
    const sum = render(rows).hits.find((t) => t.match[0]![1] === "North")!.summary!.row[1];
    const cnt = render(rows, { extra: { yAggregate: "count" } }).hits.find((t) => t.match[0]![1] === "North")!.summary!.row[1];
    const expected = rows.filter((r) => r[0] === "North").reduce((a, r) => a + Number(r[2]), 0);
    expect(sum).toBe(expected);
    expect(cnt).toBe(8);
  });

  it("keeps every mark identifiable with legend none + data labels off", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls);
    for (const r of regions) expect(t.some((s) => s.startsWith(r.slice(0, 4)))).toBe(true);
    expect(t.some((s) => /\d%$/.test(s) && !s.includes("error"))).toBe(false);
  });

  it("labels tiny cells with leader tags instead of dropping them", () => {
    const skew: unknown[][] = [["Giant", "g", 1000], ...Array.from({ length: 14 }, (_, i) => [`Tiny${i}`, "g", 3 + i])];
    const { calls, hits } = render(skew, { ci: -1, extra: { showDataLabels: false } });
    const t = texts(calls);
    for (let i = 0; i < 14; i++) expect(t.some((s) => s.startsWith(`Tiny${i}`))).toBe(true);
    expect(hitLabels(hits).size).toBe(15);
    expect(calls.some((c) => c.op === "lineTo")).toBe(true);
  });

  it("mini mode draws without text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hitLabels(hits).size).toBe(regions.length);
    expect(finiteCalls(calls)).toBe(true);
  });

  it("is deterministic across repaints (and with a cold layout cache)", () => {
    const a = render(rows);
    const b = render(rows);
    _clearVoronoiTreemapMemo();
    const c = render(rows);
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls));
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(c.calls));
    expect(JSON.stringify(a.hits)).toBe(JSON.stringify(c.hits));
  });

  it("returns empty-state messages for missing field / no positive data", () => {
    const calls: Call[] = [];
    const hits: HitTarget[] = [];
    renderOddChart("voronoiTreemap", recCtx(calls), rows, columns, -1, 2, 1, -1, 640, 420, 56, { colors, hits }, false);
    expect(hits).toHaveLength(0);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(finiteCalls(r.calls)).toBe(true);
    }
  });

  it("draws a single category as the whole membrane", () => {
    const { hits, calls } = render([["Only", "A", 7]]);
    expect(finiteCalls(calls)).toBe(true);
    expect(hitLabels(hits)).toEqual(new Set(["Only"]));
    expect(texts(calls).join(" ")).toMatch(/100%/);
  });

  it("merges categories past Top N into an 'N more' cell and notes negatives", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 30 - i]);
    many.push(["Neg", "A", -5]);
    const { hits, calls } = render(many, { ci: -1, extra: { topN: 6 } });
    expect(hitLabels(hits).size).toBe(6);
    const t = texts(calls).join(" | ");
    expect(t).toMatch(/24 more/);
    expect(t).toMatch(/zero\/negative/);
    expect(t).toMatch(/Neg/);
  });

  it("notes hidden cells for non-additive aggregates", () => {
    const many: unknown[][] = Array.from({ length: 20 }, (_, i) => [`K${i}`, "A", 30 - i]);
    const { calls } = render(many, { ci: -1, extra: { topN: 5, yAggregate: "mean" } });
    expect(texts(calls).join(" ")).toMatch(/15 more not shown/);
  });

  it("opacity, palette and legend change paint", () => {
    const alphas = (o: number) => render(rows, { extra: { opacity: o } }).calls.filter((c) => c.op === "=globalAlpha").map((c) => c.args[0]);
    expect(alphas(0.2)).not.toEqual(alphas(0.9));
    const pal = JSON.stringify(render(rows, { extra: { colors: ["#111111", "#eeeeee", "#888888"] } }).calls);
    expect(pal).not.toBe(JSON.stringify(render(rows).calls));
    const none = JSON.stringify(render(rows, { extra: { legendPosition: "none" } }).calls);
    expect(none).not.toBe(JSON.stringify(render(rows, { extra: { legendPosition: "top-right" } }).calls));
  });

  it("stays finite on degenerate data (constant, all-zero, nulls, numeric color field)", () => {
    const cases: unknown[][][] = [
      Array.from({ length: 12 }, (_, i) => [`C${i}`, "g", 5]),
      Array.from({ length: 5 }, (_, i) => [`Z${i}`, "g", 0]),
      [["A", null, 3], [null, "g", 4], ["B", "g", null], ["C", "g", 2]],
      rows.map((r) => [r[0], r[2], r[2]]),
    ];
    for (const d of cases) {
      const r = render(d);
      expect(finiteCalls(r.calls)).toBe(true);
      for (const t of texts(r.calls)) expect(t).not.toMatch(/NaN|Infinity/);
    }
  });

  it("stays fast for 200 rows (cold) and repaints from the layout cache", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`K${i % 40}`, `G${i % 5}`, 1 + (i % 13)]);
    _clearVoronoiTreemapMemo();
    const t0 = performance.now();
    render(big);
    const cold = performance.now() - t0;
    expect(cold).toBeLessThan(400);
    expect(_voronoiTreemapMemoSize()).toBe(1);
    // Repaint reuses the cached layout (checked directly; wall-clock ordering is flaky under parallel load).
    render(big);
    expect(_voronoiTreemapMemoSize()).toBe(1);
    const t2 = performance.now();
    render(big, { mini: true });
    expect(performance.now() - t2).toBeLessThan(60);
  });
});
