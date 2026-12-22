// Ideas / suggestions rail UI (LOOM-141).
"use client";
import { useState, type ReactNode } from "react";
import { ChartCard } from "@/components/ChartCard";
import { isOllamaConfigured } from "@/lib/ollama";
import type { ChartRecommendation } from "@/lib/recommendations";
import { getDataBackedRecommendationReason } from "@/lib/recommendationEvidence";
import type { ColumnInfo, QueryResult } from "@/lib/store";
import EmptyState from "@/components/EmptyState";

type QuestionFamily = "all" | "trend" | "rank" | "compare" | "spread" | "parts" | "map" | "dual";

const QUESTION_FAMILIES: { id: QuestionFamily; label: string; kinds?: Set<string> }[] = [
  { id: "all", label: "All" },
  { id: "trend", label: "Trend", kinds: new Set(["line", "area", "slope", "sparkGrid", "stripes", "connectedScatter", "calendar", "horizon", "bump", "gantt", "fan", "candlestick", "combo", "treeRings", "inkWash", "lavaLamp"]) },
  { id: "rank", label: "Rank", kinds: new Set(["bar", "lollipop", "pareto", "funnel", "waterfall", "radialBar", "isoBars", "skyline", "bookshelf", "meadow", "pebbleCairn", "amoeba"]) },
  { id: "compare", label: "Compare", kinds: new Set(["scatter", "bubble", "dumbbell", "pyramid", "heatmap", "hexbin", "corrMatrix", "radar", "parallel", "bullet", "dotPlot", "divergingBar", "constellation", "densityJelly"]) },
  { id: "spread", label: "Spread", kinds: new Set(["histogram", "box", "violin", "strip", "ridgeline", "density", "ecdf", "qq", "errorBars", "windRose", "rangeBar"]) },
  { id: "parts", label: "Parts", kinds: new Set(["pie", "treemap", "sunburst", "waffle", "isotype", "forceBubble", "sankey", "alluvial", "icicle", "bakedPie", "stainedGlass", "solarSystem", "crossStitch", "gooClusters", "voronoiTreemap", "cellCulture", "inkBlot", "soapFoam", "slimeMold"]) },
  { id: "map", label: "Map", kinds: new Set(["choropleth", "quakeTerrain", "geoWorld", "geoUs", "geoPoint", "geoFlow"]) },
  { id: "dual", label: "Dual", kinds: new Set(["line", "area", "scatter", "bubble", "bar"]) },
];

export type SuggestionRailHeaderProps = {
  isMobile: boolean;
  suggestionsExpanded: boolean;
  chartRecsCount: number;
  columnStatsLength: number;
  hasSampleRows: boolean;
  bestSuggestion: ChartRecommendation | null;
  topSuggestionsCount: number;
  topSuggestionsFirstTitle?: string;
  aiSuggesting: boolean;
  onToggleExpanded: () => void;
  onHideRail: () => void;
  onStartDeepScan: () => void;
  onOpenChartEditor: () => void;
  onSuggestChart: () => void;
  onTellStory: () => void;
  onSuggestWithAI: () => void;
  onCancelSuggestWithAI?: () => void;
};

