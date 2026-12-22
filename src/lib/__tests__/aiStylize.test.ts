import { describe, expect, it } from "vitest";
import {
  AI_STYLIZE_DISCLOSURE,
  CUSTOM_PRESET_ID,
  STYLE_PRESETS,
  buildComfyWorkflow,
  buildStylizePrompt,
  buildWorkerStylizeBody,
  comfyChoices,
  extractChartSemantics,
  fitStylizeSize,
  formatStylizeValue,
  layoutDataOverlay,
  markFamilyForKind,
  normalizeStylizeSettings,
  openAiSizeFor,
  pickComfyModels,
  type ChartSemantics,
} from "../aiStylize";

const sample = {
  columns: ["fruit", "sold", "note"],
  rows: [
    ["Apple", 10, "a"],
    ["Cherry", 30, "b"],
    ["Apple", 5, "c"],
    ["Peach", "2,000", "d"],
    [null, 99, "skip"],
    ["Plum", null, "skip"],
  ] as (string | number | boolean | null)[][],
};

describe("markFamilyForKind", () => {
  it("classifies common kinds", () => {
    expect(markFamilyForKind("pie")).toBe("radial");
    expect(markFamilyForKind("donut")).toBe("radial");
    expect(markFamilyForKind("bar")).toBe("bars");
    expect(markFamilyForKind("stackedBar")).toBe("bars");
    expect(markFamilyForKind("line")).toBe("lines");
    expect(markFamilyForKind("streamgraph")).toBe("area");
    expect(markFamilyForKind("scatter")).toBe("points");
    expect(markFamilyForKind("choroplethMap")).toBe("map");
    expect(markFamilyForKind("wordCloud")).toBe("other");
    expect(markFamilyForKind("")).toBe("other");
  });
});

describe("extractChartSemantics", () => {
  it("sums numeric y per category, sorted, skipping nulls", () => {
    const s = extractChartSemantics({ kind: "pie", title: " Fruit ", xField: "fruit", yField: "sold" }, sample);
    expect(s.title).toBe("Fruit");
    expect(s.aggregate).toBe("sum");
    expect(s.items).toEqual([
      { label: "Peach", value: 2000 },
      { label: "Cherry", value: 30 },
      { label: "Apple", value: 15 },
    ]);
  });

  it("counts rows when y is missing or non-numeric and caps items", () => {
    const s = extractChartSemantics({ kind: "bar", xField: "fruit", yField: "note" }, sample, 2);
    expect(s.aggregate).toBe("count");
    expect(s.items[0]).toEqual({ label: "Apple", value: 2 });
    expect(s.items).toHaveLength(2);
    expect(s.otherCount).toBe(2);
  });

  it("returns empty items without sample or unknown field", () => {
    expect(extractChartSemantics({ kind: "bar", xField: "x" }, null).items).toEqual([]);
    expect(extractChartSemantics({ kind: "bar", xField: "nope" }, sample).items).toEqual([]);
  });
});

