// =================================================================
// Loom — Solar system (art chart)
// =================================================================
// Categories become planets orbiting a sun inside a "space window":
//   • planet AREA ∝ value (one shared sqrt scale — truthful, monotonic),
//   • orbit order = rank (largest value on the innermost orbit),
//   • the sun carries the total (when the aggregate is additive),
//   • categories past Top N become an asteroid belt on the outermost
//     orbit (same area scale, still hoverable) — never silently dropped,
//   • a mission placard under the window explains the encoding and
//     carries a reference-planet size key.
// Planet surfaces are procedural (gas bands, storms, craters, ice caps)
// tinted from the palette; every random draw comes from `artRandom`
// seeded by label / canvas size, so repaints are pixel-stable.
// Encoding: xi = planet category, yi = measure (count when -1); ci / si unused.
// =================================================================
import { formatAxisValue } from "../../chartAxes";
import { inkOn, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { chartTypeRamp } from "../../chartType";
import { groupSum } from "../../oddChartsRec";
import type { PlotRect } from "../../chartLooks";
import { basePlot, fieldName, firstRowIndex, hitCircle, oddFont, percentLabel, wrapText, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, artValueLabel, hashString } from "./artShared";

// ---- material tints (artistic base colors, mixed with theme ink / palette) ----
/** Deep-space base for the viewing window. */
const SPACE_DEEP = "#070b1c";
/** Slightly lifted nebula floor. */
const SPACE_DUSK = "#18163a";
/** Starlight / specular white. */
const STAR_WHITE = "#f4f6ff";
/** Sun core → photosphere → limb. */
const SUN_CORE = "#fff6dc";
const SUN_MID = "#ffbe55";
const SUN_EDGE = "#e2622a";
/** Asteroid rock. */
const ROCK = "#8a8172";

const TAU = Math.PI * 2;
/** Orbit tilt: ellipse minor / major axis (viewing the ecliptic from slightly above). */
const TILT = 0.2;
/** Asteroids drawn (and hit-registered) at most; the placard reports any surplus. */
const MAX_ASTEROIDS = 400;

type Body = { label: string; value: number };
type Planet = Body & { rank: number; x: number; y: number; r: number; a: number; b: number; color: string; ringed: boolean; above: boolean };

export function drawSolarSystem(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Solar system needs a category column";
  if (!rows.length) return "No rows to draw";
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k, v]) => k !== "null" && k !== "undefined" && k !== "" && Number.isFinite(v));
  const positive: Body[] = all.filter(([, v]) => v > 0).map(([label, value]) => ({ label, value }));
  const nonPositive = all.length - positive.length;
  if (!positive.length) {
    return all.length
      ? `Solar system sizes planets by value — all ${all.length} categories are zero or negative`
      : "Nothing to draw — no category has a numeric value";
  }
  const cap = artCap(env, 9);
  const bodies = positive.slice(0, cap);
  const belt = positive.slice(cap);
  const { mini } = env;

  // ---- layout: space window + placard ----------------------------------------
  const base = basePlot(env);
  const fs = Math.max(11, chartTypeRamp(env.opts.axisFontSize).mark);
  const lh = Math.round(fs * 1.25);
  const legendOn = env.opts.legendPosition !== "none";
  const beltCount = Math.max(0, positive.length - cap);
  let noteLines: string[] = [];
  if (!mini) {
    ctx.save();
    ctx.font = oddFont(env, fs - 2);
    const notes = placardNotes({ n: bodies.length, additive: how === "sum" || how === "count", belt, asteroidsDrawn: Math.min(beltCount, MAX_ASTEROIDS), nonPositive });
    noteLines = wrapText(ctx, notes, Math.max(40, base.right - base.left - (legendOn ? 32 + Math.min(170, (base.right - base.left) * 0.3) : 0)), 2);
    ctx.restore();
  }
  const placardH = mini ? 0 : legendOn ? (1 + noteLines.length) * lh + 16 : noteLines.length * lh + 6;
  const panel: PlotRect = {
    left: base.left,
    top: base.top,
    right: Math.max(base.left + 20, base.right),
    bottom: Math.max(base.top + 30, base.bottom - (placardH ? placardH + 8 : 0)),
  };
  const W = panel.right - panel.left;
  const H = panel.bottom - panel.top;
  const cy = panel.top + H * 0.5;
  const space = mixColor(SPACE_DEEP, env.ink.bg, env.ink.light ? 0.05 : 0.22);
  const spaceInk = inkOn(space);
  const total = positive.reduce((s, d) => s + d.value, 0);
  const additive = how === "sum" || how === "count";

  const sunR = Math.max(6, Math.min(H * 0.46, W * (mini ? 0.2 : 0.2)));
  const sunCx = panel.left - sunR * 0.38;

  // ---- planet geometry (truthful: r = s · √(v / vmax)) -----------------------
  const vmax = bodies[0]!.value;
  const n = bodies.length;
  const beltRoom = belt.length ? Math.max(10, Math.min(44, W * 0.09)) : 0;
  const x0 = sunCx + sunR + (mini ? 6 : 16);
  const x1 = panel.right - (mini ? 6 : 14) - beltRoom;
  const ringFactor = (i: number) => (i === 0 ? 3.9 : 2);
  const unit = bodies.map((d) => Math.sqrt(d.value / vmax));
  const widthUnits = unit.reduce((s, u, i) => s + u * ringFactor(i), 0);
  const minGap = mini ? 2 : 8;
  const avail = Math.max(4, x1 - x0 - (n + 1) * minGap);
  const dyMax = Math.min(H * 0.07, mini ? 4 : 18);
  const labelRoom = mini ? 2 : 2 * lh + 10;
  const sHeight = Math.max(2, H * 0.5 - dyMax - labelRoom - 4);
  const s = Math.max(1.5, Math.min(avail / Math.max(1e-6, widthUnits), sHeight, W * 0.16));
  const widths = unit.map((u, i) => Math.max(2, u * s * ringFactor(i)));
  const extra = Math.max(0, x1 - x0 - widths.reduce((a, b) => a + b, 0));
  // Outer gaps widen a little, like real orbital spacing.
  const gw = Array.from({ length: n + 1 }, (_, i) => Math.pow(i + 1, 0.5));
  const gwSum = gw.reduce((a, b) => a + b, 0);
  const planets: Planet[] = [];
  let cursor = x0;
  bodies.forEach((d, i) => {
    cursor += (extra * gw[i]!) / gwSum;
    const r = Math.max(mini ? 1 : 1.5, unit[i]! * s);
    const x = cursor + widths[i]! / 2;
    cursor += widths[i]!;
    const above = n > 1 && i % 2 === 1;
    const dy = n > 1 ? (above ? -dyMax : dyMax * 0.7) : 0;
    const dx = Math.max(1, x - sunCx);
    const a = Math.sqrt(dx * dx + (dy / TILT) * (dy / TILT));
    planets.push({
      ...d,
      rank: i,
      x,
      y: cy + dy,
      r,
      a,
      b: a * TILT,
      color: env.colors[i % env.colors.length] ?? env.single,
      ringed: i === 0 && r >= (mini ? 4 : 7),
      above,
    });
  });

  // ---- paint -----------------------------------------------------------------
  ctx.save();
  roundRectPath(ctx, panel.left, panel.top, W, H, mini ? 4 : 10);
  ctx.clip();
  paintSpace(ctx, env, panel, space);
  paintStarfield(ctx, env, panel);
  paintOrbits(ctx, env, planets, sunCx, cy, spaceInk);
  paintSun(ctx, env, panel, sunCx, cy, sunR);
  if (belt.length) paintBelt(ctx, env, rows, xi, yi, belt, sunCx, cy, panel.right - beltRoom / 2 - 4, beltRoom, panel);
  ctx.globalAlpha = env.alpha;
  for (const p of planets) paintPlanet(ctx, env, p, mini);
  ctx.globalAlpha = 1;
  ctx.restore();

  // Window frame.
  ctx.strokeStyle = withAlpha(env.ink.border, 0.9);
  ctx.lineWidth = 1;
  roundRectPath(ctx, panel.left + 0.5, panel.top + 0.5, W - 1, H - 1, mini ? 4 : 10);
  ctx.stroke();

  const summaryCols = [fieldName(env, xi), artMeasureTitle(env, yi)];
  for (const p of planets) {
    hitCircle(env, p.x, p.y, Math.max(3, p.r), [[xi, p.label]], firstRowIndex(rows, xi, p.label), {
      columns: summaryCols,
      row: [p.label, p.value],
    });
  }

  if (mini) return;
  paintSunLabel(ctx, env, panel, sunCx, cy, sunR, additive ? total : NaN, positive.length);
  paintPlanetLabels(ctx, env, planets, panel, fs, lh, total, additive, spaceInk);
  paintPlacard(ctx, env, yi, panel, placardH, fs, lh, noteLines, { total, additive, vmax, s });
}

