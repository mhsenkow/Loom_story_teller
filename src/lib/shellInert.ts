// =================================================================
// shellInert — keep background inert while aria-modal overlays are open
// =================================================================

import { useEffect } from "react";

const INERTIBLE = "[data-loom-shell-inertible]";

/** @internal — DOM tests after mounting a modal */
export function syncShellInertNow(): void {
  syncShellInert();
}

function syncShellInert(): void {
  const modalOpen = typeof document !== "undefined" && !!document.querySelector('[aria-modal="true"]');
  document.querySelectorAll(INERTIBLE).forEach((el) => {
    const shouldInert = modalOpen;
    const isInert = el.hasAttribute("inert");
    // Only touch the attribute when it must change — avoids MutationObserver loops.
    if (shouldInert && !isInert) el.setAttribute("inert", "");
    else if (!shouldInert && isInert) el.removeAttribute("inert");
  });
}

/** Mark loom shell chrome inert whenever any modal dialog is open. */
export function useShellInertWhileModals(): void {
  useEffect(() => {
    syncShellInert();
    const obs = new MutationObserver(syncShellInert);
    // Watch modal open/close only — never "inert" (we write that attribute ourselves).
    obs.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-modal"],
    });
    return () => {
      obs.disconnect();
      document.querySelectorAll(INERTIBLE).forEach((el) => el.removeAttribute("inert"));
    };
  }, []);
}