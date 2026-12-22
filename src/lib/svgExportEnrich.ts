// Enrich native Vega SVG exports with Loom annotations & provide visual SVG fallback for canvas-only charts.
import type { CanvasAnnotation } from "./canvasArrangement";

export interface SvgAnnotationTheme {
  bg: string;
  border: string;
  text: string;
  accent?: string;
  warn?: string;
}

export interface SvgRefLine {
  id?: string;
  axis: "x" | "y";
  value: number;
  value2?: number;
  label?: string;
}

export interface SvgPlotBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  /** Measure axis orientation (`"x"` on horizontal bars/lollipops). Defaults to `"y"`. */
  valueAxis?: "x" | "y";
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

function fmtRefNum(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  if (Number.isInteger(v)) return String(v);
  return abs < 0.01 ? v.toPrecision(2) : v.toFixed(abs < 10 ? 2 : 1).replace(/\.?0+$/, "");
}

function svgDimensions(svg: string): { width: number; height: number } {
  const num = `[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?`;
  const vb = svg.match(new RegExp(`viewBox\\s*=\\s*["']\\s*${num}[\\s,]+${num}[\\s,]+(${num})[\\s,]+(${num})\\s*["']`, "i"));
  if (vb) {
    const w = Number(vb[1]);
    const h = Number(vb[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { width: w, height: h };
  }
  const wm = svg.match(new RegExp(`\\bwidth\\s*=\\s*["'](${num})(?:px)?["']`, "i"));
  const hm = svg.match(new RegExp(`\\bheight\\s*=\\s*["'](${num})(?:px)?["']`, "i"));
  const w = wm ? Number(wm[1]) : 800;
  const h = hm ? Number(hm[1]) : 500;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 800,
    height: Number.isFinite(h) && h > 0 ? h : 500,
  };
}

function lastSvgCloseIndex(svg: string): number {
  let idx = -1;
  const re = /<\/svg\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg)) !== null) idx = m.index;
  return idx;
}

function renderAnnotationGroup(
  annotations: CanvasAnnotation[],
  width: number,
  height: number,
  theme: SvgAnnotationTheme,
): string {
  const safeW = Number.isFinite(width) && width > 0 ? width : 800;
  const safeH = Number.isFinite(height) && height > 0 ? height : 500;
  const valid = annotations.filter((a) => Number.isFinite(a.x) && Number.isFinite(a.y));
  if (!valid.length) return "";
  const parts: string[] = [`<g class="loom-annotations">`];
  for (const a of valid) {
    const stroke =
      a.tone === "accent"
        ? (theme.accent ?? theme.border)
        : a.tone === "warn"
          ? (theme.warn ?? "#d97706")
          : theme.border;
    const cx = clamp01(a.x) * safeW;
    const cy = clamp01(a.y) * safeH;
    if (a.arrowTo && Number.isFinite(a.arrowTo.x) && Number.isFinite(a.arrowTo.y)) {
      const tx = clamp01(a.arrowTo.x) * safeW;
      const ty = clamp01(a.arrowTo.y) * safeH;
      parts.push(
        `<line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" stroke-linecap="round"/>`,
      );
      parts.push(
        `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="3" fill="${escapeXml(stroke)}"/>`,
      );
    }
    const rawFs = Number.isFinite(a.fontSize) ? a.fontSize! : 12;
    const fs = Math.max(8, Math.min(32, rawFs));
    const rawFrac = Number.isFinite(a.width) ? a.width! : 0.25;
    const boxW = Math.min(safeW, Math.max(60, Math.max(0.05, Math.min(1, rawFrac)) * safeW));
    const boxH = Math.min(safeH, fs * 1.8 + 8);
    const rx = Math.max(0, Math.min(safeW - boxW, cx - boxW / 2));
    const ry = Math.max(0, Math.min(safeH - boxH, cy - boxH / 2));
    parts.push(
      `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="4" fill="${escapeXml(theme.bg)}" stroke="${escapeXml(stroke)}" stroke-width="1.2"/>`,
    );
    parts.push(
      `<text x="${(rx + 8).toFixed(1)}" y="${(ry + fs + 4).toFixed(1)}" fill="${escapeXml(theme.text)}" font-family="system-ui, sans-serif" font-size="${fs}">${escapeXml(a.text)}</text>`,
    );
  }
  parts.push(`</g>`);
  return parts.join("");
}

