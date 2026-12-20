// =================================================================
// Loom — Saved AI prompt templates (zero secrets, backup-safe)
// =================================================================

export type AiPromptScope = "sql" | "chart" | "dive" | "narrative";

export interface AiPromptTemplate {
  id: string;
  title: string;
  scope: AiPromptScope;
  prompt: string;
}

export const AI_PROMPTS_STORAGE_KEY = "loom-ai-prompts";
export const MAX_AI_PROMPTS = 40;

const VALID_SCOPES = new Set<AiPromptScope>(["sql", "chart", "dive", "narrative"]);

/**
 * Strictly validate and normalize prompt templates.
 * Only whitelisted fields (`id`, `title`, `scope`, `prompt`) are kept so no
 * API keys, bearer tokens, or credentials can ever enter localStorage or backups.
 */
export function parseAiPrompts(raw: unknown): AiPromptTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: AiPromptTemplate[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id.trim().slice(0, 64) : "";
    const title = typeof r.title === "string" ? r.title.trim().slice(0, 80) : "";
    const prompt = typeof r.prompt === "string" ? r.prompt.trim().slice(0, 1000) : "";
    const scope = typeof r.scope === "string" && VALID_SCOPES.has(r.scope as AiPromptScope)
      ? (r.scope as AiPromptScope)
      : "sql";
    if (!id || !title || !prompt || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title, scope, prompt });
    if (out.length >= MAX_AI_PROMPTS) break;
  }
  return out;
}

export function loadAiPrompts(): AiPromptTemplate[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(AI_PROMPTS_STORAGE_KEY);
    if (!raw) return [];
    return parseAiPrompts(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveAiPrompts(list: AiPromptTemplate[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AI_PROMPTS_STORAGE_KEY, JSON.stringify(parseAiPrompts(list)));
  } catch {
    /* ignore */
  }
}

export function addAiPrompt(title: string, prompt: string, scope: AiPromptScope = "sql"): AiPromptTemplate[] {
  const existing = loadAiPrompts();
  const id = `aip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const next = parseAiPrompts([{ id, title, scope, prompt }, ...existing]);
  saveAiPrompts(next);
  return next;
}

export function deleteAiPrompt(id: string): AiPromptTemplate[] {
  const next = loadAiPrompts().filter((p) => p.id !== id);
  saveAiPrompts(next);
  return next;
}
