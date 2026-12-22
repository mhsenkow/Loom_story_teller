// =================================================================
// shareHistory — reuse a published link instead of re-publishing
// =================================================================
// localStorage map: hash(chart link + title + include-data + burn-in +
// size) → { id, url, deleteToken, createdAt }. The share sheet looks a
// link up on open and on every option toggle, so flipping a checkbox
// back (or reopening the sheet) never mints a second public page.
// Entries older than the Worker's 90-day TTL are pruned.
// =================================================================

export const SHARE_HISTORY_KEY = "loom-share-history-v1";
export const SHARE_LINK_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 200;

export interface ShareHistoryEntry {
  id: string;
  url: string;
  /** Lets this device unpublish the page. */
  deleteToken?: string;
  /** ms since epoch. */
  createdAt: number;
}

export interface ShareHistoryKeyInput {
  chartLink: string;
  title: string;
  includeData: boolean;
  burnIn: unknown;
  /** Image size the figure was published at. */
  preset?: string;
}

type Store = Record<string, ShareHistoryEntry>;

/** FNV-1a 32-bit, hex — stable, cheap, not a secret. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Deterministic JSON (sorted keys) so equal burn-in objects hash equal. */
function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(",")}}`;
}

export function shareHistoryKey(input: ShareHistoryKeyInput): string {
  const raw = [input.chartLink, input.title.trim(), input.includeData ? "data" : "img", stable(input.burnIn), input.preset ?? ""].join("\u241f");
  // Two hashes over different seeds keep collisions out of practical reach.
  return `${fnv1a(raw)}${fnv1a(`loom:${raw}`)}`;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function load(): Store {
  const ls = storage();
  if (!ls) return {};
  try {
    const parsed = JSON.parse(ls.getItem(SHARE_HISTORY_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function save(store: Store): void {
  const ls = storage();
  if (!ls) return;
  try {
    if (Object.keys(store).length) ls.setItem(SHARE_HISTORY_KEY, JSON.stringify(store));
    else ls.removeItem(SHARE_HISTORY_KEY);
  } catch {
    /* quota / private mode: dedupe is best-effort */
  }
}

/** Drop expired (and malformed) entries; keep the newest MAX_ENTRIES. */
export function pruneShareHistory(now = Date.now()): number {
  const store = load();
  const valid = Object.entries(store).filter(
    ([, e]) => e && typeof e.url === "string" && typeof e.createdAt === "number" && now - e.createdAt < SHARE_LINK_TTL_MS,
  );
  valid.sort((a, b) => b[1].createdAt - a[1].createdAt);
  const kept = Object.fromEntries(valid.slice(0, MAX_ENTRIES));
  const removed = Object.keys(store).length - Object.keys(kept).length;
  if (removed) save(kept);
  return removed;
}

export function getSharedLink(key: string, now = Date.now()): ShareHistoryEntry | null {
  const e = load()[key];
  if (!e || typeof e.url !== "string" || now - e.createdAt >= SHARE_LINK_TTL_MS) return null;
  return e;
}

export function putSharedLink(key: string, entry: Omit<ShareHistoryEntry, "createdAt"> & { createdAt?: number }, now = Date.now()): ShareHistoryEntry {
  const full: ShareHistoryEntry = { ...entry, createdAt: entry.createdAt ?? now };
  const store = load();
  store[key] = full;
  save(store);
  pruneShareHistory(now);
  return full;
}

/** Forget a link (by key, or every key pointing at this story id). */
export function removeSharedLink(keyOrId: string): void {
  const store = load();
  let changed = false;
  for (const [k, e] of Object.entries(store)) {
    if (k === keyOrId || e?.id === keyOrId) {
      delete store[k];
      changed = true;
    }
  }
  if (changed) save(store);
}
