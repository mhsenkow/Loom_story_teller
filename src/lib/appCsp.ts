// =================================================================
// appCsp — enforcing shell policy (LOOM-106 / Wave 1 5.05)
// =================================================================
// Deliver via HTTP headers only (`public/_headers`). CSP in a
// <meta http-equiv> cannot carry frame-ancestors, and Cloudflare Insights
// needs explicit script-src/connect-src hosts.

/** Enforcing CSP for the Next static shell (fonts, Worker API, streams, Ollama, blobs). */
export const APP_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https:; " +
  "font-src 'self' data:; " +
  "connect-src 'self' https: wss://stream.wikimedia.org http://localhost:* http://127.0.0.1:* https://static.cloudflareinsights.com https://cloudflareinsights.com; " +
  "worker-src 'self' blob:; " +
  "frame-ancestors 'self'; " +
  "base-uri 'self'; " +
  "object-src 'none'";

export const APP_CSP_HEADER = `Content-Security-Policy: ${APP_CSP}`;

/** connect-src hosts that are analytics-only (not CORS allowlist origins). */
export const APP_CSP_ANALYTICS_CONNECT_HOSTS = [
  "static.cloudflareinsights.com",
  "cloudflareinsights.com",
] as const;
