// =================================================================
// Loom — Wikimedia Live Stream Ingestion
// =================================================================
// Recent-change SSE from stream.wikimedia.org → `wiki_stream` in DuckDB.
// Event shape mirrors `src/lib/webStreams.ts` (`parseWikiEvent`).
// =================================================================

use crate::db::{ColumnInfo, LoomDb, QueryResult};
use crate::http_client::build_loom_sse_client;
use crate::query_engine;
use duckdb::types::{TimeUnit, Value as DbValue};
use duckdb::{appender_params_from_iter, params};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex as TokioMutex;
use tokio::task::JoinHandle;

const STREAM_URL: &str = "https://stream.wikimedia.org/v2/stream/recentchange";
const MAX_BUFFER_ROWS: usize = 50_000;
const BATCH_INSERT_SIZE: usize = 50;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const SSE_IDLE_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_BACKOFF_SECS: u64 = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WikiEditEvent {
    pub id: i64,
    pub wiki: String,
    pub title: String,
    pub user: String,
    pub bot: bool,
    pub minor: bool,
    pub namespace: Option<i32>,
    pub edit_type: String,
    pub old_len: Option<i64>,
    pub new_len: Option<i64>,
    pub delta: i64,
    pub timestamp: i64,
    pub server_name: String,
    pub comment: String,
}

#[derive(Debug, Serialize)]
pub struct StreamStatus {
    pub running: bool,
    pub total_events: u64,
    pub events_per_sec: f64,
    pub buffer_rows: u64,
    pub wikis_seen: u32,
    pub started_at: Option<i64>,
    pub uptime_secs: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

type StreamWorker = Option<(u64, JoinHandle<()>)>;

pub struct StreamState {
    pub running: Arc<AtomicBool>,
    pub total_events: Arc<AtomicU64>,
    pub started_at: Arc<TokioMutex<Option<i64>>>,
    cancel_token: Arc<TokioMutex<Option<tokio::sync::oneshot::Sender<()>>>>,
    cancel_flag: Arc<AtomicBool>,
    events_last_check: Arc<TokioMutex<(u64, Instant)>>,
    generation: Arc<AtomicU64>,
    worker: Arc<TokioMutex<StreamWorker>>,
    last_error: Arc<TokioMutex<Option<String>>>,
}

impl StreamState {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            total_events: Arc::new(AtomicU64::new(0)),
            started_at: Arc::new(TokioMutex::new(None)),
            cancel_token: Arc::new(TokioMutex::new(None)),
            cancel_flag: Arc::new(AtomicBool::new(false)),
            events_last_check: Arc::new(TokioMutex::new((0, Instant::now()))),
            generation: Arc::new(AtomicU64::new(0)),
            worker: Arc::new(TokioMutex::new(None)),
            last_error: Arc::new(TokioMutex::new(None)),
        }
    }

    pub async fn status(&self, db: &LoomDb) -> StreamStatus {
        let running = self.running.load(Ordering::Relaxed);
        let total = self.total_events.load(Ordering::Relaxed);
        let started = *self.started_at.lock().await;
        let uptime = started
            .map(|s| {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs() as i64;
                (now - s).max(0) as f64
            })
            .unwrap_or(0.0);

        let mut last = self.events_last_check.lock().await;
        let elapsed = last.1.elapsed().as_secs_f64().max(0.001);
        let delta = total.saturating_sub(last.0);
        let eps = delta as f64 / elapsed;
        *last = (total, Instant::now());

        let buffer_rows = db
            .conn
            .lock()
            .ok()
            .and_then(|c| {
                c.query_row("SELECT COUNT(*) FROM wiki_stream", params![], |r| {
                    r.get::<_, i64>(0)
                })
                .ok()
            })
            .unwrap_or(0) as u64;

        let wikis_seen = db
            .conn
            .lock()
            .ok()
            .and_then(|c| {
                c.query_row(
                    "SELECT COUNT(DISTINCT wiki) FROM wiki_stream",
                    params![],
                    |r| r.get::<_, i64>(0),
                )
                .ok()
            })
            .unwrap_or(0) as u32;

        StreamStatus {
            running,
            total_events: total,
            events_per_sec: (eps * 10.0).round() / 10.0,
            buffer_rows,
            wikis_seen,
            started_at: started,
            uptime_secs: uptime,
            last_error: self.last_error.lock().await.clone(),
        }
    }
}

