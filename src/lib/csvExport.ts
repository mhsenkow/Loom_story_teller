// =================================================================
// Loom — CSV export from table/query results
// =================================================================
// Converts QueryResult to CSV string and triggers browser download.
// =================================================================

import type { QueryResult } from "./store";
import { downloadBlob } from "./download";

/**
 * Escape a CSV cell and neutralize spreadsheet formula injection.
 * Finite numbers are written as-is; strings starting with `=`, `+`, `-`, `@`,
 * tab, or CR are prefixed with `'` so Excel/Sheets won't execute them.
 */
export function escapeCsvCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "";
  // Numbers (finite or not) are never user-authored formulas — don't prefix
  // `-Infinity` with `'` the way a `-…` string would be.
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** UTF-8 default; Excel adds BOM and CRLF line endings for spreadsheet tools. */
export type CsvExportProfile = "utf8" | "excel";
export type DataExportFormat = "csv" | "excel-csv" | "json" | "ndjson";

export function queryResultToCsv(result: QueryResult, profile: CsvExportProfile = "utf8"): string {
  const { columns, rows } = result;
  const header = columns.map(escapeCsvCell).join(",");
  const lineEnd = profile === "excel" ? "\r\n" : "\n";
  const body = rows
    .map((row) => columns.map((_, i) => escapeCsvCell(row[i] ?? null)).join(","))
    .join(lineEnd);
  const csv = `${header}${lineEnd}${body}`;
  return profile === "excel" ? `\uFEFF${csv}` : csv;
}

function rowToRecord(columns: string[], row: (string | number | boolean | null)[]): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (let i = 0; i < columns.length; i++) {
    out[columns[i]!] = row[i] ?? null;
  }
  return out;
}

export function queryResultToJson(result: QueryResult): string {
  const records = result.rows.map((row) => rowToRecord(result.columns, row));
  return JSON.stringify(records, null, 2);
}

export function queryResultToNdjson(result: QueryResult): string {
  return result.rows.map((row) => JSON.stringify(rowToRecord(result.columns, row))).join("\n");
}

export async function exportQueryResult(result: QueryResult, baseName: string, format: DataExportFormat): Promise<void> {
  if (format === "csv") {
    await downloadCsv(queryResultToCsv(result, "utf8"), baseName);
    return;
  }
  if (format === "excel-csv") {
    await downloadCsv(queryResultToCsv(result, "excel"), baseName);
    return;
  }
  if (format === "json") {
    const blob = new Blob([queryResultToJson(result)], { type: "application/json;charset=utf-8" });
    await downloadBlob(blob, baseName.endsWith(".json") ? baseName : `${baseName}.json`);
    return;
  }
  const blob = new Blob([queryResultToNdjson(result)], { type: "application/x-ndjson;charset=utf-8" });
  await downloadBlob(blob, baseName.endsWith(".ndjson") ? baseName : `${baseName}.ndjson`);
}

import { downloadCsv } from "./download";
export { downloadCsv };
