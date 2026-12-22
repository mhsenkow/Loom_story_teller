// =================================================================
// Loom — Dot plot (ranked categories with value dots)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawBandAxisY, drawChartGrid, drawChartTicks } from "../chartLooks";
import { categoryIndex, radiusFromPointSize, withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  basePlot,
  drawPanelLegend,
  fieldName,
  gridLook,
  hitCircle,
  legendEntriesFor,
  mark,
  oddFont,
  type OddEnv,
} from "./oddShared";

/** Ranked category rows with dots at aggregated values; multi-series via color. */
export function drawDotPlot(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Dot plot needs a category and a numeric column";
  const how = env.opts.yAggregate ?? "mean";
  const catIdx = categoryIndex(rows, ci);
  type Point = { label: string; series: string; value: number; ri: number };
  const buckets = new Map<string, { vals: number[]; ri: number }>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const label = String(r[xi] ?? "");
    if (!label) continue;
    const series = ci >= 0 ? String(r[ci] ?? "") : "";
    const key = `${label}\0${series}`;
    let b = buckets.get(key);
    if (!b) {
      b = { vals: [], ri: i };
      buckets.set(key, b);
    }
    const v = how === "count" ? 1 : toNum(r[yi]);
    if (Number.isFinite(v)) b.vals.push(v);
  }
  const points: Point[] = [...buckets.entries()]
    .map(([key, b]) => {
      const [label, series] = key.split("\0");
      return { label: label!, series: series ?? "", value: agg(b.vals, how), ri: b.ri };
    })
    .filter((p) => Number.isFinite(p.value));
  if (!points.length) return "Dot plot has no numeric values to show";

  const byLabel = new Map<string, Point[]>();
  for (const p of points) {
    const list = byLabel.get(p.label) ?? [];
    list.push(p);
    byLabel.set(p.label, list);
  }
  const cap = env.opts.topN != null ? Math.max(2, Math.min(40, Math.round(env.opts.topN))) : env.mini ? 8 : 18;
  const rawLabels = [...byLabel.entries()]
    .map(([label, list]) => ({ label, list, score: Math.max(...list.map((p) => p.value)) }));
  const labels = sortCategoryEntries(rawLabels, env.opts.sortOrder, (l) => l.label, (l) => l.score)
    .slice(0, cap);

  const { mini } = env;
  const allVals = labels.flatMap((l) => l.list.map((p) => p.value));
  const xs = niceTicks(Math.min(...allVals), Math.max(...allVals), 5, false);
  const base = basePlot(env);
  ctx.font = oddFont(env, 10);
  const gutter = mini
    ? 0
    : Math.min((base.right - base.left) * 0.32, Math.max(...labels.map((l) => ctx.measureText(l.label).width)) + 12);
  const plot = { ...base, left: base.left + gutter };
  const sx = (v: number) => plot.left + ((v - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const band = (plot.bottom - plot.top) / Math.max(1, labels.length);
  const r = mini ? 2 : radiusFromPointSize(env.opts.pointSize, 3.4);

  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: null });

  labels.forEach((row, i) => {
    const cy = plot.top + (i + 0.5) * band;
    ctx.strokeStyle = withAlpha(env.ink.muted, 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.left, cy);
    ctx.lineTo(plot.right, cy);
    ctx.stroke();
    let lastLabelEnd = -Infinity;
    const sortedDots = [...row.list].sort((a, b) => a.value - b.value);
    sortedDots.forEach((p) => {
      const color = ci >= 0 ? env.colors[(catIdx.get(p.series) ?? 0) % env.colors.length]! : env.single;
      const x = sx(p.value);
      mark(ctx, env, rows[p.ri], x, cy, r, color, env.alpha, mini ? null : env.ink.bg);
      hitCircle(env, x, cy, Math.max(r, 4), [[xi, p.label], ...(ci >= 0 ? [[ci, p.series] as [number, string]] : [])], p.ri, {
        columns: [fieldName(env, xi), fieldName(env, yi), ...(ci >= 0 ? [fieldName(env, ci)] : [])],
        row: [p.label, formatDataValue(p.value), ...(ci >= 0 ? [p.series] : [])],
      });
      if (!mini && env.opts.showDataLabels && band >= 16) {
        const lbl = formatDataValue(p.value);
        ctx.font = oddFont(env, 9);
        const tw = ctx.measureText(lbl).width;
        const lx = Math.max(plot.left + tw / 2, Math.min(plot.right - tw / 2, x));
        const ly = cy - r - 5;
        if (lx - tw / 2 > lastLabelEnd + 4 && ly - 5 >= plot.top) {
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.strokeStyle = env.ink.bg;
          ctx.lineWidth = 3;
          ctx.strokeText(lbl, lx, cy - r - 2);
          ctx.fillStyle = env.ink.text;
          ctx.fillText(lbl, lx, cy - r - 2);
          lastLabelEnd = lx + tw / 2;
        }
      }
    });
  });

  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, 0, 1, env.w, env.h, plot, env.look, {
    y: false,
    xFormat: (v) => formatAxisValue(v, xs.step),
  });
  drawBandAxisY(
    ctx,
    labels.map((l) => l.label),
    labels.map((_, i) => plot.top + (i + 0.5) * band),
    band,
    plot.left - 6,
    gutter - 8,
    env.look,
  );
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, yi), null, env.look);
  if (ci >= 0) drawPanelLegend(ctx, env, legendEntriesFor(rows, ci, env.colors), fieldName(env, ci), plot, "bottom-right");
}
