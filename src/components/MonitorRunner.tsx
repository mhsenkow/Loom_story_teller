"use client";

// Loads saved monitors, keeps them saved, runs the in-app scheduler, and
// syncs always-on monitors with the Worker cron.

import { useEffect } from "react";
import { useLoomStore } from "@/lib/store";
import { loadMonitors, MONITORS_STORAGE_KEY, saveMonitors } from "@/lib/monitoring/storage";
import { startMonitorScheduler, tickMonitors } from "@/lib/monitoring/runner";
import { markCloudPushed, pullCloudResults, syncCloudNow } from "@/lib/monitoring/cloudSync";
import { friendlyError } from "./sidebar/shared";

const PULL_MS = 60_000;

export function MonitorRunner() {
  useEffect(() => {
    const st0 = useLoomStore.getState();
    st0.hydrateMonitors(loadMonitors());
    let pending: ReturnType<typeof setTimeout> | null = null;
    let pushTimer: ReturnType<typeof setTimeout> | null = null;
    let syncFailing = false;
    const hadCloud = useLoomStore.getState().monitors.some((m) => m.cloud);
    if (hadCloud) markCloudPushed();
    let adopting = false;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== MONITORS_STORAGE_KEY && e.key !== null) return;
      adopting = true;
      useLoomStore.getState().hydrateMonitors(loadMonitors());
      adopting = false;
    };
    window.addEventListener("storage", onStorage);

    const unsub = useLoomStore.subscribe((s, prev) => {
      if (adopting) return;
      if (s.monitors === prev.monitors && s.monitorChecks === prev.monitorChecks && s.monitorAlerts === prev.monitorAlerts && s.monitorMoments === prev.monitorMoments && s.monitorDismissedMoments === prev.monitorDismissedMoments) return;
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        const st = useLoomStore.getState();
        saveMonitors({ monitors: st.monitors, checks: st.monitorChecks, alerts: st.monitorAlerts, moments: st.monitorMoments, dismissedMoments: st.monitorDismissedMoments });
      }, 500);
      // New / resumed / re-scheduled monitors run right away instead of on the next 20s tick.
      if (s.monitors !== prev.monitors && s.monitors.some((m) => m.enabled && !m.cloud && (m.nextRunAt ?? 0) <= Date.now())) {
        setTimeout(() => void tickMonitors(), 250);
      }
      if (s.monitors !== prev.monitors || s.monitorAlerts !== prev.monitorAlerts) {
        if (pushTimer) clearTimeout(pushTimer);
        pushTimer = setTimeout(() => {
          syncCloudNow()
            .then(() => { syncFailing = false; })
            .catch((e) => {
              // Say it once; keep retrying quietly on later changes.
              if (!syncFailing) useLoomStore.getState().setToast(`Couldn’t reach Loom’s server for always-on monitors (${friendlyError(e)}). Loom will retry.`);
              syncFailing = true;
            });
        }, 2_000);
      }
    });

    const pull = async () => {
      if (document.hidden || !useLoomStore.getState().monitors.some((m) => m.cloud)) return;
      try {
        const r = await pullCloudResults();
        useLoomStore.getState().mergeCloudResults(r.checks, r.alerts, r.moments);
      } catch { /* offline — next pull retries */ }
    };
    const pullTimer = setInterval(() => void pull(), PULL_MS);
    if (hadCloud) void syncCloudNow(true).then(pull).catch(() => void pull());

    // Deep links from notifications / pushes: #moment=<id> or #view=monitor.
    const openFromUrl = (href: string) => {
      const hash = new URL(href, window.location.origin).hash.replace(/^#/, "");
      const params = new URLSearchParams(hash);
      const moment = params.get("moment");
      if (!moment && params.get("view") !== "monitor") return;
      const st = useLoomStore.getState();
      st.setViewMode("monitor");
      if (moment) st.focusMoment(moment);
      if (window.location.hash.includes("moment=") || window.location.hash.includes("view=monitor")) {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    };
    openFromUrl(window.location.href);
    const onSwMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type === "loom-open" && d.url) openFromUrl(d.url);
    };
    navigator.serviceWorker?.addEventListener("message", onSwMessage);

    // "(2) Loom" in the tab while alerts wait for review.
    const baseTitle = document.title.replace(/^\(\d+\)\s+/, "");
    const unsubTitle = useLoomStore.subscribe((s, prev) => {
      if (s.monitorAlerts === prev.monitorAlerts) return;
      const n = s.monitorAlerts.filter((a) => !a.closedAt && !a.acknowledgedAt).length;
      const current = document.title.replace(/^\(\d+\)\s+/, "") || baseTitle;
      document.title = n ? `(${n}) ${current}` : current;
    });

    const stop = startMonitorScheduler();
    return () => {
      window.removeEventListener("storage", onStorage);
      unsub();
      unsubTitle();
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      stop();
      clearInterval(pullTimer);
      if (pending) {
        clearTimeout(pending);
        const st = useLoomStore.getState();
        saveMonitors({
          monitors: st.monitors,
          checks: st.monitorChecks,
          alerts: st.monitorAlerts,
          moments: st.monitorMoments,
          dismissedMoments: st.monitorDismissedMoments,
        });
      }
      if (pushTimer) clearTimeout(pushTimer);
    };
  }, []);
  return null;
}
