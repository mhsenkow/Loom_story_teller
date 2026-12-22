// =================================================================
// storyRoutes — Share story publishing, serving, deletion & oEmbed
// =================================================================
// Extracted from catalog-proxy.ts (LOOM 5.02). Uses R2 (`env.LOOM_R2`)
// when bound and falls back cleanly to KV (`env.LOOM_STORIES`).
//
// Unfurl contract (see DOCS.md "Share story pages"):
//   s:<id>:html   server-rendered page (never client HTML)
//   s:<id>:img    link card (og:image / twitter:image), sniffed size
//   s:<id>:fig    full figure shown on the page (optional)
//   s:<id>:img<N> carousel slides 1…6 (optional)
//   s:<id>:data   rows the chart was built from (optional)
//   s:<id>:ttl    small marker that outlives the story, so a gone link
//                 answers 410 ("expired" / "removed") and a never-was
//                 link answers 404.
// =================================================================

import { timingSafeBearerEqual } from "./authTiming";
import { sniffImage, sniffImageType, type SniffedImageType } from "./imageSniff";
import { applyBaselineSecurityHeaders } from "../src/lib/securityHeaders";
import {
  MAX_FIG_IMAGE_BYTES,
  MAX_OG_IMAGE_BYTES,
  MAX_STORY_ALT_CHARS,
  MAX_STORY_DATA_BYTES,
  MAX_STORY_SLIDES,
  STORY_DELETE_TOKEN_HEADER,
  utf8ByteLength,
  type StoryPayload,
  type StorySlide,
} from "../src/lib/workerCatalogPolicy";
import {
  CORS,
  STORY_TTL_SECONDS,
  bearerToken,
  clientIp,
  hasStoryStorage,
  json,
  parseJsonBody,
  publicWebOrigin,
  rateLimitAllow,
  storyDelete,
  storyGetWithMeta,
  storyMutationAuthorized,
  storyPut,
  type Env,
  type StoryMetadata,
} from "./workerHttp";

/** Sandbox published HTML so scripts cannot read loom.ibm.io storage or hijack top navigation. */
const STORY_HTML_CSP =
  "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Browser cache short; edge can hold a bit longer and purge on DELETE. */
const STORY_BROWSER_MAX_AGE = 300;
const STORY_EDGE_S_MAXAGE = 3600;
/** Images: one hour everywhere so a takedown reaches every colo within the hour. */
const STORY_IMAGE_CACHE_CONTROL = "public, max-age=3600, s-maxage=3600";
/** oEmbed cache_age (seconds) and its Cache-Control. */
const OEMBED_CACHE_AGE = 3600;
/**
 * Whole JSON body. Base64 inflates images by 4/3, so a 1 MB card + 1.5 MB figure
 * + 900 KB of data leaves ~2 MB for slides — send slides as ~300 KB JPEGs.
 */
const MAX_STORY_POST_BYTES = 6 * 1024 * 1024;
const MAX_STORY_HTML_BYTES = 4 * 1024 * 1024;
/** The ttl marker outlives the story by a year so old links say "expired", not "not found". */
const STORY_GONE_MARKER_GRACE_SECONDS = 60 * 60 * 24 * 365;
const MAX_TITLE_CHARS = 140;
const MAX_DESCRIPTION_CHARS = 300;

/** Static share-page palette (named constants — the page cannot read the app's CSS tokens). */
const STORY_ACCENT = "#6a5ce0";
const STORY_PALETTE = {
  dark: {
    bg: "#0b0b0f",
    surface: "#14141a",
    border: "#2a2a34",
    text: "#f4f4f6",
    muted: "#c2c2cc",
    faint: "#9b9ba8",
    link: "#b3a9ff",
    accent: STORY_ACCENT,
    accentText: "#ffffff",
  },
  light: {
    bg: "#f5f5f8",
    surface: "#ffffff",
    border: "#dedee6",
    text: "#14141a",
    muted: "#3f3f4a",
    faint: "#62626e",
    link: "#4a3dc4",
    accent: "#5b4dd6",
    accentText: "#ffffff",
  },
} as const;

type Palette = Record<keyof (typeof STORY_PALETTE)["dark"], string>;

function paletteVars(p: Palette): string {
  return `--bg:${p.bg};--surface:${p.surface};--border:${p.border};--text:${p.text};--muted:${p.muted};--faint:${p.faint};--link:${p.link};--accent:${p.accent};--accent-text:${p.accentText}`;
}

