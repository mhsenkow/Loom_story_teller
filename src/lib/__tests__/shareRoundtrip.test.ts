// =================================================================
// Share round-trip — what a recipient gets after tapping a link
// =================================================================
// includeData defaults, UTF-8 snapshot cap, chart-link `t` capture time,
// story → live fallback, and dev/prod Worker URL rewriting.
// =================================================================

import { afterEach, describe, expect, it, vi } from "vitest";
import { ART_CHART_KINDS } from "../artChartKinds";
import { BLOB_CHART_KINDS } from "../blobChartKinds";
import {
  chartLinkCaptureNote,
  decodeChartLink,
  encodeChartLink,
  parseChartLinkCaptureTime,
  stampChartLinkCapture,
  type ChartLink,
} from "../chartLink";
import { PUBLIC_LOOM_ORIGIN, isProductionWorkerOrigin, toPublicLoomUrl } from "../publicOrigin";
import {
  MAX_STORY_DATA_BYTES,
  SHARE_DATA_MAX_BYTES,
  buildShareDataSnapshot,
  defaultIncludeShareData,
  isViewOnlyShare,
  liveChartLinkFromStoryMeta,
  parseShareDataSnapshot,
} from "../shareLineage";
import { utf8ByteLength } from "../workerCatalogPolicy";
import type { QueryResult } from "../store";

// ---------------------------------------------------------------------------
// includeData default + view-only
// ---------------------------------------------------------------------------

describe("defaultIncludeShareData", () => {
  it("stays off for local and uploaded data until the sharer opts in", () => {
    expect(defaultIncludeShareData({ path: "/Users/me/secret.csv", name: "secret.csv" })).toBe(false);
    expect(defaultIncludeShareData({ path: "web://upload/foo.csv" })).toBe(false);
    expect(defaultIncludeShareData({ path: "web://shared/abcdef0123456789" })).toBe(false);
  });

  it("is off for portable sources (live feeds, demo data, catalog CSV with a URL)", () => {
    expect(defaultIncludeShareData({ path: "stream://usgs" })).toBe(false);
    expect(defaultIncludeShareData({ path: "stream://wiki" })).toBe(false);
    expect(defaultIncludeShareData({ path: "mock://sales.csv" })).toBe(false);
    expect(defaultIncludeShareData({ path: "metric://quakes-vs-flights" })).toBe(false);
    expect(
      defaultIncludeShareData({ path: "web://catalog/a.csv", sourceUrl: "https://example.com/a.csv" }),
    ).toBe(false);
  });

  it("is off when nothing is open", () => {
    expect(defaultIncludeShareData(null)).toBe(false);
    expect(defaultIncludeShareData(undefined)).toBe(false);
  });
});

