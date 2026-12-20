import { DATA_LIBRARY_KEY, parseDataLibrary, pinnedLibraryPaths } from "./dataLibrary";
import { parseSourcePreferences } from "./sourcePreferences";
// =================================================================
// Loom — Durable web upload store (IndexedDB)
// =================================================================
// Keeps inspected tabular payloads across reloads so Recent → Open
// still works for local uploads (Zustand webFileCache alone does not).
// Caps total entries; oldest by updatedAt are evicted.
// Writes are revisioned (LOOM-560): puts take a revision when called, deletes
// leave a short-lived tombstone, and `shouldAcceptWebFilePut` decides
// newest-wins so a slow save never recreates a deleted upload.
// =================================================================

import type { ColumnInfo, QueryResult } from "./store";
import { webFileStorageAliases } from "./webFileIdentity";
import { parseWebFilePersist } from "./webFileValidation";
import {
  estimateSampleBytes,
  estimateSampleCells,
  shouldEvictWebSample,
  WEB_MEMORY_MAX_BYTES,
  WEB_MEMORY_MAX_CELLS,
} from "./webMemoryBudget";

const DB_NAME = "loom-web-files";
const DB_VERSION = 2;
const STORE = "inspects";
const INDEX_UPDATED = "byUpdatedAt";
const MAX_ENTRIES = 24;

export type WebFilePersist = {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  stats: ColumnInfo[];
  sample: QueryResult;
  updatedAt: number;
  /** Monotonic revision for newest-wins races (LOOM-560). */
  revision?: number;
};

const TOMBSTONE_TTL_MS = 60_000;
/** Paths deleted recently — late puts must not resurrect them. */
const deletedTombstones = new Map<string, { deletedAt: number; revision: number }>();
let revisionClock = 0;

function nextRevision(updatedAt: number): number {
  revisionClock = Math.max(revisionClock + 1, updatedAt);
  return revisionClock;
}

function pruneTombstones(now = Date.now()): void {
  for (const [path, t] of deletedTombstones) {
    if (now - t.deletedAt > TOMBSTONE_TTL_MS) deletedTombstones.delete(path);
  }
}

/** Pure race policy for tests + putWebFileInspect (LOOM-560). */
export function shouldAcceptWebFilePut(
  entry: { path: string; updatedAt: number; revision?: number },
  existing: { updatedAt: number; revision?: number } | null,
  tombstone: { deletedAt: number; revision: number } | null,
): boolean {
  if (tombstone && (entry.revision ?? entry.updatedAt) <= tombstone.revision) {
    return false;
  }
  if (!existing) return true;
  const incoming = entry.revision ?? entry.updatedAt;
  const current = existing.revision ?? existing.updatedAt;
  return incoming >= current;
}

function notifyWebFileLibraryChanged(path: string, op: "put" | "delete"): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel("loom-web-files");
    ch.postMessage({ type: "library", op, path, at: Date.now() });
    ch.close();
  } catch {
    /* ignore */
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      let store: IDBObjectStore;
      if (!db.objectStoreNames.contains(STORE)) {
        store = db.createObjectStore(STORE, { keyPath: "path" });
      } else {
        store = req.transaction!.objectStore(STORE);
      }
      if (!store.indexNames.contains(INDEX_UPDATED)) {
        store.createIndex(INDEX_UPDATED, "updatedAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function readStoredMetadata(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

async function evictOldestEntries(store: IDBObjectStore, keepPath: string): Promise<void> {
  const count = await idbReq(store.count());
  const pinned = pinnedLibraryPaths(
    parseDataLibrary(readStoredMetadata(DATA_LIBRARY_KEY)),
    parseSourcePreferences(readStoredMetadata("loom-source-preferences")),
  );
  const aliases = new Set<string>();
  for (const path of pinned) for (const alias of webFileStorageAliases(path)) aliases.add(alias);
  for (const alias of aliases) pinned.add(alias);

  // Entry-count LRU (legacy) plus memory-budget eviction for oversized inactive samples.
  const overCount = count > MAX_ENTRIES ? count - MAX_ENTRIES : 0;
  const idx = store.index(INDEX_UPDATED);
  let dropped = 0;
  let cells = 0;
  let bytes = 0;
  const oversized: { key: IDBValidKey; path: string; cells: number; bytes: number }[] = [];
  await new Promise<void>((resolve, reject) => {
    const cursorReq = idx.openCursor();
    cursorReq.onerror = () => reject(cursorReq.error ?? new Error("cursor failed"));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) {
        resolve();
        return;
      }
      const row = cursor.value as WebFilePersist;
      const sample = row.sample;
      if (sample?.rows) {
        const c = estimateSampleCells(sample);
        const b = estimateSampleBytes(sample);
        cells += c;
        bytes += b;
        if (
          row.path !== keepPath &&
          !pinned.has(row.path) &&
          shouldEvictWebSample({ cells: c, bytes: b, activePath: keepPath, path: row.path })
        ) {
          oversized.push({ key: cursor.primaryKey, path: row.path, cells: c, bytes: b });
        }
      }
      if (overCount > 0 && dropped < overCount && row.path !== keepPath && !pinned.has(row.path)) {
        cursor.delete();
        dropped += 1;
      }
      cursor.continue();
    };
  });
  // Drop the largest inactive samples when the resident budget is exceeded.
  if (cells > WEB_MEMORY_MAX_CELLS || bytes > WEB_MEMORY_MAX_BYTES) {
    oversized.sort((a, b) => b.bytes - a.bytes || b.cells - a.cells);
    for (const item of oversized) {
      if (cells <= WEB_MEMORY_MAX_CELLS && bytes <= WEB_MEMORY_MAX_BYTES) break;
      store.delete(item.key);
      cells -= item.cells;
      bytes -= item.bytes;
    }
  }
}

export async function putWebFileInspect(entry: WebFilePersist): Promise<boolean> {
  pruneTombstones();
  const revision = entry.revision ?? nextRevision(entry.updatedAt);
  const row: WebFilePersist = { ...entry, revision };
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const txDone = waitTx(tx);
    const existing = parseWebFilePersist(await idbReq(store.get(row.path)));
    if (!shouldAcceptWebFilePut(row, existing, deletedTombstones.get(row.path) ?? null)) {
      tx.abort();
      await txDone.catch(() => undefined);
      return false;
    }
    store.put({ ...row, payloadVersion: DB_VERSION });
    await evictOldestEntries(store, row.path);
    await txDone;
    notifyWebFileLibraryChanged(row.path, "put");
    return true;
  } catch {
    /* quota / private mode — cache stays in-memory only */
    return false;
  } finally {
    db?.close();
  }
}

