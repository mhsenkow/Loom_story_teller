/* Loom minimal service worker — app shell + source snapshot cache (LOOM-457, LOOM-459) */
/* BUILD_ID is rewritten on each `next build` by scripts/write-build-id.mjs */
const BUILD_ID = "dev";
const SHELL = `loom-shell-${BUILD_ID}`;
const SOURCE = "loom-source-v1";
const SHARE = "loom-share-v1";
const STATIC = `loom-static-${BUILD_ID}`;
const SHELL_PATHS = ["/", "/index.html"];
const SOURCE_MAX_ENTRIES = 80;
const SOURCE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SHARE_MAX_ENTRIES = 10;
const SHARE_MAX_BYTES = 50 * 1024 * 1024;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(SHELL_PATHS).catch(() => undefined)),
  );
  // Wait for reload/controller change unless explicitly asked to activate, avoiding
  // mid-session ChunkLoadErrors in already-open tabs.
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data && event.data.type === "CLEAR_SHARE_CACHE") {
    event.waitUntil(
      caches.open(SHARE).then(async (cache) => {
        const token = event.data.token;
        if (typeof token === "string" && token) {
          await cache.delete(`/share-ingest/${token}`);
        } else {
          const keys = await cache.keys();
          await Promise.all(keys.map((k) => cache.delete(k)));
        }
      }),
    );
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL, SOURCE, SHARE, STATIC]);
      const keys = await caches.keys();
      // Keep the single newest prior loom-static-* cache for one deploy cycle so open tabs
      // fetching lazy chunks do not hit ChunkLoadError.
      const priorStatic = keys
        .filter((key) => key.startsWith("loom-static-") && key !== STATIC)
        .sort()
        .slice(-1);
      for (const k of priorStatic) keep.add(k);
      await Promise.all(
        keys
          .filter((key) => key.startsWith("loom-") && !keep.has(key))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function cacheSourceResponse(request, response) {
  const cache = await caches.open(SOURCE);
  const headers = new Headers(response.headers);
  headers.set("x-loom-captured-at", String(Date.now()));
  const body = await response.clone().arrayBuffer();
  await cache.put(request, new Response(body, { status: response.status, headers }));
  // Bound loom-source-v1 entry count and evict stale entries.
  const keys = await cache.keys();
  if (keys.length > SOURCE_MAX_ENTRIES) {
    const now = Date.now();
    const stamped = await Promise.all(
      keys.map(async (req) => {
        const res = await cache.match(req);
        const ts = Number(res?.headers.get("x-loom-captured-at") || 0);
        return { req, ts };
      }),
    );
    stamped.sort((a, b) => a.ts - b.ts);
    const excess = stamped.length - SOURCE_MAX_ENTRIES;
    for (let i = 0; i < stamped.length; i++) {
      if (i < excess || (stamped[i].ts > 0 && now - stamped[i].ts > SOURCE_MAX_AGE_MS)) {
        await cache.delete(stamped[i].req);
      }
    }
  }
}

self.addEventListener("fetch", (event) => {
  // Dev chunk URLs stay constant across edits; caching them freezes hot reloads.
  if (BUILD_ID === "dev") return;
  const url = new URL(event.request.url);
  if (event.request.method === "GET" && url.pathname.startsWith("/api/source/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SOURCE);
        const cached = await cache.match(event.request);
        try {
          const fresh = await fetch(event.request);
          if (fresh.ok) {
            event.waitUntil(cacheSourceResponse(event.request, fresh.clone()));
            return fresh;
          }
          if (cached) return cached;
          return fresh;
        } catch {
          if (cached) return cached;
          throw new Error("offline");
        }
      })(),
    );
    return;
  }

  // LOOM-416: let a cold offline start boot the shell + hashed chunks so
  // durable IndexedDB uploads can reopen. Same-origin GET only; no API/user data.
  if (event.request.method === "GET" && url.origin === self.location.origin) {
    if (url.pathname.startsWith("/_next/static/") || /^\/fonts\/.+\.woff2$/.test(url.pathname)) {
      event.respondWith(
        (async () => {
          const cache = await caches.open(STATIC);
          const hit = await cache.match(event.request);
          if (hit) return hit;
          const res = await fetch(event.request);
          if (res.ok) event.waitUntil(cache.put(event.request, res.clone()));
          return res;
        })(),
      );
      return;
    }
    const isExcludedSpaPath =
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/s/") ||
      url.pathname.startsWith("/plot/") ||
      url.pathname.startsWith("/w/") ||
      url.pathname.startsWith("/share-target") ||
      url.pathname.startsWith("/_next/");
    if (event.request.mode === "navigate" && !isExcludedSpaPath) {
      event.respondWith(
        (async () => {
          const cache = await caches.open(SHELL);
          try {
            const res = await fetch(event.request, { cache: "no-store" });
            if (res.ok) event.waitUntil(cache.put("/", res.clone()));
            return res;
          } catch {
            const hit = (await cache.match("/")) || (await cache.match("/index.html"));
            if (hit) return hit;
            throw new Error("offline");
          }
        })(),
      );
      return;
    }
  }

  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        const form = await event.request.formData();
        const file = form.get("file");
        if (!(file instanceof File)) {
          return Response.redirect("/?share=unsupported", 303);
        }
        const buf = await file.arrayBuffer();
        if (buf.byteLength > SHARE_MAX_BYTES) {
          return Response.redirect("/?share=too-large", 303);
        }
        const cache = await caches.open(SHARE);
        const existingKeys = await cache.keys();
        if (existingKeys.length >= SHARE_MAX_ENTRIES) {
          const drop = existingKeys.length - SHARE_MAX_ENTRIES + 1;
          await Promise.all(existingKeys.slice(0, drop).map((k) => cache.delete(k)));
        }
        const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        await cache.put(
          `/share-ingest/${token}`,
          new Response(buf, {
            headers: {
              "content-type": file.type || "application/octet-stream",
              "x-loom-share-name": file.name,
            },
          }),
        );
        return Response.redirect(`/#ingest=share:${token}`, 303);
      })(),
    );
  }
});

/* Always-on monitor alerts (Web Push from workers/monitorCron.ts). */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Loom alert", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Loom alert";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag || "loom-monitor",
      renotify: true,
      icon: "/icon-192.png",
      badge: "/favicon-32x32.png",
      data: { url: data.url || "/#view=monitor" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          w.postMessage({ type: "loom-open", url: target });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
