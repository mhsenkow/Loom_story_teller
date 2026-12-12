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
    if (modalOpen) el.setAttribute("inert", "");
    else el.removeAttribute("inert");
  });
}

/** Mark loom shell chrome inert whenever any modal dialog is open. */
export function useShellInertWhileModals(): void {
  useEffect(() => {
    syncShellInert();
    const obs = new MutationObserver(syncShellInert);
    obs.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-modal", "inert"],
    });
    return () => {
      obs.disconnect();
      document.querySelectorAll(INERTIBLE).forEach((el) => el.removeAttribute("inert"));
    };
  }, []);
}