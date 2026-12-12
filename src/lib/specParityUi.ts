// =================================================================
// SpecParity — user-facing copy and SVG export footnotes (LOOM-543)
// =================================================================

import { chartSpecParity, type ChartSpecParity, type SpecParityTier } from "./chartSpecParity";
import type { ChartKind } from "./recs/types";

/** Share sheet + export UI one-liners (i18n-ready source strings). */
export const SPEC_PARITY_SHARE_COPY: Readonly<Record<SpecParityTier, string>> = {
  native: "Portable native Vega-Lite — SVG and bundled spec approximate Loom’s canvas (theme and mark nuance may differ).",
  "stand-in": "Vega-Lite stand-in — PNG matches the chart; the spec carries fields, not every mark.",
  none: "No portable Vega-Lite spec — use PNG or loom-chart.json for this chart kind.",
};

export const SPEC_PARITY_TIER_LABEL: Readonly<Record<SpecParityTier, string>> = {
  native: "Native",
  "stand-in": "Stand-in",
  none: "None",
};

export function specParityShareLine(kind: ChartKind): string {
  return SPEC_PARITY_SHARE_COPY[chartSpecParity(kind).portable];
}

export function specParityBadgeTitle(parity: ChartSpecParity): string | undefined {
  if (parity.limitation) return parity.limitation;
  if (parity.portable === "native") return "Vega-Lite spec approximates Loom’s canvas encoding; SVG is not pixel-identical.";
  return undefined;
}

/** Footnote under SVG actions when export is stand-in, none, or canvas arrangement overrides layout. */
export function svgExportFootnote(kind: ChartKind | undefined, hasArrangement: boolean): string | null {
  if (!kind) return null;
  if (hasArrangement) {
    return "Canvas arrangement overrides title/legend position — use PNG to preserve layout.";
  }
  const parity = chartSpecParity(kind);
  if (parity.portable === "native") return null;
  return parity.limitation ?? (parity.portable === "none" ? SPEC_PARITY_SHARE_COPY.none : SPEC_PARITY_SHARE_COPY["stand-in"]);
}