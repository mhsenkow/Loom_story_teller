// Save chart view prompt + Dashboards shortcut (LOOM-141).
import { useCallback } from "react";
import type { ChartVisualOverrides, FileEntry, PromptDialogConfig, QueryResult } from "@/lib/store";
import type { ChartRecommendation } from "@/lib/recommendations";
import { goToDashboardsAfterSave, saveChartView } from "@/lib/saveChartView";

export function useChartSaveView(
  selectedFile: FileEntry | null,
  activeChart: ChartRecommendation | null,
  chartVisualOverrides: ChartVisualOverrides,
  querySql: string,
  sampleRows: QueryResult | null,
  setPromptDialog: (cfg: PromptDialogConfig | null) => void,
  setToast: (msg: string) => void,
) {
  return useCallback(() => {
    if (!selectedFile || !activeChart) return;
    const base = {
      filePath: selectedFile.path,
      fileName: selectedFile.name,
      chart: activeChart,
      visualOverrides: chartVisualOverrides,
      querySql,
      sampleRows,
    };
    setPromptDialog({
      title: "Save chart view",
      message: "Name this view, then save it — or save and jump to Dashboards to place it.",
      defaultValue: activeChart.title || "Chart view",
      confirmLabel: "Save",
      secondaryConfirmLabel: "Save and go to Dashboards",
      onConfirm: async (name) => {
        if (name == null || !name.trim()) return;
        const id = await saveChartView({ ...base, name });
        setToast(id ? "Chart view saved" : "Could not save chart view");
      },
      onSecondaryConfirm: async (name) => {
        if (name == null || !name.trim()) return;
        const id = await saveChartView({ ...base, name });
        if (!id) {
          setToast("Could not save chart view");
          return;
        }
        goToDashboardsAfterSave();
        setToast("Saved — add it to a dashboard");
      },
    });
  }, [selectedFile, activeChart, sampleRows, chartVisualOverrides, querySql, setPromptDialog, setToast]);
}