// =================================================================
// Loom — Pebble cairn (blob chart)
// =================================================================
// Categories as smooth river pebbles. Every pebble is an irregular rounded
// superellipse whose AREA is exactly value × unitArea (px² per unit), so the
// amount of stone is the data. Pebbles are balanced into cairns, largest at
// the base: each stone is dropped onto the stack and rests where it first
// touches a stone below (column-profile contact, no overlap), with a small
// seeded sideways offset that is pulled back over the base so it balances.
// With many categories the pebbles are laid out in rows on the beach.
//
// Rendering: palette-tinted mineral bodies (granite speckle, sandstone
// strata, quartz veins, jasper mottle …), soft lighting, ambient occlusion,
// a wet sheen, contact shadows on the stone below and on the sand, engraved
// names on stones big enough to carry them and leader-line tags otherwise.
//
// Encoding: xi = pebble category, yi = measure aggregated by
// env.opts.yAggregate (count when -1). ci / si unused.
// Deterministic: all texture comes from artRandom seeded by labels.
// =================================================================
import { formatDataValue } from "../../chartAxes";
import { dodgeLabels, inkShadow, mixColor, relativeLuminance, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitRect, layoutFooter, oddFont, percentLabel, plotAboveFooter, type OddEnv } from "../oddShared";
import {
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  hashString,
  hitPolygon,
  polygonArea,
  polygonBBox,
  polygonCentroid,
  traceClosedSpline,
  type Pt,
  type Rect,
  fontPx,
  traceRoundRect,
} from "./blobShared";

// ---- Material constants (procedural stone / sand tints, not UI colors) ------
const STONE_LIGHT = "#fbf7ef";
const STONE_DARK = "#17150f";
const SAND_LIGHT = "#ecd9b4";
const SAND_DARK = "#b8955e";
const SEA = "#6d9bb0";
const FOAM = "#ffffff";
const QUARTZ_VEIN = "#f4efe4";
const FELDSPAR = "#d79a86";

type Tex = "speckle" | "strata" | "vein" | "mottle";
const MINERALS: { name: string; base: string; tex: Tex[] }[] = [
  { name: "granite", base: "#9a8f87", tex: ["speckle"] },
  { name: "slate", base: "#5c6a74", tex: ["strata", "vein"] },
  { name: "sandstone", base: "#c49f78", tex: ["strata", "speckle"] },
  { name: "jasper", base: "#9c4e3e", tex: ["mottle", "vein"] },
  { name: "basalt", base: "#4b4e53", tex: ["speckle", "vein"] },
  { name: "serpentine", base: "#5f7c5f", tex: ["mottle", "vein"] },
  { name: "quartzite", base: "#d3c9ba", tex: ["mottle", "speckle"] },
  { name: "limestone", base: "#c6bda4", tex: ["speckle", "strata"] },
];
/** How strongly the palette color pulls a pebble's mineral tint. */
const PALETTE_PULL = 0.42;
/** Default Top N (Discover gates pebble cairns at ≤ 16 categories). */
const DEFAULT_CAP = 16;
/** Above this many pebbles the cairns give way to rows on the beach. */
const BEACH_OVER = 24;

// ---- Layout (pure, exported for tests) ----------------------------------------

export interface PebbleInput {
  label: string;
  value: number;
}

export interface PebbleStone {
  label: string;
  value: number;
  /** 0 = largest. Also the palette / mineral index. */
  rank: number;
  /** Final polygon in canvas px (closed, clockwise). Area = value × unitArea. */
  poly: Pt[];
  centroid: Pt;
  /** Approximate semi-axes in px (major along the tilt). */
  a: number;
  b: number;
  tilt: number;
  /** Stack index (cairn mode) or row index (beach mode). */
  stack: number;
  /** Index (into stones) of the stone this one rests on; -1 = the ground. */
  restsOn: number;
  /** Stone's lowest point (contact point with what it rests on). */
  contact: Pt;
  /** Engrave the name on the stone (else a tag / caption under it). */
  engraved: boolean;
  /** Tag side for cairn tags (+1 right, -1 left); 0 = beach caption / none. */
  tagSide: number;
  /** Beach mode: width available to the caption under the stone. */
  captionW: number;
}

export interface PebbleLayout {
  mode: "cairn" | "beach";
  stones: PebbleStone[];
  /** px² of stone per unit of value. */
  unitArea: number;
  groundY: number;
  /** Per stack (cairn) the px extent of the stones plus tag gutters. */
  stacks: { left: number; right: number; gutterL: number; gutterR: number }[];
  /** Beach mode: caption line height reserved under each row. */
  captionH: number;
}

export interface PebbleLayoutOpts {
  mini: boolean;
  /** Width in px of a stone's name (engrave / tag fitting). */
  measure: (s: string) => number;
  /** Line height of engraved text. */
  lineH: number;
  /** Lines engraved per stone (2 when values are shown). */
  lines: number;
  /** Ground band height. */
  groundH: number;
}

type Shape = { pts: Pt[]; a: number; b: number; tilt: number };

/** Seeded pebble outline centered on its centroid with polygon area exactly `area`. */
export function pebbleShape(label: string, area: number, n = 64): Shape {
  const rng = artRandom(hashString(`pebble:${label}`));
  const aspect = 1.2 + Math.pow(rng(), 0.8) * 0.75;
  const p = 2.05 + rng() * 0.8; // superellipse exponent: 2 = ellipse, higher = squarer
  const flat = 0.82 + rng() * 0.1; // flatter underside
  const terms = [0, 1, 2].map((k) => ({ f: k + 2, amp: ((rng() * 2 - 1) * 0.045) / (k + 1), ph: rng() * Math.PI * 2 }));
  const tilt = (rng() - 0.5) * 0.18;
  const e = 2 / p;
  const raw: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    let x = Math.sign(c) * Math.pow(Math.abs(c), e) * aspect;
    let y = Math.sign(s) * Math.pow(Math.abs(s), e);
    if (y > 0) y *= flat;
    let m = 1;
    for (const h of terms) m += h.amp * Math.sin(h.f * t + h.ph);
    x *= m;
    y *= m;
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    raw.push({ x: x * ct - y * st, y: x * st + y * ct });
  }
  const a0 = polygonArea(raw);
  const k = area > 0 && a0 > 0 ? Math.sqrt(area / a0) : 0;
  const c0 = polygonCentroid(raw);
  return { pts: raw.map((q) => ({ x: (q.x - c0.x) * k, y: (q.y - c0.y) * k })), a: aspect * k, b: ((1 + flat) / 2) * k, tilt };
}

