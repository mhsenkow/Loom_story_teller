// =================================================================
// Loom — Link card renderer (og:image / twitter:image, 1200×627)
// =================================================================
// A purpose-built share card instead of a screenshot of the stage. The active
// chart is repainted offscreen at card size (paintChartBody) with a big
// headline, an insight line, source + date and the Loom mark. Phones and
// desktop produce the same card, so LinkedIn / X / Slack / iMessage unfurls
// read the same everywhere.
//
//   ┌──────────────────────────────────────────────── 1200 ┐
//   │ Headline 44–52px (≤ 2 lines)                ◆ Loom  │ 24–104
//   │ Insight line 27px                                   │
//   │ ┌──────────────── chart, logical scale ~1.8 ──────┐ │ ≈118
//   │ │        centre 627×627 square is all data        │ │
//   │ └─────────────────────────────────────────────────┘ │ H−56
//   │ [X domain chip — kept clear]     Source · Dec 2026  │
//   └──────────────────────────────────────────────── 627 ┘
//
// Numbers stay truthful: the body is the same renderer as the stage, only
// larger. Placeholder states ("needs an order or time column") never become
// the card; they produce a text-only card instead.
// =================================================================
import type { ChartRecommendation } from "./recommendations";
import type { ChartRenderOpts } from "./chartRenderTypes";
import type { ThemeUiColors } from "./chartPalettes";
import { isArtChartKind } from "./artChartKinds";
import { isBlobChartKind } from "./blobChartKinds";
import { blobToDataUrl, isLightColor, sampleEdgeColor } from "./socialExport";
import { paintChartBody, type PaintChartBodyResult } from "@/components/chartView/paintChartBody";
import type { AtlasBundle } from "./geoAtlas";

// ---- Card geometry -------------------------------------------------------

export const LINK_CARD_W = 1200;
export const LINK_CARD_H = 627;
export const LINK_CARD_MARGIN = 40;
/** Unfurlers (WhatsApp, iMessage) drop or downscale images past ~300 KB. */
export const LINK_CARD_BUDGET_BYTES = 250 * 1024;
/** JPEG qualities tried in order until the card fits the byte budget. */
export const LINK_CARD_QUALITY_STEPS = [0.86, 0.78, 0.7] as const;
/** X overlays its domain chip on the bottom-left; nothing important goes here. */
export const X_SAFE_CORNER = { x: 0, w: 320, h: 60 } as const;

/** Brand glyph tints (static OG card art, not app UI). */
const BRAND_ORANGE = "#e8792f";
const BRAND_BLUE = "#4a78b8";
const BRAND_GREEN = "#4f9a5c";
const CARD_FONT_STACK = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

export type CardFamily = "chart" | "slab" | "split";

export interface CardRule {
  family: CardFamily;
  /** Logical → device scale for the chart body. */
  scale: number;
  /** Max data labels painted on the card. */
  labelBudget: number;
  /** Minimum data-label size in device px. */
  labelDevicePx: number;
  /** The renderer draws its own legend (and centres itself) inside the full rect. */
  ownLegend?: boolean;
}

/** Slab renderers whose labels stay inset from the slab edge, so the slab can bleed off-card. */
const SLAB_BLEED_KINDS = new Set(["slimeMold"]);

/** Pie-like kinds: the shape sits in the centre square, the key on the side. */
const PIE_LIKE = new Set(["pie", "sunburst", "bakedPie", "radialBar", "rose", "windRose", "waffle", "chord"]);

/**
 * Per-kind card rules (card#7). Picture / blob kinds bleed edge to edge under
 * a scrim; pie-like kinds split; everything else is a framed chart.
 */
export function cardRuleFor(kind: string): CardRule {
  if (kind === "bakedPie") return { family: "split", scale: 1.75, labelBudget: 6, labelDevicePx: 21, ownLegend: true };
  if (PIE_LIKE.has(kind)) return { family: "split", scale: 1.75, labelBudget: 6, labelDevicePx: 21 };
  if (isArtChartKind(kind) || isBlobChartKind(kind)) return { family: "slab", scale: 1.7, labelBudget: 7, labelDevicePx: 21 };
  return { family: "chart", scale: 1.8, labelBudget: 8, labelDevicePx: 20 };
}

export type CardRect = { x: number; y: number; w: number; h: number };

export interface LinkCardLayout {
  W: number;
  H: number;
  family: CardFamily;
  headline: { lines: string[]; fontPx: number; lineH: number; x: number; top: number; maxW: number };
  /** Insight line(s): under the headline, or the left column on split cards. */
  insight: { lines: string[]; fontPx: number; lineH: number; x: number; top: number; maxW: number } | null;
  /** Chart body rect in card pixels (slab bleeds past the side edges). */
  chart: CardRect;
  /** Split cards: the centred square the shape is drawn into (when the card draws the legend). */
  square: CardRect | null;
  /** Split cards: legend column right of the square. */
  legend: CardRect | null;
  brand: { right: number; cy: number; glyph: number; fontPx: number; width: number };
  meta: { right: number; baseline: number; fontPx: number; maxW: number };
  xSafe: CardRect;
}

