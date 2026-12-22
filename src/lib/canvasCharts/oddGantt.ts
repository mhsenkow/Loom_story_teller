// =================================================================
// Loom — Gantt / interval timeline (entity × start → end)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks, type NiceScale } from "../chartAxes";
import { fitTextEllipsis } from "../chartLayout";
import { formatDateCell } from "../dateFormat";
import { drawAxisFieldLabels, drawAxisFrame, drawBandAxisY, drawChartGrid, drawChartTicks, type PlotRect } from "../chartLooks";
import { categoryIndex, inkOn, withAlpha } from "../chartInk";
import { toNum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  basePlot,
  drawPanelLegend,
  fieldName,
  gridLook,
  hitRect,
  legendEntriesFor,
  oddFont,
  type OddEnv,
  toTime,
} from "./oddShared";

function fmtSpanTime(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  if (Math.abs(ms) >= 1e9) return formatDateCell(new Date(ms).toISOString());
  return formatDataValue(ms);
}

function endTime(row: unknown[], yi: number, si: number): number {
  const start = toTime(row[yi]);
  if (!Number.isFinite(start)) return NaN;
  if (si >= 0) {
    const end = toTime(row[si]);
    if (Number.isFinite(end) && end >= start) return end;
    const dur = toNum(row[si]);
    if (Number.isFinite(dur) && dur > 0 && dur < 1e9) {
      return start + dur * (dur < 1e5 ? 60_000 : 1);
    }
  }
  return start + 3_600_000;
}

type Span = { label: string; t0: number; t1: number; ri: number; colorKey: string };
type StackedSpan = Span & { lane: number };

function stackSpans(spans: Span[]): { stacked: StackedSpan[]; laneCount: number } {
  const sorted = [...spans].sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
  const laneEnds: number[] = [];
  const stacked: StackedSpan[] = [];
  for (const s of sorted) {
    let lane = laneEnds.findIndex((end) => end <= s.t0);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(s.t1);
    } else {
      laneEnds[lane] = s.t1;
    }
    stacked.push({ ...s, lane });
  }
  return { stacked, laneCount: Math.max(1, laneEnds.length) };
}

function fillSoftBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  if (!(w > 0 && h > 0)) return;
  const r = Math.min(radius, w / 2, h / 2);
  if (r < 0.5) {
    ctx.fillRect(x, y, w, h);
    return;
  }
  const ext = ctx as CanvasRenderingContext2D & { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void };
  if (typeof ext.roundRect === "function") {
    ctx.beginPath();
    ext.roundRect(x, y, w, h, r);
    ctx.fill();
    return;
  }
  if (w >= r * 2 && h >= r * 2) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
    return;
  }
  ctx.fillRect(x, y, w, h);
}

function strokeSoftBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  if (!(w > 0 && h > 0)) return;
  const r = Math.min(radius, w / 2, h / 2);
  if (r < 0.5) {
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    return;
  }
  const ext = ctx as CanvasRenderingContext2D & { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void };
  if (typeof ext.roundRect === "function") {
    ctx.beginPath();
    ext.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.stroke();
    return;
  }
  if (w >= r * 2 && h >= r * 2) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.stroke();
  }
}

