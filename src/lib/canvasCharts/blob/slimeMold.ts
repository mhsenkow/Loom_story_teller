// =================================================================
// Loom — Slime mold network (blob chart)
// =================================================================
// A Physarum polycephalum network growing on a dark agar slab. Nodes are the
// X categories; with a Color field ("Linked to") the Color values become a
// second node set ("food sources") and the chart is a bipartite X ↔ Color
// co-occurrence network. Without Color every X node is fed by one shared oat
// flake in the middle (a hub that is not data).
//
// Truthful:
//   - node blob AREA ∝ the node's aggregated measure (area-true radii; the
//     organic outline from wobblyBlob keeps exactly π·r²)
//   - vein WIDTH ∝ the aggregated measure of that X × Color pair (linear);
//     fillets only widen veins where they merge into a node, and capillary
//     side-branches stay well under half the parent's width
//   - nodes past Top N, zero / negative values and weaker links not drawn are
//     named in the footer, never silently dropped.
//
// Encoding: xi = node set A, yi = flow weight (count when -1), ci = node set B
// (central food source when -1), si unused.
// All procedural texture is seeded (artRandom) — never Math.random.
// =================================================================
import { categoryIndex, inkHighlight, inkShadow, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum, toNum } from "../../oddChartsRec";
import type { YAggregateOption } from "../../recs/types";
import { basePlot, cardLabelBudget, cardLabelPx, fieldName, hitCircle, notesSuppressed, oddFont, type OddEnv } from "../oddShared";
import {
  areaRadiusScale,
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  artValueLabel,
  fitCirclesInto,
  forceLayout,
  hashString,
  traceClosedSpline,
  wobblyBlob,
  type ForceLink,
  type ForceNode,
  type Pt,
  type Rect,
  fontPx,
  traceRoundRect,
} from "./blobShared";

// ---- Artistic material constants (procedural tints, not UI colors) ---------
const SLIME_LIGHT = "#fff3b0";
const SLIME = "#f4c430";
const SLIME_DEEP = "#c27c0e";
const SLIME_SHADOW = "#4a2a04";
const AGAR_CORE = "#2c2616";
const AGAR_EDGE = "#0c0a06";
const AGAR_SPECK = "#e6d6a8";
const OAT = "#e9d9b4";
const OAT_DARK = "#a88a52";
/** How strongly the palette pulls node / vein tints. */
const PALETTE_PULL_A = 0.2;
const PALETTE_PULL_B = 0.55;
const PALETTE_PULL_VEIN = 0.14;
/** Hard cap on drawn veins (largest kept, rest named in the footer). */
const MAX_VEINS = 160;

// ---- Network model ------------------------------------------------------------

export type SlimeNode = {
  key: string;
  side: "a" | "b" | "hub";
  value: number;
  colorIndex: number;
  rowIndex: number | undefined;
  degree: number;
};
export type SlimeEdge = { s: number; t: number; value: number; rowIndex: number | undefined };
export type SlimeNetwork = {
  nodes: SlimeNode[];
  edges: SlimeEdge[];
  bipartite: boolean;
  notes: string[];
};

const validKey = (k: string) => k !== "" && k !== "null" && k !== "undefined";

