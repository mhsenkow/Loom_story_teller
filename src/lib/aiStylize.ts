// =================================================================
// Loom — AI stylize: run a rendered chart PNG through an image model
// =================================================================
// A pie becomes a baked pie, bars become layer cakes, a line becomes a
// chalk sketch — while the data shapes stay put. Three backends:
//
//   - "worker"  — Loom Worker `/api/ai-stylize` → Cloudflare Workers AI
//                 (FLUX.2 [klein] image edit; SD 1.5 img2img fallback).
//   - "comfyui" — local ComfyUI (img2img + ControlNet canny workflow).
//   - "openai"  — OpenAI-compatible `/v1/images/edits` (bring your own key).
//
// Honesty: every output is stamped "AI-stylized — shapes approximate", and
// the optional data overlay redraws the true labels + values crisply on top
// of the generated image so numbers never come from the model.
//
// Privacy: settings (backend, URLs, model names, preset) live in
// localStorage. The optional OpenAI key follows aiProvider.ts policy —
// sessionStorage by default, localStorage only on "Remember on this device",
// never in workspace exports.
// =================================================================

import { apiUrl } from "./openDataCatalog";

// -----------------------------------------------------------------
// Types
// -----------------------------------------------------------------

export type StylizeBackend = "worker" | "comfyui" | "openai";

export const STYLIZE_BACKEND_LABELS: Record<StylizeBackend, string> = {
  worker: "Loom cloud (Cloudflare Workers AI)",
  comfyui: "Local ComfyUI (offline)",
  openai: "OpenAI-compatible images API (your key)",
};

/** Coarse mark family, used to pick a material metaphor per preset. */
export type MarkFamily = "radial" | "bars" | "lines" | "area" | "points" | "map" | "other";

export interface StylePreset {
  id: string;
  label: string;
  /** One-line description for the picker. */
  blurb: string;
  /** Overall look; placed after the per-family metaphor. */
  style: string;
  /** What each mark family should become. Falls back to `other`. */
  metaphors: Partial<Record<MarkFamily, string>>;
  negative: string;
  /** img2img denoise strength (0–1). Lower keeps shapes; higher stylizes harder. */
  strength: number;
}

const BASE_NEGATIVE =
  "distorted proportions, extra slices, extra bars, merged shapes, moved shapes, garbled text, watermark, logo, signature, blurry, lowres, jpeg artifacts";

export const STYLE_PRESETS: readonly StylePreset[] = [
  {
    id: "baked",
    label: "Baked goods",
    blurb: "Pies become real pies, bars become layer cakes",
    style: "photorealistic food photography, overhead studio shot, soft window light, shallow depth of field, appetizing",
    metaphors: {
      radial: "a real freshly baked fruit pie cut into wedges, each wedge exactly matching the slice angles, golden flaky crust, each slice a different filling",
      bars: "a row of real layer cakes and stacked pastries, each cake height exactly matching its bar height, frosting layers",
      lines: "a piped icing line drawn across a baking sheet, following the exact path of the line",
      area: "a sheet cake whose frosting surface follows the exact outline of the filled area",
      points: "macarons and cookies placed exactly where each point is, on parchment paper",
      map: "a giant decorated cookie shaped like the map, regions iced in different colors",
      other: "pastries and baked goods arranged exactly into the shapes of the chart",
    },
    negative: BASE_NEGATIVE,
    strength: 0.62,
  },
  {
    id: "watercolor",
    label: "Watercolor",
    blurb: "Loose washes on cold-press paper",
    style: "delicate watercolor painting on textured cold-press paper, soft pigment blooms, visible paper grain, hand-painted",
    metaphors: {
      radial: "a watercolor painted pie chart, each wedge a different wash of color",
      bars: "watercolor painted bars with soft wet edges",
      lines: "a watercolor brush stroke tracing the exact line",
      other: "watercolor painted chart shapes",
    },
    negative: BASE_NEGATIVE,
    strength: 0.5,
  },
  {
    id: "stained-glass",
    label: "Stained glass",
    blurb: "Lead lines and glowing glass panes",
    style: "cathedral stained glass window, thick dark lead came outlines, glowing translucent colored glass, backlit",
    metaphors: {
      radial: "a circular rose window where each wedge is a pane of colored glass",
      bars: "tall stained glass panes, one per bar, each pane exactly the bar's height",
      other: "stained glass panes following the chart shapes",
    },
    negative: BASE_NEGATIVE,
    strength: 0.58,
  },
  {
    id: "embroidery",
    label: "Embroidery",
    blurb: "Satin-stitched on linen in a hoop",
    style: "hand embroidery on natural linen fabric, satin stitch and backstitch, visible thread texture, cozy craft photo",
    metaphors: {
      radial: "an embroidered circle where each wedge is filled with a different color satin stitch",
      bars: "embroidered bars filled with satin stitch, each bar exactly its original height",
      lines: "a backstitched thread line following the exact path",
      points: "french knots placed at each point",
      other: "embroidered chart shapes",
    },
    negative: BASE_NEGATIVE,
    strength: 0.55,
  },
  {
    id: "chalkboard",
    label: "Chalkboard sketch",
    blurb: "Hand-drawn chalk on a slate board",
    style: "hand-drawn chalk sketch on a dark green school chalkboard, dusty chalk texture, slightly smudged",
    metaphors: {
      lines: "a chalk line tracing the exact path",
      other: "chalk-drawn chart shapes with hatched fills",
    },
    negative: BASE_NEGATIVE,
    strength: 0.55,
  },
  {
    id: "claymation",
    label: "Claymation",
    blurb: "Plasticine shapes, stop-motion lighting",
    style: "claymation stop-motion scene, handmade plasticine with fingerprints, soft studio lighting, miniature set",
    metaphors: {
      radial: "a round plasticine disc cut into wedges, each wedge a different clay color",
      bars: "plasticine blocks standing side by side, each block exactly its bar height",
      points: "small clay balls placed exactly at each point",
      other: "plasticine shapes matching the chart",
    },
    negative: BASE_NEGATIVE,
    strength: 0.6,
  },
  {
    id: "poster",
    label: "Infographic poster",
    blurb: "Clean editorial illustration",
    style: "clean modern editorial infographic illustration, flat vector shapes, subtle grain, balanced negative space, magazine quality",
    metaphors: {
      other: "the same chart redrawn as a polished editorial infographic, identical proportions",
    },
    negative: `${BASE_NEGATIVE}, photo, 3d render`,
    strength: 0.42,
  },
] as const;

