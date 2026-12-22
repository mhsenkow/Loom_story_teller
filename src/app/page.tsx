// =================================================================
// Loom — Main Page
// =================================================================
// Three-panel shell: [Sidebar] [Main canvas] [Detail panel].
// Main canvas switches viewMode (explorer, chart, query, dive, monitor) or the expanded dashboard board.
// =================================================================

"use client";

import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import { useShallow } from "zustand/react/shallow";
import { useLoomStore } from "@/lib/store";
import { viewModeName } from "@/lib/viewModes";
import type { DashboardSlot, DashboardLayoutTemplate, ViewMode } from "@/lib/store";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { DetailPanel } from "@/components/DetailPanel";
const PreviewFooter = dynamic(
  () => import("@/components/PreviewFooter").then((m) => m.PreviewFooter),
  { ssr: false },
);
import { ThemeApplicator } from "@/components/ThemeApplicator";
import { WebServiceWorker } from "@/components/WebServiceWorker";
const DeployMismatchBanner = dynamic(
  () => import("@/components/DeployMismatchBanner").then((m) => m.DeployMismatchBanner),
  { ssr: false },
);
import { OfflineBanner } from "@/components/OfflineBanner";
import { HydrateStore } from "@/components/HydrateStore";
const MonitorRunner = dynamic(
  () => import("@/components/MonitorRunner").then((m) => m.MonitorRunner),
  { ssr: false },
);
const QuickWatchHost = dynamic(
  () => import("@/components/monitor/QuickWatch").then((m) => m.QuickWatchHost),
  { ssr: false },
);
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Toast } from "@/components/Toast";
import { requestWhatsNew } from "@/lib/appEvents";
const SuiteMenu = dynamic(
  () => import("@/components/SuiteMenu").then((m) => m.SuiteMenu),
  { ssr: false },
);
import { Dialog } from "@/components/ui/Dialog";
import { useMobileLiveEdit, useShellMode, MOBILE_LIVE_EDIT_SHEET } from "@/lib/useMediaQuery";
import {
  applyShellModeTransition,
  dashboardGridClass,
  dashboardGridStyle,
  readDesktopPrefsFromSession,
  shellModeFromWidth,
  writeDesktopPrefsToSession,
  type ShellMode,
} from "@/lib/shellLayout";
import { WebSessionResume } from "@/components/WebSessionResume";
const NeoSpaceIngest = dynamic(
  () => import("@/components/NeoSpaceIngest").then((m) => m.NeoSpaceIngest),
  { ssr: false },
);
import { createGitHubIssue, getGitHubNewIssueUrl, isTauri, openExternalUrl } from "@/lib/tauri";
import { endShareReadyAspect } from "@/lib/shareReadySession";
import { exitChartFocus, onFullscreenChange, toggleChartFocus } from "@/lib/chartFocus";
import { SegThumb } from "@/components/SegThumb";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { useShellInertWhileModals } from "@/lib/shellInert";
import EmptyState from "@/components/EmptyState";

const viewSkeleton = (
  <div className="loom-panel loom-shimmer flex-1 min-h-[12rem]" aria-hidden />
);

const ExplorerView = dynamic(() => import("@/components/ExplorerView").then((m) => m.ExplorerView), {
  ssr: false,
  loading: () => viewSkeleton,
});
const ChartView = dynamic(() => import("@/components/ChartView").then((m) => m.ChartView), {
  ssr: false,
  loading: () => viewSkeleton,
});
const QueryView = dynamic(() => import("@/components/QueryView").then((m) => m.QueryView), {
  ssr: false,
  loading: () => viewSkeleton,
});
const DiveView = dynamic(() => import("@/components/DiveView").then((m) => m.DiveView), {
  ssr: false,
  loading: () => viewSkeleton,
});
const MonitorView = dynamic(() => import("@/components/MonitorView").then((m) => m.MonitorView), {
  ssr: false,
  loading: () => viewSkeleton,
});

const Onboarding = dynamic(() => import("@/components/Onboarding").then((m) => m.Onboarding), { ssr: false });
const WhatsNew = dynamic(() => import("@/components/WhatsNew").then((m) => m.WhatsNew), { ssr: false });
const ShareSheet = dynamic(() => import("@/components/ShareSheet").then((m) => m.ShareSheet), { ssr: false });
const VizSwipeDeck = dynamic(() => import("@/components/VizSwipeDeck").then((m) => m.VizSwipeDeck), { ssr: false });
const PromptDialog = dynamic(() => import("@/components/PromptDialog").then((m) => m.PromptDialog), { ssr: false });
const FeedbackNotes = dynamic(() => import("@/components/FeedbackNotes").then((m) => m.FeedbackNotes), { ssr: false });
const CommunityThread = dynamic(() => import("@/components/CommunityThread").then((m) => m.CommunityThread), { ssr: false });
const GlobalFileDropOverlay = dynamic(() => import("@/components/GlobalFileDropOverlay").then((m) => m.GlobalFileDropOverlay), { ssr: false });

function OccasionalOverlays() {
  const shareSheetOpen = useLoomStore((s) => s.shareSheetOpen);
  const vizSwipeOpen = useLoomStore((s) => s.vizSwipeOpen);
  const promptDialog = useLoomStore((s) => s.promptDialog);
  const socialOpen = useLoomStore((s) => s.socialOpen);
  return (
    <>
      <Onboarding />
      <WhatsNew />
      {shareSheetOpen && <ShareSheet />}
      {vizSwipeOpen && <VizSwipeDeck />}
      {promptDialog && <PromptDialog />}
      {socialOpen && <CommunityThread />}
      <FeedbackNotes />
      <GlobalFileDropOverlay />
    </>
  );
}

function ariaModalOpen(): boolean {
  return typeof document !== "undefined" && !!document.querySelector('[aria-modal="true"]');
}

