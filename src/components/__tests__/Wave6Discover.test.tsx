import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Onboarding } from "../Onboarding";
import { DiscoverStoryCard } from "../DiscoverStoryCard";
import { useLoomStore } from "@/lib/store";
import {
  clearDiscoverStoryCache,
  setDiscoverStoryCache,
  type DiscoverStory,
} from "@/lib/discoverStories";
import {
  discoverFreshnessBadge,
  matchesDiscoverQuickJump,
  pickSurpriseStory,
} from "@/lib/discoverPresentation";
import {
  geometryCentroidLonLat,
  nwsAlertCentroid,
  nwsSeverityAreaFallback,
} from "@/lib/sourceParsers";
import {
  isEntityRowMatch,
  resolveDiscoverEntityHover,
} from "@/lib/discoverEntityHover";
import { recommendSourceStory } from "@/lib/recommendations";
import { SOURCE_BY_KIND } from "@/lib/sourceRegistry";

vi.mock("../ChartCard", () => ({
  ChartCard: () => <div aria-hidden="true">Preview</div>,
}));
vi.mock("@/lib/persist", async (original) => ({
  ...(await original<typeof import("@/lib/persist")>()),
  getLastSession: () => null,
}));
vi.mock("@/lib/discoverStories", async (original) => ({
  ...(await original<typeof import("@/lib/discoverStories")>()),
  scanDiscoverStories: vi.fn(async () => []),
  refreshDiscoverStories: vi.fn(async (stories) => stories),
}));
vi.mock("@/lib/tauri", async (original) => ({
  ...(await original<typeof import("@/lib/tauri")>()),
  sourceStatus: vi.fn(async () => ({ running: true, buffer_rows: 2 })),
  sourceStart: vi.fn(async () => {}),
  sourceStop: vi.fn(async () => {}),
  sourceSnapshot: vi.fn(),
}));

function makeStory(overrides: Partial<DiscoverStory> = {}): DiscoverStory {
  const id = overrides.id ?? "s-default";
  return {
    capturedAt: Date.now(),
    id,
    kind: "usgs",
    streamPath: "stream://usgs",
    fileName: "USGS Quakes",
    hook: "M5.4 quake near Japan",
    blurb: "Recent seismic activity",
    category: "Earth",
    chartKind: "geoPoints",
    score: 90,
    chart: {
      id: `c-${id}`,
      kind: "geoPoints",
      title: "Quakes map",
      subtitle: "",
      spec: {},
      score: 90,
      xField: "longitude",
      yField: "latitude",
      colorField: null,
      tooltipKeyField: "place",
    },
    sample: {
      columns: ["place", "longitude", "latitude", "magnitude"],
      types: ["VARCHAR", "DOUBLE", "DOUBLE", "DOUBLE"],
      rows: [
        ["Tokyo", 139.7, 35.7, 5.4],
        ["Osaka", 135.5, 34.7, 4.1],
      ],
      total_rows: 2,
    },
    stats: [
      { name: "place", data_type: "VARCHAR", null_count: 0, distinct_count: 2, min_value: "Osaka", max_value: "Tokyo" },
      { name: "longitude", data_type: "DOUBLE", null_count: 0, distinct_count: 2, min_value: "135.5", max_value: "139.7" },
      { name: "latitude", data_type: "DOUBLE", null_count: 0, distinct_count: 2, min_value: "34.7", max_value: "35.7" },
      { name: "magnitude", data_type: "DOUBLE", null_count: 0, distinct_count: 2, min_value: "4.1", max_value: "5.4" },
    ],
    ...overrides,
  };
}

