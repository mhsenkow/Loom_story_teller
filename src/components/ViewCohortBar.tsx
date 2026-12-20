// =================================================================
// ViewCohortBar — shared “what you’re looking at” chrome
// =================================================================
// One quiet strip for filters · brush · sort · time · color lock.
// Reset restores the open sample without drama.
// =================================================================

"use client";

import { useMemo, useState } from "react";
import { useLoomStore } from "@/lib/store";
import {
  CHART_TIME_RANGES,
  formatCustomTimeRange,
  isCustomTimeRange,
  parseCustomTimeRange,
  pickDefaultTimeField,
  resolveEffectiveTimeRec,
  temporalColumnNames,
  type ChartTimeRange,
} from "@/lib/chartTime";
import { isDesktop } from "@/lib/tauri";
import { sourceKindFromPath, sourceTable as sourceTableName } from "@/lib/sourceRegistry";
import { QUERY_RESULT_ROW_CAP } from "@/lib/queryLimits";
import { buildViewCohortSql } from "@/lib/viewCohortSql";
import { describeViewCohort } from "@/lib/viewCohort";
import { createChartRec } from "@/lib/recommendations";
import { explorerFiltersToDiveFilters } from "@/lib/cohortBridge";
import { defaultDiveQuery, profileDiveColumns, sanitizeDiveQuery } from "@/lib/dive";

