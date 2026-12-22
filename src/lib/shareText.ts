// =================================================================
// shareText — words that travel with a shared chart
// =================================================================
// Pure helpers (no React, no DOM) for the share sheet: the one-line
// insight, the post caption, alt text, the source label, the
// structured story payload the Worker turns into og/twitter tags, and
// per-network length counting (X weights links as 23, Bluesky counts
// graphemes). Everything here describes numbers the chart already shows.
// =================================================================

import type { ChartRecommendation } from "./recommendations";
import type { HitTarget } from "./chartTooltip";
import type { QueryResult } from "./queryTypes";
import type { FileEntry } from "./store/types";
import { buildChartReading, type ChartReading } from "./chartReading";
import { resolveDataProvenance } from "./dataProvenance";
import { chartKindLabel } from "./chartKindSearch";
import type { StoryPayload } from "./workerCatalogPolicy";

/** Card / og:title insight budget. */
export const SHARE_INSIGHT_MAX = 70;
/** og:description / meta description budget. */
export const SHARE_DESCRIPTION_MAX = 155;
/** Long alt text (Mastodon allows 1500; LinkedIn ~1000 is the practical floor). */
export const SHARE_ALT_MAX = 1000;
/** Short alt text (X allows 1000 but feeds truncate; Bluesky/LinkedIn friendlier). */
export const SHARE_ALT_SHORT_MAX = 420;
/** Stand-in story link used to count characters before the real link exists. */
export const SHARE_PLACEHOLDER_LINK = "https://loom.ibm.io/s/xxxxxxxxxx";

type Cell = string | number | boolean | null;

const fmt = (v: number) =>
  Math.abs(v) >= 100_000
    ? v.toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 3 })
    : v.toLocaleString("en-US", Math.abs(v) > 0 && Math.abs(v) < 0.01 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 1 });
const pct = (part: number, total: number) => {
  const p = (part / total) * 100;
  return p >= 10 || p === 0 ? `${Math.round(p)}%` : `${p.toFixed(1).replace(/\.0$/, "")}%`;
};

/** "primary_type" → "primary type"; collapses whitespace. */
export function humanizeField(name: string | null | undefined): string {
  return (name ?? "").replace(/([a-z0-9])_+([a-z0-9])/gi, "$1 $2").replace(/[_\s]+/g, " ").trim();
}

