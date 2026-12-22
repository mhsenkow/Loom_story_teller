import { describe, expect, it, vi } from "vitest";
import {
  AI_STYLIZE_FLUX_MODEL,
  AI_STYLIZE_SD15_MODEL,
  handleAiStylize,
  parseStylizeBody,
  sniffImageMime,
  type AiStylizeEnv,
} from "../aiStylize";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const pngB64 = btoa(String.fromCharCode(...PNG));

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function req(body: unknown, ip = "1.2.3.4"): Request {
  return new Request("https://loom.test/api/ai-stylize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
    body: JSON.stringify(body),
  });
}

function env(ai?: AiStylizeEnv["AI"]): AiStylizeEnv {
  return { ASSETS: { fetch: async () => new Response("") }, AI: ai } as AiStylizeEnv;
}

describe("parseStylizeBody", () => {
  it("validates and clamps", () => {
    const r = parseStylizeBody({ prompt: "pie\n", image_b64: pngB64, width: 5000, height: 10, seed: -3, strength: 9 });
    expect("error" in r).toBe(false);
    if ("error" in r) return;
    expect(r.prompt).toBe("pie");
    expect(r.width).toBe(1024);
    expect(r.height).toBe(256);
    expect(r.seed).toBe(3);
    expect(r.strength).toBe(0.95);
    expect(r.engine).toBe("flux");
  });

  it("rejects bad input", () => {
    expect(parseStylizeBody(null)).toMatchObject({ status: 400 });
    expect(parseStylizeBody({ prompt: "", image_b64: pngB64 })).toMatchObject({ error: "Missing prompt" });
    expect(parseStylizeBody({ prompt: "p" })).toMatchObject({ error: "Missing image_b64" });
    expect(parseStylizeBody({ prompt: "p", image_b64: btoa("GIF89a....") })).toMatchObject({ status: 400 });
    expect(parseStylizeBody({ prompt: "p", image_b64: "x".repeat(6_000_001) })).toMatchObject({ status: 413 });
    expect(parseStylizeBody({ prompt: "p".repeat(2001), image_b64: pngB64 })).toMatchObject({ error: "Prompt too long" });
  });

  it("sniffs mime types", () => {
    expect(sniffImageMime(PNG)).toBe("image/png");
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe("image/jpeg");
    expect(sniffImageMime(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("handleAiStylize", () => {
  it("rejects non-POST, bad origin, and missing binding", async () => {
    const get = new Request("https://loom.test/api/ai-stylize");
    expect((await handleAiStylize(get, env(), { authorized: true, reply })).status).toBe(405);
    expect((await handleAiStylize(req({}), env(), { authorized: false, reply })).status).toBe(403);
    expect((await handleAiStylize(req({}), env(), { authorized: true, reply })).status).toBe(503);
  });

  it("runs FLUX via multipart and returns base64 image", async () => {
    const run = vi.fn(async (_model: string, inputs: unknown) => {
      const mp = (inputs as { multipart: { body: ReadableStream; contentType: string } }).multipart;
      expect(mp.contentType).toMatch(/multipart\/form-data/);
      const text = await new Response(mp.body).text();
      expect(text).toContain("input_image_0");
      return { image: pngB64 };
    });
    const res = await handleAiStylize(req({ prompt: "a pie", image_b64: pngB64, seed: 4 }, "9.9.9.1"), env({ run }), { authorized: true, reply });
    expect(res.status).toBe(200);
    const j = (await res.json()) as { image_b64: string; mime: string; model: string; seed: number };
    expect(run.mock.calls[0]![0]).toBe(AI_STYLIZE_FLUX_MODEL);
    expect(j).toMatchObject({ image_b64: pngB64, mime: "image/png", model: AI_STYLIZE_FLUX_MODEL, seed: 4 });
  });

  it("runs SD 1.5 img2img with strength and stream output", async () => {
    const run = vi.fn(async (_m: string, inputs: unknown) => {
      expect((inputs as { strength: number }).strength).toBe(0.4);
      expect(Array.isArray((inputs as { image: number[] }).image)).toBe(true);
      return new Response(PNG).body;
    });
    const res = await handleAiStylize(
      req({ prompt: "a pie", image_b64: pngB64, engine: "sd15", strength: 0.4 }, "9.9.9.2"),
      env({ run }),
      { authorized: true, reply },
    );
    expect(res.status).toBe(200);
    expect(run.mock.calls[0]![0]).toBe(AI_STYLIZE_SD15_MODEL);
  });

  it("maps model failure to 502 and bad body to 400", async () => {
    const run = vi.fn(async () => {
      throw new Error("boom");
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await handleAiStylize(req({ prompt: "p", image_b64: pngB64 }, "9.9.9.3"), env({ run }), { authorized: true, reply })).status).toBe(502);
    expect((await handleAiStylize(req({ prompt: "" }, "9.9.9.4"), env({ run }), { authorized: true, reply })).status).toBe(400);
    spy.mockRestore();
  });

  it("rate limits bursts per IP", async () => {
    const run = vi.fn(async () => ({ image: pngB64 }));
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      statuses.push((await handleAiStylize(req({ prompt: "p", image_b64: pngB64 }, "7.7.7.7"), env({ run }), { authorized: true, reply })).status);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(6);
    expect(statuses.slice(-1)[0]).toBe(429);
  });
});
