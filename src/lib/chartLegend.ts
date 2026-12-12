// =================================================================
// Loom — Floating chart legend (Canvas overlay + 2D charts)
// =================================================================

import { fitTextEllipsis } from "./chartText";
import type { ChartChromeLayout } from "./chartChromeLink";
import { chartFont, chartTypeRamp } from "./chartType";
import { drawMarkerPath } from "./chartMarks";
import { categoryIndex } from "./chartInk";

export type ChartLegendEntry = { label: string; color: string; shape?: string; glyph?: string };

/** Rounded-rect path (caller sets fill/stroke). */
export function roundedBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** One swatch per distinct category when color encodes more than one value. */
export function buildCategoricalLegendEntries(
  rows: unknown[][],
  cIdx: number,
  colors: string[],
): { label: string; color: string }[] | null {
  if (cIdx < 0) return null;
  const seen = categoryIndex(rows, cIdx);
  if (seen.size <= 1) return null;
  return [...seen.entries()].map(([label, i]) => ({ label, color: colors[i % colors.length]! }));
}

export type ChartLegendSwatch = { label: string; x: number; y: number; w: number; h: number };

/** Legend row label at canvas coordinates, if any swatch contains the point. */
export function pickLegendSwatch(x: number, y: number, swatches: ChartLegendSwatch[] | undefined): string | null {
  if (!swatches?.length) return null;
  for (const s of swatches) {
    if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s.label;
  }
  return null;
}

