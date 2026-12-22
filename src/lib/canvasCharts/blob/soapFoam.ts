// =================================================================
// Loom — Soap foam (blob chart)
// =================================================================
// Categories become soap bubbles in a foam. Each bubble's visible AREA is
// proportional to its aggregated value. Bubbles are packed by the seeded
// force layout. Where they touch, the shared wall is the power bisector
// (weights r²), so walls are flat, as in real foam. Every cell's corners are
// rounded the same way, which leaves the liquid Plateau borders where three
// bubbles meet.
//
// Truthful: the flat walls and the rounding change each cell's shape, so the
// radii are recalibrated (damped fixed-point passes) until each drawn
// (rounded) cell polygon's area matches unit·value. The worst relative error
// is reported in the footer (typically < 1%). Values past Top N are lumped
// into one plain "N more" bubble for additive aggregates (sum / count), or
// named in the footer otherwise. Zero / negative categories are named in the
// footer.
//
// Look: thin-film iridescence (a hue-shifting rim and marbled swirls tinted
// toward the palette color), a white specular window reflection, the faint
// back wall of each bubble seen through the film, a cast shadow, and bright
// liquid Plateau borders.
//
// Encoding: xi = bubble category, yi = measure aggregated by
// env.opts.yAggregate (count when -1). ci / si unused (single series).
// All texture is seeded by labels (artRandom). Layout is memoized per
// (values, box).
// =================================================================
import { formatAxisValue } from "../../chartAxes";
import { inkShadow, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitRect, oddFont, percentLabel, wrapText, type OddEnv } from "../oddShared";
import {
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  fitCirclesInto,
  foamCells,
  forceLayout,
  hashString,
  hitPolygon,
  insetConvexPolygon,
  polygonArea,
  polygonBBox,
  polygonLabelPoint,
  polygonSignedArea,
  type Poly,
  type Rect,
  fontPx,
  traceRoundRect,
} from "./blobShared";

// ---- Material constants (procedural tints, not UI colors) -------------------
/** Thin-film interference colors, in order of film thickness. */
const FILM = ["#ff4fb8", "#ffd24a", "#3fe0d0", "#5d7bff", "#b65cff", "#7cf27a"];
const SPECULAR = "#ffffff";
const WATER = "#dff3ff";
/** How strongly each bubble's palette color tints its film. */
const PALETTE_PULL = 0.45;

// ---- Layout -------------------------------------------------------------------

export interface FoamLayout {
  /** Drawn bubble polygon per value (rounded, gapped power cell), [] if lost. */
  cells: Poly[];
  /** Ungapped, unrounded cells: their union is the foam incl. Plateau borders. */
  liquid: Poly[];
  /** Bubble circles after calibration (center + radius) for shading. */
  circles: { x: number; y: number; r: number }[];
  /** Target area per value (px²); targets[i] / values[i] is constant. */
  targets: number[];
  /** Measured area of each drawn cell. */
  areas: number[];
  /** Worst |area − target| / target. */
  maxError: number;
}

const MEMO = new Map<string, FoamLayout>();
const MEMO_MAX = 24;

/**
 * Lay out a foam of bubbles whose drawn cell areas are ∝ `values` (all > 0),
 * fitted inside `box`. Deterministic; memoized on (values, box, mini, seed).
 */
export function soapFoamLayout(values: number[], box: Rect, opts: { mini?: boolean; seed?: string } = {}): FoamLayout {
  const mini = !!opts.mini;
  const key = `${values.join(",")}|${box.left.toFixed(1)},${box.top.toFixed(1)},${box.right.toFixed(1)},${box.bottom.toFixed(1)}|${mini ? 1 : 0}|${opts.seed ?? ""}`;
  const hit = MEMO.get(key);
  if (hit) return hit;
  const out = computeLayout(values, box, mini, opts.seed ?? "foam");
  if (MEMO.size >= MEMO_MAX) MEMO.delete(MEMO.keys().next().value as string);
  MEMO.set(key, out);
  return out;
}

