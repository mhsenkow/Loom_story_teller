#!/usr/bin/env node
// =================================================================
// discover:audit — write discover-audit.json with probe timings
// Scaffold: registry + funnel shape (no network).
// Live: LOOM_DISCOVER_AUDIT_LIVE=1 probes /api/source/* on the Worker
// (LOOM_WORKER_BASE defaults to https://loom.ibm.io) with the same
// 6-wide concurrency as a desktop cold scan; records coldScanMs.
// Chart funnels (generated → kept) still come from Settings → Discover
// funnel after a real in-app scan.
// =================================================================
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "discover-audit.json");
const DEFAULT_WORKER = process.env.LOOM_WORKER_BASE?.replace(/\/$/, "") || "https://loom.ibm.io";
const LIVE = process.env.LOOM_DISCOVER_AUDIT_LIVE === "1";
const DESKTOP_CONCURRENCY = Number(process.env.LOOM_DISCOVER_AUDIT_WORKERS || 6);

const registryText = fs.readFileSync(path.join(ROOT, "src/lib/sourceRegistry.ts"), "utf8");
const kinds = [...new Set([...registryText.matchAll(/kind:\s*"(.*?)"/g)].map((m) => m[1]))].filter(
  (k) => k && !k.includes("/"),
);

const discoverText = fs.readFileSync(path.join(ROOT, "src/lib/discoverStories.ts"), "utf8");
const timeoutBlock = discoverText.match(/DISCOVER_TIMEOUT_MS[^=]*=\s*\{([^}]*)\}/s)?.[1] ?? "";
const timeoutByKind = Object.fromEntries(
  [...timeoutBlock.matchAll(/(\w+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]),
);
const defaultProbeMs = 10_000;

const emptyFunnel = () => ({
  generated: 0,
  qualified: 0,
  assessed: 0,
  kept: 0,
  qualifyDrops: {},
  assessDrops: {},
});
const feedFunnels = Object.fromEntries(uniqueKinds().map((kind) => [kind, emptyFunnel()]));

function uniqueKinds() {
  return kinds;
}

function parseHealth(body) {
  const sources = body?.sources;
  if (!sources || typeof sources !== "object") return {};
  const out = {};
  for (const [kind, h] of Object.entries(sources)) {
    if (h?.state === "resting") out[kind] = "resting";
  }
  return out;
}

function rowCountFromBody(json) {
  if (Array.isArray(json?.rows)) return json.rows.length;
  if (Array.isArray(json?.sample?.rows)) return json.sample.rows.length;
  return 0;
}

async function fetchJson(url, ms) {
  const t0 = Date.now();
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  const elapsed = Date.now() - t0;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { res, json, elapsed, textLength: text.length };
}

async function probeKind(base, kind, resting) {
  if (resting) {
    return { kind, status: "resting", ms: 0, rows: 0, http: null };
  }
  const budget = timeoutByKind[kind] ?? defaultProbeMs;
  const url = `${base}/api/source/${kind}`;
  try {
    const { res, json, elapsed } = await fetchJson(url, budget + 2_000);
    if (elapsed > budget) {
      return { kind, status: "timeout", ms: elapsed, rows: 0, http: res.status };
    }
    if (!res.ok) {
      return { kind, status: "error", ms: elapsed, rows: 0, http: res.status };
    }
    const rows = rowCountFromBody(json);
    if (!rows) return { kind, status: "empty", ms: elapsed, rows: 0, http: res.status };
    return { kind, status: "ok", ms: elapsed, rows, http: res.status };
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    return { kind, status: timedOut ? "timeout" : "error", ms: budget, rows: 0, http: null };
  }
}

async function runLiveProbes(base, probeKinds, restingMap) {
  const results = [];
  let next = 0;
  const coldScanStart = Date.now();
  const worker = async () => {
    while (next < probeKinds.length) {
      const kind = probeKinds[next++];
      results.push(await probeKind(base, kind, restingMap[kind] === "resting"));
    }
  };
  await Promise.all(Array.from({ length: Math.min(DESKTOP_CONCURRENCY, probeKinds.length) }, worker));
  const coldScanMs = Date.now() - coldScanStart;
  const probed = results.filter((r) => r.status !== "resting");
  const slowestFeeds = [...probed].sort((a, b) => b.ms - a.ms).slice(0, 10).map(({ kind, ms }) => ({ kind, ms }));
  return {
    coldScanMs,
    probeCount: probed.length,
    restingCount: results.filter((r) => r.status === "resting").length,
    timedOut: results.filter((r) => r.status === "timeout").map((r) => r.kind),
    failed: results.filter((r) => r.status === "error").map((r) => r.kind),
    empty: results.filter((r) => r.status === "empty").map((r) => r.kind),
    slowestFeeds,
    probes: results.sort((a, b) => a.kind.localeCompare(b.kind)),
  };
}

async function main() {
  const report = {
    writtenAt: new Date().toISOString(),
    mode: LIVE ? "live" : "scaffold",
    workerBase: LIVE ? DEFAULT_WORKER : undefined,
    note: LIVE
      ? "coldScanMs is wall time for parallel /api/source probes (6 workers), matching discover skip-resting behavior. Chart funnels need an in-app scan."
      : "Run LOOM_DISCOVER_AUDIT_LIVE=1 for coldScanMs against the Worker. Chart funnels: Settings → Discover funnel after scanning in dev.",
    feedCount: kinds.length,
    coldScanMs: null,
    phone120CardTarget: {
      targetMs: 3_000,
      measured: false,
      note: "120-card gallery paint and ranking are not timed by this script; physical-phone TTI remains unmeasured.",
    },
    feedFunnels,
    slowestFeeds: [],
    restingKinds: [],
    timedOutKinds: [],
    failedKinds: [],
    emptyKinds: [],
  };

  if (LIVE) {
    let health = {};
    try {
      const { json } = await fetchJson(`${DEFAULT_WORKER}/api/health`, 5_000);
      health = parseHealth(json);
    } catch {
      health = {};
    }
    report.restingKinds = Object.keys(health);
    const live = await runLiveProbes(DEFAULT_WORKER, kinds, health);
    report.coldScanMs = live.coldScanMs;
    report.slowestFeeds = live.slowestFeeds;
    report.timedOutKinds = live.timedOut;
    report.failedKinds = live.failed;
    report.emptyKinds = live.empty;
    report.probeSummary = {
      probeCount: live.probeCount,
      restingCount: live.restingCount,
      concurrency: DESKTOP_CONCURRENCY,
    };
    report.probes = live.probes;
  }

  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(`Wrote ${OUT} (${kinds.length} feeds, mode=${report.mode}${report.coldScanMs != null ? `, coldScanMs=${report.coldScanMs}` : ""})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});