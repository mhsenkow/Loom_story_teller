import { describe, expect, it } from "vitest";
import {
  CATEGORIES_SORTABLE_KINDS,
  CHART_EXTRA_SPECS,
  getChartExtraSpecs,
  patchForChartExtraValue,
  readChartExtraValue,
} from "@/components/detail/chartPanel/chartExtraSpecs";
import {
  chartCapabilities,
  getActiveChartTweaks,
  RESET_ALL_TWEAKS_PATCH,
} from "@/lib/chartSupport";
import { createChartRec } from "@/lib/recs/createChartRec";
import {
  CHART_COMPARE_MODES,
  resolveChartCompareMode,
  type ChartCompareMode,
  type ChartRecommendation,
} from "@/lib/recs/types";
import type { ColumnInfo } from "@/lib/queryTypes";

const sampleCols: ColumnInfo[] = [
  { name: "date", data_type: "DATE", null_count: 0, distinct_count: 24, min_value: "2024-01-01", max_value: "2025-12-01" },
  { name: "cat", data_type: "VARCHAR", null_count: 0, distinct_count: 6, min_value: null, max_value: null },
  { name: "val", data_type: "DOUBLE", null_count: 0, distinct_count: 24, min_value: "10", max_value: "500" },
  { name: "val2", data_type: "DOUBLE", null_count: 0, distinct_count: 24, min_value: "5", max_value: "400" },
];

function makeRec(overrides: Partial<ChartRecommendation> = {}): ChartRecommendation {
  return {
    id: "t",
    kind: "line",
    title: "Test",
    subtitle: "",
    score: 50,
    spec: {},
    xField: "date",
    yField: "val",
    colorField: null,
    ...overrides,
  };
}

describe("ChartCompareMode", () => {
  it("exposes all expected compare modes", () => {
    const values: ChartCompareMode[] = CHART_COMPARE_MODES.map((m) => m.value);
    expect(values).toEqual(["off", "half", "yoy", "mom", "wow"]);
  });

  it("resolves effective mode while honoring legacy comparePrevious", () => {
    expect(resolveChartCompareMode({})).toBe("off");
    expect(resolveChartCompareMode({ comparePrevious: true })).toBe("half");
    expect(resolveChartCompareMode({ compareMode: "yoy", comparePrevious: false })).toBe("yoy");
    expect(resolveChartCompareMode({ compareMode: "off", comparePrevious: true })).toBe("off");
  });

  it("threads compareMode through createChartRec and syncs comparePrevious", () => {
    const yoy = createChartRec("line", sampleCols, "date", "val", null, "t", {
      compareMode: "yoy",
    });
    expect(yoy).not.toBeNull();
    expect(yoy?.compareMode).toBe("yoy");
    expect(yoy?.comparePrevious).toBe(true);
    expect(yoy?.subtitle).toContain("YoY compare");
    expect(yoy?.id).toContain("-yoy");

    const off = createChartRec("line", sampleCols, "date", "val", null, "t", {
      compareMode: "off",
      comparePrevious: true,
    });
    expect(off?.compareMode).toBeUndefined();
    expect(off?.comparePrevious).toBeUndefined();

    const legacy = createChartRec("line", sampleCols, "date", "val", null, "t", {
      comparePrevious: true,
    });
    expect(legacy?.comparePrevious).toBe(true);
    expect(legacy?.compareMode).toBeUndefined();
    expect(legacy?.id).toContain("-prev");
  });
});

