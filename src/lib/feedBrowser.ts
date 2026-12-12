// =================================================================
// Loom — Feed browser model (Data & sources → Live feeds & packs)
// =================================================================
// Search + facet filters + sort over `sourceCatalog()`, split into a
// Saved group, the registry's sidebar groups, and curated packs. Pure so
// the sidebar and tests share one ordering.
// =================================================================

import { filterCatalog, type CatalogEntry, type CatalogFreshness } from "./sourceCatalog";
import type { ColumnInfo } from "./queryTypes";
import {
  JOIN_ROLES,
  SOURCE_BY_KIND,
  SOURCE_GROUP_LABELS,
  sourceKindFromPath,
  type JoinRole,
  type SourceGeo,
  type SourceGroup,
  type SourceTopic,
} from "./sourceRegistry";
import { hasExplicitSourcePreferences, isHidden, isSourceMarked, isSourceSaved, sourceAffinity, type SourcePreferences } from "./sourcePreferences";

export type FeedSort = "foryou" | "freshest" | "az";
export type FeedWhere = "world" | "us" | "city";

export const FEED_WHERE_LABELS: Record<FeedWhere, string> = { world: "World", us: "US", city: "City" };
export const FEED_FRESHNESS_LABELS: Record<CatalogFreshness, string> = { live: "Live", daily: "Daily", historical: "Historical" };
export const FEED_JOIN_ROLE_LABELS: Record<JoinRole, string> = { state: "US State", country: "Country", year: "Year", month: "Month", date: "Date" };
/** "World" covers single-country feeds outside the US too (e.g. the UK grid). */
const WHERE_GEO: Record<FeedWhere, SourceGeo[]> = { world: ["world", "region"], us: ["us"], city: ["city"] };

export function geosForWhere(where: FeedWhere[]): SourceGeo[] {
  return where.flatMap((w) => WHERE_GEO[w]);
}

export interface FeedBrowserState {
  query: string;
  topics: SourceTopic[];
  where: FeedWhere[];
  freshness: CatalogFreshness[];
  joinRole?: JoinRole | null;
  healthyOnly?: boolean;
  savedOnly: boolean;
  /** Heart, spark, or curious. */
  markedOnly: boolean;
  sort: FeedSort;
  showHidden: boolean;
}

export const DEFAULT_FEED_BROWSER_STATE: FeedBrowserState = {
  query: "",
  topics: [],
  where: [],
  freshness: [],
  joinRole: null,
  healthyOnly: false,
  savedOnly: false,
  markedOnly: false,
  sort: "foryou",
  showHidden: false,
};

export interface FeedGroup {
  id: SourceGroup | "saved" | "packs";
  label: string;
  entries: CatalogEntry[];
}

export interface FeedBrowseResult {
  groups: FeedGroup[];
  /** Entries hidden by preference that match the other filters. */
  hiddenCount: number;
  /** Feeds hidden because Verified live skipped resting sources. */
  restingHidden: number;
  total: number;
}

const JOIN_ROLE_COLUMN_HINTS: Record<JoinRole, RegExp> = {
  state: /^(state(_abbr|_code|_fips)?|st|us_state|fips)$/i,
  country: /^(country(_code)?|cca3|iso3|iso_3|nation)$/i,
  year: /^(year|yr|fy|fiscal_year)$/i,
  month: /^(month|ym|year_month|obs_month)$/i,
  date: /^(date|ts|time|timestamp|record_date|.*_at$|.*_date$)$/i,
};

/** Join roles the open dataset can match on (registry for feeds, column names for files). */
export function joinKeysForOpenDataset(
  path: string | null | undefined,
  stats: ColumnInfo[],
): Partial<Record<JoinRole, string>> {
  const kind = sourceKindFromPath(path ?? undefined);
  if (kind && SOURCE_BY_KIND[kind]?.joinKeys) {
    return { ...SOURCE_BY_KIND[kind].joinKeys };
  }
  const out: Partial<Record<JoinRole, string>> = {};
  for (const role of JOIN_ROLES) {
    const col = stats.find((s) => JOIN_ROLE_COLUMN_HINTS[role].test(s.name))?.name;
    if (col) out[role] = col;
  }
  return out;
}

/** Sort label: "Featured" (registry order) until the person has any preference. */
export function feedSortLabel(sort: FeedSort, prefs: SourcePreferences): string {
  if (sort === "freshest") return "Freshest";
  if (sort === "az") return "A–Z";
  return hasExplicitSourcePreferences(prefs) ? "For you" : "Featured";
}

const FRESH_RANK: Record<CatalogFreshness, number> = { live: 0, daily: 1, historical: 2 };

export function filtersActive(s: FeedBrowserState): boolean {
  return !!(s.query.trim() || s.topics.length || s.where.length || s.freshness.length || s.joinRole || s.healthyOnly || s.savedOnly || s.markedOnly);
}

