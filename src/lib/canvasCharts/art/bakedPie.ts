// =================================================================
// Loom — Baked pie (art chart)
// =================================================================
// A pie chart drawn as a real baked pie seen from above: a crimped golden
// crust rim, one filling per slice (cherry, blueberry, apple, pumpkin, key
// lime, pecan — each tinted toward the palette color for that slice), a
// woven lattice over the largest slice, cut gaps between slices, the largest
// slice "served" (pulled out), and a dusting of sugar.
//
// Truthful: slice angle is proportional to the aggregated value (positive
// values only; zero / negative categories are listed in a footer note), the
// legend lists every slice with value + share, and slices past Top N are
// baked into one plain-crumb "N more" slice for additive aggregates (sum /
// count) so shares stay honest — or noted as hidden for non-additive ones.
//
// Encoding: xi = slice category, yi = measure aggregated by
// env.opts.yAggregate (count when -1). ci / si unused.
// All procedural texture is seeded (artRandom) so repaints are stable.
// =================================================================
import { formatAxisValue } from "../../chartAxes";
import { inkShadow, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum } from "../../oddChartsRec";
import { basePlot, cardLabelBudget, cardLabelPx, fieldName, firstRowIndex, hitArc, hitRect, notesSuppressed, oddFont, percentLabel, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, hashString } from "./artShared";

// ---- Artistic material constants (procedural tints, not UI colors) ---------
const CRUST_LIGHT = "#f6d08a";
const CRUST_MID = "#dc9c4e";
const CRUST_DARK = "#97561f";
const CRUST_BURNT = "#6e3a12";
const TIN = "#9aa3ad";
const GLOSS = "#fffaf0";
const SUGAR = "#fffdf8";
const CRUMB = "#c99a5c";
const LIME_ZEST = "#2f6b1f";

type Texture = "cherry" | "berry" | "apple" | "custard" | "lime" | "pecan";
const FILLINGS: { name: string; base: string; tex: Texture }[] = [
  { name: "cherry", base: "#a3182c", tex: "cherry" },
  { name: "blueberry", base: "#383c86", tex: "berry" },
  { name: "apple", base: "#d6a656", tex: "apple" },
  { name: "pumpkin", base: "#cf7a2e", tex: "custard" },
  { name: "key lime", base: "#cbdc84", tex: "lime" },
  { name: "pecan", base: "#7a4520", tex: "pecan" },
];
/** How strongly the palette color for a slice pulls its filling tint. */
const PALETTE_PULL = 0.24;

type Slice = {
  label: string;
  value: number;
  share: number;
  a0: number;
  a1: number;
  color: string;
  tex: Texture | "crumb";
  /** Raw category for hit matching; null for the aggregated "N more" slice. */
  key: string | null;
  pulled: boolean;
};

