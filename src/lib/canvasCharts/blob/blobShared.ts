// =================================================================
// Loom — Shared geometry for blob (amorphous / organic) odd charts
// =================================================================
// Re-exports the art helpers (seeded PRNG, aggregation, legend) and adds the
// geometry several blob kinds build on:
//
//   - area-true radii                 areaRadiusScale, radiusForArea
//   - seeded force layout             forceLayout, fitCirclesInto
//   - scalar fields + iso-contours    sampleField, marchingSquares, metaballField,
//                                     metaballOwnAreas, calibrateMetaballs
//   - smoothing / splines             chaikin, resampleClosed, closedSplinePoints,
//                                     traceClosedSpline, traceSmoothPolygon
//   - polygons                        polygonArea, polygonSignedArea, polygonCentroid,
//                                     polygonBBox, pointInPolygon, clipPolygonHalfPlane,
//                                     clipPolygonConvex, insetConvexPolygon,
//                                     polygonLabelPoint, circlePolygon, wobblyBlob,
//                                     traceRoundedPolygon
//   - power diagrams                  powerDiagram, voronoiTreemap, foamCells
//   - kernel density                  scottBandwidth, kde2dGrid, densityLevelsForQuantiles
//   - hover                           hitPolygon (strip rects; no new HitTarget shape)
//
// Everything here is deterministic: randomness comes only from `artRandom`
// seeded by the caller (never Math.random), so paint digests stay stable.
// Coordinates are canvas pixels (y down).
// =================================================================
import { withAlpha, categoryIndex } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { artCategoryTotals, artMeasureTitle, artRandom, artValueLabel, drawArtLegend } from "../art/artShared";
import { basePlot, fieldName, firstRowIndex, hitCircle, hitRect, oddFont, type OddEnv, type OddSummary } from "../oddShared";

export {
  artRandom,
  hashString,
  artAggregate,
  artCap,
  artCategoryTotals,
  artOrderedSeries,
  artValueLabel,
  artMeasureTitle,
  drawArtLegend,
} from "../art/artShared";

export type Pt = { x: number; y: number };
export type Poly = Pt[];
export type Rect = { left: number; top: number; right: number; bottom: number };

// ---- area-true radii ---------------------------------------------------------

/** Radius of a circle whose area is `value * unitArea` (px² per unit). 0 for non-positive values. */
export function radiusForArea(value: number, unitArea: number): number {
  if (!(value > 0) || !(unitArea > 0) || !Number.isFinite(value * unitArea)) return 0;
  return Math.sqrt((value * unitArea) / Math.PI);
}

/**
 * Area-true radius scale: π·r(v)² = unitArea · v for every v, so circle AREA is
 * proportional to value. `unitArea` is the largest that satisfies both limits:
 *   - totalArea: Σ circle areas ≤ totalArea (e.g. 0.55 × plot area for packing)
 *   - maxRadius: the largest circle's radius ≤ maxRadius
 * Non-positive / non-finite values map to radius 0.
 */
export function areaRadiusScale(
  values: number[],
  limits: { totalArea?: number; maxRadius?: number },
): { unitArea: number; radius: (v: number) => number } {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0);
  const sum = pos.reduce((a, b) => a + b, 0);
  const max = pos.reduce((a, b) => (b > a ? b : a), 0);
  let unitArea = Infinity;
  if (limits.totalArea != null && sum > 0) unitArea = Math.min(unitArea, limits.totalArea / sum);
  if (limits.maxRadius != null && max > 0) unitArea = Math.min(unitArea, (Math.PI * limits.maxRadius * limits.maxRadius) / max);
  if (!Number.isFinite(unitArea) || unitArea <= 0) unitArea = 0;
  return { unitArea, radius: (v: number) => radiusForArea(v, unitArea) };
}

// ---- seeded force layout ------------------------------------------------------

export interface ForceNode {
  r: number;
  /** Nodes sharing a group attract toward their group's centroid. */
  group?: string | number | null;
  /** Optional starting position (otherwise seeded around a group anchor). */
  x?: number;
  y?: number;
  /** Pinned nodes never move (still collide). */
  fixed?: boolean;
}

export interface ForceLink {
  source: number;
  target: number;
  /** Rest length (px). Default: r_s + r_t + 24. */
  distance?: number;
  /** Spring stiffness 0–1. Default 0.3. */
  strength?: number;
}

export interface ForceOpts {
  /** Center the layout pulls toward. */
  cx: number;
  cy: number;
  seed?: number | string;
  /** Fixed iteration count (deterministic). Default 300. */
  iterations?: number;
  /** Gap kept between circles (px). Default 2. Negative lets circles overlap (goo). */
  padding?: number;
  /** Pull toward own group centroid per tick. Default 0.06. */
  groupStrength?: number;
  /** Pull toward (cx, cy) per tick. Default 0.02. */
  centerStrength?: number;
  links?: ForceLink[];
  /** Optional bounding rect; circles are clamped inside it every tick. */
  bounds?: Rect;
  /** Horizontal / vertical stretch of the centering pull (e.g. wide plots: x 0.5). */
  aspect?: { x: number; y: number };
}

/**
 * Deterministic circle layout: group attraction + centering + optional springs
 * + pairwise collision, run for a fixed number of ticks with a cooling alpha.
 * Same input + seed → identical output. Returns positions in input order.
 * O(n²) per tick: fine up to a few hundred nodes.
 */