const fixtures: DiscoverStory[] = [
  makeStory({
    id: "quake-map",
    kind: "usgs",
    streamPath: "stream://usgs",
    fileName: "USGS Quakes",
    hook: "Major quakes in the Pacific",
    category: "Earth",
    chartKind: "geoPoints",
    score: 95,
    chart: {
      id: "c-quake-map",
      kind: "geoPoints",
      title: "Quakes map",
      subtitle: "",
      spec: {},
      score: 95,
      xField: "longitude",
      yField: "latitude",
      colorField: null,
    },
  }),
  makeStory({
    id: "debt-line",
    kind: "debt",
    streamPath: "stream://debt",
    fileName: "US Debt",
    hook: "National debt climb",
    category: "Economy",
    chartKind: "line",
    score: 92,
    chart: {
      id: "c-debt-line",
      kind: "line",
      title: "Debt over time",
      subtitle: "",
      spec: {},
      score: 92,
      xField: "record_date",
      yField: "total_debt",
      colorField: null,
    },
  }),
  makeStory({
    id: "carbon-daily",
    kind: "ukcarbon",
    streamPath: "stream://ukcarbon",
    fileName: "UK Grid Carbon",
    hook: "Carbon intensity today",
    category: "Energy",
    chartKind: "area",
    score: 88,
    chart: {
      id: "c-carbon-daily",
      kind: "area",
      title: "Carbon",
      subtitle: "",
      spec: {},
      score: 88,
      xField: "ts",
      yField: "forecast",
      colorField: null,
    },
  }),
  makeStory({
    id: "flights-3d",
    kind: "opensky",
    streamPath: "stream://opensky",
    fileName: "OpenSky Flights",
    hook: "Flights in 3D airspace",
    category: "Space",
    chartKind: "scatter3d",
    score: 85,
    chart: {
      id: "c-flights-3d",
      kind: "scatter3d",
      title: "3D flights",
      subtitle: "",
      spec: {},
      score: 85,
      xField: "longitude",
      yField: "latitude",
      colorField: null,
      zField: "baro_altitude",
    },
  }),
];

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  useLoomStore.setState({
    whatsNewOpen: false,
    selectedFile: null,
    chartRecs: [],
    activeChart: null,
    discoverReturnPath: null,
    sidebarOpen: false,
    dataRegionOpen: false,
    dataSourcesExpanded: false,
  });
  setDiscoverStoryCache(fixtures);
});

afterEach(() => {
  cleanup();
  clearDiscoverStoryCache();
});