export const CUSTOM_PRESET_ID = "custom";

export function findStylePreset(id: string | null | undefined): StylePreset {
  return STYLE_PRESETS.find((p) => p.id === id) ?? STYLE_PRESETS[0]!;
}

// -----------------------------------------------------------------
// Chart semantics
// -----------------------------------------------------------------

export interface ChartSemanticItem {
  label: string;
  value: number;
}

export interface ChartSemantics {
  kind: string;
  title: string;
  xLabel: string | null;
  yLabel: string | null;
  /** "sum" of yField per category, or "count" of rows when there is no numeric y. */
  aggregate: "sum" | "count";
  items: ChartSemanticItem[];
  /** Categories beyond `items` folded into this count (not drawn). */
  otherCount: number;
}

const RADIAL_KINDS = /^(pie|donut|arc|radial|rose|sunburst|nightingale|polar|gauge|radar|clock|coxcomb)/i;
const BAR_KINDS = /(bar|column|histogram|lollipop|waterfall|bullet|pyramid|funnel|stack|treemap|mosaic|marimekko|waffle|dumbbell)/i;
const LINE_KINDS = /(line|slope|bump|spark|step|trail|parallel|path|sankey|chord)/i;
const AREA_KINDS = /(area|stream|ridge|density|violin|horizon|joy)/i;
const POINT_KINDS = /(scatter|strip|dot|bubble|beeswarm|hexbin|firefly|swarm|point)/i;
const MAP_KINDS = /(map|geo|globe|choropleth)/i;

/** Classifies a chart kind into a mark family for metaphor selection. */
export function markFamilyForKind(kind: string): MarkFamily {
  if (!kind) return "other";
  if (MAP_KINDS.test(kind)) return "map";
  if (RADIAL_KINDS.test(kind)) return "radial";
  if (LINE_KINDS.test(kind)) return "lines";
  if (AREA_KINDS.test(kind)) return "area";
  if (BAR_KINDS.test(kind)) return "bars";
  if (POINT_KINDS.test(kind)) return "points";
  return "other";
}

export interface SemanticsChartInput {
  kind: string;
  title?: string | null;
  xField?: string | null;
  yField?: string | null;
}

export interface SemanticsSampleInput {
  columns: string[];
  rows: (string | number | boolean | null)[][];
}

function toFiniteNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Summarizes the active chart as category → value pairs (top `maxItems` by
 * absolute value). Used both in the prompt and for the honest data overlay.
 */
