// =================================================================
// StartHere — shared "nothing loaded yet" state for every view
// =================================================================
// Leads with the live-feed discover scan (one tap → a chart), then
// the open-data catalog. Desktop users also get the folder hint.
// =================================================================

"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { useLoomStore } from "@/lib/store";
import { requestDiscoverScan } from "@/lib/discoverStories";
import { isDesktop } from "@/lib/tauri";

export function openDataSources(): void {
  const s = useLoomStore.getState();
  if (!s.sidebarOpen) s.toggleSidebar();
  s.setLibrarySection("discover");
  s.setDataRegionOpen(true);
  s.setDataSourcesExpanded(true);
}

export function StartHere({
  title = "Your next story starts with a chart",
  detail,
  icon,
}: {
  title?: string;
  /** View-specific line under the pitch (e.g. what Query / Dive do once data is open). */
  detail?: ReactNode;
  icon?: ReactNode;
}) {
  const setToast = useLoomStore((s) => s.setToast);
  const reconnectingLabel = useLoomStore((s) => s.reconnectingLabel);
  const titleId = useId();
  // Desktop-only copy is decided after mount so SSR and first paint match.
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(isDesktop()), []);

  if (reconnectingLabel) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full gap-4 px-6 py-8 animate-enter"
        role="status"
        aria-live="polite"
        data-testid="reconnecting-state"
      >
        <span
          className="inline-block w-7 h-7 rounded-full border-2 border-loom-border border-t-loom-accent animate-spin"
          aria-hidden
        />
        <div className="text-center max-w-sm space-y-1">
          <h2 className="text-sm font-semibold text-loom-text tracking-tight">
            Reconnecting to {reconnectingLabel}…
          </h2>
          <p className="text-xs text-loom-muted">Restoring your previous live feed.</p>
        </div>
        <button
          type="button"
          className="loom-btn-ghost min-h-10 px-4 text-xs border border-loom-border rounded-lg"
          onClick={() => {
            window.dispatchEvent(new Event("loom:cancel-reconnect"));
            useLoomStore.getState().setReconnectingLabel(null);
          }}
        >
          Start fresh
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col items-center justify-center h-full gap-5 px-6 py-8 animate-enter overflow-y-auto"
      role="region"
      aria-labelledby={titleId}
    >
      <div className="w-14 h-14 rounded-2xl bg-loom-accent/10 border border-loom-accent/30 flex items-center justify-center text-loom-accent">
        {icon ?? (
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
            <path d="M3 3v18h18M7 16l4-8 4 4 4-8" />
          </svg>
        )}
      </div>
      <div className="text-center max-w-sm space-y-2">
        <h2 id={titleId} className="text-base font-semibold text-loom-text tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-loom-muted leading-relaxed">
          Explore earthquakes, space, cities, markets, and more. Find a real story in open data, then shape it into a chart of your own.
        </p>
        {detail && <div className="text-xs text-loom-muted/80 leading-relaxed">{detail}</div>}
      </div>
      <div className="flex flex-col gap-2 w-full max-w-xs">
        <button
          type="button"
          onClick={() => {
            requestDiscoverScan();
            setToast("Scanning live feeds…");
          }}
          className="loom-btn-primary min-h-11 text-sm font-semibold rounded-lg"
        >
          <span aria-hidden>✦</span> What’s interesting right now
        </button>
        <button type="button" onClick={openDataSources} className="loom-btn-ghost min-h-11 text-sm rounded-lg border border-loom-border">
          Browse open data &amp; demos
        </button>
      </div>
      <p className="text-2xs text-loom-muted text-center max-w-xs">
        {desktop
          ? "Or drop a file anywhere, or mount a folder of .csv / .parquet files from the sidebar."
          : "Or drop a CSV, TSV, JSON, Parquet, or Excel file anywhere on this window."}
      </p>
    </div>
  );
}
