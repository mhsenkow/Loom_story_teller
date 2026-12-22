// =================================================================
// Loom — Cross-stitch (art chart)
// =================================================================
// A heatmap / waffle embroidered on aida cloth stretched in a wooden hoop.
//   xi = column category, yi = measure (aggregated; count when -1),
//   ci = optional row category → heatmap (thread shade = value, monotonic);
//   ci < 0 → 10×10 waffle (1 stitch block ≈ 1% of the total, thread = category).
// Every data cell is a block of X stitches (shadow, under leg, top leg, sheen);
// texture comes from `artRandom` so paint is stable across repaints.
// =================================================================
import { mixColor, relativeLuminance, withAlpha, inkHighlight, inkShadow, type SwatchEntry } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { agg, groupSum, toNum } from "../../oddChartsRec";
import { fieldName, hitRect, layoutFooter, oddFont, plotAboveFooter, toTime, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, artValueLabel, hashString } from "./artShared";

// ---- Material base tints (mixed with theme ink / palette at paint time) ----
const CLOTH_CREAM = "#f2ead8";
const CLOTH_CHARCOAL = "#2b2a2e";
const WOOD_LIGHT = "#d8a86a";
const WOOD_DARK = "#8b5a2c";
const WOOD_SHEEN = "#fbe3bb";
const BRASS = "#c9a43a";
const BRASS_DARK = "#6e5414";
const STEEL = "#c9ced6";
const STEEL_DARK = "#6b7079";

const WAFFLE_SIDE = 10;
const MAX_STITCHES = 900;

type Cell = { col: number; row: number; value: number; color: string; match: [number, string][]; rowIndex?: number; summary: { columns: string[]; row: (string | number | null)[] }; label: string };

function fontPx(font: string): number {
  const m = font.match(/(\d+(?:\.\d+)?)px/);
  return m ? Number(m[1]) : 12;
}

function isKey(k: string): boolean {
  return k !== "" && k !== "null" && k !== "undefined";
}

/** Natural order for kept keys: numeric, then time, else the given (weight) order. */
function naturalOrder(keys: string[]): string[] {
  if (keys.length > 1 && keys.every((k) => Number.isFinite(toNum(k)))) return [...keys].sort((a, b) => toNum(a) - toNum(b));
  if (keys.length > 1 && keys.every((k) => Number.isFinite(toTime(k)) && /\d{4}|[-/:]/.test(k))) return [...keys].sort((a, b) => toTime(a) - toTime(b));
  return keys;
}

