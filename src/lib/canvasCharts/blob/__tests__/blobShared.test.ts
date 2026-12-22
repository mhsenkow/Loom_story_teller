/**
 * Shared blob geometry: area-true radii, seeded force layout, marching
 * squares, metaball calibration, splines, polygon clipping, power diagrams,
 * Voronoi treemaps, foam walls, KDE levels and polygon hit strips.
 */
import { describe, expect, it } from "vitest";
import type { HitTarget } from "../../../chartTooltip";
import { pickHitTarget } from "../../../chartTooltip";
import type { OddEnv } from "../../oddShared";
import {
  areaRadiusScale,
  calibrateMetaballs,
  chaikin,
  circlePolygon,
  clipPolygonConvex,
  clipPolygonHalfPlane,
  closedSplinePoints,
  densityLevelsForQuantiles,
  fitCirclesInto,
  foamCells,
  forceLayout,
  hitPolygon,
  insetConvexPolygon,
  kde2dGrid,
  marchingSquares,
  metaballField,
  metaballOwnAreas,
  pointInPolygon,
  traceRoundedPolygon,
  polygonArea,
  polygonCentroid,
  polygonLabelPoint,
  polygonSignedArea,
  powerDiagram,
  radiusForArea,
  resampleClosed,
  sampleField,
  scottBandwidth,
  traceClosedSpline,
  voronoiTreemap,
  wobblyBlob,
  artRandom,
  type Pt,
} from "../blobShared";

const square = (s: number, x = 0, y = 0): Pt[] => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

describe("area-true radii", () => {
  it("radiusForArea gives π r² = value · unit", () => {
    const r = radiusForArea(10, 3);
    expect(Math.PI * r * r).toBeCloseTo(30, 9);
    expect(radiusForArea(0, 3)).toBe(0);
    expect(radiusForArea(-5, 3)).toBe(0);
    expect(radiusForArea(Number.NaN, 3)).toBe(0);
  });
  it("areaRadiusScale keeps area ∝ value under both limits", () => {
    const vals = [1, 4, 9, 16];
    const s = areaRadiusScale(vals, { totalArea: 1000, maxRadius: 10 });
    const areas = vals.map((v) => Math.PI * s.radius(v) ** 2);
    for (let i = 1; i < vals.length; i++) expect(areas[i]! / areas[0]!).toBeCloseTo(vals[i]! / vals[0]!, 9);
    expect(s.radius(16)).toBeLessThanOrEqual(10 + 1e-9);
    expect(areas.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1000 + 1e-6);
    expect(areaRadiusScale([], { totalArea: 100 }).radius(5)).toBe(0);
  });
});

