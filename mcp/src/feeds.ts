// =================================================================
// Loom MCP — Live feeds, open data catalog search & signal discovery
// =================================================================

import {
  SOURCE_BY_KIND,
  SOURCE_DEFS,
  type SourceGeo,
  type SourceKind,
  type SourceTopic,
} from "../../src/lib/sourceRegistry";
import { parseSourceRows } from "../../src/lib/sourceParsers";
import { filterCatalog, matchesCatalogSearch, sourceCatalog } from "../../src/lib/sourceCatalog";
import { buildStatefulChartUrl, LOOM_URL, profileToolError } from "./tools";
import type { ChartKind } from "../../src/lib/recs/mcpEntry";

function scoreFeedSignal(
  kind: SourceKind,
  label: string,
  description: string,
  columns: string[],
  rows: (string | number | boolean | null)[][],
): { hook: string; blurb: string; score: number; preferKind?: ChartKind; preferField?: string } | null {
  if (!rows.length) return null;
  const numCol = (name: string) => {
    const ci = columns.indexOf(name);
    if (ci < 0) return [];
    return rows.map((r) => Number(r[ci])).filter((n) => Number.isFinite(n));
  };
  const maxOf = (name: string) => {
    const vals = numCol(name);
    return vals.length ? Math.max(...vals) : NaN;
  };
  if (kind === "usgs") {
    const mag = maxOf("magnitude");
    if (Number.isFinite(mag)) {
      const ci = columns.indexOf("place");
      const mi = columns.indexOf("magnitude");
      const topRow = rows.find((r) => Number(r[mi]) === mag);
      const place = ci >= 0 && topRow ? String(topRow[ci] ?? "") : "";
      return {
        hook: `Strongest recent earthquake: M${mag.toFixed(1)}${place ? ` · ${place}` : ""}`,
        blurb: `${rows.length} seismic events loaded from ${label}.`,
        score: mag >= 6 ? 95 : mag >= 5 ? 86 : 74,
        preferKind: "scatter",
        preferField: "magnitude",
      };
    }
  }
  if (kind === "debt") {
    const vals = numCol("total_debt");
    const latest = vals.length ? vals[vals.length - 1]! : NaN;
    if (Number.isFinite(latest)) {
      return {
        hook: `US national debt: $${(latest / 1e12).toFixed(2)} trillion`,
        blurb: `${rows.length} historical observations loaded.`,
        score: 84,
        preferKind: "line",
        preferField: "total_debt",
      };
    }
  }
  if (kind === "spaceweather") {
    const kp = maxOf("kp");
    if (Number.isFinite(kp)) {
      return {
        hook: kp >= 5 ? `Geomagnetic storm watch · peak Kp ${kp.toFixed(1)}` : `Quiet sun · peak Kp ${kp.toFixed(1)}`,
        blurb: description,
        score: kp >= 5 ? 92 : 70,
        preferKind: "line",
        preferField: "kp",
      };
    }
  }
  if (kind === "ukcarbon") {
    const vals = numCol("actual");
    const latest = vals.length ? vals[vals.length - 1]! : NaN;
    if (Number.isFinite(latest)) {
      return {
        hook: `UK grid carbon intensity: ${Math.round(latest)} gCO₂/kWh`,
        blurb: description,
        score: latest >= 200 ? 82 : 74,
        preferKind: "line",
        preferField: "actual",
      };
    }
  }
  if (kind === "fx") {
    const chgs = numCol("change_pct");
    if (chgs.length) {
      const biggest = chgs.reduce((best, v) => (Math.abs(v) > Math.abs(best) ? v : best), 0);
      return {
        hook: `Largest FX daily move: ${biggest > 0 ? "+" : ""}${biggest.toFixed(2)}%`,
        blurb: description,
        score: Math.abs(biggest) >= 2 ? 85 : 72,
        preferKind: "line",
        preferField: "rate",
      };
    }
  }
  return {
    hook: `${label}: ${rows.length} live observations`,
    blurb: description,
    score: 65,
  };
}

export type FeedFetcher = (url: string) => Promise<Response>;

