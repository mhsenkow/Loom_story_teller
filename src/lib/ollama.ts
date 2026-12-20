// =================================================================
// Loom — Ollama compatibility shim (delegates to provider-agnostic aiProvider.ts)
// =================================================================

import {
  aiSuggestErrorMessage,
  clearAiConfig,
  defaultModelForProvider,
  generateSqlWithAi,
  getAiConfig,
  isAiConfigured,
  listAiModels,
  parseChartSuggestion,
  setAiConfig,
  suggestChartWithAi,
  type AiChartSuggestion,
  type AiSuggestError,
  type AiSuggestResult,
  type CurrentChartContext,
} from "./aiProvider";

export interface OllamaConfig {
  baseUrl?: string;
  model?: string;
}

export function getOllamaConfig(): OllamaConfig {
  const cfg = getAiConfig();
  return {
    baseUrl: cfg.baseUrl,
    model: cfg.model,
  };
}

export function setOllamaConfig(cfg: OllamaConfig): void {
  if (!cfg.baseUrl?.trim() && !cfg.model?.trim()) {
    clearAiConfig();
    return;
  }
  setAiConfig({ provider: "ollama", baseUrl: cfg.baseUrl, model: cfg.model });
}

export function isOllamaConfigured(): boolean {
  return isAiConfigured();
}

/** GET /api/tags — list available models from the active AI provider. */
export async function listOllamaModels(): Promise<{ name: string }[]> {
  const names = await listAiModels();
  return names.map((name) => ({ name }));
}

export async function getDefaultModel(): Promise<string> {
  const cfg = getAiConfig();
  if (cfg.model) return cfg.model;
  try {
    const models = await listAiModels();
    if (models.length > 0) return models[0]!;
  } catch {
    /* ignore */
  }
  return defaultModelForProvider(cfg.provider);
}

export type OllamaChartSuggestion = AiChartSuggestion;
export type { CurrentChartContext };
export type OllamaSuggestError = AiSuggestError;
export type OllamaSuggestResult = AiSuggestResult;

export const parseSuggestion = parseChartSuggestion;
export const ollamaSuggestErrorMessage = aiSuggestErrorMessage;
export const suggestChartFromOllama = suggestChartWithAi;
export const generateSqlFromOllama = generateSqlWithAi;
