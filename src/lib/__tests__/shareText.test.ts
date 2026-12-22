import { describe, expect, it } from "vitest";
import type { ChartRecommendation } from "../recommendations";
import type { QueryResult } from "../queryTypes";
import type { HitTarget } from "../chartTooltip";
import {
  buildShareAltText,
  buildShareAltTextShort,
  buildShareCaption,
  buildShareInsight,
  buildStoryPayload,
  cleanSourceLabel,
  graphemeLength,
  postLengths,
  shareDescription,
  shareEmbedHtml,
  shareMarkdown,
  shareTopValues,
  SHARE_ALT_SHORT_MAX,
  stripHashtags,
  xWeightedLength,
} from "../shareText";

/** The chart from the LinkedIn screenshot that started this. */
const slime: ChartRecommendation = {
  id: "slime-1",
  kind: "slimeMold",
  title: "primary_type ↔ arrest slime network",
  subtitle: "thicker veins carry more — bigger nodes gather more",
  score: 1,
  spec: {},
  xField: "primary_type",
  yField: null,
  colorField: "arrest",
} as ChartRecommendation;

function crimeSample(): QueryResult {
  const rows: (string | boolean)[][] = [];
  const counts: [string, number][] = [["THEFT", 386], ["BATTERY", 290], ["CRIMINAL DAMAGE", 180], ["ASSAULT", 150], ["NARCOTICS", 478 - 300]];
  for (const [t, n] of counts) for (let i = 0; i < n; i++) rows.push([t, i % 5 === 0]);
  return { columns: ["primary_type", "arrest"], types: ["VARCHAR", "BOOLEAN"], rows, total_rows: rows.length };
}

const file = { path: "/Users/me/data/chicago_crime_2024.csv", name: "chicago_crime_2024.csv", extension: "csv", row_count: 1184, size_bytes: 1000 };

describe("trigger chart (Chicago crime slime network)", () => {
  const sample = crimeSample();
  const insight = buildShareInsight(slime, { sample });
  const sourceLabel = cleanSourceLabel(file);
  const caption = buildShareCaption({ insight, title: slime.title, sourceLabel });

  it("computes a truthful top-value insight", () => {
    expect(insight).toBe("THEFT leads at 386 (33%)");
    expect(insight.length).toBeLessThanOrEqual(70);
  });

  it("uses a clean source label, not the file name", () => {
    expect(sourceLabel).toBe("Chicago crime 2024");
  });

  it("caption has insight, title, source — no recommender arrows or encoding notes", () => {
    expect(caption).not.toMatch(/→|Blob area|thicker veins/);
    expect(caption.split("\n")).toEqual([
      "THEFT leads at 386 (33%).",
      "Primary type ↔ arrest slime network",
      "Source: Chicago crime 2024",
    ]);
  });

  it("adds #dataviz and a topic tag only when asked", () => {
    const tagged = buildShareCaption({ insight, title: slime.title, sourceLabel, hashtags: true });
    expect(tagged.split("\n").at(-1)).toBe("#dataviz #ChicagoCrime");
    expect(stripHashtags(tagged)).toBe(caption);
  });

  it("alt text names kind, fields, top three values and source", () => {
    const alt = buildShareAltText(slime, null, { title: slime.title, sourceLabel, sample });
    expect(alt).toContain("Slime");
    expect(alt).toContain("primary type");
    expect(alt).toContain("THEFT 386 (33%), BATTERY 290 (24%), CRIMINAL DAMAGE 180 (15%)");
    expect(alt).toContain("Source: Chicago crime 2024.");
    expect(alt.length).toBeLessThanOrEqual(1000);
  });

  it("story payload trims description and writes a dated footnote", () => {
    const story = buildStoryPayload({
      chart: slime,
      title: slime.title,
      insight,
      caption: buildShareCaption({ insight, title: slime.title, sourceLabel, hashtags: true }),
      sourceLabel,
      sample,
      capturedAt: "2026-12-21T10:00:00Z",
      openUrl: "https://loom.ibm.io/#chart=abc",
    });
    expect(story.description).toBe("THEFT leads at 386 (33%). Primary type ↔ arrest slime network. Source: Chicago crime 2024");
    expect(story.description).not.toContain("#");
    expect(story.footnote).toBe("Data: Chicago crime 2024 · 21 Dec 2026");
    expect(story.capturedAt).toBe("2026-12-21T10:00:00.000Z");
    expect(story.alt!.length).toBeLessThanOrEqual(SHARE_ALT_SHORT_MAX);
    expect(story.alt).toContain("THEFT");
    expect(story.subtitle).toBe(insight);
    expect(story.title).toBe("Primary type ↔ arrest slime network");
  });
});

