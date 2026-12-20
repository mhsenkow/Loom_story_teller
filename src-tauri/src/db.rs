// =================================================================
// Loom — DuckDB Integration
// =================================================================
// Wraps an in-process DuckDB connection with helpers for:
//   1. Scanning local folders for .parquet, .csv, .json/.ndjson/.jsonl,
//      .xlsx, and .db/.sqlite files (SQLite = one entry per table once the
//      sqlite_scanner helper ships; until then one entry per file that
//      explains why it can't open)
//   2. Running analytic queries over those files
//   3. Returning schema + row-count metadata
//
// DuckDB runs in-process (no server) — perfect for local-first.
// =================================================================

use duckdb::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Escape a path for use inside single-quoted SQL strings.
pub(crate) fn escape_path_for_sql(path: &str) -> String {
    path.replace('\'', "''")
}

const NEEDS_HELPER_MSG: &str = "This file type needs a signed DuckDB helper Loom doesn't ship yet (avoids macOS Gatekeeper blocks). Open a CSV for now, or export CSV from your tool.";

/// SQLite database file, or a "file|table" entry from a SQLite scan.
pub(crate) fn is_sqlite_path(file_path: &str) -> bool {
    let lower = file_path.to_ascii_lowercase();
    file_path.contains('|')
        || lower.ends_with(".db")
        || lower.ends_with(".sqlite")
        || lower.ends_with(".sqlite3")
}

/// Friendlier copy when Parquet/JSON/Excel/SQLite fail without network-installed extensions.
pub(crate) fn map_duckdb_file_err(err: impl std::fmt::Display, file_path: &str) -> String {
    let msg = err.to_string();
    let lower = msg.to_lowercase();
    let path_lower = file_path.to_ascii_lowercase();
    let needs_helper = path_lower.ends_with(".parquet")
        || path_lower.ends_with(".xlsx")
        || path_lower.ends_with(".json")
        || path_lower.ends_with(".ndjson")
        || path_lower.ends_with(".jsonl")
        || is_sqlite_path(file_path);
    // Match DuckDB "function/extension missing" noise — not every "not found" path miss.
    let missing_helper = lower.contains("extension")
        || lower.contains("autoload")
        || lower.contains("autoinstall")
        || lower.contains("table function")
        || lower.contains("catalog error")
        || lower.contains("read_parquet")
        || lower.contains("read_json")
        || lower.contains("read_xlsx");
    if needs_helper && missing_helper {
        return NEEDS_HELPER_MSG.into();
    }
    msg
}

/// Stop DuckDB from downloading / dlopening unsigned community extensions (Gatekeeper).
pub(crate) fn disable_extension_auto_fetch(conn: &Connection) -> Result<(), duckdb::Error> {
    // Prefer SET; fall back to older aliases if a build renames them.
    for sql in [
        "SET autoinstall_known_extensions = false",
        "SET autoload_known_extensions = false",
        "SET allow_unsigned_extensions = false",
        "SET allow_community_extensions = false",
    ] {
        match conn.execute_batch(sql) {
            Ok(()) => {}
            Err(e) => {
                // Unknown setting on older builds — keep going; other SETs may still apply.
                log::debug!("duckdb setting skipped ({sql}): {e}");
            }
        }
    }
    Ok(())
}

