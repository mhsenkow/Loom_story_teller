// =================================================================
// Loom — Ink blot (blob chart)
// =================================================================
// A Rorschach plate: ink pressed between a folded card, so the blot is
// mirror-symmetric about the fold. Each X category owns one pair of mirrored
// wings built from overlapping ink splats (a main pool, satellite splashes,
// stray droplets) fused as a metaball field with seeded noise on the edge.
// Ink pools darker at the rims, the fold leaves feathered veins, paper fibres
// and age spots sit under the ink, and a pencilled clinician's key maps the
// numbered lobes back to their categories.
//
// Truthful: the AREA of a category's inked region (both wings together) is
// proportional to its aggregated value. The fused field's ownership regions
// are calibrated (multiplicative radius passes against the measured owned
// area), and the residual error measured on the final contours is printed in
// the footer. Zero / negative categories and anything past Top N are named in
// the footer, never silently dropped.
//
// Encoding: xi = lobe category, yi = measure (count when -1), ci / si unused.
// All texture is seeded (artRandom / hashed value noise) — never Math.random.
// =================================================================
import { inkHighlight, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { formatAxisValue } from "../../chartAxes";
import { groupSum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitRect, oddFont, percentLabel, type OddEnv } from "../oddShared";
import {
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  chaikin,
  hashString,
  forceLayout,
  hitPolygon,
  marchingSquares,
  polygonBBox,
  polygonCentroid,
  polygonLabelPoint,
  polygonSignedArea,
  type Pt,
  type Rect,
  fontPx,
  traceRoundRect,
} from "./blobShared";

// ---- Artistic material constants (procedural tints, mixed with theme ink) ----
const PAPER = "#efe6d0";
const PAPER_EDGE = "#d4c29c";
const FIBRE = "#a8946b";
const FOXING = "#b88a4a";
const INK_BASE = "#17120d";
const INK_POOL = "#040302";
const PENCIL = "#5d564d";
/** How strongly the palette color tints each lobe's ink. */
const PALETTE_PULL = 0.55;
/** Share of the blot box the whole blot covers (both wings). */
const FILL_FRAC = 0.36;
/** Metaball reach (in radii) — the field fades smoothly to 0 there. */
const REACH = 2.1;
/** Kernel gain so a lone ball's iso-line (field = 1) sits at its radius. */
const GAIN = 1 / (1 - 1 / (REACH * REACH)) ** 2;

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

type Entry = { label: string; value: number };

type Ball = { x: number; y: number; r: number; cat: number };

export interface InkLobe {
  label: string;
  value: number;
  /** Target inked area (px², both wings). */
  target: number;
  /** Measured contour area (px², both wings, holes subtracted). */
  area: number;
  /** Raw marching-squares loops (outer positive, holes negative signed area). */
  loops: Pt[][];
  /** Label anchor on the right wing (inscribed circle). */
  anchor: Pt & { r: number };
}

export interface InkLayout {
  axis: number;
  box: Rect;
  cell: number;
  unitArea: number;
  union: Pt[][];
  lobes: InkLobe[];
  /** Largest relative |area − target| / target over lobes. */
  maxError: number;
}

// ---- Layout memo (layout is the costly part; paint options reuse it) ---------
const MEMO = new Map<string, InkLayout>();
const MEMO_MAX = 12;

export function drawInkBlot(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Ink blot needs a category column";
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all
    .map(([label, value], i) => ({ label, value, i }))
    .filter((d) => Number.isFinite(d.value) && d.value > 0)
    .sort((a, b) => b.value - a.value || a.i - b.i);
  const nonPositive = all.length - positive.length;
  if (!positive.length) {
    return all.length ? "Nothing to blot: every category is zero or negative" : "Nothing to blot: no category values";
  }
  const cap = artCap(env, env.mini ? 8 : 12);
  const entries: Entry[] = positive.slice(0, cap).map(({ label, value }) => ({ label, value }));
  const hidden = positive.length - entries.length;
  const total = entries.reduce((a, e) => a + e.value, 0);
  if (!(total > 0) || !Number.isFinite(total)) return "Nothing to blot: values are not finite";

  const { ink, mini } = env;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);
  const fs = mini ? 0 : fontPx(oddFont(env, 12), 15);
  const notes: string[] = [];
  if (hidden > 0) notes.push(`${hidden} more not shown (Top ${cap})`);
  if (nonPositive > 0) notes.push(`${nonPositive} zero/negative ${nonPositive === 1 ? "category" : "categories"} left out`);
  const footerH = mini ? 0 : fs + 10 + (notes.length ? fs + 4 : 0);
  const keyShown = !mini && env.opts.legendPosition !== "none";
  const showValues = !mini && env.opts.showDataLabels !== false;
  const rowH = fs + 10;
  // Key card on the right when roomy, else a strip below the card.
  let keyW = keyShown && pw > 440 ? Math.min(270, pw * 0.34) : 0;
  const keyBelow = keyShown && keyW === 0;
  const keyCols = keyBelow ? Math.max(1, Math.min(3, Math.floor(pw / 170))) : 1;
  const belowH = keyBelow ? Math.min(ph * 0.38, (Math.ceil(Math.min(entries.length, 9) / keyCols) + 1.4) * rowH) : 0;
  if (keyBelow) keyW = 0;
  const card: Rect = {
    left: plot.left,
    top: plot.top,
    right: plot.right - (keyW ? keyW + 12 : 0),
    bottom: plot.bottom - footerH - belowH,
  };
  const cw = Math.max(1, card.right - card.left);
  const chh = Math.max(1, card.bottom - card.top);
  // Name callouts need a pencil gutter on the right when the key is hidden.
  const gutter = !mini && !keyShown ? Math.min(180, cw * 0.3) : 0;
  const inset = mini ? 3 : Math.max(10, Math.min(cw, chh) * 0.05);
  const topInset = mini ? 3 : inset + fs * 0.6;
  const box: Rect = {
    left: card.left + inset + gutter * 0.25,
    top: card.top + topInset,
    right: card.right - inset - gutter,
    bottom: card.bottom - inset,
  };
  if (box.right - box.left < 8 || box.bottom - box.top < 8) return "Not enough room to press an ink blot";

  const layout = inkLayout(entries, box, mini);
  const seed = hashString(entries.map((e) => e.label).join("\u0001"));
  const plate = ROMAN[seed % ROMAN.length]!;
  const rnd = artRandom(seed);

  // ---- Colors -------------------------------------------------------------
  const paper = ink.light ? mixColor(PAPER, ink.bg, 0.25) : mixColor(PAPER, ink.bg, 0.86);
  const paperEdge = ink.light ? mixColor(PAPER_EDGE, ink.bg, 0.2) : mixColor(PAPER_EDGE, ink.bg, 0.8);
  const pencil = ink.light ? mixColor(PENCIL, ink.muted, 0.4) : mixColor(PENCIL, ink.muted, 0.75);
  const lobeInk = entries.map((_, i) => {
    const pal = env.colors[i % Math.max(1, env.colors.length)] ?? env.single;
    return ink.light ? mixColor(INK_BASE, pal, PALETTE_PULL) : mixColor(pal, ink.bg, 0.08);
  });
  const dense = (c: string) => (ink.light ? mixColor(c, INK_POOL, 0.5) : mixColor(c, inkHighlight(ink), 0.35));
  const wash = (c: string) => mixColor(c, paper, ink.light ? 0.12 : 0.3);
  const poolInk = ink.light ? mixColor(INK_POOL, ink.text, 0.15) : mixColor(INK_BASE, ink.bg, 0.4);

  // ---- Card ---------------------------------------------------------------
  drawCard(ctx, env, card, paper, paperEdge, layout.axis, rnd, mini);

  // ---- Bleed halo + union underlay (dark veins between lobes) ---------------
  ctx.save();
  if (!mini) {
    ctx.globalAlpha = 0.22 * alpha;
    ctx.strokeStyle = ink.light ? withAlpha(INK_BASE, 0.5) : withAlpha(ink.text, 0.35);
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    traceLoops(ctx, layout.union, mini);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.92 * alpha;
  ctx.fillStyle = poolInk;
  traceLoops(ctx, layout.union, mini);
  ctx.fill("evenodd");
  ctx.restore();

  // ---- Lobes --------------------------------------------------------------
  const summaryFor = (e: InkLobe) => ({
    columns: [fieldName(env, xi), artMeasureTitle(env, yi), "Share"],
    row: [e.label, e.value, percentLabel(e.value / total)] as (string | number)[],
  });
  layout.lobes.forEach((lobe, i) => {
    if (!lobe.loops.length) return;
    const base = lobeInk[i]!;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = mini ? base : wash(base);
    traceLoops(ctx, lobe.loops, mini);
    ctx.fill("evenodd");
    if (!mini) {
      ctx.clip("evenodd");
      paintLobeTexture(ctx, lobe, layout, base, dense(base), paper, alpha, hashString(lobe.label), ink.light);
    } else {
      ctx.globalAlpha = 0.55 * alpha;
      ctx.strokeStyle = dense(base);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
    const rowIndex = firstRowIndex(rows, xi, lobe.label);
    for (const loop of lobe.loops) {
      if (polygonSignedArea(loop) < (mini ? 6 : 24)) continue;
      hitPolygon(env, loop, [[xi, lobe.label]], rowIndex, summaryFor(lobe), mini ? 8 : 6);
    }
  });

  if (mini) return;

  // ---- Spatter: micro droplets flung from the fold (decorative, < 0.5% ink) --
  drawSpatter(ctx, layout, lobeInk.map(dense), alpha, seed);

  // ---- Pencil annotations ----------------------------------------------------
  ctx.save();
  ctx.font = oddFont(env, 11, 500);
  ctx.fillStyle = withAlpha(pencil, 0.85);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(`Plate ${plate}`, card.left + inset * 0.6, card.top + inset * 0.45);
  ctx.textAlign = "right";
  const meta = `n = ${entries.length}`;
  ctx.fillText(meta, card.right - inset * 0.6, card.top + inset * 0.45);
  ctx.restore();

  if (keyShown) drawNumberTags(ctx, env, layout, pencil, paper, fs);
  else drawNameCallouts(ctx, env, layout, pencil, paper, fs, card, inset, showValues, total);

  // ---- Key card ---------------------------------------------------------------
  if (keyShown) {
    const kx = keyBelow ? plot.left : card.right + 12;
    const ky = keyBelow ? card.bottom + 6 : plot.top;
    const kw = keyBelow ? pw : keyW;
    const kh = keyBelow ? belowH - 6 : Math.max(rowH * 3, card.bottom - plot.top);
    drawKeyCard(ctx, env, rows, xi, yi, layout, lobeInk, { x: kx, y: ky, w: kw, h: kh }, keyCols, rowH, fs, plate, showValues, total, paper, paperEdge, pencil, alpha);
  }

  // ---- Footer: what area means + honesty notes ------------------------------------
  ctx.save();
  ctx.font = oddFont(env, 11, 400);
  ctx.fillStyle = ink.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const fit = Number.isFinite(layout.maxError) ? `area fit ±${Math.max(1, Math.round(layout.maxError * 100))}%` : "";
  const caption = [`Ink area (both wings) ∝ ${artMeasureTitle(env, yi)} by ${fieldName(env, xi) || "category"}`, fit]
    .filter(Boolean)
    .join(" · ");
  if (notes.length) ctx.fillText(fitTextEllipsis(ctx, notes.join(" · "), pw), plot.left, plot.bottom - 3);
  ctx.fillText(fitTextEllipsis(ctx, caption, pw), plot.left, plot.bottom - 3 - (notes.length ? fs + 4 : 0));
  ctx.restore();
}

// =================================================================
// Layout: seeded splats → fused metaball field → calibrated ownership contours
// =================================================================

export function inkLayout(entries: Entry[], box: Rect, mini: boolean): InkLayout {
  const key = `${mini ? 1 : 0}|${box.left.toFixed(1)},${box.top.toFixed(1)},${box.right.toFixed(1)},${box.bottom.toFixed(1)}|${entries
    .map((e) => `${e.label}\u0002${e.value}`)
    .join("\u0001")}`;
  const hit = MEMO.get(key);
  if (hit) return hit;
  const out = computeLayout(entries, box, mini);
  if (MEMO.size >= MEMO_MAX) MEMO.delete(MEMO.keys().next().value!);
  MEMO.set(key, out);
  return out;
}

function computeLayout(entries: Entry[], box: Rect, mini: boolean): InkLayout {
  const W = box.right - box.left;
  const H = box.bottom - box.top;
  const n = entries.length;
  const total = entries.reduce((a, e) => a + e.value, 0);
  let unitArea = (FILL_FRAC * W * H) / total;
  const targets = entries.map((e) => e.value * unitArea);
  const cell = mini ? Math.max(2.5, Math.sqrt((W * H) / 2200)) : Math.max(2, Math.sqrt((W * H) / 24000));
  const m = Math.max(2, Math.ceil(W / 2 / cell));
  const axis = box.left + W / 2;
  const ny = Math.max(2, Math.ceil(H / cell) + 1);
  const halfCols = m + 1; // right half incl. axis column
  const S = halfCols * ny;
  const seedAll = hashString(entries.map((e) => e.label).join("\u0001"));

  // ---- Main pools: seeded force packing on the right wing, hugging the fold ----
  // Each pool is tangent to (or across) the fold so it fuses with its mirror;
  // a small gap between pools leaves the negative space a Rorschach plate needs.
  const halfR = targets.map((t) => Math.sqrt(t / 2 / Math.PI));
  const cy = box.top + H / 2;
  const meanR = halfR.reduce((a, b) => a + b, 0) / Math.max(1, n);
  // Seed positions: largest at the heart of the fold, the rest on a half
  // golden spiral (right wing), so big lobes sit centrally like a real plate.
  const nodes = halfR.map((r, k) => {
    const a = -Math.PI / 2 + ((k * 0.618034) % 1) * Math.PI;
    const d = k === 0 ? 0 : meanR * 1.7 * Math.sqrt(k);
    return { r: r * 1.05, x: axis + r * 0.4 + Math.cos(a) * d * 0.9, y: cy + Math.sin(a) * d * 1.2 };
  });
  const pos = forceLayout(nodes, {
    cx: axis,
    cy,
    seed: seedAll,
    iterations: mini ? 60 : 180,
    padding: -meanR * (mini ? 0.3 : 0.22),
    centerStrength: 0.07,
    aspect: { x: 1.8, y: 0.5 },
    bounds: { left: axis - meanR * 0.15, top: -1e6, right: 1e6, bottom: 1e6 },
  });
  const balls: Ball[] = pos.map((p, k) => ({ x: p.x, y: p.y, r: halfR[k]! * 0.8, cat: k }));
  // Fit around the fold: uniform scale about (axis, cy); targets shrink by s² so
  // the area scale stays the same for every lobe.
  let minY = Infinity;
  let maxY = -Infinity;
  let maxX = -Infinity;
  for (const b of balls) {
    const ext = b.r * 1.75;
    minY = Math.min(minY, b.y - ext);
    maxY = Math.max(maxY, b.y + ext);
    maxX = Math.max(maxX, b.x + ext);
  }
  const s = Math.min(1, (H * 0.97) / Math.max(1e-6, maxY - minY), ((W / 2) * 0.97) / Math.max(1e-6, maxX - axis));
  const midY = (minY + maxY) / 2;
  for (const b of balls) {
    b.x = axis + (b.x - axis) * s;
    b.y = cy + (b.y - midY) * s;
    b.r *= s;
  }
  if (s < 1) {
    unitArea *= s * s;
    for (let k = 0; k < n; k++) targets[k] = entries[k]!.value * unitArea;
  }
  // ---- Satellite splashes + stray droplets per category ---------------------
  const mains = balls.slice();
  for (const b of mains) {
    const rnd = artRandom(hashString(entries[b.cat]!.label) ^ (seedAll >>> 3));
    const sats = mini ? 1 : 2 + (rnd() < 0.5 ? 1 : 0);
    for (let q = 0; q < sats; q++) {
      const out = Math.atan2(b.y - cy, Math.max(1, b.x - axis + b.r));
      const a = out + (rnd() - 0.5) * Math.PI * 1.1 + (q % 2 ? 0.5 : -0.5);
      const d = b.r * (0.75 + 0.4 * rnd());
      balls.push({ x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, r: b.r * (0.32 + 0.2 * rnd()), cat: b.cat });
    }
    if (!mini) {
      const drops = 1 + (rnd() < 0.6 ? 1 : 0);
      for (let q = 0; q < drops; q++) {
        const a = (rnd() - 0.5) * Math.PI * 1.2;
        const d = b.r * (1.55 + 0.5 * rnd());
        balls.push({ x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, r: Math.max(0.8, b.r * (0.06 + 0.05 * rnd())), cat: b.cat });
      }
    }
  }
  for (const b of balls) {
    b.x = Math.min(box.right - b.r * 0.5, Math.max(axis, b.x));
    b.y = Math.min(box.bottom - b.r * 0.5, Math.max(box.top + b.r * 0.5, b.y));
  }

  // ---- Edge noise (mirror-symmetric: depends on |x − axis|) -----------------------
  const noise = new Float32Array(S);
  const n1 = valueNoise(seedAll);
  const n2 = valueNoise(seedAll ^ 0x9e3779b9);
  const n3 = valueNoise(seedAll ^ 0x7f4a7c15);
  const f1 = mini ? 0 : 1 / Math.max(10, Math.min(W, H) * 0.06);
  const f2 = f1 * 2.9;
  // Finest octave sits near the grid's Nyquist limit for a frayed, capillary edge.
  const f3 = Math.min(f1 * 8, 1 / (cell * 2.2));
  for (let j = 0; j < ny; j++) {
    const yy = box.top + j * cell;
    for (let c = 0; c < halfCols; c++) {
      const xx = c * cell;
      noise[j * halfCols + c] = mini ? 0 : 0.2 * n1(xx * f1, yy * f1) + 0.11 * n2(xx * f2, yy * f2) + 0.09 * n3(xx * f3, yy * f3);
    }
  }

  // ---- Field accumulation (right half; mirror balls included) ------------------
  const fcat = new Float32Array(n * S);
  const accumulate = () => {
    fcat.fill(0);
    for (const b of balls) {
      if (!(b.r > 0)) continue;
      const R = b.r * REACH;
      const R2 = R * R;
      const off = b.cat * S;
      for (const bx of [b.x, 2 * axis - b.x]) {
        const c0 = Math.max(0, Math.floor((bx - R - axis) / cell));
        const c1 = Math.min(m, Math.ceil((bx + R - axis) / cell));
        const j0 = Math.max(0, Math.floor((b.y - R - box.top) / cell));
        const j1 = Math.min(ny - 1, Math.ceil((b.y + R - box.top) / cell));
        for (let j = j0; j <= j1; j++) {
          const dy = box.top + j * cell - b.y;
          const dy2 = dy * dy;
          if (dy2 >= R2) continue;
          const row = off + j * halfCols;
          for (let c = c0; c <= c1; c++) {
            const dx = axis + c * cell - bx;
            const d2 = dx * dx + dy2;
            if (d2 >= R2) continue;
            const q = 1 - d2 / R2;
            fcat[row + c] += GAIN * q * q;
          }
        }
      }
    }
  };
  const ownedAreas = (): number[] => {
    const area = new Array<number>(n).fill(0);
    const ca = cell * cell;
    for (let s0 = 0; s0 < S; s0++) {
      let F = 0;
      let best = -1;
      let bv = -Infinity;
      for (let k = 0; k < n; k++) {
        const v = fcat[k * S + s0]!;
        F += v;
        if (v > bv) {
          bv = v;
          best = k;
        }
      }
      if (F * (1 + noise[s0]!) < 1 || best < 0) continue;
      area[best] += (s0 % halfCols === 0 ? 0.5 : 1) * ca * 2;
    }
    return area;
  };
  const passes = mini ? 3 : 8;
  for (let p = 0; p < passes; p++) {
    accumulate();
    const own = ownedAreas();
    for (const b of balls) {
      const t = targets[b.cat]!;
      const a = own[b.cat]!;
      const k = a > 0 ? Math.sqrt(t / a) : 1.3;
      b.r *= Math.min(1.3, Math.max(0.75, k));
    }
  }
  accumulate();

  // ---- Per-sample best / second-best + effective total ------------------------------
  const fe = new Float32Array(S);
  const b1 = new Float32Array(S);
  const b2 = new Float32Array(S);
  const i1 = new Int16Array(S);
  for (let s0 = 0; s0 < S; s0++) {
    let F = 0;
    let v1 = -Infinity;
    let v2 = -Infinity;
    let k1 = -1;
    for (let k = 0; k < n; k++) {
      const v = fcat[k * S + s0]!;
      F += v;
      if (v > v1) {
        v2 = v1;
        v1 = v;
        k1 = k;
      } else if (v > v2) v2 = v;
    }
    fe[s0] = F * (1 + noise[s0]!) - 1;
    b1[s0] = v1;
    b2[s0] = n > 1 ? v2 : -1e9;
    i1[s0] = k1;
  }
  const NX = 2 * m + 1;
  const x0 = axis - m * cell;
  const halfIndex = (i: number, j: number) => j * halfCols + Math.abs(i - m);

  // Union contour (whole blot).
  const uni = new Float64Array(NX * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < NX; i++) uni[j * NX + i] = fe[halfIndex(i, j)]!;
  const union = marchingSquares({ nx: NX, ny, x0, y0: box.top, cell, values: uni }, 0).map((c) => c.points);

  // Per-category ownership contours on a bbox sub-grid.
  const lobes: InkLobe[] = entries.map((e, k) => {
    let cMax = -1;
    let jMin = ny;
    let jMax = -1;
    for (let j = 0; j < ny; j++) {
      for (let c = 0; c < halfCols; c++) {
        const s0 = j * halfCols + c;
        if (i1[s0] !== k || fe[s0]! < 0) continue;
        if (c > cMax) cMax = c;
        if (j < jMin) jMin = j;
        if (j > jMax) jMax = j;
      }
    }
    if (cMax < 0) return { label: e.label, value: e.value, target: targets[k]!, area: 0, loops: [], anchor: { x: axis, y: box.top + H / 2, r: 0 } };
    const ia = Math.max(0, m - cMax - 2);
    const ib = Math.min(NX - 1, m + cMax + 2);
    const ja = Math.max(0, jMin - 2);
    const jb = Math.min(ny - 1, jMax + 2);
    const snx = ib - ia + 1;
    const sny = jb - ja + 1;
    const vals = new Float64Array(snx * sny);
    for (let j = ja; j <= jb; j++) {
      for (let i = ia; i <= ib; i++) {
        const s0 = halfIndex(i, j);
        const own = fcat[k * S + s0]!;
        const other = i1[s0] === k ? b2[s0]! : b1[s0]!;
        vals[(j - ja) * snx + (i - ia)] = Math.min(fe[s0]!, own - other);
      }
    }
    const loops = marchingSquares({ nx: snx, ny: sny, x0: x0 + ia * cell, y0: box.top + ja * cell, cell, values: vals }, 0).map((c) => c.points);
    const area = loops.reduce((a, l) => a + polygonSignedArea(l), 0);
    // Anchor: biggest outer loop on the right wing.
    let bestLoop: Pt[] | null = null;
    let bestA = 0;
    for (const l of loops) {
      const a = polygonSignedArea(l);
      if (a <= bestA) continue;
      const c = polygonCentroid(l);
      if (c.x < axis - cell && bestLoop) continue;
      bestA = a;
      bestLoop = l;
    }
    let anchor: Pt & { r: number } = { x: axis, y: box.top + H / 2, r: 0 };
    if (bestLoop) {
      // Label only the right-hand half of a loop that straddles the fold.
      const bb = polygonBBox(bestLoop);
      if (bb.x < axis - cell && bb.x + bb.w > axis + cell) {
        const right = bestLoop.map((p) => ({ x: Math.max(axis, p.x), y: p.y }));
        anchor = polygonLabelPoint(right);
      } else anchor = polygonLabelPoint(bestLoop);
    }
    return { label: e.label, value: e.value, target: targets[k]!, area, loops, anchor };
  });
  let maxError = 0;
  for (const l of lobes) if (l.target > 0) maxError = Math.max(maxError, Math.abs(l.area - l.target) / l.target);
  return { axis, box, cell, unitArea, union, lobes, maxError };
}

/** Smooth 2D value noise in [-1, 1] from an integer seed (hashed lattice). */
function valueNoise(seed: number): (x: number, y: number) => number {
  const h = (i: number, j: number) => {
    let q = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ seed;
    q = Math.imul(q ^ (q >>> 13), 1274126177);
    return ((q ^ (q >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi);
    const b = h(xi + 1, yi);
    const c = h(xi, yi + 1);
    const d = h(xi + 1, yi + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  };
}

// =================================================================
// Painting
// =================================================================

function traceLoops(ctx: CanvasRenderingContext2D, loops: Pt[][], mini: boolean): void {
  ctx.beginPath();
  for (const raw of loops) {
    const pts = mini || raw.length < 8 ? raw : chaikin(raw, 1);
    if (pts.length < 3) continue;
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
    ctx.closePath();
  }
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  card: Rect,
  paper: string,
  paperEdge: string,
  axis: number,
  rnd: () => number,
  mini: boolean,
): void {
  const { ink } = env;
  const w = card.right - card.left;
  const h = card.bottom - card.top;
  const rad = mini ? 3 : Math.min(10, Math.min(w, h) * 0.03);
  ctx.save();
  if (!mini) {
    ctx.shadowColor = withAlpha(ink.light ? ink.text : "#000000", ink.light ? 0.18 : 0.5);
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
  }
  const g = ctx.createRadialGradient(card.left + w * 0.45, card.top + h * 0.4, Math.min(w, h) * 0.1, card.left + w / 2, card.top + h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, mixColor(paper, inkHighlight(ink), ink.light ? 0.25 : 0.04));
  g.addColorStop(0.7, paper);
  g.addColorStop(1, paperEdge);
  ctx.fillStyle = g;
  ctx.beginPath();
  traceRoundRect(ctx, card.left, card.top, w, h, rad);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = withAlpha(mixColor(paperEdge, ink.text, 0.25), 0.6);
  ctx.lineWidth = 1;
  ctx.beginPath();
  traceRoundRect(ctx, card.left + 0.5, card.top + 0.5, w - 1, h - 1, rad);
  ctx.stroke();
  if (mini) {
    ctx.restore();
    return;
  }
  ctx.beginPath();
  traceRoundRect(ctx, card.left, card.top, w, h, rad);
  ctx.clip();
  // Foxing (age spots).
  const spots = Math.round((w * h) / 26000) + 2;
  for (let i = 0; i < spots; i++) {
    const x = card.left + rnd() * w;
    const y = card.top + rnd() * h;
    const r = 4 + rnd() * Math.min(w, h) * 0.05;
    const sg = ctx.createRadialGradient(x, y, 0, x, y, r);
    sg.addColorStop(0, withAlpha(FOXING, ink.light ? 0.12 : 0.07));
    sg.addColorStop(1, withAlpha(FOXING, 0));
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Paper fibres: short wandering strokes.
  const fibres = Math.min(420, Math.round((w * h) / 650));
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = withAlpha(ink.light ? FIBRE : mixColor(FIBRE, ink.text, 0.3), ink.light ? 0.2 : 0.12);
  ctx.beginPath();
  for (let i = 0; i < fibres; i++) {
    const x = card.left + rnd() * w;
    const y = card.top + rnd() * h;
    const a = rnd() * Math.PI * 2;
    const len = 4 + rnd() * 10;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(a + 0.6) * len * 0.5,
      y + Math.sin(a + 0.6) * len * 0.5,
      x + Math.cos(a) * len,
      y + Math.sin(a) * len,
    );
  }
  ctx.stroke();
  // Fold crease: a shadowed valley with a lit lip.
  const fg = ctx.createLinearGradient(axis - 7, 0, axis + 7, 0);
  fg.addColorStop(0, withAlpha(paper, 0));
  fg.addColorStop(0.45, withAlpha(ink.light ? ink.text : "#000000", ink.light ? 0.07 : 0.14));
  fg.addColorStop(0.55, withAlpha(inkHighlight(ink), ink.light ? 0.5 : 0.04));
  fg.addColorStop(1, withAlpha(paper, 0));
  ctx.fillStyle = fg;
  ctx.fillRect(axis - 7, card.top, 14, h);
  ctx.restore();
}

function paintLobeTexture(
  ctx: CanvasRenderingContext2D,
  lobe: InkLobe,
  layout: InkLayout,
  base: string,
  pool: string,
  paper: string,
  alpha: number,
  seed: number,
  light: boolean,
): void {
  const rnd = artRandom(seed);
  const axis = layout.axis;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of lobe.loops) {
    const bb = polygonBBox(l);
    x0 = Math.min(x0, bb.x);
    y0 = Math.min(y0, bb.y);
    x1 = Math.max(x1, bb.x + bb.w);
    y1 = Math.max(y1, bb.y + bb.h);
  }
  const span = Math.max(4, Math.min(x1 - x0, y1 - y0));
  const scale = Math.sqrt(Math.max(1, lobe.area));
  // Mottled density: mirrored blooms of denser ink and paler lifts.
  const blooms = Math.min(18, 3 + Math.round(scale / 14));
  for (let i = 0; i < blooms; i++) {
    const dx = Math.abs((x1 - x0) / 2) * rnd();
    const y = y0 + rnd() * (y1 - y0);
    const r = span * (0.12 + 0.3 * rnd());
    const lift = rnd() < 0.35;
    const col = lift ? mixColor(base, paper, 0.55) : pool;
    const a = (lift ? 0.22 : 0.32) * alpha;
    for (const x of [axis + dx + Math.max(0, x0 - axis), axis - dx - Math.max(0, x0 - axis)]) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, withAlpha(col, a));
      g.addColorStop(1, withAlpha(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  // Press streaks: where a lobe meets the fold, the press drags ink outward.
  if (x0 < axis + layout.cell * 2) {
    const reach = Math.max(4, x1 - axis);
    const streaks = Math.min(28, 4 + Math.round((y1 - y0) / 7));
    ctx.lineCap = "round";
    for (let i = 0; i < streaks; i++) {
      const y = y0 + (0.1 + 0.8 * rnd()) * (y1 - y0);
      const len = reach * (0.12 + 0.35 * rnd());
      const tilt = (rnd() - 0.5) * len * 0.35;
      ctx.globalAlpha = (0.1 + 0.16 * rnd()) * alpha;
      ctx.strokeStyle = rnd() < 0.3 ? mixColor(base, paper, 0.5) : pool;
      ctx.lineWidth = 0.5 + rnd() * 1.4;
      ctx.beginPath();
      for (const sgn of [1, -1]) {
        ctx.moveTo(axis, y);
        ctx.quadraticCurveTo(axis + sgn * len * 0.55, y + tilt * 0.2, axis + sgn * len, y + tilt);
      }
      ctx.stroke();
    }
  }
  // Rim pooling: wide → narrow strokes clipped inside, so ink densifies at the edge.
  ctx.lineJoin = "round";
  const rim = Math.max(2, Math.min(10, scale * 0.08));
  // Geometric widths with small alphas stack into a smooth darkening toward the rim.
  const passes: [number, number][] = [];
  for (let k = 0, lw = rim * 2.6; k < 7; k++, lw *= 0.62) passes.push([Math.max(0.8, lw), 0.07 + k * 0.035]);
  passes.push([0.9, 0.75]);
  for (const [lw, a] of passes) {
    ctx.globalAlpha = a * alpha;
    ctx.strokeStyle = pool;
    ctx.lineWidth = lw;
    traceLoops(ctx, lobe.loops, false);
    ctx.stroke();
  }
  // Wet sheen: a soft highlight from the upper left.
  const hx = x0 + (x1 - x0) * 0.3;
  const hy = y0 + (y1 - y0) * 0.25;
  const hr = span * 0.6;
  const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
  hg.addColorStop(0, withAlpha(paper, light ? 0.22 : 0.1));
  hg.addColorStop(1, withAlpha(paper, 0));
  ctx.globalAlpha = alpha;
  ctx.fillStyle = hg;
  ctx.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
  // Paper tooth showing through: pale specks.
  const specks = Math.min(80, Math.round(lobe.area / 260));
  ctx.fillStyle = withAlpha(paper, 0.45);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let i = 0; i < specks; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const y = y0 + rnd() * (y1 - y0);
    const r = 0.4 + rnd() * 0.8;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  // Pigment granulation: dark grains settle in the paper tooth.
  const grains = Math.min(160, Math.round(lobe.area / 120));
  ctx.fillStyle = withAlpha(pool, 0.35);
  ctx.beginPath();
  for (let i = 0; i < grains; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const y = y0 + rnd() * (y1 - y0);
    const r = 0.3 + rnd() * 0.6;
    for (const xx of [x, 2 * axis - x]) {
      ctx.moveTo(xx + r, y);
      ctx.arc(xx, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawSpatter(ctx: CanvasRenderingContext2D, layout: InkLayout, cols: string[], alpha: number, seed: number): void {
  const rnd = artRandom(seed ^ 0x51ed27);
  const { axis } = layout;
  ctx.save();
  layout.lobes.forEach((lobe, i) => {
    const outer = lobe.loops.filter((l) => polygonSignedArea(l) > 30);
    if (!outer.length) return;
    ctx.fillStyle = cols[i]!;
    ctx.globalAlpha = 0.7 * alpha;
    ctx.beginPath();
    const count = Math.min(14, 3 + Math.round(Math.sqrt(lobe.area) / 12));
    for (let q = 0; q < count; q++) {
      const loop = outer[Math.floor(rnd() * outer.length)]!;
      const p = loop[Math.floor(rnd() * loop.length)]!;
      if (p.x < axis) continue;
      const c = polygonCentroid(loop);
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const d = Math.hypot(dx, dy) || 1;
      const out = 2 + rnd() * 9;
      const x = p.x + (dx / d) * out;
      const y = p.y + (dy / d) * out;
      const r = 0.35 + rnd() * 1.05;
      for (const xx of [x, 2 * axis - x]) {
        ctx.moveTo(xx + r, y);
        ctx.arc(xx, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  });
  ctx.restore();
}

function drawNumberTags(ctx: CanvasRenderingContext2D, env: OddEnv, layout: InkLayout, pencil: string, paper: string, fs: number): void {
  const dr = Math.max(7, fs * 0.62);
  ctx.save();
  ctx.font = oddFont(env, 11, 700);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const placed: Pt[] = [];
  layout.lobes.forEach((lobe, i) => {
    if (!lobe.loops.length) return;
    const a = lobe.anchor;
    let x = a.x;
    let y = a.y;
    let leader = false;
    if (a.r < dr + 1) {
      // Too small: pencil the number just outside, with a short leader.
      x = Math.min(layout.box.right + dr, a.x + a.r + dr + 8);
      y = a.y - dr * 0.4;
      leader = true;
    }
    for (const p of placed) {
      if (Math.hypot(p.x - x, p.y - y) < dr * 2.1) {
        y = p.y + dr * 2.2;
        leader = true;
      }
    }
    placed.push({ x, y });
    if (leader) {
      ctx.strokeStyle = withAlpha(pencil, 0.6);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.fillStyle = withAlpha(paper, 0.88);
    ctx.strokeStyle = withAlpha(pencil, 0.85);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, dr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pencil;
    ctx.fillText(String(i + 1), x, y + 0.5);
  });
  ctx.restore();
}

/** Legend hidden: name every lobe with pencilled callouts in the right gutter. */
function drawNameCallouts(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  layout: InkLayout,
  pencil: string,
  paper: string,
  fs: number,
  card: Rect,
  inset: number,
  showValues: boolean,
  total: number,
): void {
  const lobes = layout.lobes.map((l, i) => ({ l, i })).filter((d) => d.l.loops.length);
  if (!lobes.length) return;
  const th = fs + 6;
  const gx = layout.box.right + 10;
  const gw = Math.max(30, card.right - inset * 0.5 - gx);
  // Sort by anchor y, then relax so tags don't overlap.
  const order = lobes.slice().sort((a, b) => a.l.anchor.y - b.l.anchor.y);
  const ys = order.map((d) => d.l.anchor.y);
  const top = card.top + inset + th / 2;
  const bottom = card.bottom - inset - th / 2;
  const maxTags = Math.max(1, Math.floor((bottom - top) / (th + 2)) + 1);
  const gap = Math.min(th + 3, (bottom - top) / Math.max(1, Math.min(order.length, maxTags) - 1 || 1));
  for (let k = 0; k < ys.length; k++) ys[k] = Math.max(ys[k]!, k ? ys[k - 1]! + gap : top);
  for (let k = ys.length - 1; k >= 0; k--) ys[k] = Math.min(ys[k]!, k < ys.length - 1 ? ys[k + 1]! - gap : bottom);
  ctx.save();
  ctx.font = oddFont(env, 12, 600);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  order.forEach((d, k) => {
    if (k >= maxTags) return;
    const y = ys[k]!;
    const a = d.l.anchor;
    const val = showValues ? ` · ${formatAxisValue(d.l.value)} (${percentLabel(d.l.value / total)})` : "";
    const txt = `${d.i + 1}  ${fitTextEllipsis(ctx, d.l.label, Math.max(20, gw - 12 - ctx.measureText(`${d.i + 1}  ${val}`).width))}${val}`;
    const tw = Math.min(gw, ctx.measureText(txt).width + 12);
    ctx.strokeStyle = withAlpha(pencil, 0.55);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.bezierCurveTo((a.x + gx) / 2, a.y, (a.x + gx) / 2, y, gx, y);
    ctx.stroke();
    ctx.fillStyle = pencil;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = withAlpha(paper, 0.9);
    ctx.strokeStyle = withAlpha(pencil, 0.5);
    ctx.beginPath();
    traceRoundRect(ctx, gx, y - th / 2, tw, th, th / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = env.ink.light ? mixColor(pencil, env.ink.text, 0.5) : env.ink.text;
    ctx.fillText(txt, gx + 6, y + 0.5);
  });
  if (order.length > maxTags) {
    ctx.font = oddFont(env, 11, 400);
    ctx.fillStyle = withAlpha(pencil, 0.8);
    ctx.fillText(`+${order.length - maxTags} unlabeled`, gx, bottom + th * 0.2);
  }
  ctx.restore();
}

function drawKeyCard(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  rows: unknown[][],
  xi: number,
  yi: number,
  layout: InkLayout,
  lobeInk: string[],
  r: { x: number; y: number; w: number; h: number },
  cols: number,
  rowH: number,
  fs: number,
  plate: string,
  showValues: boolean,
  total: number,
  paper: string,
  paperEdge: string,
  pencil: string,
  alpha: number,
): void {
  const { ink } = env;
  ctx.save();
  ctx.fillStyle = mixColor(paper, ink.bg, ink.light ? 0.35 : 0.2);
  ctx.strokeStyle = withAlpha(mixColor(paperEdge, ink.text, 0.25), 0.55);
  ctx.lineWidth = 1;
  ctx.beginPath();
  traceRoundRect(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 6);
  ctx.fill();
  ctx.stroke();
  // Ruled lines like an index card.
  ctx.strokeStyle = withAlpha(inkTint(ink, 0.5), 0.12);
  ctx.beginPath();
  for (let y = r.y + rowH * 1.4 + rowH; y < r.y + r.h - 4; y += rowH) {
    ctx.moveTo(r.x + 6, Math.round(y) + 0.5);
    ctx.lineTo(r.x + r.w - 6, Math.round(y) + 0.5);
  }
  ctx.stroke();
  ctx.font = oddFont(env, 11, 700);
  ctx.fillStyle = withAlpha(pencil, 0.95);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const head = `Plate ${plate} · key`;
  ctx.fillText(fitTextEllipsis(ctx, head, r.w - 16), r.x + 8, r.y + rowH * 0.7);
  const y0 = r.y + rowH * 1.4;
  const reserve = layout.unitArea > 0 && cols === 1 ? 2.4 : 0; // scale drop rows (side card)
  const maxRows = Math.max(1, Math.floor((r.h - rowH * (1.4 + reserve)) / rowH));
  const colW = (r.w - 8) / cols;
  const capacity = maxRows * cols;
  const list = layout.lobes.length > capacity ? layout.lobes.slice(0, capacity - 1) : layout.lobes;
  list.forEach((lobe, i) => {
    const col = Math.floor(i / maxRows);
    const row = i % maxRows;
    const x = r.x + 6 + col * colW;
    const y = y0 + row * rowH + rowH / 2;
    const nr = Math.max(6, fs * 0.5);
    ctx.strokeStyle = withAlpha(pencil, 0.8);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(x + nr, y, nr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = oddFont(env, 10, 700);
    ctx.fillStyle = pencil;
    ctx.textAlign = "center";
    ctx.fillText(String(i + 1), x + nr, y + 0.5);
    // Ink-drop swatch (seeded wobbly drop).
    const sx = x + nr * 2 + 10;
    const rr = Math.max(4, fs * 0.38);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = lobeInk[i]!;
    ctx.beginPath();
    const rnd = artRandom(hashString(lobe.label));
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const rk = rr * (0.85 + 0.25 * rnd());
      if (k === 0) ctx.moveTo(sx + Math.cos(a) * rk, y + Math.sin(a) * rk);
      else ctx.lineTo(sx + Math.cos(a) * rk, y + Math.sin(a) * rk);
    }
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    const valTxt = showValues ? `${formatAxisValue(lobe.value)} · ${percentLabel(lobe.value / total)}` : "";
    ctx.font = oddFont(env, 12, 400);
    const vw = valTxt ? ctx.measureText(valTxt).width : 0;
    if (valTxt) {
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "right";
      ctx.fillText(valTxt, x + colW - 8, y);
    }
    ctx.font = oddFont(env, 12, 600);
    ctx.fillStyle = ink.text;
    ctx.textAlign = "left";
    const lx = sx + rr + 6;
    ctx.fillText(fitTextEllipsis(ctx, lobe.label, Math.max(10, x + colW - 8 - vw - (vw ? 8 : 0) - lx)), lx, y);
    hitRect(env, x, y - rowH / 2, colW - 4, rowH, [[xi, lobe.label]], firstRowIndex(rows, xi, lobe.label), {
      columns: [fieldName(env, xi), artMeasureTitle(env, yi), "Share"],
      row: [lobe.label, lobe.value, percentLabel(lobe.value / total)],
    });
  });
  if (list.length < layout.lobes.length) {
    const i = list.length;
    const col = Math.floor(i / maxRows);
    const row = i % maxRows;
    ctx.font = oddFont(env, 11, 400);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.fillText(`+${layout.lobes.length - list.length} more lobes`, r.x + 10 + col * colW, y0 + row * rowH + rowH / 2);
  }
  // Scale drop: a disc whose area equals a round value, so lobes can be read.
  if (reserve > 0) {
    const maxR = Math.min(rowH * 0.9, r.w * 0.12);
    const maxVal = (Math.PI * maxR * maxR) / layout.unitArea;
    const nice = niceBelow(maxVal);
    const dr = Math.sqrt((nice * layout.unitArea) / Math.PI);
    if (nice > 0 && dr >= 1.5 && Number.isFinite(dr)) {
      const used = Math.min(list.length + (list.length < layout.lobes.length ? 1 : 0), maxRows);
      const cyD = Math.min(r.y + r.h - rowH * 1.2, y0 + used * rowH + rowH * 1.1);
      const cxD = r.x + 10 + maxR;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ink.light ? INK_BASE : mixColor(INK_BASE, ink.text, 0.7);
      ctx.beginPath();
      ctx.arc(cxD, cyD, dr, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = oddFont(env, 11, 400);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "left";
      ctx.fillText(fitTextEllipsis(ctx, `= ${formatAxisValue(nice)} of ink`, r.w - maxR * 2 - 24), cxD + maxR + 8, cyD);
    }
  }
  ctx.restore();
}

function niceBelow(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [5, 2, 1]) if (m * p <= v) return m * p;
  return p;
}

