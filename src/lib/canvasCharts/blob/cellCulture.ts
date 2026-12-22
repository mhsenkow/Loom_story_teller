// =================================================================
// Loom — Petri dish (blob chart)
// =================================================================
// Cells growing on nutrient agar, seen from above through a glass dish.
// Each X category is one cell whose membrane encloses an AREA proportional
// to the aggregated measure (wobblyBlob keeps polygon area = π r² exactly).
// Cells are packed by the seeded force layout; cells sharing a Color group
// pull together into colonies with a shared halo in the agar. The nucleus
// area shows the Size field (mean per cell) on one shared scale, so nuclei
// compare across cells. Organelles, membrane lighting, agar grain and the
// glass rim reflections are procedural and seeded (artRandom) — never
// Math.random — so repaints are identical.
//
// Encoding: xi = cell, yi = measure (count when -1), ci = colony,
// si = nucleus measure. Top N caps cells (default 40); dropped cells and
// zero / negative ones are named in the footer. A scale bar circle shows
// how much value one unit of area holds.
// =================================================================
import { dodgeLabels, inkHighlight, inkShadow, inkTint, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum, toNum } from "../../oddChartsRec";
import { fieldName, hitCircle, hitRect, layoutFooter, oddFont, plotAboveFooter, type OddEnv } from "../oddShared";
import {
  artAggregate,
  artCap,
  artMeasureTitle,
  artRandom,
  artValueLabel,
  blobCategoryItems,
  drawArtLegend,
  forceLayout,
  hashString,
  traceClosedSpline,
  wobblyBlob,
  type BlobItem,
  type Poly,
  fontPx,
} from "./blobShared";

// ---- Material constants (procedural tints mixed with palette / ink) --------
const AGAR = "#e9d49a";
const AGAR_DEEP = "#b8893f";
const GLASS = "#d8ecf0";
const GLINT = "#ffffff";
const NUCLEUS_STAIN = "#3b2a6b";
const ORGANELLE = "#5a2a1c";

/** Fraction of cell area the reference (20th-percentile) nucleus fills. */
const NUCLEUS_FILL = 0.4;
/** Hard cap on nucleus area / cell area; larger ones are clipped and flagged. */
const NUCLEUS_MAX = 0.6;
/** Nucleus area share when no Size field is bound (decorative, constant). */
const NUCLEUS_DEFAULT = 0.14;
/** Collision radius multiplier so wobbly membranes do not overlap. */
const COLLIDE = 1.07;

export interface CultureCell {
  item: BlobItem;
  x: number;
  y: number;
  /** Area-equivalent radius: π r² = unitArea · value. */
  r: number;
  poly: Poly;
}

export interface CultureLayout {
  cells: CultureCell[];
  /** px² of membrane area per unit of value. */
  unitArea: number;
  cx: number;
  cy: number;
  /** Radius available to cells (inside the agar). */
  rc: number;
}

// Small memo: force layout is the costly part (O(n²) × iterations).
const MEMO = new Map<string, { x: number; y: number; r: number }[]>();
const MEMO_MAX = 24;

/**
 * Area-true packing of cells inside a circle of radius `rc` at (cx, cy).
 * Exported for tests: every cell's polygon area equals unitArea · value.
 */
