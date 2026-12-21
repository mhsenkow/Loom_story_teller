"use client";

// Explicit two-source lookup builder with a bounded, inspectable preview before saving.
import { useEffect, useRef, useState } from "react";
import { useLoomStore } from "@/lib/store";
import {
  combineData,
  type LibraryAsset,
  type CombinationResult,
  type DataCombination,
} from "@/lib/dataLibrary";
import { loadLibraryAsset } from "@/lib/dataLibraryRuntime";
import { detectBestCanonicalRole } from "@/lib/joinKeys";
import { suggestJoinKeys } from "@/lib/diveExprNl";
import { combinationGrainOverlap } from "@/lib/metrics";
import type { JoinRole } from "@/lib/sourceRegistry";
import type { InspectResult } from "@/lib/tauri";

const JOIN_ROLES: { value: JoinRole | ""; label: string }[] = [
  { value: "", label: "Exact text match" },
  { value: "state", label: "US State (CA ↔ California ↔ 06)" },
  { value: "country", label: "Country (US ↔ USA ↔ United States)" },
  { value: "year", label: "Year (2024 ↔ 2024-01-01)" },
  { value: "month", label: "Month (2024-03 ↔ Mar 2024)" },
  { value: "date", label: "Date (ISO / calendar day)" },
];

