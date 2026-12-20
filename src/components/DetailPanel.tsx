// =================================================================
// DetailPanel — lazy tab shell
// =================================================================
// Right panel tab navigation; tab contents live in src/components/detail.
// =================================================================

"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import EmptyState from "./EmptyState";
import { useVisualViewport } from "@/lib/useVisualViewport";
import { lockDocumentScroll } from "@/lib/documentScrollLock";
import { FOCUSABLE_SELECTOR } from "@/lib/focusTrap";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { useIsMobile, useMobileLiveEdit, MOBILE_LIVE_EDIT_SHEET } from "@/lib/useMediaQuery";
import { useLoomStore, type PanelTab } from "@/lib/store";

const StatsTab = lazy(() => import("@/components/detail/StatsTab"));
const ChartPanelTab = lazy(() => import("@/components/detail/ChartPanelTab"));
const ExportTab = lazy(() => import("@/components/detail/ExportTab"));
const DashboardsTab = lazy(() => import("@/components/detail/DashboardsTab"));
const SettingsTab = lazy(() => import("@/components/detail/SettingsTab"));

/** `short` is what the tab strip shows (the strip scrolls on narrow panels). */
const TABS: { key: PanelTab; label: string; short?: string; icon?: boolean }[] = [
  { key: "stats", label: "Stats" },
  { key: "chart", label: "Chart" },
  { key: "export", label: "Export" },
  { key: "dashboards", label: "Dashboards", short: "Boards" },
  { key: "settings", label: "Settings", icon: true },
];

function GearIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </svg>
  );
}

function EmptyDatasetState() {
  return (
    <EmptyState title="Start with a little data" action={
      <button type="button" className="loom-btn-primary" onClick={() => {
        const st = useLoomStore.getState();
        if (st.panelOpen) st.togglePanel();
        if (!st.sidebarOpen) st.toggleSidebar();
        st.setDataRegionOpen(true);
        st.setDataSourcesExpanded(true);
      }}>Open Data library</button>
    }>Open a dataset to see its stats and build a chart.</EmptyState>
  );
}

function DetailTabContent({ panelTab, hasDataset }: { panelTab: PanelTab; hasDataset: boolean }) {
  if (panelTab === "settings") return <SettingsTab />;
  if (panelTab === "dashboards") return <DashboardsTab />;
  if (!hasDataset) return <EmptyDatasetState />;
  if (panelTab === "stats") return <StatsTab />;
  if (panelTab === "export") return <ExportTab />;
  return <ChartPanelTab />;
}

