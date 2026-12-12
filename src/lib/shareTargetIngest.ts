// =================================================================
// Loom — Web Share Target recovery (LOOM-457)
// =================================================================

export function parseShareIngestToken(hash: string): string | null {
  const m = hash.match(/[#&]ingest=share:([a-zA-Z0-9-]+)/);
  return m?.[1] ?? null;
}

export async function loadSharedTargetFile(token: string): Promise<File | null> {
  if (typeof caches === "undefined") return null;
  const key = `/share-ingest/${token}`;
  // Check dedicated build-independent share cache first, with legacy fallback.
  for (const name of ["loom-share-v1", "loom-shell-v1"]) {
    const cache = await caches.open(name);
    const res = await cache.match(key);
    if (!res) continue;
    const fileName = res.headers.get("x-loom-share-name") ?? "shared-file.csv";
    const type = res.headers.get("content-type") ?? "application/octet-stream";
    const buf = await res.arrayBuffer();
    await cache.delete(key).catch(() => undefined);
    return new File([buf], fileName, { type });
  }
  return null;
}
