import { assetForFile, emptyDataLibrary } from "../dataLibrary";
// =================================================================
// uiSlice — settings, toast, recent files, prompt, export, stream
// =================================================================

import { resolveThemePairing } from "../themePairing";
import type { SocialExportTarget, SocialPresetId } from "../socialExport";
import type { ExportBurnInOptions } from "../burnInDefaults";
import { DEFAULT_BURN_IN } from "../burnInDefaults";
import type { VizPreferenceModel } from "../vizPreferences";
import { emptyVizPreferenceModel, setCachedVizPreferences } from "../vizPreferences";
import {
  emptySourcePreferences,
  recordSourceOpen,
  setCachedSourcePreferences,
  setSourceReaction,
  toggleSourceSaved,
  type SourcePreferences,
  type SourceReaction,
} from "../sourcePreferences";
import { refForPath, type SourceRef } from "../sourceRef";
import { clearAllWebFileInspects } from "../webFileStore";
import { clearLinkedDirectory } from "../webDataFolder";
import { clearPersistedPreferences, clearPersistedSessionKeys } from "../persist";
import { trimWebFileCacheToBudget } from "../webMemoryBudget";
import type { LoomState, AppSettings, FileEntry, PromptDialogConfig, ViewMode } from "./types";
import type { ChartRecommendation } from "../recommendations";
import { datasetScopedResetSlice } from "./coreSlice";

function deleteIdbBestEffort(dbName: string): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function clearExtraLocalStorageKeys(): void {
  if (typeof localStorage === "undefined") return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k === "loom-monitors" ||
        k === "loom-monitor-device" ||
        k === "loom-monitor-webhook" ||
        k.startsWith("loom-social") ||
        k.startsWith("loom-source-snapshot:") ||
        k.startsWith("loom-col-widths:")
      ) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    /* ignore storage errors */
  }
}

export function uiInitialState() {
  return {
    webFileCache: {} as Record<string, { stats: LoomState["columnStats"][0][]; sample: LoomState["sampleRows"] & object }>,
    webImportOperationId: 0,
    appSettings: {
      theme: "dark", uiChrome: "noyes", font: "inter", faces: "local",
      fontScale: 1, reducedMotion: false, colorblindCharts: false,
      chartAspect: "free", chartDevice: "auto",
    } as AppSettings,
    recentFiles: [] as FileEntry[],
    lastSession: null as { folderPath: string | null; filePath: string | null; viewMode: ViewMode } | null,
    toastMessage: null as string | null,
    toastAssertive: false,
    toastShowUndo: false,
    promptDialog: null as PromptDialogConfig | null,
    socialExportTarget: null as SocialExportTarget | null,
    socialExportReady: false,
    exportBurnIn: { ...DEFAULT_BURN_IN } as ExportBurnInOptions,
    exportSupersample: 1 as 1 | 2,
    socialPresetId: "ig-square" as SocialPresetId,
    shareSheetOpen: false,
    chartFocus: false,
    whatsNewOpen: false,
    discoverReturnPath: null as string | null,
    reconnectingLabel: null as string | null,
    // Live stream
    streamRunning: false,
    streamTotalEvents: 0,
    streamEventsPerSec: 0,
    streamBufferRows: 0,
    streamWikisSeen: 0,
    streamStartedAt: null as number | null,
    sourceStatuses: {} as LoomState["sourceStatuses"],
    feedHealth: {} as LoomState["feedHealth"],
    sourcePrefs: emptySourcePreferences(),
    // Viz swipe
    vizPreferences: emptyVizPreferenceModel(),
    vizSwipeOpen: false,
    vizSwipeDeck: [] as ChartRecommendation[],
    vizSwipeIndex: 0,
    vizScanStatus: "idle" as const,
    vizScanMessage: null as string | null,
    vizSwipeKept: 0,
    vizSwipeSkipped: 0,
    vizSchemaSignature: null as string | null,
    vizSwipeUndo: null as LoomState["vizSwipeUndo"],
    // Dive / chart links
    diveQuery: null as LoomState["diveQuery"],
    diveLink: null as LoomState["diveLink"],
    chartLink: null as LoomState["chartLink"],
  };
}