const DEFAULT_SIGNAL_FEEDS: SourceKind[] = [
  "usgs",
  "debt",
  "spaceweather",
  "ukcarbon",
  "fx",
  "climate",
  "eonet",
  "nws",
];

function defaultChartKindForDef(kind: SourceKind): { chartKind: ChartKind; xField: string; yField: string | null } {
  const def = SOURCE_BY_KIND[kind];
  const xField = def.columns[0] ?? "x";
  const numericIdx = def.types.findIndex((t) => /INT|FLOAT|DOUBLE|DECIMAL|REAL|NUM/i.test(t));
  const yField = numericIdx >= 0 ? (def.columns[numericIdx] ?? null) : null;
  const chartKind: ChartKind = /date|time|ts|month|year/i.test(xField) ? "line" : "bar";
  return { chartKind, xField, yField };
}

export function listLiveFeedsResult(args: {
  topic?: SourceTopic;
  geo?: SourceGeo;
  query?: string;
  limit?: number;
}) {
  const limit = Math.max(1, Math.min(100, args.limit ?? 64));
  const matches = SOURCE_DEFS.filter((d) => {
    if (args.topic && !d.topics.includes(args.topic)) return false;
    if (args.geo && d.geo !== args.geo) return false;
    if (args.query?.trim()) {
      const hay = [d.kind, d.label, d.description, d.topics.join(" "), d.columns.join(" ")].join(" ");
      if (!matchesCatalogSearch(hay, args.query)) return false;
    }
    return true;
  }).slice(0, limit);

  const feeds = matches.map((d) => ({
    kind: d.kind,
    label: d.label,
    description: d.description,
    topics: d.topics,
    geo: d.geo,
    columns: d.columns,
    loomUrl: `${LOOM_URL}?source=${encodeURIComponent(d.kind)}`,
  }));

  return {
    content: [
      {
        type: "text" as const,
        text: feeds.length
          ? `${feeds.length} live feeds: ${feeds.slice(0, 12).map((f) => `${f.kind} (${f.label})`).join(", ")}${feeds.length > 12 ? ", …" : ""}`
          : "No live feeds matched those filters.",
      },
    ],
    structuredContent: { count: feeds.length, feeds },
  };
}

export async function queryLiveFeedResult(
  args: {
    kind: string;
    filterColumn?: string;
    filterValue?: string;
    sortColumn?: string;
    sortDir?: "asc" | "desc";
    limit?: number;
  },
  fetcher: FeedFetcher = fetch,
) {
  const def = SOURCE_BY_KIND[args.kind as SourceKind];
  if (!def) {
    return profileToolError(`Unknown live feed "${args.kind}". Call list_live_feeds to see valid kinds.`);
  }
  const kind = def.kind;
  const limit = Math.max(1, Math.min(200, args.limit ?? 25));
  let body: unknown;
  try {
    const res = await fetcher(`${LOOM_URL}api/source/${encodeURIComponent(kind)}`);
    if (!res.ok) return profileToolError(`Feed "${kind}" returned HTTP ${res.status}.`);
    body = await res.json();
  } catch (e) {
    return profileToolError(`Failed to fetch feed "${kind}": ${e instanceof Error ? e.message : String(e)}`);
  }

  let rows = parseSourceRows(kind, body);
  if (args.filterColumn && args.filterValue != null && args.filterValue !== "") {
    const ci = def.columns.indexOf(args.filterColumn);
    if (ci < 0) {
      return profileToolError(`Unknown column "${args.filterColumn}". Columns: ${def.columns.join(", ")}`);
    }
    const needle = args.filterValue.toLowerCase();
    rows = rows.filter((r) => String(r[ci] ?? "").toLowerCase().includes(needle));
  }
  if (args.sortColumn) {
    const si = def.columns.indexOf(args.sortColumn);
    if (si >= 0) {
      const dir = args.sortDir === "asc" ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const av = a[si];
        const bv = b[si];
        const an = Number(av);
        const bn = Number(bv);
        if (Number.isFinite(an) && Number.isFinite(bn)) return (an - bn) * dir;
        return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
      });
    }
  }

  const totalRows = rows.length;
  const sliced = rows.slice(0, limit);
  const defaults = defaultChartKindForDef(kind);
  const loomUrl = buildStatefulChartUrl({
    src: `stream://${kind}`,
    kind: defaults.chartKind,
    xField: defaults.xField,
    yField: defaults.yField,
    title: def.label,
  });

  return {
    content: [
      {
        type: "text" as const,
        text: `${def.label} (${kind}): ${sliced.length} of ${totalRows} rows. Columns: ${def.columns.join(", ")}. Open in Loom: ${loomUrl}`,
      },
    ],
    structuredContent: {
      kind,
      label: def.label,
      description: def.description,
      columns: def.columns,
      totalRows,
      rows: sliced,
      loomUrl,
    },
  };
}

