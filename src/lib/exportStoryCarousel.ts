// =================================================================
// Story carousel / pack export — numbered PNGs + ZIP from a dashboard
// =================================================================

import { useLoomStore } from "./store";
import { capturePlatformPng, looksLikeFailedCapture } from "./capturePlatformPng";
import {
  buildCarouselZip,
  buildSocialCaption,
  getSocialPreset,
  slugifyFilename,
  STORY_SAFE,
  type SocialPresetId,
} from "./socialExport";
import { getRecommendationReason } from "./recommendations";
import { getThemeUiColors } from "./chartPalettes";
import type { DashboardSlot } from "./store/types";

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) current = candidate;
    else {
      lines.push(current);
      current = words[i]!;
    }
  }
  lines.push(current);
  return lines;
}

/** Half a KPI value line, so value + label sit centred as a pair. */
function valSizeOffset(width: number, height: number): number {
  return Math.round(Math.min(width, height) * 0.03);
}

/** Render a KPI or Note dashboard slot as a styled Canvas 2D PNG slide. */
async function renderTextSlotSlidePng(
  slot: DashboardSlot,
  width: number,
  height: number,
  theme: string,
  safe: { top: number; bottom: number } = { top: 0, bottom: 0 },
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const ui = getThemeUiColors(theme);
  ctx.fillStyle = ui.bg;
  ctx.fillRect(0, 0, width, height);

  const pad = Math.round(Math.min(width, height) * 0.1);
  const innerW = width - pad * 2;
  // Stories keep text out of the platform UI bands (top / bottom safe zones).
  const top = Math.max(pad, safe.top + pad * 0.5);
  const bottom = height - Math.max(pad, safe.bottom + pad * 0.5);
  const midY = (top + bottom) / 2;
  ctx.strokeStyle = ui.border;
  ctx.lineWidth = Math.max(2, Math.round(width / 400));
  ctx.strokeRect(pad * 0.5, top - pad * 0.5, width - pad, bottom - top + pad);

  ctx.textBaseline = "middle";
  if (slot.viewType === "kpi") {
    ctx.textAlign = "center";
    ctx.fillStyle = ui.text;
    const valSize = Math.round(Math.min(width, height) * 0.16);
    ctx.font = `700 ${valSize}px "Inter", system-ui, sans-serif`;
    ctx.fillText(slot.kpiValue || "—", width / 2, midY - valSizeOffset(width, height), innerW);

    if (slot.kpiLabel) {
      ctx.fillStyle = ui.muted;
      const lblSize = Math.round(Math.min(width, height) * 0.045);
      ctx.font = `500 ${lblSize}px "Inter", system-ui, sans-serif`;
      ctx.fillText(slot.kpiLabel, width / 2, midY + Math.round(Math.min(width, height) * 0.09), innerW);
    }
  } else {
    ctx.textAlign = "left";
    ctx.fillStyle = ui.muted;
    const tagSize = Math.round(Math.min(width, height) * 0.032);
    ctx.font = `600 ${tagSize}px "Inter", system-ui, sans-serif`;
    ctx.fillText("NOTE", pad, top + tagSize);

    ctx.fillStyle = ui.text;
    const bodySize = Math.round(Math.min(width, height) * 0.048);
    ctx.font = `400 ${bodySize}px "Inter", system-ui, sans-serif`;
    const bodyLines = (slot.noteBody || "(empty note)")
      .split("\n")
      .flatMap((p) => wrapCanvasText(ctx, p, innerW));
    const lineH = Math.round(bodySize * 1.45);
    const maxLines = Math.max(1, Math.floor((bottom - top - pad * 2) / lineH));
    bodyLines.slice(0, maxLines).forEach((line, idx) => {
      ctx.fillText(line, pad, top + pad * 0.8 + idx * lineH, innerW);
    });
  }

  if (slot.takeaway?.trim()) {
    ctx.textAlign = "center";
    ctx.fillStyle = ui.muted;
    const capSize = Math.round(Math.min(width, height) * 0.03);
    ctx.font = `400 ${capSize}px "Inter", system-ui, sans-serif`;
    ctx.fillText(slot.takeaway.trim(), width / 2, bottom - pad * 0.4, innerW);
  }

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

/**
 * Export every chart, KPI, and note slot in a dashboard as numbered PNGs at a
 * platform size, then return a ZIP blob (PNGs + caption.txt).
 */
export async function exportStoryCarouselZip(
  dashboardId: string,
  presetId: SocialPresetId,
): Promise<{ blob: Blob; count: number; skipped: string[] } | null> {
  const getState = useLoomStore.getState;
  const dashboard = getState().dashboards.find((d) => d.id === dashboardId);
  const allSlots = dashboard?.slots ?? [];
  const exportableSlots = allSlots.filter(
    (s) => s.viewType === "chart" || s.viewType === "kpi" || s.viewType === "note",
  );
  const querySlots = allSlots.filter((s) => s.viewType === "query");
  if (exportableSlots.length === 0) return null;

  const prevViewId = getState().activeChart?.id ?? getState().chartViews[0]?.id ?? null;
  const preset = getSocialPreset(presetId);
  const slideW = preset.width ?? 1080;
  const slideH = preset.height ?? 1080;
  const theme = getState().appSettings.theme;
  getState().setPreviewCapture({
    dashboardId,
    current: 0,
    total: exportableSlots.length,
    label: `Exporting carousel (${preset.label})…`,
  });

  const slides: { filename: string; blob: Blob }[] = [];
  const captionParts: string[] = [];
  const skipped: string[] = [];

  try {
    for (let i = 0; i < exportableSlots.length; i++) {
      const slot = exportableSlots[i]!;
      if (slot.viewType === "kpi" || slot.viewType === "note") {
        const name = slot.viewType === "kpi" ? (slot.kpiLabel || "kpi") : "note";
        getState().setPreviewCapture({
          dashboardId,
          current: i + 1,
          total: exportableSlots.length,
          label: `Slide ${i + 1}/${exportableSlots.length}: ${name}`,
        });
        const k = slideH / 1920;
        const safe = presetId === "stories" ? { top: STORY_SAFE.top * k, bottom: STORY_SAFE.bottom * k } : undefined;
        const cardBlob = await renderTextSlotSlidePng(slot, slideW, slideH, theme, safe);
        if (!cardBlob) {
          skipped.push(name);
          continue;
        }
        const pad = String(slides.length + 1).padStart(2, "0");
        slides.push({ filename: `${pad}-${slugifyFilename(name)}.png`, blob: cardBlob });
        if (slot.viewType === "kpi") {
          captionParts.push(`${slides.length}. ${slot.kpiLabel || "KPI"}: ${slot.kpiValue || "—"}`);
        } else {
          captionParts.push(`${slides.length}. ${slot.noteBody || ""}`.trim());
        }
        continue;
      }

      const cid = slot.viewId;
      const view = getState().chartViews.find((v) => v.id === cid);
      const name = view?.name ?? `Chart ${i + 1}`;
      getState().setPreviewCapture({
        dashboardId,
        current: i + 1,
        total: exportableSlots.length,
        label: `Slide ${i + 1}/${exportableSlots.length}: ${name}`,
      });
      getState().applyChartView(cid);

      const blob = await capturePlatformPng(presetId, { attempts: 3 });
      if (!blob || (await looksLikeFailedCapture(blob))) {
        skipped.push(name);
        continue;
      }

      const pad = String(slides.length + 1).padStart(2, "0");
      const fileBase = slugifyFilename(name);
      slides.push({ filename: `${pad}-${fileBase}.png`, blob });

      const chart = getState().activeChart;
      const title =
        (chart && getState().chartTitleOverrides[chart.id]) ||
        chart?.title ||
        name;
      captionParts.push(
        buildSocialCaption({
          title: `${slides.length}. ${title}`,
          subtitle: chart?.subtitle,
          reason: chart ? getRecommendationReason(chart) : null,
          source: view?.fileName ?? getState().selectedFile?.name,
        }),
      );
    }

    if (slides.length === 0) return null;

    if (skipped.length > 0) {
      getState().setToast(`${skipped.length} slide(s) failed: ${skipped.slice(0, 3).join(", ")}${skipped.length > 3 ? "…" : ""}`);
    }

    const textNotes = querySlots.map(
      (s, i) => `${i + 1}. Query slot (${s.viewId}) — not rendered as PNG; open the dashboard in Loom`,
    );
    const omittedLine =
      querySlots.length > 0
        ? `\n\n${querySlots.length} query slot(s) are not PNG slides (see kpi-note.txt).\n`
        : "";
    const zip = await buildCarouselZip(slides, [
      {
        name: "caption.txt",
        text: `${dashboard?.name ?? "Story"}\n\n${captionParts.join("\n\n—\n\n")}\n${omittedLine}`,
      },
      ...(textNotes.length
        ? [{ name: "kpi-note.txt", text: textNotes.join("\n") }]
        : []),
      {
        name: "README.txt",
        text: `Loom story pack — ${preset.label}\n${slides.length} slides${querySlots.length ? ` · ${querySlots.length} text-only query slots` : ""}\nDrop into Instagram carousel or Stories in order.\n`,
      },
    ]);
    return { blob: zip, count: slides.length, skipped };
  } finally {
    getState().setPreviewCapture(null);
    if (prevViewId) getState().applyChartView(prevViewId);
  }
}
