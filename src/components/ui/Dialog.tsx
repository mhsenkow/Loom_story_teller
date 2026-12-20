// =================================================================
// Dialog — accessible modal overlay (LOOM-280)
// =================================================================
// Focus trap, Escape, focus restore, labelledby/describedby.
// =================================================================

"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { lockDocumentScroll } from "@/lib/documentScrollLock";
import { trapTabKey, getFocusableElements, FOCUSABLE_SELECTOR } from "@/lib/focusTrap";
import { useKeyboardBottomInset } from "@/lib/useVisualViewport";

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Visible title id — pass to a heading inside children. */
  labelledBy?: string;
  describedBy?: string;
  /** Fallback when no labelledBy heading exists. */
  ariaLabel?: string;
  /** Focus this element on open; otherwise first focusable in the panel. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** z-index layer (default 100). */
  zIndex?: number;
  className?: string;
  panelClassName?: string;
  /** Bottom sheet on small screens (default true). */
  sheetOnMobile?: boolean;
  /**
   * Near-fullscreen stage: tiny gutter, rounded card that owns the viewport.
   * Use for browse grids (What's interesting) where content needs room.
   */
  stage?: boolean;
};

/** Module-level LIFO stack so Escape and Tab trapping apply only to the topmost open Dialog. */
const openDialogStack: string[] = [];

export function Dialog({
  open,
  onClose,
  children,
  labelledBy,
  describedBy,
  ariaLabel,
  initialFocusRef,
  zIndex = 100,
  className = "",
  panelClassName = "",
  sheetOnMobile = true,
  stage = false,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useKeyboardBottomInset();
  const dialogId = useId();
  const fallbackLabelId = useId();
  const labelProps = labelledBy
    ? { "aria-labelledby": labelledBy }
    : ariaLabel
      ? { "aria-label": ariaLabel }
      : { "aria-labelledby": fallbackLabelId };

  useEffect(() => {
    if (!open) return;
    openDialogStack.push(dialogId);
    return () => {
      const idx = openDialogStack.lastIndexOf(dialogId);
      if (idx >= 0) openDialogStack.splice(idx, 1);
    };
  }, [open, dialogId]);

  useEffect(() => {
    if (!open) return;
    const restoreTo = document.activeElement as HTMLElement | null;
    const t = window.requestAnimationFrame(() => {
      const target =
        initialFocusRef?.current ??
        panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
        panelRef.current;
      target?.focus();
    });
    // Restore in cleanup so focus returns both when `open` flips false and when
    // the parent unmounts us while still open.
    return () => {
      window.cancelAnimationFrame(t);
      if (restoreTo && typeof restoreTo.focus === "function" && document.contains(restoreTo)) {
        restoreTo.focus();
      }
    };
  }, [open, initialFocusRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      const panel = panelRef.current;
      if (panel && trapTabKey(panel, e)) return;
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose, dialogId]);

  useEffect(() => {
    if (!open) return;
    return lockDocumentScroll();
  }, [open]);

  if (!open) return null;

  // Overlay owns viewport padding / alignment. Panel owns shape only —
  // never put `p-0` on the panel (it fights caller `panelClassName` padding
  // in the Tailwind cascade and clips content under the rounded corners).
  const useSheet = sheetOnMobile !== false && !stage;
  const overlayPad = stage
    ? "items-center p-1.5 sm:p-2.5"
    : useSheet
      ? "items-end sm:items-center p-0 sm:p-4"
      : "items-center p-4";
  const panelShape = stage
    ? "rounded-[var(--radius-lg)] animate-pop"
    : useSheet
      ? "rounded-t-[var(--radius-lg)] sm:rounded-[var(--radius-lg)] mb-[var(--safe-bottom)] sm:mb-0 animate-sheet sm:animate-pop"
      : "rounded-[var(--radius-lg)] animate-pop";
  const frameMax = stage
    ? "max-w-[calc(100vw-0.75rem)] sm:max-w-[calc(100vw-1.25rem)] h-[min(96dvh,calc(100dvh-0.75rem))] sm:h-[min(94dvh,calc(100dvh-1.25rem))]"
    : "max-w-[calc(100vw-1rem)] sm:max-w-[calc(100vw-2rem)]";

  return (
    <div
      className={`fixed inset-0 flex justify-center loom-overlay animate-fade-in overflow-hidden ${overlayPad} ${className}`}
      style={{ zIndex }}
      onClick={onClose}
      role="presentation"
    >
      <div className={`w-full min-w-0 ${frameMax} flex justify-center pointer-events-none`}>
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          {...labelProps}
          {...(describedBy ? { "aria-describedby": describedBy } : {})}
          className={`loom-card w-full min-w-0 min-h-0 pointer-events-auto shadow-loom-lg border border-loom-border bg-loom-surface overflow-hidden ${stage ? "h-full" : ""} ${panelShape} ${panelClassName}`}
          style={{
            marginBottom: keyboardInset > 0 ? `max(var(--safe-bottom), ${keyboardInset}px)` : undefined,
          }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          tabIndex={-1}
        >
          {!labelledBy && !ariaLabel && (
            <span id={fallbackLabelId} className="sr-only">
              Dialog
            </span>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Focus the first focusable element inside a panel (for tests / callers). */
export function focusFirstInPanel(panel: HTMLElement | null): void {
  const list = getFocusableElements(panel);
  (list[0] ?? panel)?.focus();
}
