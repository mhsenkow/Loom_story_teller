// =================================================================
// SpecParityBadge — portable Vega-Lite tier for export / share UI
// =================================================================

"use client";

import type { ChartKind } from "@/lib/recs/types";
import { chartSpecParity } from "@/lib/chartSpecParity";
import { SPEC_PARITY_TIER_LABEL, specParityBadgeTitle } from "@/lib/specParityUi";

const TIER_CLASS: Record<"native" | "stand-in" | "none", string> = {
  native: "border-loom-accent/35 text-loom-accent bg-loom-accent/10",
  "stand-in": "border-loom-warning/40 text-loom-warning-text bg-loom-warning/10",
  none: "border-loom-border text-loom-muted bg-loom-elevated/50",
};

export function SpecParityBadge({ kind }: { kind: ChartKind }) {
  const parity = chartSpecParity(kind);
  const label = SPEC_PARITY_TIER_LABEL[parity.portable];
  const title = specParityBadgeTitle(parity);
  return (
    <span
      className={`loom-badge text-2xs shrink-0 border ${TIER_CLASS[parity.portable]}`}
      title={title}
      aria-label={`Vega-Lite portability: ${label}`}
    >
      Spec {label}
    </span>
  );
}