// ---- background --------------------------------------------------------------

function paintSpace(ctx: CanvasRenderingContext2D, env: OddEnv, p: PlotRect, space: string): void {
  const W = p.right - p.left;
  const H = p.bottom - p.top;
  const g = ctx.createLinearGradient(p.left, p.top, p.right, p.bottom);
  g.addColorStop(0, mixColor(space, SPACE_DUSK, 0.45));
  g.addColorStop(0.55, space);
  g.addColorStop(1, mixColor(space, SPACE_DEEP, 0.5));
  ctx.fillStyle = g;
  ctx.fillRect(p.left, p.top, W, H);
  if (env.mini) return;
  // Two faint palette-tinted nebulae.
  const rnd = artRandom(`nebula:${Math.round(W)}x${Math.round(H)}`);
  for (let k = 0; k < 2; k++) {
    const nx = p.left + W * (0.45 + rnd() * 0.5);
    const ny = p.top + H * (k ? 0.75 + rnd() * 0.2 : 0.05 + rnd() * 0.25);
    const nr = Math.max(10, Math.min(W, H) * (0.35 + rnd() * 0.3));
    const tint = env.colors[(k * 2 + 1) % env.colors.length] ?? env.single;
    const ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
    ng.addColorStop(0, withAlpha(tint, 0.14));
    ng.addColorStop(0.5, withAlpha(mixColor(tint, SPACE_DUSK, 0.5), 0.06));
    ng.addColorStop(1, withAlpha(tint, 0));
    ctx.fillStyle = ng;
    ctx.fillRect(p.left, p.top, W, H);
  }
}

