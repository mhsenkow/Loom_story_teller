import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildStageChromeLayout,
  computeStageLayout,
} from "@/components/chartView/stageLayout";
import {
  CATEGORIES_SORTABLE_KINDS,
  CHART_EXTRA_SPECS,
  TRAIL_ENTITY_KINDS,
  getChartExtraSpecs,
  patchForChartExtraValue,
  readChartExtraValue,
  zChannelInfo,
} from "@/components/detail/chartPanel/chartExtraSpecs";
import { chartCapabilities } from "@/lib/chartSupport";
import { FOOTNOTE_BAND_PX } from "@/lib/chartLayout";
import { MIN_WRAPPED_TITLE_HEIGHT } from "@/lib/chartLooks";
import {
  resetTransientChartState,
  resetTransientSocialState,
  useLoomStore,
} from "@/lib/store/index";
import { resetTransientChartState as resetChartFromSlice } from "@/lib/store/chartSlice";
import { resetTransientSocialState as resetSocialFromSlice } from "@/lib/store/socialSlice";
import type { ChartRecommendation } from "@/lib/recommendations";

function makeRec(overrides: Partial<ChartRecommendation> = {}): ChartRecommendation {
  return {
    id: "rec-test",
    title: "Test chart",
    subtitle: "Test subtitle",
    kind: "bar",
    xField: "category",
    yField: "value",
    colorField: null,
    score: 1,
    spec: {},
    ...overrides,
  };
}

describe("5.12 CSS modularization", () => {
  it("keeps globals.css lean and imports split modules in cascade order in layout.tsx", () => {
    const layout = readFileSync(new URL("../../app/layout.tsx", import.meta.url), "utf8");
    const globals = readFileSync(new URL("../../styles/globals.css", import.meta.url), "utf8");
    const discover = readFileSync(new URL("../../styles/discover.css", import.meta.url), "utf8");
    const library = readFileSync(new URL("../../styles/library.css", import.meta.url), "utf8");
    const social = readFileSync(new URL("../../styles/social.css", import.meta.url), "utf8");
    const analysis = readFileSync(new URL("../../styles/analysis.css", import.meta.url), "utf8");

    expect(globals.split("\n").length).toBeLessThan(2000);
    expect(discover).toContain(".discover-landing");
    expect(library).toContain(".library-nav");
    expect(social).toContain(".social-votes");
    expect(analysis).toContain(".loom-analysis-panel");

    const order = [
      'import "@/styles/fonts.css"',
      'import "@/styles/discover.css"',
      'import "@/styles/library.css"',
      'import "@/styles/globals.css"',
      'import "@/styles/social.css"',
      'import "@/styles/analysis.css"',
    ].map((stmt) => layout.indexOf(stmt));
    expect(order.every((idx) => idx >= 0)).toBe(true);
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]!);
    }
  });
});

describe("5.14 CHART_EXTRA_SPECS", () => {
  it("exposes unique data-driven specs mapped to valid capabilities", () => {
    const ids = CHART_EXTRA_SPECS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const spec of CHART_EXTRA_SPECS) {
      expect(spec.options.length).toBeGreaterThanOrEqual(2);
      expect(spec.options.some((o) => o.value === spec.defaultValue)).toBe(true);
    }
  });

  it("filters specs by chart capabilities and placement", () => {
    const pyramidPrimary = getChartExtraSpecs(chartCapabilities("pyramid"), "primary");
    expect(pyramidPrimary.map((s) => s.id)).toEqual(["deltaDisplay", "pyramidScaleMode"]);

    const cloudSeries = getChartExtraSpecs(chartCapabilities("wordCloud"), "seriesTools");
    expect(cloudSeries.map((s) => s.id)).toEqual(["wordCloudMode"]);

    const bumpSeries = getChartExtraSpecs(chartCapabilities("bump"), "seriesTools");
    expect(bumpSeries.map((s) => s.id)).toEqual(["bumpMode"]);

    expect(getChartExtraSpecs(chartCapabilities("bar"), "primary")).toEqual([]);
  });

  it("reads default values and persists null when nullOnDefault is set", () => {
    const wordSpec = CHART_EXTRA_SPECS.find((s) => s.id === "wordCloudMode")!;
    const bumpSpec = CHART_EXTRA_SPECS.find((s) => s.id === "bumpMode")!;

    expect(readChartExtraValue(makeRec({ kind: "wordCloud" }), wordSpec)).toBe("cloud");
    expect(readChartExtraValue(makeRec({ kind: "wordCloud", wordCloudMode: "grid" }), wordSpec)).toBe("grid");
    expect(patchForChartExtraValue(wordSpec, "cloud")).toEqual({ wordCloudMode: null });
    expect(patchForChartExtraValue(wordSpec, "compare")).toEqual({ wordCloudMode: "compare" });
    expect(patchForChartExtraValue(bumpSpec, "rank")).toEqual({ bumpMode: "rank" });
    expect(patchForChartExtraValue(bumpSpec, "delta")).toEqual({ bumpMode: "delta" });
  });

  it("provides kind metadata helpers", () => {
    expect(CATEGORIES_SORTABLE_KINDS.has("bar")).toBe(true);
    expect(CATEGORIES_SORTABLE_KINDS.has("scatter")).toBe(false);
    expect(TRAIL_ENTITY_KINDS.has("globeTrail")).toBe(true);
    expect(TRAIL_ENTITY_KINDS.has("arcMap")).toBe(true);
    expect(zChannelInfo("scatter3d", true)).toContain("cube axis");
    expect(zChannelInfo("quakeTerrain", false)).toContain("isometric floor");
    expect(zChannelInfo("scatter3d", false)).toContain("3D scatter");
  });
});

