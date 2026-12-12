// =================================================================
// MCP / Worker entry — re-export leaf rec modules only (no sourceStory, Discover, store).
// Split from recommendations.ts — LOOM-195; keep this barrel free of app-only imports.
// =================================================================

export { createChartRec } from "./createChartRec";
export { getRecommendationReason } from "./expand";
export { chartKindDataSupport } from "./random";
export { recommend } from "./recommend";
export { CHART_KIND_OPTIONS, type ChartKind } from "./types";
