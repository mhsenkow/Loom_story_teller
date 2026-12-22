// =================================================================
// Loom — Chart plot insets (title / axes / frame → usable pad)
// =================================================================
// Canvas renderers take a single edge pad. Titles and axis labels must
// live inside that margin so marks never collide with chrome.
// =================================================================

import type { ChartKind } from "./recommendations";

/** Kinds with no edge axes — they don't need tick / axis-title gutters. */
const NON_CARTESIAN = new Set<ChartKind>([
  "pie", "treemap", "sunburst", "forceBubble", "sankey", "network", "arcDiagram", "radar", "funnel",
  // Maps and 3D scenes label inside their own frame
  "choropleth", "geoPoints", "geoBubbles", "geoHex", "globe", "globeTrail", "arcMap",
  "scatter3d", "trailRibbon", "quakeTerrain", "firefly", "loomWeave", "dataCube",
  // Glyph / radial creative kinds
  "chernoff", "glyphStar", "flower", "waffle", "isotype", "spiral", "radialBar", "chord",
  "calendar", "rose", "sparkGrid", "stripes", "wordCloud",
  // Pictorial art kinds paint their own frame
  "meadow", "bakedPie", "stainedGlass", "constellation", "treeRings", "crossStitch",
  "skyline", "solarSystem", "bookshelf",
  // Blob kinds paint their own frame (densityJelly keeps axes)
  "gooClusters", "voronoiTreemap", "cellCulture", "inkBlot", "slimeMold", "soapFoam", "amoeba",
  "pebbleCairn", "lavaLamp",
]);

/** Bottom of title band (px from canvas top) for each title layout. */
export function titleBandBottom(layout?: string): number {
  switch (layout) {
    case "ticket":
      return 62;
    case "slab":
      return 52;
    case "stack":
    case "spine":
      return 60;
    case "caption":
      return 52;
    default:
      return 58; // pair — room for a wrapped title + subtitle
  }
}

/** Whether the title block looks better centered on the canvas. */
export function titlePreferCenter(layout?: string): boolean {
  return layout === "pair" || layout === "slab" || layout === "caption" || !layout;
}

export function isCartesianKind(kind: ChartKind): boolean {
  return !NON_CARTESIAN.has(kind);
}

/** Bottom band reserved for the source / time footnote (axis titles sit above it). */
export const FOOTNOTE_BAND_PX = 44;

/** One-line footnote band used by compact capture chrome (wide link cards). */
export const FOOTNOTE_BAND_COMPACT_PX = 32;

// ---- Capture frame hint --------------------------------------------------
// Platform captures (capturePlatformPng / Share-ready preview) note the output
// preset here so stage layout and chart chrome can adapt while the frame is
// applied. Null outside a capture. Kept in this pure module so stage layout
// stays unit-testable without the store.

/** Preset heights (device px) below this get compact chrome: no subtitle, one-line footnote. */
export const COMPACT_CHROME_MAX_PRESET_H = 700;

export type CaptureFrameHint = {
  /** Output preset size in device pixels. */
  presetWidth: number;
  presetHeight: number;
};

let captureFrameHint: CaptureFrameHint | null = null;

export function setCaptureFrameHint(hint: CaptureFrameHint | null): void {
  captureFrameHint = hint;
}

export function getCaptureFrameHint(): CaptureFrameHint | null {
  return captureFrameHint;
}

/** True while a capture renders a short (link-card / X) preset — trims secondary chrome. */
export function isCompactCaptureChrome(hint: CaptureFrameHint | null = captureFrameHint): boolean {
  return !!hint && hint.presetHeight > 0 && hint.presetHeight < COMPACT_CHROME_MAX_PRESET_H;
}

/** True while any platform capture frame is applied. */
export function isCaptureFrameActive(): boolean {
  return captureFrameHint != null;
}

export type ChartMargins = { top: number; right: number; bottom: number; left: number };

/**
 * Per-side gutters so titles, ticks, axis names, and legends don't collide.
 * Uniform `resolveChartPad` uses the max side for mark renderers that still
 * expect a single inset (keeps the plot optically centered).
 */
