// =================================================================
// Loom — Jump from a monitor (or alert) back to its chart
// =================================================================
// Opens the monitor's feed and, when it was made from a chart, restores
// that exact chart via the shared-link path (ChartLinkSync applies it
// once the feed's rows are loaded). Otherwise lands on the feed's chart.
// =================================================================

import { openSourceChart } from "../openSourceChart";
import { useLoomStore } from "../store";
import { pickDefaultTimeField } from "../chartTime";
import { lookbackMinutesToChartWindow, metricFiltersToExplorerFilters } from "../cohortBridge";
import type { Monitor } from "./types";

export async function openMonitorChart(m: Monitor): Promise<void> {
  const ok = await openSourceChart(m.metric.source, m.chart?.link ?? null);
  if (!ok) return;
  const st = useLoomStore.getState();
  const filters = metricFiltersToExplorerFilters(m.metric.filters);
  if (Object.keys(filters).length) st.setTableColumnFilters(filters);
  const window = lookbackMinutesToChartWindow(m.metric.lookbackMinutes);
  if (window && window !== "all") {
    const field =
      m.metric.timeColumn ??
      st.viewTimeField ??
      pickDefaultTimeField(st.columnStats, st.activeChart) ??
      null;
  if (field) st.setViewTimeWindow(field, window);
  }
}