describe("forceLayout", () => {
  const nodes = Array.from({ length: 24 }, (_, i) => ({ r: 6 + (i % 5) * 3, group: i % 3 }));
  it("is deterministic and overlap-free", () => {
    const a = forceLayout(nodes, { cx: 200, cy: 150, seed: "x", iterations: 200, padding: 1 });
    const b = forceLayout(nodes, { cx: 200, cy: 150, seed: "x", iterations: 200, padding: 1 });
    expect(a).toEqual(b);
    for (let i = 0; i < nodes.length; i++) {
      expect(Number.isFinite(a[i]!.x) && Number.isFinite(a[i]!.y)).toBe(true);
      for (let j = i + 1; j < nodes.length; j++) {
        const d = Math.hypot(a[i]!.x - a[j]!.x, a[i]!.y - a[j]!.y);
        expect(d).toBeGreaterThan(nodes[i]!.r + nodes[j]!.r - 0.5);
      }
    }
  });
  it("pulls groups together (members nearer own centroid than others')", () => {
    const p = forceLayout(nodes, { cx: 0, cy: 0, seed: 3, iterations: 300, groupStrength: 0.12 });
    const cent = [0, 1, 2].map((g) => {
      const m = p.filter((_, i) => i % 3 === g);
      return { x: m.reduce((s, q) => s + q.x, 0) / m.length, y: m.reduce((s, q) => s + q.y, 0) / m.length };
    });
    let own = 0;
    p.forEach((q, i) => {
      const d = cent.map((c) => Math.hypot(q.x - c.x, q.y - c.y));
      if (d.indexOf(Math.min(...d)) === i % 3) own++;
    });
    expect(own / p.length).toBeGreaterThan(0.7);
  });
  it("honors springs, fixed nodes and bounds", () => {
    const ns = [{ r: 5, fixed: true, x: 0, y: 0 }, { r: 5 }, { r: 5 }];
    const p = forceLayout(ns, { cx: 0, cy: 0, links: [{ source: 0, target: 1, distance: 40, strength: 0.8 }], bounds: { left: -50, top: -50, right: 50, bottom: 50 } });
    expect(p[0]).toEqual({ x: 0, y: 0 });
    expect(Math.hypot(p[1]!.x, p[1]!.y)).toBeGreaterThan(20);
    for (const q of p) expect(Math.abs(q.x) <= 45 && Math.abs(q.y) <= 45).toBe(true);
    expect(forceLayout([], { cx: 0, cy: 0 })).toEqual([]);
  });
  it("fitCirclesInto scales uniformly and fits", () => {
    const cs = [{ x: 0, y: 0, r: 50 }, { x: 200, y: 0, r: 100 }];
    const f = fitCirclesInto(cs, { left: 0, top: 0, right: 100, bottom: 100 });
    const out = cs.map(f.apply);
    expect(out[1]!.r / out[0]!.r).toBeCloseTo(2, 9);
    for (const c of out) {
      expect(c.x - c.r).toBeGreaterThanOrEqual(-1e-9);
      expect(c.x + c.r).toBeLessThanOrEqual(100 + 1e-9);
    }
  });
});

describe("marching squares", () => {
  it("traces a circle of the right area", () => {
    const grid = sampleField({ left: 0, top: 0, right: 100, bottom: 100 }, 2, (x, y) => 30 - Math.hypot(x - 50, y - 50));
    const loops = marchingSquares(grid, 0);
    expect(loops).toHaveLength(1);
    expect(loops[0]!.hole).toBe(false);
    expect(loops[0]!.area).toBeCloseTo(Math.PI * 900, -1);
    expect(polygonSignedArea(loops[0]!.points)).toBeGreaterThan(0);
  });
  it("finds holes (annulus) and closes regions cut by the grid edge", () => {
    const grid = sampleField({ left: 0, top: 0, right: 100, bottom: 100 }, 2, (x, y) => {
      const d = Math.hypot(x - 50, y - 50);
      return d > 15 && d < 35 ? 1 : 0;
    });
    const loops = marchingSquares(grid, 0.5);
    expect(loops).toHaveLength(2);
    const hole = loops.find((l) => l.hole)!;
    expect(hole).toBeTruthy();
    expect(polygonSignedArea(hole.points)).toBeLessThan(0);
    const edge = marchingSquares(sampleField({ left: 0, top: 0, right: 50, bottom: 50 }, 5, () => 1), 0.5);
    expect(edge).toHaveLength(1);
    expect(edge[0]!.area).toBeCloseTo(2500, -2);
    expect(marchingSquares(sampleField({ left: 0, top: 0, right: 10, bottom: 10 }, 1, () => 0), 0.5)).toEqual([]);
  });
  it("two separate blobs stay separate; overlapping metaballs fuse", () => {
    const rect = { left: 0, top: 0, right: 200, bottom: 100 };
    const apart = marchingSquares(sampleField(rect, 2, metaballField([{ x: 40, y: 50, r: 15 }, { x: 160, y: 50, r: 15 }])), 1);
    expect(apart.filter((l) => !l.hole)).toHaveLength(2);
    const fused = marchingSquares(sampleField(rect, 2, metaballField([{ x: 85, y: 50, r: 20 }, { x: 115, y: 50, r: 20 }])), 1);
    expect(fused.filter((l) => !l.hole)).toHaveLength(1);
  });
  it("a lone metaball's iso-region at threshold 1 is its circle", () => {
    const own = metaballOwnAreas([{ x: 50, y: 50, r: 20 }], { left: 0, top: 0, right: 100, bottom: 100 }, 1);
    expect(own[0]! / (Math.PI * 400)).toBeCloseTo(1, 1);
  });
  it("calibrateMetaballs brings fused own-areas back to target", () => {
    const rect = { left: 0, top: 0, right: 200, bottom: 120 };
    const balls = [{ x: 80, y: 60, r: 25 }, { x: 115, y: 60, r: 18 }, { x: 100, y: 85, r: 12 }];
    const targets = balls.map((b) => Math.PI * b.r * b.r);
    const before = metaballOwnAreas(balls, rect, 2).map((a, i) => Math.abs(a - targets[i]!) / targets[i]!);
    const { balls: fixed, errors } = calibrateMetaballs(balls, targets, { rect, cell: 2, passes: 6 });
    expect(Math.max(...errors.map(Math.abs))).toBeLessThan(Math.max(...before));
    expect(Math.max(...errors.map(Math.abs))).toBeLessThan(0.06);
    expect(fixed.every((b, i) => b.r <= balls[i]!.r + 1e-9)).toBe(true);
  });
});

