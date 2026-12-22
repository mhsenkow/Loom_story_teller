// =================================================================
// Loom — Odd chart family: radial bars & chord
// =================================================================

import { fitTextEllipsis } from "../chartLayout";
import { aggregateAxisTitle, formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { categoryIndex, inkTint, withAlpha } from "../chartInk";
import { groupSum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import { addDensityCell, densityValue, type DensityCell } from "./densityCells";
import {
  type OddEnv,
  oddFont,
  hitArc,
  firstRowIndex,
  fieldName,
  basePlot,
  layoutFooter,
  plotAboveFooter,
  dot,
} from "./oddShared";

/** Polar segments whose radius is the aggregated measure per category. */
export function drawRadialBar(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0) return "Choose a category for the wheel";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const entries = sortCategoryEntries(
    groupSum(rows, xi, yi, how).filter(([, v]) => v > 0),
    env.opts.sortOrder,
    ([l]) => l,
    ([, v]) => v,
  ).slice(
    0,
    env.opts.topN != null ? Math.max(3, Math.min(30, Math.round(env.opts.topN))) : 16,
  );
  if (!entries.length) return "Nothing positive to plot on the wheel";
  const { mini, ink } = env;
  const plot = basePlot(env);
  const cx = (plot.left + plot.right) / 2;
  const cy = (plot.top + plot.bottom) / 2;
  ctx.font = oddFont(env, 10);
  const labelRoom = mini ? 0 : Math.min(70, Math.max(30, Math.max(...entries.map(([l]) => ctx.measureText(l).width)) * 0.6 + 12));
  const maxR = Math.max(16, Math.min(plot.right - plot.left, plot.bottom - plot.top) / 2 - labelRoom + (mini ? 0 : env.pad * 0.4));
  const inner = maxR * 0.22;
  const scale = niceTicks(0, Math.max(...entries.map(([, v]) => v)), 3, true);
  const rOf = (v: number) => inner + (v / (scale.max || 1)) * (maxR - inner);
  // Leave a gap at 12 o'clock for the ring labels.
  const gapA = mini ? 0 : 0.35;
  const startA = -Math.PI / 2 + gapA / 2;
  const slice = (Math.PI * 2 - gapA) / entries.length;
  if (!mini) {
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.12 : 0.14);
    ctx.lineWidth = 1;
    for (const v of scale.ticks) {
      if (v <= 0) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, rOf(v), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  entries.forEach(([label, v], i) => {
    const r = rOf(v);
    const a0 = startA + i * slice + slice * 0.06;
    const a1 = startA + (i + 1) * slice - slice * 0.06;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.arc(cx, cy, inner, a1, a0, true);
    ctx.closePath();
    ctx.globalAlpha = Math.max(0.75, env.alpha);
    ctx.fillStyle = env.single;
    ctx.fill();
    ctx.globalAlpha = 1;
    hitArc(env, cx, cy, inner, r, a0, a1, [[xi, label]], firstRowIndex(rows, xi, label), {
      columns: [fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi) || null)],
      row: [label, v],
    });
    if (mini) return;
    const am = (a0 + a1) / 2;
    const lx = cx + Math.cos(am) * (r + 6);
    const ly = cy + Math.sin(am) * (r + 6);
    const right = Math.cos(am) >= 0;
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.text;
    ctx.textAlign = Math.abs(Math.cos(am)) < 0.2 ? "center" : right ? "left" : "right";
    ctx.textBaseline = Math.sin(am) > 0.6 ? "top" : Math.sin(am) < -0.6 ? "bottom" : "middle";
    const room = right ? env.w - 4 - lx : lx - 4;
    const text = env.opts.showDataLabels ? `${label} · ${formatDataValue(v)}` : label;
    ctx.fillText(fitTextEllipsis(ctx, text, Math.max(24, Math.min(room, 140))), lx, ly);
  });
  if (!mini) {
    // Ring values sit in the 12 o'clock gap, haloed so they read over bar ends.
    ctx.font = oddFont(env, 9);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = env.opts.lineJoin ?? "round";
    for (const v of scale.ticks) {
      if (v <= 0) continue;
      const label = formatAxisValue(v, scale.step);
      ctx.strokeStyle = ink.bg;
      ctx.lineWidth = 3;
      ctx.strokeText(label, cx, cy - rOf(v));
      ctx.fillStyle = ink.muted;
      ctx.fillText(label, cx, cy - rOf(v));
    }
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.fillText(fitTextEllipsis(ctx, aggregateAxisTitle(how, fieldName(env, yi) || null), inner * 1.8), cx, cy);
  }
}