/** Clip on a word boundary with an ellipsis; never mid-word unless one word is too long. */
export function clipWords(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const room = max - 1;
  const cut = t.slice(0, room);
  const space = cut.lastIndexOf(" ");
  const base = space > room * 0.5 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s,;:·–—-]+$/, "")}…`;
}

// -----------------------------------------------------------------
// Source label
// -----------------------------------------------------------------

/** Filename → words: path, extension and snake/kebab case go; first letter capital. */
function cleanName(raw: string): string {
  let s = raw.trim().replace(/^.*[\\/]/, "").replace(/\s*\(shared\)\s*$/i, "");
  s = s.replace(/\.(csv|tsv|txt|json|ndjson|jsonl|parquet|xlsx?|arrow|feather|geojson)$/i, "");
  s = s.replace(/[_]+/g, " ").replace(/(\S)-(\S)/g, (m, a: string, b: string) => (/\d/.test(a) && /\d/.test(b) ? m : `${a} ${b}`));
  s = s.replace(/\s+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

/**
 * Human source label: a live feed / catalog name when there is one, else the
 * file name without extension or underscores ("chicago_crime_2024.csv" →
 * "Chicago crime 2024").
 */
export function cleanSourceLabel(fileOrSource: FileEntry | string | null | undefined): string {
  if (!fileOrSource) return "";
  if (typeof fileOrSource === "string") return cleanName(fileOrSource);
  const prov = resolveDataProvenance(fileOrSource);
  const title = prov?.kind === "live" || prov?.kind === "wiki" ? prov.title : fileOrSource.name;
  return cleanName(title || fileOrSource.name || "");
}

// -----------------------------------------------------------------
// Insight
// -----------------------------------------------------------------

export type ShareTopValue = { label: string; value: number; share: number | null };
export type ShareTopValues = {
  field: string;
  measure: string;
  /** "count" (rows per category), "sum" or "mean" of the measure. */
  how: "count" | "sum" | "mean";
  values: ShareTopValue[];
  /** Rows the numbers came from. */
  rows: number;
  /** True when the loaded rows are a sample of a bigger table. */
  sampled: boolean;
};

function columnIsNumeric(sample: QueryResult, idx: number): boolean {
  const t = (sample.types?.[idx] ?? "").toUpperCase();
  if (/INT|DOUBLE|FLOAT|DECIMAL|NUMERIC|REAL|HUGEINT/.test(t)) return true;
  if (t) return false;
  let seen = 0;
  for (const r of sample.rows.slice(0, 50)) {
    const v = r[idx];
    if (v == null || v === "") continue;
    if (typeof v !== "number") return false;
    seen++;
  }
  return seen > 0;
}

/**
 * Top categories of the chart's x field, computed from the loaded rows the
 * same way the chart aggregates them (count for categorical y, else the
 * chart's y aggregate). Null when x is numeric or there's nothing to rank.
 */
export function shareTopValues(chart: ChartRecommendation | null, sample: QueryResult | null | undefined, n = 3): ShareTopValues | null {
  if (!chart || !sample?.rows?.length) return null;
  const xi = sample.columns.indexOf(chart.xField);
  if (xi < 0 || columnIsNumeric(sample, xi)) return null;
  const yi = chart.yField ? sample.columns.indexOf(chart.yField) : -1;
  const numericY = yi >= 0 && columnIsNumeric(sample, yi);
  const agg = chart.yAggregate ?? "sum";
  const how: ShareTopValues["how"] = !numericY || agg === "count" ? "count" : agg === "mean" || agg === "median" ? "mean" : "sum";
  const totals = new Map<string, { sum: number; n: number }>();
  let rows = 0;
  for (const r of sample.rows as Cell[][]) {
    const k = r[xi];
    if (k == null || k === "") continue;
    const key = String(k);
    const slot = totals.get(key) ?? { sum: 0, n: 0 };
    if (how === "count") {
      slot.sum += 1;
      slot.n += 1;
    } else {
      const v = Number(r[yi]);
      if (!Number.isFinite(v)) continue;
      slot.sum += v;
      slot.n += 1;
    }
    totals.set(key, slot);
    rows++;
  }
  if (totals.size < 2) return null;
  const entries = [...totals.entries()].map(([label, s]) => ({ label, value: how === "mean" ? s.sum / s.n : s.sum }));
  entries.sort((a, b) => b.value - a.value);
  const grand = entries.reduce((s, e) => s + e.value, 0);
  const shareable = how !== "mean" && grand > 0 && entries.every((e) => e.value >= 0);
  return {
    field: humanizeField(chart.xField),
    measure: how === "count" ? "rows" : humanizeField(chart.yField),
    how,
    values: entries.slice(0, n).map((e) => ({ ...e, share: shareable ? e.value / grand : null })),
    rows,
    sampled: (sample.total_rows ?? rows) > sample.rows.length,
  };
}

/** "THEFT leads at 386 (26%)" — from computed top values. */
export function topValueFact(top: ShareTopValues | null): string | null {
  const lead = top?.values[0];
  if (!top || !lead) return null;
  const share = lead.share != null ? pct(lead.share, 1) : null;
  if (top.how === "mean") return `${lead.label} has the highest average ${top.measure}: ${fmt(lead.value)}`;
  // A sample's absolute counts aren't the table's — lead with the share instead.
  if (top.sampled && share) return `${lead.label} leads with ${share} of ${top.rows.toLocaleString("en-US")} sampled rows`;
  return share ? `${lead.label} leads at ${fmt(lead.value)} (${share})` : `${lead.label} leads at ${fmt(lead.value)}`;
}

/** Shorten a reading headline: drop a trailing parenthetical, then the period. */
function tightenHeadline(h: string): string {
  let t = h.trim().replace(/\.$/, "");
  if (t.length > SHARE_INSIGHT_MAX) t = t.replace(/\s*\([^()]*\)$/, "");
  if (t.length > SHARE_INSIGHT_MAX) t = t.replace(/;.*$/, "");
  return t;
}

/**
 * One line (≤70 chars) that says what the chart shows. Prefers the paint-time
 * reading headline; falls back to a top-value fact from the loaded rows.
 */
export function buildShareInsight(
  chart: ChartRecommendation | null,
  input?: { hits?: HitTarget[] | null; reading?: ChartReading | null; sample?: QueryResult | null },
): string {
  if (!chart) return "";
  const reading = input?.reading ?? (input?.hits?.length ? buildChartReading(chart, input.hits) : null);
  if (reading?.headline) {
    const h = tightenHeadline(reading.headline);
    if (h.length <= SHARE_INSIGHT_MAX) return h;
  }
  const fact = topValueFact(shareTopValues(chart, input?.sample ?? null));
  if (fact) return clipWords(fact, SHARE_INSIGHT_MAX);
  return reading?.headline ? clipWords(tightenHeadline(reading.headline), SHARE_INSIGHT_MAX) : "";
}

// -----------------------------------------------------------------
// Caption
// -----------------------------------------------------------------

/** Auto titles read raw column names; make them read as words. */
export function cleanShareTitle(title: string): string {
  const t = humanizeField(title).replace(/\s+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

const TOPIC_STOP = new Set(["data", "dataset", "the", "and", "of", "for", "by", "table", "sample", "export", "loom", "live", "feed", "reports", "report"]);

/** "Chicago crime 2024" → "#ChicagoCrime". */
export function topicHashtag(label: string): string | null {
  const words = label
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !/^\d+$/.test(w) && !TOPIC_STOP.has(w.toLowerCase()))
    .slice(0, 2);
  if (!words.length) return null;
  return `#${words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join("")}`;
}

