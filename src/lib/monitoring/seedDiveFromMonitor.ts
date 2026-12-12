// =================================================================
// seedDiveFromMonitor — Alert / monitor → Dive with the same metric
// =================================================================

import { explorerFiltersToDiveFilters, metricFiltersToExplorerFilters } from "../cohortBridge";
import { defaultDiveQuery, profileDiveColumns, sanitizeDiveQuery, type DiveAgg, type DiveMetric } from "../dive";
import { useLoomStore } from "../store";
import type { Monitor, MonitorAgg } from "./types";

function diveAgg(agg: MonitorAgg): DiveAgg {
  switch (agg) {
    case "count":
      return "count";
    case "sum":
      return "sum";
    case "avg":
      return "avg";
    case "min":
      return "min";
    case "max":
      return "max";
    case "median":
      return "p50";
    case "p95":
      return "p95";
    case "distinct":
      return "distinct";
    default:
      return "avg";
  }
}

/** Open Dive on the monitor’s feed with filters and primary metric pre-filled. */
export function seedDiveFromMonitor(m: Monitor): boolean {
  const st = useLoomStore.getState();
  const sample = st.sampleRows;
  if (!sample?.columns?.length) {
    st.setToast("Load the feed first — open the chart, then try Dive again");
    return false;
  }
  const path = `stream://${m.metric.source}`;
  const profiles = profileDiveColumns({ columns: sample.columns, rows: sample.rows });
  const explorerFilters = metricFiltersToExplorerFilters(m.metric.filters);
  const filters = explorerFiltersToDiveFilters(explorerFilters, sample.columns);
  const metric: DiveMetric = {
    column:
      m.metric.agg === "count" && !m.metric.column
        ? null
        : m.metric.column ?? sample.columns[0] ?? null,
    agg: m.metric.agg === "count" && !m.metric.column ? "count" : diveAgg(m.metric.agg),
  };
  const base = defaultDiveQuery(profiles);
  const next = sanitizeDiveQuery(
    {
      ...base,
      filters,
      metrics: [metric],
      orderBy: 0,
      timeColumn: m.metric.timeColumn ?? base.timeColumn,
    },
    profiles,
  );
  st.setDiveQuery({ src: path, query: next });
  st.setViewMode("dive");
  st.setToast(`Dive seeded from alert · ${m.name}`);
  return true;
}