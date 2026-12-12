// =================================================================
// Gantt timeline extras for poll feeds with explicit start/end times.
// Parent: wire into recommendSourceStory curated lists (src/lib/recs/sourceStory.ts).
// =================================================================

import type { ChartTimeRange } from "../../chartTime";
import type { ChartKind, ChartRecommendation, YAggregateOption } from "../types";

/** Same callable shape as `mk` inside recommendSourceStory — pass it through to add ids/spec. */
export type SourceStoryMk = (
  k: ChartKind,
  title: string,
  subtitle: string,
  score: number,
  xField: string,
  yField: string | null,
  colorField: string | null,
  yAgg?: YAggregateOption | null,
  sizeField?: string | null,
  extraEnc?: {
    zField?: string | null;
    timeField?: string | null;
    trailId?: string | null;
    rowField?: string | null;
    topN?: number | null;
    y2Field?: string | null;
    comparePrevious?: boolean | null;
    barStackMode?: "grouped" | "stacked" | "percent" | null;
    rollingWindow?: 7 | 30 | null;
    yScale?: "linear" | "log" | "symlog" | null;
    seriesNormalize?: "index100" | "zscore" | null;
    residualOverlay?: boolean | null;
    anomalyHighlight?: boolean | null;
    bumpMode?: "rank" | "delta" | null;
    pyramidScaleMode?: "auto" | "shared" | "independent" | null;
    deltaDisplay?: "off" | "diff" | "pct" | null;
    timeWindowField?: string | null;
    timeWindow?: ChartTimeRange | null;
    analysisPreset?: ChartRecommendation["analysisPreset"];
  },
) => ChartRecommendation;

/** Curated encoding recipe before mk() supplies id and spec. */
export type IntervalGanttRecipe = {
  kind: "gantt";
  title: string;
  subtitle: string;
  score: number;
  xField: string;
  yField: string;
  colorField: string | null;
  sizeField: string;
  yAggregate?: YAggregateOption | null;
};

export const GDACS_GANTT_RECIPES: IntervalGanttRecipe[] = [
  {
    kind: "gantt",
    title: "Disaster windows by type",
    subtitle: "Each bar from alert start through expected end",
    score: 92,
    xField: "event_type",
    yField: "start_ts",
    colorField: "alert_level",
    sizeField: "end_ts",
  },
  {
    kind: "gantt",
    title: "Active span by country",
    subtitle: "Where disasters overlap in time",
    score: 89,
    xField: "country",
    yField: "start_ts",
    colorField: "event_type",
    sizeField: "end_ts",
  },
];

export const NWS_GANTT_RECIPES: IntervalGanttRecipe[] = [
  {
    kind: "gantt",
    title: "Alerts on a timeline",
    subtitle: "Effective through expiration by event type",
    score: 91,
    xField: "event",
    yField: "effective",
    colorField: "severity",
    sizeField: "expires",
  },
  {
    kind: "gantt",
    title: "Severity timelines",
    subtitle: "How long each severity band stays active",
    score: 88,
    xField: "severity",
    yField: "effective",
    colorField: "urgency",
    sizeField: "expires",
  },
];

export const FEMA_GANTT_RECIPES: IntervalGanttRecipe[] = [
  {
    kind: "gantt",
    title: "Incident to declaration",
    subtitle: "From incident begin through FEMA declaration date",
    score: 90,
    xField: "incident_type",
    yField: "incident_begin",
    colorField: "declaration_type",
    sizeField: "declaration_date",
  },
  {
    kind: "gantt",
    title: "State disaster spans",
    subtitle: "Per-state window from incident start to declaration",
    score: 87,
    xField: "state",
    yField: "incident_begin",
    colorField: "incident_type",
    sizeField: "declaration_date",
  },
];

const FEMA_INTERVAL_COLUMNS = ["incident_begin", "declaration_date"] as const;

function recipesToExtras(mk: SourceStoryMk, recipes: IntervalGanttRecipe[]): ChartRecommendation[] {
  return recipes.map((r) =>
    mk(
      r.kind,
      r.title,
      r.subtitle,
      r.score,
      r.xField,
      r.yField,
      r.colorField,
      r.yAggregate ?? null,
      r.sizeField,
    ),
  );
}

export function gdacsGanttExtras(mk: SourceStoryMk): ChartRecommendation[] {
  return recipesToExtras(mk, GDACS_GANTT_RECIPES);
}

export function nwsGanttExtras(mk: SourceStoryMk): ChartRecommendation[] {
  return recipesToExtras(mk, NWS_GANTT_RECIPES);
}

/** Returns gantt extras only when both interval timestamp columns exist on the feed. */
export function femaGanttExtras(mk: SourceStoryMk, colNames: ReadonlySet<string>): ChartRecommendation[] {
  if (!FEMA_INTERVAL_COLUMNS.every((c) => colNames.has(c))) return [];
  return recipesToExtras(mk, FEMA_GANTT_RECIPES);
}