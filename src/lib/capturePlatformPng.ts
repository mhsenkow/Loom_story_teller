// =================================================================
// Platform PNG capture — frame stage → paint → export → compose → restore
// =================================================================
// Used by the Export tab, Share sheet, story carousel packs and the reel
// so platform presets always yield the advertised pixel size (not the
// window size), lay the chart out at a readable CSS size, keep the
// attribution in its own band, and respect Stories safe zones.
// =================================================================

import { useLoomStore } from "./store";
import {
  getSocialPreset,
  STORY_SAFE,
  type ExportBurnInOptions,
  type SocialExportTarget,
  type SocialPreset,
  type SocialPresetId,
} from "./socialExport";
import { getThemeUiColors } from "./chartPalettes";
import { resolveRuntimeTheme } from "./resolveEffectiveTheme";
import { waitForChartPaint } from "./chartPaintSignal";
import { noteShareCapture } from "./sharePreviewCache";
import { COMPACT_CHROME_MAX_PRESET_H, getCaptureFrameHint, setCaptureFrameHint } from "./chartLayout";
import {
  afterPaint,
  blobToDataUrl,
  blobToDrawable,
  currentStageCssSize,
  currentStageFootnoteText,
  looksLikeFailedCapture,
  runSerializedCapture,
  sleep,
  truncateTextToWidth,
  waitForPngHandler,
} from "./captureHelpers";

export { blobToDataUrl, looksLikeFailedCapture };

// ---- Geometry (pure) --------------------------------------------------------

/** Wide presets lay out at this CSS height (1200×627 → ≈800×418) so labels stay legible. */
export const WIDE_LAYOUT_HEIGHT = 418;
/** Long edge (device px) the "Current frame" export reaches at least. */
export const CURRENT_FRAME_MIN_LONG_EDGE = 1600;

export type CaptureGeometry = {
  /** Stage layout size in CSS pixels. */
  width: number;
  height: number;
  /** Backing-store scale (layout scale × supersample). */
  pixelRatio: number;
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Layout scale (device px per CSS px) for a fixed-size preset. */
export function presetLayoutScale(preset: Pick<SocialPreset, "width" | "height">): number {
  const w = preset.width ?? 0;
  const h = preset.height ?? 0;
  if (!w || !h) return 1;
  // Wide cards (link previews, X, YouTube, slides): a 2.4× scale squashed the chart into
  // ≈500×260 CSS where labels thin out. Lay out at ≈418 CSS tall instead.
  if (w / h > 1.5) return clamp(h / WIDE_LAYOUT_HEIGHT, 1, 1.5);
  return Math.min(2.4, Math.max(1, w / 450));
}

/**
 * Stage size + pixel ratio for a capture.
 * - Fixed presets: width / height in CSS px and the ratio that maps back to the preset.
 *   `chartHeightPx` lets the caller reserve bands (burn-in, Stories safe zones) — the
 *   layout scale is still chosen from the full preset.
 * - "current": the live stage size, with supersample applied and a long edge ≥ 1600 px.
 */
export function captureGeometry(
  preset: SocialPreset | SocialPresetId,
  supersample: number = 1,
  opts: {
    current?: { width: number; height: number } | null;
    devicePixelRatio?: number;
    chartHeightPx?: number;
  } = {},
): CaptureGeometry | null {
  const p = typeof preset === "string" ? getSocialPreset(preset) : preset;
  const ss = supersample > 1 ? supersample : 1;
  if (!p.width || !p.height) {
    const cur = opts.current;
    if (!cur || cur.width <= 0 || cur.height <= 0) return null;
    const dpr = clamp(opts.devicePixelRatio ?? 1, 1, 2);
    const long = Math.max(cur.width, cur.height);
    const pixelRatio = Math.min(4, Math.max(dpr * ss, CURRENT_FRAME_MIN_LONG_EDGE / long));
    return { width: Math.round(cur.width), height: Math.round(cur.height), pixelRatio };
  }
  const scale = presetLayoutScale(p);
  const chartH = Math.max(1, opts.chartHeightPx ?? p.height);
  const width = Math.max(1, Math.round(p.width / scale));
  const height = Math.max(1, Math.round(chartH / scale));
  return { width, height, pixelRatio: (p.width / width) * ss };
}

// ---- Burn-in (pure) ---------------------------------------------------------

export type BurnInParts = {
  /** Source / timestamp / handle — left side of the band. */
  text: string[];
  /** "Made with Loom" mark — right side of the band. */
  mark: boolean;
};

/**
 * Decide each burn-in part on its own. The source is skipped only when the
 * on-chart footnote already prints the credit (mode credit / full with a
 * painted footnote); timestamp, handle and the Loom mark are always honored.
 */
export function resolveBurnInParts(
  burnIn: ExportBurnInOptions,
  ctx: {
    sourceLabel?: string | null;
    footnoteMode?: "off" | "name" | "credit" | "full";
    footnoteText?: string | null;
    now?: Date;
  },
): BurnInParts {
  const text: string[] = [];
  const mode = ctx.footnoteMode ?? "credit";
  const footnotePrintsCredit = (mode === "credit" || mode === "full") && !!ctx.footnoteText?.trim();
  const source = ctx.sourceLabel?.trim();
  if (burnIn.includeSource && source && !footnotePrintsCredit) text.push(source);
  if (burnIn.includeTimestamp) {
    text.push((ctx.now ?? new Date()).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }));
  }
  const handle = burnIn.handleText?.trim();
  if (burnIn.includeHandle && handle) text.push(handle);
  return { text, mark: !!burnIn.includeLoomMark };
}