export function drawBakedPie(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Baked pie needs a category column";
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const nonPositive = all.length - positive.length;
  if (!positive.length) {
    return all.length ? "Nothing to bake: every slice is zero or negative" : "Nothing to bake: no category values";
  }

  const cap = artCap(env, env.mini ? 8 : 10);
  const shown = positive.slice(0, cap);
  const rest = positive.slice(cap);
  const additive = how === "sum" || how === "count";
  const restTotal = rest.reduce((a, [, v]) => a + v, 0);
  const lumpRest = rest.length > 0 && additive && Number.isFinite(restTotal) && restTotal > 0;

  const entries: { label: string; value: number; key: string | null }[] = shown.map(([k, v]) => ({ label: k, value: v, key: k }));
  if (lumpRest) entries.push({ label: `${rest.length} more`, value: restTotal, key: null });
  const total = entries.reduce((a, e) => a + e.value, 0);
  if (!(total > 0) || !Number.isFinite(total)) return "Nothing to bake: values are not finite";

  // ---- Layout -------------------------------------------------------------
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);
  const showLegend = !env.mini && env.opts.legendPosition !== "none";
  const notes: string[] = [];
  if (rest.length && !lumpRest) notes.push(`${rest.length} more not shown (Top ${cap})`);
  if (nonPositive > 0) notes.push(`${nonPositive} zero/negative ${nonPositive === 1 ? "category" : "categories"} left out`);
  const card = !!env.card?.cardMode;
  const fs = env.mini ? 0 : fontPx(oddFont(env, cardLabelPx(env, 12)));
  const footerH = env.mini || notesSuppressed(env) ? 0 : fs + 10;
  let legendW = 0;
  // Link cards: the pie sits in a centred square and the recipe card takes the right side.
  if (showLegend) legendW = card ? Math.max(0, (pw - Math.min(pw, ph)) / 2) : pw > 420 ? Math.min(260, pw * 0.38) : 0;
  const legendBelow = showLegend && legendW === 0;
  const legendRowH = fs + 9;
  const belowH = legendBelow ? Math.min(ph * 0.4, (Math.min(entries.length, 4) + 0.3) * legendRowH) : 0;
  const pieBox = {
    left: plot.left + (card ? legendW : 0),
    top: plot.top,
    right: plot.right - legendW,
    bottom: plot.bottom - footerH - belowH,
  };
  const boxW = Math.max(1, pieBox.right - pieBox.left);
  const boxH = Math.max(1, pieBox.bottom - pieBox.top);
  const pullFrac = entries.length > 1 ? 0.075 : 0;
  // Plate extends ~6% beyond the crust; pulled slice extends pullFrac.
  const R = Math.max(4, (Math.min(boxW, boxH) / 2 - (env.mini ? 1 : 4)) / (1.06 + pullFrac));
  const cx = pieBox.left + boxW / 2;
  const cy = pieBox.top + boxH / 2;
  const Rf = R * 0.82; // filling radius (inside the crust rim)
  const alpha = Math.max(0, Math.min(1, env.alpha));

  // ---- Slices: angle ∝ value, starting at 12 o'clock -----------------------
  const slices: Slice[] = [];
  let acc = -Math.PI / 2;
  entries.forEach((e, i) => {
    const span = (e.value / total) * Math.PI * 2;
    const f = FILLINGS[i % FILLINGS.length]!;
    const pal = env.colors[i % Math.max(1, env.colors.length)] ?? env.single;
    slices.push({
      label: e.label,
      value: e.value,
      share: e.value / total,
      a0: acc,
      a1: acc + span,
      color: e.key == null ? mixColor(CRUMB, inkTint(env.ink, 0.5), 0.25) : mixColor(f.base, pal, PALETTE_PULL),
      tex: e.key == null ? "crumb" : f.tex,
      key: e.key,
      pulled: i === 0 && entries.length > 1,
    });
    acc += span;
  });

  // ---- Pie tin / plate + cast shadow ----------------------------------------
  const tin = mixColor(TIN, env.ink.bg, env.ink.light ? 0.35 : 0.55);
  const tinRim = mixColor(tin, inkShadow(env.ink), 0.35);
  ctx.save();
  ctx.globalAlpha = Math.max(0.15, alpha) * 0.5;
  ctx.fillStyle = withAlpha(inkShadow(env.ink), env.ink.light ? 0.28 : 0.55);
  ctx.beginPath();
  ctx.ellipse(cx + R * 0.04, cy + R * 0.07, R * 1.07, R * 1.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = alpha;
  const tinGrad = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R * 1.06);
  tinGrad.addColorStop(0, mixColor(tin, GLOSS, 0.35));
  tinGrad.addColorStop(0.85, tin);
  tinGrad.addColorStop(1, tinRim);
  ctx.fillStyle = tinGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = withAlpha(tinRim, 0.9);
  ctx.lineWidth = Math.max(0.5, R * 0.012);
  ctx.stroke();
  // Fluted tin ridges
  if (!env.mini) {
    ctx.strokeStyle = withAlpha(tinRim, 0.35);
    ctx.lineWidth = 1;
    const ridges = Math.max(24, Math.round(R / 3));
    ctx.beginPath();
    for (let k = 0; k < ridges; k++) {
      const a = (k / ridges) * Math.PI * 2;
      ctx.moveTo(cx + Math.cos(a) * R * 0.99, cy + Math.sin(a) * R * 0.99);
      ctx.lineTo(cx + Math.cos(a) * R * 1.05, cy + Math.sin(a) * R * 1.05);
    }
    ctx.stroke();
  }
  // Dark pie-dish interior that shows through the cut gaps.
  ctx.fillStyle = mixColor(CRUST_BURNT, inkShadow(env.ink), 0.45);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.985, 0, Math.PI * 2);
  ctx.fill();

  // ---- Each slice -------------------------------------------------------------
  const gapPx = env.mini ? Math.max(0.8, R * 0.025) : Math.max(1.5, R * 0.018);
  const scallops = Math.max(14, Math.round((Math.PI * 2 * R) / (env.mini ? 9 : 13)));
  const crimpR = (a: number) => R * (0.95 + 0.05 * Math.abs(Math.cos((a * scallops) / 2)));
  const draws = slices.length > 1 ? [...slices.slice(1), slices[0]!] : slices; // pulled slice painted last (on top)
  for (const s of draws) {
    const span = s.a1 - s.a0;
    const mid = (s.a0 + s.a1) / 2;
    const gapA = slices.length > 1 ? Math.min(gapPx / R, span * 0.18) : 0;
    const b0 = s.a0 + gapA / 2;
    const b1 = s.a1 - gapA / 2;
    const push = (slices.length > 1 ? gapPx * 0.6 : 0) + (s.pulled ? R * pullFrac : 0);
    const ox = cx + Math.cos(mid) * push;
    const oy = cy + Math.sin(mid) * push;
    const full = slices.length === 1;

    const wedgePath = (outer: (a: number) => number) => {
      ctx.beginPath();
      if (!full) ctx.moveTo(ox, oy);
      const steps = Math.max(4, Math.ceil((b1 - b0) / (Math.PI * 2) * scallops * 6));
      for (let k = 0; k <= steps; k++) {
        const a = b0 + ((b1 - b0) * k) / steps;
        const r = outer(a);
        if (full && k === 0) ctx.moveTo(ox + Math.cos(a) * r, oy + Math.sin(a) * r);
        else ctx.lineTo(ox + Math.cos(a) * r, oy + Math.sin(a) * r);
      }
      ctx.closePath();
    };

    // Lifted shadow for the served slice.
    if (s.pulled) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.55;
      ctx.translate(R * 0.035, R * 0.05);
      ctx.fillStyle = withAlpha(inkShadow(env.ink), env.ink.light ? 0.45 : 0.8);
      wedgePath(crimpR);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    wedgePath(crimpR);
    ctx.clip();

    // Crust: golden radial bake, darker at the outer edge.
    const crust = ctx.createRadialGradient(ox, oy, Rf * 0.9, ox, oy, R);
    crust.addColorStop(0, CRUST_MID);
    crust.addColorStop(0.35, CRUST_LIGHT);
    crust.addColorStop(0.8, CRUST_MID);
    crust.addColorStop(1, CRUST_DARK);
    ctx.fillStyle = crust;
    ctx.fillRect(ox - R * 1.1, oy - R * 1.1, R * 2.2, R * 2.2);
    const rng = artRandom(hashString(`pie:${s.label}:${env.mini ? 1 : 0}`));
    if (!env.mini) drawCrustDetail(ctx, rng, ox, oy, R, Rf, b0, b1, scallops);

    // Filling (clipped to the inner circle).
    ctx.save();
    ctx.beginPath();
    if (!full) ctx.moveTo(ox, oy);
    ctx.arc(ox, oy, Rf, b0, b1);
    ctx.closePath();
    ctx.clip();
    drawFilling(ctx, s, rng, ox, oy, Rf, b0, b1, env.mini);
    // Lattice over the largest slice.
    if (s === slices[0] && s.key != null && span > 0.35) drawLattice(ctx, ox, oy, Rf, mid, R, env.mini);
    ctx.restore();

    // Inner crust lip shading.
    ctx.strokeStyle = withAlpha(CRUST_DARK, 0.45);
    ctx.lineWidth = Math.max(0.6, R * 0.02);
    ctx.beginPath();
    ctx.arc(ox, oy, Rf + ctx.lineWidth / 2, b0, b1);
    ctx.stroke();

    // Sugar dusting.
    drawSugar(ctx, rng, ox, oy, R, b0, b1, env.mini);
    ctx.restore();

    // Cut edges: a darker cross-section line along each radial cut.
    if (!full) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = withAlpha(mixColor(s.color, CRUST_BURNT, 0.55), 0.85);
      ctx.lineWidth = Math.max(0.6, R * 0.012);
      ctx.beginPath();
      for (const a of [b0, b1]) {
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(a) * crimpR(a), oy + Math.sin(a) * crimpR(a));
      }
      ctx.stroke();
      ctx.restore();
    }

    // Hover target.
    const summary = { columns: [fieldName(env, xi), artMeasureTitle(env, yi)], row: [s.label, s.value] as (string | number)[] };
    if (s.key != null) {
      const a0h = full ? -Math.PI / 2 : b0;
      const a1h = full ? Math.PI * 1.5 : b1;
      hitArc(env, ox, oy, 0, R, a0h, a1h, [[xi, s.key]], firstRowIndex(rows, xi, s.key), summary);
    }
  }

  if (env.mini) return;

  // ---- Percent tags on roomy slices ------------------------------------------
  // With the legend hidden, tags are the only place slice names appear, so they carry the name.
  const nameTags = !showLegend;
  if (env.opts.showDataLabels !== false || nameTags) {
    ctx.font = oddFont(env, cardLabelPx(env, 12), 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const s of slices) {
      const span = s.a1 - s.a0;
      const mid = (s.a0 + s.a1) / 2;
      const pct = env.opts.showDataLabels !== false ? percentLabel(s.share) : "";
      const room = slices.length === 1 ? Rf * 1.4 : Math.max(24, span * Rf * 0.6 * 0.9 - 10);
      const txt = nameTags
        ? [fitTextEllipsis(ctx, s.label, Math.max(24, room - (pct ? ctx.measureText(` · ${pct}`).width : 0))), pct].filter(Boolean).join(" · ")
        : pct;
      const tw = ctx.measureText(txt).width + 10;
      const th = fs + 6;
      // Need room along the arc at the tag radius.
      const tagR = slices.length === 1 ? 0 : Rf * 0.6;
      if (slices.length > 1 && span * tagR < tw * 0.9) continue;
      if (Rf < 40) continue;
      const push = (slices.length > 1 ? gapPx * 0.6 : 0) + (s.pulled ? R * pullFrac : 0);
      const tx = cx + Math.cos(mid) * (push + tagR);
      const ty = cy + Math.sin(mid) * (push + tagR);
      ctx.fillStyle = withAlpha(env.ink.bg, 0.9);
      ctx.strokeStyle = withAlpha(inkTint(env.ink, 0.45), 0.9);
      ctx.lineWidth = 1;
      roundRect(ctx, tx - tw / 2, ty - th / 2, tw, th, th / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = env.ink.text;
      ctx.fillText(txt, tx, ty + 0.5);
    }
  }

  // ---- Legend (recipe card) --------------------------------------------------
  if (showLegend) {
    const lx = legendBelow ? plot.left : pieBox.right + 12;
    const ly = legendBelow ? pieBox.bottom + 4 : plot.top + 4;
    const lw = legendBelow ? pw : Math.max(40, legendW - 12);
    const maxRows = Math.max(1, Math.floor((legendBelow ? belowH : ph - footerH - 8) / legendRowH));
    const cols = legendBelow ? Math.max(1, Math.min(3, Math.floor(lw / 180))) : 1;
    const colW = lw / cols;
    const capacity = Math.min(maxRows * cols, card ? cardLabelBudget(env) : Infinity);
    const list = slices.slice(0, entries.length > capacity ? capacity - 1 : capacity);
    // Vertically center a side legend next to the pie.
    const usedRows = Math.min(maxRows, Math.ceil((list.length + (entries.length > list.length ? 1 : 0)) / cols));
    const y0 = legendBelow ? ly : Math.max(ly, cy - (usedRows * legendRowH) / 2);
    ctx.textBaseline = "middle";
    list.forEach((s, i) => {
      const col = Math.floor(i / maxRows);
      const row = i % maxRows;
      const x = lx + col * colW;
      const y = y0 + row * legendRowH + legendRowH / 2;
      const sw = Math.min(8, fs * 0.45);
      ctx.fillStyle = CRUST_MID;
      ctx.beginPath();
      ctx.arc(x + sw, y, sw, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(x + sw, y, sw * 0.68, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      const valTxt = `${formatAxisValue(s.value)} · ${percentLabel(s.share)}`;
      ctx.font = oddFont(env, cardLabelPx(env, 12), 400);
      const vw = ctx.measureText(valTxt).width;
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "right";
      ctx.fillText(valTxt, x + colW - 6, y);
      ctx.font = oddFont(env, cardLabelPx(env, 12), 600);
      ctx.fillStyle = env.ink.text;
      ctx.textAlign = "left";
      const labelW = Math.max(10, colW - 6 - vw - sw * 2 - 14);
      ctx.fillText(fitTextEllipsis(ctx, s.label, labelW), x + sw * 2 + 6, y);
      if (s.key != null) {
        const summary = { columns: [fieldName(env, xi), artMeasureTitle(env, yi)], row: [s.label, s.value] as (string | number)[] };
        hitRect(env, x, y - legendRowH / 2, colW - 4, legendRowH, [[xi, s.key]], firstRowIndex(rows, xi, s.key), summary);
      }
    });
    if (list.length < slices.length) {
      const i = list.length;
      const col = Math.floor(i / maxRows);
      const row = i % maxRows;
      ctx.font = oddFont(env, cardLabelPx(env, 12), 400);
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "left";
      ctx.fillText(`+${slices.length - list.length} more slices`, lx + col * colW + 4, y0 + row * legendRowH + legendRowH / 2);
    }
  }

  // ---- Footer: what the slices measure + honesty notes ------------------------
  if (notesSuppressed(env)) return;
  ctx.font = oddFont(env, 11, 400);
  ctx.fillStyle = env.ink.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const caption = [`Slices: ${artMeasureTitle(env, yi)} by ${fieldName(env, xi) || "category"}`, ...notes].join(" · ");
  ctx.fillText(fitTextEllipsis(ctx, caption, pw), plot.left, plot.bottom - 3);
}

// ---- Procedural layers ------------------------------------------------------

function drawCrustDetail(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  ox: number,
  oy: number,
  R: number,
  Rf: number,
  b0: number,
  b1: number,
  scallops: number,
): void {
  // Crimp pinches: a short dark groove at each scallop valley.
  ctx.strokeStyle = withAlpha(CRUST_DARK, 0.5);
  ctx.lineWidth = Math.max(0.8, R * 0.012);
  ctx.beginPath();
  const step = (Math.PI * 2) / scallops;
  const start = Math.ceil((b0 - step / 2) / step) * step + step / 2;
  for (let a = start; a < b1; a += step) {
    ctx.moveTo(ox + Math.cos(a) * R * 0.955, oy + Math.sin(a) * R * 0.955);
    ctx.lineTo(ox + Math.cos(a) * (Rf + (R - Rf) * 0.35), oy + Math.sin(a) * (Rf + (R - Rf) * 0.35));
  }
  ctx.stroke();
  // Highlight ridge on each scallop crown.
  ctx.strokeStyle = withAlpha(GLOSS, 0.35);
  ctx.lineWidth = Math.max(0.8, R * 0.014);
  ctx.beginPath();
  for (let a = start - step / 2; a < b1; a += step) {
    if (a < b0) continue;
    ctx.moveTo(ox + Math.cos(a - step * 0.2) * R * 0.92, oy + Math.sin(a - step * 0.2) * R * 0.92);
    ctx.lineTo(ox + Math.cos(a + step * 0.2) * R * 0.92, oy + Math.sin(a + step * 0.2) * R * 0.92);
  }
  ctx.stroke();
  // Browned blisters.
  const n = Math.min(80, Math.round(((b1 - b0) / (Math.PI * 2)) * R * 0.9));
  for (let k = 0; k < n; k++) {
    const a = b0 + rng() * (b1 - b0);
    const r = Rf + (R - Rf) * (0.15 + rng() * 0.8);
    const sz = R * (0.006 + rng() * 0.014);
    ctx.fillStyle = withAlpha(rng() < 0.7 ? CRUST_DARK : CRUST_BURNT, 0.25 + rng() * 0.35);
    ctx.beginPath();
    ctx.arc(ox + Math.cos(a) * r, oy + Math.sin(a) * r, sz, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFilling(
  ctx: CanvasRenderingContext2D,
  s: Slice,
  rng: () => number,
  ox: number,
  oy: number,
  Rf: number,
  b0: number,
  b1: number,
  mini: boolean,
): void {
  const base = s.color;
  const dark = mixColor(base, CRUST_BURNT, 0.38);
  const light = mixColor(base, GLOSS, 0.22);
  const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, Rf);
  g.addColorStop(0, light);
  g.addColorStop(0.6, base);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.fillRect(ox - Rf, oy - Rf, Rf * 2, Rf * 2);

  const frac = (b1 - b0) / (Math.PI * 2);
  const area = frac * Rf * Rf; // ∝ wedge area
  const pt = (rMin = 0.05): [number, number] => {
    const r = Rf * Math.sqrt(rMin + rng() * (1 - rMin));
    const a = b0 + rng() * (b1 - b0);
    return [ox + Math.cos(a) * r, oy + Math.sin(a) * r];
  };
  const budget = (per: number, max: number) => Math.min(mini ? Math.ceil(max / 4) : max, Math.ceil(area / per));

  // Fine speckle noise for every filling.
  const specks = budget(mini ? 60 : 18, 260);
  for (let k = 0; k < specks; k++) {
    const [x, y] = pt();
    ctx.fillStyle = withAlpha(rng() < 0.8 ? dark : light, 0.2 + rng() * 0.3);
    ctx.fillRect(x, y, 1 + rng() * 1.2, 1 + rng() * 1.2);
  }

  const u = Rf / 100; // texture unit
  switch (s.tex) {
    case "cherry": {
      const n = budget(mini ? 700 : 110, 70);
      for (let k = 0; k < n; k++) {
        const [x, y] = pt(0.02);
        const r = u * (6.5 + rng() * 4);
        blob(ctx, x, y, r, mixColor(base, CRUST_BURNT, 0.25 + rng() * 0.2), withAlpha(GLOSS, 0.65));
      }
      break;
    }
    case "berry": {
      const n = budget(mini ? 400 : 60, 140);
      for (let k = 0; k < n; k++) {
        const [x, y] = pt(0.02);
        const r = u * (3.8 + rng() * 2.2);
        blob(ctx, x, y, r, mixColor(base, CRUST_BURNT, 0.35 * rng()), withAlpha(mixColor(GLOSS, base, 0.3), 0.55));
      }
      break;
    }
    case "apple": {
      const n = budget(mini ? 500 : 90, 80);
      ctx.lineWidth = Math.max(0.6, u * 0.8);
      for (let k = 0; k < n; k++) {
        const [x, y] = pt(0.02);
        const rot = rng() * Math.PI;
        ctx.fillStyle = mixColor(light, GLOSS, 0.2 + rng() * 0.2);
        ctx.strokeStyle = withAlpha(dark, 0.6);
        ctx.beginPath();
        ctx.ellipse(x, y, u * (7 + rng() * 3), u * (2.2 + rng()), rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case "custard": {
      // Smooth: cinnamon speckle + a swirl of cream.
      const n = budget(mini ? 200 : 30, 120);
      ctx.fillStyle = withAlpha(CRUST_BURNT, 0.45);
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const [x, y] = pt();
        ctx.moveTo(x + u, y);
        ctx.arc(x, y, u * (0.6 + rng() * 0.8), 0, Math.PI * 2);
      }
      ctx.fill();
      if (!mini) {
        ctx.strokeStyle = withAlpha(GLOSS, 0.3);
        ctx.lineWidth = u * 1.5;
        ctx.beginPath();
        ctx.arc(ox, oy, Rf * 0.55, b0, b1);
        ctx.stroke();
      }
      break;
    }
    case "lime": {
      // Zest curls + whipped-cream dollops.
      const n = budget(mini ? 400 : 60, 90);
      ctx.strokeStyle = withAlpha(mixColor(base, LIME_ZEST, 0.6), 0.75);
      ctx.lineWidth = Math.max(0.6, u * 0.9);
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const [x, y] = pt();
        const a = rng() * Math.PI * 2;
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + Math.cos(a) * u * 3, y + Math.sin(a + 1) * u * 3, x + Math.cos(a + 0.6) * u * 5, y + Math.sin(a + 0.6) * u * 5);
      }
      ctx.stroke();
      // Piped whipped-cream rosettes along the crust edge.
      const dollops = mini ? 0 : Math.min(8, Math.max(1, Math.round(((b1 - b0) / (Math.PI * 2)) * 16)));
      for (let k = 0; k < dollops; k++) {
        const a = b0 + ((k + 0.5) / dollops) * (b1 - b0);
        const x = ox + Math.cos(a) * Rf * 0.86;
        const y = oy + Math.sin(a) * Rf * 0.86;
        blob(ctx, x, y, u * 4.5, mixColor(GLOSS, CRUST_LIGHT, 0.18), withAlpha(GLOSS, 0.95));
        ctx.strokeStyle = withAlpha(CRUST_MID, 0.45);
        ctx.lineWidth = Math.max(0.5, u * 0.6);
        ctx.beginPath();
        ctx.arc(x, y, u * 2.4, a, a + Math.PI * 1.4);
        ctx.stroke();
      }
      break;
    }
    case "pecan": {
      const n = budget(mini ? 700 : 120, 60);
      for (let k = 0; k < n; k++) {
        const [x, y] = pt(0.04);
        const rot = rng() * Math.PI;
        const nut = mixColor(base, CRUST_BURNT, 0.3 + rng() * 0.2);
        ctx.fillStyle = nut;
        ctx.beginPath();
        ctx.ellipse(x, y, u * 7, u * 3.6, rot, 0, Math.PI * 2);
        ctx.fill();
        if (!mini) {
          ctx.strokeStyle = withAlpha(CRUST_BURNT, 0.7);
          ctx.lineWidth = Math.max(0.5, u * 0.6);
          ctx.beginPath();
          for (const off of [-0.5, 0.5]) {
            ctx.moveTo(x + Math.cos(rot) * u * -5 + Math.cos(rot + Math.PI / 2) * u * off * 2.4, y + Math.sin(rot) * u * -5 + Math.sin(rot + Math.PI / 2) * u * off * 2.4);
            ctx.lineTo(x + Math.cos(rot) * u * 5 + Math.cos(rot + Math.PI / 2) * u * off * 2.4, y + Math.sin(rot) * u * 5 + Math.sin(rot + Math.PI / 2) * u * off * 2.4);
          }
          ctx.stroke();
        }
      }
      break;
    }
    case "crumb": {
      const n = budget(mini ? 300 : 40, 160);
      for (let k = 0; k < n; k++) {
        const [x, y] = pt();
        ctx.fillStyle = withAlpha(rng() < 0.5 ? CRUST_LIGHT : CRUST_DARK, 0.6);
        ctx.beginPath();
        ctx.arc(x, y, u * (1.5 + rng() * 2.5), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  // Glossy glaze highlight (upper-left light source).
  const gl = ctx.createRadialGradient(ox - Rf * 0.35, oy - Rf * 0.4, 0, ox - Rf * 0.35, oy - Rf * 0.4, Rf * 0.9);
  gl.addColorStop(0, withAlpha(GLOSS, s.tex === "crumb" ? 0.08 : 0.24));
  gl.addColorStop(1, withAlpha(GLOSS, 0));
  ctx.fillStyle = gl;
  ctx.fillRect(ox - Rf, oy - Rf, Rf * 2, Rf * 2);
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, shine: string): void {
  const rr = Math.max(0.5, r);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, rr, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shine;
  ctx.beginPath();
  ctx.arc(x - rr * 0.35, y - rr * 0.35, rr * 0.3, 0, Math.PI * 2);
  ctx.fill();
}

function drawLattice(ctx: CanvasRenderingContext2D, ox: number, oy: number, Rf: number, mid: number, R: number, mini: boolean): void {
  const sw = R * (mini ? 0.09 : 0.075);
  const sp = sw * (mini ? 2.6 : 2.3);
  const L = R * 1.1;
  const n = Math.ceil(L / sp);
  const strip = CRUST_LIGHT;
  const edge = withAlpha(CRUST_DARK, 0.7);
  const shadow = withAlpha(CRUST_BURNT, 0.35);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(mid + Math.PI / 4);
  const drawA = (i: number, u0: number, u1: number) => {
    const v = i * sp - sw / 2;
    ctx.fillStyle = shadow;
    ctx.fillRect(u0, v + sw * 0.2, u1 - u0, sw);
    const g = ctx.createLinearGradient(0, v, 0, v + sw);
    g.addColorStop(0, mixColor(strip, GLOSS, 0.25));
    g.addColorStop(1, CRUST_MID);
    ctx.fillStyle = g;
    ctx.fillRect(u0, v, u1 - u0, sw);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(u0, v);
    ctx.lineTo(u1, v);
    ctx.moveTo(u0, v + sw);
    ctx.lineTo(u1, v + sw);
    ctx.stroke();
  };
  const drawB = (j: number) => {
    const u = j * sp - sw / 2;
    ctx.fillStyle = shadow;
    ctx.fillRect(u + sw * 0.2, -L, sw, 2 * L);
    const g = ctx.createLinearGradient(u, 0, u + sw, 0);
    g.addColorStop(0, mixColor(strip, GLOSS, 0.25));
    g.addColorStop(1, CRUST_MID);
    ctx.fillStyle = g;
    ctx.fillRect(u, -L, sw, 2 * L);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(u, -L);
    ctx.lineTo(u, L);
    ctx.moveTo(u + sw, -L);
    ctx.lineTo(u + sw, L);
    ctx.stroke();
  };
  for (let i = -n; i <= n; i++) drawA(i, -L, L);
  for (let j = -n; j <= n; j++) drawB(j);
  // Weave: every other crossing, the A strip goes back over the B strip.
  if (!mini) {
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        if ((((i + j) % 2) + 2) % 2 !== 0) continue;
        const u = j * sp;
        drawA(i, u - sw / 2 - sw * 0.3, u + sw / 2 + sw * 0.3);
      }
    }
  }
  ctx.restore();
}

function drawSugar(ctx: CanvasRenderingContext2D, rng: () => number, ox: number, oy: number, R: number, b0: number, b1: number, mini: boolean): void {
  const frac = (b1 - b0) / (Math.PI * 2);
  const n = Math.min(mini ? 30 : 420, Math.round(frac * R * R * (mini ? 0.02 : 0.05)));
  ctx.fillStyle = withAlpha(SUGAR, 0.75);
  ctx.beginPath();
  for (let k = 0; k < n; k++) {
    // Denser toward the upper-left where it was sifted.
    const r = R * Math.sqrt(rng());
    const a = b0 + rng() * (b1 - b0);
    const x = ox + Math.cos(a) * r;
    const y = oy + Math.sin(a) * r;
    if (rng() > 0.45 + 0.55 * Math.max(0, Math.cos(a + (3 * Math.PI) / 4))) continue;
    const sz = 0.5 + rng() * (mini ? 0.5 : 1.1);
    ctx.moveTo(x + sz, y);
    ctx.arc(x, y, sz, 0, Math.PI * 2);
  }
  ctx.fill();
}

function fontPx(font: string): number {
  const m = font.match(/(\d+(?:\.\d+)?)px/);
  const v = m ? parseFloat(m[1]!) : NaN;
  return Number.isFinite(v) && v > 0 ? v : 15;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
