// QA (discover lane): a partial refresh must not drop cross-feed (metric) charts it cannot rebuild.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDiscoverStoryCache,
  retainDiscoverFeed,
  scanDiscoverStories,
  stopDiscoverProbes,
  getDiscoverStoryCache,
  setDiscoverStoryCache,
  refreshDiscoverStories,
} from "../discoverStories";
import {
  sourceSnapshot,
  sourceStart,
  sourceStatus,
  sourceStop,
} from "../tauri";
import type { SourceKind } from "../sourceRegistry";
import { SOURCE_EXPLORE_ROWS } from "../sourceRegistry";

vi.mock("../tauri", async (original) => ({
  ...(await original<typeof import("../tauri")>()),
  ALL_SOURCE_KINDS: ["usgs", "meteo", "crypto"],
  sourceStart: vi.fn(async () => {}),
  sourceStop: vi.fn(async () => {}),
  sourceStatus: vi.fn(async () => ({ running: false, buffer_rows: 2 })),
  sourceSnapshot: vi.fn(async () => ({
    stats: [],
    sample: {
      columns: ["x", "y"],
      types: ["DOUBLE", "DOUBLE"],
      rows: [
        [1, 2],
        [2, 3],
      ],
      total_rows: 2,
    },
  })),
}));
const health = vi.hoisted(() => ({ current: {} as Record<string, { state: "ok" | "degraded" | "resting" | "unknown" }> }));
vi.mock("../sourceHealth", async (original) => ({
  ...(await original<typeof import("../sourceHealth")>()),
  loadFeedHealth: vi.fn(async () => health.current),
}));
vi.mock("../recommendations", () => ({
  recommendSourceStory: (kind: string) => ({
    charts: Array.from({ length: 40 }, (_, i) => ({
      id: `${kind}-${i}`,
      kind: "bar",
      title: `${kind} ${i}`,
      subtitle: "",
      score: 90,
      spec: {},
      xField: "x",
      yField: "y",
      colorField: null,
      topN: i + 1,
    })),
  }),
}));
vi.mock("../discoverHooks", () => ({
  discoverHookFor: (kind: string) => ({
    hook: kind,
    blurb: "",
    score: kind === "usgs" ? 99 : 80,
    category: kind,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  health.current = {};
  clearDiscoverStoryCache();
  vi.mocked(sourceStart).mockImplementation(async () => {});
  vi.mocked(sourceStatus).mockResolvedValue({
    running: false,
    buffer_rows: 2,
    total_events: 2,
    events_per_sec: 0,
    started_at: null,
    uptime_secs: 0,
  });
});
afterEach(async () => {
  await stopDiscoverProbes();
});

describe("partial discover refresh", () => {
  it("keeps a saved cross-feed chart when only one of its member feeds refreshes", async () => {
    const initial = await scanDiscoverStories({ includeWiki: false, commitCache: false });
    const donor = initial.find((story) => story.kind === "usgs")!;
    const metric = {
      ...donor,
      id: "discover-metric-test",
      metricSourceKinds: ["usgs", "meteo"] as SourceKind[],
      streamPath: "metric://discover-metric-test",
      headline: true,
    };
    const gallery = [...initial, metric];
    vi.mocked(sourceStatus).mockResolvedValue({
      running: true,
      buffer_rows: 2,
      total_events: 2,
      events_per_sec: 0,
      started_at: null,
      uptime_secs: 0,
      last_success_at: Date.now() + 1000,
    });
    const updated = await refreshDiscoverStories(gallery, ["usgs"]);
    expect(updated).not.toBe(gallery);
    expect(updated.filter((story) => story.id === "discover-metric-test")).toHaveLength(1);
    expect(updated.find((story) => story.id === "discover-metric-test")).toBe(metric);
  });
});
