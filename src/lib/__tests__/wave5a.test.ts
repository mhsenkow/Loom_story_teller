import { afterEach, describe, expect, it, vi } from "vitest";
import { draftChartNarrative, fixSqlWithAi, generateAiText } from "../aiProvider";
import { parseAiPrompts } from "../aiPrompts";
import { buildWorkspaceBundle, parseWorkspaceBundle, serializeWorkspaceBundle } from "../workspaceBackup";
import type { ChartReading } from "../chartReading";

const sampleCols = [
  { name: "region", data_type: "VARCHAR", distinct_count: 4, null_count: 0, min_value: null, max_value: null },
  { name: "sales", data_type: "DOUBLE", distinct_count: 100, null_count: 0, min_value: "110", max_value: "420" },
];

const sampleReading: ChartReading = {
  headline: "North leads sales at $420k.",
  guide: "Bar heights show total sales by region.",
  context: "4 regions shown.",
  facts: [
    { title: "Highest", label: "North", value: "$420k", hit: { shape: "rect", x: 0, y: 0, w: 10, h: 10, rowIndex: 0, match: [[0, "North"]] } },
    { title: "Lowest", label: "West", value: "$110k", hit: { shape: "rect", x: 10, y: 0, w: 10, h: 10, rowIndex: 1, match: [[0, "West"]] } },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Wave 5A — provider-agnostic AI core (4.01, 4.03)", () => {
  it("sends structured JSON mode for Ollama, OpenAI-compat, and Gemini", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const url = String(_url);
      if (url.includes("/api/generate")) {
        expect(JSON.parse(String(init?.body)).format).toBe("json");
        return new Response(JSON.stringify({ response: '{"ok":true}' }), { status: 200 });
      }
      if (url.includes("/chat/completions")) {
        expect(JSON.parse(String(init?.body)).response_format).toEqual({ type: "json_object" });
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
      }
      expect(JSON.parse(String(init?.body)).generationConfig.responseMimeType).toBe("application/json");
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const r1 = await generateAiText("hi", { json: true, config: { provider: "ollama", baseUrl: "http://localhost:11434", model: "llama3.2" } });
    expect(r1).toEqual({ ok: true, text: '{"ok":true}' });

    const r2 = await generateAiText("hi", { json: true, config: { provider: "openai", baseUrl: "https://api.example.com", model: "gpt-4o-mini", apiKey: "sk-test" } });
    expect(r2).toEqual({ ok: true, text: '{"ok":true}' });

    const r3 = await generateAiText("hi", { json: true, config: { provider: "gemini", model: "gemini-2.0-flash", apiKey: "gm-test" } });
    expect(r3).toEqual({ ok: true, text: '{"ok":true}' });

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("returns aborted when AbortSignal cancels the request", async () => {
    const ac = new AbortController();
    ac.abort();
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new DOMException("Aborted", "AbortError");
    }));
    const res = await generateAiText("hello", {
      signal: ac.signal,
      config: { provider: "ollama", baseUrl: "http://localhost:11434", model: "llama3.2" },
    });
    expect(res).toEqual({ ok: false, error: "aborted" });
  });
});

describe("Wave 5A — SQL repair & grounded narrator (4.04, 4.06)", () => {
  it("strips markdown fences and rejects non-SELECT SQL in fixSqlWithAi", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ response: "```sql\nSELECT \"region\", SUM(\"sales\") FROM loom_active GROUP BY 1 LIMIT 20\n```" }), { status: 200 }),
    ));
    const fixed = await fixSqlWithAi("SELEC region FROM loom_active", "syntax error", "loom_active", sampleCols);
    expect(fixed).toBe('SELECT "region", SUM("sales") FROM loom_active GROUP BY 1 LIMIT 20');

    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ response: "DROP TABLE loom_active" }), { status: 200 }),
    ));
    expect(await fixSqlWithAi("bad", "err", "loom_active", sampleCols)).toBeNull();
  });

  it("drafts grounded headline and takeaway from ChartReading", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(
        JSON.stringify({
          response: JSON.stringify({
            headline: "North leads sales at $420k",
            takeaway: "North ($420k) outpaced West ($110k) across the 4 regions.",
          }),
        }),
        { status: 200 },
      ),
    ));
    const res = await draftChartNarrative(sampleReading);
    expect(res).toEqual({
      ok: true,
      draft: {
        headline: "North leads sales at $420k",
        takeaway: "North ($420k) outpaced West ($110k) across the 4 regions.",
      },
    });
  });
});

describe("Wave 5A — Saved AI prompt library & backup hygiene (4.20)", () => {
  it("strips secret-like fields and never writes API keys into workspace backup JSON", () => {
    const cleaned = parseAiPrompts([
      {
        id: "p1",
        title: "Top 10",
        scope: "sql",
        prompt: "Top 10 regions by sales",
        apiKey: "sk-super-secret",
        token: "tok-123",
        authorization: "Bearer xyz",
        password: "pw",
      },
    ]);
    expect(cleaned).toEqual([
      { id: "p1", title: "Top 10", scope: "sql", prompt: "Top 10 regions by sales" },
    ]);

    const bundle = buildWorkspaceBundle({
      aiPrompts: [
        {
          id: "p1",
          title: "Top 10",
          scope: "sql",
          prompt: "Top 10 regions by sales",
          ...({ apiKey: "sk-should-never-appear", token: "tok-nope" } as object),
        },
      ],
    });
    const json = serializeWorkspaceBundle(bundle);
    expect(json).not.toContain("sk-should-never-appear");
    expect(json).not.toContain("tok-nope");

    const parsed = parseWorkspaceBundle(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bundle.manifest.counts.aiPrompts).toBe(1);
      expect(parsed.bundle.content.aiPrompts).toEqual([
        { id: "p1", title: "Top 10", scope: "sql", prompt: "Top 10 regions by sales" },
      ]);
    }
  });
});