function computeLayout(values: number[], box: Rect, mini: boolean, seed: string): FoamLayout {
  const n = values.length;
  const empty: FoamLayout = { cells: [], liquid: [], circles: [], targets: [], areas: [], maxError: 0 };
  const sum = values.reduce((a, v) => a + (v > 0 && Number.isFinite(v) ? v : 0), 0);
  if (!n || !(sum > 0)) return empty;
  const bw = Math.max(1, box.right - box.left);
  const bh = Math.max(1, box.bottom - box.top);
  // Abstract radii (total area 10⁴); the fit scales everything uniformly.
  const r0 = values.map((v) => (v > 0 ? Math.sqrt((v / sum) * 1e4 / Math.PI) : 0));
  const wide = bw / bh;
  const pos = forceLayout(
    r0.map((r) => ({ r })),
    {
      cx: 0,
      cy: 0,
      seed: hashString(`foam:${seed}`),
      iterations: mini ? 90 : n > 40 ? 180 : 260,
      padding: 0,
      centerStrength: 0.05,
      aspect: wide >= 1 ? { x: Math.max(0.35, 1 / Math.sqrt(wide)), y: 1 } : { x: 1, y: Math.max(0.35, Math.sqrt(wide)) },
    },
  );
  // Inflate so neighbours overlap (flat shared walls), then fit the box.
  const INFLATE = 1.2;
  const margin = mini ? 2 : 8;
  let circles = r0.map((r, i) => ({ x: pos[i]!.x, y: pos[i]!.y, r: r * INFLATE }));
  // Leave headroom: calibration can grow outer bubbles a little.
  const fit = fitCirclesInto(circles.map((c) => ({ ...c, r: c.r * 1.06 })), box, margin, Infinity);
  circles = circles.map((c) => {
    const f = fit.apply(c);
    return { x: f.x, y: f.y, r: c.r * fit.scale };
  });

  let result = calibrate(values, circles, mini);
  // If calibration pushed the foam out of the box, shrink about the box center and redo.
  for (let k = 0; k < 2; k++) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of result.liquid) {
      for (const q of p) {
        if (q.x < x0) x0 = q.x;
        if (q.y < y0) y0 = q.y;
        if (q.x > x1) x1 = q.x;
        if (q.y > y1) y1 = q.y;
      }
    }
    if (!Number.isFinite(x0)) break;
    const sx = (bw - 2 * margin) / Math.max(1e-9, x1 - x0);
    const sy = (bh - 2 * margin) / Math.max(1e-9, y1 - y0);
    const s = Math.min(1, sx, sy);
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const tx = (box.left + box.right) / 2;
    const ty = (box.top + box.bottom) / 2;
    const off = Math.abs(mx - tx) > 0.5 || Math.abs(my - ty) > 0.5;
    if (s >= 0.999 && !off) break;
    circles = result.circles.map((c) => ({ x: tx + (c.x - mx) * s, y: ty + (c.y - my) * s, r: c.r * s }));
    result = calibrate(values, circles, mini);
  }
  return result;
}

/** Shared corner rounding + wall gap for a bubble of radius r (px). */
function wallOf(r: number, mini: boolean): { gap: number; rho: number } {
  if (mini) return { gap: 0.8, rho: Math.min(2, r * 0.2) };
  return { gap: Math.max(1.5, Math.min(3.5, r * 0.05)), rho: Math.max(1.5, Math.min(13, r * 0.3)) };
}

