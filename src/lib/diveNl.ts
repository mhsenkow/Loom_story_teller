// =================================================================
// Loom — Natural-language Dive query parser + AI translator (4.05)
// =================================================================
// Works offline on Web, iOS, Android, and Desktop via parseNaturalLanguageDive(),
// and upgrades to full LLM translation when an AI provider is configured.
// =================================================================

import type { DiveAgg, DiveColumnProfile, DiveFilter, DiveMetric, DiveOp, DiveQuery, DiveRange } from "./dive";
import { extractJsonObject, generateAiText, isAiConfigured } from "./aiProvider";
import type { ColumnInfo } from "./store";

const VALID_AGGS = new Set<DiveAgg>([
  "count", "distinct", "sum", "avg", "min", "max",
  "p5", "p25", "p50", "p75", "p90", "p95", "p99", "p999",
]);

const VALID_RANGES = new Set<DiveRange>(["all", "15m", "1h", "6h", "24h", "7d", "30d", "90d", "1y"]);

const VALID_OPS = new Set<DiveOp>([
  "=", "!=", "contains", "!contains", "~", "!~", "like", ">", ">=", "<", "<=", "is null", "not null",
]);

function normToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matchColumn(phrase: string, columns: DiveColumnProfile[]): DiveColumnProfile | null {
  const target = normToken(phrase);
  if (!target) return null;
  for (const c of columns) {
    if (normToken(c.name) === target) return c;
  }
  for (const c of columns) {
    const cn = normToken(c.name);
    if (cn.length >= 2 && (target.includes(cn) || cn.includes(target))) return c;
  }
  return null;
}

function mentionedColumns(question: string, columns: DiveColumnProfile[]): DiveColumnProfile[] {
  const q = ` ${normToken(question)} `;
  const found: { col: DiveColumnProfile; idx: number; len: number }[] = [];
  for (const col of columns) {
    const cn = normToken(col.name);
    if (!cn || cn.length < 2) continue;
    const idx = q.indexOf(` ${cn} `);
    if (idx >= 0) found.push({ col, idx, len: cn.length });
    else if (cn.length >= 4 && q.includes(cn)) found.push({ col, idx: q.indexOf(cn), len: cn.length });
  }
  // Prefer earlier matches, then longer names.
  found.sort((a, b) => a.idx - b.idx || b.len - a.len);
  const seen = new Set<string>();
  return found.filter((f) => {
    if (seen.has(f.col.name)) return false;
    seen.add(f.col.name);
    return true;
  }).map((f) => f.col);
}

function parseRange(q: string): DiveRange | undefined {
  if (/\b(last|past)\s+15\s*(m|min|minutes?)\b/i.test(q)) return "15m";
  if (/\b(last|past)\s+(1\s*)?(h|hr|hour)\b/i.test(q)) return "1h";
  if (/\b(last|past)\s+6\s*(h|hrs?|hours?)\b/i.test(q)) return "6h";
  if (/\b(last|past)\s+(24\s*(h|hrs?|hours?)|1\s*day|day)\b|\btoday\b|\byesterday\b/i.test(q)) return "24h";
  if (/\b(last|past)\s+(7\s*days?|week|1\s*week)\b/i.test(q)) return "7d";
  if (/\b(last|past)\s+(30\s*days?|month|1\s*month)\b/i.test(q)) return "30d";
  if (/\b(last|past)\s+(90\s*days?|quarter|3\s*months?)\b/i.test(q)) return "90d";
  if (/\b(last|past)\s+(year|1\s*year|12\s*months?)\b|\bthis\s+year\b/i.test(q)) return "1y";
  return undefined;
}

function parseAgg(q: string): DiveAgg | null {
  if (/\bp99\.?9\b/i.test(q)) return "p999";
  if (/\bp99\b/i.test(q)) return "p99";
  if (/\bp95\b/i.test(q)) return "p95";
  if (/\bp90\b/i.test(q)) return "p90";
  if (/\bp75\b/i.test(q)) return "p75";
  if (/\b(p50|median)\b/i.test(q)) return "p50";
  if (/\bp25\b/i.test(q)) return "p25";
  if (/\b(average|avg|mean)\b/i.test(q)) return "avg";
  if (/\b(sum|total)\b/i.test(q)) return "sum";
  if (/\b(max|maximum|highest|peak)\b/i.test(q)) return "max";
  if (/\b(min|minimum|lowest)\b/i.test(q)) return "min";
  if (/\b(distinct|unique)\b/i.test(q)) return "distinct";
  if (/\b(count|how many)\b/i.test(q)) return "count";
  return null;
}

