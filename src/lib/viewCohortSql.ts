// Approximate DuckDB SQL for the active Explorer / Chart cohort (filters, sort, time).

import { CHART_TIME_RANGES, parseCustomTimeRange, type ChartTimeRange } from "./chartTime";
import { sqlIdent } from "./dive";
import type { ColumnInfo } from "./queryTypes";
import { QUERY_RESULT_ROW_CAP } from "./queryLimits";
import { parseExplorerNumericFilter } from "./tableExplorer";

const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;

/** Case-insensitive substring match with `%` / `_` / `\` taken literally (Explorer filters are plain text). */
function containsSql(id: string, term: string): string {
  const esc = term.replace(/[\\%_]/g, (c) => `\\${c}`);
  return `CAST(${id} AS VARCHAR) ILIKE ${quote(`%${esc}%`)} ESCAPE '\\'`;
}

function filterToSql(col: string, raw: string, stat?: ColumnInfo): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const id = sqlIdent(col);
  const low = trimmed.toLowerCase();
  // Mirrors explorerViewRows: blank strings count as empty too.
  if (low === "null" || low === "is null") return `(${id} IS NULL OR CAST(${id} AS VARCHAR) = '')`;
  if (low === "not null" || low === "is not null" || low === "!null") {
    return `(${id} IS NOT NULL AND CAST(${id} AS VARCHAR) <> '')`;
  }
  const isNum = !!stat && /INT|FLOAT|DOUBLE|DECIMAL|REAL/i.test(stat.data_type);
  // Explorer only reads "> 5" / "1..9" as numbers on numeric columns; text columns substring-match.
  const parsed = isNum ? parseExplorerNumericFilter(trimmed) : null;
  if (parsed) {
    if (parsed.kind === "eq") return `${id} = ${parsed.value}`;
    if (parsed.kind === "neq") return `${id} <> ${parsed.value}`;
    if (parsed.kind === "cmp") return `${id} ${parsed.op} ${parsed.value}`;
    const parts: string[] = [];
    if (parsed.min != null && !Number.isNaN(parsed.min)) parts.push(`${id} >= ${parsed.min}`);
    if (parsed.max != null && !Number.isNaN(parsed.max)) parts.push(`${id} <= ${parsed.max}`);
    return parts.length ? parts.join(" AND ") : null;
  }
  if (trimmed.startsWith("!") && trimmed.length > 1) {
    // Explorer drops rows whose text contains the term; empty cells stay.
    const excl = trimmed.slice(1).trim();
    if (!excl) return null;
    return `(${id} IS NULL OR NOT (${containsSql(id, excl)}))`;
  }
  if (trimmed.includes(",")) {
    const terms = trimmed.split(",").map((t) => t.trim()).filter(Boolean);
    if (terms.length > 1) return `(${terms.map((t) => containsSql(id, t)).join(" OR ")})`;
  }
  return containsSql(id, trimmed);
}

function timeWindowSql(field: string, range: ChartTimeRange): string | null {
  if (range === "all") return null;
  const custom = parseCustomTimeRange(range);
  if (custom) {
    const id = sqlIdent(field);
    return `${id} >= TIMESTAMP '${custom.start} 00:00:00' AND ${id} <= TIMESTAMP '${custom.end} 23:59:59'`;
  }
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
  const table = sqlIdent(input.table);
  let sql = `SELECT *\nFROM ${table}`;
  if (where.length) sql += `\nWHERE\n  ${where.join("\n  AND ")}`;
  if (input.tableSortColumn && input.tableSortDir) {
    sql += `\nORDER BY ${sqlIdent(input.tableSortColumn)} ${input.tableSortDir === "desc" ? "DESC" : "ASC"}`;
  }
  const rawLimit = Number(input.limit ?? QUERY_RESULT_ROW_CAP);
  const limit = Number.isFinite(rawLimit) ? Math.min(QUERY_RESULT_ROW_CAP, Math.max(1, Math.floor(rawLimit))) : QUERY_RESULT_ROW_CAP;
  sql += `\nLIMIT ${limit}`;
  if (input.brushedRowCount && input.brushedRowCount > 0) {
    sql = `-- Brush: ${input.brushedRowCount.toLocaleString()} rows in Explorer (add row filters manually if needed)\n${sql}`;
  }
  return sql;
}