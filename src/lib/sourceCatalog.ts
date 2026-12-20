// =================================================================
// Loom — Source catalog: every browsable feed + curated pack, flattened
// =================================================================
// One list the feed browser, preferences, and Collections read, built from
// `sourceRegistry.ts` (feeds) and `curatedPacks.ts` (packs). Catalog search
// results (Socrata / CKAN / TidyTuesday) stay live queries; they get a
// SourceRef from `sourceRef.ts` when loaded.
//
// Pure — no store or DOM imports.
// =================================================================

import { CURATED_OPEN_PACKS } from "./curatedPacks";
import {
  SOURCE_DEFS,
  SOURCE_TOPIC_LABELS,
  type JoinRole,
  type SourceGeo,
  type SourceGrain,
  type SourceGroup,
  type SourceTopic,
} from "./sourceRegistry";
import { feedRef, packRef, type SourceRef } from "./sourceRef";

/** How current the rows are: polled now, refreshed daily-ish, or fixed history. */
export type CatalogFreshness = "live" | "daily" | "historical";

export interface CatalogEntry {
  ref: SourceRef;
  type: "feed" | "pack";
  label: string;
  description: string;
  attribution: string;
  homepage: string;
  topics: SourceTopic[];
  geo: SourceGeo;
  grain: SourceGrain;
  freshness: CatalogFreshness;
  /** Sidebar group (feeds only). */
  group?: SourceGroup;
  /** Known column names (feeds only — packs learn theirs on load). */
  columns: string[];
  joinKeys: Partial<Record<JoinRole, string>>;
  /** Remote CSV (packs only). */
  url?: string;
}

const HOUR_MS = 3_600_000;

/** Feeds polled at least hourly are live; slower polls are daily; load-once feeds are history. */
export function freshnessForPoll(pollMs: number): CatalogFreshness {
  if (pollMs <= 0) return "historical";
  return pollMs <= HOUR_MS ? "live" : "daily";
}

export const WIKI_CATALOG_ENTRY: CatalogEntry = {
  ref: feedRef("wiki"),
  type: "feed",
  label: "Wikipedia Live",
  description: "Recent edits across Wikimedia projects as they happen — titles, bots, and language editions.",
  attribution: "Wikimedia recent changes · CC BY-SA",
  homepage: "https://www.wikimedia.org/",
  topics: ["culture"],
  geo: "world",
  grain: "event",
  freshness: "live",
  group: "web",
  columns: [],
  joinKeys: {},
};

export function buildSourceCatalog(): CatalogEntry[] {
  const feeds: CatalogEntry[] = SOURCE_DEFS.map((d) => ({
    ref: feedRef(d.kind),
    type: "feed",
    label: d.label,
    description: d.description,
    attribution: d.attribution,
    homepage: d.homepage,
    topics: d.topics,
    geo: d.geo,
    grain: d.grain,
    freshness: freshnessForPoll(d.pollMs),
    group: d.group,
    columns: d.columns,
    joinKeys: d.joinKeys ?? {},
  }));
  const packs: CatalogEntry[] = CURATED_OPEN_PACKS.map((p) => ({
    ref: packRef(p.id),
    type: "pack",
    label: p.title,
    description: p.blurb,
    attribution: p.source,
    homepage: p.url,
    topics: p.topics,
    geo: p.geo,
    grain: p.grain,
    freshness: "historical",
    columns: [],
    joinKeys: p.joinKeys ?? {},
    url: p.url,
  }));
  return [WIKI_CATALOG_ENTRY, ...feeds, ...packs];
}

let cached: CatalogEntry[] | null = null;

/** Memoized catalog (registry + packs are static). */
export function sourceCatalog(): CatalogEntry[] {
  return (cached ??= buildSourceCatalog());
}

