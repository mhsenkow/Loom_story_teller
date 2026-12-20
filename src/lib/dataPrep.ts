// =================================================================
// dataPrep — pure inline column cleanup & replayable prep recipes
// =================================================================

import { applyDerivedColumns } from "./diveExpr";
import { statsFromData } from "./mock-data";
import type { ColumnInfo, QueryResult } from "./queryTypes";

export type PrepCastType = "VARCHAR" | "DOUBLE" | "INTEGER" | "BOOLEAN" | "TIMESTAMP";

export type PrepStep =
  | { kind: "rename"; from: string; to: string }
  | { kind: "cast"; column: string; toType: PrepCastType }
  | { kind: "drop"; column: string }
  | { kind: "fillNull"; column: string; value: string }
  | { kind: "dedupe" }
  | { kind: "calc"; name: string; expr: string };

type Cell = string | number | boolean | null;

const MAX_PREP_STEPS = 30;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Infer a DuckDB-compatible column type from evaluated cell values. */
export function inferColumnType(values: Cell[]): string {
  let sawAny = false;
  let allBool = true;
  let allInt = true;
  let allNum = true;
  let allDate = true;

  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    sawAny = true;
    if (typeof v === "boolean") {
      allInt = false;
      allNum = false;
      allDate = false;
    } else if (typeof v === "number") {
      allBool = false;
      allDate = false;
      if (!Number.isFinite(v)) {
        allInt = false;
        allNum = false;
      } else if (!Number.isInteger(v)) {
        allInt = false;
      }
    } else {
      const s = String(v).trim();
      if (!s) continue;
      allBool = false;
      allInt = false;
      allNum = false;
      if (!ISO_DATE_RE.test(s)) allDate = false;
    }
  }

  if (!sawAny) return "VARCHAR";
  if (allBool) return "BOOLEAN";
  if (allInt) return "INTEGER";
  if (allNum) return "DOUBLE";
  if (allDate) return "TIMESTAMP";
  return "VARCHAR";
}

function castCell(v: Cell, toType: PrepCastType): Cell {
  if (v === null || v === undefined || v === "") return null;
  if (toType === "VARCHAR") return String(v);
  if (toType === "BOOLEAN") {
    if (typeof v === "boolean") return v;
    const s = String(v).trim().toLowerCase();
    if (s === "true" || s === "1" || s === "yes") return true;
    if (s === "false" || s === "0" || s === "no") return false;
    return null;
  }
  if (toType === "INTEGER" || toType === "DOUBLE") {
    const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
    if (!Number.isFinite(n)) return null;
    return toType === "INTEGER" ? Math.trunc(n) : n;
  }
  if (toType === "TIMESTAMP") {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return v;
}

/** Replay a sequence of prep steps cleanly over a sample table. */
export function applyPrepSteps(
  sample: QueryResult,
  steps: PrepStep[],
  existingUnits?: Record<string, string | null>,
): { sample: QueryResult; stats: ColumnInfo[]; errors: string[] } {
  let columns = [...sample.columns];
  let types = sample.types?.length ? [...sample.types] : columns.map(() => "VARCHAR");
  let rows: Cell[][] = sample.rows.map((r) => [...r]);
  const unitMap: Record<string, string | null> = { ...(existingUnits ?? {}) };
  const errors: string[] = [];

  for (const step of steps) {
    if (step.kind === "rename") {
      const idx = columns.indexOf(step.from);
      const to = step.to.trim();
      if (idx < 0 || !to || (to !== step.from && columns.includes(to))) {
        errors.push(`Cannot rename “${step.from}” to “${to}”.`);
        continue;
      }
      columns[idx] = to;
      if (step.from in unitMap) {
        unitMap[to] = unitMap[step.from] ?? null;
        delete unitMap[step.from];
      }
    } else if (step.kind === "cast") {
      const idx = columns.indexOf(step.column);
      if (idx < 0) continue;
      types[idx] = step.toType;
      rows = rows.map((r) => {
        const next = [...r];
        next[idx] = castCell(r[idx] ?? null, step.toType);
        return next;
      });
    } else if (step.kind === "drop") {
      const idx = columns.indexOf(step.column);
      if (idx < 0 || columns.length <= 1) continue;
      columns = columns.filter((_, i) => i !== idx);
      types = types.filter((_, i) => i !== idx);
      rows = rows.map((r) => r.filter((_, i) => i !== idx));
    } else if (step.kind === "fillNull") {
      const idx = columns.indexOf(step.column);
      if (idx < 0) continue;
      const colType = (types[idx] ?? "VARCHAR").toUpperCase();
      const coerced: Cell =
        colType.includes("INT")
          ? castCell(step.value, "INTEGER")
          : /DOUBLE|FLOAT|DECIMAL|REAL/.test(colType)
            ? castCell(step.value, "DOUBLE")
            : colType.includes("BOOL")
              ? castCell(step.value, "BOOLEAN")
              : step.value;
      rows = rows.map((r) => {
        if (r[idx] !== null && r[idx] !== undefined && r[idx] !== "") return r;
        const next = [...r];
        next[idx] = coerced;
        return next;
      });
    } else if (step.kind === "dedupe") {
      const seen = new Set<string>();
      const out: Cell[][] = [];
      for (const r of rows) {
        const k = JSON.stringify(r);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(r);
      }
      rows = out;
    } else if (step.kind === "calc") {
      if (columns.includes(step.name)) {
        errors.push(`Column “${step.name}” already exists.`);
        continue;
      }
      const res = applyDerivedColumns(columns, rows, [{ name: step.name, expr: step.expr, enabled: true }]);
      if (res.errors[0]) {
        errors.push(res.errors[0]);
        continue;
      }
      const newIdx = res.columns.length - 1;
      const inferred = inferColumnType(res.rows.map((r) => r[newIdx] ?? null));
      columns = res.columns;
      types = [...types, inferred];
      rows = res.rows;
    }
  }

  const nextSample: QueryResult = {
    ...sample,
    columns,
    types,
    rows,
    total_rows: sample.truncated ? sample.total_rows : rows.length,
  };
  const stats = statsFromData({
    columns,
    types,
    rows,
    units: columns.map((c) => unitMap[c] ?? null),
  });
  return { sample: nextSample, stats, errors };
}

function prepKey(filePath: string): string {
  return `loom-prep:${filePath}`;
}

export function loadPrepSteps(filePath: string): PrepStep[] {
  if (typeof localStorage === "undefined" || !filePath) return [];
  try {
    const raw = JSON.parse(localStorage.getItem(prepKey(filePath)) ?? "null");
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_PREP_STEPS) as PrepStep[];
  } catch {
    return [];
  }
}

export function savePrepSteps(filePath: string, steps: PrepStep[]): void {
  if (typeof localStorage === "undefined" || !filePath) return;
  try {
    if (steps.length === 0) localStorage.removeItem(prepKey(filePath));
    else localStorage.setItem(prepKey(filePath), JSON.stringify(steps.slice(-MAX_PREP_STEPS)));
  } catch {
    /* ignore storage limits */
  }
}

export function clearPrepSteps(filePath: string): void {
  if (typeof localStorage === "undefined" || !filePath) return;
  try {
    localStorage.removeItem(prepKey(filePath));
  } catch {
    /* ignore */
  }
}
