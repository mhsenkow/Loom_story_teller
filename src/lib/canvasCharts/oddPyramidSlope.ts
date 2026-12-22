// =================================================================
// Loom — Odd chart family: mirror pyramid & slope
// =================================================================

import { fitTextEllipsis } from "../chartLayout";
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawPositionedLabelsX } from "../chartLooks";
import { dodgeLabels, inkTint, radiusFromPointSize, type SwatchEntry } from "../chartInk";
import { toNum, agg } from "../oddChartsRec";

import { sortCategoryEntries } from "./bar";
import { resolvePyramidScaleMode } from "../pyramidScale";
import { formatDeltaLabel } from "../deltaCompare";
import { chartTypeRamp } from "../chartType";
import {
  type OddEnv,
  type OddSummary,
  oddFont,
  hitCircle,
  hitRect,
  firstRowIndex,
  fieldName,
  basePlot,
  mark,
  drawPanelLegend,
} from "./oddShared";

/** Mirror bars for two numeric measures, sharing or splitting the horizontal scale. */
export function drawPyramid(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, _ci: number, si: number) {
  if (xi < 0 || yi < 0 || si < 0) return "Pyramid needs a category and two numeric columns";
  const how = env.opts.yAggregate ?? "sum";
  const byCat = new Map<string, { left: number[]; right: number[]; rowIndex: number }>();
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri]!;
    const c = String(r[xi] ?? "");
    if (!c) continue;
    let cur = byCat.get(c);
    if (!cur) {
      cur = { left: [], right: [], rowIndex: ri };
      byCat.set(c, cur);
    }
    const lv = how === "count" ? 1 : toNum(r[yi]);
    const rv = how === "count" ? 1 : toNum(r[si]);
    if (Number.isFinite(lv)) cur.left.push(lv);
    if (Number.isFinite(rv)) cur.right.push(rv);
  }
  const catLimit =
    env.opts.topN != null
      ? Math.max(3, Math.min(40, Math.round(env.opts.topN)))
      : env.mini
        ? 8
        : 14;
  const rawRanked = [...byCat.entries()]
    .map(([c, v]) => {
      const left = Math.max(0, agg(v.left, how));
      const right = Math.max(0, agg(v.right, how));
      return { c, left, right, score: Math.max(left, right), rowIndex: v.rowIndex };
    })
    .filter((p) => p.score > 0);
  const ranked = sortCategoryEntries(rawRanked, env.opts.sortOrder, (p) => p.c, (p) => p.score)
    .slice(0, catLimit);
  if (!ranked.length) return "No positive values to mirror";
  const { mini, ink } = env;
  const leftColor = env.colors[0]!;
  const rightColor = env.colors[1 % env.colors.length]!;
  const headerRowH = chartTypeRamp(env.opts.axisFontSize).tick + 7;
  const headerH = mini ? 0 : headerRowH * 2;
  const base = basePlot(env);
  const plot = { ...base, top: base.top + headerH };
  const pw = plot.right - plot.left;
  ctx.font = oddFont(env, 10);
  const labelW = mini
    ? 6
    : Math.max(50, Math.min(pw * 0.26, Math.max(...ranked.map((p) => ctx.measureText(p.c).width)) + 14));
  const mid = plot.left + pw / 2;
  const arm = Math.max(8, (pw - labelW) / 2);
  const leftMax = Math.max(...ranked.map((p) => p.left), 1e-9);
  const rightMax = Math.max(...ranked.map((p) => p.right), 1e-9);
  const scaleKind = resolvePyramidScaleMode(env.opts.pyramidScaleMode, leftMax, rightMax);
  const nT = Math.max(2, Math.min(4, Math.floor(arm / 60)));
  const sharedDomain = Math.max(leftMax, rightMax);
  const lt =
    scaleKind === "shared"
      ? niceTicks(0, sharedDomain, nT, true)
      : niceTicks(0, leftMax, nT, true);
  const rt =
    scaleKind === "shared"
      ? niceTicks(0, sharedDomain, nT, true)
      : niceTicks(0, rightMax, nT, true);
  const independent = scaleKind === "independent";
  const bandH = (plot.bottom - plot.top) / ranked.length;
  const barH = Math.max(3, bandH * 0.68);
  const lx = (v: number) => mid - labelW / 2 - (v / (lt.max || 1)) * arm;
  const rx = (v: number) => mid + labelW / 2 + (v / (rt.max || 1)) * arm;
  const leftEdge = mid - labelW / 2;
  const rightEdge = mid + labelW / 2;
  const lField = fieldName(env, yi);
  const rField = fieldName(env, si);

  if (!mini) {
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.12 : 0.14);
    ctx.lineWidth = 1;
    for (const v of lt.ticks) {
      const x = Math.round(lx(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, plot.top);
      ctx.lineTo(x, plot.bottom);
      ctx.stroke();
    }
    for (const v of rt.ticks) {
      const x = Math.round(rx(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, plot.top);
      ctx.lineTo(x, plot.bottom);
      ctx.stroke();
    }
    // Shared zero spine through the category gutter.
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.28 : 0.35);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(Math.round(leftEdge) + 0.5, plot.top);
    ctx.lineTo(Math.round(leftEdge) + 0.5, plot.bottom);
    ctx.moveTo(Math.round(rightEdge) + 0.5, plot.top);
    ctx.lineTo(Math.round(rightEdge) + 0.5, plot.bottom);
    ctx.stroke();
    const items = [
      ...lt.ticks.map((v) => ({ x: lx(v), label: formatAxisValue(v, lt.step) })),
      ...rt.ticks.map((v) => ({ x: rx(v), label: formatAxisValue(v, rt.step) })),
    ].sort((a, b) => a.x - b.x);
    drawPositionedLabelsX(ctx, items, env.w, env.h, plot, env.look);
  }

  const fs = chartTypeRamp(env.opts.axisFontSize).tick;
  const every = Math.max(1, Math.ceil((fs + 2) / bandH));
  const hits = env.opts.hits;
  ranked.forEach((p, i) => {
    const cy = plot.top + (i + 0.5) * bandH;
    const y0 = cy - barH / 2;
    const leftX = lx(p.left);
    const rightX = rx(p.right);
    const leftW = leftEdge - leftX;
    const rightW = rightX - rightEdge;
    ctx.globalAlpha = Math.max(0.75, env.alpha);
    ctx.fillStyle = leftColor;
    ctx.fillRect(leftX, y0, leftW, barH);
    ctx.fillStyle = rightColor;
    ctx.fillRect(rightEdge, y0, rightW, barH);
    ctx.globalAlpha = 1;
    if (hits) {
      const matchBase: [number, string][] = [[xi, p.c]];
      const summary: OddSummary = {
        columns: [env.columns[xi]!, lField, rField],
        row: [p.c, p.left, p.right],
      };
      if (leftW > 0.5) {
        hitRect(env, leftX, y0, leftW, barH, [...matchBase, [yi, String(p.left)]], p.rowIndex, summary, undefined, {
          label: p.c, value: p.left, measure: lField,
        });
      }
      if (rightW > 0.5) {
        hitRect(env, rightEdge, y0, rightW, barH, [...matchBase, [si, String(p.right)]], p.rowIndex, summary, undefined, {
          label: p.c, value: p.right, measure: rField,
        });
      }
    }
    if (mini) return;
    ctx.textBaseline = "middle";
    if (i % every === 0) {
      ctx.font = oddFont(env, fs);
      ctx.fillStyle = ink.text;
      ctx.textAlign = "center";
      ctx.fillText(fitTextEllipsis(ctx, p.c, labelW - 10), mid, cy);
    }
    if (env.opts.showDataLabels && barH >= 10) {
      ctx.font = oddFont(env, 9);
      ctx.fillStyle = ink.text;
      const lt0 = formatDataValue(p.left);
      const rt0 = formatDataValue(p.right);
      ctx.textAlign = "right";
      if (leftX - ctx.measureText(lt0).width - 4 > Math.max(4, plot.left - env.pad * 0.4)) {
        ctx.fillText(lt0, leftX - 4, cy);
      }
      ctx.textAlign = "left";
      if (rightX + ctx.measureText(rt0).width + 4 < env.w - 4) {
        ctx.fillText(rt0, rightX + 4, cy);
      }
    }
    const deltaLbl = formatDeltaLabel(p.left, p.right, env.opts.deltaDisplay);
    if (!mini && deltaLbl && bandH >= fs * 2 + 6) {
      ctx.font = oddFont(env, 9, 600);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fitTextEllipsis(ctx, deltaLbl, labelW - 8), mid, cy + (i % every === 0 ? fs * 0.85 : 0));
    }
  });

  if (!mini) {
    const hy = base.top + headerRowH / 2;
    ctx.font = oddFont(env, 10, 600);
    ctx.textBaseline = "middle";
    const lName = fitTextEllipsis(ctx, lField, arm - 20);
    const rName = fitTextEllipsis(ctx, rField, arm - 20);
    ctx.textAlign = "right";
    ctx.fillStyle = ink.text;
    ctx.fillText(lName, leftEdge - 4, hy);
    ctx.fillStyle = leftColor;
    ctx.fillRect(leftEdge - 4 - ctx.measureText(lName).width - 14, hy - 4.5, 9, 9);
    ctx.textAlign = "left";
    ctx.fillStyle = rightColor;
    ctx.fillRect(rightEdge + 4, hy - 4.5, 9, 9);
    ctx.fillStyle = ink.text;
    ctx.fillText(rName, rightEdge + 18, hy);
    ctx.font = oddFont(env, 9);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "center";
    const scaleHint = independent ? "separate scales" : "same scale";
    ctx.fillText(fitTextEllipsis(ctx, scaleHint, pw), mid, hy + headerRowH);
  }
}