/**
 * Deterministic offline natural-language parser for Dive.
 * Parses top-N limits, relative time windows, numeric & equality filters,
 * aggregate functions, metric column, and groupBy column.
 */
export function parseNaturalLanguageDive(
  question: string,
  columns: DiveColumnProfile[],
): Partial<DiveQuery> | null {
  const q = question.trim();
  if (!q || !columns.length) return null;

  const patch: Partial<DiveQuery> = {};
  const filters: DiveFilter[] = [];
  let matchedAnything = false;

  // Limit ("top 10", "first 25")
  const topMatch = q.match(/\b(?:top|first|bottom)\s+(\d{1,3})\b/i);
  if (topMatch) {
    patch.limit = Math.max(5, Math.min(250, Number(topMatch[1])));
    if (/\bbottom\b/i.test(topMatch[0])) patch.orderDir = "asc";
    else patch.orderDir = "desc";
    matchedAnything = true;
  }

  // Time window
  const range = parseRange(q);
  if (range) {
    patch.range = range;
    matchedAnything = true;
  }

  // Numeric comparisons: "<col> > 5", "<col> >= 100", "<col> < 20", "<col> <= 3.5"
  const cmpRe = /\b([a-zA-Z_][\w]*)\s*(>=|<=|!=|>|<|=)\s*(-?\d+(?:\.\d+)?)\b/g;
  for (const m of q.matchAll(cmpRe)) {
    const col = matchColumn(m[1]!, columns);
    const op = m[2]! as DiveOp;
    const val = m[3]!;
    if (col && VALID_OPS.has(op)) {
      filters.push({ column: col.name, op, values: [val] });
      matchedAnything = true;
    }
  }

  // Equality filter: "in <col> <value>" or "where <col> is <value>" or "<col> = <value>"
  const eqRe = /\b(?:where|with)\s+([a-zA-Z_][\w]{0,30})\s+(?:is|=|equals?)\s+["']?([a-zA-Z0-9._-]+)["']?/gi;
  for (const m of q.matchAll(eqRe)) {
    const col = matchColumn(m[1]!, columns);
    if (col && !filters.some((f) => f.column === col.name && f.values[0] === m[2])) {
      filters.push({ column: col.name, op: "=", values: [m[2]!] });
      matchedAnything = true;
    }
  }

  if (filters.length) patch.filters = filters;

  const mentioned = mentionedColumns(q, columns);
  const agg = parseAgg(q);

  // Explicit "by <col>" groupBy
  const byMatch = q.match(/\bby\s+([a-zA-Z_][\w\s]{0,30}?)(?:\s+(?:over|in|where|last|past|for|with|and|from)\b|$)/i);
  const groupColFromBy = byMatch ? matchColumn(byMatch[1]!, columns) : null;
  const catCols = mentioned.filter((c) => c.kind === "category");
  const numCols = mentioned.filter((c) => c.kind === "number");

  const filterColNames = new Set(filters.map((f) => f.column));

  if (groupColFromBy && groupColFromBy.kind !== "number") {
    patch.groupBy = [groupColFromBy.name];
    matchedAnything = true;
  } else if (catCols.length) {
    const candidate = catCols.find((c) => !filterColNames.has(c.name)) ?? catCols[0]!;
    patch.groupBy = [candidate.name];
    matchedAnything = true;
  }

  if (agg || numCols.length) {
    const chosenAgg: DiveAgg = agg ?? (numCols.length ? "avg" : "count");
    const metricCol =
      chosenAgg === "count"
        ? null
        : numCols.find((c) => !filterColNames.has(c.name))?.name ??
          numCols[0]?.name ??
          columns.find((c) => c.kind === "number")?.name ??
          null;
    const metric: DiveMetric =
      chosenAgg !== "count" && !metricCol
        ? { agg: "count", column: null }
        : { agg: chosenAgg, column: metricCol };
    patch.metrics = [metric];
    patch.orderBy = 0;
    matchedAnything = true;
  }

  if (/\b(time\s*series|over\s+time|trend|daily|weekly|hourly)\b/i.test(q)) {
    patch.view = "timeseries";
    matchedAnything = true;
  } else if (patch.groupBy?.length) {
    patch.view = "table";
  }

  return matchedAnything ? patch : null;
}

/**
 * Translate plain English into a validated partial DiveQuery.
 * Uses the configured AI provider when available, otherwise falls back cleanly
 * to the offline heuristic parser.
 */
export async function generateDiveFromAi(
  question: string,
  profiles: DiveColumnProfile[],
  columnStats?: ColumnInfo[],
  options?: { signal?: AbortSignal },
): Promise<{ patch: Partial<DiveQuery>; source: "ai" | "local" } | null> {
  const local = parseNaturalLanguageDive(question, profiles);
  if (!isAiConfigured()) {
    return local ? { patch: local, source: "local" } : null;
  }

  const colNames = new Set(profiles.map((p) => p.name));
  const schema = profiles
    .map((p) => {
      const stat = columnStats?.find((c) => c.name === p.name);
      return `  - "${p.name}" (${p.kind}${stat?.unit ? `, unit ${stat.unit}` : ""}${p.top.length ? `, e.g. ${p.top.slice(0, 3).join(", ")}` : ""})`;
    })
    .join("\n");

  const prompt = `Translate this question into a JSON Dive query patch using ONLY the listed columns.\nQuestion: "${question.trim()}"\nColumns:\n${schema}\n\nReturn ONLY JSON matching:\n{"range":"all|15m|1h|6h|24h|7d|30d|90d|1y","filters":[{"column":"<name>","op":"=|!=|contains|>|>=|<|<=","values":["<val>"]}],"groupBy":["<name>"],"metrics":[{"agg":"count|distinct|sum|avg|min|max|p50|p90|p95|p99","column":"<name or null>"}],"limit":10,"orderDir":"desc|asc","view":"table|timeseries|samples"}`;

  const res = await generateAiText(prompt, { json: true, temperature: 0.1, signal: options?.signal });
  if (!res.ok) return local ? { patch: local, source: "local" } : null;

  try {
    const raw = JSON.parse(extractJsonObject(res.text)) as Record<string, unknown>;
    const patch: Partial<DiveQuery> = {};
    if (typeof raw.range === "string" && VALID_RANGES.has(raw.range as DiveRange)) {
      patch.range = raw.range as DiveRange;
    }
    if (Array.isArray(raw.groupBy)) {
      const g = raw.groupBy.filter((x): x is string => typeof x === "string" && colNames.has(x)).slice(0, 3);
      if (g.length) patch.groupBy = g;
    }
    if (Array.isArray(raw.filters)) {
      const f: DiveFilter[] = [];
      for (const item of raw.filters.slice(0, 6)) {
        if (!item || typeof item !== "object") continue;
        const r = item as Record<string, unknown>;
        const col = typeof r.column === "string" && colNames.has(r.column) ? r.column : null;
        const op = typeof r.op === "string" && VALID_OPS.has(r.op as DiveOp) ? (r.op as DiveOp) : null;
        const values = Array.isArray(r.values) ? r.values.map(String).filter(Boolean).slice(0, 8) : [];
        if (col && op && (values.length || op === "is null" || op === "not null")) {
          f.push({ column: col, op, values });
        }
      }
      if (f.length) patch.filters = f;
    }
    if (Array.isArray(raw.metrics)) {
      const m: DiveMetric[] = [];
      for (const item of raw.metrics.slice(0, 4)) {
        if (!item || typeof item !== "object") continue;
        const r = item as Record<string, unknown>;
        const agg = typeof r.agg === "string" && VALID_AGGS.has(r.agg as DiveAgg) ? (r.agg as DiveAgg) : null;
        const column = typeof r.column === "string" && colNames.has(r.column) ? r.column : null;
        if (agg && (agg === "count" || column)) m.push({ agg, column: agg === "count" ? null : column });
      }
      if (m.length) {
        patch.metrics = m;
        patch.orderBy = 0;
      }
    }
    if (typeof raw.limit === "number" && Number.isFinite(raw.limit)) {
      patch.limit = Math.max(5, Math.min(250, Math.round(raw.limit)));
    }
    if (raw.orderDir === "asc" || raw.orderDir === "desc") {
      patch.orderDir = raw.orderDir;
    }
    if (raw.view === "table" || raw.view === "timeseries" || raw.view === "samples") {
      patch.view = raw.view;
    }
    if (Object.keys(patch).length > 0) return { patch, source: "ai" };
  } catch {
    /* fall back to local */
  }
  return local ? { patch: local, source: "local" } : null;
}
