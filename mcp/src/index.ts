// =================================================================
// Loom MCP — Cloudflare Worker (MCP handler, widget HTML routes)
// =================================================================

import type { ExportedHandler } from "@cloudflare/workers-types";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { CHART_KIND_OPTIONS, chartKindDataSupport } from "../../src/lib/recs/mcpEntry";
import { SOURCE_DEFS, type SourceGeo, type SourceTopic } from "../../src/lib/sourceRegistry";
import {
  LOOM_URL,
  CHART_KIND_VALUES,
  resolveProfile,
  profileToolError,
  recommendChartsResult,
  buildChartResult,
  buildStatefulChartUrl,
} from "./tools";
import {
  listLiveFeedsResult,
  queryLiveFeedResult,
  searchOpenDataResult,
  whatsInterestingResult,
} from "./feeds";
import widgetHtmlRaw from "./widget.html";
import demoHtml from "./demo.html";
import demoChatHtml from "./demo-chat.html";
import privacyHtml from "./privacy.html";
import termsHtml from "./terms.html";

const WIDGET_URI = "ui://widget/loom-charts-v1.html";
const WIDGET_MIME = "text/html+skybridge";

const widgetHtml = String(widgetHtmlRaw);
const widgetInlineScript = widgetHtml.match(/<script>([\s\S]*?)<\/script>/i)?.[1] ?? "";
const previewWidgetJs =
  "(function(){try{var el=document.getElementById('loom-seed');if(el&&el.textContent){var s=JSON.parse(el.textContent);window.openai={toolInput:s,toolOutput:s};}}catch(e){}})();\n" +
  widgetInlineScript;