function calibrate(values: number[], start: { x: number; y: number; r: number }[], mini: boolean): FoamLayout {
  const n = values.length;
  const seg = mini ? 28 : n > 40 ? 36 : 56;
  const circles = start.map((c) => ({ ...c }));
  const build = () => {
    const gapAvg = circles.reduce((a, c) => a + wallOf(c.r, mini).gap, 0) / Math.max(1, n);
    const raw = foamCells(circles, { segments: seg, gap: gapAvg });
    return raw.map((p, i) => (p.length >= 3 ? roundConvex(p, wallOf(circles[i]!.r, mini).rho) : []));
  };
  let cells = build();
  let areas = cells.map(polygonArea);
  const sumV = values.reduce((a, v) => a + (v > 0 ? v : 0), 0);
  const unit = areas.reduce((a, b) => a + b, 0) / Math.max(1e-12, sumV);
  const targets = values.map((v) => (v > 0 ? v * unit : 0));
  const errOf = () => areas.reduce((m, a, i) => (targets[i]! > 0 ? Math.max(m, Math.abs(a - targets[i]!) / targets[i]!) : m), 0);
  let maxError = errOf();
  const passes = mini ? 10 : 30;
  const tol = mini ? 0.03 : 0.004;
  // Per-bubble damped fixed point. A bubble's gain halves whenever its error
  // flips sign (power cells react sharply to weight changes), and the best
  // state seen is kept, so this never ends worse than it started.
  const gain = new Array<number>(n).fill(0.5);
  const lastSign = new Array<number>(n).fill(0);
  let best = { cells, areas, maxError, circles: circles.map((c) => ({ ...c })) };
  for (let p = 0; p < passes && maxError > tol; p++) {
    for (let i = 0; i < n; i++) {
      const t = targets[i]!;
      if (!(t > 0)) continue;
      const a = Math.max(t * 1e-3, areas[i]!);
      const sign = a < t ? 1 : -1;
      if (lastSign[i] && sign !== lastSign[i]) gain[i] = Math.max(0.06, gain[i]! * 0.5);
      lastSign[i] = sign;
      const f = Math.pow(t / a, gain[i]!);
      circles[i]!.r *= Math.max(0.9, Math.min(1.1, f));
    }
    cells = build();
    areas = cells.map(polygonArea);
    maxError = errOf();
    if (maxError < best.maxError) best = { cells, areas, maxError, circles: circles.map((c) => ({ ...c })) };
  }
  const liquid = foamCells(best.circles, { segments: seg, gap: 0 });
  return { cells: best.cells, liquid, circles: best.circles, targets, areas: best.areas, maxError: best.maxError };
}

/**
 * Round every corner of a CONVEX polygon by `rho` (morphological opening:
 * inset by rho, then offset outward by rho with circular arcs). The result is
 * the exact drawn outline, so its polygon area is what calibration measures.
 */
export function roundConvex(poly: Poly, rho: number): Poly {
  if (poly.length < 3 || !(rho > 0)) return poly.slice();
  let r = rho;
  let core = insetConvexPolygon(poly, r);
  for (let k = 0; k < 4 && core.length < 3; k++) {
    r *= 0.5;
    core = insetConvexPolygon(poly, r);
  }
  if (core.length < 3) return poly.slice();
  const m = core.length;
  const sgn = polygonSignedArea(core) > 0 ? 1 : -1;
  // Outward normal angle of edge k (core[k] → core[k+1]).
  const normal = (k: number) => {
    const p = core[k]!;
    const q = core[(k + 1) % m]!;
    // For positive signed area (clockwise on screen, y down) the outward normal is (dy, −dx).
    return Math.atan2(-(q.x - p.x) * sgn, (q.y - p.y) * sgn);
  };
  const out: Poly = [];
  for (let k = 0; k < m; k++) {
    const v = core[k]!;
    const a0 = normal((k - 1 + m) % m);
    let d = normal(k) - a0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const steps = Math.max(1, Math.ceil(Math.abs(d) / 0.28));
    for (let s = 0; s <= steps; s++) {
      const a = a0 + (d * s) / steps;
      out.push({ x: v.x + Math.cos(a) * r, y: v.y + Math.sin(a) * r });
    }
  }
  return out;
}

// ---- Drawing ----------------------------------------------------------------------

type Bubble = {
  label: string;
  value: number;
  key: string | null;
  color: string;
  film: string[];
  cell: Poly;
  circle: { x: number; y: number; r: number };
  lp: { x: number; y: number; r: number };
  num: number;
  inside: boolean;
};

