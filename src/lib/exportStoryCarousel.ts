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
  type SocialPresetId,
} from "./socialExport";
import { getRecommendationReason } from "./recommendations";

/**
 * Export every chart slot in a dashboard as numbered PNGs at a platform size,
 * then return a ZIP blob (PNGs + caption.txt).
 */
export async function exportStoryCarouselZip(
  dashboardId: string,
  presetId: SocialPresetId,
): Promise<{ blob: Blob; count: number; skipped: string[] } | null> {
  const getState = useLoomStore.getState;
  const dashboard = getState().dashboards.find((d) => d.id === dashboardId);
  const chartIds =
    dashboard?.slots.filter((s) => s.viewType === "chart").map((s) => s.viewId) ?? [];
  const textSlots =
    dashboard?.slots.filter((s) => s.viewType === "kpi" || s.viewType === "note" || s.viewType === "query") ?? [];
  if (chartIds.length === 0) return null;

  const prevViewId = getState().activeChart?.id ?? getState().chartViews[0]?.id ?? null;
  const preset = getSocialPreset(presetId);
  getState().setPreviewCapture({
    dashboardId,
    current: 0,
    total: chartIds.length,
    label: `Exporting carousel (${preset.label})…`,
  });

  const slides: { filename: string; blob: Blob }[] = [];
  const captionParts: string[] = [];
  const skipped: string[] = [];

  try {
    for (let i = 0; i < chartIds.length; i++) {
      const cid = chartIds[i]!;
      const view = getState().chartViews.find((v) => v.id === cid);
      const name = view?.name ?? `Chart ${i + 1}`;
      getState().setPreviewCapture({
        dashboardId,
        current: i + 1,
        total: chartIds.length,
        label: `Slide ${i + 1}/${chartIds.length}: ${name}`,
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

    const textNotes = textSlots.map((s, i) => {
      if (s.viewType === "note") return `${i + 1}. Note: ${s.noteBody ?? "(empty)"}`;
      if (s.viewType === "kpi") return `${i + 1}. KPI ${s.kpiLabel ?? ""}: ${s.kpiValue ?? "—"}`;
      return `${i + 1}. Query slot (${s.viewId}) — not rendered as PNG; open the dashboard in Loom`;
    });
  const omittedLine =
      textSlots.length > 0
        ? `\n\n${textSlots.length} non-chart slot(s) are not PNG slides (see kpi-note.txt).\n`
        : "";
    if (textSlots.length) {
      getState().setToast(`${textSlots.length} KPI/note/query slot(s) exported as text only`);
    }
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
        text: `Loom story pack — ${preset.label}\n${slides.length} chart slides${textSlots.length ? ` · ${textSlots.length} text-only slots` : ""}\nDrop into Instagram carousel or Stories in order.\n`,
      },
    ]);
    return { blob: zip, count: slides.length, skipped };
  } finally {
    getState().setPreviewCapture(null);
    if (prevViewId) getState().applyChartView(prevViewId);
  }
}