function paintStarfield(ctx: CanvasRenderingContext2D, env: OddEnv, p: PlotRect): void {
  const W = p.right - p.left;
  const H = p.bottom - p.top;
  const rnd = artRandom(`stars:${Math.round(W)}x${Math.round(H)}`);
  const count = env.mini ? 36 : Math.max(40, Math.min(260, Math.round((W * H) / 900)));
  for (let k = 0; k < count; k++) {
    const x = p.left + rnd() * W;
    const y = p.top + rnd() * H;
    const m = rnd();
    const size = 0.35 + m * m * m * (env.mini ? 1 : 1.6);
    const tint = env.colors[Math.floor(rnd() * env.colors.length)] ?? env.single;
    ctx.fillStyle = withAlpha(mixColor(STAR_WHITE, tint, 0.18 * rnd()), 0.25 + rnd() * 0.65);
    if (size < 0.9) ctx.fillRect(x, y, size * 1.4, size * 1.4);
    else {
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
      if (!env.mini && size > 1.45) {
        // Diffraction sparkle on the brightest few.
        ctx.strokeStyle = withAlpha(STAR_WHITE, 0.35);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - size * 3, y);
        ctx.lineTo(x + size * 3, y);
        ctx.moveTo(x, y - size * 3);
        ctx.lineTo(x, y + size * 3);
        ctx.stroke();
      }
    }
  }
}

function paintOrbits(ctx: CanvasRenderingContext2D, env: OddEnv, planets: Planet[], cx: number, cy: number, spaceInk: string): void {
  for (const p of planets) {
    const tint = mixColor(spaceInk, p.color, 0.35);
    ctx.lineWidth = env.mini ? 0.6 : 1;
    // Far half (top) fainter and dashed, near half (bottom) brighter.
    ctx.setLineDash(env.mini ? [] : [3, 4]);
    ctx.strokeStyle = withAlpha(tint, env.mini ? 0.18 : 0.2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0, p.a), Math.max(0, p.b), 0, Math.PI, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = withAlpha(tint, env.mini ? 0.26 : 0.34);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0, p.a), Math.max(0, p.b), 0, 0, Math.PI);
    ctx.stroke();
  }
}

// ---- the sun -------------------------------------------------------------------

