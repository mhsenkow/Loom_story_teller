// =================================================================
// documentScrollLock — iOS-safe background scroll freeze for overlays
// =================================================================

let depth = 0;
let savedScrollY = 0;
let saved: {
  rootOverflow: string;
  bodyOverflow: string;
  bodyPosition: string;
  bodyTop: string;
  bodyWidth: string;
} | null = null;

/** Freeze document scroll; call the returned function to release (reference counted). */
export function lockDocumentScroll(): () => void {
  if (typeof document === "undefined") return () => {};
  depth += 1;
  if (depth === 1) {
    const root = document.documentElement;
    const body = document.body;
    savedScrollY = window.scrollY;
    saved = {
      rootOverflow: root.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
    };
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${savedScrollY}px`;
    body.style.width = "100%";
  }
  return () => {
    if (depth === 0) return;
    depth -= 1;
    if (depth !== 0 || !saved) return;
    const root = document.documentElement;
    const body = document.body;
    root.style.overflow = saved.rootOverflow;
    body.style.overflow = saved.bodyOverflow;
    body.style.position = saved.bodyPosition;
    body.style.top = saved.bodyTop;
    body.style.width = saved.bodyWidth;
    saved = null;
    try {
      window.scrollTo(0, savedScrollY);
    } catch {
      // jsdom / some WebViews throw on scrollTo — position already restored.
    }
  };
}

/** Test hook — reset lock state between DOM tests. */
export function _resetDocumentScrollLockForTests() {
  depth = 0;
  saved = null;
  savedScrollY = 0;
}