/** Width of `text` at `fontPx` / `weight` (canvas measureText in practice). */
export type TextMeasure = (text: string, fontPx: number, weight: number) => number;

/** Word-wrap into at most `maxLines`; the last line ends with "…" when text overflows. */
export function wrapLines(measure: TextMeasure, text: string, maxW: number, fontPx: number, weight: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || maxLines < 1) return [];
  const lines: string[] = [];
  let cur = "";
  let i = 0;
  for (; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i]!;
    if (!cur || measure(next, fontPx, weight) <= maxW) {
      cur = next;
      continue;
    }
    lines.push(cur);
    cur = words[i]!;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && cur) {
    lines.push(cur);
    cur = "";
    i = words.length;
  }
  const overflow = i < words.length;
  const out = lines.slice(0, maxLines).map((l) => fitWithEllipsis(measure, l, maxW, fontPx, weight));
  if (overflow && out.length) {
    const last = out[out.length - 1]!.replace(/…$/, "");
    out[out.length - 1] = fitWithEllipsis(measure, `${last}…`, maxW, fontPx, weight, true);
  }
  return out;
}

function fitWithEllipsis(measure: TextMeasure, text: string, maxW: number, fontPx: number, weight: number, force = false): string {
  if (!force && measure(text, fontPx, weight) <= maxW) return text;
  let base = text.replace(/…$/, "");
  while (base.length > 1 && measure(`${base}…`, fontPx, weight) > maxW) base = base.slice(0, -1);
  return `${base.trimEnd()}…`;
}

/** Brand block width for a measure (glyph + gap + "Loom"). */
export function brandWidth(measure: TextMeasure, fontPx = 24, glyph = 30): number {
  return glyph + 10 + measure("Loom", fontPx, 700);
}

/**
 * Card layout (card#6): margins, type sizes, chart rect, brand, meta and the
 * X-safe corner. Pure — tests drive it with a fake measure.
 */
export function computeLinkCardLayout(args: {
  family: CardFamily;
  headline: string;
  insight?: string | null;
  measure: TextMeasure;
  W?: number;
  H?: number;
}): LinkCardLayout {
  const W = args.W ?? LINK_CARD_W;
  const H = args.H ?? LINK_CARD_H;
  const M = LINK_CARD_MARGIN;
  const { measure, family } = args;
  const brandFont = 24;
  const glyph = 30;
  const bw = brandWidth(measure, brandFont, glyph);
  const headMaxW = W - 2 * M - bw - 28;
  const text = args.headline.trim() || "Loom chart";

  // Largest size that fits on one line; otherwise 44px over two lines.
  let fontPx = 52;
  let lines: string[] = [];
  for (const size of [52, 48, 44]) {
    if (measure(text, size, 700) <= headMaxW) {
      fontPx = size;
      lines = [text];
      break;
    }
  }
  if (!lines.length) {
    fontPx = 44;
    lines = wrapLines(measure, text, headMaxW, fontPx, 700, 2);
  }
  // Two-line headlines set tighter so the chart keeps ≥ 65% of the card.
  const lineH = Math.round(fontPx * (lines.length > 1 ? 1.04 : 1.1));
  const headTop = 24;
  const headBottom = headTop + lines.length * lineH;
  const metaFont = 19;
  // Chart rect stops above the X-safe corner (bottom 60px).
  const bottom = H - X_SAFE_CORNER.h;

  const insightText = (args.insight ?? "").trim();
  let insight: LinkCardLayout["insight"] = null;
  let chartTop = Math.max(headBottom + 10, 104);
  let square: CardRect | null = null;
  let legend: CardRect | null = null;
  let chart: CardRect;

  if (family === "split") {
    chart = { x: M, y: chartTop, w: W - 2 * M, h: bottom - chartTop };
    const side = Math.min(chart.h, W - 2 * M);
    square = { x: Math.round(W / 2 - side / 2), y: chart.y, w: side, h: side };
    legend = { x: square.x + square.w + 28, y: chart.y, w: W - M - (square.x + square.w + 28), h: chart.h };
    if (insightText) {
      const colW = square.x - M - 28;
      const iFont = 26;
      const iLines = colW > 120 ? wrapLines(measure, insightText, colW, iFont, 500, 6) : [];
      if (iLines.length) insight = { lines: iLines, fontPx: iFont, lineH: Math.round(iFont * 1.3), x: M, top: chart.y + 8, maxW: colW };
    }
  } else {
    if (insightText && lines.length === 1) {
      const iFont = 27;
      const iLineH = 34;
      const iLines = wrapLines(measure, insightText, W - 2 * M - bw - 28, iFont, 500, 1);
      insight = { lines: iLines, fontPx: iFont, lineH: iLineH, x: M, top: headBottom + 2, maxW: W - 2 * M - bw - 28 };
      chartTop = Math.max(headBottom + 2 + iLineH + 8, 118);
    }
    if (family === "slab") {
      // Picture kinds bleed past the side edges; the card matte is the slab colour.
      const bleed = 30;
      chart = { x: -bleed, y: chartTop - 6, w: W + 2 * bleed, h: bottom - (chartTop - 6) };
    } else {
      chart = { x: M, y: chartTop, w: W - 2 * M, h: bottom - chartTop };
    }
  }

  return {
    W,
    H,
    family,
    headline: { lines, fontPx, lineH, x: M, top: headTop, maxW: headMaxW },
    insight,
    chart,
    square,
    legend,
    brand: { right: W - M, cy: headTop + lineH / 2, glyph, fontPx: brandFont, width: bw },
    meta: { right: W - M, baseline: H - 20, fontPx: metaFont, maxW: W - M - (X_SAFE_CORNER.w + 20) },
    xSafe: { x: X_SAFE_CORNER.x, y: H - X_SAFE_CORNER.h, w: X_SAFE_CORNER.w, h: X_SAFE_CORNER.h },
  };
}