export function forceLayout(nodes: ForceNode[], opts: ForceOpts): Pt[] {
  const n = nodes.length;
  if (!n) return [];
  const rnd = artRandom(opts.seed ?? 1);
  const iters = Math.max(1, Math.round(opts.iterations ?? 300));
  const pad = opts.padding ?? 2;
  const gS = opts.groupStrength ?? 0.06;
  const cS = opts.centerStrength ?? 0.02;
  const ax = opts.aspect?.x ?? 1;
  const ay = opts.aspect?.y ?? 1;
  const links = opts.links ?? [];
  const groups = new Map<string, number[]>();
  nodes.forEach((d, i) => {
    const g = d.group == null ? "" : String(d.group);
    const arr = groups.get(g);
    if (arr) arr.push(i);
    else groups.set(g, [i]);
  });
  const totalR = nodes.reduce((a, d) => a + Math.max(0, d.r), 0);
  const spread = Math.max(10, Math.sqrt(nodes.reduce((a, d) => a + d.r * d.r, 0)) * 1.2);
  // Group anchors on a golden-angle spiral around the center.
  const anchors = new Map<string, Pt>();
  [...groups.keys()].forEach((g, k) => {
    const rr = groups.size > 1 ? spread * 0.6 * Math.sqrt((k + 0.5) / groups.size) : 0;
    const a = k * 2.399963229728653;
    anchors.set(g, { x: opts.cx + Math.cos(a) * rr * ax, y: opts.cy + Math.sin(a) * rr * ay });
  });
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  nodes.forEach((d, i) => {
    const g = d.group == null ? "" : String(d.group);
    const an = anchors.get(g)!;
    const jitter = Math.max(1, totalR / Math.max(1, n)) * 2;
    x[i] = d.x ?? an.x + (rnd() - 0.5) * jitter;
    y[i] = d.y ?? an.y + (rnd() - 0.5) * jitter;
  });
  const cx = new Map<string, Pt>();
  for (let t = 0; t < iters; t++) {
    const alpha = 1 - t / iters;
    // Group centroids
    cx.clear();
    for (const [g, idx] of groups) {
      let sx = 0;
      let sy = 0;
      for (const i of idx) {
        sx += x[i]!;
        sy += y[i]!;
      }
      cx.set(g, { x: sx / idx.length, y: sy / idx.length });
    }
    for (let i = 0; i < n; i++) {
      if (nodes[i]!.fixed) continue;
      const g = nodes[i]!.group == null ? "" : String(nodes[i]!.group);
      const c = cx.get(g)!;
      if (groups.size > 1) {
        x[i] += (c.x - x[i]!) * gS * alpha;
        y[i] += (c.y - y[i]!) * gS * alpha;
      }
      x[i] += (opts.cx - x[i]!) * cS * alpha * ax;
      y[i] += (opts.cy - y[i]!) * cS * alpha * ay;
    }
    for (const l of links) {
      const a = l.source;
      const b = l.target;
      if (a === b || a < 0 || b < 0 || a >= n || b >= n) continue;
      const dx = x[b]! - x[a]!;
      const dy = y[b]! - y[a]!;
      const d = Math.hypot(dx, dy) || 1e-6;
      const rest = l.distance ?? nodes[a]!.r + nodes[b]!.r + 24;
      const k = ((d - rest) / d) * (l.strength ?? 0.3) * alpha * 0.5;
      const fa = nodes[a]!.fixed ? 0 : nodes[b]!.fixed ? 2 : 1;
      const fb = nodes[b]!.fixed ? 0 : nodes[a]!.fixed ? 2 : 1;
      x[a] += dx * k * fa;
      y[a] += dy * k * fa;
      x[b] -= dx * k * fb;
      y[b] -= dy * k * fb;
    }
    // Collision: a few relaxation passes so the final state is overlap-free.
    const passes = t > iters - 20 ? 4 : 1;
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const min = nodes[i]!.r + nodes[j]!.r + pad;
          if (min <= 0) continue;
          let dx = x[j]! - x[i]!;
          let dy = y[j]! - y[i]!;
          let d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          if (d2 < 1e-12) {
            // Coincident: separate along a seeded direction.
            const a = rnd() * Math.PI * 2;
            dx = Math.cos(a) * 1e-3;
            dy = Math.sin(a) * 1e-3;
            d2 = 1e-6;
          }
          const d = Math.sqrt(d2);
          const push = (min - d) / d;
          const fi = nodes[i]!.fixed ? 0 : nodes[j]!.fixed ? 1 : 0.5;
          const fj = nodes[j]!.fixed ? 0 : nodes[i]!.fixed ? 1 : 0.5;
          x[i] -= dx * push * fi;
          y[i] -= dy * push * fi;
          x[j] += dx * push * fj;
          y[j] += dy * push * fj;
        }
      }
    }
    if (opts.bounds) {
      const b = opts.bounds;
      for (let i = 0; i < n; i++) {
        if (nodes[i]!.fixed) continue;
        const r = nodes[i]!.r;
        x[i] = b.right - b.left > 2 * r ? Math.min(b.right - r, Math.max(b.left + r, x[i]!)) : (b.left + b.right) / 2;
        y[i] = b.bottom - b.top > 2 * r ? Math.min(b.bottom - r, Math.max(b.top + r, y[i]!)) : (b.top + b.bottom) / 2;
      }
    }
  }
  return Array.from({ length: n }, (_, i) => ({ x: x[i]!, y: y[i]! }));
}

/**
 * Uniform transform that fits circles (center + radius) inside `rect` with
 * `margin` px to spare, centered. Scaling positions AND radii by the same
 * factor keeps areas proportional. Never scales up beyond `maxScale` (default 1).
 */
export function fitCirclesInto(
  circles: { x: number; y: number; r: number }[],
  rect: Rect,
  margin = 0,
  maxScale = 1,
): { scale: number; dx: number; dy: number; apply: (c: { x: number; y: number; r: number }) => { x: number; y: number; r: number } } {
  const id = { scale: 1, dx: 0, dy: 0, apply: (c: { x: number; y: number; r: number }) => ({ ...c }) };
  if (!circles.length) return id;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of circles) {
    x0 = Math.min(x0, c.x - c.r);
    y0 = Math.min(y0, c.y - c.r);
    x1 = Math.max(x1, c.x + c.r);
    y1 = Math.max(y1, c.y + c.r);
  }
  const bw = Math.max(1e-9, x1 - x0);
  const bh = Math.max(1e-9, y1 - y0);
  const aw = Math.max(1, rect.right - rect.left - 2 * margin);
  const ah = Math.max(1, rect.bottom - rect.top - 2 * margin);
  const scale = Math.min(maxScale, aw / bw, ah / bh);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const tx = (rect.left + rect.right) / 2;
  const ty = (rect.top + rect.bottom) / 2;
  return {
    scale,
    dx: tx - mx * scale,
    dy: ty - my * scale,
    apply: (c) => ({ ...c, x: tx + (c.x - mx) * scale, y: ty + (c.y - my) * scale, r: c.r * scale }),
  };
}

// ---- scalar fields + marching squares ----------------------------------------

/** Values sampled on grid points (x0 + i·cell, y0 + j·cell), row-major. */
export interface ScalarGrid {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  cell: number;
  values: Float64Array;
}

/** Sample f on a grid covering `rect` with spacing `cell` (≥ 2 points each way). */
export function sampleField(rect: Rect, cell: number, f: (x: number, y: number) => number): ScalarGrid {
  const c = Math.max(0.5, cell);
  const nx = Math.max(2, Math.ceil((rect.right - rect.left) / c) + 1);
  const ny = Math.max(2, Math.ceil((rect.bottom - rect.top) / c) + 1);
  const values = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const yy = rect.top + j * c;
    for (let i = 0; i < nx; i++) {
      const v = f(rect.left + i * c, yy);
      values[j * nx + i] = Number.isFinite(v) ? v : 0;
    }
  }
  return { nx, ny, x0: rect.left, y0: rect.top, cell: c, values };
}