describe("buildStylizePrompt", () => {
  const sem: ChartSemantics = {
    kind: "pie",
    title: "Pie\nsales",
    xLabel: "flavor",
    yLabel: "slices",
    aggregate: "sum",
    items: [{ label: "Apple", value: 12000 }, { label: "Cherry", value: 3.25 }],
    otherCount: 0,
  };

  it("uses the radial metaphor for pies in the baked preset and includes data", () => {
    const p = buildStylizePrompt({ presetId: "baked", semantics: sem });
    expect(p.prompt).toContain("baked fruit pie");
    expect(p.prompt).toContain("Keep the exact composition");
    expect(p.prompt).toContain('Chart title: "Pie sales"');
    expect(p.prompt).toContain("slices by flavor");
    expect(p.prompt).toContain("Apple 12K");
    expect(p.prompt).toContain("Cherry 3.3");
    expect(p.prompt).not.toMatch(/[\n\r]/);
    expect(p.negativePrompt).toContain("garbled text");
    expect(p.strength).toBeCloseTo(STYLE_PRESETS.find((x) => x.id === "baked")!.strength);
  });

  it("uses bars metaphor for bar charts and appends extra direction", () => {
    const p = buildStylizePrompt({ presetId: "baked", customPrompt: "on a wooden table", semantics: { ...sem, kind: "bar" } });
    expect(p.prompt).toContain("layer cakes");
    expect(p.prompt).toContain("on a wooden table");
  });

  it("falls back to the preset's 'other' metaphor", () => {
    const p = buildStylizePrompt({ presetId: "poster", semantics: { ...sem, kind: "pie" } });
    expect(p.prompt).toContain("editorial infographic");
  });

  it("custom preset leads with the user's prompt and caps length", () => {
    const p = buildStylizePrompt({ presetId: CUSTOM_PRESET_ID, customPrompt: "sea glass mosaic " + "x".repeat(3000), semantics: sem });
    expect(p.prompt.startsWith("sea glass mosaic")).toBe(true);
    expect(p.prompt.length).toBeLessThanOrEqual(1500);
  });

  it("unknown preset falls back to the first preset", () => {
    const p = buildStylizePrompt({ presetId: "nope", semantics: sem });
    expect(p.prompt).toContain("pie");
  });
});

describe("formatStylizeValue", () => {
  it("abbreviates", () => {
    expect(formatStylizeValue(1_500_000_000)).toBe("1.5B");
    expect(formatStylizeValue(2_000_000)).toBe("2M");
    expect(formatStylizeValue(12_345)).toBe("12.3K");
    expect(formatStylizeValue(42)).toBe("42");
    expect(formatStylizeValue(123.4)).toBe("123");
    expect(formatStylizeValue(0.0123)).toBe("0.012");
    expect(formatStylizeValue(Number.NaN)).toBe("–");
  });
});

describe("request shaping", () => {
  it("fits sizes to multiples of 64 within bounds", () => {
    expect(fitStylizeSize(1600, 900)).toEqual({ width: 1024, height: 576 });
    expect(fitStylizeSize(300, 200)).toEqual({ width: 320, height: 256 });
    expect(fitStylizeSize(0, 0)).toEqual({ width: 1024, height: 1024 });
    expect(openAiSizeFor(1600, 900)).toBe("1536x1024");
    expect(openAiSizeFor(900, 1600)).toBe("1024x1536");
    expect(openAiSizeFor(1000, 1000)).toBe("1024x1024");
  });

  it("builds a clamped worker body", () => {
    const b = buildWorkerStylizeBody({
      prompt: { prompt: "p", negativePrompt: "n", strength: 2 },
      input: { base64: "AAA", width: 512, height: 384 },
      seed: -5.7,
      engine: "sd15",
    });
    expect(b).toEqual({ prompt: "p", negative_prompt: "n", image_b64: "AAA", width: 512, height: 384, seed: 0, strength: 0.95, engine: "sd15" });
  });

  it("builds a ComfyUI graph with ControlNet canny when available", () => {
    const wf = buildComfyWorkflow({ uploadedImageName: "in.png", checkpoint: "sd15.safetensors", controlNet: "canny.pth", prompt: "p", negativePrompt: "n", seed: 7, denoise: 0.5 });
    expect(wf["3"]!.class_type).toBe("Canny");
    expect(wf["4"]!.inputs.control_net_name).toBe("canny.pth");
    expect(wf["9"]!.inputs.positive).toEqual(["7", 0]);
    expect(wf["9"]!.inputs.negative).toEqual(["7", 1]);
    expect(wf["9"]!.inputs.denoise).toBeCloseTo(0.65);
    expect(wf["11"]!.class_type).toBe("SaveImage");
  });

  it("builds plain img2img without ControlNet", () => {
    const wf = buildComfyWorkflow({ uploadedImageName: "in.png", checkpoint: "c", controlNet: null, prompt: "p", negativePrompt: "n", seed: 1, denoise: 0.5 });
    expect(wf["3"]).toBeUndefined();
    expect(wf["9"]!.inputs.positive).toEqual(["5", 0]);
    expect(wf["9"]!.inputs.denoise).toBeCloseTo(0.5);
  });

  it("reads ComfyUI choices in both object_info formats and picks models", () => {
    const legacy = { CheckpointLoaderSimple: { input: { required: { ckpt_name: [["a.ckpt", "b.safetensors"]] } } } };
    const combo = { ControlNetLoader: { input: { required: { control_net_name: ["COMBO", { options: ["depth.pth", "control_v11p_sd15_canny.pth"] }] } } } };
    const cks = comfyChoices(legacy, "CheckpointLoaderSimple", "ckpt_name");
    const cns = comfyChoices(combo, "ControlNetLoader", "control_net_name");
    expect(cks).toEqual(["a.ckpt", "b.safetensors"]);
    expect(cns).toContain("depth.pth");
    expect(comfyChoices(null, "X", "y")).toEqual([]);
    expect(pickComfyModels(cks, cns, {})).toEqual({ checkpoint: "a.ckpt", controlNet: "control_v11p_sd15_canny.pth" });
    expect(pickComfyModels(cks, cns, { checkpoint: "b.safetensors", controlNet: "depth.pth" })).toEqual({ checkpoint: "b.safetensors", controlNet: "depth.pth" });
    expect(pickComfyModels([], ["depth.pth"], {})).toEqual({ checkpoint: null, controlNet: null });
  });
});