/** Fraction of the card covered by the visible part of a rect. */
export function cardCoverage(rect: CardRect, W = LINK_CARD_W, H = LINK_CARD_H): number {
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(W, rect.x + rect.w);
  const y1 = Math.min(H, rect.y + rect.h);
  return Math.max(0, x1 - x0) * Math.max(0, y1 - y0) / (W * H);
}

/** True when two rects overlap (used to keep the X-safe corner clear). */
export function rectsOverlap(a: CardRect, b: CardRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** "2026-12-21" / Date → "Dec 21, 2026"; other strings pass through. */
export function formatCardDate(date?: string | Date | null): string {
  if (!date) return "";
  const d = date instanceof Date ? date : /^\d{4}-\d{2}-\d{2}/.test(date) ? new Date(date.length === 10 ? `${date}T12:00:00Z` : date) : null;
  if (!d) return String(date).trim();
  if (Number.isNaN(d.getTime())) return "";
  // A bare YYYY-MM-DD is a calendar day (pinned to UTC noon above); timestamps print in the sharer's local day.
  const dayOnly = typeof date === "string" && date.length === 10;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...(dayOnly ? { timeZone: "UTC" } : {}) });
}

// ---- JPEG budget -----------------------------------------------------------

type ToBlobCanvas = { toBlob: (cb: (b: Blob | null) => void, type?: string, quality?: number) => void };

/**
 * Encode as JPEG, stepping quality down (0.86 → 0.78 → 0.7) until the bytes
 * fit the budget (card#8). Returns the smallest attempt if none fits.
 */
export async function encodeCardJpeg(
  canvas: ToBlobCanvas,
  budget = LINK_CARD_BUDGET_BYTES,
  steps: readonly number[] = LINK_CARD_QUALITY_STEPS,
): Promise<{ blob: Blob; quality: number } | null> {
  let best: { blob: Blob; quality: number } | null = null;
  for (const q of steps) {
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), "image/jpeg", q);
      } catch {
        resolve(null);
      }
    });
    if (!blob) continue;
    if (!best || blob.size < best.blob.size) best = { blob, quality: q };
    if (blob.size <= budget) return { blob, quality: q };
  }
  return best;
}

// ---- Drawing -------------------------------------------------------------------

function canvasMeasure(ctx: CanvasRenderingContext2D, family: string): TextMeasure {
  return (text, px, weight) => {
    ctx.font = `${weight} ${px}px ${family}`;
    return ctx.measureText(text).width;
  };
}

function fontStack(fontFamily?: string | null): string {
  const f = (fontFamily ?? "").trim();
  if (!f) return `Inter, ${CARD_FONT_STACK}`;
  return `${/[\s,]/.test(f) && !/^['"]/.test(f) && !f.includes(",") ? `"${f}"` : f}, ${CARD_FONT_STACK}`;
}

/** Loom mark: three interlaced strands (orange, blue, green) in a hexagon. */
export function drawLoomGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
  const r = size / 2;
  const strands = [BRAND_ORANGE, BRAND_BLUE, BRAND_GREEN];
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2.5, size * 0.16);
  strands.forEach((color, k) => {
    const a0 = -Math.PI / 2 + (k * Math.PI * 2) / 3;
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let s = 0; s <= 2; s++) {
      const a = a0 + (s * Math.PI) / 3;
      const x = cx + Math.cos(a) * r * 0.86;
      const y = cy + Math.sin(a) * r * 0.86;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    // Inner spoke weaves each strand through the centre.
    ctx.lineTo(cx + Math.cos(a0 + Math.PI) * r * 0.12, cy + Math.sin(a0 + Math.PI) * r * 0.12);
    ctx.stroke();
  });
  ctx.restore();
}

