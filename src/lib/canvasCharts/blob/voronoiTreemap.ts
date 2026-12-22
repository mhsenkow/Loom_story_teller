// =================================================================
// Loom — Voronoi treemap (blob chart)
// =================================================================
// A weighted-Voronoi (power diagram) treemap grown inside an organic,
// slightly lumpy membrane, painted like a slice of living tissue: a soft cast
// shadow, a cream cytoplasm membrane with cilia, group "organs" (Color field)
// filled with a dark tinted matrix, and pillowed leaf cells (inset + rounded
// corners) with seeded granules, a bevel rim light and a glossy specular sheen.
//
// Truthful: every leaf cell's AREA ∝ its aggregated value. Layout is the
// Nocaj & Brandes iteration (Lloyd relaxation + multiplicative weight updates,
// seeded) from blobShared.voronoiTreemap, run on groups first and then on the
// categories inside each group cell (two levels when a Color field is set).
// The max per-cell area error (measured on the final leaf polygons against
// value / total × membrane area, wall centerlines) is printed in the footer.
// Past Top N, additive aggregates (sum / count) lump the rest into one
// neutral "N more" cell so shares stay honest; non-additive ones note what is
// hidden. Zero / negative categories are named in the footer note.
//
// Encoding: xi = leaf category, yi = measure (count when -1),
// ci = parent group (optional), si unused.
// Deterministic: all texture from artRandom seeded by labels; layout memoized
// per (data, size) in a small module-level cache.
// =================================================================
import { categoryIndex, dodgeLabels, inkOn, inkShadow, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum } from "../../oddChartsRec";
import { fieldName, firstRowIndex, layoutFooter, oddFont, plotAboveFooter, type OddEnv } from "../oddShared";
import {
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  artValueLabel,
  drawArtLegend,
  hashString,
  hitPolygon,
  insetConvexPolygon,
  polygonArea,
  polygonBBox,
  polygonLabelPoint,
  voronoiTreemap,
  wobblyBlob,
  type Poly,
  type Pt,
  fontPx,
  traceRoundedPolygon,
} from "./blobShared";

// ---- Material constants (procedural tints mixed with palette / ink) --------
const CYTOPLASM = "#f4e9d8";
const MEMBRANE = "#c98f7a";
const GLOSS = "#ffffff";
const DEEP = "#1b1020";
const LUMP_TINT = "#b9ad9f";

interface Leaf {
  label: string;
  value: number;
  /** Raw x category for hit matching; null for the lumped "N more" cell. */
  key: string | null;
  group: string | null;
  rowIndex: number | undefined;
  color: string;
}

interface Group {
  name: string;
  total: number;
  color: string;
  lump: boolean;
  leaves: Leaf[];
}

interface Layout {
  boundary: Poly;
  groupPolys: Poly[];
  /** leafPolys[g][k] = polygon of groups[g].leaves[k]. */
  leafPolys: Poly[][];
  /** max |area − target| / target over leaves with a target. */
  maxError: number;
}

// ---- Layout memo (per data + size) ------------------------------------------
const MEMO = new Map<string, Layout>();
const MEMO_MAX = 24;

function memoGet(key: string, build: () => Layout): Layout {
  const hit = MEMO.get(key);
  if (hit) {
    MEMO.delete(key);
    MEMO.set(key, hit);
    return hit;
  }
  const v = build();
  MEMO.set(key, v);
  while (MEMO.size > MEMO_MAX) MEMO.delete(MEMO.keys().next().value!);
  return v;
}

/** Test hook: clear the module-level layout cache. */
export function _clearVoronoiTreemapMemo(): void {
  MEMO.clear();
}

/** Test hook: number of cached layouts. */
export function _voronoiTreemapMemoSize(): number {
  return MEMO.size;
}

/** Monotone-chain convex hull (keeps the screen-clockwise winding of circlePolygon). */
function convexHull(pts: Pt[]): Poly {
  const p = pts.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y)).sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Max cells solved in one power-diagram pass; larger sets are split into balanced buckets first. */
const BUCKET = 8;