function paintSun(ctx: CanvasRenderingContext2D, env: OddEnv, panel: PlotRect, cx: number, cy: number, r: number): void {
  const mid = mixColor(SUN_MID, env.single, 0.1);
  // Corona.
  const cg = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.7);
  cg.addColorStop(0, withAlpha(mid, 0.45));
  cg.addColorStop(0.4, withAlpha(SUN_EDGE, 0.12));
  cg.addColorStop(1, withAlpha(SUN_EDGE, 0));
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.7, 0, TAU);
  ctx.fill();
  // Photosphere with limb darkening.
  const g = ctx.createRadialGradient(cx + r * 0.15, cy - r * 0.1, 0, cx, cy, r);
  g.addColorStop(0, SUN_CORE);
  g.addColorStop(0.55, mixColor(SUN_CORE, mid, 0.7));
  g.addColorStop(0.88, mid);
  g.addColorStop(1, SUN_EDGE);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  if (env.mini) return;
  // Granulation + a couple of sunspots on the visible part.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.clip();
  const rnd = artRandom(`sun:${Math.round(r)}`);
  for (let k = 0; k < 90; k++) {
    const ang = rnd() * TAU;
    const rr = Math.sqrt(rnd()) * r;
    const gx = cx + Math.cos(ang) * rr;
    const gy = cy + Math.sin(ang) * rr;
    if (gx < panel.left - 4) continue;
    ctx.fillStyle = withAlpha(rnd() > 0.5 ? SUN_CORE : SUN_EDGE, 0.08 + rnd() * 0.1);
    ctx.beginPath();
    ctx.arc(gx, gy, 1 + rnd() * r * 0.06, 0, TAU);
    ctx.fill();
  }
  for (let k = 0; k < 2; k++) {
    const sx = cx + r * (0.62 + rnd() * 0.18);
    const sy = cy + (k ? 1 : -1) * r * (0.35 + rnd() * 0.25);
    const sr = Math.max(1, r * (0.025 + rnd() * 0.02));
    ctx.fillStyle = withAlpha(SUN_EDGE, 0.55);
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 1.8, 0, TAU);
    ctx.fill();
    ctx.fillStyle = withAlpha(mixColor(SUN_EDGE, SPACE_DEEP, 0.5), 0.7);
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function paintSunLabel(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  panel: PlotRect,
  cx: number,
  cy: number,
  r: number,
  total: number,
  bodies: number,
): void {
  const visible = cx + r - panel.left;
  const maxW = visible * 0.78;
  if (maxW < 30) return;
  const tx = panel.left + visible * 0.46;
  const ink = inkOn(SUN_MID);
  ctx.textAlign = "center";
  ctx.fillStyle = withAlpha(ink, 0.75);
  ctx.font = oddFont(env, 10, 700);
  ctx.textBaseline = "bottom";
  const head = Number.isFinite(total) ? "TOTAL" : "BODIES";
  ctx.fillText(fitTextEllipsis(ctx, head, maxW), tx, cy - 1);
  ctx.fillStyle = ink;
  ctx.font = oddFont(env, 15, 700);
  ctx.textBaseline = "top";
  ctx.fillText(fitTextEllipsis(ctx, Number.isFinite(total) ? artValueLabel(total) : String(bodies), maxW), tx, cy + 1);
}

// ---- planets ---------------------------------------------------------------------

function paintPlanet(ctx: CanvasRenderingContext2D, env: OddEnv, p: Planet, mini: boolean): void {
  const { x, y, r, color } = p;
  if (!(r > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const hi = mixColor(color, STAR_WHITE, 0.55);
  const lo = mixColor(color, SPACE_DEEP, 0.62);
  const rnd = artRandom(hashString(p.label) ^ (p.rank * 7919));
  const ring = p.ringed ? ringGeometry(p, rnd) : null;

  // Atmosphere glow.
  if (!mini) {
    const ag = ctx.createRadialGradient(x, y, r * 0.95, x, y, r * 1.35);
    ag.addColorStop(0, withAlpha(hi, 0.28));
    ag.addColorStop(1, withAlpha(hi, 0));
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.35, 0, TAU);
    ctx.fill();
  }
  // Far half of the ring sits behind the planet.
  if (ring) paintRing(ctx, p, ring, hi, lo, false);

  // Lit body (sun is to the left).
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.35, r * 0.05, x - r * 0.1, y, r * 1.25);
  g.addColorStop(0, hi);
  g.addColorStop(0.45, color);
  g.addColorStop(1, lo);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();

  // Surface texture, clipped to the disc.
  if (r >= 2.5) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    const style = surfaceStyle(p, rnd);
    if (style === "gas") paintBands(ctx, p, rnd, hi, lo, mini ? 3 : 7 + Math.floor(rnd() * 4), mini);
    else if (style === "ice") {
      paintBands(ctx, p, rnd, hi, lo, mini ? 2 : 4, mini);
      if (!mini) paintIceCaps(ctx, p, hi);
    } else if (!mini) paintCraters(ctx, p, rnd, hi, lo);
    else paintBands(ctx, p, rnd, hi, lo, 2, mini);
    // Terminator: the side away from the sun falls into night.
    const tg = ctx.createLinearGradient(x - r, y - r * 0.2, x + r, y + r * 0.2);
    tg.addColorStop(0, withAlpha(SPACE_DEEP, 0));
    tg.addColorStop(0.5, withAlpha(SPACE_DEEP, 0.08));
    tg.addColorStop(1, withAlpha(SPACE_DEEP, 0.62));
    ctx.fillStyle = tg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }
  // Rim light from the sun side.
  if (!mini && r >= 3) {
    ctx.strokeStyle = withAlpha(hi, 0.55);
    ctx.lineWidth = Math.max(0.8, r * 0.05);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r - ctx.lineWidth / 2), Math.PI * 0.62, Math.PI * 1.38);
    ctx.stroke();
  }
  if (ring) paintRing(ctx, p, ring, hi, lo, true);
}