export function hasBurnIn(parts: BurnInParts | null | undefined): boolean {
  return !!parts && (parts.mark || parts.text.length > 0);
}

/** Burn-in type size (device px) for an output frame — legible after a feed downsizes it. */
export function burnInFontPx(outW: number, outH: number): number {
  return Math.round(clamp(Math.min(outW, outH) * 0.028, 14, 32));
}

/** Height (device px) of the attribution band. */
export function burnInBandPx(outW: number, outH: number): number {
  return Math.round(burnInFontPx(outW, outH) * 2.4);
}

// ---- Frame plan (pure) ------------------------------------------------------

export type CaptureFramePlan = {
  presetId: SocialPresetId;
  /** Final image size (device px). Fixed presets: exactly the preset. */
  outWidth: number;
  outHeight: number;
  /** Background bands kept clear of text (Stories UI chrome). */
  topInset: number;
  bottomInset: number;
  /** Attribution band under the chart (0 = none). */
  bandPx: number;
  /** Chart area inside the frame (device px). */
  chartWidth: number;
  chartHeight: number;
  /** Stage geometry to apply while painting. */
  target: SocialExportTarget;
  burnIn: BurnInParts | null;
};

/**
 * Lay out one capture: Stories keep text out of the top 250 / bottom 340 px,
 * the attribution band is reserved under the chart (never over it), and the
 * stage paints at the CSS size from `captureGeometry`.
 */
export function captureFramePlan(
  presetId: SocialPresetId,
  supersample: number,
  ctx: {
    current?: { width: number; height: number } | null;
    devicePixelRatio?: number;
    burnIn?: BurnInParts | null;
  } = {},
): CaptureFramePlan | null {
  const preset = getSocialPreset(presetId);
  const burnIn = hasBurnIn(ctx.burnIn) ? ctx.burnIn! : null;
  if (!preset.width || !preset.height) {
    const geo = captureGeometry(preset, supersample, ctx);
    if (!geo) return null;
    const chartWidth = Math.round(geo.width * geo.pixelRatio);
    const chartHeight = Math.round(geo.height * geo.pixelRatio);
    const bandPx = burnIn ? burnInBandPx(chartWidth, chartHeight) : 0;
    return {
      presetId,
      outWidth: chartWidth,
      outHeight: chartHeight + bandPx,
      topInset: 0,
      bottomInset: 0,
      bandPx,
      chartWidth,
      chartHeight,
      target: { width: geo.width, height: geo.height, pixelRatio: geo.pixelRatio, presetId },
      burnIn,
    };
  }
  const outWidth = preset.width;
  const outHeight = preset.height;
  const stories = presetId === "stories";
  const k = outHeight / 1920;
  const topInset = stories ? Math.round(STORY_SAFE.top * k) : 0;
  const bottomInset = stories ? Math.round(STORY_SAFE.bottom * k) : 0;
  const bandPx = burnIn ? burnInBandPx(outWidth, outHeight) : 0;
  const chartHeight = Math.max(1, outHeight - topInset - bottomInset - bandPx);
  const geo = captureGeometry(preset, supersample, { chartHeightPx: chartHeight })!;
  return {
    presetId,
    outWidth,
    outHeight,
    topInset,
    bottomInset,
    bandPx,
    chartWidth: outWidth,
    chartHeight,
    target: { width: geo.width, height: geo.height, pixelRatio: geo.pixelRatio, presetId },
    burnIn,
  };
}

