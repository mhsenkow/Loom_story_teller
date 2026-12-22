// =================================================================
// Loom — Tree rings (art chart)
// =================================================================
// A sawn log cross-section. Each period (X, in time / numeric / source order)
// is one growth ring laid from the pith (earliest) out to the bark (latest).
// Ring width = a hairline floor + a share proportional to the aggregated
// value (mean by default), so wider rings always mean larger values. Wider
// rings also carry paler earlywood, a second cue for good years.
//
// Encoding: xi = order / time column, yi = measure; ci / si unused.
// Texture (wobble, eccentric pith, rays, cracks, bark) is seeded from the
// data keys via artRandom, so repaints are pixel-stable.
// =================================================================
import { aggregateAxisTitle, formatAxisValue } from "../../chartAxes";
import { inkShadow, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { basePlot, fieldName, firstRowIndex, hitArc, oddFont, wrapText, type OddEnv } from "../oddShared";
import { artOrderedSeries, artRandom, artValueLabel, hashString } from "./artShared";

// ---- material constants (artistic base tints, mixed with the theme palette) ----
const WOOD_EARLY_LIGHT = "#f0d5ab";
const WOOD_EARLY_DARK = "#d3a774";
const WOOD_LATE = "#9a5f33";
const WOOD_SCAR = "#5a2416";
const PITH = "#6e4224";
const BARK_DARK = "#3b2a1f";
const BARK_LIGHT = "#76583f";
const CRACK = "#24160d";
const RAY = "#fff3dc";

/** Rings drawn before consecutive periods are merged (no silent drop). */
const MAX_RINGS_FULL = 80;
const MAX_RINGS_MINI = 24;

type Ring = {
  key: string; // raw key of the first period (hit match)
  label: string; // reader-facing label ("a – b" when merged)
  value: number;
  periods: number;
  inner: number; // cumulative radius fraction [0..1]
  outer: number;
};

function prettyKey(k: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/.exec(k);
  return m ? m[1]! : k;
}

function fontPx(font: string): number {
  const m = /(\d+(?:\.\d+)?)px/.exec(font);
  return m ? Number(m[1]) : 12;
}

export function drawTreeRings(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Tree rings need an order column and a numeric value";
  const raw = artOrderedSeries(rows, env, xi, yi, 2000);
  if (!raw.length) return "No numeric values to draw";
  if (!raw.some((p) => p.value > 0)) {
    return `Tree rings need positive values — every ${fieldName(env, xi) || "period"} is zero or negative`;
  }

  const { ink, mini } = env;
  const how = env.opts.yAggregate ?? "mean";
  const additive = how === "sum" || how === "count";

  // ---- fold consecutive periods when there are too many rings ----
  const maxRings = mini ? MAX_RINGS_MINI : MAX_RINGS_FULL;
  const per = Math.max(1, Math.ceil(raw.length / maxRings));
  const groups: { key: string; label: string; value: number; periods: number }[] = [];
  for (let i = 0; i < raw.length; i += per) {
    const chunk = raw.slice(i, i + per);
    const total = chunk.reduce((a, p) => a + p.value, 0);
    const value = additive ? total : total / chunk.length;
    const first = chunk[0]!.key;
    const last = chunk[chunk.length - 1]!.key;
    groups.push({
      key: first,
      label: chunk.length > 1 ? `${prettyKey(first)} – ${prettyKey(last)}` : prettyKey(first),
      value: Number.isFinite(value) ? value : 0,
      periods: chunk.length,
    });
  }
  const n = groups.length;
  const negatives = groups.filter((g) => !(g.value > 0)).length;
  const vmax = Math.max(...groups.map((g) => Math.max(0, g.value)));
  // Shares relative to the max keep huge magnitudes from overflowing.
  const shareSum = groups.reduce((a, g) => a + Math.max(0, g.value) / vmax, 0);

  // ---- layout ----
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const labelFont = oddFont(env, 12, 600);
  const smallFont = oddFont(env, 11);
  const lineH = Math.ceil(fontPx(smallFont) * 1.3);

  // Ordered series default to mean (artOrderedSeries), so title from the same aggregate.
  const measureTitle = aggregateAxisTitle(how, fieldName(env, yi) || null);
  const xName = fieldName(env, xi) || "period";
  const notes: string[] = [];
  if (!mini) {
    notes.push(
      `One ring per ${xName}, pith = ${prettyKey(raw[0]!.key)}, bark = ${prettyKey(raw[raw.length - 1]!.key)}. Ring width ∝ ${measureTitle}.`,
    );
    if (per > 1) notes.push(`${raw.length} periods merged into ${n} rings (${per} per ring, ${additive ? "summed" : "averaged"}).`);
    if (negatives > 0) notes.push(`${negatives} ring${negatives === 1 ? "" : "s"} ≤ 0 drawn as thin dark scars.`);
  }
  let footLines: string[] = [];
  if (!mini) {
    ctx.font = smallFont;
    footLines = notes.flatMap((t) => wrapText(ctx, t, Math.max(40, pw - 4), 2)).slice(0, 4);
  }
  const showScale = !mini && env.opts.legendPosition !== "none";
  const scaleH = showScale ? lineH + 8 : 0;
  const footH = mini ? 0 : footLines.length * lineH + scaleH + 6;
  const top = plot.top;
  const bottom = Math.max(top + 20, plot.bottom - footH);
  const ph = Math.max(1, bottom - top);

  const labelRoom = mini ? 0 : Math.min(150, pw * 0.24);
  const cx = plot.left + pw / 2;
  const cy = top + ph / 2;
  // Shape factor reaches ~1.1; keep the wobbliest edge inside the plot.
  const SHAPE_MAX = 1.1;
  const rTotal = Math.max(8, Math.min(ph / 2 - 2, pw / 2 - labelRoom) / SHAPE_MAX);
  const bark = mini ? Math.max(2, rTotal * 0.07) : Math.max(4, rTotal * 0.065);
  const R = Math.max(4, rTotal - bark);

  // Width = floor + share of the rest; floor keeps ≤0 rings visible as scars.
  const minW = Math.min(mini ? 0.5 : 0.8, (R * 0.5) / n);
  const free = Math.max(0, R - minW * n);
  const pxPerShare = shareSum > 0 ? free / shareSum : 0;
  const pxPerUnit = Number.isFinite(vmax) && vmax > 0 ? pxPerShare / vmax : 0;
  const rings: Ring[] = [];
  let acc = 0;
  for (const g of groups) {
    const w = minW + (Math.max(0, g.value) / vmax) * pxPerShare;
    rings.push({ key: g.key, label: g.label, value: g.value, periods: g.periods, inner: acc / R, outer: (acc + w) / R });
    acc += w;
  }
  // Rounding guard
  const lastRing = rings[rings.length - 1]!;
  lastRing.outer = Math.max(lastRing.outer, 1);

  // ---- procedural shape (seeded from the data) ----
  const rng = artRandom(hashString(`${raw[0]!.key}|${raw[raw.length - 1]!.key}|${n}`));
  const harm = [2, 3, 4, 5].map((k, i) => ({ k, a: [0.045, 0.028, 0.014, 0.008][i]! * (0.6 + rng() * 0.8), ph: rng() * Math.PI * 2 }));
  const ecc = 0.08 * R;
  const eccDir = rng() * Math.PI * 2;
  const shape = (th: number) => {
    let s = 1;
    for (const h of harm) s += h.a * Math.sin(h.k * th + h.ph);
    return s;
  };
  const SEG = mini ? 44 : 112;
  const cosT: number[] = [];
  const sinT: number[] = [];
  const shp: number[] = [];
  for (let j = 0; j < SEG; j++) {
    const th = (j / SEG) * Math.PI * 2;
    cosT.push(Math.cos(th));
    sinT.push(Math.sin(th));
    shp.push(shape(th));
  }
  // Per-ring jitter (small, scaled by local ring width so rings never cross)
  const ringJit = rings.map(() => ({ k1: 5 + Math.floor(rng() * 4), p1: rng() * 6.283, k2: 9 + Math.floor(rng() * 5), p2: rng() * 6.283 }));

  /** Boundary point at fraction t of R along segment j, with optional jitter amplitude (px). */
  const pt = (t: number, j: number, jitAmp: number, jit?: { k1: number; p1: number; k2: number; p2: number }): [number, number] => {
    const th = (j / SEG) * Math.PI * 2;
    const off = ecc * (1 - t);
    const ox = cx + Math.cos(eccDir) * off;
    const oy = cy + Math.sin(eccDir) * off;
    let r = t * R * shp[j]!;
    if (jit && jitAmp > 0) r += jitAmp * (0.6 * Math.sin(jit.k1 * th + jit.p1) + 0.4 * Math.sin(jit.k2 * th + jit.p2));
    r = Math.max(0, r);
    return [ox + cosT[j]! * r, oy + sinT[j]! * r];
  };
  const path = (t: number, jitAmp = 0, jit?: { k1: number; p1: number; k2: number; p2: number }) => {
    ctx.beginPath();
    for (let j = 0; j < SEG; j++) {
      const [x, y] = pt(t, j, jitAmp, jit);
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  // ---- palette-mixed wood ----
  const accent = env.colors[0] ?? env.single;
  const dim = ink.light ? 0 : 0.1;
  const earlyLight = mixColor(mixColor(WOOD_EARLY_LIGHT, accent, 0.1), ink.bg, dim);
  const earlyDark = mixColor(mixColor(WOOD_EARLY_DARK, accent, 0.1), ink.bg, dim);
  const late = mixColor(mixColor(WOOD_LATE, accent, 0.12), ink.bg, dim);
  const scar = mixColor(WOOD_SCAR, accent, 0.08);
  const barkDark = mixColor(BARK_DARK, ink.bg, dim);
  const barkLight = mixColor(BARK_LIGHT, accent, 0.08);
  const alpha = Math.max(0.05, Math.min(1, Number.isFinite(env.alpha) ? env.alpha : 1));

  // ---- bark + drop shadow ----
  const barkT = 1 + bark / R;
  ctx.save();
  ctx.shadowColor = withAlpha(inkShadow(ink), ink.light ? 0.35 : 0.6);
  ctx.shadowBlur = mini ? 4 : 14;
  ctx.shadowOffsetY = mini ? 1.5 : 5;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = barkDark;
  ctx.beginPath();
  for (let j = 0; j < SEG * 2; j++) {
    // Rough bark: twice the segments, high-frequency seeded noise on the outer edge
    const jj = Math.floor(j / 2);
    const th = (j / (SEG * 2)) * Math.PI * 2;
    const r = (R * shp[jj]! + bark * (0.75 + 0.25 * Math.sin(th * 37 + 1.3) + (rng() - 0.5) * 0.35));
    const x = cx + Math.cos(th) * r;
    const y = cy + Math.sin(th) * r;
    if (j === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Bark ridges
  if (!mini) {
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = barkLight;
    ctx.lineWidth = 1;
    const ridges = Math.round(Math.min(140, 2 * Math.PI * rTotal / 5));
    ctx.beginPath();
    for (let k = 0; k < ridges; k++) {
      const j = Math.floor((k / ridges) * SEG);
      const th = (j / SEG) * Math.PI * 2 + (rng() - 0.5) * 0.03;
      const r0 = R * shp[j]! + bark * 0.15;
      const r1 = r0 + bark * (0.35 + rng() * 0.4);
      ctx.moveTo(cx + Math.cos(th) * r0, cy + Math.sin(th) * r0);
      ctx.lineTo(cx + Math.cos(th) * r1, cy + Math.sin(th) * r1);
    }
    ctx.stroke();
  }
  // Cambium (thin pale line under the bark)
  ctx.globalAlpha = alpha;
  ctx.fillStyle = mixColor(late, barkLight, 0.5);
  path(barkT - (bark / R) * 0.25);
  ctx.fill();

  // ---- rings, outermost first: latewood band then earlywood inside it ----
  for (let i = n - 1; i >= 0; i--) {
    const ring = rings[i]!;
    const wPx = (ring.outer - ring.inner) * R;
    const nextW = i + 1 < n ? (rings[i + 1]!.outer - rings[i + 1]!.inner) * R : wPx;
    const jitAmp = mini ? 0 : Math.min(2.5, Math.min(wPx, nextW) * 0.18);
    const jit = ringJit[i];
    const pos = ring.value > 0;
    const t = vmax > 0 ? Math.max(0, ring.value) / vmax : 0;
    // Fill the whole ring dark first (scars stay all-dark), then earlywood inside
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pos ? late : scar;
    path(ring.outer, jitAmp, jit);
    ctx.fill();
    if (pos) {
      // Latewood: a dark edge ~30% of the ring, kept between ~1px and 5px (half the ring at most)
      const lateFrac = wPx > 0 ? Math.min(0.5, Math.max(1.1, Math.min(wPx * 0.3, mini ? 2.5 : 5)) / wPx) : 0.5;
      const e = ring.inner + (ring.outer - ring.inner) * (1 - lateFrac);
      // Wider (bigger value) rings get paler earlywood, plus a touch of seeded grain variance
      const grain = (rng() - 0.5) * 0.12;
      ctx.fillStyle = mixColor(earlyDark, earlyLight, Math.max(0, Math.min(1, 0.25 + 0.7 * t + grain)));
      path(e, jitAmp * 0.6, jit);
      ctx.fill();
      // Wide rings: faint inner grain lines so broad earlywood isn't flat
      if (!mini && wPx > 9) {
        const lines = Math.min(4, Math.floor(wPx / 6));
        ctx.strokeStyle = withAlpha(late, 0.22);
        ctx.lineWidth = 0.6;
        for (let k = 1; k <= lines; k++) {
          const f = ring.inner + (e - ring.inner) * (k / (lines + 1)) + (rng() - 0.5) * 0.002;
          path(f, jitAmp * 0.4, jit);
          ctx.stroke();
        }
      }
    }
  }
  // Pith
  const pithR = Math.max(0.6, Math.min(R * 0.03, (rings[0]!.outer * R) * 0.35));
  {
    const [px, py] = pt(0, 0, 0);
    ctx.fillStyle = PITH;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(px, py, pithR, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- texture: medullary rays + checking cracks + sheen ----
  if (!mini) {
    ctx.save();
    path(1);
    ctx.clip();
    ctx.strokeStyle = withAlpha(RAY, 0.16);
    ctx.lineWidth = 0.7;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    const [px, py] = pt(0, 0, 0);
    const rays = 46;
    for (let k = 0; k < rays; k++) {
      const th = rng() * Math.PI * 2;
      const r0 = R * (0.05 + rng() * 0.5);
      const r1 = Math.min(R * 1.05, r0 + R * (0.08 + rng() * 0.35));
      ctx.moveTo(px + Math.cos(th) * r0, py + Math.sin(th) * r0);
      ctx.lineTo(px + Math.cos(th) * r1, py + Math.sin(th) * r1);
    }
    ctx.stroke();
    // Sheen: soft top-left highlight, darker bottom-right
    const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R * 1.1);
    g.addColorStop(0, withAlpha(RAY, 0.22));
    g.addColorStop(0.55, withAlpha(RAY, 0));
    g.addColorStop(1, withAlpha(BARK_DARK, 0.22));
    ctx.fillStyle = g;
    ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
    ctx.restore();
  }
  // Cracks (radial checks from the bark inward) — 2 full size, 1 on minis
  const cracks = mini ? 1 : 2;
  ctx.globalAlpha = alpha * 0.92;
  ctx.fillStyle = CRACK;
  for (let c = 0; c < cracks; c++) {
    const th0 = rng() * Math.PI * 2;
    const depth = 0.35 + rng() * 0.25;
    const steps = mini ? 4 : 9;
    const half = Math.max(0.8, R * (mini ? 0.025 : 0.018));
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    let th = th0;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const r = R * (1.02 - f * depth);
      th += (rng() - 0.5) * 0.05;
      const wid = half * (1 - f) + 0.2;
      const nx = -Math.sin(th);
      const ny = Math.cos(th);
      const x = cx + Math.cos(th) * r;
      const y = cy + Math.sin(th) * r;
      left.push([x + nx * wid, y + ny * wid]);
      right.push([x - nx * wid, y - ny * wid]);
    }
    ctx.beginPath();
    left.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let k = right.length - 1; k >= 0; k--) ctx.lineTo(right[k]![0], right[k]![1]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // ---- hover hits: one full annulus per ring (nominal radii around the outer center) ----
  const summaryCols = [fieldName(env, xi), measureTitle];
  for (const ring of rings) {
    const r0 = Math.max(0, ring.inner * R);
    const r1 = Math.max(r0 + 0.5, ring.outer * R);
    if (!Number.isFinite(r0) || !Number.isFinite(r1)) continue;
    hitArc(env, cx, cy, r0, r1, -Math.PI / 2, (Math.PI * 3) / 2, [[xi, ring.key]], firstRowIndex(rows, xi, ring.key), {
      columns: summaryCols,
      row: [ring.label, ring.value],
    });
  }

  if (mini) return;

  // ---- notable rings with leader lines ----
  type Note = { ring: Ring; title: string; side: 1 | -1; th: number };
  const notesL: Note[] = [];
  let iMax = 0;
  let iMin = 0;
  rings.forEach((r, i) => {
    if (r.value > rings[iMax]!.value) iMax = i;
    if (r.value < rings[iMin]!.value) iMin = i;
  });
  const flat = rings[iMax]!.value === rings[iMin]!.value;
  if (flat) {
    notesL.push({ ring: rings[n - 1]!, title: n > 1 ? "All rings equal" : "Only ring", side: 1, th: -0.55 });
  } else {
    notesL.push({ ring: rings[iMax]!, title: "Widest", side: 1, th: -0.5 });
    notesL.push({ ring: rings[iMin]!, title: rings[iMin]!.value > 0 ? "Narrowest" : "Lowest (scar)", side: -1, th: Math.PI + 0.5 });
    if (iMax !== n - 1 && iMin !== n - 1) notesL.push({ ring: rings[n - 1]!, title: "Latest", side: 1, th: 0.55 });
  }
  const textH = fontPx(labelFont) + lineH + 2;
  const placed: { side: number; y: number }[] = [];
  for (const note of notesL) {
    const ring = note.ring;
    const tMid = (ring.inner + ring.outer) / 2;
    const j = ((Math.round((note.th / (Math.PI * 2)) * SEG) % SEG) + SEG) % SEG;
    const [ax, ay] = pt(tMid, j, 0);
    const outerR = R * shp[j]! + bark + 8;
    const ex = cx + cosT[j]! * outerR;
    let ey = cy + sinT[j]! * outerR;
    ey = Math.max(top + textH / 2, Math.min(bottom - textH / 2, ey));
    for (const p of placed) if (p.side === note.side && Math.abs(p.y - ey) < textH + 4) ey = p.y + (ey >= p.y ? 1 : -1) * (textH + 4);
    ey = Math.max(top + textH / 2, Math.min(bottom - textH / 2, ey));
    placed.push({ side: note.side, y: ey });
    const lx = note.side > 0 ? Math.max(ex, cx + rTotal * SHAPE_MAX + 10) : Math.min(ex, cx - rTotal * SHAPE_MAX - 10);
    // Leader: dot on the ring, line out past the bark, short horizontal run
    ctx.strokeStyle = withAlpha(ink.text, 0.75);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ex, ey);
    ctx.lineTo(lx, ey);
    ctx.stroke();
    ctx.fillStyle = ink.bg;
    ctx.beginPath();
    ctx.arc(ax, ay, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ink.text;
    ctx.stroke();
    const tx = lx + note.side * 4;
    const avail = note.side > 0 ? env.w - tx - 4 : tx - 4;
    if (avail < 24) continue;
    ctx.textAlign = note.side > 0 ? "left" : "right";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = ink.text;
    ctx.font = labelFont;
    ctx.fillText(fitTextEllipsis(ctx, `${note.title}: ${ring.label}`, avail), tx, ey);
    ctx.textBaseline = "top";
    ctx.fillStyle = ink.muted;
    ctx.font = smallFont;
    ctx.fillText(fitTextEllipsis(ctx, `${artValueLabel(ring.value)} ${measureTitle}`.trim(), avail), tx, ey + 2);
  }

  // ---- footer: width scale + notes ----
  let fy = bottom + 6;
  const fx = plot.left + 2;
  if (showScale && pxPerUnit > 0 && vmax > 0) {
    // Reference value: largest 1/2/5 × 10^k not above the widest ring; the bar
    // is drawn at the rings' own px-per-unit, magnified by a stated zoom when thin.
    const mag = 10 ** Math.floor(Math.log10(vmax));
    const ref = [5, 2, 1].map((m) => m * mag).find((v) => v <= vmax) ?? vmax;
    const trueLen = ref * pxPerUnit;
    const zoom = trueLen >= 24 ? 1 : [2, 5, 10, 20, 50, 100, 200, 500, 1000].find((z) => trueLen * z >= 24) ?? 1000;
    const len = Math.max(1, Math.min(pw * 0.4, trueLen * zoom));
    if (Number.isFinite(len) && Number.isFinite(ref)) {
      const barH = Math.max(6, Math.min(10, lineH * 0.5));
      const by = fy + (lineH - barH) / 2;
      const grad = ctx.createLinearGradient(fx, 0, fx + len, 0);
      grad.addColorStop(0, earlyLight);
      grad.addColorStop(0.7, earlyDark);
      grad.addColorStop(1, late);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = grad;
      ctx.fillRect(fx, by, len, barH);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = withAlpha(ink.text, 0.6);
      ctx.lineWidth = 1;
      ctx.strokeRect(fx + 0.5, by + 0.5, Math.max(1, len - 1), barH - 1);
      ctx.fillStyle = ink.muted;
      ctx.font = smallFont;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const sx = fx + len + 6;
      ctx.fillText(fitTextEllipsis(ctx, `ring width for ${formatAxisValue(ref)} ${measureTitle}${zoom > 1 ? ` (shown ×${zoom})` : ""}`, Math.max(20, plot.right - sx)), sx, fy + lineH / 2);
    }
    fy += scaleH;
  } else if (showScale) {
    fy += scaleH;
  }
  ctx.fillStyle = ink.muted;
  ctx.font = smallFont;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  footLines.forEach((line, k) => ctx.fillText(line, fx, fy + k * lineH));
}