export function extractChartSemantics(
  chart: SemanticsChartInput,
  sample: SemanticsSampleInput | null | undefined,
  maxItems = 10,
): ChartSemantics {
  const base: ChartSemantics = {
    kind: chart.kind,
    title: (chart.title ?? "").trim(),
    xLabel: chart.xField ?? null,
    yLabel: chart.yField ?? null,
    aggregate: "count",
    items: [],
    otherCount: 0,
  };
  if (!sample || !chart.xField) return base;
  const xi = sample.columns.indexOf(chart.xField);
  if (xi < 0) return base;
  const yi = chart.yField ? sample.columns.indexOf(chart.yField) : -1;
  const yNumeric =
    yi >= 0 && sample.rows.some((r) => toFiniteNumber(r[yi]) !== null);
  const totals = new Map<string, number>();
  for (const row of sample.rows) {
    const rawX = row[xi];
    if (rawX === null || rawX === undefined || rawX === "") continue;
    const key = String(rawX).slice(0, 60);
    const inc = yNumeric ? toFiniteNumber(row[yi]) : 1;
    if (inc === null) continue;
    totals.set(key, (totals.get(key) ?? 0) + inc);
  }
  const sorted = [...totals.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const cap = Math.max(1, Math.floor(maxItems));
  return {
    ...base,
    aggregate: yNumeric ? "sum" : "count",
    items: sorted.slice(0, cap),
    otherCount: Math.max(0, sorted.length - cap),
  };
}

// -----------------------------------------------------------------
// Prompt builder
// -----------------------------------------------------------------

export interface StylizePromptInput {
  presetId: string;
  customPrompt?: string;
  semantics: ChartSemantics;
}

export interface StylizePrompt {
  prompt: string;
  negativePrompt: string;
  strength: number;
}

const PROMPT_MAX_CHARS = 1500;

/** Plain-language value for prompts and the overlay (1.2K, 3.4M, 0.25). */
export function formatStylizeValue(v: number): string {
  if (!Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, "");
  if (a >= 1e9) return `${trim(v / 1e9)}B`;
  if (a >= 1e6) return `${trim(v / 1e6)}M`;
  if (a >= 1e4) return `${trim(v / 1e3)}K`;
  if (Number.isInteger(v)) return String(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1).replace(/\.0$/, "");
  return v.toPrecision(2);
}

function sanitizePromptText(s: string): string {
  // Strip control chars and collapse whitespace; prompts are plain text.
  return s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Builds the image-model prompt: material metaphor for the chart's mark family,
 * overall style, a hard instruction to keep geometry, and the data summary so
 * the model's labels stay plausible (the overlay is what guarantees accuracy).
 */
export function buildStylizePrompt(input: StylizePromptInput): StylizePrompt {
  const { semantics } = input;
  const family = markFamilyForKind(semantics.kind);
  const custom = sanitizePromptText(input.customPrompt ?? "");
  const usingCustom = input.presetId === CUSTOM_PRESET_ID;
  const preset = findStylePreset(usingCustom ? null : input.presetId);

  const parts: string[] = [];
  if (usingCustom) {
    parts.push(custom || "a beautiful stylized rendition of this chart");
  } else {
    const metaphor = preset.metaphors[family] ?? preset.metaphors.other ?? "";
    if (metaphor) parts.push(`Transform this ${semantics.kind} chart into ${metaphor}`);
    parts.push(preset.style);
    if (custom) parts.push(custom);
  }
  parts.push(
    "Keep the exact composition, layout, positions, sizes, angles and proportions of every shape from the input image; do not add or remove marks",
  );
  const title = sanitizePromptText(semantics.title);
  if (title) parts.push(`Chart title: "${title.slice(0, 80)}"`);
  if (semantics.items.length) {
    const what = semantics.aggregate === "sum" && semantics.yLabel ? semantics.yLabel : "count";
    const list = semantics.items
      .slice(0, 8)
      .map((it) => `${sanitizePromptText(it.label).slice(0, 24)} ${formatStylizeValue(it.value)}`)
      .join(", ");
    parts.push(`Data (${sanitizePromptText(what).slice(0, 30)} by ${sanitizePromptText(semantics.xLabel ?? "category").slice(0, 30)}): ${list}`);
  }
  parts.push("Any text should be short and legible, or omitted");

  let prompt = parts.join(". ").replace(/\.\./g, ".");
  if (prompt.length > PROMPT_MAX_CHARS) prompt = prompt.slice(0, PROMPT_MAX_CHARS);
  return {
    prompt,
    negativePrompt: usingCustom ? BASE_NEGATIVE : preset.negative,
    strength: usingCustom ? 0.55 : preset.strength,
  };
}

// -----------------------------------------------------------------
// Settings (no secrets here)
// -----------------------------------------------------------------

export const STYLIZE_SETTINGS_KEY = "loom-ai-stylize";
const STYLIZE_KEY_STORAGE_NAME = "loom-ai-stylize-key";

export interface StylizeSettings {
  backend: StylizeBackend;
  presetId: string;
  comfyBaseUrl: string;
  /** Optional checkpoint file name; empty → first checkpoint ComfyUI reports. */
  comfyCheckpoint: string;
  /** Optional ControlNet file name; empty → first name containing "canny". */
  comfyControlNet: string;
  openaiBaseUrl: string;
  openaiModel: string;
  /** Worker engine: FLUX.2 klein (edit) or SD 1.5 img2img. */
  workerEngine: "flux" | "sd15";
  keepOverlay: boolean;
}

export const DEFAULT_STYLIZE_SETTINGS: StylizeSettings = {
  backend: "worker",
  presetId: "baked",
  comfyBaseUrl: "http://127.0.0.1:8188",
  comfyCheckpoint: "",
  comfyControlNet: "",
  openaiBaseUrl: "https://api.openai.com",
  openaiModel: "gpt-image-1",
  workerEngine: "flux",
  keepOverlay: true,
};

function cleanUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const t = raw.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(t) ? t : fallback;
}

/** Normalizes untrusted stored settings (also used by tests). */
export function normalizeStylizeSettings(raw: unknown): StylizeSettings {
  const d = DEFAULT_STYLIZE_SETTINGS;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  const backend: StylizeBackend =
    r.backend === "comfyui" || r.backend === "openai" || r.backend === "worker" ? r.backend : d.backend;
  const presetId =
    typeof r.presetId === "string" && (r.presetId === CUSTOM_PRESET_ID || STYLE_PRESETS.some((p) => p.id === r.presetId))
      ? r.presetId
      : d.presetId;
  const str = (v: unknown, fb: string, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : fb);
  return {
    backend,
    presetId,
    comfyBaseUrl: cleanUrl(r.comfyBaseUrl, d.comfyBaseUrl),
    comfyCheckpoint: str(r.comfyCheckpoint, d.comfyCheckpoint),
    comfyControlNet: str(r.comfyControlNet, d.comfyControlNet),
    openaiBaseUrl: cleanUrl(r.openaiBaseUrl, d.openaiBaseUrl),
    openaiModel: str(r.openaiModel, d.openaiModel, 80) || d.openaiModel,
    workerEngine: r.workerEngine === "sd15" ? "sd15" : "flux",
    keepOverlay: typeof r.keepOverlay === "boolean" ? r.keepOverlay : d.keepOverlay,
  };
}

export function loadStylizeSettings(): StylizeSettings {
  if (typeof window === "undefined") return { ...DEFAULT_STYLIZE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STYLIZE_SETTINGS_KEY);
    return normalizeStylizeSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_STYLIZE_SETTINGS };
  }
}

