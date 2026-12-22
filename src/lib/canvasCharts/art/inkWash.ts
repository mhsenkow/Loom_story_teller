// =================================================================
// Loom — Ink wash (art chart): a sumi-e brush painting of a line / area chart
// =================================================================
// Encoding: xi = time / ordered column, yi = measure (mean by default),
// ci = optional series category (each series is a different ink dilution),
// si unused.
//
// Truthfulness: the brush stroke's CENTER LINE is the series (monotone cubic
// through every point, so no invented peaks or dips); stroke width only
// carries the painterly pressure. The diluted wash fills from the line to the
// zero line, so below-zero values wash upward and the caption says so. Every
// point gets an ink-drop hit with an X / value readout.
//
// All texture (paper fibres, bristle gaps, bleed, granulation, seal speckle)
// comes from `artRandom` seeds so repaints are pixel-stable.
// =================================================================
import { aggregateAxisTitle, formatAxisValue, niceZeroScale } from "../../chartAxes";
import { categoryIndex, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { toNum } from "../../oddChartsRec";
import type { YAggregateOption } from "../../recs/types";
import {
  basePlot,
  drawOrderedXAxis,
  drawPanelLegend,
  fieldName,
  hitCircle,
  oddFont,
  orderedKeys,
  type OddEnv,
} from "../oddShared";
import { artRandom, hashString } from "./artShared";

// ---- Material tints (artistic base colors, mixed with theme ink) ----------
/** Warm rice-paper tone mixed into the theme background. */
const PAPER_WARM = "#efe6d2";
/** Carbon sumi ink (light themes). */
const SUMI_BLACK = "#16130f";
/** Pale silver ink used on dark paper (dark themes). */
const MOON_INK = "#dfe4ea";
/** Vermilion cinnabar seal paste. */
const HANKO_VERMILION = "#c8341f";

/** Most series painted before the rest are folded into a "+N more" note. */
const MAX_SERIES = 6;

type Pt = { x: number; y: number };
type SeriesPoint = { key: string; pos: number; value: number; row: number | undefined };
type Series = { label: string; color: string; points: SeriesPoint[]; dil: number };

export function drawInkWash(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Ink wash needs an order column and a numeric value";
  const { mini, ink } = env;
  const useCi = ci >= 0 && ci !== xi && ci !== yi ? ci : -1;
  const maxKeys = mini ? 80 : 240;
  const model = orderedKeys(rows, xi, maxKeys, true);
  const how: YAggregateOption = env.opts.yAggregate ?? "mean";

  // ---- Aggregate per (series, x key) -----------------------------------
  const catIdx = categoryIndex(rows, useCi);
  const allSeries = useCi >= 0 ? [...catIdx.keys()] : [""];
  const shown = allSeries.slice(0, MAX_SERIES);
  const shownSet = new Set(shown);
  const buckets = new Map<string, Map<string, { vs: number[]; row: number }>>();
  rows.forEach((r, ri) => {
    const k = model.keyOf(r);
    const v = toNum(r[yi]);
    if (!k || !Number.isFinite(v)) return;
    const s = useCi >= 0 ? String(r[useCi]) : "";
    if (!shownSet.has(s)) return;
    let m = buckets.get(s);
    if (!m) buckets.set(s, (m = new Map()));
    const b = m.get(k);
    if (b) b.vs.push(v);
    else m.set(k, { vs: [v], row: ri });
  });

  const paper = mixColor(ink.bg, PAPER_WARM, ink.light ? 0.45 : 0.07);
  const sumi = ink.light ? mixColor(ink.text, SUMI_BLACK, 0.75) : mixColor(ink.text, MOON_INK, 0.35);
  const series: Series[] = [];
  shown.forEach((label) => {
    const m = buckets.get(label);
    if (!m) return;
    const points: SeriesPoint[] = [];
    model.keys.forEach((key, i) => {
      const b = m.get(key);
      if (!b) return;
      const value = aggregate(b.vs, how);
      if (Number.isFinite(value)) points.push({ key, pos: model.pos[i]!, value, row: b.row });
    });
    if (!points.length) return;
    const pal = useCi >= 0 ? env.colors[(catIdx.get(label) ?? 0) % env.colors.length]! : env.single;
    series.push({ label, color: mixColor(sumi, pal, useCi >= 0 ? 0.5 : 0.14), points, dil: 0 });
  });
  if (!series.length) return "No numeric values to draw";
  series.forEach((s, j) => {
    s.dil = series.length > 1 ? (j / (series.length - 1)) * 0.5 : 0;
  });

  // ---- Layout -----------------------------------------------------------
  const base = basePlot(env);
  const capH = mini ? 0 : 30;
  const plot = {
    left: base.left + (mini ? 2 : 6),
    top: base.top + capH + (mini ? 4 : 0),
    right: base.right - (mini ? 2 : 6),
    bottom: base.bottom - (mini ? 2 : 4),
  };
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) for (const p of s.points) {
    lo = Math.min(lo, p.value);
    hi = Math.max(hi, p.value);
  }
  const scale = niceZeroScale(lo, hi, mini ? 3 : Math.max(3, Math.min(6, Math.floor(ph / 55))));
  const span = scale.max - scale.min || 1;
  const yOf = (v: number) => plot.bottom - ((v - scale.min) / span) * ph;
  const xOf = (pos: number) => plot.left + pos * pw;
  const y0 = clamp(yOf(0), plot.top, plot.bottom);

  // ---- Rice paper -------------------------------------------------------
  drawPaper(ctx, env, paper, sumi);

  const a = clamp(env.alpha, 0.05, 1);
  const seedBase = hashString(`${fieldName(env, xi)}|${fieldName(env, yi)}|${series.length}`);

  // ---- Axes as brush marks (behind the paint) ---------------------------
  if (!mini) {
    ctx.globalAlpha = 1;
    for (const t of scale.ticks) {
      const ty = yOf(t);
      if (!Number.isFinite(ty)) continue;
      ctx.strokeStyle = withAlpha(sumi, 0.06);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plot.left, ty);
      ctx.lineTo(plot.right, ty);
      ctx.stroke();
      brushDash(ctx, plot.left - 12, ty, 9, 2.2, withAlpha(sumi, 0.7));
    }
    // Spine: one dry vertical stroke
    brushLine(ctx, [{ x: plot.left - 4, y: plot.top - 4 }, { x: plot.left - 4, y: plot.bottom }], 3.2, withAlpha(sumi, 0.55), paper, artRandom(seedBase ^ 0x51), false);
    ctx.font = oddFont(env, 11);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of scale.ticks) {
      const ty = yOf(t);
      if (Number.isFinite(ty)) ctx.fillText(formatAxisValue(t, scale.step), plot.left - 16, ty);
    }
    drawOrderedXAxis(ctx, env, model, plot);
  }
  // Zero line: a long horizontal stroke in dilute ink
  brushLine(
    ctx,
    [{ x: plot.left - (mini ? 0 : 4), y: y0 }, { x: plot.right, y: y0 }],
    mini ? 1.1 : 2,
    withAlpha(sumi, mini ? 0.35 : 0.45),
    paper,
    artRandom(seedBase ^ 0x77),
    false,
  );

  // ---- Paint each series: wash first (all), then strokes on top ---------
  const curves = series.map((s) => sampleMonotone(s.points.map((p) => ({ x: xOf(p.pos), y: yOf(p.value) })), mini ? 4 : 3));
  // Paint palest dilutions first so the darkest ink lands last.
  const order = series.map((_, j) => j).reverse();
  for (const j of order) {
    const s = series[j]!;
    const rand = artRandom(seedBase + j * 7919);
    drawWash(ctx, curves[j]!, y0, s.color, (1 - s.dil * 0.8) * a, rand, mini, plot);
  }
  const baseW = mini ? 2 : clamp(pw / 70, 4, 9);
  for (const j of order) {
    const s = series[j]!;
    const rand = artRandom(seedBase + j * 104729 + 3);
    const lineInk = mixColor(s.color, paper, s.dil * 0.55);
    ctx.globalAlpha = a;
    brushLine(ctx, curves[j]!, baseW * (1 - s.dil * 0.4), lineInk, paper, rand, true);
    ctx.globalAlpha = 1;
  }

  // ---- Ink drops at data points + hits ----------------------------------
  const nTotal = series.reduce((n, s) => n + s.points.length, 0);
  const drawDrops = nTotal <= (mini ? 24 : 60);
  const xName = fieldName(env, xi);
  const yTitle = aggregateAxisTitle(how, fieldName(env, yi) || null);
  const cName = fieldName(env, useCi);
  series.forEach((s, j) => {
    const rand = artRandom(seedBase ^ (j * 31 + 11));
    const step = s.points.length > 1 ? pw / s.points.length : pw;
    const hr = clamp(step / 2, 4, 10);
    s.points.forEach((p) => {
      const x = xOf(p.pos);
      const y = yOf(p.value);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (drawDrops || s.points.length === 1) {
        const r = (s.points.length === 1 ? baseW * 1.6 : mini ? 1.2 : 2.2) * (0.85 + rand() * 0.3);
        ctx.globalAlpha = a;
        ctx.fillStyle = mixColor(s.color, paper, s.dil * 0.4);
        inkBlot(ctx, x, y, r, rand);
        ctx.globalAlpha = 1;
      }
      const match: [number, string][] = [[xi, p.key]];
      if (useCi >= 0) match.push([useCi, s.label]);
      hitCircle(env, x, y, hr, match, p.row, {
        columns: useCi >= 0 ? [xName, cName, yTitle] : [xName, yTitle],
        row: useCi >= 0 ? [p.key, s.label, p.value] : [p.key, p.value],
      });
    });
  });

  // ---- Value annotations -------------------------------------------------
  if (!mini) {
    ctx.font = oddFont(env, 11, 600);
    ctx.textBaseline = "bottom";
    const labelAll = env.opts.showDataLabels && nTotal <= 40;
    series.forEach((s, j) => {
      let peak = s.points[0]!;
      for (const p of s.points) if (p.value > peak.value) peak = p;
      const pts = labelAll ? s.points : j === 0 ? [peak] : [];
      for (const p of pts) {
        const text = formatAxisValue(p.value);
        const x = clamp(xOf(p.pos), plot.left + 20, plot.right - 20);
        const y = Math.max(plot.top + 14, yOf(p.value) - baseW - 4);
        ctx.textAlign = "center";
        ctx.fillStyle = withAlpha(paper, 0.85);
        const tw = ctx.measureText(text).width;
        ctx.fillRect(x - tw / 2 - 3, y - 15, tw + 6, 15);
        ctx.fillStyle = ink.text;
        ctx.fillText(text, x, y);
      }
    });
  }

  // ---- Hanko seal + caption -----------------------------------------------
  const sealChar = (fieldName(env, yi).trim()[0] ?? "").toUpperCase();
  if (mini) {
    const sz = 11;
    drawHanko(ctx, env, base.right - sz - 1, base.top + 1, sz, "", paper, artRandom(seedBase ^ 0x4a4));
  } else {
    const sz = 26;
    drawHanko(ctx, env, base.left, base.top, sz, sealChar, paper, artRandom(seedBase ^ 0x4a4));
    const notes: string[] = [];
    if (lo < 0) notes.push("below-zero values wash up to the zero line");
    const hidden = allSeries.length - shown.length;
    if (hidden > 0) notes.push(`+${hidden} more series not shown`);
    const distinct = new Set(rows.map((r) => String(r[xi]))).size;
    if (distinct > model.keys.length && model.keys.length > 0) {
      notes.push(model.kind === "band" ? `showing ${model.keys.length} of ${distinct} points` : `grouped into ${model.keys.length} ranges`);
    }
    const capX = base.left + sz + 10;
    const maxW = Math.max(20, base.right - capX - (useCi >= 0 && env.opts.legendPosition !== "none" ? 150 : 0));
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = ink.text;
    ctx.font = oddFont(env, 12, 600);
    const title = fitTextEllipsis(ctx, yTitle, maxW);
    ctx.fillText(title, capX, base.top + sz / 2 - (notes.length ? 6 : 0));
    if (notes.length) {
      ctx.fillStyle = ink.muted;
      ctx.font = oddFont(env, 10);
      const n = notes.join(" · ");
      ctx.fillText(fitTextEllipsis(ctx, n.charAt(0).toUpperCase() + n.slice(1), maxW), capX, base.top + sz / 2 + 10);
    }
  }

  // ---- Legend (series = ink dilutions) ------------------------------------
  if (useCi >= 0) {
    drawPanelLegend(
      ctx,
      env,
      series.map((s) => ({ label: s.label, color: mixColor(s.color, paper, s.dil * 0.55) })),
      cName,
      basePlot(env),
      "top-right",
    );
  }
}