function drawGanttSkeleton(ctx: CanvasRenderingContext2D, env: OddEnv, plot: PlotRect): void {
  const { mini, ink } = env;
  const rows = mini ? 3 : 5;
  const band = (plot.bottom - plot.top) / rows;
  ctx.save();
  ctx.strokeStyle = withAlpha(ink.border, mini ? 0.28 : 0.38);
  ctx.lineWidth = 1;
  for (let i = 0; i < rows; i++) {
    const y = plot.top + (i + 0.5) * band;
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.right, y);
    ctx.stroke();
    const frac = 0.14 + (i % 3) * 0.11;
    const w = (plot.right - plot.left) * frac;
    const x = plot.left + ((plot.right - plot.left) - w) * (0.12 + i * 0.06);
    ctx.fillStyle = withAlpha(ink.muted, mini ? 0.1 : 0.16);
    fillSoftBar(ctx, x, y - band * 0.14, w, band * 0.28, mini ? 2 : 5);
  }
  if (!mini) {
    ctx.strokeStyle = withAlpha(ink.muted, 0.45);
    ctx.beginPath();
    ctx.moveTo(plot.left, plot.bottom);
    ctx.lineTo(plot.right, plot.bottom);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGanttTimeRail(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  plot: PlotRect,
  xs: NiceScale,
  sx: (t: number) => number,
): void {
  const { ink, look } = env;
  ctx.save();
  ctx.strokeStyle = withAlpha(look.axisLineColor ?? ink.border, 0.9);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plot.left, plot.bottom);
  ctx.lineTo(plot.right, plot.bottom);
  ctx.stroke();

  ctx.strokeStyle = withAlpha(ink.muted, 0.5);
  for (const t of xs.ticks) {
    const x = sx(t);
    if (x < plot.left - 0.5 || x > plot.right + 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(x, plot.bottom);
    ctx.lineTo(x, plot.bottom + 4);
    ctx.stroke();
  }
  ctx.restore();
}

/** Horizontal bars spanning start→end per category. */
export function drawGantt(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  si: number,
): string | void {
  const base = basePlot(env);
  if (xi < 0 || yi < 0) {
    drawGanttSkeleton(ctx, env, base);
    return "Gantt needs a category and a start time column";
  }

  const spans: Span[] = [];
  rows.forEach((r, i) => {
    const t0 = toTime(r[yi]);
    if (!Number.isFinite(t0)) return;
    const t1 = endTime(r, yi, si);
    if (!Number.isFinite(t1)) return;
    spans.push({
      label: String(r[xi] ?? ""),
      t0,
      t1: Math.max(t0, t1),
      ri: i,
      colorKey: ci >= 0 ? String(r[ci] ?? "") : "",
    });
  });
  if (!spans.length) {
    drawGanttSkeleton(ctx, env, base);
    return "No parseable start or end intervals";
  }

  const byLabel = new Map<string, Span[]>();
  for (const s of spans) {
    const list = byLabel.get(s.label) ?? [];
    list.push(s);
    byLabel.set(s.label, list);
  }
  const cap = env.opts.topN != null ? Math.max(2, Math.min(40, Math.round(env.opts.topN))) : 24;
  const rawLabels = [...byLabel.entries()]
    .map(([label, list]) => ({
      label,
      list,
      weight: list.reduce((a, s) => a + (s.t1 - s.t0), 0),
    }));
  const labels = sortCategoryEntries(rawLabels, env.opts.sortOrder, (l) => l.label, (l) => l.weight)
    .slice(0, cap);

  const tMin = Math.min(...labels.flatMap((l) => l.list.map((s) => s.t0)));
  const tMax = Math.max(...labels.flatMap((l) => l.list.map((s) => s.t1)));
  const xs = niceTicks(tMin, tMax, env.mini ? 4 : 5, false);
  const { mini, ink } = env;
  ctx.font = oddFont(env, 10);
  const gutter = mini
    ? 0
    : Math.min((base.right - base.left) * 0.32, Math.max(...labels.map((l) => ctx.measureText(l.label).width)) + 12);
  const plot: PlotRect = { ...base, left: base.left + gutter };
  const sx = (t: number) => plot.left + ((t - xs.min) / (xs.max - xs.min || 1)) * (plot.right - plot.left);
  const band = (plot.bottom - plot.top) / Math.max(1, labels.length);
  const catIdx = categoryIndex(rows, ci);
  const maxDraw = mini ? 20 : 48;

  if (!mini) {
    drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: [xs.min, xs.max], y: null });
    labels.forEach((_, i) => {
      if (i % 2 !== 0) return;
      ctx.fillStyle = withAlpha(ink.border, 0.05);
      ctx.fillRect(plot.left, plot.top + i * band, plot.right - plot.left, band);
    });
  }

  labels.forEach((row, i) => {
    const rowTop = plot.top + i * band;
    const rowCy = rowTop + band * 0.5;
    const { stacked, laneCount } = stackSpans(row.list);
    const laneGap = mini ? 1 : 2;
    const packH = band * (mini ? 0.78 : 0.72);
    const barH = Math.max(mini ? 2.5 : 4, Math.min((packH - laneGap * (laneCount - 1)) / laneCount, mini ? 8 : 16));
    const stackSpan = barH + laneGap;
    const y0 = rowCy - ((laneCount - 1) * stackSpan) / 2;

    if (!mini && band >= 14) {
      ctx.strokeStyle = withAlpha(ink.border, 0.22);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plot.left, rowCy);
      ctx.lineTo(plot.right, rowCy);
      ctx.stroke();
    }

    const drawList = stacked.slice(0, maxDraw);
    const corner = mini ? 2 : Math.min(5, barH * 0.45);
    for (const s of drawList) {
      const color =
        ci >= 0
          ? env.colors[(catIdx.get(s.colorKey) ?? 0) % env.colors.length]!
          : env.single;
      let x0 = sx(s.t0);
      let x1 = sx(s.t1);
      if (!(x1 > x0)) {
        const mid = (x0 + x1) * 0.5;
        x0 = mid - (mini ? 0.5 : 1.25);
        x1 = mid + (mini ? 0.5 : 1.25);
      }
      const segW = x1 - x0;
      const cy = y0 + s.lane * stackSpan;
      const yBar = cy - barH / 2;

      ctx.fillStyle = withAlpha(color, (mini ? 0.42 : 0.36) * env.alpha);
      fillSoftBar(ctx, x0, yBar, segW, barH, corner);

      if (!mini && barH >= 5) {
        ctx.strokeStyle = withAlpha(color, Math.min(1, env.alpha * 0.95));
        ctx.lineWidth = 1;
        strokeSoftBar(ctx, x0, yBar, segW, barH, corner);
      }

      if (!mini && env.opts.showDataLabels && segW >= 34 && barH >= 10) {
        ctx.font = oddFont(env, 9);
        ctx.fillStyle = inkOn(color);
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const spanLbl = Math.abs(s.t1 - s.t0) >= 86_400_000
          ? `${Math.round((s.t1 - s.t0) / 86_400_000)}d`
          : Math.abs(s.t1 - s.t0) >= 3_600_000
            ? `${((s.t1 - s.t0) / 3_600_000).toFixed(1)}h`
            : `${Math.round((s.t1 - s.t0) / 60_000)}m`;
        ctx.fillText(fitTextEllipsis(ctx, `${s.label} (${spanLbl})`, segW - 8), x0 + 4, cy);
      }

      const startTxt = fmtSpanTime(s.t0);
      const endTxt = fmtSpanTime(s.t1);
      hitRect(env, x0, yBar, segW, barH, [[xi, s.label]], s.ri, {
        columns: [fieldName(env, xi), fieldName(env, yi), si >= 0 ? fieldName(env, si) : "End"],
        row: [s.label, startTxt, endTxt],
      }, undefined, { label: s.label, value: Math.max(0, s.t1 - s.t0), measure: "duration (ms)" });
    }
  });

  if (mini) return;

  drawGanttTimeRail(ctx, env, plot, xs, sx);
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, xs.min, xs.max, 0, 1, env.w, env.h, plot, env.look, {
    y: false,
    xFormat: (v, step) => formatAxisValue(v, step),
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