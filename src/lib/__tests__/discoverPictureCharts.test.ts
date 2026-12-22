import { describe, expect, it } from "vitest";
import { ART_CHART_KINDS } from "../artChartKinds";
import { BLOB_CHART_KINDS } from "../blobChartKinds";
import { enumerateDiscoverCharts } from "../discoverCandidates";
import {
  PICTURE_MIN_QUALITY,
  PICTURE_SLOTS,
  isPictureChartKind,
  pictureThemeFits,
  pictureWorthFeaturing,
  weavePictureCharts,
} from "../discoverPictureCharts";
import { groupDiscoverStories, matchesDiscoverQuickJump } from "../discoverPresentation";
import { buildDiscoverStories, type DiscoverStory } from "../discoverStories";
import type { ColumnInfo, QueryResult } from "../queryTypes";

function story(id: string, source: string, chartKind: string, score: number, category = "Economy"): DiscoverStory {
  return {
    id,
    kind: source,
    chartKind,
    category,
    score,
    quality: score,
    chart: { id, kind: chartKind, xField: "x", yField: "y", colorField: "g" },
    sample: { columns: ["x", "y", "g"], rows: SAMPLE_ROWS, types: ["VARCHAR", "DOUBLE", "VARCHAR"], total_rows: 12 },
  } as unknown as DiscoverStory;
}

/** Twelve categories with uneven but unconcentrated totals. */
const SAMPLE_ROWS = Array.from({ length: 12 }, (_, i) => [`c${i}`, 10 + ((i * 7) % 11), `g${i % 3}`]);

/** 60 analytic cards from 23 sources; every 5th also carries a picture variant. */
function page(): { id: string; stories: DiscoverStory[] }[] {
  const pictures = [...ART_CHART_KINDS, ...BLOB_CHART_KINDS];
  return Array.from({ length: 60 }, (_, i) => {
    const src = `src${i % 23}`;
    const lead = story(`a${i}`, src, "bar", 95 - i * 0.5);
    const stories = [lead];
    if (i % 5 === 0) stories.push(story(`p${i}`, src, pictures[(i / 5) % pictures.length]!, 70 + (i % 7)));
    return { id: `g${i}`, stories };
  });
}

describe("weavePictureCharts", () => {
  it("leads one card per slot with a picture chart, distinct kinds and sources", () => {
    const out = weavePictureCharts(page(), "2026-12-21");
    expect(out).toHaveLength(60);
    const leads = PICTURE_SLOTS.map((slot) => out[slot]!.stories[0]!);
    expect(leads.every((s) => isPictureChartKind(s.chartKind))).toBe(true);
    expect(new Set(leads.map((s) => s.chartKind)).size).toBe(leads.length);
    expect(new Set(leads.map((s) => s.kind)).size).toBe(leads.length);
    // No other card on the first page leads with a picture.
    const others = out.slice(0, 36).filter((_, i) => !(PICTURE_SLOTS as readonly number[]).includes(i));
    expect(others.some((g) => isPictureChartKind(g.stories[0]!.chartKind))).toBe(false);
  });

  it("keeps every card and every variant", () => {
    const input = page();
    const out = weavePictureCharts(input, "2026-12-21");
    expect(new Set(out.map((g) => g.id))).toEqual(new Set(input.map((g) => g.id)));
    const count = (gs: typeof input) => gs.reduce((n, g) => n + g.stories.length, 0);
    expect(count(out)).toBe(count(input));
  });

  it("is deterministic per day and rotates picks across days", () => {
    const a = weavePictureCharts(page(), "2026-12-21").map((g) => g.stories[0]!.id);
    expect(weavePictureCharts(page(), "2026-12-21").map((g) => g.stories[0]!.id)).toEqual(a);
    const days = ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"].map((d) =>
      PICTURE_SLOTS.map((slot) => weavePictureCharts(page(), d)[slot]!.stories[0]!.chartKind).join(),
    );
    expect(new Set(days).size).toBeGreaterThan(1);
  });

  it("prefers a story whose topic suits the picture", () => {
    const groups = page();
    groups[40]!.stories.push(story("space-solar", "spacex", "solarSystem", 66, "Space"));
    groups[41]!.stories.push(story("econ-solar", "src1", "solarSystem", 72, "Economy"));
    const out = weavePictureCharts(groups, "2026-12-21");
    const solar = out.flatMap((g) => g.stories).filter((s) => s.chartKind === "solarSystem");
    const led = out.slice(0, 36).map((g) => g.stories[0]!).find((s) => s.chartKind === "solarSystem");
    expect(solar.length).toBeGreaterThan(0);
    if (led) expect(led.id).toBe("space-solar");
    expect(pictureThemeFits({ chartKind: "solarSystem", kind: "spacex", category: "Space" })).toBe(true);
  });

  it("never features a weak picture story", () => {
    const groups = page().map((g) => ({
      ...g,
      stories: g.stories.map((s) => (isPictureChartKind(s.chartKind) ? { ...s, quality: PICTURE_MIN_QUALITY - 1, score: 40 } : s)),
    }));
    const out = weavePictureCharts(groups, "2026-12-21");
    expect(out.slice(0, 36).some((g) => isPictureChartKind(g.stories[0]!.chartKind))).toBe(false);
  });

  it("only features pictures with enough shape", () => {
    const base = story("p", "s", "pebbleCairn", 80);
    expect(pictureWorthFeaturing(base)).toBe(true);
    // Two stones, or one category holding most of the total, is a weak opener.
    const few = { ...base, sample: { ...base.sample, rows: SAMPLE_ROWS.slice(0, 3) } };
    expect(pictureWorthFeaturing(few)).toBe(false);
    const skew = { ...base, sample: { ...base.sample, rows: SAMPLE_ROWS.map((r, i) => (i === 0 ? [r[0], 1000, r[2]] : r)) } };
    expect(pictureWorthFeaturing(skew)).toBe(false);
    // A near-perfect line of stars, with no groups, makes a dull sky.
    const line = Array.from({ length: 30 }, (_, i) => [i, i * 2 + (i % 2) * 0.1, "g"]);
    const sky = { ...story("c", "s", "constellation", 80), chart: { id: "c", kind: "constellation", xField: "x", yField: "y", colorField: null } };
    expect(pictureWorthFeaturing({ ...sky, sample: { ...base.sample, rows: line } } as never)).toBe(false);
    const cloud = Array.from({ length: 30 }, (_, i) => [i, (i * 37) % 23, "g"]);
    expect(pictureWorthFeaturing({ ...sky, sample: { ...base.sample, rows: cloud } } as never)).toBe(true);
  });

  it("leaves short pages alone", () => {
    const few = page().slice(0, 4);
    expect(weavePictureCharts(few, "2026-12-21")).toBe(few);
  });
});

