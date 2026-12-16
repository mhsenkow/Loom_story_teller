// =================================================================
// Loom — Browser file ingest (CSV / TSV / JSON / NDJSON / Parquet / XLSX)
// =================================================================
// Turns a user File (or remote bytes) into the same inspect payload the
// web cache + charts already consume. Text formats reuse the CSV path;
// Parquet / Excel load via hyparquet and SheetJS.
// =================================================================

import {
  inspectFromTabular,
  looksLikeSpreadsheetBinary,
  parseCsvRecords,
  sniffCsvDelimiter,
  WEB_CSV_CELL_BUDGET,
  WEB_CSV_MAX_ROWS,
  type TabularInspectDiagnostics,
} from "./mock-data";
import { parseCsvToInspectResultAsync } from "./parseCsvAsync";
import type { ColumnInfo, QueryResult } from "./store";
import {
  canonicalWebExtension,
  resolveWebFormat,
  type WebFormatId,
} from "./webFormats";

export type WebInspect = {
  stats: ColumnInfo[];
  sample: QueryResult;
  tabularDiagnostics?: TabularInspectDiagnostics;
  ndjsonDiagnostics?: NdjsonParseDiagnostics;
  xlsxMeta?: { sheet: string; date1904: boolean; sheets: string[] };
};

/** Reject full-file allocation before read (phone / tablet safety). */
export const WEB_INGEST_MAX_BYTES = 48 * 1024 * 1024;

export type NdjsonParseDiagnostics = {
  lines_total: number;
  lines_accepted: number;
  lines_skipped_malformed: number;
  lines_skipped_non_object: number;
  incomplete_final_line: boolean;
  examples: { line: number; reason: string; snippet: string }[];
};

export type WebIngestOptions = {
  signal?: AbortSignal;
  /** When set, committers must verify this still matches the active import token. */
  importId?: number;
  ndjsonMode?: "tolerant" | "strict";
  xlsxSheetName?: string;
};

export class WebIngestAbortedError extends Error {
  constructor(message = "Import cancelled") {
    super(message);
    this.name = "WebIngestAbortedError";
  }
}

function throwIfAborted(signal?: AbortSignal, importId?: number, isImportCurrent?: (id: number) => boolean) {
  if (signal?.aborted) throw new WebIngestAbortedError();
  if (importId != null && isImportCurrent && !isImportCurrent(importId)) {
    throw new WebIngestAbortedError();
  }
}

export function assertWebIngestByteBudget(sizeBytes: number, fileName: string): void {
  if (sizeBytes <= WEB_INGEST_MAX_BYTES) return;
  const mb = (WEB_INGEST_MAX_BYTES / (1024 * 1024)).toFixed(0);
  const got = (sizeBytes / (1024 * 1024)).toFixed(1);
  throw new Error(
    `“${fileName}” is ${got} MB — browser imports are limited to ${mb} MB. Use the desktop app for very large files.`,
  );
}

function cellScalar(v: unknown): string | number | boolean | null {
  if (v == null) return null;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") return v;
  // Keep BigInt as string past MAX_SAFE_INTEGER so identifiers stay lossless.
  if (typeof v === "bigint") {
    if (v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)) {
      return Number(v);
    }
    return v.toString();
  }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}

function objectsToTabular(
  objs: Record<string, unknown>[],
): { columns: string[]; rows: (string | number | boolean | null)[][] } {
  const colSet = new Set<string>();
  for (const o of objs) {
    if (o && typeof o === "object" && !Array.isArray(o)) {
      for (const k of Object.keys(o)) colSet.add(k);
    }
  }
  const columns = [...colSet];
  const rows = objs.map((o) => columns.map((c) => cellScalar(o?.[c])));
  return { columns, rows };
}

function wrapInspect(result: ReturnType<typeof inspectFromTabular>): WebInspect {
  const { diagnostics, ...rest } = result;
  return { ...rest, tabularDiagnostics: diagnostics };
}