/**
 * Area-true partition of `poly` into one cell per value (cell area ∝ value).
 * Up to BUCKET values are solved directly (Nocaj & Brandes); more are split
 * into balanced buckets (greedy: largest value into the lightest bucket),
 * the buckets are solved first and each bucket is partitioned recursively.
 * Small solves converge far tighter than one big one, so 40 cells land near
 * the 2% target instead of ~10–15%.
 */
export function partitionPolygon(values: number[], poly: Poly, seed: string, maxIter: number): Poly[] {
  const n = values.length;
  if (!n) return [];
  if (poly.length < 3) return values.map(() => []);
  if (n === 1) return [poly];
  if (n <= BUCKET) {
    return voronoiTreemap(values, poly, { seed, maxIter, tolerance: 0.008 }).cells.map((c) => c.polygon);
  }
  const k = Math.min(BUCKET, Math.ceil(n / BUCKET));
  const order = values.map((v, i) => i).sort((a, b) => values[b]! - values[a]! || a - b);
  const buckets: { total: number; idx: number[] }[] = Array.from({ length: k }, () => ({ total: 0, idx: [] }));
  for (const i of order) {
    let best = 0;
    for (let b = 1; b < k; b++) if (buckets[b]!.total < buckets[best]!.total) best = b;
    buckets[best]!.total += Math.max(0, values[i]!);
    buckets[best]!.idx.push(i);
  }
  const live = buckets.filter((b) => b.idx.length);
  const outer = partitionPolygon(live.map((b) => b.total), poly, `${seed}/b`, maxIter);
  const out: Poly[] = values.map(() => []);
  live.forEach((b, bi) => {
    const sub = partitionPolygon(b.idx.map((i) => values[i]!), outer[bi] ?? [], `${seed}/${bi}`, maxIter);
    b.idx.forEach((i, j) => (out[i] = sub[j] ?? []));
  });
  return out;
}

/** Compute the two-level power-diagram layout (pure; memoized by caller). */
export function voronoiTreemapLayout(
  groups: { name: string; total: number; leaves: { label: string; value: number }[] }[],
  region: { cx: number; cy: number; rx: number; ry: number },
  opts: { mini: boolean; seed: string },
): Layout {
  const R = Math.max(1, Math.min(region.rx, region.ry));
  const sx = region.rx / R;
  const sy = region.ry / R;
  const raw = wobblyBlob(0, 0, R, `vtm-membrane:${opts.seed}`, { points: opts.mini ? 36 : 96, wobble: 0.055, harmonics: 3 });
  const boundary = convexHull(raw.map((p) => ({ x: region.cx + p.x * sx, y: region.cy + p.y * sy })));
  const total = groups.reduce((a, g) => a + g.total, 0);
  const bArea = polygonArea(boundary);
  const iters = opts.mini ? 30 : 160;
  const groupPolys = partitionPolygon(groups.map((g) => g.total), boundary, `vtm-groups:${opts.seed}`, iters);
  const leafPolys: Poly[][] = groups.map((g, gi) =>
    partitionPolygon(g.leaves.map((l) => l.value), groupPolys[gi] ?? [], `vtm-leaves:${g.name}:${opts.seed}`, iters),
  );
  let maxError = 0;
  groups.forEach((g, gi) =>
    g.leaves.forEach((l, k) => {
      const target = total > 0 ? (l.value / total) * bArea : 0;
      if (!(target > 0)) return;
      const poly = leafPolys[gi]![k] ?? [];
      const a = poly.length >= 3 ? polygonArea(poly) : 0;
      maxError = Math.max(maxError, Math.abs(a - target) / target);
    }),
  );
  return { boundary, groupPolys, leafPolys, maxError };
}