function withAlphaRgb(color: string, a: number): string {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${a})`;
  return color;
}

type CardInk = { text: string; muted: string; bg: string };

function cardInk(bg: string, theme: Pick<ThemeUiColors, "text" | "label">): CardInk {
  // Slab mattes can differ from the theme; pick ink by the matte's luminance.
  const light = isLightColor(bg);
  const themeLight = !isLightColor(theme.text);
  if (light === themeLight) return { text: theme.text, muted: theme.label, bg };
  return light
    ? { text: "#17171b", muted: "rgba(23, 23, 27, 0.66)", bg }
    : { text: "#f4f4f6", muted: "rgba(244, 244, 246, 0.72)", bg };
}

function drawCardText(ctx: CanvasRenderingContext2D, layout: LinkCardLayout, ink: CardInk, family: string, meta: string): void {
  const { headline, insight, brand } = layout;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = ink.text;
  ctx.font = `700 ${headline.fontPx}px ${family}`;
  headline.lines.forEach((line, i) => ctx.fillText(line, headline.x, headline.top + headline.lineH * (i + 0.5)));
  if (insight) {
    ctx.fillStyle = ink.muted;
    ctx.font = `500 ${insight.fontPx}px ${family}`;
    insight.lines.forEach((line, i) => ctx.fillText(line, insight.x, insight.top + insight.lineH * (i + 0.5)));
  }
  // Brand top-right.
  ctx.font = `700 ${brand.fontPx}px ${family}`;
  const wordW = ctx.measureText("Loom").width;
  ctx.fillStyle = ink.text;
  ctx.textAlign = "right";
  ctx.fillText("Loom", brand.right, brand.cy);
  drawLoomGlyph(ctx, brand.right - wordW - 10 - brand.glyph / 2, brand.cy, brand.glyph);
  // Source · date bottom-right (the X domain chip owns bottom-left).
  if (meta) {
    ctx.font = `500 ${layout.meta.fontPx}px ${family}`;
    ctx.fillStyle = ink.muted;
    ctx.textBaseline = "alphabetic";
    let text = meta;
    while (text.length > 4 && ctx.measureText(text).width > layout.meta.maxW) text = `${text.slice(0, -2).trimEnd()}…`;
    ctx.fillText(text, layout.meta.right, layout.meta.baseline);
  }
  ctx.restore();
}

function drawLegendColumn(
  ctx: CanvasRenderingContext2D,
  rect: CardRect,
  entries: { label: string; color: string }[],
  ink: CardInk,
  family: string,
  fontPx: number,
  budget: number,
): void {
  if (!entries.length || rect.w < 90) return;
  const rowH = Math.round(fontPx * 1.6);
  const shown = entries.slice(0, Math.min(budget, Math.floor(rect.h / rowH)));
  const extra = entries.length - shown.length;
  const total = shown.length + (extra > 0 ? 1 : 0);
  let y = rect.y + Math.max(0, (rect.h - total * rowH) / 2) + rowH / 2;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const e of shown) {
    ctx.fillStyle = e.color;
    ctx.beginPath();
    ctx.arc(rect.x + 9, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink.text;
    ctx.font = `600 ${fontPx}px ${family}`;
    let label = e.label;
    while (label.length > 2 && ctx.measureText(label).width > rect.w - 30) label = `${label.slice(0, -2)}…`;
    ctx.fillText(label, rect.x + 28, y);
    y += rowH;
  }
  if (extra > 0) {
    ctx.fillStyle = ink.muted;
    ctx.font = `500 ${fontPx - 2}px ${family}`;
    ctx.fillText(`+${extra} more`, rect.x + 28, y);
  }
  ctx.restore();
}

function drawLegendRow(
  ctx: CanvasRenderingContext2D,
  layout: LinkCardLayout,
  entries: { label: string; color: string }[],
  ink: CardInk,
  family: string,
  metaW: number,
): void {
  if (!entries.length) return;
  const fontPx = 18;
  const x0 = layout.xSafe.w + 20;
  const x1 = layout.meta.right - metaW - 28;
  const cy = layout.H - 27;
  let x = x0;
  ctx.save();
  ctx.font = `600 ${fontPx}px ${family}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const e of entries.slice(0, 5)) {
    const tw = Math.min(160, ctx.measureText(e.label).width);
    if (x + 22 + tw > x1) break;
    ctx.fillStyle = e.color;
    ctx.beginPath();
    ctx.arc(x + 7, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink.muted;
    let label = e.label;
    while (label.length > 2 && ctx.measureText(label).width > tw) label = `${label.slice(0, -2)}…`;
    ctx.fillText(label, x + 20, cy);
    x += 20 + tw + 22;
  }
  ctx.restore();
}

/** True when all four corners (inset px in) carry paint — the renderer drew a slab. */
function hasOpaqueCorners(canvas: HTMLCanvasElement, inset: number): boolean {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  const x1 = Math.max(0, canvas.width - inset - 1);
  const y1 = Math.max(0, canvas.height - inset - 1);
  try {
    return [[inset, inset], [x1, inset], [inset, y1], [x1, y1]].every(([x, y]) => ctx.getImageData(x!, y!, 1, 1).data[3]! > 200);
  } catch {
    return false;
  }
}

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export interface LinkCardInput {
  chart: ChartRecommendation | null;
  rows: unknown[][];
  cols: string[];
  /** Render opts (usually the live stage's); card tweaks are layered on top. */
  overrides?: Partial<ChartRenderOpts>;
  theme: Pick<ThemeUiColors, "bg" | "text" | "label" | "border"> & Partial<ThemeUiColors>;
  headline: string;
  insight?: string | null;
  source?: string | null;
  date?: string | Date | null;
  W?: number;
  H?: number;
  sceneOrbit?: { yaw: number; pitch: number; zoom: number };
  geoAtlasBundle?: AtlasBundle | null;
  sourceKind?: string | null;
}

