import { describe, expect, it, vi } from "vitest";
import { timingSafeBearerEqual } from "../authTiming";
import { runMonitorCron, validateWebhook, type CloudBundle, type MonitorKv } from "../monitorCron";
import { handlePublishStory, type Env } from "../catalog-proxy";
import type { Monitor } from "../../src/lib/monitoring/types";

function makeMemoryKv(): MonitorKv & { store: Map<string, { value: string; metadata?: Record<string, unknown> }> } {
  const store = new Map<string, { value: string; metadata?: Record<string, unknown> }>();
  return {
    store,
    async get(key, type) {
      const entry = store.get(key);
      if (!entry) return null;
      return type === "json" ? JSON.parse(entry.value) : entry.value;
    },
    async put(key, value, opts) {
      store.set(key, { value, metadata: opts?.metadata as Record<string, unknown> | undefined });
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix, cursor, limit = 500 }) {
      const keys = [...store.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, entry]) => ({ name, metadata: entry.metadata }));
      const start = cursor ? Number(cursor) : 0;
      const slice = keys.slice(start, start + limit);
      const next = start + slice.length;
      return {
        keys: slice,
        list_complete: next >= keys.length,
        cursor: next < keys.length ? String(next) : undefined,
      };
    },
  };
}

function makeMonitor(id: string): Monitor {
  return {
    id,
    name: `Mon ${id}`,
    decision: "Check feed",
    metric: { source: "usgs", agg: "max", column: "magnitude" },
    rule: { kind: "threshold", above: 3 },
    confirmChecks: 1,
    severity: "warning",
    schedule: { kind: "interval", minutes: 15 },
    notify: { inApp: true, system: false, cooldownMinutes: 60 },
    expected: [],
    enabled: true,
    cloud: true,
    createdAt: 0,
    nextRunAt: 0,
  };
}

describe("Wave 5C — timingSafeBearerEqual (5.06)", () => {
  it("matches equal secrets and rejects mismatched/different-length/empty values", async () => {
    expect(await timingSafeBearerEqual("secret-123", "secret-123")).toBe(true);
    expect(await timingSafeBearerEqual("secret-123", "secret-124")).toBe(false);
    expect(await timingSafeBearerEqual("short", "much-longer-secret")).toBe(false);
    expect(await timingSafeBearerEqual("", "secret-123")).toBe(false);
    expect(await timingSafeBearerEqual(null, "secret-123")).toBe(false);
    expect(await timingSafeBearerEqual("secret-123", undefined)).toBe(false);
  });
});

describe("Wave 5C — ntfy webhook host restriction (5.06)", () => {
  it("allows ntfy.sh hosts and rejects arbitrary hosts for ntfy webhooks", () => {
    expect(validateWebhook({ kind: "ntfy", url: "https://ntfy.sh/loom-alerts" })).not.toBeNull();
    expect(validateWebhook({ kind: "ntfy", url: "https://alerts.ntfy.sh/loom" })).not.toBeNull();
    expect(validateWebhook({ kind: "ntfy", url: "https://evil.example.com/hook" })).toBeNull();
  });
});

describe("Wave 5C — monitorCron cursor & waitUntil dispatch (5.04)", () => {
  it("persists cursor when truncated and clears it on full pass", async () => {
    const kv = makeMemoryKv();
    const now = Date.parse("2026-12-20T00:00:00Z");
    const bundle = (id: string): CloudBundle => ({
      monitors: [makeMonitor(id)],
      checks: {},
      alerts: [],
      updatedAt: now,
      syncedAt: now,
    });
    await kv.put("mon:devA", JSON.stringify(bundle("a")));
    await kv.put("mon:devB", JSON.stringify(bundle("b")));
    await kv.put("mon:devC", JSON.stringify(bundle("c")));

    // Force list paging of 1 item per page by wrapping kv.list.
    const pagedKv: MonitorKv = {
      ...kv,
      async list(opts) {
        return kv.list({ ...opts, limit: 1 });
      },
    };
    const fetchSource = vi.fn(async () => ({ mags: [4.5] }));
    const parse = (_k: string, body: unknown) => (body as { mags: number[] }).mags.map((m, i) => [String(i), m, "x", "2026-12-20 00:00:00"]);
    const waitPromises: Promise<unknown>[] = [];
    const slowNotify = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });

    const t0 = Date.now();
    const first = await runMonitorCron(pagedKv, now, fetchSource, parse, slowNotify, {
      maxDevices: 1,
      concurrency: 2,
      waitUntil: (p) => waitPromises.push(p),
    });
    expect(Date.now() - t0).toBeLessThan(150);
    expect(first.truncated).toBe(true);
    expect(kv.store.has("monmeta:cursor")).toBe(true);
    expect(waitPromises.length).toBeGreaterThan(0);

    // Remaining devices run cleanly without stalling and cursor clears when complete.
    const rest = await runMonitorCron(pagedKv, now, fetchSource, parse, vi.fn(async () => {}), {
      maxDevices: 10,
      concurrency: 2,
    });
    expect(rest.truncated).toBe(false);
    expect(rest.evaluated).toBe(2);
    expect(kv.store.has("monmeta:cursor")).toBe(false);
  });
});

describe("Wave 5C — legacy story HTML structured rendering (5.06)", () => {
  it("renders legacy payload.html strictly through structured template without scripts", async () => {
    const kv = makeMemoryKv();
    const env: Env = {
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
      LOOM_STORIES: kv as unknown as Env["LOOM_STORIES"],
      STORY_ADMIN_TOKEN: "adm-token",
    };
    const req = new Request("https://loom.ibm.io/api/stories", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer adm-token",
      },
      body: JSON.stringify({
        html: `<html><head><title>Safe Chart</title></head><body><script>alert(1)</script><img src=x onerror=alert(2)></body></html>`,
      }),
    });
    const res = await handlePublishStory(req, env);
    expect(res.status).toBe(200);
    const out = (await res.json()) as { id: string };
    const stored = kv.store.get(`s:${out.id}:html`)?.value ?? "";
    expect(stored).toContain("Safe Chart");
    expect(stored).not.toContain("<script>");
    expect(stored).not.toContain("onerror=");
  });
});
