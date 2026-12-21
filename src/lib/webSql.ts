// =================================================================
// Loom — On-demand browser SQL via lazy @duckdb/duckdb-wasm (3.04)
// =================================================================
// Dynamically imports @duckdb/duckdb-wasm ONLY when a user executes SQL
// on Web / iOS / Android (or on combination:// / fallback files).
// Zero initial bundle overhead.
// =================================================================

import type { QueryResult } from "./queryTypes";
import { validateQuery } from "./queryValidate";

export function escapeSqlIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Wrap a validated read-only SELECT / WITH query with a bounded LIMIT if missing. */
export function buildWebSqlLimited(sql: string, limit: number): string {
  const safeLimit = Math.max(1, Math.min(50_000, Math.floor(limit)));
  const core = sql.trim().replace(/;+\s*$/, "");
  if (/\bLIMIT\s+\d+(?:\s+OFFSET\s+\d+)?\s*$/i.test(core)) {
    return core;
  }
  return `SELECT * FROM (${core}) AS _loom_sub LIMIT ${safeLimit}`;
}

type DuckDbInstance = {
  db: import("@duckdb/duckdb-wasm").AsyncDuckDB;
  conn: import("@duckdb/duckdb-wasm").AsyncDuckDBConnection;
};

let instancePromise: Promise<DuckDbInstance> | null = null;

async function getWebDuckDb(): Promise<DuckDbInstance> {
  if (instancePromise) return instancePromise;
  instancePromise = (async () => {
    const duckdb = await import("@duckdb/duckdb-wasm/dist/duckdb-browser.mjs");
    const bundles = duckdb.getJsDelivrBundles();
    const bundle = await duckdb.selectBundle(bundles);
    if (!bundle.mainWorker) {
      throw new Error("Browser SQL worker bundle unavailable.");
    }
    const workerUrl = URL.createObjectURL(
      new Blob([`importScripts("${bundle.mainWorker}");`], { type: "text/javascript" }),
    );
    const worker = new Worker(workerUrl);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
    URL.revokeObjectURL(workerUrl);
    const conn = await db.connect();
    return { db, conn };
  })().catch((err) => {
    instancePromise = null;
    throw err;
  });
  return instancePromise;
}

function rowsToNdjson(columns: string[], rows: QueryResult["rows"]): string {
  const lines: string[] = new Array(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < columns.length; c++) {
      obj[columns[c]!] = row[c] ?? null;
    }
    lines[r] = JSON.stringify(obj);
  }
  return lines.join("\n");
}

function normalizeArrowCell(v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean" || typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "bigint") {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : v.toString();
  }
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/**
 * Execute a validated read-only SQL query against an in-memory dataset snapshot
 * inside a lazy-loaded DuckDB-WASM Web Worker.
 */
export async function runWebSqlQuery(
  tableName: string,
  data: QueryResult,
  sql: string,
  limit = 10_000,
): Promise<QueryResult> {
  const check = validateQuery(sql);
  if (!check.valid) throw new Error(check.error ?? "Invalid SQL query");

  const { db, conn } = await getWebDuckDb();
  const safeTable = tableName.replace(/[^a-zA-Z0-9_]/g, "_") || "loom_active";
  const fileKey = `loom_tmp_${Date.now().toString(36)}.ndjson`;
  const ndjson = rowsToNdjson(data.columns, data.rows);
  await db.registerFileText(fileKey, ndjson);
  try {
    await conn.query(
      `CREATE OR REPLACE TABLE ${escapeSqlIdent(safeTable)} AS SELECT * FROM read_json_auto('${fileKey}', format='newline_delimited')`,
    );
    const execSql = buildWebSqlLimited(sql, limit);
    const table = await conn.query(execSql);
    const fields = table.schema.fields;
    const columns = fields.map((f) => f.name);
    const types = fields.map((f) => String(f.type));
    const rows: QueryResult["rows"] = [];
    for (let i = 0; i < table.numRows; i++) {
      const rowObj = table.get(i);
      const row: (string | number | boolean | null)[] = new Array(columns.length);
      for (let c = 0; c < columns.length; c++) {
        row[c] = normalizeArrowCell(rowObj?.[columns[c]!]);
      }
      rows.push(row);
    }
    return {
      columns,
      types,
      rows,
      total_rows: rows.length,
      truncated: rows.length >= limit,
    };
  } finally {
    await conn.query(`DROP TABLE IF EXISTS ${escapeSqlIdent(safeTable)}`).catch(() => {});
    await db.dropFile(fileKey).catch(() => {});
  }
}
