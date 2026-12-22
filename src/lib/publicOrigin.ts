// =================================================================
// Public Loom origin — share / reopen links for anyone
// =================================================================
// Capacitor and the workers.dev deploy host must not appear in links
// recipients open. Always hand out loom.ibm.io for stories and #chart=
// / #story= reopen URLs so any browser (or the App Store app via web)
// can load the same chart.
//
// Exception: a development Worker. A story published to `wrangler dev`
// (or to a non-production Worker named by NEXT_PUBLIC_CATALOG_ORIGIN)
// only exists there — rewriting it to loom.ibm.io would hand out a dead
// link, and local unfurl testing needs the Worker's own URL.

/** Product web origin — App Store + shared links point here. */
export const PUBLIC_LOOM_ORIGIN = "https://loom.ibm.io";

const PUBLIC_LOOM_HOST = "loom.ibm.io";

/**
 * Origin to put in shareable links.
 * On loom.ibm.io → same origin. Everywhere else (Cap, workers.dev, localhost) → product host.
 */
export function publicLoomWebOrigin(): string {
  const loc =
    typeof globalThis !== "undefined"
      ? (globalThis as { location?: { hostname?: string; origin?: string } }).location
      : undefined;
  if (!loc?.hostname) return PUBLIC_LOOM_ORIGIN;
  try {
    if (loc.hostname === PUBLIC_LOOM_HOST && loc.origin) return loc.origin;
  } catch {
    /* ignore */
  }
  return PUBLIC_LOOM_ORIGIN;
}

/** Context that decides whether a Worker-minted URL may be rewritten to the product host. */
export interface PublicUrlEnv {
  /** Worker origin the app publishes to (NEXT_PUBLIC_CATALOG_ORIGIN, default loom.ibm.io). */
  workerOrigin?: string;
  /** NEXT_PUBLIC_LOOM_KEEP_WORKER_ORIGIN — never rewrite (local unfurl testing). */
  keepWorkerOrigin?: boolean;
  /** The app talks to a same-origin Worker on a loopback host (next dev → wrangler dev). */
  apiBaseLocal?: boolean;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

function truthyFlag(v: string | undefined): boolean {
  return !!v && /^(1|true|yes|on)$/i.test(v.trim());
}

/** Is this the production Worker (loom.ibm.io or unset)? */
export function isProductionWorkerOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).hostname === PUBLIC_LOOM_HOST;
  } catch {
    return false;
  }
}

/** Native shells (Tauri, Capacitor) publish to the absolute Worker origin, never same-origin. */
function isNativeShell(w: Record<string, unknown> | undefined): boolean {
  if (!w) return false;
  if ("__TAURI_INTERNALS__" in w || "__TAURI__" in w) return true;
  const cap = w.Capacitor as { isNativePlatform?: () => boolean } | undefined;
  try {
    return !!cap?.isNativePlatform?.();
  } catch {
    return false;
  }
}

function defaultPublicUrlEnv(): PublicUrlEnv {
  const env = typeof process !== "undefined" ? process.env : undefined;
  // Direct property reads so Next inlines them in the static export.
  const workerOrigin = env?.NEXT_PUBLIC_CATALOG_ORIGIN || PUBLIC_LOOM_ORIGIN;
  const keepWorkerOrigin = truthyFlag(env?.NEXT_PUBLIC_LOOM_KEEP_WORKER_ORIGIN);
  let apiBaseLocal = false;
  const g = typeof globalThis !== "undefined" ? (globalThis as Record<string, unknown>) : undefined;
  const w = g && "window" in g ? (g.window as Record<string, unknown> | undefined) : undefined;
  const host = (w?.location as { hostname?: string } | undefined)?.hostname ?? "";
  if (host && isLoopbackHost(host) && !isNativeShell(w) && !isNativeShell(g)) apiBaseLocal = true;
  return { workerOrigin, keepWorkerOrigin, apiBaseLocal };
}

/**
 * Rewrite workers.dev / localhost story URLs to the public product host —
 * only when the app publishes to the production Worker. A development Worker
 * (flag, non-production NEXT_PUBLIC_CATALOG_ORIGIN, or a local same-origin
 * API) keeps its own origin so the link actually resolves.
 */
export function toPublicLoomUrl(url: string, envOverride?: PublicUrlEnv): string {
  try {
    const u = new URL(url);
    if (u.hostname === PUBLIC_LOOM_HOST) return url;
    const local =
      isLoopbackHost(u.hostname) ||
      u.hostname === "tauri.localhost" ||
      u.hostname.endsWith(".workers.dev");
    if (!local) return url;
    const env = { ...defaultPublicUrlEnv(), ...envOverride };
    if (env.keepWorkerOrigin) return url;
    if (!isProductionWorkerOrigin(env.workerOrigin)) return url;
    if (env.apiBaseLocal && isLoopbackHost(u.hostname)) return url;
    return `${PUBLIC_LOOM_ORIGIN}${u.pathname}${u.search}${u.hash}`;
  } catch {
    return url;
  }
}
