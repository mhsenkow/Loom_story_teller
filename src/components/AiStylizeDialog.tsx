// AI stylize dialog: run the current chart PNG through an image model
// (Loom cloud / local ComfyUI / OpenAI-compatible) and save the result
// with an honest data overlay + disclosure stamp.
"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLoomStore } from "@/lib/store";
import { getThemeUiColors } from "@/lib/chartPalettes";
import { resolveRuntimeTheme } from "@/lib/resolveEffectiveTheme";
import { downloadBlob } from "@/lib/download";
import {
  CUSTOM_PRESET_ID,
  STYLE_PRESETS,
  STYLIZE_BACKEND_LABELS,
  StylizeError,
  buildStylizePrompt,
  composeStylizedPng,
  extractChartSemantics,
  loadStylizeSettings,
  prepareStylizeInput,
  randomStylizeSeed,
  readStylizeApiKey,
  runStylize,
  saveStylizeSettings,
  writeStylizeApiKey,
  type PreparedStylizeInput,
  type StylizeBackend,
  type StylizeKeyStorage,
  type StylizeSettings,
} from "@/lib/aiStylize";

type Props = { open: boolean; onClose: () => void };

type Phase = "idle" | "capturing" | "running" | "done" | "error";

function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "loom-chart";
}

const inputCls =
  "w-full px-2 py-1.5 text-xs bg-loom-elevated border border-loom-border rounded text-loom-text focus:border-loom-accent outline-none";
const btnCls =
  "px-3 py-1.5 text-xs font-medium rounded border border-loom-border bg-loom-elevated text-loom-text hover:border-loom-accent disabled:opacity-50";
const primaryCls =
  "px-3 py-1.5 text-xs font-medium rounded border border-loom-accent/60 bg-loom-accent/15 text-loom-text hover:bg-loom-accent/25 disabled:opacity-50";