export interface LinkCardResult {
  /** Text-only card (no chart, or the renderer reported a placeholder state). */
  usedFallback: boolean;
  family: CardFamily | "text";
  layout: LinkCardLayout;
  /** Visible chart area / card area. */
  coverage: number;
  /** The renderer's empty-state message, never painted on the card. */
  emptyMessage?: string;
  /** Data-label minimum on this card, in device px. */
  labelDevicePx: number;
  bg: string;
}

/**
 * Paint a 1200×627 link card for `chart` onto ctx (canvas must be W×H).
 * Does not touch the live stage.
 */
export function renderLinkCard(ctx: CanvasRenderingContext2D, input: LinkCardInput): LinkCardResult {
  const W = input.W ?? LINK_CARD_W;
  const H = input.H ?? LINK_CARD_H;
  const theme = input.theme;
  const family = fontStack(input.overrides?.fontFamily);
  const measure = canvasMeasure(ctx, family);
  const meta = [input.source?.trim(), formatCardDate(input.date)].filter(Boolean).join(" · ");
  const rule = input.chart ? cardRuleFor(input.chart.kind) : cardRuleFor("bar");
  const layout = computeLinkCardLayout({ family: rule.family, headline: input.headline, insight: input.insight, measure, W, H });

  let body: HTMLCanvasElement | null = null;
  let result: PaintChartBodyResult | null = null;
  const S = rule.scale;
  const paintBody = (rect: CardRect): void => {
    if (!input.chart) return;
    body = newCanvas(rect.w, rect.h);
    const bctx = body.getContext("2d");
    if (!bctx) return;
    const base = input.overrides ?? {};
    const opts: ChartRenderOpts = {
      opacity: 0.85,
      pointSize: 6,
      ...base,
      colors: base.colors?.length ? base.colors : [BRAND_BLUE, BRAND_ORANGE, BRAND_GREEN],
      themeBg: theme.bg,
      themeText: theme.text,
      themeMuted: theme.label,
      themeBorder: theme.border,
      axisFontSize: Math.max(11, Math.min(13, base.axisFontSize ?? 12)),
      // Thinner, quieter grid at card scale.
      gridOpacity: Math.min(0.5, (base.gridOpacity ?? 0.5) * 0.6),
      axisLineWidth: Math.max(0.6, Math.min(1, base.axisLineWidth ?? 1)),
      legendPosition: rule.ownLegend ? "auto" : rule.family === "slab" ? base.legendPosition : "none",
      titleLayout: undefined,
      plotX: undefined,
      plotY: undefined,
      plotWidth: undefined,
      plotHeight: undefined,
      plotBounds: undefined,
      ghostEnabled: false,
      backgroundStyle: "default",
    };
    result = paintChartBody(bctx, {
      chart: input.chart,
      rows: input.rows,
      cols: input.cols,
      rect: { x: 0, y: 0, w: body.width, h: body.height },
      dpr: S,
      opts,
      chrome: "none",
      centerPlot: rule.family === "chart",
      sceneOrbit: input.sceneOrbit,
      geoAtlasBundle: input.geoAtlasBundle,
      sourceKind: input.sourceKind,
      oddExtra: {
        cardMode: true,
        suppressNotes: true,
        labelBudget: rule.labelBudget,
        labelFontPx: Math.ceil(rule.labelDevicePx / S) + 1,
      },
    });
  };

  let bodyRect: CardRect = rule.family === "split" && !rule.ownLegend && layout.square ? layout.square : layout.chart;
  let slab = false;
  if (input.chart && input.rows.length && input.cols.length) {
    if (rule.family === "slab") {
      // Paint inside the margins first; only renderers that lay down their own
      // slab (agar, paper, glass…) get the edge-to-edge bleed and a slab matte.
      const inner: CardRect = { x: LINK_CARD_MARGIN, y: layout.chart.y + 6, w: W - 2 * LINK_CARD_MARGIN, h: H - X_SAFE_CORNER.h - (layout.chart.y + 6) };
      bodyRect = inner;
      paintBody(inner);
      const painted = body as HTMLCanvasElement | null;
      const res = result as PaintChartBodyResult | null;
      if (painted && res && !res.empty && hasOpaqueCorners(painted, Math.round(12 * S))) {
        slab = true;
        // Only kinds that inset every label from their slab may bleed past the edges.
        if (SLAB_BLEED_KINDS.has(input.chart.kind)) {
          bodyRect = layout.chart;
          paintBody(bodyRect);
        }
      }
    } else {
      paintBody(bodyRect);
    }
  }
  body = body as HTMLCanvasElement | null;
  result = result as PaintChartBodyResult | null;

  // Placeholder or no chart → text-only card (never publish the placeholder sentence).
  if (!body || !result || result.empty) {
    paintTextCard(ctx, { W, H, theme, family, measure, headline: input.headline, insight: input.insight, meta, palette: input.overrides?.colors });
    return {
      usedFallback: true,
      family: "text",
      layout,
      coverage: 0,
      emptyMessage: result?.emptyMessage,
      labelDevicePx: 0,
      bg: theme.bg,
    };
  }

  // Slab kinds: the card matte is the slab colour sampled just inside its corners.
  const bg = slab ? (sampleEdgeColor(body, Math.round(30 * S)) ?? theme.bg) : theme.bg;
  const ink = cardInk(bg, theme);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(body, bodyRect.x, bodyRect.y);
  if (slab && bodyRect === layout.chart) {
    // Soft scrims tie the slab into the matte under the headline and the meta line.
    const top = layout.chart.y;
    const g = ctx.createLinearGradient(0, top - 2, 0, top + 46);
    g.addColorStop(0, withAlphaRgb(bg, 1));
    g.addColorStop(1, withAlphaRgb(bg, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, top - 2, W, 48);
    const bot = layout.chart.y + layout.chart.h;
    const g2 = ctx.createLinearGradient(0, bot - 34, 0, bot + 2);
    g2.addColorStop(0, withAlphaRgb(bg, 0));
    g2.addColorStop(1, withAlphaRgb(bg, 1));
    ctx.fillStyle = g2;
    ctx.fillRect(0, bot - 34, W, 36);
  }
  ctx.restore();

  const legendEntries = (result.legend ?? []).filter((e) => e && e.label);
  if (rule.family === "split" && !rule.ownLegend && layout.legend) {
    drawLegendColumn(ctx, layout.legend, legendEntries, ink, family, 22, rule.labelBudget);
  }
  let metaW = 0;
  if (meta) {
    ctx.font = `500 ${layout.meta.fontPx}px ${family}`;
    metaW = Math.min(layout.meta.maxW, ctx.measureText(meta).width);
  }
  if (rule.family === "chart" && legendEntries.length > 1) drawLegendRow(ctx, layout, legendEntries, ink, family, metaW);
  drawCardText(ctx, layout, ink, family, meta);

  return {
    usedFallback: false,
    family: rule.family,
    layout,
    coverage: cardCoverage(rule.family === "split" ? layout.chart : bodyRect, W, H),
    labelDevicePx: rule.labelDevicePx,
    bg,
  };
}

/** Headline + insight + brand when there is no drawable chart. */
function paintTextCard(
  ctx: CanvasRenderingContext2D,
  a: {
    W: number;
    H: number;
    theme: LinkCardInput["theme"];
    family: string;
    measure: TextMeasure;
    headline: string;
    insight?: string | null;
    meta: string;
    palette?: string[];
  },
): void {
  const { W, H, theme, family, measure } = a;
  const M = LINK_CARD_MARGIN;
  const accent = theme.accent ?? a.palette?.[0] ?? BRAND_BLUE;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.86, H * 0.18, 10, W * 0.86, H * 0.18, W * 0.6);
  glow.addColorStop(0, withAlphaRgb(accent, 0.28));
  glow.addColorStop(1, withAlphaRgb(accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // Palette dots: a quiet hint of the chart's colours.
  (a.palette ?? [BRAND_ORANGE, BRAND_BLUE, BRAND_GREEN]).slice(0, 6).forEach((c, i) => {
    ctx.fillStyle = withAlphaRgb(c, 0.9);
    ctx.beginPath();
    ctx.arc(M + 8 + i * 26, 64, 8, 0, Math.PI * 2);
    ctx.fill();
  });
  const head = (a.headline || "Loom chart").trim();
  const maxW = W - 2 * M - 120;
  let size = 60;
  let lines = wrapLines(measure, head, maxW, size, 700, 3);
  if (lines.length === 3 || lines.some((l) => l.endsWith("…"))) {
    size = 52;
    lines = wrapLines(measure, head, maxW, size, 700, 3);
  }
  const lineH = Math.round(size * 1.12);
  const insightLines = a.insight ? wrapLines(measure, a.insight, maxW, 28, 500, 3) : [];
  const blockH = lines.length * lineH + (insightLines.length ? 18 + insightLines.length * 38 : 0);
  let y = Math.max(110, (H - blockH) / 2);
  ctx.fillStyle = accent;
  ctx.fillRect(M, y + 6, 6, lines.length * lineH - 12);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = theme.text;
  ctx.font = `700 ${size}px ${family}`;
  for (const l of lines) {
    ctx.fillText(l, M + 26, y + lineH / 2);
    y += lineH;
  }
  if (insightLines.length) {
    y += 18;
    ctx.fillStyle = theme.label;
    ctx.font = `500 28px ${family}`;
    for (const l of insightLines) {
      ctx.fillText(l, M + 26, y + 19);
      y += 38;
    }
  }
  ctx.restore();
  const layout = computeLinkCardLayout({ family: "chart", headline: " ", measure, W, H });
  drawCardText(ctx, { ...layout, headline: { ...layout.headline, lines: [] }, insight: null }, { text: theme.text, muted: theme.label, bg: theme.bg }, family, a.meta);
}

// ---- Active chart (store) ---------------------------------------------------

export type RenderedCard = {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  type: "image/jpeg";
  usedFallback: boolean;
};

async function finishCard(canvas: HTMLCanvasElement, usedFallback: boolean): Promise<RenderedCard> {
  const enc = await encodeCardJpeg(canvas);
  if (!enc) throw new Error("Couldn’t encode the link card");
  return {
    blob: enc.blob,
    dataUrl: await blobToDataUrl(enc.blob),
    width: canvas.width,
    height: canvas.height,
    type: "image/jpeg",
    usedFallback,
  };
}

/**
 * Link card for the chart on screen: reads the active chart, its rows and the
 * theme from the store (the inputs of the last stage paint when available).
 * No stage mutation, no PNG handler round-trip.
 */
export async function renderActiveLinkCard(meta: {
  headline: string;
  insight?: string | null;
  source?: string | null;
  date?: string | Date | null;
}): Promise<RenderedCard> {
  const [{ useLoomStore }, { lastStagePaintInputs }, { getThemeUiColors, VIZ_CATEGORICAL }, { resolveRuntimeTheme }, { sourceKindFromPath }] = await Promise.all([
    import("./store"),
    import("@/components/chartView/paintActiveChart"),
    import("./chartPalettes"),
    import("./resolveEffectiveTheme"),
    import("./sourceRegistry"),
  ]);
  const st = useLoomStore.getState();
  const chart = st.activeChart;
  const snap = lastStagePaintInputs();
  const fresh = !!snap && !!chart && snap.chart.id === chart.id && snap.chart.kind === chart.kind;
  const theme = fresh ? { ...getThemeUiColors(resolveRuntimeTheme(st.appSettings.theme)), ...snap!.themeUi } : getThemeUiColors(resolveRuntimeTheme(st.appSettings.theme));
  const rows = fresh ? snap!.rows : ((st.sampleRows?.rows as unknown[][] | undefined) ?? []);
  const cols = fresh ? snap!.cols : (st.sampleRows?.columns ?? []);
  const overrides: Partial<ChartRenderOpts> = fresh ? snap!.opts : { colors: [...VIZ_CATEGORICAL], opacity: 0.85, pointSize: 6 };
  if (typeof document !== "undefined" && document.fonts?.ready) await document.fonts.ready.catch(() => undefined);
  const canvas = newCanvas(LINK_CARD_W, LINK_CARD_H);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const res = renderLinkCard(ctx, {
    chart: fresh ? snap!.chart : chart,
    rows,
    cols,
    overrides,
    theme,
    headline: meta.headline,
    insight: meta.insight,
    source: meta.source,
    date: meta.date,
    sceneOrbit: fresh ? snap!.sceneOrbit : undefined,
    geoAtlasBundle: fresh ? snap!.geoAtlasBundle : null,
    sourceKind: sourceKindFromPath(st.selectedFile?.path) ?? null,
  });
  return finishCard(canvas, res.usedFallback);
}

// ---- Arbitrary images ----------------------------------------------------------

type Drawable = CanvasImageSource & { width: number; height: number };

async function loadDrawable(src: Blob | string): Promise<Drawable | null> {
  try {
    if (typeof src !== "string") return await createImageBitmap(src);
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

/** Cover-crop source rect of a w×h image for a target aspect, around the centre. */
export function coverCrop(w: number, h: number, aspect: number): { sx: number; sy: number; sw: number; sh: number } {
  let sw = w;
  let sh = h;
  if (w / h > aspect) sw = h * aspect;
  else sh = w / aspect;
  return { sx: (w - sw) / 2, sy: (h - sh) / 2, sw, sh };
}

/** Bounding box of pixels that differ from the matte (2% padding), or null. */
function contentBox(img: Drawable, matte: string): CardRect | null {
  try {
    const k = Math.min(1, 240 / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * k));
    const h = Math.max(1, Math.round(img.height * k));
    const c = newCanvas(w, h);
    const cx = c.getContext("2d", { willReadFrequently: true });
    if (!cx) return null;
    cx.drawImage(img, 0, 0, w, h);
    const d = cx.getImageData(0, 0, w, h).data;
    const m = matte.match(/(\d+)\D+(\d+)\D+(\d+)/);
    const [mr, mg, mb] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [d[0]!, d[1]!, d[2]!];
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (Math.abs(d[i]! - mr) + Math.abs(d[i + 1]! - mg) + Math.abs(d[i + 2]! - mb) > 36) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < x0 || y1 < y0) return null;
    const pad = 0.02 * Math.max(w, h);
    const bx = Math.max(0, x0 - pad) / k;
    const by = Math.max(0, y0 - pad) / k;
    return {
      x: bx,
      y: by,
      w: Math.min(img.width, (x1 + 1 + pad) / k) - bx,
      h: Math.min(img.height, (y1 + 1 + pad) / k) - by,
    };
  } catch {
    return null;
  }
}

/**
 * Normalise any image into a 1200×627 JPEG under the byte budget (unfurl#6).
 * Near-card aspects are cover-cropped; others sit on their own edge colour.
 */
export async function toCardJpeg(
  src: Blob | string,
  opts: { fill?: string; W?: number; H?: number } = {},
): Promise<RenderedCard> {
  const W = opts.W ?? LINK_CARD_W;
  const H = opts.H ?? LINK_CARD_H;
  const img = await loadDrawable(src);
  if (!img || !img.width || !img.height) throw new Error("Couldn’t read the image");
  const canvas = newCanvas(W, H);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const matte = sampleEdgeColor(img) ?? opts.fill ?? "#0a0a0c";
  ctx.fillStyle = matte;
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Ignore empty matte around the content (a 4:5 post with a landscape chart in it).
  const box = contentBox(img, matte) ?? { x: 0, y: 0, w: img.width, h: img.height };
  const crop = coverCrop(box.w, box.h, W / H);
  if ((crop.sw * crop.sh) / (box.w * box.h) >= 0.8) {
    ctx.drawImage(img, box.x + crop.sx, box.y + crop.sy, crop.sw, crop.sh, 0, 0, W, H);
  } else {
    const s = Math.min(W / box.w, H / box.h);
    ctx.drawImage(img, box.x, box.y, box.w, box.h, (W - box.w * s) / 2, (H - box.h * s) / 2, box.w * s, box.h * s);
  }
  (img as ImageBitmap).close?.();
  return finishCard(canvas, false);
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/**
 * Cells for 2–4 dashboard tiles inside the chart rect. Three tiles use a
 * featured layout (one large + two stacked) so every cell stays near the
 * tiles' landscape aspect.
 */
export function dashboardTileRects(n: number, area: CardRect, gap = 16): CardRect[] {
  const count = Math.max(1, Math.min(4, n));
  if (count === 1) return [{ ...area }];
  if (count === 3) {
    const bigW = (area.w - gap) * (2 / 3);
    const smallW = area.w - gap - bigW;
    const smallH = (area.h - gap) / 2;
    return [
      { x: area.x, y: area.y, w: bigW, h: area.h },
      { x: area.x + bigW + gap, y: area.y, w: smallW, h: smallH },
      { x: area.x + bigW + gap, y: area.y + smallH + gap, w: smallW, h: smallH },
    ];
  }
  const cols = 2;
  const rows = count === 4 ? 2 : 1;
  const cw = (area.w - gap * (cols - 1)) / cols;
  const ch = (area.h - gap * (rows - 1)) / rows;
  return Array.from({ length: count }, (_, i) => ({
    x: area.x + (i % cols) * (cw + gap),
    y: area.y + Math.floor(i / cols) * (ch + gap),
    w: cw,
    h: ch,
  }));
}

/** Link card for a published dashboard: name, 2–4 chart tiles, brand and date. */
export async function renderDashboardCard(input: {
  name: string;
  tiles: (Blob | string)[];
  date?: string | Date | null;
  source?: string | null;
  theme?: Pick<ThemeUiColors, "bg" | "text" | "label" | "border">;
}): Promise<RenderedCard> {
  const theme = input.theme ?? { bg: "#0d1117", text: "#e6edf3", label: "#9198a1", border: "#30363d" };
  const canvas = newCanvas(LINK_CARD_W, LINK_CARD_H);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const family = fontStack(null);
  const measure = canvasMeasure(ctx, family);
  const layout = computeLinkCardLayout({ family: "chart", headline: input.name || "Loom dashboard", measure });
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, LINK_CARD_W, LINK_CARD_H);
  const images = (await Promise.all(input.tiles.slice(0, 4).map(loadDrawable))).filter((x): x is Drawable => !!x);
  const cells = dashboardTileRects(images.length, layout.chart);
  images.forEach((img, i) => {
    const cell = cells[i]!;
    const crop = coverCrop(img.width, img.height, cell.w / cell.h);
    // Chart titles sit at the top: a vertical crop keeps the top and trims the footer.
    crop.sy = Math.min(crop.sy, img.height * 0.04);
    // …and a horizontal crop keeps the left edge, where titles start.
    crop.sx = Math.min(crop.sx, img.width * 0.02);
    ctx.save();
    ctx.beginPath();
    roundedRect(ctx, cell.x, cell.y, cell.w, cell.h, 14);
    ctx.clip();
    ctx.imageSmoothingQuality = "high";
    if ((crop.sw * crop.sh) / (img.width * img.height) >= 0.72) {
      ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, cell.x, cell.y, cell.w, cell.h);
    } else {
      // Far-off aspect: fit the whole tile (axes and titles stay) on its own edge colour.
      ctx.fillStyle = sampleEdgeColor(img) ?? theme.bg;
      ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
      const k = Math.min(cell.w / img.width, cell.h / img.height);
      ctx.drawImage(img, cell.x + (cell.w - img.width * k) / 2, cell.y + (cell.h - img.height * k) / 2, img.width * k, img.height * k);
    }
    ctx.restore();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    roundedRect(ctx, cell.x + 0.5, cell.y + 0.5, cell.w - 1, cell.h - 1, 14);
    ctx.stroke();
    (img as ImageBitmap).close?.();
  });
  if (!images.length) {
    paintTextCard(ctx, { W: LINK_CARD_W, H: LINK_CARD_H, theme, family, measure, headline: input.name, meta: [input.source, formatCardDate(input.date)].filter(Boolean).join(" · ") });
    return finishCard(canvas, true);
  }
  const meta = [input.source?.trim(), formatCardDate(input.date)].filter(Boolean).join(" · ");
  drawCardText(ctx, layout, { text: theme.text, muted: theme.label, bg: theme.bg }, family, meta);
  return finishCard(canvas, false);
}
