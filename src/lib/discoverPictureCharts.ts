// =================================================================
// Discover — picture charts (art + blob kinds) on the opening pages
// =================================================================
// Art and blob kinds rank below analytic charts on raw score, and they share
// question keys with the chart they reshape, so they only ever showed up as a
// hidden "ways to see this" variant. This module picks a few of them each day,
// pairs each with data that suits its theme, leads its card with the picture,
// and spaces those cards through the first page.
// =================================================================
import { isArtChartKind } from "./artChartKinds";
import { isBlobChartKind } from "./blobChartKinds";
import { SOURCE_BY_KIND, type SourceKind, type SourceTopic } from "./sourceRegistry";
import type { DiscoverStory } from "./discoverStories";

export function isPictureChartKind(kind: string): boolean {
  return isArtChartKind(kind) || isBlobChartKind(kind);
}

/** Topics (source registry) and categories (curated packs) each picture kind looks best on. */
const PICTURE_THEMES: Record<string, { topics: SourceTopic[]; categories: string[] }> = {
  meadow: { topics: ["environment", "climate", "people"], categories: ["Environment", "Global", "People"] },
  bakedPie: { topics: ["culture", "economy", "people"], categories: ["Culture", "Economy", "People"] },
  stainedGlass: { topics: ["culture", "government", "people"], categories: ["Culture", "Government", "People"] },
  constellation: { topics: ["space"], categories: ["Space"] },
  treeRings: { topics: ["climate", "environment"], categories: ["Climate", "Environment"] },
  crossStitch: { topics: ["weather", "people", "culture"], categories: ["Weather", "People", "Culture"] },
  inkWash: { topics: ["markets", "climate", "weather"], categories: ["Markets", "Climate", "Weather"] },
  skyline: { topics: ["cities", "economy", "transport"], categories: ["Cities", "Economy", "Transport"] },
  solarSystem: { topics: ["space"], categories: ["Space"] },
  bookshelf: { topics: ["culture", "tech", "government"], categories: ["Culture", "Tech", "Government"] },
  gooClusters: { topics: ["people", "economy", "markets"], categories: ["People", "Economy", "Markets"] },
  voronoiTreemap: { topics: ["economy", "government", "markets"], categories: ["Economy", "Government", "Markets"] },
  cellCulture: { topics: ["health", "people"], categories: ["Health", "People"] },
  inkBlot: { topics: ["culture", "safety", "people"], categories: ["Culture", "Safety", "People"] },
  slimeMold: { topics: ["transport", "tech", "cities"], categories: ["Transport", "Tech", "Cities"] },
  densityJelly: { topics: ["disasters", "climate", "space"], categories: ["Earth", "Disasters", "Climate", "Space"] },
  soapFoam: { topics: ["culture", "people", "tech"], categories: ["Culture", "People", "Tech"] },
  amoeba: { topics: ["health", "weather", "environment"], categories: ["Health", "Weather", "Environment"] },
  pebbleCairn: { topics: ["disasters", "environment"], categories: ["Earth", "Disasters", "Environment"] },
  lavaLamp: { topics: ["climate", "energy", "weather"], categories: ["Climate", "Energy", "Weather"] },
};

/** True when the story's source or topic suits the picture kind's theme. */
export function pictureThemeFits(story: Pick<DiscoverStory, "chartKind" | "kind" | "category">): boolean {
  const theme = PICTURE_THEMES[story.chartKind];
  if (!theme) return false;
  if (theme.categories.includes(story.category)) return true;
  const topics = SOURCE_BY_KIND[story.kind as SourceKind]?.topics ?? [];
  return topics.some((t) => theme.topics.includes(t));
}

const XY_PICTURES = new Set(["constellation", "densityJelly"]);
const SERIES_PICTURES = new Set(["treeRings", "inkWash", "lavaLamp"]);

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * Enough shape to be worth a front-page slot. Category pictures need at least five
 * categories, none holding most of the total; point pictures need groups or a real
 * cloud (a near-perfect line makes a dull sky); series need a run of periods.
 * Anything that fails still appears under "Picture charts".
 */
