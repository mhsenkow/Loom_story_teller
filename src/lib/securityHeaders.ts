// =================================================================
// Baseline HTTP security headers (Worker + static export)
// =================================================================

/** Headers safe for HTML shell, JSON APIs, and CSV proxy responses. */
export const BASELINE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

/** CSP for the static Next.js app shell served via Worker ASSETS. */
export const APP_SHELL_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; object-src 'none'";

export function applyBaselineSecurityHeaders(headers: Headers): void {
  for (const [key, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
}

export function applyAppShellSecurityHeaders(headers: Headers): void {
  applyBaselineSecurityHeaders(headers);
  const ct = (headers.get("Content-Type") || "").toLowerCase();
  if (ct.includes("text/html") && !headers.has("Content-Security-Policy")) {
    headers.set("Content-Security-Policy", APP_SHELL_CSP);
  }
}

export function baselineSecurityHeaderRecord(): Record<string, string> {
  return { ...BASELINE_SECURITY_HEADERS };
}
