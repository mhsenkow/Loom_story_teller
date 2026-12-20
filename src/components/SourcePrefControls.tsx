"use client";

// =================================================================
// SourcePrefControls — ♥ Love / 🔖 Save buttons + Less / Hide overflow
// =================================================================
// Shared by sidebar feed cards, curated packs and Discover story cards.
// On discovery cards the cluster rests in a light quaternary state and
// comes forward on hover. Elsewhere the buttons stay visible. The overflow
// panel covers its card (`absolute inset-0` in the nearest positioned
// ancestor) unless the card CSS anchors it to the action cluster.
// =================================================================

import { useEffect, useId, useRef, useState } from "react";
import { useLoomStore } from "@/lib/store";
import { assetForFile, type LibraryAsset } from "@/lib/dataLibrary";
import { collectionAlive, holdingCollection, spanLabel } from "@/lib/collections";
import { refForPath, type SourceRef } from "@/lib/sourceRef";
import {
  emptySourcePreferences,
  toggleSourceSaved,
  type SourcePrefEntry,
} from "@/lib/sourcePreferences";

const EMPTY: SourcePrefEntry = {};

export function useSourcePref(ref: SourceRef): SourcePrefEntry {
  return useLoomStore((s) => s.sourcePrefs.entries[ref] ?? EMPTY);
}

const ICON_BTN =
  "inline-flex items-center justify-center shrink-0 rounded border text-xs leading-none min-w-7 h-7 max-md:min-h-9 max-md:min-w-9 transition-colors";