export function pictureWorthFeaturing(story: Pick<DiscoverStory, "chartKind" | "chart" | "sample">): boolean {
  const { chart, sample } = story;
  const rows = sample?.rows ?? [];
  const xi = sample?.columns?.indexOf(chart.xField) ?? -1;
  if (xi < 0 || rows.length < 5) return false;
  if (XY_PICTURES.has(story.chartKind)) {
    if (chart.colorField) return true;
    const yi = chart.yField ? sample.columns.indexOf(chart.yField) : -1;
    if (yi < 0) return false;
    const pts = rows.map((r) => [num(r[xi]), num(r[yi])] as const).filter((p): p is readonly [number, number] => p[0] != null && p[1] != null);
    if (pts.length < 12) return false;
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let sxy = 0, sxx = 0, syy = 0;
    for (const [x, y] of pts) {
      sxy += (x - mx) * (y - my);
      sxx += (x - mx) ** 2;
      syy += (y - my) ** 2;
    }
    const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 1;
    return Math.abs(r) < 0.9;
  }
  const keys = new Set(rows.map((r) => String(r[xi] ?? "")));
  if (SERIES_PICTURES.has(story.chartKind)) return keys.size >= 8;
  if (keys.size < 5) return false;
  // Weight by the measure when there is one, else by row count.
  const yi = chart.yField ? sample.columns.indexOf(chart.yField) : -1;
  const totals = new Map<string, number>();
  for (const r of rows) {
    const w = yi >= 0 ? Math.max(0, num(r[yi]) ?? 0) : 1;
    totals.set(String(r[xi] ?? ""), (totals.get(String(r[xi] ?? "")) ?? 0) + w);
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  return sum > 0 && Math.max(...totals.values()) / sum <= 0.6;
}

/** Below this, a picture variant is not worth putting on the first page. */
export const PICTURE_MIN_QUALITY = 60;

/** 0-based card slots on the first page that lead with a picture chart. */
export const PICTURE_SLOTS = [2, 7, 13, 19, 25, 31] as const;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function pictureMerit(story: DiscoverStory, daySeed: string): number {
  const quality = story.quality ?? story.score;
  // Theme fit dominates; the day seed rotates which kinds lead among close calls.
  return quality + (pictureThemeFits(story) ? 18 : 0) + hash(`${daySeed}:${story.chartKind}:${story.id}`) * 14;
}

type Group = { id: string; stories: DiscoverStory[] };

/**
 * Lead a few cards with a picture chart and space them through the first page.
 * Distinct kinds and sources; each picks its best-fitting story (theme, quality).
 * Groups keep every variant; the picture just moves to the front.
 */
export function weavePictureCharts<G extends Group>(
  groups: G[],
  daySeed: string,
  slots: readonly number[] = PICTURE_SLOTS,
): G[] {
  if (groups.length < 6) return groups;
  const usable = slots.filter((slot) => slot < groups.length);
  if (!usable.length) return groups;

  // Best picture variant per kind, across every group that has one.
  const bestByKind = new Map<string, { group: G; story: DiscoverStory; merit: number }>();
  for (const group of groups) {
    for (const story of group.stories) {
      if (!isPictureChartKind(story.chartKind)) continue;
      if ((story.quality ?? story.score) < PICTURE_MIN_QUALITY) continue;
      if (!pictureWorthFeaturing(story)) continue;
      const merit = pictureMerit(story, daySeed);
      const prev = bestByKind.get(story.chartKind);
      if (!prev || merit > prev.merit) bestByKind.set(story.chartKind, { group, story, merit });
    }
  }
  const ranked = [...bestByKind.values()].sort((a, b) => b.merit - a.merit || a.story.id.localeCompare(b.story.id));

  const chosen: { group: G; story: DiscoverStory }[] = [];
  const usedGroups = new Set<string>();
  const usedSources = new Set<string>();
  for (const pick of ranked) {
    if (chosen.length >= usable.length) break;
    if (usedGroups.has(pick.group.id) || usedSources.has(pick.story.kind)) continue;
    chosen.push(pick);
    usedGroups.add(pick.group.id);
    usedSources.add(pick.story.kind);
  }
  if (!chosen.length) return groups;

  const rest = groups.filter((group) => !usedGroups.has(group.id));
  const out: G[] = [...rest];
  chosen.forEach(({ group, story }, i) => {
    const led = { ...group, stories: [story, ...group.stories.filter((s) => s.id !== story.id)] };
    out.splice(Math.min(usable[i]!, out.length), 0, led);
  });
  return out;
}
