// =================================================================
// Loom — Flower meadow (art chart)
// =================================================================
// A field of flowers leaning in a breeze. One flower per X category:
//   stem height  = aggregated Y (one shared px-per-unit scale across every
//                  depth row, so heights stay comparable; a wooden
//                  measuring stick reads the front row from its soil line)
//   bloom radius = mean of the Size field (area-true) — or Y when unset
//   petal color  = dominant Color category (palette), redundantly encoded
//                  by petal count + petal shape so it survives grayscale
// Depth rows: with many flowers, the meadow plants up to three rows; the
// largest values stand in front. Back rows are hazier and drawn smaller in
// bloom / stem width only — never in height.
// All texture comes from `artRandom` (seeded) so paints are deterministic.
// =================================================================
import { formatAxisValue, niceTicks } from "../../chartAxes";
import { categoryIndex, inkOn, inkShadow, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { chartTypeRamp } from "../../chartType";
import { groupSum, toNum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitCircle, notesSuppressed, oddFont, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, artValueLabel, drawArtLegend, hashString } from "./artShared";

// ---- Material tints (artistic base colors, always mixed with theme ink) ----
const SKY_DAY_TOP = "#9fcdf0";
const SKY_DAY_HORIZON = "#fbefd6";
const SKY_NIGHT_TOP = "#121a33";
const SKY_NIGHT_HORIZON = "#3b3460";
const SUN_GLOW = "#ffd36b";
const MOON_GLOW = "#e9ecff";
const HILL_FAR = "#9cc79a";
const HILL_NEAR = "#6fae6a";
const GRASS_DEEP = "#2f6b3a";
const GRASS_MID = "#4f8f45";
const GRASS_LIGHT = "#8cc56d";
const STEM_GREEN = "#3f7d3c";
const LEAF_GREEN = "#5c9e4c";
const FLOWER_HEART = "#f2b632";
const SEED_DARK = "#5b3a1a";
const TAG_WOOD = "#d2ad73";
const FIREFLY = "#f7f39a";

/** Petal count + shape cycle — tied to the palette slot so color is double-encoded. */
const PETAL_COUNTS = [5, 8, 6, 12, 7, 10, 9, 14];
type PetalStyle = "round" | "pointed" | "notched";
const PETAL_STYLES: PetalStyle[] = ["round", "pointed", "notched"];

type Flower = {
  label: string;
  value: number;
  bloomValue: number;
  group: string | null;
  colorIdx: number;
};

type Planted = Flower & {
  row: number;
  x: number;
  base: number;
  stem: number;
  lean: number;
  r: number;
  depth: number;
  haze: number;
  color: string;
};

const TAU = Math.PI * 2;

export function drawMeadow(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  si: number,
): string | void {
  if (xi < 0) return "Flower meadow needs a category column";
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const growing = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const unplanted = all.length - growing.length;
  const measure = artMeasureTitle(env, yi);
  if (!growing.length) {
    return all.length
      ? `No flowers to grow — every ${measure.toLowerCase()} is zero or negative`
      : "Nothing to plant — no categories with values";
  }
  const cap = artCap(env, env.mini ? 12 : 24);
  const kept = growing.slice(0, Math.max(1, cap));
  const more = growing.length - kept.length;

  // ---- per-flower color group (dominant by weight) + bloom measure ----
  const catIdx = categoryIndex(rows, ci);
  const keep = new Set(kept.map(([k]) => k));
  const groupW = new Map<string, Map<string, number>>();
  const bloomVals = new Map<string, { s: number; n: number }>();
  for (const r of rows) {
    const k = String(r[xi] ?? "");
    if (!keep.has(k)) continue;
    if (ci >= 0 && r[ci] != null && r[ci] !== "") {
      const g = String(r[ci]);
      const w = yi >= 0 ? Math.abs(toNum(r[yi])) : 1;
      let m = groupW.get(k);
      if (!m) groupW.set(k, (m = new Map()));
      m.set(g, (m.get(g) ?? 0) + (Number.isFinite(w) && w > 0 ? w : 1));
    }
    if (si >= 0) {
      const v = toNum(r[si]);
      if (Number.isFinite(v)) {
        const b = bloomVals.get(k) ?? { s: 0, n: 0 };
        b.s += v;
        b.n++;
        bloomVals.set(k, b);
      }
    }
  }
  const flowers: Flower[] = kept.map(([label, value], i) => {
    let group: string | null = null;
    const gm = groupW.get(label);
    if (gm) {
      let best = -Infinity;
      for (const [g, w] of gm) if (w > best) [best, group] = [w, g];
    }
    const colorIdx = group != null ? (catIdx.get(group) ?? 0) : i;
    const b = bloomVals.get(label);
    return { label, value, bloomValue: b && b.n ? b.s / b.n : NaN, group, colorIdx };
  });

  const { ink, mini } = env;
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);
  const fontPx = mini ? 0 : Math.max(11, chartTypeRamp(env.opts.axisFontSize).mark);
  const n = flowers.length;
  const seed = hashString(`meadow:${n}:${flowers.map((f) => f.label).join("|")}`);

  // ---- layout: depth rows, scale, slots ----
  const notes: string[] = [];
  if (more > 0) notes.push(`+${more} more not planted (Top ${kept.length})`);
  if (unplanted > 0) notes.push(`${unplanted} with zero or negative values left unplanted`);
  const noteH = !mini && notes.length ? fontPx + 6 : 0;
  const tagH = mini ? 0 : fontPx + 10;
  const showValues = !mini && env.opts.showDataLabels !== false;
  // Cards carry their own headline + insight, so the encoding caption is dropped there.
  const showCaption = !mini && !notesSuppressed(env);
  const captionH = showCaption ? fontPx + 8 : 0;

  // Ruler column (full size only).
  ctx.font = mini ? "10px sans-serif" : oddFont(env, 11);
  const vmax = flowers[0]!.value;
  const tickScale = niceTicks(0, vmax, ph > 260 ? 4 : 3, false);
  const tickLabels = tickScale.ticks.filter((t) => t >= 0 && t <= vmax + 1e-9).map((t) => formatAxisValue(t, tickScale.step));
  const rulerLabelW = mini ? 0 : Math.max(0, ...tickLabels.map((s) => ctx.measureText(s).width));
  const rulerW = mini || pw < 220 ? 0 : Math.ceil(rulerLabelW + 22);
  const fieldLeft = plot.left + rulerW + (mini ? 2 : 6);
  // Keep a sky column clear for the top-right color legend so blooms never hide under it.
  let legendW = 0;
  // drawPanelLegend falls back to top-right for any non-corner value ("auto", null).
  const lp = env.opts.legendPosition;
  const legendTopRight = lp !== "none" && !(lp === "top-left" || lp === "bottom-left" || lp === "bottom-right");
  if (!mini && ci >= 0 && legendTopRight) {
    const labels = [...catIdx.keys()].slice(0, 12);
    ctx.font = oddFont(env, 10);
    const tw = Math.max(ctx.measureText(fieldName(env, ci)).width, ...labels.map((l) => ctx.measureText(l).width), 0);
    legendW = Math.min(pw * 0.24, Math.min(150, tw) + 40);
  }
  const fieldW = Math.max(1, plot.right - fieldLeft - (mini ? 2 : 6) - legendW);

  const perRowMax = Math.max(3, Math.floor(fieldW / (mini ? 16 : 44)));
  const nRows = Math.min(mini ? 2 : 3, Math.max(1, Math.ceil(n / perRowMax)));
  const frontBase = plot.bottom - tagH - noteH - (mini ? 3 : 4);
  const rowGap = nRows > 1 ? Math.min(ph * (mini ? 0.12 : 0.1), mini ? 12 : Math.max(fontPx + 14, 34)) : 0;
  const perRow = Math.ceil(n / nRows);
  const rowsOf: Flower[][] = [];
  for (let r = 0; r < nRows; r++) rowsOf.push(flowers.slice(r * perRow, (r + 1) * perRow));
  const horizon = Math.max(plot.top + ph * 0.3, frontBase - rowGap * (nRows - 1) - Math.max(10, ph * 0.12));

  const slot0 = fieldW / Math.max(1, rowsOf[0]!.length);
  const rMax = Math.max(3, Math.min(slot0 * 0.42, ph * (mini ? 0.13 : 0.1), mini ? 14 : 36));
  const rMin = Math.max(2, rMax * 0.32);
  const bloomScale = bloomScaleOf(flowers, si, rMin, rMax);

  // One shared px-per-unit for every row: the smallest headroom/rowMax ratio wins.
  const topLimit = plot.top + captionH + (showValues ? fontPx + 4 : 2);
  let pxPerUnit = Infinity;
  rowsOf.forEach((fl, r) => {
    if (!fl.length) return;
    const depth = 1 - 0.16 * r;
    const avail = frontBase - r * rowGap - topLimit - rMax * depth;
    pxPerUnit = Math.min(pxPerUnit, Math.max(4, avail) / Math.max(1e-12, fl[0]!.value));
  });
  if (!Number.isFinite(pxPerUnit) || pxPerUnit <= 0) pxPerUnit = 0;

  const planted: Planted[][] = rowsOf.map((fl, r) => {
    const rnd = artRandom(seed + r * 977);
    const depth = 1 - 0.16 * r;
    const haze = 0.2 * r;
    const base = frontBase - r * rowGap;
    // Natural order inside a row (time / alpha) reads like a garden bed, not a sorted bar chart.
    const ordered = [...fl].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const slot = fieldW / Math.max(1, ordered.length);
    const stagger = r % 2 ? slot * 0.5 * (ordered.length > 1 ? 1 : 0) : 0;
    return ordered.map((f, i) => {
      const jit = (rnd() - 0.5) * slot * 0.22;
      let x = fieldLeft + (i + 0.5) * slot + jit + stagger;
      if (x > fieldLeft + fieldW - slot * 0.3) x -= slot * 0.5;
      const stem = Math.max(0, f.value * pxPerUnit);
      const rr = Math.max(1.5, (bloomScale ? bloomScale(f) : rMin + (rMax - rMin) * Math.sqrt(f.value / vmax)) * depth);
      const r0 = bloomScale ? rr : Math.max(rMin * depth, rr);
      // Breeze: a shared rightward lean plus per-flower flutter (horizontal only — height stays true).
      const lean = (0.35 + rnd() * 0.65) * Math.min(slot * 0.28, stem * 0.16 + 2) * (rnd() < 0.15 ? -0.6 : 1);
      const color = mixColor(paletteColor(env, f.colorIdx), skyHorizon(env), haze * 0.9);
      return { ...f, row: r, x, base, stem, lean, r: r0, depth, haze, color };
    });
  });

  // ---- backdrop ----
  const radius = mini ? 6 : 12;
  ctx.save();
  roundRectPath(ctx, plot.left, plot.top, pw, ph, radius);
  ctx.clip();
  drawSky(ctx, env, plot, horizon, seed);
  drawHills(ctx, env, plot, horizon, frontBase, seed);
  if (!mini) drawBreeze(ctx, env, plot, horizon, seed);

  // ---- rows, back to front ----
  for (let r = nRows - 1; r >= 0; r--) {
    const row = planted[r]!;
    if (!row.length) continue;
    const base = row[0]!.base;
    drawGrass(ctx, env, plot, base, Math.max(6, rowGap || ph * 0.08), row[0]!.depth, row[0]!.haze, seed + r * 31, mini ? 0.25 : 1, false);
    for (const f of row) drawFlower(ctx, env, f, seed);
  }
  // Foreground tuft: short blades over the front stems' feet.
  drawGrass(ctx, env, plot, frontBase + 2, Math.max(4, tagH * 0.35 + 3), 1.1, 0, seed + 991, mini ? 0.2 : 0.7, true);
  if (!ink.light && !mini) drawFireflies(ctx, env, plot, horizon, frontBase, seed);
  if (!mini) drawDriftPetals(ctx, env, planted[0]!, plot, horizon, seed);
  ctx.restore();

  // Frame.
  ctx.save();
  roundRectPath(ctx, plot.left + 0.5, plot.top + 0.5, pw - 1, ph - 1, radius);
  ctx.strokeStyle = withAlpha(ink.border, 0.7);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // ---- hits (every flower, minis included) ----
  const summaryCols = [fieldName(env, xi, "Flower"), measure];
  if (si >= 0) summaryCols.push(`Mean of ${fieldName(env, si, "size")}`);
  if (ci >= 0) summaryCols.push(fieldName(env, ci, "Petals"));
  for (const row of planted) {
    for (const f of row) {
      const bx = f.x + f.lean;
      const by = f.base - f.stem;
      const match: [number, string][] = [[xi, f.label]];
      if (ci >= 0 && f.group != null && ci !== xi) match.push([ci, f.group]);
      const summaryRow: (string | number | null)[] = [f.label, f.value];
      if (si >= 0) summaryRow.push(Number.isFinite(f.bloomValue) ? f.bloomValue : null);
      if (ci >= 0) summaryRow.push(f.group);
      hitCircle(env, bx, by, Math.max(6, f.r * 1.1), match, firstRowIndex(rows, xi, f.label), {
        columns: summaryCols,
        row: summaryRow,
      });
    }
  }

  if (mini) return;

  // ---- reader-facing text ----
  ctx.save();
  if (rulerW > 0 && pxPerUnit > 0) drawRuler(ctx, env, plot.left + rulerLabelW + 8, frontBase, pxPerUnit, tickScale.ticks, tickScale.step, topLimit);
  drawLabels(ctx, env, planted, fontPx, tagH, showValues, fieldLeft, fieldW);
  // Caption: what the meadow encodes.
  ctx.font = oddFont(env, 11, 600);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const bits = [`Stem height = ${measure}`];
  bits.push(si >= 0 && bloomScale ? `bloom = ${fieldName(env, si, "size")}` : `bloom grows with ${measure.toLowerCase()}`);
  const captionText = fitTextEllipsis(ctx, bits.join(" · "), pw * (ci >= 0 ? 0.62 : 0.92));
  if (!notesSuppressed(env)) haloText(ctx, env, captionText, plot.left + 10, plot.top + 7, ink.text);
  if (notes.length) {
    ctx.font = oddFont(env, 10);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    haloText(ctx, env, fitTextEllipsis(ctx, notes.join(" · "), pw - 16), plot.right - 8, plot.bottom - 3, ink.text);
  }
  ctx.restore();
  drawArtLegend(ctx, env, rows, ci);
}