export interface IsoContour {
  /** Closed loop (first point not repeated). Outer loops have positive signed area, holes negative. */
  points: Pt[];
  /** Absolute enclosed area (px²). */
  area: number;
  hole: boolean;
}

/**
 * Marching-squares iso-contours of `grid` at `threshold` → closed loops.
 * The grid is padded with a below-threshold border, so every contour closes
 * (regions touching the grid edge are cut along it). Saddles are resolved by
 * the cell-center average. Fill the result with the "evenodd" rule to punch
 * holes; `hole` is also set by containment parity.
 */
export function marchingSquares(grid: ScalarGrid, threshold: number): IsoContour[] {
  const { nx, ny, x0, y0, cell, values } = grid;
  // Padded accessor: (i, j) in [-1, nx] × [-1, ny]; outside → below threshold.
  // The pad is -Infinity so edge crossings land exactly on the grid boundary.
  const val = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? -Infinity : values[j * nx + i]!);
  const PX = nx + 2;
  // Edge ids: horizontal edge from (i,j)→(i+1,j): 2*(J*PX+I); vertical (i,j)→(i,j+1): 2*(J*PX+I)+1 (I=i+1, J=j+1).
  const hId = (i: number, j: number) => 2 * ((j + 1) * PX + (i + 1));
  const vId = (i: number, j: number) => 2 * ((j + 1) * PX + (i + 1)) + 1;
  const pointOf = new Map<number, Pt>();
  const interp = (ia: number, ja: number, ib: number, jb: number): Pt => {
    const va = val(ia, ja);
    const vb = val(ib, jb);
    const t =
      vb === -Infinity ? 0 : va === -Infinity ? 1 : va === vb ? 0.5 : Math.min(1, Math.max(0, (threshold - va) / (vb - va)));
    return { x: x0 + (ia + (ib - ia) * t) * cell, y: y0 + (ja + (jb - ja) * t) * cell };
  };
  const edgePoint = (id: number): Pt => {
    let p = pointOf.get(id);
    if (p) return p;
    const base = id >> 1;
    const I = base % PX;
    const J = (base - I) / PX;
    const i = I - 1;
    const j = J - 1;
    p = id & 1 ? interp(i, j, i, j + 1) : interp(i, j, i + 1, j);
    pointOf.set(id, p);
    return p;
  };
  // Adjacency: each crossed edge joins exactly two segments.
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    const la = adj.get(a);
    if (la) la.push(b);
    else adj.set(a, [b]);
    const lb = adj.get(b);
    if (lb) lb.push(a);
    else adj.set(b, [a]);
  };
  for (let j = -1; j < ny; j++) {
    for (let i = -1; i < nx; i++) {
      const tl = val(i, j) >= threshold ? 8 : 0;
      const tr = val(i + 1, j) >= threshold ? 4 : 0;
      const br = val(i + 1, j + 1) >= threshold ? 2 : 0;
      const bl = val(i, j + 1) >= threshold ? 1 : 0;
      const code = tl | tr | br | bl;
      if (code === 0 || code === 15) continue;
      const top = hId(i, j);
      const bottom = hId(i, j + 1);
      const left = vId(i, j);
      const right = vId(i + 1, j);
      switch (code) {
        case 1: case 14: link(left, bottom); break;
        case 2: case 13: link(bottom, right); break;
        case 3: case 12: link(left, right); break;
        case 4: case 11: link(top, right); break;
        case 6: case 9: link(top, bottom); break;
        case 7: case 8: link(left, top); break;
        case 5: case 10: {
          const center = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4;
          const centerIn = center >= threshold;
          // code 5: tr + bl inside; code 10: tl + br inside.
          if ((code === 5) === centerIn) {
            link(left, top);
            link(bottom, right);
          } else {
            link(left, bottom);
            link(top, right);
          }
          break;
        }
      }
    }
  }
  // Stitch loops.
  const used = new Set<number>();
  const loops: Pt[][] = [];
  for (const start of adj.keys()) {
    if (used.has(start)) continue;
    const loop: Pt[] = [];
    let prev = -1;
    let cur = start;
    let guard = 0;
    while (guard++ < 1e6) {
      used.add(cur);
      loop.push(edgePoint(cur));
      const nb = adj.get(cur) ?? [];
      // Next unvisited neighbor other than where we came from.
      let next = -1;
      for (const c of nb) {
        if (c !== prev && !used.has(c)) {
          next = c;
          break;
        }
      }
      if (next < 0) break;
      prev = cur;
      cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  // Orientation by containment parity.
  const out: IsoContour[] = loops.map((points) => ({ points, area: Math.abs(polygonSignedArea(points)), hole: false }));
  for (let a = 0; a < out.length; a++) {
    const p = out[a]!.points[0]!;
    let depth = 0;
    for (let b = 0; b < out.length; b++) {
      if (a === b || out[b]!.area <= out[a]!.area) continue;
      if (pointInPolygon(p, out[b]!.points)) depth++;
    }
    const hole = depth % 2 === 1;
    const signed = polygonSignedArea(out[a]!.points);
    if ((signed > 0) === hole) out[a]!.points.reverse();
    out[a]!.hole = hole;
  }
  return out;
}

export type Metaball = { x: number; y: number; r: number };

/**
 * Classic metaball field Σ rᵢ² / dᵢ². At threshold 1 a lone ball's iso-region is
 * exactly its circle, so radii read as "own" radii. `reach` (in radii, default
 * 4) skips far balls for speed.
 */
export function metaballField(balls: Metaball[], reach = 4): (x: number, y: number) => number {
  return (x, y) => {
    let s = 0;
    for (const b of balls) {
      if (!(b.r > 0)) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      const d2 = dx * dx + dy * dy;
      const r2 = b.r * b.r;
      if (d2 > r2 * reach * reach) continue;
      s += d2 < 1e-9 ? 1e9 : r2 / d2;
    }
    return s;
  };
}

/**
 * Area (px²) of the fused iso-region (field ≥ threshold) owned by each ball,
 * attributing every grid sample to the ball contributing most there.
 */
export function metaballOwnAreas(balls: Metaball[], rect: Rect, cell: number, threshold = 1): number[] {
  const areas = new Array<number>(balls.length).fill(0);
  if (!balls.length) return areas;
  const c = Math.max(0.5, cell);
  const ca = c * c;
  for (let y = rect.top + c / 2; y < rect.bottom; y += c) {
    for (let x = rect.left + c / 2; x < rect.right; x += c) {
      let s = 0;
      let best = -1;
      let bestV = -1;
      for (let k = 0; k < balls.length; k++) {
        const b = balls[k]!;
        if (!(b.r > 0)) continue;
        const dx = x - b.x;
        const dy = y - b.y;
        const d2 = dx * dx + dy * dy;
        const v = d2 < 1e-9 ? 1e9 : (b.r * b.r) / d2;
        s += v;
        if (v > bestV) {
          bestV = v;
          best = k;
        }
      }
      if (s >= threshold && best >= 0) areas[best] += ca;
    }
  }
  return areas;
}

/**
 * Shrink/grow metaball radii so each ball's OWN share of the fused iso-region
 * has area ≈ targetAreas[i] (fusion inflates area; this undoes it). Runs a fixed
 * number of multiplicative passes; returns new balls + final relative errors.
 */
export function calibrateMetaballs(
  balls: Metaball[],
  targetAreas: number[],
  opts: { rect: Rect; cell?: number; threshold?: number; passes?: number },
): { balls: Metaball[]; errors: number[] } {
  const cell = opts.cell ?? 3;
  const passes = opts.passes ?? 5;
  let cur = balls.map((b) => ({ ...b }));
  let errors = targetAreas.map(() => 0);
  for (let p = 0; p <= passes; p++) {
    const own = metaballOwnAreas(cur, opts.rect, cell, opts.threshold ?? 1);
    errors = own.map((a, i) => (targetAreas[i]! > 0 ? (a - targetAreas[i]!) / targetAreas[i]! : 0));
    if (p === passes) break;
    cur = cur.map((b, i) => {
      const t = targetAreas[i]!;
      const a = own[i]!;
      if (!(t > 0)) return { ...b, r: 0 };
      const k = a > 0 ? Math.sqrt(t / a) : 1.2;
      return { ...b, r: b.r * Math.min(1.25, Math.max(0.75, k)) };
    });
  }
  return { balls: cur, errors };
}

// ---- smoothing / splines ------------------------------------------------------

/** Chaikin corner cutting (closed by default). Each pass doubles the point count. */
export function chaikin(points: Pt[], passes = 2, closed = true): Pt[] {
  let pts = points;
  for (let k = 0; k < passes && pts.length >= 3; k++) {
    const out: Pt[] = [];
    const n = pts.length;
    const segs = closed ? n : n - 1;
    if (!closed) out.push(pts[0]!);
    for (let i = 0; i < segs; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      out.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    if (!closed) out.push(pts[n - 1]!);
    pts = out;
  }
  return pts;
}

/** Resample a closed loop to points `spacing` px apart along its perimeter (min 3 points). */
export function resampleClosed(points: Pt[], spacing: number): Pt[] {
  const n = points.length;
  if (n < 3) return points.slice();
  let per = 0;
  for (let i = 0; i < n; i++) per += Math.hypot(points[(i + 1) % n]!.x - points[i]!.x, points[(i + 1) % n]!.y - points[i]!.y);
  const count = Math.max(3, Math.round(per / Math.max(0.5, spacing)));
  const step = per / count;
  const out: Pt[] = [];
  let seg = 0;
  let segStart = 0;
  let segLen = Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y);
  for (let k = 0; k < count; k++) {
    const d = k * step;
    while (segStart + segLen < d && seg < n - 1) {
      segStart += segLen;
      seg++;
      const a = points[seg]!;
      const b = points[(seg + 1) % n]!;
      segLen = Math.hypot(b.x - a.x, b.y - a.y);
    }
    const a = points[seg]!;
    const b = points[(seg + 1) % n]!;
    const t = segLen > 0 ? Math.min(1, (d - segStart) / segLen) : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/**
 * Points on a closed (periodic) Catmull-Rom spline through `points`
 * (`samples` per segment). Use for area / hit math on the same curve
 * `traceClosedSpline` draws.
 */
export function closedSplinePoints(points: Pt[], samples = 8, tension = 0.5): Pt[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    const t1x = (p2.x - p0.x) * tension;
    const t1y = (p2.y - p0.y) * tension;
    const t2x = (p3.x - p1.x) * tension;
    const t2y = (p3.y - p1.y) * tension;
    for (let s = 0; s < samples; s++) {
      const t = s / samples;
      const t2 = t * t;
      const t3 = t2 * t;
      const h1 = 2 * t3 - 3 * t2 + 1;
      const h2 = -2 * t3 + 3 * t2;
      const h3 = t3 - 2 * t2 + t;
      const h4 = t3 - t2;
      out.push({ x: h1 * p1.x + h2 * p2.x + h3 * t1x + h4 * t2x, y: h1 * p1.y + h2 * p2.y + h3 * t1y + h4 * t2y });
    }
  }
  return out;
}

type PathSink = Pick<CanvasRenderingContext2D, "moveTo" | "bezierCurveTo" | "closePath" | "lineTo">;

/**
 * Trace a smooth closed periodic Catmull-Rom spline through `points` as cubic
 * Béziers (caller does beginPath / fill / stroke). Works on a ctx or Path2D.
 * tension 0.5 = centripetal-ish classic; lower = tighter.
 */
export function traceClosedSpline(ctx: PathSink, points: Pt[], tension = 0.5): void {
  const n = points.length;
  if (n === 0) return;
  if (n < 3) {
    ctx.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 1; i < n; i++) ctx.lineTo(points[i]!.x, points[i]!.y);
    ctx.closePath();
    return;
  }
  const k = tension / 3;
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    ctx.bezierCurveTo(
      p1.x + (p2.x - p0.x) * k,
      p1.y + (p2.y - p0.y) * k,
      p2.x - (p3.x - p1.x) * k,
      p2.y - (p3.y - p1.y) * k,
      p2.x,
      p2.y,
    );
  }
  ctx.closePath();
}