// =================================================================
// Painting primitives
// =================================================================

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

function aggregate(vs: number[], how: YAggregateOption): number {
  if (how === "count") return vs.length;
  if (how === "sum") return vs.reduce((a, b) => a + b, 0);
  // reduce, not spread: Math.min(...vs) throws RangeError on very large groups.
  if (how === "min") return vs.reduce((a, b) => (b < a ? b : a), Infinity);
  if (how === "max") return vs.reduce((a, b) => (b > a ? b : a), -Infinity);
  if (how === "median") {
    const s = [...vs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  }
  return vs.reduce((a, b) => a + b, 0) / vs.length;
}

/** Smooth 1-D value noise in [0, 1] over t in [0, 1]. */
function noise1d(rand: () => number, knots = 24): (t: number) => number {
  const v = Array.from({ length: knots + 1 }, () => rand());
  return (t: number) => {
    const f = clamp(t, 0, 1) * knots;
    const i = Math.min(knots - 1, Math.floor(f));
    const u = f - i;
    const s = u * u * (3 - 2 * u);
    return v[i]! * (1 - s) + v[i + 1]! * s;
  };
}

/**
 * Monotone cubic (Fritsch–Carlson) samples through the points, so the stroke
 * never overshoots a real value. Points must be in ascending x.
 */
function sampleMonotone(pts: Pt[], stepPx: number): Pt[] {
  const n = pts.length;
  if (n < 2) return pts.slice();
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = pts[i + 1]!.x - pts[i]!.x;
    dx.push(d);
    m.push(d > 0 ? (pts[i + 1]!.y - pts[i]!.y) / d : 0);
  }
  const t: number[] = [m[0]!];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
  t.push(m[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i]! / m[i]!;
    const b = t[i + 1]! / m[i]!;
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      t[i] = k * a * m[i]!;
      t[i + 1] = k * b * m[i]!;
    }
  }
  const budget = Math.max(1, Math.floor(900 / (n - 1)));
  const out: Pt[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const d = dx[i]!;
    const steps = Math.max(1, Math.min(budget, Math.ceil(d / stepPx)));
    for (let s = 0; s < steps; s++) {
      const u = s / steps;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const h11 = u ** 3 - u ** 2;
      out.push({ x: p0.x + u * d, y: h00 * p0.y + h10 * d * t[i]! + h01 * p1.y + h11 * d * t[i + 1]! });
    }
  }
  out.push(pts[n - 1]!);
  return out;
}