export function saveStylizeSettings(s: StylizeSettings): void {
  if (typeof window === "undefined") return;
  try {
    // Explicit field list — never let a key slip into this object.
    const n = normalizeStylizeSettings(s);
    window.localStorage.setItem(STYLIZE_SETTINGS_KEY, JSON.stringify(n));
  } catch {
    /* ignore storage errors */
  }
}

export type StylizeKeyStorage = "session" | "local";

/** OpenAI-compatible key: sessionStorage unless the user opts into this device. */
export function readStylizeApiKey(): { apiKey: string; storage: StylizeKeyStorage } {
  if (typeof window === "undefined") return { apiKey: "", storage: "session" };
  try {
    const sess = window.sessionStorage.getItem(STYLIZE_KEY_STORAGE_NAME);
    if (sess?.trim()) return { apiKey: sess.trim(), storage: "session" };
    const local = window.localStorage.getItem(STYLIZE_KEY_STORAGE_NAME);
    if (local?.trim()) return { apiKey: local.trim(), storage: "local" };
  } catch {
    /* ignore */
  }
  return { apiKey: "", storage: "session" };
}

export function writeStylizeApiKey(apiKey: string, storage: StylizeKeyStorage): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STYLIZE_KEY_STORAGE_NAME);
    window.localStorage.removeItem(STYLIZE_KEY_STORAGE_NAME);
    const t = apiKey.trim();
    if (!t) return;
    if (storage === "local") window.localStorage.setItem(STYLIZE_KEY_STORAGE_NAME, t);
    else window.sessionStorage.setItem(STYLIZE_KEY_STORAGE_NAME, t);
  } catch {
    /* ignore */
  }
}

// -----------------------------------------------------------------
// Input image sizing
// -----------------------------------------------------------------

/** Fits (w,h) inside `maxSide`, rounded to multiples of `step` (diffusion latents). */
export function fitStylizeSize(w: number, h: number, maxSide = 1024, step = 64, minSide = 256): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: maxSide, height: maxSide };
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const round = (v: number) => Math.max(minSide, Math.min(maxSide, Math.round((v * scale) / step) * step));
  return { width: round(w), height: round(h) };
}

/** Nearest OpenAI gpt-image size string for an aspect ratio. */
export function openAiSizeFor(w: number, h: number): "1024x1024" | "1536x1024" | "1024x1536" {
  const r = w / Math.max(1, h);
  if (r > 1.25) return "1536x1024";
  if (r < 0.8) return "1024x1536";
  return "1024x1024";
}

export interface PreparedStylizeInput {
  blob: Blob;
  width: number;
  height: number;
  base64: string;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) {
    bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function base64ToBlob(b64: string, mime = "image/png"): Blob {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: mime });
}

export async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // decode() has rasterized; the element keeps its bitmap.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))), type);
  });
}

/** Rescales the chart PNG to model-friendly dimensions over the given background. */
export async function prepareStylizeInput(png: Blob, background: string, maxSide = 1024): Promise<PreparedStylizeInput> {
  const img = await loadImageFromBlob(png);
  const { width, height } = fitStylizeSize(img.naturalWidth, img.naturalHeight, maxSide);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await canvasToBlob(c);
  return { blob, width, height, base64: await blobToBase64(blob) };
}