function aggregate(vs: number[], how: YAggregateOption): number {
  if (!vs.length) return NaN;
  if (how === "count") return vs.length;
  if (how === "sum") return vs.reduce((a, b) => a + b, 0);
  if (how === "min") return vs.reduce((a, b) => (b < a ? b : a), Infinity);
  if (how === "max") return vs.reduce((a, b) => (b > a ? b : a), -Infinity);
  if (how === "median") {
    const s = [...vs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  }
  return vs.reduce((a, b) => a + b, 0) / vs.length;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Pure data shaping: node totals (aggregated per node), pair weights
 * (aggregated per X × Color pair), Top N per node set, edge cap. Exported for tests.
 */
export function buildSlimeNetwork(rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number): SlimeNetwork {
  const how = artAggregate(env, yi);
  const bip = ci >= 0 && ci !== xi;
  const cap = artCap(env, env.mini ? 10 : 16);
  const notes: string[] = [];
  const xName = fieldName(env, xi, "nodes");
  const cName = fieldName(env, ci, "links");

  const totals = (col: number) => groupSum(rows, col, yi, how).filter(([k, v]) => validKey(k) && Number.isFinite(v));
  const allA = totals(xi);
  const posA = allA.filter(([, v]) => v > 0);
  const shownA = posA.slice(0, cap);
  const nonPos = allA.length - posA.length;

  const firstRow = new Map<string, number>();
  const rowOf = (col: number, k: string) => {
    const id = `${col}\u0000${k}`;
    if (!firstRow.has(id)) {
      const i = rows.findIndex((r) => String(r[col] ?? "") === k);
      firstRow.set(id, i);
    }
    const i = firstRow.get(id)!;
    return i >= 0 ? i : undefined;
  };

  const nodes: SlimeNode[] = shownA.map(([key, value], i) => ({ key, side: "a", value, colorIndex: i, rowIndex: rowOf(xi, key), degree: 0 }));
  const aIdx = new Map(nodes.map((n, i) => [n.key, i]));
  if (posA.length > shownA.length) notes.push(`${posA.length - shownA.length} more ${xName} not shown (Top ${cap})`);
  if (nonPos > 0) notes.push(`${plural(nonPos, `zero/negative ${xName}`, `zero/negative ${xName}`)} left out`);

  const edges: SlimeEdge[] = [];
  if (!bip) {
    if (nodes.length) {
      const hub = nodes.length;
      nodes.push({ key: "food", side: "hub", value: 0, colorIndex: 0, rowIndex: undefined, degree: nodes.length });
      for (let i = 0; i < hub; i++) {
        nodes[i]!.degree = 1;
        edges.push({ s: i, t: hub, value: nodes[i]!.value, rowIndex: nodes[i]!.rowIndex });
      }
    }
    return { nodes, edges, bipartite: false, notes };
  }

  const allB = totals(ci);
  const posB = allB.filter(([, v]) => v > 0);
  const shownB = posB.slice(0, cap);
  const gIdx = categoryIndex(rows, ci);
  const bIdx = new Map<string, number>();
  for (const [key, value] of shownB) {
    bIdx.set(key, nodes.length);
    nodes.push({ key, side: "b", value, colorIndex: gIdx.get(key) ?? 0, rowIndex: rowOf(ci, key), degree: 0 });
  }
  if (posB.length > shownB.length) notes.push(`${posB.length - shownB.length} more ${cName} not shown (Top ${cap})`);
  if (allB.length > posB.length) notes.push(`${plural(allB.length - posB.length, `zero/negative ${cName}`, `zero/negative ${cName}`)} left out`);

  // Pair weights over ALL rows of the pair (aggregated like the nodes).
  const pairs = new Map<string, { a: string; b: string; vals: number[]; row: number }>();
  rows.forEach((r, ri) => {
    const a = String(r[xi] ?? "");
    const b = String(r[ci] ?? "");
    if (!validKey(a) || !validKey(b)) return;
    const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
    if (!Number.isFinite(v)) return;
    const id = `${a}\u0000${b}`;
    let p = pairs.get(id);
    if (!p) pairs.set(id, (p = { a, b, vals: [], row: ri }));
    p.vals.push(v);
  });
  let hiddenPairs = 0;
  let nonPosPairs = 0;
  const cand: SlimeEdge[] = [];
  for (const p of pairs.values()) {
    const value = aggregate(p.vals, how);
    if (!(Number.isFinite(value) && value > 0)) {
      nonPosPairs++;
      continue;
    }
    const s = aIdx.get(p.a);
    const t = bIdx.get(p.b);
    if (s == null || t == null) {
      hiddenPairs++;
      continue;
    }
    cand.push({ s, t, value, rowIndex: p.row });
  }
  cand.sort((e, f) => f.value - e.value || e.s - f.s || e.t - f.t);
  const veinCap = env.mini ? 60 : MAX_VEINS;
  const kept = cand.slice(0, veinCap);
  for (const e of kept) {
    nodes[e.s]!.degree++;
    nodes[e.t]!.degree++;
    edges.push(e);
  }
  if (cand.length > kept.length) notes.push(`${cand.length - kept.length} weaker links not drawn`);
  if (hiddenPairs > 0) notes.push(`${plural(hiddenPairs, "link", "links")} to hidden nodes`);
  if (nonPosPairs > 0) notes.push(`${plural(nonPosPairs, "zero/negative link", "zero/negative links")} left out`);
  return { nodes, edges, bipartite: true, notes };
}

// ---- Layout (memoized per data + size) -----------------------------------------

type Placed = { x: number; y: number; r: number };
type Layout = { pos: Placed[]; veinMax: number };
const layoutMemo = new Map<string, Layout>();

function layoutNetwork(net: SlimeNetwork, area: Rect, mini: boolean, seed: string, spread = false): Layout {
  const aw = Math.max(1, area.right - area.left);
  const ah = Math.max(1, area.bottom - area.top);
  const key = [
    seed,
    Math.round(area.left),
    Math.round(area.top),
    Math.round(aw),
    Math.round(ah),
    mini ? 1 : 0,
    spread ? 1 : 0,
    net.nodes.map((n) => `${n.side}:${n.key}:${n.value}`).join("|"),
    net.edges.map((e) => `${e.s}-${e.t}:${e.value}`).join("|"),
  ].join("#");
  const hit = layoutMemo.get(key);
  if (hit) return hit;

  const short = Math.min(aw, ah);
  const dataNodes = net.nodes.filter((n) => n.side !== "hub");
  const n = Math.max(1, dataNodes.length);
  const scale = areaRadiusScale(
    dataNodes.map((d) => d.value),
    { totalArea: aw * ah * (mini ? 0.16 : n <= 3 ? 0.14 : 0.11), maxRadius: short * (n <= 2 ? 0.2 : 0.14) },
  );
  const hubR = Math.max(mini ? 3 : 7, short * 0.045);
  const fnodes: ForceNode[] = net.nodes.map((d) =>
    d.side === "hub"
      ? { r: hubR, x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2, fixed: true }
      : { r: scale.radius(d.value), group: net.bipartite ? d.side : null },
  );
  const emax = net.edges.reduce((m, e) => Math.max(m, e.value), 0) || 1;
  const gap = short * (net.bipartite ? 0.16 : 0.22) + (mini ? 2 : 8);
  const links: ForceLink[] = net.edges.map((e) => ({
    source: e.s,
    target: e.t,
    distance: fnodes[e.s]!.r + fnodes[e.t]!.r + gap,
    strength: 0.06 + 0.3 * (e.value / emax),
  }));
  const pos = forceLayout(fnodes, {
    cx: (area.left + area.right) / 2,
    cy: (area.top + area.bottom) / 2,
    seed,
    iterations: mini ? 110 : 240,
    padding: short * 0.045 + (mini ? 1 : 6),
    groupStrength: net.bipartite ? 0.01 : 0,
    centerStrength: 0.03,
    links,
    bounds: area,
    aspect: { x: Math.min(1, ah / aw) * 0.9, y: Math.min(1, aw / ah) },
  });
  let placed: Placed[] = fnodes.map((f, i) => ({ x: pos[i]!.x, y: pos[i]!.y, r: f.r }));
  const fit = fitCirclesInto(placed, area, 0, 1.5);
  placed = placed.map((c) => fit.apply(c));
  // Link cards are wide and short: spread node positions horizontally to use the
  // width. Radii (the data) are unchanged; only where nodes sit moves.
  if (spread) placed = spreadX(placed, area);
  const minR = placed.reduce((m, p, i) => (net.nodes[i]!.side === "hub" ? m : Math.max(m, p.r)), 0);
  const veinMax = Math.max(mini ? 1.2 : 2, Math.min(short * (mini ? 0.04 : 0.034), minR * 0.9, mini ? 6 : 20));
  const out = { pos: placed, veinMax };
  if (layoutMemo.size > 16) layoutMemo.delete(layoutMemo.keys().next().value!);
  layoutMemo.set(key, out);
  return out;
}

/** Stretch circle centres horizontally about the area centre until one touches a side (≤ 1.8×). */
function spreadX(placed: Placed[], area: Rect): Placed[] {
  const tx = (area.left + area.right) / 2;
  const half = (area.right - area.left) / 2;
  let k = 1.8;
  for (const c of placed) {
    const d = Math.abs(c.x - tx);
    if (d > 1e-6) k = Math.min(k, (half - c.r) / d);
  }
  if (!(k > 1.02)) return placed;
  return placed.map((c) => ({ ...c, x: tx + (c.x - tx) * k }));
}

// ---- Vein geometry ---------------------------------------------------------------

type Vein = {
  pts: Pt[];
  normals: Pt[];
  len: number[];
  hw: number[];
  base: number;
};

/** Smooth concave falloff 1 → 0 over x ∈ [0, 1]. */
const fall = (x: number) => (x <= 0 ? 1 : x >= 1 ? 0 : (1 - x) * (1 - x) * (1 - x * 0.35));

/**
 * Half width along a vein at arc length u of L: the data half-width `hw`
 * everywhere, plus a gooey fillet that swells toward each node it merges into.
 */
export function veinHalfWidth(hw: number, u: number, L: number, rs: number, rt: number): number {
  const fillet = (r: number, d: number) => {
    const F = Math.max(0, Math.min(r * 0.62, hw * 2.2 + r * 0.28) - hw);
    return F * fall((d - r * 0.55) / (r * 0.75 + 4));
  };
  return hw + fillet(rs, u) + fillet(rt, L - u);
}

function buildVein(a: Placed, b: Placed, hw: number, rnd: () => number, samples: number): Vein {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const bend = (rnd() - 0.5) * 0.32 * d;
  const bend2 = (rnd() - 0.5) * 0.12 * d;
  const c1 = { x: a.x + dx * 0.33 + nx * (bend + bend2), y: a.y + dy * 0.33 + ny * (bend + bend2) };
  const c2 = { x: a.x + dx * 0.67 + nx * (bend - bend2), y: a.y + dy * 0.67 + ny * (bend - bend2) };
  // Meander: two seeded harmonics, pinned to zero at both nodes.
  const amp = Math.min(d * 0.05, 12);
  const f1 = 2 + Math.floor(rnd() * 2);
  const f2 = 4 + Math.floor(rnd() * 3);
  const ph1 = rnd() * Math.PI * 2;
  const ph2 = rnd() * Math.PI * 2;
  const pts: Pt[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const m = 1 - t;
    const w = amp * Math.sin(Math.PI * t) * (0.65 * Math.sin(f1 * Math.PI * t + ph1) + 0.35 * Math.sin(f2 * Math.PI * t + ph2));
    pts.push({
      x: m * m * m * a.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t * t * t * b.x + nx * w,
      y: m * m * m * a.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t * t * t * b.y + ny * w,
    });
  }
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  const L = len[len.length - 1]!;
  const normals = pts.map((_, i) => {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
    const tx = p1.x - p0.x;
    const ty = p1.y - p0.y;
    const tl = Math.hypot(tx, ty) || 1;
    return { x: -ty / tl, y: tx / tl };
  });
  const hws = len.map((u) => veinHalfWidth(hw, u, L, a.r, b.r));
  return { pts, normals, len, hw: hws, base: hw };
}

function traceRibbon(ctx: CanvasRenderingContext2D, pts: Pt[], normals: Pt[], hw: number[], dx = 0, dy = 0): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const n = normals[i]!;
    const x = p.x + n.x * hw[i]! + dx;
    const y = p.y + n.y * hw[i]! + dy;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    const n = normals[i]!;
    ctx.lineTo(p.x - n.x * hw[i]! + dx, p.y - n.y * hw[i]! + dy);
  }
  ctx.closePath();
}