// =================================================================
// Scales + colors
// =================================================================

function paletteColor(env: OddEnv, i: number): string {
  const c = env.colors;
  return c.length ? c[((i % c.length) + c.length) % c.length]! : env.single;
}

function bloomScaleOf(flowers: Flower[], si: number, rMin: number, rMax: number): ((f: Flower) => number) | null {
  if (si < 0) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const f of flowers) {
    if (!Number.isFinite(f.bloomValue)) continue;
    lo = Math.min(lo, f.bloomValue);
    hi = Math.max(hi, f.bloomValue);
  }
  if (!Number.isFinite(lo) || !(hi > 0 || hi > lo)) return null;
  // Area-true from zero when every bloom value is non-negative, else min–max.
  const zeroBased = lo >= 0;
  return (f: Flower) => {
    if (!Number.isFinite(f.bloomValue)) return rMin;
    const t = zeroBased ? (hi > 0 ? Math.max(0, f.bloomValue) / hi : 1) : (f.bloomValue - lo) / (hi - lo);
    return rMin + (rMax - rMin) * Math.sqrt(Math.max(0, Math.min(1, t)));
  };
}

function skyHorizon(env: OddEnv): string {
  return env.ink.light ? mixColor(SKY_DAY_HORIZON, env.ink.bg, 0.3) : mixColor(SKY_NIGHT_HORIZON, env.ink.bg, 0.35);
}

