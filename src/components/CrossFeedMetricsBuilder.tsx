"use client";

// Cross-Feed Metrics Builder UI — compose a collection-scoped metric across
// two or more feeds/datasets on canonical join keys and open the result in
// Chart or Explorer.

import { useMemo, useState } from "react";
import { useLoomStore } from "@/lib/store";
import {
  SOURCE_BY_KIND,
  SOURCE_DEFS,
  SOURCE_EXPLORE_ROWS,
  sourceKindFromPath,
  type JoinRole,
  type SourceKind,
} from "@/lib/sourceRegistry";
import { sourceSnapshot, sourceStart, sourceStatus } from "@/lib/tauri";
import { pathForRef } from "@/lib/sourceRef";
import { applyQueryResult } from "@/lib/datasetPipeline";
import {
  buildMetricQueryResult,
  type AggFn,
  type BuiltMetricOutput,
  type MetricBuilderMode,
  type MetricInput,
} from "@/lib/metrics";
import type { DataCollection } from "@/lib/collections";
import type { QueryResult } from "@/lib/queryTypes";
import type { FileEntry } from "@/lib/store/types";

const JOIN_ROLES: { id: JoinRole; label: string }[] = [
  { id: "state", label: "US State" },
  { id: "country", label: "Country" },
  { id: "year", label: "Year" },
  { id: "month", label: "Month" },
  { id: "date", label: "Date" },
];

const AGG_OPTIONS: { id: AggFn; label: string }[] = [
  { id: "count", label: "Row count" },
  { id: "sum", label: "Sum" },
  { id: "mean", label: "Mean" },
  { id: "min", label: "Min" },
  { id: "max", label: "Max" },
];

const FORMULA_PRESETS = [
  { label: "a / b", expr: "a / b" },
  { label: "a / b * 1M", expr: "a / b * 1000000" },
  { label: "a - b", expr: "a - b" },
  { label: "% diff", expr: "(a - b) / b * 100" },
];

const ALIASES = ["a", "b", "c", "d"] as const;
const NUMERIC_TYPES = new Set(["DOUBLE", "INTEGER", "BIGINT", "FLOAT"]);

interface InputSlot {
  alias: string;
  sourceKind: SourceKind;
  column: string;
  agg: AggFn;
  joinKey: string;
}

interface SourceOption {
  kind: SourceKind;
  label: string;
  fromCollection: boolean;
}

function defaultColumnFor(kind: SourceKind): string {
  const def = SOURCE_BY_KIND[kind];
  if (!def) return "";
  return def.columns.find((_, i) => NUMERIC_TYPES.has(def.types[i] ?? "")) ?? def.columns[0] ?? "";
}

function defaultJoinKeyFor(kind: SourceKind, role: JoinRole): string {
  const def = SOURCE_BY_KIND[kind];
  if (!def) return "";
  if (def.joinKeys?.[role]) return def.joinKeys[role]!;
  const lower = role.toLowerCase();
  return def.columns.find((c) => c.toLowerCase().includes(lower)) ?? def.columns[0] ?? "";
}

async function fetchSourceSample(kind: SourceKind): Promise<QueryResult> {
  const st = useLoomStore.getState();
  if (st.selectedFile?.path === `stream://${kind}` && st.sampleRows?.rows.length) {
    return st.sampleRows;
  }
  let status = await sourceStatus(kind);
  if (!status.running) {
    await sourceStart(kind);
    status = await sourceStatus(kind);
  }
  let snap = await sourceSnapshot(kind, SOURCE_EXPLORE_ROWS);
  for (let i = 0; i < 6 && !snap.sample.rows.length; i++) {
    await new Promise((r) => setTimeout(r, 800));
    snap = await sourceSnapshot(kind, SOURCE_EXPLORE_ROWS);
  }
  return snap.sample;
}