/// Compute the table expression (read_* or sqlite_src.main."table") for a file path.
/// Used by table_expr and testable without a DB connection.
pub(crate) fn table_expr_for_path(file_path: &str) -> String {
    if file_path.contains('|') {
        let (_path, table) = file_path.split_once('|').unwrap_or((file_path, ""));
        let table_escaped = table.replace('"', "\"\"");
        format!(r#"sqlite_src.main."{}""#, table_escaped)
    } else {
        let escaped = escape_path_for_sql(file_path);
        let lower = file_path.to_ascii_lowercase();
        if lower.ends_with(".parquet") {
            format!("read_parquet('{}')", escaped)
        } else if lower.ends_with(".csv") || lower.ends_with(".tsv") {
            format!("read_csv_auto('{}')", escaped)
        } else if lower.ends_with(".json")
            || lower.ends_with(".ndjson")
            || lower.ends_with(".jsonl")
        {
            format!("read_json_auto('{}')", escaped)
        } else if lower.ends_with(".xlsx") {
            format!("read_xlsx('{}')", escaped)
        } else {
            format!("read_csv_auto('{}')", escaped)
        }
    }
}

/// Thread-safe wrapper around DuckDB connection.
/// Managed as Tauri state so all commands share one instance.
pub struct LoomDb {
    pub conn: Mutex<Connection>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub row_count: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ColumnInfo {
    pub name: String,
    pub data_type: String,
    pub null_count: u64,
    pub distinct_count: u64,
    pub min_value: Option<String>,
    pub max_value: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct QueryResult {
    pub columns: Vec<String>,
    pub types: Vec<String>,
    pub rows: Vec<Vec<serde_json::Value>>,
    pub total_rows: u64,
    /// True when the returned rows are a capped sample of a larger table/query.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
}

fn lock_conn(conn: &Mutex<Connection>) -> std::sync::MutexGuard<'_, Connection> {
    match conn.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn should_skip_scan_path(path: &Path) -> bool {
    path.components().any(|c| {
        let s = c.as_os_str().to_string_lossy();
        matches!(
            s.as_ref(),
            "node_modules" | ".git" | "target" | "__pycache__" | ".next" | "out"
        )
    })
}

impl LoomDb {
    pub(crate) fn lock_connection(&self) -> std::sync::MutexGuard<'_, Connection> {
        lock_conn(&self.conn)
    }

    /// Clone the shared in-memory connection so long scans don't block polls.
    pub fn with_cloned_conn<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&Connection) -> Result<T, String>,
    {
        let conn = {
            let guard = lock_conn(&self.conn);
            guard.try_clone().map_err(|e| e.to_string())?
        };
        f(&conn)
    }

    pub fn open_or_memory(path: Option<&Path>) -> Result<Self, duckdb::Error> {
        let conn = if let Some(p) = path {
            if let Some(parent) = p.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            match Connection::open(p) {
                Ok(c) => {
                    disable_extension_auto_fetch(&c)?;
                    log::info!(target: "loom", "Opened persistent DuckDB at {}", p.display());
                    c
                }
                Err(e) => {
                    log::warn!(
                        target: "loom",
                        "Failed to open persistent DuckDB at {}: {e}; falling back to in-memory",
                        p.display()
                    );
                    let c = Connection::open_in_memory()?;
                    disable_extension_auto_fetch(&c)?;
                    c
                }
            }
        } else {
            let c = Connection::open_in_memory()?;
            disable_extension_auto_fetch(&c)?;
            c
        };
        // Bound DuckDB RAM and spill large sorts/joins to temp_directory safely.
        let temp_dir = std::env::temp_dir().join("loom-duckdb");
        let _ = std::fs::create_dir_all(&temp_dir);
        let temp_sql = format!(
            "SET memory_limit = '2GB'; SET temp_directory = '{}';",
            escape_path_for_sql(&temp_dir.to_string_lossy())
        );
        if let Err(e) = conn.execute_batch(&temp_sql) {
            log::debug!("duckdb resource settings skipped: {e}");
        }
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    #[cfg(test)]
    pub fn new() -> Result<Self, duckdb::Error> {
        Self::open_or_memory(None)
    }

    const MAX_SCAN_DEPTH: usize = 8;
    const MAX_SCAN_FILES: usize = 2_000;
    const MAX_EAGER_COUNT_BYTES: u64 = 10 * 1024 * 1024;

    fn walk_folder_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
        if depth >= Self::MAX_SCAN_DEPTH || out.len() >= Self::MAX_SCAN_FILES {
            return;
        }
        let Ok(read_dir) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in read_dir.flatten() {
            if out.len() >= Self::MAX_SCAN_FILES {
                return;
            }
            let path = entry.path();
            if should_skip_scan_path(&path) {
                continue;
            }
            if path.is_dir() {
                Self::walk_folder_files(&path, depth + 1, out);
            } else if path.is_file() {
                out.push(path);
            }
        }
    }

    /// Discover data files in a folder (recursive, case-insensitive extensions):
    /// parquet, csv, tsv, json/ndjson/jsonl, xlsx, db/sqlite.
    pub fn scan_folder(&self, folder: &Path) -> Result<Vec<FileEntry>, String> {
        let mut entries = Vec::new();
        let mut files = Vec::new();
        Self::walk_folder_files(folder, 0, &mut files);

        for path_result in files {
            let ext = path_result
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .unwrap_or_default();
            match ext.as_str() {
                "parquet" | "csv" | "tsv" | "json" | "ndjson" | "jsonl" | "xlsx" => {
                    if let Ok(e) =
                        self.with_cloned_conn(|conn| Self::probe_file(conn, &path_result, &ext))
                    {
                        entries.push(e);
                    }
                }
                "db" | "sqlite" | "sqlite3" => match Self::probe_sqlite(&path_result) {
                    Ok(mut sqlite_entries) => entries.append(&mut sqlite_entries),
                    Err(_) => entries.push(Self::unprobed_sqlite_entry(&path_result)),
                },
                _ => {}
            }
        }

        entries.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(entries)
    }

    fn probe_file(conn: &Connection, path: &PathBuf, ext: &str) -> Result<FileEntry, String> {
        let path_str = path.to_string_lossy().to_string();
        let escaped = escape_path_for_sql(&path_str);
        let size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);

        // CSV/TSV are built-in — COUNT at mount for smaller files so the sidebar isn't
        // stuck on "0 rows", without freezing on huge files (counted lazily on inspect).
        // Parquet/json/xlsx need signed helpers we don't autoinstall (Gatekeeper).
        let row_count: u64 = match ext {
            "csv" | "tsv" => {
                if size_bytes <= Self::MAX_EAGER_COUNT_BYTES {
                    let count_sql = format!("SELECT COUNT(*) FROM read_csv_auto('{}')", escaped);
                    conn.query_row(&count_sql, params![], |row| row.get(0))
                        .map(|v: i64| v as u64)
                        .unwrap_or(0)
                } else {
                    0
                }
            }
            "parquet" | "json" | "ndjson" | "jsonl" | "xlsx" => 0,
            _ => return Err(format!("Unsupported file type: {}", ext)),
        };

        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();

        Ok(FileEntry {
            path: path_str,
            name,
            extension: ext.to_string(),
            row_count,
            size_bytes,
        })
    }

    fn unprobed_sqlite_entry(path: &Path) -> FileEntry {
        FileEntry {
            path: path.to_string_lossy().to_string(),
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default(),
            extension: "sqlite".to_string(),
            row_count: 0,
            size_bytes: std::fs::metadata(path).map(|m| m.len()).unwrap_or(0),
        }
    }

    /// For a SQLite file, attach and list tables; return one FileEntry per table.
    /// path in each entry is "file_path|table_name" for use in table_expr.
    fn probe_sqlite(path: &PathBuf) -> Result<Vec<FileEntry>, String> {
        let path_str = path.to_string_lossy().to_string();
        let size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        let file_stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "db".to_string());

        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        // ATTACH autoloads sqlite_scanner — on a fresh connection that would download an
        // unsigned extension, which Gatekeeper flags as malware (Mac App Store rejection).
        disable_extension_auto_fetch(&conn).map_err(|e| e.to_string())?;
        let escaped = escape_path_for_sql(&path_str);
        conn.execute_batch(&format!("ATTACH '{}' AS sqlite_probe;", escaped))
            .map_err(|e| e.to_string())?;

        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_probe.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let tables: Vec<String> = rows.filter_map(Result::ok).collect();

        let table_escaped = |t: &str| t.replace('"', "\"\"");
        let mut entries = Vec::new();
        for table in &tables {
            let composite_path = format!("{}|{}", path_str, table);
            let name = format!("{}.{}", file_stem, table);
            let row_count = conn
                .query_row(
                    &format!(
                        "SELECT COUNT(*) FROM sqlite_probe.\"{}\"",
                        table_escaped(table)
                    ),
                    params![],
                    |row| row.get::<_, i64>(0),
                )
                .map(|n| n as u64)
                .unwrap_or(0);
            entries.push(FileEntry {
                path: composite_path,
                name,
                extension: "sqlite".to_string(),
                row_count,
                size_bytes,
            });
        }
        let _ = conn.execute_batch("DETACH sqlite_probe;");
        Ok(entries)
    }

    /// Run a SQL query scoped to a specific file.
    pub fn query_file(
        &self,
        file_path: &str,
        sql: &str,
        limit: u32,
    ) -> Result<QueryResult, String> {
        self.with_cloned_conn(|conn| Self::query_inner(conn, file_path, sql, limit))
    }

    /// Get column-level statistics for a file.
    pub fn get_column_stats(&self, file_path: &str) -> Result<Vec<ColumnInfo>, String> {
        self.with_cloned_conn(|conn| Self::column_stats_inner(conn, file_path))
    }

    /// Combined: stats + sample rows in a single lock acquisition.
    /// Materializes `loom_active` once for files <= 100 MB so stats, sample, and
    /// COUNT(*) share one CSV parse instead of re-reading disk 4 times.
    pub fn inspect_file(
        &self,
        file_path: &str,
        sample_limit: u32,
    ) -> Result<(Vec<ColumnInfo>, QueryResult), String> {
        self.with_cloned_conn(|conn| {
            Self::ensure_sqlite_attached(conn, file_path)?;
            let table_expr = Self::table_expr(file_path);
            let file_size = std::fs::metadata(file_path).map(|m| m.len()).unwrap_or(0);
            let materialize = !file_path.contains('|') && file_size <= 100 * 1024 * 1024;
            let create_sql = if materialize {
                format!(
                    "DROP VIEW IF EXISTS loom_active; CREATE OR REPLACE TEMP TABLE loom_active AS SELECT * FROM {}",
                    table_expr
                )
            } else {
                format!(
                    "DROP TABLE IF EXISTS loom_active; CREATE OR REPLACE TEMP VIEW loom_active AS SELECT * FROM {}",
                    table_expr
                )
            };
            conn.execute_batch(&create_sql)
                .map_err(|e| map_duckdb_file_err(e, file_path))?;

            let stats = crate::query_engine::column_stats_for_table(conn, "loom_active")?;
            let mut sample = crate::query_engine::run_user_query(
                conn,
                "SELECT * FROM loom_active",
                sample_limit,
                "SELECT * FROM loom_active LIMIT {limit}",
            )?;
            // Sample LIMIT must not masquerade as the table size (Explorer "0 rows" / "N of N").
            let total: u64 = conn
                .query_row("SELECT COUNT(*) FROM loom_active", params![], |r| {
                    r.get::<_, i64>(0)
                })
                .map(|n| n as u64)
                .unwrap_or(sample.rows.len() as u64);
            sample.total_rows = total;
            if (sample.rows.len() as u64) < total {
                sample.truncated = Some(true);
            }
            Ok((stats, sample))
        })
    }

    /// For SQLite (path format "file_path|table_name"), attach the DB so table_expr can reference it.
    fn ensure_sqlite_attached(conn: &Connection, file_path: &str) -> Result<(), String> {
        if !file_path.contains('|') {
            // A whole-file entry from a failed SQLite probe: don't let it fall
            // through to read_csv_auto and show binary noise as rows.
            if is_sqlite_path(file_path) {
                return Err(NEEDS_HELPER_MSG.into());
            }
            return Ok(());
        }
        let (db_path, _table) = file_path
            .split_once('|')
            .ok_or_else(|| "Invalid SQLite path".to_string())?;
        if db_path.trim().is_empty() {
            return Err("SQLite path is empty".to_string());
        }
        let escaped = escape_path_for_sql(db_path);
        conn.execute_batch("DETACH IF EXISTS sqlite_src;")
            .map_err(|e| e.to_string())?;
        conn.execute_batch(&format!("ATTACH '{}' AS sqlite_src;", escaped))
            .map_err(|e| map_duckdb_file_err(e, file_path))?;
        Ok(())
    }

    fn table_expr(file_path: &str) -> String {
        table_expr_for_path(file_path)
    }

    fn column_stats_inner(conn: &Connection, file_path: &str) -> Result<Vec<ColumnInfo>, String> {
        Self::ensure_sqlite_attached(conn, file_path)?;
        let table_expr = Self::table_expr(file_path);
        conn.execute_batch(&format!(
            "CREATE OR REPLACE TEMP VIEW loom_active AS SELECT * FROM {}",
            table_expr
        ))
        .map_err(|e| map_duckdb_file_err(e, file_path))?;
        crate::query_engine::column_stats_for_table(conn, "loom_active")
    }

    fn query_inner(
        conn: &Connection,
        file_path: &str,
        sql: &str,
        limit: u32,
    ) -> Result<QueryResult, String> {
        crate::sql_policy::validate_user_sql(sql)?;
        Self::ensure_sqlite_attached(conn, file_path)?;
        let table_expr = Self::table_expr(file_path);

        let file_size = std::fs::metadata(file_path).map(|m| m.len()).unwrap_or(0);
        let materialize = !file_path.contains('|') && file_size <= 100 * 1024 * 1024;
        let create_sql = if materialize {
            format!(
                "DROP VIEW IF EXISTS loom_active; CREATE OR REPLACE TEMP TABLE loom_active AS SELECT * FROM {}",
                table_expr
            )
        } else {
            format!(
                "DROP TABLE IF EXISTS loom_active; CREATE OR REPLACE TEMP VIEW loom_active AS SELECT * FROM {}",
                table_expr
            )
        };
        conn.execute_batch(&create_sql)
            .map_err(|e| map_duckdb_file_err(e, file_path))?;
        if materialize {
            // Lock down external file/network access on materialized user-query connections.
            let _ = conn.execute_batch("SET enable_external_access = false;");
        }

        crate::query_engine::run_user_query(
            conn,
            sql,
            limit,
            "SELECT * FROM loom_active LIMIT {limit}",
        )
    }
}