/** Escape JSON for safe embedding inside a `<script>` element. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function sanitizePreviewSeed(seed: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...seed };
  if (typeof out.loomUrl === "string") {
    try {
      const u = new URL(out.loomUrl);
      if (u.protocol !== "https:" && u.protocol !== "http:") delete out.loomUrl;
      else out.loomUrl = u.href;
    } catch {
      delete out.loomUrl;
    }
  }
  return out;
}

function widgetDocument(seed?: Record<string, unknown>) {
  let seedBlock = "";
  if (seed) {
    const safe = sanitizePreviewSeed(seed);
    const escaped = jsonForScript(safe);
    seedBlock = `<script type="application/json" id="loom-seed">${escaped}</script>`;
  }
  // Strip outer HTML shell & inline script so /preview enforces strict script-src 'self'.
  const bodyMatch = widgetHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  const rawInner = bodyMatch ? bodyMatch[1] : widgetHtml;
  const inner = rawInner.replace(/<script>[\s\S]*?<\/script>/gi, "");
  const styleMatch = widgetHtml.match(/<style>([\s\S]*?)<\/style>/i);
  const style = styleMatch ? "<style>" + styleMatch[1] + "</style>" : "";
  return (
    "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>Loom chart recommendations</title>" +
    style +
    "</head><body>" +
    seedBlock +
    inner +
    `<script src="/preview-widget.js"></script>` +
    "</body></html>"
  );
}

const dataInputFields = {
  csv: z
    .string()
    .optional()
    .describe("CSV text with header row (preferred for pasted tables; capped ~500 rows)"),
  json: z
    .string()
    .optional()
    .describe("JSON array of objects (alternative to csv)"),
  columns: z
    .array(
      z.object({
        name: z.string(),
        data_type: z.string().optional().describe("INTEGER | DOUBLE | VARCHAR | DATE | …"),
        distinct_count: z.number().int().positive().optional(),
      }),
    )
    .optional()
    .describe("Schema-only mode when you already know columns (no raw rows)"),
};

function createServer() {
  const server = new McpServer({
    name: "loom-storyteller",
    version: "1.0.0",
  });

  server.registerResource(
    "loom-charts-widget",
    WIDGET_URI,
    {
      description: "Loom chart recommendation widget for ChatGPT Apps SDK",
      mimeType: WIDGET_MIME,
    },
    async () => ({
      contents: [{ uri: WIDGET_URI, mimeType: WIDGET_MIME, text: widgetHtml }],
    }),
  );

  const widgetToolMeta = {
    "openai/outputTemplate": WIDGET_URI,
    "openai/toolInvocation/invoking": "Finding chart stories…",
    "openai/toolInvocation/invoked": "Chart suggestions ready",
    "openai/widgetAccessible": true,
    ui: { resourceUri: WIDGET_URI, prefersBorder: true },
  };

  server.registerTool(
    "profile_data",
    {
      title: "Profile data",
      description:
        "Infer column names, types, distinct counts, and a small sample from CSV or JSON. " +
        "Use before recommending charts when the user pastes a table.",
      inputSchema: z.object(dataInputFields),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      let profile;
      try {
        profile = resolveProfile(args);
      } catch (e) {
        return profileToolError(e instanceof Error ? e.message : "Invalid input");
      }
      const summary = profile.columns
        .map((c) => `${c.name}:${c.data_type}(n≈${c.distinct_count})`)
        .join(", ");
      return {
        content: [
          {
            type: "text" as const,
            text:
              `Profiled ${profile.rowCount} rows × ${profile.columns.length} columns` +
              (profile.sampledRows < profile.rowCount ? ` (sampled ${profile.sampledRows})` : "") +
              (profile.truncated ? " (truncated)" : "") +
              `: ${summary || "(empty)"}`,
          },
        ],
        structuredContent: {
          columns: profile.columns,
          rowCount: profile.rowCount,
          sampledRows: profile.sampledRows,
          truncated: profile.truncated,
          samplePreview: profile.sampleRows.slice(0, 5),
        },
      };
    },
  );

  server.registerTool(
    "recommend_charts",
    {
      title: "Recommend charts",
      description:
        "Suggest Loom chart types (classic: scatter, bar, line, pie, heatmap, …; odd charts; geo maps; GPU scenes) from CSV, JSON, or a column schema. " +
        "Returns kinds and field encodings — call build_chart for a Vega-Lite spec. " +
        "Use when the user asks what to chart, how to visualize a table, or wants data story ideas. Opens an in-chat widget of top suggestions.",
      inputSchema: z.object({
        ...dataInputFields,
        fileName: z.string().optional().describe("Optional label for the dataset"),
        limit: z.number().int().min(1).max(12).optional().describe("Max suggestions (default 6)"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: widgetToolMeta,
    },
    async (args) => recommendChartsResult(args, WIDGET_URI),
  );

  server.registerTool(
    "list_chart_kinds",
    {
      title: "List chart kinds",
      description:
        "List which Loom chart kinds (classic, odd charts, geo maps, GPU scenes) the current schema can support (and why others are blocked). " +
        "Use when choosing among pie vs bar vs scatter, etc.",
      inputSchema: z.object(dataInputFields),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      let profile;
      try {
        profile = resolveProfile(args);
      } catch (e) {
        return profileToolError(e instanceof Error ? e.message : "Invalid input");
      }
      const kinds = CHART_KIND_OPTIONS.map((opt) => {
        const support = chartKindDataSupport(profile.columns, opt.value);
        return { kind: opt.value, label: opt.label, ok: support.ok, reason: support.reason || null };
      });
      const ok = kinds.filter((k) => k.ok).map((k) => k.label);
      const no = kinds.filter((k) => !k.ok);
      return {
        content: [
          {
            type: "text" as const,
            text:
              `Supported: ${ok.join(", ") || "none"}.` +
              (no.length
                ? ` Blocked: ${no
                    .slice(0, 6)
                    .map((k) => `${k.label} (${k.reason})`)
                    .join("; ")}`
                : ""),
          },
        ],
        structuredContent: { kinds, columns: profile.columns.map((c) => c.name) },
      };
    },
  );

  server.registerTool(
    "build_chart",
    {
      title: "Build chart spec",
      description:
        "Build a Loom/Vega-Lite chart for a specific kind and encodings (x, y, color, size), with sample rows inlined as data. " +
        "Kinds cover classic charts plus odd charts, geo maps and GPU scenes. Use after recommend_charts when the user picks a type or fields.",
      inputSchema: z.object({
        ...dataInputFields,
        kind: z.enum(CHART_KIND_VALUES).describe("Loom chart kind"),
        xField: z.string(),
        yField: z.string().nullable().optional(),
        colorField: z.string().nullable().optional(),
        sizeField: z
          .string()
          .nullable()
          .optional()
          .describe("Omit to let bubble/dumbbell pick a size column; null to clear"),
        fileName: z.string().optional(),
        sourceKind: z.string().optional().describe("Optional live source kind for stateful #chart= links"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (args) => buildChartResult(args),
  );

  server.registerTool(
    "list_live_feeds",
    {
      title: "List live feeds",
      description: "Browse Loom's 64 live and polled open-data feeds (filterable by topic, geography, or natural-language query).",
      inputSchema: z.object({
        topic: z.string().optional(),
        geo: z.string().optional(),
        query: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (args) =>
      listLiveFeedsResult({
        topic: args.topic as SourceTopic | undefined,
        geo: args.geo as SourceGeo | undefined,
        query: args.query,
        limit: args.limit,
      }),
  );

  server.registerTool(
    "query_live_feed",
    {
      title: "Query live feed",
      description: "Fetch rows from any of Loom's 64 live feeds via /api/source/<kind> with optional filter, sort, limit, and a stateful Loom #chart= link.",
      inputSchema: z.object({
        kind: z.string().describe("Live feed kind from list_live_feeds"),
        filterColumn: z.string().optional(),
        filterValue: z.string().optional(),
        sortColumn: z.string().optional(),
        sortDir: z.enum(["asc", "desc"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (args) => queryLiveFeedResult(args),
  );

  server.registerTool(
    "search_open_data",
    {
      title: "Search open data catalog",
      description: "Search Loom's curated open-data packs and 64 live feeds using semantic synonyms and topic facets.",
      inputSchema: z.object({
        query: z.string().optional(),
        topic: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (args) =>
      searchOpenDataResult({
        query: args.query,
        topic: args.topic as SourceTopic | undefined,
        limit: args.limit,
      }),
  );

  server.registerTool(
    "whats_interesting",
    {
      title: "What's interesting right now",
      description: "Surface top signal-scored findings across healthy live feeds with grounded headlines and Loom #chart= deep links.",
      inputSchema: z.object({
        topic: z.string().optional(),
        limit: z.number().int().min(1).max(10).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (args) =>
      whatsInterestingResult({
        topic: args.topic as SourceTopic | undefined,
        limit: args.limit,
      }),
  );

  server.registerResource(
    "live-feed",
    new ResourceTemplate("loom://feeds/{kind}", {
      list: async () => ({
        resources: SOURCE_DEFS.map((d) => ({
          uri: `loom://feeds/${d.kind}`,
          name: d.label,
          description: d.description,
          mimeType: "application/json",
        })),
      }),
    }),
    { mimeType: "application/json", description: "Snapshot of a Loom live feed" },
    async (uri, vars) => {
      const kind = String(vars.kind ?? "");
      const res = await queryLiveFeedResult({ kind, limit: 25 });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify("structuredContent" in res ? res.structuredContent : { error: kind }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "open_loom",
    {
      title: "Open Loom",
      description:
        "Return a deep link to the Loom data storyteller at loom.ibm.io (including stateful #chart= links when chart/feed params are provided).",
      inputSchema: z.object({
        sourceKind: z.string().optional().describe("Optional live feed kind"),
        chartKind: z.enum(CHART_KIND_VALUES).optional().describe("Optional chart kind"),
        xField: z.string().optional(),
        yField: z.string().nullable().optional(),
        colorField: z.string().nullable().optional(),
        title: z.string().optional(),
        note: z.string().optional().describe("Optional short note to include in the reply"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async ({ sourceKind, chartKind, xField, yField, colorField, title, note }) => {
      const deepUrl =
        chartKind && xField
          ? buildStatefulChartUrl({
              src: sourceKind ? `stream://${sourceKind}` : "file:data.csv",
              kind: chartKind,
              xField,
              yField,
              colorField,
              title,
            })
          : sourceKind
            ? `${LOOM_URL}?source=${encodeURIComponent(sourceKind)}`
            : LOOM_URL;
      return {
        content: [
          {
            type: "text" as const,
            text:
              `Open Loom: ${deepUrl}` +
              (note ? ` — ${note}` : " — mount data, pick a chart story, export PNG/SVG."),
          },
        ],
        structuredContent: { url: deepUrl },
      };
    },
  );

  return server;
}

const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
  corsOptions: {
    origin: "*",
    methods: "GET, POST, OPTIONS",
    headers: "Content-Type, Authorization, Mcp-Session-Id",
  },
});

const MCP_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

const MCP_HTML_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https:; frame-ancestors 'self'; base-uri 'self'; object-src 'none'";

const MCP_MAX_BODY_BYTES = 2 * 1024 * 1024;
const mcpRateBuckets = new Map<string, { count: number; resetAt: number }>();

/** Read POST body up to maxBytes; cancels the stream when the cap is exceeded. */
async function readMcpBodyUpTo(request: Request, maxBytes: number): Promise<ArrayBuffer | "too-large"> {
  const cl = request.headers.get("Content-Length");
  if (cl) {
    const n = Number(cl);
    if (Number.isFinite(n) && n > maxBytes) return "too-large";
  }
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      return "too-large";
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer;
}

