"use client";

// =================================================================
// Loom — Searchable chart type picker
// =================================================================
// Replaces the native <select> in Encoding: type to filter 60+ chart
// kinds by name / id / synonym ("3d", "cube", "map"). ↑/↓ + Enter to
// pick, Esc to close. Kinds the table can't support stay visible but
// dimmed with the reason (or hidden via "Fits this table").
// =================================================================

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ChartKind, ChartRecommendation } from "@/lib/recommendations";
import type { QueryResult } from "@/lib/queryTypes";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { ChartKindGallery } from "@/components/ChartKindGallery";
import {
  CHART_KIND_CATALOG,
  CHART_KIND_GROUP_ORDER,
  searchChartKinds,
  type ChartKindEntry,
} from "@/lib/chartKindSearch";

interface Support {
  ok: boolean;
  reason: string;
}

export function ChartKindPicker({
  value,
  onChange,
  support,
  previewFor,
  previewData = null,
}: {
  value: ChartKind;
  /** `previewed` is the exact chart the gallery tile showed, when picked there. */
  onChange: (kind: ChartKind, previewed?: ChartRecommendation | null) => void;
  support: (kind: ChartKind) => Support;
  /** Desktop gallery: the chart a pick would build, for live tile previews. */
  previewFor?: (kind: ChartKind) => ChartRecommendation | null;
  previewData?: QueryResult | null;
}) {
  // Wide screens with a mouse get the full gallery; phones / narrow panels keep the dropdown.
  const galleryMode = useMediaQuery("(min-width: 1024px) and (pointer: fine)");
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [gallerySeed, setGallerySeed] = useState("");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fitsOnly, setFitsOnly] = useState(true);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const current = CHART_KIND_CATALOG.find((e) => e.value === value);

  const supportMap = useMemo(() => {
    const m = new Map<string, Support>();
    if (!open) {
      m.set(value, support(value));
      return m;
    }
    for (const e of CHART_KIND_CATALOG) m.set(e.value, support(e.value));
    return m;
  }, [support, open, value]);

  const results = useMemo(() => {
    const found = searchChartKinds(query);
    return fitsOnly ? found.filter((e) => supportMap.get(e.value)?.ok) : found;
  }, [query, fitsOnly, supportMap]);

  const searching = query.trim().length > 0;
  /** Display order — grouped when browsing, ranked when searching. */
  const ordered = useMemo<ChartKindEntry[]>(() => {
    if (searching) return results;
    return CHART_KIND_GROUP_ORDER.flatMap((g) => results.filter((e) => e.group === g));
  }, [results, searching]);

  const selectable = (i: number) => !!ordered[i] && !!supportMap.get(ordered[i]!.value)?.ok;

  const openPicker = (seed = "") => {
    if (galleryMode) {
      setGallerySeed(seed);
      setGalleryOpen(true);
      return;
    }
    setQuery(seed);
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    setQuery("");
    if (refocus) triggerRef.current?.focus();
  };

  // Focus search on open; start on the current kind (browsing) or best match (searching).
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const cur = searching ? -1 : ordered.findIndex((e) => e.value === value);
    let i = cur >= 0 ? cur : 0;
    while (i < ordered.length && !selectable(i)) i++;
    setActive(i < ordered.length ? i : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ordered]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Fixed-position popover: escapes the card's overflow-hidden and spans the whole
  // control row (picker + shuffle buttons), never narrower than 260px or off-screen.
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxH: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const row = rootRef.current;
      if (!row) return;
      const r = row.getBoundingClientRect();
      const vv = window.visualViewport;
      const viewW = vv?.width ?? window.innerWidth;
      const viewH = vv?.height ?? window.innerHeight;
      const offsetTop = vv?.offsetTop ?? 0;
      const width = Math.min(Math.max(r.width, 260), viewW - 16);
      const left = Math.max(8, Math.min(r.left, viewW - width - 8));
      const top = r.bottom + 4;
      const bottomPad = 24;
      const visibleBottom = offsetTop + viewH;
      setPos({
        left,
        top,
        width,
        maxH: Math.max(160, visibleBottom - top - bottomPad),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", place);
    vv?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      vv?.removeEventListener("resize", place);
      vv?.removeEventListener("scroll", place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const pick = (i: number) => {
    const entry = ordered[i];
    if (!entry || !selectable(i)) return;
    close();
    if (entry.value !== value) onChange(entry.value);
  };

  const move = (dir: 1 | -1) => {
    if (!ordered.length) return;
    let i = active;
    for (let n = 0; n < ordered.length; n++) {
      i = (i + dir + ordered.length) % ordered.length;
      if (selectable(i)) break;
    }
    setActive(i);
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close(false);
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openPicker();
    } else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Type-to-search straight from the closed picker.
      e.preventDefault();
      openPicker(e.key);
    }
  };

  const fitCount = CHART_KIND_CATALOG.filter((e) => supportMap.get(e.value)?.ok).length;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        id="loom-chart-kind"
        type="button"
        aria-haspopup={galleryMode ? "dialog" : "listbox"}
        aria-expanded={open || galleryOpen}
        aria-controls={open && !galleryMode ? listId : undefined}
        aria-label={`Chart type: ${current?.label ?? value}`}
        onClick={() => (open ? close() : openPicker())}
        onKeyDown={onTriggerKey}
        className="loom-input w-full text-xs py-2 min-h-9 flex items-center gap-2 text-left"
        title={galleryMode ? "Browse chart types — type to search" : "Search chart types — type to filter"}
      >
        <span className="min-w-0 flex-1 truncate text-loom-text">{current?.label ?? value}</span>
        {current && <span className="min-w-0 max-w-[42%] truncate text-2xs text-loom-muted">{current.group}</span>}
        <span className="shrink-0 text-loom-muted" aria-hidden>▾</span>
      </button>

      {galleryMode && (
        <ChartKindGallery
          open={galleryOpen}
          onClose={() => setGalleryOpen(false)}
          value={value}
          onPick={onChange}
          support={support}
          previewFor={previewFor}
          data={previewData}
          initialQuery={gallerySeed}
        />
      )}

      {open && (
        <div
          className="fixed z-[120] loom-menu loom-card overflow-hidden shadow-loom-lg"
          style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { visibility: "hidden" }}
        >
          <div className="p-2 border-b border-loom-border space-y-1.5">
            <input
              aria-label="Search chart types"
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={
                ordered[active] && selectable(active)
                  ? `${listId}-${ordered[active]!.value}`
                  : undefined
              }
              aria-autocomplete="list"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onInputKey}
              placeholder="Search chart types… (e.g. cube, map, 3d)"
              className="loom-input w-full text-xs py-1.5 min-h-8"
              spellCheck={false}
              autoComplete="off"
            />
            <div className="flex items-center justify-between text-2xs text-loom-muted">
              <span>
                {ordered.length === CHART_KIND_CATALOG.length ? `${ordered.length} types` : `${ordered.length} of ${CHART_KIND_CATALOG.length}`}
              </span>
              <label className="flex items-center gap-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={fitsOnly}
                  onChange={(e) => setFitsOnly(e.target.checked)}
                  className="accent-[var(--loom-accent)]"
                  aria-label={`Fits this table (${fitCount})`}
                />
                Fits this table ({fitCount})
              </label>
            </div>
          </div>

          <div ref={listRef} id={listId} role="listbox" aria-label="Chart types" className="overflow-y-auto py-1" style={{ height: pos ? Math.min(360, pos.maxH) : 288 }}>
            {ordered.length === 0 && (
              <p className="px-3 py-4 text-2xs text-loom-muted text-center">No chart types match “{query}”.</p>
            )}
            {ordered.map((entry, i) => {
              const sup = supportMap.get(entry.value) ?? { ok: true, reason: "" };
              const header = !searching && (i === 0 || ordered[i - 1]!.group !== entry.group);
              const isActive = i === active;
              const isCurrent = entry.value === value;
              const groupId = `${listId}-group-${entry.group.replace(/\s+/g, "-")}`;
              return (
                <div key={entry.value} role="group" aria-labelledby={header ? groupId : undefined}>
                  {header && (
                    <div id={groupId} className="px-3 pt-2 pb-1 text-2xs uppercase tracking-wide text-loom-muted">{entry.group}</div>
                  )}
                  <div
                    id={`${listId}-${entry.value}`}
                    role="option"
                    data-idx={i}
                    aria-selected={isCurrent}
                    aria-disabled={!sup.ok}
                    title={sup.ok ? undefined : sup.reason}
                    onMouseMove={() => sup.ok && active !== i && setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(i)}
                    onKeyDown={(e) => {
                      if (!sup.ok) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pick(i);
                      }
                    }}
                    className={`mx-1 px-2 py-1.5 rounded flex items-center gap-2 text-xs ${
                      sup.ok ? "cursor-pointer" : "cursor-not-allowed opacity-45"
                    } ${isActive && sup.ok ? "bg-loom-elevated text-loom-text" : "text-loom-text"}`}
                  >
                    <span className={`w-3 shrink-0 text-loom-accent ${isCurrent ? "" : "invisible"}`} aria-hidden>✓</span>
                    <span className="flex-1 min-w-0 truncate">{entry.label}</span>
                    {!sup.ok ? (
                      <span className="shrink-0 max-w-[55%] truncate text-2xs text-loom-muted">{sup.reason}</span>
                    ) : searching ? (
                      <span className="shrink-0 text-2xs text-loom-muted">{entry.group}</span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