/** Normals + cumulative arc length for a polyline. */
function frames(pts: Pt[]): { nx: number[]; ny: number[]; s: number[]; len: number } {
  const nx: number[] = [];
  const ny: number[] = [];
  const s: number[] = [0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    nx.push(-dy / l);
    ny.push(dx / l);
    if (i > 0) s.push(s[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  }
  return { nx, ny, s, len: s[s.length - 1] || 1 };
}

/**
 * Pressure-varying brush stroke: loaded tip that presses in, then thins and
 * dries toward the end, with paper-colored bristle gaps that widen as the
 * brush runs dry. `pressure` false = an even, quiet axis stroke.
 */
function brushLine(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  width: number,
  color: string,
  paper: string,
  rand: () => number,
  pressure: boolean,
): void {
  if (pts.length < 2 || !(width > 0)) return;
  const { nx, ny, s, len } = frames(pts);
  const wob = noise1d(rand, 18);
  const half: number[] = pts.map((_, i) => {
    const t = s[i]! / len;
    let p: number;
    if (pressure) {
      const attack = Math.min(1, 0.35 + t / 0.05);
      const lift = t > 0.96 ? Math.max(0.2, (1 - t) / 0.04) : 1;
      p = attack * (1 - 0.55 * t) * lift * (0.82 + 0.36 * wob(t));
    } else {
      p = (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1))) * (0.85 + 0.3 * wob(t));
    }
    return Math.max(0.3, (width / 2) * p);
  });
  // Body
  ctx.fillStyle = color;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = p.x + nx[i]! * half[i]!;
    const y = p.y + ny[i]! * half[i]!;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i]!.x - nx[i]! * half[i]!, pts[i]!.y - ny[i]! * half[i]!);
  ctx.closePath();
  ctx.fill();
  // Wet, slightly darker rim
  ctx.strokeStyle = withAlpha(color, 0.35);
  ctx.lineWidth = 0.6;
  ctx.stroke();
  if (width < 1.6) return;
  // Dry-brush bristle gaps: thin paper-colored streaks that open up toward the tail.
  const bristles = pressure ? 6 : 2;
  ctx.strokeStyle = withAlpha(paper, pressure ? 0.85 : 0.6);
  for (let b = 0; b < bristles; b++) {
    const off = (rand() * 2 - 1) * 0.72;
    const dry = noise1d(rand, Math.max(30, Math.floor(len / 9)));
    ctx.lineWidth = 0.45 + rand() * 0.7;
    ctx.beginPath();
    let open = false;
    for (let i = 0; i < pts.length; i++) {
      const t = s[i]! / len;
      const thresh = pressure ? 0.86 - 0.36 * t * t : 0.66;
      const gap = dry(t) > thresh;
      const x = pts[i]!.x + nx[i]! * half[i]! * off;
      const y = pts[i]!.y + ny[i]! * half[i]! * off;
      if (gap) {
        if (!open) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        open = true;
      } else open = false;
    }
    ctx.stroke();
  }
  // A few stray hairs past the edge (flying white / hikaku)
  if (pressure) {
    ctx.strokeStyle = withAlpha(color, 0.45);
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const i0 = Math.floor(pts.length * (0.55 + rand() * 0.4));
      const i1 = Math.min(pts.length - 1, i0 + 3 + Math.floor(rand() * 8));
      const side = rand() < 0.5 ? -1 : 1;
      for (let i = i0; i <= i1; i++) {
        const o = side * half[i]! * (1.05 + 0.25 * rand());
        const x = pts[i]!.x + nx[i]! * o;
        const y = pts[i]!.y + ny[i]! * o;
        if (i === i0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
}

/** Short tapered axis tick, like a flick of the brush. */
function brushDash(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, w: number, color: string): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - w / 2);
  ctx.quadraticCurveTo(x + len * 0.6, y - w * 0.6, x + len, y);
  ctx.quadraticCurveTo(x + len * 0.6, y + w * 0.4, x, y + w / 2);
  ctx.closePath();
  ctx.fill();
}