// -----------------------------------------------------------------
// Request shaping (pure — unit tested)
// -----------------------------------------------------------------

export const AI_STYLIZE_ROUTE = "/api/ai-stylize";
/** Base64 cap the Worker enforces (~4.5 MB decoded). Client stays well under. */
export const AI_STYLIZE_MAX_B64 = 6_000_000;

export interface WorkerStylizeBody {
  prompt: string;
  negative_prompt: string;
  image_b64: string;
  width: number;
  height: number;
  seed: number;
  strength: number;
  engine: "flux" | "sd15";
}

export function buildWorkerStylizeBody(args: {
  prompt: StylizePrompt;
  input: Pick<PreparedStylizeInput, "base64" | "width" | "height">;
  seed: number;
  engine: "flux" | "sd15";
}): WorkerStylizeBody {
  return {
    prompt: args.prompt.prompt,
    negative_prompt: args.prompt.negativePrompt,
    image_b64: args.input.base64,
    width: args.input.width,
    height: args.input.height,
    seed: Math.max(0, Math.floor(args.seed)) % 2_147_483_647,
    strength: Math.min(0.95, Math.max(0.1, args.prompt.strength)),
    engine: args.engine,
  };
}

export interface ComfyWorkflowArgs {
  uploadedImageName: string;
  checkpoint: string;
  /** Null → plain img2img (no ControlNet). */
  controlNet: string | null;
  prompt: string;
  negativePrompt: string;
  seed: number;
  denoise: number;
  steps?: number;
  controlStrength?: number;
}

/**
 * ComfyUI API-format graph: LoadImage → Canny → ControlNet (keeps edges) +
 * VAEEncode(original) → KSampler(denoise) → SaveImage. Built-in nodes only
 * (Canny ships with ComfyUI core since mid-2023).
 */
export function buildComfyWorkflow(a: ComfyWorkflowArgs): Record<string, { class_type: string; inputs: Record<string, unknown> }> {
  const wf: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: a.checkpoint } },
    "2": { class_type: "LoadImage", inputs: { image: a.uploadedImageName } },
    "5": { class_type: "CLIPTextEncode", inputs: { text: a.prompt, clip: ["1", 1] } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: a.negativePrompt, clip: ["1", 1] } },
    "8": { class_type: "VAEEncode", inputs: { pixels: ["2", 0], vae: ["1", 2] } },
    "10": { class_type: "VAEDecode", inputs: { samples: ["9", 0], vae: ["1", 2] } },
    "11": { class_type: "SaveImage", inputs: { images: ["10", 0], filename_prefix: "loom_stylize" } },
  };
  let positive: unknown = ["5", 0];
  let negative: unknown = ["6", 0];
  if (a.controlNet) {
    wf["3"] = { class_type: "Canny", inputs: { image: ["2", 0], low_threshold: 0.2, high_threshold: 0.6 } };
    wf["4"] = { class_type: "ControlNetLoader", inputs: { control_net_name: a.controlNet } };
    wf["7"] = {
      class_type: "ControlNetApplyAdvanced",
      inputs: {
        positive: ["5", 0],
        negative: ["6", 0],
        control_net: ["4", 0],
        image: ["3", 0],
        strength: a.controlStrength ?? 0.9,
        start_percent: 0,
        end_percent: 0.9,
      },
    };
    positive = ["7", 0];
    negative = ["7", 1];
  }
  wf["9"] = {
    class_type: "KSampler",
    inputs: {
      model: ["1", 0],
      seed: Math.max(0, Math.floor(a.seed)),
      steps: a.steps ?? 24,
      cfg: 6.5,
      sampler_name: "dpmpp_2m",
      scheduler: "karras",
      positive,
      negative,
      latent_image: ["8", 0],
      // With ControlNet holding edges we can push the style harder.
      denoise: Math.min(0.95, Math.max(0.1, a.controlNet ? a.denoise + 0.15 : a.denoise)),
    },
  };
  return wf;
}

/** Picks a checkpoint / canny ControlNet from ComfyUI's /object_info lists. */
export function pickComfyModels(
  checkpoints: string[],
  controlNets: string[],
  prefer: { checkpoint?: string; controlNet?: string },
): { checkpoint: string | null; controlNet: string | null } {
  const ck = prefer.checkpoint && checkpoints.includes(prefer.checkpoint) ? prefer.checkpoint : checkpoints[0] ?? null;
  const cn =
    prefer.controlNet && controlNets.includes(prefer.controlNet)
      ? prefer.controlNet
      : controlNets.find((n) => /canny/i.test(n)) ?? null;
  return { checkpoint: ck, controlNet: cn };
}

