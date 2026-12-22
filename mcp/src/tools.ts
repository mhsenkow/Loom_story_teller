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

const SVG_PALETTE = ["#6366f1", "#38bdf8", "#34d399", "#f59e0b", "#fb7185", "#a78bfa", "#22d3ee", "#fb923c", "#94a3b8", "#e879f9"];

function fmtShort(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** Render a compact standalone XML-safe SVG preview for non-browser MCP clients. */
export function renderCompactSvgPreview(
  rec: { kind: ChartKind | "donut"; title: string; xField: string; yField?: string | null; colorField?: string | null },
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
  const rows = profile.sampleRows.slice(0, 60);
  const xi = profile.columnNames.indexOf(rec.xField);
  const yi = rec.yField ? profile.columnNames.indexOf(rec.yField) : -1;
  const ci = rec.colorField ? profile.columnNames.indexOf(rec.colorField) : -1;
  const title = escXml(rec.title.slice(0, 64));

  const numericY = (r: unknown[]) => {
    const v = yi >= 0 ? Number(r[yi]) : NaN;
    return Number.isFinite(v) ? v : NaN;
  };
  const aggregateByX = (cap = 12): { label: string; val: number }[] => {
    if (xi < 0) return [];
    const map = new Map<string, number>();
    for (const r of rows) {
      const k = String(r[xi] ?? "").trim();
      if (!k) continue;
      const v = yi >= 0 ? numericY(r) : 1;
      if (!Number.isFinite(v)) continue;
      map.set(k, (map.get(k) ?? 0) + v);
    }
    const items = [...map.entries()].map(([label, val]) => ({ label: label.slice(0, 14), val }));
    items.sort((a, b) => Math.abs(b.val) - Math.abs(a.val));
    if (items.length <= cap) return items;
    const head = items.slice(0, cap - 1);
    const other = items.slice(cap - 1).reduce((s, d) => s + d.val, 0);
    return [...head, { label: "Other", val: other }];
  };

  const wrap = (inner: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${header}${inner}</svg>`;
  const header =
    `<rect width="${w}" height="${h}" rx="12" fill="#0f172a"/>` +
    `<text x="24" y="34" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="16" font-weight="600">${title}</text>`;

  if (xi >= 0 && yi >= 0 && (rec.kind === "bar" || rec.kind === "histogram")) {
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
          return (
            `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(4, bw - 8).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="#6366f1"/>` +
            `<text x="${(x + Math.max(4, bw - 8) / 2).toFixed(1)}" y="${h - 22}" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="10">${escXml(d.label)}</text>`
          );
        })
        .join("");
      return wrap(bars);
    }
  }

  if (xi >= 0 && yi >= 0 && rec.kind === "lollipop") {
    const items = aggregateByX(12);
    if (items.length) {
      const maxV = Math.max(...items.map((d) => Math.abs(d.val)), 1);
      const bw = plotW / items.length;
      const baseY = padT + plotH;
      const stems = items
        .map((d, i) => {
          const bh = Math.max(4, (Math.abs(d.val) / maxV) * (plotH - 12));
          const cx = padL + i * bw + bw / 2;
          const cy = baseY - bh;
          return (
            `<line x1="${cx.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#6366f1" stroke-width="2.5" stroke-linecap="round"/>` +
            `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="#38bdf8" stroke="#0f172a" stroke-width="1.5"/>` +
            `<text x="${cx.toFixed(1)}" y="${(cy - 10).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="9">${escXml(fmtShort(d.val))}</text>` +
            `<text x="${cx.toFixed(1)}" y="${h - 22}" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="10">${escXml(d.label.slice(0, 10))}</text>`
          );
        })
        .join("");
      return wrap(`<line x1="${padL}" y1="${baseY}" x2="${padL + plotW}" y2="${baseY}" stroke="#334155" stroke-width="1"/>${stems}`);
    }
  }

  if (xi >= 0 && (rec.kind === "pie" || rec.kind === "donut")) {
    const items = aggregateByX(8).map((d) => ({ ...d, val: Math.abs(d.val) })).filter((d) => d.val > 0);
    const total = items.reduce((s, d) => s + d.val, 0);
    if (items.length && total > 0) {
      const cx = 210;
      const cy = 200;
      const r = 112;
      const innerR = rec.kind === "donut" ? 58 : 0;
      let angle = -Math.PI / 2;
      const shapes = items.map((d, i) => {
        const frac = d.val / total;
        const sweep = frac * Math.PI * 2;
        const color = SVG_PALETTE[i % SVG_PALETTE.length]!;
        if (items.length === 1 || sweep >= Math.PI * 2 - 1e-4) {
          angle += sweep;
          return innerR > 0
            ? `<circle cx="${cx}" cy="${cy}" r="${((r + innerR) / 2).toFixed(1)}" fill="none" stroke="${color}" stroke-width="${(r - innerR).toFixed(1)}"/>`
            : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;
        }
        const a0 = angle;
        const a1 = angle + sweep;
        angle = a1;
        const large = sweep > Math.PI ? 1 : 0;
        const x0 = cx + r * Math.cos(a0);
        const y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1);
        const y1 = cy + r * Math.sin(a1);
        if (innerR > 0) {
          const ix0 = cx + innerR * Math.cos(a1);
          const iy0 = cy + innerR * Math.sin(a1);
          const ix1 = cx + innerR * Math.cos(a0);
          const iy1 = cy + innerR * Math.sin(a0);
          return `<path d="M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} L ${ix0.toFixed(1)} ${iy0.toFixed(1)} A ${innerR} ${innerR} 0 ${large} 0 ${ix1.toFixed(1)} ${iy1.toFixed(1)} Z" fill="${color}" stroke="#0f172a" stroke-width="1.5"/>`;
        }
        return `<path d="M ${cx} ${cy} L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z" fill="${color}" stroke="#0f172a" stroke-width="1.5"/>`;
      });
      const legend = items
        .map((d, i) => {
          const ly = 96 + i * 26;
          const pct = `${Math.round((d.val / total) * 100)}%`;
          return (
            `<rect x="366" y="${ly}" width="12" height="12" rx="3" fill="${SVG_PALETTE[i % SVG_PALETTE.length]}"/>` +
            `<text x="386" y="${ly + 10}" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="11">${escXml(d.label.slice(0, 18))}</text>` +
            `<text x="608" y="${ly + 10}" text-anchor="end" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="11">${escXml(pct)}</text>`
          );
        })
        .join("");
      const center = innerR > 0
        ? `<text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="14" font-weight="600">${escXml(fmtShort(total))}</text>`
        : "";
      return wrap(`${shapes.join("")}${center}${legend}`);
    }
  }

  if (xi >= 0 && yi >= 0 && rec.kind === "waterfall") {
    const raw = rows
      .map((r) => ({ label: String(r[xi] ?? "").slice(0, 10), val: numericY(r) }))
      .filter((d) => Number.isFinite(d.val))
      .slice(0, 10);
    if (raw.length) {
      let cum = 0;
      const steps = raw.map((d) => {
        const start = cum;
        cum += d.val;
        return { ...d, start, end: cum, isTotal: false };
      });
      steps.push({ label: "Total", val: cum, start: 0, end: cum, isTotal: true });
      const lo = Math.min(0, ...steps.map((s) => Math.min(s.start, s.end)));
      const hi = Math.max(0, ...steps.map((s) => Math.max(s.start, s.end)));
      const span = Math.max(hi - lo, 1e-6);
      const yOf = (v: number) => padT + plotH - ((v - lo) / span) * plotH;
      const bw = plotW / steps.length;
      const zeroY = yOf(0);
      const bars = steps
        .map((s, i) => {
          const y0 = yOf(Math.max(s.start, s.end));
          const y1 = yOf(Math.min(s.start, s.end));
          const bh = Math.max(2, y1 - y0);
          const x = padL + i * bw + 4;
          const rw = Math.max(6, bw - 8);
          const fill = s.isTotal ? "#6366f1" : s.val >= 0 ? "#34d399" : "#fb7185";
          const conn =
            i < steps.length - 1
              ? `<line x1="${(x + rw).toFixed(1)}" y1="${yOf(s.end).toFixed(1)}" x2="${(x + bw).toFixed(1)}" y2="${yOf(s.end).toFixed(1)}" stroke="#475569" stroke-dasharray="3 2" stroke-width="1"/>`
              : "";
          return (
            `<rect x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${rw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${fill}"/>` +
            conn +
            `<text x="${(x + rw / 2).toFixed(1)}" y="${h - 22}" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="9">${escXml(s.label)}</text>`
          );
        })
        .join("");
      return wrap(`<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${padL + plotW}" y2="${zeroY.toFixed(1)}" stroke="#475569" stroke-width="1"/>${bars}`);
    }
  }

  if (xi >= 0 && (yi >= 0 || ci >= 0) && rec.kind === "heatmap") {
    const rowIdx = yi >= 0 ? yi : ci;
    const valIdx = yi >= 0 && ci >= 0 ? ci : -1;
    const xs = [...new Set(rows.map((r) => String(r[xi] ?? "")).filter(Boolean))].slice(0, 8);
    const ys = [...new Set(rows.map((r) => String(r[rowIdx] ?? "")).filter(Boolean))].slice(0, 6);
    if (xs.length && ys.length) {
      const grid = new Map<string, number>();
      for (const r of rows) {
        const kx = String(r[xi] ?? "");
        const ky = String(r[rowIdx] ?? "");
        if (!xs.includes(kx) || !ys.includes(ky)) continue;
        const v = valIdx >= 0 ? Number(r[valIdx]) : 1;
        if (!Number.isFinite(v)) continue;
        const key = `${kx}\0${ky}`;
        grid.set(key, (grid.get(key) ?? 0) + v);
      }
      const vals = [...grid.values()];
      const minV = vals.length ? Math.min(...vals) : 0;
      const maxV = vals.length ? Math.max(...vals) : 1;
      const span = Math.max(maxV - minV, 1e-6);
      const cw = plotW / xs.length;
      const ch = plotH / ys.length;
      const cells: string[] = [];
      ys.forEach((yk, r) => {
        xs.forEach((xk, c) => {
          const v = grid.get(`${xk}\0${yk}`) ?? 0;
          const t = vals.length ? Math.max(0.08, Math.min(1, (v - minV) / span)) : 0.08;
          cells.push(
            `<rect x="${(padL + c * cw + 1.5).toFixed(1)}" y="${(padT + r * ch + 1.5).toFixed(1)}" width="${Math.max(2, cw - 3).toFixed(1)}" height="${Math.max(2, ch - 3).toFixed(1)}" rx="3" fill="#38bdf8" fill-opacity="${t.toFixed(2)}"/>`,
          );
        });
        cells.push(
          `<text x="${(padL - 6).toFixed(1)}" y="${(padT + r * ch + ch / 2 + 3.5).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="9">${escXml(yk.slice(0, 8))}</text>`,
        );
      });
      xs.forEach((xk, c) => {
        cells.push(
          `<text x="${(padL + c * cw + cw / 2).toFixed(1)}" y="${h - 22}" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="9">${escXml(xk.slice(0, 8))}</text>`,
        );
      });
      return wrap(cells.join(""));
    }
  }

  if (xi >= 0 && rec.kind === "treemap") {
    const items = aggregateByX(10).map((d) => ({ ...d, val: Math.abs(d.val) })).filter((d) => d.val > 0);
    const total = items.reduce((s, d) => s + d.val, 0);
    if (items.length && total > 0) {
      // Binary strip-partition layout inside plotW × plotH
      let x = padL;
      let y = padT;
      let rw = plotW;
      let rh = plotH;
      let rem = total;
      const tiles = items
        .map((d, i) => {
          const frac = rem > 0 ? d.val / rem : 0;
          rem -= d.val;
          const horiz = rw >= rh;
          const tw = horiz ? Math.max(2, rw * frac) : rw;
          const th = horiz ? rh : Math.max(2, rh * frac);
          const color = SVG_PALETTE[i % SVG_PALETTE.length]!;
          const label =
            tw > 46 && th > 26
              ? `<text x="${(x + 8).toFixed(1)}" y="${(y + 18).toFixed(1)}" fill="#0f172a" font-family="system-ui,sans-serif" font-size="11" font-weight="600">${escXml(d.label.slice(0, 12))}</text>` +
                (th > 38 ? `<text x="${(x + 8).toFixed(1)}" y="${(y + 32).toFixed(1)}" fill="#1e293b" font-family="system-ui,sans-serif" font-size="10">${escXml(fmtShort(d.val))}</text>` : "")
              : "";
          const out = `<rect x="${(x + 1).toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${Math.max(1, tw - 2).toFixed(1)}" height="${Math.max(1, th - 2).toFixed(1)}" rx="4" fill="${color}"/>${label}`;
          if (horiz) {
            x += tw;
            rw = Math.max(0, rw - tw);
          } else {
            y += th;
            rh = Math.max(0, rh - th);
          }
          return out;
        })
        .join("");
      return wrap(tiles);
    }
  }

  if (xi >= 0 && rec.kind === "funnel") {
    const items = rows
      .map((r) => ({ label: String(r[xi] ?? "").slice(0, 16), val: yi >= 0 ? Math.abs(numericY(r)) : 1 }))
      .filter((d) => d.label && Number.isFinite(d.val) && d.val >= 0)
      .slice(0, 8);
    if (items.length) {
      const maxV = Math.max(...items.map((d) => d.val), 1);
      const midX = padL + plotW / 2;
      const sh = plotH / items.length;
      const stages = items
        .map((d, i) => {
          const w0 = Math.max(24, (d.val / maxV) * (plotW * 0.85));
          const nextV = i < items.length - 1 ? items[i + 1]!.val : d.val * 0.72;
          const w1 = Math.max(20, (nextV / maxV) * (plotW * 0.85));
          const y0 = padT + i * sh + 2;
          const y1 = padT + (i + 1) * sh - 2;
          const pts = `${(midX - w0 / 2).toFixed(1)},${y0.toFixed(1)} ${(midX + w0 / 2).toFixed(1)},${y0.toFixed(1)} ${(midX + w1 / 2).toFixed(1)},${y1.toFixed(1)} ${(midX - w1 / 2).toFixed(1)},${y1.toFixed(1)}`;
          const color = SVG_PALETTE[i % SVG_PALETTE.length]!;
          return (
            `<polygon points="${pts}" fill="${color}" fill-opacity="0.9"/>` +
            `<text x="${midX.toFixed(1)}" y="${((y0 + y1) / 2 + 4).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-family="system-ui,sans-serif" font-size="11" font-weight="600">${escXml(`${d.label} (${fmtShort(d.val)})`)}</text>`
          );
        })
        .join("");
      return wrap(stages);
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
      const areaFill =
        rec.kind === "area"
          ? `<polygon fill="#38bdf8" fill-opacity="0.2" points="${padL},${padT + plotH} ${pts} ${padL + plotW},${padT + plotH}"/>`
          : "";
      return wrap(`${areaFill}<polyline fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linejoin="round" points="${pts}"/>`);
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
      return wrap(circles);
    }
  }

  const meta = escXml(`${rec.kind} · ${rec.xField}${rec.yField ? ` vs ${rec.yField}` : ""} · ${profile.rowCount} rows`);
  return wrap(`<rect x="24" y="64" width="${w - 48}" height="${h - 96}" rx="10" fill="#1e293b" stroke="#334155"/><text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="14">${meta}</text>`);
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
