// Approximate DuckDB SQL for the active Explorer / Chart cohort (filters, sort, time).

import { CHART_TIME_RANGES, type ChartTimeRange } from "./chartTime";
import { sqlIdent } from "./dive";
import type { ColumnInfo } from "./queryTypes";
import { parseExplorerNumericFilter } from "./tableExplorer";

const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;

function filterToSql(col: string, raw: string, stat?: ColumnInfo): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const id = sqlIdent(col);
  if (trimmed.toLowerCase() === "null") return `${id} IS NULL`;
  if (trimmed.toLowerCase() === "not null") return `${id} IS NOT NULL`;
  const parsed = parseExplorerNumericFilter(trimmed);
  if (parsed) {
    if (parsed.kind === "eq") return `${id} = ${parsed.value}`;
    if (parsed.kind === "neq") return `${id} <> ${parsed.value}`;
    if (parsed.kind === "cmp") return `${id} ${parsed.op} ${parsed.value}`;
    const parts: string[] = [];
    if (parsed.min != null && !Number.isNaN(parsed.min)) parts.push(`${id} >= ${parsed.min}`);
    if (parsed.max != null && !Number.isNaN(parsed.max)) parts.push(`${id} <= ${parsed.max}`);
    return parts.length ? parts.join(" AND ") : null;
  }
  const isNum = stat && /INT|FLOAT|DOUBLE|DECIMAL|REAL/i.test(stat.data_type);
  if (isNum && /^-?\d/.test(trimmed)) return `CAST(${id} AS VARCHAR) LIKE ${quote(`%${trimmed}%`)}`;
  if (trimmed.startsWith("!")) return `${id} <> ${quote(trimmed.slice(1).trim())}`;
  return `CAST(${id} AS VARCHAR) ILIKE ${quote(`%${trimmed}%`)}`;
}

function timeWindowSql(field: string, range: ChartTimeRange): string | null {
  if (range === "all") return null;
  const spec = CHART_TIME_RANGES.find((r) => r.value === range);
  if (!spec || !Number.isFinite(spec.ms)) return null;
  const id = sqlIdent(field);
  const secs = Math.max(1, Math.round(spec.ms / 1000));
  if (secs % 86_400 === 0) {
    const days = secs / 86_400;
    return `${id} >= now() - INTERVAL '${days} day${days === 1 ? "" : "s"}'`;
  }
  if (secs % 3600 === 0) {
    const hrs = secs / 3600;
    return `${id} >= now() - INTERVAL '${hrs} hour${hrs === 1 ? "" : "s"}'`;
  }
  return `${id} >= now() - INTERVAL '${secs} seconds'`;
}

export interface ViewCohortSqlInput {
  table: string;
  columnStats: ColumnInfo[];
  tableColumnFilters?: Record<string, string>;
  tableSortColumn?: string | null;
  tableSortDir?: "asc" | "desc" | null;
  viewTimeField?: string | null;
  viewTimeWindow?: ChartTimeRange | string | null;
  /** Row brush — noted in SQL when present (not always expressible). */
  brushedRowCount?: number;
  limit?: number;
}

/** Build SELECT SQL mirroring the in-memory cohort when possible (desktop loom_active / stream tables). */
export function buildViewCohortSql(input: ViewCohortSqlInput): string {
  const statMap = new Map(input.columnStats.map((c) => [c.name, c]));
  const where: string[] = [];
  for (const [col, val] of Object.entries(input.tableColumnFilters ?? {})) {
    if (!statMap.has(col)) continue;
    const clause = filterToSql(col, val, statMap.get(col));
    if (clause) where.push(clause);
  }
  if (input.viewTimeField && input.viewTimeWindow && input.viewTimeWindow !== "all") {
    const tw = timeWindowSql(input.viewTimeField, input.viewTimeWindow as ChartTimeRange);
    if (tw) where.push(tw);
  }
  const table = /^[a-z_][a-z0-9_]*$/i.test(input.table) ? input.table : sqlIdent(input.table);
  let sql = `SELECT *\nFROM ${table}`;
  if (where.length) sql += `\nWHERE\n  ${where.join("\n  AND ")}`;
  if (input.tableSortColumn && input.tableSortDir) {
    sql += `\nORDER BY ${sqlIdent(input.tableSortColumn)} ${input.tableSortDir === "desc" ? "DESC" : "ASC"}`;
  }
  const limit = input.limit ?? 10_000;
  sql += `\nLIMIT ${limit}`;
  if (input.brushedRowCount && input.brushedRowCount > 0) {
    sql = `-- Brush: ${input.brushedRowCount.toLocaleString()} rows in Explorer (add row filters manually if needed)\n${sql}`;
  }
  return sql;
}