describe("insight", () => {
  it("prefers the paint-time reading headline", () => {
    const bar = { ...slime, kind: "bar", yField: "total", colorField: null } as ChartRecommendation;
    const hits = [
      { shape: "rect", x: 0, y: 0, w: 1, h: 1, match: [], reading: { label: "North", value: 120, measure: "total" } },
      { shape: "rect", x: 0, y: 0, w: 1, h: 1, match: [], reading: { label: "South", value: 80, measure: "total" } },
    ] as HitTarget[];
    expect(buildShareInsight(bar, { hits })).toBe("North is highest at 120");
  });

  it("labels sampled counts as a share of the sample", () => {
    const sample = { ...crimeSample(), total_rows: 250_000 };
    expect(buildShareInsight(slime, { sample })).toBe("THEFT leads with 33% of 1,184 sampled rows");
    expect(shareTopValues(slime, sample)?.sampled).toBe(true);
  });

  it("is empty when nothing can be said truthfully", () => {
    expect(buildShareInsight(slime, { sample: null })).toBe("");
  });
});

describe("source label", () => {
  it("prefers the live feed name", () => {
    expect(cleanSourceLabel({ ...file, path: "stream://chicago_crime", name: "chicago_crime" })).toBe("Chicago Crime");
  });
  it("cleans plain strings", () => {
    expect(cleanSourceLabel("C:\\data\\world-bank_gdp.parquet")).toBe("World bank gdp");
    expect(cleanSourceLabel("sales 2020-2024.csv")).toBe("Sales 2020-2024");
  });
});

describe("lengths", () => {
  it("X weights every URL as 23 and emoji as 2", () => {
    expect(xWeightedLength("hi https://loom.ibm.io/s/abcdefghijklmnopqrstuvwxyz")).toBe(3 + 23);
    expect(xWeightedLength("📊")).toBe(2);
    expect(xWeightedLength("👩‍👩‍👧")).toBe(2);
  });
  it("Bluesky counts graphemes", () => {
    expect(graphemeLength("👩‍👩‍👧é")).toBe(2);
    expect(graphemeLength("abc")).toBe(3);
  });
  it("uses a placeholder link before publishing and flags shortened links", () => {
    const before = postLengths("Hello", null);
    const x = before.find((p) => p.network === "X")!;
    expect(x.used).toBe(5 + 2 + 23);
    expect(x.shortened).toBe(true);
    const bsky = before.find((p) => p.network === "Bluesky")!;
    expect(bsky.used).toBe(5 + 2 + "https://loom.ibm.io/s/xxxxxxxxxx".length);
    expect(postLengths("x".repeat(400), null).find((p) => p.network === "X")!.over).toBe(true);
  });
});

describe("description, markdown, embed", () => {
  it("trims on a word boundary", () => {
    const d = shareDescription(`${"word ".repeat(60)}end`);
    expect(d.length).toBeLessThanOrEqual(155);
    expect(d.endsWith("word…")).toBe(true);
  });
  it("markdown is one line", () => {
    const md = shareMarkdown("Theft leads\n[Chicago]", "https://loom.ibm.io/s/a");
    expect(md).toBe("[Theft leads \\[Chicago\\]](https://loom.ibm.io/s/a)");
    expect(md).not.toContain("\n");
  });
  it("embed is a linked image, not an iframe", () => {
    const html = shareEmbedHtml("https://loom.ibm.io/s/abc", 'Bar chart "x"');
    expect(html).not.toContain("iframe");
    expect(html).toContain('src="https://loom.ibm.io/s/abc.jpg"');
    expect(html).toContain("&quot;x&quot;");
  });
  it("short alt stays under 420", () => {
    const long = { ...slime, title: "t ".repeat(400) } as ChartRecommendation;
    expect(buildShareAltTextShort(long, null, {}).length).toBeLessThanOrEqual(420);
  });
});
