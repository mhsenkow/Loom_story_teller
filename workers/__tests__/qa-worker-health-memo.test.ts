// QA (catalog proxy lane): /api/health must not serve an isolate's hours-old memo.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  noteSourceOutcome,
  readSourceHealth,
  resetSourceHealthCache,
  SOURCE_HEALTH_KEY,
} from "../sourceHealth";

const H = 3_600_000;

function memKv() {
  const store = new Map<string, string>();
  let gets = 0;
  return {
    store,
    gets: () => gets,
    get: async (k: string) => {
      gets += 1;
      return store.has(k) ? JSON.parse(store.get(k)!) : null;
    },
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  resetSourceHealthCache();
});

describe("sourceHealth memo freshness", () => {
  it("re-reads KV once the isolate memo is old, so another isolate's recovery shows up", async () => {
    resetSourceHealthCache();
    const kv = memKv();
    let clock = 100 * H;
    vi.spyOn(Date, "now").mockImplementation(() => clock);

    // This isolate saw met fail twice, hours ago → resting.
    await noteSourceOutcome(kv, "met", { ok: false, error: "410" }, clock - 10 * H);
    await noteSourceOutcome(kv, "met", { ok: false, error: "410" }, clock - 6 * H);
    expect((await readSourceHealth(kv, ["met"], clock)).met!.state).toBe("resting");

    // Another isolate recovered the feed and wrote KV.
    clock += 2 * H;
    const remote = JSON.parse(kv.store.get(SOURCE_HEALTH_KEY)!);
    remote.met = { streak: 0, lastOk: clock - 60_000, rows: 50, written: clock - 60_000 };
    kv.store.set(SOURCE_HEALTH_KEY, JSON.stringify(remote));

    const health = await readSourceHealth(kv, ["met"], clock);
    expect(health.met!.state).toBe("ok");
  });

  it("keeps one KV read per burst while the memo is fresh", async () => {
    resetSourceHealthCache();
    const kv = memKv();
    const clock = 50 * H;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    await readSourceHealth(kv, ["usgs"], clock);
    await readSourceHealth(kv, ["usgs"], clock);
    await readSourceHealth(kv, ["usgs"], clock);
    expect(kv.gets()).toBe(1);
  });
});