function parseJsonValue(parsed: unknown, depth = 0): WebInspect {
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return { stats: [], sample: { columns: [], types: [], rows: [], total_rows: 0 } };
    }
    if (Array.isArray(parsed[0])) {
      const header = (parsed[0] as unknown[]).map((c) => (c == null ? "" : String(c)));
      // Stray `null` rows (common in hand-edited dumps) are skipped; a scalar row
      // fills the first column instead of crashing on `r[i]`.
      const body = parsed
        .slice(1)
        .filter((r) => r != null)
        .map((r) => (Array.isArray(r) ? r : [r]));
      return wrapInspect(
        inspectFromTabular(
          header,
          body.map((r) => header.map((_, i) => cellScalar(r[i]))),
        ),
      );
    }
    const nonNull = parsed.filter((r) => r != null);
    if (
      nonNull.length > 0 &&
      nonNull.every((r) => typeof r === "object" && !Array.isArray(r))
    ) {
      const { columns, rows } = objectsToTabular(nonNull as Record<string, unknown>[]);
      return wrapInspect(inspectFromTabular(columns, rows));
    }
    return wrapInspect(
      inspectFromTabular(
        ["value"],
        parsed.map((v) => [cellScalar(v)]),
      ),
    );
  }

  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    // Columnar: { a: [...], b: [...] }
    const keys = Object.keys(obj);
    if (keys.length > 0 && keys.every((k) => Array.isArray(obj[k]))) {
      const columns = keys;
      const lengths = columns.map((k) => (obj[k] as unknown[]).length);
      const len = Math.max(...lengths, 0);
      const ragged = lengths.some((n) => n !== len);
      const rows: (string | number | boolean | null)[][] = [];
      for (let i = 0; i < len; i++) {
        rows.push(columns.map((k) => cellScalar((obj[k] as unknown[])[i])));
      }
      const wrapped = wrapInspect(inspectFromTabular(columns, rows));
      if (ragged) {
        const diag = wrapped.tabularDiagnostics ?? {
          incompatible_cells: [],
          incompatible_count: 0,
        };
        wrapped.tabularDiagnostics = {
          ...diag,
          incompatible_count: diag.incompatible_count + 1,
          incompatible_cells: [
            ...diag.incompatible_cells,
            {
              row: 0,
              column: columns[0] ?? "columns",
              value: `ragged columnar lengths: ${lengths.join(",")}`,
              inferred_type: "DOUBLE" as const,
            },
          ].slice(0, 40),
        };
      }
      return wrapped;
    }
    // Nested { data: [...] } / { records: [...] } / { rows: [...] }
    if (depth < 4) {
      for (const nest of ["data", "records", "rows", "results", "items"]) {
        const inner = obj[nest];
        if (Array.isArray(inner) && inner.length > 0) {
          return parseJsonValue(inner, depth + 1);
        }
      }
    }
    const { columns, rows } = objectsToTabular([obj]);
    return wrapInspect(inspectFromTabular(columns, rows));
  }

  throw new Error("JSON did not contain a table (array of objects or columnar map).");
}

function parseJsonTextInner(text: string): WebInspect {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    return { stats: [], sample: { columns: [], types: [], rows: [], total_rows: 0 } };
  }

  // NDJSON / JSONL: one object per line
  if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) {
    return parseNdjsonText(trimmed);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Some “.json” dumps are actually newline-delimited
    return parseNdjsonText(trimmed);
  }

  return parseJsonValue(parsed);
}

const NDJSON_EXAMPLE_CAP = 5;