export function cellCultureLayout(items: BlobItem[], cx: number, cy: number, rc: number, mini: boolean, grouped: boolean): CultureLayout {
  const n = items.length;
  if (!n || !(rc > 0)) return { cells: [], unitArea: 0, cx, cy, rc };
  const total = items.reduce((a, d) => a + d.value, 0);
  // Target fill: ~56% of the dish floor (random-size circle packing tops out near 65%).
  const fill = n === 1 ? 0.42 : n < 4 ? 0.46 : 0.56;
  const unit0 = (fill * Math.PI * rc * rc) / total;
  const r0 = items.map((d) => Math.sqrt((d.value * unit0) / Math.PI));
  const key = [n, Math.round(rc), mini ? 1 : 0, grouped ? 1 : 0, hashString(items.map((d) => `${d.label}\u0001${d.value}\u0001${d.group ?? ""}`).join("\u0002"))].join("|");
  let placed = MEMO.get(key);
  if (!placed) {
    const nodes = items.map((d, i) => ({ r: r0[i]! * COLLIDE, group: grouped ? d.group : null }));
    const pos = forceLayout(nodes, {
      cx: 0,
      cy: 0,
      seed: `petri:${n}`,
      iterations: n > 80 ? 160 : n > 40 ? 220 : 300,
      padding: mini ? 0.5 : 1.5,
      groupStrength: grouped ? 0.12 : 0.01,
      centerStrength: 0.045,
    });
    // Recenter on an approximate minimal enclosing circle (Bădoiu–Clarkson
    // steps toward the farthest cell edge), then scale uniformly to the dish.
    let mx = 0;
    let my = 0;
    pos.forEach((p) => {
      mx += p.x / n;
      my += p.y / n;
    });
    const far = () => {
      let best = 0;
      let bi = 0;
      pos.forEach((p, i) => {
        const d = Math.hypot(p.x - mx, p.y - my) + r0[i]! * COLLIDE;
        if (d > best) [best, bi] = [d, i];
      });
      return { d: best, i: bi };
    };
    for (let k = 1; k <= 60; k++) {
      const f = far();
      const p = pos[f.i]!;
      const dd = Math.max(1e-9, Math.hypot(p.x - mx, p.y - my));
      // Point on the far circle's outer edge, as seen from the current center.
      const ex = p.x + ((p.x - mx) / dd) * r0[f.i]! * COLLIDE;
      const ey = p.y + ((p.y - my) / dd) * r0[f.i]! * COLLIDE;
      mx += (ex - mx) / (k + 1);
      my += (ey - my) / (k + 1);
    }
    const enc = far().d;
    // Grow sparse layouts a little to use the dish, never past 1.6× (tiny n stays modest).
    const s = Math.min(n >= 3 ? 1.6 : 1, rc / Math.max(1e-9, enc));
    placed = pos.map((p, i) => ({ x: (p.x - mx) * s, y: (p.y - my) * s, r: r0[i]! * s }));
    if (MEMO.size >= MEMO_MAX) MEMO.delete(MEMO.keys().next().value as string);
    MEMO.set(key, placed);
  }
  const s0 = placed.length && r0[0]! > 0 ? placed[0]!.r / r0[0]! : 1;
  const unitArea = unit0 * s0 * s0;
  const cells: CultureCell[] = items.map((item, i) => {
    const p = placed![i]!;
    const x = cx + p.x;
    const y = cy + p.y;
    const pts = mini ? 18 : Math.max(24, Math.min(64, Math.round(p.r * 1.1)));
    const poly = wobblyBlob(x, y, p.r, `cell:${item.label}`, { points: pts, wobble: 0.075, harmonics: 3 });
    return { item, x, y, r: p.r, poly };
  });
  return { cells, unitArea, cx, cy, rc };
}

