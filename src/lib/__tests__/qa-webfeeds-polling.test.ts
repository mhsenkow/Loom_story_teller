import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../openDataCatalog", () => ({
  apiUrl: (path: string) => `https://loom.test${path}`,
}));
import { webSourceClear, webSourceStart, webSourceStatus, webSourceStop } from "../webStreams";
import { readSourceSnapshotCache, writeSourceSnapshotCache } from "../sourceSnapshotCache";

const hnBody = {
  hits: [{ objectID: "1", title: "Hello", author: "a", points: 10, num_comments: 2, url: "https://x", created_at: "2026-10-02T12:00:00Z" }],
};

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  const ls = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
    get length() {
      return storage.size;
    },
    key: (i: number) => [...storage.keys()][i] ?? null,
  };
  vi.stubGlobal("localStorage", ls);
  vi.stubGlobal("window", { localStorage: ls });
});

afterEach(async () => {
  await webSourceStop("hn");
  await webSourceClear("hn");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("web source polling — empty and cached payloads", () => {
  it("keeps polling after an empty replace-mode payload (does not stall forever)", async () => {
    vi.useFakeTimers();
    let fetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetches += 1;
        const body = fetches === 1 ? { hits: [] } : hnBody;
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    await webSourceStart("hn");
    expect(fetches).toBe(1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(fetches).toBeGreaterThanOrEqual(2);
    const s = await webSourceStatus("hn");
    expect(s.buffer_rows).toBe(1);
  });

  it("a failed poll served from the cached snapshot reports the error and keeps the original capture time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    writeSourceSnapshotCache("hn", hnBody);
    const capturedAt = readSourceSnapshotCache("hn")!.capturedAt;
    // Clear buffer so the fallback path (not hydrate) is exercised: hydrate runs once at start.
    vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "HN down" }), { status: 502 })),
    );
    await webSourceStart("hn");
    const s = await webSourceStatus("hn");
    expect(s.buffer_rows).toBe(1);
    expect(s.snapshot_stale).toBe(true);
    expect(String(s.last_error ?? "")).toMatch(/HN down/);
    expect(s.last_success_at).toBe(capturedAt);
    // Cached snapshot must not be re-stamped as freshly captured.
    expect(readSourceSnapshotCache("hn")!.capturedAt).toBe(capturedAt);
  });

  it("falls back to the cache after a clear and does not re-stamp it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    writeSourceSnapshotCache("hn", hnBody);
    const capturedAt = readSourceSnapshotCache("hn")!.capturedAt;
    vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
    let fetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetches += 1;
        return new Response(JSON.stringify({ error: "HN down" }), { status: 502 });
      }),
    );
    await webSourceStart("hn");
    await webSourceClear("hn");
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(fetches).toBeGreaterThanOrEqual(2);
    const s = await webSourceStatus("hn");
    expect(s.buffer_rows).toBe(1);
    expect(s.snapshot_stale).toBe(true);
    expect(String(s.last_error ?? "")).toMatch(/HN down/);
    expect(readSourceSnapshotCache("hn")!.capturedAt).toBe(capturedAt);
  });

  it("an empty fresh payload does not relabel hydrated cached rows as live", async () => {
    vi.useFakeTimers();
    writeSourceSnapshotCache("hn", hnBody);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ hits: [] }), { status: 200 })));
    await webSourceStart("hn");
    const s = await webSourceStatus("hn");
    expect(s.buffer_rows).toBe(1);
    expect(s.snapshot_stale).toBe(true);
    expect(s.snapshot_captured_at).not.toBeNull();
  });
});
