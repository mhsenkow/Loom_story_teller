// =================================================================
// Loom — Constellations (art chart)
// =================================================================
// A star chart: every row with numeric X / Y becomes a star at its true
// position. Brightness (glow + radius) scales monotonically with the size
// field (else Y). Rows sharing a color category are joined by a minimum
// spanning tree and named in celestial-atlas lettering.
//
// Dark ink → night sky (gradient sky, milky-way dust band, glowing stars).
// Light ink → engraved atlas plate (parchment, ink stars with paper halos).
//
// Encoding: xi = numeric X, yi = numeric Y, ci = optional group,
// si = optional brightness measure. All texture comes from artRandom.
// =================================================================
import { formatAxisValue, niceTicks } from "../../chartAxes";
import { categoryIndex, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { chartFont, chartTypeRamp } from "../../chartType";
import { toNum } from "../../oddChartsRec";
import { basePlot, fieldName, hitCircle, oddFont, rowMatch, type OddEnv } from "../oddShared";
import { artRandom, drawArtLegend, hashString } from "./artShared";

// --- Artistic base materials (mixed with theme ink + palette below) ---
/** Deep zenith blue of the night sky. */
const NIGHT_ZENITH = "#070b1f";
/** Warmer, lighter horizon glow. */
const NIGHT_HORIZON = "#1c1d44";
/** Warm white starlight. */
const STARLIGHT = "#fff4dc";
/** Milky-way dust tint. */
const NEBULA_DUST = "#b9c4ff";
/** Aged atlas paper. */
const PARCHMENT = "#efe3c4";
/** Engraver's iron-gall ink. */
const ATLAS_INK = "#231c33";

const MAX_STARS_FULL = 1800;
const MAX_STARS_MINI = 600;
/** Prim MST is O(k²); larger groups connect their brightest stars only. */
const MST_CAP = 160;
const MAX_GROUP_LABELS = 14;

type Star = {
  ri: number;
  x: number;
  y: number;
  b: number; // brightness 0..1 (monotone in the brightness value)
  raw: number; // brightness value
  g: string | null; // group key
  cx: number;
  cy: number;
  r: number;
};

type Look = {
  light: boolean;
  sky0: string;
  sky1: string;
  frame: string;
  grid: string;
  label: string;
  dust: string;
  star: string;
  halo: string;
};

function lookOf(env: OddEnv): Look {
  const { ink } = env;
  if (ink.light) {
    const paper = mixColor(ink.bg, PARCHMENT, 0.6);
    const inkC = mixColor(ink.text, ATLAS_INK, 0.55);
    return {
      light: true,
      sky0: paper,
      sky1: mixColor(paper, ATLAS_INK, 0.07),
      frame: withAlpha(inkC, 0.75),
      grid: withAlpha(inkC, 0.16),
      label: inkC,
      dust: mixColor(paper, ATLAS_INK, 0.35),
      star: inkC,
      halo: paper,
    };
  }
  const sky0 = mixColor(ink.bg, NIGHT_ZENITH, 0.72);
  const sky1 = mixColor(ink.bg, NIGHT_HORIZON, 0.78);
  return {
    light: false,
    sky0,
    sky1,
    frame: withAlpha(mixColor(ink.muted, STARLIGHT, 0.4), 0.55),
    grid: withAlpha(mixColor(ink.muted, NEBULA_DUST, 0.5), 0.16),
    label: mixColor(ink.text, STARLIGHT, 0.5),
    dust: mixColor(ink.muted, NEBULA_DUST, 0.6),
    star: STARLIGHT,
    halo: sky0,
  };
}

function italicFont(env: OddEnv, size: number, weight: number | string = 400): string {
  return chartFont(Math.max(size, chartTypeRamp(env.opts.axisFontSize).mark), env.font, weight, "italic");
}

function fmt(v: number): string {
  return Number.isFinite(v) ? formatAxisValue(v) : "";
}

export function drawConstellation(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Constellations need two numeric columns (X and Y)";
  const { mini } = env;
  const bi = si >= 0 ? si : yi;

  // ---- Data ----
  let skipped = 0;
  const raw: Omit<Star, "b" | "cx" | "cy" | "r">[] = [];
  rows.forEach((row, ri) => {
    const x = toNum(row[xi]);
    const y = toNum(row[yi]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      skipped++;
      return;
    }
    const bv = toNum(row[bi]);
    raw.push({ ri, x, y, raw: Number.isFinite(bv) ? bv : NaN, g: ci >= 0 ? String(row[ci] ?? "") : null });
  });
  if (!raw.length) return "No numeric X / Y points to place as stars";

  const finiteB = raw.map((s) => s.raw).filter(Number.isFinite);
  // reduce, not spread: tables can hold far more rows than Math.min(...) accepts.
  const bMin = finiteB.length ? finiteB.reduce((a, b) => (b < a ? b : a), Infinity) : 0;
  const bMax = finiteB.length ? finiteB.reduce((a, b) => (b > a ? b : a), -Infinity) : 0;
  const bSpan = bMax - bMin;
  const hasNegB = bMin < 0;
  const norm = (v: number) => (!Number.isFinite(v) ? 0 : bSpan > 0 ? (v - bMin) / bSpan : 0.55);

  let stars: Star[] = raw.map((s) => ({ ...s, b: norm(s.raw), cx: 0, cy: 0, r: 0 }));
  const cap = mini ? MAX_STARS_MINI : MAX_STARS_FULL;
  let hidden = 0;
  if (stars.length > cap) {
    // Keep the brightest stars; say how many faint ones were left out.
    stars = [...stars].sort((a, b) => b.b - a.b || a.ri - b.ri).slice(0, cap);
    hidden = raw.length - cap;
  }

  // ---- Layout ----
  const plot = basePlot(env);
  const look = lookOf(env);
  const sky = {
    x: plot.left,
    y: plot.top,
    w: Math.max(1, plot.right - plot.left),
    h: Math.max(1, plot.bottom - plot.top),
  };
  const tickPx = chartTypeRamp(env.opts.axisFontSize).mark;
  const xs = stars.map((s) => s.x);
  const ys = stars.map((s) => s.y);
  const tx = niceTicks(Math.min(...xs), Math.max(...xs), mini ? 3 : 6);
  const ty = niceTicks(Math.min(...ys), Math.max(...ys), mini ? 3 : 5);
  ctx.font = oddFont(env, tickPx);
  const yLabW = mini ? 0 : Math.max(...ty.ticks.map((t) => ctx.measureText(fmt(t)).width), 10);
  const inset = mini ? 5 : 12;
  const field = {
    left: sky.x + inset + (mini ? 0 : yLabW + 8),
    top: sky.y + inset + (mini ? 0 : 4),
    right: sky.x + sky.w - inset,
    bottom: sky.y + sky.h - inset - (mini ? 0 : tickPx + 8),
  };
  if (field.right - field.left < 8 || field.bottom - field.top < 8) {
    field.left = sky.x + 2;
    field.right = sky.x + sky.w - 2;
    field.top = sky.y + 2;
    field.bottom = sky.y + sky.h - 2;
  }
  const fw = Math.max(1, field.right - field.left);
  const fh = Math.max(1, field.bottom - field.top);
  const xSpan = tx.max - tx.min || 1;
  const ySpan = ty.max - ty.min || 1;
  const px = (v: number) => field.left + ((v - tx.min) / xSpan) * fw;
  const py = (v: number) => field.bottom - ((v - ty.min) / ySpan) * fh;

  const rMin = mini ? 0.9 : 1.6;
  const rMax = mini ? 3 : Math.max(4, Math.min(9, Math.min(fw, fh) / 40));
  for (const s of stars) {
    s.cx = px(s.x);
    s.cy = py(s.y);
    s.r = rMin + Math.sqrt(Math.max(0, s.b)) * (rMax - rMin);
  }

  const seed = hashString(`${env.columns[xi] ?? ""}|${env.columns[yi] ?? ""}|${stars.length}`);
  const rand = artRandom(seed);

  // ---- Sky panel ----
  const grad = ctx.createLinearGradient(sky.x, sky.y, sky.x, sky.y + sky.h);
  grad.addColorStop(0, look.sky0);
  grad.addColorStop(1, look.sky1);
  ctx.fillStyle = grad;
  ctx.fillRect(sky.x, sky.y, sky.w, sky.h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(sky.x, sky.y, sky.w, sky.h);
  ctx.clip();
  drawMilkyWay(ctx, env, look, sky, rand);
  ctx.restore();

  // ---- Frame + RA/Dec-style graticule ----
  ctx.strokeStyle = look.frame;
  ctx.lineWidth = 1;
  ctx.strokeRect(sky.x + 0.5, sky.y + 0.5, Math.max(1, sky.w - 1), Math.max(1, sky.h - 1));
  if (!mini) {
    ctx.strokeRect(sky.x + 3.5, sky.y + 3.5, Math.max(1, sky.w - 7), Math.max(1, sky.h - 7));
    ctx.strokeStyle = look.grid;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    for (const t of tx.ticks) {
      const x = px(t);
      ctx.moveTo(x, field.top);
      ctx.lineTo(x, field.bottom);
    }
    for (const t of ty.ticks) {
      const y = py(t);
      ctx.moveTo(field.left, y);
      ctx.lineTo(field.right, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // Border scale notches + labels (atlas degree marks).
    ctx.strokeStyle = look.frame;
    ctx.beginPath();
    for (const t of tx.ticks) {
      const x = px(t);
      ctx.moveTo(x, field.bottom);
      ctx.lineTo(x, field.bottom + 4);
    }
    for (const t of ty.ticks) {
      const y = py(t);
      ctx.moveTo(field.left - 4, y);
      ctx.lineTo(field.left, y);
    }
    ctx.stroke();
    ctx.fillStyle = withAlpha(look.label, 0.8);
    ctx.font = oddFont(env, tickPx);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const t of tx.ticks) ctx.fillText(fmt(t), px(t), field.bottom + 5);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of ty.ticks) ctx.fillText(fmt(t), field.left - 6, py(t));
    // Axis names in atlas italics.
    ctx.font = italicFont(env, tickPx);
    ctx.fillStyle = withAlpha(look.label, 0.7);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(fitTextEllipsis(ctx, `${fieldName(env, xi)} →`, fw * 0.5), field.right - 2, field.bottom - 3);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(fitTextEllipsis(ctx, `↑ ${fieldName(env, yi)}`, fw * 0.5), field.left + 4, field.top + 2);
  }

  // ---- Constellation lines (MST per group) ----
  const catIdx = categoryIndex(rows, ci);
  const colorOf = (g: string | null) =>
    g == null ? env.single : env.colors[(catIdx.get(g) ?? 0) % Math.max(1, env.colors.length)] ?? env.single;
  const groups = new Map<string, Star[]>();
  if (ci >= 0) {
    for (const s of stars) {
      const k = s.g ?? "";
      const arr = groups.get(k);
      if (arr) arr.push(s);
      else groups.set(k, [s]);
    }
  }
  const alpha = Number.isFinite(env.alpha) ? Math.max(0, Math.min(1, env.alpha)) : 1;
  for (const [g, members] of groups) {
    if (members.length < 2) continue;
    const pts = members.length > MST_CAP ? [...members].sort((a, b) => b.b - a.b).slice(0, MST_CAP) : members;
    const edges = mst(pts);
    const col = look.light ? mixColor(colorOf(g), look.star, 0.35) : mixColor(colorOf(g), STARLIGHT, 0.25);
    ctx.globalAlpha = alpha * (look.light ? 0.75 : 0.6);
    ctx.strokeStyle = col;
    ctx.lineWidth = mini ? 0.7 : 1.1;
    ctx.beginPath();
    for (const [a, b] of edges) {
      // Leave a small gap at each star so the line reads as "joined to", not "through".
      const A = pts[a]!;
      const B = pts[b]!;
      const dx = B.cx - A.cx;
      const dy = B.cy - A.cy;
      const d = Math.hypot(dx, dy);
      if (!(d > A.r + B.r + 2)) continue;
      const ux = dx / d;
      const uy = dy / d;
      ctx.moveTo(A.cx + ux * (A.r + 2), A.cy + uy * (A.r + 2));
      ctx.lineTo(B.cx - ux * (B.r + 2), B.cy - uy * (B.r + 2));
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // ---- Stars (faint first, so bright ones sit on top) ----
  const order = [...stars].sort((a, b) => a.b - b.b || a.ri - b.ri);
  const nSpikes = mini ? 1 : Math.min(12, Math.max(1, Math.round(stars.length * 0.06)));
  const spikeSet = new Set(order.slice(-nSpikes).filter((s) => s.b >= 0.5 || s === order[order.length - 1]));
  const xName = fieldName(env, xi);
  const yName = fieldName(env, yi);
  const gName = ci >= 0 ? fieldName(env, ci) : "";
  const bName = si >= 0 ? fieldName(env, si) : "";
  for (const s of order) {
    const tint = s.g == null ? look.star : mixColor(look.star, colorOf(s.g), look.light ? 0.6 : 0.5);
    ctx.globalAlpha = alpha * (0.55 + 0.45 * s.b);
    if (!look.light && !mini && s.r > 2.2) {
      const gr = s.r * 3.2;
      const glow = ctx.createRadialGradient(s.cx, s.cy, 0, s.cx, s.cy, gr);
      glow.addColorStop(0, withAlpha(tint, 0.55));
      glow.addColorStop(0.35, withAlpha(tint, 0.14));
      glow.addColorStop(1, withAlpha(tint, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(s.cx, s.cy, gr, 0, Math.PI * 2);
      ctx.fill();
    }
    if (spikeSet.has(s)) drawSpikes(ctx, s, tint, look, mini);
    if (look.light && !mini) {
      // Engraved star: paper halo ring keeps lines from touching.
      ctx.fillStyle = look.halo;
      ctx.beginPath();
      ctx.arc(s.cx, s.cy, s.r + 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = tint;
    ctx.beginPath();
    ctx.arc(s.cx, s.cy, Math.max(0.5, s.r), 0, Math.PI * 2);
    ctx.fill();
    if (!look.light && s.r > 2) {
      ctx.fillStyle = withAlpha(STARLIGHT, 0.9);
      ctx.beginPath();
      ctx.arc(s.cx - s.r * 0.2, s.cy - s.r * 0.2, Math.max(0.4, s.r * 0.38), 0, Math.PI * 2);
      ctx.fill();
    }
    const columns = [xName, yName];
    const row: (string | number | null)[] = [s.x, s.y];
    if (ci >= 0) {
      columns.push(gName);
      row.push(s.g ?? "");
    }
    if (si >= 0 && si !== xi && si !== yi) {
      columns.push(bName);
      row.push(Number.isFinite(s.raw) ? s.raw : null);
    }
    hitCircle(env, s.cx, s.cy, Math.max(4, s.r + 2), rowMatch(rows[s.ri]!, xi, ci), s.ri, { columns, row });
  }
  ctx.globalAlpha = 1;

  if (!mini) {
    // ---- Constellation names (largest groups first, no overlaps) ----
    const named = [...groups.entries()]
      .filter(([g, m]) => g !== "" && m.length >= 1)
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, MAX_GROUP_LABELS);
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const lblPx = Math.max(tickPx, 13);
    ctx.font = italicFont(env, lblPx, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const [g, members] of named) {
      const text = fitTextEllipsis(ctx, spaced(g.toUpperCase()), fw * 0.4);
      const tw = ctx.measureText(text).width;
      let cx = members.reduce((a, s) => a + s.cx, 0) / members.length;
      const top = Math.min(...members.map((s) => s.cy - s.r));
      let cy = top - lblPx * 0.9;
      if (cy - lblPx / 2 < field.top) cy = Math.max(...members.map((s) => s.cy + s.r)) + lblPx * 0.9;
      cx = Math.max(field.left + tw / 2 + 2, Math.min(field.right - tw / 2 - 2, cx));
      cy = Math.max(field.top + lblPx / 2, Math.min(field.bottom - lblPx / 2, cy));
      let box = { x0: cx - tw / 2, y0: cy - lblPx / 2, x1: cx + tw / 2, y1: cy + lblPx / 2 };
      for (let tries = 0; tries < 6 && placed.some((p) => overlaps(p, box)); tries++) {
        cy = Math.min(field.bottom - lblPx / 2, cy + lblPx + 2);
        box = { x0: cx - tw / 2, y0: cy - lblPx / 2, x1: cx + tw / 2, y1: cy + lblPx / 2 };
      }
      if (placed.some((p) => overlaps(p, box))) continue;
      placed.push(box);
      const col = look.light ? mixColor(colorOf(g), look.label, 0.45) : mixColor(colorOf(g), STARLIGHT, 0.55);
      ctx.fillStyle = withAlpha(look.halo, 0.6);
      ctx.fillRect(box.x0 - 3, box.y0, tw + 6, lblPx);
      ctx.fillStyle = col;
      ctx.fillText(text, cx, cy);
    }

    // ---- Optional data labels on the brightest stars ----
    if (env.opts.showDataLabels) {
      ctx.font = oddFont(env, tickPx);
      ctx.fillStyle = look.label;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (const s of order.slice(-8)) ctx.fillText(fmt(s.raw), s.cx + s.r + 4, s.cy);
    }

    // ---- Footer: brightness key (right) + honesty notes (left) ----
    const footY = sky.y + sky.h + 6;
    if (footY + tickPx <= env.h) {
      ctx.font = oddFont(env, tickPx);
      ctx.textBaseline = "top";
      const keyName = fieldName(env, bi) || "value";
      const keyText = `brightness = ${keyName}  ${fmt(bMin)} – ${fmt(bMax)}`;
      const keyW = Math.min(sky.w * 0.6, ctx.measureText(keyText).width);
      const sampleW = 3 * (rMax * 2 + 6);
      const kx = sky.x + sky.w - keyW;
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "left";
      ctx.fillText(fitTextEllipsis(ctx, keyText, sky.w * 0.6), kx, footY);
      [0, 0.5, 1].forEach((b, i) => {
        const r = rMin + Math.sqrt(b) * (rMax - rMin);
        ctx.globalAlpha = alpha * (0.55 + 0.45 * b);
        ctx.fillStyle = env.ink.text;
        ctx.beginPath();
        ctx.arc(kx - sampleW + i * (rMax * 2 + 6) + rMax, footY + tickPx / 2, Math.max(0.5, r), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      const notes: string[] = [];
      if (hidden > 0) notes.push(`${hidden} fainter stars not shown`);
      if (skipped > 0) notes.push(`${skipped} rows without numeric X/Y`);
      if (hasNegB) notes.push("brightness scaled min→max (includes negatives)");
      if (notes.length) {
        ctx.fillStyle = env.ink.muted;
        ctx.fillText(fitTextEllipsis(ctx, notes.join(" · "), Math.max(10, kx - sampleW - sky.x - 12)), sky.x, footY);
      }
    }
  }

  drawArtLegend(ctx, env, rows, ci, quietCorner(stars, field));
}

/** Legend goes in the corner with the fewest stars so it never hides a constellation. */
function quietCorner(
  stars: Star[],
  f: { left: number; top: number; right: number; bottom: number },
): "top-right" | "top-left" | "bottom-right" | "bottom-left" {
  const cw = (f.right - f.left) * 0.35;
  const ch = (f.bottom - f.top) * 0.45;
  const corners = ["top-right", "top-left", "bottom-right", "bottom-left"] as const;
  let best: (typeof corners)[number] = "top-right";
  let bestN = Infinity;
  for (const c of corners) {
    const right = c.endsWith("right");
    const top = c.startsWith("top");
    let n = 0;
    for (const s of stars) {
      const inX = right ? s.cx >= f.right - cw : s.cx <= f.left + cw;
      const inY = top ? s.cy <= f.top + ch : s.cy >= f.bottom - ch;
      if (inX && inY) n++;
    }
    if (n < bestN) {
      bestN = n;
      best = c;
    }
  }
  return best;
}

/** Letter-spaced atlas lettering without relying on ctx.letterSpacing. */
function spaced(s: string): string {
  return s.length > 24 ? s : s.split("").join("\u200a");
}

function overlaps(a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/** Prim's minimum spanning tree on screen positions; returns index pairs. */
function mst(pts: Star[]): [number, number][] {
  const n = pts.length;
  const inTree = new Uint8Array(n);
  const best = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const edges: [number, number][] = [];
  best[0] = 0;
  for (let it = 0; it < n; it++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!inTree[i] && (u < 0 || best[i]! < best[u]!)) u = i;
    if (u < 0) break;
    inTree[u] = 1;
    if (from[u]! >= 0) edges.push([from[u]!, u]);
    const pu = pts[u]!;
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const d = (pts[v]!.cx - pu.cx) ** 2 + (pts[v]!.cy - pu.cy) ** 2;
      if (d < best[v]!) {
        best[v] = d;
        from[v] = u;
      }
    }
  }
  return edges;
}

function drawSpikes(ctx: CanvasRenderingContext2D, s: Star, tint: string, look: Look, mini: boolean): void {
  const len = s.r * (mini ? 2.6 : 4.2);
  const prev = ctx.globalAlpha;
  ctx.lineWidth = mini ? 0.6 : 0.9;
  for (const [dx, dy, k] of [
    [1, 0, 1],
    [0, 1, 1],
    [Math.SQRT1_2, Math.SQRT1_2, 0.45],
    [Math.SQRT1_2, -Math.SQRT1_2, 0.45],
  ] as const) {
    const L = len * k;
    const g = ctx.createLinearGradient(s.cx - dx * L, s.cy - dy * L, s.cx + dx * L, s.cy + dy * L);
    g.addColorStop(0, withAlpha(tint, 0));
    g.addColorStop(0.5, withAlpha(look.light ? tint : STARLIGHT, 0.9));
    g.addColorStop(1, withAlpha(tint, 0));
    ctx.strokeStyle = g;
    ctx.beginPath();
    ctx.moveTo(s.cx - dx * L, s.cy - dy * L);
    ctx.lineTo(s.cx + dx * L, s.cy + dy * L);
    ctx.stroke();
  }
  ctx.globalAlpha = prev;
}

/** Diagonal milky-way band: soft nebula blobs + dust specks + faint field stars (decor, not data). */
function drawMilkyWay(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  look: Look,
  sky: { x: number; y: number; w: number; h: number },
  rand: () => number,
): void {
  const { mini } = env;
  const ax = sky.x - sky.w * 0.05;
  const ay = sky.y + sky.h * (0.75 + rand() * 0.2);
  const bx = sky.x + sky.w * 1.05;
  const by = sky.y + sky.h * (0.05 + rand() * 0.2);
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  const width = Math.max(6, Math.min(sky.w, sky.h) * 0.22);
  const phase = rand() * Math.PI * 2;
  const center = (t: number) => {
    const wob = Math.sin(t * 5.3 + phase) * width * 0.35;
    return [ax + (bx - ax) * t + nx * wob, ay + (by - ay) * t + ny * wob] as const;
  };
  const blobs = mini ? 6 : 16;
  const base = look.light ? 0.12 : 0.13;
  for (let i = 0; i < blobs; i++) {
    const t = (i + rand()) / blobs;
    const [cx, cy] = center(t);
    const r = width * (0.7 + rand() * 0.8);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, withAlpha(look.dust, base * (0.6 + rand() * 0.6)));
    g.addColorStop(1, withAlpha(look.dust, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Dust lane (a darker rift down the band's middle) on the night sky only.
  if (!look.light && !mini) {
    ctx.strokeStyle = withAlpha(look.sky0, 0.18);
    ctx.lineWidth = width * 0.12;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const [cx, cy] = center(i / 24);
      const off = Math.sin(i * 0.9 + phase) * width * 0.12;
      if (i === 0) ctx.moveTo(cx + nx * off, cy + ny * off);
      else ctx.lineTo(cx + nx * off, cy + ny * off);
    }
    ctx.stroke();
  }
  // Specks: gaussian-ish spread around the band plus a uniform scatter.
  const specks = mini ? 70 : 520;
  const field = mini ? 20 : 110;
  const speck = look.light ? look.dust : mixColor(look.dust, STARLIGHT, 0.5);
  ctx.fillStyle = speck;
  for (let i = 0; i < specks + field; i++) {
    let x: number;
    let y: number;
    if (i < specks) {
      const [cx, cy] = center(rand());
      const off = (rand() + rand() + rand() - 1.5) * width * 0.9;
      x = cx + nx * off;
      y = cy + ny * off;
    } else {
      x = sky.x + rand() * sky.w;
      y = sky.y + rand() * sky.h;
    }
    const s = (mini ? 0.5 : 0.6) + rand() * (mini ? 0.4 : 0.7);
    ctx.globalAlpha = 0.15 + rand() * (look.light ? 0.25 : 0.4);
    ctx.fillRect(x, y, s, s);
  }
  ctx.globalAlpha = 1;
}
