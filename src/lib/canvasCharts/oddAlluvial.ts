// =================================================================
// Loom — Alluvial (two-stage flow, sankey-like)
// =================================================================
import { formatDataValue } from "../chartAxes";
import { fitTextEllipsis } from "../chartLayout";
import { withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import {
  basePlot,
  fieldName,
  hitRect,
  oddFont,
  type OddEnv,
} from "./oddShared";

/** Two-column flow: xi → colorField (ci), weighted by yi when present. */
export function drawAlluvial(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0 || ci < 0) return "Alluvial needs source and target category columns";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const flowVals = new Map<string, number[]>();
  for (const r of rows) {
    const src = String(r[xi] ?? "");
    const tgt = String(r[ci] ?? "");
    if (!src || !tgt || src === "null" || tgt === "null") continue;
    const raw = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
    if (!Number.isFinite(raw)) continue;
    const key = `${src}\0${tgt}`;
    const list = flowVals.get(key) ?? [];
    list.push(Math.abs(raw));
    flowVals.set(key, list);
  }
  const flows = new Map<string, number>();
  const sourceTotals = new Map<string, number>();
  const targetTotals = new Map<string, number>();
  for (const [key, vals] of flowVals) {
    const val = agg(vals, how);
    if (!(val > 0)) continue;
    flows.set(key, val);
    const [src, tgt] = key.split("\0") as [string, string];
    sourceTotals.set(src, (sourceTotals.get(src) ?? 0) + val);
    targetTotals.set(tgt, (targetTotals.get(tgt) ?? 0) + val);
  }
  const cap = env.mini ? 8 : 14;
  const sources = [...sourceTotals.keys()].sort((a, b) => sourceTotals.get(b)! - sourceTotals.get(a)!).slice(0, cap);
  const targets = [...targetTotals.keys()].sort((a, b) => targetTotals.get(b)! - targetTotals.get(a)!).slice(0, cap);
  if (!sources.length || !targets.length) return "No flows between categories";
  const srcSet = new Set(sources);
  const tgtSet = new Set(targets);
  const shown = [...flows.entries()].filter(([k]) => {
    const [s, t] = k.split("\0");
    return srcSet.has(s!) && tgtSet.has(t!);
  });
  const srcShown = new Map<string, number>();
  const tgtShown = new Map<string, number>();
  for (const [k, v] of shown) {
    const [s, t] = k.split("\0");
    srcShown.set(s!, (srcShown.get(s!) ?? 0) + v);
    tgtShown.set(t!, (tgtShown.get(t!) ?? 0) + v);
  }
  const grand = [...srcShown.values()].reduce((a, b) => a + b, 0) || 1;
  const { mini } = env;
  const plot = basePlot(env);
  const nodeW = mini ? 6 : 10;
  ctx.font = oddFont(env, 10);
  const gutterL = mini ? 4 : Math.min((plot.right - plot.left) * 0.22, Math.max(...sources.map((s) => ctx.measureText(s).width)) + 8);
  const gutterR = mini ? 4 : Math.min((plot.right - plot.left) * 0.22, Math.max(...targets.map((t) => ctx.measureText(t).width)) + 8);
  const leftX = plot.left + gutterL;
  const rightX = plot.right - gutterR - nodeW;
  const top = plot.top;
  const plotH = Math.max(24, plot.bottom - plot.top);
  const gap = Math.min(5, plotH * 0.02);

  const layout = (keys: string[], totals: Map<string, number>) => {
    const gaps = gap * Math.max(0, keys.length - 1);
    const scale = (plotH - gaps) / grand;
    const out = new Map<string, { y: number; h: number }>();
    let cursor = top;
    for (const k of keys) {
      const nh = Math.max(2, (totals.get(k) ?? 0) * scale);
      out.set(k, { y: cursor, h: nh });
      cursor += nh + gap;
    }
    return { out, scale };
  };
  const { out: sourceY, scale: srcScale } = layout(sources, srcShown);
  const { out: targetY, scale: tgtScale } = layout(targets, tgtShown);
  const srcOffsets = new Map<string, number>();
  const tgtOffsets = new Map<string, number>();
  const srcColor = (s: string) => env.colors[sources.indexOf(s) % env.colors.length]!;

  for (const [key, val] of shown.sort((a, b) => b[1] - a[1])) {
    const [src, tgt] = key.split("\0");
    const sRect = sourceY.get(src!);
    const tRect = targetY.get(tgt!);
    if (!sRect || !tRect) continue;
    const sOff = srcOffsets.get(src!) ?? 0;
    const tOff = tgtOffsets.get(tgt!) ?? 0;
    const bandH = Math.max(1, val * srcScale);
    const bandHT = Math.max(1, val * tgtScale);
    const sy1 = sRect.y + sOff;
    const sy2 = sy1 + bandH;
    const ty1 = tRect.y + tOff;
    const ty2 = ty1 + bandHT;
    const mx = (leftX + nodeW + rightX) / 2;
    ctx.fillStyle = withAlpha(srcColor(src!), Math.min(0.55, env.alpha));
    ctx.beginPath();
    ctx.moveTo(leftX + nodeW, sy1);
    ctx.bezierCurveTo(mx, sy1, mx, ty1, rightX, ty1);
    ctx.lineTo(rightX, ty2);
    ctx.bezierCurveTo(mx, ty2, mx, sy2, leftX + nodeW, sy2);
    ctx.closePath();
    ctx.fill();
    srcOffsets.set(src!, sOff + bandH);
    tgtOffsets.set(tgt!, tOff + bandHT);
  }

  for (const s of sources) {
    const r = sourceY.get(s)!;
    ctx.fillStyle = srcColor(s);
    ctx.fillRect(leftX, r.y, nodeW, r.h);
    hitRect(env, leftX, r.y, nodeW, Math.max(4, r.h), [[xi, s]], undefined, {
      columns: [fieldName(env, xi), "Total"],
      row: [s, formatDataValue(srcShown.get(s) ?? 0)],
    });
    if (!mini) {
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(fitTextEllipsis(ctx, s, gutterL - 6), leftX - 4, r.y + r.h / 2);
    }
  }
  for (const t of targets) {
    const r = targetY.get(t)!;
    ctx.fillStyle = withAlpha(env.ink.muted, 0.55);
    ctx.fillRect(rightX, r.y, nodeW, r.h);
    hitRect(env, rightX, r.y, nodeW, Math.max(4, r.h), [[ci, t]], undefined, {
      columns: [fieldName(env, ci), "Total"],
      row: [t, formatDataValue(tgtShown.get(t) ?? 0)],
    });
    if (!mini) {
      ctx.fillStyle = env.ink.muted;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitTextEllipsis(ctx, t, gutterR - 6), rightX + nodeW + 4, r.y + r.h / 2);
    }
  }
}
