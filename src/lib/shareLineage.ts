// =================================================================
// Share lineage — freeze the rows that built a shared chart
// =================================================================
// "Get link" publishes a PNG story page. Without a data companion, the
// recipient's #chart= reopen re-fetches live/catalog data and the picture
// can drift. This module builds a capped JSON snapshot (columns + rows +
// source + chart encodings) that the Worker stores beside the HTML.
// =================================================================

import { chartLinkSrc, decodeChartLink, isPortableChartLink, type ChartLink } from "./chartLink";
import type { ColumnInfo, FileEntry, QueryResult } from "./store";
import { MAX_STORY_DATA_BYTES, utf8ByteLength } from "./workerCatalogPolicy";

/** Worker cap for the `/s/{id}.data` companion, in UTF-8 bytes (shared with workers/storyRoutes.ts, which answers 413 above it). */
export { MAX_STORY_DATA_BYTES };

export const SHARE_DATA_VERSION = 1;

/** Snapshot budget — the Worker's cap, measured the same way (UTF-8 bytes of the JSON). */
export const SHARE_DATA_MAX_BYTES = MAX_STORY_DATA_BYTES;
export const SHARE_DATA_MAX_ROWS = 2_500;

export interface ShareDataSnapshot {
  v: typeof SHARE_DATA_VERSION;
  capturedAt: string;
  source: {
    label: string;
    path: string;
    url?: string;
  };
  columns: string[];
  types: string[];
  /** Column stats when available (min/max/distinct) — governance, not required to redraw. */
  stats?: ColumnInfo[];
  rows: (string | number | boolean | null)[][];
  /** Rows in the full table at capture time (may exceed `rows.length`). */
  totalRows: number;
  truncated: boolean;
  /** Chart setup so "Open with shared data" rebuilds the same encoding. */
  chart?: ChartLink;
}

/** Field names encoded on the chart link (x/y/color/…). */
export function chartEncodedColumnNames(chart: ChartLink | null | undefined): string[] {
  const c = chart?.chart;
  if (!c) return [];
  const names = [
    c.xField,
    c.yField,
    c.colorField,
    c.sizeField,
    c.zField,
    c.timeField,
    c.trailId,
    c.rowField,
    c.glowField,
    c.outlineField,
    c.opacityField,
    c.shapeField,
    c.emojiField,
    c.y2Field,
    c.timeWindowField,
    c.tooltipKeyField,
    ...(c.tooltipFields ?? []),
  ].filter((n): n is string => typeof n === "string" && n.length > 0);
  return [...new Set(names)];
}

type ShareFile = Pick<FileEntry, "path" | "sourceUrl"> & Partial<Pick<FileEntry, "name">>;

/** Can a recipient reopen this file's data themselves (live feed, demo, catalog URL)? */
export function isPortableShareSource(file: ShareFile | null | undefined): boolean {
  if (!file?.path) return false;
  const src = chartLinkSrc({ path: file.path, name: file.name ?? "" });
  return isPortableChartLink({ src, url: file.sourceUrl });
}

/**
 * Should "Include data" start on? Yes when the recipient could not otherwise
 * redraw the chart (local upload, pasted table, re-shared snapshot) — without
 * rows the link is just a picture. Portable sources (live feeds, demo data,
 * catalog CSVs with a URL) refetch on their own, so they stay image-only.
 * The sheet keeps an explicit opt-out toggle.
 */
export function defaultIncludeShareData(_file: ShareFile | null | undefined): boolean {
  // Public links stay image-only until the sharer opts in: a local file's rows
  // never leave the device without an explicit choice.
  return false;
}

/**
 * A share the recipient can only look at: the data can't be refetched and no
 * snapshot travels with the link. `hasData` is the Worker's answer after
 * publish (false when the snapshot was dropped, e.g. over the byte cap).
 */
export function isViewOnlyShare(input: {
  file: ShareFile | null | undefined;
  includeData: boolean;
  hasData?: boolean;
}): boolean {
  if (isPortableShareSource(input.file)) return false;
  if (!input.includeData) return true;
  return input.hasData === false;
}

/** Copy for the view-only note in the share sheet. */
export const VIEW_ONLY_SHARE_NOTE = "View-only — data stayed on your device";