export function drawVoronoiTreemap(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Voronoi treemap needs a category column";
  const cci = ci === xi ? -1 : ci;
  const how = artAggregate(env, yi);
  const mini = env.mini;
  const { ink } = env;
  const alpha = Math.max(0, Math.min(1, env.alpha));

  // ---- Data -----------------------------------------------------------------
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const nonPositive = all.filter(([, v]) => Number.isFinite(v) && !(v > 0));
  if (!positive.length) {
    return all.length ? "Nothing to draw: every cell is zero or negative" : "Nothing to draw: no category values";
  }
  const cap = artCap(env, mini ? 16 : 40);
  const shown = positive.slice(0, cap);
  const rest = positive.slice(cap);
  const additive = how === "sum" || how === "count";
  const restTotal = rest.reduce((a, [, v]) => a + v, 0);
  const lumpRest = rest.length > 0 && additive && Number.isFinite(restTotal) && restTotal > 0;

  // Dominant color group per category (same palette order as drawArtLegend).
  const gIdx = categoryIndex(rows, cci);
  const domGroup = new Map<string, string>();
  if (cci >= 0) {
    const counts = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const g = r[cci];
      if (g == null || g === "") continue;
      const k = String(r[xi] ?? "");
      let m = counts.get(k);
      if (!m) counts.set(k, (m = new Map()));
      m.set(String(g), (m.get(String(g)) ?? 0) + 1);
    }
    for (const [k, m] of counts) {
      let best = -1;
      let bg = "";
      for (const [g, c] of m) if (c > best) [best, bg] = [c, g];
      domGroup.set(k, bg);
    }
  }
  const pal = (i: number) => env.colors[((i % Math.max(1, env.colors.length)) + env.colors.length) % Math.max(1, env.colors.length)] ?? env.single;
  const lumpColor = mixColor(LUMP_TINT, inkTint(ink, 0.5), 0.35);

  const groups: Group[] = [];
  if (cci >= 0) {
    const byName = new Map<string, Group>();
    shown.forEach(([k, v]) => {
      const gname = domGroup.get(k) ?? "(no group)";
      let g = byName.get(gname);
      if (!g) {
        g = { name: gname, total: 0, color: pal(gIdx.get(gname) ?? byName.size), lump: false, leaves: [] };
        byName.set(gname, g);
        groups.push(g);
      }
      g.total += v;
      g.leaves.push({ label: k, value: v, key: k, group: gname, rowIndex: firstRowIndex(rows, xi, k), color: g.color });
    });
    groups.sort((a, b) => b.total - a.total);
    // Siblings: same hue, stepped lightness so neighbors separate.
    for (const g of groups) {
      const n = g.leaves.length;
      g.leaves.forEach((l, k) => {
        const t = n > 1 ? k / (n - 1) - 0.5 : 0;
        l.color = t < 0 ? mixColor(g.color, GLOSS, -t * 0.55) : mixColor(g.color, DEEP, t * 0.5);
      });
    }
  } else {
    const leaves = shown.map(([k, v], i) => ({ label: k, value: v, key: k, group: null, rowIndex: firstRowIndex(rows, xi, k), color: pal(i) }));
    groups.push({ name: "", total: leaves.reduce((a, l) => a + l.value, 0), color: env.single, lump: false, leaves });
  }
  if (lumpRest) {
    const label = `${rest.length} more`;
    const lumpLeaf: Leaf = { label, value: restTotal, key: null, group: null, rowIndex: undefined, color: lumpColor };
    if (cci >= 0) groups.push({ name: label, total: restTotal, color: lumpColor, lump: true, leaves: [lumpLeaf] });
    else {
      groups[0]!.leaves.push(lumpLeaf);
      groups[0]!.total += restTotal;
    }
  }
  const grand = groups.reduce((a, g) => a + g.total, 0);
  if (!(grand > 0) || !Number.isFinite(grand)) return "Nothing to draw: values are not finite";
  const twoLevel = cci >= 0 && groups.length > 1;

  // ---- Footer + notes ---------------------------------------------------------
  const measure = artMeasureTitle(env, yi);
  const notes: string[] = [];
  if (rest.length && lumpRest) notes.push(`${rest.length} smaller ${rest.length === 1 ? "category" : "categories"} merged into “${rest.length} more” (Top ${cap})`);
  if (rest.length && !lumpRest) notes.push(`${rest.length} more not shown (Top ${cap}; ${how} is not additive)`);
  if (nonPositive.length) {
    const names = nonPositive.slice(0, 3).map(([k]) => k).join(", ");
    notes.push(`${nonPositive.length} zero/negative left out (${names}${nonPositive.length > 3 ? ", …" : ""}) — area can't be negative`);
  }

  const seed = `${fieldName(env, xi)}|${shown.map(([k]) => k).join("|")}`;
  // Footer caption needs maxError, which needs the layout, which needs the plot. Reserve
  // with a placeholder of the same shape (same line count), then draw the real one.
  const captionFor = (err: number) =>
    [`Cell area = share of ${measure}`, twoLevel ? `grouped by ${fieldName(env, cci)}` : "", `max area error ${(err * 100).toFixed(1)}%`, ...notes]
      .filter(Boolean)
      .join(" · ");
  const footerProbe = layoutFooter(ctx, env, { caption: captionFor(0.999) });
  const { plot, footerTop } = plotAboveFooter(env, footerProbe.height);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);

  // Room for the color legend panel (drawn in a plot corner) and for leader tags.
  const legendOn = !mini && cci >= 0 && env.opts.legendPosition !== "none";
  const lp = env.opts.legendPosition;
  const legendLeft = lp === "top-left" || lp === "bottom-left";
  let legendW = 0;
  if (legendOn) {
    ctx.save();
    ctx.font = oddFont(env, 10);
    const names = [...gIdx.keys()].slice(0, 12);
    const tw = Math.min(150, Math.max(40, ...names.map((s) => ctx.measureText(s).width), ctx.measureText(fieldName(env, cci)).width));
    ctx.restore();
    legendW = Math.min(pw * 0.32, tw + 31 + 12);
  }
  const fs = mini ? 0 : fontPx(oddFont(env, 11), 13);
  const blobArea = Math.PI * Math.min(pw, ph) * Math.min(pw, ph) * 0.2;
  const smallCount = mini ? 0 : groups.reduce((a, g) => a + g.leaves.filter((l) => Math.sqrt(((l.value / grand) * blobArea) / Math.PI) * 0.62 < fs * 1.1).length, 0);
  const gutter = smallCount > 0 ? Math.min(150, pw * 0.2) : 0;
  const regLeft = plot.left + (legendLeft ? legendW : 0) + gutter;
  const regRight = plot.right - (legendOn && !legendLeft ? legendW : 0) - gutter;
  const regW = Math.max(8, regRight - regLeft);
  const inner = mini ? 2 : 10;
  const ry = Math.max(4, ph / 2 - inner);
  const rx = Math.max(4, Math.min(regW / 2 - inner, ry * 1.32));
  const cx = (regLeft + regRight) / 2;
  const cy = plot.top + ph / 2;

  const layoutKey = `${hashString(JSON.stringify([groups.map((g) => [g.name, g.leaves.map((l) => [l.label, l.value])]), cx, cy, rx, ry, mini, seed]))}`;
  const layout = memoGet(layoutKey, () =>
    voronoiTreemapLayout(
      groups.map((g) => ({ name: g.name, total: g.total, leaves: g.leaves })),
      { cx, cy, rx, ry },
      { mini, seed },
    ),
  );
  const { boundary } = layout;
  const bb = polygonBBox(boundary);
  const Rm = Math.max(bb.w, bb.h) / 2;

  // ---- Membrane: cast shadow, cytoplasm, cilia ----------------------------------
  const tracePoly = (poly: Poly) => {
    ctx.beginPath();
    poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  const shadowInk = inkShadow(ink);
  const cyto = mixColor(CYTOPLASM, ink.bg, ink.light ? 0.25 : 0.78);
  const membrane = mixColor(MEMBRANE, inkTint(ink, 0.55), ink.light ? 0.3 : 0.45);

  ctx.save();
  ctx.globalAlpha = Math.max(0.1, alpha) * (ink.light ? 0.35 : 0.6);
  ctx.fillStyle = withAlpha(shadowInk, ink.light ? 0.35 : 0.8);
  if (!mini) {
    ctx.shadowColor = withAlpha(shadowInk, ink.light ? 0.4 : 0.9);
    ctx.shadowBlur = Math.max(6, Rm * 0.08);
  }
  ctx.translate(Rm * 0.025, Rm * 0.05);
  tracePoly(boundary);
  ctx.fill();
  ctx.restore();

  if (!mini) {
    // Cilia: fine seeded hairs around the outside of the membrane.
    const rng = artRandom(hashString(`vtm-cilia:${seed}`));
    const n = Math.min(260, Math.round((Math.PI * 2 * Rm) / 4));
    ctx.save();
    ctx.globalAlpha = alpha * 0.8;
    ctx.strokeStyle = withAlpha(membrane, 0.55);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const t = (k + rng() * 0.6) / n;
      const pos = t * boundary.length;
      const i0 = Math.floor(pos) % boundary.length;
      const a = boundary[i0]!;
      const b = boundary[(i0 + 1) % boundary.length]!;
      const f = pos - Math.floor(pos);
      const x = a.x + (b.x - a.x) * f;
      const y = a.y + (b.y - a.y) * f;
      const dx = x - (bb.x + bb.w / 2);
      const dy = y - (bb.y + bb.h / 2);
      const d = Math.hypot(dx, dy) || 1;
      const len = Rm * (0.025 + rng() * 0.035);
      const bend = (rng() - 0.5) * 0.9;
      const nx = dx / d;
      const ny = dy / d;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + nx * len * 0.5 - ny * len * bend, y + ny * len * 0.5 + nx * len * bend, x + nx * len, y + ny * len);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0.15, alpha);
  const cg = ctx.createRadialGradient(bb.x + bb.w * 0.35, bb.y + bb.h * 0.3, Rm * 0.1, bb.x + bb.w / 2, bb.y + bb.h / 2, Rm * 1.05);
  cg.addColorStop(0, mixColor(cyto, GLOSS, ink.light ? 0.5 : 0.08));
  cg.addColorStop(0.8, cyto);
  cg.addColorStop(1, mixColor(cyto, membrane, 0.5));
  ctx.fillStyle = cg;
  tracePoly(boundary);
  ctx.fill();
  ctx.restore();

  // ---- Group organs: dark tinted matrix between sibling cells ------------------------
  const gGap = mini ? 1 : Math.max(2.2, Math.min(5, Rm * 0.018));
  const lGap = mini ? 0.7 : Math.max(1.1, Math.min(2.6, Rm * 0.009));
  if (twoLevel) {
    groups.forEach((g, gi) => {
      const gp = layout.groupPolys[gi] ?? [];
      if (gp.length < 3) return;
      const ins = insetConvexPolygon(gp, gGap / 2);
      if (ins.length < 3) return;
      const lab = polygonLabelPoint(ins, mini ? 6 : 10);
      const rr = Math.min(mini ? 4 : 16, lab.r * 0.4);
      const matrix = mixColor(g.color, shadowInk, ink.light ? 0.5 : 0.62);
      ctx.save();
      ctx.globalAlpha = alpha;
      const mg = ctx.createRadialGradient(lab.x, lab.y, lab.r * 0.2, lab.x, lab.y, Math.max(2, lab.r * 2.2));
      mg.addColorStop(0, mixColor(matrix, g.color, 0.35));
      mg.addColorStop(1, matrix);
      ctx.fillStyle = mg;
      ctx.beginPath();
      traceRoundedPolygon(ctx, ins, rr);
      ctx.fill();
      ctx.strokeStyle = withAlpha(mixColor(g.color, shadowInk, 0.7), 0.7);
      ctx.lineWidth = mini ? 0.6 : 1.1;
      ctx.stroke();
      ctx.restore();
    });
  }

  // ---- Leaf cells ---------------------------------------------------------------
  type Placed = { leaf: Leaf; poly: Poly; ins: Poly; lab: Pt & { r: number } };
  const placed: Placed[] = [];
  groups.forEach((g, gi) => {
    g.leaves.forEach((leaf, k) => {
      const poly = layout.leafPolys[gi]?.[k] ?? [];
      if (poly.length < 3) return;
      // Leaves that touch another group's wall get the larger gap there implicitly (group inset).
      let ins = insetConvexPolygon(poly, twoLevel ? lGap + gGap * 0.35 : lGap);
      if (ins.length < 3) ins = poly;
      const lab = polygonLabelPoint(ins, mini ? 6 : 12);
      placed.push({ leaf, poly, ins, lab });
    });
  });

  for (const p of placed) {
    const { leaf, ins, lab } = p;
    const pb = polygonBBox(ins);
    const rr = Math.min(mini ? 3 : 14, lab.r * 0.55);
    const col = leaf.color;
    ctx.save();
    ctx.globalAlpha = alpha;
    // Pillowed fill: light from the upper-left of each cell.
    const L = Math.max(2, Math.hypot(pb.w, pb.h) * 0.6);
    const fx = lab.x - lab.r * 0.35;
    const fy = lab.y - lab.r * 0.45;
    const g = ctx.createRadialGradient(fx, fy, 0, lab.x, lab.y, L);
    g.addColorStop(0, mixColor(col, GLOSS, ink.light ? 0.38 : 0.28));
    g.addColorStop(0.45, col);
    g.addColorStop(1, mixColor(col, DEEP, 0.38));
    ctx.fillStyle = g;
    ctx.beginPath();
    traceRoundedPolygon(ctx, ins, rr);
    ctx.fill();

    if (!mini) {
      ctx.save();
      ctx.clip();
      // Seeded granules (cytoplasm texture), denser in bigger cells but capped.
      const rng = artRandom(hashString(`vtm-cell:${leaf.label}`));
      const area = polygonArea(ins);
      const n = Math.min(70, Math.round(area / 260));
      ctx.fillStyle = withAlpha(mixColor(col, DEEP, 0.5), 0.28);
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const x = pb.x + rng() * pb.w;
        const y = pb.y + rng() * pb.h;
        const s = 0.6 + rng() * 1.6;
        ctx.moveTo(x + s, y);
        ctx.arc(x, y, s, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.fillStyle = withAlpha(GLOSS, 0.3);
      ctx.beginPath();
      for (let k = 0; k < n * 0.6; k++) {
        const x = pb.x + rng() * pb.w;
        const y = pb.y + rng() * pb.h;
        const s = 0.4 + rng() * 0.9;
        ctx.moveTo(x + s, y);
        ctx.arc(x, y, s, 0, Math.PI * 2);
      }
      ctx.fill();
      // Faint nucleus ghost: concentric ring offset from the label point (doesn't fight text).
      if (lab.r > 18 && leaf.key != null) {
        const nr = lab.r * (0.24 + rng() * 0.1);
        const na = rng() * Math.PI * 2;
        const nx = lab.x + Math.cos(na) * lab.r * 0.6;
        const ny = lab.y + Math.sin(na) * lab.r * 0.6;
        const ng = ctx.createRadialGradient(nx - nr * 0.3, ny - nr * 0.3, 0, nx, ny, nr);
        ng.addColorStop(0, withAlpha(mixColor(col, GLOSS, 0.5), 0.0));
        ng.addColorStop(0.75, withAlpha(mixColor(col, DEEP, 0.35), 0.16));
        ng.addColorStop(1, withAlpha(mixColor(col, DEEP, 0.5), 0.26));
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(nx, ny, nr, 0, Math.PI * 2);
        ctx.fill();
      }
      // Bevel rim light: bright top-left inner edge, shaded bottom-right.
      const bev = ctx.createLinearGradient(pb.x, pb.y, pb.x + pb.w, pb.y + pb.h);
      bev.addColorStop(0, withAlpha(GLOSS, ink.light ? 0.75 : 0.5));
      bev.addColorStop(0.5, withAlpha(GLOSS, 0));
      bev.addColorStop(1, withAlpha(DEEP, 0.45));
      ctx.strokeStyle = bev;
      ctx.lineWidth = Math.max(1.5, Math.min(4, lab.r * 0.16));
      ctx.beginPath();
      traceRoundedPolygon(ctx, ins, rr);
      ctx.stroke();
      ctx.restore();
    }
    // Cell membrane line.
    ctx.strokeStyle = withAlpha(mixColor(col, DEEP, 0.55), 0.65);
    ctx.lineWidth = mini ? 0.5 : 0.9;
    ctx.beginPath();
    traceRoundedPolygon(ctx, ins, rr);
    ctx.stroke();
    ctx.restore();

    // Hover: strips covering the full territory (gaps included) so it's easy to hit.
    if (leaf.key != null) {
      const share = leaf.value / grand;
      const columns = [fieldName(env, xi), measure, ...(cci >= 0 ? [fieldName(env, cci)] : []), "Share of area"];
      const row = [leaf.label, leaf.value, ...(cci >= 0 ? [leaf.group] : []), `${(share * 100).toFixed(share < 0.01 ? 2 : 1)}%`];
      const match: [number, string][] = [[xi, leaf.key]];
      if (cci >= 0 && leaf.group != null && leaf.group !== "(no group)") match.push([cci, leaf.group]);
      hitPolygon(env, p.poly, match, leaf.rowIndex, { columns, row }, mini ? 8 : 6);
    }
  }

  // ---- Membrane rim + specular sheen over the whole tissue ---------------------------
  ctx.save();
  ctx.globalAlpha = Math.max(0.15, alpha);
  tracePoly(boundary);
  ctx.clip();
  const vg = ctx.createRadialGradient(bb.x + bb.w / 2, bb.y + bb.h / 2, Rm * 0.55, bb.x + bb.w / 2, bb.y + bb.h / 2, Rm * 1.02);
  vg.addColorStop(0, withAlpha(DEEP, 0));
  vg.addColorStop(1, withAlpha(DEEP, ink.light ? 0.22 : 0.4));
  ctx.fillStyle = vg;
  ctx.fillRect(bb.x - 2, bb.y - 2, bb.w + 4, bb.h + 4);
  const sx = bb.x + bb.w * 0.3;
  const sy = bb.y + bb.h * 0.24;
  const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, Rm * 0.75);
  sg.addColorStop(0, withAlpha(GLOSS, ink.light ? 0.3 : 0.16));
  sg.addColorStop(0.5, withAlpha(GLOSS, ink.light ? 0.08 : 0.04));
  sg.addColorStop(1, withAlpha(GLOSS, 0));
  ctx.fillStyle = sg;
  ctx.fillRect(bb.x - 2, bb.y - 2, bb.w + 4, bb.h + 4);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = Math.max(0.15, alpha);
  ctx.strokeStyle = membrane;
  ctx.lineWidth = mini ? 1.2 : Math.max(2, Rm * 0.014);
  tracePoly(boundary);
  ctx.stroke();
  if (!mini) {
    ctx.strokeStyle = withAlpha(GLOSS, ink.light ? 0.55 : 0.25);
    ctx.lineWidth = 1;
    ctx.translate(-0.8, -0.8);
    tracePoly(boundary);
    ctx.stroke();
  }
  ctx.restore();

  if (mini) return;

  // ---- Labels: names inside roomy cells; leader-line tags for small ones ---------------
  const showValues = env.opts.showDataLabels !== false;
  const nameFont = oddFont(env, 11, 650);
  const valFont = oddFont(env, 10, 500);
  const vfs = fontPx(valFont, 13);
  const leaders: Placed[] = [];
  for (const p of placed) {
    const { leaf, lab } = p;
    ctx.font = nameFont;
    const maxW = lab.r * 1.9;
    const fullW = ctx.measureText(leaf.label).width;
    const minW = leaf.label.length > 6 ? ctx.measureText(leaf.label.slice(0, 5) + "…").width : fullW;
    const fitsName = lab.r * 2 >= fs + 4 && (fullW <= maxW || minW <= maxW);
    if (!fitsName) {
      leaders.push(p);
      continue;
    }
    const withVal = showValues && lab.r * 2 >= fs + vfs + 8;
    const text = fitTextEllipsis(ctx, leaf.label, maxW);
    const tc = inkOn(leaf.color);
    const halo = withAlpha(inkOn(tc), 0.35);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const y0 = withVal ? lab.y - vfs * 0.55 : lab.y;
    ctx.lineJoin = "round";
    ctx.strokeStyle = halo;
    ctx.lineWidth = 2.5;
    ctx.strokeText(text, lab.x, y0);
    ctx.fillStyle = tc;
    ctx.fillText(text, lab.x, y0);
    if (withVal) {
      ctx.font = valFont;
      const vt = fitTextEllipsis(ctx, `${artValueLabel(leaf.value)} · ${pctLabel(leaf.value / grand)}`, maxW);
      ctx.fillStyle = withAlpha(tc, 0.85);
      ctx.fillText(vt, lab.x, y0 + fs * 0.55 + vfs * 0.55);
    }
  }

  let dropped = 0;
  if (leaders.length) {
    const lineH = fs + 5;
    const tagFont = oddFont(env, 10, 500);
    const top = plot.top + lineH / 2;
    const bottom = plot.bottom - lineH / 2;
    const cap = Math.max(1, Math.floor((bottom - top) / lineH) + 1);
    // Nearest side first; then move the cells closest to the center across until both sides fit.
    const sides: [Placed[], Placed[]] = [[], []];
    for (const p of leaders) sides[p.lab.x < cx ? 0 : 1].push(p);
    for (let guard = 0; guard < leaders.length; guard++) {
      const [a, b] = sides[0].length > sides[1].length ? [0, 1] : [1, 0];
      if (sides[a].length <= cap && sides[a].length - sides[b].length <= Math.max(2, cap * 0.5)) break;
      if (sides[b].length >= cap) break;
      sides[a].sort((p, q) => Math.abs(p.lab.x - cx) - Math.abs(q.lab.x - cx));
      sides[b].push(sides[a].shift()!);
    }
    sides.forEach((list, s) => {
      list.sort((a, b) => a.lab.y - b.lab.y);
      const keep = list.length > cap ? [...list].sort((a, b) => b.leaf.value - a.leaf.value).slice(0, cap).sort((a, b) => a.lab.y - b.lab.y) : list;
      dropped += list.length - keep.length;
      const ys = dodgeLabels(keep.map((p) => p.lab.y), lineH, top, bottom);
      const edgeX = s === 0 ? bb.x - 8 : bb.x + bb.w + 8;
      const textX = s === 0 ? edgeX - 6 : edgeX + 6;
      const avail = s === 0 ? textX - plot.left - (legendOn && legendLeft ? legendW : 0) : plot.right - (legendOn && !legendLeft ? legendW : 0) - textX;
      keep.forEach((p, k) => {
        const ty = ys[k]!;
        ctx.save();
        ctx.strokeStyle = withAlpha(ink.text, 0.5);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(p.lab.x, p.lab.y);
        ctx.lineTo(edgeX, ty);
        ctx.lineTo(textX + (s === 0 ? 2 : -2), ty);
        ctx.stroke();
        ctx.fillStyle = ink.bg;
        ctx.beginPath();
        ctx.arc(p.lab.x, p.lab.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ink.text;
        ctx.beginPath();
        ctx.arc(p.lab.x, p.lab.y, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = tagFont;
        ctx.textAlign = s === 0 ? "right" : "left";
        ctx.textBaseline = "middle";
        const txt = showValues ? `${p.leaf.label} · ${artValueLabel(p.leaf.value)}` : p.leaf.label;
        ctx.fillStyle = ink.text;
        ctx.fillText(fitTextEllipsis(ctx, txt, Math.max(24, avail - 4)), textX, ty);
        ctx.restore();
      });
    });
  }
  if (dropped > 0) {
    // Corner note (the footer height was reserved before labels were placed).
    ctx.save();
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`${dropped} tiny ${dropped === 1 ? "cell" : "cells"} unlabeled — hover to identify`, plot.left, plot.top - fs - 2 > 2 ? plot.top - fs - 2 : 2);
    ctx.restore();
  }

  // ---- Legend + footer ---------------------------------------------------------------
  if (legendOn) drawArtLegend(ctx, env, rows, cci, legendLeft ? "top-left" : "top-right");
  const footer = layoutFooter(ctx, env, { caption: captionFor(layout.maxError) });
  footer.draw(footerTop);
}

function pctLabel(share: number): string {
  const p = share * 100;
  if (p > 0 && p < 1) return "<1%";
  return `${p < 10 ? p.toFixed(1).replace(/\.0$/, "") : Math.round(p)}%`;
}

