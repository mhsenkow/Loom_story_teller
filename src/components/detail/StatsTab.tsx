"use client";

import { useMemo, useEffect } from "react";

import { useLoomStore } from "@/lib/store";
import { formatNumber } from "@/lib/format";
import { chartNumber } from "@/lib/chartNumbers";
import { formatUnitValue } from "@/lib/chartAxes";
import { computeDataQualityHints } from "@/lib/chartSupport";
import { sourceKindFromPath } from "@/lib/sourceRegistry";
import { feedHealthNote } from "@/lib/sourceHealth";

import { resolveDataProvenance, provenanceKindLabel, type DataProvenance } from "@/lib/dataProvenance";

import { isTauri, openExternalUrl } from "@/lib/tauri";
import EmptyState from "@/components/EmptyState";

function quantileSorted(sorted: number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export default function StatsTab() {
  const columnStats = useLoomStore((s) => s.columnStats);
  const sampleRows = useLoomStore((s) => s.sampleRows);
  const selectedFile = useLoomStore((s) => s.selectedFile);
  const feedHealth = useLoomStore((s) => s.feedHealth);
  const statsFocusColumn = useLoomStore((s) => s.statsFocusColumn);
  const setStatsFocusColumn = useLoomStore((s) => s.setStatsFocusColumn);
  const stats = useMemo(() => columnStats ?? [], [columnStats]);
  const dq = useMemo(() => computeDataQualityHints(stats, sampleRows), [stats, sampleRows]);
  const liveKind = selectedFile?.path ? sourceKindFromPath(selectedFile.path) : null;
  const liveHealth = liveKind ? feedHealth[liveKind] : undefined;
  const liveHealthText = feedHealthNote(liveHealth);
  const numericSummaries = useMemo(() => {
    const map = new Map<string, { n: number; mean: number; median: number; sd: number; iqr: number }>();
    if (!sampleRows?.rows.length) return map;
    for (const col of stats) {
      if (!/INT|FLOAT|DOUBLE|DECIMAL|REAL/i.test(col.data_type ?? "")) continue;
      const ci = sampleRows.columns.indexOf(col.name);
      if (ci < 0) continue;
      const vals: number[] = [];
      for (const r of sampleRows.rows) {
        const v = chartNumber(r[ci]);
        if (Number.isFinite(v)) vals.push(v);
      }
      if (!vals.length) continue;
      vals.sort((a, b) => a - b);
      const sum = vals.reduce((a, b) => a + b, 0);
      const mean = sum / vals.length;
      const median = quantileSorted(vals, 0.5);
      const iqr = quantileSorted(vals, 0.75) - quantileSorted(vals, 0.25);
      const variance = vals.length > 1 ? vals.reduce((a, v) => a + (v - mean) ** 2, 0) / (vals.length - 1) : 0;
      map.set(col.name, { n: vals.length, mean, median, sd: Math.sqrt(variance), iqr });
    }
    return map;
  }, [stats, sampleRows]);
  const provenance = useMemo(
    () =>
      resolveDataProvenance(selectedFile, {
        loadedRows: sampleRows?.rows.length ?? null,
        totalRows: sampleRows?.total_rows ?? selectedFile?.row_count ?? null,
      }),
    [selectedFile, sampleRows],
  );

  useEffect(() => {
    if (!statsFocusColumn) return;
    const el = document.getElementById(`loom-stat-${CSS.escape(statsFocusColumn)}`);
    if (el) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      el.classList.add("ring-1", "ring-loom-accent", "ring-offset-1", "ring-offset-loom-bg");
      const t = window.setTimeout(() => {
        el.classList.remove("ring-1", "ring-loom-accent", "ring-offset-1", "ring-offset-loom-bg");
        setStatsFocusColumn(null);
      }, 2200);
      return () => window.clearTimeout(t);
    }
    setStatsFocusColumn(null);
  }, [statsFocusColumn, setStatsFocusColumn, stats]);

  if (stats.length === 0 && !provenance) {
    return (
      <EmptyState compact title="No column stats yet">
        Select a file or run a query to see distributions and data health here.
      </EmptyState>
    );
  }

  return (
    <div className="p-3 space-y-2">
      {provenance && (
        <ProvenanceCard
          provenance={provenance}
          healthNote={liveHealthText}
          lastOk={liveHealth?.lastOk}
        />
      )}
      {stats.length === 0 ? (
        <EmptyState compact variant="quiet" title="No column stats yet">
          This source has lineage info but no typed columns in the current sample.
        </EmptyState>
      ) : (
        <>
          {(dq.nullHeavy.length > 0 || dq.constantCols.length > 0 || dq.duplicateSummary) && (
            <div
              className="loom-card border border-loom-border/80 p-2 space-y-1.5"
              role="region"
              aria-label="Data health"
            >
              <p className="text-xs font-semibold text-loom-text">Data health</p>
              {dq.nullHeavy.length > 0 && (
                <div className="text-2xs text-loom-muted">
                  <span className="text-loom-text font-medium">High nulls: </span>
                  {dq.nullHeavy.map((h) => `${h.name} (${h.pct}%)`).join(", ")}
                </div>
              )}
              {dq.constantCols.length > 0 && (
                <div className="text-2xs text-loom-muted">
                  <span className="text-loom-text font-medium">Constant / single value: </span>
                  {dq.constantCols.join(", ")}
                </div>
              )}
              {dq.duplicateSummary && (
                <div className="text-2xs text-loom-muted">
                  <span className="text-loom-text font-medium">Duplicates: </span>
                  {dq.duplicateSummary}
                </div>
              )}
            </div>
          )}
          {stats.map((col) => {
            const num = numericSummaries.get(col.name);
            const fmtNum = (v: number) =>
              col.unit ? formatUnitValue(v, { unit: col.unit, compact: true }) : formatNumber(v);
            return (
              <div
                key={String(col.name)}
                id={col.name ? `loom-stat-${CSS.escape(col.name)}` : undefined}
                className="loom-card space-y-1.5 scroll-mt-3 transition-shadow"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-mono font-medium text-loom-text break-words min-w-0">
                    {col.name ?? "—"}
                    {col.unit ? <span className="ml-1 text-2xs text-loom-accent font-normal">({col.unit})</span> : null}
                  </span>
                  <span className="loom-badge shrink-0">{col.data_type ?? "?"}</span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-2xs font-mono">
                  <StatRow label="Distinct" value={formatNumber(Number(col.distinct_count) || 0)} />
                  <StatRow label="Nulls" value={formatNumber(Number(col.null_count) || 0)} />
                  <StatRow label="Min" value={num && col.min_value != null ? fmtNum(chartNumber(col.min_value)) : "—"} />
                  <StatRow label="Max" value={num && col.max_value != null ? fmtNum(chartNumber(col.max_value)) : "—"} />
                  {num && (
                    <>
                      <StatRow label="Finite n" value={formatNumber(num.n)} />
                      <StatRow label="Mean" value={fmtNum(num.mean)} />
                      <StatRow label="Median" value={fmtNum(num.median)} />
                      <StatRow label="SD" value={fmtNum(num.sd)} />
                      <StatRow label="IQR" value={fmtNum(num.iqr)} />
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function ProvenanceCard({
  provenance,
  healthNote,
  lastOk,
}: {
  provenance: DataProvenance;
  healthNote?: string | null;
  lastOk?: number;
}) {
  const openLink = async (href: string) => {
    try {
      if (isTauri()) await openExternalUrl(href);
      else window.open(href, "_blank", "noopener,noreferrer");
    } catch {
      window.open(href, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="loom-card border border-loom-accent/25 bg-loom-accent/5 p-2.5 space-y-2">
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0 space-y-0.5">
          <p className="text-2xs uppercase tracking-[0.12em] text-loom-muted/90">Source</p>
          <p className="text-xs font-semibold text-loom-text leading-snug break-words" title={provenance.title}>
            {provenance.title}
          </p>
        </div>
        <span className="shrink-0 text-2xs px-1.5 py-0.5 rounded border border-loom-border/80 text-loom-muted">
          {provenanceKindLabel(provenance.kind)}
        </span>
      </div>
      {provenance.credit && (
        <p className="text-2xs text-loom-muted leading-snug">{provenance.credit}</p>
      )}
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-2xs text-loom-muted font-mono">
        {provenance.rowsLabel && <span>{provenance.rowsLabel}</span>}
        {provenance.capturedAt && (
          <span title={provenance.capturedAt}>
            Captured {new Date(provenance.capturedAt).toLocaleString()}
          </span>
        )}
        {lastOk != null && (
          <span title={new Date(lastOk).toLocaleString()}>
            Verified live {new Date(lastOk).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
        {healthNote && <span className="text-loom-warning-text">{healthNote}</span>}
      </div>
      {provenance.links.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {provenance.links.map((link) => (
            <button
              key={link.href}
              type="button"
              onClick={() => void openLink(link.href)}
              className="text-2xs px-2 py-1 rounded border border-loom-accent/40 text-loom-accent hover:bg-loom-accent/10 transition-colors"
              title={link.href}
              aria-label={`Open ${link.label} (opens in new tab)`}
            >
              {link.label} ↗
            </button>
          ))}
        </div>
      )}
      {!provenance.links.length && provenance.kind === "local" && (
        <p className="text-2xs text-loom-muted/80 leading-snug">
          Local file — no public URL on this dataset. Export / share will still credit the filename.
        </p>
      )}
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  const wide = value.length > 10;
  return (
    <div className={`flex justify-between items-baseline gap-2 ${wide ? "col-span-2" : ""}`}>
      <span className="text-loom-muted shrink-0">{label}</span>
      <span className="text-loom-text text-right break-words min-w-0" title={value}>{value}</span>
    </div>
  );
}