pub fn ensure_stream_table(db: &LoomDb) -> Result<(), String> {
    let conn = db.lock_connection();
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS wiki_stream (
            id BIGINT,
            wiki VARCHAR,
            title VARCHAR,
            \"user\" VARCHAR,
            bot BOOLEAN,
            minor BOOLEAN,
            namespace INTEGER,
            edit_type VARCHAR,
            old_len BIGINT,
            new_len BIGINT,
            delta BIGINT,
            ts TIMESTAMP,
            server_name VARCHAR,
            comment VARCHAR
        )",
    )
    .map_err(|e| e.to_string())
}

/// `String(v ?? fallback)` for an SSE field: strings verbatim, numbers / bools as text.
fn str_or(v: Option<&serde_json::Value>, fallback: &str) -> String {
    match v {
        None | Some(serde_json::Value::Null) => fallback.to_string(),
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    }
}

/// Mirrors webStreams.ts parseWikiEvent so desktop and web rows agree.
pub(crate) fn parse_sse_event(data: &str) -> Option<WikiEditEvent> {
    let v: serde_json::Value = serde_json::from_str(data).ok()?;
    let obj = v.as_object()?;
    obj.get("meta")?.as_object()?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    // meta.id is a UUID; the top-level rc `id` is the numeric one the web dedupes on.
    let id = obj
        .get("id")
        .and_then(|v| v.as_i64())
        .unwrap_or(now.as_millis() as i64);
    let length = obj.get("length");
    let old_len = length.and_then(|l| l.get("old")).and_then(|v| v.as_i64());
    let new_len = length.and_then(|l| l.get("new")).and_then(|v| v.as_i64());

    Some(WikiEditEvent {
        id,
        // Missing / non-string fields default exactly like webStreams.ts (`String(j.x ?? d)`)
        // instead of dropping the event.
        wiki: str_or(obj.get("wiki"), ""),
        title: str_or(obj.get("title"), ""),
        user: str_or(obj.get("user"), "anonymous"),
        bot: obj.get("bot").and_then(|v| v.as_bool()).unwrap_or(false),
        minor: obj.get("minor").and_then(|v| v.as_bool()).unwrap_or(false),
        namespace: obj
            .get("namespace")
            .and_then(|v| v.as_i64())
            .map(|n| n as i32),
        edit_type: str_or(obj.get("type"), "edit"),
        old_len,
        new_len,
        // A new page has no old length — its delta is its whole size.
        delta: new_len.unwrap_or(0).saturating_sub(old_len.unwrap_or(0)),
        // Unix seconds; web treats 0 / null / non-numeric as "now" (`ts ? … : now`).
        timestamp: obj
            .get("timestamp")
            .and_then(|v| {
                v.as_i64().or_else(|| {
                    v.as_f64()
                        .or_else(|| v.as_str().and_then(|t| t.trim().parse::<f64>().ok()))
                        .filter(|f| f.is_finite())
                        .map(|f| f.trunc() as i64)
                })
            })
            .filter(|t| *t != 0)
            .unwrap_or(now.as_secs() as i64),
        server_name: obj
            .get("server_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        comment: obj
            .get("comment")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    })
}

/// Append raw SSE bytes and return complete decoded lines (UTF-8 safe across chunk boundaries).
pub(crate) fn drain_sse_lines(line_buf: &mut Vec<u8>, chunk: &[u8]) -> Vec<String> {
    line_buf.extend_from_slice(chunk);
    let mut out = Vec::new();
    while let Some(pos) = line_buf.iter().position(|&b| b == b'\n') {
        let mut line_bytes: Vec<u8> = line_buf.drain(..=pos).collect();
        line_bytes.pop();
        if line_bytes.last() == Some(&b'\r') {
            line_bytes.pop();
        }
        let line = match std::str::from_utf8(&line_bytes) {
            Ok(s) => s.to_string(),
            Err(_) => String::from_utf8_lossy(&line_bytes).into_owned(),
        };
        out.push(line);
    }
    out
}

pub(crate) fn reconnect_backoff_secs(attempt: u32) -> u64 {
    (1u64 << attempt.min(5)).min(MAX_BACKOFF_SECS)
}

pub(crate) fn should_clear_running(task_generation: u64, current_generation: u64) -> bool {
    task_generation == current_generation
}

fn batch_insert(db: &LoomDb, events: &[WikiEditEvent]) -> Result<(), String> {
    if events.is_empty() {
        return Ok(());
    }
    let conn = db.lock_connection();
    conn.execute_batch("BEGIN TRANSACTION")
        .map_err(|e| e.to_string())?;
    let result = (|| {
        let mut appender = conn.appender("wiki_stream").map_err(|e| e.to_string())?;
        for ev in events {
            appender
                .append_row(appender_params_from_iter([
                    DbValue::BigInt(ev.id),
                    DbValue::Text(ev.wiki.clone()),
                    DbValue::Text(ev.title.clone()),
                    DbValue::Text(ev.user.clone()),
                    DbValue::Boolean(ev.bot),
                    DbValue::Boolean(ev.minor),
                    ev.namespace.map_or(DbValue::Null, DbValue::Int),
                    DbValue::Text(ev.edit_type.clone()),
                    ev.old_len.map_or(DbValue::Null, DbValue::BigInt),
                    ev.new_len.map_or(DbValue::Null, DbValue::BigInt),
                    DbValue::BigInt(ev.delta),
                    DbValue::Timestamp(
                        TimeUnit::Microsecond,
                        ev.timestamp.saturating_mul(1_000_000),
                    ),
                    DbValue::Text(ev.server_name.clone()),
                    DbValue::Text(ev.comment.clone()),
                ]))
                .map_err(|e| e.to_string())?;
        }
        appender.flush().map_err(|e| e.to_string())
    })();
    match result {
        Ok(()) => conn.execute_batch("COMMIT").map_err(|e| e.to_string())?,
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK");
            return Err(e);
        }
    }
    Ok(())
}

