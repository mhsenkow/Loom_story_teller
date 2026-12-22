// =================================================================
// workerHttp — Shared Worker Env, CORS, auth, rate limiting & storage
// =================================================================
// Shared by catalog-proxy.ts, storyRoutes.ts, and feedbackRoutes.ts
// to break circular imports and unify optional R2 / Rate Limiting bindings.
// =================================================================

import { timingSafeBearerEqual } from "./authTiming";
import { allowedOriginHostsFromEnv, originAllowed } from "./allowedOrigins";
import { applyBaselineSecurityHeaders } from "../src/lib/securityHeaders";
import type { SocialHub } from "./socialHub";

/** Cloudflare Rate Limiting binding surface (`env.RL_API`). */
export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  /** Fine-grained PAT with `issues: write` on mhsenkow/Loom_story_teller */
  GITHUB_TOKEN?: string;
  /** Global story HTML / .img / .data — Cache API is colo-local and breaks NeoSpace handoff */
  LOOM_STORIES?: KVNamespace;
  /** Optional R2 bucket for story HTML / .img / .data (preferred over KV to break 1,000 writes/day cap). */
  LOOM_R2?: R2Bucket;
  /** Optional Cloudflare Rate Limiting binding (preferred over KV `rl:*` writes when bound). */
  RL_API?: RateLimiterBinding;
  /**
   * Optional bearer token for non-browser story publish/delete (native shells,
   * ops takedown). Browser callers must send an approved Origin instead.
   */
  STORY_ADMIN_TOKEN?: string;
  /** Comma-separated hostnames; defaults to loom.ibm.io + localhost + workers.dev. */
  ALLOWED_ORIGIN_HOSTS?: string;
  /**
   * Absolute origin for public story / OG URLs (default https://loom.ibm.io).
   * Keeps Cap / workers.dev publishes off personal *.workers.dev hostnames.
   */
  PUBLIC_WEB_ORIGIN?: string;
  /** Web Push (always-on monitors): base64url P-256 public key, private JWK JSON, contact. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_SUBJECT?: string;
  /** Community votes + comments (SocialHub Durable Object). Absent → /api/social answers 503. */
  SOCIAL?: DurableObjectNamespace<SocialHub>;
  /** Optional: seeds the hash secret the first time SocialHub runs. It is fixed after that. */
  SOCIAL_PEPPER?: string;
  /** Optional Cloudflare Turnstile secret key to challenge community writes. */
  TURNSTILE_SECRET_KEY?: string;
  /** Alias for TURNSTILE_SECRET_KEY so either secret name works seamlessly. */
  TURNSTILE_SECRET?: string;
}

/** Product host for share links — never mint mhsenkow.workers.dev URLs for recipients. */
export const DEFAULT_PUBLIC_WEB_ORIGIN = "https://loom.ibm.io";

export function publicWebOrigin(env?: Env): string {
  const raw = env?.PUBLIC_WEB_ORIGIN?.trim();
  if (raw) {
    try {
      return new URL(raw).origin;
    } catch {
      /* fall through */
    }
  }
  return DEFAULT_PUBLIC_WEB_ORIGIN;
}

export const UA =
  "Loom-Data-Storyteller/1.0 (https://loom.ibm.io; github.com/mhsenkow/Loom_story_teller)";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Loom-Delete-Token",
};

export const STORY_TTL_SECONDS = 60 * 60 * 24 * 90; // 90 days

export function bearerToken(request: Request): string | null {
  const h = request.headers.get("Authorization");
  if (!h?.startsWith("Bearer ")) return null;
  const t = h.slice(7).trim();
  return t || null;
}

const NATIVE_SHELL_ORIGINS = new Set([
  "https://tauri.localhost",
  "http://tauri.localhost",
  "tauri://localhost",
  "capacitor://localhost",
  "http://localhost",
]);

export async function storyMutationAuthorized(request: Request, env: Env): Promise<boolean> {
  const token = bearerToken(request);
  if (token && env.STORY_ADMIN_TOKEN && (await timingSafeBearerEqual(token, env.STORY_ADMIN_TOKEN))) {
    return true;
  }
  const requestOrigin = request.headers.get("Origin");
  if (requestOrigin && NATIVE_SHELL_ORIGINS.has(requestOrigin.toLowerCase())) {
    return true;
  }
  if (!originAllowed(requestOrigin, allowedOriginHostsFromEnv(env))) return false;
  // Browsers send Sec-Fetch-Site on fetch(); require a present value so
  // headerless scripts with a forged Origin fail closed. Values themselves
  // remain forgeable — rate limits + admin token cover determined abuse.
  const site = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  return site === "same-origin" || site === "same-site" || site === "cross-site" || site === "none";
}