type Setter = (partial: Partial<LoomState> | ((s: LoomState) => Partial<LoomState>)) => void;
type Getter = () => LoomState;

export function createUiSlice(set: Setter, get: Getter, initialState: Record<string, unknown>) {
  return {
    setWebFileCache: (cache: LoomState["webFileCache"]) =>
      set((s) => ({
        webFileCache: trimWebFileCacheToBudget(cache, s.selectedFile?.path ?? null),
      })),
    beginWebImport: () => {
      const id = get().webImportOperationId + 1;
      set({ webImportOperationId: id });
      return id;
    },
    isActiveWebImport: (id: number) => get().webImportOperationId === id,
    setAppSettings: (settings: AppSettings | ((prev: AppSettings) => AppSettings)) =>
      set((s) => ({ appSettings: resolveThemePairing(s.appSettings, typeof settings === "function" ? settings(s.appSettings) : settings) })),
    setRecentFiles: (files: FileEntry[]) => set({ recentFiles: files }),
    addRecentFile: (file: FileEntry) =>
      set((s) => {
        const prev = s.recentFiles.find((f) => f.path === file.path);
        const merged = { ...file, sourceUrl: file.sourceUrl ?? prev?.sourceUrl, sourceHome: file.sourceHome ?? prev?.sourceHome, sourceCredit: file.sourceCredit ?? prev?.sourceCredit, capturedAt: file.capturedAt ?? prev?.capturedAt, originPath: file.originPath ?? prev?.originPath };
        const list = s.recentFiles.filter((f) => f.path !== file.path);
        list.unshift(merged);
        return { recentFiles: list.slice(0, 20) };
      }),
    removeRecentFile: (path: string) => set((s) => ({ recentFiles: s.recentFiles.filter((f) => f.path !== path), lastSession: s.lastSession?.filePath === path ? null : s.lastSession })),
    clearRecentFiles: () => set({ recentFiles: [], lastSession: null }),
    setLastSession: (sess: LoomState["lastSession"]) => set({ lastSession: sess }),
    setToast: (msg: string | null, options?: { undo?: boolean; assertive?: boolean }) => {
      const assertive =
        msg != null &&
        (options?.assertive ??
          /(?:failed|couldn'?t|could not|error|invalid|unavailable|not open)/i.test(msg));
      set({
        toastMessage: msg,
        toastShowUndo: options?.undo ?? false,
        toastAssertive: assertive,
        ...(msg == null ? { toastShowUndo: false, toastAssertive: false } : {}),
      });
    },
    setPromptDialog: (config: PromptDialogConfig | null) => set({ promptDialog: config }),
    setSocialExportTarget: (v: SocialExportTarget | null) => set({ socialExportTarget: v }),
    setSocialExportReady: (v: boolean) => set({ socialExportReady: v }),
    setExportBurnIn: (v: ExportBurnInOptions | ((prev: ExportBurnInOptions) => ExportBurnInOptions)) =>
      set((s) => ({ exportBurnIn: typeof v === "function" ? v(s.exportBurnIn) : v })),
    setExportSupersample: (v: 1 | 2) => set({ exportSupersample: v }),
    setSocialPresetId: (id: SocialPresetId) => set({ socialPresetId: id }),
    setShareSheetOpen: (v: boolean) => set({ shareSheetOpen: v }),
    setChartFocus: (v: boolean) => set({ chartFocus: v }),
    setDiscoverReturnPath: (path: string | null) => set({ discoverReturnPath: path }),
    setReconnectingLabel: (label: string | null) => set({ reconnectingLabel: label }),
    setWhatsNewOpen: (v: boolean) => set({ whatsNewOpen: v }),
    setStreamStatus: (status: { running: boolean; total_events: number; events_per_sec: number; buffer_rows: number; wikis_seen: number; started_at: number | null }) =>
      set({ streamRunning: status.running, streamTotalEvents: status.total_events, streamEventsPerSec: status.events_per_sec, streamBufferRows: status.buffer_rows, streamWikisSeen: status.wikis_seen, streamStartedAt: status.started_at }),
    setFeedHealth: (health: LoomState["feedHealth"]) => set({ feedHealth: health }),
    setSourceStatus: (kind: string, status: { running: boolean; total_events: number; events_per_sec: number; buffer_rows: number; started_at: number | null; last_error?: string | null; last_ok_at?: number | null; last_success_at?: number | null; snapshot_stale?: boolean; snapshot_captured_at?: number | null }) =>
      set((s) => {
        const prev = s.sourceStatuses[kind];
        if (prev && prev.running === status.running && prev.total_events === status.total_events && prev.events_per_sec === status.events_per_sec && prev.buffer_rows === status.buffer_rows && prev.started_at === status.started_at && (prev.last_error ?? null) === (status.last_error ?? null) && (prev.last_ok_at ?? null) === (status.last_ok_at ?? null) && (prev.last_success_at ?? null) === (status.last_success_at ?? null)) return s;
        return { sourceStatuses: { ...s.sourceStatuses, [kind]: { ...status } } };
      }),
    setVizPreferences: (model: VizPreferenceModel) => { setCachedVizPreferences(model); set({ vizPreferences: model }); },
    setSourcePrefs: (prefs: SourcePreferences) => { setCachedSourcePreferences(prefs); set({ sourcePrefs: prefs }); },
    reactToSource: (ref: SourceRef, reaction: SourceReaction | null) => get().setSourcePrefs(setSourceReaction(get().sourcePrefs, ref, reaction)),
    toggleSavedSource: (ref: SourceRef) => {
      const state = get();
      if (!state.sourcePrefs.entries[ref]?.saved) {
        const file = [state.selectedFile, ...state.files, ...state.recentFiles].find(f => f && refForPath(f.path, f) === ref);
        if (file) state.rememberLibraryAsset(assetForFile(file));
      }
      state.setSourcePrefs(toggleSourceSaved(state.sourcePrefs, ref));
    },
    noteSourceOpened: (ref: SourceRef) => {
      const next = recordSourceOpen(get().sourcePrefs, ref);
      if (next !== get().sourcePrefs) get().setSourcePrefs(next);
    },
    resetWorkspace: () =>
      set({
        ...datasetScopedResetSlice(initialState),
        mountedFolder: null, files: [], selectedFile: null, columnStats: [], sampleRows: null,
        webFileCache: {}, chartRecs: [], activeChart: null, vegaSpec: null,
        inspectingFilePath: null, isScanning: false, lastSession: null, recentFiles: [],
      } as Partial<LoomState>),
    resetPreferencesInStore: () => {
      setCachedSourcePreferences(emptySourcePreferences());
      setCachedVizPreferences(emptyVizPreferenceModel());
      set({
        appSettings: { ...(initialState.appSettings as AppSettings) },
        queryHistory: [], querySnippets: [],
        tablePrefs: { ...(initialState.tablePrefs as { visibleColumns: null; columnOrder: null }) },
        tableViews: [], chartViews: [], queryViews: [], dashboards: [], customChartLooks: [],
        activeDashboardId: null, vizPreferences: emptyVizPreferenceModel(),
        sourcePrefs: emptySourcePreferences(),
        dataLibrary: emptyDataLibrary(),
      });
    },
    clearRetainedLocalData: async () => {
      set((s) => ({ webImportOperationId: s.webImportOperationId + 1 }));
      await clearAllWebFileInspects();
      await clearLinkedDirectory();
      await Promise.all([
        deleteIdbBestEffort("loom-chart-thumbs"),
        deleteIdbBestEffort("loom-discovery"),
      ]);
      clearPersistedPreferences();
      clearPersistedSessionKeys();
      clearExtraLocalStorageKeys();
      get().hydrateMonitors({ monitors: [], checks: {}, alerts: [], moments: [], dismissedMoments: [] });
      get().resetPreferencesInStore();
      get().resetWorkspace();
    },
    reset: () => set(initialState as Partial<LoomState>),
  };
}