export function drawLegend(
  ctx: CanvasRenderingContext2D,
  entries: ChartLegendEntry[],
  position: string,
  w: number,
  h: number,
  /** Uniform inset, or the renderer's real plot rect (label gutters shift it). */
  pad: number | { left: number; top: number; right: number; bottom: number },
  fontFamily: string,
  themeBg = "#111114",
  themeBorder = "#2a2a30",
  themeText = "#e8e8ec",
  title?: string,
  /** Corners already holding other chrome (e.g. a map's size key) — auto skips them. */
  avoidCorners: readonly string[] = [],
  /** Normalized 0–1 placement when `position` is `custom` (share / drag). */
  offsets?: { x?: number; y?: number; width?: number; height?: number } | null,
  axisFontSize?: number,
): (ChartChromeLayout["legend"] & { swatches: ChartLegendSwatch[] }) | null {
  if (position === "none" || entries.length === 0) return null;
  const type = chartTypeRamp(axisFontSize);
  const lineH = type.legend + 8;
  const plot = typeof pad === "number" ? { left: pad, top: pad, right: w - pad, bottom: h - pad } : pad;
  const availableH = Math.min(h - 8, Math.max(64, plot.bottom - plot.top));
  const requestedH = Math.min(availableH, offsets?.height == null ? 232 : Math.max(64, offsets.height * h));
  const maxRows = Math.max(1, Math.min(offsets?.height == null ? 12 : entries.length, Math.floor((requestedH - 10) / lineH) - (title ? 1 : 0) - 1));
  const shown = entries.slice(0, maxRows);
  const extra = entries.length - shown.length;
  const font = chartFont(type.legend, fontFamily);
  const titleFont = chartFont(type.legendTitle, fontFamily, 600);
  const sw = 10;
  const maxText = Math.min(170, Math.max(60, (plot.right - plot.left) * 0.32));
  ctx.save();
  ctx.font = font;
  let textW = Math.max(...shown.map((e) => ctx.measureText(e.label).width), extra > 0 ? ctx.measureText(`+${extra} more`).width : 0);
  if (title) {
    ctx.font = titleFont;
    textW = Math.max(textW, ctx.measureText(title).width);
  }
  textW = Math.min(maxText, textW);
  const legendW = offsets?.width == null ? Math.ceil(10 + sw + 6 + textW + 10) : Math.min(w - 8, Math.max(76, offsets.width * w));
  textW = Math.max(12, legendW - 36);
  const rowsN = shown.length + (extra > 0 ? 1 : 0) + (title ? 1 : 0);
  const legendH = offsets?.height == null ? rowsN * lineH + 10 : requestedH;

  const inset = 8;
  const corners: Record<string, [number, number]> = {
    "top-right": [plot.right - legendW - inset, plot.top + inset],
    "top-left": [plot.left + inset, plot.top + inset],
    "bottom-right": [plot.right - legendW - inset, plot.bottom - legendH - inset],
    "bottom-left": [plot.left + inset, plot.bottom - legendH - inset],
    right: [plot.right - legendW - inset, Math.round(plot.top + (plot.bottom - plot.top - legendH) / 2)],
    bottom: [Math.round((plot.left + plot.right - legendW) / 2), plot.bottom - legendH - inset],
  };
  let [lx, ly] = corners[position] ?? corners["top-right"]!;
  if (position === "custom") {
    const plotW = Math.max(1, plot.right - plot.left - legendW);
    const plotH = Math.max(1, plot.bottom - plot.top - legendH);
    const ox = Math.min(1, Math.max(0, offsets?.x ?? 0.7));
    const oy = Math.min(1, Math.max(0, offsets?.y ?? 0.05));
    lx = plot.left + ox * plotW;
    ly = plot.top + oy * plotH;
  } else if (position === "auto") {
    const dpr = ctx.getTransform().a || 1;
    let best = Infinity;
    if (avoidCorners.includes("top-right")) [lx, ly] = corners["top-left"]!;
    for (const key of ["top-right", "top-left", "bottom-right", "bottom-left"].filter((k) => !avoidCorners.includes(k))) {
      const [cx, cy] = corners[key]!;
      try {
        const img = ctx.getImageData(Math.max(0, cx * dpr), Math.max(0, cy * dpr), Math.max(1, legendW * dpr), Math.max(1, legendH * dpr));
        const d = img.data;
        const hex = themeBg.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        const [br, bgG, bb] = hex ? [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16)] : [0, 0, 0];
        let ink = 0;
        for (let i = 0; i < d.length; i += 8) {
          if (d[i + 3]! < 16) continue;
          if (Math.abs(d[i]! - br) + Math.abs(d[i + 1]! - bgG) + Math.abs(d[i + 2]! - bb) > 60) ink++;
        }
        if (ink < best - 2) {
          best = ink;
          lx = cx;
          ly = cy;
        }
      } catch {
        break;
      }
    }
  }
  lx = Math.max(4, Math.min(w - legendW - 4, lx));
  ly = Math.max(4, Math.min(h - legendH - 4, ly));

  ctx.globalAlpha = 0.97;
  ctx.fillStyle = themeBg;
  ctx.strokeStyle = themeBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  roundedBox(ctx, lx, ly, legendW, legendH, 5);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let ey = ly + 5 + lineH / 2;
  if (title) {
    ctx.font = titleFont;
    ctx.fillStyle = themeText;
    ctx.fillText(fitTextEllipsis(ctx, title, legendW - 20), lx + 10, ey);
    ey += lineH;
  }
  ctx.font = font;
  const swatches: ChartLegendSwatch[] = [];
  for (const e of shown) {
    swatches.push({ label: e.label, x: lx + 8, y: ey - lineH / 2 + 1, w: legendW - 16, h: lineH - 2 });
    if (e.glyph) {
      ctx.font = `${Math.max(11, type.legend + 2)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(e.glyph, lx + 10 + sw / 2, ey);
      ctx.textAlign = "left";
      ctx.font = font;
    } else if (e.shape) {
      ctx.fillStyle = e.color;
      ctx.beginPath();
      drawMarkerPath(ctx, e.shape, lx + 10 + sw / 2, ey, sw / 2);
      if (e.shape === "ring") {
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fill();
      }
    } else {
      ctx.fillStyle = e.color;
      ctx.beginPath();
      roundedBox(ctx, lx + 10, ey - sw / 2, sw, sw, 2);
      ctx.fill();
    }
    ctx.fillStyle = themeText;
    ctx.fillText(fitTextEllipsis(ctx, e.label, textW), lx + 10 + sw + 6, ey);
    ey += lineH;
  }
  if (extra > 0) {
    ctx.fillStyle = themeText;
    ctx.fillText(`+${extra} more`, lx + 10 + sw + 6, ey);
  }
  const rect = { x: lx, y: ly, w: legendW, h: legendH, swatches };
  ctx.restore();
  return rect;
}
