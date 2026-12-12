#!/usr/bin/env node
// =================================================================
// discover:audit — write discover-audit.json funnel structure
// Offline: builds empty funnel scaffolding from the source registry.
// Live Worker probing is optional when LOOM_DISCOVER_AUDIT_LIVE=1.
// =================================================================
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "discover-audit.json");

const registryText = fs.readFileSync(path.join(ROOT, "src/lib/sourceRegistry.ts"), "utf8");
const kinds = [...registryText.matchAll(/kind:\s*"(.*?)"/g)].map((m) => m[1]);
const unique = [...new Set(kinds)].filter((k) => k && !k.includes("/"));

const feedFunnels = Object.fromEntries(
  unique.map((kind) => [
    kind,
    { generated: 0, qualified: 0, assessed: 0, kept: 0, qualifyDrops: {}, assessDrops: {} },
  ]),
);

const report = {
  writtenAt: new Date().toISOString(),
  mode: process.env.LOOM_DISCOVER_AUDIT_LIVE === "1" ? "live-requested" : "scaffold",
  note:
    "Run What's interesting in the app (dev) then open Settings → Discover funnel for live tallies. This script writes the expected shape.",
  feedCount: unique.length,
  feedFunnels,
  slowestFeeds: [],
};

fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(`Wrote ${OUT} (${unique.length} feeds)`);
