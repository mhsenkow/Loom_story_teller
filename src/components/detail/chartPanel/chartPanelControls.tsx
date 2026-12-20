/**
 * Chart panel shared chrome: encoding slot rows, icon toggles, color swatches,
 * shuffle-keep chips, emoji assignment UI, and save-view control.
 */
"use client";

import { useState, useMemo, useId, type ReactNode, type DragEvent } from "react";
import { ColumnFieldPicker } from "@/components/ColumnFieldPicker";
import { EncodingInfoTip } from "@/components/EncodingInfoTip";
import { ChartColorInput } from "@/components/ChartColorInput";
import { useChartTheme } from "@/components/useChartTheme";
import { getThemeUiColors, AXIS_LABEL_COLOR_SWATCHES } from "@/lib/chartPalettes";
import { CURATED_MARK_EMOJIS, MARK_SHAPE_OPTIONS } from "@/lib/chartMarks";
import { inferColumnType } from "@/lib/columnClassify";
import { chromeDomId, type ChartChromeTarget } from "@/lib/chartChromeLink";
import { assignChartEmoji, chartEmojiLabel, emojiFieldKeys, seedEmojiMap } from "@/lib/chartEmoji";
import { semanticEmojiMap } from "@/lib/discoverMarkers";
import { useLoomStore } from "@/lib/store";
import { goToDashboardsAfterSave, saveChartView } from "@/lib/saveChartView";

export const DRAG_TYPE_COLUMN = "application/x-loom-column";

export type EncodingOption = { value: string; label: string; type?: string; disabled?: boolean };

export const ENCODING_LABEL_CLASS =
  "shrink-0 w-[5rem] px-1.5 flex items-center text-2xs font-semibold text-loom-label bg-loom-bg/60 border-r border-loom-border/80 leading-snug";

/** Encoding slot type badge — same vocabulary as the field picker (# / Abc / Time); raw SQL type stays in the tooltip. */
export function shortColType(typeHint: string, colName?: string): string {
  const kind = inferColumnType(typeHint, colName);
  return kind === "quantitative" ? "#" : kind === "temporal" ? "Time" : "Abc";
}

/** Label + control row matching EncodingSlot chrome (for Aggregate, etc.). */
export function EncodingSelectSlot({
  label,
  htmlFor,
  title,
  children,
}: {
  label: string;
  htmlFor?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className="loom-encoding-slot flex items-stretch gap-0 rounded-md border border-loom-border bg-loom-elevated/40">
      <label
        htmlFor={htmlFor}
        className={ENCODING_LABEL_CLASS}
        title={title || label}
      >
        {label}
      </label>
      <div className="flex-1 min-w-0 flex items-stretch">{children}</div>
    </div>
  );
}