function tracePolyline(ctx: CanvasRenderingContext2D, pts: Pt[], off?: { normals: Pt[]; k: number[] }): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = off ? p.x + off.normals[i]!.x * off.k[i]! : p.x;
    const y = off ? p.y + off.normals[i]!.y * off.k[i]! : p.y;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
}

/** Seeded wandering capillary: tapered ribbon from `from` heading `angle`. */
function capillary(rnd: () => number, from: Pt, angle: number, length: number, hw0: number): { pts: Pt[]; normals: Pt[]; hw: number[] } {
  const steps = 7;
  const pts: Pt[] = [from];
  let a = angle;
  let p = from;
  for (let i = 1; i <= steps; i++) {
    a += (rnd() - 0.5) * 0.7;
    p = { x: p.x + Math.cos(a) * (length / steps), y: p.y + Math.sin(a) * (length / steps) };
    pts.push(p);
  }
  const normals = pts.map((_, i) => {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
    const tl = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
    return { x: -(p1.y - p0.y) / tl, y: (p1.x - p0.x) / tl };
  });
  const hw = pts.map((_, i) => Math.max(0.25, hw0 * (1 - i / steps) ** 1.3));
  return { pts, normals, hw };
}

// ---- Drawer ------------------------------------------------------------------------

export function drawSlimeMold(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Slime mold needs a category column";
  const net = buildSlimeNetwork(rows, env, xi, yi, ci);
  if (!net.nodes.length) return rows.length ? "Nothing to grow: every node is zero, negative or empty" : "Nothing to grow: no rows";

  const { ink, mini } = env;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const measure = artMeasureTitle(env, yi);
  const xName = fieldName(env, xi, "node");
  const cName = fieldName(env, ci, "link");
  const showValues = !mini && env.opts.showDataLabels !== false;
  const pal = (i: number) => env.colors[((i % Math.max(1, env.colors.length)) + env.colors.length) % Math.max(1, env.colors.length)] ?? env.single;

  // ---- Footer (encoding + every note) -------------------------------------------
  const base = basePlot(env);
  const footFont = oddFont(env, 10);
  const footPx = fontPx(footFont);
  const lineH = footPx + 3;
  const encoding = net.bipartite
    ? `Blob area ∝ ${measure} · vein width ∝ ${measure} per ${xName} × ${cName} pair · amber = ${xName}, tinted cores = ${cName}`
    : `Blob area ∝ ${measure} per ${xName} · vein width ∝ the same · the oat flake is a shared food source, not data`;
  let footLines: string[] = [];
  if (!mini && !notesSuppressed(env)) {
    ctx.save();
    ctx.font = footFont;
    const maxW = Math.max(20, base.right - base.left);
    footLines = [fitTextEllipsis(ctx, encoding, maxW)];
    if (net.notes.length) footLines.push(...wrapNotes(ctx, net.notes, maxW, 2));
    ctx.restore();
  }
  const footerH = footLines.length ? footLines.length * lineH + 6 : 0;
  const slab: Rect = { left: base.left, top: base.top, right: base.right, bottom: Math.max(base.top + 20, base.bottom - footerH) };
  const sw = Math.max(1, slab.right - slab.left);
  const sh = Math.max(1, slab.bottom - slab.top);
  const labelPad = mini ? 3 : Math.min(30, Math.max(12, Math.min(sw, sh) * 0.07));
  const area: Rect = { left: slab.left + labelPad, top: slab.top + labelPad * 0.8, right: slab.right - labelPad, bottom: slab.bottom - labelPad };
  const seed = `slime:${net.nodes.map((n) => n.key).join(",")}`;
  const { pos, veinMax } = layoutNetwork(net, area, mini, seed, !!env.card?.cardMode);
  const emax = net.edges.reduce((m, e) => Math.max(m, e.value), 0) || 1;
  const veinHW = (v: number) => Math.max(mini ? 0.35 : 0.45, ((v / emax) * veinMax) / 2);

  // ---- Agar slab -----------------------------------------------------------------
  const agarCore = mixColor(AGAR_CORE, inkTint(ink, 0.5), ink.light ? 0.06 : 0.1);
  const agarEdge = mixColor(AGAR_EDGE, inkShadow(ink), 0.3);
  const corner = mini ? 4 : Math.min(18, Math.min(sw, sh) * 0.05);
  ctx.save();
  ctx.beginPath();
  traceRoundRect(ctx, slab.left, slab.top, sw, sh, corner);
  const scx = slab.left + sw / 2;
  const scy = slab.top + sh / 2;
  const agar = ctx.createRadialGradient(scx - sw * 0.12, scy - sh * 0.18, Math.min(sw, sh) * 0.05, scx, scy, Math.hypot(sw, sh) * 0.62);
  agar.addColorStop(0, mixColor(agarCore, SLIME, 0.06));
  agar.addColorStop(0.55, agarCore);
  agar.addColorStop(1, agarEdge);
  ctx.fillStyle = agar;
  ctx.fill();
  ctx.clip();

  const tex = artRandom(hashString(seed) ^ 0x51a7e);
  if (!mini) {
    // Agar speckle + faint refraction ripples.
    const specks = Math.min(420, Math.round((sw * sh) / 900));
    ctx.fillStyle = withAlpha(AGAR_SPECK, 0.07);
    ctx.beginPath();
    for (let i = 0; i < specks; i++) {
      const x = slab.left + tex() * sw;
      const y = slab.top + tex() * sh;
      const r = 0.3 + tex() * 0.9;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = withAlpha(AGAR_SPECK, 0.035);
    ctx.lineWidth = 1;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath();
      ctx.ellipse(scx + sw * 0.08, scy + sh * 0.05, sw * 0.17 * k, sh * 0.17 * k, 0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ---- Veins ----------------------------------------------------------------------
  const samples = mini ? 10 : 34;
  const veins = net.edges.map((e) => {
    const rnd = artRandom(hashString(`${net.nodes[e.s]!.key}\u0000${net.nodes[e.t]!.key}`));
    return { e, rnd, v: buildVein(pos[e.s]!, pos[e.t]!, veinHW(e.value), rnd, samples) };
  });
  const veinTint = (e: { s: number; t: number }) => {
    const other = net.nodes[e.t]!;
    return mixColor(SLIME, other.side === "b" ? pal(other.colorIndex) : pal(net.nodes[e.s]!.colorIndex), PALETTE_PULL_VEIN);
  };
  // Draw thin first so thick trunks sit on top.
  const order = veins.map((_, i) => i).sort((i, j) => veins[i]!.e.value - veins[j]!.e.value || i - j);

  if (!mini) {
    // Exploratory fans: feathery growth fronts radiating from the outermost nodes.
    const cxm = (area.left + area.right) / 2;
    const cym = (area.top + area.bottom) / 2;
    const outer = net.nodes
      .map((n, i) => ({ i, d: Math.hypot(pos[i]!.x - cxm, pos[i]!.y - cym), n }))
      .filter((o) => o.n.side !== "hub")
      .sort((a, b) => b.d - a.d || a.i - b.i)
      .slice(0, Math.min(5, Math.max(1, Math.ceil(net.nodes.length / 4))));
    ctx.globalAlpha = alpha * 0.55;
    for (const o of outer) {
      const p = pos[o.i]!;
      const rnd = artRandom(hashString(`fan:${o.n.key}`));
      const dir = o.d > 1 ? Math.atan2(p.y - cym, p.x - cxm) : rnd() * Math.PI * 2;
      const reach = Math.min(Math.min(sw, sh) * 0.22, p.r * 1.4 + 18);
      const branches = 5 + Math.floor(rnd() * 4);
      for (let k = 0; k < branches; k++) {
        const a = dir + (k / (branches - 1) - 0.5) * 1.5 + (rnd() - 0.5) * 0.2;
        const start = { x: p.x + Math.cos(a) * p.r * 0.8, y: p.y + Math.sin(a) * p.r * 0.8 };
        const cap = capillary(rnd, start, a, reach * (0.55 + rnd() * 0.5), Math.max(0.6, Math.min(2.2, p.r * 0.06)));
        ctx.fillStyle = withAlpha(mixColor(SLIME, SLIME_DEEP, 0.3), 0.35);
        traceRibbon(ctx, cap.pts, cap.normals, cap.hw);
        ctx.fill();
        // Sub-branches split the front into a fan.
        const tip = cap.pts[cap.pts.length - 1]!;
        for (let s = 0; s < 2; s++) {
          const sub = capillary(rnd, tip, a + (s ? 0.45 : -0.45), reach * 0.3, 0.5);
          traceRibbon(ctx, sub.pts, sub.normals, sub.hw);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;

    // Shadows cast onto the agar (offset, under everything).
    ctx.globalAlpha = alpha * 0.8;
    ctx.fillStyle = withAlpha(SLIME_SHADOW, ink.light ? 0.45 : 0.6);
    const sdx = Math.max(1, veinMax * 0.18);
    for (const i of order) {
      const { v } = veins[i]!;
      traceRibbon(ctx, v.pts, v.normals, v.hw, sdx, sdx * 1.5);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Capillary side-branches (tapered, ≤ 45% of parent width).
    for (const i of order) {
      const { v, rnd, e } = veins[i]!;
      if (v.base < 1.1) continue;
      const L = v.len[v.len.length - 1]!;
      if (L < 30) continue;
      const nb = 1 + Math.floor(rnd() * 3);
      ctx.fillStyle = withAlpha(veinTint(e), 0.55);
      ctx.globalAlpha = alpha;
      for (let b = 0; b < nb; b++) {
        const j = Math.max(1, Math.min(v.pts.length - 2, Math.round((0.25 + rnd() * 0.5) * (v.pts.length - 1))));
        const nrm = v.normals[j]!;
        const side = rnd() < 0.5 ? -1 : 1;
        const tang = Math.atan2(-nrm.x, nrm.y);
        const a = tang + side * (0.7 + rnd() * 0.5);
        const cap = capillary(rnd, v.pts[j]!, a, Math.min(L * 0.35, 10 + v.base * 6 + rnd() * 14), v.base * 0.45);
        traceRibbon(ctx, cap.pts, cap.normals, cap.hw);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  for (const i of order) {
    const { v, e, rnd } = veins[i]!;
    const tint = veinTint(e);
    // Translucent glow sheath.
    if (!mini) {
      ctx.globalAlpha = alpha * 0.5;
      ctx.fillStyle = withAlpha(tint, 0.16);
      traceRibbon(ctx, v.pts, v.normals, v.hw.map((h) => h + Math.min(5, 1.5 + v.base * 0.6)));
      ctx.fill();
    }
    // Body.
    ctx.globalAlpha = alpha;
    ctx.fillStyle = mixColor(tint, SLIME_DEEP, 0.12);
    traceRibbon(ctx, v.pts, v.normals, v.hw);
    ctx.fill();
    // Dark streaming core.
    ctx.strokeStyle = withAlpha(mixColor(SLIME_DEEP, SLIME_SHADOW, 0.2), mini ? 0.45 : 0.55);
    ctx.lineWidth = Math.max(0.3, v.base * 0.75);
    ctx.lineCap = "round";
    tracePolyline(ctx, v.pts);
    ctx.stroke();
    if (!mini) {
      // Pulsing bands of shuttle streaming.
      const db = Math.max(1.5, v.base * 1.1);
      ctx.setLineDash([db, db * (1.4 + rnd()), db * (0.5 + rnd() * 0.6), db * (2.2 + rnd() * 1.5)]);
      ctx.lineDashOffset = rnd() * 20;
      ctx.strokeStyle = withAlpha(SLIME_LIGHT, 0.4);
      ctx.lineWidth = Math.max(0.4, v.base * 1.5);
      ctx.lineCap = "butt";
      tracePolyline(ctx, v.pts);
      ctx.stroke();
      ctx.setLineDash([]);
      // Specular edge toward the top-left light.
      const k = v.hw.map((h, idx) => {
        const n = v.normals[idx]!;
        const toward = n.x * -0.6 + n.y * -0.8 >= 0 ? 1 : -1;
        return toward * h * 0.5;
      });
      ctx.strokeStyle = withAlpha(SLIME_LIGHT, 0.6);
      ctx.lineWidth = Math.max(0.4, v.base * 0.3);
      ctx.lineCap = "round";
      tracePolyline(ctx, v.pts, { normals: v.normals, k });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---- Vein hover: circles along the exposed span ------------------------------------
  const veinSummaryCols = net.bipartite ? [xName, cName, measure] : [xName, measure];
  for (const { v, e } of veins) {
    const a = pos[e.s]!;
    const b = pos[e.t]!;
    const L = v.len[v.len.length - 1]!;
    const u0 = a.r + v.base + 2;
    const u1 = L - b.r - v.base - 2;
    if (u1 <= u0) continue;
    const step = Math.max(10, v.base * 3);
    const count = Math.min(8, Math.max(1, Math.floor((u1 - u0) / step)));
    const sa = net.nodes[e.s]!;
    const sb = net.nodes[e.t]!;
    const match: [number, string][] = net.bipartite ? [[xi, sa.key], [ci, sb.key]] : [[xi, sa.key]];
    const summary = { columns: veinSummaryCols, row: net.bipartite ? [sa.key, sb.key, e.value] : [sa.key, e.value] };
    for (let k = 0; k < count; k++) {
      const u = u0 + ((k + 0.5) / count) * (u1 - u0);
      const p = pointAt(v, u);
      hitCircle(env, p.x, p.y, Math.max(3, v.base + 1.5), match, e.rowIndex, summary);
    }
  }

  // ---- Nodes -------------------------------------------------------------------------
  const outlines: Pt[][] = [];
  net.nodes.forEach((n, i) => {
    const p = pos[i]!;
    if (!(p.r > 0)) {
      outlines.push([]);
      return;
    }
    if (n.side === "hub") {
      outlines.push([]);
      drawOat(ctx, p.x, p.y, p.r, mixColor(OAT, pal(0), 0.15), alpha, mini, artRandom(hashString(`oat:${seed}`)));
      return;
    }
    const outline = wobblyBlob(p.x, p.y, p.r, `${n.side}:${n.key}`, { points: mini ? 16 : 40, wobble: 0.09, harmonics: 4 });
    outlines.push(outline);
    const tint = n.side === "a" ? mixColor(SLIME, pal(n.colorIndex), PALETTE_PULL_A) : mixColor(SLIME, pal(n.colorIndex), PALETTE_PULL_B * 0.35);
    // Cast shadow.
    if (!mini) {
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = withAlpha(SLIME_SHADOW, ink.light ? 0.5 : 0.65);
      ctx.beginPath();
      traceClosedSpline(ctx, outline.map((q) => ({ x: q.x + p.r * 0.07 + 1, y: q.y + p.r * 0.11 + 1.5 })));
      ctx.fill();
      // Glow halo.
      ctx.globalAlpha = alpha * 0.6;
      const halo = ctx.createRadialGradient(p.x, p.y, p.r * 0.8, p.x, p.y, p.r * 1.5 + 6);
      halo.addColorStop(0, withAlpha(tint, 0.28));
      halo.addColorStop(1, withAlpha(tint, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 1.5 + 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Opaque underlay (tint over agar at the chosen opacity) so vein fillets
    // tucked under the blob never show through as facets.
    ctx.globalAlpha = 1;
    ctx.fillStyle = mixColor(agarCore, tint, Math.max(0.15, alpha));
    ctx.beginPath();
    traceClosedSpline(ctx, outline);
    ctx.fill();
    // Body with top-left lighting.
    ctx.globalAlpha = alpha;
    const g = ctx.createRadialGradient(p.x - p.r * 0.35, p.y - p.r * 0.4, p.r * 0.08, p.x, p.y, p.r * 1.08);
    g.addColorStop(0, mixColor(tint, SLIME_LIGHT, 0.65));
    g.addColorStop(0.5, tint);
    g.addColorStop(1, mixColor(tint, SLIME_DEEP, 0.75));
    ctx.fillStyle = g;
    ctx.beginPath();
    traceClosedSpline(ctx, outline);
    ctx.fill();

    const rnd = artRandom(hashString(`tex:${n.side}:${n.key}`));
    if (n.side === "b") {
      // Engulfed food source: a palette-tinted oat flake seen through the slime.
      ctx.save();
      ctx.beginPath();
      traceClosedSpline(ctx, outline);
      ctx.clip();
      drawOat(ctx, p.x + p.r * 0.05, p.y + p.r * 0.05, p.r * 0.62, mixColor(OAT, pal(n.colorIndex), PALETTE_PULL_B), alpha * 0.95, mini, rnd);
      // Slime film over the flake.
      ctx.globalAlpha = alpha * 0.25;
      ctx.fillStyle = g;
      ctx.fillRect(p.x - p.r * 1.2, p.y - p.r * 1.2, p.r * 2.4, p.r * 2.4);
      ctx.restore();
    } else if (!mini) {
      // Granular protoplasm + a darker streaming nucleus.
      ctx.save();
      ctx.beginPath();
      traceClosedSpline(ctx, outline);
      ctx.clip();
      const gran = Math.min(70, Math.round((p.r * p.r) / 18));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = withAlpha(SLIME_DEEP, 0.28);
      ctx.beginPath();
      for (let k = 0; k < gran; k++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * p.r * 0.85;
        const rr = 0.4 + rnd() * Math.max(0.6, p.r * 0.035);
        const gx = p.x + Math.cos(a) * d;
        const gy = p.y + Math.sin(a) * d;
        ctx.moveTo(gx + rr, gy);
        ctx.arc(gx, gy, rr, 0, Math.PI * 2);
      }
      ctx.fill();
      // Reticulated channels inside the plasmodium.
      ctx.strokeStyle = withAlpha(SLIME_DEEP, 0.22);
      ctx.lineWidth = Math.max(0.5, p.r * 0.035);
      for (let k = 0; k < 3; k++) {
        const a = rnd() * Math.PI * 2;
        const c = capillary(rnd, { x: p.x, y: p.y }, a, p.r * 0.9, 1);
        tracePolyline(ctx, c.pts);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Rim.
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = withAlpha(mixColor(SLIME_DEEP, SLIME_SHADOW, 0.3), mini ? 0.5 : 0.7);
    ctx.lineWidth = mini ? 0.6 : Math.max(0.8, p.r * 0.03);
    ctx.beginPath();
    traceClosedSpline(ctx, outline);
    ctx.stroke();
    // Specular highlight.
    if (!mini && p.r > 4) {
      ctx.fillStyle = withAlpha(SLIME_LIGHT, 0.55);
      ctx.beginPath();
      ctx.ellipse(p.x - p.r * 0.36, p.y - p.r * 0.42, p.r * 0.28, p.r * 0.14, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = withAlpha(SLIME_LIGHT, 0.8);
      ctx.beginPath();
      ctx.arc(p.x - p.r * 0.5, p.y - p.r * 0.5, Math.max(0.6, p.r * 0.05), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const col = n.side === "a" ? xi : ci;
    hitCircle(env, p.x, p.y, p.r, [[col, n.key]], n.rowIndex, {
      columns: [n.side === "a" ? xName : cName, measure, "Veins"],
      row: [n.key, n.value, n.degree],
    });
  });
  ctx.restore(); // slab clip

  // Dish rim + meniscus highlight (outside the clip so it frames the slab).
  ctx.save();
  ctx.lineWidth = mini ? 1 : 1.5;
  ctx.strokeStyle = withAlpha(inkTint(ink, 0.45), 0.6);
  ctx.beginPath();
  traceRoundRect(ctx, slab.left + 0.5, slab.top + 0.5, sw - 1, sh - 1, corner);
  ctx.stroke();
  if (!mini) {
    ctx.strokeStyle = withAlpha(AGAR_SPECK, 0.12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    traceRoundRect(ctx, slab.left + 3, slab.top + 3, sw - 6, sh - 6, Math.max(0, corner - 3));
    ctx.stroke();
  }
  ctx.restore();

  // ---- Labels: name tags on every data node (values follow showDataLabels) -------------
  if (!mini) drawLabels(ctx, env, net, pos, slab, showValues, pal);

  // ---- Footer ---------------------------------------------------------------------------
  if (footLines.length) {
    ctx.save();
    ctx.font = footFont;
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    footLines.forEach((l, i) => ctx.fillText(l, base.left, slab.bottom + 6 + i * lineH));
    ctx.restore();
  }
}

// ---- helpers -------------------------------------------------------------------------------

function wrapNotes(ctx: CanvasRenderingContext2D, notes: string[], maxW: number, maxLines: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const n of notes) {
    const next = cur ? `${cur} · ${n}` : n;
    if (!cur || ctx.measureText(next).width <= maxW) cur = next;
    else {
      lines.push(cur);
      cur = n;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(lines.slice(maxLines - 1).join(" · "));
    return head.map((l) => fitTextEllipsis(ctx, l, maxW));
  }
  return lines.map((l) => fitTextEllipsis(ctx, l, maxW));
}


function pointAt(v: Vein, u: number): Pt {
  const L = v.len;
  let i = 1;
  while (i < L.length - 1 && L[i]! < u) i++;
  const span = L[i]! - L[i - 1]! || 1;
  const t = Math.max(0, Math.min(1, (u - L[i - 1]!) / span));
  const a = v.pts[i - 1]!;
  const b = v.pts[i]!;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Rolled oat flake: irregular rounded polygon with bran flecks and a ridge. */
function drawOat(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number, mini: boolean, rnd: () => number): void {
  const n = mini ? 7 : 11;
  const rot = rnd() * Math.PI;
  const pts: Pt[] = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.82 + rnd() * 0.3) * (1 - 0.22 * Math.cos(2 * (a - rot)));
    return { x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr };
  });
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r * 1.1);
  g.addColorStop(0, mixColor(color, "#ffffff", 0.35));
  g.addColorStop(1, mixColor(color, OAT_DARK, 0.55));
  ctx.fillStyle = g;
  ctx.beginPath();
  traceClosedSpline(ctx, pts, 0.4);
  ctx.fill();
  if (!mini) {
    ctx.strokeStyle = withAlpha(OAT_DARK, 0.5);
    ctx.lineWidth = Math.max(0.5, r * 0.05);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(rot) * r * 0.55, y - Math.sin(rot) * r * 0.55);
    ctx.quadraticCurveTo(x + Math.sin(rot) * r * 0.15, y - Math.cos(rot) * r * 0.15, x + Math.cos(rot) * r * 0.55, y + Math.sin(rot) * r * 0.55);
    ctx.strokeStyle = withAlpha(OAT_DARK, 0.35);
    ctx.stroke();
    ctx.fillStyle = withAlpha(OAT_DARK, 0.45);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const fx = x + (rnd() - 0.5) * r * 1.1;
      const fy = y + (rnd() - 0.5) * r * 1.1;
      const fr = Math.max(0.4, r * 0.04);
      ctx.moveTo(fx + fr, fy);
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

type Box = { x: number; y: number; w: number; h: number };

function overlap(a: Box, b: Box): number {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  net: SlimeNetwork,
  pos: Placed[],
  slab: Rect,
  showValues: boolean,
  pal: (i: number) => string,
): void {
  const { ink } = env;
  const nameFont = oddFont(env, cardLabelPx(env, 11), 600);
  const valFont = oddFont(env, cardLabelPx(env, 10) * (env.card?.labelFontPx ? 0.86 : 1));
  const namePx = fontPx(nameFont);
  const valPx = fontPx(valFont);
  const placed: Box[] = [];
  // Card mode keeps only the largest nodes' tags (label budget), largest first.
  const order = net.nodes
    .map((n, i) => i)
    .filter((i) => net.nodes[i]!.side !== "hub" && pos[i]!.r > 0)
    .sort((i, j) => net.nodes[j]!.value - net.nodes[i]!.value || i - j)
    .slice(0, cardLabelBudget(env));
  const circles = net.nodes.map((_, i) => pos[i]!).filter((q) => q.r > 0);
  const fontGrow = namePx / 11;
  const maxW = Math.min(150 * fontGrow, Math.max(40, (slab.right - slab.left) * 0.28));
  ctx.save();
  for (const i of order) {
    const n = net.nodes[i]!;
    const p = pos[i]!;
    ctx.font = nameFont;
    const name = fitTextEllipsis(ctx, n.key, maxW);
    const nameW = ctx.measureText(name).width;
    const val = showValues ? artValueLabel(n.value) : "";
    ctx.font = valFont;
    const valW = val ? ctx.measureText(val).width : 0;
    const swatch = n.side === "b" ? 9 : 0;
    const tw = Math.max(nameW + swatch, valW);
    const th = namePx + (val ? valPx + 2 : 0);
    // Inside the blob when it fits comfortably.
    const inside = p.r > 14 && tw + 8 < p.r * 1.75 && th + 4 < p.r * 1.5;
    let box: Box;
    if (inside) {
      box = { x: p.x - tw / 2 - 3, y: p.y - th / 2 - 2, w: tw + 6, h: th + 4 };
    } else {
      const bw = tw + 10;
      const bh = th + 5;
      const gap = 4;
      const cands: Box[] = [
        { x: p.x - bw / 2, y: p.y + p.r + gap, w: bw, h: bh },
        { x: p.x - bw / 2, y: p.y - p.r - gap - bh, w: bw, h: bh },
        { x: p.x + p.r + gap, y: p.y - bh / 2, w: bw, h: bh },
        { x: p.x - p.r - gap - bw, y: p.y - bh / 2, w: bw, h: bh },
        { x: p.x + p.r * 0.7, y: p.y + p.r * 0.7, w: bw, h: bh },
        { x: p.x - p.r * 0.7 - bw, y: p.y - p.r * 0.7 - bh, w: bw, h: bh },
      ].map((b) => ({
        ...b,
        x: Math.max(slab.left + 2, Math.min(slab.right - 2 - b.w, b.x)),
        y: Math.max(slab.top + 2, Math.min(slab.bottom - 2 - b.h, b.y)),
      }));
      let best = cands[0]!;
      let bestScore = Infinity;
      for (const c of cands) {
        let s = 0;
        for (const q of placed) s += overlap(c, q) * 3;
        for (const q of circles) s += overlap(c, { x: q.x - q.r, y: q.y - q.r, w: q.r * 2, h: q.r * 2 }) * (q === p ? 4 : 1);
        if (s < bestScore - 1e-9) {
          bestScore = s;
          best = c;
        }
      }
      box = best;
      // Pill: dark agar glass so the tag reads on the slab in both themes.
      ctx.globalAlpha = 1;
      ctx.fillStyle = withAlpha(mixColor(AGAR_EDGE, inkShadow(ink), 0.3), 0.72);
      ctx.beginPath();
      traceRoundRect(ctx, box.x, box.y, box.w, box.h, Math.min(6, box.h / 2));
      ctx.fill();
      ctx.strokeStyle = withAlpha(n.side === "b" ? pal(n.colorIndex) : SLIME, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
      // Leader when the pill drifted away from the blob.
      const bx = Math.max(box.x, Math.min(p.x, box.x + box.w));
      const by = Math.max(box.y, Math.min(p.y, box.y + box.h));
      const d = Math.hypot(bx - p.x, by - p.y);
      if (d > p.r + 6) {
        const ux = (bx - p.x) / d;
        const uy = (by - p.y) / d;
        ctx.strokeStyle = withAlpha(SLIME_LIGHT, 0.5);
        ctx.beginPath();
        ctx.moveTo(p.x + ux * p.r, p.y + uy * p.r);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }
    placed.push(box);
    const textColor = inside ? mixColor(SLIME_SHADOW, inkShadow(ink), 0.3) : mixColor(SLIME_LIGHT, inkHighlight(ink), 0.5);
    const cx = box.x + box.w / 2;
    let ty = box.y + (box.h - th) / 2;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.font = nameFont;
    const nx = cx - (nameW + swatch) / 2;
    if (swatch) {
      ctx.fillStyle = pal(n.colorIndex);
      ctx.beginPath();
      ctx.arc(nx + 3.5, ty + namePx / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = textColor;
    ctx.fillText(name, nx + swatch, ty);
    ty += namePx + 2;
    if (val) {
      ctx.font = valFont;
      ctx.textAlign = "center";
      ctx.fillStyle = withAlpha(textColor, 0.85);
      ctx.fillText(val, cx, ty);
    }
  }
  ctx.restore();
}
