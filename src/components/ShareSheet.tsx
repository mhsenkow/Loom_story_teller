// =================================================================
// ShareSheet — one-tap "post this chart" flow
// =================================================================
// Phone: bottom sheet whose primary button hands image + caption + link
// to the system share sheet in one tap. Tablet / desktop: preview stage
// beside an action rail. The preview shows the exact bytes that will be
// uploaded: the 1200×627 link card (mock unfurl), the post image at the
// chosen size, or the 9:16 story. Published links are remembered per
// chart + options (shareHistory) so reopening never re-publishes, and
// this device keeps the token that can delete the page.
// =================================================================

"use client";

import { handOffToNeoSpace } from "@/lib/neospaceShare";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLoomStore } from "@/lib/store";
import { useShallow } from "zustand/react/shallow";
import {
  blobToDataUrl,
  blueskyShareHref,
  composeStoryImage,
  copyTextPromiseToClipboard,
  copyTextToClipboard,
  emailShareHref,
  INSTAGRAM_DIRECT_URL,
  mastodonShareHref,
  normalizeMastodonServer,
  SEENU_URL,
  facebookShareHref,
  linkedInComposeHref,
  linkedInShareHref,
  redditShareHref,
  telegramShareHref,
  whatsappShareHref,
  xShareHref,
  shareHeadline,
  slugifyFilename,
  threadsShareHref,
  type SocialPresetId,
} from "@/lib/socialExport";
import { deleteStoryFromWorker, publishStoryToWorker } from "@/lib/storyPublish";
import { getThemeUiColors } from "@/lib/chartPalettes";
import { downloadBlob, savedToast } from "@/lib/download";
import { isCapacitor, isDesktop, isNativeShell } from "@/lib/tauri";
import { chartLinkFromState, isLiveChartLink, summarizeChartLinkState } from "@/lib/chartLink";
import { CHART_ASPECTS } from "@/lib/chartViewport";
import { currentChartShareUrl } from "./ChartLinkSync";
import {
  buildShareDataSnapshot,
  chartEncodedColumnNames,
  defaultIncludeShareData,
  isViewOnlyShare,
  shareIncludeDataDetail,
  VIEW_ONLY_SHARE_NOTE,
} from "@/lib/shareLineage";
import { SpecParityBadge } from "@/components/detail/SpecParityBadge";
import { getFocusableElements, trapTabKey } from "@/lib/focusTrap";
import { useShellMode } from "@/lib/useMediaQuery";
import { useKeyboardBottomInset } from "@/lib/useVisualViewport";
import {
  peekSharePreview,
  sharePreviewKeyFromStore,
  warmSharePreview,
} from "@/lib/sharePreviewCache";
import { specParityShareLine } from "@/lib/specParityUi";
import { buildChartReading, readingTargetsFor } from "@/lib/chartReading";
import {
  buildShareAltText,
  buildShareCaption,
  buildShareInsight,
  buildStoryPayload,
  cleanSourceLabel,
  postLengths,
  postText,
  shareDescription,
  shareEmbedHtml,
  shareMarkdown,
  SHARE_ALT_SHORT_MAX,
} from "@/lib/shareText";
import { getSharedLink, putSharedLink, removeSharedLink, shareHistoryKey } from "@/lib/shareHistory";
import { buildImageShareAttempts, shareWithFallback } from "@/lib/nativeExport";

/** Remembered Mastodon server (per device). */
const MASTODON_SERVER_KEY = "loom-mastodon-server";
/** Remembered "add #dataviz tags" choice. */
const HASHTAGS_KEY = "loom-share-hashtags";
/** Figure upload cap before it is re-encoded as JPEG. */
const FIG_PNG_MAX_BYTES = 1_500_000;

function readMastodonServer(): string | null {
  try {
    return normalizeMastodonServer(localStorage.getItem(MASTODON_SERVER_KEY) ?? "");
  } catch {
    return null;
  }
}

function readHashtags(): boolean {
  try {
    return localStorage.getItem(HASHTAGS_KEY) === "1";
  } catch {
    return false;
  }
}

/** Post-image sizes offered as chips (9:16 is the Story preview, framed in the safe band). */
const SIZES: { id: SocialPresetId; label: string; hint: string }[] = [
  { id: "current", label: "Original", hint: "As on screen" },
  { id: "ig-square", label: "Square", hint: "1080×1080" },
  { id: "ig-portrait", label: "Portrait 4:5", hint: "1080×1350" },
  { id: "x-landscape", label: "Wide", hint: "1200×675" },
];

type PreviewMode = "card" | "post" | "story";
const PREVIEW_MODES: { id: PreviewMode; label: string }[] = [
  { id: "card", label: "Link card" },
  { id: "post", label: "Post image" },
  { id: "story", label: "Story" },
];

type InstagramKind = "post" | "story";
/** An image share waiting for a fresh tap (iOS drops share() after slow work). */
type PendingShare = { label: string; data: ShareData[]; fallback?: () => Promise<void> };

/** The 1200×627 card that unfurls on LinkedIn, Slack, iMessage, X… */
type LinkCard = { blob: Blob; dataUrl: string; usedFallback: boolean };

/** Re-encode a large PNG figure as JPEG q0.9 so the publish stays under the Worker cap. */
async function figureForUpload(blob: Blob): Promise<string> {
  if (blob.size <= FIG_PNG_MAX_BYTES) return blobToDataUrl(blob);
  try {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext("2d")?.drawImage(bmp, 0, 0);
    bmp.close();
    return c.toDataURL("image/jpeg", 0.9);
  } catch {
    return blobToDataUrl(blob);
  }
}

/**
 * The 1200×627 link card: the chart repainted at card size with the headline,
 * insight, source and date (linkCard.renderActiveLinkCard). No silent
 * letterbox of the screen frame — a failed render shows Retry instead.
 */
async function buildLinkCard(opts: { headline: string; insight: string; source: string; date: Date }): Promise<LinkCard | null> {
  try {
    const { renderActiveLinkCard } = await import("@/lib/linkCard");
    const card = await renderActiveLinkCard({ headline: opts.headline, insight: opts.insight || null, source: opts.source || null, date: opts.date });
    return { blob: card.blob, dataUrl: card.dataUrl, usedFallback: card.usedFallback };
  } catch {
    return null;
  }
}

/** Relative luminance check for a #rrggbb theme background. */
function bgIsLight(hex: string): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex.trim());
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h!, 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.5;
}

/** True on phones and in native shells, where the system share sheet is the best target. */
function prefersSystemShare(desktopApp: boolean): boolean {
  if (typeof window === "undefined" || desktopApp) return false;
  if (isNativeShell()) return true;
  return !!window.matchMedia?.("(pointer: coarse)").matches;
}

export function ShareSheet() {
  const open = useLoomStore((s) => s.shareSheetOpen);
  if (!open) return null;
  return <ShareSheetBody />;
}