// =================================================================
// Backdrop: sky, sun / moon, hills, breeze
// =================================================================

function drawSky(ctx: CanvasRenderingContext2D, env: OddEnv, plot: Rect, horizon: number, seed: number) {
  const { ink } = env;
  const top = ink.light ? mixColor(SKY_DAY_TOP, ink.bg, 0.28) : mixColor(SKY_NIGHT_TOP, ink.bg, 0.3);
  const g = ctx.createLinearGradient(0, plot.top, 0, horizon + 8);
  g.addColorStop(0, top);
  g.addColorStop(1, skyHorizon(env));
  ctx.fillStyle = g;
  ctx.fillRect(plot.left, plot.top, plot.right - plot.left, plot.bottom - plot.top);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const rnd = artRandom(seed ^ 0x51ab);
  // Sun (day) or moon (night) as a soft disc low-left of the caption.
  const sx = plot.left + pw * (0.12 + rnd() * 0.12);
  const sy = plot.top + Math.max(10, (horizon - plot.top) * 0.55);
  const sr = Math.max(4, Math.min(pw, ph) * (env.mini ? 0.07 : 0.055));
  const glowC = ink.light ? SUN_GLOW : MOON_GLOW;
  const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 4);
  halo.addColorStop(0, withAlpha(glowC, ink.light ? 0.55 : 0.32));
  halo.addColorStop(1, withAlpha(glowC, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(sx - sr * 4, sy - sr * 4, sr * 8, sr * 8);
  ctx.fillStyle = withAlpha(glowC, ink.light ? 0.85 : 0.9);
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, TAU);
  ctx.fill();
  if (!ink.light) {
    // Crescent bite + stars.
    ctx.fillStyle = withAlpha(mixColor(SKY_NIGHT_TOP, ink.bg, 0.3), 0.92);
    ctx.beginPath();
    ctx.arc(sx + sr * 0.45, sy - sr * 0.25, sr * 0.85, 0, TAU);
    ctx.fill();
    const stars = env.mini ? 14 : Math.min(120, Math.round(pw * 0.12));
    ctx.fillStyle = withAlpha(MOON_GLOW, 0.75);
    ctx.beginPath();
    for (let i = 0; i < stars; i++) {
      const x = plot.left + rnd() * pw;
      const y = plot.top + rnd() * Math.max(1, horizon - plot.top) * 0.9;
      const r = 0.35 + rnd() * (env.mini ? 0.5 : 0.9);
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    }
    ctx.fill();
  } else if (!env.mini) {
    // Two lazy clouds.
    ctx.fillStyle = withAlpha(mixColor(ink.bg, "#ffffff", 0.6), 0.55);
    for (let c = 0; c < 2; c++) {
      const cx = plot.left + pw * (0.45 + c * 0.3 + rnd() * 0.08);
      const cy = plot.top + (horizon - plot.top) * (0.3 + rnd() * 0.25);
      const s = Math.max(6, pw * 0.03);
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const ex = cx + (k - 2) * s * 0.9;
        const ey = cy - Math.sin((k / 4) * Math.PI) * s * 0.55;
        const er = s * (0.7 + Math.sin((k / 4) * Math.PI) * 0.5);
        ctx.moveTo(ex + er, ey);
        ctx.ellipse(ex, ey, er, er * 0.6, 0, 0, TAU);
      }
      ctx.fill();
    }
  }
}

