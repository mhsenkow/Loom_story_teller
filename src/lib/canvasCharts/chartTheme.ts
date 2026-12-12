// =================================================================
// Canvas chart theme — resolve ink without scattered hex fallbacks
// =================================================================
import { getThemeUiColors } from "../chartPalettes";
import { parseColor, resolveChartInk, inkTint, type ChartInk } from "../chartInk";
import type { ChartLookOpts } from "../chartLooks";
import type { ChartRenderOpts } from "../chartRenderTypes";

export type CanvasThemeSource = Pick<
  ChartRenderOpts,
  "themeBg" | "themeText" | "themeMuted" | "themeBorder" | "axisLabelColor" | "axisLineColor"
> &
  Pick<ChartLookOpts, "themeBg" | "themeText" | "themeMuted" | "themeBorder" | "axisLabelColor" | "axisLineColor">;

/** Static dark-shell tokens when callers pass no theme opts (matches `THEME_UI.dark`). */
export const DEFAULT_CHART_THEME = (() => {
  const ui = getThemeUiColors("dark");
  return {
    themeBg: ui.bg,
    themeText: ui.text,
    themeMuted: ui.label,
    themeBorder: ui.border,
    axisLabelColor: ui.label,
  } as const;
})();

/** Theme ink for canvas renderers; uses live document theme when opts omit colors. */
export function canvasChartInk(opts?: CanvasThemeSource | null): ChartInk {
  return resolveChartInk(opts ?? {});
}

export function canvasThemeText(opts?: CanvasThemeSource | null): string {
  return canvasChartInk(opts).text;
}

export function canvasThemeMuted(opts?: CanvasThemeSource | null): string {
  return canvasChartInk(opts).muted;
}

export function canvasThemeBorder(opts?: CanvasThemeSource | null): string {
  return canvasChartInk(opts).border;
}

export function canvasAxisLineColor(opts?: CanvasThemeSource | null): string {
  const ink = canvasChartInk(opts);
  return opts?.axisLineColor ?? inkTint(ink, 0.38);
}

/** Opaque chart background (slice gutters, pills) — honors explicit themeBg when set. */
export function canvasThemeBg(opts?: CanvasThemeSource | null): string {
  const ink = canvasChartInk(opts);
  if (opts?.themeBg) {
    const p = parseColor(opts.themeBg);
    if (p && p[3] > 0.01) return opts.themeBg;
  }
  return ink.bg;
}

/** Primary label ink with axis-label override (footnotes, secondary marks). */
export function canvasLabelInk(opts?: CanvasThemeSource | null): string {
  const ink = canvasChartInk(opts);
  return opts?.themeText ?? opts?.axisLabelColor ?? ink.muted;
}