// =================================================================
// Social media export — platform presets, captions, share, burn-in
// =================================================================
// Pixel targets for IG / Stories / X / LinkedIn / OG, caption seeds,
// attribution burn-in on PNG composites, Web Share helpers, and
// short vertical video via MediaRecorder (Canvas-only).
// =================================================================

import type { ChartAspectId } from "./chartViewport";
import { downloadBlob } from "./download";
import { buildZip } from "./zipStore";
import { truncateTextToWidth } from "./captureHelpers";
import type { StoryPayload as WorkerStoryPayload } from "./workerCatalogPolicy";
import type { ExportBurnInOptions } from "./burnInDefaults";

/** Text fields of a published story (the Worker renders and escapes them). */
export type StoryPayload = WorkerStoryPayload;

export type SocialPresetId =
  | "current"
  | "ig-square"
  | "ig-portrait"
  | "stories"
  | "x-landscape"
  | "linkedin-og"
  | "youtube-thumb"
  | "slide-16x9"
  | "report-4x3";

export interface SocialPreset {
  id: SocialPresetId;
  label: string;
  blurb: string;
  /** null = use on-screen stage size */
  width: number | null;
  height: number | null;
  aspectId: ChartAspectId | null;
  /** Show Stories/Reels safe-zone guides when framing */
  safeZones?: boolean;
}

export const SOCIAL_PRESETS: SocialPreset[] = [
  {
    id: "current",
    label: "Current frame",
    blurb: "Whatever size the chart stage is now",
    width: null,
    height: null,
    aspectId: null,
  },
  {
    id: "ig-square",
    label: "Instagram Square",
    blurb: "1080×1080 feed",
    width: 1080,
    height: 1080,
    aspectId: "square",
  },
  {
    id: "ig-portrait",
    label: "Instagram Portrait",
    blurb: "1080×1350 feed",
    width: 1080,
    height: 1350,
    aspectId: "4:5",
  },
  {
    id: "stories",
    label: "Stories / Reels / TikTok",
    blurb: "1080×1920 vertical",
    width: 1080,
    height: 1920,
    aspectId: "9:16",
    safeZones: true,
  },
  {
    id: "x-landscape",
    label: "X / Twitter",
    blurb: "1200×675 post image",
    width: 1200,
    height: 675,
    aspectId: "16:9",
  },
  {
    id: "linkedin-og",
    label: "LinkedIn / Open Graph",
    blurb: "1200×627 link preview",
    width: 1200,
    height: 627,
    aspectId: "1.91:1",
  },
  {
    id: "youtube-thumb",
    label: "YouTube thumb",
    blurb: "1280×720",
    width: 1280,
    height: 720,
    aspectId: "16:9",
  },
  {
    id: "slide-16x9",
    label: "16:9 Slide",
    blurb: "1920×1080 presentation deck",
    width: 1920,
    height: 1080,
    aspectId: "16:9",
  },
  {
    id: "report-4x3",
    label: "4:3 Report",
    blurb: "1600×1200 publication figure",
    width: 1600,
    height: 1200,
    aspectId: null,
  },
];

export function getSocialPreset(id: SocialPresetId): SocialPreset {
  return SOCIAL_PRESETS.find((p) => p.id === id) ?? SOCIAL_PRESETS[0]!;
}

/** Forced stage size while capturing a platform preset (CSS pixels). */
export interface SocialExportTarget {
  width: number;
  height: number;
  /** Backing-store scale during capture (layout scale × supersample). */
  pixelRatio: number;
  presetId: SocialPresetId;
}

export type { ExportBurnInOptions } from "./burnInDefaults";
export { DEFAULT_BURN_IN } from "./burnInDefaults";

export interface CaptionInput {
  title: string;
  subtitle?: string | null;
  reason?: string | null;
  source?: string | null;
  handle?: string | null;
}

/** Threads rejects posts longer than 500 characters. */
export const THREADS_TEXT_MAX = 500;
/** Bluesky posts are capped at 300 characters (graphemes). */
export const BLUESKY_TEXT_MAX = 300;
/** Mastodon's default instance limit. */
export const MASTODON_TEXT_MAX = 500;

/**
 * Caption plus the public URL, clipped to `max` characters. The link always
 * survives; the caption is shortened with an ellipsis to make room.
 */
