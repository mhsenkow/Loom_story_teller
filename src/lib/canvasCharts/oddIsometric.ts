// =================================================================
// Loom — Isometric bars & scatter (fake 3D)
// =================================================================
import { aggregateAxisTitle, formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawBandAxisX, type PlotRect } from "../chartLooks";
import { categoryIndex, inkHighlight, inkShadow, inkTint, mixColor, radiusFromPointSize } from "../chartInk";
import { fitTextEllipsis } from "../chartLayout";
import { resolveIsoFloorOrient } from "../isoOrient";
import { toNum, groupSum } from "../oddChartsRec";
import { drawProjectedAxis, type AxisLabelBox } from "../projectedAxis";
import { resolveLayoutDirection } from "../chartSupport";
import { sortCategoryEntries } from "./bar";
import {
  basePlot,
  drawPanelLegend,
  fieldName,
  firstRowIndex,
  hitCircle,
  hitRect,
  mark,
  markLegendEntries,
  oddFont,
  type OddEnv,
} from "./oddShared";

export function drawIsoBars(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0) return "Isometric bars need a category column";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const entries = sortCategoryEntries(
    groupSum(rows, xi, yi, how).filter(([, v]) => v > 0),
    env.opts.sortOrder,
    ([l]) => l,
    ([, v]) => v,
  ).slice(
    0,
    env.opts.topN != null ? Math.max(3, Math.min(30, Math.round(env.opts.topN))) : 12,
  );
  if (!entries.length) return "No positive values to draw as bars";
  const layout = resolveLayoutDirection(env.opts.layoutDirection, false);
  const { mini, ink } = env;
  const base = basePlot(env);
  const n = entries.length;
  const bandW = (base.right - base.left) / n;
  const depth = Math.max(3, Math.min(14, bandW * 0.3));
  const plot: PlotRect = { ...base, top: base.top + depth * 0.6, right: base.right - depth };
  const bw = Math.max(3, ((plot.right - plot.left) / n) * 0.6);
  const scale = niceTicks(0, Math.max(...entries.map(([, v]) => v)), 5, true);
  const ph = plot.bottom - plot.top;
  // Direction ↓ / ← grow from the top; → flips extrusion to the left.
  const yOf = (v: number) =>
    layout.reverse
      ? plot.top + (v / (scale.max || 1)) * ph
      : plot.bottom - (v / (scale.max || 1)) * ph;
  const step = (plot.right - plot.left) / n;
  const centers = entries.map((_, i) => plot.left + (i + 0.5) * step);
  const front = env.single;
  const sideC = mixColor(front, inkShadow(env.ink), 0.3);
  const topC = mixColor(front, inkHighlight(env.ink), 0.25);
  const dx = layout.horizontal && layout.reverse ? -depth : depth;
  const dy = -depth * 0.6;
  const baseline = layout.reverse ? plot.top : plot.bottom;
  entries.forEach(([, v], i) => {
    const x0 = centers[i]! - bw / 2;
    const x1 = centers[i]! + bw / 2;
    const yT = Math.min(yOf(v), baseline);
    const yB = Math.max(yOf(v), baseline);
    ctx.globalAlpha = Math.max(0.85, env.alpha);
    ctx.fillStyle = sideC;
    ctx.beginPath();
    ctx.moveTo(x1, yB);
    ctx.lineTo(x1 + dx, yB + dy);
    ctx.lineTo(x1 + dx, yT + dy);
    ctx.lineTo(x1, yT);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = topC;
    ctx.beginPath();
    ctx.moveTo(x0, yT);
    ctx.lineTo(x0 + dx, yT + dy);
    ctx.lineTo(x1 + dx, yT + dy);
    ctx.lineTo(x1, yT);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = front;
    ctx.fillRect(x0, yT, bw, yB - yT);
    ctx.globalAlpha = 1;
    const label = entries[i]![0];
    // Hover anywhere on the block (incl. extrusion); focus hugs the front face.
    const hx0 = Math.min(x0, x0 + dx);
    const hx1 = Math.max(x1, x1 + dx);
    const hy0 = Math.min(yT, yT + dy);
    const hy1 = Math.max(yB, yB + dy);
    hitRect(env, hx0, hy0, hx1 - hx0, hy1 - hy0, [[xi, label]], firstRowIndex(rows, xi, label), {
      columns: [fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi) || null)],
      row: [label, formatDataValue(v)],
    }, { x: x0, y: yT, w: bw, h: Math.max(1, yB - yT) });
  });
  if (mini) return;
  // Floor edge follows the extrusion (fake-3D), not a flat cartesian L-frame.
  ctx.strokeStyle = inkTint(ink, 0.4);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(plot.left, baseline);
  ctx.lineTo(plot.right, baseline);
  ctx.lineTo(plot.right + dx, baseline + dy);
  ctx.lineTo(plot.left + dx, baseline + dy);
  ctx.closePath();
  ctx.stroke();
  // Height ticks along the left riser, parallel to bar extrusion.
  const yTicks = niceTicks(0, scale.max, 4, true);
  ctx.font = oddFont(env, 10);
  ctx.fillStyle = ink.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = inkTint(ink, 0.28);
  for (const v of yTicks.ticks) {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.left + dx * 0.35, y + dy * 0.35);
    ctx.stroke();
    ctx.fillText(formatAxisValue(v, yTicks.step), plot.left - 4, y);
  }
  drawBandAxisX(ctx, entries.map(([l]) => l), centers, step, env.w, env.h, plot, env.look);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi) || null), env.look);
  ctx.font = oddFont(env, 10);
  ctx.fillStyle = ink.text;
  ctx.textAlign = "center";
  ctx.textBaseline = layout.reverse ? "top" : "bottom";
  if (env.opts.showDataLabels !== false) {
    entries.forEach(([, v], i) => {
      const t = formatDataValue(v);
      if (ctx.measureText(t).width > step - 2) return;
      const tip = yOf(v);
      ctx.fillText(t, centers[i]! + dx / 2, tip + dy + (layout.reverse ? 4 : -3));
    });
  }
}

