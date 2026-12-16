// QA (discover lane): ranking must terminate and stay deterministic on non-finite scores.
import { describe, expect, it } from "vitest";
import { orderDiscoverStories } from "../discoverRanking";
import type { DiscoverStory } from "../discoverStories";

const story = (id: string, kind: string, score: number): DiscoverStory =>
  ({
    id,
    kind,
    chartKind: "bar",
    score,
    streamPath: `stream://${kind}`,
    fileName: kind,
    hook: id,
    blurb: "",
    category: kind,
    chart: { id, kind: "bar", xField: "x", yField: "y", title: id, subtitle: "", score: 50 },
    stats: [],
    sample: { columns: ["x", "y"], types: ["VARCHAR", "DOUBLE"], rows: [], total_rows: 0 },
  }) as unknown as DiscoverStory;

describe("orderDiscoverStories with non-finite scores", () => {
  it("returns every story when a score is NaN (no infinite refill loop)", () => {
    const pool = [story("a", "usgs", 80), story("b", "meteo", Number.NaN), story("c", "crypto", 70)];
    const out = orderDiscoverStories(pool, (s) => s.score);
    expect(out.map((s) => s.id)).toEqual(["a", "c", "b"]);
  });

  it("returns every story when all scores are NaN or -Infinity", () => {
    const pool = [story("a", "usgs", Number.NaN), story("b", "meteo", -Infinity), story("c", "crypto", Number.NaN)];
    const out = orderDiscoverStories(pool, (s) => s.score);
    expect(out).toHaveLength(3);
    expect(new Set(out.map((s) => s.id))).toEqual(new Set(["a", "b", "c"]));
  });

  it("orders deterministically regardless of input order when a NaN is present", () => {
    const a = [story("a", "usgs", 80), story("b", "meteo", Number.NaN), story("c", "crypto", 90), story("d", "hn", 60)];
    const forward = orderDiscoverStories(a, (s) => s.score).map((s) => s.id);
    const backward = orderDiscoverStories([...a].reverse(), (s) => s.score).map((s) => s.id);
    expect(forward).toEqual(backward);
    expect(forward.at(-1)).toBe("b");
  });
});
