// =================================================================
// Loom — AI Derived-Column (`diveExpr`) & Join-Key Suggester (4.09)
// =================================================================
// Generates DuckDB-style derived column expressions verified through
// `compileDiveExpr()`, and ranks candidate join key pairs across two
// tables with human-readable rationale.
// =================================================================

import { compileDiveExpr } from "./diveExpr";
import { extractJsonObject, generateAiText, isAiConfigured } from "./aiProvider";

function quoteCol(name: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matchMentionedColumns(description: string, columns: readonly string[]): string[] {
  const q = ` ${norm(description)} `;
  const hits: { col: string; idx: number; len: number }[] = [];
  for (const col of columns) {
    const cn = norm(col);
    if (!cn) continue;
    const idx = q.indexOf(` ${cn} `);
    if (idx >= 0) hits.push({ col, idx, len: cn.length });
    else if (cn.length >= 4 && q.includes(cn)) hits.push({ col, idx: q.indexOf(cn), len: cn.length });
  }
  hits.sort((a, b) => a.idx - b.idx || b.len - a.len);
  const seen = new Set<string>();
  return hits.filter((h) => {
    if (seen.has(h.col)) return false;
    seen.add(h.col);
    return true;
  }).map((h) => h.col);
}

function slugName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28) || "derived_col";
}

function isValidExpr(expr: string, columns: readonly string[]): boolean {
  try {
    compileDiveExpr(expr, columns);
    return true;
  } catch {
    return false;
  }
}

export function buildLocalDiveExpr(
  description: string,
  columns: readonly string[],
): { name: string; expr: string } | null {
  const q = description.trim();
  if (!q || !columns.length) return null;
  const cols = matchMentionedColumns(q, columns);
  if (!cols.length) return null;

  const first = quoteCol(cols[0]!);
  const second = cols[1] ? quoteCol(cols[1]) : null;
  let candidate: { name: string; expr: string } | null = null;

  if (second && /\b(ratio|divide|divided|per)\b/i.test(q)) {
    const asPct = /\b(percent|pct|%)\b/i.test(q);
    candidate = {
      name: asPct ? `${slugName(cols[0]!)}_pct` : `${slugName(cols[0]!)}_ratio`,
      expr: asPct ? `(${first} / NULLIF(${second}, 0)) * 100` : `${first} / NULLIF(${second}, 0)`,
    };
  } else if (second && /\b(diff|difference|minus|subtract|gap|delta)\b/i.test(q)) {
    candidate = {
      name: `${slugName(cols[0]!)}_diff`,
      expr: `${first} - ${second}`,
    };
  } else if (second && /\b(sum|plus|add|total|combined)\b/i.test(q)) {
    candidate = {
      name: `${slugName(cols[0]!)}_sum`,
      expr: `${first} + ${second}`,
    };
  } else if (second && /\b(product|multiply|times)\b/i.test(q)) {
    candidate = {
      name: `${slugName(cols[0]!)}_prod`,
      expr: `${first} * ${second}`,
    };
  } else if (/\blog10\b/i.test(q)) {
    candidate = { name: `log10_${slugName(cols[0]!)}`, expr: `log10(${first})` };
  } else if (/\b(?:ln|log)\b/i.test(q)) {
    candidate = { name: `ln_${slugName(cols[0]!)}`, expr: `ln(${first})` };
  } else if (/\babs(?:olute)?\b/i.test(q)) {
    candidate = { name: `abs_${slugName(cols[0]!)}`, expr: `abs(${first})` };
  } else if (/\b(lower|lowercase)\b/i.test(q)) {
    candidate = { name: `${slugName(cols[0]!)}_lower`, expr: `lower(${first})` };
  } else if (/\b(upper|uppercase)\b/i.test(q)) {
    candidate = { name: `${slugName(cols[0]!)}_upper`, expr: `upper(${first})` };
  } else if (/\b(round|rounded)\b/i.test(q)) {
    candidate = { name: `${slugName(cols[0]!)}_rounded`, expr: `round(${first}, 1)` };
  }

  if (candidate && isValidExpr(candidate.expr, columns)) return candidate;
  return null;
}

export async function suggestDiveExprFromNl(
  description: string,
  columns: readonly string[],
  signal?: AbortSignal,
): Promise<{ name: string; expr: string; source: "ai" | "local" } | null> {
  const local = buildLocalDiveExpr(description, columns);
  if (!isAiConfigured()) {
    return local ? { ...local, source: "local" } : null;
  }

  const prompt = `Write one DuckDB-style expression for a derived column.\nDescription: "${description.trim()}"\nAvailable columns: ${columns.map(quoteCol).join(", ")}\n\nReturn ONLY JSON:\n{"name":"<snake_case_name>","expr":"<valid expression using the listed columns>"}`;
  const res = await generateAiText(prompt, { json: true, temperature: 0.1, signal });
  if (!res.ok) return local ? { ...local, source: "local" } : null;

  try {
    const raw = JSON.parse(extractJsonObject(res.text)) as Record<string, unknown>;
    const name = typeof raw.name === "string" ? slugName(raw.name) : "derived_col";
    const expr = typeof raw.expr === "string" ? raw.expr.trim() : "";
    if (expr && isValidExpr(expr, columns)) {
      return { name, expr, source: "ai" };
    }
  } catch {
    /* fall through to local */
  }
  return local ? { ...local, source: "local" } : null;
}

export interface JoinKeySuggestion {
  left: string;
  right: string;
  score: number;
  reason: string;
}

const JOIN_ALIAS_GROUPS: { label: string; patterns: RegExp[] }[] = [
  { label: "US state key", patterns: [/^state(_code|_name|_abbr|_fips)?$/, /^fips$/, /^st$/] },
  { label: "Country key", patterns: [/^country(_code|_name)?$/, /^iso(2|3)?$/] },
  { label: "Time key", patterns: [/^(date|day|month|year|record_date|as_of|period|ts)$/] },
  { label: "Entity ID", patterns: [/^([a-z]+_)?id$/, /^code$/] },
];

/** Rank candidate join-key pairs between two tables with plain-English rationale. */
export function suggestJoinKeys(
  leftCols: readonly string[],
  rightCols: readonly string[],
): JoinKeySuggestion[] {
  const out: JoinKeySuggestion[] = [];
  for (const l of leftCols) {
    const ln = l.toLowerCase().trim();
    for (const r of rightCols) {
      const rn = r.toLowerCase().trim();
      if (ln === rn) {
        out.push({ left: l, right: r, score: 100, reason: "Exact column name match" });
        continue;
      }
      if (ln.replace(/[_-]/g, "") === rn.replace(/[_-]/g, "")) {
        out.push({ left: l, right: r, score: 90, reason: "Matching normalized name" });
        continue;
      }
      const group = JOIN_ALIAS_GROUPS.find(
        (g) => g.patterns.some((p) => p.test(ln)) && g.patterns.some((p) => p.test(rn)),
      );
      if (group) {
        out.push({ left: l, right: r, score: 75, reason: `Both look like a ${group.label}` });
        continue;
      }
      if (ln.length >= 4 && rn.length >= 4 && (ln.includes(rn) || rn.includes(ln))) {
        out.push({ left: l, right: r, score: 50, reason: "Overlapping column name" });
      }
    }
  }
  out.sort((a, b) => b.score - a.score || a.left.localeCompare(b.left));
  return out.slice(0, 5);
}
