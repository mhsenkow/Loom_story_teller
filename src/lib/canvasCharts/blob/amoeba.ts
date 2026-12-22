// =================================================================
// Loom — Amoeba (blob chart): an organic radar / "blob pie"
// =================================================================
// Categories sit on evenly spaced spokes; each one pushes out a pseudopod.
// The outline is a smooth periodic curve in polar form whose SQUARED radius
// eases between spokes with a cos² partition of unity:
//
//   r(θ)² = r0² + Σ_i a_i·B(θ − θ_i) + wobble(θ),   a_i = 2·u·v_i / ∫B
//
// so (1) the curve passes exactly through every pseudopod tip
// (r_tip² = r0² + a_i, i.e. reach ∝ sqrt(value) past the body disc),
// (2) each pseudopod adds exactly u·v_i px² of area (r² is linear in the a_i
// and ½∫r²dθ is area), and (3) the membrane wobble is made of harmonics
// that vanish at every spoke and integrate to zero between spokes, so it
// ripples the outline without moving any tip or changing any area.
// Several series (color field) are drawn as overlapping translucent amoebas
// that share one body disc and one scale, so they compare directly.
//
// Rendering: microscope field, value rings ("a pod of value V reaches this
// ring"), cast shadow, clear ectoplasm + granular endoplasm, food vacuoles,
// nucleus with nucleolus, a contractile vacuole in the longest pod, top-left
// light, and a double-line membrane. All texture is seeded (artRandom).
//
// Encoding: xi = spoke category, yi = measure (count when −1), ci = series.
// =================================================================
import { formatAxisValue } from "../../chartAxes";
import { categoryIndex, inkShadow, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import type { YAggregateOption } from "../../recs/types";
import { agg, groupSum, toNum } from "../../oddChartsRec";
import { fieldName, hitCircle, layoutFooter, oddFont, plotAboveFooter, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, drawArtLegend, hashString, hitPolygon, fontPx, type Pt } from "./blobShared";

// ---- Material constants (procedural tints mixed with palette / ink) ---------
const GLOSS = "#fffdf6";
const NUCLEUS = "#3b2a4a";
const CYTO_DEEP = "#28324a";
const FOOD = "#c58a3a";

/** At most this many series amoebas (largest totals); the rest are named in the footer. */
const MAX_SERIES = 6;
/** Body disc radius as a share of the max reach R. */
const BODY_FRAC = 0.3;

// ---- Pure geometry (exported for tests) --------------------------------------

/** Half-width (and integral) of the per-spoke easing kernel. */
export function amoebaKernelIntegral(n: number): number {
  return n <= 1 ? Math.PI : Math.min(Math.PI, (Math.PI * 2) / n);
}

export interface AmoebaGeom {
  cx: number;
  cy: number;
  /** Body disc radius. */
  r0: number;
  /** px² of pseudopod area per unit of value. */
  unitArea: number;
  /** Spoke count (≥ 1). */
  n: number;
  /** Wobble harmonics [multiplier j, amplitude in px²]: Σ A·sin(j·n·(θ − θ0)). */
  wobble: [number, number][];
}

/** Angle of spoke i (spoke 0 points up). */
export function amoebaSpokeAngle(i: number, n: number): number {
  return -Math.PI / 2 + (i * Math.PI * 2) / Math.max(1, n);
}

/** Pseudopod amplitude in r² units for a value (non-positive → 0, retracted). */
export function amoebaAmplitude(v: number, g: Pick<AmoebaGeom, "unitArea" | "n">): number {
  return v > 0 && Number.isFinite(v) ? (2 * g.unitArea * v) / amoebaKernelIntegral(g.n) : 0;
}

/** Radius at which a pod of value v peaks: sqrt(r0² + a(v)). */
export function amoebaReach(v: number, g: Pick<AmoebaGeom, "unitArea" | "n" | "r0">): number {
  return Math.sqrt(g.r0 * g.r0 + amoebaAmplitude(v, g));
}

/** Squared radius at angle θ for per-spoke amplitudes `amps` (r² units). */
export function amoebaRadiusSq(theta: number, amps: number[], g: AmoebaGeom): number {
  const n = Math.max(1, g.n);
  const t0 = amoebaSpokeAngle(0, n);
  const rel = theta - t0;
  let r2 = g.r0 * g.r0;
  if (n === 1) {
    const c = Math.cos(rel / 2);
    r2 += (amps[0] ?? 0) * c * c;
  } else {
    const step = (Math.PI * 2) / n;
    let u = rel / step;
    u -= Math.floor(u / n) * n;
    const k = Math.min(n - 1, Math.floor(u));
    const t = u - k;
    const c = Math.cos((Math.PI * t) / 2);
    r2 += (amps[k] ?? 0) * c * c + (amps[(k + 1) % n] ?? 0) * (1 - c * c);
  }
  for (const [j, A] of g.wobble) r2 += A * Math.sin(j * n * rel);
  return Math.max(0, r2);
}

/**
 * Outline polygon: `perSpoke` samples per spoke (spoke angles are hit
 * exactly), optionally scaled radially by `scale` (endoplasm, inner membrane).
 */
export function amoebaOutline(amps: number[], g: AmoebaGeom, perSpoke = 24, scale = 1, inset = 0): Pt[] {
  const n = Math.max(1, g.n);
  const m = Math.max(48, Math.min(960, n * Math.max(4, perSpoke)));
  const out: Pt[] = [];
  const t0 = amoebaSpokeAngle(0, n);
  for (let k = 0; k < m; k++) {
    const th = t0 + (k / m) * Math.PI * 2;
    const r = Math.max(0, Math.sqrt(amoebaRadiusSq(th, amps, g)) * scale - inset);
    out.push({ x: g.cx + Math.cos(th) * r, y: g.cy + Math.sin(th) * r });
  }
  return out;
}

/** Shoelace area (absolute). */
export function amoebaPolyArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

// ---- Data shaping --------------------------------------------------------------

type Series = { key: string | null; label: string; values: number[]; raw: (number | null)[]; total: number; color: string; colorIndex: number };

function cleanKey(k: unknown): string | null {
  if (k == null) return null;
  const s = String(k);
  return s === "" || s === "null" || s === "undefined" ? null : s;
}

/** Spokes reordered big / small / big… so neighbouring pods contrast (reads as pseudopods). */
function interleave<T>(sortedDesc: T[]): T[] {
  const out: T[] = [];
  let lo = 0;
  let hi = sortedDesc.length - 1;
  while (lo <= hi) {
    out.push(sortedDesc[lo++]!);
    if (lo <= hi) out.push(sortedDesc[hi--]!);
  }
  return out;
}

/** Three significant digits (data labels must not round 1,240 and 1,960 both to "1k"). */
function preciseValue(v: number): string {
  if (!Number.isFinite(v)) return "";
  const a = Math.abs(v);
  const sig = (x: number) => String(parseFloat(x.toPrecision(3)));
  if (a >= 1e9) return `${sig(v / 1e9)}B`;
  if (a >= 1e6) return `${sig(v / 1e6)}M`;
  if (a >= 1e4) return `${sig(v / 1e3)}k`;
  if (a >= 1000) return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sig(v);
}

function niceStep(span: number, target: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / Math.max(1, target);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function firstMatchRow(rows: unknown[][], xi: number, x: string, ci: number, c: string | null): number | undefined {
  const i = rows.findIndex((r) => String(r[xi] ?? "") === x && (ci < 0 || c == null || String(r[ci] ?? "") === c));
  return i >= 0 ? i : undefined;
}

// ---- Drawer ----------------------------------------------------------------------

export function drawAmoeba(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ciIn: number,
  _si: number,
): string | void {
  if (xi < 0) return "Amoeba needs a category column";
  const ci = ciIn === xi ? -1 : ciIn;
  const how: YAggregateOption = artAggregate(env, yi);
  const mini = env.mini;
  const ink = env.ink;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const xName = fieldName(env, xi) || "category";
  const cName = fieldName(env, ci) || "series";
  const measure = artMeasureTitle(env, yi);

  // Spokes: overall aggregate per category (positive only), Top N.
  const all = groupSum(rows, xi, yi, how).filter(([k]) => cleanKey(k) != null);
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const nonPositive = all.length - positive.length;
  if (!positive.length) return all.length ? "Nothing to grow: every value is zero or negative" : "Nothing to grow: no category values";
  const cap = artCap(env, mini ? 12 : 16, 2, 40);
  const shownDesc = positive.slice(0, cap);
  const droppedSpokes = positive.length - shownDesc.length;
  const spokes = interleave(shownDesc.map(([label, value]) => ({ label, value })));
  const n = spokes.length;
  const spokeIdx = new Map(spokes.map((s, i) => [s.label, i]));

  // Series.
  const notes: string[] = [];
  let series: Series[];
  let negativeCells = 0;
  if (ci < 0) {
    const color = env.colors[0] ?? env.single;
    series = [{ key: null, label: measure, values: spokes.map((s) => s.value), raw: spokes.map((s) => s.value), total: spokes.reduce((a, s) => a + s.value, 0), color, colorIndex: 0 }];
  } else {
    const cells = new Map<string, number[][]>();
    for (const r of rows) {
      const x = cleanKey(r[xi]);
      const s = cleanKey(r[ci]);
      if (x == null || s == null) continue;
      const i = spokeIdx.get(x);
      if (i == null) continue;
      const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
      if (!Number.isFinite(v)) continue;
      let arr = cells.get(s);
      if (!arr) cells.set(s, (arr = spokes.map(() => [])));
      arr[i]!.push(v);
    }
    const cIdx = categoryIndex(rows, ci);
    const built: Series[] = [];
    for (const [s, arr] of cells) {
      const raw = arr.map((vs) => (vs.length ? agg(vs, how) : null));
      const values = raw.map((v) => (v != null && Number.isFinite(v) && v > 0 ? v : 0));
      negativeCells += raw.filter((v) => v != null && Number.isFinite(v) && v < 0).length;
      const total = values.reduce((a, b) => a + b, 0);
      if (!(total > 0)) continue;
      const colorIndex = cIdx.get(s) ?? built.length;
      built.push({ key: s, label: s, values, raw, total, colorIndex, color: env.colors[colorIndex % Math.max(1, env.colors.length)] ?? env.single });
    }
    built.sort((a, b) => b.total - a.total || (a.label < b.label ? -1 : 1));
    if (!built.length) return "Nothing to grow: no positive values per series";
    if (built.length > MAX_SERIES) notes.push(`${built.length - MAX_SERIES} more ${cName} not shown`);
    series = built.slice(0, MAX_SERIES);
  }
  if (droppedSpokes > 0) notes.push(`${droppedSpokes} more ${xName} not shown (Top ${cap})`);
  if (nonPositive > 0) notes.push(`${nonPositive} zero/negative ${nonPositive === 1 ? "category" : "categories"} left out`);
  if (negativeCells > 0) notes.push(`${negativeCells} negative ${negativeCells === 1 ? "cell" : "cells"} drawn as retracted pods`);
  const vmax = series.reduce((m, s) => s.values.reduce((a, b) => (b > a ? b : a), m), 0);
  if (!(vmax > 0) || !Number.isFinite(vmax)) return "Nothing to grow: values are not finite";

  // ---- Layout ------------------------------------------------------------------
  const caption = [
    `Pod area ∝ ${measure} per ${xName}`,
    ci >= 0 ? `one amoeba per ${cName}` : "",
    "rings: reach of a pod of that value",
    ...notes,
  ]
    .filter(Boolean)
    .join(" · ");
  const footer = layoutFooter(ctx, env, { caption });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const pw = Math.max(1, plot.right - plot.left);
  const legendOn = !mini && ci >= 0 && env.opts.legendPosition !== "none";
  const lp = env.opts.legendPosition;
  const legendLeft = lp === "top-left" || lp === "bottom-left";
  const legendW = legendOn ? Math.min(180, pw * 0.28) : 0;
  const box = { left: plot.left + (legendLeft ? legendW : 0), top: plot.top, right: plot.right - (legendLeft ? 0 : legendW), bottom: plot.bottom };
  const boxW = Math.max(1, box.right - box.left);
  const boxH = Math.max(1, box.bottom - box.top);
  const labelFont = oddFont(env, 11, 600);
  const valueFont = oddFont(env, 10, 400);
  const fs = mini ? 0 : fontPx(labelFont);
  const showValues = env.opts.showDataLabels !== false;
  const valueLines = !mini && showValues && series.length <= 3;
  const labelW = mini ? 0 : Math.min(120, Math.max(40, boxW * 0.17));
  const labelH = mini ? 0 : fs * (valueLines ? 2.5 : 1.4) + 6;
  const R = Math.max(6, mini ? Math.min(boxW, boxH) / 2 - 2 : Math.min(boxW / 2 - labelW - 6, boxH / 2 - labelH - 4));
  const cx = box.left + boxW / 2;
  const r0 = R * BODY_FRAC;
  // A lone pod is a cardioid reaching up: center its bounding box instead of its pole.
  const cy = box.top + boxH / 2 + (n === 1 ? (R - r0) / 2 : 0);
  const W = R * R * 0.035 * Math.min(1, 6 / n);
  const wrng = artRandom(hashString(`amoeba-wobble:${spokes.map((s) => s.label).join("|")}`));
  const baseWobble: [number, number][] = [
    [1, W * 0.6 * (wrng() < 0.5 ? -1 : 1)],
    [2, W * 0.4 * (wrng() < 0.5 ? -1 : 1)],
  ];
  const kInt = amoebaKernelIntegral(n);
  const unitArea = ((R * R - r0 * r0 - W) * kInt) / (2 * vmax);
  const geomOf = (s: Series): AmoebaGeom => {
    // Per-series phase flip so overlapping membranes don't ripple in lockstep.
    const flip = hashString(`amoeba-s:${s.label}`) & 1 ? -1 : 1;
    return { cx, cy, r0, unitArea, n, wobble: baseWobble.map(([j, A], k) => [j, k === 0 ? A * flip : A]) };
  };
  const g0: AmoebaGeom = { cx, cy, r0, unitArea, n, wobble: [] };
  const ampsOf = (s: Series) => s.values.map((v) => amoebaAmplitude(v, g0));
  const perSpoke = mini ? 8 : Math.max(10, Math.ceil(360 / n));

  // ---- Microscope field + value rings ------------------------------------------
  const fieldR = Math.min(R * 1.1 + (mini ? 0 : labelW * 0.2), Math.max(R, Math.min(boxW, boxH) / 2));
  {
    const g = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.05, cx, cy, fieldR);
    g.addColorStop(0, inkTint(ink, ink.light ? 0.035 : 0.07));
    g.addColorStop(0.85, inkTint(ink, ink.light ? 0.02 : 0.04));
    g.addColorStop(1, withAlpha(ink.bg, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, fieldR, 0, Math.PI * 2);
    ctx.fill();
  }
  const step = niceStep(vmax, mini ? 2 : 3);
  const ringVals: number[] = [];
  for (let v = step; v <= vmax * 1.0001 && ringVals.length < 5; v += step) ringVals.push(v);
  ctx.save();
  ctx.strokeStyle = withAlpha(inkTint(ink, 0.5), mini ? 0.25 : 0.32);
  ctx.lineWidth = 1;
  ctx.setLineDash(mini ? [] : [2, 4]);
  ctx.beginPath();
  for (const v of ringVals) {
    const rr = amoebaReach(v, g0);
    ctx.moveTo(cx + rr, cy);
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Spokes from the body disc out to the field edge.
  ctx.strokeStyle = withAlpha(inkTint(ink, 0.5), mini ? 0.12 : 0.18);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = amoebaSpokeAngle(i, n);
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
  }
  ctx.stroke();
  ctx.restore();

  // ---- Amoebas (largest total at the back) ----------------------------------------
  const tipR: number[][] = series.map((s) => s.values.map((v) => amoebaReach(v, g0)));
  series.forEach((s, si) => {
    const g = geomOf(s);
    const amps = ampsOf(s);
    const outline = amoebaOutline(amps, g, perSpoke);
    const rng = artRandom(hashString(`amoeba:${s.label}:${spokes.map((p) => p.label).join("|")}:${mini ? 1 : 0}`));
    const multi = series.length > 1;
    const base = s.color;
    const dark = mixColor(base, ink.light ? CYTO_DEEP : inkShadow(ink), ink.light ? 0.45 : 0.35);
    const pale = mixColor(base, GLOSS, ink.light ? 0.55 : 0.3);
    const fillA = multi ? 0.52 : 0.85;
    const trace = (poly: Pt[]) => {
      ctx.beginPath();
      ctx.moveTo(poly[0]!.x, poly[0]!.y);
      for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k]!.x, poly[k]!.y);
      ctx.closePath();
    };

    // Cast shadow.
    if (!mini) {
      ctx.save();
      ctx.globalAlpha = alpha * (multi ? 0.5 : 0.8);
      ctx.translate(R * 0.025, R * 0.045);
      ctx.fillStyle = withAlpha(inkShadow(ink), ink.light ? 0.13 : 0.45);
      trace(outline);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    trace(outline);
    ctx.clip();
    // Ectoplasm: clear, pale outer gel.
    const ecto = ctx.createRadialGradient(cx, cy, r0 * 0.5, cx, cy, R);
    ecto.addColorStop(0, withAlpha(mixColor(base, GLOSS, 0.25), fillA));
    ecto.addColorStop(1, withAlpha(pale, fillA * 0.75));
    ctx.fillStyle = ecto;
    ctx.fillRect(cx - R - 4, cy - R - 4, 2 * R + 8, 2 * R + 8);
    // Endoplasm: denser, darker core following the same outline.
    const endo = amoebaOutline(amps, g, perSpoke, 0.8);
    const eg = ctx.createRadialGradient(cx - R * 0.15, cy - R * 0.2, 0, cx, cy, R * 0.9);
    eg.addColorStop(0, withAlpha(mixColor(base, GLOSS, 0.12), fillA * 0.9));
    eg.addColorStop(0.6, withAlpha(base, fillA * 0.9));
    eg.addColorStop(1, withAlpha(dark, fillA * 0.9));
    ctx.fillStyle = eg;
    trace(endo);
    ctx.fill();

    const radAt = (th: number) => Math.sqrt(amoebaRadiusSq(th, amps, g));
    if (!mini) {
      // Granules: two tones, one batched path each.
      const area = amoebaPolyArea(endo);
      const count = Math.min(multi ? 260 : 520, Math.round(area / 55));
      const paths: [string, number][] = [
        [withAlpha(dark, 0.55), 0],
        [withAlpha(GLOSS, ink.light ? 0.55 : 0.4), 1],
      ];
      for (const [col, tone] of paths) {
        ctx.fillStyle = col;
        ctx.beginPath();
        for (let k = 0; k < count; k++) {
          const th = rng() * Math.PI * 2;
          const rr = Math.sqrt(rng()) * radAt(th) * 0.78;
          const sz = (tone ? 0.5 : 0.6) + rng() * (tone ? 0.8 : 1.3);
          if (tone && rng() < 0.45) continue;
          const x = cx + Math.cos(th) * rr;
          const y = cy + Math.sin(th) * rr;
          ctx.moveTo(x + sz, y);
          ctx.arc(x, y, sz, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      // Food vacuoles: small rings in the endoplasm.
      const nf = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < nf; k++) {
        const th = rng() * Math.PI * 2;
        const rr = (0.35 + rng() * 0.35) * radAt(th);
        const vr = R * (0.025 + rng() * 0.025);
        const x = cx + Math.cos(th) * rr;
        const y = cy + Math.sin(th) * rr;
        ctx.fillStyle = withAlpha(mixColor(FOOD, base, 0.35), 0.55);
        ctx.strokeStyle = withAlpha(dark, 0.6);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, vr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = withAlpha(mixColor(FOOD, CYTO_DEEP, 0.4), 0.7);
        ctx.beginPath();
        ctx.arc(x + vr * 0.15, y + vr * 0.1, vr * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Nucleus: seeded offset inside the body disc (series spread around the center).
    {
      const na = (si / Math.max(1, series.length)) * Math.PI * 2 + rng() * 0.8 - Math.PI / 3;
      const off = series.length > 1 ? r0 * 0.45 : r0 * 0.15 * rng();
      const nx = cx + Math.cos(na) * off;
      const ny = cy + Math.sin(na) * off;
      const nr = r0 * (multi ? 0.32 : 0.45);
      const nuc = mixColor(NUCLEUS, base, 0.35);
      const ng = ctx.createRadialGradient(nx - nr * 0.3, ny - nr * 0.35, nr * 0.1, nx, ny, nr);
      ng.addColorStop(0, withAlpha(mixColor(nuc, GLOSS, 0.35), 0.85));
      ng.addColorStop(1, withAlpha(nuc, 0.9));
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.ellipse(nx, ny, nr, nr * 0.86, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      if (!mini) {
        ctx.strokeStyle = withAlpha(mixColor(nuc, CYTO_DEEP, 0.5), 0.8);
        ctx.lineWidth = Math.max(0.8, R * 0.008);
        ctx.stroke();
        ctx.fillStyle = withAlpha(mixColor(nuc, CYTO_DEEP, 0.6), 0.6);
        ctx.beginPath();
        for (let k = 0; k < 14; k++) {
          const a = rng() * Math.PI * 2;
          const d = Math.sqrt(rng()) * nr * 0.75;
          const sz = 0.5 + rng() * 0.9;
          ctx.moveTo(nx + Math.cos(a) * d + sz, ny + Math.sin(a) * d);
          ctx.arc(nx + Math.cos(a) * d, ny + Math.sin(a) * d, sz, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.fillStyle = withAlpha(mixColor(NUCLEUS, CYTO_DEEP, 0.5), 0.85);
        ctx.beginPath();
        ctx.arc(nx + nr * 0.2, ny + nr * 0.1, nr * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Contractile vacuole in the longest pod.
    {
      let best = 0;
      s.values.forEach((v, i) => {
        if (v > s.values[best]!) best = i;
      });
      const th = amoebaSpokeAngle(best, n);
      const tr = tipR[si]![best]!;
      const vr = Math.max(mini ? 1.5 : 3, Math.min(R * 0.09, (tr - r0) * 0.3));
      const rr = Math.max(r0 * 0.9, tr - vr * 1.9);
      const vx = cx + Math.cos(th) * rr;
      const vy = cy + Math.sin(th) * rr;
      const vg = ctx.createRadialGradient(vx - vr * 0.35, vy - vr * 0.4, vr * 0.05, vx, vy, vr);
      vg.addColorStop(0, withAlpha(GLOSS, 0.95));
      vg.addColorStop(0.45, withAlpha(mixColor(GLOSS, base, 0.25), 0.55));
      vg.addColorStop(1, withAlpha(mixColor(base, GLOSS, 0.4), 0.35));
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(vx, vy, vr, 0, Math.PI * 2);
      ctx.fill();
      if (!mini) {
        ctx.strokeStyle = withAlpha(dark, 0.55);
        ctx.lineWidth = 1;
        ctx.stroke();
        // Feeder canals.
        ctx.strokeStyle = withAlpha(GLOSS, 0.35);
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = th + (k - 2) * 0.55 + Math.PI;
          ctx.moveTo(vx + Math.cos(a) * vr * 1.1, vy + Math.sin(a) * vr * 1.1);
          ctx.quadraticCurveTo(
            vx + Math.cos(a + 0.2) * vr * 1.6,
            vy + Math.sin(a + 0.2) * vr * 1.6,
            vx + Math.cos(a) * vr * (1.9 + rng() * 0.5),
            vy + Math.sin(a) * vr * (1.9 + rng() * 0.5),
          );
        }
        ctx.stroke();
      }
    }

    // Lighting: top-left sheen + darker rim (inner half of a wide stroke, clipped).
    const sheen = ctx.createRadialGradient(cx - R * 0.45, cy - R * 0.5, 0, cx - R * 0.45, cy - R * 0.5, R * 1.1);
    sheen.addColorStop(0, withAlpha(GLOSS, ink.light ? 0.3 : 0.18));
    sheen.addColorStop(1, withAlpha(GLOSS, 0));
    ctx.fillStyle = sheen;
    ctx.fillRect(cx - R - 4, cy - R - 4, 2 * R + 8, 2 * R + 8);
    if (!mini) {
      ctx.strokeStyle = withAlpha(dark, 0.25);
      ctx.lineWidth = Math.max(3, R * 0.06);
      trace(outline);
      ctx.stroke();
    }
    ctx.restore();

    // Membrane: double line (outer dark plasmalemma, inner pale hyaline layer).
    ctx.save();
    ctx.globalAlpha = Math.max(0.15, alpha);
    ctx.lineJoin = "round";
    ctx.strokeStyle = withAlpha(mixColor(base, inkShadow(ink), ink.light ? 0.4 : 0.15), 0.95);
    ctx.lineWidth = mini ? 1 : Math.max(1.2, R * 0.011);
    trace(outline);
    ctx.stroke();
    if (!mini) {
      ctx.strokeStyle = withAlpha(mixColor(base, GLOSS, 0.6), 0.75);
      ctx.lineWidth = Math.max(0.8, R * 0.006);
      trace(amoebaOutline(amps, g, perSpoke, 1, Math.max(2.5, R * 0.022)));
      ctx.stroke();
      // Tip beads: where each pseudopod's value lands.
      ctx.fillStyle = withAlpha(mixColor(base, inkShadow(ink), 0.35), 0.9);
      ctx.beginPath();
      s.values.forEach((v, i) => {
        if (!(v > 0)) return;
        const a = amoebaSpokeAngle(i, n);
        const rr = tipR[si]![i]!;
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        ctx.moveTo(x + 2.2, y);
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      });
      ctx.fill();
    }
    ctx.restore();
  });

  // ---- Hover ---------------------------------------------------------------------------
  const halfStep = n > 1 ? Math.PI / n : Math.PI;
  const envelope = (i: number): Pt[] => {
    const a0 = amoebaSpokeAngle(i, n) - halfStep;
    const k = Math.max(6, Math.round(perSpoke / 2));
    const pts: Pt[] = n > 1 ? [{ x: cx, y: cy }] : [];
    for (let j = 0; j <= k; j++) {
      const th = a0 + (j / k) * halfStep * 2;
      let r = 0;
      for (const s of series) r = Math.max(r, Math.sqrt(amoebaRadiusSq(th, ampsOf(s), geomOf(s))));
      pts.push({ x: cx + Math.cos(th) * r, y: cy + Math.sin(th) * r });
    }
    return pts;
  };
  spokes.forEach((sp, i) => {
    const single = series.length === 1 && series[0]!.key == null;
    const value = single ? series[0]!.values[i]! : sp.value;
    hitPolygon(env, envelope(i), [[xi, sp.label]], firstMatchRow(rows, xi, sp.label, -1, null), {
      columns: [fieldName(env, xi), measure],
      row: [sp.label, value],
    });
  });
  if (ci >= 0) {
    const tipHit = Math.max(5, Math.min(11, R * halfStep * 0.35));
    series.forEach((s, si) => {
      s.values.forEach((v, i) => {
        if (!(v > 0)) return;
        const a = amoebaSpokeAngle(i, n);
        const rr = tipR[si]![i]!;
        hitCircle(env, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, tipHit, [[xi, spokes[i]!.label], [ci, s.label]], firstMatchRow(rows, xi, spokes[i]!.label, ci, s.label), {
          columns: [fieldName(env, xi), cName, measure],
          row: [spokes[i]!.label, s.label, s.raw[i] ?? v],
        });
      });
    });
  }

  if (mini) return;

  // ---- Ring value labels -----------------------------------------------------------------
  ctx.save();
  ctx.font = valueFont;
  ctx.fillStyle = withAlpha(ink.muted, 0.9);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const ringA = amoebaSpokeAngle(0, n) + (n > 1 ? halfStep : Math.PI / 4);
  for (const v of ringVals) {
    const rr = amoebaReach(v, g0);
    const x = cx + Math.cos(ringA) * rr + 3;
    const y = cy + Math.sin(ringA) * rr;
    const t = formatAxisValue(v);
    const tw = ctx.measureText(t).width;
    ctx.fillStyle = withAlpha(ink.bg, 0.7);
    ctx.fillRect(x - 2, y - fs * 0.45, tw + 4, fs * 0.9);
    ctx.fillStyle = withAlpha(ink.muted, 0.95);
    ctx.fillText(t, x, y);
  }
  ctx.restore();

  // ---- Category labels at pseudopod tips --------------------------------------------------
  ctx.save();
  spokes.forEach((sp, i) => {
    const a = amoebaSpokeAngle(i, n);
    let tip = r0;
    for (let si = 0; si < series.length; si++) tip = Math.max(tip, tipR[si]![i]!);
    const lr = tip + 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x = cx + ca * lr;
    const y = cy + sa * lr;
    const align: CanvasTextAlign = ca > 0.3 ? "left" : ca < -0.3 ? "right" : "center";
    const lines = valueLines ? 2 : 1;
    const blockH = fs * 1.15 * lines;
    const top = sa > 0.3 ? y : sa < -0.3 ? y - blockH : y - blockH / 2;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.font = labelFont;
    ctx.fillStyle = ink.text;
    const room = align === "center" ? labelW * 1.6 : labelW + 4;
    ctx.fillText(fitTextEllipsis(ctx, sp.label, room), x, top);
    if (valueLines) {
      ctx.font = valueFont;
      if (series.length === 1) {
        ctx.fillStyle = ink.muted;
        ctx.fillText(fitTextEllipsis(ctx, preciseValue(series[0]!.values[i]!), room), x, top + fs * 1.15);
      } else {
        // Per-series values in series color, laid out as one run.
        const parts = series.map((s) => ({ t: s.raw[i] != null ? preciseValue(s.raw[i]!) : "–", c: s.color }));
        const sep = " · ";
        const widths = parts.map((p) => ctx.measureText(p.t).width);
        const sepW = ctx.measureText(sep).width;
        const total = widths.reduce((acc, w) => acc + w, 0) + sepW * (parts.length - 1);
        let px = align === "left" ? x : align === "right" ? x - total : x - total / 2;
        ctx.textAlign = "left";
        parts.forEach((p, k) => {
          ctx.fillStyle = mixColor(p.c, ink.text, ink.light ? 0.35 : 0.1);
          ctx.fillText(p.t, px, top + fs * 1.15);
          px += widths[k]!;
          if (k < parts.length - 1) {
            ctx.fillStyle = ink.muted;
            ctx.fillText(sep, px, top + fs * 1.15);
            px += sepW;
          }
        });
      }
    }
  });
  ctx.restore();

  // ---- Series name tags when there is no legend --------------------------------------------
  if (ci >= 0 && !legendOn) {
    ctx.save();
    ctx.font = valueFont;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const used = new Map<number, number>();
    series.forEach((s, si) => {
      let best = 0;
      s.values.forEach((v, i) => {
        if (v > s.values[best]!) best = i;
      });
      const k = used.get(best) ?? 0;
      used.set(best, k + 1);
      const a = amoebaSpokeAngle(best, n);
      // Tags sharing a pod stack inward along the spoke.
      const rr = Math.max(r0 * 0.5, (r0 + tipR[si]![best]!) / 2 - k * (fs + 8));
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      const t = fitTextEllipsis(ctx, s.label, Math.max(30, R * 0.5));
      const tw = ctx.measureText(t).width + 10;
      const th = fs + 4;
      ctx.fillStyle = withAlpha(ink.bg, 0.88);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - tw / 2 + th / 2, y - th / 2);
      ctx.arcTo(x + tw / 2, y - th / 2, x + tw / 2, y + th / 2, th / 2);
      ctx.arcTo(x + tw / 2, y + th / 2, x - tw / 2, y + th / 2, th / 2);
      ctx.arcTo(x - tw / 2, y + th / 2, x - tw / 2, y - th / 2, th / 2);
      ctx.arcTo(x - tw / 2, y - th / 2, x + tw / 2, y - th / 2, th / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ink.text;
      ctx.fillText(t, x, y + 0.5);
    });
    ctx.restore();
  }

  drawArtLegend(ctx, env, rows, ci, legendLeft ? "top-left" : "top-right");
  footer.draw(footerTop);
}