export function parseNdjsonText(
  text: string,
  mode: "tolerant" | "strict" = "tolerant",
): WebInspect {
  const lines = text.split(/\r?\n/);
  const objs: Record<string, unknown>[] = [];
  const examples: NdjsonParseDiagnostics["examples"] = [];
  let lines_skipped_malformed = 0;
  let lines_skipped_non_object = 0;
  let lines_accepted = 0;
  let lines_total = 0;
  let lastNonEmptyText: string | null = null;
  let lastNonEmptyMalformed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const t = line.trim();
    if (!t) continue;
    lines_total += 1;
    lastNonEmptyText = t;
    lastNonEmptyMalformed = false;
    const lineNo = i + 1;
    try {
      const v = JSON.parse(t) as unknown;
      if (!v || typeof v !== "object" || Array.isArray(v)) {
        lines_skipped_non_object += 1;
        if (examples.length < NDJSON_EXAMPLE_CAP) {
          examples.push({
            line: lineNo,
            reason: "not a JSON object",
            snippet: t.slice(0, 80),
          });
        }
        if (mode === "strict") {
          throw new Error(`NDJSON line ${lineNo}: expected a JSON object`);
        }
        continue;
      }
      objs.push(v as Record<string, unknown>);
      lines_accepted += 1;
    } catch (e) {
      lines_skipped_malformed += 1;
      lastNonEmptyMalformed = true;
      if (examples.length < NDJSON_EXAMPLE_CAP) {
        examples.push({
          line: lineNo,
          reason: e instanceof Error ? e.message : "invalid JSON",
          snippet: t.slice(0, 80),
        });
      }
      if (mode === "strict") {
        const msg = e instanceof Error ? e.message : "invalid JSON";
        // The non-object branch above already threw a fully prefixed error.
        throw new Error(msg.startsWith(`NDJSON line ${lineNo}:`) ? msg : `NDJSON line ${lineNo}: ${msg}`);
      }
    }
  }

  const incomplete_final_line =
    lastNonEmptyMalformed && lastNonEmptyText != null && !lastNonEmptyText.endsWith("}");

  const ndjsonDiagnostics: NdjsonParseDiagnostics = {
    lines_total,
    lines_accepted,
    lines_skipped_malformed,
    lines_skipped_non_object,
    incomplete_final_line,
    examples,
  };

  if (!objs.length) {
    return {
      stats: [],
      sample: { columns: [], types: [], rows: [], total_rows: 0 },
      ndjsonDiagnostics,
    };
  }
  const { columns, rows } = objectsToTabular(objs);
  const wrapped = wrapInspect(inspectFromTabular(columns, rows));
  return { ...wrapped, ndjsonDiagnostics };
}

function parseJsonText(text: string): WebInspect {
  return parseJsonTextInner(text);
}

async function parseParquetBuffer(buf: ArrayBuffer, signal?: AbortSignal): Promise<WebInspect> {
  throwIfAborted(signal);
  const { parquetReadObjects } = await import("hyparquet");
  throwIfAborted(signal);
  const file = {
    byteLength: buf.byteLength,
    slice: (start: number, end?: number) => buf.slice(start, end),
  };
  // Cap decode work: hyparquet still reads metadata for the whole file, but we
  // only materialize up to the browser row/cell budget.
  const { WEB_CSV_MAX_ROWS } = await import("./mock-data");
  const objects = await parquetReadObjects({ file, rowStart: 0, rowEnd: WEB_CSV_MAX_ROWS });
  throwIfAborted(signal);
  if (!objects.length) {
    return { stats: [], sample: { columns: [], types: [], rows: [], total_rows: 0 } };
  }
  const { columns, rows } = objectsToTabular(objects as Record<string, unknown>[]);
  const truncated = objects.length >= WEB_CSV_MAX_ROWS;
  return wrapInspect(
    inspectFromTabular(columns, rows, undefined, {
      truncated,
      totalRows: truncated ? objects.length + 1 : objects.length,
    }),
  );
}

interface StoredXlsxWorkbook {
  buf: ArrayBuffer;
  sheets: string[];
  activeSheet: string;
}

const xlsxWorkbookRegistry = new Map<string, StoredXlsxWorkbook>();

/** Cache multi-sheet Excel buffers in session memory so Explorer can switch sheets cleanly. */
export function rememberXlsxWorkbook(path: string, buf: ArrayBuffer, sheets: string[], activeSheet: string): void {
  if (sheets.length <= 1) return;
  if (xlsxWorkbookRegistry.size >= 6) {
    const oldest = xlsxWorkbookRegistry.keys().next().value;
    if (oldest) xlsxWorkbookRegistry.delete(oldest);
  }
  xlsxWorkbookRegistry.set(path, { buf, sheets, activeSheet });
}

export function getXlsxWorkbookMeta(path: string): { sheets: string[]; activeSheet: string } | null {
  const entry = xlsxWorkbookRegistry.get(path);
  return entry ? { sheets: entry.sheets, activeSheet: entry.activeSheet } : null;
}

/** Remap a provisional `__file__:name:size` registry key onto the stable `web://` path. */
export function rekeyXlsxWorkbook(fromKey: string, toPath: string): void {
  if (fromKey === toPath) return;
  const entry = xlsxWorkbookRegistry.get(fromKey);
  if (!entry) return;
  xlsxWorkbookRegistry.set(toPath, entry);
  xlsxWorkbookRegistry.delete(fromKey);
}