type RingGeo = { rx: number; ry: number; tilt: number; bands: { t: number; w: number; a: number }[] };

function ringGeometry(p: Planet, rnd: () => number): RingGeo {
  const bands: RingGeo["bands"] = [];
  const nb = 4 + Math.floor(rnd() * 3);
  for (let k = 0; k < nb; k++) bands.push({ t: 1.25 + (k / nb) * 0.6 + rnd() * 0.04, w: 0.06 + rnd() * 0.08, a: 0.35 + rnd() * 0.45 });
  return { rx: p.r, ry: p.r * 0.3, tilt: -0.22, bands };
}

function paintRing(ctx: CanvasRenderingContext2D, p: Planet, g: RingGeo, hi: string, lo: string, front: boolean): void {
  const a0 = front ? 0 : Math.PI;
  const a1 = front ? Math.PI : TAU;
  for (const b of g.bands) {
    ctx.strokeStyle = withAlpha(mixColor(hi, lo, 0.25 + (b.t - 1.25) * 0.4), b.a * (front ? 1 : 0.8));
    ctx.lineWidth = Math.max(0.6, b.w * p.r);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, Math.max(0, g.rx * b.t), Math.max(0, g.ry * b.t), g.tilt, a0, a1);
    ctx.stroke();
  }
}

function surfaceStyle(p: Planet, rnd: () => number): "gas" | "ice" | "rock" {
  const roll = rnd();
  if (p.rank <= 1) return "gas";
  if (p.r < 6) return roll < 0.5 ? "rock" : "ice";
  return roll < 0.4 ? "gas" : roll < 0.65 ? "ice" : "rock";
}

