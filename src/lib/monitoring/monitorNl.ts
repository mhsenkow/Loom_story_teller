// =================================================================
// Loom — Natural-language Monitor Rule Assistant (4.08)
// =================================================================
// Translates plain-English alert descriptions into validated MonitorDraft
// objects using the configured AI provider or offline heuristic matching.
// =================================================================

import { SOURCE_BY_KIND, SOURCE_DEFS, type SourceKind } from "@/lib/sourceRegistry";
import { matchesCatalogSearch } from "@/lib/sourceCatalog";
import { draftForFeed, feedMeasures, type MonitorDraft } from "./templates";
import type { MetricFilter, MonitorRule } from "./types";
import { extractJsonObject, generateAiText, isAiConfigured } from "@/lib/aiProvider";

function findMatchingSource(text: string, fallback: SourceKind): SourceKind {
  const lower = text.toLowerCase();
  for (const d of SOURCE_DEFS) {
    if (lower.includes(d.kind.toLowerCase()) || lower.includes(d.label.toLowerCase())) {
      return d.kind;
    }
  }
  const hit = SOURCE_DEFS.find((d) => {
    const hay = `${d.kind} ${d.label} ${d.description} ${d.columns.join(" ")}`;
    return matchesCatalogSearch(hay, lower.split(/\s+/).find((w) => ["quake", "quakes", "earthquake", "flight", "flights", "carbon", "debt", "weather", "storm", "crypto", "wildfire", "aurora"].includes(w)) ?? "__nomatch__");
  });
  return hit?.kind ?? fallback;
}

function findMeasure(text: string, source: SourceKind): string | undefined {
  const lower = text.toLowerCase();
  const measures = feedMeasures(source);
  for (const m of measures) {
    if (lower.includes(m.toLowerCase()) || lower.includes(m.replace(/_/g, " ").toLowerCase())) {
      return m;
    }
  }
  return measures[0];
}

function extractDecision(text: string): string | undefined {
  const m = text.match(/\b(?:so\s+i|so\s+we|then)\s+(.+)$/i);
  const cleaned = m?.[1]?.trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : undefined;
}

function extractLocationFilter(text: string, source: SourceKind): MetricFilter[] {
  const def = SOURCE_BY_KIND[source];
  const strCol = def.columns.find((c, i) => /place|region|state|country|location|city|area/i.test(c) && /TEXT|CHAR|STR/i.test(def.types[i] ?? ""));
  if (!strCol) return [];
  const m = text.match(/\bin\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\b/);
  if (!m?.[1]) return [];
  return [{ column: strCol, op: "contains", value: m[1] }];
}

/** Deterministic offline parser: builds a validated MonitorDraft from plain English. */
export function parseNaturalLanguageMonitor(
  prompt: string,
  fallbackSource: SourceKind,
): MonitorDraft | null {
  const text = prompt.trim();
  if (!text) return null;

  const source = findMatchingSource(text, fallbackSource);
  const measure = findMeasure(text, source);
  const draft = draftForFeed(source, measure);

  let matchedRule = false;
  let rule: MonitorRule = draft.rule;

  const pctMatch = text.match(/\b(?:change|changes|jump|jumps|drop|drops|move|moves|shift|shifts)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*%/i);
  if (pctMatch) {
    const pct = Math.max(0.1, Number(pctMatch[1]));
    const direction = /\bdrop/i.test(pctMatch[0]) ? "down" : /\bjump/i.test(pctMatch[0]) ? "up" : "either";
    rule = { kind: "change", pct, direction, versus: "previous" };
    matchedRule = true;
  } else if (/\b(unusual|anomaly|anomalies|spike|spikes|outlier)\b/i.test(text)) {
    rule = { kind: "anomaly", sensitivity: 3.5, window: 30, seasonal: SOURCE_BY_KIND[source].grain === "reading" ? "hour" : "none" };
    matchedRule = true;
  } else {
    const above = text.match(/(?:above|over|exceeds?|greater than|>=|>)\s*(-?\d+(?:\.\d+)?)/i);
    const below = text.match(/(?:below|under|less than|falls? below|<=|<)\s*(-?\d+(?:\.\d+)?)/i);
    if (above) {
      rule = { kind: "threshold", above: Number(above[1]) };
      matchedRule = true;
    } else if (below) {
      rule = { kind: "threshold", below: Number(below[1]) };
      matchedRule = true;
    }
  }

  const filters = extractLocationFilter(text, source);
  const decision = extractDecision(text);

  if (!matchedRule && !filters.length && !decision && source === fallbackSource) {
    return null;
  }

  const label = SOURCE_BY_KIND[source].label;
  return {
    ...draft,
    name: `${label}${measure ? ` · ${measure.replace(/_/g, " ")}` : ""}${filters[0] ? ` (${filters[0].value})` : ""}`,
    metric: {
      ...draft.metric,
      ...(filters.length ? { filters } : {}),
    },
    rule,
    decision: decision ?? draft.decision,
    reseed: matchedRule ? undefined : true,
  };
}

