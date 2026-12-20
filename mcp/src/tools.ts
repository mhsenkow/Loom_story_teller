// =================================================================
// Loom MCP — tool handlers (pure; no Worker or HTML imports so Vitest can load them)
// =================================================================

import {
  recommend,
  createChartRec,
  CHART_KIND_OPTIONS,
  chartKindDataSupport,
  getRecommendationReason,
  type ChartKind,
} from "../../src/lib/recs/mcpEntry";
import type { QueryResult } from "../../src/lib/queryTypes";
import { chartSpecParity } from "../../src/lib/chartSpecParity";
import { profilePayloadSafe, type ProfileResult } from "./profile";

export const LOOM_URL = "https://loom.ibm.io/";

/** Every chart kind build_chart accepts — published as the `kind` enum in the input schema. */
export const CHART_KIND_VALUES = CHART_KIND_OPTIONS.map((o) => o.value) as [ChartKind, ...ChartKind[]];

/** Rows inlined into a build_chart spec's `data.values`. */
const SPEC_DATA_ROWS = 100;

function escXml(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Build a stateful `https://loom.ibm.io/#chart=...` URL without importing DOM/store modules. */
export function buildStatefulChartUrl(opts: {
  src: string;
  kind: ChartKind;
  xField: string;
  yField?: string | null;
  colorField?: string | null;
  sizeField?: string | null;
  title?: string;
}): string {
  const payload = {
    v: 1,
    src: opts.src,
    chart: {
      kind: opts.kind,
      xField: opts.xField,
      ...(opts.yField ? { yField: opts.yField } : {}),
      ...(opts.colorField ? { colorField: opts.colorField } : {}),
      ...(opts.sizeField ? { sizeField: opts.sizeField } : {}),
      ...(opts.title ? { title: opts.title.slice(0, 120) } : {}),
    },
  };
  return `${LOOM_URL}#chart=${toBase64Url(JSON.stringify(payload))}`;
}

/** Render a compact standalone XML-safe SVG preview for non-browser MCP clients. */
export function renderCompactSvgPreview(
  rec: { kind: ChartKind; title: string; xField: string; yField?: string | null },
  profile: ProfileResult,
): string {
  const w = 640;
  const h = 360;
  const padL = 52;
  const padR = 24;
  const padT = 56;
  const padB = 46;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const rows = profile.sampleRows.slice(0, 40);
  const xi = profile.columnNames.indexOf(rec.xField);
  const yi = rec.yField ? profile.columnNames.indexOf(rec.yField) : -1;
  const title = escXml(rec.title.slice(0, 64));

  const numericY = (r: unknown[]) => {
    const v = yi >= 0 ? Number(r[yi]) : NaN;
    return Number.isFinite(v) ? v : NaN;
  };
  const header =
    `<rect width="${w}" height="${h}" rx="12" fill="#0f172a"/>` +
    `<text x="24" y="34" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="16" font-weight="600">${title}</text>`;

  if (xi >= 0 && yi >= 0 && (rec.kind === "bar" || rec.kind === "histogram" || rec.kind === "lollipop")) {
    const items = rows
      .map((r) => ({ label: String(r[xi] ?? "").slice(0, 12), val: numericY(r) }))
      .filter((d) => Number.isFinite(d.val))
      .slice(0, 12);
    if (items.length) {
      const maxV = Math.max(...items.map((d) => Math.abs(d.val)), 1);
      const bw = plotW / items.length;
      const bars = items
        .map((d, i) => {
          const bh = Math.max(2, (Math.abs(d.val) / maxV) * plotH);
          const x = padL + i * bw + 4;
          const y = padT + plotH - bh;
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(4, bw - 8).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="#6366f1"/>` +
            `<text x="${(x + Math.max(4, bw - 8) / 2).toFixed(1)}" y="${h - 22}" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="10">${escXml(d.label)}</text>`;
        })
        .join("");
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${header}${bars}</svg>`;
    }
  }

  if (xi >= 0 && yi >= 0 && (rec.kind === "line" || rec.kind === "area")) {
    const vals = rows.map((r) => numericY(r)).filter((v) => Number.isFinite(v));
    if (vals.length >= 2) {
      const minV = Math.min(...vals);
      const maxV = Math.max(...vals);
      const span = Math.max(maxV - minV, 1e-6);
      const pts = vals
        .map((v, i) => {
          const px = padL + (i / (vals.length - 1)) * plotW;
          const py = padT + plotH - ((v - minV) / span) * plotH;
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(" ");
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${header}<polyline fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linejoin="round" points="${pts}"/></svg>`;
    }
  }

  if (xi >= 0 && yi >= 0 && (rec.kind === "scatter" || rec.kind === "bubble")) {
    const ptsRaw = rows
      .map((r) => ({ x: Number(r[xi]), y: numericY(r) }))
      .filter((d) => Number.isFinite(d.x) && Number.isFinite(d.y));
    if (ptsRaw.length >= 1) {
      const minX = Math.min(...ptsRaw.map((d) => d.x));
      const maxX = Math.max(...ptsRaw.map((d) => d.x));
      const minY = Math.min(...ptsRaw.map((d) => d.y));
      const maxY = Math.max(...ptsRaw.map((d) => d.y));
      const sx = Math.max(maxX - minX, 1e-6);
      const sy = Math.max(maxY - minY, 1e-6);
      const circles = ptsRaw
        .map((d) => {
          const cx = padL + ((d.x - minX) / sx) * plotW;
          const cy = padT + plotH - ((d.y - minY) / sy) * plotH;
          return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="#38bdf8" fill-opacity="0.8"/>`;
        })
        .join("");
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${header}${circles}</svg>`;
    }
  }

  const meta = escXml(`${rec.kind} · ${rec.xField}${rec.yField ? ` vs ${rec.yField}` : ""} · ${profile.rowCount} rows`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${header}<rect x="24" y="64" width="${w - 48}" height="${h - 96}" rx="10" fill="#1e293b" stroke="#334155"/><text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="14">${meta}</text></svg>`;
}

export interface DataInput {
  csv?: string;
  json?: string;
  columns?: { name: string; data_type?: string; distinct_count?: number }[];
}

export function resolveProfile(args: DataInput): ProfileResult {
  const r = profilePayloadSafe({
    csv: args.csv,
    json: args.json,
    columns: args.columns,
  });
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.result;
}

export function profileToolError(message: string, structuredContent?: Record<string, unknown>) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
    ...(structuredContent ? { structuredContent } : {}),
  };
}

function toQueryResult(profile: ProfileResult): QueryResult | null {
  if (!profile.sampleRows.length) return null;
  return {
    columns: profile.columnNames,
    types: profile.columns.map((c) => c.data_type),
    rows: profile.sampleRows,
    total_rows: profile.rowCount,
  };
}

/** Recommendation summary without the Loom-internal spec (the widget and model only need encodings). */
export function slimRec(r: {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  score: number;
  xField: string;
  yField: string | null;
  colorField: string | null;
  sizeField?: string | null;
}) {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    subtitle: r.subtitle,
    score: r.score,
    xField: r.xField,
    yField: r.yField,
    colorField: r.colorField,
    sizeField: r.sizeField ?? null,
    reason: getRecommendationReason(r as Parameters<typeof getRecommendationReason>[0]),
  };
}

/** Exact column name, else a unique case-insensitive match, else undefined. */
function resolveField(names: string[], field: string): string | undefined {
  if (names.includes(field)) return field;
  const lower = field.toLowerCase();
  const hits = names.filter((n) => n.toLowerCase() === lower);
  return hits.length === 1 ? hits[0] : undefined;
}

/** Spec plus inline sample rows, so a client can render it without Loom. */
function standaloneSpec(spec: object, profile: ProfileResult) {
  // Schema-only input has no rows to inline, so the spec can't render on its own.
  if (Object.keys(spec).length === 0 || !profile.sampleRows.length) return { spec, renderable: false };
  // fromEntries defines own keys, so a column named "__proto__" stays a data field.
  const values = profile.sampleRows
    .slice(0, SPEC_DATA_ROWS)
    .map((row) => Object.fromEntries(profile.columnNames.map((name, i) => [name, row[i] ?? null])));
  return { spec: { ...spec, data: { values } }, renderable: true };
}

export function recommendChartsResult(
  args: DataInput & { fileName?: string; limit?: number },
  widgetUri: string,
) {
  let profile;
  try {
    profile = resolveProfile(args);
  } catch (e) {
    return profileToolError(e instanceof Error ? e.message : "Invalid input");
  }
  if (profile.columns.length === 0) {
    return {
      content: [{ type: "text" as const, text: "No columns found — paste CSV with a header row." }],
      structuredContent: { recommendations: [], loomUrl: LOOM_URL },
      _meta: { ui: { resourceUri: widgetUri } },
    };
  }
  const data = toQueryResult(profile);
  const name = args.fileName ?? "data.csv";
  const recs = recommend(profile.columns, data, name)
    .slice(0, args.limit ?? 6)
    .map(slimRec);
  const lines = recs
    .map((r, i) => `${i + 1}. [${r.kind}] ${r.title} — ${r.reason}`)
    .join("\n");
  const structured = {
    recommendations: recs,
    fileName: name,
    rowCount: profile.rowCount,
    columnCount: profile.columns.length,
    truncated: profile.truncated,
    loomUrl: LOOM_URL,
  };
  return {
    content: [
      {
        type: "text" as const,
        text:
          `Top ${recs.length} Loom chart ideas for “${name}”` +
          (profile.truncated ? " (sample truncated)" : "") +
          `:\n${lines}\n\nCall build_chart with a kind and fields for a Vega-Lite spec. Open full Loom: ${LOOM_URL}`,
      },
    ],
    structuredContent: structured,
    _meta: { ui: { resourceUri: widgetUri } },
  };
}

export function buildChartResult(
  args: DataInput & {
    kind: ChartKind;
    xField: string;
    yField?: string | null;
    colorField?: string | null;
    sizeField?: string | null;
    fileName?: string;
    sourceKind?: string;
  },
) {
  let profile;
  try {
    profile = resolveProfile(args);
  } catch (e) {
    return profileToolError(e instanceof Error ? e.message : "Invalid input");
  }
  const { kind } = args;
  // Unknown or misspelled columns would otherwise build a spec that points at nothing.
  const fields: Record<"xField" | "yField" | "colorField" | "sizeField", string | null | undefined> = {
    xField: args.xField,
    yField: args.yField,
    colorField: args.colorField,
    sizeField: args.sizeField,
  };
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const f = fields[key];
    if (f == null) continue;
    const resolved = resolveField(profile.columnNames, f);
    if (resolved === undefined) {
      return profileToolError(
        `Unknown field “${f}”. Columns: ${profile.columnNames.join(", ")}`,
        { ok: false, reason: `unknown field ${f}` },
      );
    }
    fields[key] = resolved;
  }
  const support = chartKindDataSupport(profile.columns, kind);
  if (!support.ok) {
    return profileToolError(`Cannot build ${kind}: ${support.reason}`, { ok: false, reason: support.reason });
  }
  const rec = createChartRec(
    kind,
    profile.columns,
    fields.xField!,
    fields.yField ?? null,
    fields.colorField ?? null,
    args.fileName?.replace(/\.\w+$/, "") ?? "data",
    // Omit the key when unset so bubble/dumbbell can auto-pick a size column.
    fields.sizeField === undefined ? {} : { sizeField: fields.sizeField },
  );
  if (!rec) {
    return profileToolError(`Could not build ${kind} with those fields.`, { ok: false });
  }
  const slim = slimRec(rec);
  const parity = chartSpecParity(kind);
  const specBlock = standaloneSpec(rec.spec, profile);
  const svg = renderCompactSvgPreview(rec, profile);
  const fileLabel = args.fileName || "data.csv";
  const loomUrl = buildStatefulChartUrl({
    src: args.sourceKind ? `stream://${args.sourceKind}` : `file:${fileLabel}`,
    kind: rec.kind,
    xField: rec.xField,
    yField: rec.yField,
    colorField: rec.colorField,
    sizeField: rec.sizeField,
    title: rec.title,
  });
  const parityNote =
    parity.portable === "native"
      ? ""
      : parity.limitation
        ? ` Portable: ${parity.portable} — ${parity.limitation}`
        : ` Portable: ${parity.portable}.`;
  return {
    content: [
      {
        type: "text" as const,
        text: `Built ${slim.kind}: ${slim.title}. ${slim.reason}${parityNote} Open in Loom: ${loomUrl}`,
      },
    ],
    structuredContent: {
      ok: true,
      loomUrl,
      chart: {
        ...slim,
        ...specBlock,
        svg,
        loomUrl,
        portable: parity.portable,
        limitation: parity.limitation,
      },
    },
  };
}