export function SuggestionRailHeader(props: SuggestionRailHeaderProps): ReactNode {
  const {
    isMobile,
    suggestionsExpanded,
    chartRecsCount,
    columnStatsLength,
    hasSampleRows,
    bestSuggestion,
    topSuggestionsCount,
    topSuggestionsFirstTitle,
    aiSuggesting,
    onToggleExpanded,
    onHideRail,
    onStartDeepScan,
    onOpenChartEditor,
    onSuggestChart,
    onTellStory,
    onSuggestWithAI,
    onCancelSuggestWithAI,
  } = props;

  const ideasCountLabel = chartRecsCount === 1 ? "1 idea" : `${chartRecsCount} ideas`;

  return (
    <div className={`flex flex-col border-b border-loom-border flex-shrink-0 ${isMobile && !suggestionsExpanded ? "gap-0 px-3 py-2" : "gap-2 px-2.5 py-2"}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-loom-text leading-tight">Ideas</p>
          <p className="text-2xs text-loom-muted/80 tabular-nums leading-snug mt-0.5">{ideasCountLabel}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isMobile && !suggestionsExpanded && (
            <>
              <button
                type="button"
                onClick={onStartDeepScan}
                disabled={columnStatsLength === 0 || !hasSampleRows}
                className="text-xs px-3 rounded-md border border-loom-border text-loom-text font-medium min-h-11 disabled:opacity-45"
                title="Swipe through more chart ideas — Keep or Skip"
                aria-label="Swipe through chart ideas"
              >
                ✦ Swipe ideas
              </button>
              <button
                type="button"
                onClick={onOpenChartEditor}
                className="text-xs px-3 rounded-md border border-loom-accent/50 bg-loom-accent/10 text-loom-accent font-medium min-h-11"
                title="Edit chart encoding"
                aria-label="Edit chart"
              >
                Edit
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggleExpanded}
            className={`
              loom-btn-ghost p-1.5 rounded border transition-colors min-h-11 min-w-11 md:min-h-9 md:min-w-9 flex items-center justify-center
              ${suggestionsExpanded
                ? "border-loom-accent bg-loom-accent/10 text-loom-accent"
                : "border-loom-border text-loom-muted hover:border-loom-accent hover:text-loom-accent hover:bg-loom-accent/10"}
            `}
            title={suggestionsExpanded ? "Back to chart" : "Browse all ideas"}
            aria-label={suggestionsExpanded ? "Back to chart" : "Browse all ideas"}
            aria-pressed={suggestionsExpanded}
          >
            {suggestionsExpanded ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" />
                <rect x="14" y="3" width="7" height="7" />
                <rect x="3" y="14" width="7" height="7" />
                <rect x="14" y="14" width="7" height="7" />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={onHideRail}
            className="loom-btn-ghost p-1.5 rounded border border-loom-border text-loom-muted hover:border-loom-accent hover:text-loom-accent hover:bg-loom-accent/10 transition-colors min-h-11 min-w-11 md:min-h-9 md:min-w-9 flex items-center justify-center"
            title="Hide ideas — more room for the chart"
            aria-label="Hide ideas"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
        </div>
      </div>

      {(!isMobile || suggestionsExpanded) && (
        <div
          className={`
            gap-1.5
            ${suggestionsExpanded ? "flex flex-wrap items-center" : "grid grid-cols-1"}
          `}
        >
          {(bestSuggestion || topSuggestionsCount > 0) && (
            <button
              type="button"
              onClick={onSuggestChart}
              className={`
                text-2xs py-1.5 px-2 rounded border border-loom-accent/45 bg-loom-accent/10 text-loom-accent
                hover:bg-loom-accent/20 transition-colors font-medium text-center
                ${suggestionsExpanded ? "shrink-0" : "w-full"}
              `}
              aria-label="Suggest next chart from ranked ideas"
              title={
                topSuggestionsCount > 1
                  ? `Cycle ${topSuggestionsCount} top picks (score and variety). First: ${topSuggestionsFirstTitle ?? ""}`
                  : `Apply top-scored idea: ${bestSuggestion?.title ?? ""}`
              }
            >
              Suggest chart
              {topSuggestionsCount > 1 ? (
                <span className="opacity-70 font-mono ml-1">{topSuggestionsCount}</span>
              ) : null}
            </button>
          )}
          <button
            type="button"
            onClick={onStartDeepScan}
            disabled={columnStatsLength === 0 || !hasSampleRows}
            className={`
              text-2xs py-1.5 px-2 rounded border border-loom-accent/40 bg-loom-accent/10 text-loom-accent
              hover:bg-loom-accent/20 transition-colors font-medium text-center
              disabled:opacity-45 disabled:cursor-not-allowed
              ${suggestionsExpanded ? "shrink-0" : "w-full"}
            `}
            aria-label="Deep scan chart ideas"
            title="Deep scan — swipe Keep or Skip to refine ideas"
          >
            Deep scan
          </button>
          <div
            className={`
              gap-1.5
              ${suggestionsExpanded ? "flex flex-wrap" : "grid grid-cols-2"}
            `}
          >
            <button
              type="button"
              onClick={() => void onTellStory()}
              disabled={!hasSampleRows || chartRecsCount === 0}
              className="text-2xs py-1.5 px-1.5 rounded border border-loom-border text-loom-muted hover:border-loom-accent hover:text-loom-accent transition-colors font-medium text-center disabled:opacity-45 disabled:cursor-not-allowed"
              aria-label="Build a multi-chart story"
              title="Build a dashboard story: trend, breakdown, distribution, relationship"
            >
              Tell a story
            </button>
            {isOllamaConfigured() && (
              <button
                type="button"
                onClick={() => (aiSuggesting ? onCancelSuggestWithAI?.() : void onSuggestWithAI())}
                disabled={!aiSuggesting && columnStatsLength === 0}
                className="text-2xs py-1.5 px-1.5 rounded border border-loom-border text-loom-muted hover:border-loom-accent hover:text-loom-text hover:bg-loom-accent/10 transition-colors font-medium text-center disabled:opacity-45 disabled:cursor-not-allowed"
                aria-label={aiSuggesting ? "Stop AI suggestion" : "Ask local AI for a chart idea"}
                title={aiSuggesting ? "Stop AI suggestion" : "Suggest a chart with local Ollama (ollama serve)"}
              >
                {aiSuggesting ? "Cancel" : "Ask AI"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export type SuggestionsRestoreTabProps = {
  isMobile: boolean;
  chartRecsCount: number;
  onShowRail: () => void;
  onOpenChartEditor: () => void;
};

export function SuggestionsRestoreTab(props: SuggestionsRestoreTabProps): ReactNode {
  const { isMobile, chartRecsCount, onShowRail, onOpenChartEditor } = props;
  return (
    <div className={isMobile ? "loom-ideas-restore order-2 flex w-full shrink-0 items-center border-t border-loom-border bg-loom-surface pr-20" : "contents"}>
      <button
        type="button"
        onClick={onShowRail}
        className={`
        loom-ideas-restore shrink-0 flex items-center justify-center gap-1 border-loom-border bg-loom-surface
        text-loom-muted hover:text-loom-accent hover:bg-loom-accent/10 transition-colors
        ${isMobile ? "flex-1 min-h-10 px-3 text-xs font-medium" : "w-9 border-r flex-col py-3 gap-2"}
      `}
        title="Show ideas"
        aria-label="Show ideas"
      >
        {isMobile ? (
          <>Ideas · {chartRecsCount}</>
        ) : (
          <>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M9 18l6-6-6-6" />
            </svg>
            <span className="text-2xs font-medium tracking-wide" style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}>
              Ideas
            </span>
          </>
        )}
      </button>
      {isMobile && (
        <button
          type="button"
          onClick={onOpenChartEditor}
          className="min-h-10 px-4 text-xs font-medium text-loom-accent border-l border-loom-border"
          title="Edit chart encoding"
          aria-label="Edit chart"
        >
          Edit chart
        </button>
      )}
    </div>
  );
}

export type SuggestionsEmptyRailProps = {
  suggestionsRailOpen: boolean;
  restoreTab: ReactNode;
  header: ReactNode;
};

export function SuggestionsEmptyRail({ suggestionsRailOpen, restoreTab, header }: SuggestionsEmptyRailProps): ReactNode {
  if (suggestionsRailOpen) {
    return (
      <div className="loom-ideas-rail hidden md:flex w-[220px] flex-shrink-0 border-r border-loom-border bg-loom-surface flex-col overflow-hidden">
        {header}
        <div className="flex-1 flex items-center justify-center p-4">
          <EmptyState compact variant="quiet" title="No ideas yet">
            Ideas need at least one numeric or date column. Try another dataset, or choose fields in Chart.
          </EmptyState>
        </div>
      </div>
    );
  }
  return <div className="hidden md:flex">{restoreTab}</div>;
}

export type SuggestionRailPanelProps = {
  suggestionsExpanded: boolean;
  mobileRail: boolean;
  chartRecs: ChartRecommendation[];
  sampleRows: QueryResult | null | undefined;
  columnStats: ColumnInfo[];
  activeChartId: string | undefined;
  loading?: boolean;
  header: ReactNode;
  onSelectRec: (rec: ChartRecommendation) => void;
};

export function SuggestionRailPanel(props: SuggestionRailPanelProps): ReactNode {
  const { suggestionsExpanded, mobileRail, chartRecs, sampleRows, columnStats, activeChartId, loading = false, header, onSelectRec } = props;
  const [family, setFamily] = useState<QuestionFamily>("all");
  const availableFamilies = QUESTION_FAMILIES.filter(
    (f) => f.id === "all" || chartRecs.some((r) => f.kinds?.has(r.kind)),
  );
  const activeFamily = availableFamilies.some((f) => f.id === family) ? family : "all";
  const activeDef = QUESTION_FAMILIES.find((f) => f.id === activeFamily);
  const visibleRecs = (activeDef?.kinds
    ? chartRecs.filter((r) => {
        if (!activeDef.kinds!.has(r.kind)) return false;
        if (activeFamily === "dual") return !!r.y2Field || r.comparePrevious || !!r.seriesNormalize;
        return true;
      })
    : chartRecs);

  return (
    <div
      className={`
          loom-ideas-rail bg-loom-surface overflow-hidden transition-[width,height] duration-200 ease-out
          ${suggestionsExpanded
          ? "order-1 w-full flex-1 flex flex-col min-h-0 border-b border-loom-border"
          : mobileRail
            ? "order-2 shrink-0 border-t border-loom-border flex flex-col max-h-[min(32%,11.5rem)] pb-[env(safe-area-inset-bottom,0px)]"
            : "w-[220px] flex-shrink-0 overflow-y-auto border-r border-loom-border"}
        `}
    >
      {header}
      {availableFamilies.length > 2 && (
        <div className="flex flex-wrap gap-1 px-2 py-1.5 border-b border-loom-border/60 shrink-0" role="group" aria-label="Filter ideas by question">
          {availableFamilies.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFamily(f.id)}
              aria-pressed={activeFamily === f.id}
              className={`text-2xs px-1.5 py-0.5 rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loom-accent/60 ${
                activeFamily === f.id
                  ? "border-loom-accent bg-loom-accent/15 text-loom-accent font-medium"
                  : "border-loom-border/70 text-loom-muted hover:text-loom-text hover:border-loom-accent/40"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      <div
        className={`
            loom-ideas-previews loom-stagger flex-1 min-h-0
            ${suggestionsExpanded
            ? "overflow-y-auto p-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-3 content-start"
            : mobileRail
              ? "overflow-x-auto overflow-y-hidden overscroll-x-contain flex flex-row gap-3 px-3 pt-1.5 pb-2.5 scrollbar-none snap-x snap-mandatory touch-pan-x"
              : "overflow-y-auto p-2 grid grid-cols-1 gap-2"}
          `}
      >
        {loading ? (
          <div className="col-span-full flex flex-col gap-2 py-2" aria-busy="true" aria-label="Loading chart ideas">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 rounded-md border border-loom-border/60 bg-loom-elevated/60 animate-pulse" />
            ))}
          </div>
        ) : visibleRecs.length === 0 ? (
          <div className="col-span-full py-4 px-2">
            <EmptyState compact variant="quiet" title="No matches">
              Try another question filter to see more chart ideas.
            </EmptyState>
          </div>
        ) : visibleRecs.map((rec) => {
          const isActive = activeChartId === rec.id;
          return (
            <div
              key={rec.id}
              className={`flex flex-col min-w-0 rounded-[var(--radius-md)] transition-colors ${mobileRail ? "snap-start shrink-0 w-[9.5rem]" : ""} ${isActive ? "bg-loom-accent/5 ring-1 ring-loom-accent/30 p-0.5 -m-0.5" : ""}`}
            >
              <ChartCard
                rec={rec}
                data={sampleRows ?? null}
                isActive={isActive}
                compact={mobileRail}
                micro={!mobileRail && !suggestionsExpanded}
                onClick={() => onSelectRec(rec)}
              />
              <p className="text-2xs leading-snug text-loom-label/85 line-clamp-2 mt-0.5 px-0.5" title={getDataBackedRecommendationReason(rec, sampleRows, columnStats)}>
                <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle ${isActive ? "bg-loom-accent" : "bg-loom-muted/50"}`} aria-hidden="true" />
                {getDataBackedRecommendationReason(rec, sampleRows, columnStats)}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