export function catalogEntryFor(ref: SourceRef): CatalogEntry | null {
  return sourceCatalog().find((e) => e.ref === ref) ?? null;
}

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Natural-language synonyms expanding Discover & Catalog search queries. */
export const CATALOG_SEARCH_SYNONYMS: Record<string, string[]> = {
  inflation: ["cpi", "prices", "usafacts", "cost", "living"],
  quakes: ["earthquake", "earthquakes", "usgs", "seismic", "tremor"],
  quake: ["earthquake", "earthquakes", "usgs", "seismic"],
  earthquake: ["quake", "usgs", "seismic"],
  earthquakes: ["quake", "usgs", "seismic"],
  flights: ["opensky", "aircraft", "aviation", "planes", "adsb"],
  planes: ["opensky", "flights", "aircraft", "aviation"],
  housing: ["rent", "homes", "starts", "houston", "shelter", "mortgage"],
  rent: ["housing", "homes", "shelter", "usafacts"],
  carbon: ["ukcarbon", "emissions", "co2", "climate", "grid"],
  emissions: ["carbon", "co2", "climate", "ukcarbon"],
  jobs: ["unemployment", "payroll", "labor", "employment", "bls"],
  unemployment: ["jobs", "labor", "bls", "jobless"],
  debt: ["deficit", "treasury", "fiscal", "spending"],
  weather: ["nws", "eonet", "storms", "forecast", "spaceweather", "climate"],
  storms: ["nws", "weather", "hurricane", "eonet", "severe"],
  crypto: ["bitcoin", "fx", "currency", "market"],
  stocks: ["market", "fx", "treasury", "finance", "economy"],
  wildfires: ["fire", "eonet", "nasa", "smoke"],
  space: ["spaceweather", "nasa", "solar", "aurora", "kp"],
};

/** Expand a query into term groups where each group matches if ANY alias hits. */
export function expandCatalogQuery(query: string): string[][] {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  return tokens.map((tok) => {
    const extras = CATALOG_SEARCH_SYNONYMS[tok] ?? [];
    return [tok, ...extras];
  });
}

/** True when every query term matches the haystack directly or via a synonym alias. */
export function matchesCatalogSearch(rawHaystack: string, query: string): boolean {
  const groups = expandCatalogQuery(query);
  if (!groups.length) return true;
  const hay = fold(rawHaystack);
  return groups.every((aliases) => aliases.some((a) => hay.includes(a)));
}

function haystack(e: CatalogEntry): string {
  return fold(
    [
      e.ref,
      e.label,
      e.description,
      e.attribution,
      ...e.topics.map((t) => SOURCE_TOPIC_LABELS[t]),
      ...e.columns.map((c) => c.replace(/_/g, " ")),
    ].join(" "),
  );
}

export interface CatalogFilter {
  query?: string;
  topics?: SourceTopic[];
  geo?: SourceGeo[];
  freshness?: CatalogFreshness[];
  /** Keep entries that can be matched on this role (Collections). */
  joinRole?: JoinRole;
  /** When set with joinRole, both the open dataset and the feed must expose that key. */
  openJoinKeys?: Partial<Record<JoinRole, string>>;
}

/**
 * Filter + text-match. Every whitespace-separated query term must appear;
 * label hits sort before description / column hits. Facets are OR within, AND across.
 */
export function filterCatalog(entries: CatalogEntry[], f: CatalogFilter): CatalogEntry[] {
  const terms = fold(f.query ?? "")
    .split(/\s+/)
    .filter(Boolean);
  const scored: { e: CatalogEntry; score: number; i: number }[] = [];
  entries.forEach((e, i) => {
    if (f.topics?.length && !e.topics.some((t) => f.topics!.includes(t))) return;
    if (f.geo?.length && !f.geo.includes(e.geo)) return;
    if (f.freshness?.length && !f.freshness.includes(e.freshness)) return;
    if (f.joinRole && !e.joinKeys[f.joinRole]) return;
    if (f.joinRole && f.openJoinKeys && !f.openJoinKeys[f.joinRole]) return;
    if (!terms.length) {
      scored.push({ e, score: 0, i });
      return;
    }
    const hay = haystack(e);
    const groups = expandCatalogQuery(f.query ?? "");
    if (!groups.every((aliases) => aliases.some((a) => hay.includes(a)))) return;
    const label = fold(e.label);
    const score = groups.reduce((s, aliases) => {
      const t = aliases[0]!;
      return s + (label.startsWith(t) ? 3 : label.includes(t) ? 2 : aliases.some((a) => label.includes(a)) ? 1 : 0);
    }, 0);
    scored.push({ e, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.e);
}