export function resolveChartMargins(args: {
  kind: ChartKind;
  width: number;
  height: number;
  basePad: number;
  titleLayout?: string;
  tickRotation?: number;
  chartFrame?: string;
  isCompact?: boolean;
  legendPosition?: string | null;
  axisFontSize?: number;
  /** Reserve a caption strip for source lineage. */
  sourceFootnote?: boolean;
  /** Footer (default) or under the title band. */
  chromeInfoBand?: "footer" | "header";
  /** Extra top room when the title wraps to a second line above a subtitle. */
  titleWrapPx?: number;
}): ChartMargins {
  const {
    kind,
    width,
    height,
    basePad,
    titleLayout,
    tickRotation = 0,
    chartFrame = "focus",
    isCompact = false,
    legendPosition,
    axisFontSize = 12,
    sourceFootnote = false,
    chromeInfoBand = "footer",
  } = args;

  let base = basePad;
  if (chartFrame === "hero") base = Math.max(base, 56);
  if (chartFrame === "compact") base = Math.min(Math.max(base, 40), 46);
  if (isCompact && basePad <= 40) base = Math.min(base, 40);

  const cartesian = isCartesianKind(kind);
  const fs = Math.max(11, Number.isFinite(axisFontSize) ? axisFontSize : 12);
  const rot = Math.abs(tickRotation);
  // Tick stubs + label + axis field name below / beside the plot
  const tickBand = fs + 6;
  const fieldBand = fs + 4;
  const rotExtra = rot > 0 ? Math.sin((rot * Math.PI) / 180) * fs * 4.5 + 10 : 0;

  // Compact capture chrome drops the subtitle, so the title band only needs one line.
  const titleBand = isCompactCaptureChrome() ? Math.min(titleBandBottom(titleLayout), 44) : titleBandBottom(titleLayout);
  let top = Math.max(isCompactCaptureChrome() ? Math.min(base, 48) : base, titleBand + 4 + (args.titleWrapPx ?? 0));
  let bottom = cartesian
    ? Math.max(base * 0.85, 14 + tickBand + fieldBand + rotExtra)
    : Math.max(base * 0.55, 20);
  let left = cartesian
    ? Math.max(base * 0.9, 18 + tickBand + fieldBand + 4)
    : Math.max(base * 0.55, 20);
  let right = Math.max(base * 0.55, cartesian ? 20 : 18);

  // Credit + optional time / color lines — footer under the plot, or header under the title
  if (sourceFootnote) {
    const footnoteBand = (isCompactCaptureChrome() ? FOOTNOTE_BAND_COMPACT_PX : FOOTNOTE_BAND_PX) + Math.max(0, fs - 12) * 2;
    if (chromeInfoBand === "header") top += footnoteBand;
    else bottom += footnoteBand;
  }

  // Legend floats inside the plot; only nudge when it would crowd the edge
  if (legendPosition === "right" || legendPosition === "top-right") {
    right = Math.max(right, 28);
  }
  if (legendPosition === "bottom") {
    bottom = Math.max(bottom, 14 + tickBand + fieldBand + 8 + (sourceFootnote ? 28 : 0));
  }

  // Keep a usable plot (≥40% of short side); shrink gutters proportionally if needed
  const short = Math.min(width, height);
  if (short > 0) {
    const minPlot = short * 0.4;
    const hPad = left + right;
    const vPad = top + bottom;
    if (width - hPad < minPlot && hPad > 0) {
      const scale = Math.max(0.55, (width - minPlot) / hPad);
      left = Math.max(28, Math.floor(left * scale));
      right = Math.max(16, Math.floor(right * scale));
    }
    if (height - vPad < minPlot && vPad > 0) {
      const scale = Math.max(0.55, (height - minPlot) / vPad);
      top = Math.max(32, Math.floor(top * scale));
      bottom = Math.max(28, Math.floor(bottom * scale));
    }
  }

  return {
    top: Math.round(Math.max(32, top)),
    right: Math.round(Math.max(16, right)),
    bottom: Math.round(Math.max(28, bottom)),
    left: Math.round(Math.max(28, left)),
  };
}