export function LoveButton({ sourceRef, label, className = "" }: { sourceRef: SourceRef; label: string; className?: string }) {
  const entry = useSourcePref(sourceRef);
  const reactToSource = useLoomStore((s) => s.reactToSource);
  const on = entry.reaction === "love";
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Loved ${label} — tap to undo` : `Love ${label}`}
      title={on ? "Loved — shows up first in Discover and here" : "Love this source"}
      onClick={(e) => {
        e.stopPropagation();
        reactToSource(sourceRef, on ? null : "love");
      }}
      className={`${ICON_BTN} ${on ? "border-loom-accent bg-loom-accent/15 text-loom-accent" : "border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated"} ${className}`}
    >
      <span aria-hidden>{on ? "♥" : "♡"}</span>
    </button>
  );
}

function syncSourceSavedFlag(sourceRef: SourceRef, saved: boolean): void {
  const state = useLoomStore.getState();
  const cur = Boolean(state.sourcePrefs.entries[sourceRef]?.saved);
  if (cur === saved) return;
  const next = toggleSourceSaved(state.sourcePrefs ?? emptySourcePreferences(), sourceRef);
  state.setSourcePrefs(next);
}

function addSourceToCollection(sourceRef: SourceRef, label: string, collectionId: string, asset?: LibraryAsset): void {
  const state = useLoomStore.getState();
  const file = [state.selectedFile, ...state.files, ...state.recentFiles].find(
    (f) => f && refForPath(f.path, f) === sourceRef,
  );
  if (asset || file) state.rememberLibraryAsset(asset ?? assetForFile(file!));
  state.addCollectionPiece(collectionId, { kind: "data", ref: sourceRef, name: label });
  syncSourceSavedFlag(sourceRef, true);
}

function removeSourceFromCollection(sourceRef: SourceRef, collectionId: string): void {
  const state = useLoomStore.getState();
  state.removeCollectionPiece(collectionId, `data:${sourceRef}`);
  const remaining = state.dataLibrary.collections.some(
    (c) => collectionAlive(c) && c.pieces.some((p) => p.kind === "data" && p.ref === sourceRef),
  );
  if (!remaining) syncSourceSavedFlag(sourceRef, false);
}

export function SaveButton({ sourceRef, label, asset, className = "" }: { sourceRef: SourceRef; label: string; asset?: LibraryAsset; className?: string }) {
  const collections = useLoomStore((s) => s.dataLibrary.collections);
  const entry = useSourcePref(sourceRef);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const living = collections.filter((c) => collectionAlive(c));
  const on = !!holdingCollection(collections, sourceRef) || entry.saved === true;

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLInputElement>("input[type=checkbox]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (panelRef.current?.contains(e.target as Node) || triggerRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const createFresh = () => {
    const state = useLoomStore.getState();
    const file = [state.selectedFile, ...state.files, ...state.recentFiles].find(
      (f) => f && refForPath(f.path, f) === sourceRef,
    );
    if (asset || file) state.rememberLibraryAsset(asset ?? assetForFile(file!));
    state.createCollection({
      intent: label,
      span: 3,
      pieces: [{ kind: "data", ref: sourceRef, name: label }],
    });
    syncSourceSavedFlag(sourceRef, true);
    state.setToast(`${label} is a collection for 3 months. Open Collections to add a chart or keep it longer.`);
    setOpen(false);
  };

  return (
    <div className="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-pressed={on}
        aria-haspopup={living.length > 0 ? "dialog" : undefined}
        aria-expanded={living.length > 0 ? open : undefined}
        aria-controls={open ? menuId : undefined}
        aria-label={on ? `In a collection — ${label}; tap to choose collections` : `Collect ${label}`}
        title={on ? "In a collection — choose collections" : "Add to a collection"}
        onClick={(e) => {
          e.stopPropagation();
          if (living.length === 0) {
            createFresh();
            return;
          }
          setOpen((v) => !v);
        }}
        className={`${ICON_BTN} ${on ? "border-loom-accent bg-loom-accent/15 text-loom-accent" : "border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated"} ${className}`}
      >
        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M6 3h12v18l-6-4-6 4z" />
        </svg>
      </button>
      {open && living.length > 0 && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- popover stops card click bubbling; Escape handled on document
        <div
          ref={panelRef}
          id={menuId}
          role="dialog"
          aria-label={`Collections for ${label}`}
          onClick={(e) => e.stopPropagation()}
          className="loom-menu absolute right-0 top-full z-30 mt-1 w-56 rounded-lg border border-loom-border bg-loom-surface p-2 shadow-loom-lg space-y-1"
        >
          <p className="px-1 text-2xs font-medium text-loom-muted truncate">Collections for {label}</p>
          <div className="max-h-44 overflow-y-auto space-y-0.5">
            {living.map((col) => {
              const member = col.pieces.some((p) => p.kind === "data" && p.ref === sourceRef);
              return (
                <label key={col.id} className="flex items-center gap-2 px-1.5 py-1.5 rounded text-xs text-loom-text hover:bg-loom-elevated cursor-pointer">
                  <input
                    type="checkbox"
                    checked={member}
                    onChange={() => {
                      if (member) {
                        removeSourceFromCollection(sourceRef, col.id);
                      } else {
                        addSourceToCollection(sourceRef, label, col.id, asset);
                        useLoomStore.getState().setToast(
                          col.span === 0
                            ? `${label} joined “${col.intent}”.`
                            : `${label} joined “${col.intent}” for ${spanLabel(col.span)} from today.`,
                        );
                      }
                    }}
                    className="rounded border-loom-border accent-loom-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">{col.intent}</span>
                </label>
              );
            })}
          </div>
          <button
            type="button"
            onClick={createFresh}
            className="w-full text-left text-xs px-2 py-1.5 rounded border-t border-loom-border/60 text-loom-accent hover:bg-loom-elevated"
          >
            + New collection
          </button>
        </div>
      )}
    </div>
  );
}

export type SourcePrefAction = "love" | "spark" | "ask" | "less" | "hide" | "save";

/**
 * "⋯" trigger + an actions panel that covers the nearest positioned ancestor.
 * Each action toggles (Love ↔ Unlove, Less ↔ Undo less, Hide ↔ Unhide).
 */
export function SourcePrefMenu({
  sourceRef,
  label,
  actions,
  className = "",
  triggerClassName = "",
}: {
  sourceRef: SourceRef;
  label: string;
  actions: SourcePrefAction[];
  className?: string;
  triggerClassName?: string;
}) {
  const entry = useSourcePref(sourceRef);
  const collections = useLoomStore((s) => s.dataLibrary.collections);
  const reactToSource = useLoomStore((s) => s.reactToSource);
  const setToast = useLoomStore((s) => s.setToast);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (panelRef.current?.contains(e.target as Node) || triggerRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const items: { key: SourcePrefAction; text: string; on: boolean; run: () => void }[] = actions.map((key) => {
    switch (key) {
      case "love": {
        const on = entry.reaction === "love";
        return { key, on, text: on ? "Loved ♥ — undo" : "Love this source", run: () => reactToSource(sourceRef, on ? null : "love") };
      }
      case "spark": {
        const on = entry.reaction === "spark";
        return { key, on, text: on ? "Marked ✦ — undo" : "Mark ✦", run: () => reactToSource(sourceRef, on ? null : "spark") };
      }
      case "ask": {
        const on = entry.reaction === "ask";
        return { key, on, text: on ? "Curious ? — undo" : "Curious ?", run: () => reactToSource(sourceRef, on ? null : "ask") };
      }
      case "less": {
        const on = entry.reaction === "less";
        return {
          key,
          on,
          text: on ? "Showing less — undo" : "Less like this",
          run: () => {
            reactToSource(sourceRef, on ? null : "less");
            if (!on) setToast(`You'll see less of ${label}`);
          },
        };
      }
      case "hide": {
        const on = entry.reaction === "hide";
        return {
          key,
          on,
          text: on ? "Unhide source" : "Hide source",
          run: () => {
            reactToSource(sourceRef, on ? null : "hide");
            setToast(on ? `${label} is back` : `Hid ${label} — undo in Settings → Your sources`);
          },
        };
      }
      case "save":
      default: {
        const on = entry.saved === true || !!holdingCollection(collections, sourceRef);
        return {
          key,
          on,
          text: on ? "Saved 🔖 — remove" : "Save source",
          run: () => {
            const state = useLoomStore.getState();
            const living = state.dataLibrary.collections.filter((c) => collectionAlive(c));
            if (on) {
              for (const c of living) {
                if (c.pieces.some((p) => p.kind === "data" && p.ref === sourceRef)) {
                  state.removeCollectionPiece(c.id, `data:${sourceRef}`);
                }
              }
              syncSourceSavedFlag(sourceRef, false);
              setToast(`Removed ${label} from saved collections`);
            } else {
              const latest = [...living].sort((a, b) => b.touchedAt - a.touchedAt)[0];
              if (latest) {
                addSourceToCollection(sourceRef, label, latest.id);
                setToast(`Saved ${label} to “${latest.intent}”`);
              } else {
                state.createCollection({
                  intent: label,
                  span: 3,
                  pieces: [{ kind: "data", ref: sourceRef, name: label }],
                });
                syncSourceSavedFlag(sourceRef, true);
                setToast(`Saved ${label} to a new collection`);
              }
            }
          },
        };
      }
    }
  });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`More for ${label}`}
        title="Love, less, hide, or save"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={`${ICON_BTN} border-loom-border text-loom-muted hover:text-loom-text hover:bg-loom-elevated ${triggerClassName}`}
      >
        <span aria-hidden>⋯</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          id={menuId}
          role="menu"
          aria-label={`${label} preferences`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
          onClick={(e) => e.stopPropagation()}
          className={`loom-menu absolute inset-0 z-20 flex flex-col justify-center gap-1 overflow-y-auto rounded-[inherit] p-2 ${className}`}
        >
          <p className="px-1 text-2xs text-loom-muted truncate">{label}</p>
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              role="menuitem"
              onClick={() => {
                it.run();
                close();
              }}
              className={`w-full text-left text-xs px-2.5 min-h-9 rounded hover:bg-loom-elevated ${it.on ? "text-loom-accent" : "text-loom-text"}`}
            >
              {it.text}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            aria-label="Close menu"
            onClick={close}
            className="w-full text-left text-xs px-2.5 min-h-9 rounded text-loom-muted hover:bg-loom-elevated"
          >
            Cancel
          </button>
        </div>
      )}
    </>
  );
}