/** Open a URL: in Tauri use backend (default browser), in web use new tab. */
async function openUrl(url: string): Promise<void> {
  if (isTauri()) {
    await openExternalUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** Dashboard canvas: full-width grid of view cards when dashboard is expanded. */
function DashboardCanvas({ onCollapse }: { onCollapse: () => void }) {
  const {
    dashboards,
    activeDashboardId,
    tableViews,
    chartViews,
    queryViews,
    querySnapshots,
    applyTableView,
    applyChartView,
    applyQueryView,
    applyQuerySnapshot,
    setViewMode,
    setPanelTab,
    setDashboardRefresh,
    patchDashboard,
    updateDashboardSlot,
    setPromptDialog,
    previewCapture,
    setToast
  } = useLoomStore(
    useShallow((s) => ({
      dashboards: s.dashboards,
      activeDashboardId: s.activeDashboardId,
      tableViews: s.tableViews,
      chartViews: s.chartViews,
      queryViews: s.queryViews,
      querySnapshots: s.querySnapshots,
      applyTableView: s.applyTableView,
      applyChartView: s.applyChartView,
      applyQueryView: s.applyQueryView,
      applyQuerySnapshot: s.applyQuerySnapshot,
      setViewMode: s.setViewMode,
      setPanelTab: s.setPanelTab,
      setDashboardRefresh: s.setDashboardRefresh,
      patchDashboard: s.patchDashboard,
      updateDashboardSlot: s.updateDashboardSlot,
      setPromptDialog: s.setPromptDialog,
      previewCapture: s.previewCapture,
      setToast: s.setToast,
    })),
  );
  const active = dashboards.find((d) => d.id === activeDashboardId);
  const [focusedSlot, setFocusedSlot] = useState<DashboardSlot | null>(null);
  const focusedSlotRef = useRef<HTMLDivElement>(null);
  const focusedBackRef = useRef<HTMLButtonElement>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  useFocusTrap(focusedSlotRef, !!focusedSlot);
  const shellMode = useShellMode();
  const capturingThis =
    !!previewCapture && !!active && previewCapture.dashboardId === active.id;

  const getSlotLabel = (viewType: DashboardSlot["viewType"], viewId: string) => {
    if (viewType === "kpi") return "KPI";
    if (viewType === "note") return "Note";
    if (viewType === "table") return tableViews.find((x) => x.id === viewId)?.name ?? viewId;
    if (viewType === "chart") return chartViews.find((x) => x.id === viewId)?.name ?? viewId;
    if (viewType === "snapshot") return querySnapshots.find((x) => x.id === viewId)?.name ?? viewId;
    return queryViews.find((x) => x.id === viewId)?.name ?? viewId;
  };

  const getSlotSource = (viewType: DashboardSlot["viewType"], viewId: string): string | null => {
    if (viewType === "kpi" || viewType === "note") return null;
    if (viewType === "chart") return chartViews.find((x) => x.id === viewId)?.fileName ?? null;
    if (viewType === "table") return tableViews.find((x) => x.id === viewId)?.name ?? null;
    if (viewType === "query") return queryViews.find((x) => x.id === viewId)?.name ?? null;
    return querySnapshots.find((x) => x.id === viewId)?.name ?? null;
  };

  const handleApply = (viewType: DashboardSlot["viewType"], viewId: string) => {
    if (viewType === "kpi" || viewType === "note") return;
    if (viewType === "table") applyTableView(viewId);
    else if (viewType === "chart") applyChartView(viewId);
    else if (viewType === "query") applyQueryView(viewId);
    else applyQuerySnapshot(viewId);
    // apply* already collapses the dashboard canvas; land in the live editor view
    setViewMode(viewType === "table" || viewType === "snapshot" ? "explorer" : viewType === "chart" ? "chart" : "query");
    setPanelTab(viewType === "table" || viewType === "snapshot" ? "stats" : viewType === "chart" ? "chart" : "stats");
    onCollapse();
  };

  const runLiveDashboardRefresh = useCallback(async () => {
    if (!active) return;
    const { refreshDashboardById } = await import("@/lib/dashboardRefresh");
    const { queryRan } = await refreshDashboardById(active.id);
    if (queryRan > 0) useLoomStore.getState().setToast(`Re-ran ${queryRan} query slot${queryRan === 1 ? "" : "s"}`);
  }, [active]);

  useEffect(() => {
    if (!active?.refreshInterval || active.refreshInterval === "manual") return;
    const msMap: Record<string, number> = {
      "1m": 60_000,
      "5m": 300_000,
      "15m": 900_000,
      "1h": 3_600_000,
      "1d": 86_400_000,
    };
    const ms = msMap[active.refreshInterval];
    if (!ms) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void runLiveDashboardRefresh();
    }, ms);
    return () => window.clearInterval(id);
  }, [active?.id, active?.refreshInterval, runLiveDashboardRefresh]);

  const editSlotField = (
    slot: DashboardSlot,
    field: "takeaway" | "noteBody" | "kpiValue" | "kpiLabel",
    title: string,
    current: string,
  ) => {
    if (!active) return;
    setPromptDialog({
      title,
      defaultValue: current,
      onConfirm: (value) => {
        updateDashboardSlot(active.id, slot.id, { [field]: (value ?? "").trim() });
        setToast("Updated");
      },
    });
  };

  const openLiveView = (slot: DashboardSlot) => {
    if (active?.cohortTimeWindow && active.cohortTimeWindow !== "all" && active.cohortTimeField) {
      useLoomStore.getState().setViewTimeWindow(active.cohortTimeField, active.cohortTimeWindow);
    }
    handleApply(slot.viewType, slot.viewId);
    setFocusedSlot(null);
    setToast(
      slot.viewType === "chart"
        ? "Opened live chart"
        : slot.viewType === "query"
          ? "Opened query"
          : `Opened in ${viewModeName("explorer")}`,
    );
  };

  const handleBackFromFocus = useCallback(() => setFocusedSlot(null), [setFocusedSlot]);

  useEffect(() => {
    if (!focusedSlot) return;
    const t = window.requestAnimationFrame(() => focusedBackRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleBackFromFocus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.cancelAnimationFrame(t);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [focusedSlot, handleBackFromFocus]);

  if (!active) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 p-8 text-center">
        <p className="text-sm text-loom-muted">No dashboard selected</p>
        <p className="text-2xs text-loom-muted mt-1">Open the Dashboards tab in the panel and select or create one.</p>
        <button type="button" onClick={onCollapse} className="mt-4 text-xs min-h-9 px-3 rounded-md border border-loom-border text-loom-muted hover:text-loom-text">
          Hide board
        </button>
      </div>
    );
  }

  const refreshIntervalOptions: { value: typeof active.refreshInterval; label: string }[] = [
    { value: "manual", label: "Manual" },
    { value: "1m", label: "1 min" },
    { value: "5m", label: "5 min" },
    { value: "15m", label: "15 min" },
    { value: "1h", label: "1 hour" },
    { value: "1d", label: "1 day" },
  ];
  const lastRefreshed = active.lastRefreshedAt ? new Date(active.lastRefreshedAt) : null;

  const layout = (active.layoutTemplate ?? "auto") as DashboardLayoutTemplate;
  const gridClass = dashboardGridClass(layout, shellMode);
  const gridStyle = dashboardGridStyle(layout, shellMode) as React.CSSProperties | undefined;
  const allowHeroSpans = shellMode === "desktop";

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-loom-border bg-loom-surface/50 flex-shrink-0 flex-wrap">
        <h2 className="text-sm font-semibold text-loom-text min-w-0 truncate">{active.name}</h2>
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={active.refreshInterval ?? "manual"}
            onChange={(e) => setDashboardRefresh(active.id, (e.target.value as typeof active.refreshInterval) || "manual")}
            className="text-xs min-h-9 px-2 py-1.5 rounded border border-loom-border bg-loom-surface text-loom-text"
            aria-label="Refresh interval"
          >
            {refreshIntervalOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setToast("Refreshing live dashboard feeds…");
              void runLiveDashboardRefresh().then(() => setToast("Dashboard refreshed"));
            }}
            className="text-xs min-h-9 px-2.5 rounded-md border border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
            title="Re-poll live feeds and refresh dashboard timestamp"
          >
            Refresh
          </button>
          <button
            type="button"
            disabled={!!previewCapture}
            onClick={async () => {
              setToast("Recapturing all chart previews…");
              const { captureStoryDashboardPreviews } = await import("@/lib/captureStoryPreviews");
              await captureStoryDashboardPreviews(active.id);
            }}
            className="text-xs min-h-9 px-2.5 rounded-md border border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated disabled:opacity-50"
            title="Re-render PNG thumbnails for every chart in this story"
          >
            Recapture
          </button>
          {lastRefreshed && (
            <span className="text-2xs text-loom-muted hidden sm:inline" title={lastRefreshed.toLocaleString()}>
              Updated {lastRefreshed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              if (!active) return;
              const st = useLoomStore.getState();
              patchDashboard(active.id, {
                cohortTimeField: st.viewTimeField,
                cohortTimeWindow: st.viewTimeWindow,
              });
              setToast("Board cohort saved from current view");
            }}
            className="text-xs min-h-9 px-2.5 rounded-md border border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
            title="Remember the current time window for every slot"
          >
            Save cohort
          </button>
          <button
            type="button"
            onClick={() => {
              if (!active) return;
              if (active.slots.length === 0) {
                setToast("Add a card before sharing this board");
                return;
              }
              useLoomStore.getState().setPanelTab("export");
              useLoomStore.getState().setPanelOpen(true);
              setToast("Export or publish this dashboard from the Export tab");
            }}
            className="text-xs min-h-9 px-2.5 rounded-md border border-loom-accent/40 text-loom-accent hover:bg-loom-accent/10"
            title="Publish or export this dashboard"
          >
            Share board
          </button>
          <button
            type="button"
            onClick={onCollapse}
            className="text-xs min-h-9 px-2.5 rounded-md border border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
            title="Hide board and return to editing slots"
          >
            Hide board
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {active.slots.length === 0 ? (
          <EmptyState title="No views in this dashboard">
            Add a table, chart, query, snapshot, KPI, or note from the Dashboards tab. KPI and Note slots show on the living board and in carousel exports.
          </EmptyState>
        ) : (
          <div
            inert={focusedSlot ? true : undefined}
            className={layout === "1+2" ? "grid gap-3" : `grid ${gridClass} gap-3`}
            style={gridStyle}
          >
            {active.slots.map((slot, idx) => {
              const label = getSlotLabel(slot.viewType, slot.viewId);
              const chartView = slot.viewType === "chart" ? chartViews.find((x) => x.id === slot.viewId) : null;
              const snapshotUrl = chartView?.snapshotImageDataUrl ?? null;
              const is1p2First = allowHeroSpans && layout === "1+2" && idx === 0;
              const isStreamHero = allowHeroSpans && layout === "stream" && idx === 0;
              const isChart = slot.viewType === "chart";
              const waitingPreview = isChart && !snapshotUrl;
              const busy = retryingId === slot.viewId || (capturingThis && waitingPreview);
              return (
                // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- dashboard slot reorder (drag-and-drop)
                <div
                  key={slot.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", slot.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromId = e.dataTransfer.getData("text/plain");
                    if (!fromId || fromId === slot.id) return;
                    const slots = [...active.slots];
                    const from = slots.findIndex((s) => s.id === fromId);
                    const to = idx;
                    if (from < 0 || from === to) return;
                    const [moved] = slots.splice(from, 1);
                    slots.splice(to, 0, moved!);
                    useLoomStore.getState().setDashboardSlots(active.id, slots);
                  }}
                  className={`loom-card p-3 text-left border border-loom-border rounded-lg flex flex-col ${
                    slot.viewType === "kpi" || slot.viewType === "note" ? "min-h-[120px]" : "min-h-[140px] aspect-[4/3]"
                  } hover:border-loom-accent/50 transition-colors`}
                  style={
                    slot.colSpan && slot.colSpan > 1 && allowHeroSpans
                      ? { gridColumn: `span ${slot.colSpan}` }
                      : is1p2First
                        ? { gridRow: "span 2" }
                        : isStreamHero
                          ? { gridColumn: "span 2", gridRow: "span 1" }
                          : undefined
                  }
                >
                  <div className="flex items-center justify-between gap-1 shrink-0">
                    <span className="text-2xs font-medium text-loom-muted uppercase tracking-wider flex items-center gap-1.5 min-w-0 truncate">
                      {slot.viewType}
                      {slot.refreshedAt != null && (
                        <span className="normal-case font-mono text-[10px] text-loom-accent" title={new Date(slot.refreshedAt).toLocaleString()}>
                          fresh {new Date(slot.refreshedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`Move ${label} left`}
                        title="Move left"
                        onClick={() => {
                          if (idx === 0) return;
                          const next = [...active.slots];
                          const [moved] = next.splice(idx, 1);
                          next.splice(idx - 1, 0, moved!);
                          useLoomStore.getState().setDashboardSlots(active.id, next);
                        }}
                        className="text-[11px] text-loom-muted hover:text-loom-text disabled:opacity-30 px-1 min-h-7 rounded"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        disabled={idx === active.slots.length - 1}
                        aria-label={`Move ${label} right`}
                        title="Move right"
                        onClick={() => {
                          if (idx >= active.slots.length - 1) return;
                          const next = [...active.slots];
                          const [moved] = next.splice(idx, 1);
                          next.splice(idx + 1, 0, moved!);
                          useLoomStore.getState().setDashboardSlots(active.id, next);
                        }}
                        className="text-[11px] text-loom-muted hover:text-loom-text disabled:opacity-30 px-1 min-h-7 rounded"
                      >
                        →
                      </button>
                      {allowHeroSpans && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextSpan = ((slot.colSpan ?? 1) % 3 + 1) as 1 | 2 | 3;
                            useLoomStore.getState().updateDashboardSlot(active.id, slot.id, { colSpan: nextSpan });
                          }}
                          className="text-[10px] font-mono text-loom-muted hover:text-loom-text px-1 rounded border border-transparent hover:border-loom-border"
                          title="Cycle card width (1× / 2× / 3×)"
                        >
                          {slot.colSpan ?? 1}×
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${label}`}
                        title="Remove card"
                        onClick={() => useLoomStore.getState().removeDashboardSlot(active.id, slot.id)}
                        className="text-[12px] text-loom-muted hover:text-loom-danger px-1 min-h-7 rounded"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  {slot.viewType === "dive" ? (
                    <div className="mt-1 flex-1 min-h-0 flex flex-col items-center justify-center gap-2 rounded bg-loom-bg/40 p-3 text-center">
                      <span className="text-xs font-medium text-loom-text">{slot.kpiLabel || "Saved Dive"}</span>
                      <button
                        type="button"
                        className="loom-btn-ghost text-2xs border border-loom-accent/40 text-loom-accent px-2.5 py-1"
                        onClick={async () => {
                          if (!slot.diveLink) return;
                          const { decodeDiveLink } = await import("@/lib/dive");
                          const decoded = decodeDiveLink(slot.diveLink);
                          if (decoded) {
                            useLoomStore.getState().setDiveLink(decoded);
                            useLoomStore.getState().setViewMode("dive");
                          }
                        }}
                      >
                        Open in Dive
                      </button>
                    </div>
                  ) : slot.viewType === "note" ? (
                    <button
                      type="button"
                      className="mt-1 flex-1 min-h-0 overflow-auto text-xs text-loom-text/90 whitespace-pre-wrap p-2 rounded bg-loom-bg/40 text-left hover:ring-1 hover:ring-loom-accent/35 w-full"
                      onClick={() => editSlotField(slot, "noteBody", "Edit note", slot.noteBody ?? "")}
                      title="Click to edit"
                    >
                      {slot.noteBody || "Empty note — click to edit"}
                    </button>
                  ) : slot.viewType === "kpi" ? (
                    <button
                      type="button"
                      className="mt-1 flex-1 min-h-0 flex flex-col items-center justify-center rounded bg-loom-bg/40 p-2 text-center hover:ring-1 hover:ring-loom-accent/35 w-full"
                      onClick={() => {
                        setPromptDialog({
                          title: "Edit KPI",
                          defaultValue: slot.kpiValue ?? "—",
                          secondaryField: { label: "Label (optional)", defaultValue: slot.kpiLabel ?? "" },
                          confirmLabel: "Save KPI",
                          onConfirm: (val, nextLabel) => {
                            if (val === null) return;
                            useLoomStore.getState().updateDashboardSlot(active.id, slot.id, {
                              kpiValue: val.trim() || "—",
                              kpiLabel: (nextLabel ?? "").trim() || undefined,
                            });
                          },
                        });
                      }}
                      title="Click to edit KPI value and label"
                    >
                      <span className="text-2xl font-mono font-semibold text-loom-text tabular-nums">{slot.kpiValue ?? "—"}</span>
                      {slot.kpiLabel && <span className="text-2xs text-loom-muted mt-1">{slot.kpiLabel}</span>}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openLiveView(slot)}
                      title="Open live view"
                      className="mt-1 flex-1 min-h-0 w-full rounded overflow-hidden bg-loom-bg/50 flex items-center justify-center hover:ring-1 hover:ring-loom-accent/40 transition-shadow"
                    >
                      {snapshotUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- slot snapshots are data URLs from canvas
                        <img src={snapshotUrl} alt={getSlotLabel(slot.viewType, slot.viewId)} className="w-full h-full object-contain pointer-events-none" />
                      ) : busy ? (
                        <div className="flex flex-col items-center gap-2 px-3">
                          <span className="inline-block w-5 h-5 rounded-full border-2 border-loom-border border-t-loom-accent animate-spin" aria-hidden />
                          <span className="text-2xs text-loom-muted">Loading preview…</span>
                        </div>
                      ) : (
                        <span className="text-2xs text-loom-muted px-2 text-center">Open to view</span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-xs font-medium text-loom-text truncate shrink-0 mt-1.5 text-left hover:text-loom-accent w-full"
                    title={slot.takeaway ? slot.takeaway : "Add takeaway"}
                    onClick={() => editSlotField(slot, "takeaway", "Edit takeaway", slot.takeaway ?? label)}
                  >
                    {slot.takeaway?.trim() ? slot.takeaway : label}
                  </button>
                  {slot.takeaway && (
                    <p className="text-2xs text-loom-muted line-clamp-2 shrink-0 mt-0.5">{slot.takeaway}</p>
                  )}
                  <div className="flex items-center justify-between gap-1.5 mt-1 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => openLiveView(slot)}
                      className="text-xs min-h-9 px-2 rounded-md text-loom-accent hover:bg-loom-accent/10 font-medium"
                    >
                      {isChart ? "Open chart" : slot.viewType === "query" ? "Open query" : "Open"}
                    </button>
                    <div className="flex items-center gap-1">
                      {snapshotUrl && (
                        <button
                          type="button"
                          className="text-xs min-h-9 px-2 rounded-md text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
                          onClick={() => setFocusedSlot(slot)}
                          title="Fullscreen snapshot preview"
                        >
                          Preview
                        </button>
                      )}
                      {isChart && !busy && (
                        <button
                          type="button"
                          className="text-xs min-h-9 px-2 rounded-md text-loom-muted hover:text-loom-accent hover:bg-loom-accent/10 disabled:opacity-50"
                          disabled={!!previewCapture || retryingId !== null}
                          onClick={async () => {
                            setRetryingId(slot.viewId);
                            try {
                              const { captureChartViewPreview } = await import("@/lib/captureStoryPreviews");
                              const ok = await captureChartViewPreview(slot.viewId);
                              useLoomStore.getState().setDashboardsExpanded(true);
                              setToast(ok ? "Preview updated" : "Preview failed — open chart and try again");
                            } finally {
                              setRetryingId(null);
                            }
                          }}
                        >
                          {snapshotUrl ? "Recapture" : "Retry"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Focused slot modal: chart/content without editing UI, with Back to dashboard */}
        {focusedSlot && (
          <div
            ref={focusedSlotRef}
            className="fixed inset-0 z-50 flex flex-col bg-loom-bg"
            role="dialog"
            aria-modal="true"
            aria-label="Focused view"
            tabIndex={-1}
          >
            <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-[calc(0.5rem+var(--safe-top))] border-b border-loom-border bg-loom-surface/80 shrink-0">
              <button
                ref={focusedBackRef}
                type="button"
                onClick={handleBackFromFocus}
                className="text-xs px-3 py-1.5 max-md:min-h-11 rounded border border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
              >
                ← Back to dashboard
              </button>
              <p className="text-sm font-medium text-loom-text truncate flex-1 text-center">
                {getSlotLabel(focusedSlot.viewType, focusedSlot.viewId)}
              </p>
              <button
                type="button"
                onClick={() => openLiveView(focusedSlot)}
                className="text-xs px-3 py-1.5 max-md:min-h-11 rounded border border-loom-accent bg-loom-accent/10 text-loom-accent hover:bg-loom-accent/20 font-medium shrink-0"
              >
                Open live
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-4">
              {focusedSlot.viewType === "chart" && (() => {
                const cv = chartViews.find((x) => x.id === focusedSlot.viewId);
                const url = cv?.snapshotImageDataUrl ?? null;
                if (url) {
                  return (
                    // eslint-disable-next-line @next/next/no-img-element -- chart snapshot is a data URL from canvas
                    <img
                      src={url}
                      alt={getSlotLabel(focusedSlot.viewType, focusedSlot.viewId)}
                      className="max-w-full max-h-full object-contain shadow-lg rounded"
                    />
                  );
                }
                return (
                  <div className="flex flex-col items-center gap-3">
                    <p className="text-sm text-loom-muted">No preview for this chart.</p>
                    <button
                      type="button"
                      onClick={() => openLiveView(focusedSlot)}
                      className="text-xs px-3 py-1.5 rounded border border-loom-accent text-loom-accent hover:bg-loom-accent/10"
                    >
                      Open live chart
                    </button>
                  </div>
                );
              })()}
              {focusedSlot.viewType !== "chart" && (
                <div className="flex flex-col items-center gap-3">
                  <p className="text-sm text-loom-muted">{getSlotLabel(focusedSlot.viewType, focusedSlot.viewId)}</p>
                  {getSlotSource(focusedSlot.viewType, focusedSlot.viewId) && (
                    <p className="text-2xs text-loom-muted">{getSlotSource(focusedSlot.viewType, focusedSlot.viewId)}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => openLiveView(focusedSlot)}
                    className="text-xs px-3 py-1.5 rounded border border-loom-accent text-loom-accent hover:bg-loom-accent/10"
                  >
                    Open live
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Home() {
  const {
    viewMode,
    setViewMode,
    dataSourcesExpanded: sourcesFlag,
    sidebarOpen,
    dashboardsExpanded,
    previewCapture,
    socialExportReady,
    selectedFilePath,
    activeChartId,
  } = useLoomStore(
    useShallow((s) => ({
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      dataSourcesExpanded: s.dataSourcesExpanded,
      sidebarOpen: s.sidebarOpen,
      dashboardsExpanded: s.dashboardsExpanded,
      previewCapture: s.previewCapture,
      socialExportReady: s.socialExportReady,
      selectedFilePath: s.selectedFile?.path ?? null,
      activeChartId: s.activeChart?.id ?? null,
    })),
  );
  // Sources only take over the canvas while the sidebar showing them is open.
  const dataSourcesExpanded = sourcesFlag && sidebarOpen;
  return (
    <>
      <ThemeApplicator />
      <WebServiceWorker />
      <DeployMismatchBanner />
      <OfflineBanner />
      <HydrateStore />
      <MonitorRunner />
      <QuickWatchHost />
      <WebSessionResume />
      <NeoSpaceIngest />
      <ErrorBoundary resetKeys={[viewMode, selectedFilePath ?? "", activeChartId ?? ""]}>
        <HomeContent
          viewMode={viewMode}
          setViewMode={setViewMode}
          dataSourcesExpanded={dataSourcesExpanded}
          dashboardsExpanded={dashboardsExpanded}
          previewCapture={previewCapture}
          socialExportReady={socialExportReady}
        />
      </ErrorBoundary>
      <OccasionalOverlays />
      <Toast />
    </>
  );
}

const PANEL_TABS = ["stats", "chart", "export", "dashboards", "settings"] as const;

/** GitHub issue bodies must stay small; base64 images blow past limits quickly. */
const FEEDBACK_IMAGE_MAX_MARKDOWN_CHARS = 48_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error ?? new Error("Could not read file"));
    r.readAsDataURL(file);
  });
}

/** Resize / re-encode as JPEG so data URL fits in issue body (best-effort). */
async function shrinkImageDataUrlForGithub(dataUrl: string, maxLen: number): Promise<string | null> {
  if (typeof Image === "undefined" || typeof document === "undefined") {
    return dataUrl.length <= maxLen ? dataUrl : null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let maxSide = 1280;
      let quality = 0.82;
      const encode = (): string => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (w <= 0 || h <= 0) return "";
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        if (!ctx) return "";
        ctx.drawImage(img, 0, 0, cw, ch);
        return canvas.toDataURL("image/jpeg", quality);
      };
      let out = encode();
      while (out.length > maxLen && maxSide > 400) {
        maxSide = Math.round(maxSide * 0.72);
        quality = Math.max(0.35, quality - 0.12);
        out = encode();
      }
      resolve(out && out.length <= maxLen ? out : null);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function HomeContent({
  viewMode,
  setViewMode,
  dataSourcesExpanded,
  dashboardsExpanded,
  previewCapture,
  socialExportReady,
}: {
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  dataSourcesExpanded: boolean;
  dashboardsExpanded: boolean;
  previewCapture: {
    dashboardId: string;
    current: number;
    total: number;
    label: string;
  } | null;
  socialExportReady: boolean;
}) {
  const chartFocus = useLoomStore((s) => s.chartFocus);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const helpCloseRef = useRef<HTMLButtonElement>(null);
  const liveEdit = useMobileLiveEdit();
  const [helpTab, setHelpTab] = useState<"shortcuts" | "feedback">("shortcuts");
  const [feedbackTitle, setFeedbackTitle] = useState("");
  const [feedbackBody, setFeedbackBody] = useState("");
  const [feedbackImage, setFeedbackImage] = useState<File | null>(null);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const feedbackFileRef = useRef<HTMLInputElement>(null);
  const setPanelTab = useLoomStore((s) => s.setPanelTab);
  const setToast = useLoomStore((s) => s.setToast);
  useShellInertWhileModals();

  // Phone / tablet / desktop chrome — restore docks after Split View / Stage Manager
  const shellMode = useShellMode();
  const shellModeRef = useRef<ShellMode | null>(null);
  const sidebarOpen = useLoomStore((s) => s.sidebarOpen);
  const panelOpen = useLoomStore((s) => s.panelOpen);

  useLayoutEffect(() => {
    // Hydration reports the 1280px server width for one render; on a touch phone that
    // reads as "tablet" (panel open), and tablet → phone then kept the panel open.
    // Decide from the live viewport so cold loads start in the real mode.
    const mode = shellModeFromWidth(window.innerWidth);
    const prev = shellModeRef.current;
    if (prev === mode) return;
    const next = applyShellModeTransition({
      prevMode: prev,
      nextMode: mode,
      desktopPrefs: readDesktopPrefsFromSession(),
      current: { sidebarOpen, panelOpen },
    });
    useLoomStore.setState(next);
    shellModeRef.current = mode;
  }, [shellMode, sidebarOpen, panelOpen]);

  useEffect(() => {
    if (shellMode !== "desktop" || shellModeFromWidth(window.innerWidth) !== "desktop") return;
    writeDesktopPrefsToSession({ sidebarOpen, panelOpen });
  }, [shellMode, sidebarOpen, panelOpen]);

  useEffect(() => {
    const onHelp = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail as {
        tab?: "shortcuts" | "feedback";
        feedbackTitle?: string;
        feedbackBody?: string;
      } | undefined : undefined;
      setShortcutsOpen(true);
      setHelpTab(detail?.tab ?? "shortcuts");
      if (detail?.feedbackTitle) setFeedbackTitle(detail.feedbackTitle);
      if (detail?.feedbackBody) setFeedbackBody(detail.feedbackBody);
    };
    window.addEventListener("loom-help", onHelp);
    return () => window.removeEventListener("loom-help", onHelp);
  }, []);

  useEffect(() => {
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!chartFocus) return;
    if (viewMode !== "chart" || dataSourcesExpanded || dashboardsExpanded || socialExportReady) exitChartFocus();
  }, [chartFocus, viewMode, dataSourcesExpanded, dashboardsExpanded, socialExportReady]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const s = useLoomStore.getState();
      if (s.viewMode !== "chart") return;
      if (e.shiftKey && s.chartEditRedoStack.length > 0) {
        e.preventDefault();
        s.redoChartEdit();
      } else if (!e.shiftKey && s.chartEditUndoStack.length > 0) {
        e.preventDefault();
        s.undoChartEdit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing =
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable);

      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) {
        setShortcutsOpen((o) => !o);
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        setShortcutsOpen(false);
        if (ariaModalOpen()) return;
        if (useLoomStore.getState().chartFocus) {
          exitChartFocus();
          e.preventDefault();
          return;
        }
        if (useLoomStore.getState().socialExportReady) {
          endShareReadyAspect();
          useLoomStore.getState().setSocialExportReady(false);
          useLoomStore.getState().setSocialExportTarget(null);
        }
        return;
      }
      if (ariaModalOpen()) return;
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.key >= "1" && e.key <= "5") {
        const i = parseInt(e.key, 10) - 1;
        if (i >= 0 && i < PANEL_TABS.length) {
          setPanelTab(PANEL_TABS[i]);
          e.preventDefault();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key >= "1" && e.key <= "6") {
        return;
      }
      if (e.metaKey || e.ctrlKey) return;
      if (typing) return;

      switch (e.key) {
        case "1":
          setViewMode("explorer");
          break;
        case "2":
          setViewMode("chart");
          break;
        case "3":
          setViewMode("query");
          break;
        case "4":
          setViewMode("dive");
          break;
        case "5":
          setViewMode("monitor");
          break;
        case "[":
          useLoomStore.getState().toggleSidebar();
          e.preventDefault();
          break;
        case "]":
          useLoomStore.getState().togglePanel();
          e.preventDefault();
          break;
        case "f":
        case "F":
          if (!e.altKey && !e.shiftKey && useLoomStore.getState().viewMode === "chart") {
            if (!toggleChartFocus()) useLoomStore.getState().setToast("Open a chart to go full screen");
            e.preventDefault();
          }
          break;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setViewMode, setPanelTab]);

  const handleFeedbackSubmit = async () => {
    const title = feedbackTitle.trim() || "Loom feedback";
    const body = feedbackBody.trim() || "(no description)";
    if (!title && !body) return;
    setFeedbackSubmitting(true);
    try {
      let imageBase64: string | null = null;
      if (feedbackImage) {
        try {
          let dataUrl = await readFileAsDataUrl(feedbackImage);
          if (dataUrl.length > FEEDBACK_IMAGE_MAX_MARKDOWN_CHARS) {
            const smaller = await shrinkImageDataUrlForGithub(dataUrl, FEEDBACK_IMAGE_MAX_MARKDOWN_CHARS);
            if (smaller) {
              dataUrl = smaller;
              setToast("Screenshot was resized for GitHub.");
            } else {
              setToast("Screenshot too large for GitHub; opening issue without it — add the image on the issue page.");
              dataUrl = "";
            }
          }
          imageBase64 = dataUrl.length > 0 ? dataUrl : null;
        } catch (err) {
          console.error("Feedback image read failed:", err);
          setToast("Could not read that image. Try PNG or JPEG.");
        }
      }
      try {
        const url = await createGitHubIssue(title, body, imageBase64);
        setToast("Issue created!");
        await openUrl(url);
        setFeedbackTitle("");
        setFeedbackBody("");
        setFeedbackImage(null);
        if (feedbackFileRef.current) feedbackFileRef.current.value = "";
        setShortcutsOpen(false);
      } catch (e) {
        console.error("createGitHubIssue:", e);
        const url = getGitHubNewIssueUrl(title, body);
        await openUrl(url);
        setToast(
          feedbackImage && imageBase64
            ? "GitHub returned an error (often body too large). Browser opened — paste your screenshot there."
            : feedbackImage
              ? "Open the issue and paste your screenshot (Ctrl+V or drag the file)."
              : "Opening GitHub to submit feedback",
        );
      }
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  return (
    <div className={`flex flex-col h-dvh max-h-dvh w-screen bg-loom-bg transition-theme overflow-hidden ${chartFocus ? "loom-focus-mode" : ""}`}>
      <SegThumb />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-[300] focus:left-4 focus:top-[calc(var(--safe-top)+0.5rem)] focus:px-3 focus:py-2 focus:rounded-md focus:bg-loom-surface focus:border focus:border-loom-border focus:text-sm focus:text-loom-text"
      >
        Skip to main content
      </a>
      {dataSourcesExpanded && (
        <a
          href="#data-library"
          className="sr-only focus:not-sr-only focus:absolute focus:z-[300] focus:left-4 focus:top-[calc(var(--safe-top)+3rem)] focus:px-3 focus:py-2 focus:rounded-md focus:bg-loom-surface focus:border focus:border-loom-border focus:text-sm focus:text-loom-text"
        >
          Skip to data library
        </a>
      )}
      <h1 className="sr-only">Loom — data storytelling</h1>
      <Dialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        ariaLabel="Help: shortcuts and feedback"
        initialFocusRef={helpCloseRef}
        zIndex={50}
        panelClassName="max-w-md p-4 sm:p-5 space-y-3.5 max-h-[min(90dvh,40rem)] overflow-y-auto"
      >
            <div className="flex items-center justify-between gap-2">
              <div className="loom-seg">
                <button
                  type="button"
                  onClick={() => setHelpTab("shortcuts")}
                  aria-pressed={helpTab === "shortcuts"}
                  className="loom-seg-item"
                >
                  Shortcuts
                </button>
                <button
                  type="button"
                  onClick={() => setHelpTab("feedback")}
                  aria-pressed={helpTab === "feedback"}
                  className="loom-seg-item"
                >
                  Feedback
                </button>
              </div>
              <button
                ref={helpCloseRef}
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="loom-btn-ghost p-1.5 rounded-md min-h-9 min-w-9"
                aria-label="Close help"
              >
                ×
              </button>
            </div>

            {helpTab === "shortcuts" && (
              <ul className="text-xs text-loom-text space-y-2.5 leading-relaxed">
                <li><kbd className="loom-kbd">1</kbd> Explorer · <kbd className="loom-kbd">2</kbd> Chart · <kbd className="loom-kbd">3</kbd> Query · <kbd className="loom-kbd">4</kbd> Dive · <kbd className="loom-kbd">5</kbd> Monitor</li>
                <li><kbd className="loom-kbd">⌥1</kbd>–<kbd className="loom-kbd">⌥5</kbd> Panel tabs (Stats → Settings)</li>
                <li><kbd className="loom-kbd">[</kbd> Sidebar · <kbd className="loom-kbd">]</kbd> Right panel · <kbd className="loom-kbd">F</kbd> Full screen chart · <kbd className="loom-kbd">Esc</kbd> Leave it</li>
                <li className="pt-1 text-loom-muted font-medium text-2xs uppercase tracking-wider">Dot charts</li>
                <li>Two-finger scroll pans · pinch / mouse wheel zooms toward cursor · double-click resets</li>
                <li className="md:hidden">On phone: the chart fills the screen · swipe ideas to keep or skip · Edit changes what’s on the chart</li>
                <li><kbd className="loom-kbd">+</kbd>/<kbd className="loom-kbd">−</kbd> Zoom · <kbd className="loom-kbd">0</kbd> Reset · arrows pan (Shift = faster)</li>
                <li><kbd className="loom-kbd">V</kbd> Pan · <kbd className="loom-kbd">C</kbd> Crosshair · <kbd className="loom-kbd">G</kbd> Lasso</li>
                <li><kbd className="loom-kbd">Shift</kbd>+drag brush select · <kbd className="loom-kbd">L</kbd> Link tooltip · <kbd className="loom-kbd">Esc</kbd> Clear</li>
                <li className="pt-1"><kbd className="loom-kbd">⌘K</kbd> Search & commands · <kbd className="loom-kbd">⌘</kbd><kbd className="loom-kbd ml-1">Enter</kbd> Run query · <kbd className="loom-kbd">?</kbd> This help</li>
                <li className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShortcutsOpen(false);
                      requestWhatsNew();
                    }}
                    className="text-loom-accent hover:underline"
                  >
                    See what’s new in Loom →
                  </button>
                </li>
              </ul>
            )}

            {helpTab === "feedback" && (
              <div className="space-y-3">
                <p className="text-xs text-loom-muted">Submit feedback or a bug report as a GitHub issue for this repo.</p>
                <label htmlFor="loom-feedback-title" className="sr-only">
                  Issue title
                </label>
                <input
                  id="loom-feedback-title"
                  type="text"
                  placeholder="Title (optional)"
                  value={feedbackTitle}
                  onChange={(e) => setFeedbackTitle(e.target.value)}
                  className="loom-input w-full text-xs px-2 py-1.5"
                />
                <label htmlFor="loom-feedback-body" className="sr-only">
                  Feedback description
                </label>
                <textarea
                  id="loom-feedback-body"
                  placeholder="Describe your feedback or paste a screenshot after opening the issue…"
                  value={feedbackBody}
                  onChange={(e) => setFeedbackBody(e.target.value)}
                  rows={3}
                  className="loom-input w-full text-xs px-2 py-1.5 resize-y min-h-[72px]"
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    ref={feedbackFileRef}
                    id="loom-feedback-screenshot"
                    aria-label="Attach screenshot"
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/gif,image/webp"
                    className="sr-only"
                    onChange={(e) => setFeedbackImage(e.target.files?.[0] ?? null)}
                  />
                  <label
                    htmlFor="loom-feedback-screenshot"
                    className="loom-btn-ghost text-xs px-2 py-1 cursor-pointer shrink-0"
                  >
                    {feedbackImage ? `Attached: ${feedbackImage.name}` : "Attach screenshot"}
                  </label>
                  {feedbackImage && (
                    <button
                      type="button"
                      onClick={() => {
                        setFeedbackImage(null);
                        const el = feedbackFileRef.current;
                        if (el) el.value = "";
                      }}
                      className="text-loom-muted hover:text-loom-text text-xs"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleFeedbackSubmit}
                  disabled={feedbackSubmitting}
                  className="loom-btn-primary w-full text-xs py-1.5"
                >
                  {feedbackSubmitting ? "Submitting…" : "Open GitHub issue"}
                </button>
              </div>
            )}
      </Dialog>
      {/* Top Bar spans full width. The track collapses in chart focus so the chart can grow. */}
      <div className="loom-shell-top" data-loom-shell-inertible>
        <div className="loom-shell-top-inner">
          {!socialExportReady && <TopBar onOpenShortcuts={() => setShortcutsOpen(true)} />}
        </div>
      </div>

      {/* Main Body: Sidebar + Canvas + Panel. When dataSourcesExpanded, sidebar takes over. */}
      <div className="flex flex-1 min-h-0 flex-col">
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Expanded sources: the wrapper must grow too, or the flex-1 sidebar inside collapses to 0. */}
          <div
            className={`loom-shell-side ${dataSourcesExpanded && !socialExportReady ? "flex-1" : ""}`}
            data-loom-shell-inertible
          >
            <div className="loom-shell-side-inner">
              {!socialExportReady && <Sidebar />}
            </div>
          </div>

          {/* Canvas Area — hidden when Data & sources is expanded; shows dashboard when dashboards expanded */}
          <main
            id="main"
            data-loom-shell-inertible
            className={`relative bg-loom-bg overflow-hidden transition-[flex] duration-200 flex flex-col ${dataSourcesExpanded && !socialExportReady ? "w-0 min-w-0 flex-shrink-0" : "flex-1 min-w-0"}`}
            style={liveEdit && !socialExportReady && !chartFocus ? { paddingBottom: MOBILE_LIVE_EDIT_SHEET } : undefined}
          >
            {dashboardsExpanded && !socialExportReady ? (
              <DashboardCanvas onCollapse={() => useLoomStore.getState().setDashboardsExpanded(false)} />
            ) : (
              <>
                {!dataSourcesExpanded && viewMode === "explorer" && !socialExportReady && <ExplorerView />}
                {(!dataSourcesExpanded || socialExportReady) && (viewMode === "chart" || socialExportReady) && <ChartView />}
                {!dataSourcesExpanded && viewMode === "query" && !socialExportReady && <QueryView />}
                {!dataSourcesExpanded && viewMode === "dive" && !socialExportReady && <DiveView />}
                {!dataSourcesExpanded && viewMode === "monitor" && !socialExportReady && <MonitorView />}
              </>
            )}
            {previewCapture && (
              <div
                className="absolute inset-0 z-40 flex items-center justify-center bg-loom-bg/75 backdrop-blur-[2px]"
                role="status"
                aria-live="polite"
                aria-busy="true"
              >
                <div className="loom-card px-5 py-4 flex flex-col items-center gap-3 max-w-sm mx-4 shadow-lg border border-loom-border">
                  <span className="inline-block w-7 h-7 rounded-full border-2 border-loom-border border-t-loom-accent animate-spin" aria-hidden />
                  <p className="text-sm font-medium text-loom-text text-center">Building story previews</p>
                  <p className="text-2xs text-loom-muted text-center leading-relaxed">{previewCapture.label}</p>
                  {previewCapture.total > 0 && (
                    <div className="w-full h-1.5 rounded-full bg-loom-elevated overflow-hidden">
                      <div
                        className="h-full bg-loom-accent transition-[width] duration-300 ease-out"
                        style={{
                          width: `${Math.min(100, (previewCapture.current / previewCapture.total) * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
            {socialExportReady && !previewCapture && (
              <div className="absolute top-2 right-2 z-30 flex items-center gap-2">
                <span className="text-2xs font-mono text-loom-muted bg-loom-surface/90 border border-loom-border rounded px-2 py-1">
                  Share ready · Esc to exit
                </span>
                <button
                  type="button"
                  className="text-2xs px-2 py-1 rounded border border-loom-border bg-loom-surface text-loom-text hover:border-loom-accent"
                  onClick={() => {
                    endShareReadyAspect();
                    useLoomStore.getState().setSocialExportReady(false);
                    useLoomStore.getState().setSocialExportTarget(null);
                  }}
                >
                  Exit
                </button>
              </div>
            )}
          </main>

          {/* Monitor has its own panels; the dataset detail panel would only cover it (phones). */}
          <div className="loom-shell-panel" data-loom-shell-inertible>
            <div className="loom-shell-panel-inner">
              {!socialExportReady && !dataSourcesExpanded && viewMode !== "monitor" && <DetailPanel />}
            </div>
          </div>
        </div>

        {/* Preview as footer — suite waffle docks just above it (rides expand/collapse) */}
        {!socialExportReady && (
          <div className="loom-shell-foot relative shrink-0" data-loom-shell-inertible>
            <div className="loom-shell-foot-inner relative">
              <SuiteMenu />
              {!dataSourcesExpanded && <PreviewFooter />}
            </div>
          </div>
        )}
        {chartFocus && (
          <button
            type="button"
            className="loom-focus-exit"
            onClick={exitChartFocus}
            aria-label="Exit full screen chart"
            aria-keyshortcuts="Escape"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M9 4H5a1 1 0 0 0-1 1v4M15 4h4a1 1 0 0 1 1 1v4M9 20H5a1 1 0 0 1-1-1v-4M15 20h4a1 1 0 0 0 1-1v-4" />
            </svg>
            Exit
            <kbd className="loom-kbd">Esc</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