function renderRefLinesGroup(
  refLines: SvgRefLine[],
  bounds: SvgPlotBounds,
  theme: SvgAnnotationTheme,
): string {
  if (!refLines.length) return "";
  const { left, top, right, bottom, xMin, xMax, yMin, yMax } = bounds;
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) return "";

  const plotW = right - left;
  const plotH = bottom - top;
  const mapVal = (axis: "x" | "y", val: number): number | null => {
    if (!Number.isFinite(val)) return null;
    if (axis === "x") {
      if (xMin == null || xMax == null || !Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax === xMin) return null;
      return left + ((val - xMin) / (xMax - xMin)) * plotW;
    }
    if (yMin == null || yMax == null || !Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax === yMin) return null;
    return bottom - ((val - yMin) / (yMax - yMin)) * plotH;
  };

  const parts: string[] = [];
  const pillH = 17;
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const stroke = theme.accent ?? theme.text;
  const minX = left + 4;
  const maxX = Math.max(minX, right - 4);
  const minY = top + 4;
  const maxY = Math.max(minY, bottom - 4);

  for (const line of refLines) {
    if (!Number.isFinite(line.value)) continue;
    const axis: "x" | "y" = line.axis === "y" ? (bounds.valueAxis ?? "y") : bounds.valueAxis === "x" ? "y" : "x";
    const isBand = line.value2 != null && Number.isFinite(line.value2);
    let labelText: string | null = null;
    let anchorX = 0;
    let anchorY = 0;

    if (isBand) {
      const lo = Math.min(line.value, line.value2!);
      const hi = Math.max(line.value, line.value2!);
      const p0 = mapVal(axis, lo);
      const p1 = mapVal(axis, hi);
      if (p0 == null || p1 == null) continue;
      if (axis === "x") {
        const bx0 = Math.max(left, Math.min(p0, p1));
        const bx1 = Math.min(right, Math.max(p0, p1));
        if (bx1 - bx0 < 0.5) continue;
        parts.push(
          `<rect x="${bx0.toFixed(1)}" y="${top.toFixed(1)}" width="${(bx1 - bx0).toFixed(1)}" height="${plotH.toFixed(1)}" fill="${escapeXml(stroke)}" fill-opacity="0.12"/>`,
        );
        anchorX = bx0 + 4;
        anchorY = top + 4;
      } else {
        const by0 = Math.max(top, Math.min(p0, p1));
        const by1 = Math.min(bottom, Math.max(p0, p1));
        if (by1 - by0 < 0.5) continue;
        parts.push(
          `<rect x="${left.toFixed(1)}" y="${by0.toFixed(1)}" width="${plotW.toFixed(1)}" height="${(by1 - by0).toFixed(1)}" fill="${escapeXml(stroke)}" fill-opacity="0.12"/>`,
        );
        anchorX = right - 4;
        anchorY = by0 + 2;
      }
      labelText = `${line.label?.trim() || "Band"} · ${fmtRefNum(lo)}–${fmtRefNum(hi)}`;
    } else {
      const p = mapVal(axis, line.value);
      if (p == null) continue;
      const inside = axis === "x" ? p >= left - 0.5 && p <= right + 0.5 : p >= top - 0.5 && p <= bottom + 0.5;
      if (!inside) continue;
      if (axis === "x") {
        parts.push(
          `<line x1="${p.toFixed(1)}" y1="${top.toFixed(1)}" x2="${p.toFixed(1)}" y2="${bottom.toFixed(1)}" stroke="${escapeXml(theme.text)}" stroke-opacity="0.75" stroke-width="1.25" stroke-dasharray="5 4"/>`,
        );
        anchorX = p + 4;
        anchorY = top + 4;
      } else {
        parts.push(
          `<line x1="${left.toFixed(1)}" y1="${p.toFixed(1)}" x2="${right.toFixed(1)}" y2="${p.toFixed(1)}" stroke="${escapeXml(theme.text)}" stroke-opacity="0.75" stroke-width="1.25" stroke-dasharray="5 4"/>`,
        );
        anchorX = right - 4;
        anchorY = p - pillH - 2;
      }
      labelText = `${line.label?.trim() || "Ref"} · ${fmtRefNum(line.value)}`;
    }

    if (labelText) {
      const pillW = Math.min(Math.max(40, maxX - minX), Math.max(48, labelText.length * 6.2 + 12));
      let bx = axis === "x" ? anchorX : anchorX - pillW;
      let by = anchorY;
      // Flip inside bounds near plot borders.
      if (bx + pillW > maxX) bx = axis === "x" ? anchorX - 8 - pillW : maxX - pillW;
      if (bx < minX) bx = minX;
      if (by < minY) by = isBand ? minY : by + pillH + 4;
      if (by + pillH > maxY) by = Math.max(minY, maxY - pillH);

      // Stack colliding pills by pillH + 3px.
      let tries = 0;
      while (
        tries < 8 &&
        placed.some((r) => bx < r.x1 && bx + pillW > r.x0 && by < r.y1 && by + pillH > r.y0)
      ) {
        const nextY = by + pillH + 3;
        by = nextY + pillH <= maxY ? nextY : Math.max(minY, by - pillH - 3);
        tries++;
      }
      placed.push({ x0: bx, y0: by, x1: bx + pillW, y1: by + pillH });
      parts.push(
        `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH}" rx="4" fill="${escapeXml(theme.bg)}" fill-opacity="0.92" stroke="${escapeXml(theme.border)}" stroke-width="0.75"/>`,
      );
      parts.push(
        `<text x="${(bx + 6).toFixed(1)}" y="${(by + pillH / 2 + 3.5).toFixed(1)}" fill="${escapeXml(theme.text)}" font-family="system-ui, sans-serif" font-size="10">${escapeXml(labelText)}</text>`,
      );
    }
  }
  return parts.length ? `<g class="loom-ref-lines">${parts.join("")}</g>` : "";
}

