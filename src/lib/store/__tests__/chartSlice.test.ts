// =================================================================
// chartSlice tests
// =================================================================

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { useLoomStore } from "../../store";
import type { ChartRecommendation } from "../../recommendations";

function getState() { return useLoomStore.getState(); }

const makeRec = (overrides?: Partial<ChartRecommendation>): ChartRecommendation => ({
  id: "t1", kind: "scatter", title: "Test", subtitle: "", score: 50,
  spec: { mark: "circle" }, xField: "x", yField: "y", colorField: null,
  ...overrides,
});

beforeEach(() => { getState().reset(); });
afterEach(() => vi.useRealTimers());

describe("chartSlice", () => {
  it("undo and redo keep specs, styles and bar/scatter options together", () => {
    const first = makeRec({ kind: "bar", spec: { mark: "bar" }, barStackMode: "percent" });
    getState().setActiveChart(first);
    getState().setChartVisualOverrides({ colorPalette: "viridis" });
    useLoomStore.setState({ connectScatterTrail: true, showMarginals: true });
    getState().pushChartEditUndo();
    const second = makeRec({ id: "next", spec: { mark: "point" } });
    getState().setActiveChart(second);
    getState().setChartVisualOverrides({ opacity: 0.3 });
    useLoomStore.setState({ barStackMode: "grouped", connectScatterTrail: false, showMarginals: false });
    getState().undoChartEdit();
    expect(getState()).toMatchObject({ activeChart: first, vegaSpec: first.spec, chartVisualOverrides: { colorPalette: "viridis" }, barStackMode: "percent", connectScatterTrail: true, showMarginals: true });
    getState().redoChartEdit();
    expect(getState()).toMatchObject({ activeChart: second, vegaSpec: second.spec, chartVisualOverrides: { opacity: 0.3 }, barStackMode: "grouped", connectScatterTrail: false, showMarginals: false });
  });

  it("coalesces rapid slider changes, but preserves discrete choices and later gestures", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    getState().setActiveChart(makeRec());
    getState().editChartVisualOverrides({ pointSize: 6 }, "pointSize");
    vi.advanceTimersByTime(100);
    getState().editChartVisualOverrides({ pointSize: 10 }, "pointSize");
    expect(getState().chartEditUndoStack).toHaveLength(1);
    getState().undoChartEdit();
    expect(getState().chartVisualOverrides).toEqual({});
    getState().redoChartEdit();
    expect(getState().chartVisualOverrides.pointSize).toBe(10);
    getState().editChartVisualOverrides({ showGrid: false });
    vi.advanceTimersByTime(700);
    getState().editChartVisualOverrides({ pointSize: 15 }, "pointSize");
    expect(getState().chartEditUndoStack).toHaveLength(3);
  });

  it("ignores no-op edits, drops redo on branching, and bounds history", () => {
    getState().setActiveChart(makeRec());
    getState().editChartVisualOverrides({ opacity: 0.5 });
    getState().editChartVisualOverrides({ opacity: 0.5 });
    expect(getState().chartEditUndoStack).toHaveLength(1);
    getState().undoChartEdit();
    getState().editChartVisualOverrides({ colorPalette: "viridis", colorScaleKind: "sequential" });
    expect(getState().chartEditRedoStack).toHaveLength(0);
    for (let i = 0; i < 60; i++) getState().editChartVisualOverrides({ opacity: i / 60 });
    expect(getState().chartEditUndoStack).toHaveLength(50);
  });

  it("restores annotations and title changes and clears history on a different dataset", () => {
    getState().setSelectedFile({ path: "a.csv", name: "a.csv", extension: "csv", size_bytes: 1, row_count: 1 });
    getState().setActiveChart(makeRec());
    getState().setChartTitleOverride("t1", "My title");
    getState().addChartAnnotation("t1", "A note");
    getState().undoChartEdit();
    expect(getState().chartAnnotations).toEqual({});
    expect(getState().chartTitleOverrides.t1).toBe("My title");
    getState().redoChartEdit();
    expect(getState().chartAnnotations.t1[0].text).toBe("A note");
    getState().setSelectedFile({ path: "b.csv", name: "b.csv", extension: "csv", size_bytes: 1, row_count: 1 });
    expect(getState().chartEditUndoStack).toEqual([]);
    expect(getState().chartEditRedoStack).toEqual([]);
  });

  it("saves, updates and applies named looks with undo while retaining field encodings", () => {
    getState().setActiveChart(makeRec());
    getState().setChartVisualOverrides({ colorPalette: "viridis", sourceFootnote: "full", opacity: 0.6 });
    const id = getState().saveCustomChartLook("  Favorite  ")!;
    getState().setChartVisualOverrides({ colorPalette: "plasma", opacity: 0.9 });
    getState().applyCustomChartLook(id);
    expect(getState().chartVisualOverrides).toMatchObject({ colorPalette: "viridis", sourceFootnote: "full", opacity: 0.6 });
    expect(getState().activeChart?.xField).toBe("x");
    getState().undoChartEdit();
    expect(getState().chartVisualOverrides.colorPalette).toBe("plasma");
    expect(getState().saveCustomChartLook("favorite")).toBe(id);
    expect(getState().customChartLooks).toHaveLength(1);
    expect(getState().customChartLooks[0].overrides.opacity).toBe(0.9);
    getState().removeCustomChartLook(id);
    expect(getState().customChartLooks).toEqual([]);
  });
  it("setActiveChart mirrors vegaSpec", () => {
    const rec = makeRec({ spec: { mark: "circle", encoding: {} } });
    getState().setActiveChart(rec);
    expect(getState().vegaSpec).toEqual(rec.spec);
  });

  it("setActiveChart(null) clears vegaSpec", () => {
    getState().setActiveChart(makeRec());
    getState().setActiveChart(null);
    expect(getState().activeChart).toBeNull();
    expect(getState().vegaSpec).toBeNull();
  });

  it("setChartVisualOverrides supports function updater", () => {
    getState().setChartVisualOverrides({ pointSize: 8 });
    getState().setChartVisualOverrides((prev) => ({ ...prev, opacity: 0.5 }));
    expect(getState().chartVisualOverrides.pointSize).toBe(8);
    expect(getState().chartVisualOverrides.opacity).toBe(0.5);
  });

  it("editChartVisualOverrides deletes keys when patched with undefined", () => {
    getState().setChartVisualOverrides({
      legendPosition: "custom",
      legendOffsetX: 0.7,
      legendOffsetY: 0.1,
      legendWidth: 0.2,
    });
    getState().editChartVisualOverrides({
      legendPosition: "auto",
      legendOffsetX: undefined,
      legendOffsetY: undefined,
      legendWidth: undefined,
    });
    expect(getState().chartVisualOverrides).toEqual({ legendPosition: "auto" });
  });

  it("setBarStackMode sets barStackMode on bar rec", () => {
    const rec = makeRec({ kind: "bar", barStackMode: "percent" });
    getState().setActiveChart(rec);
    expect(getState().barStackMode).toBe("percent");
  });

  it("setBarStackMode records chart edit undo like trail and marginals", () => {
    getState().setActiveChart(makeRec({ kind: "bar" }));
    getState().setBarStackMode("stacked");
    expect(getState().barStackMode).toBe("stacked");
    expect(getState().chartEditUndoStack).toHaveLength(1);
    getState().undoChartEdit();
    expect(getState().barStackMode).toBe("grouped");
  });

  it("addChartAnnotation creates and removeChartAnnotation deletes", () => {
    getState().addChartAnnotation("c1", "Hello", 0.1, 0.2);
    expect(getState().chartAnnotations["c1"]).toHaveLength(1);
    const annId = getState().chartAnnotations["c1"]![0]!.id;
    getState().removeChartAnnotation("c1", annId);
    expect(getState().chartAnnotations["c1"]).toBeUndefined();
  });

  it("togglePinnedTooltip caps at 5 per chart and unpins the same mark", () => {
    for (let i = 0; i < 7; i++) {
      getState().togglePinnedTooltip({ chartId: "c", ref: { fields: [["x", String(i)]] }, rowIndex: i, row: [i], columns: ["x"] });
    }
    getState().togglePinnedTooltip({ chartId: "other", ref: { fields: [["x", "0"]] }, rowIndex: 0, row: [0], columns: ["x"] });
    const mine = getState().pinnedTooltips.filter((t) => t.chartId === "c");
    expect(mine.map((t) => t.ref.fields[0]![1])).toEqual(["2", "3", "4", "5", "6"]);
    getState().togglePinnedTooltip({ chartId: "c", ref: { fields: [["x", "4"]] }, rowIndex: 4, row: [4], columns: ["x"] });
    expect(getState().pinnedTooltips.filter((t) => t.chartId === "c")).toHaveLength(4);
    expect(getState().pinnedTooltips.some((t) => t.chartId === "other")).toBe(true);
  });

  it("pushChartEditUndo + undoChartEdit restores state", () => {
    const rec = makeRec();
    getState().setActiveChart(rec);
    getState().pushChartEditUndo();
    getState().setActiveChart(null);
    getState().undoChartEdit();
    expect(getState().activeChart?.id).toBe("t1");
  });

  it("chart edit snapshots include cohort time fields", () => {
    useLoomStore.setState({ viewTimeField: "ts", viewTimeWindow: "7d" });
    const rec = makeRec();
    getState().editActiveChart(rec);
    getState().setViewTimeWindow("ts", "24h");
    getState().undoChartEdit();
    expect(getState().viewTimeField).toBe("ts");
    expect(getState().viewTimeWindow).toBe("7d");
  });

  it("addChartView returns an id", () => {
    const rec = makeRec();
    const id = getState().addChartView("V1", "/a.csv", "a.csv", rec, {});
    expect(id).toBeTruthy();
    expect(getState().chartViews).toHaveLength(1);
  });

  it("unswipeViz restores index and preferences after a swipe", () => {
    const rec = makeRec();
    const prefsBefore = getState().vizPreferences;
    useLoomStore.setState({
      vizSwipeOpen: true,
      vizScanStatus: "ready",
      vizSwipeDeck: [rec],
      vizSwipeIndex: 0,
      vizSwipeKept: 0,
      vizSwipeSkipped: 0,
    });
    getState().swipeViz("left");
    expect(getState().vizSwipeIndex).toBe(1);
    getState().unswipeViz();
    expect(getState().vizSwipeIndex).toBe(0);
    expect(getState().vizSwipeSkipped).toBe(0);
    expect(getState().vizPreferences).toEqual(prefsBefore);
  });

  it("swipeViz right pushes onto chart edit history and unswipeViz restores the prior chart", () => {
    const prior = makeRec({ id: "prior", spec: { mark: "line" } });
    const liked = makeRec({ id: "liked", spec: { mark: "bar" }, kind: "bar", barStackMode: "stacked" });
    getState().setActiveChart(prior);
    getState().setChartVisualOverrides({ colorPalette: "viridis" });
    getState().pushChartEditUndo();
    expect(getState().chartEditUndoStack).toHaveLength(1);
    useLoomStore.setState({
      vizSwipeOpen: true,
      vizScanStatus: "ready",
      vizSwipeDeck: [liked],
      vizSwipeIndex: 0,
      columnStats: [{ name: "x", data_type: "DOUBLE", null_count: 0, distinct_count: 2, min_value: "0", max_value: "1" }],
    });
    getState().swipeViz("right");
    expect(getState().activeChart?.id).toBe("liked");
    expect(getState().chartEditUndoStack).toHaveLength(2);
    expect(getState().chartEditUndoStack[0]?.label).toBe("Swipe chart");
    expect(getState().chartEditRedoStack).toEqual([]);
    getState().unswipeViz();
    expect(getState().activeChart?.id).toBe("prior");
    expect(getState().vegaSpec).toEqual(prior.spec);
    expect(getState().chartVisualOverrides).toEqual({ colorPalette: "viridis" });
    expect(getState().vizSwipeKept).toBe(0);
  });

  it("retains 50 undo steps, restores pins/focus, and persists locks across chart switches", () => {
    const first = makeRec({ id: "c1" });
    const second = makeRec({ id: "c2" });
    getState().setActiveChart(first);
    getState().setEncodingLocks({ color: true });
    getState().setVisualLocks({ color: true });
    getState().setFocusedSeries("North");
    getState().togglePinnedTooltip({ chartId: "c1", ref: { fields: [["x", "1"]] }, rowIndex: 0, row: [1], columns: ["x"] });
    for (let i = 0; i < 60; i++) {
      getState().pushChartEditUndo();
    }
    expect(getState().chartEditUndoStack).toHaveLength(50);

    getState().setActiveChart(second);
    expect(getState().chartEditUndoStack[0]?.label).toBe("Change chart");
    expect(getState().encodingLocks).toEqual({ color: true });
    expect(getState().visualLocks).toEqual({ color: true });
    getState().undoChartEdit();
    expect(getState().activeChart?.id).toBe("c1");
    expect(getState().focusedSeries).toBe("North");
    expect(getState().pinnedTooltips).toHaveLength(1);
    getState().setToast(null);
    getState().resetWorkspace();
    expect(getState().encodingLocks).toEqual({});
  });

  it("removeChartView cleans up dashboard slots", () => {
    const rec = makeRec();
    const id = getState().addChartView("V1", "/a.csv", "a.csv", rec, {});
    getState().setDashboards([{ id: "db1", name: "D", slots: [{ id: "s1", viewType: "chart", viewId: id! }] }]);
    getState().removeChartView(id!);
    expect(getState().dashboards[0]!.slots).toEqual([]);
  });
});