/** Single channel control: label + select (+ optional type), doubles as column drop target. */
export function EncodingSlot({
  label,
  value,
  options,
  typeHint,
  allowEmpty,
  emptyLabel = "None",
  isDropActive,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  onChange,
  trailing,
  chromeTarget,
  chromeActive,
  onChromeEnter,
  onChromeLeave,
  description,
  info,
  invert,
  lock,
}: {
  label: string;
  value: string;
  options: EncodingOption[];
  typeHint?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  isDropActive?: boolean;
  onDragEnter?: (e: DragEvent) => void;
  onDragOver?: (e: DragEvent) => void;
  onDragLeave?: () => void;
  onDrop?: (e: DragEvent) => void;
  onChange: (value: string) => void;
  trailing?: ReactNode;
  chromeTarget?: ChartChromeTarget;
  chromeActive?: boolean;
  onChromeEnter?: (target: ChartChromeTarget) => void;
  onChromeLeave?: () => void;
  /** Live status under the slot (counts, window mode) — keep short. */
  description?: string;
  /** Longer help behind an ⓘ tip (preferred over always-on paragraphs). */
  info?: string;
  /** Flip high → low for this channel. Shown only when a field is chosen. */
  invert?: { on: boolean; hint: string; onToggle: () => void; always?: boolean } | null;
  /** Optional lock toggle button right on the slot (e.g. Color field lock). */
  lock?: { on: boolean; hint: string; onToggle: () => void } | null;
}) {
  const droppable = Boolean(onDrop);
  const descId = useId();
  const typeBadge = typeHint ? shortColType(typeHint, value) : undefined;
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- encoding drop zone (drag-and-drop) + chrome hover link
    <div
      className="space-y-1"
      id={chromeTarget ? chromeDomId(chromeTarget) : undefined}
      data-chrome-target={chromeTarget}
      aria-dropeffect={droppable ? (isDropActive ? "copy" : "none") : undefined}
      onMouseEnter={chromeTarget && onChromeEnter ? () => onChromeEnter(chromeTarget) : undefined}
      onMouseLeave={onChromeLeave}
      onDragEnter={
        droppable
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              onDragEnter?.(e);
            }
          : undefined
      }
      onDragOver={
        droppable
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = "copy";
              onDragOver?.(e);
            }
          : undefined
      }
      onDragLeave={
        droppable
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              onDragLeave?.();
            }
          : undefined
      }
      onDrop={
        droppable
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              onDrop?.(e);
            }
          : undefined
      }
    >
      <div
        className={`
          loom-encoding-slot flex items-stretch gap-0 rounded-md border transition-colors
          ${chromeActive ? "border-loom-accent bg-loom-accent/15 ring-2 ring-loom-accent/50" : ""}
          ${!chromeActive && isDropActive ? "border-loom-accent bg-loom-accent/10 ring-1 ring-loom-accent/40" : ""}
          ${!chromeActive && !isDropActive ? "border-loom-border bg-loom-elevated/40" : ""}
          ${droppable && !isDropActive && !chromeActive ? "border-dashed" : ""}
        `}
      >
        <span
          className={`${ENCODING_LABEL_CLASS} gap-0.5`}
          title={droppable ? `${label} — pick a column or drop from Schema` : label}
          id={`${descId}-label`}
        >
          <span className="min-w-0 break-words">{label}</span>
          {info ? <EncodingInfoTip text={info} label={`About ${label}`} /> : null}
        </span>
        <ColumnFieldPicker
          value={value}
          options={options}
          onChange={onChange}
          allowEmpty={allowEmpty}
          emptyLabel={emptyLabel}
          labelledBy={`${descId}-label`}
          describedBy={description ? descId : undefined}
          ariaLabel={`${label} field`}
          typeBadge={typeBadge}
          typeBadgeTitle={typeHint}
        />
        {invert && (value || invert.always) ? (
          <button
            type="button"
            aria-pressed={invert.on}
            title={invert.hint}
            aria-label={invert.hint}
            onClick={(e) => {
              e.preventDefault();
              invert.onToggle();
            }}
            className={`shrink-0 grid w-7 place-items-center border-l text-[11px] leading-none ${
              invert.on
                ? "border-loom-accent/40 text-loom-accent bg-loom-accent/10"
                : "border-loom-border text-loom-muted/70 hover:text-loom-text"
            }`}
          >
            ↕
          </button>
        ) : null}
        {lock ? (
          <button
            type="button"
            aria-pressed={lock.on}
            title={lock.hint}
            aria-label={lock.hint}
            onClick={(e) => {
              e.preventDefault();
              lock.onToggle();
            }}
            className={`shrink-0 grid w-7 place-items-center border-l text-[11px] leading-none ${
              lock.on
                ? "border-loom-accent/40 text-loom-accent bg-loom-accent/10"
                : "border-loom-border text-loom-muted/70 hover:text-loom-text"
            }`}
          >
            {lock.on ? "🔒" : "🔓"}
          </button>
        ) : null}
      </div>
      {description ? (
        <p id={descId} className="text-2xs text-loom-muted leading-snug pl-0.5">
          {description}
        </p>
      ) : null}
      {trailing}
    </div>
  );
}

export function EncodingSectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="text-2xs font-semibold text-loom-muted uppercase tracking-wider pt-1">{children}</p>
  );
}

/** Series color preview when the Color channel is empty (theme token, not hard-coded hex). */
export function EmptySeriesColorSwatch({ title = "Series color from theme" }: { title?: string }) {
  return (
    <span
      className="inline-block size-3 shrink-0 rounded-sm border border-loom-border/70 bg-[var(--chart-1)]"
      title={title}
      aria-hidden
    />
  );
}