/** Resample (spacing px) then trace a closed spline — the usual "smooth a marching-squares loop". */
export function traceSmoothPolygon(ctx: PathSink, points: Pt[], spacing = 6, tension = 0.5): void {
  traceClosedSpline(ctx, points.length > 6 ? resampleClosed(points, spacing) : points, tension);
}

// ---- polygons -----------------------------------------------------------------

/** Shoelace signed area (positive = clockwise on screen, y down). */
export function polygonSignedArea(poly: Poly): number {
  let s = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function polygonArea(poly: Poly): number {
  return Math.abs(polygonSignedArea(poly));
}

/** Area centroid (falls back to vertex mean for degenerate polygons). */
export function polygonCentroid(poly: Poly): Pt {
  const n = poly.length;
  if (!n) return { x: 0, y: 0 };
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    const f = p.x * q.y - q.x * p.y;
    a += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < 1e-9) {
    return { x: poly.reduce((s, p) => s + p.x, 0) / n, y: poly.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function polygonBBox(poly: Poly): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  if (!poly.length) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Even-odd point-in-polygon. */
export function pointInPolygon(p: Pt, poly: Poly): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Keep the part of `poly` where a·x + b·y ≤ c (one Sutherland–Hodgman step). */
export function clipPolygonHalfPlane(poly: Poly, a: number, b: number, c: number): Poly {
  const out: Poly = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    const fp = a * p.x + b * p.y - c;
    const fq = a * q.x + b * q.y - c;
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return out;
}

/**
 * Sutherland–Hodgman: clip `subject` (any simple polygon) by CONVEX `clip`
 * (either winding). Returns [] when they don't overlap.
 */
export function clipPolygonConvex(subject: Poly, clip: Poly): Poly {
  if (subject.length < 3 || clip.length < 3) return [];
  const cw = polygonSignedArea(clip) > 0;
  let out = subject;
  const n = clip.length;
  for (let i = 0; i < n && out.length; i++) {
    const p = clip[i]!;
    const q = clip[(i + 1) % n]!;
    // For positive signed area (screen-clockwise), the interior satisfies a·x + b·y ≤ c as written.
    let a = q.y - p.y;
    let b = p.x - q.x;
    if (!cw) {
      a = -a;
      b = -b;
    }
    out = clipPolygonHalfPlane(out, a, b, a * p.x + b * p.y);
  }
  return out.length >= 3 ? out : [];
}

/** Shrink a CONVEX polygon inward by `d` px (mortar / cell walls). [] if it vanishes. */
export function insetConvexPolygon(poly: Poly, d: number): Poly {
  if (poly.length < 3 || !(d > 0)) return poly.slice();
  const cw = polygonSignedArea(poly) > 0;
  let out = poly;
  const n = poly.length;
  for (let i = 0; i < n && out.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    let a = q.y - p.y;
    let b = p.x - q.x;
    if (!cw) {
      a = -a;
      b = -b;
    }
    const len = Math.hypot(a, b);
    if (len < 1e-12) continue;
    out = clipPolygonHalfPlane(out, a, b, a * p.x + b * p.y - d * len);
  }
  return out.length >= 3 ? out : [];
}

/** Drop vertices closer than `eps` to their predecessor (clip seams leave duplicates). */
export function dedupePolygon(poly: Poly, eps = 0.35): Poly {
  const out: Poly = [];
  for (const p of poly) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > eps) out.push(p);
  }
  while (out.length > 2 && Math.hypot(out[0]!.x - out[out.length - 1]!.x, out[0]!.y - out[out.length - 1]!.y) <= eps) out.pop();
  return out;
}

/**
 * Rounded convex cell outline. Unlike a plain arcTo chain, the corner's
 * tangent length (r / tan(θ/2)) is clamped to half of each adjacent edge, so
 * very acute corners stay inside the polygon instead of shooting spikes.
 * Caller does beginPath / fill. Works with ctx or Path2D.
 */
export function traceRoundedPolygon(ctx: Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "arcTo" | "closePath">, poly: Poly, radius: number): void {
  const pts = dedupePolygon(poly);
  const n = pts.length;
  if (n < 3) return;
  const corners = pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n]!;
    const b = pts[(i + 1) % n]!;
    const l1 = Math.hypot(a.x - p.x, a.y - p.y);
    const l2 = Math.hypot(b.x - p.x, b.y - p.y);
    const cos = l1 > 0 && l2 > 0 ? ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (l1 * l2) : 1;
    const theta = Math.acos(Math.max(-1, Math.min(1, cos)));
    const tanHalf = Math.tan(theta / 2);
    let t = tanHalf > 1e-6 ? Math.max(0, radius) / tanHalf : 0;
    t = Math.min(t, l1 / 2, l2 / 2);
    if (!(theta > 0.02) || !(theta < Math.PI - 0.02)) t = 0;
    return { p, t, r: t * tanHalf, a, b, l1, l2 };
  });
  const along = (from: Pt, to: Pt, len: number, d: number) => ({ x: from.x + ((to.x - from.x) * d) / (len || 1), y: from.y + ((to.y - from.y) * d) / (len || 1) });
  const c0 = corners[0]!;
  const s0 = along(c0.p, c0.b, c0.l2, c0.t);
  ctx.moveTo(s0.x, s0.y);
  for (let k = 1; k <= n; k++) {
    const c = corners[k % n]!;
    const enter = along(c.p, c.a, c.l1, c.t);
    ctx.lineTo(enter.x, enter.y);
    if (c.t > 0 && c.r > 0.05) {
      const exit = along(c.p, c.b, c.l2, c.t);
      ctx.arcTo(c.p.x, c.p.y, exit.x, exit.y, c.r);
    } else ctx.lineTo(c.p.x, c.p.y);
  }
  ctx.closePath();
}