export function clipPostText(caption: string, pageUrl: string, max: number): string {
  const link = pageUrl.trim();
  const body = caption.trim();
  if (!link) return [...body].slice(0, max).join("");
  const joiner = body ? "\n\n" : "";
  const room = max - link.length - joiner.length;
  if (room < 1) return link.slice(0, max);
  const chars = [...body];
  const clipped = chars.length <= room ? body : `${chars.slice(0, room - 1).join("").trimEnd()}…`;
  return clipped ? `${clipped}${joiner}${link}` : link;
}

/** Caption plus the public URL, clipped so a Threads intent stays valid. */
export function threadsPostText(caption: string, pageUrl: string): string {
  return clipPostText(caption, pageUrl, THREADS_TEXT_MAX);
}

/** Bluesky web intent: opens the composer (app or web) with text prefilled. */
export function blueskyShareHref(caption: string, pageUrl: string): string {
  return `https://bsky.app/intent/compose?text=${encodeURIComponent(clipPostText(caption, pageUrl, BLUESKY_TEXT_MAX))}`;
}

/**
 * Normalize what someone types as their Mastodon server: "mastodon.social",
 * "https://hachyderm.io/home", "@me@fosstodon.org" → bare host, or null.
 */
export function normalizeMastodonServer(input: string): string | null {
  let v = input.trim().toLowerCase();
  if (!v) return null;
  const handle = v.match(/^@?[^@\s]+@([^@\s/]+)$/);
  if (handle) v = handle[1]!;
  v = v.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]!.replace(/:\d+$/, "");
  return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v) ? v : null;
}

/** Mastodon's built-in share endpoint on the person's own server. */
export function mastodonShareHref(server: string, caption: string, pageUrl: string): string {
  return `https://${server}/share?text=${encodeURIComponent(clipPostText(caption, pageUrl, MASTODON_TEXT_MAX))}`;
}

/** SeenU has no share intent; the post starts from its home page. */
export const SEENU_URL = "https://seenu.io/";

/** Instagram's web inbox — messages there accept a pasted link. */
export const INSTAGRAM_DIRECT_URL = "https://www.instagram.com/direct/inbox/";

/**
 * Instagram Stories cover roughly the top 250px (profile, progress bar) and the
 * bottom 340px (reply bar, stickers) of a 1080×1920 frame.
 */
export const STORY_SIZE = { width: 1080, height: 1920 } as const;
export const STORY_SAFE = { top: 250, bottom: 340, side: 48 } as const;

/** Where a w×h chart image lands inside the story's safe band (scaled to fit, centered). */
export function storySafeRect(w: number, h: number): { x: number; y: number; width: number; height: number } {
  const availW = STORY_SIZE.width - 2 * STORY_SAFE.side;
  const availH = STORY_SIZE.height - STORY_SAFE.top - STORY_SAFE.bottom;
  const scale = Math.min(availW / w, availH / h);
  const width = Math.round(w * scale);
  const height = Math.round(h * scale);
  return {
    x: Math.round((STORY_SIZE.width - width) / 2),
    y: STORY_SAFE.top + Math.round((availH - height) / 2),
    width,
    height,
  };
}

/**
 * Place a chart PNG (best: the 4:5 post render) inside a 1080×1920 story frame,
 * clear of Instagram's overlays, on the chart's own background color.
 */
export async function composeStoryImage(chart: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(chart);
    const canvas = document.createElement("canvas");
    canvas.width = STORY_SIZE.width;
    canvas.height = STORY_SIZE.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Sample the chart's corner so the frame reads as one surface.
    const probe = document.createElement("canvas");
    probe.width = probe.height = 1;
    const pctx = probe.getContext("2d");
    pctx?.drawImage(bitmap, 2, 2, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = pctx ? pctx.getImageData(0, 0, 1, 1).data : [16, 16, 18];
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const rect = storySafeRect(bitmap.width, bitmap.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height);
    bitmap.close?.();
    return await new Promise((resolve) => canvas.toBlob((out) => resolve(out), "image/png"));
  } catch {
    return null;
  }
}

/**
 * LinkedIn's share-offsite composer only accepts the URL. The chart card
 * comes from og:image on that page; prefilled summary text is ignored.
 */