export function shareIncludeDataDetail(input: {
  includeData: boolean;
  previewRows: number;
  previewCols: number;
  columnNames: string[];
  totalRows?: number;
}): string {
  const cols =
    input.previewCols === 0
      ? "no columns loaded"
      : `${input.previewCols} column${input.previewCols === 1 ? "" : "s"}`;
  const rowCap =
    (input.totalRows ?? 0) > input.previewRows
      ? ` · capped at 2,500 of ${(input.totalRows ?? 0).toLocaleString()}`
      : "";
  const names =
    input.columnNames.length > 0
      ? ` (${input.columnNames.slice(0, 4).join(", ")}${
          input.columnNames.length > 4 ? "…" : ""
        })`
      : "";
  const size = `${input.previewRows.toLocaleString()} rows · ${cols}${names}${rowCap}`;
  if (!input.includeData) {
    return `${size}. Off — the link is view-only; your table stays on this device.`;
  }
  return `${size}. Anyone with the link can reopen the chart from this snapshot (kept 90 days).`;
}

export function buildShareDataSnapshot(input: {
  sample: QueryResult | null | undefined;
  file: Pick<FileEntry, "path" | "name" | "sourceUrl"> | null | undefined;
  stats?: ColumnInfo[] | null;
  chart?: ChartLink | null;
  capturedAt?: Date;
  /** When set, keep only these columns (and matching stats/types/cells). */
  columns?: string[] | null;
}): ShareDataSnapshot | null {
  const sample = input.sample;
  if (!sample?.columns?.length || !sample.rows?.length) return null;
  const file = input.file;
  const label = file?.name?.trim() || "dataset";
  const path = file?.path || `web://shared/${label}`;
  const url = file?.sourceUrl;

  let colIdx = sample.columns.map((_, i) => i);
  if (input.columns?.length) {
    const want = new Set(input.columns);
    colIdx = sample.columns
      .map((name, i) => (want.has(name) ? i : -1))
      .filter((i) => i >= 0);
    if (!colIdx.length) return null;
  }
  const columns = colIdx.map((i) => sample.columns[i]!);
  const types =
    sample.types?.length === sample.columns.length
      ? colIdx.map((i) => sample.types[i] || "VARCHAR")
      : columns.map(() => "VARCHAR");

  let rows = sample.rows.map((row) => colIdx.map((i) => row[i] ?? null));
  let truncated = rows.length > SHARE_DATA_MAX_ROWS || rows.length < (sample.total_rows || rows.length);
  if (rows.length > SHARE_DATA_MAX_ROWS) {
    // Even stride so we don't only keep the head of a sorted file.
    const stride = Math.ceil(rows.length / SHARE_DATA_MAX_ROWS);
    rows = rows.filter((_, i) => i % stride === 0).slice(0, SHARE_DATA_MAX_ROWS);
    truncated = true;
  }

  const stats =
    input.stats?.length
      ? input.stats.filter((s) => columns.includes(s.name))
      : undefined;

  const base: ShareDataSnapshot = {
    v: SHARE_DATA_VERSION,
    capturedAt: (input.capturedAt ?? new Date()).toISOString(),
    source: {
      label,
      path,
      ...(url && isSafeShareSourceUrl(url) ? { url } : {}),
    },
    columns,
    types,
    ...(stats?.length ? { stats } : {}),
    rows,
    totalRows: sample.total_rows || sample.rows.length,
    truncated,
    ...(input.chart ? { chart: input.chart } : {}),
  };

  // Shrink until under byte budget (drop rows from the end of the sampled set).
  const fits = (snap: ShareDataSnapshot) => utf8ByteLength(JSON.stringify(snap)) <= SHARE_DATA_MAX_BYTES;
  if (fits(base)) return base;

  // Drop column stats first — they're nice-to-have for provenance, not for redraw.
  const withoutStats: ShareDataSnapshot = { ...base, stats: undefined };
  if (fits(withoutStats)) {
    return { ...withoutStats, truncated: true };
  }

  let lo = 1;
  let hi = withoutStats.rows.length;
  let best: ShareDataSnapshot | null = null;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate: ShareDataSnapshot = {
      ...withoutStats,
      rows: withoutStats.rows.slice(0, mid),
      truncated: true,
    };
    if (fits(candidate)) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/** Only http(s) source URLs may travel with a shared snapshot (provenance / refetch). */
export function isSafeShareSourceUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isSharePrimitive(cell: unknown): cell is string | number | boolean | null {
  return (
    cell === null ||
    typeof cell === "string" ||
    typeof cell === "boolean" ||
    (typeof cell === "number" && Number.isFinite(cell))
  );
}

function parseShareStats(raw: unknown, columns: string[]): ColumnInfo[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const colSet = new Set(columns);
  const out: ColumnInfo[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    if (typeof s.name !== "string" || !colSet.has(s.name)) continue;
    if (typeof s.data_type !== "string") continue;
    out.push({
      name: s.name,
      data_type: s.data_type,
      null_count: typeof s.null_count === "number" ? s.null_count : 0,
      distinct_count: typeof s.distinct_count === "number" ? s.distinct_count : 0,
      min_value: typeof s.min_value === "string" || s.min_value === null ? (s.min_value as string | null) : null,
      max_value: typeof s.max_value === "string" || s.max_value === null ? (s.max_value as string | null) : null,
    });
  }
  return out.length ? out : undefined;
}

export function parseShareDataSnapshot(raw: unknown): ShareDataSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== SHARE_DATA_VERSION) return null;
  if (typeof o.capturedAt !== "string") return null;
  const source = o.source as ShareDataSnapshot["source"] | undefined;
  if (!source?.label || !source?.path) return null;
  if (typeof source.label !== "string" || typeof source.path !== "string") return null;
  if (!Array.isArray(o.columns) || !Array.isArray(o.rows)) return null;
  const columns = o.columns.filter((c): c is string => typeof c === "string");
  if (!columns.length || columns.length > 512) return null;
  if (o.rows.length > SHARE_DATA_MAX_ROWS) return null;
  const types = Array.isArray(o.types)
    ? o.types.map((t) => (typeof t === "string" ? t : "VARCHAR"))
    : columns.map(() => "VARCHAR");
  while (types.length < columns.length) types.push("VARCHAR");

  const rows: ShareDataSnapshot["rows"] = [];
  for (const row of o.rows) {
    if (!Array.isArray(row) || row.length < columns.length) return null;
    const cells: (string | number | boolean | null)[] = [];
    for (let i = 0; i < columns.length; i++) {
      const cell = row[i];
      if (!isSharePrimitive(cell)) return null;
      cells.push(cell);
    }
    rows.push(cells);
  }

  const sourceUrl =
    typeof source.url === "string" && isSafeShareSourceUrl(source.url) ? source.url : undefined;

  return {
    v: SHARE_DATA_VERSION,
    capturedAt: o.capturedAt,
    source: {
      label: source.label,
      path: source.path,
      ...(sourceUrl ? { url: sourceUrl } : {}),
    },
    columns,
    types: types.slice(0, columns.length),
    ...(Array.isArray(o.stats) ? { stats: parseShareStats(o.stats, columns) } : {}),
    rows,
    totalRows: typeof o.totalRows === "number" ? o.totalRows : rows.length,
    truncated: !!o.truncated,
    ...(o.chart && typeof o.chart === "object" ? { chart: o.chart as ChartLink } : {}),
  };
}

