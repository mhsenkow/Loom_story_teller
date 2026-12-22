// =================================================================
// Worker catalog policy — pure helpers shared with catalog-proxy tests
// =================================================================

/** Bump when source transform column shapes change (invalidates edge cache). */
export const SOURCE_CACHE_SCHEMA_VERSION = 2;

/** Per-feed revisions: bump one feed's cache (e.g. after a fetch fix) without evicting all. */
const SOURCE_CACHE_KIND_REV: Record<string, number> = {
  // 2: subrequest-capped payloads (48 Pokémon, 42 Met objects) were cached for a day.
  pokemon: 2,
  met: 2,
  // 2: new columns (region / real income; job openings, 10-year, jobs added, decade, recession)
  //    and the 2025 ACS vintage, which the old B15003 variable list could not fetch.
  // 3: BEA price levels (price_level, rent_price_level, income_local_usd, real_personal_income_pc).
  usafacts_states: 3,
  usafacts_nation: 2,
};

export function sourceCacheKey(kind: string): string {
  const rev = SOURCE_CACHE_KIND_REV[kind];
  return `https://loom-source.internal/source/v${SOURCE_CACHE_SCHEMA_VERSION}/${kind}${rev ? `-r${rev}` : ""}`;
}

/** Catalog search `rows` query param — finite integer in [1, 200]. */
export function clampWorkerCatalogRows(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "40"));
  if (!Number.isFinite(n)) return 40;
  return Math.min(200, Math.max(1, Math.floor(n)));
}

export function utf8ByteLength(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}

// ---- Share story contract (client ⇄ Worker /api/stories) ----------------
// One shape for ShareSheet, ExportTab, dashboards and native shells. The
// Worker renders the page from these fields — it never stores client HTML.

/** Text fields of a published story. Everything is plain text (the Worker escapes it). */
export interface StoryPayload {
  /** Chart title — og:title, <h1>, the readable URL slug. */
  title: string;
  /** Short deck line under the title. */
  subtitle?: string;
  /** Caption — og:description / twitter:description and the paragraph under the figure. */
  description?: string;
  /** Alt text for the figure and og:image:alt / twitter:image:alt (≤ 420 chars). */
  alt?: string;
  /** Small print under the figure (method notes, filters). */
  footnote?: string;
  /** Loom deep link that reopens this exact chart (`#chart=` …). */
  openUrl?: string;
  /** Loom link that opens the same chart against the live feed. */
  liveUrl?: string;
  /** Human name of the data source ("Chicago Data Portal"). Also oEmbed author_name. */
  sourceLabel?: string;
  /** Public page for the data source (http/https only). */
  sourceUrl?: string;
  /** ISO time the rows were captured. */
  capturedAt?: string;
  /** Palette of the captured figure; the page matches it. Absent → follow the viewer's OS. */
  theme?: "dark" | "light";
}

/** One figure of a multi-image (carousel) story. */
export interface StorySlide {
  /** `data:image/(png|jpeg|webp);base64,…` */
  dataUrl: string;
  alt?: string;
  caption?: string;
  /** Deep link for this slide's CTA; falls back to story.openUrl. */
  openUrl?: string;
}

/** POST /api/stories body. `html` is the legacy shape (title + open link are lifted from it). */
export interface PublishStoryRequest {
  story?: StoryPayload;
  /** @deprecated old clients only — the Worker re-renders its own template. */
  html?: string;
  /** @deprecated use story.title */
  title?: string;
  /** Link-card image (1200×627 recommended), `data:image/(png|jpeg);base64,…` ≤ MAX_OG_IMAGE_BYTES. */
  ogImage: string;
  /** Full-resolution figure shown on the page, ≤ MAX_FIG_IMAGE_BYTES. */
  figImage?: string;
  /** Extra figures (≤ MAX_STORY_SLIDES); each ≤ MAX_FIG_IMAGE_BYTES. */
  slides?: StorySlide[];
  /** Rows the chart was built from (JSON); ≤ MAX_STORY_DATA_BYTES UTF-8 or the publish is refused (413). */
  data?: unknown;
}

/** POST /api/stories 200 response. Keep `deleteToken` on the device that published. */
export interface PublishStoryResponse {
  id: string;
  url: string;
  /** Send as `X-Loom-Delete-Token` on DELETE /api/stories/<id>. Only its SHA-256 is stored. */
  deleteToken: string;
  hasData: boolean;
}

