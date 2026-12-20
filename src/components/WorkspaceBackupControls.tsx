"use client";

// =================================================================
// WorkspaceBackupControls — export / import saved work (LOOM-659 / Wave 2B)
// =================================================================
// Shows size + privacy scope before export; import shows a dry-run preview
// (added, skipped/cap-dropped, dataset refs) with Merge vs Replace choice.
// =================================================================

import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLoomStore } from "@/lib/store";
import { getTablePrefsByPath, getTablePrefsForPath, setTablePrefsForPath } from "@/lib/persist";
import { saveOrShareBlob } from "@/lib/nativeExport";
import { loadAiPrompts, saveAiPrompts } from "@/lib/aiPrompts";
import {
  buildWorkspaceBundle,
  DEFAULT_EXPORT_SCOPE,
  estimateBundleBytes,
  formatBytes,
  mergeWorkspaceBundle,
  parseWorkspaceBundle,
  serializeWorkspaceBundle,
  WORKSPACE_PRIVACY_NOTE,
  type WorkspaceBundle,
  type WorkspaceBundleContent,
} from "@/lib/workspaceBackup";

function userPrefsByPath() {
  const out: WorkspaceBundleContent["tablePrefsByPath"] = {};
  for (const [path, prefs] of Object.entries(getTablePrefsByPath())) {
    if (!path.startsWith("__")) out[path] = prefs;
  }
  return out;
}

