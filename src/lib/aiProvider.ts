// =================================================================
// Loom — Provider-agnostic AI core (Ollama, OpenAI-compat, Anthropic, Gemini)
// =================================================================
// Supports:
//   - "ollama"    — local Ollama native (/api/tags, /api/generate)
//   - "openai"    — OpenAI-compatible (/v1/models, /v1/chat/completions)
//                   (LM Studio, llama.cpp, OpenAI, OpenRouter, Groq, etc.)
//   - "anthropic" — Anthropic Messages API (/v1/messages)
//   - "gemini"    — Google Gemini generateContent API (/v1beta/models/...)
//
// Privacy: API keys default to sessionStorage (cleared when the tab closes)
// and are only written to localStorage when the user explicitly selects
// "Remember on this device". Keys are never exported in workspace backups.
// =================================================================

import type { ColumnInfo } from "./store";
import { CHART_KIND_OPTIONS, type ChartKind } from "./recommendations";
import type { ChartReading } from "./chartReading";

const CHART_KINDS: ChartKind[] = CHART_KIND_OPTIONS.map((o) => o.value);

export const AI_CONFIG_KEY = "loom-ai-config";
export const LEGACY_OLLAMA_CONFIG_KEY = "loom-ollama-config";
const AI_KEY_STORAGE_NAME = "loom-ai-api-key";

export type AiProviderKind = "ollama" | "openai" | "anthropic" | "gemini";
export type AiKeyStorage = "session" | "local";

export interface AiProviderConfig {
  provider: AiProviderKind;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  keyStorage?: AiKeyStorage;
}

export interface AiConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  models: string[];
  error?: string;
}

export const AI_PROVIDER_LABELS: Record<AiProviderKind, string> = {
  ollama: "Ollama (local)",
  openai: "OpenAI-compatible (LM Studio / llama.cpp / OpenAI / Groq)",
  anthropic: "Anthropic (BYOK)",
  gemini: "Google Gemini (BYOK)",
};

export function defaultBaseUrlForProvider(provider: AiProviderKind): string {
  switch (provider) {
    case "ollama":
      return process.env.NEXT_PUBLIC_OLLAMA_URL ?? "http://localhost:11434";
    case "openai":
      return "https://api.openai.com";
    case "anthropic":
      return "https://api.anthropic.com";
    case "gemini":
      return "https://generativelanguage.googleapis.com";
  }
}

export function defaultModelForProvider(provider: AiProviderKind): string {
  switch (provider) {
    case "ollama":
      return process.env.NEXT_PUBLIC_OLLAMA_MODEL ?? "llama3.2";
    case "openai":
      return "gpt-4o-mini";
    case "anthropic":
      return "claude-sonnet-4-20250514";
    case "gemini":
      return "gemini-2.0-flash";
  }
}

function cleanBaseUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed || undefined;
}

function readStoredApiKey(): { apiKey?: string; keyStorage: AiKeyStorage } {
  if (typeof window === "undefined") return { keyStorage: "session" };
  try {
    const sess = window.sessionStorage.getItem(AI_KEY_STORAGE_NAME);
    if (sess && sess.trim()) return { apiKey: sess.trim(), keyStorage: "session" };
    const local = window.localStorage.getItem(AI_KEY_STORAGE_NAME);
    if (local && local.trim()) return { apiKey: local.trim(), keyStorage: "local" };
  } catch {
    /* ignore storage errors */
  }
  return { keyStorage: "session" };
}

function writeStoredApiKey(apiKey: string | undefined, keyStorage: AiKeyStorage): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(AI_KEY_STORAGE_NAME);
    window.localStorage.removeItem(AI_KEY_STORAGE_NAME);
    const trimmed = apiKey?.trim();
    if (!trimmed) return;
    if (keyStorage === "local") window.localStorage.setItem(AI_KEY_STORAGE_NAME, trimmed);
    else window.sessionStorage.setItem(AI_KEY_STORAGE_NAME, trimmed);
  } catch {
    /* ignore storage errors */
  }
}