/** Header carrying the per-story delete token. */
export const STORY_DELETE_TOKEN_HEADER = "X-Loom-Delete-Token";
/** Data lineage cap, UTF-8 bytes of the JSON. */
export const MAX_STORY_DATA_BYTES = 900_000;
/** Decoded og:image cap — LinkedIn / X refuse larger cards. */
export const MAX_OG_IMAGE_BYTES = 1_000_000;
/** Decoded cap for the page figure and each slide. */
export const MAX_FIG_IMAGE_BYTES = 1_500_000;
export const MAX_STORY_SLIDES = 6;
/** og:image:alt / twitter:image:alt cap (X allows 420). */
export const MAX_STORY_ALT_CHARS = 420;

export function validateOgImageBytes(contentType: "image/png" | "image/jpeg", bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (contentType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** World Bank wide indicator window: 2000 through last complete calendar year. */
export function worldBankDateRange(now = new Date()): string {
  const end = now.getUTCFullYear() - 1;
  return `2000:${Math.max(2000, end)}`;
}

const CATALOG_CACHE_ORIGIN = "https://loom-catalog.internal";

/** Stable cache key for `/api/catalog/us|uk` (normalized query). */
export function catalogSearchCacheKey(portal: "us" | "uk", url: URL): string {
  const u = new URL(`${CATALOG_CACHE_ORIGIN}/${portal}`);
  const rows = clampWorkerCatalogRows(url.searchParams.get("rows") ?? "40");
  u.searchParams.set("rows", String(rows));
  const q = (url.searchParams.get("q") || "").trim().slice(0, 500);
  if (q) u.searchParams.set("q", q);
  const sort = (url.searchParams.get("sort") || "").trim();
  if (sort) u.searchParams.set("sort", sort);
  const csvOnly = url.searchParams.get("csvOnly");
  if (csvOnly === "1" || csvOnly === "true") u.searchParams.set("csvOnly", "1");
  return u.toString();
}

export const CATALOG_SEARCH_TTL_SECS = 600;
export const CATALOG_SEARCH_DEADLINE_MS = 15_000;

/** Cache key for successful `/api/fetch-csv` responses (canonical upstream URL). */
export function fetchCsvCacheKey(targetUrl: string): string {
  return `https://loom-fetch-csv.internal/v1/${encodeURIComponent(targetUrl)}`;
}

export const FETCH_CSV_CACHE_TTL_SECS = 3600;

/** Aircraft / live-source fetch budget (OpenSky + ADSB fallbacks). */
export const AIRCRAFT_FETCH_BUDGET_MS = 20_000;

type JsonRecord = Record<string, unknown>;

export function rowCountFromPayload(data: unknown): number | null {
  if (Array.isArray(data)) return data.length;
  if (!data || typeof data !== "object") return null;
  const o = data as JsonRecord;
  // Columnar transforms ({ columns, rows }) — FIRMS, GDACS, ADSB fallbacks, …
  if (Array.isArray(o.rows)) return o.rows.length;
  if (Array.isArray(o.states)) return o.states.length;
  if (Array.isArray(o.features)) return o.features.length;
  if (Array.isArray(o.events)) return o.events.length;
  if (Array.isArray(o.ac)) return o.ac.length;
  if (Array.isArray(o.aircraft)) return o.aircraft.length;
  if (Array.isArray(o.results)) return o.results.length;
  return null;
}

/**
 * Reject empty/degraded snapshots so TTL does not replace a good cache entry.
 * Returns false when the payload should not be written to cache.
 */
export function sourcePayloadCacheable(kind: string, text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    // Every source fetcher returns JSON (CSV/text upstreams are converted first),
    // so a non-JSON body is an upstream error page (HTML maintenance / challenge).
    return false;
  }
  const rows = rowCountFromPayload(data);
  if (kind === "firms" || kind === "gdacs" || kind === "opensky") {
    return rows !== null && rows > 0;
  }
  if (kind === "meteo" || kind === "aq") {
    if (Array.isArray(data) && data.length === 0) return false;
  }
  if (rows === null || rows === 0) return false;
  return true;
}