// ---- Store helpers ------------------------------------------------------------

/** Burn-in parts for the current store + on-chart footnote. */
export async function burnInPartsFromStore(): Promise<BurnInParts> {
  const st = useLoomStore.getState();
  let sourceLabel: string | null = st.selectedFile?.name ?? null;
  try {
    const { formatSourceFootnote, resolveDataProvenance } = await import("./dataProvenance");
    const prov = resolveDataProvenance(st.selectedFile, {
      loadedRows: st.sampleRows?.rows.length ?? null,
      totalRows: st.sampleRows?.total_rows ?? st.selectedFile?.row_count ?? null,
    });
    if (prov) sourceLabel = formatSourceFootnote(prov, "credit");
  } catch {
    /* keep file name */
  }
  return resolveBurnInParts(st.exportBurnIn, {
    sourceLabel,
    footnoteMode: st.chartVisualOverrides.sourceFootnote ?? "credit",
    footnoteText: currentStageFootnoteText(),
  });
}

/** Plan a capture for the current store / stage. */
export async function planCaptureFromStore(
  presetId: SocialPresetId,
  supersample?: 1 | 2,
): Promise<CaptureFramePlan | null> {
  const st = useLoomStore.getState();
  const ss = supersample ?? st.exportSupersample ?? 1;
  return captureFramePlan(presetId, ss, {
    current: currentStageCssSize(),
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    burnIn: await burnInPartsFromStore(),
  });
}

/**
 * Apply a capture frame to the stage: chart view, side panels closed (fixed
 * presets), preset aspect, export target and the chrome hint. Returns an async
 * restore that puts every touched setting back.
 */
export function applyCaptureFrame(
  plan: Pick<CaptureFramePlan, "presetId" | "target" | "outWidth" | "outHeight">,
  opts: { keepPanels?: boolean } = {},
): () => Promise<void> {
  const getState = useLoomStore.getState;
  const preset = getSocialPreset(plan.presetId);
  const fixed = !!(preset.width && preset.height);
  const prevTarget = getState().socialExportTarget;
  const prevAspect = getState().appSettings.chartAspect;
  const prevSidebar = getState().sidebarOpen;
  const prevViewMode = getState().viewMode;
  const prevDashboardsExpanded = getState().dashboardsExpanded;
  const prevHint = getCaptureFrameHint();
  ensureHintFollowsTarget();

  if (fixed && !opts.keepPanels) {
    getState().setViewMode("chart");
    getState().setDashboardsExpanded(false);
    useLoomStore.setState({ sidebarOpen: false });
  }
  if (fixed && preset.aspectId) {
    getState().setAppSettings((s) => ({ ...s, chartAspect: preset.aspectId! }));
  }
  setCaptureFrameHint({
    presetWidth: plan.outWidth,
    // "Current frame" mirrors the screen — never trim its chrome.
    presetHeight: fixed ? plan.outHeight : Math.max(plan.outHeight, COMPACT_CHROME_MAX_PRESET_H),
  });
  getState().setSocialExportTarget(plan.target);

  let restored = false;
  return async () => {
    if (restored) return;
    restored = true;
    getState().setSocialExportTarget(prevTarget);
    // A share-ready frame that was on before the capture keeps its chrome hint.
    setCaptureFrameHint(prevTarget ? prevHint : null);
    if (fixed) {
      getState().setAppSettings((s) => ({ ...s, chartAspect: prevAspect }));
      if (!opts.keepPanels) {
        useLoomStore.setState({ sidebarOpen: prevSidebar });
        getState().setViewMode(prevViewMode);
        getState().setDashboardsExpanded(prevDashboardsExpanded);
      }
    }
    await sleep(fixed ? 100 : 30);
  };
}