/** Reads the list of choices for one input from a ComfyUI /object_info/<node> payload. */
export function comfyChoices(objectInfo: unknown, node: string, input: string): string[] {
  const nodeInfo = (objectInfo as Record<string, { input?: { required?: Record<string, unknown> } }> | null)?.[node];
  const spec = nodeInfo?.input?.required?.[input];
  if (!Array.isArray(spec)) return [];
  const first = spec[0];
  if (Array.isArray(first)) return first.filter((x): x is string => typeof x === "string");
  // Newer ComfyUI: ["COMBO", { options: [...] }]
  const opts = (spec[1] as { options?: unknown } | undefined)?.options;
  return Array.isArray(opts) ? opts.filter((x): x is string => typeof x === "string") : [];
}

// -----------------------------------------------------------------
// Data overlay layout (pure — unit tested)
// -----------------------------------------------------------------

export const AI_STYLIZE_DISCLOSURE = "AI-stylized — shapes approximate";

export interface OverlayRow {
  label: string;
  value: string;
  y: number;
}

export interface OverlayLayout {
  panel: { x: number; y: number; w: number; h: number } | null;
  title: { text: string; x: number; y: number } | null;
  rows: OverlayRow[];
  labelX: number;
  valueX: number;
  fontSize: number;
  stamp: { text: string; x: number; y: number; fontSize: number };
}

function ellipsize(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s;
}

/**
 * Lays out the honest data card (top-right) + the disclosure stamp
 * (bottom-left). Font scales with the image; rows cap to what fits.
 */
export function layoutDataOverlay(width: number, height: number, semantics: ChartSemantics, showData: boolean): OverlayLayout {
  const minSide = Math.max(1, Math.min(width, height));
  const stampSize = Math.max(10, Math.round(minSide * 0.022));
  const stamp = { text: AI_STYLIZE_DISCLOSURE, x: Math.round(stampSize * 0.8), y: height - Math.round(stampSize * 0.8), fontSize: stampSize };
  const empty: OverlayLayout = { panel: null, title: null, rows: [], labelX: 0, valueX: 0, fontSize: 0, stamp };
  if (!showData || semantics.items.length === 0) return empty;

  const fontSize = Math.max(11, Math.round(minSide * 0.028));
  const lineH = Math.round(fontSize * 1.45);
  const pad = Math.round(fontSize * 0.8);
  const titleText = semantics.title ? ellipsize(semantics.title, 40) : "";
  const titleH = titleText ? lineH + Math.round(fontSize * 0.2) : 0;
  const maxPanelH = Math.round(height * 0.62);
  const fitRows = Math.max(1, Math.floor((maxPanelH - pad * 2 - titleH) / lineH));
  const overflows = semantics.items.length > fitRows || semantics.otherCount > 0;
  // Reserve the last line for "+N more" when everything doesn't fit.
  const items = semantics.items.slice(0, overflows ? Math.max(1, fitRows - 1) : fitRows);
  const extra = semantics.items.length - items.length + semantics.otherCount;

  const labels = items.map((i) => ellipsize(i.label, 22));
  const values = items.map((i) => formatStylizeValue(i.value));
  const charW = fontSize * 0.56;
  const longestLabel = Math.max(...labels.map((l) => l.length), extra > 0 ? 8 : 0);
  const longestValue = Math.max(...values.map((v) => v.length));
  const contentW = Math.max(longestLabel + longestValue + 3, titleText.length) * charW;
  const panelW = Math.min(Math.round(width * 0.48), Math.round(contentW + pad * 2));
  const rowCount = items.length + (extra > 0 ? 1 : 0);
  const panelH = pad * 2 + titleH + rowCount * lineH;
  const margin = Math.round(minSide * 0.03);
  const panel = { x: width - panelW - margin, y: margin, w: panelW, h: panelH };

  const rows: OverlayRow[] = labels.map((label, i) => ({
    label,
    value: values[i]!,
    y: panel.y + pad + titleH + lineH * (i + 0.72),
  }));
  if (extra > 0) rows.push({ label: `+${extra} more`, value: "", y: panel.y + pad + titleH + lineH * (items.length + 0.72) });

  return {
    panel,
    title: titleText ? { text: titleText, x: panel.x + pad, y: panel.y + pad + lineH * 0.72 } : null,
    rows,
    labelX: panel.x + pad,
    valueX: panel.x + panel.w - pad,
    fontSize,
    stamp,
  };
}

export interface OverlayColors {
  panelBg: string;
  text: string;
  muted: string;
  border: string;
}