export function ViewCohortBar({ surface }: { surface: "explorer" | "chart" | "dive" | "query" }) {
  const tableColumnFilters = useLoomStore((s) => s.tableColumnFilters);
  const tableFilterRowIndices = useLoomStore((s) => s.tableFilterRowIndices);
  const tableSortColumn = useLoomStore((s) => s.tableSortColumn);
  const tableSortDir = useLoomStore((s) => s.tableSortDir);
  const selectedRowIndices = useLoomStore((s) => s.selectedRowIndices);
  const viewTimeField = useLoomStore((s) => s.viewTimeField);
  const viewTimeWindow = useLoomStore((s) => s.viewTimeWindow);
  const lockedColorField = useLoomStore((s) => s.lockedColorField);
  const brushLinksFilter = useLoomStore((s) => s.brushLinksFilter);
  const columnStats = useLoomStore((s) => s.columnStats);
  const activeChart = useLoomStore((s) => s.activeChart);
  const setViewTimeWindow = useLoomStore((s) => s.setViewTimeWindow);
  const setBrushLinksFilter = useLoomStore((s) => s.setBrushLinksFilter);
  const resetViewCohort = useLoomStore((s) => s.resetViewCohort);
  const unlockColorAndResetLocks = useLoomStore((s) => s.unlockColorAndResetLocks);
  const applyBrushSelection = useLoomStore((s) => s.applyBrushSelection);
  const setActiveChart = useLoomStore((s) => s.setActiveChart);
  const setViewMode = useLoomStore((s) => s.setViewMode);
  const setQuerySql = useLoomStore((s) => s.setQuerySql);
  const selectedFile = useLoomStore((s) => s.selectedFile);
  const setToast = useLoomStore((s) => s.setToast);
  const setDiveQuery = useLoomStore((s) => s.setDiveQuery);
  const diveQuery = useLoomStore((s) => s.diveQuery);
  const sampleRows = useLoomStore((s) => s.sampleRows);
  const sampleTruncated = sampleRows?.truncated || (sampleRows?.total_rows != null && sampleRows.rows.length < sampleRows.total_rows);
  const [customOpen, setCustomOpen] = useState(false);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  function applySharedTime(field: string | null, range: ChartTimeRange) {
    setViewTimeWindow(field, range);
    const chart = useLoomStore.getState().activeChart;
    const stats = useLoomStore.getState().columnStats;
    if (!chart || !stats.length || !field) return;
    const tableName = selectedFile?.name?.replace(/\.[^.]+$/, "") ?? "data";
    const rec = createChartRec(chart.kind, stats, chart.xField, chart.yField, chart.colorField, tableName, {
      sizeField: chart.sizeField,
      zField: chart.zField,
      timeField: chart.timeField,
      trailId: chart.trailId,
      rowField: chart.rowField,
      glowField: chart.glowField,
      outlineField: chart.outlineField,
      opacityField: chart.opacityField,
      shapeField: chart.shapeField,
      emojiField: chart.emojiField,
      emojiMap: chart.emojiMap,
      yAggregate: chart.yAggregate,
      topN: chart.topN,
      groupInto: chart.groupInto,
      y2Field: chart.y2Field,
      comparePrevious: chart.comparePrevious,
      barStackMode: chart.barStackMode ?? undefined,
      rollingWindow: chart.rollingWindow,
      yScale: chart.yScale,
      seriesNormalize: chart.seriesNormalize,
      residualOverlay: chart.residualOverlay,
      anomalyHighlight: chart.anomalyHighlight,
      bumpMode: chart.bumpMode,
      wordCloudMode: chart.wordCloudMode,
      pyramidScaleMode: chart.pyramidScaleMode,
      deltaDisplay: chart.deltaDisplay,
      layoutDirection: chart.layoutDirection,
      sortOrder: chart.sortOrder,
      tooltipFields: chart.tooltipFields,
      tooltipKeyField: chart.tooltipKeyField,
      timeWindowField: range === "all" ? null : field,
      timeWindow: range === "all" ? null : range,
    });
    if (rec) {
      setActiveChart(chart.channelInvert ? { ...rec, channelInvert: chart.channelInvert } : rec);
    }
  }

  const cohort = useMemo(
    () =>
      describeViewCohort({
        tableColumnFilters,
        tableFilterRowIndices,
        tableSortColumn,
        tableSortDir,
        selectedRowIndices,
        viewTimeWindow,
        viewTimeField,
        lockedColorField,
      }),
    [
      tableColumnFilters,
      tableFilterRowIndices,
      tableSortColumn,
      tableSortDir,
      selectedRowIndices,
      viewTimeWindow,
      viewTimeField,
      lockedColorField,
    ],
  );

  const timeCols = useMemo(() => temporalColumnNames(columnStats), [columnStats]);
  const defaultTime = useMemo(
    () => viewTimeField ?? pickDefaultTimeField(columnStats, activeChart) ?? timeCols[0] ?? null,
    [viewTimeField, columnStats, activeChart, timeCols],
  );
  const effectiveTime = useMemo(
    () => resolveEffectiveTimeRec(viewTimeWindow, viewTimeField, activeChart),
    [viewTimeWindow, viewTimeField, activeChart],
  );
  const brushable =
    (surface === "explorer" || surface === "query") ||
    activeChart?.kind === "scatter" ||
    activeChart?.kind === "bubble" ||
    activeChart?.kind === "hexbin";

  const activeTable = useMemo(() => {
    if (!selectedFile) return "loom_active";
    if (selectedFile.path === "stream://wiki") return "wiki_stream";
    const kind = sourceKindFromPath(selectedFile.path);
    return kind ? sourceTableName(kind) : "loom_active";
  }, [selectedFile]);

  const summary = useMemo(() => {
    if (cohort.hasTimeWindow || effectiveTime.timeWindow === "all") return cohort.summary;
    const bit = `${effectiveTime.timeWindow}${effectiveTime.timeWindowField ? ` · ${effectiveTime.timeWindowField}` : ""}`;
    if (cohort.summary === "Full sample") return bit;
    return `${cohort.summary} · ${bit}`;
  }, [cohort.hasTimeWindow, cohort.summary, effectiveTime]);

  if (
    surface !== "query" &&
    !cohort.active &&
    timeCols.length === 0 &&
    effectiveTime.timeWindow === "all"
  ) {
    return null;
  }

  if (surface === "query" && !cohort.active && effectiveTime.timeWindow === "all") {
    return (
      <div
        className="view-cohort-bar flex items-center gap-2 px-2.5 py-1.5 min-h-9 border-b border-loom-border/60 bg-loom-surface/40 text-2xs text-loom-muted font-mono"
        role="status"
        aria-live="polite"
        aria-label="Query result row cap"
      >
        SQL results capped at {QUERY_RESULT_ROW_CAP.toLocaleString()} rows per run — raise the limit in a future
        desktop export, or narrow filters before export.
      </div>
    );
  }

  return (
    <div
      className="view-cohort-bar flex items-center gap-2 px-2.5 py-1.5 min-h-9 max-h-16 overflow-hidden max-md:overflow-x-auto scrollbar-none border-b border-loom-accent/20 bg-[color-mix(in_srgb,var(--loom-accent)_6%,var(--loom-bg))] backdrop-blur-sm"
      role="status"
      aria-live="polite"
      aria-label="Current view cohort"
    >
      <span
        className="shrink-0 size-1.5 rounded-full bg-loom-accent shadow-[0_0_8px_color-mix(in_srgb,var(--loom-accent)_70%,transparent)]"
        aria-hidden
      />
      <p className="min-w-0 flex-1 text-2xs font-mono text-loom-text truncate" title={summary}>
        <span className="text-loom-muted uppercase tracking-[0.14em] mr-1.5">
          {surface === "chart" ? "View" : surface === "query" ? "Query" : "Cohort"}
        </span>
        {summary}
        {sampleTruncated && (surface === "explorer" || surface === "chart" || surface === "dive") && (
          <span className="text-loom-muted/90 ml-1">
            · sample {sampleRows!.rows.length.toLocaleString()}
            {sampleRows!.total_rows != null ? ` of ${sampleRows!.total_rows.toLocaleString()}` : ""} (truncated)
          </span>
        )}
        {surface === "query" && (
          <span className="text-loom-muted/90 ml-1">· {QUERY_RESULT_ROW_CAP.toLocaleString()}-row cap</span>
        )}
      </p>

      {(surface === "explorer" || surface === "chart") && cohort.active && selectedFile && isDesktop() && (
        <button
          type="button"
          className="shrink-0 px-1.5 py-0.5 max-md:min-h-9 rounded text-2xs font-mono border border-loom-border text-loom-text hover:border-loom-accent hover:text-loom-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
          aria-label="Open cohort as SQL in Query view"
          onClick={() => {
            const sql = buildViewCohortSql({
              table: activeTable,
              columnStats,
              tableColumnFilters,
              tableSortColumn,
              tableSortDir,
              viewTimeField,
              viewTimeWindow,
              brushedRowCount: tableFilterRowIndices?.length ?? 0,
              limit: QUERY_RESULT_ROW_CAP,
            });
            setQuerySql(sql);
            setViewMode("query");
            setToast("Cohort filters copied into Query");
          }}
          title="Approximate SQL for this cohort (desktop DuckDB)"
        >
          Open as SQL
        </button>
      )}

      {timeCols.length > 0 && (
        <div
          className="flex items-center gap-0.5 shrink-0 max-md:overflow-x-auto scrollbar-none"
          role="group"
          aria-label="Time window"
        >
          {(activeChart?.timeWindowField || viewTimeField
            ? CHART_TIME_RANGES
            : CHART_TIME_RANGES.filter((r) => ["all", "24h", "7d", "30d"].includes(r.value))
          ).map((r) => {
            const on = effectiveTime.timeWindow === r.value;
            return (
              <button
                key={r.value}
                type="button"
                title={r.label}
                aria-pressed={on}
                className={`px-1.5 py-0.5 rounded text-2xs font-mono transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent ${
                  on
                    ? "bg-loom-accent/25 text-loom-text border border-loom-accent/45"
                    : "text-loom-muted border border-transparent hover:border-loom-border hover:text-loom-text"
                }`}
                onClick={() => {
                  if (!defaultTime && r.value !== "all") {
                    setToast("No time column to window");
                    return;
                  }
                  setCustomOpen(false);
                  applySharedTime(defaultTime, r.value);
                }}
              >
                {r.short}
              </button>
            );
          })}
          <button
            type="button"
            title="Custom date range"
            aria-pressed={customOpen || isCustomTimeRange(effectiveTime.timeWindow)}
            className={`px-1.5 py-0.5 rounded text-2xs font-mono transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent ${
              customOpen || isCustomTimeRange(effectiveTime.timeWindow)
                ? "bg-loom-accent/25 text-loom-text border border-loom-accent/45"
                : "text-loom-muted border border-transparent hover:border-loom-border hover:text-loom-text"
            }`}
            onClick={() => {
              const cur = parseCustomTimeRange(effectiveTime.timeWindow);
              if (cur) {
                setCustomStart(cur.start);
                setCustomEnd(cur.end);
              }
              setCustomOpen((v) => !v);
            }}
          >
            Custom
          </button>
          {(customOpen || isCustomTimeRange(effectiveTime.timeWindow)) && (
            <span className="inline-flex items-center gap-1 ml-1">
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => {
                  const s = e.target.value;
                  setCustomStart(s);
                  const next = formatCustomTimeRange(s, customEnd);
                  if (next && defaultTime) applySharedTime(defaultTime, next);
                }}
                className="loom-input text-2xs py-0.5 px-1"
              />
              <span className="text-2xs text-loom-muted" aria-hidden>–</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => {
                  const end = e.target.value;
                  setCustomEnd(end);
                  const next = formatCustomTimeRange(customStart, end);
                  if (next && defaultTime) applySharedTime(defaultTime, next);
                }}
                className="loom-input text-2xs py-0.5 px-1"
              />
            </span>
          )}
        </div>
      )}

      {brushable && (
        <button
          type="button"
          title={brushLinksFilter ? "Brush filters the table (on)" : "Brush only selects (off)"}
          aria-label={brushLinksFilter ? "Brush links to table filter: on" : "Brush links to table filter: off"}
          aria-pressed={brushLinksFilter}
          className={`shrink-0 px-1.5 py-0.5 max-md:min-h-9 max-md:px-2.5 max-md:text-xs rounded text-2xs font-mono border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent ${
            brushLinksFilter
              ? "border-loom-accent/40 text-loom-accent bg-loom-accent/10"
              : "border-loom-border text-loom-muted hover:text-loom-text"
          }`}
          onClick={() => {
            setBrushLinksFilter(!brushLinksFilter);
            setToast(!brushLinksFilter ? "Brush links to table" : "Brush selects only");
          }}
        >
          link
        </button>
      )}

      {selectedRowIndices.length > 0 && !cohort.hasRowFilter && (
        <button
          type="button"
          className="shrink-0 px-1.5 py-0.5 max-md:min-h-9 max-md:px-2.5 max-md:text-xs rounded text-2xs font-mono border border-loom-accent/40 text-loom-accent hover:bg-loom-accent/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
          aria-label={`Show ${selectedRowIndices.length} selected rows in cohort`}
          onClick={() => {
            applyBrushSelection(selectedRowIndices);
            setToast(`Showing ${selectedRowIndices.length} selected`);
          }}
        >
          show selected
        </button>
      )}

      {surface !== "explorer" && (cohort.active || selectedRowIndices.length > 0) && (
        <button
          type="button"
          className="shrink-0 px-1.5 py-0.5 max-md:min-h-9 max-md:px-2.5 max-md:text-xs rounded text-2xs font-mono border border-loom-border text-loom-text hover:border-loom-accent hover:text-loom-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
          onClick={() => {
            if (selectedRowIndices.length > 0 && !cohort.hasRowFilter) {
              applyBrushSelection(selectedRowIndices);
            }
            setViewMode("explorer");
          }}
          title="Inspect this filtered cohort in the data table"
        >
          Inspect in Explorer
        </button>
      )}

      {surface === "explorer" && cohort.hasColumnFilters && selectedFile?.path && (
        <button
          type="button"
          className="shrink-0 px-1.5 py-0.5 max-md:min-h-9 max-md:px-2.5 max-md:text-xs rounded text-2xs font-mono border border-loom-border text-loom-text hover:border-loom-accent hover:text-loom-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
          onClick={() => {
            const path = selectedFile.path;
            const cols = columnStats.map((c) => c.name);
            const filters = explorerFiltersToDiveFilters(tableColumnFilters, cols);
            const profiles = sampleRows?.columns.length
              ? profileDiveColumns({ columns: sampleRows.columns, rows: sampleRows.rows })
              : columnStats.map((c) => ({
                  name: c.name,
                  kind: /DATE|TIME/i.test(c.data_type) ? ("time" as const) : /INT|FLOAT|DOUBLE|REAL/i.test(c.data_type) ? ("number" as const) : ("category" as const),
                  distinct: c.distinct_count,
                  top: [],
                }));
            const base = diveQuery?.src === path ? diveQuery.query : defaultDiveQuery(profiles);
            const next = sanitizeDiveQuery({ ...base, filters }, profiles);
            setDiveQuery({ src: path, query: next });
            setViewMode("dive");
            setToast(filters.length ? "Explorer filters copied to Dive" : "Opened Dive");
          }}
          title="Copy column filters into Dive"
        >
          Use in Dive
        </button>
      )}

      {lockedColorField && (
        <button
          type="button"
          title={`Unpin color · ${lockedColorField}`}
          aria-label={`Unpin color field ${lockedColorField}`}
          className="shrink-0 min-h-7 px-2 py-0.5 max-md:min-h-9 max-md:px-2.5 max-md:text-xs rounded-md text-2xs border border-loom-accent/35 text-loom-text hover:bg-loom-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
          onClick={() => {
            unlockColorAndResetLocks();
            setToast("Color unpinned");
          }}
        >
          Unpin color
        </button>
      )}

      {cohort.active && (
        <button
          type="button"
          className="shrink-0 min-h-7 px-2 max-md:min-h-9 max-md:px-2.5 max-md:text-xs rounded-md text-2xs font-medium border border-loom-border bg-loom-surface/90 text-loom-text hover:border-loom-accent hover:text-loom-accent transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
          onClick={() => {
            const hadColor = !!lockedColorField;
            resetViewCohort();
            setToast(hadColor ? "View reset · color lock kept" : "View reset");
          }}
        >
          Reset view
        </button>
      )}
    </div>
  );
}
