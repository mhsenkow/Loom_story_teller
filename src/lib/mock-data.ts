// =================================================================
// Loom — Browser Mock Data
// =================================================================
// When running outside Tauri (plain browser via `make thread`),
// provides synthetic data so the full UI is functional for
// development and demos without the Rust backend.
// =================================================================

import type { FileEntry, ColumnInfo, QueryResult } from "./store";

/** Deterministic demo RNG (LOOM-153) — not used for production ingest. */
function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number, mean: number, std: number): number {
  const u = 1 - rng();
  const v = rng();
  return mean + std * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

const CATEGORIES = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"];
const CITIES = ["San Francisco", "New York", "London", "Tokyo", "Berlin", "Paris", "Sydney", "Toronto"];

function generateScatterData(
  n: number,
  rng: () => number,
): { columns: string[]; types: string[]; rows: (string | number | null)[][] } {
  const centers = [
    [20, 30], [-15, 25], [10, -20], [-30, -10],
    [35, -15], [-5, 40], [25, 5], [-20, 35],
  ];
  const rows: (string | number | null)[][] = [];
  for (let i = 0; i < n; i++) {
    const [cx, cy] = centers[i % centers.length];
    const x = Math.round((cx + gaussian(rng, 0, 8)) * 1000) / 1000;
    const y = Math.round((cy + gaussian(rng, 0, 8)) * 1000) / 1000;
    const mag = Math.round(Math.sqrt(x * x + y * y) * 100) / 100;
    rows.push([x, y, CATEGORIES[i % CATEGORIES.length], mag, `pt_${i}`]);
  }
  return {
    columns: ["x", "y", "cluster", "magnitude", "label"],
    types: ["DOUBLE", "DOUBLE", "VARCHAR", "DOUBLE", "VARCHAR"],
    rows,
  };
}

function generateSalesData(
  n: number,
  rng: () => number,
): { columns: string[]; types: string[]; rows: (string | number | null)[][] } {
  const products = ["Widget A", "Widget B", "Gadget Pro", "Sensor V1", "Module X", "Board Rev3"];
  const rows: (string | number | null)[][] = [];
  const base = new Date("2023-01-01").getTime();
  for (let i = 0; i < n; i++) {
    const date = new Date(base + rng() * 63072000000).toISOString().split("T")[0];
    const city = CITIES[Math.floor(rng() * CITIES.length)];
    const product = products[Math.floor(rng() * products.length)];
    const units = Math.floor(rng() * 500) + 1;
    const revenue = Math.round(units * (rng() * 200 + 10) * 100) / 100;
    rows.push([date, city, product, units, revenue]);
  }
  return {
    columns: ["date", "city", "product", "units", "revenue"],
    types: ["DATE", "VARCHAR", "VARCHAR", "INTEGER", "DOUBLE"],
    rows,
  };
}

const DEMO_SEED = 0x10_00_0153;

type DemoBundle = {
  files: FileEntry[];
  data: Record<string, { columns: string[]; types: string[]; rows: (string | number | null)[][] }>;
};

let demoBundle: DemoBundle | null = null;

/** Lazy demo datasets — production import never touches this (LOOM-153). */
export function getDemoBundle(): DemoBundle {
  if (demoBundle) return demoBundle;
  const rng = mulberry32(DEMO_SEED);
  const scatterData = generateScatterData(2000, rng);
  const salesData = generateSalesData(1000, rng);
  demoBundle = {
    files: [
      { path: "mock://scatter.csv", name: "scatter_demo.csv", extension: "csv", row_count: 2000, size_bytes: 98000 },
      { path: "mock://sales.csv", name: "sales_demo.csv", extension: "csv", row_count: 1000, size_bytes: 52000 },
    ],
    data: {
      "mock://scatter.csv": scatterData,
      "mock://sales.csv": salesData,
    },
  };
  return demoBundle;
}

function unknownDemoPathMessage(filePath: string): string {
  return `Unknown demo path “${filePath}”. Upload a file or open a sample from Start here.`;
}

export function getMockFiles(): FileEntry[] {
  return getDemoBundle().files;
}

export function statsFromData(data: {
  columns: string[];
  types: string[];
  rows: (string | number | boolean | null)[][];
  units?: (string | null | undefined)[];
}): ColumnInfo[] {
  return data.columns.map((name, i) => {
    const type = data.types[i]!;
    const values = data.rows.map((r) => r[i]);
    const nonNull = values.filter((v) => v !== null && v !== undefined);
    const distinct = new Set(nonNull.map(String)).size;
    const isNum = ["DOUBLE", "INTEGER", "BIGINT", "FLOAT", "DECIMAL", "REAL"].includes(type);
    // One linear pass: numeric order for number columns, string order otherwise
    // (ISO dates sort correctly as strings). Avoids spreading 60k args into Math.min.
    let min: number | string | null = null;
    let max: number | string | null = null;
    for (const v of nonNull) {
      const k = isNum ? Number(v) : String(v);
      if (isNum && Number.isNaN(k)) continue;
      if (min === null || k < min) min = k;
      if (max === null || k > max) max = k;
    }

    const unit = data.units?.[i] ?? undefined;
    const displayFormat =
      type === "INTEGER" || type === "BIGINT"
        ? ("integer" as const)
        : unit === "%"
          ? ("percent" as const)
          : unit === "USD" || unit === "EUR" || unit === "GBP"
            ? ("currency" as const)
            : undefined;
    return {
      name,
      data_type: type,
      null_count: values.length - nonNull.length,
      distinct_count: distinct,
      min_value: min === null ? null : String(min),
      max_value: max === null ? null : String(max),
      ...(unit ? { unit } : {}),
      ...(displayFormat ? { displayFormat } : {}),
    };
  });
}

/**
 * Keep leading-zero codes, oversized digit strings, fixed-width digit codes,
 * and named identifier columns as text so ZIP/FIPS/GEOIDs survive ingest.
 */
export function looksLikeIdentifierString(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^0\d+$/.test(s)) return true;
  // Beyond Number.MAX_SAFE_INTEGER precision (~15–16 digits)
  if (/^\d{16,}$/.test(s)) return true;
  // Fixed-width all-digit codes (FIPS/GEOID-like) without leading zeros
  if (/^\d{5}$|^\d{10,15}$/.test(s)) return true;
  return false;
}

