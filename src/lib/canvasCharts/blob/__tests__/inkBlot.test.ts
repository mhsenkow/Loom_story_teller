/**
 * Ink blot: mirror-symmetric Rorschach lobes whose inked AREA is proportional
 * to each category's value. Checks truthfulness numerically on the contour
 * geometry, symmetry, hits, empty states, notes, determinism and speed.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { clipPolygonHalfPlane, polygonSignedArea } from "../blobShared";
import { inkLayout } from "../inkBlot";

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
const regions = ["North", "South", "East", "West", "Central", "Islands", "Coast"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [regions[i % 7], "A", 3 + ((i * 17) % 40)]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(data: unknown[][], opts: { mini?: boolean; w?: number; h?: number; extra?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 720);
  const h = opts.h ?? (mini ? 120 : 460);
  const ret = renderOddChart("inkBlot", recCtx(calls), data, columns, 0, 2, -1, -1, w, h, mini ? 6 : 48, { colors, hits, axisFontSize: 16, ...opts.extra }, mini);
  return { calls, hits, w, h, ret };
}

const finite = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));

describe("inkBlot", () => {
  it("paints a full plate with polygon-strip hits per lobe and a numbered key", () => {
    const { calls, hits, w, h } = render(rows);
    expect(finite(calls)).toBe(true);
    const labels = new Set(hits.map((t) => t.match[0]![1]));
    for (const r of regions) expect(labels.has(r)).toBe(true);
    for (const t of hits) {
      expect(t.match[0]![0]).toBe(0);
      expect(t.summary?.row[0]).toBe(t.match[0]![1]);
      expect(Number.isFinite(Number(t.summary?.row[1]))).toBe(true);
      if (t.shape === "rect") {
        expect(t.x).toBeGreaterThanOrEqual(-1);
        expect(t.x + t.w).toBeLessThanOrEqual(w + 1);
        expect(t.y + t.h).toBeLessThanOrEqual(h + 1);
      }
    }
    const t = texts(calls).join(" | ");
    expect(t).toMatch(/Plate [IVX]+/);
    expect(t).toMatch(/North/);
    expect(t).toMatch(/area fit ±\d+%/);
    const fonts = calls.filter((c) => c.op === "=font").map((c) => String(c.args[0]));
    for (const f of fonts) expect(Number(f.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(15);
  });

  it("inked area per lobe is proportional to value (measured on the contours)", () => {
    const entries = [120, 80, 55, 40, 31, 22, 15, 9, 5, 2].map((value, i) => ({ label: `L${i}`, value }));
    const box = { left: 40, top: 30, right: 560, bottom: 420 };
    const L = inkLayout(entries, box, false);
    expect(L.lobes).toHaveLength(entries.length);
    for (const lobe of L.lobes) {
      expect(lobe.area).toBeGreaterThan(0);
      // Each lobe's measured area vs its target (value × unitArea).
      expect(Math.abs(lobe.area - lobe.value * L.unitArea) / (lobe.value * L.unitArea)).toBeLessThan(0.12);
    }
    expect(L.maxError).toBeLessThan(0.12);
    // Monotonic: bigger value → bigger ink.
    for (let i = 1; i < L.lobes.length; i++) expect(L.lobes[i]!.area).toBeLessThan(L.lobes[i - 1]!.area);
    // Area per unit value is constant across lobes (within tolerance).
    const ratios = L.lobes.map((l) => l.area / l.value);
    const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    for (const r of ratios) expect(Math.abs(r - mean) / mean).toBeLessThan(0.15);
    // Stays inside the box.
    for (const lobe of L.lobes)
      for (const loop of lobe.loops)
        for (const p of loop) {
          expect(p.x).toBeGreaterThanOrEqual(box.left - 1);
          expect(p.x).toBeLessThanOrEqual(box.right + 1);
          expect(p.y).toBeGreaterThanOrEqual(box.top - 1);
          expect(p.y).toBeLessThanOrEqual(box.bottom + 1);
        }
  });

  it("is mirror-symmetric about the fold", () => {
    const entries = [50, 30, 20, 12, 7].map((value, i) => ({ label: `S${i}`, value }));
    const L = inkLayout(entries, { left: 0, top: 0, right: 500, bottom: 360 }, false);
    for (const lobe of L.lobes) {
      let left = 0;
      let right = 0;
      for (const loop of lobe.loops) {
        right += polygonSignedArea(clipPolygonHalfPlane(loop, -1, 0, -L.axis));
        left += polygonSignedArea(clipPolygonHalfPlane(loop, 1, 0, L.axis));
      }
      expect(Math.abs(left - right) / Math.max(1, left + right)).toBeLessThan(0.01);
    }
  });

  it("mini mode draws without text, registers hits, and is fast", () => {
    render(rows, { mini: true });
    const t0 = performance.now();
    const { calls, hits } = render(rows, { mini: true, w: 181, h: 121 });
    const ms = performance.now() - t0;
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finite(calls)).toBe(true);
    expect(ms).toBeLessThan(40);
  });

  it("is deterministic across repaints", () => {
    expect(JSON.stringify(render(rows).calls)).toBe(JSON.stringify(render(rows).calls));
    expect(JSON.stringify(render(rows, { w: 700 }).hits)).toBe(JSON.stringify(render(rows, { w: 700 }).hits));
  });

  it("returns empty-state messages for missing field / no positive data", () => {
    const calls: Call[] = [];
    const hits: HitTarget[] = [];
    const msg = renderOddChart("inkBlot", recCtx(calls), rows, columns, -1, 2, -1, -1, 640, 420, 48, { colors, hits }, false);
    expect(hits).toHaveLength(0);
    expect(msg === undefined || typeof msg === "string").toBe(true);
    for (const data of [[], [["A", "x", -3], ["B", "x", 0]], [["A", "x", null]]] as unknown[][][]) {
      const r = render(data);
      expect(r.hits).toHaveLength(0);
      expect(finite(r.calls)).toBe(true);
    }
  });

  it("handles a single category as one mirrored blot", () => {
    const { hits, calls } = render([["Only", "A", 7]]);
    expect(finite(calls)).toBe(true);
    expect(hits.some((t) => t.match[0]![1] === "Only")).toBe(true);
  });

  it("names Top N leftovers and zero/negative categories in the footer", () => {
    const many: unknown[][] = Array.from({ length: 30 }, (_, i) => [`K${i}`, "A", 30 - i]);
    many.push(["Neg", "A", -5]);
    const { calls, hits } = render(many, { extra: { topN: 6 } });
    expect(new Set(hits.map((t) => t.match[0]![1])).size).toBe(6);
    const t = texts(calls).join(" | ");
    expect(t).toMatch(/24 more not shown \(Top 6\)/);
    expect(t).toMatch(/1 zero\/negative category left out/);
  });

  it("keeps lobes identifiable with legend none and data labels off", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls).join(" | ");
    for (const r of regions) expect(t).toContain(r);
    expect(t).not.toMatch(/\d+%\)/);
  });

  it("opacity and palette change paint", () => {
    const alphas = (o: number) => render(rows, { extra: { opacity: o } }).calls.filter((c) => c.op === "=globalAlpha").map((c) => c.args[0]);
    expect(alphas(0.2)).not.toEqual(alphas(0.9));
    const a = JSON.stringify(render(rows).calls);
    const b = JSON.stringify(render(rows, { extra: { colors: ["#111111", "#eeeeee", "#888888"] } }).calls);
    expect(a).not.toBe(b);
  });

  it("stays fast for 200 rows at full size", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [`K${i % 40}`, "A", 1 + (i % 13)]);
    render(big, { w: 901, h: 561 });
    const t0 = performance.now();
    render(big, { w: 903, h: 563 }); // new size → layout not memoized
    expect(performance.now() - t0).toBeLessThan(150);
  });
});
