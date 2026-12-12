// =================================================================
// Loom — Odd chart family: bucket field, beeswarm, Chernoff / glyph / flower
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { fitTextEllipsis } from "../chartLayout";
import { drawAxisFieldLabels, drawAxisFrame, drawBandAxisX, drawChartGrid, drawChartTicks } from "../chartLooks";
import { categoryIndex, drawSizeKey, inkTint, radiusFromPointSize, withAlpha } from "../chartInk";
import { toNum, jitter } from "../oddChartsRec";
import {
  type OddEnv,
  oddFont,
  hitCircle,
  rowMatch,
  groupSummary,
  firstRowIndex,
  fieldName,
  basePlot,
  gridLook,
  featureColumns,
  groupFeatureMatrix,
  multiplesGrid,
  legendEntriesFor,
  markLegendEntries,
  mark,
  drawPanelLegend,
  layoutFooter,
  plotAboveFooter,
  sizeScaleOf,
  dot,
  orderedKeys,
} from "./oddShared";
// ---- bucket field ----------------------------------------------------------

export function drawBucketField(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, si: number) {
  if (xi < 0) return "Choose a category for the buckets";
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[xi]);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const buckets = [...counts.keys()].slice(0, 12);
  if (!buckets.length) return "No rows to place";
  const { mini, ink } = env;
  const catIdx = categoryIndex(rows, ci);
  const yVals = yi >= 0 ? rows.map((r) => toNum(r[yi])).filter(Number.isFinite) : [];
  const ys = yVals.length ? niceTicks(Math.min(...yVals), Math.max(...yVals), 3, true) : null;
  const base = mini ? 2 : radiusFromPointSize(env.opts.pointSize, 3);
  const sScale = sizeScaleOf(rows, si, mini ? 1.2 : 1.8, mini ? 5 : 9, !!env.opts.channelInvert?.size);

  const footer = layoutFooter(ctx, env, {
    size: sScale ? { ...sScale, title: fieldName(env, si), fill: ci >= 0 ? ink.muted : env.single } : undefined,
    swatches: ci >= 0 && ci !== xi ? legendEntriesFor(rows, ci, env.colors) : undefined,
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const gap = mini ? 4 : 10;
  const grid = multiplesGrid(buckets.length, plot);
  const cw = (plot.right - plot.left - gap * (grid.cols - 1)) / grid.cols;
  const ch = (plot.bottom - plot.top - gap * (grid.rows - 1)) / grid.rows;
  const headerH = mini ? 0 : 18;
  const fill = inkTint(ink, ink.light ? 0.05 : 0.06);
  const edge = inkTint(ink, ink.light ? 0.2 : 0.22);
  const total = rows.length;

  buckets.forEach((b, bi) => {
    const col = bi % grid.cols;
    const row = Math.floor(bi / grid.cols);
    const x0 = plot.left + col * (cw + gap);
    const y0 = plot.top + row * (ch + gap);
    ctx.fillStyle = fill;
    ctx.fillRect(x0, y0, cw, ch);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, ch - 1);
    if (!mini) {
      ctx.font = oddFont(env, 10);
      const n = formatDataValue(counts.get(b) ?? 0);
      const nW = ctx.measureText(n).width;
      ctx.textBaseline = "middle";
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "right";
      ctx.fillText(n, x0 + cw - 6, y0 + headerH / 2 + 1);
      ctx.font = oddFont(env, 10, 600);
      ctx.fillStyle = ink.text;
      ctx.textAlign = "left";
      ctx.fillText(fitTextEllipsis(ctx, b, Math.max(10, cw - 18 - nW)), x0 + 6, y0 + headerH / 2 + 1);
    }
    const inner = { left: x0 + 8, right: x0 + cw - 8, top: y0 + headerH + 6, bottom: y0 + ch - 6 };
    const ih = inner.bottom - inner.top;
    if (ih < 4) return;
    const ptIdx: number[] = [];
    for (let ri = 0; ri < rows.length && ptIdx.length < (mini ? 40 : 200); ri++) {
      if (String(rows[ri]![xi]) === b) ptIdx.push(ri);
    }
    ptIdx.forEach((ri, i) => {
      const r = rows[ri]!;
      const px = inner.left + jitter(b, i) * (inner.right - inner.left);
      const yv = ys ? toNum(r[yi]) : NaN;
      const py = ys && Number.isFinite(yv)
        ? inner.bottom - ((yv - ys.min) / (ys.max - ys.min || 1)) * ih
        : inner.top + jitter(b, i + 97) * ih;
      const rDot = sScale ? sScale.radiusOf(toNum(r[si])) : base;
      const color = ci >= 0 ? env.colors[(catIdx.get(String(r[ci])) ?? 0) % env.colors.length]! : env.single;
      dot(ctx, px, py, rDot, color, env.alpha, total <= 800 ? ink.bg : null);
      hitCircle(env, px, py, rDot, rowMatch(r, xi, ci), ri);
    });
    // Shared value scale: round min / max ticks beside the first column of regions.
    if (ys && !mini && col === 0 && env.pad >= 28 && ih >= 36) {
      ctx.font = oddFont(env, 9);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(formatAxisValue(ys.max, ys.step), plot.left - 5, inner.top);
      ctx.fillText(formatAxisValue(ys.min, ys.step), plot.left - 5, inner.bottom);
    }
  });
  if (!mini && ys) drawAxisFieldLabels(ctx, env.w, env.h, env.pad, "", fieldName(env, yi), env.look);
  footer.draw(footerTop);
}