function drawHills(ctx: CanvasRenderingContext2D, env: OddEnv, plot: Rect, horizon: number, frontBase: number, seed: number) {
  const { ink } = env;
  const pw = plot.right - plot.left;
  const rnd = artRandom(seed ^ 0x7e11);
  const layers = [
    { c: HILL_FAR, y: horizon, amp: 0.05, haze: 0.45 },
    { c: HILL_NEAR, y: horizon + (frontBase - horizon) * 0.22, amp: 0.035, haze: 0.22 },
  ];
  const tone = (c: string, haze: number) =>
    ink.light ? mixColor(mixColor(c, skyHorizon(env), haze), ink.bg, 0.12) : mixColor(mixColor(c, ink.bg, 0.55), skyHorizon(env), haze * 0.5);
  for (const L of layers) {
    const p1 = rnd() * TAU;
    const p2 = rnd() * TAU;
    const f1 = 1.2 + rnd() * 1.4;
    const f2 = 3 + rnd() * 3;
    const amp = (plot.bottom - plot.top) * L.amp;
    const g = ctx.createLinearGradient(0, L.y - amp, 0, plot.bottom);
    g.addColorStop(0, tone(L.c, L.haze));
    g.addColorStop(1, tone(GRASS_MID, L.haze * 0.4));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(plot.left, plot.bottom);
    const steps = env.mini ? 24 : 64;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = L.y - amp * (0.6 * Math.sin(t * TAU * f1 * 0.5 + p1) + 0.4 * Math.sin(t * TAU * f2 * 0.5 + p2));
      ctx.lineTo(plot.left + t * pw, y);
    }
    ctx.lineTo(plot.right, plot.bottom);
    ctx.closePath();
    ctx.fill();
  }
  // Meadow floor: a richer green band that holds every soil line.
  const floorTop = horizon + (frontBase - horizon) * 0.35;
  const fg = ctx.createLinearGradient(0, floorTop, 0, plot.bottom);
  fg.addColorStop(0, withAlpha(tone(GRASS_MID, 0.2), 0));
  fg.addColorStop(0.35, withAlpha(tone(GRASS_MID, 0.1), 0.85));
  fg.addColorStop(1, tone(GRASS_DEEP, 0));
  ctx.fillStyle = fg;
  ctx.fillRect(plot.left, floorTop, pw, plot.bottom - floorTop);
}

