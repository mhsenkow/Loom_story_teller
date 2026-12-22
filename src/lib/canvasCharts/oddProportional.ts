// =================================================================
// Loom — Odd chart family: waffle & isotype
// =================================================================

import { fitTextEllipsis } from "../chartLayout";
import { aggregateAxisTitle, formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawSwatchRow, inkTint, type SwatchEntry } from "../chartInk";
import { groupSum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  type OddEnv,
  oddFont,
  hitRect,
  firstRowIndex,
  fieldName,
  basePlot,
  plotAboveFooter,
  percentLabel,
} from "./oddShared";

/** Ten-by-ten cell grid where each square is one percent of the measure. */
export function drawWaffle(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0) return "Choose a category for the waffle";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  let entries = sortCategoryEntries(
    groupSum(rows, xi, yi, how).filter(([, v]) => v > 0),
    env.opts.sortOrder,
    ([l]) => l,
    ([, v]) => v,
  );
  if (!entries.length) return "Nothing positive to split into 100 cells";
  const { mini, ink } = env;
  const maxCats = env.opts.topN != null
    ? Math.max(3, Math.min(20, Math.round(env.opts.topN)))
    : 8;
  const otherColor = inkTint(ink, 0.4);
  let hasOther = false;
  if (entries.length > maxCats) {
    const rest = entries.slice(maxCats - 1).reduce((s, [, v]) => s + v, 0);
    entries = [...entries.slice(0, maxCats - 1), [`Other (${entries.length - maxCats + 1})`, rest]];
    hasOther = true;
  }
  const total = entries.reduce((s, [, v]) => s + v, 0);
  // Largest-remainder rounding: cells always sum to exactly 100.
  const exact = entries.map(([, v]) => (v / total) * 100);
  const cells = exact.map(Math.floor);
  let left = 100 - cells.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r);
  for (let k = 0; left > 0 && k < order.length; k++, left--) cells[order[k]!.i]! += 1;
  const colorOf = (i: number) => (hasOther && i === entries.length - 1 ? otherColor : env.colors[i % env.colors.length]!);

  const base = basePlot(env);
  const availW = base.right - base.left;
  const availH = base.bottom - base.top;
  const legend: SwatchEntry[] = entries.map(([label, v], i) => ({ label: `${label} · ${percentLabel(v / total)}`, color: colorOf(i) }));
  let size: number;
  let gx: number;
  let gy: number;
  let legendBox: { x: number; y: number; w: number; vertical: boolean } | null = null;
  if (mini || env.opts.legendPosition === "none") {
    size = Math.min(availW, availH);
    gx = base.left + (availW - size) / 2;
    gy = base.top + (availH - size) / 2;
  } else if (availW - availH >= 130) {
    size = Math.min(availH, availW - 150);
    const legW = Math.min(220, availW - size - 20);
    const blockW = size + 20 + legW;
    gx = base.left + (availW - blockW) / 2;
    gy = base.top + (availH - size) / 2;
    legendBox = { x: gx + size + 20, y: gy, w: legW, vertical: true };
  } else {
    const legH = drawSwatchRow(ctx, legend, 0, 0, availW, ink, env.font, { axisFontSize: env.opts.axisFontSize, measureOnly: true, maxRows: 3 });
    size = Math.max(40, Math.min(availW, availH - legH - 10));
    gx = base.left + (availW - size) / 2;
    gy = base.top + Math.max(0, (availH - size - legH - 10) / 2);
    legendBox = { x: base.left, y: gy + size + 10, w: availW, vertical: false };
  }
  const cell = size / 10;
  const inset = Math.max(0.5, cell * 0.07);
  let filled = 0;
  const entryRow = env.opts.hits ? entries.map(([label]) => firstRowIndex(rows, xi, label)) : [];
  cells.forEach((n, ei) => {
    ctx.fillStyle = colorOf(ei);
    ctx.globalAlpha = Math.max(0.75, env.alpha);
    for (let k = 0; k < n && filled < 100; k++, filled++) {
      const cx = filled % 10;
      const cy = Math.floor(filled / 10);
      ctx.fillRect(gx + cx * cell + inset, gy + cy * cell + inset, cell - 2 * inset, cell - 2 * inset);
      const [label, v] = entries[ei]!;
      const isOther = hasOther && ei === entries.length - 1;
      hitRect(
        env,
        gx + cx * cell + inset,
        gy + cy * cell + inset,
        cell - 2 * inset,
        cell - 2 * inset,
        isOther ? [] : [[xi, label]],
        isOther ? undefined : entryRow[ei],
        { columns: [fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi) || null), "share"], row: [label, v, percentLabel(v / total)] },
      );
    }
  });
  ctx.globalAlpha = 1;
  if (legendBox) {
    if (legendBox.vertical) {
      ctx.font = oddFont(env, 10);
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      const lineH = Math.min(18, size / Math.max(1, legend.length));
      legend.forEach((e, i) => {
        const y = legendBox!.y + (i + 0.5) * Math.max(14, lineH);
        ctx.fillStyle = e.color;
        ctx.fillRect(legendBox!.x, y - 4.5, 9, 9);
        ctx.fillStyle = ink.muted;
        ctx.fillText(fitTextEllipsis(ctx, e.label, legendBox!.w - 15), legendBox!.x + 15, y);
      });
    } else {
      drawSwatchRow(ctx, legend, legendBox.x, legendBox.y, legendBox.w, ink, env.font, { axisFontSize: env.opts.axisFontSize, maxRows: 3, align: "center" });
    }
  }
}