export function browseFeeds(
  entries: CatalogEntry[],
  state: FeedBrowserState,
  prefs: SourcePreferences,
  opts: {
    lastUpdated?: (entry: CatalogEntry) => number | null | undefined;
    isResting?: (entry: CatalogEntry) => boolean;
    openJoinKeys?: Partial<Record<JoinRole, string>>;
    now?: number;
  } = {},
): FeedBrowseResult {
  const now = opts.now ?? Date.now();
  const matched = filterCatalog(entries, {
    query: state.query,
    topics: state.topics,
    geo: geosForWhere(state.where),
    freshness: state.freshness,
    joinRole: state.joinRole ?? undefined,
    openJoinKeys: opts.openJoinKeys,
  });
  const relevance = new Map(matched.map((e, i) => [e.ref, i]));
  const registry = new Map(entries.map((e, i) => [e.ref, i]));
  let hiddenCount = 0;
  let restingHidden = 0;
  const kept = matched.filter((e) => {
    if (state.healthyOnly && opts.isResting?.(e)) {
      restingHidden += 1;
      return false;
    }
    if (state.savedOnly && !isSourceSaved(e.ref, prefs)) return false;
    if (state.markedOnly && !isSourceMarked(e.ref, prefs)) return false;
    if (!state.showHidden && isHidden(e.ref, prefs)) {
      hiddenCount += 1;
      return false;
    }
    return true;
  });
  const searching = state.query.trim() !== "";
  const affinity = (e: CatalogEntry) => sourceAffinity(e.ref, prefs, now);
  const restingPenalty = (e: CatalogEntry) => (opts.isResting?.(e) ? 1 : 0);
  const order = (a: CatalogEntry, b: CatalogEntry): number => {
    const restCmp = restingPenalty(a) - restingPenalty(b);
    if (restCmp !== 0 && state.sort !== "az") return restCmp;
    if (state.sort === "az") return a.label.localeCompare(b.label);
    if (state.sort === "freshest") {
      const ta = opts.lastUpdated?.(a) ?? 0;
      const tb = opts.lastUpdated?.(b) ?? 0;
      return tb - ta || FRESH_RANK[a.freshness] - FRESH_RANK[b.freshness] || registry.get(a.ref)! - registry.get(b.ref)!;
    }
    // For you: affinity, then search relevance, then registry order.
    return (
      affinity(b) - affinity(a) ||
      (searching ? relevance.get(a.ref)! - relevance.get(b.ref)! : 0) ||
      registry.get(a.ref)! - registry.get(b.ref)!
    );
  };
  const saved = kept.filter((e) => isSourceSaved(e.ref, prefs));
  const rest = kept.filter((e) => !isSourceSaved(e.ref, prefs));
  const groups: FeedGroup[] = [];
  if (saved.length) groups.push({ id: "saved", label: "Saved", entries: [...saved].sort(order) });
  for (const g of Object.keys(SOURCE_GROUP_LABELS) as SourceGroup[]) {
    const list = rest.filter((e) => e.type === "feed" && e.group === g);
    if (list.length) groups.push({ id: g, label: SOURCE_GROUP_LABELS[g], entries: list.sort(order) });
  }
  const packs = rest.filter((e) => e.type === "pack");
  if (packs.length) groups.push({ id: "packs", label: "Curated open packs", entries: packs.sort(order) });
  return { groups, hiddenCount, restingHidden, total: kept.length };
}

/** Topics that read well as “worth opening” leads in the Digest view. */
const DIGEST_TOPIC_BONUS: Partial<Record<SourceTopic, number>> = {
  culture: 6,
  people: 5,
  space: 3,
  tech: 2,
  cities: 2,
};

const DIGEST_DEFAULT_LIMIT = 6;

/**
 * Compact “newspaper” leads: loved/saved first, then culture/people-ish feeds,
 * then affinity / freshness. Packs are included; hidden sources are skipped.
 */
export function digestEntries(
  entries: CatalogEntry[],
  prefs: SourcePreferences,
  opts: {
    lastUpdated?: (entry: CatalogEntry) => number | null | undefined;
    now?: number;
    limit?: number;
    /** Already-filtered browse result; when set, Digest respects the same filters. */
    fromBrowse?: FeedBrowseResult;
    /** Leave out entries that shouldn't lead right now (e.g. resting feeds). */
    skip?: (entry: CatalogEntry) => boolean;
  } = {},
): CatalogEntry[] {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? DIGEST_DEFAULT_LIMIT;
  const pool = opts.fromBrowse
    ? opts.fromBrowse.groups.flatMap((g) => g.entries)
    : entries.filter((e) => !isHidden(e.ref, prefs));
  const seen = new Set<string>();
  const unique = pool.filter((e) => {
    if (opts.skip?.(e)) return false;
    if (seen.has(e.ref)) return false;
    seen.add(e.ref);
    return true;
  });
  const topicBonus = (e: CatalogEntry) =>
    e.topics.reduce((best, t) => Math.max(best, DIGEST_TOPIC_BONUS[t] ?? 0), 0);
  const rank = (e: CatalogEntry) => {
    const loved = prefs.entries[e.ref]?.reaction === "love" ? 100 : 0;
    const saved = isSourceSaved(e.ref, prefs) ? 40 : 0;
    const fresh = opts.lastUpdated?.(e) ?? 0;
    return loved + saved + topicBonus(e) * 10 + sourceAffinity(e.ref, prefs, now) + fresh / 1e15;
  };
  return [...unique].sort((a, b) => rank(b) - rank(a) || a.label.localeCompare(b.label)).slice(0, limit);
}
