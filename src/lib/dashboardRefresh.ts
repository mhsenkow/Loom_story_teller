// =================================================================
// dashboardRefresh — unified refresh for live feeds & query slots
// =================================================================

import { validateQuery } from "./queryValidate";
import { QUERY_RESULT_ROW_CAP } from "./queryLimits";
import { isDesktop, queryFile, sourceQuery, sourceStart, streamQuery } from "./tauri";
import { sourceKindFromPath } from "./sourceRegistry";
import { captureStoryDashboardPreviews } from "./captureStoryPreviews";
import type { DashboardItem, QueryViewItem } from "./store/types";
import { useLoomStore } from "./store";

/** Replace an existing snapshot with the same name in place (no orphan duplicates). */
function upsertQuerySnapshot(
  name: string,
  columns: string[],
  rows: (string | number | boolean | null)[][],
): void {
  const st = useLoomStore.getState();
  const existing = st.querySnapshots.find((s) => s.name === name);
  if (existing) {
    useLoomStore.setState((cur) => ({
      querySnapshots: cur.querySnapshots.map((s) =>
        s.id === existing.id ? { ...s, columns, rows, at: Date.now() } : s,
      ),
    }));
  } else {
    st.addQuerySnapshot(name, columns, rows);
  }
}

export async function refreshDashboardQuerySlots(
  dashboard: DashboardItem,
  queryViews: QueryViewItem[],
): Promise<number> {
  if (!isDesktop()) return 0;
  const file = useLoomStore.getState().selectedFile;
  if (!file?.path) return 0;
  let ran = 0;
  const now = Date.now();
  const st = useLoomStore.getState();
  for (const slot of dashboard.slots) {
    if (slot.viewType !== "query") continue;
    const qv = queryViews.find((v) => v.id === slot.viewId);
    if (!qv?.sql?.trim()) continue;
    const v = validateQuery(qv.sql);
    if (!v.valid) continue;
    try {
      const isStream = file.path === "stream://wiki";
      const kind = sourceKindFromPath(file.path);
      const result = isStream
        ? await streamQuery(qv.sql, QUERY_RESULT_ROW_CAP)
        : kind
          ? await sourceQuery(kind, qv.sql, QUERY_RESULT_ROW_CAP)
          : await queryFile(file.path, qv.sql, QUERY_RESULT_ROW_CAP);
      upsertQuerySnapshot(`${qv.name} · refresh`, result.columns, result.rows);
      st.updateDashboardSlot(dashboard.id, slot.id, { refreshedAt: now });
      ran++;
    } catch {
      /* keep other slots */
    }
  }
  return ran;
}

/** Shared refresh entry point for both DashboardsTab and DashboardCanvas. */
export async function refreshDashboardById(
  dashboardId: string,
): Promise<{ liveKinds: number; queryRan: number }> {
  const st = useLoomStore.getState();
  const active = st.dashboards.find((d) => d.id === dashboardId);
  if (!active) return { liveKinds: 0, queryRan: 0 };

  const queryRan = await refreshDashboardQuerySlots(active, st.queryViews);
  const kinds = new Set<ReturnType<typeof sourceKindFromPath>>();
  const activeKind = sourceKindFromPath(st.selectedFile?.path);
  if (activeKind) kinds.add(activeKind);
  for (const slot of active.slots) {
    if (slot.viewType !== "chart") continue;
    const cv = st.chartViews.find((x) => x.id === slot.viewId);
    const k = sourceKindFromPath(cv?.filePath);
    if (k) kinds.add(k);
  }
  const liveKinds = [...kinds].filter((k): k is NonNullable<typeof k> => k != null);
  if (liveKinds.length > 0) {
    await Promise.allSettled(liveKinds.map((k) => sourceStart(k)));
  }

  const now = Date.now();
  useLoomStore.getState().setDashboardRefresh(active.id, null, now);
  if (liveKinds.length > 0 && !useLoomStore.getState().previewCapture) {
    await captureStoryDashboardPreviews(active.id);
    for (const slot of active.slots) {
      if (slot.viewType === "chart") {
        useLoomStore.getState().updateDashboardSlot(active.id, slot.id, { refreshedAt: now });
      }
    }
  }
  return { liveKinds: liveKinds.length, queryRan };
}
