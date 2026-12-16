// QA (catalog proxy lane): background refresh must not reject, and a local
// Cache API write failure is not an upstream failure in feed health.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleSource } from "../catalog-proxy";
import { resetSourceHealthCache, SOURCE_HEALTH_KEY } from "../sourceHealth";
import { sourceCacheKey } from "../../src/lib/workerCatalogPolicy";

const usgsBody = JSON.stringify({
  type: "FeatureCollection",
  features: Array.from({ length: 3 }, (_, i) => ({ id: `q${i}`, properties: { mag: i } })),
});

function fakeCache(failPut: (key: string) => boolean) {
  const store = new Map<string, { headers: [string, string][]; body: string }>();
  const keyOf = (k: string | Request) => (typeof k === "string" ? k : k.url);
  return {
    store,
    async match(k: string | Request) {
      const hit = store.get(keyOf(k));
      return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
    },
    async put(k: string | Request, res: Response) {
      if (failPut(keyOf(k))) throw new Error("cache quota");
      store.set(keyOf(k), { headers: [...res.headers.entries()], body: await res.text() });
    },
    async delete(k: string | Request) {
      return store.delete(keyOf(k));
    },
  };
}

function fakeKv() {
  const data = new Map<string, string>();
  return {
    data,
    async get(key: string, type?: string) {
      const v = data.get(key);
      if (v == null) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async getWithMetadata() {
      return { value: null, metadata: null };
    },
    async put(key: string, value: string) {
      data.set(key, value);
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
}

let pending: Promise<unknown>[];
const ctx = () => ({ waitUntil: (p: Promise<unknown>) => void pending.push(p) });

beforeEach(() => {
  pending = [];
  resetSourceHealthCache();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetSourceHealthCache();
});

function seedStale(cache: ReturnType<typeof fakeCache>) {
  cache.store.set(sourceCacheKey("usgs"), {
    headers: [["X-Loom-Fetched-Ms", String(Date.now() - 120_000)]],
    body: usgsBody,
  });
}

describe("refreshSourceCache", () => {
  it("does not reject its waitUntil job when the refresh lock can't be written", async () => {
    const cache = fakeCache((k) => k.endsWith(":refresh"));
    seedStale(cache);
    vi.stubGlobal("caches", { default: cache });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(usgsBody)));
    const res = await handleSource("usgs", new Request("https://loom.ibm.io/api/source/usgs"), ctx());
    expect(res.headers.get("X-Loom-Cache")).toBe("STALE-REVALIDATING");
    const settled = await Promise.allSettled(pending);
    expect(settled.every((s) => s.status === "fulfilled")).toBe(true);
  });

  it("records the upstream as ok when only the edge cache write fails", async () => {
    const key = sourceCacheKey("usgs");
    const cache = fakeCache((k) => k === key);
    seedStale(cache);
    const kv = fakeKv();
    vi.stubGlobal("caches", { default: cache });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(usgsBody)));
    await handleSource("usgs", new Request("https://loom.ibm.io/api/source/usgs"), ctx(), kv as unknown as KVNamespace);
    await Promise.allSettled(pending);
    const index = JSON.parse(kv.data.get(SOURCE_HEALTH_KEY)!);
    expect(index.usgs.streak).toBe(0);
    expect(index.usgs.lastOk).toBeTypeOf("number");
  });
});
