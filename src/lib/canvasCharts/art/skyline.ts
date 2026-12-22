// =================================================================
// Loom — City skyline (art chart)
// =================================================================
// A bar chart painted as a city at dusk. Each category is a building whose
// main roof line sits at its aggregated value (height is linear from the
// street, so taller = more). Rooftop ornaments (spires, antennas, water
// towers) are thin decoration above that line; a bright roof ledge marks
// the true height. Lit windows hint an optional secondary measure (si):
// more lit = higher mean of that field. Below the street, signs carry the
// category names and a river reflects the city.
//
// Encoding: xi = building (category), yi = height (aggregated; count when
// -1), si = optional lit-windows measure, ci unused.
// All texture comes from artRandom (seeded) so repaints are identical.
// =================================================================
import { formatAxisValue } from "../../chartAxes";
import { inkOn, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { chartTypeRamp } from "../../chartType";
import { groupSum, toNum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitRect, oddFont, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artCategoryTotals, artMeasureTitle, artRandom, artValueLabel, hashString } from "./artShared";

// ---- Artistic base tints (mixed with theme ink + palette at paint time) ----
const DUSK_ZENITH = "#121735";
const DUSK_MID = "#46386c";
const DUSK_HORIZON = "#e9855c";
const DUSK_GLOW = "#ffc47e";
const MOON_LIGHT = "#f6efd6";
const BUILDING_BASE = "#191b2c";
const WINDOW_WARM = "#ffd27a";
const WINDOW_COOL = "#a6d8ff";
const RIVER_DEEP = "#0b1024";
const STREET_ASPHALT = "#22232d";
const SIGN_GREEN = "#1d6b46";
const BEACON_RED = "#ff4f4f";

type Ornament = "ledge" | "spire" | "waterTower" | "antenna" | "setback" | "crown";
const ORNAMENTS: Ornament[] = ["ledge", "spire", "waterTower", "antenna", "setback", "crown"];

type Building = {
  label: string;
  value: number;
  lit: number;
  litRaw: number;
  x: number;
  w: number;
  top: number;
  h: number;
  tint: string;
  orn: Ornament;
  seed: number;
};

/** Mean of `si` per category label (NaN when absent). */
function secondaryMeans(rows: unknown[][], xi: number, si: number): Map<string, number> {
  const acc = new Map<string, [number, number]>();
  if (si < 0) return new Map();
  for (const r of rows) {
    const v = toNum(r[si]);
    if (!Number.isFinite(v)) continue;
    const k = String(r[xi] ?? "");
    const a = acc.get(k);
    if (a) {
      a[0] += v;
      a[1]++;
    } else acc.set(k, [v, 1]);
  }
  const out = new Map<string, number>();
  for (const [k, [s, n]] of acc) if (n > 0 && Number.isFinite(s / n)) out.set(k, s / n);
  return out;
}

function fontPx(env: OddEnv, size: number): number {
  return Math.max(size, chartTypeRamp(env.opts.axisFontSize).mark);
}

export function drawSkyline(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0) return "City skyline needs a category column";
  const cap = artCap(env, 12);
  const items = artCategoryTotals(rows, env, xi, yi, cap);
  // Count what the city cannot show so nothing drops silently.
  const all = groupSum(rows, xi, yi, artAggregate(env, yi)).filter(
    ([k, v]) => k !== "null" && k !== "undefined" && k !== "" && Number.isFinite(v),
  );
  const nonPositive = all.filter(([, v]) => v <= 0).length;
  const positive = all.length - nonPositive;
  const hidden = Math.max(0, positive - items.length);
  if (!items.length) {
    return nonPositive > 0 ? "City skyline: all values are zero or negative — nothing to build" : "City skyline: no values to draw";
  }

  const { ink, mini } = env;
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);
  const n = items.length;
  const slot = pw / n;
  const alpha = Number.isFinite(env.alpha) ? Math.max(0, Math.min(1, env.alpha)) : 1;
  const tone = ink.light ? 0.16 : 0; // pastel lift on light themes
  const lift = (c: string, extra = 0) => mixColor(c, ink.bg, Math.min(1, tone + extra));

  // ---- Layout bands --------------------------------------------------
  const labelPx = fontPx(env, 12);
  const valuePx = fontPx(env, 11);
  const annotH = mini ? 0 : labelPx + 10;
  const showValues = !mini && env.opts.showDataLabels !== false;
  const valueBand = showValues ? valuePx + 8 : 0;
  const ornMax = mini ? Math.min(6, ph * 0.06) : Math.min(22, ph * 0.08);
  const signs = !mini && slot >= 34;
  // Stagger signs on two rows when names would not fit a single slot.
  let stagger = false;
  if (signs && n > 1) {
    ctx.font = oddFont(env, 12, 600);
    stagger = items.some((d) => ctx.measureText(d.label).width + 14 > slot - 4);
  }
  const plateH = labelPx + 6;
  const signBand = mini ? Math.max(2, ph * 0.03) : signs ? (stagger ? plateH * 2 + 10 : plateH + 8) : 8;
  const riverH = Math.max(mini ? 8 : 18, ph * (mini ? 0.2 : 0.18));
  const riverTop = plot.bottom - riverH;
  const baseY = riverTop - signBand;
  const skyTop = plot.top;
  const maxBodyH = Math.max(2, baseY - (skyTop + annotH + valueBand + ornMax + (mini ? 2 : 4)));
  const vmax = Math.max(...items.map((d) => d.value));
  const scale = vmax > 0 && Number.isFinite(vmax) ? maxBodyH / vmax : 0;

  // Keep the scene (moon halo, ornaments) inside the plot rect.
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, pw, ph);
  ctx.clip();

  // ---- Sky ------------------------------------------------------------
  const sky = ctx.createLinearGradient(0, skyTop, 0, baseY);
  sky.addColorStop(0, lift(DUSK_ZENITH));
  sky.addColorStop(0.55, lift(DUSK_MID));
  sky.addColorStop(0.88, lift(DUSK_HORIZON));
  sky.addColorStop(1, lift(DUSK_GLOW));
  ctx.fillStyle = sky;
  ctx.fillRect(plot.left, skyTop, pw, Math.max(1, baseY - skyTop));

  const rnd = artRandom("loom-skyline");
  // Stars in the upper sky.
  const starCount = mini ? 10 : Math.min(140, Math.round((pw * (baseY - skyTop)) / 2600));
  ctx.fillStyle = withAlpha(MOON_LIGHT, ink.light ? 0.55 : 0.8);
  for (let i = 0; i < starCount; i++) {
    const sx = plot.left + rnd() * pw;
    const sy = skyTop + Math.pow(rnd(), 1.6) * (baseY - skyTop) * 0.55;
    const sr = (mini ? 0.5 : 0.6) + rnd() * (mini ? 0.4 : 1.0);
    ctx.globalAlpha = 0.3 + rnd() * 0.7;
    ctx.fillRect(sx, sy, sr, sr);
  }
  ctx.globalAlpha = 1;

  // Moon with a soft halo and a couple of seeded craters.
  const moonR = mini ? Math.max(3, ph * 0.06) : Math.max(8, Math.min(26, ph * 0.055));
  const moonX = plot.left + pw * 0.8;
  const moonY = skyTop + annotH + moonR + (mini ? 3 : 10);
  const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.6, moonX, moonY, moonR * 4);
  halo.addColorStop(0, withAlpha(MOON_LIGHT, 0.35));
  halo.addColorStop(1, withAlpha(MOON_LIGHT, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR * 4, 0, Math.PI * 2);
  ctx.fill();
  const disc = ctx.createRadialGradient(moonX - moonR * 0.3, moonY - moonR * 0.3, moonR * 0.1, moonX, moonY, moonR);
  disc.addColorStop(0, MOON_LIGHT);
  disc.addColorStop(1, mixColor(MOON_LIGHT, DUSK_HORIZON, 0.25));
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();
  if (!mini) {
    ctx.fillStyle = withAlpha(mixColor(MOON_LIGHT, DUSK_MID, 0.45), 0.35);
    for (let i = 0; i < 4; i++) {
      const a = rnd() * Math.PI * 2;
      const d = rnd() * moonR * 0.6;
      ctx.beginPath();
      ctx.arc(moonX + Math.cos(a) * d, moonY + Math.sin(a) * d, Math.max(0.5, moonR * (0.08 + rnd() * 0.12)), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Distant haze skyline (decoration only; kept low and faint, no windows).
  {
    const hazeTop = baseY - maxBodyH * 0.16;
    ctx.fillStyle = withAlpha(mixColor(DUSK_MID, DUSK_HORIZON, 0.4), 0.55);
    let hx = plot.left;
    while (hx < plot.right) {
      const bw = Math.min(plot.right - hx, (mini ? 4 : 10) + rnd() * (mini ? 8 : 26));
      const bh = (0.3 + rnd() * 0.7) * (baseY - hazeTop);
      ctx.fillRect(hx, baseY - bh, bw, bh);
      hx += bw;
    }
  }

  // ---- Buildings (geometry first) -------------------------------------
  const sMeans = secondaryMeans(rows, xi, si);
  const sVals = items.map((d) => sMeans.get(d.label)).filter((v): v is number => v != null && Number.isFinite(v));
  const sMin = sVals.length ? Math.min(...sVals) : 0;
  const sMax = sVals.length ? Math.max(...sVals) : 0;
  const hasSi = si >= 0 && sVals.length > 0;

  const buildings: Building[] = items.map((d, i) => {
    const seed = hashString(`${d.label}#${i}`);
    const r = artRandom(seed);
    const wFrac = n === 1 ? 0.42 : 0.66 + r() * 0.2;
    const w = Math.max(1, Math.min(slot * wFrac, mini ? 60 : 160));
    const x = plot.left + i * slot + (slot - w) / 2;
    const h = Math.max(2, d.value * scale);
    const raw = sMeans.get(d.label);
    let lit = 0.45;
    let litRaw = NaN;
    if (hasSi && raw != null && Number.isFinite(raw)) {
      litRaw = raw;
      const t = sMax > sMin ? (raw - sMin) / (sMax - sMin) : 0.5;
      lit = 0.1 + 0.8 * t;
    }
    const tint = mixColor(BUILDING_BASE, env.colors[i % Math.max(1, env.colors.length)] ?? env.single, 0.28);
    return { label: d.label, value: d.value, lit, litRaw, x, w, top: baseY - h, h, tint, orn: ORNAMENTS[seed % ORNAMENTS.length]!, seed };
  });

  // ---- River + reflections (behind street) ------------------------------
  const river = ctx.createLinearGradient(0, riverTop, 0, plot.bottom);
  river.addColorStop(0, lift(mixColor(RIVER_DEEP, DUSK_HORIZON, 0.28)));
  river.addColorStop(1, lift(RIVER_DEEP));
  ctx.fillStyle = river;
  ctx.fillRect(plot.left, riverTop, pw, riverH);
  const reflScale = Math.min(0.9, riverH / Math.max(1, maxBodyH));
  ctx.globalAlpha = 0.38 * alpha;
  for (const b of buildings) {
    const rh = Math.max(1, b.h * reflScale);
    ctx.fillStyle = b.tint;
    ctx.fillRect(b.x, riverTop, b.w, Math.min(rh, riverH));
  }
  // Window glow streaks in the water.
  ctx.globalAlpha = 0.28 * alpha;
  ctx.fillStyle = WINDOW_WARM;
  for (const b of buildings) {
    const r = artRandom(b.seed ^ 0x5bd1);
    const streaks = Math.max(1, Math.round((b.w / (mini ? 6 : 9)) * b.lit));
    for (let k = 0; k < streaks; k++) {
      const sx = b.x + 1 + r() * Math.max(0, b.w - 3);
      const len = Math.min(riverH, b.h * reflScale) * (0.4 + r() * 0.6);
      ctx.fillRect(sx, riverTop + 1, mini ? 0.8 : 1.4, Math.max(0, len));
    }
  }
  ctx.globalAlpha = 1;
  // Ripples and moon path.
  const rippleRnd = artRandom("loom-skyline-ripples");
  const rippleRows = mini ? 4 : Math.max(5, Math.round(riverH / 5));
  for (let k = 0; k < rippleRows; k++) {
    const ry = riverTop + ((k + 0.5) / rippleRows) * riverH;
    ctx.fillStyle = withAlpha(lift(RIVER_DEEP, 0.05), 0.55);
    let rx = plot.left + rippleRnd() * 20;
    while (rx < plot.right) {
      const rl = 6 + rippleRnd() * (mini ? 14 : 40);
      ctx.fillRect(rx, ry, Math.min(rl, plot.right - rx), mini ? 0.6 : 1);
      rx += rl + 4 + rippleRnd() * 24;
    }
    const spread = moonR * (0.8 + (k / rippleRows) * 1.6);
    const dash = spread * (0.5 + rippleRnd() * 0.8);
    ctx.fillStyle = withAlpha(MOON_LIGHT, 0.5 * (1 - k / rippleRows) + 0.15);
    ctx.fillRect(Math.max(plot.left, moonX - dash / 2 + (rippleRnd() - 0.5) * spread * 0.4), ry - 0.5, dash, mini ? 0.8 : 1.4);
  }

  // ---- Street -----------------------------------------------------------
  ctx.fillStyle = lift(STREET_ASPHALT, 0.05);
  ctx.fillRect(plot.left, baseY, pw, Math.max(1, riverTop - baseY));
  ctx.strokeStyle = withAlpha(DUSK_GLOW, 0.5);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plot.left, baseY + 0.5);
  ctx.lineTo(plot.right, baseY + 0.5);
  ctx.stroke();

  // ---- Buildings (paint) ------------------------------------------------
  const cell = mini ? Math.max(2.5, Math.min(4, slot / 4)) : Math.max(4, Math.min(10, slot / 6));
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    const r = artRandom(b.seed);
    ctx.globalAlpha = alpha;
    const setback = b.orn === "setback" && b.h > 30 && b.w > 14;
    const lowerH = setback ? b.h * 0.72 : b.h;
    const towerW = setback ? b.w * 0.62 : b.w;
    const towerX = b.x + (b.w - towerW) / 2;

    const bodyGrad = ctx.createLinearGradient(0, b.top, 0, baseY);
    bodyGrad.addColorStop(0, mixColor(b.tint, DUSK_HORIZON, 0.18));
    bodyGrad.addColorStop(1, mixColor(b.tint, RIVER_DEEP, 0.35));
    ctx.fillStyle = bodyGrad;
    if (setback) {
      ctx.fillRect(b.x, baseY - lowerH, b.w, lowerH);
      ctx.fillRect(towerX, b.top, towerW, b.h - lowerH + 1);
    } else {
      ctx.fillRect(b.x, b.top, b.w, b.h);
    }
    // Shadow face (right) for depth.
    ctx.fillStyle = withAlpha(RIVER_DEEP, 0.35);
    const faceW = Math.max(1, b.w * 0.18);
    if (setback) {
      ctx.fillRect(b.x + b.w - faceW, baseY - lowerH, faceW, lowerH);
      ctx.fillRect(towerX + towerW - faceW * 0.7, b.top, faceW * 0.7, b.h - lowerH);
    } else ctx.fillRect(b.x + b.w - faceW, b.top, faceW, b.h);

    // Windows: grid, lit share = b.lit.
    const cols = Math.floor((b.w - 2) / cell);
    if (cols >= 1 && b.h > cell * 1.6) {
      const ww = cell * 0.55;
      const wh = cell * 0.7;
      const rowStep = cell * 1.35;
      const nRows = Math.floor((b.h - cell) / rowStep);
      const x0 = b.x + (b.w - cols * cell) / 2 + (cell - ww) / 2;
      for (let rr = 0; rr < nRows; rr++) {
        const wy = b.top + cell * 0.6 + rr * rowStep;
        const inTower = setback && wy < baseY - lowerH;
        for (let cc = 0; cc < cols; cc++) {
          const wx = x0 + cc * cell;
          if (inTower && (wx < towerX + 1 || wx + ww > towerX + towerW - 1)) continue;
          const roll = r();
          if (roll < b.lit) {
            ctx.fillStyle = r() < 0.12 ? WINDOW_COOL : mixColor(WINDOW_WARM, DUSK_GLOW, r() * 0.5);
          } else {
            ctx.fillStyle = withAlpha(mixColor(b.tint, RIVER_DEEP, 0.4), 0.9);
          }
          ctx.fillRect(wx, wy, ww, wh);
        }
      }
    }

    // True-height roof ledge (bright cap line marks the value).
    const capX = setback ? towerX : b.x;
    const capW = setback ? towerW : b.w;
    ctx.fillStyle = mixColor(b.tint, DUSK_GLOW, 0.55);
    ctx.fillRect(capX - (mini ? 0 : 1), b.top, capW + (mini ? 0 : 2), mini ? 1 : 2);

    // Rooftop ornament (thin decoration above the true height).
    const cx = capX + capW / 2;
    const om = Math.max(2, Math.min(ornMax, b.h * 0.5));
    ctx.fillStyle = mixColor(b.tint, RIVER_DEEP, 0.15);
    ctx.strokeStyle = mixColor(b.tint, DUSK_HORIZON, 0.25);
    ctx.lineWidth = 1;
    if (b.orn === "spire") {
      const sw = Math.max(2, capW * 0.32);
      ctx.beginPath();
      ctx.moveTo(cx - sw / 2, b.top);
      ctx.lineTo(cx, b.top - om);
      ctx.lineTo(cx + sw / 2, b.top);
      ctx.closePath();
      ctx.fill();
    } else if (b.orn === "waterTower" && capW > 10) {
      const tw = Math.min(capW * 0.32, 12);
      const th = Math.min(om * 0.55, 9);
      const tx = capX + capW * 0.22;
      ctx.beginPath();
      ctx.moveTo(tx + 1, b.top);
      ctx.lineTo(tx + 1, b.top - om * 0.4);
      ctx.moveTo(tx + tw - 1, b.top);
      ctx.lineTo(tx + tw - 1, b.top - om * 0.4);
      ctx.stroke();
      ctx.fillRect(tx, b.top - om * 0.4 - th, tw, th);
      ctx.beginPath();
      ctx.moveTo(tx - 1, b.top - om * 0.4 - th);
      ctx.lineTo(tx + tw / 2, b.top - om * 0.4 - th - Math.min(4, th * 0.5));
      ctx.lineTo(tx + tw + 1, b.top - om * 0.4 - th);
      ctx.closePath();
      ctx.fill();
    } else if (b.orn === "antenna") {
      ctx.beginPath();
      ctx.moveTo(cx, b.top);
      ctx.lineTo(cx, b.top - om);
      ctx.stroke();
      ctx.fillStyle = BEACON_RED;
      ctx.beginPath();
      ctx.arc(cx, b.top - om, mini ? 0.8 : 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.orn === "crown" && capW > 8) {
      const steps = 3;
      for (let s = 1; s <= steps; s++) {
        const sw = capW * (1 - s * 0.22);
        const sh = (om * 0.5) / steps;
        ctx.fillRect(cx - sw / 2, b.top - sh * s, sw, sh + 0.5);
      }
    } else if (b.orn === "ledge" && capW > 8 && !mini) {
      ctx.fillRect(capX + capW * 0.15, b.top - Math.min(4, om * 0.3), capW * 0.25, Math.min(4, om * 0.3));
    }
    ctx.globalAlpha = 1;

    // Hover hit: the building body (street to roof ledge).
    const summaryCols = [fieldName(env, xi), artMeasureTitle(env, yi)];
    const summaryRow: (string | number | null)[] = [b.label, b.value];
    if (hasSi) {
      summaryCols.push(fieldName(env, si));
      summaryRow.push(Number.isFinite(b.litRaw) ? b.litRaw : null);
    }
    hitRect(env, b.x, b.top, b.w, Math.max(1, b.h), [[xi, b.label]], firstRowIndex(rows, xi, b.label), {
      columns: summaryCols,
      row: summaryRow,
    });
  }

  if (mini) return;

  // ---- Value tags above roofs -------------------------------------------
  if (showValues) {
    ctx.font = oddFont(env, 11, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (const b of buildings) {
      const txt = artValueLabel(b.value);
      if (!txt) continue;
      const tw = ctx.measureText(txt).width;
      if (tw + 6 > slot) continue;
      const cx = b.x + b.w / 2;
      const ty = b.top - ornMax - 2;
      ctx.fillStyle = withAlpha(ink.bg, 0.72);
      ctx.fillRect(cx - tw / 2 - 3, ty - valuePx - 2, tw + 6, valuePx + 3);
      ctx.fillStyle = ink.text;
      ctx.fillText(txt, cx, ty);
    }
  }

  // ---- Street signs (category names) -----------------------------------
  if (signs) {
    ctx.font = oddFont(env, 12, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const room = stagger ? slot * 2 - 6 : slot - 4;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      const cx = Math.max(plot.left + room / 2, Math.min(plot.right - room / 2, b.x + b.w / 2));
      const txt = fitTextEllipsis(ctx, b.label, room - 10);
      if (!txt) continue;
      const tw = Math.min(room, ctx.measureText(txt).width + 10);
      const plateY = stagger ? baseY + 4 + (i % 2) * (plateH + 3) : baseY + (signBand - plateH) / 2 + 1;
      // Post from the street down to the plate (lower-row signs hang longer).
      ctx.strokeStyle = withAlpha(DUSK_GLOW, 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(b.x + b.w / 2 + 0.5, baseY + 1);
      ctx.lineTo(b.x + b.w / 2 + 0.5, plateY);
      ctx.stroke();
      const plate = mixColor(SIGN_GREEN, env.colors[i % Math.max(1, env.colors.length)] ?? env.single, 0.12);
      ctx.fillStyle = plate;
      ctx.fillRect(cx - tw / 2, plateY, tw, plateH);
      ctx.strokeStyle = withAlpha(inkOn(plate), 0.55);
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - tw / 2 + 1.5, plateY + 1.5, Math.max(1, tw - 3), Math.max(1, plateH - 3));
      ctx.fillStyle = inkOn(plate);
      ctx.fillText(txt, cx, plateY + plateH / 2 + 0.5);
    }
  }

  // ---- Annotation: legend (top-left of sky) -----------------------------
  ctx.font = oddFont(env, 12, 500);
  ctx.textBaseline = "middle";
  const ay = skyTop + annotH / 2 + 1;
  if (env.opts.legendPosition !== "none") {
    const parts = [`Height = ${artMeasureTitle(env, yi)}`];
    if (hasSi) parts.push(`lit windows = ${fieldName(env, si)} (${formatAxisValue(sMin)}–${formatAxisValue(sMax)})`);
    const legend = fitTextEllipsis(ctx, parts.join(" · "), pw * 0.72 - (hasSi ? 14 : 0));
    if (legend) {
      const lw = ctx.measureText(legend).width + (hasSi ? 14 : 0);
      ctx.fillStyle = withAlpha(ink.bg, 0.72);
      ctx.fillRect(plot.left + 4, skyTop + 3, lw + 8, annotH - 4);
      let lx = plot.left + 8;
      if (hasSi) {
        ctx.fillStyle = BUILDING_BASE;
        ctx.fillRect(lx - 1.5, ay - 5.5, 9, 11);
        ctx.fillStyle = WINDOW_WARM;
        ctx.fillRect(lx, ay - 4, 6, 8);
        lx += 12;
      }
      ctx.fillStyle = ink.text;
      ctx.textAlign = "left";
      ctx.fillText(legend, lx, ay);
    }
  }

  // ---- Notes (bottom-right, over the river): nothing drops silently -----
  const notes: string[] = [];
  if (hidden > 0) notes.push(`+${hidden} more (Top ${items.length})`);
  if (nonPositive > 0) notes.push(`${nonPositive} ≤ 0 hidden`);
  if (!signs) notes.push("hover for names");
  if (notes.length) {
    const noteText = fitTextEllipsis(ctx, notes.join(" · "), pw - 16);
    if (noteText) {
      const nw = ctx.measureText(noteText).width;
      const nh = Math.min(riverH - 4, labelPx + 6);
      const ny = plot.bottom - nh - 2;
      ctx.fillStyle = withAlpha(ink.bg, 0.72);
      ctx.fillRect(plot.right - nw - 12, ny, nw + 8, nh);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "right";
      ctx.fillText(noteText, plot.right - 8, ny + nh / 2 + 0.5);
    }
  }
}