function ShareSheetBody() {
  const {
    activeChart,
    chartTitleOverrides,
    setChartTitleOverride,
    selectedFile,
    sampleRows,
    exportBurnIn,
    setExportBurnIn,
    setShareSheetOpen,
    setPanelTab,
    panelOpen,
    togglePanel,
    setToast,
    theme,
    chartAspect,
    chartVisualOverrides,
    focusedSeries,
    customRefLines,
    chartAnnotations,
    pinnedTooltips,
    smartResults,
    barStackMode,
    showMarginals,
    connectScatterTrail,
  } = useLoomStore(
    useShallow((s) => ({
      activeChart: s.activeChart,
      chartTitleOverrides: s.chartTitleOverrides,
      setChartTitleOverride: s.setChartTitleOverride,
      selectedFile: s.selectedFile,
      sampleRows: s.sampleRows,
      exportBurnIn: s.exportBurnIn,
      setExportBurnIn: s.setExportBurnIn,
      setShareSheetOpen: s.setShareSheetOpen,
      setPanelTab: s.setPanelTab,
      panelOpen: s.panelOpen,
      togglePanel: s.togglePanel,
      setToast: s.setToast,
      theme: s.appSettings.theme,
      chartAspect: s.appSettings.chartAspect,
      chartVisualOverrides: s.chartVisualOverrides,
      focusedSeries: s.focusedSeries,
      customRefLines: s.customRefLines,
      chartAnnotations: s.chartAnnotations,
      pinnedTooltips: s.pinnedTooltips,
      smartResults: s.smartResults,
      barStackMode: s.barStackMode,
      showMarginals: s.showMarginals,
      connectScatterTrail: s.connectScatterTrail,
    })),
  );

  const shellMode = useShellMode();
  const keyboardInset = useKeyboardBottomInset();
  const wide = shellMode !== "phone";
  const split = shellMode === "tablet" || shellMode === "desktop";

  /** Mac/Windows Tauri only — iPad app is not “desktop” for share labels / NeoSpace. */
  const desktopApp = useMemo(isDesktop, []);
  const nativeShell = useMemo(isNativeShell, []);
  const systemFirst = useMemo(() => prefersSystemShare(desktopApp), [desktopApp]);
  const canSystemShare = typeof navigator !== "undefined" && typeof navigator.share === "function" && !desktopApp;
  const canCopyImage = typeof navigator !== "undefined" && typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
  /** Capacitor has no external-URL opener, so the handoff would strand the user. */
  const neoSpaceAvailable = useMemo(() => !desktopApp && !isCapacitor(), [desktopApp]);

  const [sizeId, setSizeId] = useState<SocialPresetId>("current");
  const [mode, setMode] = useState<PreviewMode>("card");
  const chartTitle = activeChart ? (chartTitleOverrides[activeChart.id] ?? activeChart.title) : "";
  const [draftTitle, setDraftTitle] = useState(chartTitle);
  const [blob, setBlob] = useState<Blob | null>(() => {
    const key = sharePreviewKeyFromStore("current");
    return key ? peekSharePreview(key) : null;
  });
  const [capturing, setCapturing] = useState(() => {
    const key = sharePreviewKeyFromStore("current");
    return !(key && peekSharePreview(key));
  });
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [card, setCard] = useState<LinkCard | null>(null);
  const [cardState, setCardState] = useState<"idle" | "building" | "failed">("idle");
  const [cardRetry, setCardRetry] = useState(0);
  const [storyBlob, setStoryBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "share" | "neospace" | "instagram" | "seenu" | "system" | "delete">(null);
  /** After a desktop SeenU handoff: what landed, plus redo buttons. */
  const [seenuHelp, setSeenuHelp] = useState<{ saved: boolean; copied: boolean } | null>(null);
  /** After a desktop LinkedIn image handoff: clipboard/download status + honest next steps. */
  const [linkedInHelp, setLinkedInHelp] = useState<{ copiedImage: boolean; savedImage: boolean; copiedCaption: boolean } | null>(null);
  const [instagramOpen, setInstagramOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pending, setPending] = useState<PendingShare | null>(null);
  const [mastodonServer, setMastodonServer] = useState<string | null>(readMastodonServer);
  const [mastodonAsk, setMastodonAsk] = useState(false);
  const [mastodonDraft, setMastodonDraft] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [storyId, setStoryId] = useState<string | null>(null);
  const [deleteToken, setDeleteToken] = useState<string | null>(null);
  const [destinations, setDestinations] = useState(false);
  const [copied, setCopied] = useState<null | "caption" | "link" | "image" | "alt" | "markdown" | "embed" | "iframe" | "json">(null);
  const [includeData, setIncludeData] = useState(() => defaultIncludeShareData(selectedFile));
  const [hashtags, setHashtags] = useState(readHashtags);
  const captureSeq = useRef(0);
  const cardSeq = useRef(0);
  const previewChartSigRef = useRef<string | null>(null);
  /** Rendered post images per size, so flipping chips back is instant. */
  const sizeBlobs = useRef(new Map<string, Blob>());
  /** 4:5 render for photo feeds (Instagram, SeenU, story frame). */
  const portraitRef = useRef<{ key: string; promise: Promise<Blob | null> } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    setShareSheetOpen(false);
    returnFocusRef.current?.focus();
  }, [setShareSheetOpen]);

  useEffect(() => {
    setIncludeData(defaultIncludeShareData(selectedFile));
  }, [selectedFile]);

  // Keep headline field aligned with the chart title (overrides / rec changes).
  useEffect(() => {
    setDraftTitle(chartTitle);
  }, [chartTitle]);

  const portraitCapture = useCallback((): Promise<Blob | null> => {
    const key = sharePreviewKeyFromStore("ig-portrait");
    if (!key) return Promise.resolve(null);
    if (portraitRef.current?.key === key) return portraitRef.current.promise;
    const cached = sizeBlobs.current.get(key);
    const promise = cached
      ? Promise.resolve(cached)
      : import("@/lib/capturePlatformPng")
          .then(({ capturePlatformPng }) =>
            capturePlatformPng("ig-portrait", { supersample: useLoomStore.getState().exportSupersample === 2 ? 2 : 1 }),
          )
          .then((b) => {
            if (b) sizeBlobs.current.set(key, b);
            return b;
          });
    portraitRef.current = { key, promise };
    return promise;
  }, []);

  // Pre-warm the 4:5 portrait render once destinations open so tapping LinkedIn
  // uses the cached blob immediately (phone gesture safety + fast desktop clipboard copy).
  useEffect(() => {
    if (destinations) void portraitCapture().catch(() => null);
  }, [destinations, portraitCapture]);

  // ---- Words: insight, caption, alt, source --------------------------------
  const sourceLabel = useMemo(() => cleanSourceLabel(selectedFile), [selectedFile]);
  const reading = useMemo(() => {
    if (!activeChart) return null;
    const hits = readingTargetsFor(activeChart);
    return hits ? buildChartReading(activeChart, hits) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read when the frame is re-captured (paint done)
  }, [activeChart, blob]);
  const insight = useMemo(
    () => buildShareInsight(activeChart, { reading, sample: sampleRows }),
    [activeChart, reading, sampleRows],
  );
  const headline = useMemo(() => shareHeadline(chartTitle), [chartTitle]);
  const autoCaption = useMemo(
    () =>
      activeChart
        ? buildShareCaption({
            insight,
            title: chartTitle,
            sourceLabel,
            handle: exportBurnIn.includeHandle ? exportBurnIn.handleText : null,
            hashtags,
          })
        : "",
    [activeChart, insight, chartTitle, sourceLabel, exportBurnIn.includeHandle, exportBurnIn.handleText, hashtags],
  );
  const [captionDraft, setCaptionDraft] = useState<string | null>(null);
  const caption = captionDraft ?? autoCaption;
  const autoAlt = useMemo(
    () => buildShareAltText(activeChart, reading, { title: chartTitle, sourceLabel, sample: sampleRows }),
    [activeChart, reading, chartTitle, sourceLabel, sampleRows],
  );
  const [altDraft, setAltDraft] = useState<string | null>(null);
  const altText = altDraft ?? autoAlt;
  // A different chart starts from fresh words.
  useEffect(() => {
    setCaptionDraft(null);
    setAltDraft(null);
  }, [activeChart?.id]);

  const shareDataPreview = useMemo(() => {
    const chart = chartLinkFromState(useLoomStore.getState());
    const encoded = chartEncodedColumnNames(chart);
    const allCols = sampleRows?.columns ?? [];
    const cols = encoded.length ? encoded.filter((c) => allCols.includes(c)) : allCols;
    const rows = Math.min(sampleRows?.rows.length ?? 0, 2500);
    return { rows, cols: cols.length, columnNames: cols };
  }, [sampleRows]);

  const currentChartLink = useMemo(
    () =>
      chartLinkFromState({
        selectedFile,
        activeChart,
        chartTitleOverrides,
        chartVisualOverrides,
        barStackMode,
        connectScatterTrail,
        showMarginals,
        appSettings: { chartAspect, chartDevice: useLoomStore.getState().appSettings.chartDevice },
        pinnedTooltips,
        focusedSeries,
        customRefLines,
        chartAnnotations,
        smartResults,
      }),
    [
      selectedFile,
      activeChart,
      chartTitleOverrides,
      chartVisualOverrides,
      barStackMode,
      connectScatterTrail,
      showMarginals,
      chartAspect,
      pinnedTooltips,
      focusedSeries,
      customRefLines,
      chartAnnotations,
      smartResults,
    ],
  );
  const linkBadges = useMemo(() => summarizeChartLinkState(currentChartLink), [currentChartLink]);
  const isLiveSource = currentChartLink ? isLiveChartLink(currentChartLink) : false;

  const buildIframeEmbed = useCallback(
    (embedUrl: string): string => {
      const aspectRatio = CHART_ASPECTS.find((a) => a.id === chartAspect)?.ratio;
      const cssRatio = aspectRatio && Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio.toFixed(4).replace(/\.?0+$/, "") : "16 / 9";
      const safeTitle = (chartTitle || "Loom chart").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const safeSrc = embedUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<iframe src="${safeSrc}" title="${safeTitle}" style="width:100%;aspect-ratio:${cssRatio};border:0;border-radius:12px;overflow:hidden" loading="lazy" allow="clipboard-write"></iframe>`;
    },
    [chartAspect, chartTitle],
  );

  const flash = useCallback((what: NonNullable<typeof copied>) => {
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
  }, []);

  const handleCopyIframeEmbed = useCallback(() => {
    const url = link ?? currentChartShareUrl();
    if (!url) {
      setToast("No chart link ready yet");
      return;
    }
    void copyTextToClipboard(buildIframeEmbed(url)).then((ok) => {
      if (ok) {
        flash("iframe");
        setToast("Copied responsive iframe embed");
      } else setToast("Couldn’t reach the clipboard");
    });
  }, [link, buildIframeEmbed, flash, setToast]);

  const handleCopyChartJson = useCallback(() => {
    if (!currentChartLink) return;
    const payload = {
      version: 1,
      title: chartTitle || activeChart?.title || "Loom chart",
      kind: currentChartLink.chart.kind,
      linkType: isLiveSource ? "live" : "snapshot",
      ...currentChartLink,
    };
    void copyTextToClipboard(JSON.stringify(payload, null, 2)).then((ok) => {
      if (ok) {
        flash("json");
        setToast("Copied chart JSON");
      } else setToast("Couldn’t reach the clipboard");
    });
  }, [currentChartLink, chartTitle, activeChart?.title, isLiveSource, flash, setToast]);

  const [debouncedHandleText, setDebouncedHandleText] = useState(exportBurnIn.handleText);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedHandleText(exportBurnIn.handleText), 250);
    return () => window.clearTimeout(t);
  }, [exportBurnIn.handleText]);

  // ---- Published link: reuse per chart + options ---------------------------
  const historyKey = useMemo(() => {
    const st = useLoomStore.getState();
    const chart = chartLinkFromState(st);
    return shareHistoryKey({
      chartLink: chart ? JSON.stringify(chart) : `${activeChart?.id ?? ""}`,
      title: chartTitle,
      includeData,
      burnIn: {
        includeSource: exportBurnIn.includeSource,
        includeTimestamp: exportBurnIn.includeTimestamp,
        includeHandle: exportBurnIn.includeHandle,
        handleText: exportBurnIn.includeHandle ? debouncedHandleText : "",
        includeLoomMark: exportBurnIn.includeLoomMark,
      },
      preset: sizeId,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chart link is read from the store when the chart changes
  }, [
    activeChart,
    chartTitle,
    includeData,
    exportBurnIn.includeSource,
    exportBurnIn.includeTimestamp,
    exportBurnIn.includeHandle,
    debouncedHandleText,
    exportBurnIn.includeLoomMark,
    sizeId,
    sampleRows,
  ]);
  // Changing privacy / burn-in options swaps to that option set's link (or none),
  // so unchecking "Include data" can never share a stale data-bearing link.
  useEffect(() => {
    const prior = getSharedLink(historyKey);
    setLink(prior?.url ?? null);
    setStoryId(prior?.id ?? null);
    setDeleteToken(prior?.deleteToken ?? null);
  }, [historyKey]);

  // ---- Post image at the chosen size ---------------------------------------
  useEffect(() => {
    if (!activeChart) return;
    const seq = ++captureSeq.current;
    const key = sharePreviewKeyFromStore(sizeId);
    const cached = key ? (sizeBlobs.current.get(key) ?? peekSharePreview(key)) : null;
    const sig = JSON.stringify([activeChart.id, activeChart.kind, activeChart.xField, activeChart.yField, activeChart.colorField]);
    if (cached) {
      setBlob(cached);
      previewChartSigRef.current = sig;
      setCapturing(false);
      setFailed(false);
      return;
    }
    setCapturing(true);
    setFailed(false);
    void (async () => {
      const out = await warmSharePreview(sizeId);
      if (seq !== captureSeq.current) return;
      setCapturing(false);
      if (!out) {
        setFailed(true);
        setBlob(null);
        return;
      }
      if (key) sizeBlobs.current.set(key, out);
      setBlob(out);
      previewChartSigRef.current = sig;
    })();
  }, [
    activeChart,
    sizeId,
    chartTitle,
    exportBurnIn.includeLoomMark,
    exportBurnIn.includeSource,
    exportBurnIn.includeTimestamp,
    exportBurnIn.includeHandle,
    debouncedHandleText,
    retry,
  ]);

  // ---- Link card: built when the sheet opens, not on Share -----------------
  const cardDate = useMemo(() => new Date(), []);
  const cardKey = `${sharePreviewKeyFromStore("linkedin-og") ?? ""}|${headline}|${insight}|${sourceLabel}|${theme}|${cardRetry}`;
  const cardBuiltKey = useRef<string | null>(null);
  useEffect(() => {
    if (!activeChart) return;
    // Captures run one at a time; let the visible frame finish first.
    if (capturing || cardBuiltKey.current === cardKey) return;
    cardBuiltKey.current = cardKey;
    const seq = ++cardSeq.current;
    setCardState("building");
    void (async () => {
      const built = await buildLinkCard({ headline, insight, source: sourceLabel, date: cardDate });
      if (seq !== cardSeq.current) return;
      setCard(built);
      setCardState(built ? "idle" : "failed");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cardKey carries the words, theme, render epoch and retry
  }, [cardKey, capturing, activeChart]);

  // ---- Story frame (9:16, chart inside the safe band) ----------------------
  useEffect(() => {
    if (mode !== "story" || storyBlob) return;
    let live = true;
    void (async () => {
      const portrait = await portraitCapture().catch(() => null);
      const composed = portrait ? await composeStoryImage(portrait) : null;
      if (live) setStoryBlob(composed);
    })();
    return () => {
      live = false;
    };
  }, [mode, storyBlob, portraitCapture]);
  useEffect(() => setStoryBlob(null), [activeChart, chartTitle, exportBurnIn]);

  // Destinations are showing: render the 4:5 image next (captures run one at a time).
  useEffect(() => {
    if (destinations) void portraitCapture();
  }, [destinations, portraitCapture]);

  const currentChartSig = activeChart
    ? JSON.stringify([activeChart.id, activeChart.kind, activeChart.xField, activeChart.yField, activeChart.colorField])
    : "";
  const previewStale = !!blob && previewChartSigRef.current != null && currentChartSig !== previewChartSigRef.current;

  /** Image that Share…, Copy image and the system sheet send: the story frame in Story view, else the post image. */
  const postBlob = mode === "story" && storyBlob ? storyBlob : blob;
  /** What the preview pane shows — the exact bytes the matching action sends. */
  const shownBlob = mode === "card" ? (card?.blob ?? null) : mode === "story" ? storyBlob : blob;
  useEffect(() => {
    if (!shownBlob) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(shownBlob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [shownBlob]);

  useEffect(() => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    const root = panelRef.current;
    const focusables = getFocusableElements(root);
    (focusables[0] ?? root)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (root) trapTabKey(root, e);
    };
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.documentElement.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey, true);
    };
  }, [close]);

  useEffect(
    () => () => {
      captureSeq.current++;
      cardSeq.current++;
    },
    [],
  );

  const commitTitle = (): string => {
    if (!activeChart) return chartTitle;
    const next = draftTitle.trim();
    if (!next || next === chartTitle) {
      setDraftTitle(chartTitle);
      return chartTitle;
    }
    setChartTitleOverride(activeChart.id, next === activeChart.title ? null : next);
    return next;
  };

  // ---- Publish -------------------------------------------------------------
  const publishStory = async (titleOverride?: string) => {
    if (!blob) return null;
    const st = useLoomStore.getState();
    const effectiveTitle = titleOverride ?? chartTitle;
    if (!card) {
      return { url: "", id: "", error: "The link card didn’t render — tap Retry on the preview, then share." };
    }
    const chart = chartLinkFromState(st);
    const encodedCols = chartEncodedColumnNames(chart);
    const snapshot = includeData
      ? buildShareDataSnapshot({
          sample: st.sampleRows,
          file: st.selectedFile,
          stats: st.columnStats,
          chart,
          columns: encodedCols.length ? encodedCols : null,
        })
      : null;
    if (includeData && !snapshot) {
      return {
        url: "",
        id: "",
        error: "Include data is on but there’s no table to snapshot — load data or turn it off.",
      };
    }
    const openUrl = currentChartShareUrl() ?? "";
    const story = buildStoryPayload({
      chart: activeChart,
      title: effectiveTitle,
      insight,
      caption,
      sourceLabel,
      sourceUrl: st.selectedFile?.sourceHome ?? st.selectedFile?.sourceUrl ?? null,
      reading,
      sample: st.sampleRows,
      openUrl,
      liveUrl: chart && isLiveChartLink(chart) ? openUrl : null,
      alt: altDraft,
      theme: bgIsLight(getThemeUiColors(st.appSettings.theme).bg) ? "light" : "dark",
    });
    const published = await publishStoryToWorker({
      story,
      title: story.title,
      ogImageDataUrl: card.dataUrl,
      figImageDataUrl: await figureForUpload(blob),
      data: snapshot ?? undefined,
    });
    if (includeData && published?.url && !published.hasData) {
      return {
        url: "",
        id: "",
        error: "The data snapshot didn’t store on the server — try again or publish image-only.",
      };
    }
    if (published?.url) {
      putSharedLink(historyKey, { id: published.id, url: published.url, deleteToken: published.deleteToken });
      setStoryId(published.id);
      setDeleteToken(published.deleteToken ?? null);
    }
    return published;
  };

  const ensureLink = async (titleOverride?: string): Promise<string | null> => {
    if (link) return link;
    const published = await publishStory(titleOverride);
    if (published?.url) {
      setLink(published.url);
      return published.url;
    }
    setToast(published?.error || "Couldn’t publish the link — try again");
    return null;
  };

  const handleShare = async () => {
    if (!blob) return;
    const effectiveTitle = commitTitle();
    setDestinations(true);
    if (link && effectiveTitle === chartTitle) return;
    setBusy("share");
    try {
      await ensureLink(effectiveTitle);
    } finally {
      setBusy(null);
    }
  };

  const filename = (suffix = "") => `${slugifyFilename(chartTitle || "chart")}${suffix}.png`;

  /** Phones / native shells: image + caption + link to the system share sheet, in this tap. */
  const handleSystemShare = async () => {
    const img = postBlob;
    if (!img || busy) return;
    const effectiveTitle = commitTitle();
    setDestinations(true);
    const file = new File([img], filename(mode === "story" ? "-story" : ""), { type: img.type || "image/png" });
    const send = async (url: string | null) => {
      const data = buildImageShareAttempts({ file, title: headline, caption, url });
      const outcome = await shareWithFallback(data);
      if (outcome === "blocked") setPending({ label: "Send image, caption and link", data });
      else if (outcome === "unsupported") {
        const saved = await downloadBlob(img, file.name);
        const text = postText(caption, url);
        if (text) await copyTextToClipboard(text);
        setToast(saved === "downloaded" || saved === "shared" ? "Image saved, caption and link copied" : "Caption and link copied");
      }
    };
    if (link && effectiveTitle === chartTitle) {
      await send(link);
      return;
    }
    setBusy("system");
    let url: string | null = null;
    try {
      url = await ensureLink(effectiveTitle);
    } finally {
      setBusy(null);
    }
    await send(url);
  };

  const sendPending = async () => {
    const p = pending;
    if (!p) return;
    setPending(null);
    const outcome = await shareWithFallback(p.data);
    if (outcome === "blocked") setPending(p);
    else if (outcome === "unsupported" && p.fallback) await p.fallback();
  };

  const handleSave = async () => {
    const img = shownBlob ?? blob;
    if (!img) return;
    const effectiveTitle = commitTitle();
    const suffix = mode === "card" ? "-link-card" : mode === "story" ? "-story" : sizeId === "current" ? "" : `-${sizeId}`;
    const ext = img.type === "image/jpeg" ? "jpg" : "png";
    const effectiveFilename = `${slugifyFilename(effectiveTitle || "chart")}${suffix}.${ext}`;
    const msg = savedToast(await downloadBlob(img, effectiveFilename), "Image saved");
    if (msg) setToast(msg);
  };

  const handleCopyCaption = async () => {
    if (!caption) return;
    if (await copyTextToClipboard(caption)) flash("caption");
    else setToast("Couldn’t reach the clipboard");
  };

  const handleCopyAlt = async () => {
    if (!altText) return;
    if (await copyTextToClipboard(altText)) {
      flash("alt");
      setToast("Alt text copied — paste it into the image description");
    } else setToast("Couldn’t reach the clipboard");
  };

  /** Copy link: always the clipboard (never the share sheet), publishing first if needed. */
  const handleCopyLink = () => {
    const effectiveTitle = commitTitle();
    const p = link && effectiveTitle === chartTitle ? Promise.resolve(link) : ensureLink(effectiveTitle);
    // Start the clipboard write inside this tap; the text arrives when the link does.
    void copyTextPromiseToClipboard(p.then((u) => {
      if (!u) throw new Error("no link");
      return u;
    })).then((ok) => {
      if (ok) {
        flash("link");
        setToast("Link copied");
      }
    });
  };

  /** Copy the post image (PNG) — ClipboardItem gets a promise inside the gesture. */
  const handleCopyImage = (withLink = false) => {
    const img = postBlob;
    if (!canCopyImage || !img) {
      setToast("This browser can’t copy images — use Save image");
      return;
    }
    const pngPromise: Promise<Blob> = Promise.resolve(img);
    const items: Record<string, Promise<Blob>> = { "image/png": pngPromise };
    if (withLink) {
      const linkPromise = ensureLink();
      const text = linkPromise.then((u) => new Blob([postText(caption, u)], { type: "text/plain" }));
      const html = linkPromise.then(
        (u) =>
          new Blob(
            [
              `<p>${caption.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>${u ? `<p><a href="${u}">${u}</a></p>` : ""}`,
            ],
            { type: "text/html" },
          ),
      );
      if (typeof ClipboardItem.supports !== "function" || ClipboardItem.supports("text/html")) items["text/html"] = html;
      items["text/plain"] = text;
    }
    let write: Promise<void>;
    try {
      write = navigator.clipboard.write([new ClipboardItem(items)]);
    } catch (e) {
      write = Promise.reject(e);
    }
    void write.then(
      () => {
        flash("image");
        setToast(withLink ? "Image and link copied — paste into your post" : "Image copied");
      },
      async () => {
        // Some browsers refuse mixed items: fall back to the image alone.
        if (withLink) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": pngPromise })]);
            setToast("Image copied — the link didn’t fit on the clipboard with it");
            return;
          } catch {
            /* fall through */
          }
        }
        setToast("Couldn’t copy the image — use Save image");
      },
    );
  };

  const handleDeleteLink = async () => {
    if (!storyId || busy) return;
    setBusy("delete");
    try {
      let ok = false;
      if (deleteToken) {
        const r = await deleteStoryFromWorker(storyId, deleteToken).catch(() => ({ ok: false, error: undefined }));
        ok = r.ok || r.error === "Already removed";
        if (!ok) {
          setToast(r.error ? `${r.error} — try again` : "Couldn’t delete the link — try again");
          return;
        }
      }
      removeSharedLink(storyId);
      setLink(null);
      setStoryId(null);
      setDeleteToken(null);
      setToast(ok ? "Link deleted — it no longer opens" : "Forgot this link here (no delete key on this device)");
    } finally {
      setBusy(null);
    }
  };

  const handlePostToNeoSpace = async () => {
    if (!blob || desktopApp) {
      setToast(desktopApp ? "Post to NeoSpace from the web app at loom.ibm.io" : "Render the chart first");
      return;
    }
    setBusy("neospace");
    // iOS webviews can't open a second window; the handoff goes to Safari there.
    const child = nativeShell ? null : window.open("about:blank", "neospace_loom_share");
    try {
      const storyUrl = link ?? (await publishStory())?.url;
      if (!storyUrl) {
        child?.close();
        setToast("Couldn’t publish the chart image — try again in a moment");
        return;
      }
      setLink(storyUrl);
      if (!child) close();
      await handOffToNeoSpace(child, {
        storyUrl,
        text: postText(caption, storyUrl),
        image: { blob, name: filename() },
      });
      if (!child) return;
      setToast("Opening NeoSpace with chart + lineage…");
      close();
    } finally {
      setBusy(null);
    }
  };

  const openExternal = async (href: string) => {
    const { isTauri, openExternalUrl } = await import("@/lib/tauri");
    if (isTauri()) {
      try {
        await openExternalUrl(href);
        return true;
      } catch {
        return false;
      }
    }
    // iPad WKWebView hands _blank to Safari and often returns null anyway.
    const opened = window.open(href, "_blank", "noopener,noreferrer");
    if (opened) return true;
    return isCapacitor();
  };

  /** LinkedIn link card: open the share-offsite composer synchronously (avoid popup blockers), copy caption in parallel. */
  const openLinkedInCard = () => {
    if (!link) return;
    const href = linkedInShareHref(link);
    // Launch on the click tick on web before any clipboard await expires user activation.
    const openedSync = !desktopApp ? window.open(href, "_blank", "noopener,noreferrer") : null;
    void (async () => {
      if (caption) await copyTextToClipboard(caption);
      const opened = desktopApp ? await openExternal(href) : Boolean(openedSync) || isCapacitor();
      setToast(opened ? "LinkedIn opened with your chart card — paste the caption above it" : "Couldn’t open LinkedIn — caption copied");
    })();
  };

  /** Best-effort LinkedIn feed composer draft with caption + link prefilled via URL. */
  const openLinkedInDraft = () => {
    if (!link) return;
    const href = linkedInComposeHref(caption, link);
    const openedSync = !desktopApp ? window.open(href, "_blank", "noopener,noreferrer") : null;
    void (async () => {
      const text = postText(caption, link);
      if (text) await copyTextToClipboard(text);
      const opened = desktopApp ? await openExternal(href) : Boolean(openedSync) || isCapacitor();
      setToast(opened ? "LinkedIn draft opened — caption & link also copied as backup" : "Couldn’t open LinkedIn — caption & link copied");
    })();
  };

  const copyLinkedInImage = async (img: Blob): Promise<boolean> => {
    if (!canCopyImage) return false;
    try {
      const pngBlob = img.type === "image/png" ? img : await new Promise<Blob>((resolve, reject) => {
        const url = URL.createObjectURL(img);
        const el = new Image();
        el.onload = () => {
          URL.revokeObjectURL(url);
          const canvas = document.createElement("canvas");
          canvas.width = el.naturalWidth || el.width;
          canvas.height = el.naturalHeight || el.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) { reject(new Error("no 2d")); return; }
          ctx.drawImage(el, 0, 0);
          canvas.toBlob((out) => (out ? resolve(out) : reject(new Error("toBlob failed"))), "image/png");
        };
        el.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode failed")); };
        el.src = url;
      });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      return true;
    } catch {
      return false;
    }
  };

  /**
   * LinkedIn image post.
   * - Phones: use pre-warmed 4:5 blob synchronously inside the click gesture,
   *   keep `files + text` (no separate `url` field first — LinkedIn's mobile
   *   share extension frequently drops or fails posts with both `files` and
   *   `url`), and handle `blocked` / `unsupported` explicitly.
   * - Desktop: LinkedIn's web composer cannot receive an auto-attached image
   *   and `navigator.clipboard.write()` requires focus on this tab — so resolve
   *   and copy the PNG *before* navigating, fall back to saving the PNG if
   *   clipboard copy fails, and show the inline "Finish on LinkedIn" card with
   *   a fresh-gesture Open LinkedIn link instead of dumping into a blank tab.
   */
  const openLinkedInImage = () => {
    if (!blob) return;
    const linkedInUrl = "https://www.linkedin.com/feed/?shareActive=true";
    const text = postText(caption, link);
    if (systemFirst && canSystemShare) {
      const key = sharePreviewKeyFromStore("ig-portrait");
      const cached = key ? sizeBlobs.current.get(key) : undefined;
      const makeAttempts = (img: Blob): { file: File; data: ShareData[] } => {
        const file = new File([img], filename("-linkedin"), { type: img.type || "image/png" });
        const data: ShareData[] = [
          { files: [file], ...(text ? { text } : {}) },
          { files: [file] },
          ...(link ? [{ title: headline || file.name, text: caption.trim() || headline, url: link }] : []),
        ];
        return { file, data };
      };
      const fallbackSaveAndOpen = async (img: Blob, name: string) => {
        const saved = await downloadBlob(img, name);
        if (text) await copyTextToClipboard(text);
        if (saved !== "cancelled") {
          void openExternal(link ? linkedInShareHref(link) : linkedInUrl);
        }
        setToast(
          saved === "downloaded" || saved === "shared"
            ? "Image saved and caption copied — attach it in LinkedIn"
            : saved === "cancelled"
              ? ""
              : "Couldn’t open LinkedIn share sheet — caption copied",
        );
      };
      const finishOutcome = async (outcome: Awaited<ReturnType<typeof shareWithFallback>>, img: Blob, file: File, data: ShareData[]) => {
        if (outcome === "blocked") {
          setPending({ label: "Send the image to LinkedIn", data, fallback: () => fallbackSaveAndOpen(img, file.name) });
          setToast("Tap “Send the image to LinkedIn” to finish");
        } else if (outcome === "unsupported") {
          await fallbackSaveAndOpen(img, file.name);
        }
      };
      if (cached) {
        const { file, data } = makeAttempts(cached);
        void shareWithFallback(data).then((outcome) => finishOutcome(outcome, cached, file, data));
      } else {
        void (async () => {
          const img = (await portraitCapture().catch(() => null)) ?? blob;
          const { file, data } = makeAttempts(img);
          const outcome = await shareWithFallback(data);
          await finishOutcome(outcome, img, file, data);
        })();
      }
      return;
    }
    void (async () => {
      const img = (await portraitCapture().catch(() => null)) ?? blob;
      // Copy while the Loom tab still holds document focus (tab switch rejects clipboard.write!).
      const copiedImage = await copyLinkedInImage(img);
      let savedImage = false;
      let copiedCaption = false;
      if (!copiedImage) {
        const saved = await downloadBlob(img, filename("-linkedin"));
        savedImage = saved === "downloaded" || saved === "shared";
        if (text) copiedCaption = await copyTextToClipboard(text);
      }
      setLinkedInHelp({ copiedImage, savedImage, copiedCaption });
      setToast(
        copiedImage
          ? "Image copied — click Open LinkedIn, then press ⌘V / Ctrl+V"
          : savedImage
            ? "Image saved — open LinkedIn and attach the downloaded PNG"
            : "Use Save image below, then attach it in LinkedIn",
      );
    })();
  };

  const copyLinkedInImageAgain = async () => {
    const img = (await portraitCapture().catch(() => null)) ?? blob;
    if (!img) return;
    const ok = await copyLinkedInImage(img);
    setLinkedInHelp((prev) => ({ copiedImage: ok, savedImage: prev?.savedImage ?? false, copiedCaption: prev?.copiedCaption ?? false }));
    setToast(ok ? "4:5 image copied — press ⌘V / Ctrl+V in LinkedIn" : "Couldn’t copy image — use Save image");
  };

  const saveLinkedInImage = async () => {
    const img = (await portraitCapture().catch(() => null)) ?? blob;
    if (!img) return;
    const saved = await downloadBlob(img, filename("-linkedin"));
    if (saved === "downloaded" || saved === "shared") {
      setLinkedInHelp((prev) => ({ copiedImage: prev?.copiedImage ?? false, savedImage: true, copiedCaption: prev?.copiedCaption ?? false }));
      setToast("Saved 4:5 image for LinkedIn");
    }
  };

  const copyLinkedInCaption = async () => {
    const text = postText(caption, link);
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    setLinkedInHelp((prev) => ({ copiedImage: prev?.copiedImage ?? false, savedImage: prev?.savedImage ?? false, copiedCaption: ok }));
    setToast(ok ? "Caption copied — paste it into your LinkedIn post" : "Couldn’t copy caption");
  };

  /** Link-card destinations: open the composer, report whether it opened. */
  const openLinkCard = (name: string, href: string, copyCaption = false) => {
    if (!link) return;
    void (async () => {
      if (copyCaption && caption) await copyTextToClipboard(caption);
      const opened = await openExternal(href);
      setToast(opened ? `${name} opened with the chart card${copyCaption ? " — caption copied" : ""}` : `Couldn’t open ${name}`);
    })();
  };

  const openThreads = () => {
    if (!link) return;
    void (async () => {
      const opened = await openExternal(threadsShareHref(caption, link));
      setToast(opened ? "Threads opened with your caption and link" : "Couldn’t open Threads");
    })();
  };

  const openFacebook = () => {
    if (!link) return;
    void (async () => {
      if (caption) await copyTextToClipboard(caption);
      const opened = await openExternal(facebookShareHref(link));
      setToast(opened ? "Facebook opened — caption copied if you want to paste it" : "Couldn’t open Facebook");
    })();
  };

  const openEmail = () => {
    if (!link) return;
    void (async () => {
      const opened = await openExternal(emailShareHref(headline || "Chart", postText(caption, link)));
      setToast(opened ? "Mail opened with the caption and link" : "Couldn’t open Mail");
    })();
  };

  /**
   * Hand an image (plus text) to another app. Phones: the system share sheet,
   * where Instagram / SeenU appear as targets. Desktop app: Finder + clipboard.
   * Elsewhere: save the file, copy the text, open the site.
   */
  const shareImage = async (
    img: Blob,
    name: string,
    text: string,
    copy: { webUrl: string; desktop: string; saved: string },
    label: string,
  ): Promise<void> => {
    if (desktopApp) {
      if (text) await copyTextToClipboard(text);
      const { saveBinaryAndReveal, openExternalUrl } = await import("@/lib/tauri");
      const path = await saveBinaryAndReveal(img, name);
      try {
        await openExternalUrl(copy.webUrl);
      } catch {
        /* Finder + clipboard still land the post */
      }
      setToast(path ? copy.desktop : "Text copied — save the image, then add it there");
      return;
    }
    const fallback = async () => {
      const outcome = await downloadBlob(img, name);
      if (outcome === "cancelled") return;
      if (text) await copyTextToClipboard(text);
      if (outcome !== "unsupported") void openExternal(copy.webUrl);
      setToast(outcome === "unsupported" ? "Couldn’t save the image on this device" : copy.saved);
    };
    const file = new File([img], name, { type: "image/png" });
    const data: ShareData[] = [{ files: [file], ...(text ? { text } : {}) }];
    const outcome = await shareWithFallback(data);
    if (outcome === "blocked") setPending({ label, data, fallback });
    else if (outcome === "unsupported") await fallback();
  };

  const instagramCopy: Record<InstagramKind, { webUrl: string; desktop: string; saved: string }> = {
    post: {
      webUrl: "https://www.instagram.com/",
      desktop: "4:5 post image in Finder, caption copied — drag it into Instagram",
      saved: "4:5 post image saved and caption copied — add them in Instagram",
    },
    story: {
      webUrl: "https://www.instagram.com/",
      desktop: "9:16 story image in Finder, link copied — Stories post from the Instagram phone app",
      saved: "9:16 story image saved, link copied — add it with Instagram’s link sticker",
    },
  };

  /** Render the chart at Instagram's size for this kind, then hand it off. */
  const openInstagram = async (kind: InstagramKind) => {
    if (busy) return;
    setBusy("instagram");
    try {
      // Stories reuse the 4:5 render, framed inside the 9:16 safe band so
      // Instagram's top bar and reply field never cover the chart.
      const rendered = await portraitCapture().catch(() => null);
      const img = rendered && kind === "story" ? (storyBlob ?? (await composeStoryImage(rendered))) : rendered;
      if (!img) {
        setToast("Couldn’t render the Instagram image — try again");
        return;
      }
      const name = filename(`-instagram-${kind}`);
      // Stories can't carry caption text; the link goes on a link sticker instead.
      const text = kind === "post" ? caption.trim() : "";
      if (kind === "story" && link) await copyTextToClipboard(link);
      await shareImage(img, name, text, instagramCopy[kind], `Send ${kind} image to Instagram`);
    } finally {
      setBusy(null);
    }
  };

  /** Instagram messages take a link: system sheet on phones, the web inbox elsewhere. */
  const openInstagramMessage = async () => {
    if (!link) return;
    if (canSystemShare) {
      try {
        await navigator.share({ url: link, text: caption.trim() || chartTitle });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
      }
    }
    await copyTextToClipboard(postText(caption, link));
    const opened = await openExternal(INSTAGRAM_DIRECT_URL);
    setToast(opened ? "Instagram messages opened — the caption and link are copied to paste" : "Caption and link copied — paste them in an Instagram message");
  };

  const openBluesky = () => {
    if (!link) return;
    void (async () => {
      const opened = await openExternal(blueskyShareHref(caption, link));
      setToast(opened ? "Bluesky opened with your caption and link" : "Couldn’t open Bluesky");
    })();
  };

  const openMastodonOn = (server: string) => {
    if (!link) return;
    void (async () => {
      const opened = await openExternal(mastodonShareHref(server, caption, link));
      setToast(opened ? `Mastodon opened on ${server}` : `Couldn’t open ${server}`);
    })();
  };

  const openMastodon = () => {
    if (!link) return;
    if (!mastodonServer) {
      setMastodonAsk(true);
      return;
    }
    openMastodonOn(mastodonServer);
  };

  const saveMastodonServer = () => {
    const server = normalizeMastodonServer(mastodonDraft);
    if (!server) {
      setToast("That doesn’t look like a server — try something like mastodon.social");
      return;
    }
    try {
      localStorage.setItem(MASTODON_SERVER_KEY, server);
    } catch {
      /* still works for this share */
    }
    setMastodonServer(server);
    setMastodonAsk(false);
    openMastodonOn(server);
  };

  const seenuText = () => postText(caption, link);
  const seenuFilename = filename("-seenu");
  const copySeenuText = async () => {
    const ok = await copyTextToClipboard(seenuText());
    setToast(ok ? "Caption and link copied" : "Couldn’t reach the clipboard");
    return ok;
  };
  const saveSeenuImage = async () => {
    const img = (await portraitCapture().catch(() => null)) ?? blob;
    if (!img) return false;
    const outcome = await downloadBlob(img, seenuFilename);
    return outcome !== "unsupported" && outcome !== "cancelled";
  };

  /**
   * SeenU has no web share link (no compose URL or share target), but its apps own
   * every seenu.io link. Phones: the system share sheet hands the 4:5 image and
   * caption to the SeenU app. Desktop web: the macOS / Windows sheet never lists
   * SeenU, so save the image, copy the caption + link, and open SeenU.
   */
  const openSeenU = async () => {
    if (!blob || !link || busy) return;
    setBusy("seenu");
    try {
      const img = (await portraitCapture().catch(() => null)) ?? blob;
      if (desktopApp || systemFirst) {
        await shareImage(
          img,
          seenuFilename,
          seenuText(),
          {
            webUrl: SEENU_URL,
            desktop: "4:5 image in Finder, caption and link copied — post them on SeenU",
            saved: "4:5 image saved, caption and link copied — post them on SeenU",
          },
          "Send the image to SeenU",
        );
        if (desktopApp) setSeenuHelp({ saved: true, copied: true });
        return;
      }
      // Clipboard first, while this page still has focus; the new tab takes it.
      const copiedText = await copyTextToClipboard(seenuText());
      const outcome = await downloadBlob(img, seenuFilename);
      const saved = outcome !== "unsupported" && outcome !== "cancelled";
      setSeenuHelp({ saved, copied: copiedText });
      const opened = await openExternal(SEENU_URL);
      setToast(opened ? "SeenU opened — attach the image and paste your caption" : "Image and caption ready — open SeenU from the steps below");
    } finally {
      setBusy(null);
    }
  };

  const openMoreExports = () => {
    close();
    setPanelTab("export");
    if (!panelOpen) togglePanel();
  };

  const lengths = useMemo(() => postLengths(caption, link), [caption, link]);
  const description = useMemo(() => shareDescription(caption), [caption]);

  if (!activeChart) return null;

  const ready = !!blob && !capturing && !failed;
  const cardReady = !!card && cardState !== "building";
  const linkReady = Boolean(link) && busy !== "share" && busy !== "system";
  const publishing = busy === "share" || busy === "system";
  const host = (() => {
    try {
      return new URL(link ?? currentChartShareUrl() ?? "https://loom.ibm.io").host;
    } catch {
      return "loom.ibm.io";
    }
  })();

  const overlayAlign = shellMode === "phone" ? "items-end" : "items-center";
  const panelShape =
    shellMode === "phone"
      ? "rounded-t-[var(--radius-lg)] max-h-[94dvh]"
      : shellMode === "tablet"
        ? "rounded-[var(--radius-lg)] max-h-[min(92dvh,58rem)] w-full max-w-[min(56rem,calc(100vw-1.25rem))]"
        : "rounded-[var(--radius-lg)] max-h-[min(90dvh,54rem)] w-full max-w-[min(68rem,calc(100vw-2rem))]";
  const overlayPad = shellMode === "phone" ? "p-0" : "p-2 sm:p-3";
  const previewMaxH = shellMode === "phone" ? "min(34dvh, 20rem)" : shellMode === "tablet" ? "min(52dvh, 30rem)" : "min(56dvh, 32rem)";

  const segClass = (on: boolean) =>
    `min-h-9 px-3 rounded-[var(--radius-md)] text-xs font-medium transition-colors ${on ? "bg-loom-elevated text-loom-text shadow-loom-sm" : "text-loom-muted hover:text-loom-text"}`;
  const chipBase = "min-h-9 px-2.5 rounded-full border text-2xs leading-tight transition-colors flex flex-col items-center justify-center";

  const optionsBlock = (
    <div className="space-y-4">
      <label className="block">
        <span className="text-2xs font-medium text-loom-muted uppercase tracking-wider">Chart title</span>
        <input
          type="text"
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="loom-input w-full mt-1.5 text-sm font-medium"
          placeholder="Title on the shared image"
          enterKeyHint="done"
          maxLength={120}
          aria-describedby="share-title-hint"
        />
        <span id="share-title-hint" className="mt-1 block text-2xs text-loom-muted leading-snug">
          On the image, the link card and the caption.
        </span>
      </label>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="share-caption" className="text-2xs font-medium text-loom-muted uppercase tracking-wider">
            Caption
          </label>
          <div className="flex items-center gap-3">
            {captionDraft != null ? (
              <button type="button" className="text-2xs text-loom-muted hover:text-loom-text min-h-8" onClick={() => setCaptionDraft(null)}>
                Reset
              </button>
            ) : null}
            <button type="button" onClick={handleCopyCaption} className="text-2xs text-loom-accent min-h-8">
              {copied === "caption" ? "Caption copied" : "Copy caption"}
            </button>
          </div>
        </div>
        <textarea
          id="share-caption"
          className="loom-input w-full mt-1.5 text-sm leading-snug resize-y min-h-[5.5rem]"
          value={caption}
          rows={4}
          onChange={(e) => setCaptionDraft(e.target.value)}
          aria-describedby="share-caption-counts"
        />
        <div id="share-caption-counts" className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-loom-muted" aria-live="polite">
          {lengths
            .filter((l) => l.network !== "LinkedIn" && l.network !== "Threads")
            .map((l) => (
              <span key={l.network} className={l.over ? "text-loom-warning-text font-medium" : undefined} title={l.shortened ? `${l.network} counts the link as 23 characters` : undefined}>
                {l.network} {l.used}/{l.max}
              </span>
            ))}
          <span>{link ? "incl. link" : "incl. a link (counted before it exists)"}</span>
        </div>
        <label className="mt-1.5 flex items-center gap-2 text-xs text-loom-text min-h-9 cursor-pointer">
          <input
            type="checkbox"
            checked={hashtags}
            onChange={(e) => {
              setHashtags(e.target.checked);
              try {
                localStorage.setItem(HASHTAGS_KEY, e.target.checked ? "1" : "0");
              } catch {
                /* per-session only */
              }
            }}
          />
          <span>Add #dataviz tags</span>
        </label>
      </div>

      <details className="group rounded-[var(--radius-md)] border border-loom-border/70 px-3 py-1.5">
        <summary className="text-2xs font-medium text-loom-muted uppercase tracking-wider min-h-8 flex items-center justify-between cursor-pointer list-none">
          Alt text
          <span className="normal-case tracking-normal font-normal">{altText.length} chars · {altText.length > SHARE_ALT_SHORT_MAX ? `link card uses the first ${SHARE_ALT_SHORT_MAX}` : "fits everywhere"}</span>
        </summary>
        <textarea
          aria-label="Alt text"
          className="loom-input w-full mt-1 text-xs leading-snug resize-y min-h-[4.5rem]"
          value={altText}
          rows={4}
          maxLength={1500}
          onChange={(e) => setAltDraft(e.target.value)}
        />
        <div className="flex gap-3 py-1">
          <button type="button" className="text-2xs text-loom-accent min-h-8" onClick={() => void handleCopyAlt()}>
            {copied === "alt" ? "Alt text copied" : "Copy alt text"}
          </button>
          {altDraft != null ? (
            <button type="button" className="text-2xs text-loom-muted hover:text-loom-text min-h-8" onClick={() => setAltDraft(null)}>
              Reset
            </button>
          ) : null}
        </div>
      </details>

      <details className="rounded-[var(--radius-md)] border border-loom-border/70 px-3 py-1.5">
        <summary className="text-2xs font-medium text-loom-muted uppercase tracking-wider min-h-8 flex items-center cursor-pointer list-none">
          Image footer and data
        </summary>
        <div className="space-y-1 pt-1">
          {(
            [
              ["includeSource", "Source (when no on-chart footnote)"],
              ["includeTimestamp", "Timestamp"],
              ["includeHandle", "Handle"],
              ["includeLoomMark", "Made with Loom"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-start gap-2.5 text-xs text-loom-text min-h-9 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={!!exportBurnIn[key]}
                onChange={(e) => setExportBurnIn((prev) => ({ ...prev, [key]: e.target.checked }))}
              />
              <span>{label}</span>
            </label>
          ))}
          {exportBurnIn.includeHandle && (
            <input
              aria-label="@handle"
              type="text"
              className="loom-input w-full text-xs"
              placeholder="@handle"
              value={exportBurnIn.handleText}
              onChange={(e) => setExportBurnIn((prev) => ({ ...prev, handleText: e.target.value }))}
            />
          )}
          <label className="flex items-start gap-2.5 text-xs text-loom-text min-h-9 cursor-pointer border-t border-loom-border/50 pt-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={includeData}
              disabled={shareDataPreview.rows === 0 || shareDataPreview.cols === 0}
              onChange={(e) => setIncludeData(e.target.checked)}
            />
            <span>
              Include data with public link
              <span className="block text-2xs text-loom-muted mt-0.5 leading-snug">
                {shareIncludeDataDetail({
                  includeData,
                  previewRows: shareDataPreview.rows,
                  previewCols: shareDataPreview.cols,
                  columnNames: shareDataPreview.columnNames,
                  totalRows: sampleRows?.total_rows,
                })}
              </span>
            </span>
          </label>
        </div>
      </details>
    </div>
  );

  const unfurl = (
    <figure
      className="w-full max-w-[38rem] overflow-hidden rounded-[var(--radius-lg)] border border-loom-border bg-loom-surface shadow-loom-md"
      aria-label="How the link unfurls"
    >
      <div className="relative w-full bg-loom-bg" style={{ aspectRatio: "1200 / 627" }}>
        {previewUrl && mode === "card" ? (
          // eslint-disable-next-line @next/next/no-img-element -- exact card bytes from a blob URL
          <img src={previewUrl} alt={altText || headline} className="absolute inset-0 w-full h-full object-cover" />
        ) : null}
        {cardState === "building" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-loom-surface/60" role="status" aria-live="polite">
            <span className="w-6 h-6 rounded-full border-2 border-loom-border border-t-loom-accent animate-spin" aria-hidden />
            <span className="text-2xs text-loom-muted">Building the link card…</span>
          </div>
        ) : null}
      </div>
      <figcaption className="px-3 py-2 border-t border-loom-border/70 bg-loom-elevated/40">
        <p className="text-sm font-semibold text-loom-text leading-snug line-clamp-2">{shareHeadline(chartTitle)}</p>
        {description ? <p className="text-2xs text-loom-muted leading-snug line-clamp-2 mt-0.5">{description}</p> : null}
        <p className="text-2xs text-loom-muted uppercase tracking-wider mt-1">{host}</p>
      </figcaption>
    </figure>
  );

  const previewBlock = (
    <div className={`flex flex-col gap-2 ${split ? "h-full min-h-0" : ""}`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex rounded-[var(--radius-md)] bg-loom-bg/70 p-0.5" role="radiogroup" aria-label="Preview">
          {PREVIEW_MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => setMode(m.id)} className={segClass(mode === m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        {mode === "post" ? (
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Image size">
            {SIZES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={sizeId === s.id}
                title={s.hint}
                onClick={() => setSizeId(s.id)}
                className={`${chipBase} ${sizeId === s.id ? "border-loom-accent text-loom-text bg-loom-accent/10" : "border-loom-border text-loom-muted hover:text-loom-text"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {previewStale && (
        <p role="status" aria-live="polite" className="text-2xs text-loom-warning-text rounded border border-loom-warning/35 bg-loom-warning/10 px-2 py-1.5">
          Preview image is stale — the chart encoding changed since this PNG was captured.
        </p>
      )}
      {mode === "card" && cardState === "failed" ? (
        <div role="alert" className="text-2xs text-loom-warning-text rounded border border-loom-warning/35 bg-loom-warning/10 px-2 py-1.5 flex items-center justify-between gap-2">
          <span>Card fell back to screen frame — the link card didn’t render.</span>
          <button type="button" className="text-loom-accent min-h-8 px-2 shrink-0" onClick={() => setCardRetry((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : card?.usedFallback && mode === "card" ? (
        <div role="status" className="text-2xs text-loom-warning-text rounded border border-loom-warning/35 bg-loom-warning/10 px-2 py-1.5 flex items-center justify-between gap-2">
          <span>Card fell back to screen frame.</span>
          <button type="button" className="text-loom-accent min-h-8 px-2 shrink-0" onClick={() => setCardRetry((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : null}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center rounded-[var(--radius-lg)] bg-loom-bg/80 p-3 sm:p-5"
        style={{ minHeight: split ? "14rem" : "11rem", maxHeight: mode === "card" ? undefined : previewMaxH }}
      >
        {mode === "card" ? (
          unfurl
        ) : (
          <div className="relative max-w-full max-h-full overflow-hidden rounded-[var(--radius-lg)] shadow-loom-md bg-loom-surface" aria-busy={capturing}>
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- canvas capture preview uses blob URLs
              <img
                src={previewUrl}
                alt={altText || chartTitle || activeChart.title}
                className={`block max-w-full object-contain transition-opacity ${capturing ? "opacity-45" : ""}`}
                style={{ maxHeight: previewMaxH }}
              />
            ) : (
              <div className="w-48 h-32" aria-hidden />
            )}
            {(capturing && mode === "post") || (mode === "story" && !storyBlob) ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-loom-surface/50" role="status" aria-live="polite">
                <span className="w-6 h-6 rounded-full border-2 border-loom-border border-t-loom-accent animate-spin" aria-hidden />
                <span className="text-2xs text-loom-muted">{mode === "story" ? "Framing the story…" : blob ? "Resizing…" : "Grabbing this chart…"}</span>
              </div>
            ) : null}
            {failed && !capturing && mode === "post" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center bg-loom-surface">
                <p className="text-xs text-loom-muted">Couldn’t render this chart.</p>
                <button type="button" onClick={() => setRetry((n) => n + 1)} className="text-xs text-loom-accent min-h-9 px-3">
                  Try again
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <p className="px-1 text-2xs text-loom-muted text-center leading-snug">
        {mode === "card"
          ? "What LinkedIn, Slack, iMessage and X show for the link."
          : mode === "story"
            ? "9:16 with the chart inside the safe band — for Instagram, WhatsApp and Facebook stories."
            : "The image people see in the post. Save image, Copy image and Share use this size."}
      </p>
    </div>
  );

  const destClass =
    "w-full min-h-12 px-4 py-2 text-left hover:bg-loom-elevated/60 disabled:opacity-40 flex flex-col justify-center";
  const destCompactClass =
    "w-full min-h-11 px-3 py-1.5 text-left hover:bg-loom-elevated/60 disabled:opacity-40 flex flex-col justify-center";
  const dest = ({ label, hint, onClick, disabled, expanded, compact }: { label: string; hint: string; onClick: () => void; disabled?: boolean; expanded?: boolean; compact?: boolean }) => (
    <button key={label} type="button" onClick={onClick} disabled={disabled} className={compact ? destCompactClass : destClass} aria-expanded={expanded}>
      <span className="text-sm text-loom-text flex items-center justify-between gap-2">
        {label}
        {expanded != null ? <span className="text-loom-muted text-xs" aria-hidden>{expanded ? "▾" : "▸"}</span> : null}
      </span>
      <span className="text-2xs text-loom-muted leading-snug">{hint}</span>
    </button>
  );
  /** Big tile for the featured destinations. */
  const feature = ({ label, hint, onClick, disabled, span }: { label: string; hint: string; onClick: () => void; disabled?: boolean; span?: boolean }) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`min-h-16 rounded-[var(--radius-lg)] border px-3 py-2.5 text-left disabled:opacity-40 flex flex-col justify-center gap-0.5 transition-colors ${span ? "col-span-2 border-loom-accent/50 bg-loom-accent/10 hover:bg-loom-accent/15" : "border-loom-border bg-loom-elevated/40 hover:border-loom-accent/60 hover:bg-loom-elevated"}`}
    >
      <span className="text-sm font-semibold text-loom-text">{label}</span>
      <span className="text-2xs text-loom-muted leading-snug line-clamp-2">{hint}</span>
    </button>
  );
  const chipClass =
    "flex-1 min-h-11 rounded-[var(--radius-md)] border border-loom-border text-xs text-loom-text hover:bg-loom-elevated/60 disabled:opacity-40 flex flex-col items-center justify-center leading-tight";
  const altChip = (
    <button type="button" onClick={() => void handleCopyAlt()} className="text-2xs text-loom-accent min-h-8 px-1">
      {copied === "alt" ? "Alt text copied" : "Copy alt text"}
    </button>
  );
  const imageVia = desktopApp ? "Saved to Finder" : "Share sheet";

  const featuredTiles = [
    canSystemShare
      ? feature({ label: "Share…", hint: busy === "system" ? "Making the link…" : "Image, caption and link to any app", onClick: () => void handleSystemShare(), disabled: !ready || busy !== null, span: true })
      : null,
    canCopyImage
      ? feature({ label: copied === "image" ? "Image copied" : "Copy image", hint: "Paste into any post", onClick: () => handleCopyImage(false), disabled: !ready })
      : null,
    feature({
      label: "LinkedIn",
      hint: systemFirst ? "Image post · 4:5" : "Opens with chart card",
      onClick: systemFirst ? openLinkedInImage : openLinkedInCard,
      disabled: systemFirst ? !ready : !linkReady,
    }),
    feature({ label: "X", hint: "Caption + chart card", onClick: () => link && openLinkCard("X", xShareHref(caption, link)), disabled: !linkReady }),
    feature({ label: "WhatsApp", hint: "Chat + chart card", onClick: () => link && openLinkCard("WhatsApp", whatsappShareHref(caption, link)), disabled: !linkReady }),
  ].filter(Boolean);

  const destinationList = destinations ? (
    <div role="group" aria-label="Where to share">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Featured">
        {featuredTiles}
      </div>
      <div className="mt-2 rounded-[var(--radius-lg)] border border-loom-border overflow-hidden divide-y divide-loom-border/70">
        {!systemFirst
          ? dest({ label: "LinkedIn draft (text + link)", hint: "Prefills composer text where supported · backed up to clipboard", onClick: openLinkedInDraft, disabled: !linkReady, compact: true })
          : null}
        {systemFirst
          ? dest({ label: "LinkedIn link card", hint: "The unfurl preview above · caption copied to paste", onClick: openLinkedInCard, disabled: !linkReady })
          : dest({ label: "LinkedIn image post (4:5 PNG)", hint: "Copies/saves full image to attach manually in LinkedIn", onClick: openLinkedInImage, disabled: !ready, compact: true })}
      </div>
      {pending ? (
        <button type="button" onClick={() => void sendPending()} className="loom-btn-primary mt-2 w-full min-h-11 text-sm rounded-[var(--radius-md)]">
          {pending.label}
        </button>
      ) : null}
      <button
        type="button"
        className="mt-3 mb-1 px-1 w-full min-h-9 flex items-center justify-between text-2xs font-medium uppercase tracking-wider text-loom-muted hover:text-loom-text"
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        More places
        <span aria-hidden>{moreOpen ? "▾" : "▸"}</span>
      </button>
      {moreOpen ? (
        <div className="rounded-[var(--radius-lg)] border border-loom-border overflow-hidden grid grid-cols-2 [&>*]:border-loom-border/70 [&>*]:border-b [&>*:nth-child(odd)]:border-r">
          {dest({ label: "Mastodon", hint: mastodonServer ? `On ${mastodonServer}` : "On your server", onClick: openMastodon, disabled: !linkReady, compact: true })}
          {dest({ label: "SeenU", hint: busy === "seenu" ? "Sizing the image…" : "Image + caption", onClick: () => void openSeenU(), disabled: !ready || !linkReady || busy !== null, compact: true })}
          {dest({ label: "Bluesky", hint: "Caption + chart card", onClick: openBluesky, disabled: !linkReady, compact: true })}
          {dest({ label: "Threads", hint: "Caption + link", onClick: openThreads, disabled: !linkReady, compact: true })}
          {dest({ label: "Instagram", hint: "Post, story or message", onClick: () => setInstagramOpen((v) => !v), disabled: !ready, expanded: instagramOpen, compact: true })}
          {dest({ label: "Facebook", hint: "Chart card", onClick: openFacebook, disabled: !linkReady, compact: true })}
          {instagramOpen ? (
            <div className="col-span-2 px-3 py-2.5 space-y-2 bg-loom-bg/40">
              <div className="flex gap-2" role="group" aria-label="Instagram format">
                <button type="button" className={chipClass} disabled={!ready || busy !== null} onClick={() => void openInstagram("post")}>
                  <span className="font-medium">Post</span>
                  <span className="text-2xs text-loom-muted">4:5 · caption</span>
                </button>
                <button type="button" className={chipClass} disabled={!ready || busy !== null} onClick={() => void openInstagram("story")}>
                  <span className="font-medium">Story</span>
                  <span className="text-2xs text-loom-muted">9:16 · link sticker</span>
                </button>
                <button type="button" className={chipClass} disabled={!linkReady} onClick={() => void openInstagramMessage()}>
                  <span className="font-medium">Message</span>
                  <span className="text-2xs text-loom-muted">link + caption</span>
                </button>
              </div>
              {busy === "instagram" ? (
                <p className="text-2xs text-loom-muted" role="status">Sizing the image for Instagram…</p>
              ) : (
                <p className="text-2xs text-loom-muted leading-snug flex items-center justify-between gap-2">
                  <span>
                    {imageVia}
                    {desktopApp ? "" : " → Instagram"}. {desktopApp ? "Stories post from the phone app." : "Pick Feed, Story or Message there."}
                  </span>
                  {altChip}
                </p>
              )}
            </div>
          ) : null}
          {dest({ label: "Reddit", hint: "Link post + thumbnail", onClick: () => link && openLinkCard("Reddit", redditShareHref(headline, link), true), disabled: !linkReady, compact: true })}
          {dest({ label: "Telegram", hint: "Chat + chart card", onClick: () => link && openLinkCard("Telegram", telegramShareHref(caption, link)), disabled: !linkReady, compact: true })}
          {dest({ label: "Email", hint: "Caption + link", onClick: openEmail, disabled: !linkReady, compact: true })}
          {canCopyImage
            ? dest({ label: "Copy image + link", hint: "Rich paste for Docs, Slack, Notion", onClick: () => handleCopyImage(true), disabled: !ready, compact: true })
            : null}
          <div className="col-span-2 px-3 py-1 flex items-center justify-between gap-2 text-2xs text-loom-muted">
            <span>Mastodon, SeenU and Instagram ask for an image description.</span>
            {altChip}
          </div>
        </div>
      ) : null}
      {mastodonAsk ? (
        <form
          className="mt-2 px-3 py-2.5 flex gap-2 rounded-[var(--radius-md)] border border-loom-border bg-loom-bg/40"
          onSubmit={(e) => {
            e.preventDefault();
            saveMastodonServer();
          }}
        >
          <label className="sr-only" htmlFor="share-mastodon-server">Your Mastodon server</label>
          <input
            id="share-mastodon-server"
            className="loom-input flex-1 min-w-0 text-sm"
            placeholder="Your server, e.g. mastodon.social"
            value={mastodonDraft}
            onChange={(e) => setMastodonDraft(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            inputMode="url"
            enterKeyHint="go"
            autoFocus
          />
          <button type="submit" className="loom-btn-primary min-h-10 px-3 text-sm rounded-[var(--radius-md)]">Post</button>
        </form>
      ) : null}
      {linkedInHelp ? (
        <div className="mt-2 rounded-[var(--radius-md)] border border-loom-accent/40 bg-loom-bg/50 px-3 py-2.5 text-2xs text-loom-muted leading-relaxed" role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2 mb-1">
            <p className="text-loom-text font-medium">Finish on LinkedIn</p>
            <button type="button" className="text-loom-muted hover:text-loom-text px-1" aria-label="Dismiss LinkedIn instructions" onClick={() => setLinkedInHelp(null)}>×</button>
          </div>
          <p className="mb-1.5">LinkedIn’s web composer cannot auto-attach images from another site:</p>
          <ol className="list-decimal pl-4 space-y-0.5">
            <li>
              {linkedInHelp.copiedImage
                ? "Your 4:5 chart image is copied to the clipboard."
                : linkedInHelp.savedImage
                  ? "Your 4:5 chart image was saved to Downloads."
                  : "Save the 4:5 chart image below."}
            </li>
            <li>
              Click <strong>Open LinkedIn</strong>, then{" "}
              {linkedInHelp.copiedImage ? "paste (⌘V / Ctrl+V) inside the post box." : "attach the downloaded PNG."}
            </li>
            <li>
              {linkedInHelp.copiedCaption ? "Your caption is copied — paste it above the image." : "Use Copy caption below if you want the text too."}
            </li>
          </ol>
          <div className="mt-2 flex gap-2 flex-wrap items-center">
            <a
              className="loom-btn-primary inline-flex items-center min-h-8 px-3 rounded-[var(--radius-md)] text-xs font-medium"
              href="https://www.linkedin.com/feed/?shareActive=true"
              target="_blank"
              rel="noreferrer"
            >
              Open LinkedIn
            </a>
            {link ? (
              <a
                className="loom-btn-ghost inline-flex items-center min-h-8 px-2.5 rounded-[var(--radius-md)] border border-loom-border text-xs text-loom-text"
                href={linkedInShareHref(link)}
                target="_blank"
                rel="noreferrer"
              >
                Open with link card
              </a>
            ) : null}
            <button type="button" className="text-loom-accent min-h-8 px-1" onClick={() => void copyLinkedInCaption()}>Copy caption</button>
            <button type="button" className="text-loom-accent min-h-8 px-1" onClick={() => void copyLinkedInImageAgain()}>Copy image</button>
            <button type="button" className="text-loom-accent min-h-8 px-1" onClick={() => void saveLinkedInImage()}>Save image</button>
            {altChip}
          </div>
        </div>
      ) : null}
      {seenuHelp ? (
        <div className="mt-2 rounded-[var(--radius-md)] border border-loom-border bg-loom-bg/40 px-3 py-2.5 text-2xs text-loom-muted leading-relaxed" role="status" aria-live="polite">
          <p className="text-loom-text font-medium mb-1">Finish on SeenU</p>
          <p className="mb-1.5">SeenU has no compose API — you attach the image and paste the caption yourself.</p>
          <ol className="list-decimal pl-4 space-y-0.5">
            <li>{seenuHelp.saved ? "The 4:5 chart image is in your Downloads." : "Save the chart image (button below)."}</li>
            <li>{seenuHelp.copied ? "Caption and link are copied." : "Copy the caption and link."}</li>
            <li>On SeenU, start a post, attach the image and paste.</li>
          </ol>
          <div className="mt-2 flex gap-3 flex-wrap">
            <button type="button" className="text-loom-accent min-h-8" onClick={() => void copySeenuText()}>Copy caption again</button>
            <button type="button" className="text-loom-accent min-h-8" onClick={() => void saveSeenuImage()}>Save image again</button>
            {altChip}
            <a className="text-loom-accent min-h-8 inline-flex items-center" href={SEENU_URL} target="_blank" rel="noreferrer" aria-label="Open SeenU in a new tab">Open SeenU</a>
          </div>
        </div>
      ) : null}
      <p className="mt-2 px-1 text-2xs text-loom-muted">
        {link
          ? `Frozen snapshot (90-day) · ${isLiveSource ? "live feed can also reopen fresh" : "same chart & card everywhere"}.`
          : publishing
            ? "Preparing the frozen snapshot (90-day)…"
            : isLiveSource
              ? "Live link is ready to copy — publish above for a frozen snapshot (90-day)."
              : "The picture is ready. The link didn’t publish."}
      </p>
      <div className="flex items-center gap-x-3 gap-y-0 px-1 flex-wrap">
        {link ? (
          <>
            <button type="button" onClick={handleCopyLink} className="text-2xs text-loom-accent min-h-9 text-left">
              {copied === "link" ? "Link copied" : "Copy link"}
            </button>
            <button
              type="button"
              onClick={() => {
                void copyTextToClipboard(shareMarkdown(headline, link)).then((ok) => {
                  if (ok) {
                    flash("markdown");
                    setToast("Copied Markdown link");
                  }
                });
              }}
              className="text-2xs text-loom-muted hover:text-loom-text min-h-9 text-left"
            >
              {copied === "markdown" ? "Markdown copied" : "Copy Markdown"}
            </button>
            <button
              type="button"
              onClick={() => {
                void copyTextToClipboard(shareEmbedHtml(link, altText.slice(0, SHARE_ALT_SHORT_MAX))).then((ok) => {
                  if (ok) {
                    flash("embed");
                    setToast("Copied embed snippet — a linked image for blogs and docs");
                  }
                });
              }}
              className="text-2xs text-loom-muted hover:text-loom-text min-h-9 text-left"
            >
              {copied === "embed" ? "Embed copied" : "Copy embed"}
            </button>
            <button
              type="button"
              onClick={handleCopyIframeEmbed}
              className="text-2xs text-loom-muted hover:text-loom-text min-h-9 text-left"
            >
              {copied === "iframe" ? "Iframe copied" : "Copy embed (iframe)"}
            </button>
            {currentChartLink ? (
              <button
                type="button"
                onClick={handleCopyChartJson}
                className="text-2xs text-loom-muted hover:text-loom-text min-h-9 text-left"
              >
                {copied === "json" ? "JSON copied" : "Copy chart JSON"}
              </button>
            ) : null}
            {storyId ? (
              <button
                type="button"
                onClick={() => void handleDeleteLink()}
                disabled={busy !== null}
                className="text-2xs text-loom-muted hover:text-loom-danger min-h-9 ml-auto disabled:opacity-50"
              >
                {busy === "delete" ? "Deleting…" : "Delete link"}
              </button>
            ) : null}
          </>
        ) : !publishing ? (
          <button type="button" onClick={handleShare} className="text-2xs text-loom-accent min-h-9 text-left">
            Try the link again
          </button>
        ) : null}
        {mastodonServer && link ? (
          <button
            type="button"
            onClick={() => {
              setMastodonDraft(mastodonServer);
              setMastodonAsk(true);
            }}
            className="text-2xs text-loom-muted hover:text-loom-text min-h-9"
          >
            Change Mastodon server
          </button>
        ) : null}
      </div>
    </div>
  ) : null;

  const primary = systemFirst && canSystemShare
    ? { label: busy === "system" ? "Preparing…" : "Share…", onClick: () => void handleSystemShare() }
    : { label: publishing ? "Preparing link…" : link ? "Share" : "Share", onClick: () => void handleShare() };

  const actionsRail = (
    <div className="flex flex-col gap-2" role="group" aria-label="Share actions">
      {!destinations ? (
        <>
          <p className="text-2xs text-loom-muted text-center" id="share-public-note">
            {link
              ? "Reusing your frozen snapshot (90-day) · anyone with the link"
              : isLiveSource
                ? "Live link reopens fresh feed data · Share creates a frozen snapshot (90-day)"
                : "Frozen snapshot (90-day) · anyone with the link"}
          </p>
          {includeData ? (
            <p className="text-2xs text-loom-muted text-center" data-testid="share-data-note">
              Includes the chart’s data rows · change under “Image footer and data”
            </p>
          ) : isViewOnlyShare({ file: selectedFile, includeData }) ? (
            <p className="text-2xs text-loom-muted text-center" data-testid="share-view-only">
              {VIEW_ONLY_SHARE_NOTE}
            </p>
          ) : null}
          <button
            type="button"
            onClick={primary.onClick}
            disabled={!ready || !cardReady || busy !== null}
            aria-describedby="share-public-note"
            className="loom-btn-primary w-full min-h-12 text-sm font-semibold rounded-[var(--radius-lg)] disabled:opacity-50"
          >
            {primary.label}
          </button>
          {systemFirst && canSystemShare ? (
            <button type="button" onClick={() => void handleShare()} disabled={!ready || !cardReady || busy !== null} className="text-xs text-loom-accent min-h-9 disabled:opacity-50">
              More places…
            </button>
          ) : null}
          {pending ? (
            <button type="button" onClick={() => void sendPending()} className="loom-btn-primary w-full min-h-11 text-sm rounded-[var(--radius-md)]">
              {pending.label}
            </button>
          ) : null}
        </>
      ) : (
        destinationList
      )}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <button
          type="button"
          onClick={handleSave}
          disabled={!(shownBlob ?? blob) || busy !== null}
          className="text-2xs text-loom-muted hover:text-loom-text min-h-9 disabled:opacity-50"
        >
          Save image
        </button>
        {canCopyImage && !destinations ? (
          <button type="button" onClick={() => handleCopyImage(false)} disabled={!ready} className="text-2xs text-loom-muted hover:text-loom-text min-h-9 disabled:opacity-50">
            {copied === "image" ? "Image copied" : "Copy image"}
          </button>
        ) : null}
        {!destinations ? (
          <button type="button" onClick={handleCopyLink} disabled={!ready || !cardReady || publishing} className="text-2xs text-loom-muted hover:text-loom-text min-h-9 disabled:opacity-50">
            {copied === "link" ? "Link copied" : "Copy link"}
          </button>
        ) : null}
        {currentChartLink && !destinations ? (
          <>
            <button type="button" onClick={handleCopyIframeEmbed} className="text-2xs text-loom-muted hover:text-loom-text min-h-9">
              {copied === "iframe" ? "Iframe copied" : "Copy embed (iframe)"}
            </button>
            <button type="button" onClick={handleCopyChartJson} className="text-2xs text-loom-muted hover:text-loom-text min-h-9">
              {copied === "json" ? "JSON copied" : "Copy chart JSON"}
            </button>
          </>
        ) : null}
        {neoSpaceAvailable ? (
          <button
            type="button"
            onClick={handlePostToNeoSpace}
            disabled={!ready || busy !== null}
            className="text-2xs text-loom-muted hover:text-loom-text min-h-9 disabled:opacity-50"
          >
            {busy === "neospace" ? "Sending…" : "NeoSpace"}
          </button>
        ) : null}
        <button type="button" onClick={openMoreExports} className="text-2xs text-loom-muted hover:text-loom-accent min-h-9">
          Other sizes…
        </button>
      </div>
    </div>
  );

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- backdrop click dismisses; Escape is handled on window keydown
    <div
      className={`fixed inset-0 z-[120] flex ${overlayAlign} justify-center loom-overlay animate-fade-in ${overlayPad}`}
      onClick={close}
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-sheet-title"
    >
      <div
        ref={panelRef}
        role="document"
        className={`bg-loom-surface border border-loom-border shadow-loom-lg animate-slide-up flex flex-col min-h-0 ${panelShape} ${wide ? "" : "w-full"}`}
        style={{
          paddingBottom: keyboardInset > 0 ? `max(0.75rem, var(--safe-bottom), ${keyboardInset}px)` : "max(0.75rem, var(--safe-bottom))",
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        tabIndex={-1}
      >
        <div className="flex items-center gap-2 px-4 pt-3.5 pb-2 shrink-0 border-b border-loom-border/50">
          <div className="flex-1 min-w-0">
            <h2 id="share-sheet-title" className="text-base font-semibold text-loom-text truncate">
              Share
            </h2>
            <p className="text-2xs text-loom-muted truncate mt-0.5" title={chartTitle || undefined}>
              {chartTitle || "Untitled chart"}
              {sourceLabel ? ` · ${sourceLabel}` : ""}
            </p>
            <p className="text-2xs text-loom-muted leading-snug mt-1 flex flex-wrap items-center gap-2">
              <SpecParityBadge kind={activeChart.kind} />
              <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-loom-border bg-loom-elevated/70 text-[10px] font-medium text-loom-text">
                {link ? "Frozen snapshot (90-day)" : isLiveSource ? "Live link" : "Snapshot (90-day)"}
              </span>
              <span title={specParityShareLine(activeChart.kind)}>{specParityShareLine(activeChart.kind)}</span>
            </p>
            {linkBadges.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1 mt-1.5" aria-label="Included in this chart link">
                {linkBadges.map((badge) => (
                  <span
                    key={badge}
                    className="inline-flex items-center px-1.5 py-0.5 rounded-full border border-loom-accent/35 bg-loom-accent/10 text-[10px] font-medium text-loom-accent"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={close}
            className="loom-btn-ghost min-h-10 min-w-10 flex items-center justify-center text-lg rounded-[var(--radius-md)] shrink-0"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {split ? (
          <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,1.2fr)_minmax(17rem,0.8fr)] gap-0 overflow-hidden">
            <div className="min-h-0 overflow-hidden flex flex-col px-4 py-3 border-r border-loom-border/50">{previewBlock}</div>
            <div className="min-h-0 overflow-y-auto overscroll-contain flex flex-col gap-4 px-4 py-3">
              <section>{optionsBlock}</section>
              <section className="mt-auto pt-3 border-t border-loom-border/60">{actionsRail}</section>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
              {previewBlock}
              <section>{optionsBlock}</section>
            </div>
            {/* The destination list can be long: cap it so the preview stays visible above. */}
            <div className="px-4 pt-3 shrink-0 border-t border-loom-border/60 max-h-[58dvh] overflow-y-auto overscroll-contain">{actionsRail}</div>
          </>
        )}
      </div>
    </div>
  );
}