export function linkedInShareHref(pageUrl: string): string {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl.trim())}`;
}

/**
 * Unofficial LinkedIn feed deep-link that attempts to prefill caption + link
 * in the web composer. Keep `linkedInShareHref` as the primary official link.
 */
export function linkedInComposeHref(caption: string, pageUrl: string): string {
  const text = [caption.trim(), pageUrl.trim()].filter(Boolean).join("\n\n");
  const params = new URLSearchParams({ shareActive: "true", mini: "true" });
  if (text) params.set("text", text);
  return `https://www.linkedin.com/feed/?${params.toString()}`;
}

/** Threads web intent. Text carries the caption and the reopen link. */
export function threadsShareHref(caption: string, pageUrl: string): string {
  return `https://www.threads.net/intent/post?text=${encodeURIComponent(threadsPostText(caption, pageUrl))}`;
}

/** X counts every link as 23 characters; the card comes from twitter:image. */
export const X_TEXT_MAX = 280;
export const X_LINK_WEIGHT = 23;

/** X web intent: caption (clipped for the 280 limit) plus the link, which unfurls into the chart card. */
export function xShareHref(caption: string, pageUrl: string): string {
  const link = pageUrl.trim();
  // Clip against X's fixed link weight, not the URL's real length.
  const text = clipPostText(caption, "x".repeat(X_LINK_WEIGHT), X_TEXT_MAX).replace(/\n*x{23}$/, "").trim();
  const params = new URLSearchParams();
  if (text) params.set("text", text);
  if (link) params.set("url", link);
  return `https://x.com/intent/post?${params.toString()}`;
}

/** Reddit link submit: title + URL; the post thumbnail comes from og:image. */
export function redditShareHref(title: string, pageUrl: string): string {
  const params = new URLSearchParams({ url: pageUrl.trim(), title: title.trim().slice(0, 300) });
  return `https://www.reddit.com/submit?${params.toString()}`;
}

/** WhatsApp: one text body; the link's preview card comes from og:image (keep it < ~300 KB). */
export function whatsappShareHref(caption: string, pageUrl: string): string {
  const text = [caption.trim(), pageUrl.trim()].filter(Boolean).join("\n\n");
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Telegram share: URL plus caption; Telegram renders the Open Graph card. */
export function telegramShareHref(caption: string, pageUrl: string): string {
  const params = new URLSearchParams({ url: pageUrl.trim() });
  if (caption.trim()) params.set("text", caption.trim());
  return `https://t.me/share/url?${params.toString()}`;
}

/** Facebook's sharer only takes the page URL; the card comes from Open Graph. */
export function facebookShareHref(pageUrl: string): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl.trim())}`;
}

/** Mail app compose with the caption and the public chart link. */
export function emailShareHref(subject: string, body: string): string {
  const params = new URLSearchParams();
  const title = subject.trim();
  const text = body.trim();
  if (title) params.set("subject", title);
  if (text) params.set("body", text);
  const q = params.toString();
  return q ? `mailto:?${q}` : "mailto:";
}

/**
 * Headline for link cards (og:title, tab title): auto titles are built from raw
 * column names ("name sized by total"), so read snake_case as words, lead with a
 * capital, and name the source when there is one.
 */
export function shareHeadline(title: string, source?: string | null): string {
  let t = (title || "").trim().replace(/([a-z0-9])_([a-z0-9])/gi, "$1 $2").replace(/\s+/g, " ");
  if (!t) t = "Loom chart";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  const src = (source || "")
    .trim()
    .replace(/^.*[\\/]/, "")
    .replace(/\.(csv|tsv|json|parquet|xlsx?)$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!src || t.toLowerCase().includes(src.toLowerCase())) return t.slice(0, 110);
  return `${t} · ${src}`.slice(0, 110);
}

/** Short post caption ready to paste under a social image. */
export function buildSocialCaption(input: CaptionInput): string {
  const lines: string[] = [];
  const title = input.title.trim();
  if (title) lines.push(title);
  const sub = input.subtitle?.trim();
  if (sub && sub !== title) lines.push(sub);
  const reason = input.reason?.trim();
  if (reason) lines.push(reason);
  const meta: string[] = [];
  if (input.source?.trim()) meta.push(`Source: ${input.source.trim()}`);
  if (input.handle?.trim()) meta.push(input.handle.trim());
  if (meta.length) lines.push(meta.join(" · "));
  return lines.join("\n");
}

/**
 * Draw attribution footer onto an already-composited export canvas.
 * Title/subtitle stay on the chart layers; this adds source / handle / mark.
 */
export function drawExportBurnIn(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    burnIn: ExportBurnInOptions;
    sourceLabel?: string | null;
    themeText?: string;
    themeMuted?: string;
    themeBg?: string;
    /** Keep the bar this far above the bottom edge (Stories reply-bar safe zone). */
    bottomInset?: number;
  },
): void {
  const { burnIn } = opts;
  const parts: string[] = [];
  if (burnIn.includeSource && opts.sourceLabel?.trim()) {
    parts.push(opts.sourceLabel.trim());
  }
  if (burnIn.includeTimestamp) {
    parts.push(
      new Date().toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
  }
  if (burnIn.includeHandle && burnIn.handleText.trim()) {
    parts.push(burnIn.handleText.trim());
  }
  if (burnIn.includeLoomMark) {
    parts.push("Made with Loom");
  }
  if (parts.length === 0) return;

  const pad = Math.max(12, Math.round(Math.min(w, h) * 0.02));
  const fontSize = burnInFontSize(w, h);
  const line = parts.join("  ·  ");
  const barH = fontSize + pad;
  const inset = Math.max(0, Math.min(h * 0.5, opts.bottomInset ?? 0));

  ctx.save();
  const bg = opts.themeBg ?? "#0a0a0c";
  ctx.fillStyle = bg.length === 7 ? `${bg}cc` : "rgba(10,10,12,0.8)";
  // Prefer semi-transparent bar if we can parse hex
  if (/^#[0-9a-fA-F]{6}$/.test(bg)) {
    const r = parseInt(bg.slice(1, 3), 16);
    const g = parseInt(bg.slice(3, 5), 16);
    const b = parseInt(bg.slice(5, 7), 16);
    ctx.fillStyle = `rgba(${r},${g},${b},0.82)`;
  }
  ctx.fillRect(0, h - inset - barH - pad * 0.5, w, barH + pad * 0.5);
  ctx.fillStyle = opts.themeMuted ?? "#6b6b78";
  ctx.font = `${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fitted = truncateTextToWidth(ctx, line, w - pad * 2);
  ctx.fillText(fitted, w / 2, h - inset - (barH + pad * 0.5) / 2);
  ctx.restore();
}

