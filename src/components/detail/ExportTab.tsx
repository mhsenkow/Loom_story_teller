// =================================================================
// ExportTab — capture settings + story / video / SVG / CSV long-tail
// =================================================================
// One-tap Share lives in the Share sheet (TopBar / “Share chart…”).
// This panel authors platform size / burn-in, then exports what Share
// doesn’t: dashboard packs, video, SVG, config JSON, and CSV.
// =================================================================

"use client";

import { useState, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLoomStore } from "@/lib/store";
import { queryResultToCsv, downloadCsv, type CsvExportProfile } from "@/lib/csvExport";
import { applyExplorerViewToRows } from "@/lib/explorerViewRows";
import { applyChartTimeWindow, resolveEffectiveTimeRec } from "@/lib/chartTime";
import {
  buildDashboardMicrositeHtml,
  buildMicrositeSlotsForDashboard,
  dashboardCaption,
  publishDashboardStory,
} from "@/lib/dashboardMicrosite";
import { isDesktop } from "@/lib/tauri";
import { beginShareReadyAspect, endShareReadyAspect } from "@/lib/shareReadySession";
import { invalidateSharePreview, warmSharePreview } from "@/lib/sharePreviewCache";
import {
  SOCIAL_PRESETS,
  getSocialPreset,
  shareOrDownloadFile,
  copyTextPromiseToClipboard,
  slugifyFilename,
} from "@/lib/socialExport";
import { buildZip, downloadBlob } from "@/lib/zipStore";
import { resolveDataProvenance } from "@/lib/dataProvenance";
import { SpecParityBadge } from "./SpecParityBadge";
import { chartSpecParity } from "@/lib/chartSpecParity";
import { svgExportMode } from "@/lib/chartSupport";

