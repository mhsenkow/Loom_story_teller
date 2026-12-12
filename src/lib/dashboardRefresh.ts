// =================================================================
// dashboardRefresh — re-run saved query slots on desktop refresh
// =================================================================

import { validateQuery } from "./queryValidate";
import { QUERY_RESULT_ROW_CAP } from "./queryLimits";
import { isDesktop, queryFile, sourceQuery, streamQuery } from "./tauri";
import { sourceKindFromPath } from "./sourceRegistry";
import type { DashboardItem, QueryViewItem } from "./store/types";
import { useLoomStore } from "./store";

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
      st.addQuerySnapshot(`${qv.name} · refresh`, result.columns, result.rows);
      st.updateDashboardSlot(dashboard.id, slot.id, { refreshedAt: now });
      ran++;
    } catch {
      /* keep other slots */
    }
  }
  return ran;
}