function escHtmlText(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Code-point safe truncation (never splits an emoji's surrogate pair). */
function clip(s: string, max: number): string {
  const cps = Array.from(s);
  if (cps.length <= max) return s;
  return `${cps.slice(0, max - 1).join("").trimEnd()}…`;
}

/** Plain single-line text, trimmed and capped; undefined when empty / not a string. */
function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? clip(t, max) : undefined;
}

function safeStoryHref(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  try {
    const u = new URL(raw);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {
    /* ignore */
  }
  return fallback;
}

/**
 * Loom deep link, always on the public origin: a link minted on a dev /
 * workers.dev / native host keeps its path + hash but moves to `origin`,
 * so a share page can never send viewers to a third-party site.
 */
function loomHref(raw: unknown, origin: string): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  try {
    const u = new URL(raw.trim(), origin);
    if (u.protocol !== "https:" && u.protocol !== "http:" && u.protocol !== "tauri:" && u.protocol !== "capacitor:") {
      return undefined;
    }
    const rebased = `${origin}${u.pathname === "" ? "/" : u.pathname}${u.search}${u.hash}`;
    // The bare origin is not a deep link — callers fall back instead.
    return rebased === `${origin}/` ? undefined : rebased;
  } catch {
    return undefined;
  }
}

/** Story text after validation. */
interface NormalizedStory {
  title: string;
  /** False when the client sent no title (URL slug stays "chart", metadata title stays empty). */
  titleProvided: boolean;
  subtitle?: string;
  /** What unfurlers show: the caption, else the subtitle, else "<title> — a chart made with Loom." */
  description: string;
  /** The caption as posted (shown under the figure). */
  caption?: string;
  alt: string;
  footnote?: string;
  openUrl?: string;
  liveUrl?: string;
  sourceLabel?: string;
  sourceUrl?: string;
  capturedAt?: Date;
  theme?: "dark" | "light";
}

export function normalizeStoryPayload(raw: Partial<StoryPayload> | undefined, origin: string, fallbackTitle?: string): NormalizedStory {
  const s = raw ?? {};
  const given = cleanText(s.title, MAX_TITLE_CHARS) ?? cleanText(fallbackTitle, MAX_TITLE_CHARS);
  const title = given ?? "Loom chart";
  const subtitle = cleanText(s.subtitle, 240);
  const caption = typeof s.description === "string" && s.description.trim() ? clip(s.description.trim(), 1200) : undefined;
  const description =
    cleanText(s.description, MAX_DESCRIPTION_CHARS) ?? subtitle ?? clip(`${title} — a chart made with Loom.`, MAX_DESCRIPTION_CHARS);
  const alt = cleanText(s.alt, MAX_STORY_ALT_CHARS) ?? clip(`Chart: ${title}`, MAX_STORY_ALT_CHARS);
  let sourceUrl: string | undefined;
  if (typeof s.sourceUrl === "string") {
    const href = safeStoryHref(s.sourceUrl.trim(), "");
    sourceUrl = href || undefined;
  }
  let capturedAt: Date | undefined;
  if (typeof s.capturedAt === "string" || typeof s.capturedAt === "number") {
    const d = new Date(s.capturedAt);
    if (Number.isFinite(d.getTime())) capturedAt = d;
  }
  return {
    title,
    titleProvided: Boolean(given),
    subtitle,
    description,
    caption,
    alt,
    footnote: cleanText(s.footnote, 240),
    openUrl: loomHref(s.openUrl, origin),
    liveUrl: loomHref(s.liveUrl, origin),
    sourceLabel: cleanText(s.sourceLabel, 80),
    sourceUrl,
    capturedAt,
    theme: s.theme === "light" || s.theme === "dark" ? s.theme : undefined,
  };
}

/** A hosted image the page / card points at. */
export interface StoryImageRef {
  url: string;
  type?: string;
  width?: number;
  height?: number;
}

interface StorySlideRef extends StoryImageRef {
  alt?: string;
  caption?: string;
  openUrl?: string;
}

interface StoryRenderContext {
  origin: string;
  pageUrl: string;
  oembedUrl: string;
  /** og:image / twitter:image. */
  card: StoryImageRef;
  /** The big <img> on the page. */
  figure: StoryImageRef;
  slides: StorySlideRef[];
  /** `${origin}/#story=<id>` when rows were stored with the story. */
  dataOpenUrl?: string;
  publishedAt: Date;
}

const CAPTURED_FMT = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function dimAttrs(img: StoryImageRef): string {
  return img.width && img.height ? ` width="${img.width}" height="${img.height}"` : "";
}

function iconLinks(origin: string): string {
  return `<link rel="icon" type="image/png" sizes="32x32" href="${origin}/favicon-32x32.png"><link rel="icon" href="${origin}/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="${origin}/apple-touch-icon.png">`;
}

function themeStyle(theme: "dark" | "light" | undefined): string {
  if (theme) {
    return `:root{color-scheme:${theme};${paletteVars(STORY_PALETTE[theme])}}`;
  }
  // No captured theme → follow the viewer, dark first.
  return `:root{color-scheme:dark light;${paletteVars(STORY_PALETTE.dark)}}@media (prefers-color-scheme: light){:root{${paletteVars(STORY_PALETTE.light)}}}`;
}

const STORY_BASE_CSS =
  "*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.5;-webkit-font-smoothing:antialiased}main{max-width:1040px;margin:0 auto;padding:clamp(16px,4vw,40px) clamp(14px,4vw,32px) 48px;display:grid;gap:18px}.brand{display:flex;align-items:center;gap:8px;color:var(--faint);font-size:13px;font-weight:600;letter-spacing:.02em;text-decoration:none}.brand img{border-radius:6px}h1{margin:0;font-size:clamp(22px,3.4vw,34px);line-height:1.18;letter-spacing:-.01em;text-wrap:balance}.deck{margin:8px 0 0;color:var(--muted);font-size:clamp(15px,1.8vw,18px);max-width:68ch;line-height:1.45}figure{margin:0;display:grid;gap:10px}.frame{background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden;width:100%;display:flex;align-items:center;justify-content:center}.frame img{display:block;max-width:100%;width:100%;height:auto;max-height:min(82vh,960px);object-fit:contain}figcaption,.caption{margin:0;color:var(--muted);font-size:16px;max-width:72ch;white-space:pre-line}.meta{margin:0;color:var(--faint);font-size:12.5px;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center}.meta-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:999px;background:var(--surface);border:1px solid var(--border);color:var(--muted);line-height:1.35}.meta-badge a{color:var(--link);text-decoration:none}.meta-badge a:hover{text-decoration:underline}.slides{display:grid;gap:28px}.slide-cta{font-size:14px;color:var(--link);font-weight:600}.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding-top:4px}.cta{display:inline-flex;align-items:center;min-height:44px;padding:10px 18px;border-radius:10px;background:var(--accent);color:var(--accent-text);text-decoration:none;font-weight:650;font-size:15px}.cta.secondary{background:transparent;color:var(--text);border:1px solid var(--border)}.made{margin-left:auto;color:var(--faint);font-size:13px}a:focus-visible{outline:2px solid var(--link);outline-offset:2px}.slides figure{padding-top:24px;border-top:1px solid var(--border)}@media (max-width:560px){.cta{flex:1 1 100%;justify-content:center}.made{margin-left:0}}";

function frameAspectStyle(img: StoryImageRef): string {
  if (!img.width || !img.height || !Number.isFinite(img.width) || !Number.isFinite(img.height) || img.width <= 0 || img.height <= 0) {
    return "";
  }
  return ` style="aspect-ratio:${Math.round(img.width)} / ${Math.round(img.height)}"`;
}

/** Server-rendered story HTML (zero untrusted HTML; every field escaped). */
export function renderStructuredStoryHtml(story: NormalizedStory, ctx: StoryRenderContext): string {
  const e = escHtmlText;
  const title = e(story.title);
  const desc = e(story.description);
  const alt = e(story.alt);
  const safeOrigin = safeStoryHref(ctx.origin, "https://loom.ibm.io").replace(/\/+$/, "");
  const card = ctx.card;
  const cardMeta = [
    `<meta property="og:image" content="${e(card.url)}">`,
    card.url.startsWith("https:") ? `<meta property="og:image:secure_url" content="${e(card.url)}">` : "",
    card.type ? `<meta property="og:image:type" content="${e(card.type)}">` : "",
    card.width && card.height
      ? `<meta property="og:image:width" content="${card.width}"><meta property="og:image:height" content="${card.height}">`
      : "",
    `<meta property="og:image:alt" content="${alt}">`,
  ].join("");
  const published = ctx.publishedAt.toISOString();
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Loom</title><meta name="description" content="${desc}"><meta name="theme-color" content="${STORY_ACCENT}"><meta property="og:site_name" content="Loom"><meta property="og:type" content="article"><meta property="og:locale" content="en_US"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${e(ctx.pageUrl)}">${cardMeta}<meta property="article:published_time" content="${published}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="${e(card.url)}"><meta name="twitter:image:alt" content="${alt}"><link rel="canonical" href="${e(ctx.pageUrl)}"><link rel="alternate" type="application/json+oembed" href="${e(ctx.oembedUrl)}" title="${title}">${iconLinks(safeOrigin)}<style>${themeStyle(story.theme)}${STORY_BASE_CSS}</style>`;

  const fig = ctx.figure;
  const mainFigure = `<figure><div class="frame"${frameAspectStyle(fig)}><img src="${e(fig.url)}" alt="${alt}"${dimAttrs(fig)}></div>${
    story.caption ? `<figcaption>${e(story.caption)}</figcaption>` : ""
  }</figure>`;

  const slides = ctx.slides.length
    ? `<section class="slides" aria-label="More figures">${ctx.slides
        .map((s, i) => {
          const sAlt = e(s.alt || `${story.title} — figure ${i + 2}`);
          const safeSlideUrl = s.openUrl ? safeStoryHref(s.openUrl, "") : "";
          const cta = safeSlideUrl
            ? `<a class="slide-cta" href="${e(safeSlideUrl)}" target="_blank" rel="noopener">Open this view in Loom →</a>`
            : "";
          return `<figure data-slide="${i + 1}"><div class="frame"${frameAspectStyle(s)}><img src="${e(s.url)}" alt="${sAlt}"${dimAttrs(s)} loading="lazy"></div>${
            s.caption ? `<figcaption>${e(s.caption)}</figcaption>` : ""
          }${cta}</figure>`;
        })
        .join("")}</section>`
    : "";

  const metaBits: string[] = [];
  if (story.sourceLabel) {
    const label = e(story.sourceLabel);
    const safeSrcUrl = story.sourceUrl ? safeStoryHref(story.sourceUrl, "") : "";
    metaBits.push(
      `<span class="meta-badge">Data: ${
        safeSrcUrl ? `<a href="${e(safeSrcUrl)}" target="_blank" rel="noopener nofollow">${label}</a>` : label
      }</span>`,
    );
  }
  if (story.capturedAt) {
    metaBits.push(`<span class="meta-badge">Captured ${CAPTURED_FMT.format(story.capturedAt)}</span>`);
  }
  if (story.footnote) metaBits.push(`<span class="meta-badge">${e(story.footnote)}</span>`);
  const metaLine = metaBits.length ? `<div class="meta" role="contentinfo">${metaBits.join("")}</div>` : "";

  const actions: string[] = [];
  const openFallback = safeStoryHref(story.openUrl, `${safeOrigin}/`);
  const safeDataOpenUrl = ctx.dataOpenUrl ? safeStoryHref(ctx.dataOpenUrl, `${safeOrigin}/`) : "";
  const safeLiveUrl = story.liveUrl ? safeStoryHref(story.liveUrl, "") : "";
  if (safeDataOpenUrl) {
    actions.push(
      `<a class="cta" data-loom-open="1" href="${e(safeDataOpenUrl)}" target="_blank" rel="noopener">Open with the shared data</a>`,
    );
    const live = safeLiveUrl || safeStoryHref(story.openUrl, "");
    if (live) actions.push(`<a class="cta secondary" data-loom-live="1" href="${e(live)}" target="_blank" rel="noopener">Open with live data</a>`);
  } else {
    actions.push(
      `<a class="cta" data-loom-open="1" href="${e(openFallback)}" target="_blank" rel="noopener">Open this chart in Loom</a>`,
    );
    if (safeLiveUrl && safeLiveUrl !== openFallback) {
      actions.push(`<a class="cta secondary" data-loom-live="1" href="${e(safeLiveUrl)}" target="_blank" rel="noopener">Open with live data</a>`);
    }
  }

  const body = `<main><a class="brand" href="${e(safeOrigin)}/" target="_blank" rel="noopener"><img src="${e(safeOrigin)}/favicon-32x32.png" width="20" height="20" alt="">Loom</a><header><h1>${title}</h1>${
    story.subtitle ? `<p class="deck">${e(story.subtitle)}</p>` : ""
  }</header>${mainFigure}${metaLine}${slides}<footer class="actions">${actions.join("")}<span class="made">Made with Loom</span></footer></main>`;

  return `<!DOCTYPE html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
}

/** ≥128 bits of entropy as hex (32 chars). */
export function storyId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Readable bit of a share URL: /plot/correlation-matrix/{id} */
function storySlug(title: string | undefined): string {
  const slug = (title || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "chart";
}

function storyPageUrl(origin: string, id: string, title: string | undefined): string {
  return `${origin}/plot/${storySlug(title)}/${id}`;
}

function oembedUrlFor(origin: string, pageUrl: string): string {
  return `${origin}/oembed?url=${encodeURIComponent(pageUrl)}`;
}

const LOOM_SHARE_IMG_TOKEN = "__LOOM_SHARE_IMG__";
const LOOM_OG_IMG_TOKEN = "__LOOM_OG_IMG__";
const LOOM_PAGE_URL_TOKEN = "__LOOM_PAGE_URL__";
const LOOM_OEMBED_URL_TOKEN = "__LOOM_OEMBED_URL__";

function storyOgPlaceholder(origin: string): string {
  return `${origin}/og.png`;
}

function storyHtmlHasUnreplacedTokens(html: string): boolean {
  return (
    html.includes(LOOM_OG_IMG_TOKEN) ||
    html.includes(LOOM_SHARE_IMG_TOKEN) ||
    html.includes(LOOM_PAGE_URL_TOKEN) ||
    html.includes(LOOM_OEMBED_URL_TOKEN)
  );
}

function extFor(contentType: string | undefined): string {
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/webp") return "webp";
  return "png";
}

function hostedStoryImageUrl(
  origin: string,
  id: string,
  title: string | undefined,
  contentType: string | undefined,
  part: "" | "fig" | `s${number}` = "",
): string | null {
  if (!contentType) return null;
  return `${storyPageUrl(origin, id, title)}${part ? `.${part}` : ""}.${extFor(contentType)}`;
}

/** Replace leftover publish tokens so unfurlers never see literal __LOOM_*__ values (legacy stored pages). */
export function finalizeStoryHtmlTokens(
  html: string,
  origin: string,
  id: string,
  title: string | undefined,
  hostedImageUrl: string | null,
): string {
  const page = storyPageUrl(origin, id, title);
  let out = html.split(LOOM_PAGE_URL_TOKEN).join(page);
  out = out.split(LOOM_OEMBED_URL_TOKEN).join(oembedUrlFor(origin, page));
  const ogFallback = hostedImageUrl ?? storyOgPlaceholder(origin);
  if (out.includes(LOOM_OG_IMG_TOKEN)) {
    out = out.split(LOOM_OG_IMG_TOKEN).join(ogFallback);
  }
  if (out.includes(LOOM_SHARE_IMG_TOKEN)) {
    out = out.split(LOOM_SHARE_IMG_TOKEN).join(hostedImageUrl ?? ogFallback);
  }
  return out;
}

/**
 * Id (+ part) from /plot/{slug}/{id}, /plot/{id}, /s/{id}, or /p/{id}.
 * Parts: `.data`, `.img|.jpg|.jpeg|.png|.webp` (link card), `.fig[.ext]` (figure), `.s1…s6[.ext]` (slides).
 */
export function storyFileFromPath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  const file = "([a-z0-9]{8,32}(?:\\.data|(?:\\.(?:fig|s[1-6]))?(?:\\.(?:img|jpe?g|png|webp))?))";
  const plot = path.match(new RegExp(`^/plot/(?:[a-z0-9-]+/)?${file}$`, "i"));
  if (plot?.[1]) return plot[1];
  const legacy = path.match(new RegExp(`^/(?:s|p)/${file}$`, "i"));
  return legacy?.[1] ?? null;
}

type StoryPart = { kind: "html" } | { kind: "data" } | { kind: "og" } | { kind: "fig" } | { kind: "slide"; n: number };

function parseStoryFile(file: string): { id: string; part: StoryPart } | null {
  const m = file.match(/^([a-z0-9]{8,32})(?:\.(data)|(?:\.(fig|s[1-6]))?(?:\.(img|jpe?g|png|webp))?)$/i);
  if (!m) return null;
  const [, id, data, sub, ext] = m;
  if (data) return { id: id!, part: { kind: "data" } };
  if (sub?.toLowerCase() === "fig") return { id: id!, part: { kind: "fig" } };
  if (sub) return { id: id!, part: { kind: "slide", n: Number(sub.slice(1)) } };
  if (ext) return { id: id!, part: { kind: "og" } };
  return { id: id!, part: { kind: "html" } };
}

function storageKey(id: string, part: StoryPart): string {
  switch (part.kind) {
    case "html":
      return `s:${id}:html`;
    case "data":
      return `s:${id}:data`;
    case "og":
      return `s:${id}:img`;
    case "fig":
      return `s:${id}:fig`;
    case "slide":
      return `s:${id}:img${part.n}`;
  }
}

function ttlMarkerKey(id: string): string {
  return `s:${id}:ttl`;
}

// ---- Image intake ---------------------------------------------------

interface DecodedImage {
  bytes: Uint8Array;
  type: SniffedImageType;
  width?: number;
  height?: number;
}

type DecodeResult = { ok: true; image: DecodedImage } | { ok: false; response: Response };

function formatBytes(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.ceil(n / 1000)} KB`;
}

function base64DecodedLength(b64: string): number {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/** Decode + validate one `data:image/…;base64,` URL: declared type must match the bytes, size capped. */
function decodeImageDataUrl(
  raw: unknown,
  opts: { label: string; maxBytes: number; allowWebp: boolean },
): DecodeResult {
  const m = typeof raw === "string" ? raw.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!m || (m[1] === "image/webp" && !opts.allowWebp)) {
    return {
      ok: false,
      response: json({ error: `${opts.label} must be a base64 PNG${opts.allowWebp ? ", JPEG or WebP" : " or JPEG"} data URL` }, 400),
    };
  }
  const declared = m[1] as SniffedImageType;
  const b64 = m[2]!;
  const size = base64DecodedLength(b64);
  if (size > opts.maxBytes) {
    return {
      ok: false,
      response: json(
        {
          error: `${opts.label} is ${formatBytes(size)} — the limit is ${formatBytes(opts.maxBytes)}. Export it as a JPEG (1200×627 for link cards) and try again.`,
          limitBytes: opts.maxBytes,
        },
        413,
      ),
    };
  }
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return { ok: false, response: json({ error: `Invalid ${opts.label.toLowerCase()}` }, 400) };
  }
  if (sniffImageType(bytes) !== declared) {
    return { ok: false, response: json({ error: "Invalid preview image" }, 400) };
  }
  const sniffed = sniffImage(bytes);
  return {
    ok: true,
    image: { bytes, type: declared, width: sniffed?.width, height: sniffed?.height },
  };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** KV metadata is capped at 1024 bytes of JSON — shorten free text until it fits. */
function fitMetadata(meta: StoryMetadata): StoryMetadata {
  const out = { ...meta };
  const size = () => utf8ByteLength(JSON.stringify(out));
  if (size() > 1000 && out.sourceLabel) out.sourceLabel = clip(out.sourceLabel, 32);
  while (size() > 1000 && out.title && Array.from(out.title).length > 16) {
    out.title = clip(out.title, Math.floor(Array.from(out.title).length * 0.8));
  }
  return out;
}

// ---- Publish ----------------------------------------------------------

type PublishBody = {
  html?: string;
  story?: Partial<StoryPayload>;
  title?: string;
  ogImage?: string;
  figImage?: string;
  slides?: StorySlide[];
  data?: unknown;
};

export async function handlePublishStory(request: Request, env: Env): Promise<Response> {
  // Publishing is intentionally anonymous for approved Loom web origins, but
  // Origin (or STORY_ADMIN_TOKEN) is required — a missing Origin is not auth.
  if (!(await storyMutationAuthorized(request, env))) {
    return json(
      {
        error:
          "Forbidden: approved Origin required, or Authorization: Bearer <STORY_ADMIN_TOKEN> for native/ops clients",
      },
      403,
    );
  }

  const ip = clientIp(request);
  // 20 stories / hour / IP — enough for normal use, stops fill attacks
  if (!(await rateLimitAllow(env, "stories", ip, 20, 60 * 60 * 1000))) {
    return json({ error: "Too many publishes — try again later" }, 429);
  }

  const parsedStory = await parseJsonBody(request, MAX_STORY_POST_BYTES);
  if (!parsedStory.ok) {
    if (parsedStory.response.status === 413) {
      return json(
        {
          error: `This share is over ${formatBytes(MAX_STORY_POST_BYTES)} in total — use JPEG images or fewer slides, or share without data.`,
          limitBytes: MAX_STORY_POST_BYTES,
        },
        413,
      );
    }
    return parsedStory.response;
  }
  if (!parsedStory.data || typeof parsedStory.data !== "object") {
    return json({ error: "Expected a JSON object" }, 400);
  }
  const payload = parsedStory.data as PublishBody;
  const origin = publicWebOrigin(env);

  // 1. Story text: structured payload, or lifted from legacy HTML (never stored as-is).
  let story: NormalizedStory;
  if (payload.story && typeof payload.story === "object") {
    story = normalizeStoryPayload(payload.story, origin, payload.title);
  } else {
    const rawHtml = typeof payload.html === "string" ? payload.html.trim() : "";
    if (!rawHtml || utf8ByteLength(rawHtml) > MAX_STORY_HTML_BYTES) {
      return json({ error: "HTML missing or too large (4MB max)" }, 400);
    }
    if (!rawHtml.includes("<html") && !rawHtml.includes("<HTML")) {
      return json({ error: "Expected an HTML document" }, 400);
    }
    const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = rawHtml.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']*)["']/i);
    const openHrefMatch =
      rawHtml.match(/data-loom-open=["']1["'][^>]*href=["']([^"']+)["']/i) ??
      rawHtml.match(/href=["']([^"']+)["'][^>]*data-loom-open=["']1["']/i);
    const decode = (s: string | undefined) =>
      s?.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    story = normalizeStoryPayload(
      {
        title: payload.title || decode(titleMatch?.[1]?.trim()),
        description: decode(descMatch?.[1]),
        openUrl: decode(openHrefMatch?.[1]),
      },
      origin,
    );
  }

  // 2. Validate everything before the first write — a refused publish stores nothing.
  let og: DecodedImage | null = null;
  if (payload.ogImage != null && payload.ogImage !== "") {
    const r = decodeImageDataUrl(payload.ogImage, { label: "Link preview image", maxBytes: MAX_OG_IMAGE_BYTES, allowWebp: false });
    if (!r.ok) return r.response;
    og = r.image;
  }
  let fig: DecodedImage | null = null;
  if (payload.figImage != null && payload.figImage !== "") {
    const r = decodeImageDataUrl(payload.figImage, { label: "Figure image", maxBytes: MAX_FIG_IMAGE_BYTES, allowWebp: true });
    if (!r.ok) return r.response;
    fig = r.image;
  }
  const rawSlides = Array.isArray(payload.slides) ? payload.slides : [];
  if (rawSlides.length > MAX_STORY_SLIDES) {
    return json({ error: `Too many slides (${MAX_STORY_SLIDES} max)` }, 413);
  }
  const slides: { image: DecodedImage; slide: StorySlide }[] = [];
  for (const [i, slide] of rawSlides.entries()) {
    if (!slide || typeof slide !== "object") return json({ error: `Slide ${i + 1} is not an object` }, 400);
    const r = decodeImageDataUrl(slide.dataUrl, { label: `Slide ${i + 1}`, maxBytes: MAX_FIG_IMAGE_BYTES, allowWebp: true });
    if (!r.ok) return r.response;
    slides.push({ image: r.image, slide });
  }
  let dataJson: string | null = null;
  if (payload.data != null) {
    const d = typeof payload.data === "string" ? payload.data : JSON.stringify(payload.data);
    if (d.length > 2) {
      const n = utf8ByteLength(d);
      if (n > MAX_STORY_DATA_BYTES) {
        return json(
          {
            error: `Shared data is ${formatBytes(n)} — the limit is ${formatBytes(MAX_STORY_DATA_BYTES)}. Share without data, or filter the rows first.`,
            limitBytes: MAX_STORY_DATA_BYTES,
          },
          413,
        );
      }
      dataJson = d;
    }
  }

  if (!hasStoryStorage(env)) {
    return json({ error: "Story storage not configured (LOOM_R2 or LOOM_STORIES KV)" }, 503);
  }

  // 3. Store.
  const id = storyId();
  const ttl = STORY_TTL_SECONDS;
  const now = Date.now();
  const expiresAt = now + ttl * 1000;
  const slugTitle = story.titleProvided ? story.title : undefined;
  const pageUrl = storyPageUrl(origin, id, slugTitle);
  const putImage = (key: string, img: DecodedImage) =>
    storyPut(env, key, img.bytes, {
      expirationTtl: ttl,
      metadata: { contentType: img.type, width: img.width, height: img.height, expiresAt },
    });

  const writes: Promise<unknown>[] = [];
  if (dataJson) {
    writes.push(
      storyPut(env, `s:${id}:data`, dataJson, {
        expirationTtl: ttl,
        metadata: { contentType: "application/json; charset=utf-8", expiresAt },
      }),
    );
  }
  // Link unfurlers (iMessage, Slack, X…) ignore data: URLs — host every image beside the page.
  const ref = (img: DecodedImage, part: "" | "fig" | `s${number}`): StoryImageRef => ({
    url: hostedStoryImageUrl(origin, id, slugTitle, img.type, part)!,
    type: img.type,
    width: img.width,
    height: img.height,
  });
  let cardRef: StoryImageRef | null = null;
  let figRef: StoryImageRef | null = null;
  if (og) {
    writes.push(putImage(`s:${id}:img`, og));
    cardRef = ref(og, "");
  }
  if (fig) {
    writes.push(putImage(`s:${id}:fig`, fig));
    figRef = ref(fig, "fig");
  }
  const slideRefs: StorySlideRef[] = slides.map(({ image, slide }, i) => {
    writes.push(putImage(`s:${id}:img${i + 1}`, image));
    return {
      ...ref(image, `s${i + 1}`),
      alt: cleanText(slide.alt, MAX_STORY_ALT_CHARS),
      caption: typeof slide.caption === "string" && slide.caption.trim() ? clip(slide.caption.trim(), 600) : undefined,
      openUrl: loomHref(slide.openUrl, origin) ?? story.openUrl,
    };
  });
  await Promise.all(writes);

  const placeholder: StoryImageRef = { url: storyOgPlaceholder(origin), type: "image/png", width: 1200, height: 630 };
  const card = cardRef ?? figRef ?? placeholder;
  const html = renderStructuredStoryHtml(story, {
    origin,
    pageUrl,
    oembedUrl: oembedUrlFor(origin, pageUrl),
    card,
    figure: figRef ?? cardRef ?? placeholder,
    slides: slideRefs,
    dataOpenUrl: dataJson ? `${origin}/#story=${id}` : undefined,
    publishedAt: new Date(now),
  });

  const deleteToken = storyId();
  const htmlBackend = await storyPut(env, `s:${id}:html`, html, {
    expirationTtl: ttl,
    metadata: fitMetadata({
      contentType: "text/html; charset=utf-8",
      title: slugTitle ? clip(slugTitle, 120) : undefined,
      hasData: dataJson ? "1" : "0",
      ogWidth: og?.width,
      ogHeight: og?.height,
      ogType: og?.type,
      figWidth: fig?.width,
      figHeight: fig?.height,
      figType: fig?.type,
      slides: slideRefs.length || undefined,
      sourceLabel: story.sourceLabel,
      deleteTokenHash: await sha256Hex(deleteToken),
      expiresAt,
      publishedAt: now,
    }),
  });
  // KV forgets a key at its TTL, so leave a marker that outlives it (R2 keeps the
  // page itself, and its expiresAt metadata turns it into a 410).
  if (htmlBackend === "kv") {
    await storyPut(env, ttlMarkerKey(id), JSON.stringify({ expiresAt }), {
      expirationTtl: ttl + STORY_GONE_MARKER_GRACE_SECONDS,
    });
  }

  return json({ id, url: pageUrl, deleteToken, hasData: Boolean(dataJson) });
}