/** Top (min y) and bottom (max y) of a polygon on the vertical line at x. */
function columnAt(poly: Pt[], x: number): [number, number] | null {
  let top = Infinity;
  let bot = -Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    if ((p.x - x) * (q.x - x) > 0 || p.x === q.x) continue;
    const y = p.y + ((x - p.x) / (q.x - p.x)) * (q.y - p.y);
    if (y < top) top = y;
    if (y > bot) bot = y;
  }
  return top <= bot ? [top, bot] : null;
}

function xExtent(poly: Pt[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    if (p.x < lo) lo = p.x;
    if (p.x > hi) hi = p.x;
  }
  return [lo, hi];
}

/**
 * Drop `q` (already shifted in x) straight down onto the placed stones:
 * returns the dy that makes it touch the first stone it meets and the index
 * of that stone (-1 when nothing is under it; caller grounds it).
 */
function dropOnto(q: Pt[], placed: Pt[][]): { dy: number; on: number; x: number } {
  const [ql, qr] = xExtent(q);
  let best = Infinity;
  let on = -1;
  let at = (ql + qr) / 2;
  placed.forEach((p, j) => {
    const [pl, pr] = xExtent(p);
    const lo = Math.max(pl, ql);
    const hi = Math.min(pr, qr);
    if (!(hi > lo)) return;
    const S = 40;
    for (let s = 0; s <= S; s++) {
      const x = lo + ((hi - lo) * (s + 0.5)) / (S + 1);
      const cp = columnAt(p, x);
      const cq = columnAt(q, x);
      if (!cp || !cq) continue;
      const gap = cp[0] - cq[1];
      if (gap < best) {
        best = gap;
        on = j;
        at = x;
      }
    }
  });
  return { dy: Number.isFinite(best) ? best : 0, on, x: at };
}

type RefStack = { idx: number[]; polys: Pt[][]; on: number[]; contact: Pt[]; left: number; right: number; top: number };

/** Build one cairn in reference units (base bottom at y = 0, centered on x = 0). */
function buildStack(idx: number[], shapes: Shape[], labels: string[]): RefStack {
  const polys: Pt[][] = [];
  const on: number[] = [];
  const contact: Pt[] = [];
  const rng = artRandom(hashString(`cairn:${labels.join("|")}`));
  let comX = 0; // running mean x of what is below (balance)
  idx.forEach((i, k) => {
    const sh = shapes[i]!;
    if (k === 0) {
      const [, bot] = yExtent(sh.pts);
      const poly = sh.pts.map((p) => ({ x: p.x, y: p.y - bot }));
      polys.push(poly);
      on.push(-1);
      contact.push(lowestPoint(poly));
      return;
    }
    const below = polys[k - 1]!;
    const bc = polygonCentroid(below);
    const [bl, br] = xExtent(below);
    const [sl, sr] = xExtent(sh.pts);
    const w = Math.min(br - bl, sr - sl);
    // Jitter, pulled back toward the cairn's balance line and kept over the stone below.
    let x = bc.x + (rng() - 0.5) * 0.32 * w - 0.35 * (bc.x - comX * 0.3);
    x = Math.max(bl + (br - bl) * 0.3, Math.min(bl + (br - bl) * 0.7, x));
    let q = sh.pts.map((p) => ({ x: p.x + x, y: p.y - 1e6 }));
    const d = dropOnto(q, polys);
    q = q.map((p) => ({ x: p.x, y: p.y + d.dy }));
    polys.push(q);
    on.push(d.on >= 0 ? d.on : k - 1);
    const col = columnAt(q, d.x);
    contact.push({ x: d.x, y: col ? col[1] : lowestPoint(q).y });
    comX = (comX * k + x) / (k + 1);
  });
  let left = Infinity;
  let right = -Infinity;
  let top = 0;
  for (const p of polys) {
    const [l, r] = xExtent(p);
    left = Math.min(left, l);
    right = Math.max(right, r);
    top = Math.min(top, yExtent(p)[0]);
  }
  return { idx, polys, on, contact, left, right, top };
}

function yExtent(poly: Pt[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    if (p.y < lo) lo = p.y;
    if (p.y > hi) hi = p.y;
  }
  return [lo, hi];
}

function lowestPoint(poly: Pt[]): Pt {
  let best = poly[0]!;
  for (const p of poly) if (p.y > best.y) best = p;
  return best;
}

/** Number of cairns for n pebbles (largest stones spread across the bases). */
export function cairnCount(n: number): number {
  if (n <= 6) return 1;
  if (n <= 16) return Math.ceil(n / 5);
  return Math.ceil(n / 6);
}