export function DetailPanel() {
  const panelOpen = useLoomStore((s) => s.panelOpen);
  const panelTab = useLoomStore((s) => s.panelTab);
  const setPanelTab = useLoomStore((s) => s.setPanelTab);
  const selectedFile = useLoomStore((s) => s.selectedFile);
  const viewMode = useLoomStore((s) => s.viewMode);
  const togglePanel = useLoomStore((s) => s.togglePanel);
  const liveEdit = useMobileLiveEdit();
  const isMobile = useIsMobile();
  const [peeking, setPeeking] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const viewport = useVisualViewport();
  const canPeek = isMobile && !liveEdit && viewMode === "chart" && Boolean(selectedFile);
  const effectivePeek = canPeek && peeking;
  useEffect(() => {
    if (!panelOpen || !isMobile) setPeeking(false);
  }, [panelOpen, isMobile]);
  useEffect(() => {
    if (!panelOpen || !isMobile) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(frame); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [panelOpen, isMobile]);

  useFocusTrap(panelRef, panelOpen && isMobile);

  useEffect(() => {
    if (!panelOpen || !isMobile) return;
    return lockDocumentScroll();
  }, [panelOpen, isMobile]);

  useEffect(() => {
    if (!panelOpen || !isMobile) return;
    const onKey = (e: KeyboardEvent) => {
      const dialog = e.target instanceof Element ? e.target.closest('[role="dialog"]') : null;
      if (dialog && dialog !== panelRef.current) return;
      if (e.key === "Escape") {
        if (e.target instanceof Element && e.target.closest("[data-loom-field-picker]")) return;
        e.preventDefault();
        e.stopPropagation();
        togglePanel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panelOpen, isMobile, togglePanel]);

  if (!panelOpen) return null;

  return (
    <>
      <button
        type="button"
        className={`md:hidden fixed inset-0 z-[35] ${liveEdit || effectivePeek ? "bg-transparent" : "loom-overlay animate-fade-in"}`}
        aria-label="Close detail panel"
        onClick={togglePanel}
      />
      <aside
        ref={panelRef}
        id="loom-detail-panel"
        role={isMobile ? "dialog" : undefined}
        aria-modal={isMobile && !effectivePeek ? true : undefined}
        aria-label={isMobile ? "Detail panel" : undefined}
        className={`
          flex flex-col bg-loom-surface flex-shrink-0 animate-sheet md:animate-panel
          md:relative md:h-full md:w-[var(--panel-width)] md:border-l md:border-loom-border md:z-auto
          fixed inset-x-0 bottom-0 z-40 w-full
          border-t border-loom-border rounded-t-2xl shadow-loom-lg
          md:max-h-none md:rounded-none md:shadow-none md:inset-auto
          ${liveEdit ? "" : effectivePeek ? "h-14" : "loom-detail-sheet-modal h-[min(88dvh,44rem)]"}
        `}
        style={{
          paddingBottom: "var(--safe-bottom)",
          ...(isMobile && liveEdit && viewport.height > 0
            ? {
                height: `min(${MOBILE_LIVE_EDIT_SHEET}, ${Math.max(180, Math.min(viewport.height * 0.46, viewport.height - 200))}px)`,
                maxHeight: Math.max(160, viewport.height - 8),
                bottom: viewport.bottomInset,
              }
            : isMobile && viewport.bottomInset > 0
              ? { bottom: viewport.bottomInset, maxHeight: Math.max(160, viewport.height - 8) }
              : {}),
          ...(isMobile && liveEdit && viewport.height <= 0 ? { height: MOBILE_LIVE_EDIT_SHEET } : {}),
        }}
      >
        <div className={`md:hidden relative flex items-center justify-between px-4 shrink-0 ${liveEdit ? "h-4" : "pt-3.5 pb-1.5"}`}>
          <button
            type="button"
            className="absolute left-1/2 top-1.5 z-[1] min-h-11 min-w-14 -translate-x-1/2 rounded-full border-0 bg-transparent p-0 before:block before:mx-auto before:h-1 before:w-10 before:rounded-full before:bg-loom-border/80"
            aria-label="Close detail panel"
            onClick={togglePanel}
          />
          {!liveEdit && <span className="text-sm font-semibold text-loom-text tracking-tight">
            {TABS.find((t) => t.key === panelTab)?.label ?? "Details"}
          </span>}
          <div className="flex items-center gap-1">
            {canPeek && (
              <button
                type="button"
                onClick={() => setPeeking((v) => !v)}
                aria-pressed={effectivePeek}
                className="loom-btn-ghost min-h-9 px-2.5 text-2xs font-medium text-loom-accent rounded-md"
              >
                {effectivePeek ? "Expand" : "Peek chart"}
              </button>
            )}
            <button type="button" onClick={togglePanel} className={`loom-btn-ghost min-h-11 min-w-11 flex items-center justify-center text-loom-muted text-lg leading-none rounded-md ${liveEdit ? "absolute right-2 top-4 z-10" : ""}`} aria-label="Close detail panel">
              ×
            </button>
          </div>
        </div>

        <div role="tablist" aria-label="Panel sections" className={`loom-tabs overflow-x-auto shrink-0 px-1.5 sm:px-2 border-b border-loom-border ${liveEdit ? "min-h-10 pr-12" : "min-h-[var(--topbar-height)]"}`}>
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`panel-tab-${tab.key}`}
              aria-controls="panel-content"
              aria-selected={panelTab === tab.key}
              tabIndex={panelTab === tab.key ? 0 : -1}
              aria-label={tab.label}
              onClick={() => setPanelTab(tab.key)}
              onKeyDown={(e) => {
                const i = TABS.findIndex((t) => t.key === panelTab);
                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  e.preventDefault();
                  const next = TABS[(i + 1) % TABS.length];
                  setPanelTab(next.key);
                  queueMicrotask(() => document.getElementById(`panel-tab-${next.key}`)?.focus());
                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const prev = TABS[(i - 1 + TABS.length) % TABS.length];
                  setPanelTab(prev.key);
                  queueMicrotask(() => document.getElementById(`panel-tab-${prev.key}`)?.focus());
                } else if (e.key === "Home") {
                  e.preventDefault();
                  setPanelTab(TABS[0].key);
                  queueMicrotask(() => document.getElementById(`panel-tab-${TABS[0].key}`)?.focus());
                } else if (e.key === "End") {
                  e.preventDefault();
                  const last = TABS[TABS.length - 1];
                  setPanelTab(last.key);
                  queueMicrotask(() => document.getElementById(`panel-tab-${last.key}`)?.focus());
                }
              }}
              title={tab.short || tab.icon ? tab.label : undefined}
              className={`loom-tab px-2.5 ${tab.icon ? "ml-auto flex items-center" : ""}`}
            >
              {tab.icon ? <GearIcon /> : (tab.short ?? tab.label)}
            </button>
          ))}
        </div>

        <div role="tabpanel" id="panel-content" aria-labelledby={`panel-tab-${panelTab}`} className="flex-1 overflow-y-auto">
          <Suspense fallback={<div className="p-4 text-sm text-loom-muted" role="status">Loading panel…</div>}>
            <DetailTabContent panelTab={panelTab} hasDataset={Boolean(selectedFile)} />
          </Suspense>
        </div>
      </aside>
    </>
  );
}
