import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSourceSnapshotCache, writeSourceSnapshotCache } from "../sourceSnapshotCache";
import { sourceCacheKey } from "../workerCatalogPolicy";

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

describe("sourceSnapshotCache schema revision", () => {
  it("ignores a snapshot written before the feed's column revision changed", () => {
    // Pre-revision entry (no schema tag) for a feed whose columns have since been bumped.
    storage.set(
      "loom-source-snapshot:usafacts_states",
      JSON.stringify({ body: [{ state: "CA" }], capturedAt: Date.now() - 86_400_000 }),
    );
    expect(readSourceSnapshotCache("usafacts_states")).toBeNull();
  });

  it("ignores a snapshot tagged with a different cache revision", () => {
    storage.set(
      "loom-source-snapshot:usafacts_states",
      JSON.stringify({ body: [{ state: "CA" }], capturedAt: Date.now(), rev: "stale-rev" }),
    );
    expect(readSourceSnapshotCache("usafacts_states")).toBeNull();
  });

  it("round-trips a snapshot written under the current revision", () => {
    writeSourceSnapshotCache("usafacts_states", [{ state: "CA" }]);
    const raw = JSON.parse(storage.get("loom-source-snapshot:usafacts_states")!);
    expect(raw.rev).toBe(sourceCacheKey("usafacts_states"));
    expect(readSourceSnapshotCache("usafacts_states")?.body).toEqual([{ state: "CA" }]);
  });

  it("rejects a non-finite capturedAt", () => {
    storage.set(
      "loom-source-snapshot:hn",
      `{"body":{"hits":[]},"capturedAt":null,"rev":${JSON.stringify(sourceCacheKey("hn"))}}`,
    );
    expect(readSourceSnapshotCache("hn")).toBeNull();
  });
});
