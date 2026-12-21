// =================================================================
// storyRoutes — Share story publishing, serving, deletion & oEmbed
// =================================================================
// Extracted from catalog-proxy.ts (LOOM 5.02). Uses R2 (`env.LOOM_R2`)
// when bound and falls back cleanly to KV (`env.LOOM_STORIES`).
// =================================================================

import { timingSafeBearerEqual } from "./authTiming";
import { applyBaselineSecurityHeaders } from "../src/lib/securityHeaders";
import { utf8ByteLength, validateOgImageBytes } from "../src/lib/workerCatalogPolicy";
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
} from "./workerHttp";

/** Sandbox published HTML so scripts cannot read loom.ibm.io storage or hijack top navigation. */
const STORY_HTML_CSP =
  "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Browser cache short; edge can hold a bit longer and purge on DELETE. */
const STORY_BROWSER_MAX_AGE = 300;
const STORY_EDGE_S_MAXAGE = 3600;
const MAX_STORY_POST_BYTES = 6 * 1024 * 1024;
const MAX_STORY_HTML_BYTES = 4 * 1024 * 1024;
const MAX_STORY_DATA_BYTES = 900_000;

function escHtmlText(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

/** Server-rendered story HTML template for structured payloads (zero untrusted HTML). */
function renderStructuredStoryHtml(
  story: {
    title?: string;
    subtitle?: string;
    description?: string;
    openUrl?: string;
    footnote?: string;
    alt?: string;
  },
  origin: string,
): string {
  const title = escHtmlText((story.title || "Loom chart").slice(0, 140));
  const subtitle = story.subtitle ? escHtmlText(story.subtitle.slice(0, 240)) : "";
  const desc = escHtmlText((story.description || story.subtitle || "Interactive chart created in Loom.").slice(0, 240));
  const openUrl = escHtmlText(safeStoryHref(story.openUrl, origin));
  const alt = escHtmlText((story.alt || story.title || "Loom chart").slice(0, 240));
  const footnote = story.footnote ? escHtmlText(story.footnote.slice(0, 240)) : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Loom</title><meta name="description" content="${desc}"><meta property="og:type" content="article"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="__LOOM_PAGE_URL__"><meta property="og:image" content="__LOOM_OG_IMG__"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="__LOOM_OG_IMG__"><link rel="canonical" href="__LOOM_PAGE_URL__"><link rel="alternate" type="application/json+oembed" href="__LOOM_OEMBED_URL__" title="${title}"><style>body{margin:0;background:#0a0a0c;color:#f4f4f6;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px;box-sizing:border-box}main{max-width:960px;width:100%;display:grid;gap:16px}h1{margin:0;font-size:clamp(20px,3vw,30px);line-height:1.2}p{margin:0;color:#b4b4c0;font-size:15px}figure{margin:0;background:#121216;border:1px solid #26262e;border-radius:12px;overflow:hidden}img{display:block;width:100%;height:auto}footer{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;color:#9b9ba8}a{display:inline-block;padding:10px 16px;border-radius:8px;background:#6a5ce0;color:#fff;text-decoration:none;font-weight:600}</style></head><body><main><header><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ""}</header><figure><img src="__LOOM_SHARE_IMG__" alt="${alt}"></figure><footer><span>${footnote || "Shared from Loom"}</span><a data-loom-open="1" href="${openUrl}" target="_blank" rel="noopener noreferrer">Open this chart in Loom</a></footer></main></body></html>`;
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

function hostedStoryImageUrl(
  origin: string,
  id: string,
  title: string | undefined,
  contentType: string | undefined,
): string | null {
  if (!contentType) return null;
  const ext = contentType === "image/jpeg" ? "jpg" : "png";
  return `${storyPageUrl(origin, id, title)}.${ext}`;
}

/** Replace leftover publish tokens so unfurlers never see literal __LOOM_*__ values. */
export function finalizeStoryHtmlTokens(
  html: string,
  origin: string,
  id: string,
  title: string | undefined,
  hostedImageUrl: string | null,
): string {
  const page = storyPageUrl(origin, id, title);
  let out = html.split(LOOM_PAGE_URL_TOKEN).join(page);
  out = out.split(LOOM_OEMBED_URL_TOKEN).join(`${origin}/oembed?url=${encodeURIComponent(page)}`);
  const ogFallback = hostedImageUrl ?? storyOgPlaceholder(origin);
  if (out.includes(LOOM_OG_IMG_TOKEN)) {
    out = out.split(LOOM_OG_IMG_TOKEN).join(ogFallback);
  }
  if (out.includes(LOOM_SHARE_IMG_TOKEN)) {
    out = out.split(LOOM_SHARE_IMG_TOKEN).join(hostedImageUrl ?? ogFallback);
  }
  return out;
}

/** Id or id.ext from /plot/{slug}/{id}, /plot/{id}, /s/{id}, or /p/{id}. */
export function storyFileFromPath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  const file = "([a-z0-9]{8,32}(?:\\.(?:img|jpe?g|png|data))?)";
  const plot = path.match(new RegExp(`^/plot/(?:[a-z0-9-]+/)?${file}$`, "i"));
  if (plot?.[1]) return plot[1];
  const legacy = path.match(new RegExp(`^/(?:s|p)/${file}$`, "i"));
  return legacy?.[1] ?? null;
}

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
  if (!parsedStory.ok) return parsedStory.response;
  const payload = parsedStory.data as {
    html?: string;
    story?: {
      title?: string;
      subtitle?: string;
      description?: string;
      openUrl?: string;
      footnote?: string;
      alt?: string;
    };
    title?: string;
    ogImage?: string;
    data?: unknown;
  };
  const origin = publicWebOrigin(env);
  let html = "";
  if (payload.story && typeof payload.story === "object") {
    html = renderStructuredStoryHtml(
      { ...payload.story, title: payload.story.title ?? payload.title },
      origin,
    );
  } else {
    const rawHtml = payload.html?.trim() ?? "";
    if (!rawHtml || utf8ByteLength(rawHtml) > MAX_STORY_HTML_BYTES) {
      return json({ error: "HTML missing or too large (4MB max)" }, 400);
    }
    if (!rawHtml.includes("<html") && !rawHtml.includes("<HTML")) {
      return json({ error: "Expected an HTML document" }, 400);
    }
    const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const openHrefMatch =
      rawHtml.match(/data-loom-open=["']1["'][^>]*href=["']([^"']+)["']/i) ??
      rawHtml.match(/href=["']([^"']+)["'][^>]*data-loom-open=["']1["']/i);
    html = renderStructuredStoryHtml(
      {
        title: (payload.title || titleMatch?.[1]?.trim() || "Loom chart").slice(0, 140),
        openUrl: openHrefMatch?.[1],
      },
      origin,
    );
  }

  if (!hasStoryStorage(env)) {
    return json({ error: "Story storage not configured (LOOM_R2 or LOOM_STORIES KV)" }, 503);
  }

  const id = storyId();
  const ttl = STORY_TTL_SECONDS;

  // Optional data lineage companion — the rows that built the chart at share time.
  let hasData = false;
  if (payload.data != null) {
    const dataJson = typeof payload.data === "string" ? payload.data : JSON.stringify(payload.data);
    if (dataJson.length > 2 && utf8ByteLength(dataJson) <= MAX_STORY_DATA_BYTES) {
      await storyPut(env, `s:${id}:data`, dataJson, {
        expirationTtl: ttl,
        metadata: { contentType: "application/json; charset=utf-8" },
      });
      hasData = true;
    }
  }

  // Link unfurlers (iMessage, Slack, X…) ignore data: URLs — host the preview
  // image beside the page and point og:image / twitter:image / <img> at it.
  let hostedImageUrl: string | null = null;
  const og = payload.ogImage?.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
  if (og && og[2]!.length < MAX_STORY_HTML_BYTES) {
    const bytes = Uint8Array.from(atob(og[2]!), (c) => c.charCodeAt(0));
    if (!validateOgImageBytes(og[1] as "image/png" | "image/jpeg", bytes)) {
      return json({ error: "Invalid preview image" }, 400);
    }
    await storyPut(env, `s:${id}:img`, bytes.buffer, {
      expirationTtl: ttl,
      metadata: { contentType: og[1]!, width: 1200, height: 627 },
    });
    hostedImageUrl = hostedStoryImageUrl(origin, id, payload.title, og[1]);
    html = html
      .split(LOOM_SHARE_IMG_TOKEN)
      .join(hostedImageUrl!)
      .split(LOOM_OG_IMG_TOKEN)
      .join(hostedImageUrl!);
    if (payload.ogImage) {
      html = html.split(`content="${payload.ogImage}"`).join(`content="${hostedImageUrl}"`);
      html = html.split(`src="${payload.ogImage}"`).join(`src="${hostedImageUrl}"`);
    }
  }

  // Point "Open in Loom" at the story snapshot when we have one.
  if (hasData) {
    const storyOpen = `${origin}/#story=${id}`;
    html = html.replace(/data-loom-open="1"\s+href="[^"]*"/g, `data-loom-open="1" href="${storyOpen}"`);
  }

  html = finalizeStoryHtmlTokens(html, origin, id, payload.title, hostedImageUrl);

  await storyPut(env, `s:${id}:html`, html, {
    expirationTtl: ttl,
    metadata: {
      contentType: "text/html; charset=utf-8",
      title: (payload.title || "Loom story").slice(0, 120),
      hasData: hasData ? "1" : "0",
    },
  });

  return json({ id, url: storyPageUrl(origin, id, payload.title), hasData });
}

async function rememberStory(edge: Cache, edgeReq: Request, res: Response): Promise<Response> {
  await edge.put(edgeReq, res.clone()).catch(() => {});
  return res;
}

export async function handleGetStory(id: string, env: Env): Promise<Response> {
  // Legacy 12-char base36 ids + new 32-char hex ids
  if (!/^[a-z0-9]{8,32}(\.(img|jpe?g|png|data))?$/i.test(id)) {
    return json({ error: "Invalid story id" }, 400);
  }
  if (!hasStoryStorage(env)) {
    return new Response("Story storage not configured.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...CORS },
    });
  }

  const [baseId, ext] = id.includes(".") ? (id.split(".") as [string, string]) : [id, "html"];
  const imageExt = ext === "img" || ext === "jpg" || ext === "jpeg" || ext === "png";
  const key = `s:${baseId}:${imageExt ? "img" : ext === "data" ? "data" : "html"}`;
  const edge = caches.default;
  const edgeReq = new Request(`https://loom-story.internal/${key}`);
  const cached = await edge.match(edgeReq).catch(() => undefined);
  if (cached) return cached;

  const hit = await storyGetWithMeta(env, key, imageExt ? "arrayBuffer" : "text");

  if (hit.value == null) {
    // Never let the edge cache a miss. HTML story views return a styled 410 expiry page.
    if (!imageExt && ext !== "data") {
      const headers = new Headers({
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS,
      });
      applyBaselineSecurityHeaders(headers);
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Story expired · Loom</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px}.card{max-width:420px;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:28px;text-align:center}h1{margin:0 0 8px;font-size:20px}p{margin:0 0 20px;color:#94a3b8;font-size:14px;line-height:1.5}a{display:inline-block;background:#38bdf8;color:#0f172a;font-weight:600;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:14px}</style></head><body><main class="card"><h1>This story link has expired</h1><p>Shared Loom story links remain available for 90 days after publishing. Open Loom to build or explore live data charts.</p><a href="https://loom.ibm.io/">Open Loom</a></main></body></html>`;
      return new Response(html, { status: 410, headers });
    }
    return new Response("Story not found or expired.", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS,
      },
    });
  }

  const meta = hit.metadata;
  const headers = new Headers({
    "Cache-Control": `public, max-age=${STORY_BROWSER_MAX_AGE}, s-maxage=${STORY_EDGE_S_MAXAGE}`,
    "Access-Control-Allow-Origin": "*",
  });
  applyBaselineSecurityHeaders(headers);

  if (imageExt) {
    headers.set("Content-Type", meta.contentType || "image/png");
    headers.set("Content-Disposition", "inline");
    headers.set("X-Robots-Tag", "index, follow, max-image-preview:large");
    headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    headers.set("Cache-Control", "public, max-age=86400, s-maxage=604800");
    return rememberStory(edge, edgeReq, new Response(hit.value as unknown as ArrayBuffer, { status: 200, headers }));
  }
  if (ext === "data") {
    headers.set("Content-Type", "application/json; charset=utf-8");
    return rememberStory(edge, edgeReq, new Response(hit.value as string, { status: 200, headers }));
  }

  headers.set("Content-Type", meta.contentType || "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", STORY_HTML_CSP);
  headers.set("X-Robots-Tag", "noindex, nofollow, max-image-preview:large");
  if (meta.title) headers.set("X-Loom-Story-Title", meta.title);
  if (meta.hasData === "1") headers.set("X-Loom-Story-Data", "1");
  let htmlBody = hit.value as string;
  if (storyHtmlHasUnreplacedTokens(htmlBody)) {
    const origin = publicWebOrigin(env);
    const imgHit = await storyGetWithMeta(env, `s:${baseId}:img`, "arrayBuffer");
    const hosted =
      imgHit.value != null
        ? hostedStoryImageUrl(origin, baseId, meta.title, imgHit.metadata.contentType)
        : null;
    htmlBody = finalizeStoryHtmlTokens(htmlBody, origin, baseId, meta.title, hosted);
  }
  return rememberStory(edge, edgeReq, new Response(htmlBody, { status: 200, headers }));
}

export async function handleDeleteStory(id: string, request: Request, env: Env): Promise<Response> {
  if (!/^[a-z0-9]{8,32}$/i.test(id)) {
    return json({ error: "Invalid story id" }, 400);
  }
  const token = bearerToken(request);
  if (!env.STORY_ADMIN_TOKEN || !token || !(await timingSafeBearerEqual(token, env.STORY_ADMIN_TOKEN))) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!hasStoryStorage(env)) {
    return json({ error: "Story storage not configured (LOOM_R2 or LOOM_STORIES KV)" }, 503);
  }
  const edge = caches.default;
  await Promise.all([
    storyDelete(env, `s:${id}:html`),
    storyDelete(env, `s:${id}:img`),
    storyDelete(env, `s:${id}:data`),
    edge.delete(new Request(`https://loom-story.internal/s:${id}:html`)).catch(() => false),
    edge.delete(new Request(`https://loom-story.internal/s:${id}:img`)).catch(() => false),
    edge.delete(new Request(`https://loom-story.internal/s:${id}:data`)).catch(() => false),
  ]);
  return json({ ok: true, id, deleted: true });
}

/** oEmbed photo for Slack, WordPress, Embedly, and other OG companions. Lives at /oembed so robots.txt can keep disallowing /api/. */
export async function handleOEmbed(url: URL, env: Env): Promise<Response> {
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
  if (htmlHit.value == null) return json({ error: "Story not found" }, 404);
  const meta = htmlHit.metadata;
  const imgHit = await storyGetWithMeta(env, `s:${file}:img`, "arrayBuffer");
  const imgMeta = imgHit.metadata;
  const origin = publicWebOrigin(env);
  const page = `${origin}${target.pathname.replace(/\/+$/, "")}`;
  const title = meta.title || "Loom chart";
  if (imgHit.value == null) {
    return json({
      version: "1.0",
      type: "link",
      title,
      url: page,
      provider_name: "Loom",
      provider_url: origin,
    });
  }
  const ext = imgMeta.contentType === "image/png" ? "png" : "jpg";
  return json({
    version: "1.0",
    type: "photo",
    title,
    url: `${page}.${ext}`,
    width: imgMeta.width || 1200,
    height: imgMeta.height || 627,
    provider_name: "Loom",
    provider_url: origin,
  });
}
