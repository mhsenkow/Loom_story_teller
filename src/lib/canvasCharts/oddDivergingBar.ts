// =================================================================
// Loom — Diverging bar chart (left yi / right si from center)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { fitTextEllipsis } from "../chartLayout";
import { drawAxisFieldLabels, drawPositionedLabelsX } from "../chartLooks";
import { inkTint, withAlpha } from "../chartInk";
import { formatDeltaLabel } from "../deltaCompare";
import { agg, toNum } from "../oddChartsRec";
import { chartTypeRamp } from "../chartType";
import { sortCategoryEntries } from "./bar";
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
  const rawRanked = [...byCat.entries()]
    .map(([c, v]) => {
      const left = Math.max(0, agg(v.left, how));
      const right = Math.max(0, agg(v.right, how));
      return { c, left, right, score: left + right, ri: v.ri };
    })
    .filter((p) => p.score > 0);
  const ranked = sortCategoryEntries(rawRanked, env.opts.sortOrder, (p) => p.c, (p) => p.score).slice(0, cap);
  if (!ranked.length) return "No positive values for diverging bars";

  const { mini, ink } = env;
  const leftColor = env.colors[0]!;
  const rightColor = env.colors[1 % env.colors.length]!;
  const base = basePlot(env);
  const pw = Math.max(16, base.right - base.left);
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
    // Crisp zero baseline spines flanking the center category gutter.
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.3 : 0.38);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(Math.round(leftEdge) + 0.5, base.top);
    ctx.lineTo(Math.round(leftEdge) + 0.5, base.bottom);
    ctx.moveTo(Math.round(rightEdge) + 0.5, base.top);
    ctx.lineTo(Math.round(rightEdge) + 0.5, base.bottom);
    ctx.stroke();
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
  const every = Math.max(1, Math.ceil((fs + 2) / bandH));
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
    if (mini) return;
    ctx.textBaseline = "middle";
    if (i % every === 0) {
      ctx.fillStyle = ink.text;
      ctx.textAlign = "center";
      ctx.font = oddFont(env, fs);
      ctx.fillText(fitTextEllipsis(ctx, p.c, Math.max(8, labelW - 8)), mid, cy);
    }
    if (env.opts.showDataLabels && barH >= 10) {
      ctx.font = oddFont(env, 9);
      ctx.fillStyle = ink.text;
      const lt = formatDataValue(p.left);
      const rt = formatDataValue(p.right);
      ctx.textAlign = "right";
      if (leftX - ctx.measureText(lt).width - 4 > Math.max(4, base.left - env.pad * 0.4)) {
        ctx.fillText(lt, leftX - 4, cy);
      }
      ctx.textAlign = "left";
      if (rightX + ctx.measureText(rt).width + 4 < env.w - 4) {
        ctx.fillText(rt, rightX + 4, cy);
      }
    }
    const deltaLbl = formatDeltaLabel(p.left, p.right, env.opts.deltaDisplay);
    if (deltaLbl && bandH >= fs * 2 + 6) {
      ctx.font = oddFont(env, 9, 600);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.fillText(fitTextEllipsis(ctx, deltaLbl, Math.max(8, labelW - 8)), mid, cy + (i % every === 0 ? fs * 0.85 : 0));
    }
  });

  if (mini) return;
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, yi), fieldName(env, si), env.look);
}
