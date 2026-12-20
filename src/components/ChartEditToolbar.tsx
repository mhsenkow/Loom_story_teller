"use client";

// Always-visible history controls shared by Encoding and Visual.
import { useLoomStore } from "@/lib/store";

export function ChartEditToolbar() {
  const undoCount = useLoomStore((s) => s.chartEditUndoStack.length);
  const redoCount = useLoomStore((s) => s.chartEditRedoStack.length);
  const undoLabel = useLoomStore((s) => s.chartEditUndoStack[0]?.label);
  const redoLabel = useLoomStore((s) => s.chartEditRedoStack[0]?.label);
  const undo = useLoomStore((s) => s.undoChartEdit);
  const redo = useLoomStore((s) => s.redoChartEdit);
  return (
    <div
      role="toolbar"
      aria-label="Chart edit history"
      className="flex items-center justify-between gap-2 px-2 py-1 border-b border-loom-border bg-loom-surface"
    >
      <span className="text-2xs text-loom-muted" role="status" aria-live="polite">
        {undoCount
          ? `${undoCount} edit${undoCount === 1 ? "" : "s"}`
          : "Experiment freely"}
      </span>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={undo}
          disabled={!undoCount}
          aria-label={undoLabel ? `Undo: ${undoLabel}` : "Undo chart edit"}
          aria-keyshortcuts="Meta+Z Control+Z"
          title={undoLabel ? `Undo: ${undoLabel} (⌘/Ctrl+Z)` : "Undo chart edit (⌘/Ctrl+Z)"}
          className="loom-btn-ghost min-h-9 px-2 text-2xs disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span aria-hidden="true">↶</span> Undo
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!redoCount}
          aria-label={redoLabel ? `Redo: ${redoLabel}` : "Redo chart edit"}
          aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
          title={redoLabel ? `Redo: ${redoLabel} (⌘/Ctrl+Shift+Z)` : "Redo chart edit (⌘/Ctrl+Shift+Z)"}
          className="loom-btn-ghost min-h-9 px-2 text-2xs disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span aria-hidden="true">↷</span> Redo
        </button>
      </div>
    </div>
  );
}
