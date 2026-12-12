// =================================================================
// PublicCatalogSections — Data & sources: Socrata city/state search +
// TidyTuesday weekly shelf. Pure parsing lives in src/lib/publicCatalogs.ts;
// loading goes through the Sidebar's remote-CSV path (web Explore via
// /api/fetch-csv, desktop Save to folder).
// =================================================================

"use client";

import { SaveButton } from "@/components/SourcePrefControls";
import { useEffect, useId, useMemo, useRef, useState, type ComponentType } from "react";
import {
  SOCRATA_PORTALS,
  SOCRATA_SUGGESTIONS,
  fetchTidyTuesdayIndex,
  fetchTidyTuesdayYearTitles,
  filterTidyTuesdayWeeks,
  searchSocrata,
  socrataCsvUrl,
  socrataFileName,
  socrataPortalLabel,
  socrataRowLimit,
  tidyTuesdayTitle,
  tidyTuesdayWeekUrl,
  TIDYTUESDAY_HOME,
  type SocrataDataset,
  type SocrataSort,
  type TidyTuesdayFile,
  type TidyTuesdayWeek,
} from "@/lib/publicCatalogs";

type HeadingProps = { title: string; lede?: string; meta?: string };

export interface CatalogSectionProps {
  /** Sidebar's `SectionHeading`, so both sections match the others. */
  Heading: ComponentType<HeadingProps>;
  /** CSS `order` inside the Data & sources column. */
  order: number;
  expanded: boolean;
  canLoadInBrowser: boolean;
  canSaveToFolder: boolean;
  isScanning: boolean;
  loadingId: string | null;
  savingId: string | null;
  onExplore: (url: string, filename: string, id: string, opts?: { rowLimit?: number }) => void;
  onSave: (url: string, filename: string, id: string) => void;
}

const BTN_EXPLORE =
  "library-pack-action text-2xs px-2 py-1 max-md:min-h-9 max-md:px-3 max-md:text-xs rounded border border-loom-accent/40 text-loom-accent hover:bg-loom-accent/10 disabled:opacity-50";
const BTN_SAVE =
  "library-pack-action text-2xs px-2 py-1 max-md:min-h-9 max-md:px-3 max-md:text-xs rounded border border-loom-border text-loom-muted hover:text-loom-text disabled:opacity-50";
