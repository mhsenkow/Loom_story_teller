// =================================================================
// ChartLinkSync — keep `#chart=` in the URL and apply shared links
// =================================================================
// 1. While Chart view is showing, mirror the chart setup into the hash
//    (debounced replaceState) so the address bar is always shareable.
//    Leaving Chart view drops `#chart=` (Dive writes its own `#dive=`).
//    Frozen share snapshots keep `#story={id}` so refresh reloads `/s/{id}.data`.
// 2. When a shared link is pending (store `chartLink`, set by
//    WebSessionResume) and its dataset is open, rebuild the chart from
//    the columns and apply overrides, then clear the pending link.
// =================================================================

"use client";

import { useEffect, useRef } from "react";
import { useLoomStore, type ChartVisualOverrides } from "@/lib/store";
import {
  chartLinkDatasetLabel,
  chartLinkFromState,
  chartLinkMatchesFile,
  encodeChartLink,
  restoreChartRec,
  stampChartLinkCapture,
} from "@/lib/chartLink";
import { sanitizeChartVisualOverrides } from "@/lib/chartVisualSanitize";
import { analysisScope } from "@/lib/timeSeriesAnalysis";
import { chartAnalysisScope } from "@/lib/chartAnalysis";
import { storyIdFromSharedPath } from "@/lib/shareLineage";
import { publicLoomWebOrigin } from "@/lib/publicOrigin";

const SYNC_DEBOUNCE_MS = 400;

/** Absolute share URL for the current chart, or null when there's nothing to share. */
export function currentChartShareUrl(): string | null {
  if (typeof window === "undefined") return null;
  // Capacitor / workers.dev must not mint https://localhost or *.mhsenkow.workers.dev links.
  const origin = publicLoomWebOrigin();
  const storyId = storyIdFromSharedPath(useLoomStore.getState().selectedFile?.path);
  if (storyId) return `${origin}/#story=${storyId}`;
  const link = chartLinkFromState(useLoomStore.getState());
  if (!link) return null;
  // Live feeds carry the share time (`t`) so recipients see "the sender's view was from …".
  return `${origin}/#${encodeChartLink(stampChartLinkCapture(link))}`;
}

function replaceHash(hash: string) {
  const url = `${window.location.pathname}${window.location.search}${hash}`;
  window.history.replaceState(window.history.state, "", url);
}

