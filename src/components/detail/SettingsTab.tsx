"use client";

import { THEME_PAIRINGS } from "@/lib/themePairing";

import { defaultAppLookSettings } from "@/lib/lookSettingsDefaults";

import { clearPersistedPreferences } from "@/lib/persist";
import { Button } from "@/components/ui/Button";
import { WorkspaceBackupControls } from "@/components/WorkspaceBackupControls";
import { deleteWebFileInspect, loadWebFileIndex, type WebFileIndexEntry } from "@/lib/webFileStore";
import { YourSourcesSettings } from "@/components/YourSourcesSettings";
import { CommunitySettings } from "./CommunitySettings";

import { useLoomStore, type AppTheme, type FontScale } from "@/lib/store";

import { THEME_CHART, THEME_UI } from "@/lib/chartPalettes";
import { THEMES, THEME_LABEL, UI_CHROMES, UI_CHROME_LABEL, normalizeTheme, type UiChrome, type AppFont } from "@/lib/lookSystem";
import { FONT_CHOICES, chartFontStack, resolveChartFontFamily } from "@/lib/fontCatalog";
import { FontPicker } from "@/components/FontPicker";
import { getDiscoverScanSummary, requestDiscoverScan } from "@/lib/discoverStories";
import { clearCachedSources, isDesktop } from "@/lib/tauri";
import { LATEST_RELEASE_DATE, requestHelp, requestWhatsNew } from "@/lib/appEvents";
import {
  AI_PROVIDER_LABELS,
  clearAiConfig,
  defaultBaseUrlForProvider,
  defaultModelForProvider,
  getAiConfig,
  isAiConfigured,
  setAiConfig,
  testAiConnection,
  type AiKeyStorage,
  type AiProviderKind,
} from "@/lib/aiProvider";
import { useEffect, useRef, useState } from "react";

