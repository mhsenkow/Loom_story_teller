// =================================================================
// WebServiceWorker — register `public/sw.js` on web only (LOOM-457/458/459)
// =================================================================
// Native shells skip registration — stale SW caches break hashed chunks on update.
// Dev: unregister our worker so HMR is not fighting a stale script.
// =================================================================

"use client";

import { useEffect } from "react";
import { isNativeShell } from "@/lib/tauri";

export function WebServiceWorker() {
  useEffect(() => {
    if (isNativeShell()) return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    void (async () => {
      try {
        if (process.env.NODE_ENV === "development") {
          if (typeof window === "undefined") return;
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg?.active?.scriptURL === new URL("/sw.js", window.location.origin).href) {
            await reg.unregister();
          }
          return;
        }
        const reg = await navigator.serviceWorker.register("/sw.js");
        await reg.update();
      } catch {
        /* unsupported or blocked */
      }
    })();
  }, []);
  return null;
}