/** Generate a validated MonitorDraft via AI when configured, falling back to offline parsing. */
export async function generateMonitorDraftFromNl(
  prompt: string,
  fallbackSource: SourceKind,
  signal?: AbortSignal,
): Promise<{ draft: MonitorDraft; source: "ai" | "local" } | null> {
  const local = parseNaturalLanguageMonitor(prompt, fallbackSource);
  if (!isAiConfigured()) {
    return local ? { draft: local, source: "local" } : null;
  }

  const kinds = SOURCE_DEFS.map((d) => `${d.kind} (${d.label})`).join(", ");
  const aiPrompt = `Convert this alert description into a JSON monitor draft.\nDescription: "${prompt.trim()}"\nDefault source: "${fallbackSource}"\nAvailable sources: ${kinds}\n\nReturn ONLY JSON:\n{"source":"<source kind>","measure":"<optional column name>","ruleKind":"threshold|change|anomaly","above":<number|null>,"below":<number|null>,"pct":<number|null>,"decision":"<short action text>"}`;

  const res = await generateAiText(aiPrompt, { json: true, temperature: 0.1, signal });
  if (!res.ok) return local ? { draft: local, source: "local" } : null;

  try {
    const raw = JSON.parse(extractJsonObject(res.text)) as Record<string, unknown>;
    const rawSource = typeof raw.source === "string" ? (raw.source as SourceKind) : fallbackSource;
    const source = rawSource in SOURCE_BY_KIND ? rawSource : fallbackSource;
    const measures = feedMeasures(source);
    const measure = typeof raw.measure === "string" && measures.includes(raw.measure) ? raw.measure : measures[0];
    const base = draftForFeed(source, measure);

    let rule: MonitorRule = base.rule;
    if (raw.ruleKind === "anomaly") {
      rule = { kind: "anomaly", sensitivity: 3.5, window: 30, seasonal: SOURCE_BY_KIND[source].grain === "reading" ? "hour" : "none" };
    } else if (raw.ruleKind === "change" && typeof raw.pct === "number" && Number.isFinite(raw.pct)) {
      rule = { kind: "change", pct: Math.max(0.1, raw.pct), direction: "either", versus: "previous" };
    } else if (typeof raw.above === "number" && Number.isFinite(raw.above)) {
      rule = { kind: "threshold", above: raw.above };
    } else if (typeof raw.below === "number" && Number.isFinite(raw.below)) {
      rule = { kind: "threshold", below: raw.below };
    }

    const decision = typeof raw.decision === "string" && raw.decision.trim() ? raw.decision.trim().slice(0, 200) : base.decision;
    return {
      source: "ai",
      draft: {
        ...base,
        rule,
        decision,
      },
    };
  } catch {
    return local ? { draft: local, source: "local" } : null;
  }
}