fn trim_buffer(db: &LoomDb) -> Result<(), String> {
    let conn = db.lock_connection();
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM wiki_stream", params![], |r| r.get(0))
        .map_err(|e| e.to_string())?;

    if count > MAX_BUFFER_ROWS as i64 {
        let excess = count - MAX_BUFFER_ROWS as i64;
        conn.execute_batch(&format!(
            "DELETE FROM wiki_stream WHERE rowid IN (SELECT rowid FROM wiki_stream ORDER BY ts ASC LIMIT {})",
            excess
        ))
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// DuckDB writes block on the shared mutex; keep them off the async worker threads.
async fn flush_batch(db: &Arc<LoomDb>, events: Vec<WikiEditEvent>, trim: bool) {
    let db = Arc::clone(db);
    let _ = tokio::task::spawn_blocking(move || {
        let _ = batch_insert(&db, &events);
        if trim {
            let _ = trim_buffer(&db);
        }
    })
    .await;
}

async fn probe_stream_connect(client: &reqwest::Client) -> Result<(), String> {
    let response = client
        .get(STREAM_URL)
        .header("Accept", "text/event-stream")
        .timeout(CONNECT_TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("Stream connect failed: {}", e))?;
    if !response.status().is_success() {
        return Err(format!("Stream connect failed: HTTP {}", response.status()));
    }
    Ok(())
}

pub async fn start_stream(db: Arc<LoomDb>, state: Arc<StreamState>) -> Result<(), String> {
    if state
        .running
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Relaxed)
        .is_err()
    {
        return Err("Stream already running".to_string());
    }

    ensure_stream_table(&db)?;
    *state.last_error.lock().await = None;

    let client = build_loom_sse_client()?;
    if let Err(e) = probe_stream_connect(&client).await {
        state.running.store(false, Ordering::Relaxed);
        *state.last_error.lock().await = Some(e.clone());
        return Err(e);
    }

    if let Some((_, handle)) = state.worker.lock().await.take() {
        handle.abort();
    }

    let my_gen = state.generation.fetch_add(1, Ordering::AcqRel) + 1;
    state.cancel_flag.store(false, Ordering::Relaxed);
    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel::<()>();
    *state.cancel_token.lock().await = Some(cancel_tx);

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    *state.started_at.lock().await = Some(now);
    state.total_events.store(0, Ordering::Relaxed);

    let db_clone = db.clone();
    let state_clone = state.clone();
    let cancel_flag = state.cancel_flag.clone();
    let handle = tokio::spawn(async move {
        run_stream_worker(
            db_clone,
            state_clone,
            client,
            cancel_rx,
            cancel_flag,
            my_gen,
        )
        .await;
    });
    *state.worker.lock().await = Some((my_gen, handle));

    Ok(())
}

async fn run_stream_worker(
    db: Arc<LoomDb>,
    state: Arc<StreamState>,
    client: reqwest::Client,
    mut cancel_rx: tokio::sync::oneshot::Receiver<()>,
    cancel_flag: Arc<AtomicBool>,
    my_gen: u64,
) {
    let mut buffer: Vec<WikiEditEvent> = Vec::with_capacity(BATCH_INSERT_SIZE);
    let mut line_buf: Vec<u8> = Vec::new();
    let mut last_event_id: Option<String> = None;
    let mut reconnect_attempt: u32 = 0;
    let mut trim_counter: u32 = 0;

    'reconnect: loop {
        if cancel_flag.load(Ordering::Relaxed) {
            break;
        }
        if state.generation.load(Ordering::Acquire) != my_gen {
            break;
        }

        let mut req = client.get(STREAM_URL).header("Accept", "text/event-stream");
        if let Some(ref id) = last_event_id {
            req = req.header("Last-Event-ID", id);
        }

        let response = match req.send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                let msg = format!("Stream HTTP {}", r.status());
                log::warn!("wiki stream: {}", msg);
                *state.last_error.lock().await = Some(msg);
                reconnect_attempt = reconnect_attempt.saturating_add(1);
                let wait = reconnect_backoff_secs(reconnect_attempt);
                tokio::select! {
                    _ = &mut cancel_rx => break 'reconnect,
                    _ = tokio::time::sleep(Duration::from_secs(wait)) => continue 'reconnect,
                }
            }
            Err(e) => {
                let msg = format!("Stream read failed: {}", e);
                log::warn!("wiki stream: {}", msg);
                *state.last_error.lock().await = Some(msg);
                reconnect_attempt = reconnect_attempt.saturating_add(1);
                let wait = reconnect_backoff_secs(reconnect_attempt);
                tokio::select! {
                    _ = &mut cancel_rx => break 'reconnect,
                    _ = tokio::time::sleep(Duration::from_secs(wait)) => continue 'reconnect,
                }
            }
        };

        reconnect_attempt = 0;
        *state.last_error.lock().await = None;
        // A partial line from the dropped connection must not prefix the new stream's
        // first line (it would corrupt that event or the saved Last-Event-ID).
        line_buf.clear();
        let mut bytes_stream = response.bytes_stream();

        loop {
            tokio::select! {
                _ = &mut cancel_rx => break 'reconnect,
                chunk = tokio::time::timeout(SSE_IDLE_TIMEOUT, bytes_stream.next()) => {
                    match chunk {
                        Err(_) => {
                            let msg = format!("Stream idle for {}s; reconnecting", SSE_IDLE_TIMEOUT.as_secs());
                            log::warn!("wiki stream: {}", msg);
                            *state.last_error.lock().await = Some(msg);
                            continue 'reconnect;
                        }
                        Ok(chunk) => match chunk {
                        Some(Ok(bytes)) => {
                            for line in drain_sse_lines(&mut line_buf, &bytes) {
                                if let Some(id) = line.strip_prefix("id: ") {
                                    last_event_id = Some(id.trim().to_string());
                                    continue;
                                }
                                if let Some(payload) = line.strip_prefix("data: ") {
                                    let payload = payload.trim();
                                    if let Some(ev) = parse_sse_event(payload) {
                                        buffer.push(ev);
                                        state.total_events.fetch_add(1, Ordering::Relaxed);
                                        if buffer.len() >= BATCH_INSERT_SIZE {
                                            trim_counter += 1;
                                            let trim = trim_counter == 20;
                                            if trim {
                                                trim_counter = 0;
                                            }
                                            flush_batch(&db, std::mem::take(&mut buffer), trim).await;
                                        }
                                    }
                                }
                            }
                        }
                        Some(Err(e)) => {
                            log::warn!("wiki stream chunk error: {}", e);
                            break;
                        }
                        None => {
                            log::warn!("wiki stream EOF — reconnecting");
                            break;
                        }
                        }
                    }
                }
            }
        }
        // EOF / chunk error: pause before reconnecting so a server that accepts and
        // immediately closes cannot spin this loop (connect → EOF → connect …).
        tokio::select! {
            _ = &mut cancel_rx => break 'reconnect,
            _ = tokio::time::sleep(Duration::from_secs(reconnect_backoff_secs(0))) => {}
        }
    }

    if !buffer.is_empty() {
        flush_batch(&db, buffer, false).await;
    }
    if should_clear_running(my_gen, state.generation.load(Ordering::Acquire)) {
        state.running.store(false, Ordering::Relaxed);
    }
}

