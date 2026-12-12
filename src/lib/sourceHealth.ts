// =================================================================
// Loom — live feed health (client)
// =================================================================
// The Worker tracks each feed's upstream outcomes (workers/sourceHealth.ts)
// and serves a summary at /api/health. Feeds that have been failing for
// hours are "resting": discover skips them and Digest leaves them out, so
// nobody taps Connect only to wait for an error. Health is advisory — if
// /api/health can't be reached, every feed stays available.
// Desktop derives ok / degraded / resting from DuckDB poll status using the
// same streak + downtime thresholds as the Worker (`RESTING_AFTER_MS`).
// =================================================================

import { RESTING_AFTER_MS } from "../../workers/sourceHealth";

export type FeedHealthState = "ok" | "degraded" | "resting" | "unknown";

export interface FeedHealth {
  state: FeedHealthState;
  lastOk?: number;
  lastFail?: number;
  error?: string;
}

const FRESH_MS = 5 * 60_000;
let loadedAt = 0;
let inflight: Promise<Record<string, FeedHealth>> | null = null;

/** Normalize `/api/health` JSON into a per-kind map (invalid entries dropped). */
export function parseFeedHealth(body: unknown): Record<string, FeedHealth> {
  const sources = (body as { sources?: Record<string, Partial<FeedHealth>> } | null)?.sources;
  if (!sources || typeof sources !== "object") return {};
  const out: Record<string, FeedHealth> = {};
  for (const [kind, h] of Object.entries(sources)) {
    const state = h?.state;
    if (state !== "ok" && state !== "degraded" && state !== "resting" && state !== "unknown") continue;
    out[kind] = {
      state,
      lastOk: typeof h.lastOk === "number" ? h.lastOk : undefined,
      lastFail: typeof h.lastFail === "number" ? h.lastFail : undefined,
      error: typeof h.error === "string" ? h.error : undefined,
    };
  }
  return out;
}

/** Desktop has no Worker KV. Never-started feeds stay unknown so Discover still probes them. */
export function feedHealthFromSourceStatus(
  st: {
    running?: boolean;
    buffer_rows?: number;
    last_error?: string | null;
    /** Unix seconds (desktop) or omit when only `last_success_at` is known. */
    last_ok_at?: number | null;
    last_success_at?: number | null;
    consecutive_failures?: number;
    fail_streak?: number;
  } | null | undefined,
  now = Date.now(),
): FeedHealth {
  if (!st) return { state: "unknown" };
  const lastOk = typeof st.last_ok_at === "number"
    ? st.last_ok_at * 1000
    : typeof st.last_success_at === "number"
      ? st.last_success_at
      : undefined;
  const streak = st.consecutive_failures ?? st.fail_streak ?? 0;
  const touched = !!st.running || (st.buffer_rows ?? 0) > 0 || lastOk != null || !!st.last_error || streak > 0;
  if (!touched) return { state: "unknown" };
  if (!st.last_error && streak === 0) return { state: "ok", lastOk };
  const longSinceOk = lastOk == null || now - lastOk >= RESTING_AFTER_MS;
  if (streak >= 2 && longSinceOk) {
    return { state: "resting", lastOk, error: st.last_error ?? undefined };
  }
  if (st.last_error || streak > 0) {
    return { state: "degraded", lastOk, error: st.last_error ?? undefined };
  }
  return { state: "ok", lastOk };
}

/** Fetch /api/health (deduped, cached 5 min) and publish it to the store. Never throws. Desktop reads local source status instead. */
export async function loadFeedHealth(opts: { force?: boolean; timeoutMs?: number } = {}): Promise<Record<string, FeedHealth>> {
  const { useLoomStore } = await import("./store");
  const { isDesktop } = await import("./tauri");
  if (isDesktop()) {
    const health: Record<string, FeedHealth> = {};
    for (const [kind, st] of Object.entries(useLoomStore.getState().sourceStatuses)) {
      health[kind] = feedHealthFromSourceStatus(st);
    }
    useLoomStore.getState().setFeedHealth(health);
    return health;
  }
  if (!opts.force && Date.now() - loadedAt < FRESH_MS) return useLoomStore.getState().feedHealth;
  inflight ??= (async () => {
    try {
      const { apiUrl } = await import("./openDataCatalog");
      const res = await fetch(apiUrl("/api/health"), { signal: AbortSignal.timeout(opts.timeoutMs ?? 4_000) });
      if (!res.ok) return useLoomStore.getState().feedHealth;
      const health = parseFeedHealth(await res.json());
      loadedAt = Date.now();
      useLoomStore.getState().setFeedHealth(health);
      return health;
    } catch {
      return useLoomStore.getState().feedHealth;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function isFeedResting(kind: string, health: Record<string, FeedHealth>): boolean {
  return health[kind]?.state === "resting";
}

/** One-line Directory tooltip when /api/health is patchy or many feeds are resting. */
export function feedDirectoryHealthNote(health: Record<string, FeedHealth>): string | null {
  const entries = Object.values(health);
  if (!entries.length) return null;
  const resting = entries.filter((h) => h.state === "resting").length;
  const degraded = entries.filter((h) => h.state === "degraded").length;
  if (resting === 0 && degraded === 0) return null;
  const parts: string[] = [];
  if (degraded > 0) {
    parts.push(
      degraded === 1
        ? "One feed is patchy upstream"
        : `${degraded} feeds are patchy upstream`,
    );
  }
  if (resting > 0) {
    parts.push(
      resting === 1
        ? "one is resting until its provider answers again"
        : `${resting} are resting until their providers answer again`,
    );
  }
  return `Feed health (from /api/health): ${parts.join("; ")}. Resting feeds stay out of What's interesting until they recover.`;
}

/** Short human copy for a resting/degraded badge tooltip. */
export function feedHealthNote(h: FeedHealth | undefined, now = Date.now()): string | null {
  if (!h || h.state === "ok" || h.state === "unknown") return null;
  const ago = (t?: number) => {
    if (!t) return null;
    const m = Math.round((now - t) / 60_000);
    return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  };
  const last = ago(h.lastOk);
  if (h.state === "resting") return `The upstream service hasn’t answered${last ? ` since ${last}` : " lately"}. Loom will bring it back when it does.`;
  // Shown on stopped cards too, so don't promise data on screen.
  return `The upstream service is patchy${last ? ` — last answered ${last}` : " right now"}.`;
}