/**
 * Share-ready preview: frame the stage at the export's CSS geometry (chart area
 * only — the burn-in band and safe insets are added at export) and keep the
 * chrome hint on until the frame is cleared.
 */
export async function frameShareReadyPreview(presetId: SocialPresetId, supersample: 1 | 2 = 1): Promise<boolean> {
  ensureHintFollowsTarget();
  const plan = await planCaptureFromStore(presetId, supersample);
  if (!plan || plan.presetId === "current") return false;
  if (!useLoomStore.getState().socialExportReady) return false;
  setCaptureFrameHint({ presetWidth: plan.outWidth, presetHeight: plan.outHeight });
  useLoomStore.getState().setSocialExportTarget(plan.target);
  return true;
}

let hintSubscribed = false;
/** Whoever clears the export target (Esc, Exit, capture restore) also clears the chrome hint. */
function ensureHintFollowsTarget(): void {
  if (hintSubscribed) return;
  hintSubscribed = true;
  useLoomStore.subscribe((s, prev) => {
    if (!s.socialExportTarget && prev.socialExportTarget) setCaptureFrameHint(null);
  });
}

// ---- Capture ------------------------------------------------------------------

/**
 * Capture the current chart at a social platform size.
 * Temporarily forces stage geometry + Canvas path, then restores.
 */
export function capturePlatformPng(
  presetId: SocialPresetId,
  options?: {
    supersample?: 1 | 2;
    attempts?: number;
    /** Checked once this capture's turn comes; return false to skip (superseded). */
    shouldRun?: () => boolean;
  },
): Promise<Blob | null> {
  return runSerializedCapture(() =>
    options?.shouldRun && !options.shouldRun() ? Promise.resolve(null) : captureNow(presetId, options),
  );
}

async function captureNow(
  presetId: SocialPresetId,
  options?: { supersample?: 1 | 2; attempts?: number },
): Promise<Blob | null> {
  const getState = useLoomStore.getState;
  const attempts = options?.attempts ?? 3;
  const plan = await planCaptureFromStore(presetId, options?.supersample);
  if (!plan) return captureCurrentLegacy(attempts);

  // The stage swap + restore below must not read as a chart edit to the share preview cache.
  noteShareCapture(1);
  const restore = applyCaptureFrame(plan);
  try {
    await afterPaint();
    await waitForChartPaint(4000);
    const hasHandler = await waitForPngHandler(5000);
    if (!hasHandler) return null;

    for (let attempt = 0; attempt < attempts; attempt++) {
      await waitForChartPaint(attempt === 0 ? 2500 : 1800);
      await afterPaint();
      const handler = getState().pngExportHandler;
      if (!handler) continue;
      try {
        const blob = await handler();
        if (!blob) continue;
        if (await looksLikeFailedCapture(blob)) continue;
        return (await composeCaptureFrame(blob, plan)) ?? blob;
      } catch {
        // retry
      }
    }
    return null;
  } finally {
    await restore();
    noteShareCapture(-1);
  }
}

/** Fallback when the stage size is unknown: capture as painted, then grow a burn-in band. */
async function captureCurrentLegacy(attempts: number): Promise<Blob | null> {
  const getState = useLoomStore.getState;
  const prevTarget = getState().socialExportTarget;
  noteShareCapture(1);
  try {
    if (prevTarget) {
      getState().setSocialExportTarget(null);
      await afterPaint();
    }
    await waitForChartPaint(4000);
    if (!(await waitForPngHandler(5000))) return null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await waitForChartPaint(attempt === 0 ? 2500 : 1800);
      const handler = getState().pngExportHandler;
      if (!handler) continue;
      const blob = await handler().catch(() => null);
      if (!blob || (await looksLikeFailedCapture(blob))) continue;
      return applyBurnInToPng(blob, getState().selectedFile?.name);
    }
    return null;
  } finally {
    if (prevTarget) getState().setSocialExportTarget(prevTarget);
    noteShareCapture(-1);
  }
}