fn json_i64_lossless(i: i64) -> serde_json::Value {
    if i.abs() > crate::query_engine::JS_MAX_SAFE_INTEGER {
        serde_json::Value::String(i.to_string())
    } else {
        serde_json::json!(i)
    }
}

fn json_u64_lossless(i: u64) -> serde_json::Value {
    if i > crate::query_engine::JS_MAX_SAFE_INTEGER as u64 {
        serde_json::Value::String(i.to_string())
    } else {
        serde_json::json!(i)
    }
}

fn json_i128_lossless(i: i128) -> serde_json::Value {
    if i.abs() > crate::query_engine::JS_MAX_SAFE_INTEGER as i128 {
        serde_json::Value::String(i.to_string())
    } else if i >= i64::MIN as i128 && i <= i64::MAX as i128 {
        serde_json::json!(i as i64)
    } else {
        serde_json::Value::String(i.to_string())
    }
}

fn duckdb_value_to_json_inner(val: duckdb::types::Value) -> serde_json::Value {
    use duckdb::types::Value;
    match val {
        Value::List(items) => {
            serde_json::Value::Array(items.into_iter().map(duckdb_value_to_json).collect())
        }
        Value::Array(items) => {
            serde_json::Value::Array(items.into_iter().map(duckdb_value_to_json).collect())
        }
        Value::Struct(fields) => {
            let mut map = serde_json::Map::new();
            for (k, v) in fields.iter() {
                map.insert(k.clone(), duckdb_value_to_json(v.clone()));
            }
            serde_json::Value::Object(map)
        }
        Value::Map(fields) => {
            let mut map = serde_json::Map::new();
            for (k, v) in fields.iter() {
                let key = match k {
                    Value::Text(s) => s.clone(),
                    other => format!("{:?}", other),
                };
                map.insert(key, duckdb_value_to_json(v.clone()));
            }
            serde_json::Value::Object(map)
        }
        Value::Blob(bytes) => {
            use base64::Engine;
            serde_json::Value::String(base64::engine::general_purpose::STANDARD.encode(bytes))
        }
        Value::Time64(unit, v) => {
            let micros = unit.to_micros(v);
            let secs = micros.div_euclid(1_000_000);
            let micro = micros.rem_euclid(1_000_000);
            serde_json::Value::String(format!(
                "{:02}:{:02}:{:02}.{:06}",
                (secs / 3600) % 24,
                (secs / 60) % 60,
                secs % 60,
                micro
            ))
        }
        Value::Interval {
            months,
            days,
            nanos,
        } => serde_json::Value::String(format!("P{}M{}DT{}S", months, days, nanos as f64 / 1e9)),
        Value::Enum(s) => serde_json::Value::String(s),
        Value::Union(inner) => duckdb_value_to_json(*inner),
        other => duckdb_value_to_json_inner_scalar(other),
    }
}