/**
 * Burn-in type size. Social presets (≤ 1200 px wide) are viewed shrunk on a
 * phone, so they never go below 20 px; larger figures keep the quieter ramp.
 */
export function burnInFontSize(w: number, h: number): number {
  const short = Math.min(w, h);
  if (w <= 1200) return Math.max(20, Math.round(short * 0.03));
  return Math.max(11, Math.round(short * 0.018));
}

/** Safe-zone insets for 9:16 Stories UI chrome (fractions of height). */
export const STORIES_SAFE_ZONE = {
  top: 0.14,
  bottom: 0.2,
} as const;

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

export async function shareOrDownloadFile(
  blob: Blob,
  filename: string,
  title = "Loom chart",
): Promise<"shared" | "downloaded"> {
  const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
  const nav = typeof navigator !== "undefined" ? navigator : null;
  if (
    nav &&
    typeof nav.share === "function" &&
    (!nav.canShare || nav.canShare({ files: [file] }))
  ) {
    try {
      await nav.share({ files: [file], title });
      return "shared";
    } catch (e) {
      // User cancel → don't fall through to download noise
      if (e instanceof Error && e.name === "AbortError") throw e;
    }
  }
  const saved = await downloadBlob(blob, filename);
  if (saved === "cancelled") throw new DOMException("Share cancelled", "AbortError");
  // Callers toast success on return — don't claim a save that never happened.
  if (saved === "unsupported") throw new Error("Couldn’t save the file on this device");
  return saved === "shared" ? "shared" : "downloaded";
}

export { copyTextPromiseToClipboard, copyTextToClipboard } from "./clipboardText";

export function slugifyFilename(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "loom-export";
  const safe = trimmed
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return (safe || "loom-export").slice(0, 80);
}

export async function buildCarouselZip(
  slides: { filename: string; blob: Blob }[],
  extras?: { name: string; text: string }[],
): Promise<Blob> {
  const entries: { name: string; data: Uint8Array }[] = [];
  for (const slide of slides) {
    const buf = new Uint8Array(await slide.blob.arrayBuffer());
    entries.push({ name: slide.filename, data: buf });
  }
  if (extras) {
    const enc = new TextEncoder();
    for (const ex of extras) {
      entries.push({ name: ex.name, data: enc.encode(ex.text) });
    }
  }
  const zip = buildZip(entries);
  const ab = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  return new Blob([ab], { type: "application/zip" });
}

