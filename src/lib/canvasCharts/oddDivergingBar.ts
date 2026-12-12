// =================================================================
// Loom — Diverging bar chart (left yi / right si from center)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawPositionedLabelsX } from "../chartLooks";
import { inkTint, withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import { chartTypeRamp } from "../chartType";
import {
  basePlot,
  fieldName,
  hitRect,
  oddFont,
  type OddEnv,
} from "./oddShared";

/** Left/right arms from center using yi and si. */
export function drawDivergingBar(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0 || si < 0) return "Diverging bars need a category and two numeric columns";
  const how = env.opts.yAggregate ?? "sum";
  const byCat = new Map<string, { left: number[]; right: number[]; ri: number }>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const k = String(r[xi] ?? "");
    if (!k) continue;
    let cur = byCat.get(k);
    if (!cur) {
      cur = { left: [], right: [], ri: i };
      byCat.set(k, cur);
    }
    const lv = how === "count" ? 1 : toNum(r[yi]);
    const rv = how === "count" ? 1 : toNum(r[si]);
    if (Number.isFinite(lv)) cur.left.push(lv);
    if (Number.isFinite(rv)) cur.right.push(rv);
  }
  const cap = env.opts.topN != null ? Math.max(2, Math.min(40, Math.round(env.opts.topN))) : env.mini ? 8 : 14;
  const ranked = [...byCat.entries()]
    .map(([c, v]) => {
      const left = Math.max(0, agg(v.left, how));
      const right = Math.max(0, agg(v.right, how));
      return { c, left, right, score: left + right, ri: v.ri };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, cap);
  if (!ranked.length) return "No positive values for diverging bars";

  const { mini, ink } = env;
  const leftColor = env.colors[0]!;
  const rightColor = env.colors[1 % env.colors.length]!;
  const base = basePlot(env);
  const pw = base.right - base.left;
  ctx.font = oddFont(env, 10);
  const labelW = mini
    ? 6
    : Math.max(44, Math.min(pw * 0.26, Math.max(...ranked.map((p) => ctx.measureText(p.c).width)) + 12));
  const mid = base.left + pw / 2;
  const arm = Math.max(8, (pw - labelW) / 2);
  const domain = Math.max(...ranked.map((p) => Math.max(p.left, p.right)), 1e-9);
  const ticks = niceTicks(0, domain, 4, true);
  const bandH = (base.bottom - base.top) / ranked.length;
  const barH = Math.max(3, bandH * 0.62);
  const lx = (v: number) => mid - labelW / 2 - (v / (ticks.max || 1)) * arm;
  const rx = (v: number) => mid + labelW / 2 + (v / (ticks.max || 1)) * arm;
  const leftEdge = mid - labelW / 2;
  const rightEdge = mid + labelW / 2;

  if (!mini) {
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.12 : 0.14);
    ctx.lineWidth = 1;
    for (const v of ticks.ticks) {
      const xL = Math.round(lx(v)) + 0.5;
      const xR = Math.round(rx(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(xL, base.top);
      ctx.lineTo(xL, base.bottom);
      ctx.moveTo(xR, base.top);
      ctx.lineTo(xR, base.bottom);
      ctx.stroke();
    }
    drawPositionedLabelsX(
      ctx,
      [
        ...ticks.ticks.map((v) => ({ x: lx(v), label: formatAxisValue(v, ticks.step) })),
        ...ticks.ticks.map((v) => ({ x: rx(v), label: formatAxisValue(v, ticks.step) })),
      ].sort((a, b) => a.x - b.x),
      env.w,
      env.h,
      base,
      env.look,
    );
  }

  const fs = chartTypeRamp(env.opts.axisFontSize).tick;
  ranked.forEach((p, i) => {
    const cy = base.top + (i + 0.5) * bandH;
    const y0 = cy - barH / 2;
    const leftX = lx(p.left);
    const rightX = rx(p.right);
    const leftW = leftEdge - leftX;
    const rightW = rightX - rightEdge;
    ctx.fillStyle = withAlpha(leftColor, env.alpha);
    ctx.fillRect(leftX, y0, leftW, barH);
    ctx.fillStyle = withAlpha(rightColor, env.alpha);
    ctx.fillRect(rightEdge, y0, rightW, barH);
    const hitTip = {
      columns: [fieldName(env, xi), fieldName(env, yi), fieldName(env, si)],
      row: [p.c, formatDataValue(p.left), formatDataValue(p.right)],
    };
    if (leftW > 0.5) hitRect(env, leftX, y0, leftW, barH, [[xi, p.c]], p.ri, hitTip);
    if (rightW > 0.5) hitRect(env, rightEdge, y0, rightW, barH, [[xi, p.c]], p.ri, hitTip);
    if (!mini && bandH >= fs + 2) {
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = oddFont(env, 10);
      ctx.fillText(p.c, mid, cy);
    }
  });

  if (mini) return;
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, yi), fieldName(env, si), env.look);
}
