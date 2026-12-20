// =================================================================
// Loom — Deterministic Chart Critique & Accessibility Checker (4.19)
// =================================================================
// Pure audit over the active chart, column stats, visual overrides,
// and theme surface colors. Returns actionable findings with optional
// one-click fix patches applied through existing undoable store actions.
// =================================================================

import type { ChartRecommendation } from "./recommendations";
import type { ChartVisualOverrides, ColumnInfo } from "./store";
import { contrastRatio } from "./wcagColor";
import { getThemeUiColors } from "./chartPalettes";
import type { LookTheme } from "./lookSystem";

export interface ChartAuditIssue {
  id: string;
  severity: "warn" | "info";
  title: string;
  detail: string;
  fixLabel?: string;
  fixPatch?: {
    chart?: Partial<ChartRecommendation>;
    visual?: Partial<ChartVisualOverrides>;
  };
}

const BAR_AREA_KINDS = new Set<string>(["bar", "stackedBar", "groupedBar", "area", "stackedArea", "lollipop", "histogram"]);

function parseNumeric(v: string | number | null | undefined): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

export function auditChartDesign(
  chart: ChartRecommendation,
  columnStats: ColumnInfo[],
  visualOverrides: ChartVisualOverrides = {},
  theme: LookTheme = "dark",
): ChartAuditIssue[] {
  const issues: ChartAuditIssue[] = [];
  const byName = new Map(columnStats.map((c) => [c.name, c]));
  const yCol = chart.yField ? byName.get(chart.yField) : undefined;
  const colorCol = chart.colorField ? byName.get(chart.colorField) : undefined;

  // 1. Log/symlog scale on bar/area charts can distort proportional length encoding.
  if (BAR_AREA_KINDS.has(chart.kind) && (chart.yScale === "log" || chart.yScale === "symlog")) {
    issues.push({
      id: "bar-non-linear-baseline",
      severity: "warn",
      title: "Non-linear scale on length-encoded chart",
      detail: `${chart.kind} charts rely on a zero linear baseline so bar lengths stay proportional. A ${chart.yScale} scale can mislead visual comparisons.`,
      fixLabel: "Switch to linear",
      fixPatch: { chart: { yScale: "linear" } },
    });
  }

  // 2. High color cardinality (>12 distinct values without grouping).
  if (colorCol && colorCol.distinct_count > 12 && !chart.groupInto) {
    issues.push({
      id: "high-color-cardinality",
      severity: "warn",
      title: `Too many color categories (${colorCol.distinct_count})`,
      detail: `"${colorCol.name}" has ${colorCol.distinct_count} distinct values. Grouping into 8 buckets keeps hues distinguishable and legend scannable.`,
      fixLabel: "Group into 8",
      fixPatch: { chart: { groupInto: 8 } },
    });
  }

  // 3. Low WCAG contrast on custom colors or axis label color against chart surface.
  const ui = getThemeUiColors(theme);
  const bg = ui.bg;
  const customHexes = (visualOverrides.customColors ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((c) => /^#[0-9a-f]{3,8}$/i.test(c));
  const checkColors = [
    ...customHexes,
    ...(visualOverrides.axisLabelColor && /^#[0-9a-f]{3,8}$/i.test(visualOverrides.axisLabelColor.trim())
      ? [visualOverrides.axisLabelColor.trim()]
      : []),
  ];
  const lowContrast = checkColors.find((c) => contrastRatio(c, bg) < 3.0);
  if (lowContrast) {
    const ratio = contrastRatio(lowContrast, bg).toFixed(1);
    issues.push({
      id: "low-contrast-palette",
      severity: "warn",
      title: `Low contrast color (${ratio}:1)`,
      detail: `Custom color ${lowContrast} has contrast below 3.0:1 against the chart background (${bg}), making marks or labels hard to see.`,
      fixLabel: "Reset custom colors",
      fixPatch: { visual: { customColors: undefined, axisLabelColor: undefined } },
    });
  }

  // 4. Heavy-tail skew on non-bar charts where log scale improves readability.
  if (yCol && !BAR_AREA_KINDS.has(chart.kind) && (chart.yScale == null || chart.yScale === "linear")) {
    const minV = parseNumeric(yCol.min_value);
    const maxV = parseNumeric(yCol.max_value);
    if (Number.isFinite(minV) && Number.isFinite(maxV) && minV > 0 && maxV / minV >= 100) {
      issues.push({
        id: "heavy-tail-skew",
        severity: "info",
        title: `Wide Y-axis range (${Math.round(maxV / minV)}× span)`,
        detail: `"${yCol.name}" spans ${minV} to ${maxV}. A log scale can reveal structure across smaller values.`,
        fixLabel: "Use log scale",
        fixPatch: { chart: { yScale: "log" } },
      });
    }
  }

  // 5. Missing unit / generic subtitle check.
  if (yCol && !yCol.unit && (!chart.subtitle || !chart.subtitle.trim())) {
    issues.push({
      id: "missing-unit-context",
      severity: "info",
      title: "Missing unit or subtitle context",
      detail: `"${yCol.name}" has no unit metadata and the chart has no subtitle. Adding units or a timeframe improves reader trust.`,
    });
  }

  return issues;
}
