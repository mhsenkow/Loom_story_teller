// =================================================================
// Story unfurl contract — what LinkedIn, X, Facebook, Discord, Slack
// and iMessage read from a published /plot/<slug>/<id> page.
// =================================================================
// Publishes a realistic structured story through the real Worker entry
// (in-memory KV + fake edge cache) and checks every tag each platform
// uses to draw its card, plus the HTTP behaviour around it.
// =================================================================

import { readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../catalog-proxy";
import {
  MAX_OG_IMAGE_BYTES,
  MAX_STORY_DATA_BYTES,
  STORY_DELETE_TOKEN_HEADER,
  type PublishStoryRequest,
  type PublishStoryResponse,
} from "../../src/lib/workerCatalogPolicy";

const ORIGIN = "https://loom.ibm.io";
const TITLE = 'Primary type ↔ arrest slime network · Chicago Crime 😀 "q"';
const CAPTION =
  "Theft and battery dominate Chicago's last 30 days of reports, but narcotics cases end in arrest far more often than either.";
const ALT =
  "Slime-mold network linking crime types to arrest outcomes; narcotics has the thickest arrest strand, theft the thickest no-arrest strand.";

const fixture = (name: string) => readFileSync(resolvePath(__dirname, "fixtures", name));
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString("base64")}`;
const CARD_JPEG = dataUrl("image/jpeg", fixture("card-1200x627.jpg"));
const FIG_PNG = dataUrl("image/png", fixture("figure-1600x1000.png"));
const SLIDE_JPEG = dataUrl("image/jpeg", fixture("prog-64x40.jpg"));

// ---- Fakes ------------------------------------------------------------

function createFakeCache() {
  const store = new Map<string, { status: number; headers: [string, string][]; body: ArrayBuffer }>();
  const keyOf = (k: string | Request) => (typeof k === "string" ? k : k.url);
  return {
    store,
    async match(k: string | Request) {
      const hit = store.get(keyOf(k));
      return hit ? new Response(hit.body.slice(0), { status: hit.status, headers: hit.headers }) : undefined;
    },
    async put(k: string | Request, res: Response) {
      store.set(keyOf(k), { status: res.status, headers: [...res.headers.entries()], body: await res.arrayBuffer() });
    },
    async delete(k: string | Request) {
      return store.delete(keyOf(k));
    },
  };
}

function createFakeKv() {
  const data = new Map<string, { value: string | ArrayBuffer; metadata?: Record<string, unknown> }>();
  return {
    data,
    async get(key: string, type?: string) {
      const hit = data.get(key);
      if (!hit) return null;
      return type === "json" ? JSON.parse(hit.value as string) : hit.value;
    },
    async getWithMetadata(key: string, type?: string) {
      const hit = data.get(key);
      if (!hit) return { value: null, metadata: null };
      let value = hit.value;
      if (type === "arrayBuffer" && typeof value !== "string") value = (value as ArrayBuffer).slice(0);
      return { value, metadata: hit.metadata ?? null };
    },
    async put(key: string, value: string | ArrayBuffer | Uint8Array, opts?: { metadata?: Record<string, unknown> }) {
      const v = value instanceof Uint8Array ? value.slice().buffer : value;
      data.set(key, { value: v, metadata: opts?.metadata });
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
}

let kv: ReturnType<typeof createFakeKv>;
let env: Env;
let ip = 0;

function call(path: string, init: RequestInit = {}, e: Env = env) {
  return worker.fetch(new Request(path.startsWith("http") ? path : `${ORIGIN}${path}`, init), e, {
    waitUntil: () => {},
  });
}

function publish(body: Partial<PublishStoryRequest> | string) {
  ip += 1;
  return call("/api/stories", {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "CF-Connecting-IP": `198.51.100.${ip}`,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** Every <meta property|name=… content=…> on the page, decoded. */
function metaTags(html: string): Map<string, string> {
  const out = new Map<string, string>();
  const decode = (s: string) =>
    s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const m of html.matchAll(/<meta\s+(?:property|name)="([^"]+)"\s+content="([^"]*)">/g)) {
    if (!out.has(m[1]!)) out.set(m[1]!, decode(m[2]!));
  }
  return out;
}

const STORY = {
  title: TITLE,
  subtitle: "Last 30 days · 8,214 reports",
  description: CAPTION,
  alt: ALT,
  footnote: "Counts are reports, not convictions.",
  openUrl: `${ORIGIN}/#chart=abc123`,
  liveUrl: `${ORIGIN}/#source=chicago_crime&chart=abc123`,
  sourceLabel: "Chicago Data Portal",
  sourceUrl: "https://data.cityofchicago.org/",
  capturedAt: "2026-12-20T15:04:00Z",
};

