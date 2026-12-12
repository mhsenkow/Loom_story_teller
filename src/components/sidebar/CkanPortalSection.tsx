// =================================================================
// Loom — Shared CKAN Portal Section (Data.gov US & data.gov.uk)
// =================================================================
// Unifies fetch, search, sort, local filtering, and pagination across
// CKAN portals while preserving results when switching tabs.
// =================================================================
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  fetchDataGovRecentCsv,
  fetchUkDataRecentCsv,
  type DataGovDataset,
  type DataGovSortKey,
} from "@/lib/tauri";
import { uniqueDatasets } from "@/lib/openDataCatalog";
import { CkanDiscoverToolbar } from "./CkanDiscoverToolbar";
import { DiscoverDatasetCard } from "./DiscoverDatasetCard";
import {
  DATA_GOV_ROW_OPTIONS,
  SectionHeading,
  filterDatasetsLocal,
  ipcErrorMessage,
} from "./shared";

export type CkanRegion = "us" | "uk";

type CkanRequest = {
  q: string;
  sort: DataGovSortKey;
  rows: (typeof DATA_GOV_ROW_OPTIONS)[number];
};

const REGION_META: Record<
  CkanRegion,
  {
    title: string;
    webLede: string;
    desktopLede: string;
    emptyText: string;
    errorFallback: string;
    browseHref: string;
    browseLabel: string;
    fetcher: typeof fetchDataGovRecentCsv;
  }
> = {
  us: {
    title: "Data.gov",
    webLede: "US open data — Explore loads CSV and opens Chart.",
    desktopLede: "Search and save CSVs into your folder.",
    emptyText: "No datasets matched. Try different search terms.",
    errorFallback: "Failed to load Data.gov datasets",
    browseHref: "https://data.gov/",
    browseLabel: "Browse all on Data.gov",
    fetcher: fetchDataGovRecentCsv,
  },
  uk: {
    title: "data.gov.uk",
    webLede: "UK open data — same Explore flow as Data.gov.",
    desktopLede: "Same search and save controls as Data.gov.",
    emptyText: "No datasets matched. Try different search terms.",
    errorFallback: "Failed to load UK datasets",
    browseHref: "https://data.gov.uk",
    browseLabel: "Browse all on data.gov.uk",
    fetcher: fetchUkDataRecentCsv,
  },
};

export function useCkanCatalog(region: CkanRegion, active: boolean) {
  const [datasets, setDatasets] = useState<DataGovDataset[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState<CkanRequest>({
    q: "",
    sort: "newest",
    rows: 80,
  });
  const [queryDraft, setQueryDraft] = useState("");
  const [localFilter, setLocalFilter] = useState("");
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const requestKey = `${region}:${request.q}:${request.sort}:${request.rows}`;

  useEffect(() => {
    if (!active || loadedKey === requestKey) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    REGION_META[region]
      .fetcher({
        rows: request.rows,
        query: request.q || undefined,
        sort: request.sort,
      })
      .then((rows) => {
        if (cancelled) return;
        setDatasets(uniqueDatasets(rows));
        setLoadedKey(requestKey);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(ipcErrorMessage(e) || REGION_META[region].errorFallback);
        setDatasets([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, loadedKey, region, request, requestKey]);

  const filtered = useMemo(
    () => filterDatasetsLocal(datasets, localFilter),
    [datasets, localFilter],
  );

  return {
    datasets,
    filtered,
    loading,
    error,
    request,
    setRequest,
    queryDraft,
    setQueryDraft,
    localFilter,
    setLocalFilter,
  };
}

export function CkanPortalSection({
  region,
  catalog,
  isWeb,
  expanded,
  canLoadInBrowser,
  canSaveToFolder,
  isScanning,
  loadingId,
  savingId,
  catalogPage,
  onShowMore,
  onPreview,
  onExplore,
  onSave,
}: {
  region: CkanRegion;
  catalog: ReturnType<typeof useCkanCatalog>;
  isWeb: boolean;
  expanded: boolean;
  canLoadInBrowser: boolean;
  canSaveToFolder: boolean;
  isScanning: boolean;
  loadingId: string | null;
  savingId: string | null;
  catalogPage: number;
  onShowMore: () => void;
  onPreview: (ds: DataGovDataset) => void;
  onExplore: (url: string, filename: string, id: string) => void;
  onSave: (url: string, filename: string, id: string) => void;
}) {
  const meta = REGION_META[region];
  return (
    <section className="space-y-3" aria-label={meta.title}>
      <SectionHeading
        title={meta.title}
        lede={isWeb ? meta.webLede : meta.desktopLede}
        meta={
          !catalog.loading && catalog.datasets.length > 0
            ? catalog.localFilter.trim()
              ? `${catalog.filtered.length}/${catalog.datasets.length}`
              : `${catalog.datasets.length}`
            : undefined
        }
      />
      <CkanDiscoverToolbar
        queryDraft={catalog.queryDraft}
        onQueryDraftChange={catalog.setQueryDraft}
        onSearch={() =>
          catalog.setRequest((r) => ({ ...r, q: catalog.queryDraft.trim() }))
        }
        sort={catalog.request.sort}
        onSortChange={(sort) => catalog.setRequest((r) => ({ ...r, sort }))}
        rowLimit={catalog.request.rows}
        onRowLimitChange={(rows) => catalog.setRequest((r) => ({ ...r, rows }))}
        localFilter={catalog.localFilter}
        onLocalFilterChange={catalog.setLocalFilter}
        loading={catalog.loading}
      />
      {catalog.loading && (
        <p className="text-2xs text-loom-muted px-1 py-2" role="status" aria-live="polite">
          Loading…
        </p>
      )}
      {catalog.error && (
        <p className="text-2xs text-loom-warning-text px-1 py-1" role="alert">
          {catalog.error}
        </p>
      )}
      {!catalog.loading && !catalog.error && catalog.datasets.length === 0 && (
        <p className="text-2xs text-loom-muted px-1 py-2">{meta.emptyText}</p>
      )}
      <div
        className={expanded ? "library-catalog-grid" : "space-y-3"}
        aria-label="Dataset results"
      >
        {catalog.filtered.slice(0, catalogPage * 12).map((ds) => (
          <DiscoverDatasetCard
            key={ds.id}
            dataset={ds}
            expanded={expanded}
            isWeb={canLoadInBrowser}
            canSaveToFolder={canSaveToFolder}
            isScanning={isScanning}
            loadingId={loadingId}
            savingId={savingId}
            onPreview={() => onPreview(ds)}
            onExplore={onExplore}
            onSave={onSave}
          />
        ))}
      </div>
      {catalog.filtered.length > catalogPage * 12 && (
        <button
          type="button"
          className="loom-btn-ghost min-h-11 w-full"
          onClick={onShowMore}
        >
          Show 12 more datasets
        </button>
      )}
      <a
        href={meta.browseHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${meta.browseLabel} (opens in new tab)`}
        className="inline-flex items-center gap-1.5 mt-2 text-2xs text-loom-muted hover:text-loom-accent shrink-0"
      >
        {meta.browseLabel}
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
        </svg>
      </a>
    </section>
  );
}