/** Split into k cairns (largest-first round robin), reserve tag gutters, solve the uniform scale. */
function planCairns(
  k: number,
  shapes: Shape[],
  labels: string[],
  aw: number,
  ah: number,
  gapPx: number,
  o: PebbleLayoutOpts,
  engraveFits: (i: number, s: number) => boolean,
): { k: number; refStacks: RefStack[]; gutters: number[]; s: number } {
  const n = shapes.length;
  const groups: number[][] = Array.from({ length: k }, () => []);
  for (let i = 0; i < n; i++) groups[i % k]!.push(i);
  const refStacks = groups.map((g) => buildStack(g, shapes, labels));
  const sumW = refStacks.reduce((a, st) => a + (st.right - st.left), 0);
  const maxH = refStacks.reduce((a, st) => Math.max(a, -st.top), 0);
  // Keep the base stone from swallowing the whole scene (one / two categories).
  const [b0l, b0r] = xExtent(shapes[0]!.pts);
  const sCap = (aw * 0.55) / Math.max(1e-9, b0r - b0l);
  const gutterCap = Math.max(40, aw * (k === 1 ? 0.24 : 0.45 / k));
  const solve = (gutters: number[]) => {
    const fixed = gutters.reduce((a, g) => a + g, 0) * (k === 1 ? 2 : 1) + gapPx * (k - 1);
    const sw = (aw - fixed) / Math.max(1e-9, sumW);
    const sh = ah / Math.max(1e-9, maxH);
    return Math.max(1e-6, Math.min(sw, sh, sCap));
  };
  let gutters = refStacks.map(() => 0);
  let s = solve(gutters);
  if (!o.mini) {
    for (let pass = 0; pass < 4; pass++) {
      const next = refStacks.map((st, j) => {
        const tagged = st.idx.filter((i) => !engraveFits(i, s));
        if (!tagged.length) return gutters[j]!;
        const want = Math.min(150, Math.max(...tagged.map((i) => o.measure(labels[i]!))) + 34);
        return Math.max(gutters[j]!, Math.min(gutterCap, Math.max(48, want)));
      });
      if (next.every((g, j) => g === gutters[j])) break;
      gutters = next;
      s = solve(gutters);
    }
  }
  return { k, refStacks, gutters, s };
}

/**
 * Pure layout: pebbles (largest first) → cairns (≤ 24) or beach rows, fitted
 * into `rect` with one uniform scale so every stone's polygon area is
 * value × unitArea.
 */
export function pebbleCairnLayout(items: PebbleInput[], rect: Rect, o: PebbleLayoutOpts): PebbleLayout {
  const n = items.length;
  const vmax = items.reduce((m, d) => Math.max(m, d.value), 0);
  const refUnit = vmax > 0 ? 10000 / vmax : 1; // largest stone ≈ 10 000 ref px²
  const shapes = items.map((d) => pebbleShape(d.label, d.value * refUnit, o.mini ? 32 : 64));
  const labels = items.map((d) => d.label);
  const aw = Math.max(1, rect.right - rect.left);
  const groundY = rect.bottom - o.groundH * 0.5;
  const topPad = o.mini ? 2 : 10;
  const ah = Math.max(1, groundY - rect.top - topPad);
  const engraveFits = (i: number, s: number) => {
    if (o.mini) return false;
    const sh = shapes[i]!;
    const lbl = labels[i]!;
    const need = Math.min(o.measure(lbl), o.measure(`${lbl.slice(0, 5)}…`));
    return sh.a * s * 1.45 >= need && sh.b * s * 1.5 >= o.lineH * o.lines;
  };

  if (n > BEACH_OVER) return beachLayout(items, shapes, rect, o, refUnit, engraveFits);

  const gapPx = o.mini ? 4 : 26;
  // Try a few cairn counts; keep the one that lets the stones be biggest
  // (slight preference for fewer, taller cairns).
  const kMin = Math.max(1, Math.ceil(n / 8));
  const kMax = Math.min(n, Math.max(kMin, Math.min(6, Math.ceil(n / 2))));
  let best: ReturnType<typeof planCairns> | null = null;
  let bestScore = -Infinity;
  for (let kk = kMin; kk <= kMax; kk++) {
    const plan = planCairns(kk, shapes, labels, aw, ah, gapPx, o, engraveFits);
    const score = plan.s * Math.pow(0.94, kk - 1);
    if (score > bestScore) {
      bestScore = score;
      best = plan;
    }
  }
  const { k, refStacks, gutters, s } = best!;
  // Order: stack 0 (biggest base) in the middle, others alternate right / left.
  const order: number[] = [0];
  for (let j = 1; j < k; j++) {
    if (j % 2) order.push(j);
    else order.unshift(j);
  }
  // Place stacks left → right in display order.
  const used =
    refStacks.reduce((a, st) => a + (st.right - st.left) * s, 0) +
    gutters.reduce((a, g) => a + g, 0) * (k === 1 ? 2 : 1) +
    gapPx * (k - 1);
  let x = rect.left + Math.max(0, (aw - used) / 2);
  const stones: PebbleStone[] = new Array(n);
  const stacks: PebbleLayout["stacks"] = new Array(k);
  for (const j of order) {
    const st = refStacks[j]!;
    const g = gutters[j]!;
    const gl = k === 1 ? g : 0;
    const gr = g;
    const x0 = x + gl;
    const ox = x0 - st.left * s;
    const sink = 0;
    stacks[j] = { left: x0, right: x0 + (st.right - st.left) * s, gutterL: gl, gutterR: gr };
    st.idx.forEach((i, lev) => {
      const poly = st.polys[lev]!.map((p) => ({ x: ox + p.x * s, y: groundY + sink + p.y * s }));
      const c = st.contact[lev]!;
      const sh = shapes[i]!;
      const engraved = engraveFits(i, s);
      stones[i] = {
        label: items[i]!.label,
        value: items[i]!.value,
        rank: i,
        poly,
        centroid: polygonCentroid(poly),
        a: sh.a * s,
        b: sh.b * s,
        tilt: sh.tilt,
        stack: j,
        restsOn: st.on[lev]! >= 0 ? st.idx[st.on[lev]!]! : -1,
        contact: { x: ox + c.x * s, y: groundY + sink + c.y * s },
        engraved,
        tagSide: engraved || o.mini ? 0 : k === 1 ? (lev % 2 ? -1 : 1) : 1,
        captionW: 0,
      };
    });
    x += gl + (st.right - st.left) * s + gr + gapPx;
  }
  return { mode: "cairn", stones, unitArea: refUnit * s * s, groundY, stacks, captionH: 0 };
}