export function getAiConfig(): AiProviderConfig {
  const { apiKey, keyStorage } = readStoredApiKey();
  if (typeof window === "undefined") {
    return { provider: "ollama", keyStorage };
  }
  try {
    const raw = window.localStorage.getItem(AI_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiProviderConfig>;
      const provider: AiProviderKind =
        parsed.provider === "openai" || parsed.provider === "anthropic" || parsed.provider === "gemini"
          ? parsed.provider
          : "ollama";
      return {
        provider,
        baseUrl: cleanBaseUrl(parsed.baseUrl),
        model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : undefined,
        apiKey,
        keyStorage: parsed.keyStorage === "local" ? "local" : keyStorage,
      };
    }
    // Legacy Ollama fallback.
    const legacy = window.localStorage.getItem(LEGACY_OLLAMA_CONFIG_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as { baseUrl?: string; model?: string };
      return {
        provider: "ollama",
        baseUrl: cleanBaseUrl(parsed.baseUrl),
        model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : undefined,
        keyStorage: "session",
      };
    }
  } catch {
    /* ignore */
  }
  return { provider: "ollama", keyStorage };
}

export function setAiConfig(cfg: Partial<AiProviderConfig>): void {
  if (typeof window === "undefined") return;
  try {
    const provider: AiProviderKind =
      cfg.provider === "openai" || cfg.provider === "anthropic" || cfg.provider === "gemini"
        ? cfg.provider
        : "ollama";
    const keyStorage: AiKeyStorage = cfg.keyStorage === "local" ? "local" : "session";
    const baseUrl = cleanBaseUrl(cfg.baseUrl);
    const model = cfg.model?.trim() || undefined;
    const stored: Omit<AiProviderConfig, "apiKey"> = { provider, keyStorage };
    if (baseUrl) stored.baseUrl = baseUrl;
    if (model) stored.model = model;
    window.localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(stored));
    // Keep legacy Ollama key in sync for older readers.
    if (provider === "ollama" && (baseUrl || model)) {
      window.localStorage.setItem(
        LEGACY_OLLAMA_CONFIG_KEY,
        JSON.stringify({ ...(baseUrl ? { baseUrl } : {}), ...(model ? { model } : {}) }),
      );
    } else if (!baseUrl && !model) {
      window.localStorage.removeItem(LEGACY_OLLAMA_CONFIG_KEY);
    }
    if ("apiKey" in cfg) {
      writeStoredApiKey(cfg.apiKey, keyStorage);
    }
  } catch {
    /* ignore */
  }
}

export function clearAiConfig(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(AI_CONFIG_KEY);
    window.localStorage.removeItem(LEGACY_OLLAMA_CONFIG_KEY);
    writeStoredApiKey(undefined, "session");
  } catch {
    /* ignore */
  }
}

export function isAiConfigured(): boolean {
  const cfg = getAiConfig();
  if (cfg.provider === "ollama") {
    return Boolean(cfg.baseUrl || cfg.model || process.env.NEXT_PUBLIC_OLLAMA_URL);
  }
  if (cfg.provider === "openai") {
    return Boolean(cfg.baseUrl || cfg.apiKey);
  }
  return Boolean(cfg.apiKey);
}

function resolveOpenAiEndpoint(baseUrl: string, suffix: string): string {
  const clean = baseUrl.replace(/\/+$/, "");
  if (clean.endsWith("/v1")) return `${clean}${suffix}`;
  return `${clean}/v1${suffix}`;
}