export function searchOpenDataResult(args: {
  query?: string;
  topic?: SourceTopic;
  limit?: number;
}) {
  const limit = Math.max(1, Math.min(50, args.limit ?? 15));
  const items = filterCatalog(sourceCatalog(), {
    query: args.query,
    topics: args.topic ? [args.topic] : undefined,
  }).slice(0, limit);

  const results = items.map((e) => ({
    ref: e.ref,
    type: e.type,
    label: e.label,
    description: e.description,
    topics: e.topics,
    geo: e.geo,
    freshness: e.freshness,
    attribution: e.attribution,
    loomUrl:
      e.type === "feed"
        ? `${LOOM_URL}?source=${encodeURIComponent(e.ref.replace(/^feed:/, ""))}`
        : e.url
          ? `${LOOM_URL}?csv=${encodeURIComponent(e.url)}`
          : LOOM_URL,
  }));

  return {
    content: [
      {
        type: "text" as const,
        text: results.length
          ? `Found ${results.length} datasets: ${results.slice(0, 8).map((r) => `${r.label} (${r.type})`).join(", ")}.`
          : "No open datasets matched that query.",
      },
    ],
    structuredContent: { count: results.length, results },
  };
}

export async function whatsInterestingResult(
  args: { topic?: SourceTopic; limit?: number },
  fetcher: FeedFetcher = fetch,
) {
  const limit = Math.max(1, Math.min(10, args.limit ?? 5));
  const kinds = DEFAULT_SIGNAL_FEEDS.filter((k) => {
    const def = SOURCE_BY_KIND[k];
    return !args.topic || def.topics.includes(args.topic);
  });

  const findings: {
    kind: SourceKind;
    label: string;
    hook: string;
    blurb: string;
    score: number;
    category: string;
    loomUrl: string;
  }[] = [];

  await Promise.all(
    kinds.map(async (kind) => {
      const def = SOURCE_BY_KIND[kind];
      try {
        const res = await fetcher(`${LOOM_URL}api/source/${encodeURIComponent(kind)}`);
        if (!res.ok) return;
        const body = await res.json();
        const rows = parseSourceRows(kind, body);
        if (!rows.length) return;
        const defaults = defaultChartKindForDef(kind);
        const sig = scoreFeedSignal(
          kind,
          def.label,
          def.description,
          def.columns,
          rows as (string | number | boolean | null)[][],
        );
        if (!sig) return;
        findings.push({
          kind,
          label: def.label,
          hook: sig.hook,
          blurb: sig.blurb,
          score: sig.score,
          category: def.topics[0] ?? "Data",
          loomUrl: buildStatefulChartUrl({
            src: `stream://${kind}`,
            kind: sig.preferKind ?? defaults.chartKind,
            xField: defaults.xField,
            yField: sig.preferField ?? defaults.yField,
            title: sig.hook,
          }),
        });
      } catch {
        /* skip unhealthy feed cleanly */
      }
    }),
  );

  findings.sort((a, b) => b.score - a.score);
  const top = findings.slice(0, limit);

  return {
    content: [
      {
        type: "text" as const,
        text: top.length
          ? top.map((f, i) => `${i + 1}. ${f.hook} (${f.label}) — ${f.loomUrl}`).join("\n")
          : "No live signals available right now.",
      },
    ],
    structuredContent: { count: top.length, findings: top },
  };
}
