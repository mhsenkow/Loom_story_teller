// Suggestions rail actions: cycle, story, Ollama, rail visibility (LOOM-141).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { captureStoryDashboardPreviews } from "@/lib/captureStoryPreviews";
import {
  type ChartRecommendation,
  createChartRec,
  fitEncodingToKind,
  getBestSuggestion,
  getTopSuggestions,
  recommendStorySequence,
} from "@/lib/recommendations";
import type { ColumnInfo, FileEntry, PanelTab, QueryResult } from "@/lib/store";
import { useLoomStore } from "@/lib/store";
import { readSuggestionsRailFromSession, writeSuggestionsRailToSession } from "@/lib/shellLayout";

export type UseChartSuggestionHandlersArgs = {
  chartRecs: ChartRecommendation[];
  columnStats: ColumnInfo[];
  sampleRows: QueryResult | null;
  selectedFile: FileEntry | null;
  activeChart: ChartRecommendation | null;
  isMobile: boolean;
  compactIdeas: boolean;
  setActiveChart: LoomStateSetActiveChart;
  setPanelTab: (tab: PanelTab) => void;
  setToast: (msg: string) => void;
  suggestionsRailOpen: boolean;
  setSuggestionsRailOpen: (open: boolean) => void;
  suggestionsExpanded: boolean;
  setSuggestionsExpanded: (v: boolean | ((o: boolean) => boolean)) => void;
};

type LoomStateSetActiveChart = (
  chart: ChartRecommendation | null,
  meta?: { fromAI?: boolean; aiReason?: string },
) => void;