/** Repeated icon units per category; footer explains what one icon equals. */
export function drawIsotype(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0) return "Choose a category for the unit chart";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const entries = sortCategoryEntries(
    groupSum(rows, xi, yi, how).filter(([, v]) => v > 0),
    env.opts.sortOrder,
    ([l]) => l,
    ([, v]) => v,
  ).slice(
    0,
    env.opts.topN != null ? Math.max(3, Math.min(20, Math.round(env.opts.topN))) : (env.mini ? 5 : 8),
  );
  if (!entries.length) return "Nothing positive to count in units";
  const { mini, ink } = env;
  const maxV = Math.max(...entries.map(([, v]) => v));
  const { plot, footerTop } = plotAboveFooter(env, mini ? 0 : 14);
  ctx.font = oddFont(env, 10);
  const pw = plot.right - plot.left;
  const labelW = mini ? 0 : Math.max(40, Math.min(pw * 0.3, Math.max(...entries.map(([l]) => ctx.measureText(l).width)) + 10));
  const valueW = mini ? 0 : 44;
  const bandH = (plot.bottom - plot.top) / entries.length;
  const s = Math.max(5, Math.min(16, bandH * 0.62));
  const step = s * 1.3;
  const area = pw - labelW - valueW;
  const maxIcons = Math.max(3, Math.floor(area / step));
  const unit = niceTicks(0, maxV, maxIcons, true).step;
  entries.forEach(([label, v], ei) => {
    const cy = plot.top + (ei + 0.5) * bandH;
    const n = v / unit;
    const full = Math.floor(n);
    const frac = n - full;
    const x0 = plot.left + labelW;
    ctx.fillStyle = env.single;
    ctx.globalAlpha = Math.max(0.75, env.alpha);
    let iconsW = 0;
    for (let i = 0; i <= full && i < maxIcons + 1; i++) {
      const part = i < full ? 1 : frac;
      if (part <= 0.02) break;
      const px = x0 + i * step;
      iconsW = px + s * part - x0;
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, cy - s / 2 - 1, s * part, s + 2);
      ctx.clip();
      ctx.beginPath();
      ctx.arc(px + s / 2, cy, s / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (iconsW > 0) {
      const measure = aggregateAxisTitle(how, fieldName(env, yi) || null);
      hitRect(env, x0, cy - s / 2, iconsW, s, [[xi, label]], firstRowIndex(rows, xi, label), {
        columns: [fieldName(env, xi), measure],
        row: [label, v],
      });
    }
    if (!mini) {
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = ink.muted;
      ctx.textBaseline = "middle";
      ctx.textAlign = "right";
      ctx.fillText(fitTextEllipsis(ctx, label, labelW - 8), x0 - 8, cy);
      ctx.textAlign = "left";
      ctx.fillText(formatDataValue(v), x0 + Math.min(area, Math.ceil(n) * step) + 4, cy);
    }
  });
  if (!mini) {
    // Unit key: one icon = a round amount of the measure.
    const top = footerTop;
    ctx.fillStyle = env.single;
    ctx.beginPath();
    ctx.arc(env.pad * 0.5 + 4 + 5, top + 6, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const measure = aggregateAxisTitle(how, fieldName(env, yi) || null);
    ctx.fillText(fitTextEllipsis(ctx, `= ${formatAxisValue(unit, unit)} · ${measure}`, env.w - env.pad - 24), env.pad * 0.5 + 4 + 14, top + 6);
  }
}

