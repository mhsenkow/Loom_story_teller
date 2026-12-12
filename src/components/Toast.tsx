// =================================================================
// Toast — Brief global message (e.g. errors, copy confirmations)
// =================================================================

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLoomStore } from "@/lib/store";
import { MOTION_MS } from "@/lib/motion";

export function Toast() {
  const toastMessage = useLoomStore((s) => s.toastMessage);
  const toastAssertive = useLoomStore((s) => s.toastAssertive);
  const toastShowUndo = useLoomStore((s) => s.toastShowUndo);
  const dashboardUndoSnapshot = useLoomStore((s) => s.dashboardUndoSnapshot);
  const chartEditUndoStack = useLoomStore((s) => s.chartEditUndoStack);
  const setToast = useLoomStore((s) => s.setToast);
  const restoreDashboardUndo = useLoomStore((s) => s.restoreDashboardUndo);
  const undoChartEdit = useLoomStore((s) => s.undoChartEdit);
  const clearDashboardUndo = useLoomStore((s) => s.clearDashboardUndo);
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canUndoDashboard = toastShowUndo && !!dashboardUndoSnapshot;
  const canUndoChart = chartEditUndoStack.length > 0;

  useEffect(() => {
    setPaused(false);
    setLeaving(false);
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
  }, [toastMessage]);

  useEffect(() => () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
  }, []);

  const leave = useCallback((after: () => void) => {
    setLeaving(true);
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(after, MOTION_MS.quick);
  }, []);

  useEffect(() => {
    if (!toastMessage || paused) return;
    const extra = canUndoDashboard || canUndoChart ? 4000 : 0;
    const ms = Math.max(5000, Math.min(12000, 3000 + toastMessage.length * 40 + extra));
    const t = setTimeout(() => {
      leave(() => {
        setToast(null);
        clearDashboardUndo();
      });
    }, ms);
    return () => clearTimeout(t);
  }, [toastMessage, setToast, paused, canUndoDashboard, canUndoChart, clearDashboardUndo, leave]);

  const onUndo = () => {
    if (canUndoDashboard) restoreDashboardUndo();
    else if (canUndoChart) undoChartEdit();
    else setToast(null);
  };

  const showUndo = canUndoDashboard || (toastShowUndo && canUndoChart);

  return (
    <div
      role="status"
      aria-live={toastAssertive ? "assertive" : "polite"}
      aria-atomic="true"
      className="fixed z-[130] left-1/2 -translate-x-1/2 top-[calc(var(--topbar-height)+var(--safe-top)+0.5rem)] sm:top-auto sm:left-auto sm:translate-x-0 sm:right-[max(1rem,var(--safe-right))] sm:bottom-[max(1rem,var(--safe-bottom))] max-w-[min(24rem,calc(100vw-2rem))] pointer-events-none"
    >
      {toastMessage ? (
        <div
          className={`loom-toast pointer-events-auto px-3.5 py-2.5 text-xs text-loom-text bg-loom-surface/95 backdrop-blur-md border border-loom-border rounded-lg shadow-loom-lg flex items-center justify-between gap-3 ${leaving ? "animate-slide-out" : "animate-slide-up"}`}
          role="group"
          tabIndex={-1}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") leave(() => setToast(null));
          }}
        >
          <span className="min-w-0 break-words leading-snug">{toastMessage}</span>
          <div className="flex items-center gap-1 shrink-0">
            {showUndo ? (
              <button
                type="button"
                onClick={onUndo}
                className="px-2 py-1 rounded-md text-loom-accent hover:bg-loom-elevated font-medium min-h-11 transition-colors"
              >
                Undo
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => leave(() => setToast(null))}
              className="shrink-0 grid place-items-center min-h-11 min-w-11 rounded-md text-loom-muted hover:text-loom-text hover:bg-loom-elevated transition-colors"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}