fn duckdb_value_to_json_inner_scalar(val: duckdb::types::Value) -> serde_json::Value {
    match val {
        duckdb::types::Value::Null => serde_json::Value::Null,
        duckdb::types::Value::Boolean(b) => serde_json::Value::Bool(b),
        duckdb::types::Value::TinyInt(i) => serde_json::json!(i),
        duckdb::types::Value::SmallInt(i) => serde_json::json!(i),
        duckdb::types::Value::Int(i) => serde_json::json!(i),
        duckdb::types::Value::BigInt(i) => json_i64_lossless(i),
        duckdb::types::Value::Float(f) => serde_json::json!(f),
        duckdb::types::Value::Double(f) => serde_json::json!(f),
        duckdb::types::Value::Text(s) => serde_json::Value::String(s),
        duckdb::types::Value::HugeInt(i) => json_i128_lossless(i),
        duckdb::types::Value::UTinyInt(i) => serde_json::json!(i),
        duckdb::types::Value::USmallInt(i) => serde_json::json!(i),
        duckdb::types::Value::UInt(i) => serde_json::json!(i),
        duckdb::types::Value::UBigInt(i) => json_u64_lossless(i),
        duckdb::types::Value::Decimal(d) => d
            .to_string()
            .parse::<f64>()
            .map(|f| serde_json::json!(f))
            .unwrap_or_else(|_| serde_json::Value::String(d.to_string())),
        duckdb::types::Value::Timestamp(unit, v) => {
            let micros = unit.to_micros(v);
            let secs = micros.div_euclid(1_000_000);
            let millis = micros.rem_euclid(1_000_000) / 1000;
            let ts = crate::sources::fmt_ts(secs).replacen(' ', "T", 1);
            serde_json::Value::String(format!("{}.{:03}Z", ts, millis))
        }
        duckdb::types::Value::Date32(days) => {
            serde_json::Value::String(crate::sources::fmt_date(days as i64))
        }
        other => serde_json::Value::String(format!("{:?}", other)),
    }
}