/** Shared “Keep while shuffling” chips — Encoding (✦/⟳) and Visual (Shuffle look). */
export function ShuffleKeepRow({
  tip,
  chips,
}: {
  tip: string;
  chips: { id: string; label: string; on: boolean; onToggle: () => void }[];
}) {
  if (chips.length === 0) return null;
  const anyOn = chips.some((c) => c.on);
  return (
    <div
      className="flex flex-wrap items-center gap-1"
      role="group"
      aria-label="Keep while shuffling"
      onKeyDown={(e) => {
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
        if (buttons.length === 0) return;
        let i = buttons.findIndex((b) => b === document.activeElement);
        if (i < 0) i = 0;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          const next = buttons[(i + 1) % buttons.length]!;
          next.focus();
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          const next = buttons[(i - 1 + buttons.length) % buttons.length]!;
          next.focus();
        } else if (e.key === "Home") {
          e.preventDefault();
          buttons[0]?.focus();
        } else if (e.key === "End") {
          e.preventDefault();
          buttons.at(-1)?.focus();
        } else if (e.key === " " || e.key === "Enter") {
          const t = document.activeElement;
          if (t instanceof HTMLButtonElement && e.currentTarget.contains(t)) {
            e.preventDefault();
            t.click();
          }
        }
      }}
    >
      <span
        className={`inline-flex size-5 items-center justify-center ${anyOn ? "text-loom-accent" : "text-loom-muted/55"}`}
        title={tip}
        aria-label={tip}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
          <rect x="2.25" y="5" width="7.5" height="5.25" rx="1" stroke="currentColor" strokeWidth="1.1" />
          <path d="M4 5V3.6a2 2 0 0 1 4 0V5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      </span>
      {chips.map((c, chipIdx) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={c.on}
          tabIndex={chipIdx === 0 ? 0 : -1}
          onClick={c.onToggle}
          onFocus={(e) => {
            const buttons = Array.from(
              e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button") ?? [],
            );
            buttons.forEach((b) => {
              b.tabIndex = b === e.currentTarget ? 0 : -1;
            });
          }}
          title={c.on ? `Locked — ${c.label} stays when you shuffle` : `Lock ${c.label} while shuffling`}
          aria-label={c.on ? `Locked ${c.label}` : `Lock ${c.label} while shuffling`}
          className={`px-1.5 py-0.5 text-2xs rounded-full ${
            c.on
              ? "text-loom-accent bg-loom-accent/10"
              : "text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
          }`}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

type IconToggleOption<T extends string | number> = {
  value: T;
  label: string;
  icon: ReactNode;
};

export const MARK_SHAPE_ICON: Record<(typeof MARK_SHAPE_OPTIONS)[number]["value"], string> = {
  circle: "●",
  "pill-vertical": "▮",
  dash: "▬",
  triangle: "▲",
  "rounded-square": "▣",
  pentagon: "⬟",
  ring: "○",
  x: "✕",
  diamond: "◆",
  pin: "⬤",
  square: "■",
  cross: "✚",
  star: "★",
  hexagon: "⬢",
};

export const BLEND_MODE_OPTIONS: { value: GlobalCompositeOperation; label: string }[] = [
  { value: "source-over", label: "Normal" },
  { value: "screen", label: "Screen" },
  { value: "multiply", label: "Multiply" },
  { value: "lighten", label: "Lighten" },
];

/** Compact icon button group for small discrete option sets (≤6). */
export function IconToggleGroup<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: IconToggleOption<T>[];
  onChange: (value: T) => void;
}) {
  const labelId = useId();
  return (
    <div>
      <p className="text-2xs text-loom-muted mb-1" id={labelId}>
        {label}
      </p>
      <div
        className="loom-inspector-choices"
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={(e) => {
          const i = options.findIndex((o) => o.value === value);
          if (i < 0) return;
          let next = i;
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            next = (i + 1) % options.length;
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            next = (i - 1 + options.length) % options.length;
          } else if (e.key === "Home") {
            next = 0;
          } else if (e.key === "End") {
            next = options.length - 1;
          } else return;
          e.preventDefault();
          onChange(options[next]!.value);
          e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
        }}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              title={opt.label}
              aria-label={opt.label}
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(opt.value)}
              data-active={active}
              className="loom-inspector-choice"
            >
              <span aria-hidden className="loom-choice-icon">{opt.icon}</span>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ColorSwatchGroup({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string; color: string }>;
  onChange: (value: string) => void;
}) {
  const theme = useChartTheme();
  const ui = getThemeUiColors(theme);
  const themeColor = options === AXIS_LABEL_COLOR_SWATCHES ? ui.label : ui.border;
  const resolved = value === "theme" ? themeColor : value;
  return (
    <div>
      <p className="text-2xs text-loom-muted mb-1">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              title={opt.label}
              aria-label={opt.label}
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`
                min-h-9 min-w-9 rounded-md border flex items-center justify-center transition-colors
                ${active ? "border-loom-accent ring-1 ring-loom-accent/50" : "border-loom-border hover:border-loom-accent/40"}
              `}
            >
              <span
                className="w-4 h-4 rounded-sm border border-loom-border/70"
                style={{
                  background:
                    opt.color === "theme"
                      ? themeColor
                      : opt.color,
                }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-2"><ChartColorInput label={`Custom ${label.toLowerCase()}`} value={resolved} onChange={onChange} /></div>
    </div>
  );
}