function mk(columns: string[], types: string[], rows: unknown[][]): [QueryResult, ColumnInfo[]] {
  const sample = { columns, types, rows, total_rows: rows.length } as QueryResult;
  const stats = columns.map((name, i) => {
    const num = /DOUBLE|INT/.test(types[i]!);
    const vals = rows.map((r) => r[i]);
    return {
      name,
      data_type: types[i]!,
      null_count: 0,
      distinct_count: new Set(vals).size,
      min_value: num ? String(Math.min(...vals.map(Number))) : null,
      max_value: num ? String(Math.max(...vals.map(Number))) : null,
    };
  });
  return [sample, stats];
}
const R = (i: number, k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;

describe("Picture charts quick jump", () => {
  it("covers every art and blob kind with fitting, decent stories", () => {
    const [sample, stats] = mk(
      ["city", "region", "country", "ts", "temperature", "humidity", "wind_speed", "population"],
      ["VARCHAR", "VARCHAR", "VARCHAR", "TIMESTAMP", "DOUBLE", "DOUBLE", "DOUBLE", "BIGINT"],
      Array.from({ length: 300 }, (_, i) => [
        `City ${i % 12}`,
        `Region ${i % 3}`,
        ["USA", "CAN", "GBR", "FRA", "DEU", "JPN"][i % 6],
        new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 12))).toISOString(),
        12 + (i % 12) + R(i, 3) * 6 + i * 0.02,
        20 + R(i, 4) * 70,
        1 + R(i, 6) * 20,
        Math.round(1000 + R(i, 8) * 90000),
      ]),
    );
    const stories = buildDiscoverStories("meteo", stats, sample, enumerateDiscoverCharts(stats, [], "meteo", sample), 400);
    const picture = stories.filter((s) => matchesDiscoverQuickJump(s, "picture"));
    const kinds = new Set(picture.map((s) => s.chartKind));
    for (const k of [...ART_CHART_KINDS, ...BLOB_CHART_KINDS]) expect(kinds.has(k), k).toBe(true);
    expect(picture.every((s) => isPictureChartKind(s.chartKind))).toBe(true);
    // Filtered to pictures, every card leads with one.
    expect(groupDiscoverStories(picture).every((g) => isPictureChartKind(g.stories[0]!.chartKind))).toBe(true);
    const featurable = picture.filter((s) => (s.quality ?? s.score) >= PICTURE_MIN_QUALITY);
    expect(new Set(featurable.map((s) => s.chartKind)).size).toBeGreaterThanOrEqual(12);
  });
});
