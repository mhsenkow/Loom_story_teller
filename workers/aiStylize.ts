// =================================================================
// Loom Worker — POST /api/ai-stylize (Workers AI image edit / img2img)
// =================================================================
// Takes a rendered chart PNG + prompt and returns a stylized image
// (a pie as a real pie, bars as layer cakes…). Used by the "AI stylize"
// dialog when the "Loom cloud" backend is selected.
//
// Requires a Workers AI binding named `AI` in wrangler.jsonc:
//   "ai": { "binding": "AI" }
// Without it the route answers 503 and the client suggests ComfyUI.
//
// Guards: approved browser Origin (same gate as /api/fetch-csv), per-IP
// rate limits (burst + daily), base64 size cap, PNG/JPEG magic check,
// dimensions clamped to 256–1024.
// =================================================================

import { clientIp, rateLimitAllow, type Env } from "./workerHttp";

/** Default engine: FLUX.2 [klein] 4B — unified generate + edit, fast. */
export const AI_STYLIZE_FLUX_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
/** Fallback engine: classic SD 1.5 img2img with denoise strength. */
export const AI_STYLIZE_SD15_MODEL = "@cf/runwayml/stable-diffusion-v1-5-img2img";

export const AI_STYLIZE_MAX_B64 = 6_000_000;
const MAX_PROMPT = 2000;

/** Minimal Workers AI binding surface we call (avoids model-map typing churn). */
export interface WorkersAiLike {
  run(model: string, inputs: unknown, options?: unknown): Promise<unknown>;
}

export type AiStylizeEnv = Env & { AI?: WorkersAiLike };

export interface AiStylizeDeps {
  /** Browser Origin / Sec-Fetch-Site gate decided by the router. */
  authorized: boolean;
  reply: (body: unknown, status?: number) => Response;
}

interface StylizeBody {
  prompt: string;
  negative_prompt: string;
  image: Uint8Array;
  width: number;
  height: number;
  seed: number;
  strength: number;
  engine: "flux" | "sd15";
}

export function sniffImageMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}

function b64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64.replace(/^data:image\/[a-z]+;base64,/, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

function clampDim(v: unknown): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : 768;
  return Math.max(256, Math.min(1024, Math.round(n / 8) * 8));
}

/** Validates + normalizes the JSON body. Returns an error string on failure. */
export function parseStylizeBody(raw: unknown): StylizeBody | { error: string; status: number } {
  if (!raw || typeof raw !== "object") return { error: "Expected JSON body", status: 400 };
  const r = raw as Record<string, unknown>;
  const prompt = typeof r.prompt === "string" ? r.prompt.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : "";
  if (!prompt) return { error: "Missing prompt", status: 400 };
  if (prompt.length > MAX_PROMPT) return { error: "Prompt too long", status: 400 };
  const b64 = typeof r.image_b64 === "string" ? r.image_b64 : "";
  if (!b64) return { error: "Missing image_b64", status: 400 };
  if (b64.length > AI_STYLIZE_MAX_B64) return { error: "Image too large", status: 413 };
  const image = b64ToBytes(b64);
  if (!image || !sniffImageMime(image)) return { error: "Image must be PNG, JPEG, or WebP", status: 400 };
  const neg = typeof r.negative_prompt === "string" ? r.negative_prompt.slice(0, MAX_PROMPT) : "";
  const seedRaw = typeof r.seed === "number" && Number.isFinite(r.seed) ? Math.floor(r.seed) : Math.floor(Math.random() * 1e9);
  const strengthRaw = typeof r.strength === "number" && Number.isFinite(r.strength) ? r.strength : 0.55;
  return {
    prompt,
    negative_prompt: neg,
    image,
    width: clampDim(r.width),
    height: clampDim(r.height),
    seed: Math.abs(seedRaw) % 2_147_483_647,
    strength: Math.min(0.95, Math.max(0.1, strengthRaw)),
    engine: r.engine === "sd15" ? "sd15" : "flux",
  };
}

async function streamToBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function runFlux(ai: WorkersAiLike, b: StylizeBody): Promise<Uint8Array> {
  const form = new FormData();
  form.append("prompt", b.prompt);
  form.append("input_image_0", new Blob([b.image], { type: sniffImageMime(b.image) ?? "image/png" }), "chart.png");
  form.append("width", String(b.width));
  form.append("height", String(b.height));
  form.append("seed", String(b.seed));
  // Serialize to a multipart stream the binding forwards as-is.
  const req = new Request("https://loom.internal/ai-stylize", { method: "POST", body: form });
  const out = (await ai.run(AI_STYLIZE_FLUX_MODEL, {
    multipart: { body: req.body, contentType: req.headers.get("content-type") ?? "multipart/form-data" },
  })) as { image?: string } | null;
  const bytes = out?.image ? b64ToBytes(out.image) : null;
  if (!bytes) throw new Error("FLUX returned no image");
  return bytes;
}

async function runSd15(ai: WorkersAiLike, b: StylizeBody): Promise<Uint8Array> {
  const out = await ai.run(AI_STYLIZE_SD15_MODEL, {
    prompt: b.prompt.slice(0, 900),
    negative_prompt: b.negative_prompt,
    image: Array.from(b.image),
    strength: b.strength,
    num_steps: 20,
    guidance: 7.5,
    seed: b.seed,
    width: b.width,
    height: b.height,
  });
  if (out instanceof ReadableStream) return streamToBytes(out as ReadableStream<Uint8Array>);
  if (out instanceof Uint8Array) return out;
  if (out instanceof ArrayBuffer) return new Uint8Array(out);
  const img = (out as { image?: string } | null)?.image;
  const bytes = img ? b64ToBytes(img) : null;
  if (!bytes) throw new Error("SD img2img returned no image");
  return bytes;
}

export async function handleAiStylize(request: Request, env: AiStylizeEnv, deps: AiStylizeDeps): Promise<Response> {
  const { reply } = deps;
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (!deps.authorized) return reply({ error: "Forbidden origin" }, 403);
  if (!env.AI) return reply({ error: "AI stylize is not configured (missing Workers AI binding)" }, 503);

  const len = Number(request.headers.get("Content-Length") ?? "0");
  if (len > AI_STYLIZE_MAX_B64 + 16_384) return reply({ error: "Image too large" }, 413);

  const ip = clientIp(request);
  if (!(await rateLimitAllow(env, "ai-stylize", ip, 6, 600_000))) {
    return reply({ error: "Too many stylize requests — try again in a few minutes" }, 429);
  }
  if (!(await rateLimitAllow(env, "ai-stylize-day", ip, 40, 86_400_000))) {
    return reply({ error: "Daily stylize limit reached" }, 429);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return reply({ error: "Invalid JSON" }, 400);
  }
  const parsed = parseStylizeBody(raw);
  if ("error" in parsed) return reply({ error: parsed.error }, parsed.status);

  const model = parsed.engine === "sd15" ? AI_STYLIZE_SD15_MODEL : AI_STYLIZE_FLUX_MODEL;
  try {
    const bytes = parsed.engine === "sd15" ? await runSd15(env.AI, parsed) : await runFlux(env.AI, parsed);
    const mime = sniffImageMime(bytes) ?? "image/png";
    return reply({ image_b64: bytesToB64(bytes), mime, model, seed: parsed.seed });
  } catch (err) {
    console.error(JSON.stringify({ event: "ai_stylize_error", model, err: err instanceof Error ? err.message : String(err) }));
    return reply({ error: "The image model failed — try another seed or engine" }, 502);
  }
}