/** Pixel size parsed from a CSS font shorthand ("600 13px Inter" -> 13). */
export function fontPx(font: string, fallback = 12): number {
  const m = font.match(/(\d+(?:\.\d+)?)px/);
  const v = m ? parseFloat(m[1]!) : NaN;
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Rounded-rectangle subpath (no beginPath); radius clamped to fit. */
export function traceRoundRect(
  ctx: Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "arcTo" | "closePath">,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/** Distance from p to segment ab. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * Approximate pole of inaccessibility: the interior point farthest from the
 * edges, with that distance `r` (largest inscribed circle). Use it to place
 * labels and to size a hitCircle. Coarse grid + local refinement.
 */
export function polygonLabelPoint(poly: Poly, grid = 12): Pt & { r: number } {
  if (poly.length < 3) return { ...polygonCentroid(poly), r: 0 };
  const bb = polygonBBox(poly);
  const dist = (p: Pt) => {
    if (!pointInPolygon(p, poly)) return -1;
    let m = Infinity;
    for (let i = 0; i < poly.length; i++) m = Math.min(m, segDist(p, poly[i]!, poly[(i + 1) % poly.length]!));
    return m;
  };
  const c = polygonCentroid(poly);
  let best: Pt = c;
  let bestD = dist(c);
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      const p = { x: bb.x + (bb.w * i) / grid, y: bb.y + (bb.h * j) / grid };
      const d = dist(p);
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
  }
  let step = Math.max(bb.w, bb.h) / grid / 2;
  for (let k = 0; k < 12 && step > 0.25; k++) {
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
      const p = { x: best.x + dx * step, y: best.y + dy * step };
      const d = dist(p);
      if (d > bestD) {
        bestD = d;
        best = p;
        moved = true;
      }
    }
    if (!moved) step /= 2;
  }
  return { x: best.x, y: best.y, r: Math.max(0, bestD) };
}

