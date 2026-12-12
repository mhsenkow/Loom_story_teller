// =================================================================
// Explorer table helpers — formatting, filters, column order
// =================================================================

import { formatUnitValue } from "./chartAxes";
import { chartNumber } from "./chartNumbers";
import type { ColumnInfo } from "./queryTypes";
import { isDateColumn, formatDateCell } from "./dateFormat";

/** Unified empty/null cell glyph in Explorer. */
export const EXPLORER_EMPTY_GLYPH = "—";

type Cell = string | number | boolean | null;

export function applyVisibleColumnOrder(
  allColumns: string[],
  visibleColumns: string[] | null,
  columnOrder: string[] | null,
): string[] {
  const list =
    visibleColumns != null && visibleColumns.length > 0
      ? allColumns.filter((c) => visibleColumns.includes(c))
      : [...allColumns];
  if (columnOrder != null && columnOrder.length > 0) {
    const order = new Map(columnOrder.map((c, i) => [c, i]));
    list.sort((a, b) => (order.get(a) ?? 9999) - (order.get(b) ?? 9999));
  }
  return list;
}

/** Human-readable numeric cell text (small decimals and large integers). */
export function formatExplorerNumber(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  if (v !== 0 && Math.abs(v) < 1) {
    return new Intl.NumberFormat("en", { maximumSignificantDigits: 6 }).format(v);
  }
  return new Intl.NumberFormat("en", { maximumFractionDigits: 3 }).format(v);
}

/** Whether to skip thousands grouping (years, ids). */
export function explorerNumberUsesGrouping(columnName: string, v: number, isIntegerColumn: boolean): boolean {
  const n = columnName.toLowerCase();
  if (/^(year|yr|fips|geoid|zip|postal|sku|isbn|ssn|uuid|code)$/.test(n)) return false;
  if (n.endsWith("_id") || n === "id") return false;
  if (isIntegerColumn && Number.isInteger(v) && Math.abs(v) >= 1000 && Math.abs(v) <= 9999 && /year/.test(n)) return false;
  return true;
}

export function formatExplorerColumnNumber(
  columnName: string,
  v: number,
  isIntegerColumn: boolean,
  stat?: Pick<ColumnInfo, "unit" | "displayFormat">,
): string {
  if (stat?.displayFormat === "year" || stat?.unit?.toLowerCase() === "year") {
    if (Number.isInteger(v) && v >= 1000 && v <= 2999) return String(v);
  }
  if (stat?.displayFormat === "percent" || stat?.unit === "%") {
    return formatUnitValue(v, { unit: "%" });
  }
  if (stat?.displayFormat === "currency" || stat?.unit === "USD" || stat?.unit === "EUR" || stat?.unit === "GBP") {
    return formatUnitValue(v, { unit: stat.unit ?? "USD" });
  }
  if (stat?.displayFormat === "integer") {
    return Number.isInteger(v) ? String(v) : formatExplorerNumber(v);
  }
  if (stat?.unit) return formatUnitValue(v, { unit: stat.unit });
  if (!explorerNumberUsesGrouping(columnName, v, isIntegerColumn)) {
    if (Number.isInteger(v)) return String(v);
    return formatExplorerNumber(v);
  }
  return formatExplorerNumber(v);
}

export function formatExplorerCellValue(
  columnName: string,
  cell: string | number | boolean | null,
  stat: ColumnInfo | undefined,
  isIntegerColumn: boolean,
): string {
  if (cell == null || cell === "") return EXPLORER_EMPTY_GLYPH;
  if (stat && isDateColumn(stat.data_type)) return formatDateCell(cell, stat.data_type);
  const num = typeof cell === "number" ? cell : Number(cell);
  if (typeof cell === "number" || (cell !== "" && !Number.isNaN(num))) {
    return formatExplorerColumnNumber(columnName, num, isIntegerColumn, stat);
  }
  return String(cell);
}

export type ExplorerNumericFilter =
  | { kind: "eq"; value: number }
  | { kind: "neq"; value: number }
  | { kind: "cmp"; op: ">" | ">=" | "<" | "<="; value: number }
  | { kind: "range"; min: number | null; max: number | null };

