// =================================================================
// QueryView — SQL Editor + Results
// =================================================================
// A SQL query editor that executes against the selected file
// via DuckDB on the Rust side. Results render in a data grid.
// =================================================================

"use client";

import EmptyState from "./EmptyState";
import { useLoomStore } from "@/lib/store";
import { useShallow } from "zustand/react/shallow";
import { viewModeName } from "@/lib/viewModes";
import { applyQueryResult } from "@/lib/datasetPipeline";
import { isDesktop, queryFile, streamQuery, sourceQuery } from "@/lib/tauri";
import { STREAM_SQL_SNIPPETS, SOURCE_SQL_SNIPPETS } from "@/lib/recommendations";
import { useState, useCallback, useEffect, useMemo, useRef, lazy, Suspense } from "react";
import { queryResultToCsv, downloadCsv, exportQueryResult, type DataExportFormat } from "@/lib/csvExport";
import { extractSqlParams, interpolateSqlParams } from "@/lib/sqlParams";
import { QueryResultsSkeleton } from "@/components/Skeleton";

const SqlEditor = lazy(() =>
  import("@/components/SqlEditor").then((m) => ({ default: m.SqlEditor })),
);
import { activeSqlTableName, validateQuery } from "@/lib/queryValidate";
import { sqlIdent } from "@/lib/dive";
import { formatExplorerNumber } from "@/lib/tableExplorer";
import { compareExplorerCells } from "@/lib/tableSort";
import { StartHere } from "@/components/StartHere";
import { sourceKindFromPath, sourceTable as sourceTableName } from "@/lib/sourceRegistry";
import { fixSqlWithAi, generateSqlWithAi, isAiConfigured } from "@/lib/aiProvider";
import { addAiPrompt, deleteAiPrompt, loadAiPrompts, type AiPromptTemplate } from "@/lib/aiPrompts";
import { extractMentionedColumns } from "@/lib/analysisVernacular";
import { ViewCohortBar } from "@/components/ViewCohortBar";
import { QUERY_RESULT_ROW_CAP } from "@/lib/queryLimits";