pub async fn stop_stream(state: Arc<StreamState>) -> Result<(), String> {
    state.cancel_flag.store(true, Ordering::Relaxed);
    if let Some(tx) = state.cancel_token.lock().await.take() {
        let _ = tx.send(());
    }
    if let Some((_, handle)) = state.worker.lock().await.take() {
        handle.abort();
    }
    state.generation.fetch_add(1, Ordering::AcqRel);
    state.running.store(false, Ordering::Relaxed);
    *state.started_at.lock().await = None;
    Ok(())
}

/// Runs on a cloned connection so a slow user query never holds the shared mutex
/// (loom_active stays a per-connection temp view).
pub fn query_stream(db: &LoomDb, sql: &str, limit: u32) -> Result<QueryResult, String> {
    crate::sql_policy::validate_user_sql(sql)?;
    db.with_cloned_conn(|conn| {
        conn.execute_batch("CREATE OR REPLACE TEMP VIEW loom_active AS SELECT * FROM wiki_stream")
            .map_err(|e| e.to_string())?;
        query_engine::run_user_query(
            conn,
            sql,
            limit,
            "SELECT * FROM wiki_stream ORDER BY ts DESC LIMIT {limit}",
        )
    })
}

pub fn stream_column_stats(db: &LoomDb) -> Result<Vec<ColumnInfo>, String> {
    db.with_cloned_conn(|conn| query_engine::column_stats_for_table(conn, "wiki_stream"))
}