/** Diluted ink wash from the stroke down (or up) to the zero line, bleeding into the paper. */
function drawWash(
  ctx: CanvasRenderingContext2D,
  curve: Pt[],
  y0: number,
  color: string,
  strength: number,
  rand: () => number,
  mini: boolean,
  plot: { left: number; top: number; right: number; bottom: number },
): void {
  if (!curve.length || !(strength > 0)) return;
  let x0 = curve[0]!.x;
  let x1 = curve[curve.length - 1]!.x;
  let pts = curve;
  if (curve.length === 1) {
    // One value: a narrow wash column under the drop.
    const c = curve[0]!;
    const hw = Math.max(4, (plot.right - plot.left) * 0.04);
    pts = [{ x: c.x - hw, y: c.y }, { x: c.x + hw, y: c.y }];
    x0 = c.x - hw;
    x1 = c.x + hw;
  }
  let top = y0;
  for (const p of pts) top = Math.min(top, p.y);
  let bot = y0;
  for (const p of pts) bot = Math.max(bot, p.y);
  const passes = mini ? 1 : 4;
  for (let k = 0; k < passes; k++) {
    // Each pass bleeds the edge a little differently (wet-on-wet).
    const bleed = noise1d(rand, 16);
    const amp = k === 0 ? 0 : 1.5 + k * 1.4;
    const g = ctx.createLinearGradient(0, top, 0, bot);
    const aTop = (k === 0 ? 0.3 : 0.07) * strength;
    const aBot = (k === 0 ? 0.04 : 0.01) * strength;
    const towardZero = y0 >= top + 0.5;
    g.addColorStop(0, withAlpha(color, towardZero ? aTop : aBot));
    g.addColorStop(1, withAlpha(color, towardZero ? aBot : aTop));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    pts.forEach((p, i) => {
      const t = pts.length > 1 ? i / (pts.length - 1) : 0;
      const dy = amp * (bleed(t) * 2 - 1);
      ctx.lineTo(p.x, clamp(p.y + dy, plot.top - 4, plot.bottom + 2));
    });
    ctx.lineTo(x1, y0);
    ctx.closePath();
    ctx.fill();
  }
  if (mini) return;
  // Pigment pooling: soft blooms just under the stroke
  const blooms = Math.min(14, Math.max(2, Math.floor((x1 - x0) / 45)));
  for (let b = 0; b < blooms; b++) {
    const p = pts[Math.floor(rand() * pts.length)]!;
    const depth = (y0 - p.y) * (0.15 + rand() * 0.35);
    const cy = p.y + depth;
    const r = Math.max(1, 8 + rand() * 16);
    const g = ctx.createRadialGradient(p.x, cy, 0, p.x, cy, r);
    g.addColorStop(0, withAlpha(color, 0.07 * strength));
    g.addColorStop(1, withAlpha(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Granulation: pigment specks settling in the paper tooth
  ctx.fillStyle = withAlpha(color, 0.16 * strength);
  ctx.beginPath();
  const specks = Math.min(220, Math.floor((x1 - x0) * 0.6));
  for (let k = 0; k < specks; k++) {
    const p = pts[Math.floor(rand() * pts.length)]!;
    const y = p.y + (y0 - p.y) * Math.pow(rand(), 1.6);
    const r = 0.4 + rand() * 0.8;
    ctx.moveTo(p.x + r, y);
    ctx.arc(p.x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
}

/** Irregular ink drop (data point). */
function inkBlot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rand: () => number): void {
  const n = 9;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = Math.max(0.3, r * (0.82 + rand() * 0.36));
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

/** Rice paper: warm sheet, long fibres, and a soft vignette. */
function drawPaper(ctx: CanvasRenderingContext2D, env: OddEnv, paper: string, sumi: string): void {
  const { w, h, mini } = env;
  ctx.globalAlpha = 1;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  const rand = artRandom(hashString(`paper:${Math.round(w)}x${Math.round(h)}`));
  // Fibres
  const fibres = mini ? 24 : Math.min(260, Math.floor((w * h) / 1400));
  ctx.strokeStyle = withAlpha(sumi, env.ink.light ? 0.06 : 0.08);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (let i = 0; i < fibres; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 6 + rand() * 22;
    const ang = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * 8;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend,
      y + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len,
    );
  }
  ctx.stroke();
  // Light paper flecks
  if (!mini) {
    ctx.fillStyle = withAlpha(env.ink.light ? env.ink.bg : sumi, 0.25);
    ctx.beginPath();
    for (let i = 0; i < 90; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 0.5 + rand() * 1.1;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  // Vignette
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, withAlpha(sumi, 0));
  g.addColorStop(1, withAlpha(sumi, 0.07));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Red hanko seal with the measure's initial carved out (relief seal). */
function drawHanko(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  x: number,
  y: number,
  size: number,
  char: string,
  paper: string,
  rand: () => number,
): void {
  const red = env.ink.light ? HANKO_VERMILION : mixColor(HANKO_VERMILION, env.ink.text, 0.12);
  ctx.globalAlpha = clamp(env.alpha, 0.05, 1) * 0.92;
  ctx.fillStyle = red;
  // Slightly uneven square: hand-pressed edge
  const j = () => (rand() - 0.5) * size * 0.06;
  ctx.beginPath();
  ctx.moveTo(x + j(), y + j());
  ctx.lineTo(x + size / 2 + j(), y + j());
  ctx.lineTo(x + size + j(), y + j());
  ctx.lineTo(x + size + j(), y + size / 2 + j());
  ctx.lineTo(x + size + j(), y + size + j());
  ctx.lineTo(x + size / 2 + j(), y + size + j());
  ctx.lineTo(x + j(), y + size + j());
  ctx.lineTo(x + j(), y + size / 2 + j());
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  if (char) {
    ctx.fillStyle = paper;
    ctx.font = oddFont(env, Math.round(size * 0.62), 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(char, x + size / 2, y + size / 2 + 1);
    // Inner border line, carved
    ctx.strokeStyle = withAlpha(paper, 0.9);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 2.5, y + 2.5, Math.max(1, size - 5), Math.max(1, size - 5));
  }
  // Paste voids: the seal never prints perfectly
  ctx.fillStyle = withAlpha(paper, 0.7);
  ctx.beginPath();
  const voids = Math.max(3, Math.floor(size * 0.6));
  for (let i = 0; i < voids; i++) {
    const vx = x + rand() * size;
    const vy = y + rand() * size;
    const r = 0.3 + rand() * size * 0.03;
    ctx.moveTo(vx + r, vy);
    ctx.arc(vx, vy, r, 0, Math.PI * 2);
  }
  ctx.fill();
}
