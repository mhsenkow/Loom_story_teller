// =================================================================
// DiscoverChoice — sentence filter, or a full picker when it's long
// =================================================================
// Short lists stay a native menu. Past DISCOVER_CHOICE_MODAL_AT the
// menu becomes a stage: icon, one-line description, and official US
// datasets (USAFacts, Data.gov, Treasury, spending, Census, FEMA)
// gathered at the top.
// =================================================================

"use client";

import { useId, useMemo, useRef, useState, type RefObject } from "react";
import { Dialog } from "@/components/ui/Dialog";
import {
  discoverChoiceUsesModal,
  faviconForHomepage,
  filterDiscoverChoices,
  groupDiscoverChoices,
  type DiscoverChoiceOption,
} from "@/lib/discoverChoice";

export type DiscoverChoiceProps = {
  /** Accessible name of the filter. */
  label: string;
  /** Dialog heading. Defaults to the label. */
  title?: string;
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  options: DiscoverChoiceOption[];
  /** Section title for featured rows. Omit to keep them in their groups. */
  featuredHeading?: string;
  searchPlaceholder?: string;
};

export function DiscoverChoice({
  label,
  title,
  value,
  onChange,
  allLabel,
  options,
  featuredHeading,
  searchPlaceholder = "Search",
}: DiscoverChoiceProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const useModal = discoverChoiceUsesModal(options.length);
  const current = value === "all" ? allLabel : options.find((option) => option.value === value)?.label ?? allLabel;

  if (!useModal) {
    return (
      <label>
        <span className="sr-only">{label}</span>
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="all">{allLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <div className="discover-choice">
      <button
        type="button"
        className="discover-choice-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}, ${current}`}
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        <span>{current}</span>
        <span aria-hidden>▾</span>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        labelledBy={titleId}
        stage
        zIndex={120}
        initialFocusRef={searchRef}
        panelClassName="discover-choice-dialog"
      >
        <ChoiceStage
          titleId={titleId}
          label={label}
          title={title ?? label}
          value={value}
          allLabel={allLabel}
          options={options}
          query={query}
          onQuery={setQuery}
          searchRef={searchRef}
          searchPlaceholder={searchPlaceholder}
          featuredHeading={featuredHeading}
          onClose={() => setOpen(false)}
          onPick={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      </Dialog>
    </div>
  );
}

function ChoiceStage({
  titleId,
  label,
  title,
  value,
  allLabel,
  options,
  query,
  onQuery,
  searchRef,
  searchPlaceholder,
  featuredHeading,
  onClose,
  onPick,
}: {
  titleId: string;
  label: string;
  title: string;
  value: string;
  allLabel: string;
  options: DiscoverChoiceOption[];
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  searchPlaceholder: string;
  featuredHeading?: string;
  onClose: () => void;
  onPick: (value: string) => void;
}) {
  const filtered = useMemo(() => filterDiscoverChoices(options, query), [options, query]);
  const { featured, groups } = useMemo(() => groupDiscoverChoices(filtered), [filtered]);
  const showFeatured = Boolean(featuredHeading) && featured.length > 0;

  return (
    <div className="discover-choice-panel">
      <header className="discover-choice-head">
        <div>
          <p className="discover-kicker">{label}</p>
          <h2 id={titleId}>{title}</h2>
        </div>
        <button type="button" className="discover-icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="discover-choice-search">
        <input
          ref={searchRef}
          type="search"
          value={query}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          onChange={(event) => onQuery(event.target.value)}
        />
        <span>
          {filtered.length} of {options.length}
        </span>
      </div>
      <div className="discover-choice-scroll">
        <button
          type="button"
          className="discover-choice-all"
          aria-pressed={value === "all"}
          onClick={() => onPick("all")}
        >
          <span>{allLabel}</span>
          <span>{options.length}</span>
        </button>
        {showFeatured && (
          <section>
            <h3>{featuredHeading}</h3>
            <p>Census, Treasury, spending, and disaster figures you can chart directly.</p>
            <div className="discover-choice-grid">
              {featured.map((option) => (
                <ChoiceCard key={option.value} option={option} selected={option.value === value} onPick={onPick} />
              ))}
            </div>
          </section>
        )}
        {groups.map((group) => (
          <section key={group.name}>
            <h3>{group.name}</h3>
            <div className="discover-choice-grid">
              {group.options.map((option) => (
                <ChoiceCard key={option.value} option={option} selected={option.value === value} onPick={onPick} />
              ))}
            </div>
          </section>
        ))}
        {!showFeatured && groups.length === 0 && <p className="discover-choice-empty">Nothing matches that search.</p>}
      </div>
    </div>
  );
}

function ChoiceCard({
  option,
  selected,
  onPick,
}: {
  option: DiscoverChoiceOption;
  selected: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <button
      type="button"
      className="discover-choice-card"
      aria-pressed={selected}
      data-featured={option.featured || undefined}
      onClick={() => onPick(option.value)}
    >
      <SourceMark homepage={option.homepage} label={option.label} />
      <span className="discover-choice-title">
        {option.label}
        {option.badge && <span className="discover-choice-badge">{option.badge}</span>}
      </span>
      {option.description && <span className="discover-choice-desc">{option.description}</span>}
    </button>
  );
}

function SourceMark({ homepage, label }: { homepage?: string; label: string }) {
  const [broken, setBroken] = useState(false);
  const src = faviconForHomepage(homepage);
  if (!src || broken) {
    return (
      <span className="discover-choice-fallback" aria-hidden>
        {label.trim().charAt(0).toUpperCase() || "·"}
      </span>
    );
  }
  return (
    // Publisher icons come from arbitrary hosts, so they stay a plain image.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="discover-choice-favicon"
      alt=""
      width={28}
      height={28}
      src={src}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
}