function paintBands(ctx: CanvasRenderingContext2D, p: Planet, rnd: () => number, hi: string, lo: string, count: number, mini: boolean): void {
  const { x, y, r } = p;
  let top = y - r;
  for (let k = 0; k < count && top < y + r; k++) {
    const h = ((2 * r) / count) * (0.5 + rnd());
    const amp = mini ? 0 : r * 0.05 * rnd();
    const phase = rnd() * TAU;
    const tone = rnd();
    ctx.fillStyle = withAlpha(tone > 0.5 ? mixColor(p.color, hi, (tone - 0.5) * 0.9) : mixColor(p.color, lo, (0.5 - tone) * 1.1), 0.35 + rnd() * 0.3);
    ctx.beginPath();
    const steps = mini ? 2 : 8;
    for (let s = 0; s <= steps; s++) {
      const px = x - r + (2 * r * s) / steps;
      const py = top + Math.sin(phase + (s / steps) * 4) * amp;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let s = steps; s >= 0; s--) {
      const px = x - r + (2 * r * s) / steps;
      ctx.lineTo(px, top + h + Math.sin(phase + 1.3 + (s / steps) * 4) * amp);
    }
    ctx.closePath();
    ctx.fill();
    top += h * (0.8 + rnd() * 0.6);
  }
  // A storm on the biggest gas giants.
  if (!mini && r > 12 && rnd() > 0.35) {
    const sx = x - r * (0.1 + rnd() * 0.3);
    const sy = y + r * (0.15 + rnd() * 0.3);
    ctx.fillStyle = withAlpha(mixColor(p.color, SUN_EDGE, 0.45), 0.75);
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 0.17, r * 0.09, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = withAlpha(hi, 0.5);
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

function paintIceCaps(ctx: CanvasRenderingContext2D, p: Planet, hi: string): void {
  ctx.fillStyle = withAlpha(mixColor(hi, STAR_WHITE, 0.6), 0.75);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - p.r * 0.95, p.r * 0.55, p.r * 0.2, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + p.r * 0.97, p.r * 0.4, p.r * 0.14, 0, 0, TAU);
  ctx.fill();
}

function paintCraters(ctx: CanvasRenderingContext2D, p: Planet, rnd: () => number, hi: string, lo: string): void {
  // Mottled maria first.
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = withAlpha(lo, 0.18 + rnd() * 0.12);
    ctx.beginPath();
    ctx.ellipse(p.x + (rnd() - 0.5) * p.r * 1.4, p.y + (rnd() - 0.5) * p.r * 1.4, p.r * (0.2 + rnd() * 0.3), p.r * (0.15 + rnd() * 0.2), rnd() * Math.PI, 0, TAU);
    ctx.fill();
  }
  const count = Math.min(14, 3 + Math.floor(p.r / 3));
  for (let k = 0; k < count; k++) {
    const ang = rnd() * TAU;
    const d = Math.sqrt(rnd()) * p.r * 0.85;
    const cx = p.x + Math.cos(ang) * d;
    const cy = p.y + Math.sin(ang) * d;
    const cr = Math.max(0.6, p.r * (0.05 + rnd() * 0.12));
    ctx.fillStyle = withAlpha(lo, 0.45);
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, TAU);
    ctx.fill();
    // Rim catches light on the far side from the sun.
    ctx.strokeStyle = withAlpha(hi, 0.4);
    ctx.lineWidth = Math.max(0.5, cr * 0.25);
    ctx.beginPath();
    ctx.arc(cx, cy, cr, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
  }
}

// ---- asteroid belt (categories beyond Top N) ---------------------------------------

/**
 * Categories past Top N orbit as an asteroid belt on the outermost orbit.
 * Asteroids are NOT on the planet scale (that would make them as big as the
 * planets they trail); their size only ranks within the belt, and the
 * placard says so. Every asteroid is still hoverable with its true value.
 */
function paintBelt(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  rows: unknown[][],
  xi: number,
  yi: number,
  belt: Body[],
  cx: number,
  cy: number,
  beltX: number,
  room: number,
  panel: PlotRect,
): number {
  const a = Math.max(1, beltX - cx);
  const b = a * TILT;
  const rnd = artRandom(`belt:${belt.length}:${Math.round(a)}`);
  // Dust lane along the whole visible belt ellipse.
  const fullSpan = Math.PI * 0.5;
  if (!env.mini) {
    for (let k = 0; k < 220; k++) {
      const t = (rnd() * 2 - 1) * fullSpan;
      const jr = (rnd() - 0.5) * room * 0.9;
      const px = cx + (a + jr) * Math.cos(t);
      const py = cy + (b + jr * TILT) * Math.sin(t);
      ctx.fillStyle = withAlpha(mixColor(ROCK, STAR_WHITE, rnd() * 0.4), 0.12 + rnd() * 0.25);
      ctx.fillRect(px, py, 0.9, 0.9);
    }
  }
  // Asteroids sit on the near edge of the belt (right side of the window).
  const yLo = panel.top + 8;
  const yHi = panel.bottom - 8;
  const maxSin = Math.min(1, Math.max(0, Math.min(cy - yLo, yHi - cy) / Math.max(1, b)));
  const span = Math.min(Math.asin(maxSin), Math.acos(Math.max(-1, Math.min(1, 1 - (room * 0.6) / a))) + 0.05);
  const shown = belt.slice(0, MAX_ASTEROIDS);
  const bmax = Math.max(1e-9, shown[0]?.value ?? 1);
  const rMax = env.mini ? 1.6 : Math.max(2, Math.min(4.5, room * 0.12));
  const cols = [fieldName(env, xi), artMeasureTitle(env, yi)];
  ctx.globalAlpha = env.alpha;
  shown.forEach((d, j) => {
    const t = shown.length === 1 ? 0 : -span + (2 * span * (j + 0.5)) / shown.length + (rnd() - 0.5) * (span / shown.length);
    const jr = (rnd() - 0.5) * room * 0.7;
    const px = Math.max(panel.left + 3, Math.min(panel.right - 3, cx + (a + jr) * Math.cos(t)));
    const py = Math.max(panel.top + 3, Math.min(panel.bottom - 3, cy + (b + jr * TILT) * Math.sin(t)));
    const r = Math.max(0.8, rMax * Math.sqrt(Math.max(0, d.value) / bmax));
    const tint = env.colors[(j + 3) % env.colors.length] ?? env.single;
    const rock = mixColor(ROCK, tint, 0.3);
    ctx.fillStyle = mixColor(rock, STAR_WHITE, 0.2 + rnd() * 0.2);
    ctx.beginPath();
    // Lumpy rocks: a few jittered vertices instead of a perfect disc.
    if (r > 1.6 && !env.mini) {
      const vs = 6;
      for (let v = 0; v < vs; v++) {
        const ang = (v / vs) * TAU;
        const rr = r * (0.75 + rnd() * 0.45);
        if (v === 0) ctx.moveTo(px + Math.cos(ang) * rr, py + Math.sin(ang) * rr);
        else ctx.lineTo(px + Math.cos(ang) * rr, py + Math.sin(ang) * rr);
      }
      ctx.closePath();
    } else ctx.arc(px, py, r, 0, TAU);
    ctx.fill();
    hitCircle(env, px, py, Math.max(3, r + 1), [[xi, d.label]], firstRowIndex(rows, xi, d.label), { columns: cols, row: [d.label, d.value] });
  });
  ctx.globalAlpha = 1;
  return shown.length;
}