export function ChartLinkSync() {
  const viewMode = useLoomStore((s) => s.viewMode);
  const selectedFile = useLoomStore((s) => s.selectedFile);
  const activeChart = useLoomStore((s) => s.activeChart);
  const chartTitleOverrides = useLoomStore((s) => s.chartTitleOverrides);
  const chartVisualOverrides = useLoomStore((s) => s.chartVisualOverrides);
  const barStackMode = useLoomStore((s) => s.barStackMode);
  const connectScatterTrail = useLoomStore((s) => s.connectScatterTrail);
  const showMarginals = useLoomStore((s) => s.showMarginals);
  const chartAspect = useLoomStore((s) => s.appSettings.chartAspect);
  const chartDevice = useLoomStore((s) => s.appSettings.chartDevice);
  const columnStats = useLoomStore((s) => s.columnStats);
  const sampleRows = useLoomStore((s) => s.sampleRows);
  const inspectingFilePath = useLoomStore((s) => s.inspectingFilePath);
  const chartLink = useLoomStore((s) => s.chartLink);
  const pinnedTooltips = useLoomStore((s) => s.pinnedTooltips);
  const focusedSeries = useLoomStore((s) => s.focusedSeries);
  const customRefLines = useLoomStore((s) => s.customRefLines);
  const chartAnnotations = useLoomStore((s) => s.chartAnnotations);
  const smartResults = useLoomStore((s) => s.smartResults);
  const prevView = useRef<string | null>(null);

  // Apply a shared link once its dataset (columns + rows) is open.
  useEffect(() => {
    if (!chartLink || !selectedFile || !chartLinkMatchesFile(chartLink, selectedFile)) return;
    if (!columnStats.length || !sampleRows || inspectingFilePath === selectedFile.path) return;
    const s = useLoomStore.getState();
    const rec = restoreChartRec(chartLink, columnStats, s.chartRecs, selectedFile.name.replace(/\.\w+$/, ""));
    if (!rec) {
      s.setChartLink(null);
      s.setToast("This data no longer has the columns the shared chart uses");
      return;
    }
    useLoomStore.setState({
      activeChart: rec,
      vegaSpec: rec.spec ?? null,
      aiSuggestionReason: null,
      chartRecs: s.chartRecs.some((r) => r.id === rec.id) ? s.chartRecs : [rec, ...s.chartRecs],
      chartVisualOverrides: { ...(sanitizeChartVisualOverrides(chartLink.visual) ?? {}) } as ChartVisualOverrides,
      chartTitleOverrides: chartLink.titleOverride
        ? { ...s.chartTitleOverrides, [rec.id]: chartLink.titleOverride }
        : (() => {
            const next = { ...s.chartTitleOverrides };
            delete next[rec.id];
            return next;
          })(),
      barStackMode: chartLink.barStackMode ?? "grouped",
      connectScatterTrail: !!chartLink.connectScatterTrail,
      showMarginals: !!chartLink.showMarginals,
      appSettings: {
        ...s.appSettings,
        chartAspect: chartLink.chartAspect ?? "free",
        chartDevice: chartLink.chartDevice ?? "auto",
      },
      viewMode: "chart",
      panelTab: s.panelTab === "settings" ? "chart" : s.panelTab,
      chartLink: null,
      // Shared highlights reopen pinned on the same marks.
      pinnedTooltips: [
        ...s.pinnedTooltips.filter((t) => t.chartId !== rec.id),
        ...(chartLink.pins ?? []).map((p, i) => ({
          id: `pt-link-${i}`,
          chartId: rec.id,
          ref: { fields: p.f },
          rowIndex: -1,
          row: p.r,
          columns: p.c,
        })),
      ],
      focusedSeries: chartLink.focusedSeries ?? null,
      customRefLines: chartLink.refLines?.length
        ? {
            ...s.customRefLines,
            [rec.id]: chartLink.refLines.map((r, i) => ({
              id: `rl-link-${i}`,
              axis: r.axis,
              value: r.value,
              ...(r.value2 != null && Number.isFinite(r.value2) ? { value2: r.value2 } : {}),
              label: r.label ?? "",
            })),
          }
        : s.customRefLines,
      chartAnnotations: chartLink.annotations?.length
        ? { ...s.chartAnnotations, [rec.id]: chartLink.annotations }
        : s.chartAnnotations,
      smartResults: chartLink.analysis
        ? {
            ...s.smartResults,
            ...(chartLink.analysis.forecast || chartLink.analysis.anomaly || chartLink.analysis.events?.length
              ? {
                  analysis: {
                    scope: analysisScope(rec),
                    ...(chartLink.analysis.forecast ? { forecast: chartLink.analysis.forecast } : {}),
                    ...(chartLink.analysis.anomaly ? { anomaly: chartLink.analysis.anomaly } : {}),
                    ...(chartLink.analysis.events?.length ? { events: chartLink.analysis.events } : {}),
                  },
                }
              : {}),
            ...(chartLink.analysis.chartAnomaly
              ? { chartAnomaly: { ...chartLink.analysis.chartAnomaly, scope: chartAnalysisScope(rec) } }
              : {}),
          }
        : s.smartResults,
    });
    // Snapshot reopen already toasted in WebSessionResume — don't stack a second one.
    if (!storyIdFromSharedPath(selectedFile.path)) {
      s.setToast(`Opened shared chart · ${chartLinkDatasetLabel(chartLink)}`);
    }
  }, [chartLink, selectedFile, columnStats, sampleRows, inspectingFilePath]);

  // Mirror the chart setup into the hash while Chart view is showing.
  useEffect(() => {
    const was = prevView.current;
    prevView.current = viewMode;
    if (viewMode !== "chart") {
      // Only on the way out of Chart — never on first mount, where a shared
      // #chart= / #story= link may not have been read yet.
      if (
        was === "chart" &&
        !useLoomStore.getState().chartLink &&
        (window.location.hash.startsWith("#chart=") || window.location.hash.startsWith("#story="))
      ) {
        replaceHash("");
      }
      return;
    }
    if (chartLink) return; // keep the shared link in the bar until it applies

    // Frozen share snapshot — keep #story= so refresh reloads /s/{id}.data
    const storyId = storyIdFromSharedPath(selectedFile?.path);
    if (storyId) {
      const hash = `#story=${storyId}`;
      const id = window.setTimeout(() => {
        if (useLoomStore.getState().viewMode !== "chart") return;
        if (window.location.hash !== hash) replaceHash(hash);
      }, SYNC_DEBOUNCE_MS);
      return () => window.clearTimeout(id);
    }

    const link = chartLinkFromState({
      selectedFile,
      activeChart,
      chartTitleOverrides,
      chartVisualOverrides,
      barStackMode,
      connectScatterTrail,
      showMarginals,
      appSettings: { chartAspect, chartDevice },
      pinnedTooltips,
      focusedSeries,
      customRefLines,
      chartAnnotations,
      smartResults,
    });
    if (!link) return;
    const hash = `#${encodeChartLink(link)}`;
    const id = window.setTimeout(() => {
      if (useLoomStore.getState().viewMode !== "chart") return;
      if (window.location.hash !== hash) replaceHash(hash);
    }, SYNC_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [
    viewMode,
    chartLink,
    selectedFile,
    activeChart,
    chartTitleOverrides,
    chartVisualOverrides,
    barStackMode,
    connectScatterTrail,
    showMarginals,
    chartAspect,
    chartDevice,
    pinnedTooltips,
    focusedSeries,
    customRefLines,
    chartAnnotations,
    smartResults,
  ]);

  return null;
}
