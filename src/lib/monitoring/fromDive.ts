// =================================================================
// Loom — Monitor ← Dive handoff
// =================================================================
// Converts a Dive query into a MonitorDraft while faithfully preserving
// Dive's own aggregate (incl. p50 -> median, p95 -> p95, distinct -> distinct),
// relative time window, and compatible filters. Warns explicitly when
// derived columns, multi-value OR filters, percentiles beyond p95, or
// group-by slices cannot be expressed as a single monitor rule.
// =================================================================

import type { DiveAgg, DiveFilter, DiveQuery } from "../dive";
import { metricLabel } from "../dive";
import type { ChartLink } from "../chartLink";
import { encodeChartLink } from "../chartLink";
import { SOURCE_BY_KIND, sourceKindFromPath, type SourceKind } from "../sourceRegistry";
import type { MonitorDraft } from "./templates";
import type { MetricFilter, MonitorAgg } from "./types";

const DIVE_WINDOW_MIN: Record<string, number> = {
  "15m": 15,
  "1h": 60,
  "6h": 360,
  "24h": 1440,
  "7d": 10_080,
  "30d": 43_200,
  "90d": 129_600,
  "1y": 525_600,
};

const DAILY_GRAINS = new Set(["day", "month", "year", "snapshot"]);

const FILTER_OP_MAP: Partial<Record<DiveFilter["op"], MetricFilter["op"]>> = {
  "=": "=",
  "!=": "!=",
  ">": ">",
  ">=": ">=",
  "<": "<",
  "<=": "<=",
  contains: "contains",
  like: "like",
  "is null": "is-null",
  "not null": "not-null",
};

function mapDiveAgg(agg: DiveAgg, warnings: string[]): MonitorAgg {
  switch (agg) {
    case "count":
      return "count";
    case "distinct":
      return "distinct";
    case "sum":
      return "sum";
    case "avg":
      return "avg";
    case "min":
      return "min";
    case "max":
      return "max";
    case "p50":
      return "median";
    case "p95":
      return "p95";
    default:
      warnings.push(`Monitor does not support ${agg} directly — using average instead`);
      return "avg";
  }
}

export type DiveMonitorResult =
  | { draft: MonitorDraft; warnings: string[] }
  | { error: string };

/** Build a MonitorDraft from the active Dive query and feed path. */
export function monitorDraftFromDive(
  query: DiveQuery,
  filePath: string | null | undefined,
  link: ChartLink | null,
  title?: string,
): DiveMonitorResult {
  const kind: SourceKind | null = sourceKindFromPath(filePath);
  if (!kind) {
    return { error: "Monitors watch live feeds. Open a live feed from the Data library to watch its Dive metric." };
  }
  const metrics = query.metrics ?? [];
  if (!metrics.length) {
    return { error: "Add a metric in Dive before creating a monitor." };
  }

  const def = SOURCE_BY_KIND[kind];
  const metric = metrics[query.orderBy ?? 0] ?? metrics[0]!;
  const warnings: string[] = [];

  const agg = mapDiveAgg(metric.agg, warnings);
  const column = agg === "count" ? undefined : metric.column ?? undefined;
  if (column && !def.columns.includes(column)) {
    return { error: `“${column}” is a derived field; monitors need a column straight from the feed` };
  }

  const typeOf = (c?: string | null) => (c ? def.types[def.columns.indexOf(c)] : undefined);
  const isTime = (c?: string | null) => typeOf(c) === "TIMESTAMP" || typeOf(c) === "DATE";
  const timeColumn =
    [query.timeColumn].find((c) => isTime(c)) ??
    def.columns.find((c) => isTime(c)) ??
    undefined;

  const lookbackMinutes =
    query.range && query.range !== "all" && query.range !== "custom"
      ? DIVE_WINDOW_MIN[query.range]
      : timeColumn
        ? DAILY_GRAINS.has(def.grain)
          ? 1440 * 2
          : 60
        : undefined;

  if (query.range === "custom") {
    warnings.push("Custom Dive time range was not copied — adjust the lookback window in Monitor");
  }
  if (query.groupBy.length > 0) {
    warnings.push(`Group-by (${query.groupBy.join(", ")}) isn’t monitored per slice — watching the combined feed`);
  }
  if ((query.derived?.length ?? 0) > 0) {
    warnings.push("Derived columns aren’t carried into Monitor");
  }

  const filters: MetricFilter[] = [];
  for (const f of query.filters) {
    if (!def.columns.includes(f.column)) {
      warnings.push(`Filter on “${f.column}” was skipped (not a feed column)`);
      continue;
    }
    const mappedOp = FILTER_OP_MAP[f.op];
    if (!mappedOp) {
      warnings.push(`Filter operator “${f.op}” on “${f.column}” isn’t supported in Monitor`);
      continue;
    }
    if (mappedOp === "is-null" || mappedOp === "not-null") {
      filters.push({ column: f.column, op: mappedOp, value: "" });
      continue;
    }
    const vals = (f.values ?? []).filter((v) => v !== "");
    if (vals.length === 0) continue;
    if (vals.length > 1) {
      if (mappedOp === "!=") {
        for (const v of vals) filters.push({ column: f.column, op: "!=", value: v });
      } else {
        warnings.push(`Filter on “${f.column}” had ${vals.length} values — Monitor kept “${vals[0]}”`);
        filters.push({ column: f.column, op: mappedOp, value: vals[0]! });
      }
      continue;
    }
    filters.push({ column: f.column, op: mappedOp, value: vals[0]! });
  }

  const baseName = (title || `Dive · ${metricLabel(metric)}`).slice(0, 80);
  const aggLabel = agg === "avg" ? "average" : agg;
  const lookbackText = lookbackMinutes
    ? ` over the last ${lookbackMinutes >= 1440 ? `${Math.round(lookbackMinutes / 1440)} days` : `${lookbackMinutes} min`}`
    : "";

  return {
    draft: {
      name: baseName,
      decision: "",
      rationale: `From Dive “${baseName}”: ${aggLabel} of ${column ?? "rows"}${filters.length ? ` (${filters.length} filter${filters.length === 1 ? "" : "s"})` : ""}${lookbackText}.`,
      metric: {
        source: kind,
        agg,
        column,
        ...(filters.length ? { filters } : {}),
        timeColumn,
        lookbackMinutes,
        unit: column ? def.units?.[column] : undefined,
      },
      rule: {
        kind: "anomaly",
        sensitivity: 3.5,
        window: 30,
        seasonal: DAILY_GRAINS.has(def.grain) ? "none" : "hour",
      },
      confirmChecks: 1,
      severity: "warning",
      schedule: {
        kind: "interval",
        minutes: Math.max(15, Math.round((def.pollMs || 3_600_000) / 60_000)),
      },
      notify: { inApp: true, system: true, cooldownMinutes: 120 },
      expected: [],
      chart: link ? { link: encodeChartLink(link), title: baseName } : undefined,
      enabled: true,
    },
    warnings,
  };
}
