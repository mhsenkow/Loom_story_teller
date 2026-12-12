// =================================================================
// SSRF guard for Worker-side outbound fetches (fetch-csv proxy)
// =================================================================

const BLOCKED_HOST_SUFFIXES = [".local", ".internal"] as const;

function stripIpv6Brackets(hostname: string): string {
  const h = hostname.trim();
  if (h.startsWith("[") && h.endsWith("]")) return h.slice(1, -1);
  return h;
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    // Reject leading-zero octal-like forms such as 0177.0.0.1
    if (p.length > 1 && p.startsWith("0")) return null;
    const n = Number(p);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets;
}

/** Detect legacy/non-canonical IPv4 encodings (single integer, hex, octal dotted). */
function isNonCanonicalIpv4(host: string): boolean {
  if (/^\d+$/.test(host)) return true; // decimal integer IP, e.g. 2130706433
  if (/^0x[0-9a-f]+$/i.test(host)) return true; // hex IP, e.g. 0x7f000001
  const parts = host.split(".");
  if (parts.length >= 2 && parts.length <= 4 && parts.every((p) => /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(p))) {
    return true;
  }
  return false;
}

/** Expand IPv6 to 8 hextets (handles :: compression and IPv4-mapped dotted tails). Returns null if invalid. */
function parseIpv6Hextets(host: string): number[] | null {
  let h = host.toLowerCase();
  if (!h.includes(":")) return null;
  // Strip IPv6 zone identifier if present (e.g., fe80::1%eth0)
  const zoneIdx = h.indexOf("%");
  if (zoneIdx >= 0) h = h.slice(0, zoneIdx);

  // Convert IPv4 dotted tail (e.g. ::ffff:127.0.0.1) into two hex hextets
  if (h.includes(".")) {
    const lastColon = h.lastIndexOf(":");
    if (lastColon < 0) return null;
    const v4 = parseIpv4(h.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0]! << 8) | v4[1]!).toString(16);
    const lo = ((v4[2]! << 8) | v4[3]!).toString(16);
    h = `${h.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = h.split("::");
  if (doubleColonParts.length > 2) return null;
  const [left, right] = doubleColonParts;
  const leftParts = left ? left.split(":").filter(Boolean) : [];
  const rightParts = right !== undefined ? right.split(":").filter(Boolean) : [];
  if (right === undefined && leftParts.length !== 8) return null;
  const missing = 8 - leftParts.length - rightParts.length;
  if (missing < 0) return null;
  if (right === undefined && missing !== 0) return null;
  const all = [...leftParts, ...Array(missing).fill("0"), ...rightParts];
  if (all.length !== 8) return null;
  const hextets: number[] = [];
  for (const part of all) {
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
    hextets.push(parseInt(part, 16));
  }
  return hextets;
}

function isBlockedIpv4(octets: number[]): boolean {
  if (octets[0] === 0) return true; // 0.0.0.0/8
  if (octets[0] === 10) return true; // 10.0.0.0/8
  if (octets[0] === 127) return true; // 127.0.0.0/8
  if (octets[0] === 169 && octets[1] === 254) return true; // link-local / cloud metadata
  if (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) return true; // private
  if (octets[0] === 192 && octets[1] === 168) return true; // private
  if (octets[0] === 192 && octets[1] === 0 && octets[2] === 0) return true; // IETF protocol assignments
  if (octets[0] === 198 && (octets[1] === 18 || octets[1] === 19)) return true; // benchmark
  if (octets[0] === 100 && octets[1]! >= 64 && octets[1]! <= 127) return true; // CGNAT 100.64.0.0/10
  if (octets[0]! >= 224) return true; // multicast (224.0.0.0/4) & reserved/broadcast (240.0.0.0/4)
  return false;
}

function embeddedIpv4FromHextets(hi: number, lo: number): number[] {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function isBlockedIpv6(hextets: number[]): boolean {
  const firstSixZero = hextets.slice(0, 6).every((h) => h === 0);
  const firstFiveZero = hextets.slice(0, 5).every((h) => h === 0);
  // Unspecified :: and loopback ::1
  if (firstSixZero && hextets[6] === 0 && (hextets[7] === 0 || hextets[7] === 1)) return true;
  // IPv4-mapped IPv6 ::ffff:0:0/96 (both dotted and URL-normalized hex forms)
  if (firstFiveZero && hextets[5] === 0xffff) {
    return isBlockedIpv4(embeddedIpv4FromHextets(hextets[6]!, hextets[7]!));
  }
  // Deprecated IPv4-compatible IPv6 ::/96
  if (firstSixZero) {
    return isBlockedIpv4(embeddedIpv4FromHextets(hextets[6]!, hextets[7]!));
  }
  // NAT64 well-known prefix 64:ff9b::/96
  if (
    hextets[0] === 0x0064 &&
    hextets[1] === 0xff9b &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0
  ) {
    return isBlockedIpv4(embeddedIpv4FromHextets(hextets[6]!, hextets[7]!));
  }
  if ((hextets[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((hextets[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((hextets[0]! & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (hextets[0] === 0x2001 && hextets[1] === 0x0db8) return true; // documentation
  return false;
}

/**
 * True when the hostname must not be fetched (private, loopback, metadata, etc.).
 */
export function isBlockedHost(hostname: string): boolean {
  const raw = hostname.toLowerCase();
  const host = stripIpv6Brackets(raw);
  if (!host || host === "localhost" || host === "0.0.0.0") return true;
  for (const suf of BLOCKED_HOST_SUFFIXES) {
    if (host === suf.slice(1) || host.endsWith(suf)) return true;
  }

  const v4 = parseIpv4(host);
  if (v4) return isBlockedIpv4(v4);

  const v6 = parseIpv6Hextets(host);
  if (v6) return isBlockedIpv6(v6);

  if (isNonCanonicalIpv4(host)) return true;

  return false;
}

export function assertHttpUrlAllowed(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http(s) URLs allowed");
  }
  if (isBlockedHost(url.hostname)) {
    throw new Error("Host not allowed");
  }
}

export interface ManualFetchOptions extends RequestInit {
  maxRedirects?: number;
}

/**
 * Fetch with redirect: manual — re-validates each Location hop.
 */
export async function fetchWithSsrfGuard(
  input: string,
  init: ManualFetchOptions = {},
): Promise<Response> {
  const maxRedirects = init.maxRedirects ?? 5;
  let current = new URL(input);
  assertHttpUrlAllowed(current);

  let redirectCount = 0;
  for (;;) {
    const response = await fetch(current.toString(), { ...init, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("Location");
      if (!location) return response;
      if (redirectCount >= maxRedirects) {
        throw new Error("Too many redirects");
      }
      current = new URL(location, current);
      assertHttpUrlAllowed(current);
      redirectCount += 1;
      continue;
    }
    return response;
  }
}