// ---- text ------------------------------------------------------------------------

function paintPlanetLabels(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  planets: Planet[],
  panel: PlotRect,
  fs: number,
  lh: number,
  total: number,
  additive: boolean,
  spaceInk: string,
): void {
  const n = planets.length;
  planets.forEach((p, i) => {
    // Labels alternate above / below, so each may use the span to its same-side neighbours.
    const prev = planets[i - 2];
    const next = planets[i + 2];
    const leftRoom = prev ? (p.x - prev.x) / 2 : p.x - panel.left - 4;
    const rightRoom = next ? (next.x - p.x) / 2 : panel.right - p.x - 4;
    const slot = Math.max(0, 2 * Math.min(leftRoom, rightRoom, n === 1 ? (panel.right - panel.left) * 0.3 : Infinity)) - 6;
    if (slot < 18) return;
    const ringPad = p.ringed ? p.r * 0.35 : 0;
    const block = 2 * lh;
    let top = p.above ? p.y - p.r - ringPad - 6 - block : p.y + p.r + ringPad + 6;
    top = Math.max(panel.top + 3, Math.min(panel.bottom - 3 - block, top));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.shadowColor = withAlpha(SPACE_DEEP, 0.9);
    ctx.shadowBlur = 4;
    ctx.font = oddFont(env, fs - 1, 600);
    ctx.fillStyle = spaceInk;
    ctx.fillText(fitTextEllipsis(ctx, p.label, slot), p.x, top);
    ctx.font = oddFont(env, fs - 2, 400);
    ctx.fillStyle = withAlpha(spaceInk, 0.75);
    const value = artValueLabel(p.value);
    const withShare = additive && total > 0 ? `${value} · ${percentLabel(p.value / total)}` : value;
    const line = ctx.measureText(withShare).width <= slot ? withShare : fitTextEllipsis(ctx, value, slot);
    ctx.fillText(line, p.x, top + lh);
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
  });
}

/** Placard notes, most important first (dropped data before encoding reminders). */
function placardNotes(info: { n: number; additive: boolean; belt: Body[]; asteroidsDrawn: number; nonPositive: number }): string {
  const notes: string[] = [];
  if (info.nonPositive > 0) notes.push(`${info.nonPositive} categor${info.nonPositive === 1 ? "y" : "ies"} ≤ 0 not shown`);
  if (info.belt.length) {
    const beltTotal = info.belt.reduce((sum, d) => sum + d.value, 0);
    const surplus = info.belt.length - info.asteroidsDrawn;
    notes.push(
      `+${info.belt.length} more in the asteroid belt${info.additive ? ` (${artValueLabel(beltTotal)})` : ""}, not to scale${surplus > 0 ? `; ${surplus} too many to draw` : ""}`,
    );
  }
  notes.push(`${info.n} planet${info.n === 1 ? "" : "s"}: area tracks value, largest on the inner orbit`);
  return notes.join(" · ");
}