function beachLayout(
  items: PebbleInput[],
  shapes: Shape[],
  rect: Rect,
  o: PebbleLayoutOpts,
  refUnit: number,
  engraveFits: (i: number, s: number) => boolean,
): PebbleLayout {
  const n = items.length;
  const aw = Math.max(1, rect.right - rect.left);
  const ah = Math.max(1, rect.bottom - rect.top - (o.mini ? 2 : 8));
  const capH = o.mini ? 0 : o.lineH * o.lines + 4;
  // Caption slots wide enough for most names (75th percentile), within reason.
  const widths = items.map((d) => o.measure(d.label)).sort((p, q) => p - q);
  const minSlot = o.mini ? 0 : Math.max(54, Math.min(120, (widths[Math.floor(widths.length * 0.75)] ?? 0) + 10));
  const gap = o.mini ? 3 : 12;
  const bbs = shapes.map((sh) => {
    const [l, r] = xExtent(sh.pts);
    const [t, b] = yExtent(sh.pts);
    return { l, r, t, b };
  });
  const pack = (s: number) => {
    const rows: { idx: number[]; h: number; w: number }[] = [];
    let cur = { idx: [] as number[], h: 0, w: 0 };
    for (let i = 0; i < n; i++) {
      const w = Math.max(minSlot, (bbs[i]!.r - bbs[i]!.l) * s) + gap;
      if (cur.idx.length && cur.w + w > aw) {
        rows.push(cur);
        cur = { idx: [], h: 0, w: 0 };
      }
      cur.idx.push(i);
      cur.w += w;
      cur.h = Math.max(cur.h, (bbs[i]!.b - bbs[i]!.t) * s);
    }
    if (cur.idx.length) rows.push(cur);
    const height = rows.reduce((a, r) => a + r.h + capH + gap, 0);
    return { rows, height };
  };
  let lo = 0;
  let hi = aw / Math.max(1e-9, bbs[0]!.r - bbs[0]!.l);
  for (let it = 0; it < 28; it++) {
    const mid = (lo + hi) / 2;
    if (pack(mid).height <= ah) lo = mid;
    else hi = mid;
  }
  const s = Math.max(1e-6, lo);
  const { rows, height } = pack(s);
  const stones: PebbleStone[] = new Array(n);
  let y = rect.top + Math.max(0, (ah - height) / 2) + (o.mini ? 1 : 4);
  rows.forEach((row, ri) => {
    let x = rect.left + Math.max(0, (aw - row.w) / 2);
    const base = y + row.h;
    for (const i of row.idx) {
      const sh = shapes[i]!;
      const bb = bbs[i]!;
      const slot = Math.max(minSlot, (bb.r - bb.l) * s) + gap;
      const cx = x + slot / 2;
      const poly = sh.pts.map((p) => ({ x: cx + p.x * s, y: base - bb.b * s + p.y * s }));
      const engraved = engraveFits(i, s);
      stones[i] = {
        label: items[i]!.label,
        value: items[i]!.value,
        rank: i,
        poly,
        centroid: polygonCentroid(poly),
        a: sh.a * s,
        b: sh.b * s,
        tilt: sh.tilt,
        stack: ri,
        restsOn: -1,
        contact: { x: cx, y: base },
        engraved,
        tagSide: 0,
        captionW: slot - 4,
      };
      x += slot;
    }
    y += row.h + capH + gap;
  });
  return { mode: "beach", stones, unitArea: refUnit * s * s, groundY: rect.bottom, stacks: [], captionH: capH };
}

// ---- Drawer ----------------------------------------------------------------------------

export function drawPebbleCairn(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Pebble cairn needs a category column";
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const nonPositive = all.length - positive.length;
  if (!positive.length) {
    return all.length ? "Nothing to stack: every pebble is zero or negative" : "Nothing to stack: no category values";
  }
  const cap = artCap(env, env.mini ? 10 : DEFAULT_CAP);
  const shown = positive.slice(0, cap);
  const rest = positive.slice(cap);
  const items: PebbleInput[] = shown.map(([label, value]) => ({ label, value }));
  const totalPositive = positive.reduce((a, [, v]) => a + v, 0);
  const additive = how === "sum" || how === "count";
  const showValues = !env.mini && env.opts.showDataLabels !== false;
  const measureTitle = artMeasureTitle(env, yi);
  const xName = fieldName(env, xi) || "Pebble";

  // ---- Footer (caption + honesty notes + "this much stone" key) ---------------
  const notes: string[] = [];
  if (rest.length) notes.push(`${rest.length} more not shown (Top ${cap})`);
  if (nonPositive > 0) notes.push(`${nonPositive} zero/negative ${nonPositive === 1 ? "category" : "categories"} left out (no stone for ≤ 0)`);
  const caption = [`Stone area shows ${measureTitle} by ${xName}`, ...notes].join(" · ");
  const KEY_R = 18;
  const keyTitle = measureTitle;
  const measureFooter = layoutFooter(ctx, env, { caption, size: { min: 1, max: 4, radiusOf: (v) => (KEY_R * Math.sqrt(v)) / 2, title: keyTitle } });
  const { plot, footerTop } = plotAboveFooter(env, measureFooter.height);
  const ph = Math.max(1, plot.bottom - plot.top);

  const nameFont = oddFont(env, 12, 700);
  const valueFont = oddFont(env, 10, 600);
  const tagFont = oddFont(env, 11, 600);
  ctx.save();
  ctx.font = nameFont;
  const lineH = env.mini ? 0 : fontPx(nameFont) + 3;
  const widthCache = new Map<string, number>();
  const measure = (s: string) => {
    let w = widthCache.get(s);
    if (w == null) {
      w = ctx.measureText(s).width;
      widthCache.set(s, w);
    }
    return w;
  };
  const groundH = env.mini ? Math.max(4, Math.min(12, ph * 0.12)) : Math.max(18, Math.min(64, ph * 0.13));
  const layout = pebbleCairnLayout(items, plot, { mini: env.mini, measure, lineH, lines: showValues ? 2 : 1, groundH });
  ctx.restore();

  const alpha = Math.max(0, Math.min(1, env.alpha));
  const ink = env.ink;
  const shadow = inkShadow(ink);
  const stoneColor = (i: number) => {
    const m = MINERALS[i % MINERALS.length]!;
    const pal = env.colors[i % Math.max(1, env.colors.length)] ?? env.single;
    const c = mixColor(m.base, pal, PALETTE_PULL);
    return ink.light ? c : mixColor(c, ink.bg, 0.08);
  };

  // ---- Scene: sea + sand -------------------------------------------------------
  drawScene(ctx, env, plot, layout, groundH);

  // ---- Stones (bottom-up so contact shadows fall on the stone below) ----------
  const drawOrder = layout.stones.map((_, i) => i).sort((p, q) => layout.stones[q]!.contact.y - layout.stones[p]!.contact.y);
  if (layout.mode === "cairn") {
    // Ground shadows under the cairn bases first.
    for (const st of layout.stones) {
      if (st.restsOn >= 0) continue;
      groundShadow(ctx, st, layout.groundY, shadow, ink.light, alpha, env.mini);
    }
  }
  for (const i of drawOrder) {
    const st = layout.stones[i]!;
    const color = stoneColor(i);
    if (st.restsOn >= 0) contactShadow(ctx, st, layout.stones[st.restsOn]!, shadow, ink.light, alpha, env.mini);
    else if (layout.mode === "beach") groundShadow(ctx, st, st.contact.y, shadow, ink.light, alpha, env.mini);
    drawStone(ctx, st, color, MINERALS[i % MINERALS.length]!, env.mini, alpha, shadow);
    if (st.engraved) engrave(ctx, st, color, nameFont, valueFont, lineH, showValues, stoneValue(st.value));
    const summary = {
      columns: [xName, measureTitle, "Rank", ...(additive ? ["Share"] : [])],
      row: [st.label, st.value, i + 1, ...(additive ? [percentLabel(st.value / totalPositive)] : [])],
    };
    hitPolygon(env, st.poly, [[xi, st.label]], firstRowIndex(rows, xi, st.label), summary, env.mini ? 4 : 6);
  }

  // ---- Tags (cairn) / captions (beach) -------------------------------------------
  if (!env.mini) {
    if (layout.mode === "cairn") drawTags(ctx, env, layout, rows, xi, measureTitle, xName, tagFont, valueFont, showValues, stoneColor);
    else drawCaptions(ctx, env, layout, tagFont, valueFont, showValues);
  }

  // ---- Footer with an area-true key: the nice value whose stone is ~KEY_R px ----
  if (!env.mini) {
    const target = (Math.PI * KEY_R * KEY_R) / Math.max(1e-12, layout.unitArea);
    const big = niceFloor(target);
    const radiusOf = (v: number) => Math.sqrt((Math.max(0, v) * layout.unitArea) / Math.PI);
    const footer = layoutFooter(ctx, env, {
      caption,
      size: big > 0 && Number.isFinite(big) ? { min: big / 4, max: big, radiusOf, title: keyTitle, fill: withAlpha(stoneColor(0), 0.55) } : undefined,
    });
    footer.draw(footerTop);
  }
}

