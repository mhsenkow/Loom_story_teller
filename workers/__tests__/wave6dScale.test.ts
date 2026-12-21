// =================================================================
// Wave 6D Scale Tests — roadmap items 5.02, 5.03, and 5.08
// =================================================================

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import * as catalogProxy from "../catalog-proxy";
import type { Env } from "../catalog-proxy";
import { handleGetStory, handleDeleteStory, handleOEmbed, handlePublishStory } from "../storyRoutes";
import { handleFeedback } from "../feedbackRoutes";
import { rateLimitAllow } from "../workerHttp";
import { handleSocial, verifyTurnstileToken } from "../socialRoutes";
import { SocialStore, type SqlLike } from "../socialStore";
import { SocialService } from "../socialService";
import { canonicalLink } from "../socialCore";

function makeMemoryKv() {
  const store = new Map<string, { value: string | ArrayBuffer | Uint8Array; metadata?: Record<string, unknown> }>();
  const puts: string[] = [];
  return {
    store,
    puts,
    async get(key: string, type?: string) {
      const entry = store.get(key);
      if (!entry) return null;
      if (type === "json") return JSON.parse(String(entry.value));
      return entry.value;
    },
    async getWithMetadata(key: string, type?: string) {
      const entry = store.get(key);
      if (!entry) return { value: null, metadata: null };
      if (type === "arrayBuffer") {
        const buf =
          entry.value instanceof ArrayBuffer
            ? entry.value
            : entry.value instanceof Uint8Array
              ? entry.value.buffer.slice(entry.value.byteOffset, entry.value.byteOffset + entry.value.byteLength)
              : new TextEncoder().encode(String(entry.value)).buffer;
        return { value: buf, metadata: entry.metadata ?? {} };
      }
      return { value: String(entry.value), metadata: entry.metadata ?? {} };
    },
    async put(key: string, value: string | ArrayBuffer | Uint8Array, opts?: { metadata?: Record<string, unknown> }) {
      puts.push(key);
      store.set(key, { value, metadata: opts?.metadata });
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function makeMemoryR2() {
  const objects = new Map<
    string,
    { body: Uint8Array; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
  >();
  const puts: string[] = [];
  return {
    objects,
    puts,
    async put(
      key: string,
      value: string | ArrayBuffer | Uint8Array,
      opts?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
    ) {
      puts.push(key);
      const body =
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? new Uint8Array(value)
            : new Uint8Array(value);
      objects.set(key, { body, httpMetadata: opts?.httpMetadata, customMetadata: opts?.customMetadata });
      return { key };
    },
    async get(key: string) {
      const obj = objects.get(key);
      if (!obj) return null;
      return {
        key,
        httpMetadata: obj.httpMetadata,
        customMetadata: obj.customMetadata,
        async text() {
          return new TextDecoder().decode(obj.body);
        },
        async arrayBuffer() {
          return obj.body.buffer.slice(obj.body.byteOffset, obj.body.byteOffset + obj.body.byteLength);
        },
      };
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
}

function makeSql(): SqlLike {
  const db = new DatabaseSync(":memory:");
  return {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query);
      const isRead = /^\s*SELECT/i.test(query);
      if (isRead) {
        const rows = stmt.all(...(bindings as Array<string | number | null>)) as T[];
        return { toArray: () => rows.map((r) => ({ ...(r as object) }) as T) };
      }
      stmt.run(...(bindings as Array<string | number | null>));
      return { toArray: () => [] as T[] };
    },
  };
}

const VALID_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function makeMemoryCache() {
  const entries = new Map<string, Response>();
  return {
    async match(req: Request | string) {
      const key = typeof req === "string" ? req : req.url;
      const hit = entries.get(key);
      return hit ? hit.clone() : undefined;
    },
    async put(req: Request | string, res: Response) {
      const key = typeof req === "string" ? req : req.url;
      entries.set(key, res.clone());
    },
    async delete(req: Request | string) {
      const key = typeof req === "string" ? req : req.url;
      return entries.delete(key);
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("caches", { default: makeMemoryCache() });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wave 6D (5.02) — catalog-proxy re-exports & modular routes", () => {
  it("re-exports all public symbols from catalog-proxy.ts", () => {
    expect(typeof catalogProxy.handlePublishStory).toBe("function");
    expect(typeof catalogProxy.storyMutationAuthorized).toBe("function");
    expect(typeof catalogProxy.finalizeStoryHtmlTokens).toBe("function");
    expect(typeof catalogProxy.publicWebOrigin).toBe("function");
    expect(typeof catalogProxy.fetchCsvAuthorized).toBe("function");
    expect(typeof catalogProxy.handleFetchCsv).toBe("function");
    expect(typeof catalogProxy.handleSource).toBe("function");
    expect(typeof catalogProxy.SocialHub).toBe("function");
    expect(catalogProxy.SOURCE_FETCHERS).toBeDefined();
    expect(catalogProxy.SOURCE_TTL_SECS).toBeDefined();
    expect(catalogProxy.DURABLE_SOURCE_KINDS).toBeInstanceOf(Set);
    expect(typeof catalogProxy.default.fetch).toBe("function");
  });
});

describe("Wave 6D (5.03) — LOOM_R2 story storage & RL_API rate limiting", () => {
  it("prefers RL_API over KV writes when bound", async () => {
    const kv = makeMemoryKv();
    const limit = vi.fn(async () => ({ success: true }));
    const env: Env = {
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
      LOOM_STORIES: kv as unknown as Env["LOOM_STORIES"],
      RL_API: { limit },
    };

    expect(await rateLimitAllow(env, "stories", "1.2.3.4", 20, 60_000)).toBe(true);
    expect(limit).toHaveBeenCalledWith({ key: "stories:1.2.3.4" });
    expect(kv.puts).toHaveLength(0);

    limit.mockResolvedValueOnce({ success: false });
    expect(await rateLimitAllow(env, "stories", "1.2.3.4", 20, 60_000)).toBe(false);
  });

  it("writes, reads, oEmbeds, and deletes stories via LOOM_R2 without burning KV writes", async () => {
    const r2 = makeMemoryR2();
    const kv = makeMemoryKv();
    const env: Env = {
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
      LOOM_R2: r2 as unknown as Env["LOOM_R2"],
      LOOM_STORIES: kv as unknown as Env["LOOM_STORIES"],
      RL_API: { limit: async () => ({ success: true }) },
      STORY_ADMIN_TOKEN: "admin-secret",
    };

    const publishRes = await handlePublishStory(
      new Request("https://loom.ibm.io/api/stories", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer admin-secret" },
        body: JSON.stringify({
          title: "R2 Chart",
          story: { title: "R2 Chart", subtitle: "Stored in R2" },
          ogImage: `data:image/png;base64,${VALID_PNG_B64}`,
          data: [{ x: 1, y: 2 }],
        }),
      }),
      env,
    );
    expect(publishRes.status).toBe(200);
    const { id } = (await publishRes.json()) as { id: string };
    expect(r2.puts).toEqual(expect.arrayContaining([`s:${id}:html`, `s:${id}:img`, `s:${id}:data`]));
    expect(kv.puts).toHaveLength(0);

    const htmlRes = await handleGetStory(id, env);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain("R2 Chart");

    const imgRes = await handleGetStory(`${id}.png`, env);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get("Content-Type")).toBe("image/png");

    const oembedRes = await handleOEmbed(new URL(`https://loom.ibm.io/oembed?url=${encodeURIComponent(`https://loom.ibm.io/plot/r2-chart/${id}`)}`), env);
    expect(oembedRes.status).toBe(200);
    const oembed = (await oembedRes.json()) as { type: string; title: string };
    expect(oembed.type).toBe("photo");
    expect(oembed.title).toBe("R2 Chart");

    const delRes = await handleDeleteStory(
      id,
      new Request(`https://loom.ibm.io/api/stories/${id}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-secret" },
      }),
      env,
    );
    expect(delRes.status).toBe(200);
    expect(r2.objects.size).toBe(0);
  });

  it("falls back to KV when R2 misses legacy story or is unbound", async () => {
    const r2 = makeMemoryR2();
    const kv = makeMemoryKv();
    await kv.put("s:legacy123:html", "<!doctype html><html><body>Legacy KV Story</body></html>", {
      metadata: { contentType: "text/html; charset=utf-8", title: "Legacy" },
    });
    const env: Env = {
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
      LOOM_R2: r2 as unknown as Env["LOOM_R2"],
      LOOM_STORIES: kv as unknown as Env["LOOM_STORIES"],
    };
    const res = await handleGetStory("legacy123", env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Legacy KV Story");
  });

  it("stores feedback screenshots in LOOM_R2 when bound", async () => {
    const r2 = makeMemoryR2();
    const kv = makeMemoryKv();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ html_url: "https://github.com/mhsenkow/Loom_story_teller/issues/99" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const env: Env = {
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
      LOOM_R2: r2 as unknown as Env["LOOM_R2"],
      LOOM_STORIES: kv as unknown as Env["LOOM_STORIES"],
      RL_API: { limit: async () => ({ success: true }) },
      GITHUB_TOKEN: "gh-test-token",
      STORY_ADMIN_TOKEN: "admin-secret",
    };
    const res = await handleFeedback(
      new Request("https://loom.ibm.io/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer admin-secret" },
        body: JSON.stringify({ title: "Shot", body: "Look", imageBase64: VALID_PNG_B64 }),
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(r2.puts).toHaveLength(1);
    expect(kv.puts).toHaveLength(0);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});

describe("Wave 6D (5.08) — SocialHub moderation queue, Turnstile, debounce & pruning", () => {
  const ORIGIN = "https://loom.ibm.io";
  const COLS = ["id", "magnitude", "place", "ts", "latitude", "longitude"];
  const encode = (payload: unknown) => `chart=${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
  const CANON = canonicalLink(encode({ v: 1, src: "stream://usgs", c: { k: "bar", x: "place", y: "magnitude", a: "max" } }), "usgs", COLS)!;
  const RECIPE_LINK = CANON.link;
  const KEY = CANON.key;
  const columnsFor = (kind: string) => (kind === "usgs" ? COLS : null);

  it("exposes admin-gated GET /api/social/moderation-queue sorted by report count", async () => {
    const store = new SocialStore(makeSql());
    const service = new SocialService(store, "test-pepper");
    const now = Date.now();
    // Seed directly in store so we have two flagged/hidden comments.
    store.comment(KEY, "v1", ["n1"], "Alice", "First comment", { link: RECIPE_LINK }, now - 5000);
    store.comment(KEY, "v2", ["n2"], "Bob", "Heavily flagged comment", { link: RECIPE_LINK }, now - 2000);
    const thread = store.thread(KEY, null);
    const bobId = thread.comments.find((c) => c.name === "Bob")!.id;
    const aliceId = thread.comments.find((c) => c.name === "Alice")!.id;
    store.report(bobId, "r1", ["netA"], now);
    store.report(bobId, "r2", ["netB"], now);
    store.report(aliceId, "r3", ["netC"], now);

    const makeDeps = (adminToken?: string) => ({
      backend: service,
      reply: (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
      originOk: true,
      ip: "127.0.0.1",
      columnsFor,
      adminToken,
    });

    const url = new URL(`${ORIGIN}/api/social/moderation-queue?limit=10`);
    const unauth = await handleSocial(new Request(url), url, makeDeps("real-admin"));
    expect(unauth.status).toBe(401);

    const wrong = await handleSocial(
      new Request(url, { headers: { Authorization: "Bearer wrong" } }),
      url,
      makeDeps("real-admin"),
    );
    expect(wrong.status).toBe(401);

    const ok = await handleSocial(
      new Request(url, { headers: { Authorization: "Bearer real-admin" } }),
      url,
      makeDeps("real-admin"),
    );
    expect(ok.status).toBe(200);
    const payload = (await ok.json()) as { items: Array<{ id: string; reports: number; name: string }> };
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0]!.name).toBe("Bob");
    expect(payload.items[0]!.reports).toBe(2);
    expect(payload.items[1]!.name).toBe("Alice");
    expect(payload.items[1]!.reports).toBe(1);
  });

  it("verifies Turnstile tokens cleanly and enforces them on write routes when configured", async () => {
    expect(await verifyTurnstileToken("", "secret", "1.2.3.4")).toBe(false);
    expect(await verifyTurnstileToken("short", "secret", "1.2.3.4")).toBe(false);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 200 }));

    expect(await verifyTurnstileToken("valid-turnstile-token-123", "secret", "1.2.3.4")).toBe(true);
    expect(await verifyTurnstileToken("invalid-turnstile-token-1", "secret", "1.2.3.4")).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const store = new SocialStore(makeSql());
    const service = new SocialService(store, "test-pepper");
    const voteUrl = new URL(`${ORIGIN}/api/social/vote`);
    const blocked = await handleSocial(
      new Request(voteUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: KEY, voter: "Device12345678901234", value: 1 }),
      }),
      voteUrl,
      {
        backend: service,
        reply: (body, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
        originOk: true,
        ip: "1.2.3.4",
        columnsFor,
        turnstileSecret: "ts-secret",
      },
    );
    expect(blocked.status).toBe(403);
  });

  it("debounces summary invalidation signals and prunes stale audit rows", () => {
    const sql = makeSql();
    const store = new SocialStore(sql);
    const t0 = 1_700_000_000_000;
    const DAY = 86_400_000;

    // Seed an item + comment + stale event + old network hashes + old report.
    sql.exec(`INSERT INTO items (key, kind, link, created, active) VALUES (?, 'usgs', null, ?, ?)`, KEY, t0 - 100 * DAY, t0 - 100 * DAY);
    sql.exec(`INSERT INTO events (voter, net, kind, at) VALUES ('v1', 'n1', 'vote', ?)`, t0 - 2 * DAY);
    sql.exec(`INSERT INTO votes (key, voter, net, value, at) VALUES (?, 'v1', 'oldnet', 1, ?)`, KEY, t0 - 3 * DAY);
    sql.exec(
      `INSERT INTO comments (id, key, voter, net, name, body, at, reports, hidden) VALUES ('c1', ?, 'v1', 'oldnet', 'A', 'Hi', ?, 1, 0)`,
      KEY,
      t0 - 100 * DAY,
    );
    sql.exec(`INSERT INTO reports (comment, voter, at, net) VALUES ('c1', 'r1', ?, 'rn')`, t0 - 95 * DAY);
    sql.exec(`INSERT INTO reports (comment, voter, at, net) VALUES ('missing', 'r2', ?, 'rn')`, t0 - 1000);

    expect(store.invalidateSummary(t0, 5_000)).toBe(true);
    expect(store.invalidateSummary(t0 + 1_000, 5_000)).toBe(false);
    expect(store.invalidateSummary(t0 + 6_000, 5_000)).toBe(true);

    const pruned = store.pruneStaleRows(t0);
    expect(pruned.eventsDeleted).toBe(1);
    expect(pruned.voteNetsCleared).toBe(1);
    expect(pruned.commentNetsCleared).toBe(1);
    expect(pruned.staleReportsDeleted).toBe(2);

    const remainingReports = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM reports`).toArray()[0]?.n;
    expect(remainingReports).toBe(0);
  });
});