const EXTERNAL_ICON = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
  </svg>
);

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function formatDay(iso?: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// ---- City & state open data (Socrata) -------------------------------------

const SOCRATA_SORTS: { value: SocrataSort; label: string }[] = [
  { value: "relevance", label: "Best match" },
  { value: "popular", label: "Most viewed" },
  { value: "updated", label: "Recently updated" },
];

export function SocrataCatalogSection({
  Heading,
  order,
  expanded,
  canLoadInBrowser,
  canSaveToFolder,
  isScanning,
  loadingId,
  savingId,
  onExplore,
  onSave,
}: CatalogSectionProps) {
  const uid = useId();
  const [draft, setDraft] = useState("311");
  const [request, setRequest] = useState<{ q: string; domain: string; sort: SocrataSort }>({
    q: "311",
    domain: "",
    sort: "relevance",
  });
  const [datasets, setDatasets] = useState<SocrataDataset[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    searchSocrata({ query: request.q, domain: request.domain || undefined, sort: request.sort, limit: 30 })
      .then((rows) => {
        if (!cancelled) setDatasets(rows);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(errorText(e, "City & state search failed"));
        setDatasets([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  const runSearch = (q: string) => {
    setDraft(q);
    setRequest((r) => ({ ...r, q: q.trim() }));
  };

  return (
    <section aria-label="City and state open data" style={{ order }}>
      <Heading
          title="City & state open data"
          lede={
            canLoadInBrowser
              ? "Search Socrata, or pick a city, state, or agency. Explore loads the rows straight into Chart."
              : "Search Socrata, or pick a city, state, or agency. Save CSVs into your folder."
          }
          meta={!loading && datasets.length > 0 ? `${datasets.length}` : undefined}
        />
      <div className="space-y-2 px-1 mb-2">
        <form
          role="search"
          className="library-sentence"
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(draft);
          }}
        >
          <span className="library-sentence-phrase">
            <span className="library-sentence-lead">searching</span>
            <label htmlFor={`${uid}-q`}>
              <span className="sr-only">Search city and state portals</span>
              <input
                id={`${uid}-q`}
                type="search"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="311, trees, crashes"
                enterKeyHint="search"
              />
            </label>
            <button type="submit" className="discover-icon-button" disabled={loading} aria-label="Search city and state portals">
              <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
            </button>
          </span>
          <span className="library-sentence-phrase">
            <span aria-hidden>in</span>
            <label htmlFor={`${uid}-portal`}>
              <span className="sr-only">Portal</span>
              <select
                id={`${uid}-portal`}
                value={request.domain}
                onChange={(e) => setRequest((r) => ({ ...r, domain: e.target.value }))}
              >
                <option value="">All portals</option>
                <optgroup label="Cities">
                  {SOCRATA_PORTALS.filter((p) => p.group === "city").map((p) => (
                    <option key={p.domain} value={p.domain}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="States & provinces">
                  {SOCRATA_PORTALS.filter((p) => p.group === "state").map((p) => (
                    <option key={p.domain} value={p.domain}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Agencies">
                  {SOCRATA_PORTALS.filter((p) => p.group === "agency").map((p) => (
                    <option key={p.domain} value={p.domain}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </span>
          <span className="library-sentence-phrase">
            <span aria-hidden>by</span>
            <label htmlFor={`${uid}-sort`}>
              <span className="sr-only">Sort</span>
              <select
                id={`${uid}-sort`}
                value={request.sort}
                onChange={(e) => setRequest((r) => ({ ...r, sort: e.target.value as SocrataSort }))}
              >
                {SOCRATA_SORTS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </span>
        </form>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested searches">
          {SOCRATA_SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => runSearch(s)}
              aria-pressed={request.q === s}
              className={`text-2xs px-2 py-0.5 max-md:min-h-8 max-md:px-2.5 rounded-full border transition-colors ${
                request.q === s
                  ? "border-loom-accent bg-loom-accent/10 text-loom-accent"
                  : "border-loom-border text-loom-muted hover:text-loom-text hover:border-loom-accent/50"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div aria-live="polite" aria-atomic="true" aria-busy={loading || undefined} className="min-h-[1.25rem]">
        {loading && <p className="text-2xs text-loom-muted px-1 py-2">Searching portals…</p>}
        {!loading && error && <p className="text-2xs text-loom-warning-text px-1 py-1">{error}</p>}
        {!loading && !error && datasets.length === 0 && (
          <p className="text-2xs text-loom-muted px-1 py-2">No tables matched. Try fewer or different words.</p>
        )}
        {!loading && !error && datasets.length > 0 && (
          <p className="sr-only">{datasets.length} datasets found</p>
        )}
      </div>
      <ul className={expanded ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 content-start" : "space-y-2.5"}>
        {datasets.map((ds) => (
          <SocrataCard
            key={`${ds.domain}/${ds.id}`}
            ds={ds}
            canLoadInBrowser={canLoadInBrowser}
            canSaveToFolder={canSaveToFolder}
            isScanning={isScanning}
            loadingId={loadingId}
            savingId={savingId}
            onExplore={onExplore}
            onSave={onSave}
          />
        ))}
      </ul>
      <a
        href="https://dev.socrata.com/docs/other/discovery"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 mt-2 text-2xs text-loom-muted hover:text-loom-accent"
        aria-label="Socrata Discovery API documentation (opens in new tab)"
      >
        Powered by the Socrata Discovery API
        {EXTERNAL_ICON}
      </a>
    </section>
  );
}

function SocrataCard({
  ds,
  canLoadInBrowser,
  canSaveToFolder,
  loadingId,
  savingId,
  onExplore,
  onSave,
}: Omit<CatalogSectionProps, "Heading" | "order" | "expanded"> & { ds: SocrataDataset }) {
  const id = `socrata:${ds.domain}/${ds.id}`;
  const rowLimit = socrataRowLimit(ds.columnCount);
  const url = socrataCsvUrl(ds, rowLimit);
  const filename = socrataFileName(ds);
  const portal = socrataPortalLabel(ds.domain);
  const updated = formatDay(ds.updatedAt);
  return (
    <li className="border border-loom-border rounded-lg p-2.5 bg-loom-surface/50 space-y-1.5 min-w-0">
      <p className="text-2xs text-loom-muted truncate" title={ds.domain}>
        {portal !== ds.domain ? (
          <>
            {portal} <span className="text-loom-muted/70">· {ds.domain}</span>
          </>
        ) : (
          ds.domain
        )}
      </p>
      <p className="text-sm font-medium text-loom-text leading-snug line-clamp-2">{ds.name}</p>
      {ds.description && (
        <p className="text-2xs text-loom-muted leading-snug line-clamp-2" title={ds.description.slice(0, 400)}>
          {ds.description}
        </p>
      )}
      <p className="text-2xs text-loom-muted/80 tabular-nums">
        {[updated && `Updated ${updated}`, ds.columnCount > 0 && `${ds.columnCount} columns`].filter(Boolean).join(" · ")}
      </p>
      <div className="flex items-center gap-2 flex-wrap pt-0.5">
        <SaveButton sourceRef={id} label={ds.name} asset={{ ref: id, name: ds.name, url, credit: portal, description: ds.description }} />
        {canLoadInBrowser && (
          <button
            type="button"
            disabled={loadingId === id}
            onClick={() => onExplore(url, filename, id, { rowLimit })}
            className={BTN_EXPLORE}
            aria-label={`Explore ${ds.name} from ${ds.domain}`}
          >
            {loadingId === id ? "Loading…" : "Explore"}
          </button>
        )}
        {canSaveToFolder && (
          <button
            type="button"
            disabled={savingId === id}
            onClick={() => onSave(url, filename, id)}
            className={BTN_SAVE}
            aria-label={`Save ${ds.name} to folder`}
          >
            {savingId === id ? "Saving…" : "Save to folder"}
          </button>
        )}
        <a
          href={ds.permalink}
          target="_blank"
          rel="noopener noreferrer"
          className="text-2xs text-loom-muted hover:text-loom-accent"
          aria-label={`Open ${ds.name} on ${ds.domain} (opens in new tab)`}
        >
          Portal
        </a>
      </div>
    </li>
  );
}

// ---- TidyTuesday shelf ----------------------------------------------------

const TT_PAGE = 12;

export function TidyTuesdaySection({
  Heading,
  order,
  expanded,
  canLoadInBrowser,
  canSaveToFolder,
  loadingId,
  savingId,
  onExplore,
  onSave,
}: CatalogSectionProps) {
  const uid = useId();
  const [weeks, setWeeks] = useState<TidyTuesdayWeek[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(TT_PAGE);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const requestedYears = useRef<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchTidyTuesdayIndex()
      .then((w) => {
        if (!cancelled) setWeeks(w);
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e, "Couldn’t load the TidyTuesday index"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const filtered = useMemo(() => filterTidyTuesdayWeeks(weeks, filter, titles), [weeks, filter, titles]);
  const visible = useMemo(() => filtered.slice(0, shown), [filtered, shown]);

  // Week titles come from each year's readme table — fetch only the years on
  // screen, or every year once someone filters (so titles are searchable).
  const yearsKey = useMemo(() => {
    const years = new Set<number>((filter.trim() ? weeks : visible).map((w) => w.year));
    return [...years].sort().join(",");
  }, [filter, weeks, visible]);

  useEffect(() => {
    if (!yearsKey) return;
    const missing = yearsKey
      .split(",")
      .map(Number)
      .filter((y) => !requestedYears.current.has(y));
    for (const year of missing) {
      requestedYears.current.add(year);
      fetchTidyTuesdayYearTitles(year)
        .then((t) => setTitles((prev) => ({ ...t, ...prev })))
        .catch(() => {
          // Titles are optional (dates + file names still work); allow a retry later.
          requestedYears.current.delete(year);
        });
    }
  }, [yearsKey]);

  const handleFile = (week: TidyTuesdayWeek, file: TidyTuesdayFile) => {
    const id = `tt:${week.date}/${file.name}`;
    if (canLoadInBrowser) onExplore(file.url, file.loomName, id);
    else if (canSaveToFolder) onSave(file.url, file.loomName, id);
  };
  const actionable = canLoadInBrowser || canSaveToFolder;

  return (
    <section aria-label="TidyTuesday weekly datasets" style={{ order }}>
      <Heading
          title="TidyTuesday"
          lede={
            canLoadInBrowser
              ? "A new community dataset every week since 2018. Tap a file to chart it."
              : actionable
                ? "A new community dataset every week since 2018. Tap a file to save it."
                : "A new community dataset every week since 2018. Choose a folder to save files."
          }
          meta={
            !loading && weeks.length > 0
              ? filter.trim()
                ? `${filtered.length}/${weeks.length}`
                : `${weeks.length} weeks`
              : undefined
          }
        />
      <div className="library-sentence px-1 mb-2">
        <span className="library-sentence-phrase">
          <span className="library-sentence-lead">finding</span>
          <label htmlFor={`${uid}-f`}>
            <span className="sr-only">Filter weeks</span>
            <input
              id={`${uid}-f`}
              type="search"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setShown(TT_PAGE);
              }}
              placeholder="a topic, file, or year"
            />
          </label>
        </span>
      </div>

      <div aria-live="polite" aria-atomic="true" aria-busy={loading || undefined}>
        {loading && <p className="text-2xs text-loom-muted px-1 py-2">Loading weeks…</p>}
        {!loading && error && (
          <p className="text-2xs text-loom-warning-text px-1 py-1">
            {error}{" "}
            <button
              type="button"
              onClick={() => setReload((n) => n + 1)}
              className="underline hover:text-loom-text"
              aria-label="Retry loading TidyTuesday weeks"
            >
              Retry
            </button>
          </p>
        )}
        {!loading && !error && weeks.length > 0 && filtered.length === 0 && (
          <p className="text-2xs text-loom-muted px-1 py-2">No weeks match “{filter.trim()}”.</p>
        )}
      </div>

      <ul className={expanded ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 content-start" : "space-y-2"}>
        {visible.map((week) => {
          const title = tidyTuesdayTitle(week, titles);
          return (
            <li key={week.date} className="border border-loom-border rounded-lg p-2.5 bg-loom-surface/50 space-y-1.5 min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-2xs text-loom-muted tabular-nums">
                  <time dateTime={week.date}>{formatDay(`${week.date}T12:00:00`) ?? week.date}</time>
                  {week.week > 0 && <span className="text-loom-muted/70"> · week {week.week}</span>}
                </p>
                <a
                  href={tidyTuesdayWeekUrl(week)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-2xs text-loom-muted hover:text-loom-accent shrink-0"
                  aria-label={`Read about the ${week.date} TidyTuesday dataset (opens in new tab)`}
                >
                  About
                </a>
              </div>
              {title && <p className="text-sm font-medium text-loom-text leading-snug line-clamp-2">{title}</p>}
              <div className="flex flex-wrap gap-1.5">
                {week.files.map((file) => {
                  const id = `tt:${week.date}/${file.name}`;
                  const busy = loadingId === id || savingId === id;
                  return (
                    <div key={file.name} className="flex items-center gap-1 min-w-0">
                      <SaveButton
                        sourceRef={id}
                        label={file.name}
                        asset={{
                          ref: id,
                          name: `${title ?? week.date} · ${file.name}`,
                          url: file.url,
                          credit: "TidyTuesday",
                        }}
                      />
                      {actionable ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleFile(week, file)}
                          className={`${BTN_EXPLORE} font-mono max-w-full truncate`}
                          title={file.name}
                          aria-label={`${canLoadInBrowser ? "Explore" : "Save"} ${file.name} from ${title ?? week.date}`}
                        >
                          {busy ? (canLoadInBrowser ? "Loading…" : "Saving…") : file.name}
                        </button>
                      ) : (
                        <a
                          href={file.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-2xs font-mono text-loom-muted hover:text-loom-accent truncate max-w-full"
                          aria-label={`${file.name} (opens in new tab)`}
                        >
                          {file.name}
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      {filtered.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + TT_PAGE * 2)}
          className="loom-btn-ghost w-full text-xs mt-2 border border-loom-border"
        >
          Show more weeks ({(filtered.length - shown).toLocaleString()} left)
        </button>
      )}
      <a
        href={TIDYTUESDAY_HOME}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 mt-2 text-2xs text-loom-muted hover:text-loom-accent"
        aria-label="TidyTuesday on GitHub (opens in new tab)"
      >
        TidyTuesday on GitHub (R for Data Science community)
        {EXTERNAL_ICON}
      </a>
    </section>
  );
}