/**
 * Resolve a single edge pad that clears title + axis chrome while keeping
 * a usable plot. Prefer `resolveChartMargins` for chrome; this max-side
 * value keeps mark renderers centered and collision-free.
 */
export function resolveChartPad(args: {
  kind: ChartKind;
  width: number;
  height: number;
  basePad: number;
  titleLayout?: string;
  tickRotation?: number;
  chartFrame?: string;
  isCompact?: boolean;
  legendPosition?: string | null;
  axisFontSize?: number;
  sourceFootnote?: boolean;
  chromeInfoBand?: "footer" | "header";
  titleWrapPx?: number;
}): number {
  const m = resolveChartMargins(args);
  // Balanced inset: bias toward the larger gutters so labels never clip,
  // but don't let a fat left margin empty the whole right side.
  const pad = Math.max(
    Math.ceil((m.left + m.right) / 2 + Math.abs(m.left - m.right) * 0.35),
    Math.ceil((m.top + m.bottom) / 2 + Math.abs(m.top - m.bottom) * 0.35),
    m.top * 0.92,
    m.bottom * 0.92,
    m.left * 0.92,
  );
  return Math.round(Math.max(32, pad));
}

export { fitTextEllipsis } from "./chartText";

/**
 * Density-aware mark radii + opacity for scatter / bubble.
 * Caps total painted area so 10k+ points don't become opaque blobs.
 */
export function densityAwarePointMarks(args: {
  n: number;
  plotW: number;
  plotH: number;
  hasSizeEncoding?: boolean;
  sizeScale?: number;
  /** Base radius hint from Visual → Point size (default ~12 → ~3px). */
  pointSize?: number;
  opacity?: number;
  /** When false, opacity is auto-lowered for dense plots. */
  opacityUserSet?: boolean;
}): {
  minR: number;
  maxR: number;
  opacity: number;
  thinned: boolean;
  drawStroke: boolean;
} {
  const {
    n,
    plotW,
    plotH,
    hasSizeEncoding = false,
    sizeScale = 1,
    pointSize = 12,
    opacity,
    opacityUserSet = false,
  } = args;

  const plotArea = Math.max(1, plotW * plotH);
  const short = Math.max(1, Math.min(plotW, plotH));
  const count = Math.max(1, n);

  // Target fraction of plot covered by all mark disks combined
  const targetFill =
    count >= 12000 ? 0.05 :
    count >= 6000 ? 0.07 :
    count >= 2500 ? 0.11 :
    count >= 1000 ? 0.16 :
    count >= 400 ? 0.22 :
    0.3;

  const avgR = Math.sqrt((targetFill * plotArea) / (Math.PI * count));
  const hardCap =
    short * (
      count >= 8000 ? 0.01 :
      count >= 3000 ? 0.016 :
      count >= 1200 ? 0.024 :
      0.038
    );

  const sizeMul = Math.max(0.35, Math.min(2.5, sizeScale)) * (pointSize / 12);
  let maxR = Math.min(hardCap, avgR * (hasSizeEncoding ? 2.2 : 1.3)) * sizeMul;
  const minR = hasSizeEncoding
    ? Math.max(0.6, Math.min(avgR * 0.35, maxR * 0.4)) * sizeMul
    : Math.max(0.6, Math.min(avgR, maxR)) * sizeMul;

  maxR = Math.max(minR + 0.35, Math.min(maxR, short * 0.035 * sizeMul));

  const autoOpacity =
    count >= 12000 ? 0.16 :
    count >= 6000 ? 0.24 :
    count >= 2500 ? 0.35 :
    count >= 1000 ? 0.48 :
    0.65;

  const thinned = count >= 800;
  const resolvedOpacity = opacityUserSet && opacity != null
    ? opacity
    : Math.min(opacity ?? autoOpacity, autoOpacity);

  return {
    minR,
    maxR,
    opacity: resolvedOpacity,
    thinned,
    drawStroke: count < 1200 && maxR >= 2.5,
  };
}

