// Enrich native Vega SVG exports with Loom annotations & provide visual SVG fallback for canvas-only charts.
import type { CanvasAnnotation } from "./canvasArrangement";

export interface SvgAnnotationTheme {
  bg: string;
  border: string;
  text: string;
  accent?: string;
  warn?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function svgDimensions(svg: string): { width: number; height: number } {
  const vb = svg.match(/viewBox\s*=\s*"\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*"/i);
  if (vb) {
    const w = Number(vb[1]);
    const h = Number(vb[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { width: w, height: h };
  }
  const wm = svg.match(/\bwidth\s*=\s*"([\d.]+)"/i);
  const hm = svg.match(/\bheight\s*=\s*"([\d.]+)"/i);
  const w = wm ? Number(wm[1]) : 800;
  const h = hm ? Number(hm[1]) : 500;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 800,
    height: Number.isFinite(h) && h > 0 ? h : 500,
  };
}

function renderAnnotationGroup(
  annotations: CanvasAnnotation[],
  width: number,
  height: number,
  theme: SvgAnnotationTheme,
): string {
  if (!annotations.length) return "";
  const parts: string[] = [`<g class="loom-annotations">`];
  for (const a of annotations) {
    const stroke =
      a.tone === "accent"
        ? (theme.accent ?? theme.border)
        : a.tone === "warn"
          ? (theme.warn ?? "#d97706")
          : theme.border;
    const cx = a.x * width;
    const cy = a.y * height;
    if (a.arrowTo) {
      const tx = a.arrowTo.x * width;
      const ty = a.arrowTo.y * height;
      parts.push(
        `<line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" stroke-linecap="round"/>`,
      );
      parts.push(
        `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="3" fill="${escapeXml(stroke)}"/>`,
      );
    }
    const fs = Math.max(10, a.fontSize ?? 12);
    const boxW = Math.max(60, (a.width ?? 0.25) * width);
    const boxH = fs * 1.8 + 8;
    const rx = cx - boxW / 2;
    const ry = cy - boxH / 2;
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

export function injectAnnotationsIntoSvg(
  svg: string,
  annotations: CanvasAnnotation[],
  theme: SvgAnnotationTheme,
): string {
  if (!annotations.length) return svg;
  const closeIdx = svg.lastIndexOf("</svg>");
  if (closeIdx < 0) return svg;
  const { width, height } = svgDimensions(svg);
  const group = renderAnnotationGroup(annotations, width, height, theme);
  return `${svg.slice(0, closeIdx)}${group}${svg.slice(closeIdx)}`;
}

export function wrapSnapshotAsVisualSvg(
  dataUrl: string,
  width: number,
  height: number,
  annotations: CanvasAnnotation[] = [],
  theme: SvgAnnotationTheme = { bg: "#111827", border: "#475569", text: "#f8fafc", accent: "#38bdf8" },
): string {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const group = renderAnnotationGroup(annotations, safeW, safeH, theme);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${safeW} ${safeH}" width="${safeW}" height="${safeH}"><image href="${escapeXml(dataUrl)}" x="0" y="0" width="${safeW}" height="${safeH}" preserveAspectRatio="xMidYMid meet"/>${group}</svg>`;
}