function drawBreeze(ctx: CanvasRenderingContext2D, env: OddEnv, plot: Rect, horizon: number, seed: number) {
  const rnd = artRandom(seed ^ 0xb2ee);
  const pw = plot.right - plot.left;
  ctx.strokeStyle = withAlpha(env.ink.light ? "#ffffff" : MOON_GLOW, env.ink.light ? 0.5 : 0.18);
  ctx.lineWidth = 1.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const x = plot.left + pw * (0.3 + rnd() * 0.5);
    const y = plot.top + (horizon - plot.top) * (0.35 + rnd() * 0.5);
    const len = pw * (0.08 + rnd() * 0.08);
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + len * 0.4, y - 6, x + len * 0.7, y + 5, x + len, y - 1);
    ctx.arc(x + len, y - 5, 4, Math.PI / 2, -Math.PI * 0.6, true);
  }
  ctx.stroke();
}

// =================================================================
// Grass, fireflies, drifting petals
// =================================================================

function drawGrass(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  plot: Rect,
  base: number,
  band: number,
  depth: number,
  haze: number,
  seed: number,
  density: number,
  front: boolean,
) {
  const rnd = artRandom(seed);
  const pw = plot.right - plot.left;
  const count = Math.round(Math.min(360, (pw / 2.4) * density));
  const tones = [GRASS_DEEP, GRASS_MID, GRASS_LIGHT].map((c) =>
    env.ink.light ? mixColor(mixColor(c, skyHorizon(env), haze), env.ink.bg, 0.08) : mixColor(mixColor(c, env.ink.bg, 0.45), skyHorizon(env), haze * 0.6),
  );
  const paths: number[][] = [[], [], []];
  const hMax = (front ? Math.min(14, band) : Math.min(22, band * 0.9)) * depth * (env.mini ? 0.6 : 1);
  for (let i = 0; i < count; i++) {
    const x = plot.left + rnd() * pw;
    const y = base + (rnd() - 0.3) * band * (front ? 0.5 : 0.6);
    const h = hMax * (0.4 + rnd() * 0.6);
    const bend = (0.25 + rnd() * 0.55) * h; // breeze to the right
    paths[Math.floor(rnd() * 3)]!.push(x, y, h, bend);
  }
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(0.6, (env.mini ? 0.7 : 1.15) * depth);
  paths.forEach((p, t) => {
    if (!p.length) return;
    ctx.strokeStyle = tones[t]!;
    ctx.beginPath();
    for (let k = 0; k < p.length; k += 4) {
      const x = p[k]!, y = p[k + 1]!, h = p[k + 2]!, b = p[k + 3]!;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + b * 0.2, y - h * 0.6, x + b, y - h);
    }
    ctx.stroke();
  });
}

function drawFireflies(ctx: CanvasRenderingContext2D, env: OddEnv, plot: Rect, horizon: number, frontBase: number, seed: number) {
  const rnd = artRandom(seed ^ 0xf1f1);
  const pw = plot.right - plot.left;
  const n = Math.min(26, Math.round(pw / 40));
  for (let i = 0; i < n; i++) {
    const x = plot.left + rnd() * pw;
    const y = horizon + rnd() * Math.max(1, frontBase - horizon);
    const r = 2 + rnd() * 3;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.5);
    g.addColorStop(0, withAlpha(FIREFLY, 0.85));
    g.addColorStop(1, withAlpha(FIREFLY, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 2.5, y - r * 2.5, r * 5, r * 5);
  }
}

