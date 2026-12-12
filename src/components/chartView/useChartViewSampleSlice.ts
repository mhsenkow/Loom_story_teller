// Filtered sample rows, footnote text, and honesty hints (LOOM-141).
import { useCallback, useMemo } from "react";
import type { ChartTimeRange } from "@/lib/chartTime";
import type { ColumnInfo, FileEntry, QueryResult } from "@/lib/store";
import { applyChartTimeWindow, composeChartFootnote, formatChartTimeFootnote, resolveEffectiveTimeRec } from "@/lib/chartTime";
import { applyExplorerViewToRows, explorerFiltersActive } from "@/lib/explorerViewRows";
import { formatSourceFootnote, resolveDataProvenance } from "@/lib/dataProvenance";
import { titleBandBottom } from "@/lib/chartLayout";
import { resolveChartAxisFontSize } from "@/lib/chartType";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { ChartRecommendation } from "@/lib/recommendations";
import { formatChartAggregationSummary, getChartRenderIssue } from "@/lib/chartSupport";

export type UseChartViewSampleSliceArgs = {
  sampleRows: QueryResult | null;
  activeChart: ChartRecommendation | null;
  columnStats: ColumnInfo[];
  tableColumnFilters: Record<string, string>;
  tableFilterRowIndices: number[] | null;
  tableSortColumn: string | null;
  tableSortDir: "asc" | "desc" | null;
  viewTimeField: string | null;
  viewTimeWindow: ChartTimeRange | null;
  selectedFile: FileEntry | null;
  chartVisualOverrides: ChartVisualOverrides;
  chartFontFamily: string;
  chartColorInfo: {
    stops?: string[] | null;
    fieldLabel?: string | null;
    continuous?: boolean;
  } | null;
};