export default function SettingsTab() {
  const appSettings = useLoomStore((s) => s.appSettings);
  const setAppSettings = useLoomStore((s) => s.setAppSettings);
  const setToast = useLoomStore((s) => s.setToast);
  const resetDatasetScoped = useLoomStore((s) => s.resetDatasetScoped);
  const resetWorkspace = useLoomStore((s) => s.resetWorkspace);
  const resetPreferencesInStore = useLoomStore((s) => s.resetPreferencesInStore);
  const clearRetainedLocalData = useLoomStore((s) => s.clearRetainedLocalData);
  const fontScales: { value: FontScale; label: string }[] = [
    { value: 0.9, label: "90%" },
    { value: 1, label: "100%" },
    { value: 1.1, label: "110%" },
    { value: 1.15, label: "115%" },
  ];
  const themePref = appSettings.theme;
  return (
    <div className="p-4 space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">Discover</h3>
        <p className="text-2xs text-loom-muted mb-2">
          Intro scan of live feeds for chart-ready stories (shown once until you skip it).
        </p>
        <button
          type="button"
          className="loom-btn-primary text-xs py-1.5 px-3"
          onClick={() => {
            requestDiscoverScan();
            setToast("Scanning feeds for something interesting…");
          }}
        >
          What’s interesting right now
        </button>
        <DiscoverFunnelPanel />
      </div>
      <YourSourcesSettings />
      <CommunitySettings />
      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">What’s new</h3>
        <p className="text-2xs text-loom-muted mb-2">Recent features and fixes · latest {LATEST_RELEASE_DATE}.</p>
        <button type="button" className="loom-btn-ghost text-xs py-1.5 px-3 border border-loom-border" onClick={requestWhatsNew}>
          See what’s new
        </button>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">Help</h3>
        <p className="text-2xs text-loom-muted mb-2">Shortcuts, phone gestures, and feedback.</p>
        <button type="button" className="loom-btn-ghost text-xs py-1.5 px-3 border border-loom-border" onClick={() => requestHelp()}>
          Open help
        </button>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">Theme</h3>
        <p className="text-2xs text-loom-label mb-2">Color, material, and chart palette</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            aria-pressed={themePref === "system"}
            onClick={() => setAppSettings((prev) => ({ ...prev, theme: "system" as AppTheme }))}
            className={`px-2 py-1.5 text-2xs rounded-md border text-left transition-colors ${
              themePref === "system"
                ? "border-loom-accent bg-loom-accent/15 text-loom-text font-medium"
                : "border-loom-border text-loom-label hover:text-loom-text"
            }`}
          >
            System
          </button>
          {THEMES.map((t) => (
            <button
              key={t}
              type="button"
              aria-label={THEME_LABEL[t]}
              aria-pressed={themePref === t}
              onClick={() => setAppSettings((prev) => ({ ...prev, theme: t as AppTheme }))}
              className={`px-2 py-1.5 text-2xs rounded-md border text-left transition-colors ${
                themePref === t
                  ? "border-loom-accent bg-loom-accent/15 text-loom-text font-medium"
                  : "border-loom-border text-loom-label hover:text-loom-text"
              }`}
            >
              <span className="loom-theme-option">
                <span>{THEME_LABEL[t]}</span>
                <span aria-hidden className="loom-theme-specimen" style={{ background: THEME_UI[t].bg, color: THEME_UI[t].text, fontFamily: chartFontStack(resolveChartFontFamily(undefined, THEME_PAIRINGS[t].font, "local")) }}>
                  <span>Aa</span>
                  <span className="loom-theme-palette">{THEME_CHART[t].slice(0, 3).map((color) => <i key={color} style={{ background: color }} />)}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mt-2 text-2xs text-loom-muted hover:text-loom-text underline"
          onClick={() => setAppSettings((prev) => defaultAppLookSettings(prev))}
        >
          Reset look settings
        </button>
      </div>

      <div className="loom-pairing-card">
        <label htmlFor="loom-follow-theme" className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="text-sm font-semibold">Follow theme</span>
          <input id="loom-follow-theme" type="checkbox" checked={!!appSettings.themePairing}
            aria-label="Follow theme"
            onChange={(event) => setAppSettings((prev) => ({ ...prev, themePairing: event.target.checked }))} />
        </label>
        <p className="text-2xs text-loom-label mt-2">{themePref === "system" ? "System follows your device’s light/dark appearance with neutral type and chrome." : THEME_PAIRINGS[normalizeTheme(themePref)].description}</p>
        <p className="text-2xs text-loom-muted mt-1">Pairs typeface and chrome with each theme. Choosing either manually keeps your custom combination. Chart-specific fonts stay yours.</p>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">Layout</h3>
        <p className="text-2xs text-loom-label mb-2">Spacing, corners, and borders. Typeface below takes priority.</p>
        <div className="grid grid-cols-2 gap-1.5">
          {UI_CHROMES.map((u) => (
            <button
              key={u}
              type="button"
              aria-pressed={appSettings.uiChrome === u}
              onClick={() => setAppSettings((prev) => ({ ...prev, uiChrome: u as UiChrome }))}
              className={`px-2 py-1.5 text-2xs rounded-md border text-left transition-colors ${
                appSettings.uiChrome === u
                  ? "border-loom-accent bg-loom-accent/15 text-loom-text font-medium"
                  : "border-loom-border text-loom-label hover:text-loom-text"
              }`}
            >
              {UI_CHROME_LABEL[u]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <FontPicker label="App typeface" value={FONT_CHOICES[appSettings.font].family}
          onChange={(family) => {
            const font = (Object.keys(FONT_CHOICES) as AppFont[]).find((id) => FONT_CHOICES[id].family === family);
            if (font) setAppSettings((prev) => ({ ...prev, font }));
          }} />
        <div className="loom-type-preview" style={{ fontFamily: chartFontStack(FONT_CHOICES[appSettings.font].family) }}>
          <span>Clear stories. Readable details.</span>
          <span className="tabular-nums">Aa Bb 0123456789 · −8.2%</span>
        </div>
        <p className="text-2xs text-loom-muted mt-2">All 16 typefaces are included with Loom. No third-party font service. Charts set to App typeface follow this choice.</p>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">UI scale</h3>
        <div className="flex flex-wrap gap-2">
          {fontScales.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={appSettings.fontScale === s.value}
              aria-label={`UI scale ${s.label}`}
              onClick={() => setAppSettings((prev) => ({ ...prev, fontScale: s.value }))}
              className={`px-3 py-1.5 text-xs rounded-md border transition-colors ${
                appSettings.fontScale === s.value
                  ? "border-loom-accent bg-loom-accent/20 text-loom-text"
                  : "border-loom-border text-loom-muted hover:text-loom-text"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">Accessibility</h3>
        <label className="flex items-center gap-2 cursor-pointer mb-2">
          <input
            type="checkbox"
            checked={appSettings.reducedMotion}
            onChange={(e) => setAppSettings((prev) => ({ ...prev, reducedMotion: e.target.checked }))}
            className="rounded border-loom-border accent-loom-accent"
            aria-label="Reduce motion"
          />
          <span className="text-xs text-loom-text">Reduce motion</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={!!appSettings.colorblindCharts}
            onChange={(e) => setAppSettings((prev) => ({ ...prev, colorblindCharts: e.target.checked }))}
            className="rounded border-loom-border accent-loom-accent"
            aria-label="Colorblind chart palette"
          />
          <span className="text-xs text-loom-text">Colorblind chart palette</span>
        </label>
        <p className="text-2xs text-loom-muted mt-1 ml-6">Auto uses Okabe–Ito for categories and Cividis for magnitudes. Explicit chart palettes stay selected.</p>
      </div>

      <LocalAiSettings />

      <div>
        <h3 className="text-sm font-semibold text-loom-text mb-1">Local data</h3>
        <p className="text-2xs text-loom-muted mb-2">
          Reset scopes are separate: chart state, workspace files, preferences, and retained browser uploads.
        </p>
        <div className="flex flex-col gap-2">
          <Button variant="ghost" size="sm" className="w-full justify-center" onClick={() => { resetDatasetScoped(); setToast("Cleared chart & table state for this dataset"); }}>
            Reset chart / table state
          </Button>
          <Button variant="ghost" size="sm" className="w-full justify-center" onClick={() => { resetWorkspace(); setToast("Cleared workspace files from memory"); }}>
            Reset workspace (memory)
          </Button>
          <Button variant="ghost" size="sm" className="w-full justify-center" onClick={() => { resetPreferencesInStore(); clearPersistedPreferences(); setToast("Reset preferences & saved views"); }}>
            Reset preferences
          </Button>
          <WorkspaceBackupControls />
          {isDesktop() && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-center"
              onClick={() => {
                void clearCachedSources()
                  .then((n) => setToast(`Cleared ${n} cached feed table${n === 1 ? "" : "s"}`))
                  .catch((err) => setToast(err instanceof Error ? err.message : "Couldn’t clear feed cache"));
              }}
            >
              Clear cached feed tables
            </Button>
          )}
          <StorageUsageManager />
          <Button variant="danger" size="sm" className="w-full justify-center min-h-11" onClick={() => {
            useLoomStore.getState().setPromptDialog({
              title: "Reset all local data on this device?",
              message: "This clears saved uploads, linked folder access, preferences, dashboards, saved views, and local monitors.",
              confirmLabel: "Reset all data",
              onConfirm: async (val) => {
                if (val === null) return;
                await clearRetainedLocalData();
                setToast("Reset all local data on this device");
              },
            });
          }}>
            Reset all local data
          </Button>
        </div>
      </div>

      <div className="pt-2 border-t border-loom-border">
        <p className="text-2xs text-loom-muted">
          Chart colors follow the theme you pick. Saved looks stay on this device.
        </p>
      </div>
    </div>
  );
}

function StorageUsageManager() {
  const setToast = useLoomStore((s) => s.setToast);
  const [open, setOpen] = useState(false);
  const [lsBytes, setLsBytes] = useState<number>(0);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [entries, setEntries] = useState<WebFileIndexEntry[]>([]);

  const refresh = async () => {
    try {
      let bytes = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) bytes += (k.length + (localStorage.getItem(k)?.length ?? 0)) * 2;
      }
      setLsBytes(bytes);
    } catch {
      setLsBytes(0);
    }
    try {
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est.usage != null && est.quota != null) setQuota({ usage: est.usage, quota: est.quota });
      }
    } catch {
      /* ignore */
    }
    setEntries(await loadWebFileIndex());
  };

  useEffect(() => {
    if (open) void refresh();
  }, [open]);

  const fmtKb = (b: number) =>
    b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

  return (
    <details
      className="rounded-md border border-loom-border/60 px-2.5 py-2 text-2xs"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer select-none font-medium text-loom-text">
        Storage on this device
      </summary>
      <div className="mt-2 space-y-2 text-loom-muted">
        <p>
          Preferences: <span className="text-loom-text tabular-nums">{fmtKb(lsBytes)}</span>
          {quota ? (
            <>
              {" "}
              · Browser quota:{" "}
              <span className="text-loom-text tabular-nums">
                {fmtKb(quota.usage)} / {fmtKb(quota.quota)}
              </span>
            </>
          ) : null}
        </p>
        {entries.length === 0 ? (
          <p>No cached browser uploads.</p>
        ) : (
          <ul className="space-y-1 max-h-40 overflow-y-auto">
            {entries.map((item) => (
              <li key={item.path} className="flex items-center justify-between gap-2">
                <span className="truncate text-loom-text" title={item.name}>
                  {item.name}
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="tabular-nums">{fmtKb(item.size_bytes)}</span>
                  <button
                    type="button"
                    aria-label={`Delete cached upload ${item.name}`}
                    className="text-loom-error hover:underline"
                    onClick={() => {
                      void deleteWebFileInspect(item.path).then(() => {
                        const st = useLoomStore.getState();
                        st.setFiles(st.files.filter((f) => f.path !== item.path));
                        setEntries((cur) => cur.filter((x) => x.path !== item.path));
                        setToast(`Removed ${item.name} from browser cache`);
                      });
                    }}
                  >
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

function LocalAiSettings() {
  const setToast = useLoomStore((s) => s.setToast);
  const initial = getAiConfig();
  const [provider, setProvider] = useState<AiProviderKind>(initial.provider);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl ?? "");
  const [model, setModel] = useState(initial.model ?? "");
  const [apiKey, setApiKey] = useState(initial.apiKey ?? "");
  const [keyStorage, setKeyStorage] = useState<AiKeyStorage>(initial.keyStorage ?? "session");
  const [models, setModels] = useState<string[]>([]);
  const [probing, setProbing] = useState(false);
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const cfg = getAiConfig();
    setProvider(cfg.provider);
    setBaseUrl(cfg.baseUrl ?? "");
    setModel(cfg.model ?? "");
    setApiKey(cfg.apiKey ?? "");
    setKeyStorage(cfg.keyStorage ?? "session");
  }, []);
  const needsKey = provider === "anthropic" || provider === "gemini" || provider === "openai";
  return (
    <div>
      <h3 className="text-sm font-semibold text-loom-text mb-1">AI Provider</h3>
      <p className="text-2xs text-loom-muted mb-2">
        Optional endpoint for Ask AI, SQL generation, SQL repair, and grounded narratives. API keys stay in this browser and are never exported in workspace backups.
        {typeof window !== "undefined" && !window.location.protocol.startsWith("tauri") && provider === "ollama" && (baseUrl || "localhost").includes("localhost") ? (
          <> Browser pages need CORS enabled on Ollama (<code>OLLAMA_ORIGINS</code>).</>
        ) : null}
      </p>
      <div className="space-y-2">
        <label className="block text-2xs text-loom-muted">
          Provider
          <select
            className="loom-input w-full mt-0.5 text-xs"
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value as AiProviderKind);
              setModels([]);
              setTestStatus(null);
            }}
            aria-label="AI provider"
          >
            {(Object.keys(AI_PROVIDER_LABELS) as AiProviderKind[]).map((k) => (
              <option key={k} value={k}>
                {AI_PROVIDER_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-2xs text-loom-muted">
          Base URL
          <input
            className="loom-input w-full mt-0.5 text-xs"
            value={baseUrl}
            placeholder={defaultBaseUrlForProvider(provider)}
            onChange={(e) => setBaseUrl(e.target.value)}
            aria-label="Ollama base URL"
          />
        </label>
        <label className="block text-2xs text-loom-muted">
          Model
          <input
            className="loom-input w-full mt-0.5 text-xs"
            value={model}
            placeholder={defaultModelForProvider(provider)}
            list="loom-ollama-models"
            onChange={(e) => setModel(e.target.value)}
            aria-label="Ollama model"
          />
          <datalist id="loom-ollama-models">
            {models.map((m) => (
              <option key={m} value={m} label={m} />
            ))}
          </datalist>
        </label>
        {needsKey && (
          <div className="space-y-1.5">
            <label className="block text-2xs text-loom-muted">
              API key {provider === "openai" ? "(optional for local servers)" : "(BYOK)"}
              <input
                type="password"
                autoComplete="off"
                className="loom-input w-full mt-0.5 text-xs"
                value={apiKey}
                placeholder="Paste key…"
                onChange={(e) => setApiKey(e.target.value)}
                aria-label="AI API key"
              />
            </label>
            <label className="block text-2xs text-loom-muted">
              Key storage
              <select
                className="loom-input w-full mt-0.5 text-xs"
                value={keyStorage}
                onChange={(e) => setKeyStorage(e.target.value as AiKeyStorage)}
                aria-label="AI key storage"
              >
                <option value="session">Session only (clears when tab closes)</option>
                <option value="local">Remember on this device</option>
              </select>
            </label>
          </div>
        )}
        <div className="flex flex-wrap gap-2 items-center">
          <Button
            variant="ghost"
            size="sm"
            disabled={probing}
            onClick={async () => {
              const cfg = { provider, baseUrl, model, apiKey: needsKey ? apiKey : "", keyStorage };
              setAiConfig(cfg);
              abortRef.current?.abort();
              const ac = new AbortController();
              abortRef.current = ac;
              setProbing(true);
              setTestStatus("Testing connection…");
              try {
                const res = await testAiConnection(cfg, ac.signal);
                if (ac.signal.aborted) {
                  setTestStatus("Cancelled");
                  return;
                }
                if (res.ok) {
                  setModels(res.models);
                  const msg = `Connected in ${res.latencyMs} ms · ${res.models.length} model${res.models.length === 1 ? "" : "s"}`;
                  setTestStatus(msg);
                  setToast(msg);
                } else {
                  const msg = res.error ?? "Connection failed";
                  setTestStatus(msg);
                  setToast(msg);
                }
              } finally {
                setProbing(false);
                if (abortRef.current === ac) abortRef.current = null;
              }
            }}
          >
            {probing ? "Testing…" : "Test connection"}
          </Button>
          {probing && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                abortRef.current?.abort();
                setProbing(false);
                setTestStatus("Cancelled");
              }}
            >
              Cancel
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              abortRef.current?.abort();
              setProvider("ollama");
              setBaseUrl("");
              setModel("");
              setApiKey("");
              setKeyStorage("session");
              setModels([]);
              setTestStatus(null);
              clearAiConfig();
              setToast("AI settings cleared");
            }}
          >
            Clear
          </Button>
          <span className="text-2xs text-loom-muted">
            {isAiConfigured() ? "Configured" : "Not configured"}
          </span>
        </div>
        {testStatus && (
          <p className="text-2xs text-loom-muted" role="status">
            {testStatus}
          </p>
        )}
      </div>
    </div>
  );
}

/** Dev-only table of per-feed funnel counts from the latest Discover scan. */
function DiscoverFunnelPanel() {
  const isDev = process.env.NODE_ENV === "development";
  if (!isDev) return null;
  const summary = getDiscoverScanSummary();
  const funnels = summary.feedFunnels;
  const feeds = Object.keys(funnels).sort();
  if (!feeds.length) return null;
  const topDrops = (drops: Record<string, number>) =>
    Object.entries(drops).sort(([, a], [, b]) => b - a).slice(0, 3).map(([r, n]) => `${r}(${n})`).join(", ");
  const globalDrops: Record<string, number> = {};
  for (const kind of feeds) {
    const f = funnels[kind]!;
    for (const [reason, n] of Object.entries({ ...f.qualifyDrops, ...f.assessDrops })) {
      globalDrops[reason] = (globalDrops[reason] ?? 0) + n;
    }
  }
  const globalTop = topDrops(globalDrops);
  return (
    <details className="mt-2">
      <summary className="text-2xs text-loom-muted cursor-pointer">Discover funnel ({feeds.length} feeds)</summary>
      {globalTop ? (
        <p className="text-2xs text-loom-muted mt-1">Top drop reasons (scan): {globalTop}</p>
      ) : null}
      <div className="overflow-auto max-h-72 mt-1">
        <table className="text-2xs w-full border-collapse">
          <thead>
            <tr className="text-left text-loom-label">
              <th className="pr-2">Feed</th>              <th className="pr-2" title="Generated">Gen</th>
              <th className="pr-2" title="Qualified">Qual</th>
              <th className="pr-2" title="Assessed">Assd</th>
              <th className="pr-2">Kept</th>
              <th>Top drops</th>
            </tr>
          </thead>
          <tbody>
            {feeds.map((kind) => {
              const f = funnels[kind]!;
              return (
                <tr key={kind} className="border-t border-loom-border/30">
                  <td className="pr-2 font-mono">{kind}</td>
                  <td className="pr-2 tabular-nums">{f.generated}</td>
                  <td className="pr-2 tabular-nums">{f.qualified}</td>
                  <td className="pr-2 tabular-nums">{f.assessed}</td>
                  <td className="pr-2 tabular-nums">{f.kept}</td>
                  <td className="text-loom-muted truncate max-w-[200px]">{topDrops({ ...f.qualifyDrops, ...f.assessDrops })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {summary.slowestFeeds?.length ? (
        <p className="text-2xs text-loom-muted mt-1">
          Slowest: {summary.slowestFeeds.slice(0, 5).map((s) => `${s.kind} ${s.ms}ms`).join(", ")}
        </p>
      ) : null}
    </details>
  );
}