describe("Wave 6 Discover modal UX", () => {
  it("keeps exactly one searchbox and filters immediately via quick-jump pills", async () => {
    render(<Onboarding />);
    await screen.findByRole("button", { name: "Open chart: Major quakes in the Pacific" });

    expect(screen.getAllByRole("searchbox")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Economy" }));
    expect(screen.getByRole("button", { name: "Open chart: National debt climb" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open chart: Major quakes in the Pacific" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Maps" }));
    expect(screen.getByRole("button", { name: "Open chart: Major quakes in the Pacific" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open chart: National debt climb" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "3D & Cubes" }));
    expect(screen.getByRole("button", { name: "Open chart: Flights in 3D airspace" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open chart: Major quakes in the Pacific" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Climate & Energy" }));
    expect(screen.getByRole("button", { name: "Open chart: Carbon intensity today" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("provides quick search suggestion pills beside search and in the 0-results state", async () => {
    render(<Onboarding />);
    const search = await screen.findByRole("searchbox");

    // Beside search bar while empty
    fireEvent.click(screen.getByRole("button", { name: "debt" }));
    expect(search).toHaveValue("debt");
    expect(screen.getByRole("button", { name: "Open chart: National debt climb" })).toBeInTheDocument();

    // Force zero results and recover with a suggestion pill
    fireEvent.change(search, { target: { value: "zzzz-no-match" } });
    expect(screen.getByText("No stories match yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "carbon" }));
    expect(search).toHaveValue("carbon");
    expect(screen.getByRole("button", { name: "Open chart: Carbon intensity today" })).toBeInTheDocument();
  });

  it("focuses the searchbox on '/' outside inputs and ignores '/' inside inputs", async () => {
    render(<Onboarding />);
    const search = await screen.findByRole("searchbox");
    expect(document.activeElement).not.toBe(search);

    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(search);

    // Inside an input/select, '/' should not hijack focus
    const select = screen.getByRole("combobox", { name: "Topic" });
    select.focus();
    fireEvent.keyDown(select, { key: "/" });
    expect(document.activeElement).toBe(select);
  });

  it("opens a high-scoring unseen story from the header Surprise me button", async () => {
    render(<Onboarding />);
    const surprise = await screen.findByRole("button", { name: /Surprise me/i });
    fireEvent.click(surprise);
    await waitFor(() => expect(useLoomStore.getState().activeChart).not.toBeNull());
    expect(useLoomStore.getState().viewMode).toBe("chart");
  });

  it("opens Data & sources from the header Open file pill and dismisses Discover", async () => {
    render(<Onboarding />);
    const openFile = await screen.findByRole("button", { name: /Open file/i });
    fireEvent.click(openFile);
    expect(screen.queryByRole("searchbox")).toBeNull();
    const state = useLoomStore.getState();
    expect(state.sidebarOpen).toBe(true);
    expect(state.dataRegionOpen).toBe(true);
    expect(state.dataSourcesExpanded).toBe(true);
  });

  it("renders freshness pill, chart-kind badge, and evidence stat readout on DiscoverStoryCard", () => {
    const story = fixtures[0]!;
    render(
      <DiscoverStoryCard
        story={story}
        onOpen={() => {}}
        onInspect={() => {}}
      />,
    );
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText("Map points")).toBeInTheDocument();
    expect(screen.getByLabelText("Evidence summary")).toHaveTextContent("2 rows");
  });
});

describe("Wave 6 Discover & PASS IV helpers", () => {
  it("classifies freshness badges consistently", () => {
    expect(discoverFreshnessBadge(fixtures[0]!)).toEqual({ tier: "live", label: "Live" });
    expect(discoverFreshnessBadge(makeStory({ kind: "asteroids" }))).toEqual({
      tier: "daily",
      label: "Daily",
    });
    expect(discoverFreshnessBadge(fixtures[1]!)).toEqual({ tier: "archive", label: "Archive" });
  });

  it("matches quick-jump filters accurately", () => {
    expect(matchesDiscoverQuickJump(fixtures[0]!, "maps")).toBe(true);
    expect(matchesDiscoverQuickJump(fixtures[1]!, "economy")).toBe(true);
    expect(matchesDiscoverQuickJump(fixtures[2]!, "climate")).toBe(true);
    expect(matchesDiscoverQuickJump(fixtures[3]!, "3d")).toBe(true);
    expect(matchesDiscoverQuickJump(fixtures[1]!, "3d")).toBe(false);
  });

  it("picks an unseen high-scoring story via pickSurpriseStory", () => {
    const pool = [
      ...fixtures,
      makeStory({ id: "extra-1", score: 91 }),
      makeStory({ id: "extra-2", score: 90 }),
    ];
    const seen = new Set<string>([pool[1]!.id]);
    const pick = pickSurpriseStory(pool, seen, () => 0);
    expect(pick).not.toBeNull();
    expect(pick?.id).not.toBe(pool[0]!.id);
    expect(pick?.id).not.toBe(pool[1]!.id);
  });

  it("computes NWS polygon centroids and severity×area fallback", () => {
    expect(
      geometryCentroidLonLat({
        type: "Polygon",
        coordinates: [
          [
            [-100, 40],
            [-98, 40],
            [-98, 42],
            [-100, 42],
            [-100, 40],
          ],
        ],
      }),
    ).toEqual([-99, 41]);

    expect(
      nwsAlertCentroid({
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [10, 20],
                [20, 20],
                [20, 30],
                [10, 30],
                [10, 20],
              ],
            ],
          ],
        },
      }),
    ).toEqual([15, 25]);
    expect(nwsAlertCentroid({ geometry: null })).toBeNull();

    const buckets = nwsSeverityAreaFallback(
      [
        ["Wayne, MI; Oakland, MI", "Severe"],
        ["Wayne, MI", "Severe"],
        ["Cook, IL", "Moderate"],
      ],
      ["area_desc", "severity"],
    );
    expect(buckets[0]).toEqual({ area: "Wayne, MI", severity: "Severe", count: 2 });
    expect(buckets[1]).toEqual({ area: "Cook, IL", severity: "Moderate", count: 1 });
  });

  it("includes EONET trail recipes and NWS severity×area fallback recipe", () => {
    const colsFor = (kind: "eonet" | "nws") =>
      SOURCE_BY_KIND[kind].columns.map((name, i) => ({
        name,
        data_type: SOURCE_BY_KIND[kind].types[i]!,
        null_count: 0,
        distinct_count: 4,
        min_value: null,
        max_value: null,
      }));
    const eonet = recommendSourceStory("eonet", colsFor("eonet"), null);
    expect(
      eonet.charts.some(
        (r) => r.kind === "trailRibbon" && r.trailId === "id" && r.timeField === "ts",
      ),
    ).toBe(true);
    expect(
      eonet.charts.some(
        (r) => r.kind === "globeTrail" && r.trailId === "id" && r.timeField === "ts",
      ),
    ).toBe(true);

    const nws = recommendSourceStory("nws", colsFor("nws"), null);
    expect(
      nws.charts.some(
        (r) => r.kind === "bar" && r.xField === "area_desc" && r.colorField === "severity",
      ),
    ).toBe(true);
  });

  it("resolves Discover entity hover matches for ChartStage", () => {
    const rec = makeStory().chart;
    const cols = ["place", "magnitude"];
    const rows = [
      ["Tokyo", 5.4],
      ["Osaka", 4.1],
      ["Tokyo", 4.8],
    ];
    const hover = resolveDiscoverEntityHover(rec, cols, rows, 0);
    expect(hover).toEqual({
      field: "place",
      fieldIdx: 0,
      value: "Tokyo",
      matchCount: 2,
      totalCount: 3,
      matchingIndices: [0, 2],
    });
    expect(isEntityRowMatch(hover!.fieldIdx, hover!.value, rows[0]!)).toBe(true);
    expect(isEntityRowMatch(hover!.fieldIdx, hover!.value, rows[1]!)).toBe(false);
    expect(resolveDiscoverEntityHover(rec, cols, rows, null)).toBeNull();
  });
});