describe("smoothing / splines", () => {
  const sq = square(10);
  it("chaikin doubles points and stays inside the hull", () => {
    const c = chaikin(sq, 2);
    expect(c).toHaveLength(16);
    for (const p of c) expect(pointInPolygon(p, [{ x: -0.01, y: -0.01 }, { x: 10.01, y: -0.01 }, { x: 10.01, y: 10.01 }, { x: -0.01, y: 10.01 }])).toBe(true);
    expect(chaikin(sq, 1, false)[0]).toEqual(sq[0]);
  });
  it("resampleClosed spaces points evenly", () => {
    const r = resampleClosed(sq, 1);
    expect(r).toHaveLength(40);
    expect(polygonArea(r)).toBeCloseTo(100, 0);
  });
  it("closed spline passes through the control points and traces Béziers", () => {
    const pts = circlePolygon(0, 0, 10, 6);
    const s = closedSplinePoints(pts, 4);
    expect(s).toHaveLength(24);
    expect(s[0]!.x).toBeCloseTo(pts[0]!.x, 9);
    expect(s[4]!.y).toBeCloseTo(pts[1]!.y, 9);
    const calls: string[] = [];
    const sink = { moveTo: () => calls.push("m"), bezierCurveTo: (...a: number[]) => { calls.push("c"); expect(a.every(Number.isFinite)).toBe(true); }, lineTo: () => calls.push("l"), closePath: () => calls.push("z") };
    traceClosedSpline(sink, pts);
    expect(calls.join("")).toBe("mcccccc" + "z");
    // Curve through a circle's vertices stays close to the circle.
    for (const p of s) expect(Math.hypot(p.x, p.y)).toBeGreaterThan(8.5);
  });
});