export default function ExportTab() {
  const {
    activeChart,
    pngExportHandler,
    svgExportHandler,
    svgExportLabel,
    selectedFile,
    sampleRows,
    queryResult,
    chartVisualOverrides,
    chartTitleOverrides,
    socialPresetId,
    setSocialPresetId,
    exportBurnIn,
    setExportBurnIn,
    exportSupersample,
    setExportSupersample,
    socialExportReady,
    setSocialExportReady,
    setSocialExportTarget,
    setToast,
    setViewMode,
    dashboards,
    activeDashboardId,
    vegaSpec,
    chartAnnotations,
    customRefLines,
  } = useLoomStore(
    useShallow((s) => ({
      activeChart: s.activeChart,
      pngExportHandler: s.pngExportHandler,
      svgExportHandler: s.svgExportHandler,
      svgExportLabel: s.svgExportLabel,
      selectedFile: s.selectedFile,
      sampleRows: s.sampleRows,
      queryResult: s.queryResult,
      chartVisualOverrides: s.chartVisualOverrides,
      chartTitleOverrides: s.chartTitleOverrides,
      socialPresetId: s.socialPresetId,
      setSocialPresetId: s.setSocialPresetId,
      exportBurnIn: s.exportBurnIn,
      setExportBurnIn: s.setExportBurnIn,
      exportSupersample: s.exportSupersample,
      setExportSupersample: s.setExportSupersample,
      socialExportReady: s.socialExportReady,
      setSocialExportReady: s.setSocialExportReady,
      setSocialExportTarget: s.setSocialExportTarget,
      setToast: s.setToast,
      setViewMode: s.setViewMode,
      dashboards: s.dashboards,
      activeDashboardId: s.activeDashboardId,
      vegaSpec: s.vegaSpec,
      chartAnnotations: s.chartAnnotations,
      customRefLines: s.customRefLines,
    })),
  );
  const [pngFeedback, setPngFeedback] = useState(false);
  const [svgFeedback, setSvgFeedback] = useState(false);
  const [configFeedback, setConfigFeedback] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [csvProfile, setCsvProfile] = useState<CsvExportProfile>("utf8");

  const clearError = useCallback(() => setCopyError(null), []);

  const displayTitle = activeChart
    ? (chartTitleOverrides[activeChart.id] ?? activeChart.title)
    : "";

  const runPlatformPng = useCallback(async (): Promise<Blob | null> => {
    // Prefer the warm Share cache so Export clipboard matches the Share preview.
    const cached = await warmSharePreview(socialPresetId);
    if (cached) return cached;
    const { capturePlatformPng } = await import("@/lib/capturePlatformPng");
    return capturePlatformPng(socialPresetId, { supersample: exportSupersample });
  }, [socialPresetId, exportSupersample]);

  const openShareSheet = useCallback(() => {
    if (!activeChart) {
      setToast("Pick or create a chart before sharing");
      return;
    }
    if (!sampleRows?.rows.length && !selectedFile) {
      setToast("Open data before sharing a chart");
      return;
    }
    // The Share sheet previews the current frame — warm that (not the Export preset).
    void warmSharePreview("current");
    useLoomStore.getState().setShareSheetOpen(true);
  }, [activeChart, sampleRows, selectedFile, setToast]);

  const capturePresetPng = useCallback(async (): Promise<Blob | null> => {
    return (await runPlatformPng()) ?? (pngExportHandler ? await pngExportHandler() : null);
  }, [runPlatformPng, pngExportHandler]);

  const handleCopyPng = useCallback(() => {
    setCopyError(null);
    setBusy("png");
    // Start the clipboard write inside the click: Safari drops the gesture after an await.
    const pngPromise = capturePresetPng();
    const blobPromise = pngPromise.then((b) => {
      if (!b) throw new Error("capture failed");
      return b.type === "image/png" ? b : new Blob([b], { type: "image/png" });
    });
    let write: Promise<void>;
    try {
      write =
        typeof ClipboardItem !== "undefined" && navigator.clipboard?.write
          ? navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })])
          : blobPromise.then(() => {
              throw new Error("clipboard unavailable");
            });
    } catch (e) {
      write = Promise.reject(e);
    }
    void (async () => {
      try {
        await write;
        setPngFeedback(true);
        setTimeout(() => setPngFeedback(false), 2000);
      } catch (e) {
        const captured = await pngPromise.catch(() => null);
        console.warn("Copy PNG failed:", e);
        setCopyError(
          captured
            ? "Your browser blocked copying. Allow clipboard access, or use Download instead."
            : "Could not capture chart PNG.",
        );
      } finally {
        setBusy(null);
      }
    })();
  }, [capturePresetPng]);

  const handleDownloadPng = useCallback(async () => {
    setCopyError(null);
    setBusy("png-download");
    try {
      const blob = await capturePresetPng();
      if (!blob) {
        setCopyError("Could not capture chart PNG.");
        return;
      }
      const presetTag = socialPresetId === "current" ? "" : `-${socialPresetId}`;
      const name = `${slugifyFilename(displayTitle || "chart")}${presetTag}.png`;
      if (isDesktop()) {
        const { saveBinaryAndReveal } = await import("@/lib/tauri");
        const path = await saveBinaryAndReveal(blob, name);
        setToast(path ? "PNG saved" : "Save cancelled");
        return;
      }
      const coarse =
        typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
      if (coarse) {
        const how = await shareOrDownloadFile(blob, name, displayTitle || "Loom chart");
        setToast(how === "shared" ? "Image ready to share" : "PNG saved");
      } else {
        downloadBlob(blob, name);
        setToast("PNG downloaded");
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      console.warn("Download PNG failed:", e);
      setCopyError("Couldn’t save the PNG on this device.");
    } finally {
      setBusy(null);
    }
  }, [capturePresetPng, socialPresetId, displayTitle, setToast]);

  const handleCopySvg = useCallback(async () => {
    if (!svgExportHandler) return;
    setCopyError(null);
    try {
      const svg = await svgExportHandler();
      if (svg) {
        await navigator.clipboard.writeText(svg);
        setSvgFeedback(true);
        setTimeout(() => setSvgFeedback(false), 2000);
      }
    } catch (e) {
      console.warn("Copy SVG failed:", e);
      setCopyError("Your browser blocked copying. Allow clipboard access, or use Download instead.");
    }
  }, [svgExportHandler]);

  const handleDownloadSvg = useCallback(async () => {
    if (!svgExportHandler) return;
    setCopyError(null);
    try {
      const svg = await svgExportHandler();
      if (svg) {
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        downloadBlob(blob, `${slugifyFilename(displayTitle || "chart")}.svg`);
      }
    } catch (e) {
      console.warn("Download SVG failed:", e);
      setCopyError("Export failed.");
    }
  }, [svgExportHandler, displayTitle]);

  const handleCopyChartConfig = useCallback(async () => {
    if (!activeChart) return;
    setCopyError(null);
    try {
      const config = {
        chart: {
          kind: activeChart.kind,
          title: activeChart.title,
          xField: activeChart.xField,
          yField: activeChart.yField,
          colorField: activeChart.colorField,
          sizeField: activeChart.sizeField,
        },
        visual: chartVisualOverrides,
      };
      await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
      setConfigFeedback(true);
      setTimeout(() => setConfigFeedback(false), 2000);
    } catch (e) {
      console.warn("Copy config failed:", e);
      setCopyError("Clipboard access denied.");
    }
  }, [activeChart, chartVisualOverrides]);

  const handleToggleShareReady = useCallback(() => {
    const next = !socialExportReady;
    setSocialExportReady(next);
    if (next) {
      setViewMode("chart");
      const nextPreset = getSocialPreset(socialPresetId);
      if (nextPreset.width && nextPreset.height) {
        beginShareReadyAspect(nextPreset.aspectId ?? undefined);
        // Frame at the same CSS geometry the export uses, so the preview matches the PNG.
        void import("@/lib/capturePlatformPng").then(({ frameShareReadyPreview }) =>
          frameShareReadyPreview(socialPresetId, exportSupersample),
        );
      }
      setToast("Share ready — Esc to exit (panel hides while framing)");
    } else {
      endShareReadyAspect();
      setSocialExportTarget(null);
    }
  }, [
    socialExportReady,
    setSocialExportReady,
    setViewMode,
    socialPresetId,
    exportSupersample,
    setSocialExportTarget,
    setToast,
  ]);

  const handleCarouselZip = useCallback(async () => {
    const dashId = activeDashboardId ?? dashboards[0]?.id;
    if (!dashId) {
      setCopyError("Make a story first: tap Tell a story in the chart’s Ideas.");
      return;
    }
    setBusy("carousel");
    setCopyError(null);
    try {
      const { exportStoryCarouselZip } = await import("@/lib/exportStoryCarousel");
      const result = await exportStoryCarouselZip(dashId, socialPresetId);
      if (!result) {
        setCopyError("Could not capture story slides.");
        return;
      }
      const dash = useLoomStore.getState().dashboards.find((d) => d.id === dashId);
      const name = `${slugifyFilename(dash?.name || "story")}-carousel.zip`;
      const { saveBinaryAndReveal } = await import("@/lib/tauri");
      if (isDesktop()) {
        const path = await saveBinaryAndReveal(result.blob, name);
        setToast(path ? `Saved ${result.count}-slide pack` : "Save cancelled");
      } else {
        await shareOrDownloadFile(result.blob, name, dash?.name || "Story pack");
        setToast(`Exported ${result.count}-slide carousel ZIP`);
      }
    } catch (e) {
      console.warn(e);
      setCopyError("Carousel export failed.");
    } finally {
      setBusy(null);
    }
  }, [activeDashboardId, dashboards, socialPresetId, setToast]);

  const handleStoryBundle = useCallback(async () => {
    const dashId = activeDashboardId ?? dashboards[0]?.id;
    if (!dashId) {
      setCopyError("Create a story dashboard first.");
      return;
    }
    setBusy("bundle");
    try {
      const st = useLoomStore.getState();
      const dash = st.dashboards.find((d) => d.id === dashId);
      if (!dash) return;
      const slots = buildMicrositeSlotsForDashboard(st, dash);
      const ogSlot = slots.find((s) => s.snapshotDataUrl);
      // The dashboard's own words, not the active chart's caption.
      const dashCaption = dashboardCaption(dash.name, slots);
      const html = buildDashboardMicrositeHtml({
        dashboardName: dash.name,
        slots,
        lastUpdatedMs: dash.lastRefreshedAt ?? null,
        layoutTemplate: dash.layoutTemplate ?? "auto",
        ogImageDataUrl: ogSlot?.snapshotDataUrl ?? null,
        caption: dashCaption,
        offline: true,
      });
      const enc = new TextEncoder();
      const entries: { name: string; data: Uint8Array }[] = [
        { name: "index.html", data: enc.encode(html) },
        { name: "caption.txt", data: enc.encode(dashCaption) },
      ];
      if (vegaSpec) {
        entries.push({
          name: "chart-spec.json",
          data: enc.encode(JSON.stringify(vegaSpec, null, 2)),
        });
      }
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i]!;
        if (!s.snapshotDataUrl?.startsWith("data:")) continue;
        const b64 = s.snapshotDataUrl.split(",")[1];
        if (!b64) continue;
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        entries.push({
          name: `slides/${String(i + 1).padStart(2, "0")}.png`,
          data: bin,
        });
      }
      const zipBytes = buildZip(entries);
      const ab = zipBytes.buffer.slice(
        zipBytes.byteOffset,
        zipBytes.byteOffset + zipBytes.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([ab], { type: "application/zip" });
      const name = `${slugifyFilename(dash.name)}-story-bundle.zip`;
      if (isDesktop()) {
        const { saveBinaryAndReveal } = await import("@/lib/tauri");
        const path = await saveBinaryAndReveal(blob, name);
        setToast(path ? "Story bundle saved" : "Save cancelled");
      } else {
        downloadBlob(blob, name);
        setToast("Story bundle downloaded");
      }
    } catch (e) {
      console.warn(e);
      setCopyError("Story bundle failed.");
    } finally {
      setBusy(null);
    }
  }, [activeDashboardId, dashboards, vegaSpec, setToast]);

  const publishStoryNow = useCallback((dashId: string, captionInput: string) => {
    const st = useLoomStore.getState();
    const dash = st.dashboards.find((d) => d.id === dashId);
    if (!dash) return Promise.resolve();
    setBusy("publish");
    setCopyError(null);
    const published = publishDashboardStory({ state: st, dashboard: dash, caption: captionInput });
    // Start the clipboard write inside the confirm gesture (iOS drops it after network awaits).
    const copied = copyTextPromiseToClipboard(
      published.then((r) => {
        if (!r?.url) throw new Error(r?.error || "publish failed");
        return r.url;
      }),
    );
    return (async () => {
      try {
        const r = await published;
        if (r?.url) {
          const ok = await copied;
          setToast(ok ? "Dashboard story published — link copied" : `Dashboard story published: ${r.url}`);
        } else {
          setCopyError(r?.error || "Publish unavailable offline — download the story bundle instead.");
        }
      } catch (e) {
        console.warn(e);
        setCopyError("Publish failed.");
      } finally {
        setBusy(null);
      }
    })();
  }, [setToast]);

  const handlePublishStory = useCallback(() => {
    const dashId = activeDashboardId ?? dashboards[0]?.id;
    if (!dashId) {
      setCopyError("Create a story dashboard first.");
      return;
    }
    const st = useLoomStore.getState();
    const dash = st.dashboards.find((d) => d.id === dashId);
    if (!dash) return;
    const slots = buildMicrositeSlotsForDashboard(st, dash);
    if (!slots.some((s) => s.snapshotDataUrl?.startsWith("data:image/"))) {
      setCopyError("Add a chart snapshot to the dashboard before publishing — the link preview needs an image.");
      return;
    }
    st.setPromptDialog({
      title: "Publish a public dashboard story link?",
      message: "Anyone with the URL can view it. This caption shows under the link preview.",
      defaultValue: dashboardCaption(dash.name, slots),
      confirmLabel: "Publish link",
      onConfirm: (val) => {
        if (val === null) return;
        return publishStoryNow(dashId, val);
      },
    });
  }, [activeDashboardId, dashboards, publishStoryNow]);

  const handleExportVideo = useCallback(async () => {
    setBusy("video");
    setCopyError(null);
    try {
      // Record the same framed composite the PNG export produces (burn-in band, safe zones,
      // exact preset size) from a dedicated offscreen canvas — never the live stage layers.
      const presetId = socialPresetId === "current" ? "stories" : socialPresetId;
      const { capturePlatformPng } = await import("@/lib/capturePlatformPng");
      const { blobToDrawable } = await import("@/lib/captureHelpers");
      const frame = await capturePlatformPng(presetId, { supersample: 1 });
      if (!frame) {
        setCopyError("Chart canvas not ready.");
        return;
      }
      const img = await blobToDrawable(frame);
      const off = document.createElement("canvas");
      off.width = img.width;
      off.height = img.height;
      const octx = off.getContext("2d");
      if (!octx || off.width === 0 || off.height === 0) {
        if ("close" in img) img.close();
        setCopyError("Chart canvas not ready.");
        return;
      }
      octx.drawImage(img, 0, 0);
      if ("close" in img) img.close();
      // The recorder loads only when a reel is exported (keeps it out of first-load JS).
      const { pickReelMime, recordCompositeReelDetailed, reelExtension } = await import("@/lib/socialReel");
      const supported = (m: string) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m);
      const mimeType = pickReelMime(supported) ?? undefined;
      const { getThemeUiColors } = await import("@/lib/chartPalettes");
      const { resolveRuntimeTheme } = await import("@/lib/resolveEffectiveTheme");
      // Unrevealed frames show the chart background, not black.
      const bgColor = getThemeUiColors(resolveRuntimeTheme(useLoomStore.getState().appSettings.theme)).bg;
      const reel = await recordCompositeReelDetailed([off], { durationMs: 6000, fps: 30, animateReveal: true, mimeType, bgColor });
      if (!reel) {
        setCopyError("Video export not supported in this browser.");
        return;
      }
      const ext = reelExtension(reel.mimeType || reel.blob.type);
      const name = `${slugifyFilename(displayTitle || "chart")}-reel.${ext}`;
      await shareOrDownloadFile(reel.blob, name, displayTitle || "Loom reel");
      setToast(ext === "mp4" ? "Short video exported (MP4)" : "Short video exported (WebM — this browser can’t record MP4)");
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      console.warn(e);
      setCopyError("Video export failed.");
    } finally {
      setBusy(null);
    }
  }, [socialPresetId, displayTitle, setToast]);

  const hasChartExport = activeChart && (pngExportHandler || svgExportHandler);
  const hasTableData = sampleRows && sampleRows.rows.length > 0 && selectedFile;
  const hasQueryData = queryResult && queryResult.rows.length > 0;
  const preset = getSocialPreset(socialPresetId);
  const hasStory = dashboards.length > 0;
  const svgMode = svgExportMode(vegaSpec, activeChart?.kind);
  const annotationCount = activeChart ? (chartAnnotations[activeChart.id]?.length ?? 0) : 0;
  const refLineCount = activeChart ? (customRefLines[activeChart.id]?.length ?? 0) : 0;
  const isRasterSvgFallback = svgMode === "off" || Boolean(svgExportLabel?.includes("Visual SVG snapshot"));

  return (
    <div className="p-3 space-y-4">
      {hasChartExport && (
        <button
          type="button"
          onClick={openShareSheet}
          className="loom-btn-primary w-full min-h-10 text-sm font-semibold rounded-lg"
        >
          Share chart…
        </button>
      )}
      <p className="text-2xs text-loom-muted leading-snug">
        Share sheet handles image, caption, link, and NeoSpace. Below: platform framing,
        story packs, video, SVG, and CSV.
      </p>
      {copyError && (
        <p role="alert" className="text-2xs text-loom-warning-text bg-loom-warning/10 border border-loom-warning/30 rounded px-2 py-1.5 flex items-center justify-between gap-2">
          <span>{copyError}</span>
          <button type="button" onClick={clearError} className="shrink-0 text-loom-muted hover:text-loom-text" aria-label="Dismiss">×</button>
        </p>
      )}

      {/* Capture settings — authoring for Share + story/video */}
      <div className="space-y-1.5">
        <span className="text-2xs font-semibold text-loom-muted uppercase tracking-wider">Capture settings</span>
        <div className="loom-card space-y-2">
          <label className="block text-2xs text-loom-muted">
            Platform size
            <select
              className="loom-input w-full mt-1 text-xs"
              value={socialPresetId}
              aria-label="Platform size preset"
              onChange={(e) => {
                invalidateSharePreview();
                setSocialPresetId(e.target.value as typeof socialPresetId);
              }}
            >
              {SOCIAL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}{p.width ? ` (${p.width}×${p.height})` : ""}
                </option>
              ))}
            </select>
          </label>
          <p className="text-2xs text-loom-muted">{preset.blurb}</p>
          <label className="flex items-center gap-2 text-2xs text-loom-text">
            <input
              type="checkbox"
              aria-label="2× supersample (sharper feed posts)"
              checked={exportSupersample === 2}
              onChange={(e) => {
                invalidateSharePreview();
                setExportSupersample(e.target.checked ? 2 : 1);
              }}
              className="rounded border-loom-border accent-loom-accent"
            />
            2× supersample (sharper feed posts)
          </label>
          <button
            type="button"
            onClick={handleToggleShareReady}
            className={`w-full px-3 py-2 text-xs font-medium rounded border transition-colors ${
              socialExportReady
                ? "border-loom-accent bg-loom-accent/15 text-loom-accent"
                : "text-loom-text bg-loom-elevated border-loom-border hover:border-loom-accent"
            }`}
          >
            {socialExportReady ? "Exit share-ready frame" : "Share-ready preview"}
          </button>
          <p className="text-2xs text-loom-muted leading-snug">
            Frames the chart at the platform size on canvas. Esc exits; the side panels hide while framing.
          </p>
          <div className="border-t border-loom-border/50 pt-2 space-y-1.5">
            <span className="text-2xs text-loom-muted">Burn-in footer</span>
            {(
              [
                ["includeSource", "Source (if no on-chart footnote)"],
                ["includeTimestamp", "Timestamp"],
                ["includeHandle", "Handle"],
                ["includeLoomMark", "Made with Loom"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-2xs text-loom-text">
                <input
                  type="checkbox"
                  aria-label={label}
                  checked={!!exportBurnIn[key]}
                  onChange={(e) => {
                    invalidateSharePreview();
                    setExportBurnIn((prev) => ({ ...prev, [key]: e.target.checked }));
                  }}
                  className="rounded border-loom-border accent-loom-accent"
                />
                {label}
              </label>
            ))}
            {exportBurnIn.includeHandle && (
              <input
                type="text"
                className="loom-input w-full text-xs"
                aria-label="Social handle for burn-in footer"
                placeholder="@handle"
                value={exportBurnIn.handleText}
                onChange={(e) => {
                  invalidateSharePreview();
                  setExportBurnIn((prev) => ({ ...prev, handleText: e.target.value }));
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Story dashboard — multi-chart packs Share sheet doesn’t do */}
      <div className="space-y-1.5">
        <span className="text-2xs font-semibold text-loom-muted uppercase tracking-wider">Story dashboard</span>
        <div className="loom-card space-y-2">
          {!hasStory && (
            <p className="text-2xs text-loom-muted py-1">
              Make a story first — tap Tell a story in the chart’s Ideas — then export slides here.
            </p>
          )}
          <button
            type="button"
            onClick={handleCarouselZip}
            disabled={!!busy || !hasStory}
            className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
            title="Fresh PNG of each story slide at the platform size"
          >
            {busy === "carousel" ? "Building carousel…" : "Download carousel ZIP (fresh slides)"}
          </button>
          <button
            type="button"
            onClick={handleStoryBundle}
            disabled={!!busy || !hasStory}
            className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
            title="Offline HTML + saved view snapshots (not a live re-capture)"
          >
            {busy === "bundle" ? "Bundling…" : "Download offline bundle (HTML + snapshots)"}
          </button>
          <button
            type="button"
            onClick={handlePublishStory}
            disabled={!!busy || !hasStory}
            className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
            title="Public multi-slide story page — for a single chart, use Share → Copy link"
          >
            {busy === "publish" ? "Publishing…" : "Publish dashboard story link"}
          </button>
          <p className="text-2xs text-loom-muted leading-snug">
            For one chart (with its data if you like), use Share → Copy link instead.
          </p>
        </div>
      </div>

      {/* Video */}
      <div className="space-y-1.5">
        <span className="text-2xs font-semibold text-loom-muted uppercase tracking-wider">Video</span>
        <div className="loom-card space-y-2">
          <button
            type="button"
            onClick={handleExportVideo}
            disabled={!hasChartExport || !!busy}
            className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
          >
            {busy === "video" ? "Recording…" : "Export short video (Reel)"}
          </button>
          <p className="text-2xs text-loom-muted leading-snug">
            ~6s reveal of the framed chart at the selected size (Stories when “Current frame”). MP4 where the browser can record it, WebM otherwise.
          </p>
        </div>
      </div>

      {/* Chart files */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-semibold text-loom-muted uppercase tracking-wider">Chart files</span>
          {activeChart ? <SpecParityBadge kind={activeChart.kind} /> : null}
        </div>
        <div className="loom-card space-y-2">
          {!hasChartExport ? (
            <p className="text-2xs text-loom-muted py-1">Select a chart to export PNG, SVG, or config.</p>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCopyPng}
                disabled={!pngExportHandler || !!busy}
                aria-label={`Copy ${preset.label} PNG to clipboard`}
                className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
              >
                {pngFeedback ? "Copied!" : busy === "png" ? "Capturing…" : `Copy ${preset.label} PNG`}
              </button>
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={!pngExportHandler || !!busy}
                aria-label={`Download ${preset.label} PNG${preset.width ? ` (${preset.width}×${preset.height})` : ""}`}
                className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
              >
                {busy === "png-download" ? "Capturing…" : `Download ${preset.label} PNG`}
              </button>
              <button
                type="button"
                onClick={handleCopySvg}
                disabled={!svgExportHandler}
                aria-label="Copy chart as SVG to clipboard"
                className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
              >
                {svgFeedback ? "Copied!" : isRasterSvgFallback ? "Copy SVG (raster fallback)" : svgExportLabel ? "Copy SVG (Vega approx.)" : "Copy SVG"}
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                disabled={!svgExportHandler}
                aria-label="Download chart as SVG file"
                className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent disabled:opacity-50"
              >
                Download SVG
              </button>
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded border font-medium ${
                    isRasterSvgFallback
                      ? "border-loom-warning/40 bg-loom-warning/10 text-loom-warning-text"
                      : "border-loom-accent/40 bg-loom-accent/10 text-loom-accent"
                  }`}
                >
                  {isRasterSvgFallback ? "Raster-backed fallback" : "Vector SVG"}
                </span>
                {annotationCount > 0 ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-loom-border bg-loom-elevated text-loom-text">
                    {annotationCount} vector note{annotationCount === 1 ? "" : "s"}
                  </span>
                ) : null}
                {refLineCount > 0 ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-loom-border bg-loom-elevated text-loom-text">
                    {refLineCount} ref line{refLineCount === 1 ? "" : "s"}
                  </span>
                ) : null}
              </div>
              {svgExportLabel && (
                <p className="text-2xs text-loom-muted leading-snug">{svgExportLabel}</p>
              )}
              <button
                type="button"
                onClick={handleCopyChartConfig}
                aria-label="Copy chart and visual config as JSON"
                className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent"
              >
                {configFeedback ? "Copied!" : "Copy fields + look (JSON)"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined") window.print();
                }}
                aria-label="Print or save as PDF"
                className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent"
              >
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={async () => {
                  const st = useLoomStore.getState();
                  const slug = slugifyFilename(displayTitle || selectedFile?.name || "loom-chart");
                  const entries: { name: string; data: Uint8Array }[] = [];
                  const enc = new TextEncoder();
                  if (pngExportHandler) {
                    try {
                      const png = await pngExportHandler();
                      if (png) entries.push({ name: `${slug}.png`, data: new Uint8Array(await png.arrayBuffer()) });
                    } catch { /* optional */ }
                  }
                  if (sampleRows?.rows.length) {
                    const explorer = applyExplorerViewToRows(sampleRows.rows, sampleRows.columns, {
                      columnFilters: st.tableColumnFilters,
                      filterRowIndices: st.tableFilterRowIndices,
                      columnStats: st.columnStats,
                      sortColumn: st.tableSortColumn,
                      sortDir: st.tableSortDir,
                    });
                    const timed = applyChartTimeWindow(
                      explorer.rows,
                      sampleRows.columns,
                      resolveEffectiveTimeRec(st.viewTimeWindow, st.viewTimeField, activeChart),
                    );
                    const csvText = queryResultToCsv({ ...sampleRows, rows: timed.rows }, csvProfile);
                    entries.push({ name: `${slug}.csv`, data: enc.encode(csvText) });
                  }
                  if (activeChart?.spec) {
                    entries.push({ name: "spec.vl.json", data: enc.encode(JSON.stringify(activeChart.spec, null, 2)) });
                  }
                  const configDoc = {
                    version: 1,
                    exportedAt: new Date().toISOString(),
                    title: displayTitle,
                    chart: activeChart,
                    visual: chartVisualOverrides,
                    filters: st.tableColumnFilters,
                    timeWindow: st.viewTimeWindow,
                    provenance: resolveDataProvenance(selectedFile, {
                      loadedRows: sampleRows?.rows.length ?? null,
                      totalRows: sampleRows?.total_rows ?? selectedFile?.row_count ?? null,
                    }),
                  };
                  entries.push({ name: "loom-chart.json", data: enc.encode(JSON.stringify(configDoc, null, 2)) });
                  const readme = [
                    `# ${displayTitle || activeChart?.title || "Loom Chart"}`,
                    "",
                    `Exported: ${new Date().toLocaleString()}`,
                    `Source: ${selectedFile?.name ?? "Unknown"}`,
                    `Chart: ${activeChart?.kind ?? "unknown"} (${activeChart?.xField ?? ""} × ${activeChart?.yField ?? "count"})`,
                    "",
                    "## Contents",
                    "- `*.png` — rendered chart image",
                    "- `*.csv` — active cohort data rows",
                    `- \`spec.vl.json\` — ${
                      activeChart
                        ? chartSpecParity(activeChart.kind).portable === "native"
                          ? "portable native Vega-Lite specification"
                          : chartSpecParity(activeChart.kind).portable === "stand-in"
                            ? "Vega-Lite stand-in (see README in bundle)"
                            : "empty — no portable Vega-Lite spec (see loom-chart.json)"
                        : "chart specification"
                    }`,
                    "- `loom-chart.json` — full Loom chart recipe, visual overrides, filters, and provenance",
                  ].join("\n");
                  entries.push({ name: "README.md", data: enc.encode(readme) });
                  const zipBytes = buildZip(entries);
                  downloadBlob(new Blob([zipBytes as BlobPart], { type: "application/zip" }), `${slug}-bundle.zip`);
                  setToast("Downloaded reproducible bundle (.zip)");
                }}
                aria-label="Download reproducible chart bundle as ZIP"
                className="w-full px-3 py-2 text-xs font-medium text-loom-accent bg-loom-accent/10 border border-loom-accent/40 rounded hover:bg-loom-accent/20"
              >
                Reproducible Bundle (.zip)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Data */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-semibold text-loom-muted uppercase tracking-wider">Data</span>
          {(hasTableData || hasQueryData) && (
            <div className="inline-flex rounded border border-loom-border overflow-hidden text-[10px]" role="group" aria-label="CSV format">
              {(["utf8", "excel"] as CsvExportProfile[]).map((prof) => (
                <button
                  key={prof}
                  type="button"
                  aria-pressed={csvProfile === prof}
                  onClick={() => setCsvProfile(prof)}
                  className={`px-1.5 py-0.5 ${csvProfile === prof ? "bg-loom-accent/20 text-loom-accent font-medium" : "text-loom-muted hover:text-loom-text"}`}
                >
                  {prof === "utf8" ? "UTF-8" : "Excel"}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="loom-card space-y-2">
          {hasTableData && (() => {
            const st = useLoomStore.getState();
            const explorer = applyExplorerViewToRows(sampleRows!.rows, sampleRows!.columns, {
              columnFilters: st.tableColumnFilters,
              filterRowIndices: st.tableFilterRowIndices,
              columnStats: st.columnStats,
              sortColumn: st.tableSortColumn,
              sortDir: st.tableSortDir,
            });
            const timed = applyChartTimeWindow(
              explorer.rows,
              sampleRows!.columns,
              resolveEffectiveTimeRec(st.viewTimeWindow, st.viewTimeField, activeChart),
            );
            const isFiltered = timed.rows.length !== sampleRows!.rows.length;
            return (
              <div className="space-y-1.5">
                {isFiltered && (
                  <button
                    type="button"
                    onClick={() => {
                      const csv = queryResultToCsv({ ...sampleRows!, rows: timed.rows }, csvProfile);
                      downloadCsv(csv, `${selectedFile?.name?.replace(/\.[^.]+$/, "") || "table"}-filtered`);
                    }}
                    aria-label="Export filtered cohort rows as CSV file"
                    className="w-full px-3 py-2 text-xs font-medium text-loom-accent bg-loom-accent/10 border border-loom-accent/40 rounded hover:bg-loom-accent/20"
                  >
                    Export filtered cohort ({timed.rows.length.toLocaleString()} rows)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const csv = queryResultToCsv(sampleRows!, csvProfile);
                    downloadCsv(csv, selectedFile?.name?.replace(/\.[^.]+$/, "") || "table");
                  }}
                  aria-label="Export current table data as CSV file"
                  className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent"
                >
                  Export {isFiltered ? `full sample (${sampleRows!.rows.length.toLocaleString()} rows)` : "table to CSV"}
                </button>
              </div>
            );
          })()}
          {hasQueryData && (
            <button
              type="button"
              onClick={() => {
                const csv = queryResultToCsv(queryResult!, csvProfile);
                downloadCsv(csv, selectedFile ? `query-${selectedFile.name.replace(/\.[^.]+$/, "")}` : "query-results");
              }}
              aria-label="Export query results as CSV file"
              className="w-full px-3 py-2 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded hover:border-loom-accent"
            >
              Export query results to CSV
            </button>
          )}
          {!hasTableData && !hasQueryData && (
            <p className="text-2xs text-loom-muted py-1">Open a file or run a query to export data as CSV.</p>
          )}
        </div>
      </div>
    </div>
  );
}