describe("isViewOnlyShare", () => {
  const local = { path: "/Users/me/secret.csv", name: "secret.csv" };
  it("local data with the snapshot opted out is view-only", () => {
    expect(isViewOnlyShare({ file: local, includeData: false })).toBe(true);
  });
  it("local data with a stored snapshot is not view-only", () => {
    expect(isViewOnlyShare({ file: local, includeData: true })).toBe(false);
    expect(isViewOnlyShare({ file: local, includeData: true, hasData: true })).toBe(false);
  });
  it("the Worker dropping the snapshot makes it view-only", () => {
    expect(isViewOnlyShare({ file: local, includeData: true, hasData: false })).toBe(true);
  });
  it("portable sources are never view-only", () => {
    expect(isViewOnlyShare({ file: { path: "stream://usgs" }, includeData: false })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// UTF-8 byte cap (agrees with the Worker)
// ---------------------------------------------------------------------------

function wideSample(rows: number): QueryResult {
  // CJK + emoji: 3–4 UTF-8 bytes per char but 1–2 UTF-16 code units.
  const label = "東京都の地震データ🌋🌊観測所";
  return {
    columns: ["place", "magnitude", "note"],
    types: ["VARCHAR", "DOUBLE", "VARCHAR"],
    rows: Array.from({ length: rows }, (_, i) => [`${label}-${i}`, i / 10, label.repeat(8)]),
    total_rows: rows,
  };
}

describe("share snapshot byte cap", () => {
  it("uses the Worker's limit", () => {
    expect(SHARE_DATA_MAX_BYTES).toBe(MAX_STORY_DATA_BYTES);
    expect(MAX_STORY_DATA_BYTES).toBe(900_000);
  });

  it("measures UTF-8 bytes, not string length, for CJK / emoji rows", () => {
    const sample = wideSample(2_400);
    const raw = JSON.stringify(sample.rows);
    // Fixture premise: under the cap by .length, over it in bytes.
    expect(raw.length).toBeLessThan(MAX_STORY_DATA_BYTES);
    expect(utf8ByteLength(raw)).toBeGreaterThan(MAX_STORY_DATA_BYTES);

    const snap = buildShareDataSnapshot({ sample, file: { path: "web://upload/q.csv", name: "q.csv" } });
    expect(snap).not.toBeNull();
    const bytes = utf8ByteLength(JSON.stringify(snap));
    expect(bytes).toBeLessThanOrEqual(MAX_STORY_DATA_BYTES);
    expect(snap!.truncated).toBe(true);
    expect(snap!.rows.length).toBeLessThan(2_400);
    // Binary search keeps as many rows as fit — close to the cap, not far under it.
    expect(bytes).toBeGreaterThan(MAX_STORY_DATA_BYTES * 0.98);
    // Still parses on the recipient side.
    expect(parseShareDataSnapshot(JSON.parse(JSON.stringify(snap)))?.rows.length).toBe(snap!.rows.length);
  });

  it("keeps small snapshots whole", () => {
    const snap = buildShareDataSnapshot({ sample: wideSample(20), file: { path: "web://upload/q.csv", name: "q.csv" } });
    expect(snap?.rows.length).toBe(20);
    expect(snap?.truncated).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// chartLink capture time `t`
// ---------------------------------------------------------------------------

const BASE: ChartLink = {
  src: "stream://usgs",
  chart: { kind: "scatter", xField: "longitude", yField: "latitude" },
  titleOverride: "Quakes",
};

describe("chartLink `t`", () => {
  it("round-trips the capture time", () => {
    const link: ChartLink = { ...BASE, capturedAt: 1_766_300_000 };
    const hash = encodeChartLink(link);
    expect(decodeChartLink(hash)).toEqual(link);
    expect(JSON.stringify(decodeChartLink(`#${hash}&x=1`))).toBe(JSON.stringify(link));
  });

  it("links without `t` decode unchanged (backward compatible)", () => {
    const hash = encodeChartLink(BASE);
    expect(hash).not.toMatch(/"t"/);
    const decoded = decodeChartLink(hash);
    expect(decoded).toEqual(BASE);
    expect(decoded && "capturedAt" in decoded).toBe(false);
  });

  it("a hand-built legacy payload (v1, no t) still decodes", () => {
    const legacy = Buffer.from(
      JSON.stringify({ v: 1, src: "mock://sales.csv", c: { k: "bar", x: "region", y: "revenue", a: "sum" } }),
    ).toString("base64url");
    expect(decodeChartLink(`#chart=${legacy}`)).toEqual({
      src: "mock://sales.csv",
      chart: { kind: "bar", xField: "region", yField: "revenue", yAggregate: "sum" },
    });
  });

  it("ignores junk `t` values", () => {
    expect(parseChartLinkCaptureTime("1766300000")).toBeUndefined();
    expect(parseChartLinkCaptureTime(-5)).toBeUndefined();
    expect(parseChartLinkCaptureTime(Number.NaN)).toBeUndefined();
    expect(parseChartLinkCaptureTime(99_999_999_999)).toBeUndefined();
    expect(parseChartLinkCaptureTime(1_766_300_000.9)).toBe(1_766_300_000);
    const bad = Buffer.from(
      JSON.stringify({ v: 1, src: "stream://usgs", t: "yesterday", c: { k: "scatter", x: "longitude" } }),
    ).toString("base64url");
    expect(decodeChartLink(`chart=${bad}`)?.capturedAt).toBeUndefined();
  });

  it("round-trips every art and blob kind, with and without `t`", () => {
    for (const kind of [...ART_CHART_KINDS, ...BLOB_CHART_KINDS]) {
      for (const capturedAt of [undefined, 1_766_300_000]) {
        const link: ChartLink = {
          src: "stream://chicago_crime",
          chart: { kind, xField: "primary_type", yField: "arrests", colorField: "district", title: `${kind} test` },
          ...(capturedAt ? { capturedAt } : {}),
        };
        expect(decodeChartLink(encodeChartLink(link)), kind).toEqual(link);
      }
    }
  });

  it("stamps only live sources", () => {
    const now = new Date("2026-12-21T14:05:00Z");
    expect(stampChartLinkCapture(BASE, now).capturedAt).toBe(Math.floor(now.getTime() / 1000));
    const file: ChartLink = { ...BASE, src: "file:me.csv" };
    expect(stampChartLinkCapture(file, now)).toBe(file);
    const demo: ChartLink = { ...BASE, src: "mock://sales.csv" };
    expect(stampChartLinkCapture(demo, now).capturedAt).toBeUndefined();
  });

  it("recipient note names the sender's capture date", () => {
    const now = new Date("2026-12-22T09:00:00Z");
    const t = Math.floor(new Date("2026-12-21T14:05:00Z").getTime() / 1000);
    const note = chartLinkCaptureNote({ src: "stream://usgs", capturedAt: t }, now, "en-US");
    expect(note).toMatch(/^Live data — the sender’s view was from Dec 2[01]/);
    expect(note).not.toMatch(/2026/); // same year → no year
    const lastYear = chartLinkCaptureNote({ src: "stream://usgs", capturedAt: t - 400 * 86400 }, now, "en-US");
    expect(lastYear).toMatch(/2025/);
    expect(chartLinkCaptureNote({ src: "stream://usgs" }, now)).toBeNull();
    expect(chartLinkCaptureNote({ src: "file:x.csv", capturedAt: t }, now)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// #story= → live chart fallback
// ---------------------------------------------------------------------------

describe("liveChartLinkFromStoryMeta", () => {
  const live = `${PUBLIC_LOOM_ORIGIN}/#${encodeChartLink(BASE)}`;

  it("reads liveUrl (absolute) or chart (bare hash)", () => {
    expect(liveChartLinkFromStoryMeta({ error: "No data", liveUrl: live })).toEqual(BASE);
    expect(liveChartLinkFromStoryMeta({ chart: encodeChartLink(BASE) })).toEqual(BASE);
  });

  it("uses only the #chart= fragment, whatever host the URL names", () => {
    expect(liveChartLinkFromStoryMeta({ liveUrl: `https://evil.example/#${encodeChartLink(BASE)}` })).toEqual(BASE);
  });

  it("refuses links that point back at a shared snapshot (no reload loop)", () => {
    const loop = encodeChartLink({ ...BASE, src: "web://shared/abcdef0123456789" });
    expect(liveChartLinkFromStoryMeta({ chart: loop })).toBeNull();
  });

  it("null for missing / malformed metadata", () => {
    expect(liveChartLinkFromStoryMeta(null)).toBeNull();
    expect(liveChartLinkFromStoryMeta({ error: "Not found" })).toBeNull();
    expect(liveChartLinkFromStoryMeta({ liveUrl: "not a url", chart: 42 })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// publicOrigin dev / prod
// ---------------------------------------------------------------------------

describe("toPublicLoomUrl dev vs prod Worker", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("production Worker: workers.dev and Capacitor localhost go to loom.ibm.io", () => {
    const prod = { workerOrigin: PUBLIC_LOOM_ORIGIN, keepWorkerOrigin: false, apiBaseLocal: false };
    expect(toPublicLoomUrl("https://loom-storyteller.x.workers.dev/s/abc", prod)).toBe(`${PUBLIC_LOOM_ORIGIN}/s/abc`);
    expect(toPublicLoomUrl("https://localhost/#story=xyz", prod)).toBe(`${PUBLIC_LOOM_ORIGIN}/#story=xyz`);
    expect(toPublicLoomUrl("https://loom.ibm.io/s/abc", prod)).toBe("https://loom.ibm.io/s/abc");
  });

  it("non-production Worker origin keeps the Worker's URL", () => {
    const dev = { workerOrigin: "https://loom-dev.x.workers.dev" };
    expect(toPublicLoomUrl("https://loom-dev.x.workers.dev/s/abc", dev)).toBe("https://loom-dev.x.workers.dev/s/abc");
  });

  it("keep flag keeps the Worker's URL", () => {
    expect(toPublicLoomUrl("http://localhost:8787/s/abc", { keepWorkerOrigin: true })).toBe(
      "http://localhost:8787/s/abc",
    );
  });

  it("same-origin local API (next dev → wrangler dev) keeps localhost links", () => {
    expect(
      toPublicLoomUrl("http://localhost:3000/s/abc", { workerOrigin: PUBLIC_LOOM_ORIGIN, apiBaseLocal: true }),
    ).toBe("http://localhost:3000/s/abc");
  });

  it("reads NEXT_PUBLIC_LOOM_KEEP_WORKER_ORIGIN and NEXT_PUBLIC_CATALOG_ORIGIN", () => {
    vi.stubEnv("NEXT_PUBLIC_LOOM_KEEP_WORKER_ORIGIN", "1");
    expect(toPublicLoomUrl("https://a.workers.dev/s/abc")).toBe("https://a.workers.dev/s/abc");
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_CATALOG_ORIGIN", "https://staging-loom.x.workers.dev");
    expect(toPublicLoomUrl("https://staging-loom.x.workers.dev/s/abc")).toBe("https://staging-loom.x.workers.dev/s/abc");
    vi.unstubAllEnvs();
    expect(toPublicLoomUrl("https://a.workers.dev/s/abc")).toBe(`${PUBLIC_LOOM_ORIGIN}/s/abc`);
  });

  it("detects a local browser page but not the Capacitor shell", () => {
    vi.stubGlobal("window", { location: { hostname: "localhost" } });
    expect(toPublicLoomUrl("http://localhost:8787/s/abc")).toBe("http://localhost:8787/s/abc");
    vi.stubGlobal("window", {
      location: { hostname: "localhost" },
      Capacitor: { isNativePlatform: () => true },
    });
    expect(toPublicLoomUrl("https://localhost/s/abc")).toBe(`${PUBLIC_LOOM_ORIGIN}/s/abc`);
  });

  it("isProductionWorkerOrigin", () => {
    expect(isProductionWorkerOrigin(undefined)).toBe(true);
    expect(isProductionWorkerOrigin("https://loom.ibm.io")).toBe(true);
    expect(isProductionWorkerOrigin("https://loom-dev.x.workers.dev")).toBe(false);
    expect(isProductionWorkerOrigin("http://localhost:8787")).toBe(false);
  });
});