/** Composites the AI image + optional data overlay + disclosure stamp → PNG blob. */
export async function composeStylizedPng(
  aiImage: Blob,
  semantics: ChartSemantics,
  opts: { showData: boolean; colors: OverlayColors; fontFamily?: string },
): Promise<Blob> {
  const img = await loadImageFromBlob(aiImage);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, w, h);
  const L = layoutDataOverlay(w, h, semantics, opts.showData);
  const family = opts.fontFamily || "system-ui, sans-serif";
  const { colors } = opts;
  if (L.panel) {
    ctx.save();
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = colors.panelBg;
    const r = Math.round(L.fontSize * 0.5);
    ctx.beginPath();
    ctx.roundRect(L.panel.x, L.panel.y, L.panel.w, L.panel.h, r);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textBaseline = "alphabetic";
    if (L.title) {
      ctx.font = `600 ${L.fontSize}px ${family}`;
      ctx.fillStyle = colors.text;
      ctx.textAlign = "left";
      ctx.fillText(L.title.text, L.title.x, L.title.y);
    }
    for (const row of L.rows) {
      ctx.font = `400 ${L.fontSize}px ${family}`;
      ctx.textAlign = "left";
      ctx.fillStyle = row.value ? colors.text : colors.muted;
      ctx.fillText(row.label, L.labelX, row.y);
      if (row.value) {
        ctx.font = `600 ${L.fontSize}px ${family}`;
        ctx.textAlign = "right";
        ctx.fillText(row.value, L.valueX, row.y);
      }
    }
    ctx.restore();
  }
  // Disclosure stamp — always on.
  ctx.save();
  ctx.font = `500 ${L.stamp.fontSize}px ${family}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const tw = ctx.measureText(L.stamp.text).width;
  const sp = Math.round(L.stamp.fontSize * 0.4);
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = colors.panelBg;
  ctx.fillRect(L.stamp.x - sp, L.stamp.y - L.stamp.fontSize - sp * 0.5, tw + sp * 2, L.stamp.fontSize + sp * 1.5);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colors.text;
  ctx.fillText(L.stamp.text, L.stamp.x, L.stamp.y);
  ctx.restore();
  return canvasToBlob(c);
}

// -----------------------------------------------------------------
// Backends
// -----------------------------------------------------------------

export interface StylizeRunArgs {
  settings: StylizeSettings;
  prompt: StylizePrompt;
  input: PreparedStylizeInput;
  seed: number;
  apiKey?: string;
  signal?: AbortSignal;
}

export interface StylizeRunResult {
  image: Blob;
  model: string;
  warnings: string[];
}

export class StylizeError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message);
    this.name = "StylizeError";
  }
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

async function readError(res: Response): Promise<string> {
  try {
    const t = await res.text();
    try {
      const j = JSON.parse(t) as { error?: unknown };
      if (typeof j.error === "string") return j.error;
      if (j.error && typeof j.error === "object" && typeof (j.error as { message?: unknown }).message === "string") {
        return (j.error as { message: string }).message;
      }
    } catch {
      /* not JSON */
    }
    return t.slice(0, 300) || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function runWorker(a: StylizeRunArgs): Promise<StylizeRunResult> {
  const body = buildWorkerStylizeBody({ prompt: a.prompt, input: a.input, seed: a.seed, engine: a.settings.workerEngine });
  if (body.image_b64.length > AI_STYLIZE_MAX_B64) throw new StylizeError("Chart image is too large to send.");
  let res: Response;
  try {
    res = await fetch(apiUrl(AI_STYLIZE_ROUTE), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: a.signal,
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new StylizeError("Could not reach the Loom cloud.", "Check your connection, or switch to local ComfyUI.");
  }
  if (res.status === 429) throw new StylizeError("Stylize limit reached for now.", "Try again in a few minutes, or use local ComfyUI.");
  if (res.status === 503) throw new StylizeError("Cloud stylize is not enabled on this Loom server.", "The Worker needs a Workers AI binding named AI.");
  if (!res.ok) throw new StylizeError(await readError(res));
  const j = (await res.json()) as { image_b64?: string; mime?: string; model?: string };
  if (!j.image_b64) throw new StylizeError("The model returned no image.");
  return { image: base64ToBlob(j.image_b64, j.mime || "image/png"), model: j.model || "workers-ai", warnings: [] };
}

const COMFY_INSTALL_HINT =
  "In ComfyUI: put an SD 1.5 checkpoint in models/checkpoints and control_v11p_sd15_canny.pth in models/controlnet, then start ComfyUI with --enable-cors-header.";

async function comfyJson(base: string, path: string, init: RequestInit = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, init);
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new StylizeError(
      `Could not reach ComfyUI at ${base}.`,
      "Is ComfyUI running? Start it with --enable-cors-header so the browser may call it (the Loom web app only allows http://localhost / 127.0.0.1).",
    );
  }
  if (!res.ok) {
    const msg = await readError(res);
    throw new StylizeError(`ComfyUI ${path.split("?")[0]} failed: ${msg}`, COMFY_INSTALL_HINT);
  }
  return res.json();
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

async function runComfy(a: StylizeRunArgs): Promise<StylizeRunResult> {
  const base = a.settings.comfyBaseUrl.replace(/\/+$/, "");
  const signal = a.signal;
  const warnings: string[] = [];
  const [ckInfo, cnInfo] = await Promise.all([
    comfyJson(base, "/object_info/CheckpointLoaderSimple", { signal }),
    comfyJson(base, "/object_info/ControlNetLoader", { signal }).catch((e) => {
      if (isAbort(e)) throw e;
      return null;
    }),
  ]);
  const picked = pickComfyModels(
    comfyChoices(ckInfo, "CheckpointLoaderSimple", "ckpt_name"),
    comfyChoices(cnInfo, "ControlNetLoader", "control_net_name"),
    { checkpoint: a.settings.comfyCheckpoint, controlNet: a.settings.comfyControlNet },
  );
  if (!picked.checkpoint) throw new StylizeError("ComfyUI has no checkpoints installed.", COMFY_INSTALL_HINT);
  if (!picked.controlNet) {
    warnings.push("No canny ControlNet found — ran plain img2img, so shapes may drift. Install control_v11p_sd15_canny for tighter shapes.");
  }

  const form = new FormData();
  form.append("image", a.input.blob, `loom-stylize-${Date.now()}.png`);
  form.append("overwrite", "true");
  const up = (await comfyJson(base, "/upload/image", { method: "POST", body: form, signal })) as { name?: string; subfolder?: string };
  if (!up.name) throw new StylizeError("ComfyUI did not accept the chart image.");
  const imageName = up.subfolder ? `${up.subfolder}/${up.name}` : up.name;

  const workflow = buildComfyWorkflow({
    uploadedImageName: imageName,
    checkpoint: picked.checkpoint,
    controlNet: picked.controlNet,
    prompt: a.prompt.prompt,
    negativePrompt: a.prompt.negativePrompt,
    seed: a.seed,
    denoise: a.prompt.strength,
  });
  const clientId = `loom-${Math.random().toString(36).slice(2, 10)}`;
  const queued = (await comfyJson(base, "/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow, client_id: clientId }),
    signal,
  })) as { prompt_id?: string; node_errors?: Record<string, unknown> };
  if (!queued.prompt_id) {
    const missing = Object.keys(queued.node_errors ?? {}).join(", ");
    throw new StylizeError(`ComfyUI rejected the workflow${missing ? ` (nodes ${missing})` : ""}.`, COMFY_INSTALL_HINT);
  }
  const promptId = queued.prompt_id;
  const onAbort = () => {
    void fetch(`${base}/interrupt`, { method: "POST" }).catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const deadline = Date.now() + 5 * 60_000;
    while (Date.now() < deadline) {
      await sleep(1200, signal);
      const hist = (await comfyJson(base, `/history/${encodeURIComponent(promptId)}`, { signal })) as Record<
        string,
        { outputs?: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }>; status?: { status_str?: string; messages?: unknown[] } }
      >;
      const entry = hist[promptId];
      if (!entry) continue;
      if (entry.status?.status_str === "error") {
        throw new StylizeError("ComfyUI failed while generating.", COMFY_INSTALL_HINT);
      }
      const imgs = entry.outputs?.["11"]?.images ?? Object.values(entry.outputs ?? {}).flatMap((o) => o.images ?? []);
      const first = imgs[0];
      if (!first) continue;
      const q = new URLSearchParams({ filename: first.filename, subfolder: first.subfolder ?? "", type: first.type ?? "output" });
      const res = await fetch(`${base}/view?${q.toString()}`, { signal });
      if (!res.ok) throw new StylizeError("Could not download the ComfyUI result.");
      return { image: await res.blob(), model: `comfyui:${picked.checkpoint}${picked.controlNet ? `+${picked.controlNet}` : ""}`, warnings };
    }
    throw new StylizeError("ComfyUI took longer than 5 minutes.", "Try fewer steps or a smaller checkpoint.");
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

async function runOpenAi(a: StylizeRunArgs): Promise<StylizeRunResult> {
  const key = a.apiKey?.trim();
  if (!key) throw new StylizeError("Add an API key for the OpenAI-compatible backend.");
  const base = a.settings.openaiBaseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const form = new FormData();
  form.append("model", a.settings.openaiModel);
  form.append("image", a.input.blob, "chart.png");
  form.append("prompt", a.prompt.prompt);
  form.append("size", openAiSizeFor(a.input.width, a.input.height));
  form.append("n", "1");
  let res: Response;
  try {
    res = await fetch(`${base}/v1/images/edits`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: a.signal,
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new StylizeError(`Could not reach ${base}.`, "Check the base URL, or whether the server allows browser (CORS) requests.");
  }
  if (!res.ok) throw new StylizeError(await readError(res));
  const j = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
  const d = j.data?.[0];
  if (d?.b64_json) return { image: base64ToBlob(d.b64_json), model: a.settings.openaiModel, warnings: [] };
  if (d?.url) {
    const img = await fetch(d.url, { signal: a.signal });
    if (img.ok) return { image: await img.blob(), model: a.settings.openaiModel, warnings: [] };
  }
  throw new StylizeError("The images API returned no image.");
}

export async function runStylize(a: StylizeRunArgs): Promise<StylizeRunResult> {
  switch (a.settings.backend) {
    case "comfyui":
      return runComfy(a);
    case "openai":
      return runOpenAi(a);
    case "worker":
    default:
      return runWorker(a);
  }
}

export function randomStylizeSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000);
}
