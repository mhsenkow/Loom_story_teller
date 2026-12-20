"use client";

// =================================================================
// DataRegionView — full-screen data library (mine, saved, discover)
// =================================================================
// Masthead tabs, import flows (web vault / desktop folder), and
// discover portals (feeds, CKAN, catalogs). Parent: Sidebar shell.
// =================================================================

import dynamic from "next/dynamic";
import {
  useState,
  type ChangeEvent,
  type ComponentType,
  type RefObject,
} from "react";
import { useLoomStore } from "@/lib/store";
import type { LibrarySection } from "@/lib/dataLibrary";
import type { CatalogSectionProps } from "@/components/PublicCatalogSections";
import { WEB_FILE_ACCEPT, WEB_FILE_ACCEPT_LABEL } from "@/lib/webFormats";
import {
  WEB_VAULT_LABEL,
  type LinkedFolderMeta,
  type LinkedFolderScanProgress,
} from "@/lib/webDataFolder";
import { requestDiscoverScan } from "@/lib/discoverStories";
import {
  isDesktop,
  saveCsvToFolder,
  type DataGovDataset,
} from "@/lib/tauri";
import { CkanPortalSection, useCkanCatalog } from "./CkanPortalSection";
import { DatasetPreviewModal } from "./DatasetPreviewModal";
import { FeedBrowser } from "./FeedBrowser";
import { PublicPortalsSection } from "./PublicPortalsSection";
import { packRef } from "@/lib/sourceRef";
import {
  LoveButton,
  SaveButton,
  SourcePrefMenu,
} from "@/components/SourcePrefControls";
import { SectionHeading } from "./shared";

const DataLibraryAssets = dynamic(
  () =>
    import("@/components/DataLibraryAssets").then((m) => m.DataLibraryAssets),
  {
    ssr: false,
    loading: () => <p className="text-sm text-loom-muted">Loading library…</p>,
  },
);

const CatalogSectionLoading = () => (
  <section className="rounded-lg border border-loom-border/70 bg-loom-surface/40 p-3 text-xs text-loom-muted">
    Loading catalog…
  </section>
);
const TidyTuesdaySection = dynamic<CatalogSectionProps>(
  () =>
    import("@/components/PublicCatalogSections").then(
      (m) => m.TidyTuesdaySection as ComponentType<CatalogSectionProps>,
    ),
  { ssr: false, loading: CatalogSectionLoading },
);
const SocrataCatalogSection = dynamic<CatalogSectionProps>(
  () =>
    import("@/components/PublicCatalogSections").then(
      (m) => m.SocrataCatalogSection as ComponentType<CatalogSectionProps>,
    ),
  { ssr: false, loading: CatalogSectionLoading },
);