// ---- beeswarm --------------------------------------------------------------

export function drawBeeswarm(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, si: number) {
  if (xi < 0 || yi < 0) return "Beeswarm needs a category and a numeric column";
  const model = orderedKeys(rows, xi, 12);
  const cats = model.keys;
  // Scale to the bands actually drawn; hidden categories shouldn't stretch the axis.
  const shown = new Set(cats.map(String));
  const vals = rows
    .filter((r) => shown.has(String(r[xi])))
    .map((r) => toNum(r[yi]))
    .filter(Number.isFinite);
  if (!cats.length || !vals.length) return `No numeric values in ${fieldName(env, yi, "y")}`;
  const { mini, ink } = env;
  const ys = niceTicks(Math.min(...vals), Math.max(...vals), 5, true);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const bandW = pw / cats.length;
  if (!mini) {
    drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: null, y: [ys.min, ys.max] });
    drawAxisFrame(ctx, env.w, env.h, plot, env.look);
    drawChartTicks(ctx, 0, 1, ys.min, ys.max, env.w, env.h, plot, env.look, { x: false });
    drawBandAxisX(ctx, cats, cats.map((_, i) => plot.left + (i + 0.5) * bandW), bandW, env.w, env.h, plot, env.look);
    drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), fieldName(env, yi), env.look);
  }
  const catIdx = categoryIndex(rows, ci);
  const byCat = new Map<string, unknown[][]>();
  const rowIdx = new Map<unknown[], number>();
  rows.forEach((r, ri) => {
    const k = String(r[xi]);
    if (!Number.isFinite(toNum(r[yi]))) return;
    const l = byCat.get(k) ?? [];
    l.push(r);
    byCat.set(k, l);
    rowIdx.set(r, ri);
  });
  const maxN = Math.max(1, ...cats.map((c) => Math.min(mini ? 60 : 250, byCat.get(c)?.length ?? 0)));
  // Shrink dots when a band is crowded so the swarm still fits its column.
  const fit = Math.sqrt((bandW * 0.8 * ph) / (maxN * Math.PI * 1.6));
  const base = Math.max(1.4, Math.min(mini ? 2.2 : radiusFromPointSize(env.opts.pointSize, 3.2), fit));
  const sScale = sizeScaleOf(rows, si, base * 0.6, base * 2.4, !!env.opts.channelInvert?.size);
  const total = rows.length;
  cats.forEach((cat, k) => {
    const cx = plot.left + (k + 0.5) * bandW;
    const list = (byCat.get(cat) ?? [])
      .slice(0, mini ? 60 : 250)
      .sort((a, b) => toNum(a[yi]) - toNum(b[yi]));
    const placed: { x: number; y: number; r: number }[] = [];
    for (const row of list) {
      const v = toNum(row[yi]);
      const py = plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * ph;
      const rr = sScale ? sScale.radiusOf(toNum(row[si])) : base;
      let px = cx;
      for (let tries = 0; tries < 60; tries++) {
        const side = tries % 2 === 0 ? 1 : -1;
        px = cx + side * Math.ceil(tries / 2) * rr * 1.05;
        const hit = placed.some((p) => (p.x - px) ** 2 + (p.y - py) ** 2 < (p.r + rr + 0.4) ** 2);
        if (!hit) break;
      }
      if (Math.abs(px - cx) > bandW * 0.45) px = cx + (jitter(cat, placed.length) - 0.5) * bandW * 0.8;
      placed.push({ x: px, y: py, r: rr });
      const color = ci >= 0 ? env.colors[(catIdx.get(String(row[ci])) ?? 0) % env.colors.length]! : env.single;
      mark(ctx, env, row, px, py, rr, color, env.alpha, total <= 800 ? ink.bg : null);
      hitCircle(env, px, py, rr, [...rowMatch(row, xi, ci), [yi, String(row[yi])]], rowIdx.get(row));
    }
  });
  const swarmKey = markLegendEntries(rows, env, ci !== xi ? ci : -1);
  if (swarmKey) drawPanelLegend(ctx, env, swarmKey.entries, swarmKey.title, plot, "top-right");
  if (sScale && !mini) {
    drawSizeKey(ctx, {
      x: plot.left + 6,
      bottom: plot.top + 6 + 60,
      min: sScale.min,
      max: sScale.max,
      radiusOf: sScale.radiusOf,
      title: fieldName(env, si),
      ink,
      axisFontSize: env.opts.axisFontSize, fontFamily: env.font,
      fill: ci >= 0 ? ink.muted : env.single,
      maxWidth: pw * 0.4,
    });
  }
}