function paintPlacard(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  yi: number,
  panel: PlotRect,
  h: number,
  fs: number,
  lh: number,
  noteLines: string[],
  info: { total: number; additive: boolean; vmax: number; s: number },
): void {
  if (!h) return;
  const { ink } = env;
  const top = panel.bottom + 8;
  const left = panel.left;
  const W = panel.right - panel.left;
  const legend = env.opts.legendPosition !== "none";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  if (!legend) {
    ctx.fillStyle = ink.muted;
    ctx.font = oddFont(env, fs - 2);
    noteLines.forEach((l, k) => ctx.fillText(l, left, top + 2 + k * lh));
    return;
  }

  // Engraved plaque.
  const plate = mixColor(ink.bg, ink.text, ink.light ? 0.05 : 0.08);
  const pg = ctx.createLinearGradient(left, top, left, top + h);
  pg.addColorStop(0, mixColor(plate, ink.text, 0.03));
  pg.addColorStop(1, plate);
  ctx.fillStyle = pg;
  roundRectPath(ctx, left, top, W, h, 6);
  ctx.fill();
  ctx.strokeStyle = withAlpha(ink.border, 0.95);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = withAlpha(ink.border, 0.5);
  roundRectPath(ctx, left + 3, top + 3, W - 6, h - 6, 4);
  ctx.stroke();
  for (const [rx, ry] of [
    [left + 7, top + 7],
    [left + W - 7, top + 7],
    [left + 7, top + h - 7],
    [left + W - 7, top + h - 7],
  ] as const) {
    ctx.fillStyle = withAlpha(ink.muted, 0.6);
    ctx.beginPath();
    ctx.arc(rx, ry, 1.6, 0, TAU);
    ctx.fill();
  }

  // Reference planet (size key) on the right, on the exact planet scale.
  const keyW = sizeKeyWidth(ctx, env, fs, h, info.vmax, info.s);
  const showKey = keyW > 0 && W - keyW > 220;
  if (showKey) paintSizeKey(ctx, env, fs, left + W - 16 - keyW, top + h / 2, h, info.vmax, info.s);

  const tx = left + 16;
  const tw = Math.max(20, W - 32 - (showKey ? keyW + 16 : 0));
  const measure = artMeasureTitle(env, yi);
  const headline = info.additive ? `SOL · ${measure} · total ${artValueLabel(info.total)}` : `SOL · ${measure}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = ink.text;
  ctx.font = oddFont(env, fs - 1, 700);
  ctx.fillText(fitTextEllipsis(ctx, headline, tw), tx, top + 8);
  ctx.fillStyle = ink.muted;
  ctx.font = oddFont(env, fs - 2);
  noteLines.forEach((l, k) => ctx.fillText(fitTextEllipsis(ctx, l, tw), tx, top + 8 + lh * (k + 1)));
}

function sizeKeyRef(h: number, vmax: number, s: number): { ref: number; r: number } | null {
  const rFit = h / 2 - 7;
  if (!(rFit > 2) || !(s > 0) || !(vmax > 0)) return null;
  const vFit = Math.min(vmax, vmax * (rFit / s) * (rFit / s));
  const ref = niceFloor(vFit);
  const r = s * Math.sqrt(ref / vmax);
  return Number.isFinite(r) && r > 0.5 ? { ref, r } : null;
}

/** Largest 1 / 2 / 2.5 / 5 × 10^k not above v (v itself when that fails). */
function niceFloor(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return v;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [5, 2.5, 2, 1]) if (m * p <= v) return m * p;
  return v;
}

function sizeKeyWidth(ctx: CanvasRenderingContext2D, env: OddEnv, fs: number, h: number, vmax: number, s: number): number {
  const k = sizeKeyRef(h, vmax, s);
  if (!k) return 0;
  ctx.font = oddFont(env, fs - 2);
  return k.r * 2 + 8 + ctx.measureText(`= ${formatAxisValue(k.ref)}`).width;
}

function paintSizeKey(ctx: CanvasRenderingContext2D, env: OddEnv, fs: number, x: number, cy: number, h: number, vmax: number, s: number): void {
  const k = sizeKeyRef(h, vmax, s);
  if (!k) return;
  ctx.fillStyle = withAlpha(env.single, Math.max(0.3, env.alpha));
  ctx.beginPath();
  ctx.arc(x + k.r, cy, k.r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = withAlpha(env.ink.text, 0.4);
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.fillStyle = env.ink.muted;
  ctx.font = oddFont(env, fs - 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`= ${formatAxisValue(k.ref)}`, x + k.r * 2 + 8, cy);
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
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