export function columnSuggestsIdentifier(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (!n) return false;
  if (/(^|_)(zip|zipcode|postal|fips|geoid|ssn|iban|uuid|guid)(_|$)/i.test(n)) return true;
  if (/(^|_)id$/i.test(n) || /^id(_|$)/i.test(n)) return true;
  if (/(^|_)code$/i.test(n) || /_code_/i.test(n)) return true;
  return false;
}

/**
 * Stable unique column keys for tabular import: trim, blank → col_1…col_n,
 * duplicate names → name_2, name_3 (first occurrence keeps the base name).
 */
export function normalizeTabularHeaders(
  raw: (string | number | null | undefined)[],
): string[] {
  const used = new Set<string>();
  return raw.map((cell, i) => {
    let base = cell == null ? "" : String(cell).trim();
    if (!base) base = `col_${i + 1}`;
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let n = 2;
    while (used.has(`${base}_${n}`)) n += 1;
    const key = `${base}_${n}`;
    used.add(key);
    return key;
  });
}

/** Scalar after parse stage — native booleans stay boolean for BOOLEAN inference. */
export type TabularLexeme = string | number | boolean | null;

export type TabularIncompatibleCell = {
  row: number;
  column: string;
  value: string;
  inferred_type: "DOUBLE" | "INTEGER" | "BOOLEAN";
};

export type TabularInspectDiagnostics = {
  incompatible_cells: TabularIncompatibleCell[];
  incompatible_count: number;
  /** Columns where K/M/B shorthand expanded a cell value. */
  magnitude_expanded_columns?: string[];
  /** Columns that kept "-" / "--" as text because most values were non-nullish. */
  dash_preserved_columns?: string[];
  /** Locale vote per numeric column when US and EU evidence both appear. */
  locale_votes?: Record<string, "us" | "eu">;
  /** Percent cells stored as 0–100 (not 0–1 fraction). */
  percent_scale_0_100?: string[];
};

const INCOMPATIBLE_CELL_CAP = 40;