/** Regular n-gon approximating a circle (clockwise on screen). */
export function circlePolygon(cx: number, cy: number, r: number, n = 48): Poly {
  return Array.from({ length: Math.max(3, n) }, (_, i) => {
    const a = (i / Math.max(3, n)) * Math.PI * 2;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  });
}

/**
 * Organic closed blob around (cx, cy): radius modulated by a few seeded
 * low-frequency harmonics (amplitude `wobble` as a fraction of r). The result
 * is rescaled so its polygon AREA equals π·r² exactly — area stays truthful.
 */
export function wobblyBlob(
  cx: number,
  cy: number,
  r: number,
  seed: number | string,
  opts: { points?: number; wobble?: number; harmonics?: number } = {},
): Poly {
  const n = Math.max(8, opts.points ?? 40);
  const wob = opts.wobble ?? 0.12;
  const H = Math.max(1, opts.harmonics ?? 3);
  const rnd = artRandom(seed);
  const terms = Array.from({ length: H }, (_, k) => ({ f: k + 2, amp: (rnd() * 2 - 1) * wob / (k + 1), ph: rnd() * Math.PI * 2 }));
  const raw = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    let m = 1;
    for (const t of terms) m += t.amp * Math.sin(t.f * a + t.ph);
    const rr = Math.max(0.2, m);
    return { x: Math.cos(a) * rr, y: Math.sin(a) * rr };
  });
  const k = r > 0 ? Math.sqrt((Math.PI * r * r) / Math.max(1e-12, polygonArea(raw))) : 0;
  return raw.map((p) => ({ x: cx + p.x * k, y: cy + p.y * k }));
}

// ---- power diagrams (weighted Voronoi) ------------------------------------------

export type WeightedSite = { x: number; y: number; w: number };

/**
 * Power diagram cells of `sites` clipped to `boundary`. Cell i is the set of
 * points where |p − sᵢ|² − wᵢ is smallest. Boundary may be non-convex (cells
 * are half-plane clips of it; a non-convex boundary can leave zero-width
 * slivers but areas stay exact). Empty cells come back as [].
 * O(n² · m): fine for n ≲ 150.
 */
export function powerDiagram(sites: WeightedSite[], boundary: Poly): Poly[] {
  return sites.map((si, i) => {
    let cell = boundary;
    for (let j = 0; j < sites.length && cell.length; j++) {
      if (j === i) continue;
      const sj = sites[j]!;
      const a = 2 * (sj.x - si.x);
      const b = 2 * (sj.y - si.y);
      if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) {
        // Coincident sites: lower index wins ties.
        if (sj.w > si.w || (sj.w === si.w && j < i)) cell = [];
        continue;
      }
      const c = sj.x * sj.x + sj.y * sj.y - sj.w - (si.x * si.x + si.y * si.y - si.w);
      cell = clipPolygonHalfPlane(cell, a, b, c);
    }
    return cell.length >= 3 ? cell : [];
  });
}

export interface VoronoiTreemapCell {
  index: number;
  polygon: Poly;
  site: WeightedSite;
  targetArea: number;
  area: number;
}

export interface VoronoiTreemapResult {
  cells: VoronoiTreemapCell[];
  /** max |area − target| / target over cells (relative per cell). */
  maxError: number;
  /** Σ|area − target| / (2 · total) — share of area in the wrong cell. */
  totalError: number;
  iterations: number;
}

/**
 * Weighted Voronoi treemap (Nocaj & Brandes): sites move to their cell
 * centroids (Lloyd) and weights adapt multiplicatively toward target areas
 * until maxError < `tolerance` or `maxIter`. Cell AREA ∝ value. Seeded.
 * Values ≤ 0 get no cell (returned with empty polygon).
 */
export function voronoiTreemap(
  values: number[],
  boundary: Poly,
  opts: { seed?: number | string; maxIter?: number; tolerance?: number } = {},
): VoronoiTreemapResult {
  const rnd = artRandom(opts.seed ?? 7);
  const maxIter = opts.maxIter ?? 400;
  const tol = opts.tolerance ?? 0.02;
  const total = polygonArea(boundary);
  const idx = values.map((v, i) => [v, i] as const).filter(([v]) => Number.isFinite(v) && v > 0);
  const sum = idx.reduce((a, [v]) => a + v, 0);
  const empty = (): VoronoiTreemapResult => ({
    cells: values.map((_, i) => ({ index: i, polygon: [], site: { x: 0, y: 0, w: 0 }, targetArea: 0, area: 0 })),
    maxError: 0,
    totalError: 0,
    iterations: 0,
  });
  if (!idx.length || !(total > 0) || boundary.length < 3) return empty();
  const targets = idx.map(([v]) => (v / sum) * total);
  if (idx.length === 1) {
    const out = empty();
    const c = polygonCentroid(boundary);
    out.cells[idx[0]![1]] = { index: idx[0]![1], polygon: boundary.slice(), site: { ...c, w: 0 }, targetArea: total, area: total };
    return out;
  }
  const bb = polygonBBox(boundary);
  const sites: WeightedSite[] = idx.map(() => {
    for (let k = 0; k < 200; k++) {
      const p = { x: bb.x + rnd() * bb.w, y: bb.y + rnd() * bb.h };
      if (pointInPolygon(p, boundary)) return { ...p, w: 0 };
    }
    const c = polygonCentroid(boundary);
    return { x: c.x + (rnd() - 0.5), y: c.y + (rnd() - 0.5), w: 0 };
  });
  const avg = total / idx.length;
  for (const s of sites) s.w = avg * 0.05;
  let cells: Poly[] = [];
  let areas: number[] = [];
  let maxError = Infinity;
  let totalError = Infinity;
  let iterations = 0;
  const measure = () => {
    cells = powerDiagram(sites, boundary);
    areas = cells.map((c) => (c.length ? polygonArea(c) : 0));
    maxError = 0;
    let absSum = 0;
    areas.forEach((a, i) => {
      maxError = Math.max(maxError, Math.abs(a - targets[i]!) / targets[i]!);
      absSum += Math.abs(a - targets[i]!);
    });
    totalError = absSum / (2 * total);
  };
  measure();
  let best = { err: maxError, sites: sites.map((s) => ({ ...s })) };
  for (let it = 1; it <= maxIter && maxError >= tol; it++) {
    iterations = it;
    // Lloyd: move sites to cell centroids (keep inside boundary).
    cells.forEach((c, i) => {
      if (!c.length) return;
      const ce = polygonCentroid(c);
      if (pointInPolygon(ce, boundary)) {
        sites[i]!.x = ce.x;
        sites[i]!.y = ce.y;
      }
    });
    // Weight adaptation toward target areas.
    sites.forEach((s, i) => {
      const a = areas[i]!;
      let ratio = a > 0 ? targets[i]! / a : 2;
      ratio = Math.min(2, Math.max(0.5, ratio));
      s.w = Math.max(1e-6, s.w * ratio);
    });
    // Keep every cell non-empty: site j loses its cell when wᵢ − wⱼ ≥ dᵢⱼ²,
    // so cap wᵢ < wⱼ + dᵢⱼ² for every pair (two passes settle chains).
    for (let pass = 0; pass < 2; pass++) {
      sites.forEach((s, i) => {
        let cap = Infinity;
        sites.forEach((o, j) => {
          if (i !== j) cap = Math.min(cap, o.w + ((s.x - o.x) ** 2 + (s.y - o.y) ** 2) * 0.999);
        });
        if (Number.isFinite(cap)) s.w = Math.max(1e-6, Math.min(s.w, cap));
      });
    }
    measure();
    if (maxError < best.err) best = { err: maxError, sites: sites.map((s) => ({ ...s })) };
  }
  if (best.err < maxError) {
    best.sites.forEach((s, i) => Object.assign(sites[i]!, s));
    measure();
  }
  const out = empty();
  idx.forEach(([, orig], k) => {
    out.cells[orig] = { index: orig, polygon: cells[k]!, site: { ...sites[k]! }, targetArea: targets[k]!, area: areas[k]! };
  });
  out.maxError = maxError;
  out.totalError = totalError;
  out.iterations = iterations;
  return out;
}