export async function switchXlsxWorkbookSheet(path: string, sheetName: string): Promise<WebInspect | null> {
  const entry = xlsxWorkbookRegistry.get(path);
  if (!entry || !entry.sheets.includes(sheetName)) return null;
  const inspect = await parseXlsxBuffer(entry.buf, undefined, sheetName);
  entry.activeSheet = sheetName;
  return inspect;
}

export async function listXlsxSheetNames(buf: ArrayBuffer): Promise<string[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buf, { type: "array", bookSheets: true });
  return wb.SheetNames ?? [];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Fallback for any Date SheetJS still hands back: it builds Dates at *local*
 * wall-clock time, so `toISOString()` would shift calendar dates by the UTC
 * offset. Format from local components; midnight stays a plain date.
 */
function xlsxCellScalar(v: unknown): string | number | boolean | null {
  if (!(v instanceof Date)) return cellScalar(v);
  if (Number.isNaN(v.getTime())) return null;
  const date = `${String(v.getFullYear()).padStart(4, "0")}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`;
  const h = v.getHours();
  const m = v.getMinutes();
  const sec = v.getSeconds();
  const ms = v.getMilliseconds();
  if (h === 0 && m === 0 && sec === 0 && ms === 0) return date;
  const frac = ms ? `.${String(ms).padStart(3, "0")}` : "";
  return `${date}T${pad2(h)}:${pad2(m)}:${pad2(sec)}${frac}`;
}

async function parseXlsxBuffer(
  buf: ArrayBuffer,
  signal?: AbortSignal,
  sheetName?: string,
): Promise<WebInspect> {
  throwIfAborted(signal);
  const XLSX = await import("xlsx");
  throwIfAborted(signal);
  // No `cellDates`: SheetJS would build local-time Dates whose `toISOString()`
  // lands on the previous day east of UTC (and drifts by LMT seconds). Date
  // serials are converted below with the timezone-free SSF date parser.
  // `cellNF` keeps each cell's number format (`.z`) for the currency/% units.
  const wb = XLSX.read(buf, { type: "array", cellNF: true });
  const use1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  const picked = sheetName && wb.SheetNames.includes(sheetName) ? sheetName : wb.SheetNames[0];
  const sheetNameResolved = picked;
  if (!sheetNameResolved) {
    return { stats: [], sample: { columns: [], types: [], rows: [], total_rows: 0 } };
  }
  const sheet = wb.Sheets[sheetNameResolved]!;
  if (sheet["!ref"]) {
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as
          | { t?: string; v?: unknown; z?: unknown }
          | undefined;
        if (!cell || cell.t !== "n" || typeof cell.v !== "number" || typeof cell.z !== "string") continue;
        if (!Number.isFinite(cell.v) || !XLSX.SSF.is_date(cell.z)) continue;
        const p = XLSX.SSF.parse_date_code(cell.v, { date1904: use1904 });
        if (!p) continue;
        const time = `${pad2(p.H)}:${pad2(p.M)}:${pad2(p.S)}`;
        let text: string;
        if (cell.v >= 0 && cell.v < 1) text = time; // time-of-day only
        else {
          const date = `${String(p.y).padStart(4, "0")}-${pad2(p.m)}-${pad2(p.d)}`;
          text = p.H === 0 && p.M === 0 && p.S === 0 ? date : `${date}T${time}`;
        }
        cell.t = "s";
        cell.v = text;
      }
    }
  }
  const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
    header: 1,
    defval: null,
    raw: true,
  }) as (string | number | boolean | null)[][];
  throwIfAborted(signal);
  if (!matrix.length) {
    return { stats: [], sample: { columns: [], types: [], rows: [], total_rows: 0 } };
  }
  const headerRow = matrix[0] ?? [];
  // Loop, not `Math.max(...rows)`: spreading >~125k rows overflows the call stack.
  let width = headerRow.length;
  for (const r of matrix) if (r.length > width) width = r.length;
  const header = Array.from({ length: width }, (_, i) => {
    const h = headerRow[i];
    return h == null ? "" : String(h);
  });
  // Extract Excel cell format codes (.z) from the first 40 data rows for currency/% units.
  const refRange = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]) : null;
  const columnUnits: (string | null)[] = header.map((_, c) => {
    if (!refRange) return null;
    let usd = 0;
    let eur = 0;
    let gbp = 0;
    let pct = 0;
    let checked = 0;
    const maxR = Math.min(refRange.e.r, refRange.s.r + 40);
    for (let r = refRange.s.r + 1; r <= maxR; r++) {
      const addr = XLSX.utils.encode_cell({ r, c: refRange.s.c + c });
      const cell = sheet[addr];
      const rawFmt = typeof cell?.z === "string" ? cell.z : "";
      if (!rawFmt) continue;
      checked++;
      // Date formats carry locale tags like `[$-409]` — not dollars.
      if (XLSX.SSF.is_date(rawFmt)) continue;
      // Drop locale-only tags; `[$€-407]` keeps its symbol (checked before `$`).
      const fmt = rawFmt.replace(/\[\$-[0-9A-Fa-f]+\]/g, "");
      if (fmt.includes("%")) pct++;
      else if (fmt.includes("€")) eur++;
      else if (fmt.includes("£")) gbp++;
      else if (fmt.includes("$")) usd++;
    }
    if (checked === 0) return null;
    const half = Math.max(1, Math.ceil(checked * 0.5));
    if (pct >= half) return "%";
    if (usd >= half) return "USD";
    if (eur >= half) return "EUR";
    if (gbp >= half) return "GBP";
    return null;
  });
  const body = matrix.slice(1).map((r) => header.map((_, i) => xlsxCellScalar(r[i])));
  const inspect = wrapInspect(inspectFromTabular(header, body, undefined, { columnUnits }));
  return {
    ...inspect,
    xlsxMeta: { sheet: sheetNameResolved, date1904: use1904, sheets: wb.SheetNames },
  };
}