/** Open Graph / link-preview canvas size (≈1.91:1). */
export const LINK_PREVIEW_SIZE = { width: 1200, height: 627 } as const;

/** Link-card type ramp (px on the 1200×627 card). */
export const LINK_CARD_TYPE = { title: 48, titleMin: 44, source: 20, brand: 18 } as const;

export type LinkPreviewImage = { dataUrl: string; width: number; height: number; type: string };

/** Card ink: dark ink on light mattes, light ink on dark ones. */
const CARD_INK_DARK = "#16161a";
const CARD_INK_LIGHT = "#f5f5f7";
const CARD_FALLBACK_MATTE = "#0a0a0c";

/**
 * How a w×h image should land on the W×H card. Images near the card aspect
 * (or carrying their own title / footer chrome) are cover-cropped around the
 * centre; only bare, far-off-aspect images get the title plate.
 */
export function linkPreviewFit(
  w: number,
  h: number,
  opts: { hasChrome?: boolean; hasTitle?: boolean; W?: number; H?: number } = {},
): { mode: "cover" | "contain" | "plate"; sx: number; sy: number; sw: number; sh: number } {
  const W = opts.W ?? LINK_PREVIEW_SIZE.width;
  const H = opts.H ?? LINK_PREVIEW_SIZE.height;
  const card = W / H;
  const img = w / h;
  // Crop rect of the source that fills the card.
  let sw = w;
  let sh = h;
  if (img > card) sw = h * card;
  else sh = w / card;
  const sx = (w - sw) / 2;
  const sy = (h - sh) / 2;
  const kept = (sw * sh) / Math.max(1, w * h);
  const hasChrome = opts.hasChrome !== false;
  if (kept >= 0.82) return { mode: "cover", sx, sy, sw, sh };
  if (hasChrome) {
    // A stage capture already has its title and footer drawn — never plate it twice.
    return kept >= 0.62 ? { mode: "cover", sx, sy, sw, sh } : { mode: "contain", sx: 0, sy: 0, sw: w, sh: h };
  }
  return opts.hasTitle ? { mode: "plate", sx: 0, sy: 0, sw: w, sh: h } : { mode: "contain", sx: 0, sy: 0, sw: w, sh: h };
}

/**
 * Last-resort link card from an arbitrary image (the purpose-built card is
 * linkCard.renderActiveLinkCard). Returns real dimensions and type, even on failure.
 */