export interface ShareCaptionInput {
  insight?: string | null;
  title?: string | null;
  sourceLabel?: string | null;
  handle?: string | null;
  hashtags?: boolean;
}

/**
 * Post caption: the insight, the title when it adds something, the source,
 * an optional handle, then optional #dataviz + a topic tag. No recommender
 * reasons or encoding subtitles — those describe Loom, not the data.
 */
export function buildShareCaption(input: ShareCaptionInput): string {
  const lines: string[] = [];
  const insight = (input.insight ?? "").trim();
  const title = cleanShareTitle(input.title ?? "");
  if (insight) lines.push(/[.!?…]$/.test(insight) ? insight : `${insight}.`);
  if (title && (!insight || !insight.toLowerCase().includes(title.toLowerCase()))) lines.push(title);
  const meta: string[] = [];
  const source = (input.sourceLabel ?? "").trim();
  if (source) meta.push(`Source: ${source}`);
  const handle = (input.handle ?? "").trim();
  if (handle) meta.push(handle);
  if (meta.length) lines.push(meta.join(" · "));
  if (input.hashtags) {
    const tags = ["#dataviz", source ? topicHashtag(source) : null].filter(Boolean);
    lines.push(tags.join(" "));
  }
  return lines.join("\n");
}

/** Remove hashtags (and lines left empty by that). */
export function stripHashtags(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, "$1").replace(/\s{2,}/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** og:description: caption without hashtags, one line, ≤155 chars on a word boundary. */
export function shareDescription(caption: string, max = SHARE_DESCRIPTION_MAX): string {
  const flat = stripHashtags(caption)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i, all) => (i < all.length - 1 && !/[.!?…:]$/.test(l) ? `${l}.` : l))
    .join(" ");
  return clipWords(flat, max);
}

// -----------------------------------------------------------------
// Alt text
// -----------------------------------------------------------------

export interface ShareAltInput {
  title?: string | null;
  sourceLabel?: string | null;
  sample?: QueryResult | null;
  /** Cap; defaults to SHARE_ALT_MAX. */
  max?: number;
}

/**
 * Alt text for the shared image: kind, title, fields, the reading (or the
 * top three computed values), and the source. Plain sentences, no emoji.
 */