export const Ico = {
  plain: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <rect x="2" y="3" width="12" height="10" rx="1" />
    </svg>
  ),
  viz: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M2 12V8M6 12V5M10 12V7M14 12V3" strokeLinecap="round" />
    </svg>
  ),
  deep: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M2 13V6M5 13V4M8 13V7M11 13V3M14 13V8" strokeLinecap="round" />
      <path d="M2 3h12" opacity="0.4" />
    </svg>
  ),
  dots: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="4" cy="5" r="1.5" /><circle cx="9" cy="8" r="1.5" /><circle cx="12" cy="4" r="1.5" /><circle cx="6" cy="12" r="1.5" />
    </svg>
  ),
  squares: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <rect x="2" y="3" width="4" height="4" rx="0.5" /><rect x="9" y="6" width="4" height="4" rx="0.5" /><rect x="5" y="11" width="3" height="3" rx="0.5" />
    </svg>
  ),
  ticks: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="M3 4v3M7 6v5M11 3v4M14 8v3" strokeLinecap="round" />
    </svg>
  ),
  bar: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <rect x="2" y="8" width="3" height="6" rx="0.5" /><rect x="6.5" y="4" width="3" height="10" rx="0.5" /><rect x="11" y="6" width="3" height="8" rx="0.5" />
    </svg>
  ),
  ring: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="8" cy="8" r="4.5" /><circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  ),
  rule: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M3 13h10M3 13V3" strokeLinecap="round" />
    </svg>
  ),
  ladder: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 13h10M3 13V3M3 6h4M3 9h6M3 11h3" strokeLinecap="round" />
    </svg>
  ),
  mercury: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M8 2v9" strokeLinecap="round" /><circle cx="8" cy="13" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  spine: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M8 2v12M3 13h10" strokeLinecap="round" />
    </svg>
  ),
  index: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 13h10M3 13V3M2 5h3M2 8h3M2 11h3" strokeLinecap="round" />
    </svg>
  ),
  tape: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2 12h12M4 12V8M7 12V5M10 12V9M13 12V6" strokeLinecap="round" opacity="0.85" />
      <path d="M2 4h12" strokeDasharray="2 2" />
    </svg>
  ),
  tint: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <rect x="2" y="3" width="12" height="10" rx="1" opacity="0.35" /><rect x="5" y="6" width="6" height="4" rx="0.5" />
    </svg>
  ),
  wash: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <rect x="2" y="3" width="12" height="10" rx="1" opacity="0.2" /><path d="M2 8h12" stroke="currentColor" strokeWidth="3" opacity="0.45" />
    </svg>
  ),
  dot: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="5" opacity="0.35" /><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  alarm: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M8 3l6 10H2L8 3z" strokeLinejoin="round" /><circle cx="8" cy="11" r="0.8" fill="currentColor" stroke="none" /><path d="M8 7v2.5" strokeLinecap="round" />
    </svg>
  ),
  tag: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2 8l6-6h5v5L7 13 2 8z" strokeLinejoin="round" /><circle cx="11" cy="5" r="1" fill="currentColor" stroke="none" />
    </svg>
  ),
  pair: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M2 4h8M2 7h5" strokeLinecap="round" /><rect x="2" y="10" width="12" height="4" rx="0.5" opacity="0.4" />
    </svg>
  ),
  stack: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M3 3h10M3 6h7M3 9h10M3 12h6" strokeLinecap="round" />
    </svg>
  ),
  titleSpine: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M3 3v10M6 4h7M6 7h5" strokeLinecap="round" />
    </svg>
  ),
  caption: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="2" y="2" width="12" height="8" rx="1" opacity="0.45" /><path d="M3 13h10M3 15h6" strokeLinecap="round" />
    </svg>
  ),
  ticket: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="2" y="4" width="12" height="8" rx="1" /><path d="M5 4v8" strokeDasharray="1.5 1.5" /><path d="M7 7h5M7 9h3" strokeLinecap="round" />
    </svg>
  ),
  slab: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <rect x="2" y="3" width="12" height="4" rx="0.5" /><rect x="2" y="9" width="12" height="4" rx="0.5" opacity="0.35" />
    </svg>
  ),
  hero: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="1.5" y="2" width="13" height="12" rx="1" /><path d="M4 6h8M4 9h5" strokeLinecap="round" />
    </svg>
  ),
  compact: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="4" y="4" width="8" height="8" rx="1" /><path d="M6 7h4M6 9h2" strokeLinecap="round" />
    </svg>
  ),
  focus: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="8" cy="8" r="2" />
    </svg>
  ),
  whisper: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="8" cy="8" r="5" opacity="0.2" />
    </svg>
  ),
  soft: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="8" cy="8" r="5" opacity="0.45" />
    </svg>
  ),
  firm: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="8" cy="8" r="5" opacity="0.8" />
    </svg>
  ),
  se: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="1" opacity="0.4" /><circle cx="11" cy="11" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  sw: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="1" opacity="0.4" /><circle cx="5" cy="11" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  ne: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="1" opacity="0.4" /><circle cx="11" cy="5" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  nw: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="1" opacity="0.4" /><circle cx="5" cy="5" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  tipAuto: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="5.5" strokeDasharray="2.5 2" /><circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  ),
  tipHover: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 3l4 9 1.5-3.5L12 7 3 3z" strokeLinejoin="round" /><rect x="8" y="2" width="6" height="4" rx="0.8" opacity="0.85" />
    </svg>
  ),
  tipGlass: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="3" y="4" width="10" height="8" rx="2" opacity="0.55" /><path d="M5 7h6M5 9.5h4" strokeLinecap="round" opacity="0.9" />
    </svg>
  ),
  tipDock: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="2" width="12" height="8" rx="1" opacity="0.35" /><rect x="2" y="11" width="12" height="3" rx="0.8" fill="currentColor" stroke="none" opacity="0.85" />
    </svg>
  ),
  tipCompact: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="6" width="12" height="4" rx="2" /><path d="M5 8h6" strokeLinecap="round" />
    </svg>
  ),
  tipOff: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="3" y="4" width="10" height="7" rx="1.5" /><path d="M3 3l10 10" strokeLinecap="round" />
    </svg>
  ),
  alignLeft: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 4h10M3 7h7M3 10h10M3 13h6" strokeLinecap="round" />
    </svg>
  ),
  alignCenter: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 4h10M5 7h6M3 10h10M5 13h6" strokeLinecap="round" />
    </svg>
  ),
  alignRight: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 4h10M6 7h7M3 10h10M7 13h6" strokeLinecap="round" />
    </svg>
  ),
  weightLight: <span className="text-2xs font-light leading-none">Ag</span>,
  weightRegular: <span className="text-2xs font-normal leading-none">Ag</span>,
  weightSemi: <span className="text-2xs font-semibold leading-none">Ag</span>,
  weightBold: <span className="text-2xs font-bold leading-none">Ag</span>,
  rot0: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M3 12h10" /><text x="4" y="9" fontSize="6" fill="currentColor" stroke="none">abc</text>
    </svg>
  ),
  rot30: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <path d="M3 12h10" /><path d="M5 11l3-5" strokeLinecap="round" /><path d="M9 11l3-5" strokeLinecap="round" />
    </svg>
  ),
  rot45: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <path d="M3 12h10" /><path d="M5 11l4-4" strokeLinecap="round" /><path d="M9 11l4-4" strokeLinecap="round" />
    </svg>
  ),
  rot60: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <path d="M3 12h10" /><path d="M6 11l2-6" strokeLinecap="round" /><path d="M10 11l2-6" strokeLinecap="round" />
    </svg>
  ),
  rot90: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <path d="M3 12h10" /><path d="M6 11V4" strokeLinecap="round" /><path d="M10 11V4" strokeLinecap="round" />
    </svg>
  ),
  solid: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2 8h12" strokeLinecap="round" />
    </svg>
  ),
  dashed: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2 8h12" strokeLinecap="round" strokeDasharray="3 2" />
    </svg>
  ),
  dotted: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2 8h12" strokeLinecap="round" strokeDasharray="1 2.5" />
    </svg>
  ),
  none: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="5" /><path d="M4.5 4.5l7 7" strokeLinecap="round" />
    </svg>
  ),
} as const;