export function DataCombinationBuilder({
  assets,
  initialRefs = [],
  onClose,
}: {
  assets: LibraryAsset[];
  initialRefs?: string[];
  onClose: () => void;
}) {
  const [leftRef, setLeftRef] = useState(initialRefs[0] ?? "");
  const [rightRef, setRightRef] = useState(initialRefs[1] ?? "");
  const [loaded, setLoaded] = useState<{
    left: InspectResult;
    right: InspectResult;
  } | null>(null);
  const [leftKey, setLeftKey] = useState("");
  const [rightKey, setRightKey] = useState("");
  const [leftKey2, setLeftKey2] = useState("");
  const [rightKey2, setRightKey2] = useState("");
  const [mode, setMode] = useState<"left" | "inner">("left");
  const [canonicalRole, setCanonicalRole] = useState<JoinRole | "">("");
  const [rightAgg, setRightAgg] = useState<"none" | "sum" | "mean" | "count">("none");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<CombinationResult | null>(null);
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const left = assets.find((a) => a.ref === leftRef),
    right = assets.find((a) => a.ref === rightRef);
  useEffect(() => {
    heading.current?.focus();
    return () => {
      generation.current = -1;
    };
  }, []);
  function resetInputs(side: "left" | "right", value: string) {
    generation.current++;
    if (side === "left") setLeftRef(value);
    else setRightRef(value);
    setLoaded(null);
    setPreview(null);
    setError("");
    setBusy(false);
    setLeftKey("");
    setRightKey("");
  }
  async function load() {
    if (!left || !right) return;
    const request = ++generation.current;
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const [l, r] = await Promise.all([
        loadLibraryAsset(left),
        loadLibraryAsset(right),
      ]);
      if (request !== generation.current) return;
      if (!l.sample.rows.length || !r.sample.rows.length)
        throw new Error(
          "A source has no rows yet. Let it connect, then load the fields again.",
        );
      setLoaded({ left: l, right: r });
      // Suggest a shared column name and auto-detect canonical join role (state/country/year/month/date).
      const shared =
        l.sample.columns.find((c) => r.sample.columns.includes(c)) ?? "";
      setLeftKey(shared);
      setRightKey(shared);
      if (shared) {
        const li = l.sample.columns.indexOf(shared);
        const ri = r.sample.columns.indexOf(shared);
        setCanonicalRole(
          detectBestCanonicalRole(
            l.sample.rows.map((row) => row[li]),
            r.sample.rows.map((row) => row[ri]),
          ),
        );
      } else {
        setCanonicalRole("");
      }
    } catch (e) {
      if (request === generation.current)
        setError(
          e instanceof Error ? e.message : "Could not load the sources.",
        );
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  function inspect() {
    if (!loaded) return;
    setError("");
    try {
      setPreview(
        combineData(
          loaded.left.sample,
          loaded.right.sample,
          leftKey,
          rightKey,
          mode,
          {
            canonicalRole: canonicalRole || undefined,
            rightAgg,
            ...(leftKey2 && rightKey2 ? { leftKey2, rightKey2 } : {}),
          },
        ),
      );
    } catch (e) {
      setPreview(null);
      setError(
        e instanceof Error ? e.message : "Could not combine these fields.",
      );
    }
  }
  function save() {
    if (!preview || !left || !right || !name.trim()) return;
    const recipe: DataCombination = {
      id: crypto.randomUUID(),
      name: name.trim(),
      left,
      right,
      leftKey,
      rightKey,
      ...(leftKey2 && rightKey2 ? { leftKey2, rightKey2 } : {}),
      mode,
      ...(canonicalRole ? { canonicalRole } : {}),
      ...(rightAgg !== "none" ? { rightAgg } : {}),
      createdAt: Date.now(),
    };
    useLoomStore.getState().saveCombination(recipe);
    useLoomStore
      .getState()
      .setToast(
        `Saved “${recipe.name}”. Reopening it reads its sources again.`,
      );
    onClose();
  }
  return (
    <section className="library-builder" aria-labelledby="combination-heading">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="library-eyebrow">New combination</p>
          <h2
            id="combination-heading"
            ref={heading}
            tabIndex={-1}
            className="text-lg font-semibold outline-none"
          >
            Bring two sources together
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="loom-btn-ghost min-h-11"
          aria-label="Cancel and close"
        >
          Cancel
        </button>
      </div>
      <p className="text-sm text-loom-muted">
        Keep the first source’s records and look up matching fields in the
        second. Saved combinations remember the connection; reopen to rebuild
        from the latest available rows.
      </p>
      <div className="library-builder-grid">
        {(["left", "right"] as const).map((side) => (
          <label key={side} className="space-y-2 text-xs font-medium">
            <span>
              {side === "left" ? "1. Primary data" : "2. Lookup data"}
            </span>
            <select
              className="loom-input w-full min-h-11"
              value={side === "left" ? leftRef : rightRef}
              onChange={(e) => resetInputs(side, e.target.value)}
            >
              <option value="">Choose a dataset…</option>
              {assets
                .filter((a) => !a.file?.path.startsWith("combination://"))
                .map((a) => (
                  <option
                    key={a.ref}
                    value={a.ref}
                    disabled={a.ref === (side === "left" ? rightRef : leftRef)}
                  >
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
        ))}
      </div>
      <p className="text-xs text-loom-muted">
        Live feeds use their current buffers. Remote CSVs are fetched again.
        Uploads use the copy on this device. Matching is exact and
        case-sensitive, with surrounding spaces ignored.
      </p>
      <button
        type="button"
        className="loom-btn-ghost border border-loom-border min-h-11 self-start"
        disabled={!left || !right || busy}
        onClick={() => void load()}
      >
        {busy
          ? "Loading source fields…"
          : loaded
            ? "Reload sources"
            : "Load fields"}
      </button>
      {loaded && (
        <>
          <div className="library-builder-grid">
            {(["left", "right"] as const).map((side) => (
              <label key={side} className="space-y-2 text-xs font-medium">
                <span>
                  {side === "left"
                    ? "Match this primary field"
                    : "To this unique lookup field"}{" "}
                  · {loaded[side].sample.rows.length.toLocaleString()} loaded
                  rows
                </span>
                <select
                  className="loom-input w-full min-h-11"
                  value={side === "left" ? leftKey : rightKey}
                  onChange={(e) => {
                    const nextLeft = side === "left" ? e.target.value : leftKey;
                    const nextRight = side === "right" ? e.target.value : rightKey;
                    if (side === "left") setLeftKey(nextLeft);
                    else setRightKey(nextRight);
                    if (nextLeft && nextRight) {
                      const li = loaded.left.sample.columns.indexOf(nextLeft);
                      const ri = loaded.right.sample.columns.indexOf(nextRight);
                      if (li >= 0 && ri >= 0) {
                        setCanonicalRole(
                          detectBestCanonicalRole(
                            loaded.left.sample.rows.map((r) => r[li]),
                            loaded.right.sample.rows.map((r) => r[ri]),
                          ),
                        );
                      }
                    }
                    setPreview(null);
                  }}
                >
                  <option value="">Choose a field…</option>
                  {loaded[side].sample.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {(() => {
            const suggestions = suggestJoinKeys(loaded.left.sample.columns, loaded.right.sample.columns);
            if (!suggestions.length) return null;
            return (
              <div className="flex flex-wrap gap-1.5 items-center text-2xs">
                <span className="text-loom-muted">Suggested:</span>
                {suggestions.map((sug) => (
                  <button
                    key={`${sug.left}:${sug.right}`}
                    type="button"
                    className="px-2 py-0.5 rounded-full border border-loom-border hover:border-loom-accent text-loom-text"
                    title={sug.reason}
                    onClick={() => {
                      setLeftKey(sug.left);
                      setRightKey(sug.right);
                      const li = loaded.left.sample.columns.indexOf(sug.left);
                      const ri = loaded.right.sample.columns.indexOf(sug.right);
                      if (li >= 0 && ri >= 0) {
                        setCanonicalRole(
                          detectBestCanonicalRole(
                            loaded.left.sample.rows.map((r) => r[li]),
                            loaded.right.sample.rows.map((r) => r[ri]),
                          ),
                        );
                      }
                      setPreview(null);
                    }}
                  >
                    {sug.left} = {sug.right}
                  </button>
                ))}
              </div>
            );
          })()}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-2xs text-loom-muted">
              <span>Second key in {left?.name ?? "first"} (optional)</span>
              <select
                className="loom-input w-full"
                aria-label="Second key in first source"
                value={leftKey2}
                onChange={(e) => {
                  setLeftKey2(e.target.value);
                  setPreview(null);
                }}
              >
                <option value="">None</option>
                {loaded.left.sample.columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-2xs text-loom-muted">
              <span>Second key in {right?.name ?? "second"} (optional)</span>
              <select
                className="loom-input w-full"
                aria-label="Second key in second source"
                value={rightKey2}
                onChange={(e) => {
                  setRightKey2(e.target.value);
                  setPreview(null);
                }}
              >
                <option value="">None</option>
                {loaded.right.sample.columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-2 text-xs font-medium">
              <span>Match mode (canonical keys)</span>
              <select
                className="loom-input w-full min-h-11"
                value={canonicalRole}
                onChange={(e) => {
                  setCanonicalRole(e.target.value as JoinRole | "");
                  setPreview(null);
                }}
              >
                {JOIN_ROLES.map((r) => (
                  <option key={r.value || "exact"} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-xs font-medium">
              <span>Duplicate lookup rows</span>
              <select
                className="loom-input w-full min-h-11"
                value={rightAgg}
                onChange={(e) => {
                  setRightAgg(e.target.value as "none" | "sum" | "mean" | "count");
                  setPreview(null);
                }}
              >
                <option value="none">Require unique lookup key</option>
                <option value="sum">Aggregate duplicates (Sum)</option>
                <option value="mean">Aggregate duplicates (Mean)</option>
                <option value="count">Count matching rows</option>
              </select>
            </label>
          </div>
          <label className="space-y-2 text-xs font-medium">
            <span>Unmatched primary records</span>
            <select
              className="loom-input w-full min-h-11"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as "left" | "inner");
                setPreview(null);
              }}
            >
              <option value="left">
                Keep them, with empty lookup fields (left join)
              </option>
              <option value="inner">Leave them out (inner join)</option>
            </select>
          </label>
          <button
            type="button"
            className="loom-btn-primary min-h-11 self-start"
            disabled={!leftKey || !rightKey || busy}
            onClick={inspect}
          >
            Preview match
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-loom-danger">
          {error}
        </p>
      )}
      {preview && (
        <div className="space-y-4 border-t border-loom-border pt-4">
          <p role="status" className="text-sm font-medium">
            {preview.matched.toLocaleString()} matched ·{" "}
            {preview.unmatched.toLocaleString()} unmatched ·{" "}
            {preview.sample.rows.length.toLocaleString()} result rows
          </p>
          {canonicalRole && loaded && (
            <p className="text-xs text-loom-muted">
              {(() => {
                const d = combinationGrainOverlap(
                  loaded.left.sample,
                  loaded.right.sample,
                  leftKey,
                  rightKey,
                  canonicalRole,
                );
                return (
                  <>
                    Grain overlap ({canonicalRole}): {d.matched.toLocaleString()} shared keys ·{" "}
                    {d.unmatched.toLocaleString()} only on one side
                  </>
                );
              })()}
            </p>
          )}
          {preview.missingKeys > 0 && (
            <p className="text-xs text-loom-muted">
              {preview.missingKeys.toLocaleString()} primary records have no matching
              key.
            </p>
          )}
          {preview.unmatchedExamples.length > 0 && (
            <p className="text-xs text-loom-muted">
              Unmatched examples: {preview.unmatchedExamples.join(", ")}
            </p>
          )}
          {preview.partial && (
            <p className="text-xs text-loom-warning-text">
              Partial input: this preview uses loaded rows, not the full source
              tables. Missing matches may exist outside these rows.
            </p>
          )}
          {preview.matched === 0 && (
            <p className="text-xs text-loom-warning-text">
              No keys matched. Check that both fields describe the same thing
              with the same spelling and units.
            </p>
          )}
          <div className="overflow-x-auto max-h-48 border border-loom-border rounded">
            <table className="text-xs whitespace-nowrap w-full">
              <caption className="text-left p-2 text-loom-muted">
                First 5 result rows
              </caption>
              <thead>
                <tr>
                  {preview.sample.columns.map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className="text-left p-2 bg-loom-elevated"
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.rows.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j} className="p-2 border-t border-loom-border">
                        {c == null ? "—" : String(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="block space-y-2 text-xs font-medium">
            <span>Combination name</span>
            <input
              className="loom-input w-full min-h-11"
              maxLength={120}
              placeholder="For example, stations with regional context"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={!name.trim() || preview.matched === 0}
            onClick={save}
            className="loom-btn-primary min-h-11"
          >
            Save combination
          </button>
          <p className="text-xs text-loom-muted">
            Saved on this device. This saves the recipe, not a frozen copy or a
            background refresh job.
          </p>
        </div>
      )}
    </section>
  );
}