export function drawCrossStitch(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Cross-stitch needs a category column";
  const how = artAggregate(env, yi);
  const measure = artMeasureTitle(env, yi);
  const xName = fieldName(env, xi, "Column");
  const heat = ci >= 0 && ci !== xi;
  const notes: string[] = [];

  let nCols = WAFFLE_SIDE;
  let nRows = WAFFLE_SIDE;
  let colLabels: string[] = [];
  let rowLabels: string[] = [];
  const cells: Cell[] = [];
  let swatches: SwatchEntry[] = [];
  let ramp: { min: number; max: number; colorAt: (t: number) => string } | null = null;
  let peak: Cell | null = null;

  const cloth = clothColor(env);
  const rampColor = (t: number) => threadRamp(env, cloth, t);

  if (heat) {
    // ---- heatmap: columns × rows, thread shade = aggregated value --------
    const xAll = groupSum(rows, xi, yi, how).filter(([k, v]) => isKey(k) && Number.isFinite(v));
    const cAll = groupSum(rows, ci, yi, how).filter(([k, v]) => isKey(k) && Number.isFinite(v));
    const byWeight = (a: [string, number], b: [string, number]) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0]);
    const xCap = artCap(env, env.mini ? 10 : 12);
    const cCap = Math.min(xCap, env.mini ? 8 : 10);
    colLabels = naturalOrder([...xAll].sort(byWeight).slice(0, xCap).map(([k]) => k));
    rowLabels = naturalOrder([...cAll].sort(byWeight).slice(0, cCap).map(([k]) => k));
    if (!colLabels.length || !rowLabels.length) return "No values to stitch";
    if (xAll.length > colLabels.length) notes.push(`+${xAll.length - colLabels.length} more ${xName} not shown`);
    if (cAll.length > rowLabels.length) notes.push(`+${cAll.length - rowLabels.length} more ${fieldName(env, ci, "rows")} not shown`);
    const colIx = new Map(colLabels.map((k, i) => [k, i]));
    const rowIx = new Map(rowLabels.map((k, i) => [k, i]));
    const buckets = new Map<number, { vals: number[]; ri: number }>();
    rows.forEach((r, ri) => {
      const c = colIx.get(String(r[xi] ?? ""));
      const g = rowIx.get(String(r[ci] ?? ""));
      if (c == null || g == null) return;
      const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
      if (!Number.isFinite(v)) return;
      const key = g * colLabels.length + c;
      const b = buckets.get(key);
      if (b) b.vals.push(v);
      else buckets.set(key, { vals: [v], ri });
    });
    let lo = Infinity;
    let hi = -Infinity;
    const raw: { c: number; g: number; v: number; ri: number }[] = [];
    for (const [key, b] of buckets) {
      const v = agg(b.vals, how);
      if (!Number.isFinite(v)) continue;
      raw.push({ c: key % colLabels.length, g: Math.floor(key / colLabels.length), v, ri: b.ri });
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (!raw.length) return "No numeric values to stitch";
    if (lo < 0) notes.push("Includes negatives: the thread ramp runs from the lowest to the highest value");
    const span = hi - lo;
    nCols = colLabels.length;
    nRows = rowLabels.length;
    const rName = fieldName(env, ci, "Row");
    for (const d of raw) {
      const t = span > 0 ? (d.v - lo) / span : 1;
      const xl = colLabels[d.c]!;
      const rl = rowLabels[d.g]!;
      const cell: Cell = {
        col: d.c,
        row: d.g,
        value: d.v,
        color: rampColor(t),
        match: [[xi, xl], [ci, rl]],
        rowIndex: d.ri,
        summary: { columns: [xName, rName, measure], row: [xl, rl, d.v] },
        label: `${xl} × ${rl}`,
      };
      cells.push(cell);
      if (!peak || d.v > peak.value) peak = cell;
    }
    if (span > 0) ramp = { min: lo, max: hi, colorAt: rampColor };
    else notes.push(`Every cell equals ${artValueLabel(lo)}`);
  } else {
    // ---- waffle: 10×10, one block ≈ 1% of the total ---------------------
    const all = groupSum(rows, xi, yi, how).filter(([k]) => isKey(k));
    const pos = all.filter(([, v]) => Number.isFinite(v) && v > 0);
    if (!pos.length) return all.length ? "Nothing positive to stitch — the waffle shows shares of a positive total" : "No values to stitch";
    const dropped = all.length - pos.length;
    if (dropped > 0) notes.push(`${dropped} ${xName} with zero or negative totals left unstitched`);
    const cap = artCap(env, 8, 1, 12);
    const shown = pos.slice(0, cap);
    const rest = pos.slice(cap);
    const total = pos.reduce((a, [, v]) => a + v, 0);
    const parts: { label: string; value: number; color: string; other: boolean }[] = shown.map(([label, value], i) => ({ label, value, color: env.colors[i % env.colors.length] ?? env.single, other: false }));
    if (rest.length) {
      parts.push({ label: `${rest.length} more`, value: rest.reduce((a, [, v]) => a + v, 0), color: mixColor(cloth, env.ink.muted, 0.55), other: true });
      notes.push(`+${rest.length} more ${xName} grouped as grey stitches`);
    }
    // Largest-remainder allocation of 100 blocks.
    const exact = parts.map((p) => (p.value / total) * 100);
    const counts = exact.map((e) => Math.floor(e));
    let left = 100 - counts.reduce((a, b) => a + b, 0);
    const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; left > 0 && k < order.length; k++, left--) counts[order[k]![1]]! += 1;
    const tiny = parts.filter((_, i) => counts[i] === 0).length;
    if (tiny) notes.push(`${tiny} under 0.5% get no block`);
    let slot = 0;
    parts.forEach((p, i) => {
      const share = p.value / total;
      for (let n = 0; n < counts[i]!; n++, slot++) {
        cells.push({
          col: slot % WAFFLE_SIDE,
          row: Math.floor(slot / WAFFLE_SIDE),
          value: p.value,
          color: p.color,
          match: p.other ? [] : [[xi, p.label]],
          rowIndex: p.other ? undefined : rows.findIndex((r) => String(r[xi] ?? "") === p.label),
          summary: { columns: [xName, measure, "Share"], row: [p.label, p.value, `${(share * 100).toFixed(1)}%`] },
          label: p.label,
        });
      }
    });
    swatches = parts.map((p) => ({ label: `${p.label} ${Math.round((p.value / total) * 100)}%`, color: p.color }));
    notes.unshift(`1 block ≈ 1% of ${measure} (${artValueLabel(total)})`);
  }

  // ---- layout -----------------------------------------------------------
  if (peak && heat) notes.unshift(`Peak: ${peak.label} = ${artValueLabel(peak.value)}`);
  const footer = layoutFooter(ctx, env, { swatches: swatches.length ? swatches : undefined, ramp: ramp ? { ...ramp, title: measure } : undefined, caption: env.mini ? undefined : notes.join(" · ") });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const pw = Math.max(10, plot.right - plot.left);
  const ph = Math.max(10, plot.bottom - plot.top);
  const minDim = Math.min(pw, ph);
  const woodW = Math.max(2.5, Math.min(18, minDim * 0.045));
  const claspH = env.mini ? 0 : woodW * 1.5;
  const cx = plot.left + pw / 2;
  const cy = plot.top + claspH / 2 + ph / 2;
  let ry = Math.max(4, ph / 2 - woodW - claspH / 2 - 2);
  let rx = Math.max(4, Math.min(pw / 2 - woodW - 2, ry * (heat ? 1.75 : 1.25)));
  if (!heat) ry = Math.min(ry, rx * 1.15);
  rx = Math.max(4, rx);
  const inW = rx * 1.38; // inscribed block (0.69 × diameter) stays inside the ellipse
  const inH = ry * 1.38;
  const seed = hashString(`${xi}|${yi}|${ci}|${nCols}x${nRows}|${cells.length}`);
  const rnd = artRandom(seed);

  // Labels (full size heatmap only).
  ctx.font = oddFont(env, 11);
  const fpx = fontPx(ctx.font);
  const showLabels = heat && !env.mini;
  let leftW = 0;
  let topH = 0;
  let rotate = false;
  if (showLabels) {
    leftW = Math.min(inW * 0.3, Math.max(...rowLabels.map((l) => ctx.measureText(l).width)) + 8);
    const prelimCs = Math.min((inW - leftW) / nCols, (inH - fpx - 6) / nRows);
    const colW = Math.max(...colLabels.map((l) => ctx.measureText(l).width));
    rotate = colW > prelimCs - 4;
    topH = rotate ? Math.min(colW, inH * 0.3) * 0.72 + fpx * 0.6 + 6 : fpx + 6;
  }
  const cs = Math.max(1, Math.min((inW - leftW) / nCols, (inH - topH) / nRows));
  const gridW = cs * nCols;
  const gridH = cs * nRows;
  const blockW = leftW + gridW;
  const blockH = topH + gridH;
  const gx = cx - blockW / 2 + leftW;
  const gy = cy - blockH / 2 + topH;
  let k = env.mini ? Math.max(1, Math.min(3, Math.floor(cs / 6))) : Math.max(1, Math.min(4, Math.floor(cs / 11)));
  while (k > 1 && cells.length * k * k > MAX_STITCHES) k--;
  const pitch = cs / k;

  // ---- fabric behind the hoop (loose, slightly rotated) ------------------
  const shadow = inkShadow(env.ink);
  const light = inkHighlight(env.ink);
  drawLooseFabric(ctx, env, cx, cy, rx + woodW * 2.4, ry + woodW * 2.4, cloth, plot, rnd);

  // ---- taut cloth inside the hoop -----------------------------------------
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();
  const g = ctx.createRadialGradient(cx - rx * 0.25, cy - ry * 0.3, 1, cx, cy, Math.max(rx, ry) * 1.1);
  g.addColorStop(0, mixColor(cloth, light, 0.12));
  g.addColorStop(1, mixColor(cloth, shadow, 0.1));
  ctx.fillStyle = g;
  ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
  drawWeave(ctx, env, cx, cy, rx, ry, gx, gy, Math.max(env.mini ? 4 : 3, pitch), cloth);

  // Faint pattern grid (backstitched guide lines every data cell) for heatmaps.
  if (!env.mini) {
    ctx.strokeStyle = withAlpha(mixColor(cloth, shadow, 0.5), 0.18);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= nCols; c++) {
      ctx.moveTo(gx + c * cs, gy);
      ctx.lineTo(gx + c * cs, gy + gridH);
    }
    for (let r = 0; r <= nRows; r++) {
      ctx.moveTo(gx, gy + r * cs);
      ctx.lineTo(gx + gridW, gy + r * cs);
    }
    ctx.stroke();
  }

  // ---- stitches ----------------------------------------------------------------
  const alpha = Math.max(0.12, Math.min(1, env.alpha));
  stitchAll(ctx, env, cells.map((c) => ({ x: gx + c.col * cs, y: gy + c.row * cs, color: c.color })), cs, k, shadow, light, alpha, rnd);
  ctx.globalAlpha = 1;

  // Data labels on stitched cells.
  if (!env.mini && env.opts.showDataLabels && heat && cs >= fpx * 1.6) {
    ctx.font = oddFont(env, 10, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const cell of cells) {
      const txt = fitTextEllipsis(ctx, artValueLabel(cell.value), cs - 4);
      ctx.fillStyle = relativeLuminance(cell.color) > 0.4 ? CLOTH_CHARCOAL : CLOTH_CREAM;
      ctx.fillText(txt, gx + cell.col * cs + cs / 2, gy + cell.row * cs + cs / 2);
    }
  }

  // Axis labels embroidered in the cloth margin.
  if (showLabels) {
    ctx.font = oddFont(env, 11);
    ctx.fillStyle = env.ink.text;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    rowLabels.forEach((l, r) => ctx.fillText(fitTextEllipsis(ctx, l, leftW - 6), gx - 6, gy + r * cs + cs / 2));
    colLabels.forEach((l, c) => {
      const tx = gx + c * cs + cs / 2;
      if (rotate) {
        ctx.save();
        ctx.translate(tx, gy - 5);
        ctx.rotate(-Math.PI / 4);
        ctx.textAlign = "left";
        ctx.fillText(fitTextEllipsis(ctx, l, Math.max(12, (topH - fpx * 0.6) / 0.72)), 0, 0);
        ctx.restore();
      } else {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(fitTextEllipsis(ctx, l, cs - 2), tx, gy - 4);
      }
    });
  }

  // Inner rim shadow where the cloth meets the hoop.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = withAlpha(shadow, 0.12 - i * 0.03);
    ctx.lineWidth = woodW * (0.6 + i * 0.7);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // ---- wooden hoop ---------------------------------------------------------------
  drawHoop(ctx, env, cx, cy, rx, ry, woodW, shadow, rnd);

  // ---- loose thread + needle leaving the last stitched block (bottom-right edge) -----
  const tail = cells.reduce<Cell | undefined>((best, c) => (!best || c.row > best.row || (c.row === best.row && c.col > best.col) ? c : best), undefined);
  if (tail) drawLooseThread(ctx, env, gx + (tail.col + 1) * cs - cs * 0.15, gy + (tail.row + 1) * cs - cs * 0.15, cx, cy, rx, ry, woodW, (peak ?? tail).color, shadow, light, plot, alpha, rnd);

  // ---- hits (one per data block) ---------------------------------------------------
  for (const cell of cells) {
    if (!cell.match.length) continue;
    hitRect(env, gx + cell.col * cs, gy + cell.row * cs, cs, cs, cell.match, cell.rowIndex != null && cell.rowIndex >= 0 ? cell.rowIndex : undefined, cell.summary);
  }

  if (footer.height) footer.draw(footerTop);
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