// ---- Missing / expired pages -------------------------------------------

type GoneReason = "missing" | "expired" | "removed";

const GONE_COPY: Record<GoneReason, { title: string; body: string }> = {
  missing: {
    title: "We couldn't find this chart",
    body: "The link may be incomplete — check that it wasn't cut off when it was copied. You can still explore live data and make your own charts in Loom.",
  },
  expired: {
    title: "This chart link has expired",
    body: "Shared Loom charts stay up for 90 days after they're published. Open Loom to explore the same live data or make a new chart.",
  },
  removed: {
    title: "This chart was taken down",
    body: "The person who shared it removed it. Open Loom to explore live data and make your own charts.",
  },
};

/** Styled 404 / 410 page with its own unfurl tags, so a dead link still previews cleanly. */
export function renderStoryGonePage(reason: GoneReason, origin: string): string {
  const copy = GONE_COPY[reason];
  const t = escHtmlText(copy.title);
  const d = escHtmlText(copy.body);
  const o = escHtmlText(origin);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t} · Loom</title><meta name="description" content="${d}"><meta name="theme-color" content="${STORY_ACCENT}"><meta property="og:site_name" content="Loom"><meta property="og:type" content="website"><meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:image" content="${o}/og.png"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Loom — find fun data, make a chart, share it"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${o}/og.png">${iconLinks(origin)}<style>${themeStyle(undefined)}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif}.card{max-width:440px;background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:32px 28px;text-align:center;display:grid;gap:14px;justify-items:center}.card img{border-radius:10px}h1{margin:0;font-size:22px;line-height:1.25}p{margin:0;color:var(--muted);font-size:15px;line-height:1.55}a{display:inline-flex;align-items:center;min-height:44px;background:var(--accent);color:var(--accent-text);font-weight:650;text-decoration:none;padding:10px 20px;border-radius:10px;font-size:15px}</style></head><body><main class="card"><img src="${o}/icon-192.png" width="56" height="56" alt=""><h1>${t}</h1><p>${d}</p><a href="${o}/">Open Loom</a></main></body></html>`;
}