export function json(data: unknown, status = 200): Response {
  const headers = new Headers({ "Content-Type": "application/json", ...CORS });
  applyBaselineSecurityHeaders(headers);
  return new Response(JSON.stringify(data), { status, headers });
}

export async function readRequestBodyUpTo(request: Request, maxBytes: number): Promise<ArrayBuffer | "too-large"> {
  const cl = request.headers.get("Content-Length");
  if (cl) {
    const n = Number(cl);
    if (Number.isFinite(n) && n > maxBytes) return "too-large";
  }
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return "too-large";
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out.buffer;
}

export async function parseJsonBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  const body = await readRequestBodyUpTo(request, maxBytes);
  if (body === "too-large") {
    return { ok: false, response: json({ error: "Request body too large" }, 413) };
  }
  if (body.byteLength === 0) {
    return { ok: false, response: json({ error: "Invalid JSON" }, 400) };
  }
  try {
    return { ok: true, data: JSON.parse(new TextDecoder().decode(body)) };
  } catch {
    return { ok: false, response: json({ error: "Invalid JSON" }, 400) };
  }
}

/** In-isolate rate limit — dampens abuse across requests on this Worker. */
type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();

export function clientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export function allowRequest(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateBuckets.size > 800) {
    for (const [k, b] of rateBuckets) {
      if (now > b.resetAt) rateBuckets.delete(k);
    }
  }
  const b = rateBuckets.get(key);
  if (!b || now > b.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (b.count >= limit) return false;
  b.count += 1;
  return true;
}

/**
 * How many allows to fold into one KV write. Tight caps stay close to exact;
 * the busy monitor caps (60–300/hour) otherwise write once per request and
 * burn the free plan's 1,000 writes/day.
 */
function rateLimitFlushEvery(limit: number): number {
  return Math.max(1, Math.min(10, Math.floor(limit / 5)));
}

type RateBucketKv = { count: number; resetAt: number };
const rlMemo = new Map<string, RateBucketKv>();

/**
 * Rate limiter preferring Cloudflare's `RL_API` binding (zero KV writes),
 * then falling back to KV-backed counters (`LOOM_STORIES`), then in-isolate memory.
 */
export async function rateLimitAllow(
  env: Env,
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const composite = `${bucket}:${key}`;
  if (env.RL_API) {
    const res = await env.RL_API.limit({ key: composite });
    if (!res.success) return false;
    return true;
  }
  const kv = env.LOOM_STORIES;
  if (!kv) return allowRequest(composite, limit, windowMs);

  const rlKey = `rl:${composite}`;
  const now = Date.now();
  const every = rateLimitFlushEvery(limit);
  let b = rlMemo.get(rlKey);
  if (!b || now > b.resetAt) {
    const raw = (await kv.get(rlKey, "json")) as RateBucketKv | null;
    b = raw && now <= raw.resetAt ? { count: raw.count, resetAt: raw.resetAt } : { count: 0, resetAt: now + windowMs };
  } else if (b.count + every >= limit) {
    // Near the cap, take the higher count another location may have flushed.
    const raw = (await kv.get(rlKey, "json")) as RateBucketKv | null;
    if (raw && now <= raw.resetAt && raw.count > b.count) b = { count: raw.count, resetAt: raw.resetAt };
  }
  if (b.count >= limit) {
    rlMemo.set(rlKey, b);
    return false;
  }
  b = { count: b.count + 1, resetAt: b.resetAt };
  rlMemo.set(rlKey, b);
  if (rlMemo.size > 800) {
    for (const [k, bucketEntry] of rlMemo) {
      if (now > bucketEntry.resetAt) rlMemo.delete(k);
    }
  }
  if (b.count === 1 || b.count >= limit || b.count % every === 0) {
    await kv.put(rlKey, JSON.stringify(b), {
      expirationTtl: Math.max(120, Math.ceil((b.resetAt - now) / 1000) + 120),
    });
  }
  return true;
}

