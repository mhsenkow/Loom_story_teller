#!/usr/bin/env node
/**
 * LOOM-343 — First-load JS budget from App Router static export.
 * Reads actual <script src="/_next/static/..."> tags in out/index.html
 * (falling back to .next/app-build-manifest.json) so App Router chunks are
 * genuinely measured instead of an empty Pages Router manifest.pages["/"].
 */
import { readFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const ROOT = process.cwd();
const outHtml = join(ROOT, "out/index.html");
const appManifestPath = join(ROOT, ".next/app-build-manifest.json");
const buildManifestPath = join(ROOT, ".next/build-manifest.json");

const files = new Set();

if (existsSync(outHtml)) {
  const html = readFileSync(outHtml, "utf8");
  for (const m of html.matchAll(/<script[^>]+src="(\/_next\/static\/[^"]+\.js)"/g)) {
    const abs = join(ROOT, "out", m[1].slice(1));
    if (existsSync(abs)) files.add(abs);
  }
} else if (existsSync(appManifestPath)) {
  const appManifest = JSON.parse(readFileSync(appManifestPath, "utf8"));
  const buildManifest = existsSync(buildManifestPath)
    ? JSON.parse(readFileSync(buildManifestPath, "utf8"))
    : {};
  const list = [
    ...(buildManifest.polyfillFiles ?? []),
    ...(buildManifest.rootMainFiles ?? []),
    ...(appManifest.pages?.["/page"] ?? []),
  ];
  for (const rel of list) {
    const abs = join(ROOT, ".next", rel.startsWith("/") ? rel.slice(1) : rel);
    if (existsSync(abs)) files.add(abs);
  }
} else {
  console.error("Run `npm run build` before bundle-budget.mjs");
  process.exit(1);
}

let rawTotal = 0;
let gzipTotal = 0;
for (const abs of files) {
  const buf = readFileSync(abs);
  rawTotal += buf.length;
  gzipTotal += gzipSync(buf).length;
}

const rawKb = Math.round(rawTotal / 1024);
const gzipKb = Math.round(gzipTotal / 1024);
// Real App Router static-export baseline (measured Dec 2026); ratchet down as chunks slim.
const gzipBudgetKb = 560;
const rawBudgetKb = 1800;

console.log(
  `First-load JS: ${rawKb} kB raw / ${gzipKb} kB gzip across ${files.size} files (budget: ${rawBudgetKb} kB raw / ${gzipBudgetKb} kB gzip)`,
);
if (rawKb > rawBudgetKb || gzipKb > gzipBudgetKb) {
  console.error(
    `Budget exceeded: ${rawKb} kB raw / ${gzipKb} kB gzip > ${rawBudgetKb} kB raw / ${gzipBudgetKb} kB gzip`,
  );
  process.exit(1);
}
