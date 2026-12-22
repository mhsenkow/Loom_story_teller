// =================================================================
// Sunburst canvas renderer (extracted from ChartView.tsx — LOOM-142 / LOOM-118)
// =================================================================

import { chartNumber } from "../chartNumbers";
import { contrastingInk, fitTextEllipsis, blendToward, isLightHex } from "../chartLayout";
import { formatDataValue } from "../chartAxes";
import { formatTooltipNumber } from "../chartTooltip";
import type { YAggregateOption } from "../recommendations";
import { clampTopN } from "../chartFacets";
import type { ChartRenderOpts } from "../chartRenderTypes";
import { sortCategoryEntries } from "./bar";
import { aggregateValues, fieldLabel, pushHit, setLegend, valueTitle } from "./plumbing";
import { chartFont, chartTypeRamp } from "../chartType";
import { canvasThemeBg, canvasThemeMuted, canvasThemeText } from "./chartTheme";

/** Fallback wedge palette when `opts.colors` is unset (fixed sunburst accents). */
const DEFAULT_COLORS = [
  "#6c5ce7", "#00d68f", "#ff6b6b", "#ffd93d", "#00b4d8", "#e67e5a", "#a29bfe", "#74b9ff",
];

export function renderFullSunburst(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  xi: number,
  yi: number,
  ci: number,
  w: number,
  h: number,
  pad: number,
  opts?: ChartRenderOpts,
) {
  const palette = opts?.colors ?? DEFAULT_COLORS;
  const alpha = opts?.opacity ?? 0.85;
  const fontFamily = opts?.fontFamily ?? "Inter";
  const agg: YAggregateOption = yi < 0 ? "count" : (opts?.yAggregate ?? "sum");

  type InnerNode = { vals: number[] };
  const outerGroups = new Map<string, Map<string, InnerNode>>();
  for (const r of rows) {
    const outer = String(r[xi]);
    const inner = ci >= 0 ? String(r[ci]) : "__all__";
    if (!outerGroups.has(outer)) outerGroups.set(outer, new Map());
    const innerMap = outerGroups.get(outer)!;
    if (!innerMap.has(inner)) innerMap.set(inner, { vals: [] });
    const node = innerMap.get(inner)!;
    if (yi < 0 || agg === "count") node.vals.push(1);
    else {
      const v = chartNumber(r[yi]);
      if (!isNaN(v)) node.vals.push(v);
    }
  }

  const rawOuter = [...outerGroups.entries()]
    .map(([label, innerMap]) => {
      const outerVals = [...innerMap.values()].flatMap((n) => n.vals);
      const children = [...innerMap.entries()]
        .map(([k, n]) => ({
          label: k,
          value: aggregateValues(n.vals, agg),
        }))
        .filter((c) => c.value > 0 && (ci >= 0 ? c.label !== "__all__" : true));
      return {
        label,
        total: aggregateValues(outerVals, agg),
        children,
      };
    })
    .filter((e) => e.total > 0);
  const outerEntries = (
    opts?.sortOrder && opts.sortOrder !== "auto"
      ? sortCategoryEntries(rawOuter, opts.sortOrder, (e) => e.label, (e) => e.total)
      : rawOuter.sort((a, b) => b.total - a.total)
  ).slice(0, opts?.topN != null ? clampTopN(opts.topN) : 20);
  if (outerEntries.length === 0) return;

  const grandTotal = outerEntries.reduce((s, e) => s + e.total, 0);
  const cx = w / 2;
  const cy = pad + (h - 2 * pad) / 2;
  const outerR = Math.max(24, Math.min(w - 2 * pad, h - 2 * pad) / 2 - 4);
  const innerR = outerR * 0.36;
  const hasInner = ci >= 0 && outerEntries.some((e) => e.children.length > 1);
  const midR = hasInner ? outerR * 0.68 : outerR;
  const xName = fieldLabel(opts, xi);
  const cName = fieldLabel(opts, ci);
  const vTitle = valueTitle(opts, yi);
  const share = (v: number) => `${((v / grandTotal) * 100).toFixed(1)}%`;

  const wedgeLabel = (text: string, a0: number, sweep: number, r0: number, r1: number, fill: string) => {
    if (opts?.mini) return;
    const rm = (r0 + r1) / 2;
    const arcLen = sweep * rm;
    const depth = r1 - r0;
    const fs = Math.max(chartTypeRamp(opts?.axisFontSize).mark, Math.min(13, depth * 0.34));
    if (arcLen < fs * 2.2 || depth < fs + 6) return;
    ctx.font = chartFont(fs, fontFamily);
    const maxW = Math.min(depth - 6, arcLen * 1.2);
    const t = fitTextEllipsis(ctx, text, Math.max(maxW, arcLen - 6));
    if (t === "…") return;
    const mid = a0 + sweep / 2;
    ctx.fillStyle = contrastingInk(fill);
    ctx.globalAlpha = 0.95;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(t, cx + Math.cos(mid) * rm, cy + Math.sin(mid) * rm);
    ctx.globalAlpha = 1;
  };

  let angle = -Math.PI / 2;
  outerEntries.forEach((entry, ei) => {
    const sweep = (entry.total / grandTotal) * Math.PI * 2;
    const fill = palette[ei % palette.length]!;
    ctx.fillStyle = fill;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(cx, cy, midR, angle, angle + sweep);
    ctx.arc(cx, cy, innerR, angle + sweep, angle, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = canvasThemeBg(opts);
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 1;
    ctx.stroke();
    wedgeLabel(entry.label, angle, sweep, innerR, midR, fill);
    pushHit(opts, {
      shape: "arc",
      cx,
      cy,
      r0: innerR,
      r1: midR,
      a0: angle,
      a1: angle + sweep,
      match: [[xi, entry.label]],
      summary: { columns: [xName, vTitle, "Share"], row: [entry.label, formatTooltipNumber(entry.total), share(entry.total)] },
    });

    if (hasInner) {
      let childAngle = angle;
      entry.children.sort((a, b) => b.value - a.value);
      // Split the parent wedge by the children's own sum: under mean/min/max
      // (or mixed signs) child values don't add up to entry.total.
      const childSum = entry.children.reduce((s, c) => s + c.value, 0) || 1;
      for (const child of entry.children) {
        const childSweep = (child.value / childSum) * sweep;
        ctx.fillStyle = fill;
        ctx.globalAlpha = alpha * 0.6;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, childAngle, childAngle + childSweep);
        ctx.arc(cx, cy, midR, childAngle + childSweep, childAngle, true);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = canvasThemeBg(opts);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
        ctx.stroke();
        wedgeLabel(
          child.label,
          childAngle,
          childSweep,
          midR,
          outerR,
          blendToward(fill, 0.25, isLightHex(canvasThemeBg(opts)) ? "white" : "black"),
        );
        pushHit(opts, {
          shape: "arc",
          cx,
          cy,
          r0: midR,
          r1: outerR,
          a0: childAngle,
          a1: childAngle + childSweep,
          match: [
            [xi, entry.label],
            [ci, child.label],
          ],
          summary: {
            columns: [xName, cName, vTitle, "Share"],
            // Share of the drawn ring (child split by its siblings' sum), so the readout
            // matches the arc even when negative / non-additive children were dropped.
            row: [entry.label, child.label, formatTooltipNumber(child.value), `${((childSweep / (Math.PI * 2)) * 100).toFixed(1)}%`],
          },
        });
        childAngle += childSweep;
      }
    }

    angle += sweep;
  });

  ctx.globalAlpha = 1;
  if (opts?.mini) { setLegend(opts, []); return; }
  ctx.fillStyle = canvasThemeText(opts);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = chartFont(Math.max(chartTypeRamp(opts?.axisFontSize).titleCompact, Math.min(20, innerR * 0.36)), fontFamily, 600);
  ctx.fillText(fitTextEllipsis(ctx, formatDataValue(grandTotal), innerR * 1.65), cx, cy - chartTypeRamp(opts?.axisFontSize).titleCompact * 0.4);
  ctx.fillStyle = canvasThemeMuted(opts);
  ctx.font = chartFont(chartTypeRamp(opts?.axisFontSize).mark, fontFamily);
  if (innerR * 2 > chartTypeRamp(opts?.axisFontSize).mark * 2.8) {
    ctx.fillText("total", cx, cy + chartTypeRamp(opts?.axisFontSize).mark * 0.85);
  }
  ctx.textBaseline = "alphabetic";
  setLegend(opts, []);
}