export function CrossFeedMetricsBuilder({
  collection,
  onClose,
}: {
  collection: DataCollection;
  onClose?: () => void;
}) {
  const setToast = useLoomStore((s) => s.setToast);
  const setSelectedFile = useLoomStore((s) => s.setSelectedFile);
  const setViewMode = useLoomStore((s) => s.setViewMode);
  const touchLibraryCollection = useLoomStore((s) => s.touchLibraryCollection);

  const sourceOptions = useMemo<SourceOption[]>(() => {
    const seen = new Set<SourceKind>();
    const opts: SourceOption[] = [];
    for (const piece of collection.pieces) {
      if (piece.kind !== "data") continue;
      const path = pathForRef(piece.ref);
      const kind = sourceKindFromPath(path);
      if (!kind || seen.has(kind)) continue;
      seen.add(kind);
      opts.push({ kind, label: piece.name, fromCollection: true });
    }
    for (const def of SOURCE_DEFS) {
      if (seen.has(def.kind)) continue;
      seen.add(def.kind);
      opts.push({ kind: def.kind, label: def.label, fromCollection: false });
    }
    return opts;
  }, [collection.pieces]);

  const initialKinds = useMemo<[SourceKind, SourceKind]>(() => {
    const fromCol = sourceOptions.filter((o) => o.fromCollection).map((o) => o.kind);
    const first = fromCol[0] ?? "fema";
    const second = fromCol[1] ?? (first === "usafacts_states" ? "fema" : "usafacts_states");
    return [first, second];
  }, [sourceOptions]);

  const [name, setName] = useState(`${collection.intent} metric`);
  const [role, setRole] = useState<JoinRole>("state");
  const [mode, setMode] = useState<MetricBuilderMode>("formula");
  const [expression, setExpression] = useState("a / b");
  const [slots, setSlots] = useState<InputSlot[]>(() => [
    {
      alias: "a",
      sourceKind: initialKinds[0],
      column: "",
      agg: "count",
      joinKey: defaultJoinKeyFor(initialKinds[0], "state"),
    },
    {
      alias: "b",
      sourceKind: initialKinds[1],
      column: defaultColumnFor(initialKinds[1]),
      agg: "sum",
      joinKey: defaultJoinKeyFor(initialKinds[1], "state"),
    },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<BuiltMetricOutput | null>(null);

  const updateSlot = (idx: number, patch: Partial<InputSlot>) => {
    setSlots((prev) =>
      prev.map((slot, i) => {
        if (i !== idx) return slot;
        const next = { ...slot, ...patch };
        if (patch.sourceKind && patch.sourceKind !== slot.sourceKind) {
          next.column = next.agg === "count" ? "" : defaultColumnFor(patch.sourceKind);
          next.joinKey = defaultJoinKeyFor(patch.sourceKind, role);
        }
        if (patch.agg === "count") next.column = "";
        else if (patch.agg && !next.column) next.column = defaultColumnFor(next.sourceKind);
        return next;
      }),
    );
    setOutput(null);
  };

  const changeRole = (nextRole: JoinRole) => {
    setRole(nextRole);
    setSlots((prev) =>
      prev.map((slot) => ({
        ...slot,
        joinKey: defaultJoinKeyFor(slot.sourceKind, nextRole),
      })),
    );
    setOutput(null);
  };

  const addSlot = () => {
    if (slots.length >= ALIASES.length) return;
    const alias = ALIASES[slots.length]!;
    const fallbackKind = sourceOptions[slots.length]?.kind ?? sourceOptions[0]?.kind ?? "usgs";
    setSlots((prev) => [
      ...prev,
      {
        alias,
        sourceKind: fallbackKind,
        column: defaultColumnFor(fallbackKind),
        agg: "mean",
        joinKey: defaultJoinKeyFor(fallbackKind, role),
      },
    ]);
    setOutput(null);
  };

  const removeSlot = (idx: number) => {
    if (slots.length <= 2) return;
    setSlots((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, alias: ALIASES[i]! })));
    setOutput(null);
  };

  const compute = async (): Promise<BuiltMetricOutput | null> => {
    setBusy(true);
    setError(null);
    try {
      const samples = await Promise.all(slots.map((s) => fetchSourceSample(s.sourceKind)));
      const inputs: MetricInput[] = slots.map((s, i) => ({
        alias: s.alias,
        column: s.agg === "count" ? null : s.column || null,
        agg: s.agg,
        columns: samples[i]!.columns,
        rows: samples[i]!.rows,
        grainColumns: { [role]: s.joinKey },
      }));
      const kindByAlias = Object.fromEntries(slots.map((s) => [s.alias, s.sourceKind]));
      const built = buildMetricQueryResult(
        {
          name: name.trim() || "Cross-feed metric",
          inputs,
          grain: [role],
          expression,
        },
        mode,
        kindByAlias,
      );
      setOutput(built);
      return built;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const openOutput = async (target: "chart" | "explorer") => {
    const built = output ?? (await compute());
    if (!built) return;
    if (!built.result.rows.length) {
      setToast("No matching rows on that join key yet. Try another join role or column.");
      return;
    }
    const metricTitle = name.trim() || "Cross-feed metric";
    const slug = metricTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "metric";
    const syntheticFile: FileEntry = {
      path: `metric://${collection.id}/${slug}`,
      name: `${metricTitle}.csv`,
      extension: "csv",
      row_count: built.result.total_rows,
      size_bytes: 0,
    };
    touchLibraryCollection(collection.id);
    setSelectedFile(syntheticFile);
    applyQueryResult(built.result, syntheticFile.name);
    setViewMode(target);
    setToast(`Opened “${metricTitle}” (${built.result.total_rows} rows) in ${target === "chart" ? "Chart" : "Explorer"}.`);
  };

  return (
    <div
      className="rounded-md border border-loom-border bg-loom-bg/60 p-3 space-y-3"
      data-testid="cross-feed-metrics-builder"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-loom-text">Cross-feed metric builder</h4>
          <p className="text-2xs text-loom-muted">
            Join sources inside “{collection.intent}” on a shared key, then chart or explore the result.
          </p>
        </div>
        {onClose && (
          <button type="button" className="loom-btn-ghost text-2xs px-2 py-1 rounded" onClick={onClose}>
            Close
          </button>
        )}
      </div>

      <div className="grid sm:grid-cols-3 gap-2">
        <label className="block sm:col-span-1">
          <span className="block text-2xs text-loom-label mb-1">Metric name</span>
          <input
            type="text"
            className="loom-input w-full text-xs"
            value={name}
            aria-label="Metric name"
            onChange={(e) => {
              setName(e.target.value);
              setOutput(null);
            }}
          />
        </label>
        <label className="block">
          <span className="block text-2xs text-loom-label mb-1">Join key role</span>
          <select
            className="loom-input w-full text-xs"
            aria-label="Join key role"
            value={role}
            onChange={(e) => changeRole(e.target.value as JoinRole)}
          >
            {JOIN_ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="block text-2xs text-loom-label mb-1">Mode</span>
          <div className="flex gap-1" role="radiogroup" aria-label="Metric mode">
            {(["formula", "compare"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                className={`flex-1 rounded border px-2 py-1 text-xs capitalize ${
                  mode === m
                    ? "border-loom-accent bg-loom-accent/10 text-loom-text"
                    : "border-loom-border text-loom-muted"
                }`}
                onClick={() => {
                  setMode(m);
                  setOutput(null);
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-2xs uppercase tracking-wide text-loom-label">Sources &amp; measures</span>
          {slots.length < ALIASES.length && (
            <button type="button" className="loom-btn-ghost text-2xs px-2 py-0.5 rounded" onClick={addSlot}>
              + Add source
            </button>
          )}
        </div>
        {slots.map((slot, idx) => {
          const def = SOURCE_BY_KIND[slot.sourceKind];
          const cols = def?.columns ?? [];
          return (
            <div
              key={slot.alias}
              className="grid grid-cols-12 gap-1.5 items-end border border-loom-border/70 rounded p-2 bg-loom-surface/50"
            >
              <div className="col-span-12 sm:col-span-4">
                <span className="block text-2xs text-loom-label mb-0.5">
                  Source <code className="font-mono text-loom-accent-text">{slot.alias}</code>
                </span>
                <select
                  className="loom-input w-full text-xs"
                  aria-label={`Source ${slot.alias}`}
                  value={slot.sourceKind}
                  onChange={(e) => updateSlot(idx, { sourceKind: e.target.value as SourceKind })}
                >
                  {sourceOptions.map((o) => (
                    <option key={o.kind} value={o.kind}>
                      {o.fromCollection ? `★ ${o.label}` : o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-4 sm:col-span-2">
                <span className="block text-2xs text-loom-label mb-0.5">Agg</span>
                <select
                  className="loom-input w-full text-xs"
                  aria-label={`Aggregation ${slot.alias}`}
                  value={slot.agg}
                  onChange={(e) => updateSlot(idx, { agg: e.target.value as AggFn })}
                >
                  {AGG_OPTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-4 sm:col-span-3">
                <span className="block text-2xs text-loom-label mb-0.5">Measure</span>
                <select
                  className="loom-input w-full text-xs"
                  aria-label={`Measure column ${slot.alias}`}
                  disabled={slot.agg === "count"}
                  value={slot.column}
                  onChange={(e) => updateSlot(idx, { column: e.target.value })}
                >
                  <option value="">{slot.agg === "count" ? "All rows" : "Pick column"}</option>
                  {cols.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-3 sm:col-span-2">
                <span className="block text-2xs text-loom-label mb-0.5">Join col</span>
                <select
                  className="loom-input w-full text-xs"
                  aria-label={`Join column ${slot.alias}`}
                  value={slot.joinKey}
                  onChange={(e) => updateSlot(idx, { joinKey: e.target.value })}
                >
                  {cols.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-1 flex justify-end">
                {slots.length > 2 && (
                  <button
                    type="button"
                    className="loom-btn-ghost text-2xs px-1.5 py-1 rounded text-loom-muted hover:text-loom-error"
                    aria-label={`Remove source ${slot.alias}`}
                    onClick={() => removeSlot(idx)}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {mode === "formula" ? (
        <div className="space-y-1.5">
          <label className="block">
            <span className="block text-2xs text-loom-label mb-1">Formula expression</span>
            <input
              type="text"
              className="loom-input w-full font-mono text-xs"
              aria-label="Formula expression"
              value={expression}
              placeholder="e.g. a / b * 1000000"
              onChange={(e) => {
                setExpression(e.target.value);
                setOutput(null);
              }}
            />
          </label>
          <div className="flex flex-wrap gap-1">
            {FORMULA_PRESETS.map((p) => (
              <button
                key={p.expr}
                type="button"
                className="library-micro font-mono"
                onClick={() => {
                  setExpression(p.expr);
                  setOutput(null);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-2xs text-loom-muted">
          Compare mode keeps each source&apos;s aggregated value side-by-side and adds <code className="font-mono">diff</code> (a − b) and <code className="font-mono">ratio</code> (a ÷ b).
        </p>
      )}

      {error && <p className="text-xs text-loom-error">{error}</p>}

      {output && (
        <div className="rounded border border-loom-border bg-loom-surface/60 p-2 space-y-2">
          <p className="text-2xs text-loom-muted" role="status">
            Matched <strong className="text-loom-text">{output.metricResult.diagnostics.matched}</strong> keys ·{" "}
            {output.metricResult.diagnostics.unmatched} unmatched
            {Object.entries(output.metricResult.diagnostics.droppedInputRows)
              .map(([k, v]) => (v > 0 ? ` · ${v} dropped from ${k}` : ""))
              .join("")}
          </p>
          {output.result.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-2xs font-mono border-collapse">
                <thead>
                  <tr className="border-b border-loom-border text-loom-label">
                    {output.result.columns.map((col) => (
                      <th key={col} className="text-left pr-3 py-1 font-medium">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {output.result.rows.slice(0, 5).map((r, ri) => (
                    <tr key={ri} className="border-b border-loom-border/40 last:border-0">
                      {r.map((cell, ci) => (
                        <td key={ci} className="pr-3 py-1 text-loom-text whitespace-nowrap">
                          {typeof cell === "number" ? Number(cell.toPrecision(4)) : cell == null ? "—" : String(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details className="text-2xs">
            <summary className="cursor-pointer text-loom-muted">DuckDB SQL preview</summary>
            <pre className="mt-1 p-2 rounded bg-loom-bg overflow-x-auto font-mono text-2xs text-loom-text">
              {output.sql}
            </pre>
          </details>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          className="loom-btn text-xs px-3 py-1.5 rounded-md"
          disabled={busy}
          onClick={() => void compute()}
        >
          {busy ? "Computing…" : "Preview metric"}
        </button>
        <button
          type="button"
          className="loom-btn-primary text-xs px-3 py-1.5 rounded-md"
          disabled={busy}
          onClick={() => void openOutput("chart")}
        >
          Open in Chart
        </button>
        <button
          type="button"
          className="loom-btn-ghost text-xs px-3 py-1.5 rounded-md border border-loom-border"
          disabled={busy}
          onClick={() => void openOutput("explorer")}
        >
          Open in Explorer
        </button>
      </div>
    </div>
  );
}