export function drawSoapFoam(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Soap foam needs a category column";
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const dropped = all.filter(([, v]) => !(Number.isFinite(v) && v > 0));
  if (!positive.length) {
    return all.length ? "Nothing to foam: every bubble is zero or negative" : "Nothing to foam: no category values";
  }
  const { mini } = env;
  const cap = artCap(env, mini ? 14 : 30);
  const shown = positive.slice(0, cap);
  const rest = positive.slice(cap);
  const additive = how === "sum" || how === "count";
  const restTotal = rest.reduce((a, [, v]) => a + v, 0);
  const lumpRest = rest.length > 0 && additive && Number.isFinite(restTotal) && restTotal > 0;
  const entries: { label: string; value: number; key: string | null }[] = shown.map(([k, v]) => ({ label: k, value: v, key: k }));
  if (lumpRest) entries.push({ label: `${rest.length} more`, value: restTotal, key: null });
  const total = entries.reduce((a, e) => a + e.value, 0);
  if (!(total > 0) || !Number.isFinite(total)) return "Nothing to foam: values are not finite";

  // ---- Frame: plot, footer, optional key card --------------------------------
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const fs = mini ? 0 : fontPx(oddFont(env, 12), 15);
  // Footer caption: what area means + honesty notes (≤ 2 lines).
  const notes: string[] = [];
  if (dropped.length) {
    const names = dropped.slice(0, 3).map(([k]) => k).join(", ");
    notes.push(`${dropped.length} zero/negative left out${names ? ` (${names}${dropped.length > 3 ? ", …" : ""})` : ""}`);
  }
  if (rest.length && !lumpRest) notes.push(`${rest.length} more not shown (Top ${cap})`);
  if (additive) notes.push(`total ${formatAxisValue(total)}`);
  const captionOf = (err: number | null) =>
    [`Bubble area ∝ ${artMeasureTitle(env, yi)} by ${fieldName(env, xi) || "category"}`, ...notes, ...(err != null ? [`area error ≤ ${(err * 100).toFixed(err < 0.01 ? 1 : 0)}%`] : [])].join(" · ");
  const capFont = oddFont(env, 11, 400);
  const capLineH = fs + 3;
  let capLines = 1;
  if (!mini) {
    ctx.font = capFont;
    capLines = Math.max(1, wrapText(ctx, captionOf(entries.length > 1 ? 0.001 : null), pw, 2).length);
  }
  const footerH = mini ? 0 : capLines * capLineH + 8;
  const showValues = !mini && env.opts.showDataLabels !== false;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const seed = entries.map((e) => e.label).join("|");
  const values = entries.map((e) => e.value);

  const foamBox = (keyW: number, keyH: number): Rect => ({
    left: plot.left,
    top: plot.top,
    right: plot.right - keyW,
    bottom: plot.bottom - footerH - keyH,
  });
  // Which bubbles can hold their own full name? (Truncated names would not
  // identify a bubble, so those get a numbered bead + a key card row.)
  ctx.font = oddFont(env, 12, 600);
  const labelFits = (lp: { r: number }, label: string) => !mini && lp.r >= 15 && ctx.measureText(label).width <= lp.r * 1.8;
  const keyRowH = fs + 8;
  const keyBox = (count: number) => {
    if (!count || mini) return { keyW: 0, keyH: 0 };
    if (pw > 520) return { keyW: Math.min(240, Math.max(150, pw * 0.3)), keyH: 0 };
    const cols = Math.max(1, Math.min(3, Math.floor(pw / 140)));
    return { keyW: 0, keyH: Math.min((plot.bottom - plot.top) * 0.42, (Math.ceil(count / cols) + 0.5) * keyRowH) };
  };
  // Cheap estimate first (inscribed radius ≈ 0.8 × area radius), so the
  // costly layout usually runs once.
  const box0 = foamBox(0, 0);
  const estUnit = (0.5 * Math.max(1, box0.right - box0.left) * Math.max(1, box0.bottom - box0.top)) / total;
  const estMissing = entries.filter((e) => !labelFits({ r: 0.8 * Math.sqrt((e.value * estUnit) / Math.PI) }, e.label)).length;
  let { keyW, keyH } = keyBox(estMissing);
  let box = foamBox(keyW, keyH);
  let layout = soapFoamLayout(values, box, { mini, seed });
  const labelPoints = (L: FoamLayout) => L.cells.map((c) => (c.length >= 3 ? polygonLabelPoint(c, mini ? 6 : 10) : { x: 0, y: 0, r: 0 }));
  let lps = labelPoints(layout);
  const missing = entries.filter((e, i) => !labelFits(lps[i]!, e.label)).length;
  if (missing > 0 && keyW === 0 && keyH === 0 && !mini) {
    ({ keyW, keyH } = keyBox(missing));
    box = foamBox(keyW, keyH);
    layout = soapFoamLayout(values, box, { mini, seed });
    lps = labelPoints(layout);
  }

  const bubbles: Bubble[] = entries.map((e, i) => {
    const pal = e.key == null ? inkTint(env.ink, 0.45) : (env.colors[i % Math.max(1, env.colors.length)] ?? env.single);
    const rng = artRandom(hashString(`film:${e.label}`));
    const phase = Math.floor(rng() * FILM.length);
    const film = FILM.map((_, k) => mixColor(FILM[(k + phase) % FILM.length]!, pal, e.key == null ? 0.8 : PALETTE_PULL));
    return {
      label: e.label,
      value: e.value,
      key: e.key,
      color: pal,
      film,
      cell: layout.cells[i] ?? [],
      circle: layout.circles[i] ?? { x: 0, y: 0, r: 0 },
      lp: lps[i] ?? { x: 0, y: 0, r: 0 },
      num: i + 1,
      inside: labelFits(lps[i] ?? { r: 0 }, e.label),
    };
  });
  const needKey = !mini && bubbles.some((b) => !b.inside) && (keyW > 0 || keyH > 0);

  // ---- Cast shadow + liquid (Plateau borders) ----------------------------------
  const shadow = inkShadow(env.ink);
  const dx = mini ? 1.5 : 4;
  const dy = mini ? 2.5 : 8;
  ctx.save();
  ctx.globalAlpha = Math.max(0.15, alpha);
  ctx.fillStyle = withAlpha(shadow, env.ink.light ? 0.07 : 0.4);
  ctx.beginPath();
  for (const p of layout.liquid) tracePoly(ctx, p, dx, dy);
  ctx.fill();
  ctx.fillStyle = withAlpha(shadow, env.ink.light ? 0.06 : 0.3);
  ctx.beginPath();
  for (const p of layout.liquid) tracePoly(ctx, p, dx * 0.5, dy * 0.5);
  ctx.fill();
  ctx.restore();

  const liquid = env.ink.light ? mixColor(WATER, env.ink.bg, 0.25) : mixColor(WATER, env.ink.bg, 0.55);
  ctx.save();
  ctx.globalAlpha = Math.max(0.2, alpha);
  ctx.fillStyle = withAlpha(liquid, env.ink.light ? 0.95 : 0.6);
  ctx.beginPath();
  for (const p of layout.liquid) tracePoly(ctx, p);
  ctx.fill();
  ctx.strokeStyle = withAlpha(mixColor(WATER, inkTint(env.ink, 0.6), 0.5), env.ink.light ? 0.7 : 0.5);
  ctx.lineWidth = mini ? 0.6 : 1;
  ctx.stroke();
  ctx.restore();

  // ---- Bubbles ----------------------------------------------------------------------
  for (const b of bubbles) {
    if (b.cell.length < 3) continue;
    paintBubble(ctx, env, b, alpha);
    const summary = {
      columns: [fieldName(env, xi), artMeasureTitle(env, yi), ...(additive ? ["Share"] : [])],
      row: [b.label, b.value, ...(additive ? [percentLabel(b.value / total)] : [])] as (string | number)[],
    };
    if (b.key != null) hitPolygon(env, b.cell, [[xi, b.key]], firstRowIndex(rows, xi, b.key), summary, mini ? 8 : 6);
  }

  if (mini) return;

  // ---- Labels ----------------------------------------------------------------------
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const halo = withAlpha(env.ink.bg, env.ink.light ? 0.75 : 0.65);
  for (const b of bubbles) {
    if (b.cell.length < 3) continue;
    if (b.inside) {
      const twoLines = showValues && b.lp.r > 22;
      const nameY = b.lp.y - (twoLines ? fs * 0.55 : 0);
      ctx.font = oddFont(env, 12, 600);
      const name = fitTextEllipsis(ctx, b.label, b.lp.r * 1.8);
      haloText(ctx, name, b.lp.x, nameY, env.ink.text, halo);
      if (twoLines) {
        ctx.font = oddFont(env, 11, 400);
        haloText(ctx, fitTextEllipsis(ctx, formatAxisValue(b.value), b.lp.r * 1.8), b.lp.x, nameY + fs * 1.1, env.ink.muted, halo);
      }
    } else if (b.lp.r >= 5) {
      // Numbered bead → key card row.
      const rr = Math.max(5, Math.min(9, b.lp.r * 0.8));
      ctx.fillStyle = withAlpha(env.ink.bg, 0.85);
      ctx.beginPath();
      ctx.arc(b.lp.x, b.lp.y, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(b.color, 0.9);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = env.ink.text;
      ctx.font = oddFont(env, 9, 700);
      ctx.fillText(String(b.num), b.lp.x, b.lp.y + 0.5);
    }
  }

  // ---- Key card: bubbles too small to hold their own name ------------------------
  if (needKey) {
    const list = bubbles.filter((b) => !b.inside);
    const kx = keyW > 0 ? box.right + 14 : plot.left;
    const ky = keyW > 0 ? plot.top + 4 : box.bottom + 6;
    const kw = keyW > 0 ? keyW - 14 : pw;
    const avail = keyW > 0 ? plot.bottom - footerH - ky : keyH - 6;
    const cols = keyW > 0 ? 1 : Math.max(1, Math.min(3, Math.floor(kw / 140)));
    const maxRows = Math.max(1, Math.floor(avail / keyRowH));
    const capacity = maxRows * cols;
    const visible = list.length > capacity ? list.slice(0, Math.max(0, capacity - 1)) : list;
    const colW = kw / cols;
    ctx.textBaseline = "middle";
    visible.forEach((b, i) => {
      const col = Math.floor(i / maxRows);
      const row = i % maxRows;
      const x = kx + col * colW;
      const y = ky + row * keyRowH + keyRowH / 2;
      const sw = Math.max(7, Math.min(9, fs * 0.6));
      ctx.fillStyle = withAlpha(b.film[0]!, 0.35 * Math.max(0.3, alpha));
      ctx.beginPath();
      ctx.arc(x + sw, y, sw, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(b.color, 0.9);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = oddFont(env, 9, 700);
      ctx.fillStyle = env.ink.text;
      ctx.textAlign = "center";
      ctx.fillText(String(b.num), x + sw, y + 0.5);
      let vw = 0;
      if (showValues) {
        ctx.font = oddFont(env, 11, 400);
        const vt = formatAxisValue(b.value);
        vw = ctx.measureText(vt).width;
        ctx.fillStyle = env.ink.muted;
        ctx.textAlign = "right";
        ctx.fillText(vt, x + colW - 6, y);
      }
      ctx.font = oddFont(env, 12, 600);
      ctx.fillStyle = env.ink.text;
      ctx.textAlign = "left";
      ctx.fillText(fitTextEllipsis(ctx, b.label, Math.max(10, colW - 6 - vw - sw * 2 - 14)), x + sw * 2 + 6, y);
      if (b.key != null) {
        hitRect(env, x, y - keyRowH / 2, colW - 4, keyRowH, [[xi, b.key]], firstRowIndex(rows, xi, b.key), {
          columns: [fieldName(env, xi), artMeasureTitle(env, yi)],
          row: [b.label, b.value],
        });
      }
    });
    if (visible.length < list.length) {
      const i = visible.length;
      const col = Math.floor(i / maxRows);
      const row = i % maxRows;
      ctx.font = oddFont(env, 11, 400);
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "left";
      ctx.fillText(`+${list.length - visible.length} more small bubbles`, kx + col * colW + 4, ky + row * keyRowH + keyRowH / 2);
    }
  }

  // ---- Footer caption ------------------------------------------------------------------
  ctx.font = capFont;
  ctx.fillStyle = env.ink.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const lines = wrapText(ctx, captionOf(entries.length > 1 ? layout.maxError : null), pw, capLines);
  lines.forEach((line, i) => ctx.fillText(line, plot.left, plot.bottom - 3 - (lines.length - 1 - i) * capLineH));
}

// ---- Bubble painter --------------------------------------------------------------------

function paintBubble(ctx: CanvasRenderingContext2D, env: OddEnv, b: Bubble, alpha: number): void {
  const { mini } = env;
  const light = env.ink.light;
  const P = b.cell;
  const c = b.circle;
  const R = Math.max(1, c.r);
  const bb = polygonBBox(P);
  // Light source: upper left of the bubble's own sphere.
  const hx = c.x - R * 0.38;
  const hy = c.y - R * 0.42;

  ctx.save();
  ctx.beginPath();
  tracePoly(ctx, P);
  ctx.clip();

  // Body: clear center, saturated film toward the rim.
  const body = ctx.createRadialGradient(hx, hy, R * 0.05, c.x, c.y, R * 1.05);
  body.addColorStop(0, withAlpha(mixColor(b.film[1]!, env.ink.bg, 0.55), (light ? 0.1 : 0.08) * alpha));
  body.addColorStop(0.55, withAlpha(mixColor(b.color, env.ink.bg, 0.35), (light ? 0.22 : 0.2) * alpha));
  body.addColorStop(0.85, withAlpha(b.film[2]!, (light ? 0.34 : 0.32) * alpha));
  body.addColorStop(1, withAlpha(b.film[0]!, (light ? 0.62 : 0.55) * alpha));
  ctx.fillStyle = body;
  ctx.fillRect(bb.x - 1, bb.y - 1, bb.w + 2, bb.h + 2);

  if (!mini) {
    // Back wall seen through the film: the same cell, offset down-right.
    ctx.strokeStyle = withAlpha(mixColor(b.film[3]!, b.color, 0.4), 0.35 * alpha);
    ctx.lineWidth = Math.max(0.8, R * 0.03);
    ctx.beginPath();
    tracePoly(ctx, P, R * 0.07, R * 0.11);
    ctx.stroke();

    // Marbled thin-film swirls: soft bands that drift around the bubble (seeded per label).
    const rng = artRandom(hashString(`swirl:${b.label}`));
    const swirls = Math.min(5, 2 + Math.floor(R / 40));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let k = 0; k < swirls; k++) {
      const a0 = rng() * Math.PI * 2;
      const span = Math.PI * (0.6 + rng() * 0.9);
      const base = 0.5 + rng() * 0.32;
      const wob = 0.06 + rng() * 0.1;
      const freq = 2 + Math.floor(rng() * 3);
      const steps = Math.max(8, Math.round(span * 8));
      ctx.strokeStyle = withAlpha(b.film[(k + 1) % b.film.length]!, (light ? 0.16 : 0.15) * alpha);
      ctx.lineWidth = R * (0.08 + rng() * 0.1);
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const a = a0 + span * t;
        const rr = R * (base + wob * Math.sin(freq * a + k));
        const x = c.x + Math.cos(a) * rr;
        const y = c.y + Math.sin(a) * rr;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Iridescent rim: hue shifts smoothly with the angle around the bubble.
  const n = P.length;
  const rimW = mini ? Math.max(1.2, R * 0.14) : Math.max(2, R * 0.09);
  ctx.lineWidth = rimW * 2; // half of it is clipped away → inner band
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  const phase = (hashString(b.label) % 1000) / 1000;
  const filmAt = (t: number) => {
    const u = (((t % 1) + 1) % 1) * b.film.length;
    const i0 = Math.floor(u) % b.film.length;
    return mixColor(b.film[i0]!, b.film[(i0 + 1) % b.film.length]!, u - Math.floor(u));
  };
  const rimA = (light ? 0.6 : 0.55) * alpha;
  // Conic gradient where the canvas has it (one smooth stroke); else per-arc segments.
  const conic = typeof ctx.createConicGradient === "function" ? ctx.createConicGradient(phase * Math.PI * 2 - Math.PI, c.x, c.y) : null;
  if (conic && typeof conic.addColorStop === "function") {
    const stops = 12;
    for (let k = 0; k <= stops; k++) conic.addColorStop(k / stops, withAlpha(filmAt(k / stops), rimA));
    ctx.strokeStyle = conic;
    ctx.beginPath();
    tracePoly(ctx, P);
    ctx.stroke();
  } else {
    const step = mini ? Math.max(1, Math.floor(n / 6)) : Math.max(1, Math.floor(n / 48));
    for (let k = 0; k < n; k += step) {
      const p = P[k]!;
      const q = P[Math.min(n, k + step) % n]!;
      const ang = Math.atan2((p.y + q.y) / 2 - c.y, (p.x + q.x) / 2 - c.x) / (Math.PI * 2) + 0.5 + phase;
      ctx.strokeStyle = withAlpha(filmAt(ang), rimA);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (let j = k + 1; j <= Math.min(n, k + step); j++) ctx.lineTo(P[j % n]!.x, P[j % n]!.y);
      ctx.stroke();
    }
  }
  // Bright inner edge of the film.
  if (!mini) {
    ctx.strokeStyle = withAlpha(SPECULAR, (light ? 0.5 : 0.22) * Math.max(0.35, alpha));
    ctx.lineWidth = Math.max(0.8, R * 0.012);
    ctx.beginPath();
    tracePoly(ctx, P, 0, 0, rimW * 0.9, c);
    ctx.stroke();
  }

  // Specular window reflection (four panes), upper left.
  if (R > (mini ? 6 : 9)) {
    const ww = R * 0.34;
    const wh = R * 0.28;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-0.3);
    ctx.transform(1, 0, -0.18, 1, 0, 0);
    const spec = ctx.createLinearGradient(-ww / 2, -wh / 2, ww / 2, wh / 2);
    spec.addColorStop(0, withAlpha(SPECULAR, 0.85 * Math.max(0.35, alpha)));
    spec.addColorStop(1, withAlpha(SPECULAR, 0.25 * Math.max(0.35, alpha)));
    ctx.fillStyle = spec;
    const bar = Math.max(0.8, R * 0.025);
    if (mini) {
      ctx.beginPath();
      traceRoundRect(ctx, -ww / 2, -wh / 2, ww, wh, wh * 0.25);
      ctx.fill();
    } else {
      const pw = (ww - bar) / 2;
      const ph = (wh - bar) / 2;
      for (const [x, y] of [[-ww / 2, -wh / 2], [-ww / 2 + pw + bar, -wh / 2], [-ww / 2, -wh / 2 + ph + bar], [-ww / 2 + pw + bar, -wh / 2 + ph + bar]] as const) {
        ctx.beginPath();
        traceRoundRect(ctx, x, y, pw, ph, Math.min(pw, ph) * 0.25);
        ctx.fill();
        if (light) {
          // On a pale page the white panes need a faint edge to read as glass.
          ctx.strokeStyle = withAlpha(b.film[3]!, 0.35 * alpha);
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
    if (!mini) {
      // Soft secondary glint, lower right.
      ctx.strokeStyle = withAlpha(SPECULAR, 0.4 * Math.max(0.35, alpha));
      ctx.lineWidth = Math.max(1, R * 0.035);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(c.x, c.y, R * 0.8, Math.PI * 0.12, Math.PI * 0.38);
      ctx.stroke();
      ctx.fillStyle = withAlpha(SPECULAR, 0.55 * Math.max(0.35, alpha));
      ctx.beginPath();
      ctx.arc(c.x + R * 0.42, c.y + R * 0.5, Math.max(0.8, R * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Membrane outline.
  ctx.strokeStyle = withAlpha(mixColor(b.color, inkShadow(env.ink), light ? 0.25 : 0), (light ? 0.6 : 0.55) * Math.max(0.3, alpha));
  ctx.lineWidth = mini ? 0.6 : 1;
  ctx.beginPath();
  tracePoly(ctx, P);
  ctx.stroke();
}

// ---- Small helpers -----------------------------------------------------------------------

/** Trace a polygon, optionally offset, or pulled `shrink` px toward `toward` (inner rim line). */
function tracePoly(ctx: CanvasRenderingContext2D, p: Poly, dx = 0, dy = 0, shrink = 0, toward?: { x: number; y: number }): void {
  if (p.length < 3) return;
  for (let k = 0; k < p.length; k++) {
    let x = p[k]!.x + dx;
    let y = p[k]!.y + dy;
    if (shrink > 0 && toward) {
      const d = Math.hypot(x - toward.x, y - toward.y);
      if (d > 1e-6) {
        const f = Math.max(0, d - shrink) / d;
        x = toward.x + (x - toward.x) * f;
        y = toward.y + (y - toward.y) * f;
      }
    }
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function haloText(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, fill: string, halo: string): void {
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = halo;
  ctx.strokeText(s, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(s, x, y);
}