beforeEach(() => {
  kv = createFakeKv();
  env = {
    ASSETS: { fetch: async () => new Response("asset") },
    LOOM_STORIES: kv as unknown as KVNamespace,
    STORY_ADMIN_TOKEN: "admin-secret",
  };
  vi.stubGlobal("caches", { default: createFakeCache() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("story unfurl contract", () => {
  let out: PublishStoryResponse;
  let html: string;
  let tags: Map<string, string>;

  beforeEach(async () => {
    const res = await publish({ story: STORY, ogImage: CARD_JPEG, figImage: FIG_PNG });
    expect(res.status).toBe(200);
    out = (await res.json()) as PublishStoryResponse;
    const page = await call(out.url);
    expect(page.status).toBe(200);
    html = await page.text();
    tags = metaTags(html);
  });

  it("returns id, readable url and a delete token (stored only as a hash)", () => {
    expect(out.id).toMatch(/^[0-9a-f]{32}$/);
    expect(out.url).toBe(`${ORIGIN}/plot/primary-type-arrest-slime-network-chicago-crime/${out.id}`);
    expect(out.deleteToken).toMatch(/^[0-9a-f]{32}$/);
    const meta = kv.data.get(`s:${out.id}:html`)!.metadata!;
    expect(meta.deleteTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(meta)).not.toContain(out.deleteToken);
  });

  const card = () => `${out.url}.jpg`;
  const platforms: [string, () => [string, string | RegExp][]][] = [
    [
      "LinkedIn",
      () => [
        ["og:title", TITLE],
        ["og:description", CAPTION],
        ["og:url", out.url],
        ["og:image", card()],
        ["og:type", "article"],
      ],
    ],
    [
      "X",
      () => [
        ["twitter:card", "summary_large_image"],
        ["twitter:title", TITLE],
        ["twitter:image", card()],
        ["twitter:image:alt", ALT],
      ],
    ],
    [
      "Facebook",
      () => [
        ["og:image:width", "1200"],
        ["og:image:height", "627"],
        ["og:image:type", "image/jpeg"],
        ["og:image:secure_url", card()],
        ["og:image:alt", ALT],
        ["og:locale", "en_US"],
      ],
    ],
    [
      "Discord / Slack",
      () => [
        ["og:site_name", "Loom"],
        ["theme-color", "#6a5ce0"],
        ["description", CAPTION],
        ["article:published_time", /^\d{4}-\d\d-\d\dT/],
      ],
    ],
  ];
  it.each(platforms)("%s card tags", (_name, expected) => {
    for (const [key, want] of expected()) {
      if (typeof want === "string") expect(tags.get(key), key).toBe(want);
      else expect(tags.get(key), key).toMatch(want);
    }
  });

  it("page: caption, full figure with real dims, source + date line, icons, both themes", () => {
    expect(html).toContain(`<figcaption>Theft and battery dominate Chicago&#39;s`);
    expect(html).toContain(`<img src="${out.url}.fig.png" alt="Slime-mold network`);
    expect(html).toContain(`width="1600" height="1000"`);
    expect(html).toContain(
      `<span class="meta-badge">Data: <a href="https://data.cityofchicago.org/" target="_blank" rel="noopener nofollow">Chicago Data Portal</a></span>`,
    );
    expect(html).toContain(`<span class="meta-badge">Captured Dec 20, 2026</span>`);
    expect(html).toContain(`rel="icon" type="image/png" sizes="32x32" href="${ORIGIN}/favicon-32x32.png"`);
    expect(html).toContain(`rel="apple-touch-icon"`);
    expect(html).toContain("@media (prefers-color-scheme: light)");
    expect(html).toContain(`href="${ORIGIN}/#chart=abc123"`);
    expect(html).toContain("Open with live data");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain("__LOOM_");
  });

  it("GET + HEAD answer 200 for a unicode title, with an encoded title header", async () => {
    const get = await call(out.url);
    expect(get.headers.get("X-Loom-Story-Title")).toBe(encodeURIComponent(TITLE));
    expect(decodeURIComponent(get.headers.get("X-Loom-Story-Title")!)).toBe(TITLE);
    const head = await call(out.url, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Type")).toContain("text/html");
    expect(await head.text()).toBe("");
  });

  it("serves the card as image/jpeg and the figure as image/png with short Cache-Control", async () => {
    for (const [url, type] of [
      [card(), "image/jpeg"],
      [`${out.url}.fig.png`, "image/png"],
      [`${ORIGIN}/s/${out.id}.img`, "image/jpeg"],
    ] as const) {
      const res = await call(url);
      expect(res.status, url).toBe(200);
      expect(res.headers.get("Content-Type")).toBe(type);
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600, s-maxage=3600");
      const head = await call(url, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("Content-Type")).toBe(type);
    }
    const bytes = new Uint8Array(await (await call(card())).arrayBuffer());
    expect(bytes.length).toBe(fixture("card-1200x627.jpg").length);
  });

  it("oEmbed: figure photo with real dims, card thumbnail, author, cache_age, maxwidth scaling, xml → 501", async () => {
    const o = (q: string) => call(`/oembed?url=${encodeURIComponent(out.url)}${q}`);
    const body = (await (await o("")).json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      version: "1.0",
      type: "photo",
      title: TITLE,
      url: `${out.url}.fig.png`,
      width: 1600,
      height: 1000,
      thumbnail_url: card(),
      thumbnail_width: 1200,
      thumbnail_height: 627,
      author_name: "Chicago Data Portal",
      provider_name: "Loom",
      cache_age: 3600,
    });
    const scaled = (await (await o("&maxwidth=400")).json()) as { width: number; height: number };
    expect(scaled).toMatchObject({ width: 400, height: 250 });
    const both = (await (await o("&maxwidth=800&maxheight=100")).json()) as { width: number; height: number };
    expect(both).toMatchObject({ width: 160, height: 100 });
    expect((await o("&format=xml")).status).toBe(501);
  });

  it("delete: wrong token 403, right token 200, then the link answers 410", async () => {
    const del = (token: string) =>
      call(`/api/stories/${out.id}`, { method: "DELETE", headers: { [STORY_DELETE_TOKEN_HEADER]: token } });
    expect((await del("f".repeat(32))).status).toBe(403);
    expect((await call(out.url)).status).toBe(200);
    expect((await del(out.deleteToken)).status).toBe(200);
    expect(kv.data.has(`s:${out.id}:fig`)).toBe(false);
    expect(kv.data.has(`s:${out.id}:img`)).toBe(false);
    const gone = await call(out.url);
    expect(gone.status).toBe(410);
    expect(metaTags(await gone.text()).get("og:image:width")).toBe("1200");
    expect((await call(card())).status).toBe(404);
  });
});

describe("story publish limits and fallbacks", () => {
  it("description falls back to subtitle, then to the title — never bare boilerplate", async () => {
    const a = (await (await publish({ story: { title: "Rides by hour", subtitle: "Divvy, last week" }, ogImage: CARD_JPEG })).json()) as PublishStoryResponse;
    expect(metaTags(await (await call(a.url)).text()).get("og:description")).toBe("Divvy, last week");
    const b = (await (await publish({ story: { title: "Rides by hour" }, ogImage: CARD_JPEG })).json()) as PublishStoryResponse;
    expect(metaTags(await (await call(b.url)).text()).get("og:description")).toBe("Rides by hour — a chart made with Loom.");
  });

  it("413 when the og image is over 1 MB — nothing stored", async () => {
    const big = Buffer.alloc(MAX_OG_IMAGE_BYTES + 10);
    fixture("card-1200x627.jpg").copy(big);
    const res = await publish({ story: { title: "Big" }, ogImage: dataUrl("image/jpeg", big) });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toMatch(/limit is 1\.0 MB/);
    expect([...kv.data.keys()].filter((k) => k.startsWith("s:"))).toEqual([]);
  });

  it("413 when the shared data is over the cap — no half story", async () => {
    const rows = "x".repeat(MAX_STORY_DATA_BYTES + 1);
    const res = await publish({ story: { title: "Too much" }, ogImage: CARD_JPEG, data: rows });
    expect(res.status).toBe(413);
    expect([...kv.data.keys()].filter((k) => k.startsWith("s:"))).toEqual([]);
  });

  it("with data: two CTAs — shared snapshot and live", async () => {
    const out = (await (await publish({ story: STORY, ogImage: CARD_JPEG, data: { rows: [{ a: 1 }] } })).json()) as PublishStoryResponse;
    expect(out.hasData).toBe(true);
    const html = await (await call(out.url)).text();
    expect(html).toContain(`href="${ORIGIN}/#story=${out.id}" target="_blank" rel="noopener">Open with the shared data`);
    expect(html).toContain(`href="${ORIGIN}/#source=chicago_crime&amp;chart=abc123" target="_blank" rel="noopener">Open with live data`);
  });

  it("slides render one figure each with their own CTA (never the bare origin)", async () => {
    const slides = [
      { dataUrl: SLIDE_JPEG, alt: "Slide one", caption: "First", openUrl: `${ORIGIN}/#chart=s1` },
      { dataUrl: SLIDE_JPEG, alt: "Slide two" },
      { dataUrl: SLIDE_JPEG, alt: "Slide three", openUrl: "https://evil.example/#chart=s3" },
    ];
    const out = (await (await publish({ story: STORY, ogImage: CARD_JPEG, slides })).json()) as PublishStoryResponse;
    const html = await (await call(out.url)).text();
    expect(html.match(/<figure data-slide=/g)).toHaveLength(3);
    expect(html).toContain(`<img src="${out.url}.s2.jpg" alt="Slide two" width="64" height="40"`);
    expect(html).toContain(`href="${ORIGIN}/#chart=s1"`);
    expect(html).toContain(`href="${ORIGIN}/#chart=s3"`); // rebased onto Loom
    expect(html).not.toContain("evil.example");
    expect(html).not.toMatch(/class="slide-cta" href="https:\/\/loom\.ibm\.io\/"/);
    const s3 = await call(`${out.url}.s3.jpg`);
    expect(s3.status).toBe(200);
    expect(s3.headers.get("Content-Type")).toBe("image/jpeg");
  });

  it(".data miss on a picture-only story hands back the live #chart= link (CORS-readable)", async () => {
    const out = (await (await publish({ story: STORY, ogImage: CARD_JPEG })).json()) as PublishStoryResponse;
    const res = await call(`/s/${out.id}.data`, { headers: { Origin: "capacitor://localhost" } });
    expect(res.status).toBe(404);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const body = (await res.json()) as { error: string; liveUrl?: string; chart?: string };
    expect(body.liveUrl).toBe(`${ORIGIN}/#chart=abc123`);
    expect(body.chart).toBe("chart=abc123");
  });

  it("legacy html publishes still work and never store the client HTML", async () => {
    const res = await publish({
      html: `<html><head><title>Old client</title></head><body><script>alert(1)</script><a data-loom-open="1" href="${ORIGIN}/#chart=old">o</a></body></html>`,
      ogImage: CARD_JPEG,
    });
    const out = (await res.json()) as PublishStoryResponse;
    const html = await (await call(out.url)).text();
    expect(html).toContain("<h1>Old client</h1>");
    expect(html).toContain(`href="${ORIGIN}/#chart=old"`);
    expect(html).not.toContain("alert(1)");
  });

  it("styled 404 page for bad and unknown ids; JSON only for .data", async () => {
    for (const path of ["/plot/foo", "/p/", "/plot/primary-type-arrest-slime", `/plot/x/${"a".repeat(31)}`]) {
      const res = await call(path, { headers: { Accept: "text/html" } });
      expect(res.status, path).toBe(404);
      expect(res.headers.get("Content-Type")).toContain("text/html");
      const body = await res.text();
      expect(body).toContain("We couldn&#39;t find this chart");
      expect(body).toContain(`href="${ORIGIN}/">Open Loom`);
    }
    const data = await call(`/s/${"a".repeat(32)}.data`);
    expect(data.status).toBe(404);
    expect(data.headers.get("Content-Type")).toContain("application/json");
  });
});

beforeAll(() => {
  // The fixtures are the contract: a real 1200×627 JPEG card and a different-size PNG figure.
  expect(fixture("card-1200x627.jpg").subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
});
