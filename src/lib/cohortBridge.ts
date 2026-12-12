// =================================================================
// cohortBridge — Explorer ↔ Dive ↔ Monitor filter mapping
// =================================================================

import type { ChartTimeRange } from "./chartTime";
import type { DiveFilter, DiveOp } from "./dive";
import type { MetricFilter } from "./monitoring/types";

function pickColumn(name: string, columns: string[]): string | null {
  const q = name.trim().toLowerCase().replace(/\s+/g, "_");
  if (!q) return null;
  const exact = columns.find((c) => c.toLowerCase() === q);
  if (exact) return exact;
  const loose = columns.find((c) => c.toLowerCase().includes(q) || q.includes(c.toLowerCase()));
  return loose ?? null;
}

/** Parse Explorer header filter strings into Dive filters. */
export function explorerFiltersToDiveFilters(
  filters: Record<string, string>,
  columns: string[],
): DiveFilter[] {
  const out: DiveFilter[] = [];
  for (const [col, raw] of Object.entries(filters)) {
    const val = raw.trim();
    if (!val || !columns.includes(col)) continue;
    const opMatch = val.match(/^(>=|<=|!=|>|<|=)\s*(.+)$/);
    if (opMatch) {
      out.push({
        column: col,
        op: opMatch[1] as DiveOp,
        values: [opMatch[2]!.trim()],
      });
      continue;
    }
    if (val.startsWith("~") && val.length > 1) {
      out.push({ column: col, op: "~", values: [val.slice(1).trim()] });
      continue;
    }
    if (/^like\s+/i.test(val)) {
      out.push({ column: col, op: "like", values: [val.replace(/^like\s+/i, "").trim()] });
      continue;
    }
    if (/^(is\s+)?null$/i.test(val) || val === "—") {
      out.push({ column: col, op: "is null", values: [] });
      continue;
    }
    if (/^not\s*null$/i.test(val)) {
      out.push({ column: col, op: "not null", values: [] });
      continue;
    }
    if (val.startsWith("!") && val.length > 1) {
      out.push({ column: col, op: "!=", values: [val.slice(1).trim()] });
      continue;
    }
    out.push({ column: col, op: "contains", values: [val] });
  }
  return out;
}

export function metricFiltersToExplorerFilters(filters: MetricFilter[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!filters?.length) return out;
  for (const f of filters) {
    if (f.op === "contains") out[f.column] = f.value;
    else if (f.op === "like") out[f.column] = `like ${f.value}`;
    else if (f.op === "not-null") out[f.column] = "not null";
    else if (f.op === "is-null") out[f.column] = "is null";
    else out[f.column] = `${f.op} ${f.value}`;
  }
  return out;
}

export function lookbackMinutesToChartWindow(minutes: number | undefined): ChartTimeRange | null {
  if (minutes == null || minutes <= 0) return null;
  if (minutes <= 60) return "1h";
  if (minutes <= 360) return "6h";
  if (minutes <= 1440) return "24h";
  if (minutes <= 10_080) return "7d";
  if (minutes <= 43_200) return "30d";
  if (minutes <= 129_600) return "90d";
  return "1y";
}

export function parseVernacularTableFilter(
  raw: string,
  columns: string[],
): Record<string, string> | null {
  const q = raw.trim();
  const colNames = columns;
  const where =
    q.match(/\b(?:where|only|filter)\s+([a-zA-Z_][\w\s]*?)\s+(?:is|=|equals?|contains?)\s+(.+)$/i) ??
    q.match(/\b(?:where|only)\s+([a-zA-Z_][\w\s]*?)\s+(>=|<=|!=|>|<)\s*(.+)$/i);
  if (!where) return null;
  const col = pickColumn(where[1]!, colNames);
  if (!col) return null;
  const val = (where[3] ?? where[2] ?? "").trim();
  if (!val) return null;
  if (where[2] && [">", ">=", "<", "<=", "!=", "="].includes(where[2])) {
    return { [col]: `${where[2]} ${where[3]!.trim()}` };
  }
  return { [col]: val };
}

export function parseVernacularTimeWindow(raw: string): ChartTimeRange | null {
  const q = raw.toLowerCase();
  if (/\b(last|past|since)\s+(hour|1h|60\s*min)\b/.test(q) || /\b24h\b/.test(q) && /\b(last|past|since)\b/.test(q)) return "24h";
  if (/\b(last|past|since)\s+(day|24\s*hours?)\b/.test(q)) return "24h";
  if (/\b(last|past|since)\s+(week|7\s*days?)\b/.test(q) || /\b7d\b/.test(q)) return "7d";
  if (/\b(last|past|since)\s+(month|30\s*days?)\b/.test(q) || /\b30d\b/.test(q)) return "30d";
  if (/\b(last|past|since)\s+(quarter|90\s*days?)\b/.test(q)) return "90d";
  if (/\b(last|past|since)\s+year\b/.test(q)) return "1y";
  return null;
}