export function buildShareAltText(chart: ChartRecommendation | null, reading: ChartReading | null, opts: ShareAltInput = {}): string {
  if (!chart) return "";
  const max = opts.max ?? SHARE_ALT_MAX;
  const kind = chartKindLabel(chart.kind);
  const title = cleanShareTitle(opts.title ?? chart.title);
  const parts: string[] = [];
  parts.push(title ? `${kind} chart: ${title}.` : `${kind} chart.`);
  const x = humanizeField(chart.xField);
  const y = humanizeField(chart.yField);
  const c = humanizeField(chart.colorField);
  const enc = [x && `${x}`, y && y !== x ? `against ${y}` : "", c && c !== x && c !== y ? `colored by ${c}` : ""].filter(Boolean).join(" ");
  if (enc) parts.push(`It shows ${enc}.`);
  if (reading?.headline) {
    parts.push(reading.headline.trim().replace(/([^.!?])$/, "$1."));
    const facts = reading.facts.slice(0, 3).map((f) => `${f.title}: ${f.label} at ${f.value}`);
    if (facts.length) parts.push(`${facts.join("; ")}.`);
  } else {
    const top = shareTopValues(chart, opts.sample ?? null);
    if (top?.values.length) {
      const list = top.values
        .map((v) => `${v.label} ${top.how === "mean" ? fmt(v.value) : v.share != null && top.sampled ? pct(v.share, 1) : fmt(v.value)}${v.share != null && !top.sampled ? ` (${pct(v.share, 1)})` : ""}`)
        .join(", ");
      const what = top.how === "count" ? `Most ${top.sampled ? "common in a sample of " + top.rows.toLocaleString("en-US") + " rows" : "common " + top.field}` : `Highest ${top.how === "mean" ? "average " : ""}${top.measure}`;
      parts.push(`${what}: ${list}.`);
    }
  }
  const src = (opts.sourceLabel ?? "").trim();
  if (src) parts.push(`Source: ${src}.`);
  let out = parts.join(" ");
  if (out.length > max) {
    // Drop the facts list first, then clip.
    out = clipWords(out, max);
  }
  return out;
}

/** The ≤420-char variant for networks whose alt fields are short or truncated. */
export function buildShareAltTextShort(chart: ChartRecommendation | null, reading: ChartReading | null, opts: ShareAltInput = {}): string {
  return buildShareAltText(chart, reading, { ...opts, max: SHARE_ALT_SHORT_MAX });
}

// -----------------------------------------------------------------
// Post length per network
// -----------------------------------------------------------------

const URL_RE = /https?:\/\/[^\s]+/g;
export const X_URL_WEIGHT = 23;
export const MASTODON_URL_WEIGHT = 23;

/** Unicode grapheme count (Bluesky's unit). */
export function graphemeLength(text: string): number {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<unknown> } }).Segmenter;
  if (Seg) {
    let n = 0;
    for (const _ of new Seg(undefined, { granularity: "grapheme" }).segment(text)) n++;
    return n;
  }
  return [...text].length;
}

/** twitter-text weighting: Latin-ish ranges count 1, everything else (CJK, emoji) 2. */
function xCharWeight(cp: number): number {
  if (cp <= 0x10ff) return 1;
  if (cp >= 0x2000 && cp <= 0x200d) return 1;
  if (cp >= 0x2010 && cp <= 0x201f) return 1;
  if (cp >= 0x2032 && cp <= 0x2037) return 1;
  return 2;
}

/** X's weighted length: every URL is 23, emoji/CJK count double. */
export function xWeightedLength(text: string): number {
  let n = 0;
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    n += weightRun(text.slice(last, m.index));
    n += X_URL_WEIGHT;
    last = (m.index ?? 0) + m[0].length;
  }
  return n + weightRun(text.slice(last));
}

function weightRun(s: string): number {
  if (!s) return 0;
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  let n = 0;
  if (Seg) {
    for (const { segment } of new Seg(undefined, { granularity: "grapheme" }).segment(s)) {
      // Emoji clusters (ZWJ sequences) count once at weight 2.
      const cp = segment.codePointAt(0) ?? 0;
      n += segment.length > 2 ? 2 : xCharWeight(cp);
    }
    return n;
  }
  for (const ch of s) n += xCharWeight(ch.codePointAt(0) ?? 0);
  return n;
}

/** Mastodon: characters, every URL 23. */
export function mastodonLength(text: string): number {
  return [...text.replace(URL_RE, "x".repeat(MASTODON_URL_WEIGHT))].length;
}

export type PostLength = {
  network: "X" | "Bluesky" | "Mastodon" | "Threads" | "LinkedIn";
  used: number;
  max: number;
  over: boolean;
  /** The network shortens the link, so the count uses its stand-in length. */
  shortened: boolean;
};

/** Caption + link joined the way intents send them. */
export function postText(caption: string, link: string | null | undefined): string {
  return [caption.trim(), (link ?? "").trim()].filter(Boolean).join("\n\n");
}