export function drawCellCulture(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  si: number,
): string | void {
  if (xi < 0) return "Petri dish needs a category column";
  const cField = ci === xi ? -1 : ci;
  const sField = si === xi ? -1 : si;
  const how = artAggregate(env, yi);
  const all = groupSum(rows, xi, yi, how).filter(([k]) => k !== "null" && k !== "undefined" && k !== "");
  const positive = all.filter(([, v]) => Number.isFinite(v) && v > 0);
  const nonPositive = all.length - positive.length;
  if (!positive.length) {
    return all.length ? "Nothing to culture: every cell value is zero or negative" : "Nothing to culture: no category values";
  }
  const cap = artCap(env, env.mini ? 24 : 40, 2, 80);
  const items = blobCategoryItems(rows, env, xi, yi, cField, cap);
  if (!items.length) return "Nothing to culture: no positive values";
  const hidden = positive.length - items.length;
  const { ink, mini } = env;
  const alpha = Math.max(0, Math.min(1, env.alpha));
  const measure = artMeasureTitle(env, yi);
  const xName = fieldName(env, xi) || "category";
  const sName = sField >= 0 ? fieldName(env, sField) : "";

  // ---- Nucleus measure: mean Size per cell -----------------------------------
  const sMean = new Map<string, number>();
  if (sField >= 0) {
    const acc = new Map<string, [number, number]>();
    for (const r of rows) {
      const v = toNum(r[sField]);
      if (!Number.isFinite(v)) continue;
      const k = String(r[xi] ?? "");
      const a = acc.get(k);
      if (a) {
        a[0] += v;
        a[1]++;
      } else acc.set(k, [v, 1]);
    }
    for (const [k, [s, c]] of acc) sMean.set(k, s / c);
  }

  // ---- Footer + notes ----------------------------------------------------------
  const notes: string[] = [];
  if (hidden > 0) {
    const names = positive.slice(items.length, items.length + 3).map(([k]) => k);
    notes.push(`${hidden} more cells not shown (Top ${cap}: ${names.join(", ")}${hidden > 3 ? ", …" : ""})`);
  }
  if (nonPositive > 0) notes.push(`${nonPositive} zero/negative ${nonPositive === 1 ? "cell" : "cells"} not grown`);

  const legendOn = !mini && env.opts.legendPosition !== "none";
  const fs = mini ? 0 : fontPx(oddFont(env, 11), 13);
  // Rough footer pass to size the plot; final caption gets the nucleus notes.
  const captionBase = `Cell area ∝ ${measure} per ${xName}${sField >= 0 ? ` · nucleus area ∝ mean ${sName}` : ""}`;
  // Reserve the full two caption lines (badge keys / nucleus notes are added later).
  const footerProbe = layoutFooter(ctx, env, { caption: [captionBase, ...notes, "wwwwwwww ".repeat(60)].join(" · ") });
  const { plot } = plotAboveFooter(env, footerProbe.height);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);

  // ---- Dish geometry -------------------------------------------------------------
  const showValues = env.opts.showDataLabels !== false;
  const dish = (bottom: number) => {
    const h = Math.max(1, bottom - plot.top);
    const R = Math.max(6, Math.min(h, pw) / 2 - (mini ? 1 : 4));
    const cx = (plot.left + plot.right) / 2;
    const cy = (plot.top + bottom) / 2;
    const rim = Math.max(mini ? 1.5 : 3, R * 0.045);
    const Ra = R - rim;
    return { R, cx, cy, rim, Ra, layout: cellCultureLayout(items, cx, cy, Ra * 0.95, mini, cField >= 0) };
  };
  let D = dish(plot.bottom);
  // Narrow plots have no side room for leader tags: shrink the dish and keep a
  // numbered key grid under it so every small cell stays identifiable.
  let keyRect: KeyRect | null = null;
  if (!mini && D.cx - D.R - plot.left - 16 < 48 && plot.right - (D.cx + D.R) - 16 < 48) {
    ctx.save();
    const nOut = D.layout.cells.filter((c) => !labelFitsInside(ctx, env, c, fs, showValues)).length;
    ctx.restore();
    if (nOut > 0) {
      const colW = 120;
      const cols = Math.max(1, Math.floor(pw / colW));
      const rowH = fs + 4;
      const rowsN = Math.min(Math.ceil(nOut / cols), Math.max(1, Math.floor((ph * 0.4) / rowH)));
      const kh = rowsN * rowH + 6;
      D = dish(plot.bottom - kh);
      keyRect = { left: plot.left, top: plot.bottom - kh + 6, width: pw, cols, rows: rowsN, rowH };
    }
  }
  const { R, cx, cy, rim, Ra, layout } = D;
  const cells = layout.cells;

  // Nucleus scale: one shared px²-per-unit so nuclei compare across cells.
  const nuc = nucleusScale(cells, sField >= 0 ? sMean : null);
  if (nuc.clipped > 0) notes.push(`${nuc.clipped} ${nuc.clipped === 1 ? "nucleus" : "nuclei"} clipped at ${Math.round(NUCLEUS_MAX * 100)}% of cell`);
  if (nuc.missing > 0) notes.push(`${nuc.missing} ${nuc.missing === 1 ? "cell has" : "cells have"} no positive ${sName || "nucleus"} value (no nucleus)`);

  // ---- Table shadow + glass dish + agar --------------------------------------------
  const shadow = inkShadow(ink);
  const hi = inkHighlight(ink);
  ctx.save();
  if (!mini) {
    ctx.shadowColor = withAlpha(shadow, ink.light ? 0.28 : 0.6);
    ctx.shadowBlur = R * 0.08;
    ctx.shadowOffsetX = R * 0.02;
    ctx.shadowOffsetY = R * 0.04;
  }
  const glassBase = mixColor(GLASS, ink.bg, ink.light ? 0.3 : 0.72);
  const glassGrad = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
  glassGrad.addColorStop(0, mixColor(glassBase, hi, 0.4));
  glassGrad.addColorStop(0.9, glassBase);
  glassGrad.addColorStop(1, mixColor(glassBase, shadow, 0.25));
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const agar = mixColor(AGAR, ink.bg, ink.light ? 0.18 : 0.62);
  const agarGrad = ctx.createRadialGradient(cx - Ra * 0.2, cy - Ra * 0.25, Ra * 0.05, cx, cy, Ra);
  agarGrad.addColorStop(0, mixColor(agar, hi, 0.28));
  agarGrad.addColorStop(0.78, agar);
  agarGrad.addColorStop(1, mixColor(agar, ink.light ? AGAR_DEEP : mixColor(AGAR_DEEP, ink.bg, 0.55), 0.45));
  ctx.fillStyle = agarGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, Ra, 0, Math.PI * 2);
  ctx.fill();

  if (!mini) drawAgarTexture(ctx, cx, cy, Ra, agar, ink.light);

  // ---- Colony halos: diffusion zones in the agar around each colony ------------------
  if (!mini) {
    for (const c of cells) {
      const col = cellColor(env, c.item);
      const g = ctx.createRadialGradient(c.x, c.y, c.r * 0.6, c.x, c.y, c.r * 1.7);
      g.addColorStop(0, withAlpha(col, 0.32 * Math.max(0.2, alpha)));
      g.addColorStop(1, withAlpha(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r * 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- Cells (largest first, so small ones sit on top) ----------------------------------
  const summaryCols = [fieldName(env, xi), measure, ...(cField >= 0 ? [fieldName(env, cField)] : []), ...(sField >= 0 ? [`Mean of ${sName}`] : [])];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!;
    const col = cellColor(env, c.item);
    const nr = nuc.radius[i]!;
    if (mini) drawCellMini(ctx, c, col, nr, alpha, shadow);
    else drawCellFull(ctx, c, col, nr, nuc.clippedAt[i]!, alpha, shadow, hi);
    const sv = sMean.get(c.item.label);
    hitCircle(env, c.x, c.y, c.r, [[xi, c.item.label]], c.item.rowIndex, {
      columns: summaryCols,
      row: [c.item.label, c.item.value, ...(cField >= 0 ? [c.item.group] : []), ...(sField >= 0 ? [sv != null && Number.isFinite(sv) ? sv : null] : [])],
    });
  }

  // ---- Glass rim + lid reflections ------------------------------------------------------
  drawGlassRim(ctx, cx, cy, R, Ra, rim, glassBase, shadow, mini, ink.light);

  if (mini) return;

  // ---- Labels: inside roomy cells, leader tags for the rest -------------------------------
  drawLabels(ctx, env, cells, { cx, cy, R, plot, fs, showValues, xi, yi, cField, notes, keyRect });

  // ---- Scale bar (microscope style) -------------------------------------------------------
  if (legendOn) drawScaleBar(ctx, env, layout.unitArea, items, plot, fs, measure, cx, R);
  drawArtLegend(ctx, env, rows, cField, "top-right");

  const footer = layoutFooter(ctx, env, { caption: [captionBase, ...notes].join(" · ") });
  footer.draw(env.h - 6 - footer.height);
}

// ---- helpers -----------------------------------------------------------------------

function cellColor(env: OddEnv, item: BlobItem): string {
  const pal = env.colors.length ? env.colors : [env.single];
  return pal[item.colorIndex % pal.length] ?? env.single;
}

function nucleusScale(
  cells: CultureCell[],
  sMean: Map<string, number> | null,
): { radius: number[]; clippedAt: boolean[]; clipped: number; missing: number } {
  const radius: number[] = [];
  const clippedAt: boolean[] = [];
  if (!sMean) {
    for (const c of cells) {
      radius.push(c.r * Math.sqrt(NUCLEUS_DEFAULT));
      clippedAt.push(false);
    }
    return { radius, clippedAt, clipped: 0, missing: 0 };
  }
  // px² per Size unit: the 20th-percentile cell's nucleus fills NUCLEUS_FILL of it,
  // so ≥80% of nuclei fit under 40%; the rest clip at NUCLEUS_MAX and are flagged.
  const ratios: number[] = [];
  for (const c of cells) {
    const s = sMean.get(c.item.label);
    if (s != null && s > 0 && Number.isFinite(s)) ratios.push((Math.PI * c.r * c.r) / s);
  }
  ratios.sort((a, b) => a - b);
  const k = ratios.length ? NUCLEUS_FILL * ratios[Math.floor(0.2 * (ratios.length - 1))]! : 0;
  let clipped = 0;
  let missing = 0;
  for (const c of cells) {
    const s = sMean.get(c.item.label);
    if (!(s != null && s > 0 && Number.isFinite(s)) || !(k > 0)) {
      radius.push(0);
      clippedAt.push(false);
      missing++;
      continue;
    }
    const cellA = Math.PI * c.r * c.r;
    let a = k * s;
    const clip = a > NUCLEUS_MAX * cellA;
    if (clip) {
      a = NUCLEUS_MAX * cellA;
      clipped++;
    }
    radius.push(Math.sqrt(a / Math.PI));
    clippedAt.push(clip);
  }
  return { radius, clippedAt, clipped, missing };
}

function tracePoly(ctx: CanvasRenderingContext2D, poly: Poly): void {
  ctx.moveTo(poly[0]!.x, poly[0]!.y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]!.x, poly[i]!.y);
  ctx.closePath();
}

function nucleusCenter(c: CultureCell, nr: number): { x: number; y: number } {
  const rng = artRandom(`nucpos:${c.item.label}`);
  const a = rng() * Math.PI * 2;
  const d = Math.max(0, c.r * 0.82 - nr) * 0.45 * rng();
  return { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d };
}

function drawCellMini(ctx: CanvasRenderingContext2D, c: CultureCell, col: string, nr: number, alpha: number, shadow: string): void {
  ctx.globalAlpha = Math.max(0.12, alpha);
  ctx.fillStyle = col;
  ctx.beginPath();
  tracePoly(ctx, c.poly);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = withAlpha(mixColor(col, shadow, 0.45), 0.9);
  ctx.lineWidth = 0.8;
  ctx.stroke();
  if (nr > 0.6) {
    const p = nucleusCenter(c, nr);
    ctx.fillStyle = withAlpha(mixColor(NUCLEUS_STAIN, col, 0.3), 0.8);
    ctx.beginPath();
    ctx.arc(p.x, p.y, nr, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCellFull(
  ctx: CanvasRenderingContext2D,
  c: CultureCell,
  col: string,
  nr: number,
  nucClipped: boolean,
  alpha: number,
  shadow: string,
  hi: string,
): void {
  const { x, y, r, poly } = c;
  const rng = artRandom(`organelles:${c.item.label}`);
  const path = () => {
    ctx.beginPath();
    traceClosedSpline(ctx, poly, 0.5);
  };
  // Contact shadow on the agar.
  ctx.save();
  ctx.translate(r * 0.05, r * 0.08);
  ctx.fillStyle = withAlpha(shadow, 0.16 * Math.max(0.3, alpha));
  path();
  ctx.fill();
  ctx.restore();

  // Cytoplasm: translucent, lit from the upper left.
  const cyto = ctx.createRadialGradient(x - r * 0.32, y - r * 0.36, r * 0.08, x, y, r * 1.08);
  cyto.addColorStop(0, mixColor(col, hi, 0.55));
  cyto.addColorStop(0.55, mixColor(col, hi, 0.12));
  cyto.addColorStop(1, mixColor(col, shadow, 0.3));
  ctx.globalAlpha = Math.max(0.1, alpha * 0.85);
  ctx.fillStyle = cyto;
  path();
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.save();
  path();
  ctx.clip();
  // Ectoplasm: clear gel band just inside the membrane.
  ctx.strokeStyle = withAlpha(mixColor(col, hi, 0.6), 0.3 * Math.max(0.3, alpha));
  ctx.lineWidth = Math.max(2, r * 0.22);
  path();
  ctx.stroke();
  // Organelles: mitochondria (dark rods), vesicles (light rings), granules.
  if (r > 5) {
    const nOrg = Math.max(4, Math.min(70, Math.round((r * r) / 28)));
    const orgDark = withAlpha(mixColor(ORGANELLE, col, 0.45), 0.42 * Math.max(0.35, alpha));
    const orgLight = withAlpha(mixColor(col, hi, 0.75), 0.55 * Math.max(0.35, alpha));
    for (let k = 0; k < nOrg; k++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * r * 0.86;
      const ox = x + Math.cos(a) * d;
      const oy = y + Math.sin(a) * d;
      const kind = rng();
      const sz = Math.max(0.7, r * (0.025 + rng() * 0.035));
      if (kind < 0.42) {
        ctx.fillStyle = orgDark;
        ctx.beginPath();
        ctx.ellipse(ox, oy, sz * 2.1, sz * 0.8, rng() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind < 0.7) {
        ctx.strokeStyle = orgLight;
        ctx.lineWidth = Math.max(0.6, sz * 0.45);
        ctx.beginPath();
        ctx.arc(ox, oy, sz * 1.2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = orgDark;
        ctx.beginPath();
        ctx.arc(ox, oy, sz * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // Nucleus with chromatin, nucleolus and envelope; ER folds around it.
  if (nr > 0.8) {
    const p = nucleusCenter(c, nr);
    if (r > 14) {
      ctx.strokeStyle = withAlpha(mixColor(col, shadow, 0.35), 0.28 * Math.max(0.35, alpha));
      ctx.lineWidth = Math.max(0.6, r * 0.012);
      for (let k = 0; k < 3; k++) {
        const rr = nr * (1.25 + k * 0.22);
        const a0 = rng() * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, a0, a0 + 1.4 + rng() * 1.6);
        ctx.stroke();
      }
    }
    const npoly = wobblyBlob(p.x, p.y, nr, `nucleus:${c.item.label}`, { points: 28, wobble: 0.05, harmonics: 2 });
    const stain = mixColor(NUCLEUS_STAIN, col, 0.28);
    const ng = ctx.createRadialGradient(p.x - nr * 0.3, p.y - nr * 0.35, nr * 0.05, p.x, p.y, nr * 1.05);
    ng.addColorStop(0, mixColor(stain, hi, 0.35));
    ng.addColorStop(1, mixColor(stain, shadow, 0.25));
    ctx.globalAlpha = Math.min(1, 0.25 + alpha * 0.75);
    ctx.fillStyle = ng;
    ctx.beginPath();
    traceClosedSpline(ctx, npoly, 0.5);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (nr > 4) {
      ctx.fillStyle = withAlpha(mixColor(stain, shadow, 0.5), 0.45);
      const nChrom = Math.min(24, Math.round(nr * 1.2));
      for (let k = 0; k < nChrom; k++) {
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(rng()) * nr * 0.78;
        ctx.beginPath();
        ctx.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, Math.max(0.5, nr * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = withAlpha(mixColor(stain, shadow, 0.65), 0.85);
      ctx.beginPath();
      ctx.arc(p.x + nr * 0.18, p.y + nr * 0.12, nr * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = withAlpha(mixColor(stain, shadow, 0.4), 0.8);
    ctx.lineWidth = Math.max(0.7, nr * 0.07);
    if (nucClipped) ctx.setLineDash([Math.max(2, nr * 0.2), Math.max(1.5, nr * 0.12)]);
    ctx.beginPath();
    traceClosedSpline(ctx, npoly, 0.5);
    ctx.stroke();
    if (nucClipped) ctx.setLineDash([]);
  }

  // Membrane: dark outer lipid line + a lit inner edge + specular glint.
  ctx.strokeStyle = withAlpha(mixColor(col, shadow, 0.5), 0.9);
  ctx.lineWidth = Math.max(1, r * 0.035);
  path();
  ctx.stroke();
  ctx.save();
  ctx.translate(-Math.max(0.5, r * 0.012), -Math.max(0.5, r * 0.015));
  ctx.strokeStyle = withAlpha(mixColor(col, hi, 0.7), 0.45);
  ctx.lineWidth = Math.max(0.6, r * 0.014);
  path();
  ctx.stroke();
  ctx.restore();
  if (r > 7) {
    ctx.strokeStyle = withAlpha(GLINT, 0.45);
    ctx.lineWidth = Math.max(0.8, r * 0.05);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(x - r * 0.05, y - r * 0.05, r * 0.68, Math.PI * 1.08, Math.PI * 1.38);
    ctx.stroke();
    ctx.lineCap = "butt";
  }
}

function drawAgarTexture(ctx: CanvasRenderingContext2D, cx: number, cy: number, Ra: number, agar: string, light: boolean): void {
  const rng = artRandom("petri-agar");
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, Ra, 0, Math.PI * 2);
  ctx.clip();
  // Pour ripples: faint concentric rings from when the agar set.
  ctx.lineWidth = 1;
  for (let k = 0; k < 7; k++) {
    const rr = Ra * (0.2 + 0.75 * rng());
    ctx.strokeStyle = withAlpha(mixColor(agar, AGAR_DEEP, 0.6), 0.06);
    ctx.beginPath();
    ctx.arc(cx + (rng() - 0.5) * Ra * 0.1, cy + (rng() - 0.5) * Ra * 0.1, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Grain: seeded speckles (dark particles + light bubbles).
  const nSpeck = Math.min(520, Math.round((Ra * Ra) / 140));
  const dark = withAlpha(mixColor(agar, AGAR_DEEP, 0.85), light ? 0.32 : 0.35);
  const bright = withAlpha(GLINT, light ? 0.4 : 0.14);
  for (let k = 0; k < nSpeck; k++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * Ra;
    const s = 0.4 + rng() * 1.1;
    ctx.fillStyle = rng() < 0.7 ? dark : bright;
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, s);
  }
  // Meniscus: agar climbs the glass wall and darkens at the edge.
  const men = ctx.createRadialGradient(cx, cy, Ra * 0.88, cx, cy, Ra);
  const menCol = light ? AGAR_DEEP : mixColor(agar, AGAR_DEEP, 0.35);
  men.addColorStop(0, withAlpha(menCol, 0));
  men.addColorStop(1, withAlpha(menCol, light ? 0.3 : 0.28));
  ctx.fillStyle = men;
  ctx.fillRect(cx - Ra, cy - Ra, Ra * 2, Ra * 2);
  ctx.restore();
}

function drawGlassRim(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  Ra: number,
  rim: number,
  glass: string,
  shadow: string,
  mini: boolean,
  light: boolean,
): void {
  // Rim wall.
  ctx.strokeStyle = withAlpha(mixColor(glass, shadow, 0.35), 0.75);
  ctx.lineWidth = rim;
  ctx.beginPath();
  ctx.arc(cx, cy, Ra + rim / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = withAlpha(mixColor(glass, shadow, 0.6), 0.8);
  ctx.lineWidth = Math.max(0.6, rim * 0.18);
  ctx.beginPath();
  ctx.arc(cx, cy, R - 0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, Ra, 0, Math.PI * 2);
  ctx.stroke();
  if (mini) return;
  // Lid: a second glass edge slightly offset (the dish is covered).
  ctx.strokeStyle = withAlpha(GLINT, light ? 0.55 : 0.22);
  ctx.lineWidth = Math.max(0.8, rim * 0.22);
  ctx.beginPath();
  ctx.arc(cx + R * 0.012, cy - R * 0.018, R * 0.985, 0, Math.PI * 2);
  ctx.stroke();
  // Reflections: a long soft arc upper-left, a short sharp one lower-right, a window glint.
  ctx.lineCap = "round";
  ctx.strokeStyle = withAlpha(GLINT, light ? 0.6 : 0.3);
  ctx.lineWidth = Math.max(1.5, R * 0.022);
  ctx.beginPath();
  ctx.arc(cx, cy, R - rim * 0.5, Math.PI * 1.02, Math.PI * 1.42);
  ctx.stroke();
  ctx.strokeStyle = withAlpha(GLINT, light ? 0.35 : 0.18);
  ctx.lineWidth = Math.max(1, R * 0.01);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.9, Math.PI * 1.08, Math.PI * 1.3);
  ctx.stroke();
  ctx.strokeStyle = withAlpha(GLINT, light ? 0.45 : 0.22);
  ctx.lineWidth = Math.max(1, R * 0.014);
  ctx.beginPath();
  ctx.arc(cx, cy, R - rim * 0.5, Math.PI * 0.12, Math.PI * 0.3);
  ctx.stroke();
  ctx.lineCap = "butt";
  // Window glint: soft spot of light on the lid.
  const gx = cx - R * 0.52;
  const gy = cy - R * 0.58;
  const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, R * 0.16);
  gg.addColorStop(0, withAlpha(GLINT, light ? 0.32 : 0.12));
  gg.addColorStop(1, withAlpha(GLINT, 0));
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.arc(gx, gy, R * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

type LabelCtx = {
  cx: number;
  cy: number;
  R: number;
  plot: { left: number; top: number; right: number; bottom: number };
  fs: number;
  showValues: boolean;
  xi: number;
  yi: number;
  cField: number;
  notes: string[];
  keyRect: KeyRect | null;
};

type KeyRect = { left: number; top: number; width: number; cols: number; rows: number; rowH: number };

/** Whether a cell is roomy enough for its name (and value) inside the membrane. */
function labelFitsInside(ctx: CanvasRenderingContext2D, env: OddEnv, c: CultureCell, fs: number, showValues: boolean): boolean {
  ctx.font = oddFont(env, 11, 600);
  const nameW = ctx.measureText(c.item.label).width;
  const lines = showValues ? 2 : 1;
  return !(c.r < fs * 1.1 || c.r * 1.85 < Math.min(nameW, fs * 3.2) || lines * (fs + 2) > c.r * 1.5);
}

function drawLabels(ctx: CanvasRenderingContext2D, env: OddEnv, cells: CultureCell[], L: LabelCtx): void {
  const { ink } = env;
  const { fs, showValues } = L;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const outside: CultureCell[] = [];
  for (const c of cells) {
    if (!labelFitsInside(ctx, env, c, fs, showValues)) {
      outside.push(c);
      continue;
    }
    ctx.font = oddFont(env, 11, 600);
    const name = c.item.label;
    const maxW = c.r * 1.85;
    const val = showValues ? artValueLabel(c.item.value) : "";
    const lines = val ? 2 : 1;
    const txt = fitTextEllipsis(ctx, name, maxW);
    const y0 = c.y + c.r * 0.42 - ((lines - 1) * (fs + 2)) / 2;
    // Haloed text (no opaque pill) so nuclei and organelles stay visible beneath.
    ctx.lineJoin = "round";
    ctx.strokeStyle = withAlpha(ink.bg, 0.82);
    ctx.lineWidth = 3.2;
    ctx.strokeText(txt, c.x, y0);
    ctx.fillStyle = ink.text;
    ctx.fillText(txt, c.x, y0);
    if (val) {
      ctx.font = oddFont(env, 10);
      ctx.strokeText(val, c.x, y0 + fs + 2);
      ctx.fillStyle = ink.text;
      ctx.fillText(val, c.x, y0 + fs + 2);
    }
  }
  if (!outside.length) {
    ctx.restore();
    return;
  }
  // Leader tags left / right of the dish.
  const leftRoom = L.cx - L.R - L.plot.left - 16;
  const rightRoom = L.plot.right - (L.cx + L.R) - 16;
  const rowH = fs + 4;
  const lo = L.plot.top + rowH / 2;
  const hiY = L.plot.bottom - rowH / 2;
  const maxRows = Math.max(1, Math.floor((hiY - lo) / rowH) + 1);
  const badges: { c: CultureCell; n: number }[] = [];
  const sides: { dir: 1 | -1; room: number; cells: CultureCell[] }[] = [
    { dir: -1, room: leftRoom, cells: [] },
    { dir: 1, room: rightRoom, cells: [] },
  ];
  for (const c of outside) {
    const prefer = c.x >= L.cx ? 1 : 0;
    const s = sides[prefer]!.room >= 48 ? sides[prefer]! : sides[1 - prefer]!;
    if (s.room >= 48 && s.cells.length < maxRows) s.cells.push(c);
    else badges.push({ c, n: 0 });
  }
  ctx.font = oddFont(env, 10);
  for (const s of sides) {
    if (!s.cells.length) continue;
    const ys = dodgeLabels(s.cells.map((c) => c.y), rowH, lo, hiY);
    const tx = L.cx + s.dir * (L.R + 12);
    ctx.textAlign = s.dir > 0 ? "left" : "right";
    s.cells.forEach((c, i) => {
      const ty = ys[i]!;
      const ex = c.x + s.dir * c.r * 0.9;
      ctx.strokeStyle = withAlpha(inkTint(ink, 0.55), 0.75);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ex, c.y);
      ctx.lineTo(L.cx + s.dir * (L.R + 4), ty);
      ctx.lineTo(tx - s.dir * 2, ty);
      ctx.stroke();
      ctx.fillStyle = cellColor(env, c.item);
      ctx.beginPath();
      ctx.arc(ex, c.y, 1.6, 0, Math.PI * 2);
      ctx.fill();
      const val = showValues ? ` · ${artValueLabel(c.item.value)}` : "";
      const txt = fitTextEllipsis(ctx, `${c.item.label}${val}`, s.room - 4);
      ctx.fillStyle = ink.text;
      ctx.fillText(txt, tx, ty);
      const w = ctx.measureText(txt).width;
      hitRect(env, s.dir > 0 ? tx : tx - w, ty - rowH / 2, w, rowH, [[L.xi, c.item.label]], c.item.rowIndex, {
        columns: [fieldName(env, L.xi), artMeasureTitle(env, L.yi)],
        row: [c.item.label, c.item.value],
      });
    });
  }
  // No room for tags: numbered badges on the cells + a key in the footer.
  if (badges.length) {
    ctx.textAlign = "center";
    ctx.font = oddFont(env, 9, 700);
    const key: string[] = [];
    badges.forEach((b, i) => {
      b.n = i + 1;
      const t = String(b.n);
      const br = Math.max(fs * 0.55, ctx.measureText(t).width / 2 + 3);
      ctx.fillStyle = withAlpha(ink.bg, 0.88);
      ctx.strokeStyle = withAlpha(inkTint(ink, 0.5), 0.9);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(b.c.x, b.c.y, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ink.text;
      ctx.fillText(t, b.c.x, b.c.y + 0.5);
      key.push(`${b.n} ${b.c.item.label}${showValues ? ` (${artValueLabel(b.c.item.value)})` : ""}`);
    });
    const K = L.keyRect;
    let listed = 0;
    if (K) {
      // Numbered key grid under the dish (column-major).
      ctx.textAlign = "left";
      ctx.font = oddFont(env, 10);
      const colW = K.width / K.cols;
      const slots = K.cols * K.rows;
      const shown = key.length > slots ? slots - 1 : key.length;
      for (let i = 0; i < shown; i++) {
        const col = Math.floor(i / K.rows);
        const row = i % K.rows;
        ctx.fillStyle = ink.text;
        ctx.fillText(fitTextEllipsis(ctx, key[i]!, colW - 8), K.left + col * colW + 4, K.top + row * K.rowH + K.rowH / 2);
      }
      if (shown < key.length) {
        const col = Math.floor(shown / K.rows);
        ctx.fillStyle = ink.muted;
        ctx.fillText(`+${key.length - shown} more (see footer)`, K.left + col * colW + 4, K.top + (shown % K.rows) * K.rowH + K.rowH / 2);
      }
      listed = shown;
    }
    if (listed < key.length) L.notes.push(`Key: ${key.slice(listed).join(", ")}`);
  }
  ctx.restore();
}

function niceRef(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

function drawScaleBar(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  unitArea: number,
  items: BlobItem[],
  plot: { left: number; top: number; right: number; bottom: number },
  fs: number,
  measure: string,
  cx: number,
  R: number,
): void {
  if (!(unitArea > 0)) return;
  const vals = items.map((d) => d.value).sort((a, b) => a - b);
  let ref = niceRef(vals[Math.floor((vals.length - 1) / 2)]!);
  let r = Math.sqrt((ref * unitArea) / Math.PI);
  // Keep the reference circle a readable size.
  while (r > Math.min(40, R * 0.2) && ref > 1e-12) {
    ref = niceRef(ref / 2.2);
    r = Math.sqrt((ref * unitArea) / Math.PI);
  }
  if (!(r >= 2) || !Number.isFinite(r)) return;
  const { ink } = env;
  ctx.save();
  ctx.font = oddFont(env, 10);
  const label = `= ${artValueLabel(ref)}`;
  const sub = fitTextEllipsis(ctx, measure, Math.max(40, cx - R - plot.left - 12));
  const x0 = plot.left + 6;
  const by = plot.bottom - 6;
  const ccx = x0 + r;
  const ccy = by - fs - 6 - r;
  // Reference cell outline + microscope bar (length = its diameter).
  ctx.fillStyle = withAlpha(inkTint(ink, 0.35), 0.18);
  ctx.strokeStyle = withAlpha(inkTint(ink, 0.7), 0.9);
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.arc(ccx, ccy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = ink.text;
  ctx.fillRect(x0, by - fs - 1, r * 2, 2.5);
  ctx.fillRect(x0, by - fs - 4, 1.2, 8);
  ctx.fillRect(x0 + r * 2 - 1.2, by - fs - 4, 1.2, 8);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x0 + r * 2 + 6, ccy - fs * 0.35);
  ctx.fillStyle = ink.muted;
  ctx.fillText(sub, x0 + r * 2 + 6, ccy + fs * 0.65);
  ctx.textBaseline = "alphabetic";
  ctx.fillText("area scale", x0, by);
  ctx.restore();
}
