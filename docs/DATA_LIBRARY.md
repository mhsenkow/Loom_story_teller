# Data library

The library is the workspace for keeping and finding datasets. The existing Explorer remains the table viewer. This separation makes it possible to manage data without losing the current chart.

## Information architecture

Four sections match the product entry points in the README: **My data**, **Bookmarks**, **Combinations**, and **Discover**. Add data is a focused import task, not a fifth section.

- **My data:** files in the current folder, hydrated browser uploads, and recently opened datasets. Search names and source descriptions, filter by origin, sort by recent use or name. Samples are labeled separately from personal files.
- **Bookmarks:** keep uploads and useful public sources close without copying them. `sourcePrefs.saved` is the bookmark authority; marking a source also places it in a timed named group that can mix datasets and saved charts (3, 6, or 9 months from the last open, add, or span change, or keep going). Untouched timed groups are dropped. A piece is shown as broken when that dataset or chart is no longer on the device. Source opens the original page; Explore opens the dataset or chart in Loom. Hearts, spark marks, and curious notes are separate filters and are not bookmarks. Workspace backups include bookmark metadata (not dataset rows).
- **Combinations:** named recipes referencing two sources and their matching fields. Lineage, join behavior, and refresh policy are visible before opening.
- **Discover:** feeds and curated packs, Socrata, TidyTuesday, US and UK catalogs, and external portals. A collection picker mounts one catalog at a time; government results initially render 12 cards with an explicit Show more action. Remote catalog searches do not run while browsing personal data.
- **Add data:** a task reached from My data or Bookmarks, retaining the existing import, folder-link, URL and demo flows.

A single masthead combines library navigation and the back/expand controls. Each page header reads as one sentence, in the same pattern as chart discovery: “Discover. showing live feeds in all topics from anywhere, updated at any cadence, by Featured.” Digest, directory, and bookmarks are icons beside Find something to chart. My data reads “finding anything in all types by recently opened.” Cards scroll between that header and a persistent bottom search bar; filters support Escape and outside-click dismissal. Responsive card grids prioritize the dataset name, origin, description, row count when known, bookmark and Open. Digest and Directory use the same source cards. Details disclose source descriptions, known fields and locations without creating another navigation level. Selection is distinct from opening: two checkboxes enable Combine. On narrow surfaces, controls stack, the navigation becomes a two-column grid, and primary targets remain 44px. The wide library hides the chart inspector and preview footer.

## Connected combinations: first release

Choose primary and lookup sources, load their fields, select one matching field on each side, and preview. By default the lookup field must be unique among nonblank keys; duplicate lookup keys are rejected rather than multiplying primary records. Optionally aggregate repeating lookup rows with sum, mean, or count on numeric lookup columns. Keys default to trimmed, case-sensitive textual equality; numeric `1` and string `"1"` match, but leading zeros such as `"01"` vs `"1"` are not normalized. An optional canonical role (US state, country, year, month, or date) maps aliases and common formats before matching. Null and empty keys never match. A left join retains unmatched primary rows with empty lookup fields; an inner join excludes them.

Preview reports matched and unmatched primary records, missing keys, unmatched examples and partial input coverage, and shows the first five result rows. Inputs use the existing loading budgets; output allocation is capped at **one million cells** (`rows × output columns`). The `left_` and `right_` prefixes identify the input owning each column without introducing dotted field paths into chart encodings. A valid match preview (at least one matched key) and a name are required to save.

A recipe stores **source references and operations**, never result rows. Opening it reads current feed buffers (starting feeds if necessary), re-fetches remote CSVs, or reads the latest on-device file copy. Web feeds identified as stale or failing are rejected with a retry message. Feed refresh follows the source's own cadence; this is not a forced upstream poll. Desktop input loading uses the existing IPC inspect path with up to 30,000 rows. Wikipedia may need time to collect events before a combination can open.

The result opens in Explorer and can be charted, exported or analyzed in Dive. It is a snapshot from that open operation. Reopen from Combinations or Recent to refresh. There is no background job, continuous recomputation, nested recipe execution, arbitrary SQL, or multi-column join in this release. SQL on a combined result requires exporting CSV and opening it on desktop. Workspace backups carry recipes, but chart links do not reconstruct combination lineage.

## Storage and architecture

The one-million-cell budget counts **emitted cells** (result rows × output column count). An inner join can therefore accept a larger primary input when only a small matched subset is emitted. Short rows are padded with null and extra cells outside the declared schema are omitted to keep columns aligned. Recipe upload protection includes file references without embedded file metadata. Corrupt library or preference JSON is handled independently, preserving protection from whichever record remains valid.

- `dataLibrary.ts`: serializable `LibraryAsset` and `DataCombination` models, parsing, inventory merging, protected upload paths, exact / canonical lookup engine.
- `store/dataLibrarySlice.ts`: library metadata and section selection in the existing Zustand store (including timed named groups used by bookmarks).
- `dataLibraryRuntime.ts`: read inputs through typed Tauri/web loaders and activate results through `datasetPipeline`.
- `HydrateStore`: versioned `loom-data-library` localStorage envelope, cross-tab adoption and storage failure reporting.
- `sourcePrefs` / `sourcePreferences`: bookmark (`saved`) state and persistence, shared with feed/discover controls; reactions stay separate.
- `webFileStore`: skip bookmarked uploads, living group pieces, and recipe inputs during LRU eviction. The 24-entry limit becomes a soft limit if all entries are protected. Explicit deletion, browser storage clearing and quota failures can still remove data; recipes report missing input files and ask for re-import.
- `workspaceBackup`: optional backward-compatible library metadata; imports preserve current items on identity collisions. Dataset rows remain outside the backup; file dependencies appear in the manifest.

No Worker routes, Rust commands, server storage, SQL engine or global row cache were added for the library. Desktop, browser and iOS use the same bounded TypeScript join engine. Browser and native source loaders retain their existing differences.

Legacy upload references and flat stable keys (`web://file/name.csv`) share one alias set for eviction protection, reopening, and deletion. Nested paths stay distinct so two folders with the same filename do not protect or delete each other. Deleting either alias blocks a stale in-flight save of the other; a newer re-import remains allowed. Payload validation skips corrupt or unsupported records without wiping the underlying IndexedDB entry.

## Next increments

1. **Composite keys:** support state + year, country + date, and similar multi-column matches. Single-column canonical roles and grain-overlap reporting already exist; do not infer that two similarly named columns are semantically compatible.
2. **Pre-join grain aggregation:** aggregate each source to a declared grain before joining (beyond today’s optional lookup-side sum / mean / count for duplicate keys). Keep units and denominator choices visible so per-capita metrics do not hide many-to-many results.
3. **Freshness and dependency status:** persist last successful evaluation metadata, input timestamps, schema changes and errors. Add explicit Refresh and opt-in refresh while open before scheduling background computation.
4. **Recipe editing and portable lineage:** version recipe changes, handle missing sources and schema drift, and add an explicit sharing contract. Cloud sync and public publishing need their own product semantics.

These build on the source IDs and metadata in `DATA_FEED_COLLECTIONS_PLAN.md`; this implementation does not claim completion of that plan’s remaining join-key or metrics phases.