// ---- Scene -------------------------------------------------------------------------------

function drawScene(ctx: CanvasRenderingContext2D, env: OddEnv, plot: Rect, layout: PebbleLayout, groundH: number): void {
  const { ink, mini } = env;
  const left = plot.left;
  const right = plot.right;
  const w = Math.max(1, right - left);
  const sand = mixColor(SAND_LIGHT, ink.bg, ink.light ? 0.25 : 0.72);
  const sandDeep = mixColor(SAND_DARK, ink.bg, ink.light ? 0.3 : 0.7);
  const sea = mixColor(SEA, ink.bg, ink.light ? 0.55 : 0.7);
  const rng = artRandom(hashString(`beach:${layout.mode}:${Math.round(w)}`));
  ctx.save();
  if (layout.mode === "cairn") {
    const shore = layout.groundY - groundH * 0.5;
    const seaTop = shore - groundH * 0.55;
    // Sea band fading up into the background.
    const sg = ctx.createLinearGradient(0, seaTop, 0, shore);
    sg.addColorStop(0, withAlpha(sea, 0));
    sg.addColorStop(1, withAlpha(sea, mini ? 0.5 : 0.7));
    ctx.fillStyle = sg;
    ctx.fillRect(left, seaTop, w, shore - seaTop + 1);
    // Sand with a wavy wet edge.
    const ph = [rng() * 6, rng() * 6, rng() * 6];
    const edge = (x: number) => shore + Math.sin(x / 47 + ph[0]!) * groundH * 0.06 + Math.sin(x / 19 + ph[1]!) * groundH * 0.03;
    const sandG = ctx.createLinearGradient(0, shore, 0, plot.bottom);
    sandG.addColorStop(0, mixColor(sandDeep, sand, 0.35));
    sandG.addColorStop(0.25, sand);
    sandG.addColorStop(1, mixColor(sand, sandDeep, 0.4));
    ctx.fillStyle = sandG;
    ctx.beginPath();
    ctx.moveTo(left, plot.bottom);
    const steps = mini ? 12 : 60;
    for (let k = 0; k <= steps; k++) {
      const x = left + (w * k) / steps;
      ctx.lineTo(x, edge(x));
    }
    ctx.lineTo(right, plot.bottom);
    ctx.closePath();
    ctx.fill();
    if (!mini) {
      // Foam line along the wet edge.
      ctx.strokeStyle = withAlpha(FOAM, ink.light ? 0.75 : 0.25);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const x = left + (w * k) / steps;
        const y = edge(x) - 1.5 + Math.sin(x / 7 + ph[2]!) * 0.6;
        if (k) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
      sandGrains(ctx, rng, left, shore + 2, w, plot.bottom - shore - 2, sand, sandDeep, ink.light);
    }
  } else {
    // Beach mode: the whole plot is sand, rounded, with a faint tide line at the top.
    const g = ctx.createLinearGradient(0, plot.top, 0, plot.bottom);
    g.addColorStop(0, mixColor(sand, sea, 0.18));
    g.addColorStop(0.12, sand);
    g.addColorStop(1, mixColor(sand, sandDeep, 0.35));
    ctx.fillStyle = g;
    ctx.beginPath();
    traceRoundRect(ctx, left, plot.top, w, Math.max(1, plot.bottom - plot.top), mini ? 3 : 10);
    ctx.fill();
    if (!mini) {
      ctx.save();
      ctx.beginPath();
      traceRoundRect(ctx, left, plot.top, w, Math.max(1, plot.bottom - plot.top), 10);
      ctx.clip();
      sandGrains(ctx, rng, left, plot.top, w, plot.bottom - plot.top, sand, sandDeep, ink.light);
      ctx.restore();
    }
  }
  ctx.restore();
}

