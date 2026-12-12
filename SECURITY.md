# Security Policy

## Reporting a vulnerability

Please report security issues **privately** via GitHub Security Advisories:

**[Report a vulnerability](https://github.com/mhsenkow/Loom_story_teller/security/advisories/new)**

Do not open a public issue or discuss exploit details in public channels until a fix is available (or we agree disclosure is appropriate).

Include what you can: affected surface, steps to reproduce, impact, and any PoC. We will acknowledge reports and work with you on a coordinated fix.

## Supported surfaces

In scope for this policy:

- **Web / Worker** — [loom.ibm.io](https://loom.ibm.io) and its Cloudflare Worker API (catalog proxy, source routes, story publish, health)
- **Published stories** — shared chart/story links and related public Worker endpoints
- **Desktop app** — Tauri builds (IPC boundary, local DuckDB usage, filesystem plugins as configured)

Browser and mobile shells that use the same Worker and web data path are covered under the web/Worker surface.

## Local-first data

Loom is local-first: user uploads, IndexedDB/workspace data, and desktop folder mounts stay on the device unless the user explicitly shares (e.g. publishes a story). Reports that involve unintended exfiltration of that data through Loom’s supported surfaces are in scope.

## Out of scope

- **User-chosen local folders** — contents and permissions of directories the user mounts or opens; Loom reads what the OS grants for those paths
- **Third-party feed upstreams** — availability, authenticity, or content of external data sources Loom polls or proxies (USGS, Wikipedia, open data catalogs, etc.); report those to the upstream maintainer
- Issues that require physical access, a compromised OS, or intentional misuse of trusted local credentials

## Safe harbor

Good-faith research that follows this policy and avoids privacy harm, service disruption, or data destruction is welcome. Do not access other users’ data or run attacks against production beyond the minimum needed to demonstrate an issue.
