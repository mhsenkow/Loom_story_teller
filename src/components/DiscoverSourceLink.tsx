// =================================================================
// DiscoverSourceLink — tertiary “Data” chip on What’s interesting cards
// =================================================================
// Hover (or focus) shows a TLDR bubble; click opens the feed in Inspect
// (Stats) without treating the whole card as the same action.
// =================================================================

"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  discoverSourceBrief,
  type DiscoverKind,
} from "@/lib/discoverStories";
import { isDiscoverPackKind } from "@/lib/discoverPacks";

export function DiscoverSourceLink({
  kind,
  onInspect,
}: {
  kind: DiscoverKind;
  onInspect: () => void;
}) {
  const brief = discoverSourceBrief(kind);
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLeave = () => {
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
  };

  const show = () => {
    clearLeave();
    setOpen(true);
  };

  const hideSoon = () => {
    clearLeave();
    leaveTimer.current = setTimeout(() => setOpen(false), 120);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  useEffect(() => () => clearLeave(), []);

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover/focus tooltip; primary control is the button below
    <span
      ref={rootRef}
      className="absolute top-1.5 right-1.5 z-20"
      onMouseEnter={show}
      onMouseLeave={hideSoon}
      onFocusCapture={show}
      onBlurCapture={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node)) hideSoon();
      }}
    >
      <button
        type="button"
        className="
          relative block max-w-[5.5rem] px-1.5 py-px text-[9px] max-md:text-[11px] uppercase tracking-wider font-medium
          max-md:after:absolute max-md:after:-inset-2.5 max-md:after:content-['']
          rounded border border-loom-border/70 bg-loom-bg/85 text-loom-muted
          hover:text-loom-accent hover:border-loom-accent/40
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loom-accent
        "
        aria-label={`About ${brief.label}. Opens inspect view.`}
        aria-expanded={open}
        aria-controls={open ? tipId : undefined}
        aria-describedby={open ? tipId : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onInspect();
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Truncate on the inner span so the button's enlarged phone hit area (::after) isn't clipped. */}
        <span className="block truncate">Data</span>
      </button>
      {open && (
        <span
          id={tipId}
          role="tooltip"
          className="
            absolute right-0 top-full mt-1 z-30 w-[min(15.5rem,calc(100vw-2rem))]
            rounded-md border border-loom-border bg-loom-surface px-2.5 py-2
            text-2xs text-loom-muted leading-snug shadow-loom-md space-y-1.5
          "
          onMouseEnter={show}
          onMouseLeave={hideSoon}
        >
          <span className="block text-loom-text font-medium text-xs leading-snug">{brief.label}</span>
          <span className="block">{brief.tldr}</span>
          <span className="block text-loom-label">{brief.credit}</span>
          <span className="block text-loom-accent/90 pt-0.5">
            {isDiscoverPackKind(kind) ? "Click · Inspect this table" : "Click · Inspect this feed"}
          </span>
        </span>
      )}
    </span>
  );
}