pub fn stream_clear(db: &LoomDb) -> Result<(), String> {
    db.with_cloned_conn(|conn| {
        conn.execute_batch("DELETE FROM wiki_stream")
            .map_err(|e| e.to_string())
    })
}

#[cfg(test)]
mod stream_tests {
    use super::*;

    #[test]
    fn parse_sse_event_extracts_edit() {
        let data = r#"{"meta":{"id":"4f1c2a8e-9b3d-4e5f-8a7b-1c2d3e4f5a6b"},"id":1873456789,"wiki":"enwiki","title":"Earth","user":"alice","bot":false,"minor":true,"namespace":0,"type":"edit","length":{"old":100,"new":110},"timestamp":1700000000,"server_name":"mw123","comment":"fix typo"}"#;
        let ev = parse_sse_event(data).expect("parsed");
        assert_eq!(ev.id, 1873456789);
        assert_eq!(ev.title, "Earth");
        assert_eq!(ev.delta, 10);
        assert_eq!(ev.namespace, Some(0));
    }

    #[test]
    fn parse_sse_event_new_page_delta_is_full_size() {
        let data = r#"{"meta":{"id":"0b6f7c1e-2d3a-4b5c-9d8e-7f6a5b4c3d2e"},"id":1873456790,"wiki":"enwiki","title":"New page","user":"bob","type":"new","length":{"new":2048},"timestamp":1700000001}"#;
        let ev = parse_sse_event(data).expect("parsed");
        assert_eq!(ev.id, 1873456790);
        assert_eq!(ev.old_len, None);
        assert_eq!(ev.new_len, Some(2048));
        assert_eq!(ev.delta, 2048);
    }