pub(crate) fn duckdb_value_to_json(val: duckdb::types::Value) -> serde_json::Value {
    duckdb_value_to_json_inner(val)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_path_for_sql_doubles_single_quotes() {
        assert_eq!(escape_path_for_sql("/foo/bar"), "/foo/bar");
        assert_eq!(escape_path_for_sql("/foo's/bar"), "/foo''s/bar");
        assert_eq!(escape_path_for_sql("'"), "''");
    }

    fn setting_value(conn: &Connection, name: &str) -> String {
        let mut stmt = conn
            .prepare("SELECT value FROM duckdb_settings() WHERE name = ?")
            .expect("prepare");
        stmt.query_row(params![name], |r| r.get::<_, String>(0))
            .unwrap_or_else(|e| format!("ERR:{e}"))
    }

    #[test]
    fn map_duckdb_file_err_explains_missing_helpers() {
        let msg = map_duckdb_file_err(
            "Catalog Error: Table Function with name read_parquet does not exist!",
            "/data/x.parquet",
        );
        assert!(msg.contains("CSV"), "got: {msg}");
        assert!(!msg.to_lowercase().contains("catalog error"));
    }

    #[test]
    fn every_connection_disables_extension_fetch() {
        // A fresh DuckDB connection autoinstalls unsigned extensions on first use
        // (e.g. ATTACH → sqlite_scanner); Gatekeeper reports that as malware.
        let src = include_str!("db.rs");
        let body = src.split("#[cfg(test)]").next().unwrap();
        for (i, _) in body.match_indices("Connection::open") {
            let window = &body[i..(i + 700).min(body.len())];
            assert!(
                window.contains("disable_extension_auto_fetch"),
                "connection opened without disable_extension_auto_fetch: {}",
                &body[i..(i + 80).min(body.len())]
            );
        }
    }

    #[test]
    fn new_disables_extension_autoinstall() {
        let db = LoomDb::new().expect("LoomDb::new");
        let conn = db.lock_connection();
        let autoinstall = setting_value(&conn, "autoinstall_known_extensions");
        let autoload = setting_value(&conn, "autoload_known_extensions");
        let community = setting_value(&conn, "allow_community_extensions");
        assert!(
            autoinstall.eq_ignore_ascii_case("false"),
            "autoinstall must stay off (Gatekeeper); got {autoinstall}"
        );
        assert!(
            autoload.eq_ignore_ascii_case("false"),
            "autoload must stay off (Gatekeeper); got {autoload}"
        );
        assert!(
            community.eq_ignore_ascii_case("false"),
            "community extensions must stay off; got {community}"
        );
        let n: i64 = conn
            .query_row("SELECT 1 + 1", [], |r| r.get(0))
            .expect("builtin sql");
        assert_eq!(n, 2);
    }

    #[test]
    fn table_expr_for_path_parquet_csv() {
        assert_eq!(
            table_expr_for_path("/data/x.parquet"),
            "read_parquet('/data/x.parquet')"
        );
        assert_eq!(
            table_expr_for_path("/data/x.csv"),
            "read_csv_auto('/data/x.csv')"
        );
    }

    #[test]
    fn table_expr_for_path_json_variants() {
        assert_eq!(
            table_expr_for_path("/data/x.json"),
            "read_json_auto('/data/x.json')"
        );
        assert_eq!(
            table_expr_for_path("/data/x.ndjson"),
            "read_json_auto('/data/x.ndjson')"
        );
        assert_eq!(
            table_expr_for_path("/data/x.jsonl"),
            "read_json_auto('/data/x.jsonl')"
        );
    }

    #[test]
    fn table_expr_for_path_xlsx() {
        assert_eq!(
            table_expr_for_path("/data/sheet.xlsx"),
            "read_xlsx('/data/sheet.xlsx')"
        );
    }

    #[test]
    fn table_expr_for_path_sqlite_pipe() {
        assert_eq!(
            table_expr_for_path("/path/to/db.sqlite|users"),
            r#"sqlite_src.main."users""#
        );
        assert_eq!(
            table_expr_for_path("/path/to/db.db|my_table"),
            r#"sqlite_src.main."my_table""#
        );
        assert_eq!(table_expr_for_path("/a|b|c"), r#"sqlite_src.main."b|c""#);
    }

    #[test]
    fn table_expr_for_path_escapes_quotes_in_path() {
        assert_eq!(
            table_expr_for_path("/foo's/file.csv"),
            "read_csv_auto('/foo''s/file.csv')"
        );
    }

    #[test]
    fn table_expr_for_path_escapes_quotes_in_sqlite_table_name() {
        assert_eq!(
            table_expr_for_path(r#"/db.sqlite|foo"bar"#),
            r#"sqlite_src.main."foo""bar""#
        );
    }

    #[test]
    fn table_expr_for_path_unknown_extension_falls_back_to_csv() {
        assert_eq!(
            table_expr_for_path("/data/unknown.txt"),
            "read_csv_auto('/data/unknown.txt')"
        );
    }

    #[test]
    fn loom_db_new_succeeds() {
        let db = LoomDb::new().unwrap();
        drop(db.conn.lock().unwrap());
    }

    #[test]
    fn open_or_memory_persists_tables_across_reopen() {
        let dir = std::env::temp_dir().join(format!("loom-persist-{}", std::process::id()));
        let db_path = dir.join("nested/loom.duckdb");
        let _ = std::fs::remove_dir_all(&dir);
        {
            let db = LoomDb::open_or_memory(Some(&db_path)).unwrap();
            db.lock_connection()
                .execute_batch("CREATE TABLE persist_check (n INTEGER); INSERT INTO persist_check VALUES (42);")
                .unwrap();
        }
        let reopened = LoomDb::open_or_memory(Some(&db_path)).unwrap();
        let val: i64 = reopened
            .lock_connection()
            .query_row("SELECT n FROM persist_check", [], |r| r.get(0))
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(val, 42);
    }

    #[test]
    fn scan_folder_empty_dir_returns_empty() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir();
        let empty = tmp.join("loom_test_empty_scan");
        let _ = std::fs::create_dir_all(&empty);
        let result = db.scan_folder(empty.as_path()).unwrap();
        assert!(result.is_empty());
        let _ = std::fs::remove_dir_all(empty);
    }

    #[test]
    fn scan_folder_finds_csv() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_scan_csv");
        let _ = std::fs::create_dir_all(&tmp);
        let csv_path = tmp.join("data.csv");
        std::fs::write(&csv_path, "a,b\n1,2\n3,4\n").unwrap();
        let result = db.scan_folder(tmp.as_path()).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        assert!(!result.is_empty());
        let entry = result.iter().find(|e| e.name == "data.csv").unwrap();
        assert_eq!(entry.extension, "csv");
        assert_eq!(entry.row_count, 2);
    }

    #[test]
    fn scan_folder_lists_unreadable_sqlite_file() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_scan_sqlite");
        let _ = std::fs::create_dir_all(&tmp);
        let db_path = tmp.join("app.sqlite");
        std::fs::write(&db_path, b"SQLite format 3\0").unwrap();
        let probe_failed = LoomDb::probe_sqlite(&db_path).is_err();
        let result = db.scan_folder(tmp.as_path()).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        if probe_failed {
            let entry = result.iter().find(|e| e.name == "app.sqlite").unwrap();
            assert_eq!(entry.extension, "sqlite");
            assert_eq!(entry.path, db_path.to_string_lossy());
            assert_eq!(entry.row_count, 0);
        }
    }

    #[test]
    fn opening_sqlite_without_helper_explains_why() {
        let db = LoomDb::new().unwrap();
        let err = db.inspect_file("/data/app.sqlite", 10).unwrap_err();
        assert!(err.contains("helper"), "got: {err}");
        let msg = map_duckdb_file_err(
            "IO Error: Extension sqlite_scanner not found. Install it first",
            "/data/app.db|users",
        );
        assert!(msg.contains("helper"), "got: {msg}");
    }

    #[test]
    fn inspect_file_invalid_sqlite_path_returns_error() {
        let db = LoomDb::new().unwrap();
        let err = db.inspect_file("|not_a_real_table", 10).unwrap_err();
        assert!(err.contains("empty") || err.contains("Invalid"));
    }

    #[test]
    fn inspect_file_csv_returns_stats_and_sample() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_inspect_csv");
        let _ = std::fs::create_dir_all(&tmp);
        let csv_path = tmp.join("inspect_test.csv");
        std::fs::write(&csv_path, "x,y\n1,2\n3,4\n5,6\n").unwrap();
        let path_str = csv_path.to_string_lossy();
        let (stats, sample) = db.inspect_file(path_str.as_ref(), 10).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        assert_eq!(stats.len(), 2);
        assert_eq!(sample.columns, vec!["x", "y"]);
        assert_eq!(sample.rows.len(), 3);
        assert_eq!(sample.total_rows, 3);
    }

    #[test]
    fn inspect_file_total_rows_is_full_count_not_sample_limit() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_inspect_total");
        let _ = std::fs::create_dir_all(&tmp);
        let csv_path = tmp.join("many.csv");
        let mut body = String::from("n\n");
        for i in 0..20 {
            body.push_str(&format!("{i}\n"));
        }
        std::fs::write(&csv_path, body).unwrap();
        let path_str = csv_path.to_string_lossy();
        let (_stats, sample) = db.inspect_file(path_str.as_ref(), 5).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        assert_eq!(sample.rows.len(), 5);
        assert_eq!(sample.total_rows, 20);
    }

    #[test]
    fn bigint_above_js_safe_integer_is_string_json() {
        let db = LoomDb::new().unwrap();
        db.with_cloned_conn(|conn| {
            conn.execute_batch(
                "CREATE TABLE loom_bigint_test AS SELECT 9007199254740993::BIGINT AS id",
            )
            .map_err(|e| e.to_string())?;
            let r = crate::query_engine::run_query(conn, "SELECT id FROM loom_bigint_test")?;
            assert_eq!(r.rows[0][0], serde_json::json!("9007199254740993"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn json_list_column_renders_as_array() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_json_list_test");
        let _ = std::fs::create_dir_all(&tmp);
        let path = tmp.join("arr.json");
        std::fs::write(&path, r#"[{"tags":[1,2]}]"#).unwrap();
        let path_str = path.to_string_lossy().into_owned();
        match db.query_file(&path_str, "SELECT tags FROM loom_active", 10) {
            Ok(sample) => {
                assert_eq!(sample.rows[0][0], serde_json::json!([1, 2]));
            }
            Err(e) => {
                // Gatekeeper path: json extension is not auto-fetched; users get CSV guidance.
                assert!(
                    e.contains("CSV") || e.to_lowercase().contains("helper"),
                    "unexpected json open error: {e}"
                );
            }
        }
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn scan_folder_includes_tsv_with_row_count() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_scan_tsv");
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join("items.tsv"), "a\tb\n1\tfoo\n2\tbar\n3\tbaz\n").unwrap();
        let entries = db.scan_folder(&tmp).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].extension, "tsv");
        assert_eq!(entries[0].row_count, 3);
    }

    #[test]
    fn scan_folder_stops_at_max_depth() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_scan_depth");
        let _ = std::fs::remove_dir_all(&tmp);
        let mut dir = tmp.clone();
        for i in 0..=LoomDb::MAX_SCAN_DEPTH {
            dir = dir.join(format!("d{i}"));
        }
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(tmp.join("shallow.csv"), "x\n1\n").unwrap();
        std::fs::write(dir.join("too_deep.csv"), "x\n2\n").unwrap();
        let entries = db.scan_folder(&tmp).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
        assert!(entries.iter().any(|e| e.name == "shallow.csv"));
        assert!(!entries.iter().any(|e| e.name == "too_deep.csv"));
    }

    #[test]
    fn query_file_rejects_disallowed_sql() {
        let db = LoomDb::new().unwrap();
        let tmp = std::env::temp_dir().join("loom_test_query_policy");
        let _ = std::fs::create_dir_all(&tmp);
        let csv_path = tmp.join("data.csv");
        std::fs::write(&csv_path, "x\n1\n").unwrap();
        let path_str = csv_path.to_string_lossy().into_owned();
        let ok = db
            .query_file(&path_str, "SELECT x FROM loom_active", 10)
            .unwrap();
        assert_eq!(ok.rows.len(), 1);
        let err = db
            .query_file(&path_str, "SELECT * FROM read_parquet('/etc/passwd')", 10)
            .unwrap_err();
        assert!(
            err.contains("READ_PARQUET") || err.to_lowercase().contains("not allowed"),
            "unexpected error: {err}"
        );
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