export async function listAiModels(
  override?: Partial<AiProviderConfig>,
  signal?: AbortSignal,
): Promise<string[]> {
  const cfg = { ...getAiConfig(), ...override };
  const base = cleanBaseUrl(cfg.baseUrl) ?? defaultBaseUrlForProvider(cfg.provider);
  const reqSignal = signal ?? AbortSignal.timeout(15_000);

  if (cfg.provider === "ollama") {
    const res = await fetch(`${base}/api/tags`, { method: "GET", signal: reqSignal });
    if (!res.ok) throw new Error(`Ollama tags failed: ${res.status}`);
    const data = (await res.json()) as { models?: { name?: string }[] };
    return (data.models ?? []).map((m) => m.name ?? "").filter(Boolean);
  }

  if (cfg.provider === "openai") {
    const headers: Record<string, string> = {};
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const res = await fetch(resolveOpenAiEndpoint(base, "/models"), { method: "GET", headers, signal: reqSignal });
    if (!res.ok) throw new Error(`Models request failed: ${res.status}`);
    const data = (await res.json()) as { data?: { id?: string }[] };
    return (data.data ?? []).map((m) => m.id ?? "").filter(Boolean).sort();
  }

  if (cfg.provider === "gemini") {
    if (!cfg.apiKey) throw new Error("Gemini API key required");
    const url = `${base}/v1beta/models?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, { method: "GET", signal: reqSignal });
    if (!res.ok) throw new Error(`Gemini models failed: ${res.status}`);
    const data = (await res.json()) as { models?: { name?: string }[] };
    return (data.models ?? [])
      .map((m) => (m.name ?? "").replace(/^models\//, ""))
      .filter((n) => n.startsWith("gemini"))
      .sort();
  }

  // Anthropic doesn't expose a browser-CORS-friendly model listing endpoint in all setups.
  return ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest"];
}

export async function testAiConnection(
  override?: Partial<AiProviderConfig>,
  signal?: AbortSignal,
): Promise<AiConnectionTestResult> {
  const start = Date.now();
  try {
    const models = await listAiModels(override, signal);
    return { ok: true, latencyMs: Math.max(1, Date.now() - start), models };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - start),
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type AiTextError = "unreachable" | "cors" | "aborted" | "http" | "missing_key";

export type AiTextResult =
  | { ok: true; text: string }
  | { ok: false; error: AiTextError; status?: number; message?: string };

export interface AiGenerateOptions {
  model?: string;
  temperature?: number;
  json?: boolean;
  system?: string;
  signal?: AbortSignal;
  config?: Partial<AiProviderConfig>;
}

/** Provider-agnostic single-turn text generation with optional structured JSON mode and AbortSignal. */
export async function generateAiText(prompt: string, options: AiGenerateOptions = {}): Promise<AiTextResult> {
  const cfg = { ...getAiConfig(), ...options.config };
  const base = cleanBaseUrl(cfg.baseUrl) ?? defaultBaseUrlForProvider(cfg.provider);
  const model = options.model ?? cfg.model ?? defaultModelForProvider(cfg.provider);
  const temperature = options.temperature ?? 0.2;
  const signal = options.signal ?? AbortSignal.timeout(30_000);

  try {
    if (cfg.provider === "ollama") {
      const res = await fetch(`${base}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          prompt,
          ...(options.system ? { system: options.system } : {}),
          ...(options.json ? { format: "json" } : {}),
          stream: false,
          options: { temperature },
        }),
        signal,
      });
      if (!res.ok) return { ok: false, error: "http", status: res.status };
      const data = (await res.json()) as { response?: string };
      return { ok: true, text: data.response ?? "" };
    }

    if (cfg.provider === "openai") {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      const messages = [
        ...(options.system ? [{ role: "system", content: options.system }] : []),
        { role: "user", content: prompt },
      ];
      const res = await fetch(resolveOpenAiEndpoint(base, "/chat/completions"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          messages,
          temperature,
          ...(options.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal,
      });
      if (!res.ok) return { ok: false, error: "http", status: res.status };
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return { ok: true, text: data.choices?.[0]?.message?.content ?? "" };
    }

    if (cfg.provider === "anthropic") {
      if (!cfg.apiKey) return { ok: false, error: "missing_key", message: "Anthropic API key is required." };
      const res = await fetch(`${base}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          temperature,
          ...(options.system ? { system: options.system } : {}),
          messages: [{ role: "user", content: prompt }],
        }),
        signal,
      });
      if (!res.ok) return { ok: false, error: "http", status: res.status };
      const data = (await res.json()) as { content?: { type?: string; text?: string }[] };
      const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
      return { ok: true, text };
    }

    // Gemini
    if (!cfg.apiKey) return { ok: false, error: "missing_key", message: "Gemini API key is required." };
    const url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(options.system ? { systemInstruction: { parts: [{ text: options.system }] } } : {}),
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          ...(options.json ? { responseMimeType: "application/json" } : {}),
        },
      }),
      signal,
    });
    if (!res.ok) return { ok: false, error: "http", status: res.status };
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    return { ok: true, text };
  } catch (e) {
    if (options.signal?.aborted || (e instanceof Error && e.name === "AbortError")) {
      return { ok: false, error: "aborted" };
    }
    const msg = e instanceof Error ? e.message : String(e);
    const cors =
      typeof window !== "undefined" &&
      (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("Load failed"));
    return { ok: false, error: cors ? "cors" : "unreachable", message: msg };
  }
}

export function extractJsonObject(text: string): string {
  const trimmed = text.trim();
  const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (codeBlock) return codeBlock[1]!.trim();
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last !== -1 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

export function stripSqlFences(text: string): string {
  let sql = text.trim();
  const fenced = sql.match(/```(?:sql)?\s*([\s\S]*?)```/i);
  if (fenced) sql = fenced[1]!.trim();
  return sql;
}

export interface AiChartSuggestion {
  chartKind: ChartKind;
  xField: string;
  yField: string | null;
  colorField: string | null;
  reason: string;
}

export interface CurrentChartContext {
  chartKind: ChartKind;
  xField: string;
  yField: string | null;
  colorField: string | null;
}

function resolveChartKind(raw: string): ChartKind | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const direct = CHART_KINDS.find((k) => k === trimmed);
  if (direct) return direct;
  const lower = trimmed.toLowerCase();
  const ci = CHART_KINDS.find((k) => k.toLowerCase() === lower);
  if (ci) return ci;
  const norm = lower.replace(/[-_\s]/g, "");
  return CHART_KINDS.find((k) => k.toLowerCase().replace(/[-_\s]/g, "") === norm) ?? null;
}

function resolveColumnName(name: string, columns: ColumnInfo[]): string | null {
  const exact = columns.find((c) => c.name === name);
  if (exact) return exact.name;
  const lower = name.toLowerCase();
  return columns.find((c) => c.name.toLowerCase() === lower)?.name ?? null;
}

export function parseChartSuggestion(jsonStr: string, columns: ColumnInfo[]): AiChartSuggestion | null {
  try {
    const raw = JSON.parse(extractJsonObject(jsonStr)) as Record<string, unknown>;
    const chartKind = resolveChartKind(String(raw.chartKind ?? ""));
    if (!chartKind) return null;
    const xField = resolveColumnName(String(raw.xField ?? "").trim(), columns);
    const yFieldRaw = raw.yField == null || raw.yField === "" ? null : String(raw.yField).trim();
    const yField = yFieldRaw ? resolveColumnName(yFieldRaw, columns) : null;
    const colorRaw = raw.colorField == null || raw.colorField === "" ? null : String(raw.colorField).trim();
    const colorField = colorRaw ? resolveColumnName(colorRaw, columns) : null;
    const reason = String(raw.reason ?? "Suggested by AI model.").trim();
    if (!xField) return null;
    if (yFieldRaw && !yField) return null;
    if (colorRaw && !colorField) return null;
    return {
      chartKind,
      xField,
      yField: yField || null,
      colorField: colorField || null,
      reason: reason || "Suggested by AI model.",
    };
  } catch {
    return null;
  }
}

export function buildChartPrompt(
  columns: ColumnInfo[],
  tableName: string,
  currentChart: CurrentChartContext | null,
  question?: string,
  sampleRows?: unknown[][],
): string {
  const colList = columns
    .map((c) => {
      const range = c.min_value != null && c.max_value != null ? `, range ${c.min_value}..${c.max_value}` : "";
      const nulls = c.null_count > 0 ? `, ${c.null_count} nulls` : "";
      const unit = c.unit ? `, unit ${c.unit}` : "";
      return `  - ${c.name} (${c.data_type}, ${c.distinct_count} distinct${range}${nulls}${unit})`;
    })
    .join("\n");
  const sampleBlock =
    sampleRows && sampleRows.length > 0
      ? `\nSample rows (first ${Math.min(5, sampleRows.length)}):\n${sampleRows.slice(0, 5).map((r) => `  ${JSON.stringify(r.slice(0, 12))}`).join("\n")}\n`
      : "";
  const currentBlurb = question?.trim()
    ? `The user asked: "${question.trim()}". Choose the best chart type and columns to answer their question honestly.`
    : currentChart
      ? `The user is already viewing: chart type "${currentChart.chartKind}", X=${currentChart.xField}, Y=${currentChart.yField ?? "none"}, Color=${currentChart.colorField ?? "none"}. Suggest a DIFFERENT encoding and/or chart type that would be interesting.`
      : "Suggest a standout chart revealing something interesting.";
  return `You are a data visualization expert. Given a table "${tableName}" with these columns:\n\n${colList}\n${sampleBlock}\n${currentBlurb}\n\nReply with ONLY a valid JSON object:\n{"chartKind":"<kind>","xField":"<column name>","yField":"<column name or null>","colorField":"<column name or null>","reason":"<one short sentence>"}\n\nchartKind must be one of: ${CHART_KINDS.join(", ")}.`;
}

export type AiSuggestError = "unreachable" | "cors" | "aborted" | "bad_json" | "http" | "missing_key";

export type AiSuggestResult =
  | { ok: true; suggestion: AiChartSuggestion }
  | { ok: false; error: AiSuggestError };

export function aiSuggestErrorMessage(error: AiSuggestError): string {
  switch (error) {
    case "aborted":
      return "AI request cancelled.";
    case "missing_key":
      return "API key missing — add it in Settings → AI.";
    case "unreachable":
      return "AI endpoint isn’t reachable — check Settings → AI.";
    case "cors":
      return "Browser can’t reach the AI endpoint (CORS). Use Loom Desktop or allow this origin.";
    case "bad_json":
      return "AI replied, but the chart JSON didn’t parse — try again or switch models.";
    case "http":
      return "AI endpoint returned an error — check your URL, key, and model in Settings → AI.";
  }
}

export async function suggestChartWithAi(
  columns: ColumnInfo[],
  tableName: string,
  options?: {
    model?: string;
    currentChart?: CurrentChartContext | null;
    question?: string;
    sampleRows?: unknown[][];
    signal?: AbortSignal;
  },
): Promise<AiSuggestResult> {
  if (columns.length === 0) return { ok: false, error: "bad_json" };
  const prompt = buildChartPrompt(columns, tableName, options?.currentChart ?? null, options?.question, options?.sampleRows);
  const res = await generateAiText(prompt, {
    model: options?.model,
    temperature: options?.question ? 0.25 : 0.85,
    json: true,
    signal: options?.signal,
  });
  if (!res.ok) return { ok: false, error: res.error };
  const suggestion = parseChartSuggestion(res.text, columns);
  return suggestion ? { ok: true, suggestion } : { ok: false, error: "bad_json" };
}

export async function generateSqlWithAi(
  question: string,
  tableName: string,
  columns: ColumnInfo[],
  sampleRows?: unknown[][],
  options?: { model?: string; signal?: AbortSignal },
): Promise<string | null> {
  if (!question.trim() || columns.length === 0) return null;
  const schema = columns
    .map((c) => `  - "${c.name}" (${c.data_type}, ${c.distinct_count} distinct${c.unit ? `, unit ${c.unit}` : ""})`)
    .join("\n");
  const sample =
    sampleRows && sampleRows.length > 0
      ? `\nSample rows:\n${sampleRows.slice(0, 3).map((r) => `  ${JSON.stringify(r.slice(0, 10))}`).join("\n")}\n`
      : "";
  const prompt = `Write ONE valid DuckDB read-only SQL SELECT query to answer: "${question.trim()}"\nTable name: "${tableName}"\nColumns:\n${schema}${sample}\nRules:\n- Reply with ONLY the SQL query (no markdown, no explanation).\n- Only use SELECT or WITH ... SELECT. Quote identifiers with double quotes when needed.\n- Include LIMIT 200 unless returning an aggregate summary.`;
  const res = await generateAiText(prompt, { model: options?.model, temperature: 0.1, signal: options?.signal });
  if (!res.ok) return null;
  const sql = stripSqlFences(res.text);
  return /^(SELECT|WITH)\b/i.test(sql) ? sql : null;
}

/** Repair a failing DuckDB SELECT query using the exact error message and table schema. */
export async function fixSqlWithAi(
  failingSql: string,
  errorMessage: string,
  tableName: string,
  columns: ColumnInfo[],
  options?: { model?: string; signal?: AbortSignal },
): Promise<string | null> {
  if (!failingSql.trim() || !errorMessage.trim()) return null;
  const schema = columns
    .map((c) => `  - "${c.name}" (${c.data_type})`)
    .join("\n");
  const prompt = `Fix this failing DuckDB read-only SQL query.\nTable name: "${tableName}"\nColumns:\n${schema}\n\nFailing SQL:\n${failingSql.trim()}\n\nDuckDB Error:\n${errorMessage.trim()}\n\nRules:\n- Reply with ONLY the corrected SELECT or WITH ... SELECT SQL query.\n- No markdown fences or prose explanation.`;
  const res = await generateAiText(prompt, { model: options?.model, temperature: 0.05, signal: options?.signal });
  if (!res.ok) return null;
  const sql = stripSqlFences(res.text);
  return /^(SELECT|WITH)\b/i.test(sql) ? sql : null;
}

export interface ChartNarrativeDraft {
  headline: string;
  takeaway: string;
}

/** Generate a grounded headline and takeaway strictly from computed ChartReading statistics. */
export async function draftChartNarrative(
  reading: ChartReading,
  options?: { signal?: AbortSignal },
): Promise<{ ok: true; draft: ChartNarrativeDraft } | { ok: false; error: AiSuggestError }> {
  const factsText = reading.facts.map((f) => `- ${f.title}: ${f.label} = ${f.value}`).join("\n");
  const prompt = `You are a concise data journalist. Draft a short editorial headline and one-sentence takeaway using ONLY the computed statistics below. Never invent numbers or claims not present in these facts.\n\nHeadline summary: ${reading.headline}\nGuide: ${reading.guide}\nContext: ${reading.context}\nKey facts:\n${factsText}\n\nReply with ONLY a JSON object:\n{"headline":"<max 12 words>","takeaway":"<one clear sentence citing exact facts>"}`;
  const res = await generateAiText(prompt, { temperature: 0.25, json: true, signal: options?.signal });
  if (!res.ok) return { ok: false, error: res.error };
  try {
    const raw = JSON.parse(extractJsonObject(res.text)) as Record<string, unknown>;
    const headline = typeof raw.headline === "string" ? raw.headline.trim().slice(0, 140) : "";
    const takeaway = typeof raw.takeaway === "string" ? raw.takeaway.trim().slice(0, 320) : "";
    if (!headline || !takeaway) return { ok: false, error: "bad_json" };
    return { ok: true, draft: { headline, takeaway } };
  } catch {
    return { ok: false, error: "bad_json" };
  }
}