/** 404 / 410 HTML response for a story URL (never cached). */
export function storyGoneResponse(reason: GoneReason, env: Env, method = "GET"): Response {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
    ...CORS,
  });
  applyBaselineSecurityHeaders(headers);
  headers.set("Content-Security-Policy", STORY_HTML_CSP);
  const html = renderStoryGonePage(reason, publicWebOrigin(env));
  return new Response(method === "HEAD" ? null : html, { status: reason === "missing" ? 404 : 410, headers });
}

async function goneReasonFor(id: string, env: Env): Promise<GoneReason> {
  const marker = await storyGetWithMeta(env, ttlMarkerKey(id), "text");
  if (marker.value == null) return "missing";
  try {
    const m = JSON.parse(marker.value as string) as { deleted?: boolean };
    return m.deleted ? "removed" : "expired";
  } catch {
    return "expired";
  }
}

// ---- Serve --------------------------------------------------------------

async function rememberStory(edge: Cache, edgeReq: Request, res: Response): Promise<Response> {
  await edge.put(edgeReq, res.clone()).catch(() => {});
  return res;
}

function withoutBody(res: Response): Response {
  return new Response(null, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/**
 * `/s/<id>.data` miss: when the story page still exists, hand back its live
 * `#chart=` link so the app can open the chart on live data instead of a dead end.
 */
async function storyDataMissing(id: string, env: Env): Promise<Response> {
  const body: { error: string; liveUrl?: string; chart?: string } = { error: "Story data not found or expired" };
  try {
    const page = await storyGetWithMeta(env, `s:${id}:html`, "text");
    const html = typeof page.value === "string" ? page.value : "";
    const unescape = (v: string) =>
      v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const hrefs = [/data-loom-live="1" href="([^"]+)"/, /data-loom-open="1" href="([^"]+)"/]
      .map((re) => html.match(re)?.[1])
      .filter((h): h is string => !!h)
      .map(unescape);
    const live = hrefs.find((h) => /#chart=/.test(h));
    if (live) {
      body.liveUrl = live;
      body.chart = live.slice(live.indexOf("#") + 1);
    }
  } catch {
    /* fall through to the plain 404 */
  }
  return json(body, 404);
}

export async function handleGetStory(file: string, env: Env, method = "GET"): Promise<Response> {
  const parsed = parseStoryFile(file);
  if (!parsed) {
    if (/\.data$/i.test(file)) return json({ error: "Invalid story id" }, 400);
    return storyGoneResponse("missing", env, method);
  }
  const { id: baseId, part } = parsed;
  if (!hasStoryStorage(env)) {
    return new Response("Story storage not configured.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...CORS },
    });
  }

  const head = method === "HEAD";
  const isImage = part.kind === "og" || part.kind === "fig" || part.kind === "slide";
  const key = storageKey(baseId, part);
  const edge = caches.default;
  const edgeReq = new Request(`https://loom-story.internal/${key}`);
  const cached = await edge.match(edgeReq).catch(() => undefined);
  if (cached) return head ? withoutBody(cached) : cached;

  const hit = await storyGetWithMeta(env, key, isImage ? "arrayBuffer" : "text");
  const meta = hit.metadata;
  const expired = typeof meta.expiresAt === "number" && meta.expiresAt < Date.now();

  if (hit.value == null || expired) {
    // Never let the edge cache a miss.
    if (part.kind === "html") {
      return storyGoneResponse(expired ? "expired" : await goneReasonFor(baseId, env), env, method);
    }
    if (part.kind === "data") return storyDataMissing(baseId, env);
    return new Response(head ? null : "Story image not found or expired.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...CORS },
    });
  }

  const headers = new Headers({
    "Cache-Control": `public, max-age=${STORY_BROWSER_MAX_AGE}, s-maxage=${STORY_EDGE_S_MAXAGE}`,
    "Access-Control-Allow-Origin": "*",
  });
  applyBaselineSecurityHeaders(headers);
  const finish = async (body: BodyInit): Promise<Response> => {
    const res = new Response(body, { status: 200, headers });
    const stored = await rememberStory(edge, edgeReq, res);
    return head ? withoutBody(stored) : stored;
  };

  if (isImage) {
    headers.set("Content-Type", meta.contentType || "image/png");
    headers.set("Content-Disposition", "inline");
    headers.set("X-Robots-Tag", "index, follow, max-image-preview:large");
    headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    headers.set("Cache-Control", STORY_IMAGE_CACHE_CONTROL);
    return finish(hit.value as ArrayBuffer);
  }
  if (part.kind === "data") {
    headers.set("Content-Type", "application/json; charset=utf-8");
    return finish(hit.value as string);
  }

  headers.set("Content-Type", meta.contentType || "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", STORY_HTML_CSP);
  headers.set("X-Robots-Tag", "noindex, nofollow, max-image-preview:large");
  // Header values must be ByteStrings — a raw "↔" or emoji throws (→ 502).
  if (meta.title) headers.set("X-Loom-Story-Title", encodeURIComponent(meta.title));
  if (meta.hasData === "1") headers.set("X-Loom-Story-Data", "1");
  let htmlBody = hit.value as string;
  if (storyHtmlHasUnreplacedTokens(htmlBody)) {
    const origin = publicWebOrigin(env);
    const imgHit = await storyGetWithMeta(env, `s:${baseId}:img`, "arrayBuffer");
    const hosted =
      imgHit.value != null ? hostedStoryImageUrl(origin, baseId, meta.title, imgHit.metadata.contentType) : null;
    htmlBody = finalizeStoryHtmlTokens(htmlBody, origin, baseId, meta.title, hosted);
  }
  return finish(htmlBody);
}

// ---- Delete -------------------------------------------------------------

export async function handleDeleteStory(id: string, request: Request, env: Env): Promise<Response> {
  if (!/^[a-z0-9]{8,32}$/i.test(id)) {
    return json({ error: "Invalid story id" }, 400);
  }
  const bearer = bearerToken(request);
  const adminOk = Boolean(
    env.STORY_ADMIN_TOKEN && bearer && (await timingSafeBearerEqual(bearer, env.STORY_ADMIN_TOKEN)),
  );
  const deleteToken = request.headers.get(STORY_DELETE_TOKEN_HEADER)?.trim() || null;
  if (!adminOk && !deleteToken) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!hasStoryStorage(env)) {
    return json({ error: "Story storage not configured (LOOM_R2 or LOOM_STORIES KV)" }, 503);
  }
  const htmlHit = await storyGetWithMeta(env, `s:${id}:html`, "text");
  if (!adminOk) {
    if (htmlHit.value == null) return json({ error: "Story not found" }, 404);
    const expected = htmlHit.metadata.deleteTokenHash;
    if (!expected || !(await timingSafeBearerEqual(await sha256Hex(deleteToken!), expected))) {
      return json({ error: "Forbidden: wrong delete token" }, 403);
    }
  }
  const slideCount = htmlHit.value == null ? MAX_STORY_SLIDES : Number(htmlHit.metadata.slides) || 0;
  const parts = ["html", "img", "fig", "data", ...Array.from({ length: slideCount }, (_, i) => `img${i + 1}`)];
  const edge = caches.default;
  await Promise.all(
    parts.flatMap((p) => [
      storyDelete(env, `s:${id}:${p}`),
      edge.delete(new Request(`https://loom-story.internal/s:${id}:${p}`)).catch(() => false),
    ]),
  );
  // Tombstone (KV deployments): the link now answers 410 "taken down" instead of 404.
  // With R2 bound nothing is left behind, so a deleted story answers 404.
  if (!env.LOOM_R2 && env.LOOM_STORIES) {
    await storyPut(env, ttlMarkerKey(id), JSON.stringify({ deleted: true, at: Date.now() }), {
      expirationTtl: STORY_GONE_MARKER_GRACE_SECONDS,
    });
  }
  return json({ ok: true, id, deleted: true });
}

