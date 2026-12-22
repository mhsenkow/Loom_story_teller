// =================================================================
// Loom — Bullet chart (value bar + optional target tick)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawBandAxisY, drawChartGrid, drawChartTicks } from "../chartLooks";
import { withAlpha } from "../chartInk";
import { formatDeltaLabel } from "../deltaCompare";
import { agg, toNum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  basePlot,
  fieldName,
  gridLook,
  hitRect,
  oddFont,
  type OddEnv,
} from "./oddShared";

/** Horizontal bar to value with a target line from sizeField when present. */
export function drawBullet(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Bullet chart needs a category and a numeric column";
  const how = env.opts.yAggregate ?? "sum";
  const byCat = new Map<string, { vals: number[]; targets: number[]; ri: number }>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const k = String(r[xi] ?? "");
    if (!k) continue;
    let cur = byCat.get(k);
    if (!cur) {
      cur = { vals: [], targets: [], ri: i };
      byCat.set(k, cur);
    }
    const v = how === "count" ? 1 : toNum(r[yi]);
    if (Number.isFinite(v)) cur.vals.push(v);
    if (si >= 0) {
      const t = toNum(r[si]);
      if (Number.isFinite(t)) cur.targets.push(t);
    }
  }
  const cap = env.opts.topN != null ? Math.max(2, Math.min(40, Math.round(env.opts.topN))) : env.mini ? 8 : 14;
  const rawRanked = [...byCat.entries()]
    .map(([label, v]) => ({
      label,
      value: Math.max(0, agg(v.vals, how)),
      target: v.targets.length ? agg(v.targets, how) : NaN,
      ri: v.ri,
    }))
    .filter((p) => p.value > 0 || Number.isFinite(p.target));
  const ranked = sortCategoryEntries(rawRanked, env.opts.sortOrder, (p) => p.label, (p) => p.value)
    .slice(0, cap);
  if (!ranked.length) return "No positive values for a bullet chart";

  const { mini } = env;
  const maxV = Math.max(...ranked.map((p) => Math.max(p.value, Number.isFinite(p.target) ? p.target : 0)), 1e-9);
  const xs = niceTicks(0, maxV, 5, true);
  const base = basePlot(env);
  ctx.font = oddFont(env, 10);
  const gutter = mini
    ? 0
    : Math.min((base.right - base.left) * 0.32, Math.max(...ranked.map((p) => ctx.measureText(p.label).width)) + 12);
  const plot = { ...base, left: base.left + gutter };
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const band = (plot.bottom - plot.top) / Math.max(1, ranked.length);

  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: null });

  ranked.forEach((p, i) => {
    const cy = plot.top + (i + 0.5) * band;
    const trackH = Math.max(6, Math.min(band * 0.55, 16));
    const barH = trackH * 0.45;
    ctx.fillStyle = withAlpha(env.ink.muted, 0.18);
    ctx.fillRect(plot.left, cy - trackH / 2, plot.right - plot.left, trackH);
    const barW = Math.max(1, sx(p.value) - plot.left);
    ctx.fillStyle = withAlpha(env.single, env.alpha);
    ctx.fillRect(plot.left, cy - barH / 2, barW, barH);
    hitRect(env, plot.left, cy - barH / 2, barW, barH, [[xi, p.label]], p.ri, {
      columns: [fieldName(env, xi), fieldName(env, yi), si >= 0 ? fieldName(env, si) : "target"],
      row: [p.label, formatDataValue(p.value), Number.isFinite(p.target) ? formatDataValue(p.target) : null],
    });
    if (Number.isFinite(p.target)) {
      const tx = sx(p.target);
      ctx.strokeStyle = env.ink.bg;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(tx, cy - trackH * 0.58);
      ctx.lineTo(tx, cy + trackH * 0.58);
      ctx.stroke();
      ctx.strokeStyle = env.ink.text;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, cy - trackH * 0.55);
      ctx.lineTo(tx, cy + trackH * 0.55);
      ctx.stroke();
    }
    if (!mini && (env.opts.showDataLabels || (env.opts.deltaDisplay && env.opts.deltaDisplay !== "off")) && band >= 12) {
      const valText = env.opts.showDataLabels ? formatDataValue(p.value) : "";
      const deltaText = Number.isFinite(p.target) ? formatDeltaLabel(p.target, p.value, env.opts.deltaDisplay) : null;
      const text = [valText, deltaText].filter(Boolean).join("  ");
      if (text) {
        ctx.font = oddFont(env, 9, 600);
        const tw = ctx.measureText(text).width;
        const anchorX = Math.max(plot.left + barW, Number.isFinite(p.target) ? sx(p.target) : plot.left) + 6;
        if (anchorX + tw <= env.w - 4) {
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.strokeStyle = env.ink.bg;
          ctx.lineWidth = 3;
          ctx.strokeText(text, anchorX, cy);
          ctx.fillStyle = env.ink.text;
          ctx.fillText(text, anchorX, cy);
        }
      }
    }
  });

  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, 0, 1, env.w, env.h, plot, env.look, {
    y: false,
    xFormat: (v) => formatAxisValue(v, xs.step),
  });
  drawBandAxisY(
    ctx,
    ranked.map((p) => p.label),
    ranked.map((_, i) => plot.top + (i + 0.5) * band),
    band,
    plot.left - 6,
    gutter - 8,
    env.look,
  );
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, yi), null, env.look);
}