export function QueryView() {
  const {
    selectedFile,
    querySql,
    setQuerySql,
    queryResult,
    setQueryResult,
    queryError,
    setQueryError,
    isQuerying,
    setIsQuerying,
    queryHistory,
    appendQueryHistory,
    querySnippets,
    addQuerySnippet,
    setPromptDialog,
    columnStats,
    sampleRows,
    setToast,
    queryResultPage,
    queryResultPageSize,
    setQueryResultPage,
    querySnapshots,
    addQuerySnapshot,
    nlQueryInput,
    setNlQueryInput,
    addQueryView
  } = useLoomStore(
    useShallow((s) => ({
      selectedFile: s.selectedFile,
      querySql: s.querySql,
      setQuerySql: s.setQuerySql,
      queryResult: s.queryResult,
      setQueryResult: s.setQueryResult,
      queryError: s.queryError,
      setQueryError: s.setQueryError,
      isQuerying: s.isQuerying,
      setIsQuerying: s.setIsQuerying,
      queryHistory: s.queryHistory,
      appendQueryHistory: s.appendQueryHistory,
      querySnippets: s.querySnippets,
      addQuerySnippet: s.addQuerySnippet,
      setPromptDialog: s.setPromptDialog,
      columnStats: s.columnStats,
      sampleRows: s.sampleRows,
      setToast: s.setToast,
      queryResultPage: s.queryResultPage,
      queryResultPageSize: s.queryResultPageSize,
      setQueryResultPage: s.setQueryResultPage,
      querySnapshots: s.querySnapshots,
      addQuerySnapshot: s.addQuerySnapshot,
      nlQueryInput: s.nlQueryInput,
      setNlQueryInput: s.setNlQueryInput,
      addQueryView: s.addQueryView,
    })),
  );

  const isStream = selectedFile?.path === "stream://wiki";
  const desktop = isDesktop();
  const pathSourceKind = sourceKindFromPath(selectedFile?.path);
  const sourceTable = pathSourceKind ? sourceTableName(pathSourceKind) : undefined;
  const activeTable = activeSqlTableName(selectedFile?.path);
  const sqlEditorRef = useRef<{ insertAtCursor: (text: string) => void } | null>(null);
  const defaultSql = isStream
    ? "SELECT * FROM wiki_stream ORDER BY ts DESC LIMIT 100"
    : sourceTable
      ? `SELECT * FROM ${sourceTable} LIMIT 100`
      : "SELECT * FROM loom_active LIMIT 100";
  const [localSql, setLocalSql] = useState(querySql || defaultSql);
  const filePath = selectedFile?.path ?? null;

  // Reset only on a real dataset switch: on mount, querySql may carry a saved view /
  // Dive handoff, and openDataset already clears query state for the new file.
  const lastPathRef = useRef(filePath);
  const draftsRef = useRef(new Map<string, string>());
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [exportFormat, setExportFormat] = useState<DataExportFormat>("csv");
  const [aiBusy, setAiBusy] = useState(false);
  const aiAbortRef = useRef<AbortController | null>(null);
  const [savedPrompts, setSavedPrompts] = useState<AiPromptTemplate[]>(() => loadAiPrompts().filter((p) => p.scope === "sql"));
  const [showPrompts, setShowPrompts] = useState(false);
  useEffect(() => {
    if (lastPathRef.current === filePath) {
      if (filePath) draftsRef.current.set(filePath, localSql);
      return;
    }
    lastPathRef.current = filePath;
    setLocalSql((filePath && draftsRef.current.get(filePath)) || defaultSql);
    setQueryResult(null);
    setQueryError(null);
    setResultSort(null);
    setElapsedMs(null);
    setQuerySql("");
  }, [filePath, localSql, defaultSql, setQueryResult, setQueryError, setQuerySql]);
  // Handoffs (saved query views, Dive "Open in Query") reach an already-mounted editor.
  useEffect(() => {
    if (querySql) setLocalSql((cur) => (cur === querySql ? cur : querySql));
  }, [querySql]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; rowIndex: number; colIndex: number } | null>(null);
  const [schemaOpen, setSchemaOpen] = useState(true);
  const [diffSnapshotId, setDiffSnapshotId] = useState<string | null>(null);
  const [queryStatusMessage, setQueryStatusMessage] = useState("");
  const [resultSort, setResultSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(null);
  const validationId = "query-validation-hint";

  const sortedResultRows = useMemo(() => {
    if (!queryResult) return [];
    if (!resultSort) return queryResult.rows;
    const { col, dir } = resultSort;
    const mult = dir === "asc" ? 1 : -1;
    return [...queryResult.rows].sort((a, b) => compareExplorerCells(a[col], b[col], mult));
  }, [queryResult, resultSort]);

  const insertAtCursor = useCallback((text: string) => {
    if (sqlEditorRef.current) {
      sqlEditorRef.current.insertAtCursor(text);
      return;
    }
    setLocalSql((prev) => {
      const sep = prev.length && !prev.endsWith(" ") && !prev.endsWith("\n") ? " " : "";
      return prev + sep + text;
    });
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    document.addEventListener("click", close);
    document.addEventListener("contextmenu", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("contextmenu", close);
    };
  }, [contextMenu]);

  // Context-menu indices are positions in the displayed (sorted) rows.
  const copyCell = useCallback((rowIndex: number, colIndex: number) => {
    const row = sortedResultRows[rowIndex];
    if (!row || colIndex < 0 || colIndex >= row.length) return;
    const val = row[colIndex];
    const text = val === null || val === undefined ? "" : String(val);
    void navigator.clipboard.writeText(text);
    setContextMenu(null);
  }, [sortedResultRows]);

  const copyRow = useCallback((rowIndex: number) => {
    const row = sortedResultRows[rowIndex];
    if (!row) return;
    const text = row.map((c) => (c === null || c === undefined ? "" : String(c))).join("\t");
    void navigator.clipboard.writeText(text);
    setContextMenu(null);
  }, [sortedResultRows]);

  const sqlParams = useMemo(() => extractSqlParams(localSql), [localSql]);
  const resolvedSql = useMemo(
    () => (sqlParams.length ? interpolateSqlParams(localSql, paramValues) : localSql),
    [localSql, sqlParams, paramValues],
  );
  const validation = useMemo(() => validateQuery(resolvedSql), [resolvedSql]);

  const handleExecute = useCallback(async () => {
    if (!selectedFile) return;
    if (!desktop) return;
    if (!validation.valid) {
      setQueryError(validation.error ?? "Invalid query");
      setToast(validation.error ?? "Invalid query");
      return;
    }
    setIsQuerying(true);
    setQueryError(null);
    setQuerySql(localSql);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const isStream = selectedFile.path === "stream://wiki";
      const sourceKind = sourceKindFromPath(selectedFile.path);
      const result = isStream
        ? await streamQuery(resolvedSql, QUERY_RESULT_ROW_CAP)
        : sourceKind
          ? await sourceQuery(sourceKind, resolvedSql, QUERY_RESULT_ROW_CAP)
          : await queryFile(selectedFile.path, resolvedSql, QUERY_RESULT_ROW_CAP);
      const ms = Math.max(0, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
      setElapsedMs(ms);
      setQueryResult(result);
      setResultSort(null);
      setQueryStatusMessage(
        result.rows.length === 0
          ? `Query finished in ${ms} ms: no rows returned`
          : `Query finished in ${ms} ms: ${result.rows.length.toLocaleString()} rows returned`,
      );
      appendQueryHistory(localSql);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setQueryError(msg);
      setToast(msg);
      setQueryResult(null);
      setQueryStatusMessage(`Query failed: ${msg}`);
    } finally {
      setIsQuerying(false);
    }
  }, [selectedFile, desktop, localSql, resolvedSql, validation.valid, validation.error, setIsQuerying, setQueryError, setQuerySql, setQueryResult, appendQueryHistory, setToast]);

  if (selectedFile?.path.startsWith("combination://")) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 gap-4 text-center">
        <h2 className="text-lg font-semibold">Explore your combined result</h2>
        <p className="text-sm text-loom-muted max-w-md">
          Combinations currently support tables, charts, and Dive. To query this result with SQL,
          export it as CSV and open the file in the desktop app.
        </p>
        <button
          type="button"
          className="loom-btn-primary min-h-11"
          onClick={() => useLoomStore.getState().setViewMode("explorer")}
        >
          Back to the table
        </button>
      </div>
    );
  }

  if (!selectedFile) {
    return (
      <StartHere
        detail={<>Once something is open, run SQL against the active table (usually <code className="text-loom-accent">loom_active</code>).</>}
      />
    );
  }

  return (
    <div className="flex flex-col h-full animate-enter">
      <ViewCohortBar surface="query" />
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {queryStatusMessage}
      </p>
      {!desktop && (
        <div
          role="note"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-loom-border bg-loom-elevated/60 px-3 py-2 text-xs text-loom-muted"
        >
          <span className="min-w-0 flex-1">
            SQL runs in the Loom desktop app. Here you can read and copy these queries — the
            table, charts, and Dive already work with this data.
          </span>
          <button
            type="button"
            className="loom-btn-ghost min-h-9 px-2 text-xs"
            onClick={() => useLoomStore.getState().setViewMode("explorer")}
          >
            Back to the table
          </button>
        </div>
      )}
      {/* Editor */}
      <div className="border-b border-loom-border bg-loom-surface/50 p-2.5 sm:p-3 space-y-2">
        <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-2 flex-wrap">
          <span className="text-xs text-loom-muted font-mono shrink-0">SQL</span>
          <span className="text-2xs text-loom-muted truncate min-w-0 max-w-[42vw] sm:max-w-none" title={`${activeTable} = ${selectedFile.name}`}>
            <code className="text-loom-accent">{activeTable}</code>
            <span className="hidden sm:inline"> = {selectedFile.name}</span>
          </span>
          <div className="flex-1 min-w-0" />
          {queryHistory.length > 0 && (
            <select
              className="loom-input text-2xs font-mono max-w-[13rem] sm:max-w-[140px] py-1"
              value=""
              onChange={(e) => {
                const sql = e.target.value;
                if (sql) setLocalSql(sql);
              }}
              title="Query history"
              aria-label="Query history"
            >
              <option value="">History</option>
              {queryHistory.slice(0, 15).map((item, i) => (
                <option key={`${item.at}-${i}`} value={item.sql}>
                  {item.sql.slice(0, 50)}{item.sql.length > 50 ? "…" : ""}
                </option>
              ))}
            </select>
          )}
          {querySnippets.length > 0 && (
            <select
              className="loom-input text-2xs font-mono max-w-[13rem] sm:max-w-[140px] py-1"
              value=""
              onChange={(e) => {
                const name = e.target.value;
                if (name) {
                  const sn = querySnippets.find((s) => s.name === name);
                  if (sn) setLocalSql(sn.sql);
                }
              }}
              title="Saved snippets"
              aria-label="Saved snippets"
            >
              <option value="">Snippets</option>
              {querySnippets.map((s) => (
                <option key={s.name} value={s.name}>{s.name}</option>
              ))}
            </select>
          )}
          {selectedFile?.path === "stream://wiki" && (
            <select
              className="loom-input text-2xs font-mono max-w-[13rem] sm:max-w-[140px] py-1"
              value=""
              onChange={(e) => {
                const idx = parseInt(e.target.value, 10);
                if (!isNaN(idx) && STREAM_SQL_SNIPPETS[idx]) setLocalSql(STREAM_SQL_SNIPPETS[idx].sql);
              }}
              title="Pre-built stream queries"
              aria-label="Pre-built stream queries"
            >
              <option value="">Stream queries</option>
              {STREAM_SQL_SNIPPETS.map((s, i) => (
                <option key={s.name} value={i}>{s.name}</option>
              ))}
            </select>
          )}
          {(() => {
            const sk = sourceKindFromPath(selectedFile?.path) ?? undefined;
            const snippets = sk ? SOURCE_SQL_SNIPPETS[sk] : undefined;
            if (!snippets?.length) return null;
            return (
              <select
                className="loom-input text-2xs font-mono max-w-[13rem] sm:max-w-[140px] py-1"
                value=""
                onChange={(e) => {
                  const idx = parseInt(e.target.value, 10);
                  if (!isNaN(idx) && snippets[idx]) setLocalSql(snippets[idx].sql);
                }}
                title="Pre-built queries for this source"
                aria-label="Pre-built queries for this source"
              >
                <option value="">Source queries</option>
                {snippets.map((s, i) => (
                  <option key={s.name} value={i}>{s.name}</option>
                ))}
              </select>
            );
          })()}
          <button
            type="button"
            onClick={() => {
              setPromptDialog({
                title: "Snippet name",
                defaultValue: "",
                onConfirm: (name) => {
                  if (name?.trim()) addQuerySnippet(name.trim(), localSql);
                }
              });
            }}
            className="loom-btn-ghost text-2xs min-h-9 sm:min-h-0 py-1 px-2"
            title="Save current SQL as named snippet"
            aria-label="Save current SQL as named snippet"
          >
            <span className="sm:hidden">Snippet</span>
            <span className="hidden sm:inline">Save snippet</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPromptDialog({
                title: "Name for this query view",
                defaultValue: "Query view",
                onConfirm: (name) => {
                  if (name != null && name.trim()) {
                    addQueryView(name.trim(), localSql, selectedFile?.path, selectedFile?.name);
                    setToast("Query view saved");
                  }
                }
              });
            }}
            className="loom-btn-ghost text-2xs min-h-9 sm:min-h-0 py-1 px-2"
            title="Save as view for dashboards"
            aria-label="Save SQL as dashboard query view"
          >
            <span className="sm:hidden">View</span>
            <span className="hidden sm:inline">Save view</span>
          </button>
          <button
            type="button"
            onClick={handleExecute}
            disabled={isQuerying || !desktop}
            className="loom-btn-primary text-xs min-h-9 sm:min-h-0 px-3 disabled:opacity-45 disabled:cursor-not-allowed"
            title={desktop ? "Run query (⌘/Ctrl + Enter)" : "SQL execution requires Loom Desktop (DuckDB)"}
            aria-busy={isQuerying}
          >
            {isQuerying ? "Running..." : desktop ? "Execute" : "Desktop SQL"}
            {desktop && <span className="text-2xs opacity-60 ml-1 font-mono hidden sm:inline">&#x21B5;</span>}
          </button>
        </div>
        {/* NL-to-SQL */}
        <div className="flex gap-1.5 items-center">
          <input
            type="text"
            value={nlQueryInput}
            onChange={(e) => setNlQueryInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && nlQueryInput.trim()) {
                const question = nlQueryInput.trim();
                const stats = columnStats ?? [];
                setNlQueryInput("");
                if (isAiConfigured()) {
                  aiAbortRef.current?.abort();
                  const ac = new AbortController();
                  aiAbortRef.current = ac;
                  setAiBusy(true);
                  setToast("Generating SQL with AI…");
                  void generateSqlWithAi(question, activeTable, stats, sampleRows?.rows, { signal: ac.signal })
                    .then((sql) => {
                      if (ac.signal.aborted) return;
                      if (sql) {
                        setLocalSql(sql);
                        setToast("Generated SQL from your question — review and press Execute");
                      } else {
                        setToast("AI couldn’t produce a valid SELECT query — check Settings → AI Provider");
                      }
                    })
                    .finally(() => {
                      if (aiAbortRef.current === ac) aiAbortRef.current = null;
                      setAiBusy(false);
                    });
                } else {
                  const mentioned = extractMentionedColumns(question, stats.map((c) => c.name));
                  const topMatch = question.match(/\btop\s+(\d{1,3})\b/i);
                  const limit = topMatch ? Math.min(500, Math.max(1, Number(topMatch[1]))) : 100;
                  const byName = new Map(stats.map((c) => [c.name, c]));
                  const isNum = (n: string) => /INT|FLOAT|DOUBLE|DECIMAL|REAL/i.test(byName.get(n)?.data_type ?? "");
                  const numCol = mentioned.find(isNum);
                  const groupCol = mentioned.find((n) => !isNum(n));
                  const aggFn = /\b(average|avg|mean)\b/i.test(question)
                    ? "AVG"
                    : /\bmedian\b/i.test(question)
                      ? "MEDIAN"
                      : /\b(count|how many)\b/i.test(question)
                        ? "COUNT"
                        : "SUM";
                  let draft: string;
                  if (groupCol && numCol) {
                    draft = `SELECT ${sqlIdent(groupCol)}, ${aggFn}(${sqlIdent(numCol)}) AS metric\nFROM ${sqlIdent(activeTable)}\nGROUP BY ${sqlIdent(groupCol)}\nORDER BY metric DESC\nLIMIT ${limit}`;
                  } else if (groupCol) {
                    draft = `SELECT ${sqlIdent(groupCol)}, COUNT(*) AS n\nFROM ${sqlIdent(activeTable)}\nGROUP BY ${sqlIdent(groupCol)}\nORDER BY n DESC\nLIMIT ${limit}`;
                  } else if (numCol) {
                    draft = `SELECT *\nFROM ${sqlIdent(activeTable)}\nORDER BY ${sqlIdent(numCol)} DESC\nLIMIT ${limit}`;
                  } else {
                    draft = `-- Question: ${question}\nSELECT * FROM ${sqlIdent(activeTable)} LIMIT ${limit}`;
                  }
                  setLocalSql(draft);
                  setToast("Built starter SQL from your columns (connect Ollama in Settings for full NL-to-SQL)");
                }
              }
            }}
            placeholder="Ask in plain English (e.g. top 10 revenue by region)… press Enter"
            aria-label="Describe a query in plain English"
            className="loom-input flex-1 min-w-0 text-2xs py-1 px-2 font-mono"
          />
          {aiBusy && (
            <button
              type="button"
              onClick={() => {
                aiAbortRef.current?.abort();
                setAiBusy(false);
                setToast("Cancelled AI request");
              }}
              className="loom-btn-ghost text-2xs py-0.5 px-1.5 shrink-0 text-loom-error"
            >
              Cancel
            </button>
          )}
          {nlQueryInput.trim() && (
            <button
              type="button"
              onClick={() => {
                const text = nlQueryInput.trim();
                setSavedPrompts(addAiPrompt(text.slice(0, 48), text, "sql").filter((p) => p.scope === "sql"));
                setToast("Saved SQL prompt");
              }}
              className="loom-btn-ghost text-2xs py-0.5 px-1.5 shrink-0"
              title="Save this prompt for reuse"
            >
              Save
            </button>
          )}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowPrompts((v) => !v)}
              className="loom-btn-ghost text-2xs py-0.5 px-1.5"
              aria-expanded={showPrompts}
              aria-label="Saved AI prompts"
            >
              Prompts{savedPrompts.length ? ` (${savedPrompts.length})` : ""}
            </button>
            {showPrompts && (
              <div className="loom-menu absolute right-0 top-full mt-1 z-40 w-64 max-h-56 overflow-auto rounded border border-loom-border bg-loom-elevated shadow-lg p-1 text-2xs">
                {savedPrompts.length === 0 ? (
                  <p className="px-2 py-1.5 text-loom-muted">No saved SQL prompts yet.</p>
                ) : (
                  savedPrompts.map((p) => (
                    <div key={p.id} className="flex items-center gap-1 rounded hover:bg-loom-surface">
                      <button
                        type="button"
                        className="flex-1 min-w-0 text-left px-2 py-1 truncate text-loom-text"
                        title={p.prompt}
                        onClick={() => {
                          setNlQueryInput(p.prompt);
                          setShowPrompts(false);
                        }}
                      >
                        {p.title}
                      </button>
                      <button
                        type="button"
                        className="px-1.5 py-1 text-loom-muted hover:text-loom-error"
                        aria-label={`Delete prompt ${p.title}`}
                        onClick={() => {
                          setSavedPrompts(deleteAiPrompt(p.id).filter((x) => x.scope === "sql"));
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          {queryResult && (
            <button
              type="button"
              onClick={() => { addQuerySnapshot(`Snap ${querySnapshots.length + 1}`, queryResult.columns, queryResult.rows); setToast("Snapshot saved"); }}
              className="loom-btn-ghost text-2xs py-0.5 px-1.5 shrink-0"
              title="Save result as snapshot for diffing"
              aria-label="Save result snapshot for diffing"
            >
              Snapshot
            </button>
          )}
          {querySnapshots.length > 0 && (
            <select
              className="loom-input text-2xs py-0.5 max-w-[100px]"
              aria-label="Compare results with a snapshot"
              title="Compare results with a snapshot"
              value={diffSnapshotId ?? ""}
              onChange={(e) => setDiffSnapshotId(e.target.value || null)}
            >
              <option value="">Diff…</option>
              {querySnapshots.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <Suspense
              fallback={
                <textarea
                  aria-label="SQL query"
                  value={localSql}
                  onChange={(e) => setLocalSql(e.target.value)}
                  onKeyDown={(e) => {
                    if (desktop && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      handleExecute();
                    }
                  }}
                  placeholder={`SELECT * FROM ${activeTable} WHERE ...`}
                  aria-describedby={!validation.valid && validation.error ? validationId : undefined}
                  className="loom-input font-mono text-xs min-h-24 w-full resize-y"
                />
              }
            >
              <SqlEditor
                editorRef={sqlEditorRef}
                value={localSql}
                onChange={setLocalSql}
                onRun={handleExecute}
                runEnabled={desktop}
                activeTable={activeTable}
                columnStats={columnStats ?? []}
                placeholder={`SELECT * FROM ${activeTable} WHERE ...`}
                describedBy={!validation.valid && validation.error ? validationId : undefined}
              />
            </Suspense>
            {sqlParams.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded border border-loom-border bg-loom-elevated/40 px-2 py-1.5" role="group" aria-label="Query parameters">
                <span className="text-2xs font-medium text-loom-muted">Params</span>
                {sqlParams.map((p) => (
                  <label key={p.name} className="inline-flex items-center gap-1 text-2xs font-mono text-loom-text">
                    <span className="text-loom-accent">{p.name}</span>
                    <input
                      type="text"
                      value={paramValues[p.name] ?? p.defaultValue}
                      onChange={(e) => setParamValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                      placeholder={p.defaultValue || "value"}
                      className="loom-input text-2xs py-0.5 px-1.5 w-28"
                    />
                  </label>
                ))}
              </div>
            )}
            {!validation.valid && validation.error && (
              <p id={validationId} className="text-2xs text-loom-warning-text mt-1 font-mono" role="status">
                {validation.error}
              </p>
            )}
          </div>
          {(columnStats?.length ?? 0) > 0 && (
            <div className="hidden sm:block w-44 flex-shrink-0 border border-loom-border rounded overflow-hidden bg-loom-elevated/50">
              <button
                type="button"
                onClick={() => setSchemaOpen((o) => !o)}
                aria-expanded={schemaOpen}
                aria-label={schemaOpen ? "Collapse schema panel" : "Expand schema panel"}
                className="w-full px-2 py-1 text-left text-2xs font-semibold text-loom-text bg-loom-elevated/80 border-b border-loom-border"
              >
                Schema <span aria-hidden>{schemaOpen ? "▼" : "▶"}</span>
              </button>
              {schemaOpen && (
                <div className="max-h-48 overflow-y-auto py-1">
                  <p className="px-2 py-0.5 text-2xs text-loom-muted font-semibold">Tables</p>
                  <button type="button" onClick={() => insertAtCursor(activeTable)} className="w-full px-2 py-0.5 text-left text-2xs font-mono text-loom-accent hover:bg-loom-accent/20 block">
                    {activeTable}
                  </button>
                  <p className="px-2 py-0.5 text-2xs text-loom-muted font-semibold mt-1">Columns</p>
                  {columnStats.map((col) => (
                    <button
                      key={col.name}
                      type="button"
                      onClick={() => insertAtCursor(sqlIdent(col.name))}
                      className="w-full px-2 py-0.5 text-left text-2xs font-mono text-loom-text hover:bg-loom-accent/20 truncate"
                      title={`${col.name} (${col.data_type})`}
                    >
                      {col.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Error */}
      {queryError && (
        <div className="px-4 py-2 bg-loom-error/10 border-b border-loom-error/30 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-mono text-loom-error whitespace-pre-wrap break-words flex-1 min-w-0" role="alert">{queryError}</p>
          {isAiConfigured() && (
            <button
              type="button"
              disabled={aiBusy}
              className="loom-btn-ghost text-xs border border-loom-error/40 text-loom-text shrink-0"
              onClick={() => {
                aiAbortRef.current?.abort();
                const ac = new AbortController();
                aiAbortRef.current = ac;
                setAiBusy(true);
                setToast("Repairing SQL with AI…");
                void fixSqlWithAi(localSql, queryError, activeTable, columnStats ?? [], { signal: ac.signal })
                  .then((fixed) => {
                    if (ac.signal.aborted) return;
                    if (fixed) {
                      setLocalSql(fixed);
                      setQueryError(null);
                      setToast("Updated SQL from AI suggestion — review and press Execute");
                    } else {
                      setToast("AI couldn’t repair this query — check Settings → AI Provider");
                    }
                  })
                  .finally(() => {
                    if (aiAbortRef.current === ac) aiAbortRef.current = null;
                    setAiBusy(false);
                  });
              }}
            >
              {aiBusy ? "Fixing…" : "Fix with AI"}
            </button>
          )}
        </div>
      )}

      {/* Results Grid */}
      <div className="flex-1 overflow-auto relative">
        {contextMenu && (
          <div
            className="loom-menu fixed z-50 min-w-[120px] py-1 rounded text-xs"
            style={{
              // Keep the menu on-screen near the right / bottom edges
              left: Math.max(4, Math.min(contextMenu.x, window.innerWidth - 136)),
              top: Math.max(4, Math.min(contextMenu.y, window.innerHeight - 72)),
            }}
            role="menu"
            aria-label="Result cell actions"
          >
            <button
              type="button"
              role="menuitem"
              className="w-full px-3 py-1.5 text-left text-loom-text hover:bg-loom-elevated"
              onClick={() => copyCell(contextMenu.rowIndex, contextMenu.colIndex)}
            >
              Copy cell
            </button>
            <button
              type="button"
              role="menuitem"
              className="w-full px-3 py-1.5 text-left text-loom-text hover:bg-loom-elevated"
              onClick={() => copyRow(contextMenu.rowIndex)}
            >
              Copy row
            </button>
          </div>
        )}
        {isQuerying ? (
          <QueryResultsSkeleton rows={8} cols={queryResult?.columns.length ?? 4} />
        ) : queryResult && queryResult.rows.length > 0 ? (
          <>
            <div className="loom-data-chrome sticky max-md:static top-0 z-20 bg-loom-bg border-b border-loom-border">
            <div className="flex items-center gap-2 px-3 py-1 flex-wrap">
              <span className="text-2xs text-loom-muted font-mono">
                {queryResult.rows.length < queryResult.total_rows
                  ? `First ${queryResult.rows.length.toLocaleString()} of ${queryResult.total_rows.toLocaleString()} rows (${QUERY_RESULT_ROW_CAP.toLocaleString()} cap)`
                  : `${queryResult.total_rows.toLocaleString()} rows`}
                {" "}&middot; {queryResult.columns.length} cols
                {elapsedMs != null ? ` · ${elapsedMs} ms` : ""}
              </span>
              {sortedResultRows.length > queryResultPageSize && (
                <span className="text-2xs text-loom-muted font-mono flex items-center gap-1">
                  Page
                  <button type="button" onClick={() => setQueryResultPage(queryResultPage - 1)} disabled={queryResultPage <= 0} aria-label="Previous page" className="loom-btn-ghost px-1 py-0 max-md:min-w-9 disabled:opacity-50">←</button>
                  <span>{queryResultPage + 1} of {Math.ceil(sortedResultRows.length / queryResultPageSize)}</span>
                  <button type="button" onClick={() => setQueryResultPage(queryResultPage + 1)} disabled={queryResultPage >= Math.ceil(sortedResultRows.length / queryResultPageSize) - 1} aria-label="Next page" className="loom-btn-ghost px-1 py-0 max-md:min-w-9 disabled:opacity-50">→</button>
                </span>
              )}
              <label className="sr-only" htmlFor="query-export-format">
                Export format
              </label>
              <select
                id="query-export-format"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as DataExportFormat)}
                className="loom-input text-2xs py-0.5 px-1 ml-2"
                title="Choose export format"
              >
                <option value="csv">CSV</option>
                <option value="excel-csv">CSV (Excel)</option>
                <option value="json">JSON</option>
                <option value="ndjson">NDJSON</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const capped = queryResult.rows.length < queryResult.total_rows;
                  const base = selectedFile ? `query-${selectedFile.name.replace(/\.[^.]+$/, "")}` : "query-results";
                  const filename = capped ? `${base}-first-${queryResult.rows.length}` : base;
                  if (exportFormat === "csv") {
                    downloadCsv(queryResultToCsv(queryResult), filename);
                  } else {
                    void exportQueryResult(queryResult, filename, exportFormat);
                  }
                  if (capped) {
                    setToast(
                      `Exported first ${queryResult.rows.length.toLocaleString()} rows (${QUERY_RESULT_ROW_CAP.toLocaleString()} cap)`,
                    );
                  }
                }}
                className="loom-btn-ghost text-2xs px-2 py-0.5 max-md:min-h-9 max-md:px-3 border border-loom-border rounded"
                title={
                  queryResult.rows.length < queryResult.total_rows
                    ? `Exports loaded rows only (cap ${QUERY_RESULT_ROW_CAP.toLocaleString()})`
                    : "Export all loaded rows"
                }
              >
                {queryResult.rows.length < queryResult.total_rows ? "Export CSV (capped)" : "Export CSV"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!queryResult) return;
                  applyQueryResult(queryResult, selectedFile.name);
                  setToast(`Using query results for ${viewModeName("chart")} and ${viewModeName("explorer")}`);
                  useLoomStore.getState().setViewMode("chart");
                }}
                className="text-2xs px-2 py-0.5 max-md:min-h-9 max-md:px-3 rounded border border-loom-accent/50 bg-loom-accent/10 text-loom-accent font-medium"
              >
                Chart this →
              </button>
              {diffSnapshotId && (() => {
                const snap = querySnapshots.find((s) => s.id === diffSnapshotId);
                if (!snap) return null;
                const added = queryResult.rows.length - snap.rows.length;
                const colsDiff = queryResult.columns.length !== snap.columns.length;
                return (
                  <span className="text-2xs font-mono ml-2">
                    Diff vs <strong>{snap.name}</strong>:
                    <span className={added > 0 ? "text-loom-success ml-1" : added < 0 ? "text-loom-error ml-1" : "text-loom-muted ml-1"}>
                      {added > 0 ? `+${added}` : added} rows
                    </span>
                    {colsDiff && <span className="text-loom-warning-text ml-1">cols changed</span>}
                  </span>
                );
              })()}
            </div>
            </div>
            <table className="w-full text-xs font-mono border-collapse">
              <thead className="sticky top-0 z-[1] bg-loom-bg">
                <tr>
                  {queryResult.columns.map((col, ci) => (
                    <th
                      key={`${col}-${ci}`}
                      scope="col"
                      className="loom-data-chrome px-3 py-2 text-left text-2xs font-semibold text-loom-muted uppercase tracking-wider whitespace-nowrap bg-loom-bg border-b border-loom-border"
                      aria-sort={
                        resultSort?.col === ci
                          ? resultSort.dir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <button
                        type="button"
                        className="hover:text-loom-text uppercase tracking-wider"
                        aria-label={`Sort by ${col}`}
                        onClick={() =>
                          setResultSort((prev) =>
                            prev?.col === ci
                              ? { col: ci, dir: prev.dir === "asc" ? "desc" : "asc" }
                              : { col: ci, dir: "asc" },
                          )
                        }
                      >
                        {col}
                        {resultSort?.col === ci ? (resultSort.dir === "asc" ? " ↑" : " ↓") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedResultRows.slice(queryResultPage * queryResultPageSize, (queryResultPage + 1) * queryResultPageSize).map((row, ri) => {
                  const absoluteRi = queryResultPage * queryResultPageSize + ri;
                  return (
                    <tr key={absoluteRi} className="border-b border-loom-border/30 hover:bg-loom-elevated/40">
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className="px-3 py-1.5 text-loom-text whitespace-nowrap max-w-[320px] truncate"
                          title={typeof cell === "string" && cell.length > 40 ? cell : undefined}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({ x: e.clientX, y: e.clientY, rowIndex: absoluteRi, colIndex: ci });
                          }}
                        >
                          {cell === null ? (
                            <span className="text-loom-muted/60 italic">null</span>
                          ) : typeof cell === "number" ? (
                            <span className="text-loom-accent">{formatExplorerNumber(cell)}</span>
                          ) : (
                            String(cell)
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ) : queryResult && !queryError ? (
          <EmptyState compact variant="filter" title="No rows returned">Try widening your WHERE conditions or checking the source table.{queryResult.columns.length > 0 && <p className="mt-2 font-mono break-words">Columns: {queryResult.columns.join(", ")}</p>}</EmptyState>
        ) : !queryError ? (
          <EmptyState compact variant="query" title="Run a query to see results">
            {desktop
              ? "Press Execute or ⌘/Ctrl + Enter in the editor."
              : "SQL runs in Loom Desktop — use the editor above to read and copy queries."}
          </EmptyState>
        ) : null}
      </div>
    </div>
  );
}