// ---- oEmbed ---------------------------------------------------------------

function fitWithin(w: number, h: number, maxW?: number, maxH?: number): { width: number; height: number } {
  let scale = 1;
  if (maxW && maxW > 0) scale = Math.min(scale, maxW / w);
  if (maxH && maxH > 0) scale = Math.min(scale, maxH / h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

function positiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** oEmbed photo for Slack, WordPress, Embedly, and other OG companions. Lives at /oembed so robots.txt can keep disallowing /api/. */
export async function handleOEmbed(url: URL, env: Env): Promise<Response> {
  const format = url.searchParams.get("format");
  if (format && format.toLowerCase() !== "json") {
    return json({ error: "Only format=json is supported" }, 501);
  }
  let target: URL;
  try {
    target = new URL(url.searchParams.get("url") || "");
  } catch {
    return json({ error: "Invalid url" }, 400);
  }
  const file = storyFileFromPath(target.pathname);
  if (!file || file.includes(".")) return json({ error: "Not a story" }, 404);
  if (!hasStoryStorage(env)) return json({ error: "Story storage not configured" }, 503);
  const htmlHit = await storyGetWithMeta(env, `s:${file}:html`, "text");
  const meta = htmlHit.metadata;
  if (htmlHit.value == null || (typeof meta.expiresAt === "number" && meta.expiresAt < Date.now())) {
    return json({ error: "Story not found" }, 404);
  }
  const origin = publicWebOrigin(env);
  const title = meta.title || "Loom chart";
  const page = storyPageUrl(origin, file, meta.title);
  const maxW = positiveInt(url.searchParams.get("maxwidth"));
  const maxH = positiveInt(url.searchParams.get("maxheight"));

  // Link card: html metadata (new) or the image object's own metadata (legacy).
  let og: { type: string; width?: number; height?: number } | null = meta.ogType
    ? { type: meta.ogType, width: meta.ogWidth, height: meta.ogHeight }
    : null;
  if (!og) {
    const imgHit = await storyGetWithMeta(env, `s:${file}:img`, "arrayBuffer");
    if (imgHit.value != null) {
      og = { type: imgHit.metadata.contentType || "image/png", width: imgHit.metadata.width, height: imgHit.metadata.height };
    }
  }
  const fig = meta.figType ? { type: meta.figType, width: meta.figWidth, height: meta.figHeight } : null;

  const base = {
    version: "1.0",
    title,
    provider_name: "Loom",
    provider_url: origin,
    author_name: meta.sourceLabel || "Loom",
    cache_age: OEMBED_CACHE_AGE,
  };
  let body: Record<string, unknown>;
  if (!og && !fig) {
    body = { ...base, type: "link", url: page };
  } else {
    // Photo = the full figure when there is one; the thumbnail is always the link card.
    const photo = fig ?? og!;
    const photoUrl = `${page}${fig ? ".fig" : ""}.${extFor(photo.type)}`;
    // Legacy images stored without a sniffed size were 1200×627 cards.
    const dims = fitWithin(photo.width || 1200, photo.height || 627, maxW, maxH);
    body = { ...base, type: "photo", url: photoUrl, width: dims.width, height: dims.height };
    const thumb = og ?? fig!;
    body.thumbnail_url = `${page}${og ? "" : ".fig"}.${extFor(thumb.type)}`;
    body.thumbnail_width = thumb.width || 1200;
    body.thumbnail_height = thumb.height || 627;
  }
  const res = json(body);
  res.headers.set("Cache-Control", `public, max-age=${OEMBED_CACHE_AGE}`);
  return res;
}
