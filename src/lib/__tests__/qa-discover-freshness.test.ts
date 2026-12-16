// QA (discover lane): a feed's refresh clock follows its newest check, not whichever story is listed last.
import { describe, expect, it } from "vitest";
import { dueDiscoverKinds, planDiscoverRefresh, discoverRefreshInterval } from "../discoverFreshness";
import type { DiscoverStory } from "../discoverStories";

const story = (id: string, capturedAt: number): DiscoverStory =>
  ({ id, kind: "usgs", capturedAt, chartKind: "bar", score: 80 }) as unknown as DiscoverStory;

describe("discover refresh planning with mixed snapshot ages", () => {
  const now = Date.UTC(2026, 11, 16, 12);
  const stale = now - discoverRefreshInterval("usgs") * 10;
  const stories = [story("fresh", now - 1_000), story("saved-metric", stale)];

  it("does not mark a just-refreshed feed due because an older cross-feed card is listed last", () => {
    expect(dueDiscoverKinds(stories, ["usgs"], new Map(), now)).toEqual([]);
    expect(planDiscoverRefresh(stories, ["usgs"], ["usgs"], new Map(), now)).toEqual([]);
  });

  it("still marks the feed due when every card is stale", () => {
    const old = [story("a", stale), story("b", stale - 5)];
    expect(dueDiscoverKinds(old, ["usgs"], new Map(), now)).toEqual(["usgs"]);
    expect(planDiscoverRefresh(old, ["usgs"], ["usgs"], new Map(), now)).toEqual(["usgs"]);
  });
});