function clothColor(env: OddEnv): string {
  return env.ink.light ? mixColor(env.ink.bg, CLOTH_CREAM, 0.75) : mixColor(env.ink.bg, CLOTH_CHARCOAL, 0.7);
}

/** Monotonic thread ramp: faint tint of the palette color → full thread → deepest contrast with the cloth. */
function threadRamp(env: OddEnv, cloth: string, t: number): string {
  const u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const base = env.single;
  if (u < 0.7) return mixColor(cloth, base, 0.28 + (u / 0.7) * 0.72);
  return mixColor(base, env.ink.text, ((u - 0.7) / 0.3) * 0.42);
}

function drawLooseFabric(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  cloth: string,
  plot: { left: number; top: number; right: number; bottom: number },
  rnd: () => number,
): void {
  const shadow = inkShadow(env.ink);
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left - 2, plot.top - 2, plot.right - plot.left + 4, plot.bottom - plot.top + 4);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-0.035);
  const fill = mixColor(cloth, shadow, 0.07);
  ctx.fillStyle = withAlpha(shadow, 0.12);
  ctx.fillRect(-hw + 3, -hh + 5, hw * 2, hh * 2);
  ctx.fillStyle = fill;
  ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
  // Gentle folds radiating from the hoop.
  const folds = env.mini ? 0 : 6;
  for (let i = 0; i < folds; i++) {
    const a = (i / folds) * Math.PI * 2 + rnd() * 0.5;
    ctx.strokeStyle = withAlpha(shadow, 0.035 + rnd() * 0.03);
    ctx.lineWidth = 3 + rnd() * 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * hw * 0.8, Math.sin(a) * hh * 0.8);
    ctx.quadraticCurveTo(Math.cos(a + 0.04) * hw * 0.9, Math.sin(a + 0.04) * hh * 0.9, Math.cos(a + 0.02) * hw * 0.98, Math.sin(a + 0.02) * hh * 0.98);
    ctx.stroke();
  }
  // Frayed edges.
  if (!env.mini) {
    ctx.strokeStyle = withAlpha(mixColor(cloth, shadow, 0.25), 0.7);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = -hw; x < hw; x += 3 + rnd() * 3) {
      ctx.moveTo(x, -hh);
      ctx.lineTo(x + (rnd() - 0.5) * 2, -hh - 2 - rnd() * 4);
      ctx.moveTo(x, hh);
      ctx.lineTo(x + (rnd() - 0.5) * 2, hh + 2 + rnd() * 4);
    }
    for (let y = -hh; y < hh; y += 3 + rnd() * 3) {
      ctx.moveTo(-hw, y);
      ctx.lineTo(-hw - 2 - rnd() * 4, y + (rnd() - 0.5) * 2);
      ctx.moveTo(hw, y);
      ctx.lineTo(hw + 2 + rnd() * 4, y + (rnd() - 0.5) * 2);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Aida weave: thread bundles between holes, holes on the stitch pitch (aligned with the grid). */
function drawWeave(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  gx: number,
  gy: number,
  pitch: number,
  cloth: string,
): void {
  const shadow = inkShadow(env.ink);
  const light = inkHighlight(env.ink);
  const x0 = gx - Math.ceil((gx - (cx - rx)) / pitch) * pitch;
  const y0 = gy - Math.ceil((gy - (cy - ry)) / pitch) * pitch;
  const x1 = cx + rx;
  const y1 = cy + ry;
  // Thread bundles (between hole rows): light ridges.
  ctx.strokeStyle = withAlpha(mixColor(cloth, light, 0.5), env.ink.light ? (env.mini ? 0.18 : 0.28) : 0.1);
  ctx.lineWidth = Math.max(0.5, pitch * 0.35);
  ctx.beginPath();
  for (let x = x0 + pitch / 2; x < x1; x += pitch) {
    ctx.moveTo(x, cy - ry);
    ctx.lineTo(x, y1);
  }
  for (let y = y0 + pitch / 2; y < y1; y += pitch) {
    ctx.moveTo(cx - rx, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();
  if (env.mini || pitch < 4) return;
  // Holes at every grid intersection (dashed rows keep this to one stroke per row).
  const hole = Math.max(1, pitch * 0.2);
  ctx.strokeStyle = withAlpha(mixColor(cloth, shadow, 0.55), env.ink.light ? 0.38 : 0.3);
  // Dark cloth: smaller holes so the lattice stays quiet.
  ctx.lineWidth = env.ink.light ? hole : Math.max(1, hole * 0.75);
  ctx.setLineDash([hole, pitch - hole]);
  ctx.lineDashOffset = hole / 2;
  ctx.beginPath();
  for (let y = y0; y < y1; y += pitch) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

/** Leg endpoints for one data block: k×k X stitches → [under "/", top "\\"] × (x0,y0,x1,y1). */
function blockLegs(x: number, y: number, cs: number, k: number, rnd: () => number): number[] {
  const p = cs / k;
  const inset = p * 0.14;
  const e = p - inset * 2;
  const jitter = () => (rnd() - 0.5) * p * 0.06;
  const legs: number[] = [];
  for (let j = 0; j < k; j++) {
    for (let i = 0; i < k; i++) {
      const sx = x + i * p + inset;
      const sy = y + j * p + inset;
      legs.push(sx + jitter(), sy + e + jitter(), sx + e + jitter(), sy + jitter());
      legs.push(sx + jitter(), sy + jitter(), sx + e + jitter(), sy + e + jitter());
    }
  }
  return legs;
}

/**
 * All stitches in four passes: one shadow stroke for every block, per-block
 * under / top legs (thread colour), one sheen stroke for every block.
 */
function stitchAll(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  blocks: { x: number; y: number; color: string }[],
  cs: number,
  k: number,
  shadow: string,
  light: string,
  alpha: number,
  rnd: () => number,
): void {
  const p = cs / k;
  const lw = Math.max(0.8, p * (env.mini ? 0.4 : 0.34));
  const legs = blocks.map((b) => blockLegs(b.x, b.y, cs, k, rnd));
  // Butt caps on the bulk passes (round caps are several times slower to rasterize).
  ctx.lineCap = "butt";
  ctx.globalAlpha = alpha;
  // Shadow cast on the cloth.
  const off = Math.max(0.4, lw * 0.35);
  ctx.strokeStyle = withAlpha(shadow, 0.3);
  ctx.lineWidth = lw * 1.1;
  ctx.beginPath();
  for (const L of legs) {
    for (let n = 0; n < L.length; n += 4) {
      ctx.moveTo(L[n]! + off, L[n + 1]! + off * 1.4);
      ctx.lineTo(L[n + 2]! + off, L[n + 3]! + off * 1.4);
    }
  }
  ctx.stroke();
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  blocks.forEach((b, bi) => {
    const L = legs[bi]!;
    const vary = (rnd() - 0.5) * 0.08;
    // Under legs sit beneath the top threads, so read a touch darker.
    ctx.strokeStyle = mixColor(b.color, shadow, 0.2 + vary);
    ctx.beginPath();
    for (let n = 0; n < L.length; n += 8) {
      ctx.moveTo(L[n]!, L[n + 1]!);
      ctx.lineTo(L[n + 2]!, L[n + 3]!);
    }
    ctx.stroke();
    ctx.strokeStyle = vary > 0 ? mixColor(b.color, light, vary) : mixColor(b.color, shadow, -vary);
    ctx.beginPath();
    for (let n = 4; n < L.length; n += 8) {
      ctx.moveTo(L[n]!, L[n + 1]!);
      ctx.lineTo(L[n + 2]!, L[n + 3]!);
    }
    ctx.stroke();
  });
  if (env.mini || p < 5) return;
  // Thread sheen along the middle of each top leg.
  ctx.lineCap = "butt";
  ctx.strokeStyle = withAlpha(light, env.ink.light ? 0.4 : 0.3);
  ctx.lineWidth = Math.max(0.5, lw * 0.28);
  const o = lw * 0.18;
  ctx.beginPath();
  for (const L of legs) {
    for (let n = 4; n < L.length; n += 8) {
      const ax = L[n]!, ay = L[n + 1]!, bx = L[n + 2]!, by = L[n + 3]!;
      ctx.moveTo(ax + (bx - ax) * 0.28 + o, ay + (by - ay) * 0.28 - o);
      ctx.lineTo(ax + (bx - ax) * 0.62 + o, ay + (by - ay) * 0.62 - o);
    }
  }
  ctx.stroke();
}

function drawHoop(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  woodW: number,
  shadow: string,
  rnd: () => number,
): void {
  const wood = mixColor(WOOD_LIGHT, env.colors[0] ?? WOOD_LIGHT, 0.08);
  const woodDeep = env.ink.light ? WOOD_DARK : mixColor(WOOD_DARK, shadow, 0.2);
  const ox = rx + woodW / 2;
  const oy = ry + woodW / 2;
  // Drop shadow.
  ctx.strokeStyle = withAlpha(shadow, env.ink.light ? 0.22 : 0.45);
  ctx.lineWidth = woodW * 1.1;
  ctx.beginPath();
  ctx.ellipse(cx + woodW * 0.25, cy + woodW * 0.45, ox, oy, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Outer hoop body.
  const gr = ctx.createLinearGradient(cx, cy - oy - woodW, cx, cy + oy + woodW);
  gr.addColorStop(0, mixColor(wood, WOOD_SHEEN, 0.25));
  gr.addColorStop(0.5, wood);
  gr.addColorStop(1, woodDeep);
  ctx.strokeStyle = gr;
  ctx.lineWidth = woodW;
  ctx.beginPath();
  ctx.ellipse(cx, cy, ox, oy, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Inner hoop edge peeking inside.
  ctx.strokeStyle = withAlpha(woodDeep, 0.65);
  ctx.lineWidth = Math.max(0.8, woodW * 0.14);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + woodW * 0.08, ry + woodW * 0.08, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Wood grain.
  if (!env.mini) {
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 14; i++) {
      const f = 0.15 + rnd() * 0.7;
      const a0 = rnd() * Math.PI * 2;
      const a1 = a0 + 0.3 + rnd() * 1.1;
      ctx.strokeStyle = withAlpha(woodDeep, 0.25 + rnd() * 0.25);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx + woodW * f, ry + woodW * f, 0, a0, a1);
      ctx.stroke();
    }
  }
  // Lacquer highlight (upper left).
  ctx.strokeStyle = withAlpha(WOOD_SHEEN, env.mini ? 0.35 : 0.5);
  ctx.lineWidth = Math.max(0.6, woodW * 0.18);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + woodW * 0.68, ry + woodW * 0.68, 0, Math.PI * 1.05, Math.PI * 1.45);
  ctx.stroke();
  // Brass tension clasp at the top.
  if (env.mini) return;
  const bw = woodW * 1.7;
  const bh = woodW * 1.5;
  const by = cy - oy - woodW / 2 - bh * 0.55;
  const bg = ctx.createLinearGradient(cx - bw, by, cx + bw, by);
  bg.addColorStop(0, BRASS_DARK);
  bg.addColorStop(0.45, mixColor(BRASS, WOOD_SHEEN, 0.35));
  bg.addColorStop(1, BRASS_DARK);
  ctx.fillStyle = bg;
  ctx.fillRect(cx - bw - woodW * 0.15, by, bw, bh);
  ctx.fillRect(cx + woodW * 0.15, by, bw, bh);
  ctx.strokeStyle = withAlpha(BRASS_DARK, 0.8);
  ctx.lineWidth = 0.8;
  ctx.strokeRect(cx - bw - woodW * 0.15, by, bw, bh);
  ctx.strokeRect(cx + woodW * 0.15, by, bw, bh);
  // Screw through both tabs.
  const sy = by + bh * 0.45;
  ctx.fillStyle = BRASS;
  ctx.fillRect(cx - bw * 1.45, sy - woodW * 0.22, bw * 2.9, woodW * 0.44);
  ctx.strokeStyle = withAlpha(BRASS_DARK, 0.7);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const tx = cx - bw * 1.4 + i * bw * 0.25;
    ctx.moveTo(tx, sy - woodW * 0.22);
    ctx.lineTo(tx + woodW * 0.12, sy + woodW * 0.22);
  }
  ctx.stroke();
  ctx.fillStyle = mixColor(BRASS, WOOD_SHEEN, 0.2);
  ctx.beginPath();
  ctx.arc(cx + bw * 1.5, sy, woodW * 0.42, 0, Math.PI * 2);
  ctx.fill();
}

function drawLooseThread(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  sx: number,
  sy: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  woodW: number,
  color: string,
  shadow: string,
  light: string,
  plot: { left: number; top: number; right: number; bottom: number },
  alpha: number,
  rnd: () => number,
): void {
  const a = 0.55 + rnd() * 0.35; // lower right
  const clampX = (v: number) => Math.max(plot.left + 4, Math.min(plot.right - 4, v));
  const clampY = (v: number) => Math.max(plot.top + 4, Math.min(plot.bottom - 4, v));
  const ex = clampX(cx + (rx + woodW * 2.2) * Math.cos(a));
  const ey = clampY(cy + (ry + woodW * 1.2) * Math.sin(a));
  const c1x = clampX(sx + Math.max(rx * 0.08, (ex - sx) * 0.5));
  const c1y = clampY(sy + (ey - sy) * 0.15);
  const c2x = clampX(ex - (ex - sx) * 0.15);
  const c2y = clampY(ey - Math.max(4, (ey - sy) * 0.6));
  const lw = env.mini ? 1 : Math.max(1.2, woodW * 0.18);
  ctx.lineCap = "round";
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = withAlpha(shadow, 0.3);
  ctx.lineWidth = lw * 1.3;
  ctx.beginPath();
  ctx.moveTo(sx + 1, sy + 2);
  ctx.bezierCurveTo(c1x + 1, c1y + 2, c2x + 1, c2y + 2, ex + 1, ey + 2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (env.mini) return;
  ctx.strokeStyle = withAlpha(light, 0.35);
  ctx.lineWidth = lw * 0.35;
  ctx.beginPath();
  ctx.moveTo(sx, sy - lw * 0.2);
  ctx.bezierCurveTo(c1x, c1y - lw * 0.2, c2x, c2y - lw * 0.2, ex, ey - lw * 0.2);
  ctx.stroke();
  // Needle continuing along the thread's final tangent.
  let dx = ex - c2x;
  let dy = ey - c2y;
  const dl = Math.hypot(dx, dy) || 1;
  dx /= dl;
  dy /= dl;
  const len = Math.max(18, woodW * 3.2);
  const nx = clampX(ex + dx * len);
  const ny = clampY(ey + dy * len);
  ctx.strokeStyle = withAlpha(shadow, 0.35);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(ex - dx * 4 + 1, ey - dy * 4 + 2);
  ctx.lineTo(nx + 1, ny + 2);
  ctx.stroke();
  const ng = ctx.createLinearGradient(ex, ey, nx, ny);
  ng.addColorStop(0, STEEL_DARK);
  ng.addColorStop(0.5, STEEL);
  ng.addColorStop(1, STEEL_DARK);
  ctx.strokeStyle = ng;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ex - dx * 4, ey - dy * 4);
  ctx.lineTo(nx, ny);
  ctx.stroke();
  // Eye of the needle.
  ctx.strokeStyle = STEEL_DARK;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(ex - dx * 1.5, ey - dy * 1.5, 2.2, 0.8, Math.atan2(dy, dx), 0, Math.PI * 2);
  ctx.stroke();
}

/** Exposed for tests: the thread ramp is monotonic in contrast against the cloth. */
export const __crossStitchInternals = { threadRamp, clothColor };