export function WorkspaceBackupControls() {
  const tableViews = useLoomStore((s) => s.tableViews);
  const chartViews = useLoomStore((s) => s.chartViews);
  const queryViews = useLoomStore((s) => s.queryViews);
  const dashboards = useLoomStore((s) => s.dashboards);
  const querySnippets = useLoomStore((s) => s.querySnippets);
  const customChartLooks = useLoomStore((s) => s.customChartLooks);
  const dataLibrary = useLoomStore((s) => s.dataLibrary);
  const sourcePrefs = useLoomStore((s) => s.sourcePrefs);
  const monitors = useLoomStore((s) => s.monitors);
  const appSettings = useLoomStore((s) => s.appSettings);
  const setToast = useLoomStore((s) => s.setToast);
  const [thumbnails, setThumbnails] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<WorkspaceBundle | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const current = useMemo(
    () => ({
      customChartLooks,
      tableViews,
      chartViews,
      queryViews,
      dashboards,
      snippets: querySnippets,
      tablePrefsByPath: userPrefsByPath(),
      sourcePrefs,
      dataLibrary,
      monitors,
      appSettings,
      aiPrompts: loadAiPrompts(),
    }),
    // Prefs live in localStorage; recompute alongside view lists.
    [tableViews, chartViews, queryViews, dashboards, querySnippets, customChartLooks, sourcePrefs, dataLibrary, monitors, appSettings],
  );

  const preview = useMemo(() => {
    const bundle = buildWorkspaceBundle(current, { ...DEFAULT_EXPORT_SCOPE, thumbnails });
    const c = bundle.manifest.counts;
    return {
      bundle,
      bytes: estimateBundleBytes(bundle),
      empty: Object.values(c).every((n) => n === 0),
      summary: `${c.tableViews} table, ${c.chartViews} chart, ${c.queryViews} query views · ${c.dashboards} dashboards · ${c.snippets} snippets · ${c.customChartLooks} looks · ${c.monitors ?? 0} monitors · ${c.sourcePrefs ?? 0} source picks · ${c.dataLibrary ?? 0} library items`,
    };
  }, [current, thumbnails]);

  const pendingMerge = useMemo(() => {
    if (!pending) return null;
    return mergeWorkspaceBundle(current, pending.content);
  }, [pending, current]);

  const doExport = async () => {
    const blob = new Blob([serializeWorkspaceBundle(preview.bundle)], { type: "application/json" });
    const stamp = new Date().toISOString().slice(0, 10);
    const outcome = await saveOrShareBlob(blob, `loom-workspace-${stamp}.json`, { title: "Loom workspace backup" });
    if (outcome !== "cancelled") setToast("Workspace backup exported");
  };

  const handleFile = async (file: File) => {
    setMessage(null);
    const text = await file.text();
    const res = parseWorkspaceBundle(text);
    if (!res.ok) {
      setPending(null);
      setMessage(res.message);
      return;
    }
    setPending(res.bundle);
  };

  const applyImport = (mode: "merge" | "replace") => {
    if (!pending) return;
    const st = useLoomStore.getState();
    const result =
      mode === "merge"
        ? mergeWorkspaceBundle(
            {
              customChartLooks: st.customChartLooks,
              tableViews: st.tableViews,
              chartViews: st.chartViews,
              queryViews: st.queryViews,
              dashboards: st.dashboards,
              snippets: st.querySnippets,
              tablePrefsByPath: userPrefsByPath(),
              sourcePrefs: st.sourcePrefs,
              dataLibrary: st.dataLibrary,
              monitors: st.monitors,
              appSettings: st.appSettings,
              aiPrompts: loadAiPrompts(),
            },
            pending.content,
          )
        : null;
    const next = mode === "merge" ? result!.merged : pending.content;
    st.setTableViews(next.tableViews);
    st.setChartViews(next.chartViews);
    st.setQueryViews(next.queryViews);
    st.setDashboards(next.dashboards);
    st.setQuerySnippets(next.snippets);
    useLoomStore.setState({ customChartLooks: next.customChartLooks ?? [] });
    if (next.dataLibrary) useLoomStore.setState({ dataLibrary: next.dataLibrary });
    if (next.sourcePrefs) st.setSourcePrefs(next.sourcePrefs);
    if (next.monitors?.length || mode === "replace") {
      st.hydrateMonitors({
        monitors: next.monitors ?? [],
        checks: st.monitorChecks,
        alerts: st.monitorAlerts,
        moments: st.monitorMoments,
        dismissedMoments: st.monitorDismissedMoments,
      });
    }
    if (next.appSettings) {
      st.setAppSettings((prev) => ({ ...prev, ...next.appSettings }));
    }
    if (next.aiPrompts?.length || mode === "replace") {
      saveAiPrompts(next.aiPrompts ?? []);
    }
    for (const [path, prefs] of Object.entries(next.tablePrefsByPath)) setTablePrefsForPath(path, prefs);
    if (st.selectedFile?.path && st.selectedFile.path in next.tablePrefsByPath) {
      const refreshed = getTablePrefsForPath(st.selectedFile.path);
      if (refreshed) st.setTablePrefs(refreshed);
    }

    const refs = pending.manifest.datasetRefs;
    const addedCount = result
      ? Object.values(result.added).reduce((a, b) => a + b, 0)
      : Object.values(pending.manifest.counts).reduce((a, b) => a + b, 0);
    const skippedCount = result ? Object.values(result.skipped).reduce((a, b) => a + b, 0) : 0;
    setPending(null);
    setMessage(
      `${mode === "merge" ? "Merged" : "Replaced with"} ${addedCount} item${addedCount === 1 ? "" : "s"}` +
        (skippedCount > 0 ? ` (${skippedCount} duplicate/cap skipped)` : "") +
        "." +
        (refs.length
          ? ` Re-add ${refs.length} dataset file${refs.length === 1 ? "" : "s"} (${refs.slice(0, 3).map((r) => r.name).join(", ")}${refs.length > 3 ? "…" : ""}) to use data-backed views.`
          : ""),
    );
  };

  return (
    <div className="flex flex-col gap-2" data-testid="workspace-backup">
      <p className="text-2xs text-loom-muted">
        Backup: {preview.summary} · {formatBytes(preview.bytes)}. {WORKSPACE_PRIVACY_NOTE}
      </p>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          aria-label="Include chart thumbnails"
          checked={thumbnails}
          onChange={(e) => setThumbnails(e.target.checked)}
          className="rounded border-loom-border accent-loom-accent"
        />
        <span className="text-2xs text-loom-text">Include chart thumbnails (larger, may show data)</span>
      </label>
      <Button variant="ghost" size="sm" className="w-full justify-center" disabled={preview.empty} aria-label="Export workspace backup" onClick={() => void doExport()}>
        Export workspace backup
      </Button>
      <Button variant="ghost" size="sm" className="w-full justify-center" aria-label="Import workspace backup" onClick={() => fileRef.current?.click()}>
        Import workspace backup…
      </Button>
      <input
        ref={fileRef}
        type="file"
        aria-label="Workspace backup file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleFile(f);
        }}
      />
      {pending && pendingMerge && (
        <div className="rounded-md border border-loom-accent/40 bg-loom-elevated/60 p-2.5 space-y-2 text-2xs" role="region" aria-label="Backup import preview">
          <p className="font-medium text-loom-text">
            Ready to import backup (v{pending.manifest.version})
          </p>
          <p className="text-loom-muted">
            Merge adds{" "}
            <strong className="text-loom-text">
              {Object.values(pendingMerge.added).reduce((a, b) => a + b, 0)}
            </strong>{" "}
            item(s), skips{" "}
            <strong className="text-loom-text">
              {Object.values(pendingMerge.skipped).reduce((a, b) => a + b, 0)}
            </strong>{" "}
            duplicate/capped.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="primary" size="sm" onClick={() => applyImport("merge")}>
              Merge
            </Button>
            <Button variant="danger" size="sm" onClick={() => applyImport("replace")}>
              Replace
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="text-2xs text-loom-text">
          {message}
        </p>
      )}
    </div>
  );
}
