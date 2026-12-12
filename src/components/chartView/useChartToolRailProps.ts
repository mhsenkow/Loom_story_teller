// Toolbar rail props for save, monitor, arrange, and data table (LOOM-141).
import { useMemo } from "react";
import { getDataBackedRecommendationReason } from "@/lib/recommendationEvidence";
import type { ChartRecommendation } from "@/lib/recommendations";
import { sourceKindFromPath } from "@/lib/sourceRegistry";
import type { ColumnInfo, QueryResult } from "@/lib/store";
import { chartWhyReasonText } from "./ChartToolbar";

export function useChartToolRailProps(args: {
  whyReasonOpen: boolean;
  setWhyReasonOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  activeChart: ChartRecommendation | null;
  aiSuggestionReason: string | null;
  sampleRows: QueryResult | null;
  columnStats: ColumnInfo[];
  selectedFilePath: string | undefined;
  chartMonitorCount: number;
  chartDataTableOpen: boolean;
  setChartDataTableOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  socialExportTarget: unknown;
  arranging: boolean;
  toggleArranging: () => void;
  handleRefresh: () => void;
  saveActiveChartView: () => void;
  createChartMonitorDraft: () => void;
  handleTitleStartEdit: () => void;
}) {
  const {
    whyReasonOpen,
    setWhyReasonOpen,
    activeChart,
    aiSuggestionReason,
    sampleRows,
    columnStats,
    selectedFilePath,
    chartMonitorCount,
    chartDataTableOpen,
    setChartDataTableOpen,
    socialExportTarget,
    arranging,
    toggleArranging,
    handleRefresh,
    saveActiveChartView,
    createChartMonitorDraft,
    handleTitleStartEdit,
  } = args;

  const whyReasonText =
    activeChart != null
      ? chartWhyReasonText(activeChart, aiSuggestionReason, (c) =>
          getDataBackedRecommendationReason(c, sampleRows, columnStats),
        )
      : "";

  const monitorDisabledReason = useMemo(() => {
    const path = selectedFilePath;
    if (!path) return undefined;
    if (path === "stream://wiki") return "Wikipedia SSE isn't a poll metric — use Query or a catalog feed to monitor.";
    if (path.startsWith("combination://")) return "Combinations aren't monitored directly — open a source feed or Dive → Monitor.";
    if (sourceKindFromPath(path)) return undefined;
    return "Monitors attach to live feeds — slice uploads in Dive, then Monitor from Dive.";
  }, [selectedFilePath]);

  return {
    whyReasonOpen,
    whyReasonText,
    onCloseWhy: () => setWhyReasonOpen(false),
    onRefresh: handleRefresh,
    showSave: !!selectedFilePath,
    onSave: saveActiveChartView,
    showMonitor: !!sourceKindFromPath(selectedFilePath),
    monitorDisabledReason,
    chartMonitorCount,
    onMonitor: () => createChartMonitorDraft(),
    chartDataTableOpen,
    onToggleDataTable: () => setChartDataTableOpen((o) => !o),
    onToggleWhy: () => setWhyReasonOpen((o) => !o),
    showArrange: !socialExportTarget,
    arranging,
    onToggleArranging: toggleArranging,
    onEditTitle: handleTitleStartEdit,
  };
}