function themeColors() {
  const st = useLoomStore.getState();
  return getThemeUiColors(resolveRuntimeTheme(st.appSettings.theme));
}

/**
 * Place the painted chart into its frame: background, Stories safe insets,
 * chart area (downscaled from supersample), attribution band.
 */
export async function composeCaptureFrame(chart: Blob, plan: CaptureFramePlan): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  try {
    const img = await blobToDrawable(chart);
    const c = document.createElement("canvas");
    c.width = plan.outWidth;
    c.height = plan.outHeight;
    const ctx = c.getContext("2d");
    if (!ctx) {
      if ("close" in img) img.close();
      return null;
    }
    const theme = themeColors();
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, plan.topInset, plan.chartWidth, plan.chartHeight);
    if ("close" in img) img.close();
    if (plan.burnIn && plan.bandPx > 0) {
      drawBurnInBand(ctx, 0, plan.topInset + plan.chartHeight, plan.outWidth, plan.bandPx, plan.burnIn, {
        text: theme.text,
        muted: theme.muted,
        border: theme.border,
        fontPx: burnInFontPx(plan.outWidth, plan.outHeight),
      });
    }
    return await new Promise<Blob | null>((resolve) => c.toBlob((b) => resolve(b), "image/png"));
  } catch {
    return null;
  }
}

/**
 * Attribution band: source · time · handle on the left,
 * "Made with Loom" on the right. Drawn in its own reserved strip.
 */
export function drawBurnInBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  parts: BurnInParts,
  colors: { text: string; muted: string; border?: string; fontPx: number; fontFamily?: string },
): void {
  const side = Math.round(Math.max(colors.fontPx * 1.4, w * 0.035));
  const font = colors.fontFamily ?? "Inter, system-ui, sans-serif";
  const mid = y + h / 2;
  // No rule: the chart footnote above already draws one; the band reads as the frame's footer.
  ctx.save();
  ctx.textBaseline = "middle";
  let right = x + w - side;
  if (parts.mark) {
    ctx.font = `600 ${colors.fontPx}px ${font}`;
    ctx.fillStyle = colors.text;
    ctx.textAlign = "right";
    const mark = "Made with Loom";
    ctx.fillText(mark, right, mid);
    right -= ctx.measureText(mark).width + colors.fontPx * 1.5;
  }
  if (parts.text.length) {
    ctx.font = `500 ${colors.fontPx}px ${font}`;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "left";
    const line = parts.text.join("  ·  ");
    ctx.fillText(truncateTextToWidth(ctx, line, Math.max(0, right - (x + side))), x + side, mid);
  }
  ctx.restore();
}

/** Apply burn-in footer onto a PNG blob inside a padded outer bottom frame so chart ink is never covered. */
export async function applyBurnInToPng(
  blob: Blob,
  sourceLabel?: string | null,
): Promise<Blob> {
  const st = useLoomStore.getState();
  const parts = resolveBurnInParts(st.exportBurnIn, {
    sourceLabel,
    footnoteMode: st.chartVisualOverrides.sourceFootnote ?? "credit",
    footnoteText: currentStageFootnoteText(),
  });
  if (!hasBurnIn(parts)) return blob;
  try {
    const bmp = await blobToDrawable(blob);
    const bandPx = burnInBandPx(bmp.width, bmp.height);
    const out = await composeCaptureFrame(blob, {
      presetId: "current",
      outWidth: bmp.width,
      outHeight: bmp.height + bandPx,
      topInset: 0,
      bottomInset: 0,
      bandPx,
      chartWidth: bmp.width,
      chartHeight: bmp.height,
      target: { width: bmp.width, height: bmp.height, pixelRatio: 1, presetId: "current" },
      burnIn: parts,
    });
    if ("close" in bmp) bmp.close();
    return out ?? blob;
  } catch {
    return blob;
  }
}