    #[test]
    fn parse_sse_event_missing_fields_stay_null_not_zero() {
        let data =
            r#"{"meta":{"id":"a-uuid"},"wiki":"enwiki","title":"Log","user":"carol","type":"log"}"#;
        let ev = parse_sse_event(data).expect("parsed");
        assert!(ev.id > 1_600_000_000_000, "falls back to now in ms");
        assert_eq!(ev.namespace, None);
        assert_eq!(ev.old_len, None);
        assert_eq!(ev.new_len, None);
        assert_eq!(ev.delta, 0);
        assert!(
            ev.timestamp > 1_600_000_000,
            "missing timestamp defaults to now"
        );
    }

    #[test]
    fn parse_sse_event_rejects_garbage() {
        assert!(parse_sse_event("not json").is_none());
        assert!(parse_sse_event("{}").is_none());
    }

    #[test]
    fn qa_parse_sse_event_missing_user_title_type_defaults_like_web() {
        // webStreams.ts parseWikiEvent keeps these rows with "anonymous" / "" / "edit";
        // dropping them made desktop counts lower than web for the same stream.
        let data = r#"{"meta":{"id":"u"},"id":5,"wiki":"enwiki","timestamp":1700000000}"#;
        let ev = parse_sse_event(data).expect("kept with defaults");
        assert_eq!(ev.user, "anonymous");
        assert_eq!(ev.title, "");
        assert_eq!(ev.edit_type, "edit");
        assert_eq!(ev.timestamp, 1_700_000_000);
        let no_wiki = r#"{"meta":{"id":"u"},"id":6,"title":"T","user":"u","type":"edit"}"#;
        assert_eq!(parse_sse_event(no_wiki).expect("kept").wiki, "");
    }

    #[test]
    fn qa_parse_sse_event_timestamp_float_zero_and_huge_lengths() {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;
        let float_ts = r#"{"meta":{},"wiki":"w","title":"t","user":"u","type":"edit","timestamp":1700000000.75}"#;
        assert_eq!(parse_sse_event(float_ts).unwrap().timestamp, 1_700_000_000);
        // web: `ts ? … : now` — a zero timestamp is "unknown", not 1970.
        let zero_ts =
            r#"{"meta":{},"wiki":"w","title":"t","user":"u","type":"edit","timestamp":0}"#;
        assert!(parse_sse_event(zero_ts).unwrap().timestamp >= now);
        // Extreme lengths must not overflow the delta subtraction.
        let huge = r#"{"meta":{},"wiki":"w","title":"t","user":"u","type":"edit","length":{"old":-9223372036854775808,"new":9223372036854775807}}"#;
        assert_eq!(parse_sse_event(huge).unwrap().delta, i64::MAX);
    }

    #[test]
    fn utf8_split_across_chunks_stays_intact() {
        let title = "日本語";
        let bytes = title.as_bytes();
        let mut buf = Vec::new();
        let a = drain_sse_lines(&mut buf, &bytes[..2]);
        assert!(a.is_empty());
        let b = drain_sse_lines(&mut buf, &bytes[2..]);
        assert!(b.is_empty());
        let c = drain_sse_lines(&mut buf, b"\n");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0], title);
    }

    #[test]
    fn reconnect_backoff_caps() {
        assert_eq!(reconnect_backoff_secs(0), 1);
        assert_eq!(reconnect_backoff_secs(10), MAX_BACKOFF_SECS);
    }

    #[test]
    fn generation_gate_only_own_task_clears_running() {
        assert!(should_clear_running(3, 3));
        assert!(!should_clear_running(3, 4));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn start_stop_start_keeps_single_worker_generation() {
        let db = Arc::new(LoomDb::new().unwrap());
        let state = Arc::new(StreamState::new());
        ensure_stream_table(&db).unwrap();
        state.generation.store(1, Ordering::Relaxed);
        state.running.store(true, Ordering::Relaxed);
        let running = state.running.clone();
        let stale = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(50)).await;
            if should_clear_running(1, 2) {
                running.store(false, Ordering::Relaxed);
            }
        });
        state.generation.store(2, Ordering::Relaxed);
        state.running.store(true, Ordering::Relaxed);
        stale.await.unwrap();
        assert!(state.running.load(Ordering::Relaxed));
    }
}
