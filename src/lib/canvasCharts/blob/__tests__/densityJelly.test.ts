/**
 * Density jelly: KDE tiers hold the stated share of points (truthfulness),
 * tiers nest with shrinking area, paint is finite / deterministic, minis are
 * text-free, groups stay identifiable with the legend hidden, and nothing is
 * dropped silently.
 */
import { describe, expect, it } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";
import { artRandom } from "../blobShared";
import { JELLY_QUANTILES, insideTier, jellyShape } from "../densityJelly";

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

function gauss(rnd: () => number): number {
  return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
}

const columns = ["label", "group", "x", "y"];
function clusters(n: number, seed = 7): unknown[][] {
  const rnd = artRandom(seed);
  const centers: Record<string, [number, number, number, number]> = {
    Alpha: [30, 60, 8, 10],
    Beta: [70, 35, 12, 6],
    Gamma: [55, 80, 6, 5],
  };
  const names = Object.keys(centers);
  return Array.from({ length: n }, (_, i) => {
    const g = names[i % names.length]!;
    const [mx, my, sx, sy] = centers[g]!;
    return [`r${i}`, g, mx + gauss(rnd) * sx, my + gauss(rnd) * sy];
  });
}
const rows = clusters(240);
const colors = ["#3366cc", "#dc3912", "#ff9900", "#109618", "#990099"];

function render(
  data: unknown[][],
  opts: { mini?: boolean; ci?: number; xi?: number; yi?: number; extra?: Record<string, unknown> } = {},
) {
  const calls: Call[] = [];
  const hits: HitTarget[] = [];
  const mini = opts.mini ?? false;
  const w = mini ? 180 : 720;
  const h = mini ? 120 : 460;
  renderOddChart(
    "densityJelly",
    recCtx(calls),
    data,
    columns,
    opts.xi ?? 2,
    opts.yi ?? 3,
    opts.ci ?? 1,
    -1,
    w,
    h,
    mini ? 6 : 56,
    { colors, hits, axisFontSize: 14, ...opts.extra },
    mini,
  );
  return { calls, hits };
}

const finite = (calls: Call[]) => calls.every((c) => c.args.every((a) => typeof a !== "number" || Number.isFinite(a)));
const texts = (calls: Call[]) => calls.filter((c) => c.op === "fillText").map((c) => String(c.args[0]));

describe("jellyShape (truthfulness)", () => {
  const rnd = artRandom(42);
  const pts = Array.from({ length: 400 }, () => ({ x: 300 + gauss(rnd) * 60, y: 200 + gauss(rnd) * 35 }));
  const rect = { left: 40, top: 20, right: 640, bottom: 400 };
  const shape = jellyShape(pts, rect)!;

  it("each tier holds ≈ its stated share of points", () => {
    expect(shape.tiers.map((t) => t.q)).toEqual([...JELLY_QUANTILES]);
    for (const t of shape.tiers) {
      // Density-threshold share (exact up to ties) …
      expect(Math.abs(t.share - t.q)).toBeLessThan(0.02);
      // … and the drawn, smoothed contour polygons agree within a few percent.
      const inside = pts.filter((p) => insideTier(t, p)).length / pts.length;
      expect(Math.abs(inside - t.q)).toBeLessThan(0.05);
    }
  });

  it("tiers nest: higher levels, strictly smaller areas, inner peak inside every tier", () => {
    for (let k = 1; k < shape.tiers.length; k++) {
      expect(shape.tiers[k]!.level).toBeGreaterThan(shape.tiers[k - 1]!.level);
      expect(shape.tiers[k]!.area).toBeLessThan(shape.tiers[k - 1]!.area);
    }
    for (const t of shape.tiers) expect(insideTier(t, shape.peak)).toBe(true);
  });

  it("a tighter cloud gives a smaller core (area tracks spread monotonically)", () => {
    const r2 = artRandom(42);
    const tight = Array.from({ length: 400 }, () => ({ x: 300 + gauss(r2) * 30, y: 200 + gauss(r2) * 18 }));
    const s2 = jellyShape(tight, rect)!;
    for (let k = 0; k < 3; k++) expect(s2.tiers[k]!.area).toBeLessThan(shape.tiers[k]!.area);
  });

  it("returns null for < 3 points and stays finite for constant data", () => {
    expect(jellyShape([{ x: 1, y: 1 }], rect)).toBeNull();
    const same = jellyShape(Array.from({ length: 20 }, () => ({ x: 200, y: 200 })), rect)!;
    expect(same.tiers.every((t) => Number.isFinite(t.area) && Number.isFinite(t.level))).toBe(true);
  });
});