/**
 * Character budgets per network. Before publishing, `link` is null and a
 * placeholder of the same shape stands in so the numbers don't jump.
 */
export function postLengths(caption: string, link: string | null | undefined): PostLength[] {
  const text = postText(caption, link || SHARE_PLACEHOLDER_LINK);
  const row = (network: PostLength["network"], used: number, max: number, shortened: boolean): PostLength => ({ network, used, max, over: used > max, shortened });
  return [
    row("X", xWeightedLength(text), 280, true),
    row("Bluesky", graphemeLength(text), 300, false),
    row("Mastodon", mastodonLength(text), 500, true),
    row("Threads", graphemeLength(text), 500, false),
    row("LinkedIn", [...text].length, 3000, false),
  ];
}

// -----------------------------------------------------------------
// Story payload (what the Worker renders into the share page + tags)
// -----------------------------------------------------------------

/**
 * Structured story for `/api/stories` (StoryPayload lives with the Worker
 * contract in workerCatalogPolicy.ts). The Worker escapes and renders the
 * page and og/twitter tags from these plain-text fields.
 */
export type { StoryPayload };

function footDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // The publisher's own calendar day — the date they'd say they made it.
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "Data: Chicago crime 2024 · 21 Dec 2026". */
export function shareFootnote(sourceLabel: string, capturedAt: Date | string = new Date()): string {
  const iso = capturedAt instanceof Date ? capturedAt.toISOString() : capturedAt;
  return [sourceLabel ? `Data: ${sourceLabel}` : "", footDate(iso)].filter(Boolean).join(" · ");
}

export function buildStoryPayload(input: {
  chart: ChartRecommendation | null;
  title: string;
  insight: string;
  caption: string;
  sourceLabel: string;
  sourceUrl?: string | null;
  reading?: ChartReading | null;
  sample?: QueryResult | null;
  capturedAt?: Date | string;
  openUrl: string;
  liveUrl?: string | null;
  /** Alt text the person edited; otherwise generated. */
  alt?: string | null;
  theme?: "dark" | "light";
}): StoryPayload {
  const capturedAt = (input.capturedAt instanceof Date ? input.capturedAt : new Date(input.capturedAt ?? Date.now())).toISOString();
  const altOpts = { title: input.title, sourceLabel: input.sourceLabel, sample: input.sample ?? null };
  const title = cleanShareTitle(input.title).slice(0, 110) || "Loom chart";
  const insight = input.insight.trim().slice(0, SHARE_INSIGHT_MAX);
  const alt = input.alt?.trim() ? clipWords(input.alt, SHARE_ALT_SHORT_MAX) : buildShareAltTextShort(input.chart, input.reading ?? null, altOpts);
  return {
    title,
    ...(insight && insight.toLowerCase() !== title.toLowerCase() ? { subtitle: insight } : {}),
    description: shareDescription(input.caption || [insight, title].filter(Boolean).join("\n")),
    alt,
    footnote: shareFootnote(input.sourceLabel, capturedAt),
    openUrl: input.openUrl,
    ...(input.liveUrl ? { liveUrl: input.liveUrl } : {}),
    ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
    ...(input.sourceUrl && /^https?:\/\//i.test(input.sourceUrl) ? { sourceUrl: input.sourceUrl } : {}),
    capturedAt,
    ...(input.theme ? { theme: input.theme } : {}),
  };
}

/** `[Headline](link)` on one line, brackets escaped. */
export function shareMarkdown(headline: string, link: string): string {
  const text = headline.replace(/\s+/g, " ").trim().replace(/([[\]])/g, "\\$1") || "Loom chart";
  return `[${text}](${link})`;
}

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Story image URL for a share link: `/s/<id>` → `/s/<id>.jpg`. */
export function storyImageUrl(link: string): string {
  return link.replace(/[?#].*$/, "").replace(/\/$/, "") + ".jpg";
}

/** Linked image snippet (share pages refuse iframes via frame-ancestors). */
export function shareEmbedHtml(link: string, alt: string): string {
  return `<a href="${escAttr(link)}"><img src="${escAttr(storyImageUrl(link))}" alt="${escAttr(alt || "Loom chart")}" width="1200" height="627" style="max-width:100%;height:auto;border-radius:12px" loading="lazy"></a>`;
}
