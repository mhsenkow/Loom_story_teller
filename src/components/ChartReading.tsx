/** A compact, keyboard-accessible explanation of the values actually drawn. */
"use client";

import { useState } from "react";
import type { ChartReading as Reading } from "@/lib/chartReading";
import type { HitTarget } from "@/lib/chartTooltip";
import { draftChartNarrative, isAiConfigured, type ChartNarrativeDraft } from "@/lib/aiProvider";
import { copyTextToClipboard } from "@/lib/clipboardText";

export function ChartReading({ reading, onShow, onTable, isPinned = () => false }: {
  reading: Reading;
  onShow: (hit: HitTarget) => void;
  onTable: () => void;
  isPinned?: (hit: HitTarget) => boolean;
}) {
  const [draft, setDraft] = useState<ChartNarrativeDraft | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draftErr, setDraftErr] = useState<string | null>(null);

  const runDraft = async () => {
    setDrafting(true);
    setDraftErr(null);
    const res = await draftChartNarrative(reading);
    setDrafting(false);
    if (res.ok) setDraft(res.draft);
    else setDraftErr("Couldn’t draft narrative — check Settings → AI Provider.");
  };

  return (
    <details className="loom-chart-reading group shrink-0 border-b border-loom-border bg-loom-surface text-loom-text max-h-[40%] overflow-auto">
      <summary className="cursor-pointer list-none flex items-baseline gap-2 px-3 py-2 text-xs leading-relaxed rounded-sm hover:bg-loom-elevated/60 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-loom-accent">
        <span aria-hidden="true" className="text-2xs text-loom-muted transition-transform duration-150 group-open:rotate-90 shrink-0">▸</span>
        <span className="font-semibold text-loom-accent shrink-0">At a glance</span>
        <span className="min-w-0">{reading.headline}</span>
      </summary>
      <div className="px-3 pb-3 pt-0.5 space-y-2.5">
        <p className="text-xs leading-relaxed text-loom-muted">{reading.guide}</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
          {reading.facts.map((fact, index) => {
            const pinned = isPinned(fact.hit);
            return (
              <button key={`${fact.title}-${index}`} type="button" onClick={() => onShow(fact.hit)}
                className={`text-left rounded-lg border px-2.5 py-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-loom-accent ${
                  pinned
                    ? "border-loom-accent bg-loom-accent/10 shadow-sm"
                    : "border-loom-border bg-loom-elevated hover:border-loom-accent/70 hover:bg-loom-elevated/90"
                }`}
                aria-pressed={pinned}
                aria-label={`${pinned ? "Unpin" : "Pin"} ${fact.title.toLowerCase()}: ${fact.label}, ${fact.value}`}>
                <span className="flex items-center justify-between gap-1.5">
                  <span className="text-2xs text-loom-muted truncate">{fact.title}</span>
                  <span className={`shrink-0 text-2xs px-1.5 py-px rounded-full font-medium ${pinned ? "bg-loom-accent text-loom-surface" : "bg-loom-surface text-loom-muted border border-loom-border/70"}`}>
                    {pinned ? "Pinned" : "Pin"}
                  </span>
                </span>
                <span className="block mt-0.5 text-base font-semibold tabular-nums leading-snug text-loom-text">{fact.value}</span>
                <span className="block text-xs text-loom-label break-words leading-tight">{fact.label}</span>
                <span className="sr-only">{pinned ? "Pinned · tap to remove" : "Pin on chart"}</span>
              </button>
            );
          })}
        </div>
        {draft && (
          <div className="rounded-lg border border-loom-accent/40 bg-loom-elevated p-2.5 space-y-1.5">
            <input
              type="text"
              className="loom-input w-full text-xs font-semibold"
              aria-label="Drafted headline"
              value={draft.headline}
              onChange={(e) => setDraft({ ...draft, headline: e.target.value })}
            />
            <textarea
              rows={2}
              className="loom-input w-full text-xs"
              aria-label="Drafted takeaway"
              value={draft.takeaway}
              onChange={(e) => setDraft({ ...draft, takeaway: e.target.value })}
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="loom-btn-ghost text-2xs"
                onClick={() => void copyTextToClipboard(`${draft.headline}\n\n${draft.takeaway}`)}
              >
                Copy draft
              </button>
              <button type="button" className="loom-btn-ghost text-2xs" onClick={() => setDraft(null)}>
                Dismiss
              </button>
            </div>
          </div>
        )}
        {draftErr && <p className="text-2xs text-loom-error" role="status">{draftErr}</p>}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <p className="text-2xs text-loom-muted leading-relaxed flex-1 min-w-[12rem]">{reading.context}</p>
          <div className="flex flex-wrap gap-1.5">
            {isAiConfigured() && (
              <button type="button" onClick={() => void runDraft()} disabled={drafting} className="loom-btn-ghost text-xs min-h-9 px-3">
                {drafting ? "Drafting…" : "Draft headline & takeaway"}
              </button>
            )}
            <button type="button" onClick={onTable} className="loom-btn-ghost text-xs min-h-9 px-3">See the numbers</button>
          </div>
        </div>
      </div>
    </details>
  );
}