describe("densityJelly drawer", () => {
  it("draws one jelly per group with layered keys, axes and tier-aware point hover", () => {
    const { calls, hits } = render(rows);
    expect(finite(calls)).toBe(true);
    const t = texts(calls);
    expect(t).toContain("Jelly layers");
    expect(t.some((s) => s.includes("densest 25%"))).toBe(true);
    for (const g of ["Alpha", "Beta", "Gamma"]) expect(t).toContain(g);
    const pointHits = hits.filter((h) => h.rowIndex != null);
    expect(pointHits.length).toBe(rows.length);
    for (const hit of pointHits) {
      expect(hit.summary?.columns).toEqual(["x", "y", "group", "Jelly layer"]);
      expect(String(hit.summary?.row[3])).toMatch(/inside densest|outside the densest/);
    }
    // One core hit per jelly, reporting measured shares.
    const cores = hits.filter((h) => h.rowIndex == null);
    expect(cores).toHaveLength(3);
    for (const c of cores) expect(c.summary?.columns).toContain("Share in densest 25%");
    // Each point's reported layer matches its group's core share roughly: ~25% "inside densest 25%".
    const inCore = pointHits.filter((h) => String(h.summary?.row[3]) === "inside densest 25%").length;
    expect(Math.abs(inCore / pointHits.length - 0.25)).toBeLessThan(0.06);
  });

  it("is deterministic across repaints", () => {
    expect(JSON.stringify(render(rows).calls)).toBe(JSON.stringify(render(rows).calls));
  });

  it("opacity, palette and legend all change the paint", () => {
    const base = JSON.stringify(render(rows, { extra: { opacity: 0.2 } }).calls);
    expect(JSON.stringify(render(rows, { extra: { opacity: 0.9 } }).calls)).not.toBe(base);
    expect(JSON.stringify(render(rows, { extra: { opacity: 0.2, colors: ["#ab2345", "#12abcd"] } }).calls)).not.toBe(base);
    expect(JSON.stringify(render(rows, { extra: { opacity: 0.2, legendPosition: "none" } }).calls)).not.toBe(base);
  });

  it("mini thumbnails draw without text and still register hits", () => {
    const { calls, hits } = render(rows, { mini: true });
    expect(texts(calls)).toHaveLength(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(finite(calls)).toBe(true);
  });

  it("legend hidden + labels off keeps every jelly named directly", () => {
    const { calls } = render(rows, { extra: { legendPosition: "none", showDataLabels: false } });
    const t = texts(calls);
    for (const g of ["Alpha", "Beta", "Gamma"]) expect(t).toContain(g);
    expect(t.some((s) => s.includes("densest 75%"))).toBe(true);
    expect(t).not.toContain("Jelly layers");
  });

  it("works without a color field (single jelly)", () => {
    const { calls, hits } = render(rows, { ci: -1 });
    expect(finite(calls)).toBe(true);
    expect(hits.filter((h) => h.rowIndex == null)).toHaveLength(1);
  });

  it("notes groups that get no jelly and pools when every group is tiny", () => {
    const many = rows.map((r, i) => [r[0], `G${i % 40}`, r[2], r[3]]);
    const a = texts(render(many).calls);
    expect(a.some((s) => /dots only/.test(s))).toBe(true);
    const unique = rows.map((r, i) => [r[0], i, r[2], r[3]]); // numeric color field, all distinct
    const b = texts(render(unique).calls);
    expect(b.some((s) => /one jelly of all/.test(s))).toBe(true);
    const skipped = [...rows, ["bad", "Alpha", null, "x"]];
    expect(texts(render(skipped).calls).some((s) => /1 row without numeric X\/Y skipped/.test(s))).toBe(true);
  });

  it("returns messages / stays finite for empty, missing, tiny and degenerate data", () => {
    const calls: Call[] = [];
    const hits: HitTarget[] = [];
    renderOddChart("densityJelly", recCtx(calls), rows, columns, 2, -1, 1, -1, 640, 420, 56, { colors, hits }, false);
    expect(hits).toHaveLength(0);
    expect(texts(calls).some((s) => /needs numeric X and Y/.test(s))).toBe(true);
    for (const data of [
      [],
      [["a", "A", 1, 2]],
      [["a", "A", 0, 0], ["b", "A", 0, 0], ["c", "A", 0, 0], ["d", "A", 0, 0]],
      [["a", "A", -5, -1], ["b", "A", -3, -9], ["c", "B", -1, -2], ["d", "B", -7, -4]],
      [["a", "A", null, 2], ["b", "A", 3, null]],
      Array.from({ length: 30 }, (_, i) => [`k${i}`, "A", 5, i]),
    ] as unknown[][][]) {
      const r = render(data);
      expect(finite(r.calls)).toBe(true);
      const m = render(data, { mini: true });
      expect(finite(m.calls)).toBe(true);
    }
  });

  it("stays within the paint budget for 200 rows (fresh layout, no memo)", () => {
    const data = clusters(200, 99);
    const t0 = performance.now();
    render(data);
    const full = performance.now() - t0;
    const t1 = performance.now();
    render(clusters(200, 101), { mini: true });
    const mini = performance.now() - t1;
    // Generous bounds for CI noise; real-canvas timings are ~25 ms / ~3 ms.
    expect(full).toBeLessThan(250);
    expect(mini).toBeLessThan(80);
  });
});