/**
 * Stride-sample rows for dense overviews. Zoom scale raises the budget
 * (scale²) so zooming in reveals more points without a full reload.
 */
export function subsampleRowsForDensity<T>(
  rows: T[],
  maxPoints = 3500,
  zoomScale = 1,
  sourceIndices?: number[],
): { rows: T[]; sourceIndices?: number[]; sampled: boolean; shown: number; total: number } {
  const total = rows.length;
  const budget = Math.min(
    total,
    Math.round(maxPoints * Math.min(6, Math.max(1, zoomScale * zoomScale))),
  );
  if (total <= budget) {
    return {
      rows,
      sourceIndices: sourceIndices ? [...sourceIndices] : undefined,
      sampled: false,
      shown: total,
      total,
    };
  }
  const stride = total / budget;
  const out: T[] = new Array(budget);
  const outIdx = sourceIndices ? new Array<number>(budget) : undefined;
  for (let i = 0; i < budget; i++) {
    const j = Math.min(total - 1, Math.floor(i * stride + 0.5));
    out[i] = rows[j]!;
    if (outIdx) outIdx[i] = sourceIndices![j]!;
  }
  return { rows: out, sourceIndices: outIdx, sampled: true, shown: budget, total };
}

/** Title baseline Y positions that stay inside the top pad band. */
export function titlePositions(pad: number, layout?: string): { titleY: number; subtitleY: number; ticketH: number } {
  const band = Math.min(pad - 8, titleBandBottom(layout));
  // Compact capture chrome: a single title line centred in its (shorter) band.
  if (isCompactCaptureChrome() && layout !== "ticket") {
    return { titleY: Math.max(22, Math.min(30, band * 0.68)), subtitleY: 0, ticketH: 0 };
  }
  // Sit titles in the upper third of the band with even subtitle spacing
  switch (layout) {
    case "slab":
      return { titleY: Math.min(30, band * 0.55), subtitleY: 0, ticketH: 0 };
    case "ticket":
      return {
        titleY: Math.min(24, band * 0.42),
        subtitleY: Math.min(40, band - 8),
        ticketH: Math.min(38, band - 10),
      };
    case "stack":
    case "spine":
      return {
        titleY: Math.min(22, band * 0.38),
        subtitleY: Math.min(40, band - 10),
        ticketH: 0,
      };
    case "caption":
      return {
        titleY: Math.min(20, band * 0.36),
        subtitleY: Math.min(36, band - 10),
        ticketH: 0,
      };
    default:
      return {
        titleY: Math.min(26, band * 0.42),
        subtitleY: Math.min(44, band - 8),
        ticketH: 0,
      };
  }
}

/** Pick black or white ink for labels on a fill (WCAG-ish relative luminance). */
export function contrastingInk(hex: string): string {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return "#ffffff";
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L =
    0.2126 * lin(parseInt(m[1], 16)) +
    0.7152 * lin(parseInt(m[2], 16)) +
    0.0722 * lin(parseInt(m[3], 16));
  // Choose the higher-contrast endpoint, including mid-tone orange / blue fills.
  return L > 0.179 ? "#000000" : "#ffffff";
}

/** Soften or deepen a theme bg for radial chart atmospheres. */
export function blendToward(hex: string, amount: number, toward: "black" | "white"): string {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return hex;
  const target = toward === "white" ? 255 : 0;
  const mix = (c: number) => Math.round(c + (target - c) * amount);
  const r = mix(parseInt(m[1], 16));
  const g = mix(parseInt(m[2], 16));
  const b = mix(parseInt(m[3], 16));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export function isLightHex(hex: string): boolean {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return false;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L =
    0.2126 * lin(parseInt(m[1], 16)) +
    0.7152 * lin(parseInt(m[2], 16)) +
    0.0722 * lin(parseInt(m[3], 16));
  return L > 0.42;
}