/**
 * Foam / cell walls: each circle clipped by the power bisectors (weights r²)
 * of the circles it overlaps, so touching bubbles share a flat wall. `gap`
 * pulls each wall back by gap/2 px (Plateau border / membrane thickness).
 * Returns one polygon per circle ([] if r ≤ 0).
 */
export function foamCells(circles: { x: number; y: number; r: number }[], opts: { segments?: number; gap?: number } = {}): Poly[] {
  const seg = opts.segments ?? 48;
  const gap = opts.gap ?? 0;
  return circles.map((ci, i) => {
    if (!(ci.r > 0)) return [];
    let cell = circlePolygon(ci.x, ci.y, ci.r, seg);
    circles.forEach((cj, j) => {
      if (i === j || !(cj.r > 0) || !cell.length) return;
      const dx = cj.x - ci.x;
      const dy = cj.y - ci.y;
      const d = Math.hypot(dx, dy);
      if (d >= ci.r + cj.r || d < 1e-9) return;
      const a = 2 * dx;
      const b = 2 * dy;
      const c = cj.x * cj.x + cj.y * cj.y - cj.r * cj.r - (ci.x * ci.x + ci.y * ci.y - ci.r * ci.r) - gap * d;
      cell = clipPolygonHalfPlane(cell, a, b, c);
    });
    return cell.length >= 3 ? cell : [];
  });
}

// ---- kernel density ----------------------------------------------------------------

/** Scott's rule bandwidth σ · n^(−1/6) for 2-D (per axis). 0 when < 2 finite values. */
export function scottBandwidth(values: number[]): number {
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  return sd * Math.pow(v.length, -1 / 6);
}

/**
 * Gaussian KDE of pixel-space points on a grid over `rect` (spacing `cell`).
 * Bandwidths in px (hx, hy); kernels truncated at 3σ. Values are densities
 * (integrate to ≈ 1 over the plane).
 */
export function kde2dGrid(points: Pt[], rect: Rect, cell: number, hx: number, hy: number): ScalarGrid {
  const c = Math.max(0.5, cell);
  const nx = Math.max(2, Math.ceil((rect.right - rect.left) / c) + 1);
  const ny = Math.max(2, Math.ceil((rect.bottom - rect.top) / c) + 1);
  const values = new Float64Array(nx * ny);
  const sx = Math.max(0.5, hx);
  const sy = Math.max(0.5, hy);
  const norm = 1 / (2 * Math.PI * sx * sy * Math.max(1, points.length));
  const rx = Math.ceil((3 * sx) / c);
  const ry = Math.ceil((3 * sy) / c);
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const ci = Math.round((p.x - rect.left) / c);
    const cj = Math.round((p.y - rect.top) / c);
    for (let j = Math.max(0, cj - ry); j <= Math.min(ny - 1, cj + ry); j++) {
      const dy = (rect.top + j * c - p.y) / sy;
      const ey = Math.exp(-0.5 * dy * dy);
      for (let i = Math.max(0, ci - rx); i <= Math.min(nx - 1, ci + rx); i++) {
        const dx = (rect.left + i * c - p.x) / sx;
        values[j * nx + i] += norm * ey * Math.exp(-0.5 * dx * dx);
      }
    }
  }
  return { nx, ny, x0: rect.left, y0: rect.top, cell: c, values };
}

/** Bilinear lookup in a grid (0 outside). */
export function gridValueAt(grid: ScalarGrid, x: number, y: number): number {
  const fx = (x - grid.x0) / grid.cell;
  const fy = (y - grid.y0) / grid.cell;
  if (!(fx >= 0 && fy >= 0 && fx <= grid.nx - 1 && fy <= grid.ny - 1)) return 0;
  const i = Math.min(grid.nx - 2, Math.floor(fx));
  const j = Math.min(grid.ny - 2, Math.floor(fy));
  const tx = fx - i;
  const ty = fy - j;
  const v = grid.values;
  const a = v[j * grid.nx + i]!;
  const b = v[j * grid.nx + i + 1]!;
  const c = v[(j + 1) * grid.nx + i]!;
  const d = v[(j + 1) * grid.nx + i + 1]!;
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}

/**
 * Highest-density-region levels: for each q in `quantiles` (e.g. 0.25, 0.5,
 * 0.75), the density threshold whose iso-region holds ≈ q of the points
 * ("inner 25% of points"). Evaluated at the points themselves. Descending q
 * gives ascending levels.
 */
