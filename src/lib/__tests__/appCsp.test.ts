import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSP } from "../appCsp";
import { BASELINE_SECURITY_HEADERS } from "../securityHeaders";

function headersSection(content: string, route: string): string {
  const sections = content.split(/\n(?=\/)/);
  const hit = sections.find((s) => s.trimStart().startsWith(`${route}\n`));
  if (!hit) throw new Error(`Missing section ${route} in public/_headers`);
  return hit;
}

describe("appCsp", () => {
  it("enforces APP_CSP and omits Report-Only / unsafe-eval in public/_headers", () => {
    const headers = readFileSync(resolve(process.cwd(), "public/_headers"), "utf8");
    expect(headers).not.toContain("Content-Security-Policy-Report-Only:");
    expect(headers).not.toContain("'unsafe-eval'");

    for (const route of ["/*.html", "/"]) {
      const section = headersSection(headers, route);
      const match = section.match(/^\s*Content-Security-Policy:\s*(.+)$/m);
      expect(match?.[1]?.trim(), route).toBe(APP_CSP);
    }
  });

  it("includes every BASELINE_SECURITY_HEADERS entry on / and /*.html", () => {
    const headers = readFileSync(resolve(process.cwd(), "public/_headers"), "utf8");
    for (const route of ["/*.html", "/"]) {
      const section = headersSection(headers, route);
      for (const [key, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
        expect(section, `${route} -> ${key}`).toContain(`${key}: ${value}`);
      }
    }
  });

  it("allows Cloudflare Insights, Wikimedia SSE, and does not rely on meta delivery", () => {
    expect(APP_CSP).toContain("https://static.cloudflareinsights.com");
    expect(APP_CSP).toContain("wss://stream.wikimedia.org");
    expect(APP_CSP).not.toContain("fonts.googleapis.com");
    expect(APP_CSP).not.toContain("fonts.gstatic.com");
    const layout = readFileSync(resolve(process.cwd(), "src/app/layout.tsx"), "utf8");
    expect(layout).not.toMatch(/Content-Security-Policy-Report-Only/);
  });
});