export interface StoryMetadata {
  contentType?: string;
  title?: string;
  hasData?: string;
  /** Pixel size of this object (images) — sniffed from the bytes, never assumed. */
  width?: number;
  height?: number;
  /** HTML only: link-card (og) image size + type, so oEmbed never reads image bytes. */
  ogWidth?: number;
  ogHeight?: number;
  ogType?: string;
  /** HTML only: full figure size + type (absent → the og image is the figure). */
  figWidth?: number;
  figHeight?: number;
  figType?: string;
  /** HTML only: number of extra slide figures (`s:<id>:img1…N`). */
  slides?: number;
  /** HTML only: data source label (oEmbed author_name). */
  sourceLabel?: string;
  /** HTML only: SHA-256 hex of the per-story delete token. */
  deleteTokenHash?: string;
  /** Epoch ms after which the story is treated as expired (R2 has no TTL of its own). */
  expiresAt?: number;
  /** Epoch ms of publish. */
  publishedAt?: number;
}

const NUMERIC_META_KEYS = new Set<keyof StoryMetadata>([
  "width",
  "height",
  "ogWidth",
  "ogHeight",
  "figWidth",
  "figHeight",
  "slides",
  "expiresAt",
  "publishedAt",
]);

function toR2CustomMetadata(meta?: StoryMetadata): Record<string, string> | undefined {
  if (!meta) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (v != null) out[k] = String(v);
  }
  return out;
}

function fromR2Metadata(obj: R2Object): StoryMetadata {
  const custom = obj.customMetadata ?? {};
  const meta: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(custom)) {
    if (NUMERIC_META_KEYS.has(k as keyof StoryMetadata)) {
      const n = Number(v);
      if (Number.isFinite(n)) meta[k] = n;
    } else if (v) {
      meta[k] = v;
    }
  }
  const ct = custom.contentType ?? obj.httpMetadata?.contentType;
  if (ct) meta.contentType = ct;
  return meta as StoryMetadata;
}

export function hasStoryStorage(env: Env): boolean {
  return Boolean(env.LOOM_R2 || env.LOOM_STORIES);
}

/**
 * Write a story artifact (`.html`, `.img`, `.data`), preferring `env.LOOM_R2`
 * when bound to avoid KV's 1,000 writes/day limit, falling back to `env.LOOM_STORIES`.
 */
export async function storyPut(
  env: Env,
  key: string,
  value: string | ArrayBuffer | Uint8Array,
  options: { expirationTtl: number; metadata?: StoryMetadata },
): Promise<"r2" | "kv"> {
  if (env.LOOM_R2) {
    await env.LOOM_R2.put(key, value, {
      httpMetadata: options.metadata?.contentType ? { contentType: options.metadata.contentType } : undefined,
      customMetadata: toR2CustomMetadata(options.metadata),
    });
    return "r2";
  }
  if (!env.LOOM_STORIES) {
    throw new Error("Story storage not configured (LOOM_R2 or LOOM_STORIES KV)");
  }
  await env.LOOM_STORIES.put(key, value as string | ArrayBuffer, {
    expirationTtl: options.expirationTtl,
    metadata: options.metadata,
  });
  return "kv";
}

/**
 * Read a story artifact, checking `env.LOOM_R2` first when bound and falling
 * back to `env.LOOM_STORIES` KV for legacy stories or unbound deployments.
 */
export async function storyGetWithMeta(
  env: Env,
  key: string,
  type: "text" | "arrayBuffer",
): Promise<{ value: string | ArrayBuffer | null; metadata: StoryMetadata; backend: "r2" | "kv" | "none" }> {
  if (env.LOOM_R2) {
    const obj = await env.LOOM_R2.get(key);
    if (obj) {
      const value = type === "arrayBuffer" ? await obj.arrayBuffer() : await obj.text();
      return { value, metadata: fromR2Metadata(obj), backend: "r2" };
    }
  }
  if (env.LOOM_STORIES) {
    type StoryKvHit = KVNamespaceGetWithMetadataResult<string | ArrayBuffer, StoryMetadata>;
    const hit: StoryKvHit =
      type === "arrayBuffer"
        ? await env.LOOM_STORIES.getWithMetadata(key, "arrayBuffer")
        : await env.LOOM_STORIES.getWithMetadata(key, "text");
    if (hit.value != null) {
      return { value: hit.value, metadata: hit.metadata ?? {}, backend: "kv" };
    }
  }
  return { value: null, metadata: {}, backend: "none" };
}

/** Delete a story artifact from both R2 and KV (whichever are bound). */
export async function storyDelete(env: Env, key: string): Promise<void> {
  const ops: Promise<unknown>[] = [];
  if (env.LOOM_R2) ops.push(env.LOOM_R2.delete(key));
  if (env.LOOM_STORIES) ops.push(env.LOOM_STORIES.delete(key));
  await Promise.all(ops);
}