export function useChartViewSampleSlice(args: UseChartViewSampleSliceArgs) {
  const {
    sampleRows,
    activeChart,
    columnStats,
    tableColumnFilters,
    tableFilterRowIndices,
    tableSortColumn,
    tableSortDir,
    viewTimeField,
    viewTimeWindow,
    selectedFile,
    chartVisualOverrides,
    chartFontFamily,
    chartColorInfo,
  } = args;

  const chartSampleRows = useMemo(() => {
    if (!sampleRows) return sampleRows;
    const view = applyExplorerViewToRows(sampleRows.rows, sampleRows.columns, {
      columnFilters: tableColumnFilters,
      filterRowIndices: tableFilterRowIndices,
      columnStats,
      sortColumn: tableSortColumn,
      sortDir: tableSortDir,
    });
    let rows = view.rows;
    let sourceIndices = view.sourceIndices;
    let changed = view.changed;
    const timeRec = resolveEffectiveTimeRec(viewTimeWindow, viewTimeField, activeChart);
    const sliced = applyChartTimeWindow(rows, sampleRows.columns, timeRec);
    if (sliced.filtered) {
      rows = sliced.rows;
      sourceIndices = sliced.sourceIndices.map((i) => view.sourceIndices[i]!);
      changed = true;
    }
    if (!changed) return sampleRows;
    return { ...sampleRows, rows, rowSourceIndices: sourceIndices };
  }, [
    sampleRows,
    activeChart,
    tableColumnFilters,
    tableFilterRowIndices,
    tableSortColumn,
    tableSortDir,
    columnStats,
    viewTimeField,
    viewTimeWindow,
  ]);

  const chartFootnoteText = useMemo(() => {
    const rows = chartSampleRows ?? sampleRows;
    const timeRec = resolveEffectiveTimeRec(viewTimeWindow, viewTimeField, activeChart);
    const timeLine = formatChartTimeFootnote(
      rows?.rows,
      rows?.columns,
      {
        timeWindowField: timeRec.timeWindowField,
        timeWindow: timeRec.timeWindow,
        timeField: activeChart?.timeField,
        xField: activeChart?.xField,
      },
      columnStats,
    );
    const footMode = chartVisualOverrides.sourceFootnote ?? "credit";
    let sourceLine: string | null = null;
    if (footMode !== "off" && selectedFile) {
      const prov = resolveDataProvenance(selectedFile, {
        loadedRows: rows?.rows.length ?? null,
        totalRows: rows?.total_rows ?? selectedFile.row_count,
      });
      if (prov) sourceLine = formatSourceFootnote(prov, footMode);
    }
    return composeChartFootnote(sourceLine, timeLine);
  }, [
    chartSampleRows,
    sampleRows,
    activeChart,
    columnStats,
    chartVisualOverrides.sourceFootnote,
    selectedFile,
    viewTimeWindow,
    viewTimeField,
  ]);

  const footnoteOpts = useCallback(
    (themeMuted?: string, themeBorder?: string) => ({
      align: (chartVisualOverrides.sourceFootnoteAlign ?? "left") as "left" | "center" | "right",
      fontFamily: chartFontFamily,
      themeMuted,
      axisFontSize: resolveChartAxisFontSize(chartVisualOverrides.axisFontSize),
      themeBorder,
      colorRamp: chartColorInfo?.stops ?? null,
      colorRampLabel: chartColorInfo?.fieldLabel ?? null,
      colorRampContinuous: chartColorInfo?.continuous ?? true,
      band: (chartVisualOverrides.chromeInfoBand ?? "footer") as "footer" | "header",
      headerTop:
        (chartVisualOverrides.chromeInfoBand ?? "footer") === "header"
          ? titleBandBottom(chartVisualOverrides.titleLayout) + 6
          : undefined,
    }),
    [
      chartVisualOverrides.sourceFootnoteAlign,
      chartFontFamily,
      chartVisualOverrides.axisFontSize,
      chartVisualOverrides.chromeInfoBand,
      chartVisualOverrides.titleLayout,
      chartColorInfo,
    ],
  );

  const renderIssue = useMemo(
    () => getChartRenderIssue(activeChart, chartSampleRows ?? sampleRows),
    [activeChart, chartSampleRows, sampleRows],
  );

  const sampleHonestyLabel = useMemo(() => {
    if (!sampleRows) return "";
    const shown = chartSampleRows?.rows.length ?? sampleRows.rows.length;
    const n = sampleRows.rows.length;
    const t = sampleRows.total_rows ?? n;
    const filtered = explorerFiltersActive(tableColumnFilters, tableFilterRowIndices);
    const partialSuffix = t > n ? ` of ${t.toLocaleString()}` : sampleRows.truncated ? " (truncated)" : "";
    if (filtered && shown < n) return `${shown.toLocaleString()} / ${n.toLocaleString()} filtered${partialSuffix}`;
    if (shown < n) return `${shown.toLocaleString()} / ${n.toLocaleString()} in window${partialSuffix}`;
    if (t > n)
      return `${n.toLocaleString()} / ${t.toLocaleString()} rows${sampleRows.truncated ? " (truncated)" : " (sample)"}`;
    if (sampleRows.truncated) return `${n.toLocaleString()} rows (truncated)`;
    return `${n.toLocaleString()} rows`;
  }, [sampleRows, chartSampleRows, tableColumnFilters, tableFilterRowIndices]);

  const densityHint = useMemo(() => {
    if (!sampleRows || !activeChart) return null;
    if (activeChart.kind !== "scatter" && activeChart.kind !== "bubble") return null;
    const n = chartSampleRows?.rows.length ?? sampleRows.rows.length;
    if (n < 800) return null;
    return n >= 5000 ? "Dense · thinned" : "Crowded · softened";
  }, [sampleRows, chartSampleRows, activeChart]);

  const aggregationHint = useMemo(
    () => (activeChart ? formatChartAggregationSummary(activeChart) : ""),
    [activeChart],
  );

  return {
    chartSampleRows,
    chartFootnoteText,
    footnoteOpts,
    renderIssue,
    sampleHonestyLabel,
    densityHint,
    aggregationHint,
  };
}