/** Path used when hydrating a published story snapshot into the web session. */
export function sharedStoryPath(storyId: string): string {
  return `web://shared/${storyId}`;
}

/** Story ids: the Worker mints 32 hex chars; older/short ids are 8+. */
export const STORY_ID_PATTERN = "[a-z0-9]{8,32}";

/** `web://shared/abcdefghijkl` → id, or null. */
export function storyIdFromSharedPath(path: string | null | undefined): string | null {
  const m = path?.match(new RegExp(`^web://shared/(${STORY_ID_PATTERN})$`, "i"));
  return m?.[1] ?? null;
}

/** `#story=<id>` (possibly followed by `&…`) → id, or null. */
export function storyIdFromHash(hash: string): string | null {
  const m = hash.match(new RegExp(`#story=(${STORY_ID_PATTERN})(?![a-z0-9])`, "i"));
  return m?.[1] ?? null;
}

/**
 * Story metadata (or a `.data` 404 body) may name the live chart behind an
 * image-only share: `liveUrl` (an absolute reopen URL with `#chart=…`) or
 * `chart` (the bare `chart=…` hash). Returns just the decoded `#chart=` link
 * — never a navigation target on some other host — or null. Links that point
 * back at a shared snapshot are refused so a missing snapshot can't loop.
 */
export function liveChartLinkFromStoryMeta(raw: unknown): ChartLink | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const candidates: string[] = [];
  if (typeof o.liveUrl === "string") {
    try {
      candidates.push(new URL(o.liveUrl).hash);
    } catch {
      /* not a URL */
    }
  }
  if (typeof o.chart === "string") candidates.push(o.chart);
  for (const hash of candidates) {
    const link = decodeChartLink(hash);
    if (link && !storyIdFromSharedPath(link.src)) return link;
  }
  return null;
}