export function drawIsoScatter(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, si: number) {
  if (xi < 0 || yi < 0) return "Isometric scatter needs two numeric columns";
  let pts = rows
    .map((r, ri) => ({ x: toNum(r[xi]), y: toNum(r[yi]), z: si >= 0 ? toNum(r[si]) : NaN, c: ci >= 0 ? String(r[ci]) : "", row: r, ri }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) {
    return `No rows with numeric ${fieldName(env, xi, "x")} and ${fieldName(env, yi, "y")}`;
  }
  const cap = env.mini ? 80 : 400;
  if (pts.length > cap) pts = Array.from({ length: cap }, (_, i) => pts[Math.round((i * (pts.length - 1)) / (cap - 1))]!);
  const { mini, ink } = env;
  const xs = niceTicks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), 4, true);
  const ys = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), 4, true);
  const zVals = pts.map((p) => p.z).filter(Number.isFinite);
  const zs = zVals.length ? niceTicks(Math.min(...zVals), Math.max(...zVals), 3, true) : null;
  const zH = zs ? 0.9 : 0;
  const cos30 = Math.cos(Math.PI / 6);
  const sin30 = 0.5;
  const floorOrient = resolveIsoFloorOrient(env.opts.layoutDirection);
  const mapFloor = (nx: number, ny: number): { nx: number; ny: number } => {
    switch (floorOrient) {
      case 1:
        return { nx: ny, ny: 1 - nx };
      case 2:
        return { nx: 1 - nx, ny: 1 - ny };
      case 3:
        return { nx: 1 - ny, ny: nx };
      default:
        return { nx, ny };
    }
  };
  // Unit-space projection, then fit to the plot (with room for edge labels).
  const iso = (nx0: number, ny0: number, nz: number) => {
    const { nx, ny } = mapFloor(nx0, ny0);
    return { X: (nx - ny) * cos30, Y: (nx + ny) * sin30 - nz * zH };
  };
  const corners = [iso(0, 0, 0), iso(1, 0, 0), iso(0, 1, 0), iso(1, 1, 0), iso(0, 0, 1), iso(0, 1, 1)];
  const minX = Math.min(...corners.map((c) => c.X));
  const maxX = Math.max(...corners.map((c) => c.X));
  const minY = Math.min(...corners.map((c) => c.Y));
  const maxY = Math.max(...corners.map((c) => c.Y));
  const base = basePlot(env);
  const margin = mini ? 2 : 34;
  const availW = base.right - base.left - 2 * margin;
  const availH = base.bottom - base.top - margin;
  const k = Math.max(1, Math.min(availW / (maxX - minX), availH / (maxY - minY)));
  const ox = (base.left + base.right) / 2 - ((minX + maxX) / 2) * k;
  const oy = base.top + (availH - (maxY - minY) * k) / 2 - minY * k;
  const proj = (nx: number, ny: number, nz: number) => {
    const p = iso(nx, ny, nz);
    return { sx: ox + p.X * k, sy: oy + p.Y * k };
  };
  const nX = (v: number) => (v - xs.min) / (xs.max - xs.min || 1);
  const nY = (v: number) => (v - ys.min) / (ys.max - ys.min || 1);
  const nZ = (v: number) => (zs && Number.isFinite(v) ? (v - zs.min) / (zs.max - zs.min || 1) : 0);

  // Floor
  const f = [proj(0, 0, 0), proj(1, 0, 0), proj(1, 1, 0), proj(0, 1, 0)];
  ctx.beginPath();
  f.forEach((c, i) => (i === 0 ? ctx.moveTo(c.sx, c.sy) : ctx.lineTo(c.sx, c.sy)));
  ctx.closePath();
  ctx.fillStyle = inkTint(ink, ink.light ? 0.04 : 0.05);
  ctx.fill();
  ctx.strokeStyle = inkTint(ink, 0.3);
  ctx.lineWidth = 1;
  ctx.stroke();
  if (!mini) {
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.12 : 0.14);
    ctx.beginPath();
    for (const v of xs.ticks) {
      const a = proj(nX(v), 0, 0);
      const b = proj(nX(v), 1, 0);
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
    }
    for (const v of ys.ticks) {
      const a = proj(0, nY(v), 0);
      const b = proj(1, nY(v), 0);
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
    }
    ctx.stroke();
  }
  // Points back to front (after Direction remap), with drop lines when height is encoded.
  const catIdx = categoryIndex(rows, ci);
  const drawn = pts
    .map((p) => {
      const nx0 = nX(p.x);
      const ny0 = nY(p.y);
      const floor = mapFloor(nx0, ny0);
      return { p, n: [nx0, ny0, nZ(p.z)] as const, depth: floor.nx + floor.ny };
    })
    .sort((a, b) => a.depth - b.depth || a.n[2] - b.n[2]);
  const r = mini ? 2 : radiusFromPointSize(env.opts.pointSize, 3.2);
  for (const d of drawn) {
    const top = proj(d.n[0], d.n[1], d.n[2]);
    if (zs) {
      const foot = proj(d.n[0], d.n[1], 0);
      ctx.strokeStyle = inkTint(ink, 0.25);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(foot.sx, foot.sy);
      ctx.lineTo(top.sx, top.sy);
      ctx.stroke();
    }
    const color = ci >= 0 ? env.colors[(catIdx.get(d.p.c) ?? 0) % env.colors.length]! : env.single;
    mark(ctx, env, d.p.row, top.sx, top.sy, r, color, env.alpha, ink.bg);
    const match: [number, string][] = [[xi, String(d.p.row[xi])], [yi, String(d.p.row[yi])]];
    if (ci >= 0) match.push([ci, d.p.c]);
    hitCircle(env, top.sx, top.sy, r, match, d.p.ri);
  }
  if (mini) return;
  // Use the front floor edges, outside the marks, in every Direction.
  const floorPoint = (x: number, y: number) => { const p = proj(x, y, 0); return { x: p.sx, y: p.sy }; };
  const xEdge = proj(0.5, 1, 0).sy > proj(0.5, 0, 0).sy ? 1 : 0;
  const yEdge = proj(1, 0.5, 0).sy > proj(0, 0.5, 0).sy ? 1 : 0;
  const occupied: AxisLabelBox[] = [];
  const axis = { center: floorPoint(0.5, 0.5), width: env.w, height: env.h,
    text: ink.text, muted: ink.muted, rule: inkTint(ink, 0.4), fontFamily: env.font, axisFontSize: env.opts.axisFontSize, occupied };
  drawProjectedAxis(ctx, { ...axis, start: floorPoint(0, xEdge), end: floorPoint(1, xEdge),
    ticks: xs.ticks, pointOf: v => floorPoint(nX(v), xEdge), format: v => formatAxisValue(v, xs.step), title: fieldName(env, xi) });
  drawProjectedAxis(ctx, { ...axis, start: floorPoint(yEdge, 0), end: floorPoint(yEdge, 1),
    ticks: ys.ticks, pointOf: v => floorPoint(yEdge, nY(v)), format: v => formatAxisValue(v, ys.step), title: fieldName(env, yi) });
  if (zs) {
    const p0 = proj(0, 0, 0);
    const p1 = proj(0, 0, 1);
    ctx.strokeStyle = inkTint(ink, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const v of zs.ticks) {
      const p = proj(0, 0, nZ(v));
      ctx.fillText(formatAxisValue(v, zs.step), p.sx - 6, p.sy);
    }
    ctx.font = oddFont(env, 10, 600);
    ctx.fillStyle = ink.text;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(fitTextEllipsis(ctx, `↑ ${fieldName(env, si)}`, 140), p1.sx, p1.sy - 4);
  }
  const isoKey = markLegendEntries(rows, env, ci);
  if (isoKey) drawPanelLegend(ctx, env, isoKey.entries, isoKey.title, base, "top-right");
}