/** Ribbons between nodes on a ring; width is flow between two category fields. */
export function drawChord(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0 || ci < 0) return "Chord needs two category columns";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const flowCells = new Map<string, DensityCell>();
  rows.forEach((r, i) => {
    const a = String(r[xi]);
    const b = String(r[ci]);
    if (a !== b) addDensityCell(flowCells, JSON.stringify([a, b]), r[yi], i);
  });
  const flowsM = new Map<string, number>();
  const nodeTotal = new Map<string, number>();
  for (const [key, cell] of flowCells) {
    const value = densityValue(cell, yi < 0 ? "count" : how);
    if (value == null || value <= 0) continue;
    flowsM.set(key, value);
    const [a, b] = JSON.parse(key) as [string, string];
    nodeTotal.set(a, (nodeTotal.get(a) ?? 0) + value);
    nodeTotal.set(b, (nodeTotal.get(b) ?? 0) + value);
  }
  if (!flowsM.size) return "No connections between the two categories";
  const { mini, ink } = env;
  const nodeCap = env.opts.topN != null ? Math.max(2, Math.min(30, Math.round(env.opts.topN))) : 14;
  const nodes = sortCategoryEntries(
    [...nodeTotal.entries()],
    env.opts.sortOrder,
    ([n]) => n,
    ([, v]) => v,
  ).slice(0, nodeCap).map(([n]) => n);
  const idx = new Map(nodes.map((n, i) => [n, i]));
  const targetIdx = categoryIndex(rows, ci);
  const sourceSet = new Set(rows.map((r) => String(r[xi])));
  const nodeColor = (n: string) =>
    targetIdx.has(n) && !sourceSet.has(n) ? env.colors[targetIdx.get(n)! % env.colors.length]! : inkTint(ink, 0.55);
  const flows = [...flowsM.entries()]
    .map(([k, v]) => {
      const [a, b] = JSON.parse(k) as [string, string];
      return { a: a!, b: b!, v };
    })
    .filter((f) => idx.has(f.a) && idx.has(f.b));
  const maxV = Math.max(...flows.map((f) => f.v), 1);
  const maxNode = Math.max(...nodes.map((n) => nodeTotal.get(n)!));
  const footer = layoutFooter(ctx, env, { caption: `Ribbon width = ${aggregateAxisTitle(how, fieldName(env, yi) || null).toLowerCase()} · colored by ${fieldName(env, ci)}` });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const cx = (plot.left + plot.right) / 2;
  const cy = (plot.top + plot.bottom) / 2;
  ctx.font = oddFont(env, 10);
  const labelRoom = mini ? 4 : Math.min(80, Math.max(...nodes.map((n) => ctx.measureText(n).width)) + 12);
  const R = Math.max(14, Math.min(plot.right - plot.left - 2 * labelRoom, plot.bottom - plot.top - 28) / 2);
  const angOf = (i: number) => -Math.PI / 2 + (i / nodes.length) * Math.PI * 2;
  flows.sort((p, q) => p.v - q.v).forEach((f) => {
    const a0 = angOf(idx.get(f.a)!);
    const a1 = angOf(idx.get(f.b)!);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
    ctx.quadraticCurveTo(cx, cy, cx + Math.cos(a1) * R, cy + Math.sin(a1) * R);
    ctx.strokeStyle = withAlpha(env.colors[(targetIdx.get(f.b) ?? 0) % env.colors.length]!, (0.3 + 0.5 * (f.v / maxV)) * env.alpha);
    ctx.lineWidth = 1 + (mini ? 3 : 7) * (f.v / maxV);
    ctx.stroke();
  });
  nodes.forEach((n, i) => {
    const ang = angOf(i);
    const x = cx + Math.cos(ang) * R;
    const y = cy + Math.sin(ang) * R;
    const dotR = (mini ? 2.5 : 3.5) + (mini ? 2 : 4) * Math.sqrt(nodeTotal.get(n)! / maxNode);
    dot(ctx, x, y, dotR, nodeColor(n), 1, ink.bg);
    const col = sourceSet.has(n) ? xi : ci;
    const half = Math.min(Math.PI / nodes.length, Math.max(dotR, 6) / R);
    hitArc(env, cx, cy, Math.max(0, R - dotR), R + dotR, ang - half, ang + half, [[col, n]], firstRowIndex(rows, col, n), {
      columns: [fieldName(env, col), aggregateAxisTitle(how, fieldName(env, yi) || null)],
      row: [n, nodeTotal.get(n)!],
    });
    if (mini) return;
    const right = Math.cos(ang) >= 0;
    const lx = cx + Math.cos(ang) * (R + 12);
    const ly = cy + Math.sin(ang) * (R + 12);
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.text;
    ctx.textAlign = Math.abs(Math.cos(ang)) < 0.2 ? "center" : right ? "left" : "right";
    ctx.textBaseline = Math.sin(ang) > 0.6 ? "top" : Math.sin(ang) < -0.6 ? "bottom" : "middle";
    const room = right ? env.w - 4 - lx : lx - 4;
    const text = env.opts.showDataLabels ? `${n} · ${formatDataValue(nodeTotal.get(n)!)}` : n;
    ctx.fillText(fitTextEllipsis(ctx, text, Math.max(24, Math.min(room, 140))), lx, ly);
  });
  footer.draw(footerTop);
}