export function AiStylizeDialog({ open, onClose }: Props): ReactNode {
  const activeChart = useLoomStore((s) => s.activeChart);
  const sampleRows = useLoomStore((s) => s.sampleRows);
  const titleOverride = useLoomStore((s) => (s.activeChart ? s.chartTitleOverrides[s.activeChart.id] : undefined));
  const theme = useLoomStore((s) => s.appSettings.theme);

  const [settings, setSettings] = useState<StylizeSettings>(() => loadStylizeSettings());
  const [customPrompt, setCustomPrompt] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [keyStorage, setKeyStorage] = useState<StylizeKeyStorage>("session");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [seed, setSeed] = useState<number>(() => randomStylizeSeed());
  const [input, setInput] = useState<PreparedStylizeInput | null>(null);
  const [aiRaw, setAiRaw] = useState<Blob | null>(null);
  const [composed, setComposed] = useState<Blob | null>(null);
  const [model, setModel] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const k = readStylizeApiKey();
    setApiKey(k.apiKey);
    setKeyStorage(k.storage);
  }, [open]);

  // A different chart → stale capture.
  const activeId = activeChart?.id ?? null;
  useEffect(() => {
    setInput(null);
    setAiRaw(null);
    setModel("");
    setError(null);
    setPhase("idle");
  }, [activeId]);

  const update = useCallback((patch: Partial<StylizeSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveStylizeSettings(next);
      return next;
    });
  }, []);

  const semantics = useMemo(
    () =>
      activeChart
        ? extractChartSemantics(
            { kind: activeChart.kind, title: titleOverride || activeChart.title, xField: activeChart.xField, yField: activeChart.yField },
            sampleRows,
          )
        : null,
    [activeChart, sampleRows, titleOverride],
  );

  const themeUi = useMemo(() => getThemeUiColors(resolveRuntimeTheme(theme)), [theme]);

  // Recompose overlay whenever the raw image or toggle changes.
  useEffect(() => {
    let cancelled = false;
    if (!aiRaw || !semantics) {
      setComposed(null);
      return;
    }
    composeStylizedPng(aiRaw, semantics, {
      showData: settings.keepOverlay,
      colors: { panelBg: themeUi.bg, text: themeUi.text, muted: themeUi.muted, border: themeUi.border },
    })
      .then((b) => {
        if (!cancelled) setComposed(b);
      })
      .catch(() => {
        if (!cancelled) setComposed(aiRaw);
      });
    return () => {
      cancelled = true;
    };
  }, [aiRaw, semantics, settings.keepOverlay, themeUi]);

  const originalUrl = useObjectUrl(input?.blob ?? null);
  const resultUrl = useObjectUrl(composed);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) cancel();
  }, [open, cancel]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const run = useCallback(
    async (nextSeed: number) => {
      if (!activeChart || !semantics) return;
      cancel();
      const ac = new AbortController();
      abortRef.current = ac;
      setError(null);
      setWarnings([]);
      setSeed(nextSeed);
      try {
        let prepared = input;
        if (!prepared) {
          setPhase("capturing");
          const handler = useLoomStore.getState().pngExportHandler;
          const png = handler ? await handler() : null;
          if (!png) throw new StylizeError("Could not capture the chart image.", "Wait for the chart to finish drawing, then try again.");
          prepared = await prepareStylizeInput(png, themeUi.bg);
          setInput(prepared);
        }
        if (ac.signal.aborted) return;
        setPhase("running");
        if (settings.backend === "openai") writeStylizeApiKey(apiKey, keyStorage);
        const prompt = buildStylizePrompt({ presetId: settings.presetId, customPrompt, semantics });
        const res = await runStylize({ settings, prompt, input: prepared, seed: nextSeed, apiKey, signal: ac.signal });
        if (ac.signal.aborted) return;
        setAiRaw(res.image);
        setModel(res.model);
        setWarnings(res.warnings);
        setPhase("done");
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          setPhase(aiRaw ? "done" : "idle");
          return;
        }
        setError(
          e instanceof StylizeError ? { message: e.message, hint: e.hint } : { message: e instanceof Error ? e.message : "Stylize failed" },
        );
        setPhase("error");
      } finally {
        if (abortRef.current === ac) abortRef.current = null;
      }
    },
    [activeChart, semantics, cancel, input, themeUi.bg, settings, customPrompt, apiKey, keyStorage, aiRaw],
  );

  const recapture = useCallback(() => {
    setInput(null);
    setAiRaw(null);
  }, []);

  const save = useCallback(async () => {
    if (!composed) return;
    const name = `${slugify(semantics?.title || activeChart?.title || "loom-chart")}-ai-${settings.presetId}.png`;
    await downloadBlob(composed, name);
  }, [composed, semantics, activeChart, settings.presetId]);

  if (!open || typeof document === "undefined") return null;
  const busy = phase === "capturing" || phase === "running";

  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- Escape handled on window keydown
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center loom-overlay animate-fade-in p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-stylize-title"
    >
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stop backdrop dismiss */}
      <div
        className="bg-loom-surface border border-loom-border shadow-loom-lg rounded-xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="ai-stylize-title" className="text-sm font-semibold text-loom-text">AI stylize</h2>
            <p className="text-2xs text-loom-muted">
              Re-imagine this chart as a real pie, a watercolor, stained glass… Shapes are approximate; turn on the data overlay to keep the true numbers.
            </p>
          </div>
          <button type="button" className="text-loom-muted hover:text-loom-text text-lg leading-none px-1" onClick={onClose} aria-label="Close AI stylize">
            ×
          </button>
        </div>

        {!activeChart ? (
          <p className="text-xs text-loom-muted">Open a chart first.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Style preset">
              {[...STYLE_PRESETS, { id: CUSTOM_PRESET_ID, label: "Custom prompt", blurb: "Describe your own look" }].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.presetId === p.id}
                  title={p.blurb}
                  onClick={() => update({ presetId: p.id })}
                  className={`px-2.5 py-1 text-2xs rounded-full border ${settings.presetId === p.id ? "border-loom-accent bg-loom-accent/20 text-loom-text" : "border-loom-border text-loom-muted hover:text-loom-text"}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              className={inputCls}
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              maxLength={400}
              placeholder={settings.presetId === CUSTOM_PRESET_ID ? "e.g. a mosaic of sea glass on sand" : "Optional extra direction (e.g. on a rustic wooden table)"}
              aria-label="Style prompt"
            />

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-2xs text-loom-muted flex items-center gap-1.5">
                Backend
                <select
                  className={`${inputCls} w-auto`}
                  value={settings.backend}
                  onChange={(e) => update({ backend: e.target.value as StylizeBackend })}
                >
                  {(Object.keys(STYLIZE_BACKEND_LABELS) as StylizeBackend[]).map((b) => (
                    <option key={b} value={b}>
                      {STYLIZE_BACKEND_LABELS[b]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="text-2xs text-loom-muted underline" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
                {showSettings ? "Hide settings" : "Backend settings"}
              </button>
              <label className="text-2xs text-loom-muted flex items-center gap-1.5 ml-auto">
                <input type="checkbox" checked={settings.keepOverlay} onChange={(e) => update({ keepOverlay: e.target.checked })} />
                Keep data overlay
              </label>
            </div>

            {showSettings && (
              <div className="loom-card space-y-2 text-2xs text-loom-muted">
                {settings.backend === "worker" && (
                  <label className="flex items-center gap-2">
                    Engine
                    <select className={`${inputCls} w-auto`} value={settings.workerEngine} onChange={(e) => update({ workerEngine: e.target.value === "sd15" ? "sd15" : "flux" })}>
                      <option value="flux">FLUX.2 klein (edit, best shapes)</option>
                      <option value="sd15">Stable Diffusion 1.5 img2img</option>
                    </select>
                  </label>
                )}
                {settings.backend === "comfyui" && (
                  <>
                    <label className="block space-y-1">
                      <span>ComfyUI URL</span>
                      <input className={inputCls} value={settings.comfyBaseUrl} onChange={(e) => update({ comfyBaseUrl: e.target.value })} />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span>Checkpoint (blank = first)</span>
                        <input className={inputCls} value={settings.comfyCheckpoint} onChange={(e) => update({ comfyCheckpoint: e.target.value })} />
                      </label>
                      <label className="block space-y-1">
                        <span>ControlNet (blank = *canny*)</span>
                        <input className={inputCls} value={settings.comfyControlNet} onChange={(e) => update({ comfyControlNet: e.target.value })} />
                      </label>
                    </div>
                    <p>Runs fully offline. Start ComfyUI with <code>--enable-cors-header</code>; needs an SD 1.5 checkpoint and a canny ControlNet.</p>
                  </>
                )}
                {settings.backend === "openai" && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span>Base URL</span>
                        <input className={inputCls} value={settings.openaiBaseUrl} onChange={(e) => update({ openaiBaseUrl: e.target.value })} />
                      </label>
                      <label className="block space-y-1">
                        <span>Model</span>
                        <input className={inputCls} value={settings.openaiModel} onChange={(e) => update({ openaiModel: e.target.value })} />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span>API key</span>
                      <input type="password" autoComplete="off" className={inputCls} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={keyStorage === "local"} onChange={(e) => setKeyStorage(e.target.checked ? "local" : "session")} />
                      Remember key on this device (otherwise cleared when the tab closes; never exported)
                    </label>
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <figure className="space-y-1">
                <figcaption className="text-2xs text-loom-muted">Original</figcaption>
                <div className="aspect-video bg-loom-elevated border border-loom-border rounded flex items-center justify-center overflow-hidden">
                  {originalUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- blob URL preview
                    <img src={originalUrl} alt="Original chart" className="max-w-full max-h-full object-contain" />
                  ) : (
                    <span className="text-2xs text-loom-muted">Captured when you stylize</span>
                  )}
                </div>
              </figure>
              <figure className="space-y-1">
                <figcaption className="text-2xs text-loom-muted">
                  Stylized{model ? ` · ${model}` : ""}{phase === "done" ? ` · seed ${seed}` : ""}
                </figcaption>
                <div className="aspect-video bg-loom-elevated border border-loom-border rounded flex items-center justify-center overflow-hidden" aria-busy={busy}>
                  {busy ? (
                    <span className="text-2xs text-loom-muted animate-pulse" role="status">
                      {phase === "capturing" ? "Capturing chart…" : "Painting… (10–60 s)"}
                    </span>
                  ) : resultUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- blob URL preview
                    <img src={resultUrl} alt="AI-stylized chart (shapes approximate)" className="max-w-full max-h-full object-contain" />
                  ) : (
                    <span className="text-2xs text-loom-muted">No result yet</span>
                  )}
                </div>
              </figure>
            </div>

            {error && (
              <div className="text-2xs rounded border border-loom-border bg-loom-elevated p-2" role="alert">
                <p className="text-loom-text font-medium">{error.message}</p>
                {error.hint && <p className="text-loom-muted mt-0.5">{error.hint}</p>}
              </div>
            )}
            {warnings.map((w) => (
              <p key={w} className="text-2xs text-loom-muted" role="note">{w}</p>
            ))}

            <div className="flex flex-wrap items-center gap-2">
              {busy ? (
                <button type="button" className={btnCls} onClick={cancel}>
                  Cancel
                </button>
              ) : (
                <button type="button" className={primaryCls} onClick={() => void run(seed)}>
                  {aiRaw ? "Stylize again" : "Stylize"}
                </button>
              )}
              <button type="button" className={btnCls} disabled={busy} onClick={() => void run(randomStylizeSeed())} title="Same prompt, new random seed">
                Retry new seed
              </button>
              <button type="button" className={btnCls} disabled={busy || !input} onClick={recapture} title="Re-capture the chart (after you change it)">
                Re-capture chart
              </button>
              <button type="button" className={`${btnCls} ml-auto`} disabled={!composed || busy} onClick={() => void save()}>
                Save PNG
              </button>
            </div>
            <p className="text-2xs text-loom-muted">
              Exports are stamped “AI-stylized — shapes approximate”. The overlay values come from your data, not the model.
            </p>
          </>
        )}
      </div>
    </div>
  , document.body);
}