describe("CHART_EXTRA_SPECS and CATEGORIES_SORTABLE_KINDS", () => {
  it("keeps primary/seriesTools contracts intact and adds compare placement", () => {
    expect(getChartExtraSpecs(chartCapabilities("bar"), "primary")).toEqual([]);
    expect(getChartExtraSpecs(chartCapabilities("bar"), "compare").map((s) => s.id)).toEqual([
      "compareMode",
    ]);
    expect(getChartExtraSpecs(chartCapabilities("line"), "compare").map((s) => s.id)).toEqual([
      "compareMode",
    ]);
    expect(getChartExtraSpecs(chartCapabilities("line"), "seriesTools").map((s) => s.id)).toEqual([
      "rollingWindow",
      "seriesNormalize",
    ]);
    expect(getChartExtraSpecs(chartCapabilities("wordCloud"), "seriesTools").map((s) => s.id)).toEqual([
      "wordCloudMode",
    ]);
    expect(getChartExtraSpecs(chartCapabilities("bump"), "seriesTools").map((s) => s.id)).toEqual([
      "bumpMode",
    ]);
    expect(getChartExtraSpecs(chartCapabilities("scatter"), "compare")).toEqual([]);
  });

  it("reads and patches compareMode and rollingWindow cleanly", () => {
    const cmpSpec = CHART_EXTRA_SPECS.find((s) => s.id === "compareMode")!;
    expect(readChartExtraValue(makeRec(), cmpSpec)).toBe("off");
    expect(readChartExtraValue(makeRec({ comparePrevious: true }), cmpSpec)).toBe("half");
    expect(readChartExtraValue(makeRec({ compareMode: "mom" }), cmpSpec)).toBe("mom");
    expect(patchForChartExtraValue(cmpSpec, "yoy")).toEqual({
      compareMode: "yoy",
      comparePrevious: true,
    });
    expect(patchForChartExtraValue(cmpSpec, "off")).toEqual({
      compareMode: null,
      comparePrevious: false,
    });

    const rollSpec = CHART_EXTRA_SPECS.find((s) => s.id === "rollingWindow")!;
    expect(readChartExtraValue(makeRec(), rollSpec)).toBe("off");
    expect(readChartExtraValue(makeRec({ rollingWindow: 30 }), rollSpec)).toBe("30");
    expect(patchForChartExtraValue(rollSpec, "7")).toEqual({ rollingWindow: 7 });
    expect(patchForChartExtraValue(rollSpec, "off")).toEqual({ rollingWindow: null });
  });

  it("aligns CATEGORIES_SORTABLE_KINDS strictly with renderers honoring sortOrder", () => {
    for (const kind of [
      "bar",
      "lollipop",
      "pareto",
      "funnel",
      "pyramid",
      "dumbbell",
      "slope",
      "waterfall",
      "dotPlot",
      "divergingBar",
      "bullet",
      "gantt",
      "errorBars",
      "rangeBar",
      "radialBar",
      "waffle",
      "isotype",
      "isoBars",
      "rose",
      "icicle",
      "alluvial",
      "chord",
      "pie",
      "sunburst",
      "treemap",
      "forceBubble",
      "radar",
    ] as const) {
      expect(CATEGORIES_SORTABLE_KINDS.has(kind), kind).toBe(true);
    }
    for (const nonSortable of [
      "scatter",
      "line",
      "area",
      "heatmap",
      "hexbin",
      "bump",
      "wordCloud",
      "voronoiTreemap",
    ] as const) {
      expect(CATEGORIES_SORTABLE_KINDS.has(nonSortable), nonSortable).toBe(false);
    }
  });
});

describe("getActiveChartTweaks", () => {
  it("returns empty array for default chart parameters", () => {
    expect(getActiveChartTweaks(makeRec())).toEqual([]);
    expect(getActiveChartTweaks(makeRec({ kind: "bar", barStackMode: "grouped", sortOrder: "auto" }))).toEqual([]);
  });

  it("extracts readable chips with targeted reset patches", () => {
    const tweaked = makeRec({
      kind: "line",
      yScale: "log",
      topN: 10,
      groupInto: 8,
      rollingWindow: 7,
      seriesNormalize: "index100",
      compareMode: "yoy",
      comparePrevious: true,
      sortOrder: "value-desc",
      residualOverlay: true,
      anomalyHighlight: true,
      timeWindow: "30d",
    });
    const chips = getActiveChartTweaks(tweaked);
    expect(chips.map((c) => c.label)).toEqual([
      "Log Y",
      "Top 10",
      "Group 8",
      "7-pt rolling",
      "Index 100",
      "YoY",
      "Sorted desc",
      "Residuals",
      "Anomalies",
      "Window 30d",
    ]);

    const cmpChip = chips.find((c) => c.id === "compareMode")!;
    expect(cmpChip.resetPatch).toEqual({ compareMode: null, comparePrevious: false });

    const reset: ChartRecommendation = { ...tweaked, ...RESET_ALL_TWEAKS_PATCH };
    expect(getActiveChartTweaks(reset)).toEqual([]);
  });

  it("maps legacy comparePrevious boolean to Prev ½ chip", () => {
    const chips = getActiveChartTweaks(makeRec({ comparePrevious: true }));
    expect(chips).toHaveLength(1);
    expect(chips[0]?.label).toBe("Prev ½");
    expect(chips[0]?.resetPatch).toEqual({ compareMode: null, comparePrevious: false });
  });
});