function sandGrains(ctx: CanvasRenderingContext2D, rng: () => number, x: number, y: number, w: number, h: number, sand: string, deep: string, light: boolean): void {
  if (!(h > 1) || !(w > 1)) return;
  const count = Math.min(900, Math.round((w * h) / 45));
  const tones = [mixColor(deep, STONE_DARK, 0.25), mixColor(sand, STONE_LIGHT, 0.6), mixColor(deep, FELDSPAR, 0.3)];
  tones.forEach((tone, t) => {
    ctx.fillStyle = withAlpha(tone, light ? 0.45 : 0.3);
    ctx.beginPath();
    for (let k = t; k < count; k += 3) {
      const gx = x + rng() * w;
      const gy = y + Math.pow(rng(), 0.8) * h;
      const r = 0.35 + rng() * 0.75;
      ctx.moveTo(gx + r, gy);
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
    }
    ctx.fill();
  });
}

// ---- Shadows -----------------------------------------------------------------------------

function groundShadow(ctx: CanvasRenderingContext2D, st: PebbleStone, y: number, shadow: string, light: boolean, alpha: number, mini: boolean): void {
  const bb = polygonBBox(st.poly);
  const cx = st.contact.x * 0.5 + (bb.x + bb.w / 2) * 0.5;
  const rx = bb.w * 0.46;
  const ry = Math.max(1.5, Math.min(bb.h * 0.1, rx * 0.12));
  ctx.save();
  const layers = mini ? 1 : 4;
  for (let k = 0; k < layers; k++) {
    const f = 1 - k / (layers + 1);
    ctx.globalAlpha = Math.max(0.12, alpha) * (light ? 0.2 : 0.34) * (mini ? 2 : 1);
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(cx + rx * 0.12 * (1 - f), y - ry * 0.2, rx * (0.45 + 0.7 * (1 - f)), ry * (0.4 + 0.9 * (1 - f)), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Soft occlusion where `st` sits on `below`, clipped to the stone below. */
function contactShadow(ctx: CanvasRenderingContext2D, st: PebbleStone, below: PebbleStone, shadow: string, light: boolean, alpha: number, mini: boolean): void {
  const rx = Math.max(2, st.a * 0.75);
  const ry = Math.max(1.5, st.b * 0.32);
  ctx.save();
  ctx.beginPath();
  traceClosedSpline(ctx, below.poly);
  ctx.clip();
  const layers = mini ? 1 : 4;
  for (let k = 0; k < layers; k++) {
    const f = 1 - k / (layers + 1);
    ctx.globalAlpha = Math.max(0.12, alpha) * (light ? 0.17 : 0.28) * (mini ? 2 : 1);
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(st.centroid.x * 0.6 + st.contact.x * 0.4 + rx * 0.08, st.contact.y + ry * 0.1, rx * (0.55 + 0.5 * f), ry * (0.5 + 0.6 * f), st.tilt, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---- Stone ---------------------------------------------------------------------------------

function drawStone(
  ctx: CanvasRenderingContext2D,
  st: PebbleStone,
  color: string,
  mineral: (typeof MINERALS)[number],
  mini: boolean,
  alpha: number,
  shadow: string,
): void {
  const { centroid: c, a, b, tilt } = st;
  const ca = Math.cos(tilt);
  const sa = Math.sin(tilt);
  const local = (u: number, v: number): Pt => ({ x: c.x + u * ca - v * sa, y: c.y + u * sa + v * ca });
  const R = Math.max(a, b);
  ctx.save();
  ctx.globalAlpha = alpha;
  // Body: key light from the upper left.
  const key = local(-a * 0.35, -b * 0.5);
  const body = ctx.createRadialGradient(key.x, key.y, Math.max(0.5, R * 0.05), c.x, c.y, R * 1.25);
  body.addColorStop(0, mixColor(color, STONE_LIGHT, 0.34));
  body.addColorStop(0.5, color);
  body.addColorStop(1, mixColor(color, STONE_DARK, 0.55));
  ctx.fillStyle = body;
  ctx.beginPath();
  traceClosedSpline(ctx, st.poly);
  ctx.fill();

  ctx.save();
  ctx.clip();
  const rng = artRandom(hashString(`stone:${st.label}:${mini ? 1 : 0}`));
  if (!mini) for (const t of mineral.tex) drawTexture(ctx, t, rng, st, color, local);
  // Ambient occlusion along the underside.
  const ao = ctx.createLinearGradient(c.x, c.y + b * 0.1, c.x, c.y + b * 1.05);
  ao.addColorStop(0, withAlpha(shadow, 0));
  ao.addColorStop(1, withAlpha(shadow, 0.42));
  ctx.fillStyle = ao;
  ctx.fillRect(c.x - R * 1.2, c.y - R * 1.2, R * 2.4, R * 2.4);
  // Reflected bounce light on the lower right rim.
  const bounce = local(a * 0.55, b * 0.7);
  const bg = ctx.createRadialGradient(bounce.x, bounce.y, 0, bounce.x, bounce.y, R * 0.55);
  bg.addColorStop(0, withAlpha(mixColor(color, STONE_LIGHT, 0.5), 0.22));
  bg.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = bg;
  ctx.fillRect(c.x - R * 1.2, c.y - R * 1.2, R * 2.4, R * 2.4);
  // Wet sheen: broad soft glow + a crisp specular streak.
  const sheen = local(-a * 0.3, -b * 0.5);
  ctx.save();
  ctx.translate(sheen.x, sheen.y);
  ctx.rotate(tilt - 0.12);
  ctx.scale(1, 0.42);
  const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, a * 0.62);
  sg.addColorStop(0, withAlpha(STONE_LIGHT, mini ? 0.35 : 0.42));
  sg.addColorStop(0.55, withAlpha(STONE_LIGHT, 0.1));
  sg.addColorStop(1, withAlpha(STONE_LIGHT, 0));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(0, 0, a * 0.62, 0, Math.PI * 2);
  ctx.fill();
  if (!mini) {
    ctx.fillStyle = withAlpha(STONE_LIGHT, 0.55);
    ctx.beginPath();
    ctx.ellipse(-a * 0.05, -b * 0.05, a * 0.2, Math.max(0.6, b * 0.12), -0.15, 0, Math.PI * 2);
    ctx.fill();
    // Water droplets glinting on the sheen.
    ctx.fillStyle = withAlpha(STONE_LIGHT, 0.7);
    ctx.beginPath();
    const drops = 2 + Math.floor(rng() * 3);
    for (let d = 0; d < drops; d++) {
      const dx = (rng() - 0.3) * a * 0.9;
      const dy = (rng() - 0.5) * b * 1.2;
      const dr = Math.max(0.6, Math.min(2.2, R * 0.02 * (0.6 + rng())));
      ctx.moveTo(dx + dr, dy);
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
  ctx.restore(); // clip
  // Rim: darker outline + thin light edge on top.
  ctx.strokeStyle = withAlpha(mixColor(color, STONE_DARK, 0.7), 0.6);
  ctx.lineWidth = mini ? 0.6 : 1;
  ctx.beginPath();
  traceClosedSpline(ctx, st.poly);
  ctx.stroke();
  ctx.restore();
}

function drawTexture(
  ctx: CanvasRenderingContext2D,
  t: Tex,
  rng: () => number,
  st: PebbleStone,
  color: string,
  local: (u: number, v: number) => Pt,
): void {
  const { a, b, tilt } = st;
  const R = Math.max(a, b);
  const areaPx = Math.PI * a * b;
  if (t === "speckle") {
    const count = Math.round(Math.max(8, Math.min(220, areaPx / 45)));
    const tones = [
      withAlpha(mixColor(color, STONE_DARK, 0.65), 0.55),
      withAlpha(mixColor(color, STONE_LIGHT, 0.6), 0.6),
      withAlpha(mixColor(color, FELDSPAR, 0.55), 0.45),
    ];
    const scale = Math.max(0.6, Math.min(1.8, Math.sqrt(areaPx) / 60));
    tones.forEach((tone, k) => {
      ctx.fillStyle = tone;
      ctx.beginPath();
      for (let s = k; s < count; s += 3) {
        const ang = rng() * Math.PI * 2;
        const rad = Math.sqrt(rng());
        const p = local(Math.cos(ang) * rad * a, Math.sin(ang) * rad * b);
        const r = (0.35 + rng() * 0.9) * scale;
        ctx.moveTo(p.x + r, p.y);
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      }
      ctx.fill();
    });
  } else if (t === "strata") {
    const bands = 4 + Math.floor(rng() * 5);
    const ph = rng() * 6;
    const lean = (rng() - 0.5) * 0.5;
    for (let k = 0; k < bands; k++) {
      const v = -b + ((k + 0.5) / bands) * 2 * b + (rng() - 0.5) * b * 0.15;
      ctx.strokeStyle = withAlpha(k % 2 ? mixColor(color, STONE_LIGHT, 0.45) : mixColor(color, STONE_DARK, 0.45), 0.22 + rng() * 0.12);
      ctx.lineWidth = Math.max(0.5, (0.4 + rng() * 1.6) * Math.min(2.2, R / 40));
      ctx.beginPath();
      const steps = 14;
      for (let s = 0; s <= steps; s++) {
        const u = -a * 1.1 + (2.2 * a * s) / steps;
        const p = local(u, v + u * lean * 0.3 + Math.sin(u / Math.max(1, a) * 3 + ph + k) * b * 0.05);
        if (s) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      }
      ctx.stroke();
    }
  } else if (t === "vein") {
    const veins = 1 + Math.floor(rng() * 2);
    for (let k = 0; k < veins; k++) {
      const ang = (rng() - 0.5) * 1.6 + tilt;
      const off = (rng() - 0.5) * b;
      const dx = Math.cos(ang) * R * 1.3;
      const dy = Math.sin(ang) * R * 1.3;
      const p0 = local(-dx, off - dy);
      const p3 = local(dx, off + dy);
      const p1 = local(-dx * 0.3 + (rng() - 0.5) * a * 0.5, off + (rng() - 0.5) * b);
      const p2 = local(dx * 0.3 + (rng() - 0.5) * a * 0.5, off + (rng() - 0.5) * b);
      const w = Math.max(0.6, Math.min(3.2, R * (0.015 + rng() * 0.025)));
      ctx.strokeStyle = withAlpha(mixColor(QUARTZ_VEIN, color, 0.15), 0.62);
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
      ctx.stroke();
      // Hairline companion vein.
      ctx.lineWidth = Math.max(0.4, w * 0.35);
      ctx.strokeStyle = withAlpha(QUARTZ_VEIN, 0.4);
      ctx.beginPath();
      ctx.moveTo(p0.x + w * 2.5, p0.y + w * 1.5);
      ctx.bezierCurveTo(p1.x + w * 3, p1.y + w * 2, p2.x + w * 2, p2.y + w * 2.5, p3.x + w, p3.y + w * 2);
      ctx.stroke();
    }
  } else {
    const blots = 5 + Math.floor(rng() * 6);
    for (let k = 0; k < blots; k++) {
      const p = local((rng() - 0.5) * 1.6 * a, (rng() - 0.5) * 1.6 * b);
      const r = R * (0.12 + rng() * 0.3);
      const tone = k % 2 ? mixColor(color, STONE_LIGHT, 0.35) : mixColor(color, STONE_DARK, 0.4);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, withAlpha(tone, 0.3));
      g.addColorStop(1, withAlpha(tone, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Carved name (+ value) along the stone's long axis. */
function engrave(
  ctx: CanvasRenderingContext2D,
  st: PebbleStone,
  color: string,
  nameFont: string,
  valueFont: string,
  lineH: number,
  showValues: boolean,
  value: string,
): void {
  const darkStone = relativeLuminance(color) < 0.2;
  // Carved letters read dark on light stone; on dark stone they hold pale dust.
  const carve = darkStone ? mixColor(color, STONE_LIGHT, 0.7) : mixColor(color, STONE_DARK, 0.72);
  const lip = darkStone ? withAlpha(STONE_DARK, 0.55) : withAlpha(mixColor(color, STONE_LIGHT, 0.7), 0.75);
  const maxW = st.a * 1.45;
  ctx.save();
  ctx.translate(st.centroid.x, st.centroid.y);
  ctx.rotate(st.tilt);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Big stones carry bigger letters (up to 1.7×) when the name still fits.
  const nLines = showValues && value ? 2 : 1;
  ctx.font = nameFont;
  const base = fontPx(nameFont);
  const wName = ctx.measureText(st.label).width;
  const k = Math.max(1, Math.min(1.7, (st.b * 1.1) / Math.max(1, lineH * nLines), wName > 0 ? maxW / wName : 1));
  const nf = k > 1.05 ? nameFont.replace(/(\d+(?:\.\d+)?)px/, `${(base * k).toFixed(1)}px`) : nameFont;
  const vf = k > 1.05 ? valueFont.replace(/(\d+(?:\.\d+)?)px/, (_m, px: string) => `${(Number(px) * k).toFixed(1)}px`) : valueFont;
  const lh = lineH * (k > 1.05 ? k : 1);
  const lines: [string, string][] = [];
  ctx.font = nf;
  lines.push([fitTextEllipsis(ctx, st.label, maxW), nf]);
  if (nLines === 2) lines.push([value, vf]);
  const y0 = -((lines.length - 1) * lh) / 2;
  const lipOff = Math.max(0.7, lh * 0.05);
  lines.forEach(([text, font], li) => {
    ctx.font = font;
    const y = y0 + li * lh;
    ctx.fillStyle = lip;
    ctx.fillText(text, lipOff, y + lipOff * 1.2);
    ctx.fillStyle = carve;
    ctx.fillText(text, 0, y);
  });
  ctx.restore();
}

// ---- Labels outside stones ---------------------------------------------------------------------

function drawTags(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  layout: PebbleLayout,
  rows: unknown[][],
  xi: number,
  measureTitle: string,
  xName: string,
  tagFont: string,
  valueFont: string,
  showValues: boolean,
  stoneColor: (i: number) => string,
): void {
  const { ink } = env;
  const plot = basePlot(env);
  const tagH = fontPx(tagFont) + 4 + (showValues ? fontPx(valueFont) + 1 : 0);
  layout.stacks.forEach((stack, j) => {
    if (!stack) return;
    for (const side of [-1, 1]) {
      const list = layout.stones.map((s, i) => ({ s, i })).filter(({ s }) => s.stack === j && s.tagSide === side && !s.engraved);
      if (!list.length) continue;
      const gutter = side > 0 ? stack.gutterR : stack.gutterL;
      if (!(gutter > 8)) continue;
      const ys = dodgeLabels(
        list.map(({ s }) => s.centroid.y),
        tagH + 2,
        plot.top + tagH / 2,
        layout.groundY - tagH / 2,
      );
      list.forEach(({ s, i }, k) => {
        const y = ys[k]!;
        // Edge of the stone on this side at its centroid height.
        let ex = s.centroid.x;
        for (const p of s.poly) if (side > 0 ? p.x > ex : p.x < ex) ex = p.x;
        const edge = side > 0 ? stack.right : stack.left;
        const tx = edge + side * 22;
        const maxW = Math.max(16, gutter - 24);
        ctx.save();
        ctx.strokeStyle = withAlpha(ink.muted, 0.7);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ex - side * 2, s.centroid.y);
        ctx.lineTo(edge + side * 4, s.centroid.y);
        ctx.lineTo(tx - side * 3, y);
        ctx.stroke();
        ctx.fillStyle = stoneColor(i);
        ctx.beginPath();
        ctx.arc(ex - side * 2, s.centroid.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = side > 0 ? "left" : "right";
        ctx.textBaseline = "middle";
        ctx.font = tagFont;
        ctx.fillStyle = ink.text;
        const name = fitTextEllipsis(ctx, s.label, maxW);
        const nameY = showValues ? y - (fontPx(valueFont) + 1) / 2 : y;
        ctx.fillText(name, tx, nameY);
        let w = ctx.measureText(name).width;
        if (showValues) {
          ctx.font = valueFont;
          ctx.fillStyle = ink.muted;
          const v = fitTextEllipsis(ctx, stoneValue(s.value), maxW);
          ctx.fillText(v, tx, nameY + fontPx(tagFont) / 2 + fontPx(valueFont) / 2 + 2);
          w = Math.max(w, ctx.measureText(v).width);
        }
        ctx.restore();
        const hx = side > 0 ? tx : tx - w;
        hitRect(env, hx - 2, y - tagH / 2, w + 4, tagH, [[xi, s.label]], firstRowIndex(rows, xi, s.label), {
          columns: [xName, measureTitle, "Rank"],
          row: [s.label, s.value, i + 1],
        });
      });
    }
  });
}

function drawCaptions(ctx: CanvasRenderingContext2D, env: OddEnv, layout: PebbleLayout, tagFont: string, valueFont: string, showValues: boolean): void {
  const { ink } = env;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const s of layout.stones) {
    if (s.engraved) continue;
    const maxW = Math.max(30, s.captionW);
    ctx.font = tagFont;
    ctx.fillStyle = ink.text;
    const y = s.contact.y + 4;
    ctx.fillText(fitTextEllipsis(ctx, s.label, maxW), s.contact.x, y);
    if (showValues) {
      ctx.font = valueFont;
      ctx.fillStyle = ink.muted;
      ctx.fillText(fitTextEllipsis(ctx, stoneValue(s.value), maxW), s.contact.x, y + fontPx(tagFont) + 1);
    }
  }
  ctx.restore();
}

// ---- small utils ---------------------------------------------------------------------------------

/** Largest 1 / 2 / 5 × 10^k not above x. */
function niceFloor(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
}


/** Value text on / beside a stone (never NaN / Infinity). */
function stoneValue(v: number): string {
  return Number.isFinite(v) ? formatDataValue(v) : "";
}
