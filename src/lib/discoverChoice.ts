// =================================================================
// Discover choice lists — when a filter outgrows a menu
// =================================================================
// Long filters (sources, and chart types once the scan fills in)
// open a full picker. This module is the pure catalog: descriptions,
// icons, groups, and which official US datasets lead the list.
// =================================================================

import { curatedPackById, discoverPackId, isDiscoverPackKind } from "./discoverPacks";
import type { CuratedPack } from "./curatedPacks";
import { SOURCE_BY_KIND, SOURCE_GROUP_LABELS, type SourceKind } from "./sourceRegistry";

/** Past this many choices, a native menu is too cramped to read. */
export const DISCOVER_CHOICE_MODAL_AT = 20;

export type DiscoverChoiceOption = {
  value: string;
  label: string;
  description?: string;
  /** Page whose icon we show. */
  homepage?: string;
  group?: string;
  featured?: boolean;
  /** Short credit on featured cards: USAFacts, Data.gov, US Treasury… */
  badge?: string;
};

const GROUP_ORDER = [
  "Earth & climate",
  "Cities & transport",
  "Space",
  "Web & markets",
  "United States",
  "Countries & history",
  "Public tables",
  "Live",
  "Ways to explore",
  "More",
];

export function discoverChoiceUsesModal(count: number): boolean {
  return count > DISCOVER_CHOICE_MODAL_AT;
}

/** The source site's icon. Letter fallback lives in the picker when this 404s. */
export function faviconForHomepage(homepage: string | undefined): string | null {
  if (!homepage) return null;
  try {
    const host = new URL(homepage).hostname;
    if (!host) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
  } catch {
    return null;
  }
}

function hostOf(homepage: string | undefined): string | null {
  if (!homepage) return null;
  try {
    return new URL(homepage).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Official US open-data publishers worth leading the list with. */
export function officialUsDataBadge(homepage: string | undefined): string | null {
  const host = hostOf(homepage);
  if (!host) return null;
  if (host === "usafacts.org" || host.endsWith(".usafacts.org")) return "USAFacts";
  if (host === "data.gov" || host.endsWith(".data.gov")) return "Data.gov";
  if (host === "fiscaldata.treasury.gov") return "US Treasury";
  if (host === "usaspending.gov" || host.endsWith(".usaspending.gov")) return "USAspending";
  if (host === "fema.gov" || host.endsWith(".fema.gov")) return "OpenFEMA";
  if (host === "census.gov" || host.endsWith(".census.gov")) return "US Census";
  return null;
}

/** Publisher home for a public table. GitHub raw URLs are not the publisher. */
export function packHomepage(pack: CuratedPack): string {
  let host = "";
  try {
    host = new URL(pack.url).hostname;
  } catch {
    host = "";
  }
  const mirrored = host === "raw.githubusercontent.com" || host.endsWith("githubusercontent.com");
  if (!mirrored && host) return pack.url;
  const brand = pack.source.toLowerCase();
  if (brand.includes("fivethirtyeight")) return "https://fivethirtyeight.com/";
  if (brand.includes("our world in data")) return "https://ourworldindata.org/";
  if (brand.includes("gapminder")) return "https://www.gapminder.org/";
  if (brand.includes("american community survey") || brand.includes("census")) return "https://www.census.gov/";
  if (brand.includes("nasa")) return "https://science.nasa.gov/";
  if (brand.includes("usgs")) return "https://earthquake.usgs.gov/";
  if (brand.includes("eia")) return "https://www.eia.gov/";
  if (brand.includes("noaa")) return "https://gml.noaa.gov/";
  if (brand.includes("eurostat")) return "https://ec.europa.eu/eurostat/";
  if (brand.includes("nobel")) return "https://www.nobelprize.org/";
  if (brand.includes("world resources")) return "https://www.wri.org/";
  return pack.url;
}

/** One discover source (live feed, Wikipedia, or public table) as a picker row. */
export function choiceForDiscoverKind(kind: string, fileName: string): DiscoverChoiceOption {
  if (kind === "wiki") {
    return {
      value: kind,
      label: fileName,
      description: "Edits streaming in as they happen on Wikipedia.",
      homepage: "https://www.wikipedia.org/",
      group: "Live",
    };
  }
  if (isDiscoverPackKind(kind)) {
    const pack = curatedPackById(discoverPackId(kind) ?? "");
    const homepage = pack ? packHomepage(pack) : undefined;
    const badge = officialUsDataBadge(homepage);
    return {
      value: kind,
      label: fileName,
      description: pack?.blurb,
      homepage,
      group: "Public tables",
      featured: Boolean(badge),
      badge: badge ?? undefined,
    };
  }
  const def = SOURCE_BY_KIND[kind as SourceKind];
  if (!def) return { value: kind, label: fileName, group: "More" };
  const badge = officialUsDataBadge(def.homepage);
  return {
    value: kind,
    label: fileName,
    description: def.description,
    homepage: def.homepage,
    group: SOURCE_GROUP_LABELS[def.group],
    featured: Boolean(badge),
    badge: badge ?? undefined,
  };
}

export function filterDiscoverChoices(options: DiscoverChoiceOption[], query: string): DiscoverChoiceOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((option) =>
    [option.label, option.description, option.group, option.badge]
      .filter(Boolean)
      .some((part) => part!.toLowerCase().includes(q)),
  );
}

export function groupDiscoverChoices(options: DiscoverChoiceOption[]): {
  featured: DiscoverChoiceOption[];
  groups: { name: string; options: DiscoverChoiceOption[] }[];
} {
  const featured = options.filter((option) => option.featured);
  const rest = options.filter((option) => !option.featured);
  const map = new Map<string, DiscoverChoiceOption[]>();
  for (const option of rest) {
    const name = option.group || "More";
    const list = map.get(name) ?? [];
    list.push(option);
    map.set(name, list);
  }
  const rank = (name: string) => {
    const i = GROUP_ORDER.indexOf(name);
    return i === -1 ? GROUP_ORDER.length : i;
  };
  const groups = [...map.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([name, items]) => ({ name, options: items }));
  return { featured, groups };
}