export function useChartSuggestionHandlers(args: UseChartSuggestionHandlersArgs) {
  const {
    chartRecs,
    columnStats,
    sampleRows,
    selectedFile,
    activeChart,
    isMobile,
    compactIdeas,
    setActiveChart,
    setPanelTab,
    setToast,
    suggestionsRailOpen,
    setSuggestionsRailOpen,
    setSuggestionsExpanded,
  } = args;

  const bestSuggestion = useMemo(() => getBestSuggestion(chartRecs), [chartRecs]);
  const topSuggestions = useMemo(() => getTopSuggestions(chartRecs, 10), [chartRecs]);
  const suggestCycleRef = useRef(0);
  const tableName = selectedFile?.name?.replace(/\.\w+$/, "") ?? "";

  const [aiSuggesting, setAiSuggesting] = useState(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const pref = readSuggestionsRailFromSession();
    if (pref != null) setSuggestionsRailOpen(pref);
  }, [setSuggestionsRailOpen]);

  useEffect(() => {
    writeSuggestionsRailToSession(suggestionsRailOpen);
  }, [suggestionsRailOpen]);

  useEffect(() => {
    suggestCycleRef.current = 0;
  }, [selectedFile?.path, chartRecs]);

  const hideSuggestionsRail = useCallback(() => {
    setSuggestionsExpanded(false);
    setSuggestionsRailOpen(false);
  }, [setSuggestionsRailOpen, setSuggestionsExpanded]);

  const showSuggestionsRail = useCallback(() => {
    setSuggestionsRailOpen(true);
    if (compactIdeas) setSuggestionsExpanded(true);
  }, [setSuggestionsRailOpen, compactIdeas, setSuggestionsExpanded]);

  const selectRecommendation = useCallback(
    (rec: ChartRecommendation) => {
      setActiveChart(rec);
      if (isMobile || compactIdeas) {
        setSuggestionsExpanded(false);
      } else {
        setPanelTab("chart");
      }
    },
    [isMobile, compactIdeas, setActiveChart, setPanelTab, setSuggestionsExpanded],
  );

  const handleSuggestChart = useCallback(() => {
    const picks = topSuggestions.length > 0 ? topSuggestions : bestSuggestion ? [bestSuggestion] : [];
    if (picks.length === 0) return;
    const idx = suggestCycleRef.current % picks.length;
    const pick = picks[idx]!;
    suggestCycleRef.current = idx + 1;
    setActiveChart(pick);
    setPanelTab("chart");
    const n = picks.length;
    setToast(
      n > 1
        ? `Suggested ${idx + 1}/${n}: ${pick.title} — click again for another`
        : `Applied best: ${pick.title}`,
    );
  }, [topSuggestions, bestSuggestion, setActiveChart, setPanelTab, setToast]);

  const handleTellStory = useCallback(async () => {
    if (!selectedFile) {
      setToast("Select a file first");
      return;
    }
    const story = recommendStorySequence(columnStats, sampleRows, selectedFile.name);
    if (story.charts.length === 0) {
      setToast("Not enough data variety to build a story");
      return;
    }
    const partialStory = story.charts.length < 3;
    const createStoryDashboard = useLoomStore.getState().createStoryDashboard;
    const id = createStoryDashboard(
      selectedFile.path,
      selectedFile.name,
      story.title,
      story.charts,
      sampleRows,
    );
    if (!id) {
      setToast("Could not create story dashboard");
      return;
    }
    const dashboard = useLoomStore.getState().dashboards.find((d) => d.id === id);
    const chartIds = dashboard?.slots.filter((s) => s.viewType === "chart").map((s) => s.viewId) ?? [];
    setPanelTab("dashboards");
    if (isMobile && !useLoomStore.getState().panelOpen) useLoomStore.getState().togglePanel();
    if (chartIds.length > 0) {
      setToast(
        `${partialStory ? `Partial story (${story.charts.length} charts) — ` : ""}Building "${story.title}" — capturing ${chartIds.length} previews…`,
      );
      await captureStoryDashboardPreviews(id);
    } else {
      useLoomStore.getState().setDashboardsExpanded(true);
      setToast(
        `${partialStory ? "Partial story — " : ""}Created "${story.title}" with ${story.charts.length} chart${story.charts.length === 1 ? "" : "s"}`,
      );
    }
  }, [selectedFile, columnStats, sampleRows, setPanelTab, setToast, isMobile]);

  const handleSuggestWithAI = useCallback(async () => {
    if (columnStats.length === 0) return;
    aiAbortRef.current?.abort();
    const ac = new AbortController();
    aiAbortRef.current = ac;
    setAiSuggesting(true);
    try {
      const currentChart = activeChart
        ? {
            chartKind: activeChart.kind,
            xField: activeChart.xField,
            yField: activeChart.yField,
            colorField: activeChart.colorField,
          }
        : null;
      const { suggestChartFromOllama, ollamaSuggestErrorMessage } = await import("@/lib/ollama");
      const result = await suggestChartFromOllama(columnStats, tableName, {
        currentChart,
        sampleRows: sampleRows?.rows?.slice(0, 12),
        signal: ac.signal,
      });
      if (ac.signal.aborted) return;
      if (result.ok) {
        const suggestion = result.suggestion;
        const fit = fitEncodingToKind(
          suggestion.chartKind,
          columnStats,
          {
            xField: suggestion.xField,
            yField: suggestion.yField,
            colorField: suggestion.colorField,
          },
          { lockedColorField: useLoomStore.getState().lockedColorField },
        );
        const rec = createChartRec(
          suggestion.chartKind,
          columnStats,
          fit.xField,
          fit.yField,
          fit.colorField,
          tableName,
        );
        if (rec) {
          setActiveChart(rec, { fromAI: true, aiReason: suggestion.reason });
          setPanelTab("chart");
          setToast(suggestion.reason ? `AI: ${suggestion.reason}` : "AI chart applied");
          return;
        }
        setToast("AI chart didn't fit these fields — try another encoding");
        return;
      }
      if (bestSuggestion) {
        setActiveChart(bestSuggestion);
        setPanelTab("chart");
        setToast(`${ollamaSuggestErrorMessage(result.error)} — Applied best scored chart.`);
      } else {
        setToast(ollamaSuggestErrorMessage(result.error));
      }
    } finally {
      if (aiAbortRef.current === ac) {
        aiAbortRef.current = null;
        setAiSuggesting(false);
      }
    }
  }, [columnStats, tableName, activeChart, bestSuggestion, sampleRows, setActiveChart, setPanelTab, setToast]);

  const cancelSuggestWithAI = useCallback(() => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiSuggesting(false);
    setToast("AI suggestion cancelled");
  }, [setToast]);

  return {
    bestSuggestion,
    topSuggestions,
    suggestCycleRef,
    aiSuggesting,
    hideSuggestionsRail,
    showSuggestionsRail,
    selectRecommendation,
    handleSuggestChart,
    handleTellStory,
    handleSuggestWithAI,
    cancelSuggestWithAI,
  };
}