describe("polygons", () => {
  it("area, centroid, containment", () => {
    const sq = square(4, 2, 2);
    expect(polygonArea(sq)).toBe(16);
    expect(polygonCentroid(sq)).toEqual({ x: 4, y: 4 });
    expect(pointInPolygon({ x: 3, y: 3 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 7, y: 3 }, sq)).toBe(false);
  });
  it("half-plane + convex clipping (either winding)", () => {
    const sq = square(10);
    expect(polygonArea(clipPolygonHalfPlane(sq, 1, 0, 4))).toBeCloseTo(40, 9);
    const clip = square(10, 5, 5);
    expect(polygonArea(clipPolygonConvex(sq, clip))).toBeCloseTo(25, 9);
    expect(polygonArea(clipPolygonConvex(sq, [...clip].reverse()))).toBeCloseTo(25, 9);
    expect(clipPolygonConvex(sq, square(3, 50, 50))).toEqual([]);
  });
  it("inset shrinks convex polygons by d on every side", () => {
    expect(polygonArea(insetConvexPolygon(square(10), 1))).toBeCloseTo(64, 9);
    expect(polygonArea(insetConvexPolygon([...square(10)].reverse(), 1))).toBeCloseTo(64, 9);
    expect(insetConvexPolygon(square(10), 6)).toEqual([]);
  });
  it("label point sits deep inside an L shape", () => {
    const L = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 10 }, { x: 0, y: 10 }];
    const lp = polygonLabelPoint(L);
    expect(pointInPolygon(lp, L)).toBe(true);
    expect(lp.r).toBeGreaterThan(0.8);
    const sq = polygonLabelPoint(square(10));
    expect(sq.r).toBeCloseTo(5, 0);
  });
  it("wobblyBlob is seeded and area-true", () => {
    const a = wobblyBlob(50, 50, 20, "cell-a", { wobble: 0.2 });
    expect(a).toEqual(wobblyBlob(50, 50, 20, "cell-a", { wobble: 0.2 }));
    expect(a).not.toEqual(wobblyBlob(50, 50, 20, "cell-b", { wobble: 0.2 }));
    expect(polygonArea(a)).toBeCloseTo(Math.PI * 400, 6);
  });
});

describe("power diagrams", () => {
  const box = square(100);
  it("equal weights → ordinary Voronoi that tiles the boundary", () => {
    const cells = powerDiagram([{ x: 25, y: 50, w: 0 }, { x: 75, y: 50, w: 0 }], box);
    expect(polygonArea(cells[0]!)).toBeCloseTo(5000, 6);
    expect(polygonArea(cells[1]!)).toBeCloseTo(5000, 6);
  });
  it("a heavier site claims more area; total is preserved", () => {
    const sites = [{ x: 25, y: 50, w: 900 }, { x: 75, y: 50, w: 0 }, { x: 50, y: 10, w: 100 }];
    const cells = powerDiagram(sites, box);
    expect(cells.reduce((s, c) => s + polygonArea(c), 0)).toBeCloseTo(10000, 6);
    expect(polygonArea(cells[0]!)).toBeGreaterThan(polygonArea(cells[1]!));
  });
  it("voronoiTreemap converges to value-true cell areas", () => {
    const values = [30, 20, 15, 12, 10, 8, 5];
    const boundary = circlePolygon(150, 150, 120, 64);
    const res = voronoiTreemap(values, boundary, { seed: "vt", tolerance: 0.02, maxIter: 400 });
    const total = polygonArea(boundary);
    const sum = values.reduce((a, b) => a + b, 0);
    expect(res.maxError).toBeLessThan(0.05);
    expect(res.totalError).toBeLessThan(0.02);
    res.cells.forEach((c, i) => {
      expect(c.index).toBe(i);
      expect(c.area / total).toBeCloseTo(values[i]! / sum, 1);
    });
    expect(voronoiTreemap(values, boundary, { seed: "vt", tolerance: 0.02, maxIter: 400 })).toEqual(res);
  });
  it("voronoiTreemap handles a single value, zeros and empty input", () => {
    const boundary = square(10);
    const one = voronoiTreemap([0, 5, -1], boundary);
    expect(one.cells).toHaveLength(3);
    expect(one.cells[0]!.polygon).toEqual([]);
    expect(polygonArea(one.cells[1]!.polygon)).toBeCloseTo(100, 9);
    expect(voronoiTreemap([], boundary).cells).toEqual([]);
  });
  it("foamCells flatten shared walls and leave lone bubbles round", () => {
    const cells = foamCells([{ x: 0, y: 0, r: 10 }, { x: 15, y: 0, r: 10 }, { x: 100, y: 0, r: 5 }], { segments: 64 });
    expect(Math.max(...cells[0]!.map((p) => p.x))).toBeCloseTo(7.5, 6);
    expect(Math.min(...cells[1]!.map((p) => p.x))).toBeCloseTo(7.5, 6);
    expect(polygonArea(cells[2]!)).toBeCloseTo(polygonArea(circlePolygon(0, 0, 5, 64)), 9);
    const gapped = foamCells([{ x: 0, y: 0, r: 10 }, { x: 15, y: 0, r: 10 }], { gap: 2 });
    expect(Math.max(...gapped[0]!.map((p) => p.x))).toBeCloseTo(6.5, 6);
  });
});