export function densityLevelsForQuantiles(grid: ScalarGrid, points: Pt[], quantiles: number[]): number[] {
  const d = points.map((p) => gridValueAt(grid, p.x, p.y)).filter((v) => Number.isFinite(v)).sort((a, b) => b - a);
  if (!d.length) return quantiles.map(() => 0);
  return quantiles.map((q) => d[Math.min(d.length - 1, Math.max(0, Math.ceil(q * d.length) - 1))]!);
}

// ---- hover -----------------------------------------------------------------------

/**
 * Register hover for an arbitrary polygon without a new HitTarget shape:
 * the polygon is cut into horizontal strips (≈ `strip` px tall) and each
 * strip's x-extent inside the polygon becomes a hitRect whose `mark` is the
 * polygon's bbox (so the focus ring hugs the whole cell). Overlapping strips
 * resolve to the nearest strip center. ≤ 40 strips per polygon.
 */
export function hitPolygon(
  env: OddEnv,
  poly: Poly,
  match: [number, string][],
  rowIndex?: number,
  summary?: OddSummary,
  strip = 6,
): void {
  if (poly.length < 3) return;
  const bb = polygonBBox(poly);
  if (!(bb.w > 0) || !(bb.h > 0)) return;
  const n = Math.max(1, Math.min(40, Math.ceil(bb.h / Math.max(2, strip))));
  const sh = bb.h / n;
  const mark = { x: bb.x, y: bb.y, w: bb.w, h: bb.h };
  for (let k = 0; k < n; k++) {
    const y0 = bb.y + k * sh;
    const y1 = y0 + sh;
    // Clip the polygon to the band y0 ≤ y ≤ y1 and take its x-extent.
    let band = clipPolygonHalfPlane(poly, 0, 1, y1);
    band = clipPolygonHalfPlane(band, 0, -1, -y0);
    if (band.length < 3) continue;
    let x0 = Infinity;
    let x1 = -Infinity;
    for (const p of band) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
    }
    if (x1 - x0 > 0.5) hitRect(env, x0, y0, x1 - x0, sh, match, rowIndex, summary, mark);
  }
}

// ---- data shaping + stub painter ------------------------------------------------------

export interface BlobItem {
  /** Raw x category (use for hit `match`). */
  label: string;
  value: number;
  /** Dominant color-field value among this category's rows (null when ci < 0). */
  group: string | null;
  /** Palette index: color-group order (categoryIndex) when ci ≥ 0, else rank. */
  colorIndex: number;
  /** First source row of this category (hit rowIndex). */
  rowIndex: number | undefined;
}

/**
 * Per-category totals (artCategoryTotals: positive, largest first, capped)
 * plus the dominant color group of each category. Palette index follows the
 * same categoryIndex order as drawArtLegend, so swatches match marks.
 */
export function blobCategoryItems(rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, cap: number): BlobItem[] {
  const totals = artCategoryTotals(rows, env, xi, yi, cap);
  if (!totals.length) return [];
  const gIdx = categoryIndex(rows, ci);
  const counts = new Map<string, Map<string, number>>();
  if (ci >= 0) {
    for (const r of rows) {
      const k = String(r[xi] ?? "");
      const g = r[ci];
      if (g == null || g === "") continue;
      const gs = String(g);
      let m = counts.get(k);
      if (!m) counts.set(k, (m = new Map()));
      m.set(gs, (m.get(gs) ?? 0) + 1);
    }
  }
  return totals.map((t, i) => {
    let group: string | null = null;
    const m = counts.get(t.label);
    if (m) {
      let best = -1;
      for (const [g, c] of m) if (c > best) [best, group] = [c, g];
    }
    const colorIndex = group != null ? (gIdx.get(group) ?? 0) : i;
    return { label: t.label, value: t.value, group, colorIndex, rowIndex: firstRowIndex(rows, xi, t.label) };
  });
}

/**
 * STUB painter for scaffolded blob kinds: area-true circles (π·r² ∝ value)
 * laid out by the seeded forceLayout, grouped by color group, one hitCircle
 * each, caption naming the kind, and the color legend when ci ≥ 0.
 * Builders replace calls to this with the real drawing.
 */
export function drawBlobPlaceholder(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  items: BlobItem[],
  caption: string,
): void {
  const plot = basePlot(env);
  const { ink, mini } = env;
  const capH = mini ? 0 : 22;
  const area: Rect = { left: plot.left, top: plot.top + capH, right: plot.right, bottom: plot.bottom };
  const aw = Math.max(1, area.right - area.left);
  const ah = Math.max(1, area.bottom - area.top);
  const scale = areaRadiusScale(items.map((d) => d.value), { totalArea: aw * ah * 0.45, maxRadius: Math.min(aw, ah) * 0.45 });
  const nodes: ForceNode[] = items.map((d) => ({ r: scale.radius(d.value), group: d.group }));
  const pos = forceLayout(nodes, { cx: (area.left + area.right) / 2, cy: (area.top + area.bottom) / 2, seed: caption, iterations: 160, padding: 2 });
  const fit = fitCirclesInto(nodes.map((nd, i) => ({ x: pos[i]!.x, y: pos[i]!.y, r: nd.r })), area, 2);
  if (!mini) {
    ctx.fillStyle = ink.muted;
    ctx.font = oddFont(env, 12, 600);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(fitTextEllipsis(ctx, caption, aw - 12), plot.left + 6, plot.top + 4);
  }
  const showValues = !mini && env.opts.showDataLabels !== false;
  items.forEach((d, i) => {
    const c = fit.apply({ x: pos[i]!.x, y: pos[i]!.y, r: nodes[i]!.r });
    if (!(c.r > 0)) return;
    const color = env.colors[d.colorIndex % env.colors.length]!;
    ctx.globalAlpha = env.alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = withAlpha(ink.text, 0.25);
    ctx.lineWidth = 1;
    ctx.stroke();
    hitCircle(env, c.x, c.y, c.r, [[xi, d.label]], d.rowIndex, {
      columns: [fieldName(env, xi), artMeasureTitle(env, yi), ...(ci >= 0 ? [fieldName(env, ci)] : [])],
      row: [d.label, d.value, ...(ci >= 0 ? [d.group] : [])],
    });
    if (!mini && c.r > 14) {
      ctx.fillStyle = ink.text;
      ctx.font = oddFont(env, 11, 600);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fitTextEllipsis(ctx, d.label, c.r * 1.8), c.x, c.y - (showValues ? 7 : 0));
      if (showValues) {
        ctx.font = oddFont(env, 10);
        ctx.fillText(artValueLabel(d.value), c.x, c.y + 8);
      }
    }
  });
  drawArtLegend(ctx, env, rows, ci);
}