export function injectRefLinesIntoSvg(
  svg: string,
  refLines: SvgRefLine[],
  bounds: SvgPlotBounds,
  theme: SvgAnnotationTheme,
): string {
  if (!refLines.length) return svg;
  const closeIdx = lastSvgCloseIndex(svg);
  if (closeIdx < 0) return svg;
  const group = renderRefLinesGroup(refLines, bounds, theme);
  if (!group) return svg;
  return `${svg.slice(0, closeIdx)}${group}${svg.slice(closeIdx)}`;
}

export function injectAnnotationsIntoSvg(
  svg: string,
  annotations: CanvasAnnotation[],
  theme: SvgAnnotationTheme,
): string {
  if (!annotations.length) return svg;
  const closeIdx = lastSvgCloseIndex(svg);
  if (closeIdx < 0) return svg;
  const { width, height } = svgDimensions(svg);
  const group = renderAnnotationGroup(annotations, width, height, theme);
  if (!group) return svg;
  return `${svg.slice(0, closeIdx)}${group}${svg.slice(closeIdx)}`;
}

export function wrapSnapshotAsVisualSvg(
  dataUrl: string,
  width: number,
  height: number,
  annotations: CanvasAnnotation[] = [],
  theme: SvgAnnotationTheme = { bg: "#111827", border: "#475569", text: "#f8fafc", accent: "#38bdf8" },
  refLines: SvgRefLine[] = [],
  refBounds?: SvgPlotBounds,
): string {
  const safeW = Number.isFinite(width) ? Math.max(1, Math.round(width)) : 800;
  const safeH = Number.isFinite(height) ? Math.max(1, Math.round(height)) : 500;
  const refGroup = refLines.length && refBounds ? renderRefLinesGroup(refLines, refBounds, theme) : "";
  const annGroup = renderAnnotationGroup(annotations, safeW, safeH, theme);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${safeW} ${safeH}" width="${safeW}" height="${safeH}"><image href="${escapeXml(dataUrl)}" x="0" y="0" width="${safeW}" height="${safeH}" preserveAspectRatio="xMidYMid meet"/>${refGroup}${annGroup}</svg>`;
}
