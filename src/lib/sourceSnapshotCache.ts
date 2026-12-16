// =================================================================
// Loom — Last-good `/api/source/<kind>` snapshot (LOOM-459)
// =================================================================
// Persists successful poll JSON in localStorage for offline / slow
// reopen. Stale payloads are labeled — never shown as live without
// a fresh network success.
// =================================================================

import type { SourceKind } from "./sourceRegistry";
import { sourceCacheKey } from "./workerCatalogPolicy";

const KEY_PREFIX = "loom-source-snapshot:";
const MAX_SNAPSHOT_CHARS = 262_144;
const MAX_SNAPSHOT_FEEDS = 16;

export type SourceSnapshotCacheEntry = {
  body: unknown;
  capturedAt: number;
  /** Worker cache revision for the feed when captured — a column bump invalidates old bodies. */
  rev?: string;
};

export function readSourceSnapshotCache(kind: SourceKind): SourceSnapshotCacheEntry | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}${kind}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SourceSnapshotCacheEntry;
    if (parsed?.body == null || typeof parsed.capturedAt !== "number" || !Number.isFinite(parsed.capturedAt)) return null;
    // Bodies captured before a feed's column/shape revision would parse into rows
    // missing the new columns; treat them as absent rather than show broken charts.
    if (parsed.rev !== sourceCacheKey(kind)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSourceSnapshotCache(kind: SourceKind, body: unknown): void {
  if (typeof window === "undefined") return;
  try {
    const entry: SourceSnapshotCacheEntry = { body, capturedAt: Date.now(), rev: sourceCacheKey(kind) };
    const serialized = JSON.stringify(entry);
    // Keep large poll snapshots from exhausting the 5 MB localStorage quota used by settings/monitors.
    if (serialized.length > MAX_SNAPSHOT_CHARS) return;
    const keys: { key: string; capturedAt: number }[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(KEY_PREFIX) || k === `${KEY_PREFIX}${kind}`) continue;
      try {
        const raw = window.localStorage.getItem(k);
        const ts = raw ? (JSON.parse(raw) as { capturedAt?: number }).capturedAt ?? 0 : 0;
        keys.push({ key: k, capturedAt: ts });
      } catch {
        keys.push({ key: k, capturedAt: 0 });
      }
    }
    if (keys.length >= MAX_SNAPSHOT_FEEDS) {
      keys.sort((a, b) => a.capturedAt - b.capturedAt);
      for (const old of keys.slice(0, keys.length - MAX_SNAPSHOT_FEEDS + 1)) {
        window.localStorage.removeItem(old.key);
      }
    }
    window.localStorage.setItem(`${KEY_PREFIX}${kind}`, serialized);
  } catch {
    /* quota / private mode */
  }
}

export function clearSourceSnapshotCache(kind: SourceKind): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${KEY_PREFIX}${kind}`);
  } catch {
    /* ignore */
  }
}
