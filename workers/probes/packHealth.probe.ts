// =================================================================
// Nightly curated-pack probe (`npm run probe:feeds`, .github/workflows/feed-health.yml)
// =================================================================
// One-click public CSVs rot quietly: FiveThirtyEight archives its repo,
// plotly renames a census file, datahub restructures a package, OWID
// retires a grapher slug. This probe walks every curated pack the way
// the app does and fails on anything a user would hit:
//   1. URL rot — a 4xx means the pack is dead upstream (fail). Timeouts
//      and 5xx are transient: reported, not failed.
//   2. Parser drift — the body must parse to rows with the app's own
//      CSV parser (delimiter sniffing included).
//   3. Chart regressions — the recommendation engine must still produce
//      at least one chart idea, so "Explore CSV" never lands on an empty
//      Ideas rail.
// =================================================================

import { it, expect } from "vitest";
import { CURATED_OPEN_PACKS } from "../../src/lib/curatedPacks";
import { parseCsvToInspectResult } from "../../src/lib/mock-data";
import { recommend } from "../../src/lib/recs/recommend";

/** power-plants is the biggest pack (~12 MB); keep headroom above it. */
const MAX_BYTES = 30_000_000;
const TIMEOUT_MS = 45_000;
/** Polite concurrency — these are public upstreams, not a fleet. */
const WORKERS = 6;

async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    throw new Error(`too large (${declared} bytes)`);
  }
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("too large after read");
  return text;
}

it("curated packs stay fetchable, parseable, and chartable", async () => {
  const failures: string[] = [];
  const transient: string[] = [];
  const lines: string[] = [];

  let next = 0;
  const worker = async () => {
    while (next < CURATED_OPEN_PACKS.length) {
      const pack = CURATED_OPEN_PACKS[next++]!;
      const tag = pack.id;
      try {
        const res = await fetch(pack.url, {
          headers: { Accept: "text/csv,text/plain,*/*", "User-Agent": "Loom-Pack-Probe/1.0" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) {
          if (res.status >= 400 && res.status < 500) {
            failures.push(`${tag}: upstream returned ${res.status} — URL is dead or moved`);
          } else {
            transient.push(`${tag}: upstream returned ${res.status}`);
          }
          continue;
        }
        const text = await readCapped(res);
        const { stats, sample } = parseCsvToInspectResult(`${tag}.csv`, text);
        if (sample.rows.length === 0) {
          failures.push(`${tag}: parsed 0 rows — parser drift or empty export`);
          continue;
        }
        const charts = recommend(stats, sample, pack.title);
        if (charts.length === 0) {
          failures.push(`${tag}: 0 chart ideas from ${sample.rows.length} rows — columns stopped classifying`);
          continue;
        }
        lines.push(`ok ${tag}: ${sample.rows.length} rows, ${sample.columns.length} cols, ${charts.length} chart ideas`);
      } catch (e) {
        const msg = (e as Error).message.slice(0, 90);
        // AbortError = our timeout; everything else here is network/transient.
        if (/timeout|abort|fetch failed|network|ECONN|ETIMEDOUT|socket/i.test(msg)) {
          transient.push(`${tag}: ${msg}`);
        } else {
          failures.push(`${tag}: ${msg}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));

  lines.sort();
  for (const line of lines) console.log(line);
  if (transient.length) {
    console.log(`\nTransient (not failed): ${transient.length}`);
    for (const t of transient.sort()) console.log(`  ~ ${t}`);
  }
  expect(failures, failures.join("\n")).toEqual([]);
}, 600_000);