describe("5.15 stageLayout helpers", () => {
  it("carves footer band height when info band is active in footer mode", () => {
    const footerLayout = computeStageLayout({
      kind: "bar",
      width: 800,
      heightFull: 500,
      hasInfoBand: true,
      chromeInfoBand: "footer",
      opts: {},
      visualOverrides: {},
      isCompact: false,
    });
    expect(footerLayout.footBand).toBe(FOOTNOTE_BAND_PX);
    expect(footerLayout.height).toBe(500 - FOOTNOTE_BAND_PX);
    expect(footerLayout.padArgs.sourceFootnote).toBe(false);

    const headerLayout = computeStageLayout({
      kind: "bar",
      width: 800,
      heightFull: 500,
      hasInfoBand: true,
      chromeInfoBand: "header",
      opts: {},
      visualOverrides: {},
      isCompact: false,
    });
    expect(headerLayout.footBand).toBe(0);
    expect(headerLayout.height).toBe(500);
    expect(headerLayout.padArgs.sourceFootnote).toBe(true);
  });

  it("skips title wrap measurement below MIN_WRAPPED_TITLE_HEIGHT and applies extra pad above it", () => {
    const shortLayout = computeStageLayout({
      kind: "line",
      width: 600,
      heightFull: MIN_WRAPPED_TITLE_HEIGHT - 10,
      hasInfoBand: false,
      opts: {},
      visualOverrides: {},
      isCompact: false,
      measureTitleWrapPx: () => 40,
    });
    expect(shortLayout.titleWrapPx).toBe(0);

    const tallLayout = computeStageLayout({
      kind: "line",
      width: 600,
      heightFull: MIN_WRAPPED_TITLE_HEIGHT + 200,
      hasInfoBand: false,
      opts: {},
      visualOverrides: {},
      isCompact: false,
      measureTitleWrapPx: () => 28,
    });
    expect(tallLayout.titleWrapPx).toBe(28);
    expect(tallLayout.pad).toBeGreaterThanOrEqual(tallLayout.basePadPx);
  });

  it("computes chrome layout preferring renderer scaleRect when not faceted", () => {
    const chrome = buildStageChromeLayout({
      width: 800,
      height: 500,
      pad: 40,
      scaleRect: { left: 60, top: 50, right: 760, bottom: 440 },
      useFacets: false,
      visualOverrides: {},
      legendRect: { x: 640, y: 12, w: 120, h: 28 },
    });
    expect(chrome.plot).toEqual({ x: 60, y: 50, w: 700, h: 390 });
    expect(chrome.legend).toEqual({ x: 640, y: 12, w: 120, h: 28 });
    expect(chrome.xAxis).toEqual({ x: 40, y: 460, w: 720, h: 40 });
    expect(chrome.yAxis).toEqual({ x: 0, y: 40, w: 40, h: 420 });

    const facetedChrome = buildStageChromeLayout({
      width: 800,
      height: 500,
      pad: 40,
      scaleRect: { left: 60, top: 50, right: 760, bottom: 440 },
      useFacets: true,
      visualOverrides: {},
      legendRect: null,
    });
    expect(facetedChrome.plot).toEqual({ x: 40, y: 40, w: 720, h: 420 });
    expect(facetedChrome.legend).toBeNull();
  });
});

describe("5.16 store slice wiring and transient resets", () => {
  it("re-exports transient reset helpers from store index and slices", () => {
    expect(resetTransientChartState).toBe(resetChartFromSlice);
    expect(resetTransientSocialState).toBe(resetSocialFromSlice);
    expect(() => resetTransientChartState()).not.toThrow();
    expect(() => resetTransientSocialState()).not.toThrow();
    expect(typeof useLoomStore.getState().setActiveChart).toBe("function");
    expect(typeof useLoomStore.getState().loadSocialSummary).toBe("function");
  });
});