export function DataRegionView({
  onBack,
  onClose,
  sidebarOverlays = false,
  expanded,
  onExpand,
  onCollapse,
  mountedFolder,
  folderName,
  filesCount,
  isScanning,
  onPickFolder,
  onRescanFolder,
  isWeb,
  onLoadRemoteCsv,
  onLoadFiles,
  onUseDemoData,
  fileInputRef,
  onPickWebFolder,
  urlImport,
  onUrlImportChange,
  onOpenFromUrl,
  linkedMeta,
  onLinkDeviceFolder,
  onResyncLinkedFolder,
  onReconnectLinkedFolder,
  onCancelFolderScan,
  folderScan,
  linkedAccessBlocked,
  onUnlinkDeviceFolder,
  webVaultFileCount,
}: {
  onBack: () => void;
  onClose?: () => void;
  sidebarOverlays?: boolean;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  mountedFolder: string | null;
  folderName: string | null;
  filesCount: number;
  isScanning: boolean;
  onPickFolder: () => void;
  onRescanFolder: () => void;
  isWeb: boolean;
  onLoadRemoteCsv: (
    url: string,
    filename: string,
    opts?: { rowLimit?: number; sourceCredit?: string; sourceHome?: string },
  ) => Promise<boolean>;
  onLoadFiles?: (e: ChangeEvent<HTMLInputElement>) => void;
  onUseDemoData?: () => void;
  fileInputRef?: RefObject<HTMLInputElement | null>;
  onPickWebFolder?: () => void;
  urlImport?: string;
  onUrlImportChange?: (v: string) => void;
  onOpenFromUrl?: () => void;
  linkedMeta?: LinkedFolderMeta | null;
  onLinkDeviceFolder?: () => void;
  onResyncLinkedFolder?: () => void;
  onReconnectLinkedFolder?: () => void;
  onCancelFolderScan?: () => void;
  folderScan?: LinkedFolderScanProgress | null;
  linkedAccessBlocked?: boolean;
  onUnlinkDeviceFolder?: () => void;
  webVaultFileCount?: number;
}) {
  const section = useLoomStore((s) => s.librarySection);
  const setSection = useLoomStore((s) => s.setLibrarySection);
  const savedCount = useLoomStore((s) => s.dataLibrary.collections.length);
  const combinationCount = useLoomStore(
    (s) => s.dataLibrary.combinations.length,
  );
  const [portal, setPortal] = useState("feeds");
  const [catalogPage, setCatalogPage] = useState(1);
  const usCatalog = useCkanCatalog("us", section === "discover" && portal === "us");
  const ukCatalog = useCkanCatalog("uk", section === "discover" && portal === "uk");

  const [savingId, setSavingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [exploreError, setExploreError] = useState<string | null>(null);
  const [previewDataset, setPreviewDataset] = useState<DataGovDataset | null>(
    null,
  );
  const isTauriEnv = isDesktop();

  async function handleSaveToFolder(
    url: string,
    filename: string,
    resourceId: string,
  ) {
    if (
      !mountedFolder ||
      mountedFolder.startsWith("mock://") ||
      mountedFolder.startsWith("web://")
    )
      return;
    setSavingId(resourceId);
    try {
      await saveCsvToFolder(mountedFolder, url, filename);
      await onRescanFolder();
      useLoomStore.getState().setToast(`Saved ${filename} to your folder`);
    } catch (e) {
      console.error("Save failed:", e);
      const message = e instanceof Error && e.message ? e.message : "Couldn’t save that file";
      useLoomStore.getState().setToast(message);
    } finally {
      setSavingId(null);
    }
  }

  async function handleLoadCsv(
    url: string,
    filename: string,
    resourceId: string,
    opts?: { rowLimit?: number; sourceCredit?: string; sourceHome?: string },
  ) {
    setLoadingId(resourceId);
    setExploreError(null);
    try {
      const ok = await onLoadRemoteCsv(url, filename, opts);
      if (!ok) {
        setExploreError(
          "Couldn’t load that CSV — check your network and try again, or pick another dataset.",
        );
      }
    } finally {
      setLoadingId(null);
    }
  }

  const canSaveToFolder =
    isTauriEnv &&
    mountedFolder &&
    !mountedFolder.startsWith("mock://") &&
    !mountedFolder.startsWith("web://");
  const canLoadInBrowser = isWeb;

  const collectionControl = (
    <label className="library-collection">
      <span className="sr-only">Browse a collection</span>
      <select
        value={portal}
        onChange={(e) => {
          setPortal(e.target.value);
          setCatalogPage(1);
        }}
      >
        <option value="feeds">Live feeds & curated packs</option>
        <option value="cities">City & state open data</option>
        <option value="weekly">TidyTuesday</option>
        <option value="us">Data.gov · United States</option>
        <option value="uk">data.gov.uk · United Kingdom</option>
        <option value="more">More public portals</option>
      </select>
    </label>
  );

  const discoverAction = (
    <button
      type="button"
      onClick={() => requestDiscoverScan()}
      className="loom-btn-primary min-h-11 text-sm library-discover-action"
      title="Scan live feeds for chartable stories"
    >
      <span aria-hidden>✧</span> Find something to chart
    </button>
  );

  return (
    <div id="data-library" className="data-library-root flex flex-col flex-1 min-h-0 overflow-hidden animate-enter">
      <header className="library-masthead">
        <div className="library-brand">
          <button
            type="button"
            onClick={onBack}
            className="loom-btn-ghost min-h-11 min-w-11"
            aria-label="Back to files"
          >
            ←
          </button>
          <span className="library-brand-dot" aria-hidden />
          <span className="font-semibold text-sm whitespace-nowrap">
            Data library
          </span>
        </div>
        <nav className="library-nav" aria-label="Data library">
          {(
            [
              ["mine", "My data", null],
              ["saved", "Collections", savedCount],
              ["combinations", "Combinations", combinationCount],
              ["discover", "Discover", null],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => setSection(id as LibrarySection)}
            >
              {label}
              {count ? <span>{count}</span> : null}
            </button>
          ))}
        </nav>
        <div className="library-masthead-actions">
          <button
            type="button"
            onClick={() => setSection("import")}
            aria-current={section === "import" ? "page" : undefined}
            className="loom-btn-primary min-h-10 text-xs px-3 whitespace-nowrap"
          >
            + Add data
          </button>
          {!sidebarOverlays && (
            <button
              type="button"
              onClick={expanded ? onCollapse : onExpand}
              className="loom-btn-ghost min-h-11 text-xs"
              title={expanded ? "Collapse to sidebar" : "Expand library"}
            >
              {expanded ? "Collapse" : "Expand"}
            </button>
          )}
          {onClose && sidebarOverlays && (
            <button
              type="button"
              onClick={onClose}
              className="loom-btn-ghost min-h-11 min-w-11"
              aria-label="Close sidebar"
            >
              ×
            </button>
          )}
        </div>
      </header>
      <div
        className={`library-content flex-1 overflow-y-auto min-h-0 ${expanded ? "library-wide" : ""} ${section === "mine" || section === "saved" || (section === "discover" && portal === "feeds") ? "library-content-feed" : ""}`}
      >
        {(section === "mine" ||
          section === "saved" ||
          section === "combinations") && (
          <DataLibraryAssets key={section} section={section} />
        )}
        {section === "discover" && portal !== "feeds" && (
          <header className="library-page-masthead">
            <h2>Discover.</h2>
            <div className="library-sentence">
              <span className="library-sentence-phrase">
                <span className="library-sentence-lead">showing</span>
                {collectionControl}
              </span>
            </div>
            <div className="library-page-actions">{discoverAction}</div>
          </header>
        )}
        {section === "import" && (
          <header className="library-page-masthead">
            <h2>Add data.</h2>
            <p className="library-sentence">
              Bring a file, a folder, or a link onto this device.
            </p>
            <div className="library-page-actions">
              <button
                type="button"
                className="loom-btn-ghost min-h-11"
                onClick={() => setSection("mine")}
              >
                Back to my data
              </button>
            </div>
          </header>
        )}
        {exploreError ? (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-md border border-loom-danger/40 bg-loom-danger/10 px-3 py-2 text-2xs text-loom-text"
          >
            <p className="font-medium">Explore failed</p>
            <p className="text-loom-muted mt-0.5 break-words">{exploreError}</p>
          </div>
        ) : null}
        {section === "import" && (
          <>
            {/* Get data in — web: upload / explore; desktop: folder */}
            <section>
              <SectionHeading
                title={isWeb ? WEB_VAULT_LABEL : "Local folder"}
                lede={
                  isWeb
                    ? "Your personal data folder on this device — add files, or link a real folder and sync. Nothing leaves the device."
                    : "Mount a folder of CSV / Parquet / JSON / Excel files."
                }
              />
              <div className="space-y-2">
                {isWeb ? (
                  <>
                    <div className="border border-loom-border rounded-lg p-2.5 bg-loom-surface/50 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-loom-text tracking-tight">
                            {folderName ?? WEB_VAULT_LABEL}
                          </p>
                          <p className="text-2xs text-loom-muted mt-0.5 leading-snug">
                            {linkedMeta
                              ? `Linked to “${linkedMeta.displayName}” on this device`
                              : "Lives in this browser · reopen after refresh"}
                          </p>
                        </div>
                        <span className="loom-badge flex-shrink-0 tabular-nums">
                          {webVaultFileCount ?? filesCount}
                        </span>
                      </div>
                      <input
                        ref={fileInputRef}
                        id="loom-web-csv-files-data-region"
                        aria-label="Add files to my folder"
                        type="file"
                        accept={WEB_FILE_ACCEPT}
                        multiple
                        className="sr-only"
                        onChange={onLoadFiles}
                      />
                      <label
                        htmlFor="loom-web-csv-files-data-region"
                        className={`w-full rounded-lg border-2 border-dashed border-loom-border hover:border-loom-accent bg-loom-elevated/40 px-3 py-4 text-center cursor-pointer flex flex-col items-center justify-center gap-1 transition-colors ${isScanning ? "pointer-events-none opacity-60" : ""}`}
                      >
                        <span className="text-xs font-semibold text-loom-text">
                          {isScanning ? "Loading…" : "Drop files here or click to add"}
                        </span>
                        <span className="text-2xs text-loom-muted">{WEB_FILE_ACCEPT_LABEL}</span>
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {onLinkDeviceFolder && !linkedMeta && (
                          <button
                            type="button"
                            onClick={onLinkDeviceFolder}
                            disabled={isScanning}
                            className="loom-btn-ghost flex-1 min-w-[8rem] text-xs min-h-9"
                            title="Pick a folder on this device and keep it in sync"
                          >
                            Link a folder
                          </button>
                        )}
                        {linkedAccessBlocked && onReconnectLinkedFolder && (
                          <button
                            type="button"
                            onClick={onReconnectLinkedFolder}
                            className="loom-btn-primary w-full text-xs min-h-9"
                          >
                            Reconnect linked folder
                          </button>
                        )}
                        {folderScan && isScanning && (
                          <p className="text-2xs text-loom-muted" role="status">
                            Scanning… {folderScan.filesFound} file
                            {folderScan.filesFound === 1 ? "" : "s"}
                            {folderScan.capped ? " (limit reached)" : ""}
                            {onCancelFolderScan && (
                              <button
                                type="button"
                                className="ml-2 text-loom-accent underline"
                                onClick={onCancelFolderScan}
                              >
                                Cancel
                              </button>
                            )}
                          </p>
                        )}
                        {onResyncLinkedFolder && (
                          <button
                            type="button"
                            onClick={onResyncLinkedFolder}
                            disabled={isScanning}
                            className="loom-btn-ghost flex-1 min-w-[6rem] text-xs min-h-9"
                          >
                            Sync folder
                          </button>
                        )}
                        {onPickWebFolder && !onLinkDeviceFolder && (
                          <button
                            type="button"
                            onClick={onPickWebFolder}
                            disabled={isScanning}
                            className="loom-btn-ghost flex-1 text-xs min-h-9"
                          >
                            Choose folder
                          </button>
                        )}
                        {onUnlinkDeviceFolder && (
                          <button
                            type="button"
                            onClick={onUnlinkDeviceFolder}
                            disabled={isScanning}
                            className="text-2xs text-loom-muted hover:text-loom-accent px-1 min-h-9"
                          >
                            Unlink
                          </button>
                        )}
                      </div>
                    </div>
                    {onUrlImportChange && onOpenFromUrl && (
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          value={urlImport ?? ""}
                          onChange={(e) => onUrlImportChange(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onOpenFromUrl();
                          }}
                          placeholder="https://…/data.csv"
                          className="loom-input flex-1 min-w-0 text-2xs py-1.5 px-2"
                          aria-label="Add data from URL to my folder"
                        />
                        <button
                          type="button"
                          onClick={onOpenFromUrl}
                          disabled={isScanning || !(urlImport ?? "").trim()}
                          className="loom-btn-ghost text-xs px-2 shrink-0"
                        >
                          Add
                        </button>
                      </div>
                    )}
                    {onUseDemoData && (
                      <button
                        type="button"
                        onClick={onUseDemoData}
                        className="loom-btn-ghost w-full text-xs"
                      >
                        Try demo data
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={onPickFolder}
                      disabled={isScanning}
                      className="loom-btn-primary w-full text-xs"
                    >
                      {isScanning
                        ? "Scanning…"
                        : mountedFolder
                          ? "Change folder"
                          : "Choose folder"}
                    </button>
                    {mountedFolder ? (
                      <div className="border border-loom-border rounded-md p-2.5 flex items-center justify-between gap-2 bg-loom-surface/40">
                        <div className="min-w-0">
                          <p
                            className="text-sm font-medium text-loom-text truncate"
                            title={folderName ?? undefined}
                          >
                            {folderName ?? "Folder"}
                          </p>
                          <p
                            className="text-2xs text-loom-muted font-mono truncate"
                            title={mountedFolder}
                          >
                            {mountedFolder}
                          </p>
                        </div>
                        <span className="loom-badge flex-shrink-0">
                          {filesCount}
                        </span>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </section>
          </>
        )}
        {section === "discover" && (portal === "us" || portal === "uk") && (
          <CkanPortalSection
            region={portal}
            catalog={portal === "us" ? usCatalog : ukCatalog}
            isWeb={isWeb}
            expanded={expanded}
            canLoadInBrowser={canLoadInBrowser}
            canSaveToFolder={!!canSaveToFolder}
            isScanning={isScanning}
            loadingId={loadingId}
            savingId={savingId}
            catalogPage={catalogPage}
            onShowMore={() => setCatalogPage((p) => p + 1)}
            onPreview={setPreviewDataset}
            onExplore={(url, filename, id) => handleLoadCsv(url, filename, id)}
            onSave={handleSaveToFolder}
          />
        )}
        {section === "discover" && portal === "feeds" && (
          <>
            {/* Live feeds + curated packs — one searchable, filterable browser (lib/feedBrowser.ts) */}
            <section className="library-feed-section">
              <FeedBrowser
                action={discoverAction}
                collectionControl={collectionControl}
                expanded={expanded}
                renderPack={(pack) => (
                  <div
                    className="relative border border-loom-border rounded-lg p-2.5 bg-loom-surface/50 space-y-1.5"
                    data-source-ref={packRef(pack.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-loom-text leading-snug">
                          {pack.title}
                        </p>
                        <p className="text-2xs text-loom-muted mt-0.5 leading-snug">
                          {pack.blurb}
                        </p>
                        <p className="text-2xs text-loom-muted/80 mt-1">
                          {pack.source}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {canLoadInBrowser && (
                        <button
                          type="button"
                          disabled={loadingId === pack.id}
                          onClick={() =>
                            void handleLoadCsv(
                              pack.url,
                              `${pack.id}.csv`,
                              pack.id,
                              {
                                sourceCredit: pack.source,
                              },
                            )
                          }
                          className="library-pack-action text-2xs px-2 py-1 max-md:min-h-9 max-md:px-3 max-md:text-xs rounded border border-loom-accent/40 text-loom-accent hover:bg-loom-accent/10 disabled:opacity-50"
                        >
                          {loadingId === pack.id ? "Loading…" : "Explore CSV"}
                        </button>
                      )}
                      {canSaveToFolder && (
                        <button
                          type="button"
                          disabled={savingId === pack.id}
                          onClick={() =>
                            void handleSaveToFolder(
                              pack.url,
                              `${pack.id}.csv`,
                              pack.id,
                            )
                          }
                          className="library-pack-action text-2xs px-2 py-1 max-md:min-h-9 max-md:px-3 max-md:text-xs rounded border border-loom-border text-loom-muted hover:text-loom-text disabled:opacity-50"
                        >
                          {savingId === pack.id ? "Saving…" : "Save to folder"}
                        </button>
                      )}
                      <a
                        href={pack.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-2xs text-loom-muted hover:text-loom-accent"
                      >
                        Download CSV
                      </a>
                    </div>
                    <div className="library-card-actions">
                      <LoveButton
                        sourceRef={packRef(pack.id)}
                        label={pack.title}
                      />
                      <SaveButton
                        sourceRef={packRef(pack.id)}
                        label={pack.title}
                      />
                      <SourcePrefMenu
                        sourceRef={packRef(pack.id)}
                        label={pack.title}
                        actions={["spark", "ask", "less", "hide"]}
                      />
                    </div>
                  </div>
                )}
              />
            </section>
          </>
        )}
        {/* Catalog searches fetch on mount, so load them only in the expanded grid. */}
        {section === "discover" &&
        (portal === "weekly" || portal === "cities") ? (
          <>
            {portal === "weekly" && (
              <TidyTuesdaySection
                Heading={SectionHeading}
                order={isWeb ? 2 : 7}
                expanded={expanded}
                canLoadInBrowser={canLoadInBrowser}
                canSaveToFolder={!!canSaveToFolder}
                isScanning={isScanning}
                loadingId={loadingId}
                savingId={savingId}
                onExplore={(url, filename, id) =>
                  void handleLoadCsv(url, filename, id)
                }
                onSave={(url, filename, id) =>
                  void handleSaveToFolder(url, filename, id)
                }
              />
            )}
            {portal === "cities" && (
              <SocrataCatalogSection
                Heading={SectionHeading}
                order={isWeb ? 2 : 7}
                expanded={expanded}
                canLoadInBrowser={canLoadInBrowser}
                canSaveToFolder={!!canSaveToFolder}
                isScanning={isScanning}
                loadingId={loadingId}
                savingId={savingId}
                onExplore={(url, filename, id, opts) =>
                  void handleLoadCsv(url, filename, id, opts)
                }
                onSave={(url, filename, id) =>
                  void handleSaveToFolder(url, filename, id)
                }
              />
            )}
          </>
        ) : null}

        {section === "discover" && portal === "more" && (
          <PublicPortalsSection
            expanded={expanded}
            canLoadInBrowser={canLoadInBrowser}
            canSaveToFolder={!!canSaveToFolder}
            isScanning={isScanning}
            loadingId={loadingId}
            savingId={savingId}
            onExplore={(url, filename, id, opts) => void handleLoadCsv(url, filename, id, opts)}
            onSave={(url, filename, id) => void handleSaveToFolder(url, filename, id)}
          />
        )}
      </div>
      {previewDataset && (
        <DatasetPreviewModal
          dataset={previewDataset}
          onClose={() => setPreviewDataset(null)}
          onOpenFullSite={() => setPreviewDataset(null)}
        />
      )}
    </div>
  );
}