/**
 * Tab-split a declared TSV. The shared CSV parser sniffs its delimiter from the
 * header line, so a `.tsv` whose header has more commas than tabs (e.g.
 * `Name\tAddress, City, State`) would be split on commas. Mirrors
 * `parseCsvToInspectResult` budgets with the delimiter pinned to tab.
 */
function parseTsvPinned(text: string): WebInspect {
  if (looksLikeSpreadsheetBinary(text)) {
    throw new Error("This file is an Excel workbook (xlsx), not TSV. Open it as .xlsx instead.");
  }
  const preview = parseCsvRecords(text, "\t", 2);
  const colCount = Math.max(1, preview[0]?.length ?? 1);
  const rowCap = Math.min(WEB_CSV_MAX_ROWS, Math.max(1, Math.floor(WEB_CSV_CELL_BUDGET / colCount)) + 1);
  const records = parseCsvRecords(text, "\t", rowCap + 1);
  if (records.length === 0) {
    return { stats: [], sample: { columns: [], types: [], rows: [], total_rows: 0 } };
  }
  const columns = records[0]!.map((c) => c.trim());
  const dataRowCap = Math.max(1, rowCap - 1);
  const body = records.slice(1);
  const truncated = body.length > dataRowCap;
  const kept = truncated ? body.slice(0, dataRowCap) : body;
  let totalRows = kept.length;
  if (truncated) {
    let lines = 0;
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === "\n" && !inQuotes) lines++;
    }
    if (text.length > 0 && text[text.length - 1] !== "\n") lines++;
    totalRows = Math.max(body.length, kept.length, lines - 1);
  }
  return wrapInspect(inspectFromTabular(columns, kept, dataRowCap, { totalRows, truncated }));
}

async function parseDelimitedText(text: string, formatId: WebFormatId): Promise<WebInspect> {
  if (formatId === "tsv" && sniffCsvDelimiter(text) !== "\t") return parseTsvPinned(text);
  const filename = formatId === "tsv" ? "data.tsv" : "data.csv";
  const { stats, sample, diagnostics } = await parseCsvToInspectResultAsync(filename, text);
  return { stats, sample, tabularDiagnostics: diagnostics };
}