describe("normalizeStylizeSettings", () => {
  it("rejects junk and never carries extra fields like keys", () => {
    const s = normalizeStylizeSettings({ backend: "evil", presetId: "nope", comfyBaseUrl: "javascript:x", apiKey: "sk-secret", keepOverlay: false });
    expect(s.backend).toBe("worker");
    expect(s.presetId).toBe("baked");
    expect(s.comfyBaseUrl).toBe("http://127.0.0.1:8188");
    expect(s.keepOverlay).toBe(false);
    expect(JSON.stringify(s)).not.toContain("sk-secret");
  });

  it("keeps valid values", () => {
    const s = normalizeStylizeSettings({ backend: "comfyui", presetId: CUSTOM_PRESET_ID, comfyBaseUrl: "http://localhost:8188/", workerEngine: "sd15" });
    expect(s.backend).toBe("comfyui");
    expect(s.presetId).toBe(CUSTOM_PRESET_ID);
    expect(s.comfyBaseUrl).toBe("http://localhost:8188");
    expect(s.workerEngine).toBe("sd15");
    expect(normalizeStylizeSettings(null).backend).toBe("worker");
  });
});

describe("layoutDataOverlay", () => {
  const sem: ChartSemantics = {
    kind: "pie",
    title: "A very long chart title that keeps on going past forty chars",
    xLabel: "x",
    yLabel: "y",
    aggregate: "sum",
    items: Array.from({ length: 30 }, (_, i) => ({ label: `Category ${i}`, value: 1000 - i })),
    otherCount: 4,
  };

  it("always stamps the disclosure inside the image", () => {
    const L = layoutDataOverlay(1024, 576, sem, false);
    expect(L.panel).toBeNull();
    expect(L.stamp.text).toBe(AI_STYLIZE_DISCLOSURE);
    expect(L.stamp.y).toBeLessThan(576);
    expect(L.stamp.x).toBeGreaterThan(0);
  });

  it("fits the data card top-right inside bounds with a +more row", () => {
    const L = layoutDataOverlay(1024, 576, sem, true);
    const p = L.panel!;
    expect(p.x).toBeGreaterThan(0);
    expect(p.x + p.w).toBeLessThanOrEqual(1024);
    expect(p.y + p.h).toBeLessThanOrEqual(576 * 0.62 + 1 + p.y);
    expect(L.title!.text.endsWith("…")).toBe(true);
    const last = L.rows[L.rows.length - 1]!;
    expect(last.label).toMatch(/^\+\d+ more$/);
    for (const r of L.rows) expect(r.y).toBeLessThanOrEqual(p.y + p.h);
    expect(L.valueX).toBeGreaterThan(L.labelX);
  });

  it("skips the card when there is no data", () => {
    expect(layoutDataOverlay(800, 800, { ...sem, items: [] }, true).panel).toBeNull();
  });
});