/** Slopes between group means from the first column to the second; color encodes direction. */
export function drawSlope(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, _ci: number, si: number) {
  if (xi < 0 || yi < 0 || si < 0) return "Slope needs a category and two numeric columns";
  const groups = new Map<string, { a: number[]; b: number[]; row: unknown[] }>();
  for (const r of rows) {
    const k = String(r[xi] ?? "");
    if (!k) continue;
    let g = groups.get(k);
    if (!g) {
      g = { a: [], b: [], row: r };
      groups.set(k, g);
    }
    const a = toNum(r[yi]);
    const b = toNum(r[si]);
    if (Number.isFinite(a)) g.a.push(a);
    if (Number.isFinite(b)) g.b.push(b);
  }
  const slopeCap =
    env.opts.topN != null
      ? Math.max(2, Math.min(40, Math.round(env.opts.topN)))
      : 14;
  const rawPairs = [...groups.entries()]
    .filter(([, g]) => g.a.length && g.b.length)
    .map(([c, g]) => ({ c, a: agg(g.a, "mean"), b: agg(g.b, "mean"), row: g.row }));
  const sortedPairs =
    env.opts.sortOrder && env.opts.sortOrder !== "auto"
      ? sortCategoryEntries(rawPairs, env.opts.sortOrder, (p) => p.c, (p) => p.b - p.a)
      : rawPairs;
  const pairs = sortedPairs.slice(0, slopeCap);
  if (!pairs.length) return "No rows have both values";
  const { mini, ink } = env;
  const vals = pairs.flatMap((p) => [p.a, p.b]);
  const ys = niceTicks(Math.min(...vals), Math.max(...vals), 5, true);
  const headerH = mini ? 0 : 18;
  const base = basePlot(env);
  const top = base.top + headerH;
  const ph = base.bottom - top;
  const sy = (v: number) => base.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * ph;
  ctx.font = oddFont(env, 10);
  const deltaMode = env.opts.deltaDisplay;
  const labelOf = (p: (typeof pairs)[number]) => {
    const delta = formatDeltaLabel(p.a, p.b, deltaMode);
    const baseLbl = `${p.c}  ${formatDataValue(p.b)}`;
    return delta ? `${baseLbl}  ${delta}` : baseLbl;
  };
  const labelW = mini ? 0 : Math.max(60, Math.min((base.right - base.left) * 0.38, Math.max(...pairs.map((p) => ctx.measureText(labelOf(p)).width)) + 10));
  const x0 = base.left + (mini ? 6 : 8);
  const x1 = Math.max(x0 + 40, base.right + env.pad * 0.5 - labelW - 8);

  if (!mini) {
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.12 : 0.14);
    ctx.lineWidth = 1;
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const v of ys.ticks) {
      const y = Math.round(sy(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
      ctx.fillText(formatAxisValue(v, ys.step), x0 - 6, y);
    }
    ctx.strokeStyle = inkTint(ink, 0.38);
    ctx.beginPath();
    ctx.moveTo(x0 + 0.5, top);
    ctx.lineTo(x0 + 0.5, base.bottom);
    ctx.moveTo(x1 + 0.5, top);
    ctx.lineTo(x1 + 0.5, base.bottom);
    ctx.stroke();
    ctx.font = oddFont(env, 10, 600);
    ctx.fillStyle = ink.text;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(fitTextEllipsis(ctx, fieldName(env, yi), (x1 - x0) / 2 - 6), x0, base.top + headerH / 2 - 2);
    ctx.textAlign = "right";
    ctx.fillText(fitTextEllipsis(ctx, fieldName(env, si), (x1 - x0) / 2 - 6), x1, base.top + headerH / 2 - 2);
  }

  ctx.lineCap = env.opts.lineCap ?? "round";
  // Direction is the story: rises and falls get the first two palette colors, flat stays muted.
  const riseColor = env.colors[0]!;
  const fallColor = env.colors[1 % env.colors.length]!;
  const flatColor = inkTint(ink, 0.45);
  const tol = (ys.max - ys.min) * 1e-6;
  const dirColor = (p: { a: number; b: number }) => (p.b - p.a > tol ? riseColor : p.a - p.b > tol ? fallColor : flatColor);
  for (const p of pairs) {
    const lineColor = dirColor(p);
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = Math.max(0.6, env.alpha);
    ctx.lineWidth = mini ? 1.2 : 2;
    ctx.beginPath();
    ctx.moveTo(x0, sy(p.a));
    ctx.lineTo(x1, sy(p.b));
    ctx.stroke();
    ctx.globalAlpha = 1;
    mark(ctx, env, p.row, x0, sy(p.a), mini ? 2.2 : radiusFromPointSize(env.opts.pointSize, 3.5), lineColor, 1, mini ? null : ink.bg);
    mark(ctx, env, p.row, x1, sy(p.b), mini ? 2.2 : radiusFromPointSize(env.opts.pointSize, 3.5), lineColor, 1, mini ? null : ink.bg);
    const ri = firstRowIndex(rows, xi, p.c);
    const summary: OddSummary = {
      columns: [fieldName(env, xi), `${fieldName(env, yi)} (mean)`, `${fieldName(env, si)} (mean)`],
      row: [p.c, p.a, p.b],
    };
    hitCircle(env, x0, sy(p.a), mini ? 2.2 : radiusFromPointSize(env.opts.pointSize, 3.5), [[xi, p.c], [yi, String(p.a)]], ri, summary);
    hitCircle(env, x1, sy(p.b), mini ? 2.2 : radiusFromPointSize(env.opts.pointSize, 3.5), [[xi, p.c], [si, String(p.b)]], ri, summary);
  }
  if (mini) return;
  const targets = pairs.map((p) => sy(p.b));
  const placed = dodgeLabels(targets, chartTypeRamp(env.opts.axisFontSize).tick + 4, top + 5, base.bottom - 5);
  if (env.opts.showDataLabels && pairs.length > 0) {
    const startTargets = pairs.map((p) => sy(p.a));
    const startPlaced = dodgeLabels(startTargets, chartTypeRamp(env.opts.axisFontSize).tick + 2, top + 5, base.bottom - 5);
    ctx.font = oddFont(env, 9);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    pairs.forEach((p, i) => {
      const sy0 = startPlaced[i]!;
      const lbl = formatDataValue(p.a);
      const lx = x0 + 6;
      if (lx + ctx.measureText(lbl).width < x1 - 8) {
        ctx.strokeStyle = ink.bg;
        ctx.lineWidth = 3;
        ctx.strokeText(lbl, lx, sy0);
        ctx.fillStyle = ink.text;
        ctx.fillText(lbl, lx, sy0);
      }
    });
  }
  ctx.font = oddFont(env, 10);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  pairs.forEach((p, i) => {
    const y = placed[i]!;
    if (Math.abs(y - targets[i]!) > 2) {
      ctx.strokeStyle = inkTint(ink, 0.35);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(x1 + 5, targets[i]!);
      ctx.lineTo(x1 + 10, y);
      ctx.stroke();
    }
    ctx.fillStyle = ink.text;
    ctx.fillText(fitTextEllipsis(ctx, labelOf(p), labelW), x1 + 12, y);
  });
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, `${fieldName(env, xi)} · average per group`, null, env.look);
  const ups = pairs.filter((p) => dirColor(p) === riseColor).length;
  const downs = pairs.filter((p) => dirColor(p) === fallColor).length;
  const flats = pairs.length - ups - downs;
  const key: SwatchEntry[] = [];
  if (ups) key.push({ label: `Rises (${ups})`, color: riseColor, shape: "line" });
  if (downs) key.push({ label: `Falls (${downs})`, color: fallColor, shape: "line" });
  if (flats) key.push({ label: `Flat (${flats})`, color: flatColor, shape: "line" });
  drawPanelLegend(ctx, env, key, `${fieldName(env, yi)} → ${fieldName(env, si)}`, { left: x0 + 6, top, right: x1 - 6, bottom: base.bottom }, "top-left");
}