describe("kernel density", () => {
  it("Scott bandwidth and HDR quantile levels", () => {
    expect(scottBandwidth([1])).toBe(0);
    const rnd = artRandom(11);
    const pts = Array.from({ length: 400 }, () => {
      // Box–Muller around (100, 100), σ = 15
      const u = Math.max(1e-9, rnd());
      const v = rnd();
      const m = Math.sqrt(-2 * Math.log(u)) * 15;
      return { x: 100 + m * Math.cos(2 * Math.PI * v), y: 100 + m * Math.sin(2 * Math.PI * v) };
    });
    const h = scottBandwidth(pts.map((p) => p.x));
    expect(h).toBeGreaterThan(5);
    expect(h).toBeLessThan(15);
    const rect = { left: 0, top: 0, right: 200, bottom: 200 };
    const grid = kde2dGrid(pts, rect, 4, h, h);
    let mass = 0;
    for (const v of grid.values) mass += v * 16;
    expect(mass).toBeCloseTo(1, 1);
    const levels = densityLevelsForQuantiles(grid, pts, [0.75, 0.5, 0.25]);
    expect(levels[0]!).toBeLessThan(levels[1]!);
    expect(levels[1]!).toBeLessThan(levels[2]!);
    // The 50% region holds about half of the points.
    const half = marchingSquares(grid, levels[1]!).filter((l) => !l.hole);
    const inside = pts.filter((p) => half.some((l) => pointInPolygon(p, l.points))).length / pts.length;
    expect(inside).toBeGreaterThan(0.4);
    expect(inside).toBeLessThan(0.6);
  });
});

describe("hitPolygon", () => {
  it("covers a triangle with strip rects that pick inside and miss outside", () => {
    const hits: HitTarget[] = [];
    const env = { opts: { hits }, hitStart: 0, w: 400, h: 400 } as unknown as OddEnv;
    const tri = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 100, y: 300 }];
    hitPolygon(env, tri, [[0, "A"]], 3, { columns: ["k"], row: ["A"] });
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.length).toBeLessThanOrEqual(40);
    expect(hits.every((h) => h.shape === "rect" && h.mark?.w === 200)).toBe(true);
    expect(pickHitTarget(hits, 130, 130)?.match).toEqual([[0, "A"]]);
    expect(pickHitTarget(hits, 280, 280)).toBeNull();
    hitPolygon(env, [], [[0, "B"]]);
    expect(hits.some((h) => h.match[0]![1] === "B")).toBe(false);
  });
});

describe("traceRoundedPolygon", () => {
  it("keeps very acute corners inside the polygon (no arcTo spikes)", () => {
    const pts: { x: number; y: number }[] = [];
    const rec = {
      moveTo: (x: number, y: number) => pts.push({ x, y }),
      lineTo: (x: number, y: number) => pts.push({ x, y }),
      arcTo: (x1: number, y1: number, x2: number, y2: number) => {
        pts.push({ x: x1, y: y1 }, { x: x2, y: y2 });
      },
      closePath: () => {},
    };
    // A sliver triangle (~2 degree tip) with a radius far larger than it can hold.
    const poly = [
      { x: 0, y: 0 },
      { x: 200, y: 3 },
      { x: 0, y: 7 },
    ];
    traceRoundedPolygon(rec, poly, 40);
    expect(pts.length).toBeGreaterThan(3);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-6);
      expect(p.x).toBeLessThanOrEqual(200 + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(-1e-6);
      expect(p.y).toBeLessThanOrEqual(7 + 1e-6);
    }
  });
});