/** Ingest a browser File into stats + sample rows. */
export async function ingestWebFile(
  file: File,
  options?: WebIngestOptions & { isImportCurrent?: (id: number) => boolean },
): Promise<{
  inspect: WebInspect;
  extension: string;
  formatId: WebFormatId;
}> {
  const fmt = resolveWebFormat(file.name);
  if (!fmt) {
    throw new Error(
      `Unsupported file type “${file.name}”. Try CSV, TSV, JSON, NDJSON, Parquet, or Excel (.xlsx).`,
    );
  }

  assertWebIngestByteBudget(file.size, file.name);
  const { signal, importId, isImportCurrent, ndjsonMode } = options ?? {};
  throwIfAborted(signal, importId, isImportCurrent);

  if (fmt.id === "parquet") {
    const buf = await file.arrayBuffer();
    throwIfAborted(signal, importId, isImportCurrent);
    return { inspect: await parseParquetBuffer(buf, signal), extension: "parquet", formatId: "parquet" };
  }
  if (fmt.id === "xlsx") {
    const buf = await file.arrayBuffer();
    throwIfAborted(signal, importId, isImportCurrent);
    const inspect = await parseXlsxBuffer(buf, signal, options?.xlsxSheetName);
    if (inspect.xlsxMeta && inspect.xlsxMeta.sheets.length > 1) {
      rememberXlsxWorkbook(`__file__:${file.name}:${file.size}`, buf, inspect.xlsxMeta.sheets, inspect.xlsxMeta.sheet);
    }
    return {
      inspect,
      extension: "xlsx",
      formatId: "xlsx",
    };
  }
  if (fmt.id === "json") {
    const text = await file.text();
    throwIfAborted(signal, importId, isImportCurrent);
    return { inspect: parseJsonText(text), extension: "json", formatId: "json" };
  }
  if (fmt.id === "ndjson" || fmt.id === "jsonl") {
    const text = await file.text();
    throwIfAborted(signal, importId, isImportCurrent);
    return {
      inspect: parseNdjsonText(text, ndjsonMode ?? "tolerant"),
      extension: fmt.id,
      formatId: fmt.id,
    };
  }
  const text = await file.text();
  throwIfAborted(signal, importId, isImportCurrent);
  return {
    inspect: await parseDelimitedText(text, fmt.id),
    extension: canonicalWebExtension(file.name),
    formatId: fmt.id,
  };
}

/** Ingest remote / pasted text when the URL extension is known. */
export async function ingestWebBytes(
  name: string,
  payload: { text?: string; buffer?: ArrayBuffer },
  options?: WebIngestOptions,
): Promise<{ inspect: WebInspect; extension: string; formatId: WebFormatId }> {
  const fmt = resolveWebFormat(name);
  const byteLen = payload.buffer?.byteLength ?? (payload.text != null ? payload.text.length : 0);
  if (byteLen > 0) assertWebIngestByteBudget(byteLen, name);

  if (!fmt) {
    if (payload.text != null) {
      const { stats, sample, diagnostics } = await parseCsvToInspectResultAsync(name, payload.text);
      return {
        inspect: { stats, sample, tabularDiagnostics: diagnostics },
        extension: "csv",
        formatId: "csv",
      };
    }
    throw new Error(`Unsupported remote file “${name}”.`);
  }
  if (fmt.id === "parquet") {
    if (!payload.buffer) throw new Error("Parquet needs binary bytes.");
    return {
      inspect: await parseParquetBuffer(payload.buffer, options?.signal),
      extension: "parquet",
      formatId: "parquet",
    };
  }
  if (fmt.id === "xlsx") {
    if (!payload.buffer) throw new Error("Excel needs binary bytes.");
    return {
      inspect: await parseXlsxBuffer(payload.buffer, options?.signal),
      extension: "xlsx",
      formatId: "xlsx",
    };
  }
  const text = payload.text ?? new TextDecoder().decode(payload.buffer);
  if (fmt.id === "json") {
    return { inspect: parseJsonText(text), extension: "json", formatId: "json" };
  }
  if (fmt.id === "ndjson" || fmt.id === "jsonl") {
    return {
      inspect: parseNdjsonText(text, options?.ndjsonMode ?? "tolerant"),
      extension: fmt.id,
      formatId: fmt.id,
    };
  }
  return {
    inspect: await parseDelimitedText(text, fmt.id),
    extension: canonicalWebExtension(name),
    formatId: fmt.id,
  };
}

export { parseJsonText };
