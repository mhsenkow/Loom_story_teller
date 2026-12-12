/**
 * Shared Chart panel shell constants and lazy-section error fallback.
 */

import type { EncodingShuffleLocks } from "@/lib/recommendations";

/** Plain names for shuffle-lock keys in the Random toast. */
export const SHUFFLE_LOCK_LABEL: Record<keyof EncodingShuffleLocks, string> = {
  kind: "chart type",
  x: "X",
  y: "Y",
  color: "color",
  size: "size",
  z: "Z",
};

export const CHART_SECTIONS = [
  { id: "encoding", label: "Fields", path: "M4 5h16M4 12h16M4 19h16M8 3v4M16 10v4M10 17v4" },
  { id: "visual", label: "Visual", path: "M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-3.7 1.5 1.5 0 0 1 1-2.8H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3ZM7 10h.01M10 7h.01M15 7h.01M18 10h.01" },
  { id: "analyze", label: "Analyze", path: "M3 3v18h18M6 15l4-5 4 3 6-8M16 5h4v4" },
  { id: "overlays", label: "Overlays", path: "m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" },
] as const;

export function ChartPanelLazyFallback({ label }: { label: string }) {
  return (
    <div className="p-3 space-y-2" role="alert">
      <p className="text-xs font-medium text-loom-text">{label} couldn’t load</p>
      <p className="text-2xs text-loom-muted leading-snug">
        Try another chart tab and back, or reload Loom if the problem persists.
      </p>
      <button
        type="button"
        className="loom-btn-ghost text-2xs min-h-9 border border-loom-border"
        aria-label="Reload Loom"
        onClick={() => window.location.reload()}
      >
        Reload
      </button>
    </div>
  );
}