/** Parse numeric column filter text (=, !=, >, >=, <, <=, a..b, a-b); null → substring fallback. */
export function parseExplorerNumericFilter(filterVal: string): ExplorerNumericFilter | null {
  const f = filterVal.trim();
  if (!f) return null;

  const cmp = f.match(/^(>=|<=|>|<|!=|=)\s*(-?\d+(?:\.\d+)?)$/);
  if (cmp) {
    const op = cmp[1]!;
    const value = Number(cmp[2]);
    if (op === "=") return { kind: "eq", value };
    if (op === "!=") return { kind: "neq", value };
    return { kind: "cmp", op: op as ">" | ">=" | "<" | "<=", value };
  }

  const rangeSep = f.match(/^(-?\d+(?:\.\d+)?)\s*(?:\.\.|–|—|to)\s*(-?\d+(?:\.\d+)?)$/i);
  if (rangeSep) {
    return { kind: "range", min: Number(rangeSep[1]), max: Number(rangeSep[2]) };
  }

  if (/^-?\d+(?:\.\d+)?$/.test(f)) {
    return { kind: "eq", value: Number(f) };
  }

  const hyphen = f.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/);
  if (hyphen) {
    return { kind: "range", min: Number(hyphen[1]), max: Number(hyphen[2]) };
  }

  return null;
}

export function cellMatchesExplorerNumericFilter(cell: Cell, parsed: ExplorerNumericFilter): boolean {
  const v = chartNumber(cell);
  if (Number.isNaN(v)) return false;
  if (parsed.kind === "eq") return v === parsed.value;
  if (parsed.kind === "neq") return v !== parsed.value;
  if (parsed.kind === "cmp") {
    if (parsed.op === ">") return v > parsed.value;
    if (parsed.op === ">=") return v >= parsed.value;
    if (parsed.op === "<") return v < parsed.value;
    return v <= parsed.value;
  }
  if (parsed.min != null && !Number.isNaN(parsed.min) && v < parsed.min) return false;
  if (parsed.max != null && !Number.isNaN(parsed.max) && v > parsed.max) return false;
  return true;
}

export function numericMinMaxForColumn(
  rows: (string | number | boolean | null)[][],
  columnName: string,
  allColumns: string[],
): { min: number; max: number; values: number[] } | null {
  const rawIdx = allColumns.indexOf(columnName);
  if (rawIdx < 0) return null;
  const values: number[] = [];
  for (const row of rows) {
    const n = chartNumber(row[rawIdx]);
    if (!Number.isNaN(n)) values.push(n);
  }
  if (values.length === 0) return null;
  return { min: Math.min(...values), max: Math.max(...values), values };
}

/** Tab-separated values for a row, using visible column order (matches Export view). */
export function explorerVisibleRowCopyText(
  row: Cell[],
  visibleColumns: string[],
  allColumns: string[],
): string {
  return visibleColumns
    .map((c) => {
      const idx = allColumns.indexOf(c);
      const val = idx >= 0 ? row[idx] : null;
      return val === null || val === undefined ? "" : String(val);
    })
    .join("\t");
}

/** Stable row key for selection across live sample refreshes. */
export function explorerRowIdentityKey(columns: string[], row: Cell[], maxFields = 4): string {
  const parts: string[] = [];
  for (let i = 0; i < Math.min(columns.length, maxFields); i++) {
    parts.push(`${columns[i]}=${String(row[i] ?? "")}`);
  }
  return parts.join("\u0001");
}

export function remapSelectedRowIndices(
  prevColumns: string[],
  prevRows: Cell[][],
  selectedIndices: number[],
  nextColumns: string[],
  nextRows: Cell[][],
): number[] {
  if (!selectedIndices.length) return selectedIndices;
  const keys = new Set(
    selectedIndices
      .filter((i) => i >= 0 && i < prevRows.length)
      .map((i) => explorerRowIdentityKey(prevColumns, prevRows[i]!)),
  );
  const out: number[] = [];
  nextRows.forEach((row, i) => {
    if (keys.has(explorerRowIdentityKey(nextColumns, row))) out.push(i);
  });
  return out;
}