// ---- Chernoff faces / star glyphs / flowers --------------------------------

const FACE_PARTS = ["face width", "face height", "eye spacing", "eye size", "mouth width", "smile"];

export function drawChernoff(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, si: number) {
  if (xi < 0) return "Choose a category for the faces";
  const feats = featureColumns(rows, env, xi, [yi, si, ci]);
  if (!feats.length) return "Chernoff faces need numeric columns";
  const m = groupFeatureMatrix(rows, xi, feats, env.mini ? 6 : 12);
  if (!m.labels.length) return "No rows to draw";
  const { mini, ink } = env;
  const footer = layoutFooter(ctx, env, {
    caption: feats.map((fi, i) => `${FACE_PARTS[i]} = ${fieldName(env, fi)}`).join(" · "),
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const g = multiplesGrid(m.labels.length, plot);
  const labelH = mini ? 0 : 16;
  m.labels.forEach((label, bi) => {
    const f = Array.from({ length: 6 }, (_, i) => m.norm[bi]![i] ?? 0.5);
    const cx = plot.left + (bi % g.cols) * g.cw + g.cw / 2;
    const cellTop = plot.top + Math.floor(bi / g.cols) * g.ch;
    const R = Math.max(4, Math.min(g.cw * 0.34, (g.ch - labelH) * 0.38));
    const cy = cellTop + (g.ch - labelH) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * (0.8 + f[0]! * 0.3), R * (0.85 + f[1]! * 0.25), 0, 0, Math.PI * 2);
    ctx.fillStyle = withAlpha(env.single, 0.3 * env.alpha);
    ctx.fill();
    ctx.strokeStyle = ink.text;
    ctx.lineWidth = mini ? 1 : 1.5;
    ctx.stroke();
    const eyeY = cy - R * 0.2;
    const eyeSep = R * (0.22 + f[2]! * 0.22);
    const eyeR = R * (0.07 + f[3]! * 0.09);
    ctx.fillStyle = ink.text;
    ctx.beginPath();
    ctx.arc(cx - eyeSep, eyeY, eyeR, 0, Math.PI * 2);
    ctx.arc(cx + eyeSep, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    const mouthW = R * (0.25 + f[4]! * 0.3);
    const smile = (f[5]! - 0.5) * R * 0.6;
    ctx.moveTo(cx - mouthW, cy + R * 0.38);
    ctx.quadraticCurveTo(cx, cy + R * 0.38 + smile, cx + mouthW, cy + R * 0.38);
    ctx.stroke();
    hitCircle(env, cx, cy, R * Math.max(0.8 + f[0]! * 0.3, 0.85 + f[1]! * 0.25), [[xi, label]], firstRowIndex(rows, xi, label), groupSummary(env, xi, label, feats, m.raw[bi]!));
    if (!mini) {
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fitTextEllipsis(ctx, label, g.cw - 8), cx, Math.min(cy + R * 1.15 + 4, cellTop + g.ch - labelH + 2));
    }
  });
  footer.draw(footerTop);
}

export function drawGlyphStar(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, si: number) {
  if (xi < 0) return "Choose a category for the stars";
  const feats = featureColumns(rows, env, xi, [yi, si, ci]);
  if (feats.length < 3) return "Star glyphs need at least three numeric columns";
  const m = groupFeatureMatrix(rows, xi, feats, env.mini ? 6 : 12);
  const { mini, ink } = env;
  const axes = feats.length;
  const footer = layoutFooter(ctx, env, {
    caption: `Spokes clockwise from top: ${feats.map((fi) => fieldName(env, fi)).join(" · ")} (each scaled min → max across groups)`,
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const g = multiplesGrid(m.labels.length, plot);
  const labelH = mini ? 0 : 16;
  m.labels.forEach((label, bi) => {
    const cx = plot.left + (bi % g.cols) * g.cw + g.cw / 2;
    const cellTop = plot.top + Math.floor(bi / g.cols) * g.ch;
    const R = Math.max(4, Math.min(g.cw * 0.38, (g.ch - labelH) * 0.42));
    const cy = cellTop + (g.ch - labelH) / 2;
    ctx.strokeStyle = inkTint(ink, 0.22);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let a = 0; a < axes; a++) {
      const ang = -Math.PI / 2 + (a / axes) * Math.PI * 2;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
    }
    ctx.stroke();
    ctx.beginPath();
    for (let a = 0; a < axes; a++) {
      const ang = -Math.PI / 2 + (a / axes) * Math.PI * 2;
      const pt = { x: cx + Math.cos(ang) * R, y: cy + Math.sin(ang) * R };
      if (a === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    for (let a = 0; a < axes; a++) {
      const t = m.norm[bi]![a] ?? 0.5;
      const ang = -Math.PI / 2 + (a / axes) * Math.PI * 2;
      const rr = R * (0.12 + t * 0.88);
      const px = cx + Math.cos(ang) * rr;
      const py = cy + Math.sin(ang) * rr;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = withAlpha(env.single, 0.4 * env.alpha);
    ctx.fill();
    ctx.strokeStyle = env.single;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    hitCircle(env, cx, cy, R, [[xi, label]], firstRowIndex(rows, xi, label), groupSummary(env, xi, label, feats, m.raw[bi]!));
    if (!mini) {
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fitTextEllipsis(ctx, label, g.cw - 8), cx, Math.min(cy + R + 5, cellTop + g.ch - labelH + 2));
    }
  });
  footer.draw(footerTop);
}

export function drawFlower(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, si: number) {
  if (xi < 0) return "Choose a category for the flowers";
  const feats = featureColumns(rows, env, xi, [yi, si, ci]);
  if (feats.length < 3) return "Flowers need at least three numeric columns";
  const m = groupFeatureMatrix(rows, xi, feats, env.mini ? 4 : 9);
  const { mini, ink } = env;
  const footer = layoutFooter(ctx, env, {
    swatches: feats.map((fi, i) => ({ label: fieldName(env, fi), color: env.colors[i % env.colors.length]! })),
    caption: "Petal length = value, scaled min → max across groups",
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const g = multiplesGrid(m.labels.length, plot);
  const labelH = mini ? 0 : 16;
  m.labels.forEach((label, gi) => {
    const cx = plot.left + (gi % g.cols) * g.cw + g.cw / 2;
    const cellTop = plot.top + Math.floor(gi / g.cols) * g.ch;
    const R = Math.max(4, Math.min(g.cw * 0.4, (g.ch - labelH) * 0.44));
    const cy = cellTop + (g.ch - labelH) / 2;
    const petals = feats.length;
    for (let p = 0; p < petals; p++) {
      const t = m.norm[gi]![p] ?? 0.5;
      const ang = -Math.PI / 2 + (p / petals) * Math.PI * 2;
      const len = R * (0.25 + t * 0.75);
      const ortho = ang + Math.PI / 2;
      const wid = Math.min(len * 0.3, (Math.PI * len) / petals);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(
        cx + Math.cos(ang) * len * 0.5 + Math.cos(ortho) * wid,
        cy + Math.sin(ang) * len * 0.5 + Math.sin(ortho) * wid,
        cx + Math.cos(ang) * len,
        cy + Math.sin(ang) * len,
      );
      ctx.quadraticCurveTo(
        cx + Math.cos(ang) * len * 0.5 - Math.cos(ortho) * wid,
        cy + Math.sin(ang) * len * 0.5 - Math.sin(ortho) * wid,
        cx,
        cy,
      );
      ctx.fillStyle = withAlpha(env.colors[p % env.colors.length]!, env.alpha);
      ctx.fill();
    }
    ctx.fillStyle = ink.text;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.5, R * 0.1), 0, Math.PI * 2);
    ctx.fill();
    hitCircle(env, cx, cy, R, [[xi, label]], firstRowIndex(rows, xi, label), groupSummary(env, xi, label, feats, m.raw[gi]!));
    if (!mini) {
      ctx.font = oddFont(env, 10);
      ctx.fillStyle = ink.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fitTextEllipsis(ctx, label, g.cw - 8), cx, Math.min(cy + R + 4, cellTop + g.ch - labelH + 2));
    }
  });
  footer.draw(footerTop);
}