const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/;

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Strict ISO date (no epoch heuristics for bare numbers). */
export function looksLikeIsoDateOnly(v: string): boolean {
  const m = v.trim().match(ISO_DATE_ONLY);
  if (!m) return false;
  return isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function looksLikeIsoTimestamp(v: string): boolean {
  const t = v.trim();
  if (looksLikeIsoDateOnly(t)) return true;
  const m = t.match(ISO_TIMESTAMP);
  if (!m) return false;
  return isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Parse one cell: null/empty/nullish-sentinel rules, finite numbers, native booleans, trimmed strings. */
export function parseTabularCell(
  raw: string | number | boolean | null | undefined,
): TabularLexeme {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return raw;
  const v = String(raw).trim();
  if (v === "") return null;
  // Soft nullish: "-" / "--" stay as text so rating/dash codes survive majority-non-null columns.
  if (v === "-" || v === "--") return v;
  if (isNullishCsvToken(v)) return null;
  const low = v.toLowerCase();
  if (low === "true" || low === "false") return low === "true";
  return v;
}

/** Build lexeme matrix without column-type coercion. */
export function parseTabularLexemes(
  columns: string[],
  rawRows: (string | number | boolean | null | undefined)[][],
): TabularLexeme[][] {
  return rawRows.map((values) =>
    columns.map((_, c) => parseTabularCell(values[c])),
  );
}

const SLASH_DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/;
const YEAR_QUARTER_RE = /^(\d{4})-?Q([1-4])$/i;
const MONTH_NAME_DATE_RE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i;
const MONTH_MAP: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function looksLikeExtendedDate(s: string): boolean {
  const t = s.trim();
  if (looksLikeIsoDateOnly(t)) return true;
  const ym = YEAR_MONTH_RE.exec(t);
  if (ym) {
    const m = Number(ym[2]);
    return m >= 1 && m <= 12;
  }
  if (YEAR_QUARTER_RE.test(t)) return true;
  const sl = SLASH_DATE_RE.exec(t);
  if (sl) {
    const a = Number(sl[1]);
    const b = Number(sl[2]);
    return (a >= 1 && a <= 12 && b >= 1 && b <= 31) || (b >= 1 && b <= 12 && a >= 1 && a <= 31);
  }
  const mn = MONTH_NAME_DATE_RE.exec(t);
  if (mn) {
    const m = MONTH_MAP[mn[1]!.slice(0, 3).toLowerCase()] ?? 0;
    return isValidCalendarDate(Number(mn[3]), m, Number(mn[2]));
  }
  return false;
}

function detectColumnDateOrder(strings: string[]): "mdy" | "dmy" {
  let dmyVotes = 0;
  let mdyVotes = 0;
  for (const s of strings) {
    const sl = SLASH_DATE_RE.exec(s.trim());
    if (!sl) continue;
    const a = Number(sl[1]);
    const b = Number(sl[2]);
    if (a > 12 && b >= 1 && b <= 12) dmyVotes++;
    else if (b > 12 && a >= 1 && a <= 12) mdyVotes++;
  }
  return dmyVotes > mdyVotes ? "dmy" : "mdy";
}

function normalizeDateCell(s: string, order: "mdy" | "dmy"): string {
  const t = s.trim();
  if (looksLikeIsoDateOnly(t) || looksLikeIsoTimestamp(t)) return t;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const sl = SLASH_DATE_RE.exec(t);
  if (sl) {
    const a = Number(sl[1]);
    const b = Number(sl[2]);
    let y = Number(sl[3]);
    if (sl[3]!.length === 2) y += y < 50 ? 2000 : 1900;
    const [m, d] = order === "dmy" || (a > 12 && b <= 12) ? [b, a] : [a, b];
    if (isValidCalendarDate(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
  }
  const mn = MONTH_NAME_DATE_RE.exec(t);
  if (mn) {
    const m = MONTH_MAP[mn[1]!.slice(0, 3).toLowerCase()] ?? 0;
    const d = Number(mn[2]);
    const y = Number(mn[3]);
    if (isValidCalendarDate(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
  }
  return t;
}

/** Detect US vs EU thousands/decimal convention at column level so 1.234 isn't flipped intra-column. */
export function detectColumnNumberLocale(values: TabularLexeme[]): "us" | "eu" {
  let euEvidence = 0;
  let usEvidence = 0;
  for (const v of values) {
    if (typeof v !== "string") continue;
    const s = v.trim().replace(/^[-+($£€¥₹\s]+|[%)\s]+$/g, "");
    if (/^\d{1,3}(\.\d{3})+(,\d+)$/.test(s) || /^\d{1,3}(\.\d{3}){2,}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) {
      euEvidence++;
    } else if (/^(?!0,)\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^\d+\.\d{1,2}$/.test(s)) {
      usEvidence++;
    }
  }
  return euEvidence > usEvidence && euEvidence >= 2 ? "eu" : "us";
}

/** Sniff display unit from column header parentheticals or formatted cells. */
export function detectColumnUnit(name: string, values: TabularLexeme[]): string | null {
  const paren = /\(([^()]{1,18})\)\s*$/.exec(name.trim());
  if (paren) {
    const inside = paren[1]!.trim();
    if (/^(\$|\$m|\$b|\$k|usd)$/i.test(inside)) return inside === "$" ? "USD" : inside;
    if (/^(%|pct|percent)$/i.test(inside)) return "%";
    if (/^(€|eur|£|gbp|¥|jpy|°c|°f|kg|km|km\/h|mw|gw|ms|s|hrs?)$/i.test(inside)) return inside;
  }
  let usd = 0;
  let eur = 0;
  let gbp = 0;
  let jpy = 0;
  let pct = 0;
  let checked = 0;
  for (const v of values) {
    if (typeof v !== "string") continue;
    const s = v.trim();
    if (!s) continue;
    checked++;
    if (/^\(?[-+]?\$/.test(s)) usd++;
    else if (/^\(?[-+]?€|€$/.test(s)) eur++;
    else if (/^\(?[-+]?£/.test(s)) gbp++;
    else if (/^\(?[-+]?¥/.test(s)) jpy++;
    if (/%\s*\)?$/.test(s)) pct++;
    if (checked >= 80) break;
  }
  if (checked === 0) return null;
  const threshold = Math.max(1, Math.ceil(checked * 0.5));
  if (pct >= threshold) return "%";
  if (usd >= threshold) return "USD";
  if (eur >= threshold) return "EUR";
  if (gbp >= threshold) return "GBP";
  if (jpy >= threshold) return "JPY";
  return null;
}

/** Infer DuckDB-style column types from parsed lexemes. */
export function inferTabularColumnTypes(
  columns: string[],
  lexemes: TabularLexeme[][],
): string[] {
  const idCols = columns.map((name) => columnSuggestsIdentifier(name));
  return columns.map((name, i) => {
    const cells = lexemes.map((r) => r[i] ?? null);
    const nonNull = cells.filter((v) => v !== null);
    if (nonNull.length === 0) return "VARCHAR";
    if (idCols[i]) return "VARCHAR";
    const hasIdentifier = nonNull.some(
      (v) => typeof v === "string" && looksLikeIdentifierString(v),
    );
    if (hasIdentifier) return "VARCHAR";
    const bools = nonNull.filter((v): v is boolean => typeof v === "boolean");
    if (bools.length === nonNull.length) return "BOOLEAN";
    if (bools.length > nonNull.length * 0.7) return "BOOLEAN";
    const locale = detectColumnNumberLocale(nonNull);
    const nums = nonNull.filter((v): v is number => typeof v === "number");
    const stringNums = nonNull.filter(
      (v): v is string => typeof v === "string" && coerceCsvNumber(v, locale) != null,
    );
    const numericCount = nums.length + stringNums.length;
    if (numericCount > nonNull.length * 0.5) {
      const coerced = [
        ...nums,
        ...stringNums.map((s) => coerceCsvNumber(s, locale)!),
      ];
      const allWhole = coerced.every((n) => Number.isInteger(n) && Number.isSafeInteger(n));
      const hadMoneyOrMag = nonNull.some(
        (v) => typeof v === "string" && /[$£€¥₹%]|[0-9][KMBkmb]\s*$/.test(v.trim()),
      );
      const nameHintsInt =
        /(^|_)(year|yr|qty|quantity|age|rank|votes?)(_|$)/i.test(name) ||
        /(^|_)id$/i.test(name) ||
        /\byear\b|\brank\b/i.test(name);
      const looksLikeYears = coerced.every((n) => n >= 1800 && n <= 2100);
      if (allWhole && !hadMoneyOrMag && (nameHintsInt || looksLikeYears)) {
        return "INTEGER";
      }
      return "DOUBLE";
    }
    const strings = nonNull.filter((v): v is string => typeof v === "string");
    const dateOnlyHits = strings.filter((s) => looksLikeExtendedDate(s)).length;
    const timestampHits = strings.filter(
      (s) => looksLikeIsoTimestamp(s) && !looksLikeIsoDateOnly(s),
    ).length;
    if (dateOnlyHits >= nonNull.length * 0.7 && timestampHits === 0) return "DATE";
    if (dateOnlyHits + timestampHits >= nonNull.length * 0.7) return "TIMESTAMP";
    const n = name.toLowerCase();
    if (
      /(amount|award|budget|count|latitude|longitude|lat|lon|year|rate|percent|proportion|households)/i.test(
        n,
      )
    ) {
      if (numericCount > nonNull.length * 0.4) return "DOUBLE";
    }
    return "VARCHAR";
  });
}

/** Normalize lexemes to output row; track cells that stay text in numeric columns. */
export function normalizeTabularCells(
  columns: string[],
  lexemes: TabularLexeme[][],
  types: string[],
): { rows: (string | number | boolean | null)[][]; diagnostics: TabularInspectDiagnostics } {
  const incompatible_cells: TabularIncompatibleCell[] = [];
  let incompatible_count = 0;
  const magnitudeExpanded = new Set<string>();
  const dashPreserved = new Set<string>();
  const percentScale = new Set<string>();
  const localeVotes: Record<string, "us" | "eu"> = {};

  const locales: ("us" | "eu")[] = columns.map((name, c) => {
    if (types[c] !== "DOUBLE" && types[c] !== "INTEGER") return "us";
    const locale = detectColumnNumberLocale(lexemes.map((r) => r[c] ?? null));
    localeVotes[name] = locale;
    return locale;
  });
  const dateOrders: ("mdy" | "dmy")[] = columns.map((_, c) =>
    types[c] === "DATE" || types[c] === "TIMESTAMP"
      ? detectColumnDateOrder(
          lexemes.map((r) => r[c]).filter((v): v is string => typeof v === "string"),
        )
      : "mdy",
  );

  const rows = lexemes.map((values, rowIndex) => {
    const row: (string | number | boolean | null)[] = [];
    for (let c = 0; c < columns.length; c++) {
      const raw = values[c];
      const col = columns[c]!;
      if (raw === null) {
        row.push(null);
        continue;
      }
      if (typeof raw === "string" && raw !== "-" && raw !== "--" && isNullishCsvToken(raw)) {
        row.push(null);
        continue;
      }
      if (types[c] === "BOOLEAN") {
        if (typeof raw === "boolean") {
          row.push(raw);
          continue;
        }
        const low = String(raw).trim().toLowerCase();
        if (low === "true" || low === "1" || low === "yes") {
          row.push(true);
          continue;
        }
        if (low === "false" || low === "0" || low === "no") {
          row.push(false);
          continue;
        }
        incompatible_count += 1;
        if (incompatible_cells.length < INCOMPATIBLE_CELL_CAP) {
          incompatible_cells.push({
            row: rowIndex,
            column: col,
            value: String(raw),
            inferred_type: "BOOLEAN",
          });
        }
        row.push(String(raw));
        continue;
      }
      if (types[c] === "VARCHAR") {
        if (raw === "-" || raw === "--") dashPreserved.add(col);
        row.push(typeof raw === "boolean" ? (raw ? "true" : "false") : String(raw));
        continue;
      }
      if (types[c] === "DATE" || types[c] === "TIMESTAMP") {
        row.push(normalizeDateCell(String(raw), dateOrders[c]!));
        continue;
      }
      if (typeof raw === "number") {
        row.push(raw);
        continue;
      }
      if (typeof raw === "boolean") {
        row.push(raw ? 1 : 0);
        continue;
      }
      const rawStr = String(raw);
      if (/%\s*$/.test(rawStr.trim())) percentScale.add(col);
      if (/[KMBkmb]\s*$/.test(rawStr.replace(/%$/, "").trim())) magnitudeExpanded.add(col);
      const num = coerceCsvNumber(rawStr, locales[c]);
      if (num !== null) {
        row.push(num);
        continue;
      }
      if (raw === "-" || raw === "--") {
        dashPreserved.add(col);
        row.push(raw);
        continue;
      }
      incompatible_count += 1;
      if (incompatible_cells.length < INCOMPATIBLE_CELL_CAP) {
        incompatible_cells.push({
          row: rowIndex,
          column: col,
          value: rawStr,
          inferred_type: types[c] === "INTEGER" ? "INTEGER" : "DOUBLE",
        });
      }
      row.push(rawStr);
    }
    return row;
  });

  return {
    rows,
    diagnostics: {
      incompatible_cells,
      incompatible_count,
      ...(magnitudeExpanded.size ? { magnitude_expanded_columns: [...magnitudeExpanded] } : {}),
      ...(dashPreserved.size ? { dash_preserved_columns: [...dashPreserved] } : {}),
      ...(Object.keys(localeVotes).length ? { locale_votes: localeVotes } : {}),
      ...(percentScale.size ? { percent_scale_0_100: [...percentScale] } : {}),
    },
  };
}

/** Cap rows by cell budget, infer types lightly, return inspect payload. */
export function inspectFromTabular(
  columns: string[],
  rawRows: (string | number | boolean | null | undefined)[][],
  maxRows?: number,
  meta?: { totalRows?: number; truncated?: boolean; columnUnits?: (string | null | undefined)[] },
): {
  stats: ColumnInfo[];
  sample: QueryResult;
  diagnostics: TabularInspectDiagnostics;
} {
  columns = normalizeTabularHeaders(columns);
  const rowCap =
    maxRows ??
    Math.min(
      WEB_CSV_MAX_ROWS,
      Math.max(1000, Math.floor(WEB_CSV_CELL_BUDGET / Math.max(1, columns.length))),
    );
  const totalRows = Math.max(meta?.totalRows ?? rawRows.length, rawRows.length);
  const truncated = Boolean(meta?.truncated || rawRows.length > rowCap || totalRows > Math.min(rawRows.length, rowCap));
  const slice = rawRows.slice(0, rowCap);

  const lexemes = parseTabularLexemes(columns, slice);
  const types = inferTabularColumnTypes(columns, lexemes);
  const units = columns.map((name, c) =>
    meta?.columnUnits?.[c] ?? detectColumnUnit(name, lexemes.map((r) => r[c] ?? null)),
  );
  const { rows, diagnostics } = normalizeTabularCells(columns, lexemes, types);

  const data = { columns, types, rows, units };
  return {
    stats: statsFromData(data),
    sample: { columns, types, rows, total_rows: totalRows, ...(truncated ? { truncated: true } : {}) },
    diagnostics,
  };
}

export function mockInspect(filePath: string): { stats: ColumnInfo[]; sample: QueryResult } {
  const data = getDemoBundle().data[filePath];
  if (!data) {
    throw new Error(unknownDemoPathMessage(filePath));
  }
  const stats = statsFromData(data);
  const sample: QueryResult = {
    columns: data.columns,
    types: data.types,
    // Demo files are small — chart every row so sums and counts are true totals
    rows: data.rows,
    total_rows: data.rows.length,
  };
  return { stats, sample };
}

export function mockQuery(filePath: string, limit: number): QueryResult {
  const data = getDemoBundle().data[filePath];
  if (!data) {
    throw new Error(unknownDemoPathMessage(filePath));
  }
  return {
    columns: data.columns,
    types: data.types,
    rows: data.rows.slice(0, limit),
    total_rows: Math.min(limit, data.rows.length),
  };
}

/** True when bytes look like Excel/OOXML (often mislabeled as .csv on open-data portals). */
export function looksLikeSpreadsheetBinary(text: string): boolean {
  if (!text || text.length < 4) return false;
  // PK zip signature (xlsx/ods) — also catches UTF-8 BOM then PK
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return s.charCodeAt(0) === 0x50 && s.charCodeAt(1) === 0x4b;
}

export type CsvDelimiter = "," | "\t" | ";";

/**
 * Guess the field delimiter from the header line (outside quotes): tab for TSV
 * (TidyTuesday ships a few), semicolon for EU-style exports, else comma.
 */
export function sniffCsvDelimiter(text: string): CsvDelimiter {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let commas = 0;
  let tabs = 0;
  let semis = 0;
  let inQuotes = false;
  const end = Math.min(src.length, 64 * 1024);
  for (let i = 0; i < end; i++) {
    const ch = src[i]!;
    if (ch === '"') inQuotes = !inQuotes;
    else if (inQuotes) continue;
    else if (ch === "\n" || ch === "\r") break;
    else if (ch === ",") commas++;
    else if (ch === "\t") tabs++;
    else if (ch === ";") semis++;
  }
  if (tabs > 0 && tabs >= commas) return "\t";
  if (semis > commas) return ";";
  return ",";
}

/**
 * RFC4180-ish CSV split that keeps delimiters/newlines inside quotes.
 * Returns rows of string cells (header included as row 0).
 */
export function parseCsvRecords(
  text: string,
  delimiter: CsvDelimiter = ",",
  maxRecords?: number,
  options?: { dropIncompleteTail?: boolean },
): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  const src = trimToCompleteCsvRecords(text, options);
  const cap = maxRecords != null && maxRecords > 0 ? maxRecords : Infinity;

  for (let i = 0; i < src.length; i++) {
    if (rows.length >= cap) break;
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cur);
      cur = "";
      continue;
    }
    if (ch === "\n") {
      row.push(cur);
      cur = "";
      if (row.some((c) => c.trim() !== "")) {
        rows.push(row);
        if (rows.length >= cap) break;
      }
      row = [];
      continue;
    }
    if (ch === "\r") continue;
    cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

/**
 * Drop a trailing incomplete record when mid-quote (or when Range-truncated).
 * Complete files without a final `\n` keep their last record.
 */
export function trimToCompleteCsvRecords(
  text: string,
  options?: { dropIncompleteTail?: boolean },
): string {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let inQuotes = false;
  let lastSafe = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (ch === '"') {
      if (inQuotes && src[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if ((ch === "\n" || ch === "\r") && !inQuotes) {
      let end = i + 1;
      if (ch === "\r" && src[i + 1] === "\n") end = i + 2;
      lastSafe = end;
    }
  }
  // Always drop a mid-quoted tail (Range cut mid-field).
  if (inQuotes && lastSafe > 0) return src.slice(0, lastSafe);
  // Only drop an unquoted partial last line when the fetch was truncated.
  if (options?.dropIncompleteTail && lastSafe > 0 && lastSafe < src.length) {
    return src.slice(0, lastSafe);
  }
  return src;
}

const NULLISH_TOKENS = new Set([
  "n/a",
  "na",
  "n.a.",
  "#n/a",
  "#value!",
  "#ref!",
  "#div/0!",
  "..",
  "—",
  "–",
  "--",
  "-",
  "?",
  "null",
  "none",
  "nil",
  "nan",
  "(blank)",
  "missing",
]);

export function isNullishCsvToken(raw: string): boolean {
  const t = raw.trim().toLowerCase();
  return t === "" || NULLISH_TOKENS.has(t);
}

/** Coerce CSV cell → number when it looks numeric (gov data often uses "1,203,514", "$1.2M", "14.5%", EU "1.234,56"). */
export function coerceCsvNumber(raw: string, locale: "us" | "eu" = "us"): number | null {
  // U+2212 (typographic minus) shows up in exported finance sheets.
  let s = raw.trim().replace(/\u2212/g, "-");
  if (!s || isNullishCsvToken(s)) return null;
  let accountingNeg = false;
  if (/^\(\s*[$£€¥₹]?[0-9,.\s%KMBkmb]+\)$/.test(s)) {
    accountingNeg = true;
    s = s.slice(1, -1).trim();
  }
  if (/^0x[0-9a-f]+$/i.test(s) || /^[+-]?0[0-7]+$/i.test(s)) return null;
  // A sign may sit before or after the currency symbol: -$1,234 / $-1,234 / +€5 / 1,234 €.
  s = s.replace(/\s*[$£€¥₹]\s*$/, "").trim();
  const signed = /^([+-]?)\s*[$£€¥₹]?\s*([+-]?)([\s\S]*)$/.exec(s)!;
  if (signed[1] && signed[2]) return null;
  const sign = signed[1] || signed[2];
  s = signed[3]!.replace(/%$/, "").replace(/\u00a0/g, "").replace(/ /g, "").trim();
  // Shorthand financial magnitudes ($1.2M, 500K, 2.3B)
  let mult = 1;
  const mag = /^([0-9.,]+)([KMB])$/i.exec(s);
  if (mag) {
    s = mag[1]!;
    const unit = mag[2]!.toUpperCase();
    mult = unit === "K" ? 1e3 : unit === "M" ? 1e6 : 1e9;
  }
  if (locale === "eu") {
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else if (/^\d+,\d+$/.test(s)) {
      s = s.replace(",", ".");
    }
  } else {
    // US thousands: 1,234,567.89 (a leading "0," group is a decimal comma, e.g. EU 0,125)
    if (/^(?!0,)\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
      s = s.replace(/,/g, "");
    } else if (/^\d{1,3}(\.\d{3}){2,}(,\d+)?$/.test(s)) {
      // EU thousands with ≥2 groups: 1.234.567 or 1.234.567,89
      // (do NOT treat 72.923 / 30.405 as thousands — those are US decimals)
      s = s.replace(/\./g, "").replace(",", ".");
    } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) {
      // EU: 1.234,56
      s = s.replace(/\./g, "").replace(",", ".");
    } else if (/^\d+,\d+$/.test(s)) {
      // Decimal comma without thousands grouping: 10,9
      s = s.replace(",", ".");
    }
  }
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(s)) return null;
  const n = Number(sign === "-" ? `-${s}` : s) * mult;
  if (!Number.isFinite(n)) return null;
  return accountingNeg ? -Math.abs(n) : n;
}

/**
 * Rows kept in the browser are bounded by cells (rows × columns), not a fixed row
 * count, so a narrow 4-column series loads whole while a 79-column file still fits
 * in phone memory. Charts aggregate over every kept row.
 */
export const WEB_CSV_CELL_BUDGET = 1_500_000;
export const WEB_CSV_MAX_ROWS = 60_000;

function countApproxCsvLines(text: string): number {
  let lines = 0;
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "\n" && !inQuotes) lines++;
  }
  if (text.length > 0 && text[text.length - 1] !== "\n") lines++;
  return Math.max(0, lines - 1);
}

export function parseCsvToInspectResult(
  _name: string,
  text: string,
  maxRows?: number,
  options?: { dropIncompleteTail?: boolean },
): { stats: ColumnInfo[]; sample: QueryResult; diagnostics: TabularInspectDiagnostics } {
  if (looksLikeSpreadsheetBinary(text)) {
    throw new Error(
      "This download is an Excel workbook (xlsx), not CSV. Pick a CSV resource, or export CSV from the portal.",
    );
  }

  const parseOpts = options?.dropIncompleteTail ? { dropIncompleteTail: true } : undefined;
  const delimiter = sniffCsvDelimiter(text);
  const previewRows = parseCsvRecords(text, delimiter, 2, parseOpts);
  const colCount = Math.max(1, previewRows[0]?.length ?? 1);
  const rowCap =
    maxRows ??
    Math.min(WEB_CSV_MAX_ROWS, Math.max(1, Math.floor(WEB_CSV_CELL_BUDGET / colCount)) + 1);
  const records = parseCsvRecords(text, delimiter, rowCap + 1, parseOpts);
  if (records.length === 0) {
    return {
      stats: [],
      sample: { columns: [], types: [], rows: [], total_rows: 0 },
      diagnostics: { incompatible_cells: [], incompatible_count: 0 },
    };
  }

  const columns = records[0]!.map((c) => c.trim());
  const dataRowCap = Math.max(1, rowCap - 1);
  const body = records.slice(1);
  const truncated = body.length > dataRowCap;
  const kept = truncated ? body.slice(0, dataRowCap) : body;
  // Prefer quote-aware record count over naïve line counting when truncated.
  const totalRows = truncated
    ? Math.max(body.length, kept.length, countApproxCsvLines(text))
    : kept.length;
  return inspectFromTabular(columns, kept, dataRowCap, { totalRows, truncated });
}

const WIDE_YEAR_RE = /^(19|20)\d{2}$/;
const WIDE_MONTH_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|tember|ober|ember)?(?:[\s_-]*(?:\d{2}|\d{4}))?$/i;
const WIDE_YM_RE = /^(19|20)\d{2}[-/](0[1-9]|1[0-2])$/;
const WIDE_QUARTER_RE = /^(?:(19|20)\d{2}[\s_-]*Q[1-4]|Q[1-4][\s_-]*(19|20)\d{2})$/i;

/** Detect wide-format tables with ≥4 time-labeled columns (e.g. 2019..2024 or Jan..Dec). */
export function detectWideTimeColumns(
  columns: string[],
  types: string[],
): { periodColumns: string[]; idColumns: string[]; label: "year" | "month" | "period" } | null {
  const isNumericType = (t: string | undefined) =>
    ["DOUBLE", "INTEGER", "BIGINT", "FLOAT", "DECIMAL", "REAL"].some((n) =>
      (t ?? "").toUpperCase().includes(n),
    );
  const yearCols: string[] = [];
  const monthCols: string[] = [];
  const otherCols: string[] = [];
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i]!.trim();
    if (!isNumericType(types[i])) continue;
    if (WIDE_YEAR_RE.test(col)) yearCols.push(columns[i]!);
    else if (WIDE_MONTH_RE.test(col) || WIDE_YM_RE.test(col)) monthCols.push(columns[i]!);
    else if (WIDE_QUARTER_RE.test(col)) otherCols.push(columns[i]!);
  }
  let periodColumns: string[] = [];
  let label: "year" | "month" | "period" = "period";
  if (yearCols.length >= 4) {
    periodColumns = yearCols;
    label = "year";
  } else if (monthCols.length >= 4) {
    periodColumns = monthCols;
    label = "month";
  } else if (otherCols.length >= 4) {
    periodColumns = otherCols;
    label = "period";
  } else {
    return null;
  }
  const periodSet = new Set(periodColumns);
  const idColumns = columns.filter((c) => !periodSet.has(c));
  if (idColumns.length === 0) return null;
  return { periodColumns, idColumns, label };
}

/** Unpivot (melt) wide time columns into a tidy long QueryResult + ColumnInfo[]. */
export function unpivotWideTable(
  sample: QueryResult,
  periodColumns: string[],
  periodName = "period",
  valueName = "value",
): { stats: ColumnInfo[]; sample: QueryResult } {
  const periodSet = new Set(periodColumns);
  const idIndices = sample.columns
    .map((c, idx) => (!periodSet.has(c) ? idx : -1))
    .filter((idx) => idx >= 0);
  const periodIndices = periodColumns
    .map((c) => sample.columns.indexOf(c))
    .filter((idx) => idx >= 0);

  const outCols = [...idIndices.map((i) => sample.columns[i]!), periodName, valueName];
  const outRows: (string | number | boolean | null)[][] = [];
  for (const row of sample.rows) {
    const idVals = idIndices.map((i) => row[i] ?? null);
    for (const pIdx of periodIndices) {
      const val = row[pIdx] ?? null;
      if (val === null || val === "") continue;
      outRows.push([...idVals, sample.columns[pIdx]!, val]);
      if (outRows.length >= WEB_CSV_MAX_ROWS) break;
    }
    if (outRows.length >= WEB_CSV_MAX_ROWS) break;
  }
  const { stats, sample: nextSample } = inspectFromTabular(outCols, outRows);
  return { stats, sample: nextSample };
}
