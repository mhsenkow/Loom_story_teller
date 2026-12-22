/**
 * Lava lamp blob chart: area-true wax (hit radii and measured fused-wax areas
 * against value targets), time ordering bottom→top, small multiples sharing a
 * scale, mini / edge data, determinism, opacity and speed.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { lastLavaLampLayout } from "../lavaLamp";
import { marchingSquares, metaballField, pointInPolygon, polygonArea, sampleField } from "../blobShared";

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

const columns = ["date", "lamp", "value"];
const lampsNames = ["North", "South", "West"];
const rows: unknown[][] = Array.from({ length: 90 }, (_, i) => [
  new Date(Date.UTC(2026, 0, Math.floor(i / 3) + 1)).toISOString().slice(0, 10),
  lampsNames[i % 3],
  5 + ((i * 37) % 90) + 20 * Math.sin(i / 7),
]);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(data: unknown[][], opts: { mini?: boolean; w?: number; h?: number; ci?: number; extra?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = opts.w ?? (mini ? 180 : 720);
  const h = opts.h ?? (mini ? 120 : 460);
  renderOddChart(
    "lavaLamp",
    recCtx(calls),
    data,
    columns,
    0,
    2,
    opts.ci ?? 1,
    -1,
    w,
    h,
    mini ? 6 : 48,
    { colors, hits, ...opts.extra },
    mini,
  );
  return { calls, hits, w, h };
}

const finite = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));
const circles = (hits: HitTarget[]) => hits.filter((t): t is Extract<HitTarget, { shape: "circle" }> => t.shape === "circle");

describe("lavaLamp", () => {
  it("draws one lamp per series with area-true blob hits on a shared scale", () => {
    const { calls, hits } = render(rows);
    expect(finite(calls)).toBe(true);
    const cs = circles(hits);
    expect(cs.length).toBeGreaterThan(10);
    const lamps = new Set(cs.map((t) => t.match.find(([c]) => c === 1)?.[1]));
    expect([...lamps].sort()).toEqual(["North", "South", "West"]);
    // π r² / value is the same for every blob in every lamp (one area scale).
    const layout = lastLavaLampLayout()!;
    const ratios = layout.lamps.flatMap((l) => l.blobs.map((b) => (Math.PI * b.r * b.r) / b.value));
    for (const r of ratios) expect(r / layout.unitArea).toBeCloseTo(1, 6);
    for (const t of cs) expect(Number.isFinite(Number(t.summary?.row[1]))).toBe(true);
    expect(texts(calls).some((s) => s.includes("North"))).toBe(true);
  });

  it("orders periods bottom → top", () => {
    render(rows);
    for (const l of lastLavaLampLayout()!.lamps) {
      for (let i = 1; i < l.blobs.length; i++) {
        expect(l.blobs[i]!.chunk).toBeGreaterThan(l.blobs[i - 1]!.chunk);
        expect(l.blobs[i]!.y).toBeLessThan(l.blobs[i - 1]!.y);
      }
    }
  });

  it("fused wax areas match their values (calibrated metaballs)", () => {
    render(rows, { ci: -1, w: 800, h: 560 });
    const layout = lastLavaLampLayout()!;
    let checked = 0;
    for (const l of layout.lamps) {
      const fused = l.blobs.filter((b) => b.r >= l.cell * 2.2);
      if (!fused.length) continue;
      // Re-contour the same field (reach 4) on a 1px grid — finer than the paint grid.
      const fine = marchingSquares(
        sampleField(
          l.rect,
          1,
          metaballField(
            fused.map((b) => ({ x: b.x, y: b.y, r: b.rb })),
            4,
          ),
        ),
        1,
      );
      const waxArea = fine.reduce((s, c) => s + (c.hole ? -c.area : c.area), 0);
      const targetTotal = fused.reduce((s, b) => s + Math.PI * b.r * b.r, 0);
      expect(Math.abs(waxArea - targetTotal) / targetTotal).toBeLessThan(0.04);
      // Each run (outer contour) holds the area of the blobs inside it.
      for (const c of l.contours.filter((c) => !c.hole)) {
        const inside = fused.filter((b) => pointInPolygon({ x: b.x, y: b.y }, c.points));
        if (!inside.length) continue;
        const holes = l.contours.filter((h) => h.hole && pointInPolygon(h.points[0]!, c.points)).reduce((s, h) => s + h.area, 0);
        const measured = polygonArea(c.points) - holes;
        const target = inside.reduce((s, b) => s + Math.PI * b.r * b.r, 0);
        expect(Math.abs(measured - target) / target).toBeLessThan(0.1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
  });

  it("bigger values make bigger blobs (monotonic)", () => {
    const { hits } = render(rows, { ci: -1 });
    const cs = circles(hits).map((t) => ({ r: t.r, v: Number(t.summary?.row[1]) }));
    const sorted = [...cs].sort((a, b) => a.v - b.v);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.r).toBeGreaterThanOrEqual(sorted[i - 1]!.r - 1e-9);
  });

  it("mini mode draws without text and still registers hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finite(calls)).toBe(true);
  });

  it("is deterministic across repaints", () => {
    const a = render(rows);
    const b = render(rows);
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls));
    expect(JSON.stringify(a.hits)).toBe(JSON.stringify(b.hits));
  });

  it("empty states, one period, zero / negative notes", () => {
    expect(render([]).hits).toHaveLength(0);
    const neg = render([
      ["2026-01-01", "A", -2],
      ["2026-01-02", "A", 0],
    ]);
    expect(neg.hits).toHaveLength(0);
    expect(texts(neg.calls).join(" ")).toMatch(/positive/);
    const one = render([["2026-01-01", "A", 7]]);
    expect(circles(one.hits)).toHaveLength(1);
    const mixed = render([...rows, ["2026-03-15", "North", -9]]);
    expect(texts(mixed.calls).join(" ")).toMatch(/zero\/negative/);
    expect(finite(mixed.calls)).toBe(true);
  });

  it("names rows that have a value but no usable period", () => {
    const { calls } = render([...rows, [null, "North", 12], ["", "South", 7]]);
    expect(texts(calls).join(" ")).toMatch(/2 rows without a usable date skipped/);
  });

  it("caps lamps and names the rest", () => {
    const many = rows.map((r, i) => [r[0], `L${i % 12}`, r[2]]);
    const { calls, hits } = render(many, { w: 520 });
    const shown = new Set(circles(hits).map((t) => t.match.find(([c]) => c === 1)?.[1]));
    expect(shown.size).toBeLessThan(12);
    expect(texts(calls).join(" ")).toMatch(/more lamps? not shown/);
  });

  it("legend hidden + labels off keeps lamp names and the time axis", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls).join(" ");
    expect(t).toMatch(/North/);
    expect(t).toMatch(/2026-01/);
  });

  it("opacity changes paint", () => {
    const ga = (o: number) =>
      render(rows, { extra: { opacity: o } })
        .calls.filter((c) => c.op === "=globalAlpha")
        .map((c) => c.args[0]);
    expect(ga(0.2)).not.toEqual(ga(0.9));
  });

  it("stays fast for 200 rows (full) and mini", () => {
    const big: unknown[][] = Array.from({ length: 200 }, (_, i) => [
      new Date(Date.UTC(2025, 0, 1 + (i % 100))).toISOString().slice(0, 10),
      lampsNames[i % 3],
      1 + ((i * 13) % 50),
    ]);
    let t0 = performance.now();
    render(big, { w: 900, h: 560 });
    expect(performance.now() - t0).toBeLessThan(250);
    t0 = performance.now();
    render(big, { mini: true });
    expect(performance.now() - t0).toBeLessThan(60);
  });
});