export function EmojiAssignments({
  field,
  rows,
  columns,
  map,
  onAssign,
}: {
  field: string;
  rows: unknown[][];
  columns: string[];
  map: import("@/lib/chartEmoji").ChartEmojiMap | null;
  onAssign: (map: import("@/lib/chartEmoji").ChartEmojiMap) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const semantic = semanticEmojiMap(field) ?? null;
  const keys = useMemo(
    () => emojiFieldKeys(rows, columns, field),
    [rows, columns, field],
  );
  const seeded = useMemo(
    () => seedEmojiMap(field, keys, map, semantic),
    [field, keys, map, semantic],
  );
  if (!keys.length || !seeded) return null;
  const choose = (key: string, glyph: string) => {
    const next = assignChartEmoji(field, keys, map, key, glyph, semantic);
    if (next) onAssign(next);
    setOpenKey(null);
    setCustom("");
  };
  return (
    <div className="space-y-1 pl-0.5">
      <p className="text-2xs text-loom-muted">Which symbol is which</p>
      <ul className="space-y-1">
        {keys.map((key) => {
          const glyph = seeded.values[key] ?? "⭐";
          const label = chartEmojiLabel(key, field, seeded);
          const open = openKey === key;
          return (
            <li key={key} className="rounded-md border border-loom-border/70">
              <button
                type="button"
                aria-expanded={open}
                aria-label={
                  open ? `Close symbol picker for ${label}` : `Change symbol for ${label}`
                }
                className="flex w-full items-center gap-2 min-h-8 px-2 text-left text-2xs"
                onClick={() => {
                  setOpenKey(open ? null : key);
                  setCustom("");
                }}
              >
                <span className="text-base leading-none shrink-0" aria-hidden>
                  {glyph}
                </span>
                <span className="min-w-0 flex-1 text-loom-text break-words">
                  {label}
                </span>
              </button>
              {open && (
                <div className="px-2 pb-2 space-y-1.5">
                  <div className="grid grid-cols-8 gap-1" role="listbox" aria-label={`Symbol for ${label}`}>
                    {CURATED_MARK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        role="option"
                        aria-selected={glyph === emoji}
                        aria-label={glyph === emoji ? `Selected ${emoji}` : `Use ${emoji}`}
                        className={`h-8 rounded border text-base leading-none ${
                          glyph === emoji
                            ? "border-loom-accent bg-loom-accent/15"
                            : "border-loom-border hover:border-loom-accent/40"
                        }`}
                        onClick={() => choose(key, emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-1.5 text-2xs text-loom-muted">
                    <span className="shrink-0">Or paste</span>
                    <input
                      value={custom}
                      aria-label="Or paste emoji"
                      onChange={(event) => setCustom(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") choose(key, custom);
                      }}
                      placeholder="🌪️"
                      className="min-w-0 flex-1 rounded border border-loom-border bg-transparent px-2 min-h-8 text-base"
                    />
                  </label>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --- Save chart view button (used in Chart tab) ---
export function SaveChartViewButton() {
  const selectedFile = useLoomStore((s) => s.selectedFile);
  const activeChart = useLoomStore((s) => s.activeChart);
  const chartVisualOverrides = useLoomStore((s) => s.chartVisualOverrides);
  const setToast = useLoomStore((s) => s.setToast);
  const setPromptDialog = useLoomStore((s) => s.setPromptDialog);
  const querySql = useLoomStore((s) => s.querySql);
  const sampleRows = useLoomStore((s) => s.sampleRows);
  if (!selectedFile || !activeChart) return null;
  return (
    <button
      type="button"
      onClick={() => {
        const base = {
          filePath: selectedFile.path,
          fileName: selectedFile.name,
          chart: activeChart,
          visualOverrides: chartVisualOverrides,
          querySql,
          sampleRows,
        };
        setPromptDialog({
          title: "Save chart view",
          message: "Name this view, then save it — or save and jump to Dashboards to place it.",
          defaultValue: activeChart.title || "Chart view",
          confirmLabel: "Save",
          secondaryConfirmLabel: "Save and go to Dashboards",
          onConfirm: async (name) => {
            if (name == null || !name.trim()) return;
            const id = await saveChartView({ ...base, name });
            setToast(id ? "Chart view saved" : "Could not save chart view");
          },
          onSecondaryConfirm: async (name) => {
            if (name == null || !name.trim()) return;
            const id = await saveChartView({ ...base, name });
            if (!id) {
              setToast("Could not save chart view");
              return;
            }
            goToDashboardsAfterSave();
            setToast("Saved — add it to a dashboard");
          },
        });
      }}
      className="text-2xs py-0.5 px-1.5 rounded border border-loom-border text-loom-muted hover:text-loom-text hover:border-loom-accent"
    >
      Save view
    </button>
  );
}