export async function getWebFileInspect(path: string): Promise<WebFilePersist | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const txDone = waitTx(tx);
    for (const key of webFileStorageAliases(path)) {
      const raw = await idbReq(store.get(key));
      const row = parseWebFilePersist(raw);
      if (row) {
        await txDone;
        return row;
      }
    }
    await txDone;
    return null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function forEachWebFilePersist(fn: (row: WebFilePersist) => void): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    await new Promise<void>((resolve, reject) => {
      const req = store.openCursor();
      req.onerror = () => reject(req.error ?? new Error("cursor failed"));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const row = parseWebFilePersist(cursor.value);
        if (row) fn(row);
        cursor.continue();
      };
    });
    await waitTx(tx);
  } finally {
    db?.close();
  }
}

export async function loadAllWebFileInspects(): Promise<WebFilePersist[]> {
  const rows: WebFilePersist[] = [];
  try {
    await forEachWebFilePersist((row) => {
      rows.push(row);
    });
  } catch {
    return [];
  }
  return rows;
}

const stagedHydrationPayloads = new Map<string, { stats: ColumnInfo[]; sample: QueryResult }>();

export async function clearAllWebFileInspects(): Promise<void> {
  stagedHydrationPayloads.clear();
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const txDone = waitTx(tx);
    store.clear();
    await txDone;
  } catch {
    /* ignore */
  } finally {
    db?.close();
  }
}

export async function deleteWebFileInspect(path: string): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    const revision = nextRevision(Date.now());
    const paths = webFileStorageAliases(path);
    const tombstone = { deletedAt: Date.now(), revision };
    for (const key of paths) {
      deletedTombstones.set(key, tombstone);
      stagedHydrationPayloads.delete(key);
    }
    db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const txDone = waitTx(tx);
    for (const key of paths) {
      store.delete(key);
    }
    await txDone;
    notifyWebFileLibraryChanged(path, "delete");
  } catch {
    /* ignore */
  } finally {
    db?.close();
  }
}

/** Test helper — reset in-memory tombstones/revision clock. */
export function resetWebFileRaceStateForTests(): void {
  deletedTombstones.clear();
  stagedHydrationPayloads.clear();
  revisionClock = 0;
}

export type WebFileIndexEntry = {
  path: string;
  name: string;
  extension: string;
  row_count: number;
  size_bytes: number;
  updatedAt: number;
};

/** Metadata only — populates a one-shot in-memory payload cache (bounded by
 *  WEB_MEMORY_MAX_BYTES) so follow-up `loadWebFileInspectPayload` calls avoid
 *  opening 24 redundant IDB connections and double-reading row payloads. */
export async function loadWebFileIndex(): Promise<WebFileIndexEntry[]> {
  const entries: WebFileIndexEntry[] = [];
  let stagedBytes = 0;
  try {
    await forEachWebFilePersist((r) => {
      if (stagedBytes + r.sizeBytes <= WEB_MEMORY_MAX_BYTES) {
        stagedHydrationPayloads.set(r.path, { stats: r.stats, sample: r.sample });
        stagedBytes += Math.max(0, r.sizeBytes);
      }
      entries.push({
        path: r.path,
        name: r.name,
        extension: r.extension,
        row_count: r.sample.total_rows ?? r.sample.rows.length,
        size_bytes: r.sizeBytes,
        updatedAt: r.updatedAt,
      });
    });
  } catch {
    return [];
  }
  return entries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadWebFileInspectPayload(
  path: string,
): Promise<{ stats: ColumnInfo[]; sample: QueryResult } | null> {
  const cached = stagedHydrationPayloads.get(path);
  if (cached) {
    stagedHydrationPayloads.delete(path);
    return cached;
  }
  const row = await getWebFileInspect(path);
  if (!row) return null;
  return { stats: row.stats, sample: row.sample };
}

/** Rebuild Zustand webFileCache + FileEntry stubs from IndexedDB (eager). */
export async function hydrateWebFileCache(): Promise<{
  cache: Record<string, { stats: ColumnInfo[]; sample: QueryResult }>;
  entries: Omit<WebFileIndexEntry, "updatedAt">[];
}> {
  const cache: Record<string, { stats: ColumnInfo[]; sample: QueryResult }> = {};
  const indexEntries: WebFileIndexEntry[] = [];
  try {
    await forEachWebFilePersist((r) => {
      cache[r.path] = { stats: r.stats, sample: r.sample };
      indexEntries.push({
        path: r.path,
        name: r.name,
        extension: r.extension,
        row_count: r.sample.total_rows ?? r.sample.rows.length,
        size_bytes: r.sizeBytes,
        updatedAt: r.updatedAt,
      });
    });
  } catch {
    return { cache: {}, entries: [] };
  }
  const entries = indexEntries
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ updatedAt: _u, ...rest }) => rest);
  return { cache, entries };
}