function drawDriftPetals(ctx: CanvasRenderingContext2D, env: OddEnv, front: Planted[], plot: Rect, horizon: number, seed: number) {
  if (!front.length) return;
  const rnd = artRandom(seed ^ 0xd21f);
  const pw = plot.right - plot.left;
  const n = Math.min(7, 2 + front.length);
  ctx.globalAlpha = env.alpha * 0.55;
  for (let i = 0; i < n; i++) {
    const src = front[Math.floor(rnd() * front.length)]!;
    const x = Math.min(plot.right - 6, src.x + src.lean + (0.1 + rnd() * 0.25) * pw * 0.4);
    const y = plot.top + (horizon - plot.top) * (0.25 + rnd() * 0.7);
    const s = 2.2 + rnd() * 2.2;
    ctx.fillStyle = src.color;
    ctx.beginPath();
    ctx.ellipse(x, y, s * 1.6, s * 0.7, rnd() * Math.PI, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// =================================================================
// Flowers
// =================================================================

function drawFlower(ctx: CanvasRenderingContext2D, env: OddEnv, f: Planted, seed: number) {
  const { ink, mini } = env;
  const rnd = artRandom(seed ^ hashString(f.label));
  const bx = f.x + f.lean;
  const by = f.base - f.stem;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const stemC = ink.light
    ? mixColor(mixColor(STEM_GREEN, skyHorizon(env), f.haze), ink.bg, 0.05)
    : mixColor(mixColor(STEM_GREEN, ink.bg, 0.25), skyHorizon(env), f.haze * 0.6);

  // Ground shadow at the foot.
  ctx.globalAlpha = alpha;
  ctx.fillStyle = withAlpha(inkShadow(ink), ink.light ? 0.16 : 0.3);
  ctx.beginPath();
  ctx.ellipse(f.x, f.base + 1, Math.max(1, f.r * 0.7), Math.max(0.5, f.r * 0.16), 0, 0, TAU);
  ctx.fill();

  // Stem: gentle S toward the breeze.
  const sw = Math.max(0.8, (mini ? 0.9 : 1.4 + f.r * 0.07) * f.depth);
  if (f.stem > 0.5) {
    ctx.strokeStyle = stemC;
    ctx.lineWidth = sw;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(f.x, f.base);
    ctx.bezierCurveTo(f.x - f.lean * 0.15, f.base - f.stem * 0.4, f.x + f.lean * 0.9, f.base - f.stem * 0.7, bx, by);
    ctx.stroke();
    if (!mini && sw > 1.4) {
      ctx.strokeStyle = withAlpha(mixColor(stemC, "#ffffff", 0.35), 0.5);
      ctx.lineWidth = Math.max(0.5, sw * 0.35);
      ctx.beginPath();
      ctx.moveTo(f.x - sw * 0.25, f.base);
      ctx.bezierCurveTo(f.x - f.lean * 0.15 - sw * 0.25, f.base - f.stem * 0.4, f.x + f.lean * 0.9 - sw * 0.25, f.base - f.stem * 0.7, bx - sw * 0.25, by);
      ctx.stroke();
    }
    // Leaves.
    if (!mini && f.stem > 22) {
      const leafC = ink.light ? mixColor(LEAF_GREEN, skyHorizon(env), f.haze) : mixColor(mixColor(LEAF_GREEN, ink.bg, 0.3), skyHorizon(env), f.haze * 0.6);
      const leaves = f.stem > 70 ? 2 : 1;
      for (let k = 0; k < leaves; k++) {
        const t = 0.28 + k * 0.27 + rnd() * 0.06;
        const [lx, ly] = cubicAt(f.x, f.base, f.x - f.lean * 0.15, f.base - f.stem * 0.4, f.x + f.lean * 0.9, f.base - f.stem * 0.7, bx, by, t);
        const side = (k + (rnd() < 0.5 ? 0 : 1)) % 2 ? 1 : -1;
        const len = Math.min(f.r * 1.3 + 4, f.stem * 0.28) * f.depth;
        const ang = side > 0 ? -0.55 : Math.PI + 0.55;
        drawLeaf(ctx, lx, ly, ang + (rnd() - 0.5) * 0.3, len, leafC);
      }
    }
  }

  // Bloom (slightly foreshortened, nodding with the breeze).
  const count = PETAL_COUNTS[f.colorIdx % PETAL_COUNTS.length]!;
  const style = PETAL_STYLES[f.colorIdx % PETAL_STYLES.length]!;
  const tilt = (f.lean / Math.max(1, f.stem + 10)) * 0.8 + (rnd() - 0.5) * 0.15;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(tilt);
  ctx.scale(1, mini ? 0.9 : 0.84);
  const r = f.r;
  const spin = rnd() * TAU;
  const edge = mixColor(f.color, inkShadow(ink), 0.22);
  const inner = mixColor(f.color, "#ffffff", ink.light ? 0.45 : 0.3);
  if (!mini) {
    // Back layer of petals, darker, offset half a petal.
    const g0 = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.05);
    g0.addColorStop(0, mixColor(f.color, inkShadow(ink), 0.1));
    g0.addColorStop(1, edge);
    ctx.fillStyle = g0;
    ctx.beginPath();
    petals(ctx, count, r * 0.98, spin + Math.PI / count, style);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.95);
  g.addColorStop(0, inner);
  g.addColorStop(0.55, f.color);
  g.addColorStop(1, mixColor(f.color, inkShadow(ink), 0.12));
  ctx.fillStyle = mini ? f.color : g;
  ctx.beginPath();
  petals(ctx, count, r * (mini ? 1 : 0.88), spin, style);
  ctx.fill();
  if (!mini && r > 5) {
    ctx.strokeStyle = withAlpha(edge, 0.55);
    ctx.lineWidth = 0.7;
    ctx.stroke();
    // Veins.
    ctx.strokeStyle = withAlpha(edge, 0.35);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const a = spin + (i / count) * TAU;
      ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
      ctx.lineTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
    }
    ctx.stroke();
  }
  // Heart + seeds.
  const hr = Math.max(1, r * 0.28);
  const heart = mixColor(FLOWER_HEART, f.color, 0.25);
  if (mini) {
    ctx.fillStyle = heart;
    ctx.beginPath();
    ctx.arc(0, 0, hr, 0, TAU);
    ctx.fill();
  } else {
    const hg = ctx.createRadialGradient(-hr * 0.3, -hr * 0.3, 0, 0, 0, hr);
    hg.addColorStop(0, mixColor(heart, "#ffffff", 0.35));
    hg.addColorStop(1, mixColor(heart, SEED_DARK, 0.45));
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(0, 0, hr, 0, TAU);
    ctx.fill();
    if (hr > 3) {
      ctx.fillStyle = withAlpha(SEED_DARK, 0.6);
      ctx.beginPath();
      const seeds = Math.min(34, Math.round(hr * 2.2));
      for (let i = 1; i <= seeds; i++) {
        const a = i * 2.39996;
        const d = hr * 0.88 * Math.sqrt(i / seeds);
        const sr = Math.max(0.35, hr * 0.07);
        ctx.moveTo(Math.cos(a) * d + sr, Math.sin(a) * d);
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d, sr, 0, TAU);
      }
      ctx.fill();
    }
    // Soft specular from the sun side.
    const sg = ctx.createRadialGradient(-r * 0.35, -r * 0.4, 0, -r * 0.35, -r * 0.4, r * 0.7);
    sg.addColorStop(0, withAlpha("#ffffff", ink.light ? 0.28 : 0.16));
    sg.addColorStop(1, withAlpha("#ffffff", 0));
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** Adds `count` petals around (0,0) to the current path. */
function petals(ctx: CanvasRenderingContext2D, count: number, len: number, spin: number, style: PetalStyle) {
  const r0 = len * 0.12;
  const wid = Math.min(len * 0.42, ((Math.PI * len) / count) * 0.72);
  for (let i = 0; i < count; i++) {
    const a = spin + (i / count) * TAU;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const L = (u: number, v: number): [number, number] => [c * u - s * v, s * u + c * v];
    const p0 = L(r0, 0);
    ctx.moveTo(p0[0], p0[1]);
    if (style === "pointed") {
      ctx.bezierCurveTo(...L(len * 0.4, wid), ...L(len * 0.78, wid * 0.55), ...L(len * 1.06, 0));
      ctx.bezierCurveTo(...L(len * 0.78, -wid * 0.55), ...L(len * 0.4, -wid), ...p0);
    } else if (style === "notched") {
      ctx.bezierCurveTo(...L(len * 0.35, wid), ...L(len * 0.95, wid * 0.95), ...L(len, wid * 0.32));
      ctx.lineTo(...L(len * 0.86, 0));
      ctx.lineTo(...L(len, -wid * 0.32));
      ctx.bezierCurveTo(...L(len * 0.95, -wid * 0.95), ...L(len * 0.35, -wid), ...p0);
    } else {
      ctx.bezierCurveTo(...L(len * 0.35, wid), ...L(len * 1.04, wid * 0.8), ...L(len, 0));
      ctx.bezierCurveTo(...L(len * 1.04, -wid * 0.8), ...L(len * 0.35, -wid), ...p0);
    }
    ctx.closePath();
  }
}

function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, color: string) {
  if (!(len > 1)) return;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const L = (u: number, v: number): [number, number] => [x + c * u - s * v, y + s * u + c * v];
  const w = len * 0.32;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(...L(len * 0.3, w), ...L(len * 0.75, w), ...L(len, 0));
  ctx.bezierCurveTo(...L(len * 0.75, -w * 0.6), ...L(len * 0.3, -w * 0.6), x, y);
  ctx.fill();
  ctx.strokeStyle = withAlpha(mixColor(color, "#ffffff", 0.4), 0.6);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(...L(len * 0.5, w * 0.15), ...L(len * 0.92, 0));
  ctx.stroke();
}

function cubicAt(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, t: number): [number, number] {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
}

// =================================================================
// Labels: measuring stick, plant tags, values
// =================================================================

function drawRuler(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  x: number,
  base: number,
  pxPerUnit: number,
  ticks: number[],
  step: number,
  topLimit: number,
) {
  const { ink } = env;
  const usable = ticks.filter((t) => t >= 0 && base - t * pxPerUnit >= topLimit - 2);
  if (usable.length < 2) return;
  const topY = base - usable[usable.length - 1]! * pxPerUnit;
  const wood = mixColor(TAG_WOOD, ink.bg, ink.light ? 0.15 : 0.4);
  ctx.fillStyle = wood;
  ctx.fillRect(x, topY - 3, 7, base - topY + 3);
  ctx.strokeStyle = withAlpha(mixColor(wood, SEED_DARK, 0.5), 0.8);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, topY - 2.5, 6, base - topY + 2);
  ctx.font = oddFont(env, 11);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const t of usable) {
    const y = Math.round(base - t * pxPerUnit) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4.5, y);
    ctx.stroke();
    haloText(ctx, env, formatAxisValue(t, step), x - 4, y, ink.muted);
  }
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  planted: Planted[][],
  fontPx: number,
  tagH: number,
  showValues: boolean,
  fieldLeft: number,
  fieldW: number,
) {
  const { ink } = env;
  const wood = mixColor(TAG_WOOD, ink.bg, ink.light ? 0.08 : 0.3);
  const woodInk = inkOn(wood);
  // Value labels claim boxes front row first; a later (further back) label that would overlap is dropped — the tooltip still has it.
  const taken: [number, number, number, number][] = [];
  const free = (x0: number, y0: number, x1: number, y1: number) => !taken.some(([a, b, c, d]) => x0 < c && x1 > a && y0 < d && y1 > b);
  planted.forEach((row, r) => {
    if (!row.length) return;
    const slot = fieldW / row.length;
    const maxW = Math.max(0, slot - 6);
    for (const f of row) {
      // Category name: wooden plant tag (front) or a haloed caption at the soil line (back rows).
      if (maxW >= 20) {
        if (r === 0) {
          ctx.font = oddFont(env, 11, 600);
          const text = fitTextEllipsis(ctx, f.label, maxW - 10);
          if (text) {
            const tw = Math.min(maxW, ctx.measureText(text).width + 10);
            const tx = Math.max(fieldLeft, Math.min(fieldLeft + fieldW - tw, f.x - tw / 2));
            const ty = f.base + 4;
            const th = Math.max(8, tagH - 6);
            ctx.strokeStyle = withAlpha(mixColor(wood, SEED_DARK, 0.5), 0.9);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(f.x, f.base - 2);
            ctx.lineTo(f.x, ty);
            ctx.stroke();
            ctx.fillStyle = wood;
            roundRectPath(ctx, tx, ty, tw, th, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = woodInk;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(text, tx + tw / 2, ty + th / 2 + 0.5);
          }
        } else {
          ctx.font = oddFont(env, 10);
          const text = fitTextEllipsis(ctx, f.label, maxW);
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          if (text) haloText(ctx, env, text, f.x, f.base + 2, mixColor(ink.text, ink.muted, 0.4));
        }
      }
      if (showValues && slot >= 30) {
        ctx.font = oddFont(env, 10, 600);
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const v = fitTextEllipsis(ctx, artValueLabel(f.value), slot - 2);
        const y = f.base - f.stem - f.r * 0.9 - 2;
        const vw = ctx.measureText(v).width;
        const cx = f.x + f.lean;
        if (v && y - fontPx > 0 && free(cx - vw / 2 - 2, y - fontPx, cx + vw / 2 + 2, y)) {
          taken.push([cx - vw / 2 - 2, y - fontPx, cx + vw / 2 + 2, y]);
          haloText(ctx, env, v, cx, y, ink.text);
        }
      }
    }
  });
}

function haloText(ctx: CanvasRenderingContext2D, env: OddEnv, text: string, x: number, y: number, fill: string) {
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = withAlpha(env.ink.bg, 0.75);
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

type Rect = { left: number; top: number; right: number; bottom: number };

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const ww = Math.max(0, w);
  const hh = Math.max(0, h);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + ww - rr, y);
  ctx.arcTo(x + ww, y, x + ww, y + rr, rr);
  ctx.lineTo(x + ww, y + hh - rr);
  ctx.arcTo(x + ww, y + hh, x + ww - rr, y + hh, rr);
  ctx.lineTo(x + rr, y + hh);
  ctx.arcTo(x, y + hh, x, y + hh - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}