export async function toLinkPreviewImage(
  blob: Blob,
  opts?: { quality?: number; fill?: string; title?: string; source?: string; hasChrome?: boolean },
): Promise<LinkPreviewImage> {
  const quality = opts?.quality ?? 0.86;
  const fill = opts?.fill ?? CARD_FALLBACK_MATTE;
  const { width: W, height: H } = LINK_PREVIEW_SIZE;
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("no 2d");
    const matte = sampleEdgeColor(bmp) ?? fill;
    ctx.fillStyle = matte;
    ctx.fillRect(0, 0, W, H);
    const title = (opts?.title || "").trim();
    const source = (opts?.source || "").trim();
    const fit = linkPreviewFit(bmp.width, bmp.height, { hasChrome: opts?.hasChrome, hasTitle: !!(title || source) });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (fit.mode === "cover") {
      ctx.drawImage(bmp, fit.sx, fit.sy, fit.sw, fit.sh, 0, 0, W, H);
    } else if (fit.mode === "plate") {
      paintLinkPlate(ctx, bmp, W, H, matte, title, source);
    } else {
      const s = Math.min(W / bmp.width, H / bmp.height);
      const dw = bmp.width * s;
      const dh = bmp.height * s;
      ctx.drawImage(bmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
    bmp.close();
    return { dataUrl: c.toDataURL("image/jpeg", quality), width: W, height: H, type: "image/jpeg" };
  } catch {
    // Hand back the original bytes with their true size and type, not a guess.
    const width = bmp?.width ?? 0;
    const height = bmp?.height ?? 0;
    bmp?.close?.();
    const dataUrl = await blobToDataUrl(blob).catch(() => "");
    return { dataUrl, width, height, type: blob.type || "application/octet-stream" };
  }
}

/**
 * Place the real chart on a 1200×627 JPEG for link unfurls (data URL).
 * Kept for callers that only need the URL; see toLinkPreviewImage.
 */
export async function toLinkPreviewJpeg(
  blob: Blob,
  opts?: { quality?: number; fill?: string; title?: string; source?: string; hasChrome?: boolean },
): Promise<string> {
  return (await toLinkPreviewImage(blob, opts)).dataUrl;
}

/** Average colour of an image's four corners (the card matte), or null. */
export function sampleEdgeColor(bmp: CanvasImageSource & { width: number; height: number }, inset = 0): string | null {
  try {
    const n = 4;
    const c = document.createElement("canvas");
    c.width = n;
    c.height = n;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    const ix = Math.max(0, Math.min(bmp.width / 2 - n, inset));
    const iy = Math.max(0, Math.min(bmp.height / 2 - n, inset));
    const corners: Array<[number, number]> = [
      [ix, iy],
      [Math.max(0, bmp.width - n - ix), iy],
      [ix, Math.max(0, bmp.height - n - iy)],
      [Math.max(0, bmp.width - n - ix), Math.max(0, bmp.height - n - iy)],
    ];
    for (const [sx, sy] of corners) {
      ctx.clearRect(0, 0, n, n);
      ctx.drawImage(bmp, sx, sy, n, n, 0, 0, n, n);
      const data = ctx.getImageData(0, 0, n, n).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! < 8) continue;
        r += data[i]!;
        g += data[i + 1]!;
        b += data[i + 2]!;
        count += 1;
      }
    }
    if (!count) return null;
    return `rgb(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)})`;
  } catch {
    return null;
  }
}

export function parseRgb(input: string): [number, number, number] | null {
  const hex = input.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = Number.parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = input.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!rgb) return null;
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
}

/** True when `color` is light enough to need dark ink. */
export function isLightColor(color: string): boolean {
  const rgb = parseRgb(color) ?? [10, 10, 12];
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.62;
}

function paintLinkPlate(
  ctx: CanvasRenderingContext2D,
  bmp: ImageBitmap,
  W: number,
  H: number,
  matte: string,
  title: string,
  source: string,
): void {
  const light = isLightColor(matte);
  const ink = light ? CARD_INK_DARK : CARD_INK_LIGHT;
  const quiet = light ? "rgba(22, 22, 26, 0.62)" : "rgba(245, 245, 247, 0.7)";
  const side = 40;
  const header = title ? 96 : 24;
  const footer = source ? 52 : 24;
  const availW = W - side * 2;
  const availH = H - header - footer;
  const scale = Math.min(availW / bmp.width, availH / bmp.height);
  const dw = bmp.width * scale;
  const dh = bmp.height * scale;
  const x = (W - dw) / 2;
  const y = header + (availH - dh) / 2;
  ctx.drawImage(bmp, x, y, dw, dh);

  ctx.textBaseline = "middle";
  ctx.font = `700 ${LINK_CARD_TYPE.brand + 4}px ui-sans-serif, system-ui, sans-serif`;
  const mark = "Loom";
  const markW = ctx.measureText(mark).width;
  if (title) {
    ctx.fillStyle = ink;
    let size: number = LINK_CARD_TYPE.title;
    ctx.font = `700 ${size}px ui-sans-serif, system-ui, sans-serif`;
    if (ctx.measureText(title).width > availW - markW - 32) {
      size = LINK_CARD_TYPE.titleMin;
      ctx.font = `700 ${size}px ui-sans-serif, system-ui, sans-serif`;
    }
    ctx.fillText(truncateTextToWidth(ctx, title, availW - markW - 32), side, 24 + size / 2 + 4);
  }
  ctx.fillStyle = quiet;
  ctx.font = `700 ${LINK_CARD_TYPE.brand + 4}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(mark, W - side - markW, 24 + LINK_CARD_TYPE.title / 2 + 4);
  if (source) {
    ctx.fillStyle = quiet;
    ctx.font = `500 ${LINK_CARD_TYPE.source}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "right";
    // Bottom-right: X overlays its domain chip on the bottom-left corner.
    ctx.fillText(truncateTextToWidth(ctx, source, availW - 320), W - side, H - 26);
    ctx.textAlign = "left";
  }
}