function allowMcpRequest(ip: string, limit = 120, windowMs = 60_000): boolean {
  const now = Date.now();
  if (mcpRateBuckets.size > 1000) {
    for (const [k, v] of mcpRateBuckets) {
      if (now > v.resetAt) mcpRateBuckets.delete(k);
    }
  }
  const b = mcpRateBuckets.get(ip);
  if (!b || now > b.resetAt) {
    mcpRateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (b.count >= limit) return false;
  b.count += 1;
  return true;
}

function htmlResponse(html: string, csp = MCP_HTML_CSP): Response {
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": csp,
      ...MCP_SECURITY_HEADERS,
    },
  });
}

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(MCP_SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const worker: ExportedHandler<Env> = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/demo") {
      return htmlResponse(demoHtml);
    }
    if (url.pathname === "/demo/chat") {
      return htmlResponse(demoChatHtml);
    }
    if (url.pathname === "/preview-widget.js") {
      return new Response(previewWidgetJs, {
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (url.pathname === "/preview") {
      let seed: Record<string, unknown> | undefined;
      const raw = url.searchParams.get("seed");
      if (raw && raw.length <= 32_768) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            seed = parsed as Record<string, unknown>;
          }
        } catch {
          seed = undefined;
        }
      }
      return htmlResponse(
        widgetDocument(seed),
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https:; base-uri 'none'; object-src 'none'",
      );
    }
    if (url.pathname === "/privacy") {
      return htmlResponse(privacyHtml);
    }
    if (url.pathname === "/terms") {
      return htmlResponse(termsHtml);
    }
    if (url.pathname === "/.well-known/openai-apps-challenge") {
      const token = env.OPENAI_APPS_CHALLENGE;
      if (!token) {
        return new Response(
          "Domain verification token not configured. Set OPENAI_APPS_CHALLENGE in wrangler.",
          { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", ...MCP_SECURITY_HEADERS } },
        );
      }
      return new Response(token, {
        headers: { "Content-Type": "text/plain; charset=utf-8", ...MCP_SECURITY_HEADERS },
      });
    }

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(
        JSON.stringify({
          name: "Loom Storyteller MCP",
          version: "1.0.0",
          mcp: `${url.origin}/mcp`,
          demo: `${url.origin}/demo`,
          demoChat: `${url.origin}/demo/chat`,
          preview: `${url.origin}/preview`,
          privacy: `${url.origin}/privacy`,
          terms: `${url.origin}/terms`,
          site: LOOM_URL,
          tools: [
            "profile_data",
            "recommend_charts",
            "list_chart_kinds",
            "build_chart",
            "list_live_feeds",
            "query_live_feed",
            "search_open_data",
            "whats_interesting",
            "open_loom",
          ],
        }),
        {
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            ...MCP_SECURITY_HEADERS,
          },
        },
      );
    }

    let mcpRequest = request;
    if (request.method === "POST") {
      const ip =
        request.headers.get("CF-Connecting-IP") ||
        request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
        "unknown";
      const allowed = env.MCP_RATE_LIMITER
        ? (await env.MCP_RATE_LIMITER.limit({ key: ip })).success
        : allowMcpRequest(ip);
      if (!allowed) {
        return new Response(JSON.stringify({ error: "Too many MCP requests — try again shortly" }), {
          status: 429,
          headers: { "Content-Type": "application/json", ...MCP_SECURITY_HEADERS },
        });
      }
      const body = await readMcpBodyUpTo(request, MCP_MAX_BODY_BYTES);
      if (body === "too-large") {
        return new Response(JSON.stringify({ error: "MCP request payload too large (2MB max)" }), {
          status: 413,
          headers: { "Content-Type": "application/json", ...MCP_SECURITY_HEADERS },
        });
      }
      mcpRequest = new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body,
      });
    }

    const res = await mcpHandler(mcpRequest, env, ctx);
    return withSecurityHeaders(res);
  },
};

export default worker;

interface Env {
  OPENAI_APPS_CHALLENGE?: string;
  MCP_RATE_LIMITER?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
}
