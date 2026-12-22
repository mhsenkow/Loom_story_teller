/**
 * Smoke tests for the canvas renderers that draw their own chrome:
 * odd charts, geo maps, GPU-scene fallbacks. A recording 2D context
 * checks that every kind paints something (marks or an empty-state
 * message), never throws, and keeps text at a legible size.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { ODD_CHART_KINDS, renderOddChart } from "../oddCharts";
import { GEO_MAP_KINDS, renderGeoMapCanvas } from "../geoMaps";
import { loadAtlas } from "../geoAtlas";
import { GPU_SCENE_KINDS, extractGpuScenePoints, renderGpuSceneCanvas } from "../gpuScenes";
import { sequentialStops, resolveChartInk, relativeLuminance } from "../chartInk";
import { buildDataCube, renderDataCubeCanvas } from "../dataCube";

type Rec = { fills: number; strokes: number; texts: string[]; fonts: Set<string> };

function mockCtx(): { ctx: CanvasRenderingContext2D; rec: Rec } {
  const rec: Rec = { fills: 0, strokes: 0, texts: [], fonts: new Set() };
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const handler: ProxyHandler<object> = {
    get(_t, prop: string) {
      if (prop === "measureText") return (s: string) => ({ width: String(s).length * 6 });
      if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
      if (prop === "fillText") return (s: string) => {
        rec.texts.push(String(s));
        rec.fonts.add(String(state.font));
      };
      if (prop === "fill" || prop === "fillRect") return () => void rec.fills++;
      if (prop === "stroke" || prop === "strokeRect") return () => void rec.strokes++;
      if (prop in state) return state[prop];
      return () => {};
    },
    set(_t, prop: string, value) {
      state[prop] = value;
      return true;
    },
  };
  return { ctx: new Proxy({}, handler) as CanvasRenderingContext2D, rec };
}

beforeAll(async () => {
  const g = globalThis as unknown as { Path2D?: unknown };
  if (!g.Path2D) g.Path2D = class {};
  await loadAtlas("world");
  await loadAtlas("us");
});

const columns = ["region", "group", "value", "other", "third", "longitude", "latitude", "when", "bearing"];
const regions = ["North", "South", "East", "West", "Central"];
const groups = ["A", "B", "C"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [
  regions[i % regions.length],
  groups[i % groups.length],
  10 + ((i * 37) % 90),
  5 + ((i * 13) % 40),
  1 + ((i * 7) % 9),
  -74 + ((i % 10) - 5) * 0.02,
  40.7 + ((i % 7) - 3) * 0.02,
  `2024-${String((i % 12) + 1).padStart(2, "0")}-01`,
  (i * 41 + 15) % 360,
]);

function minFontPx(fonts: Set<string>): number {
  let min = Infinity;
  for (const f of fonts) {
    const m = f.match(/(\d+(?:\.\d+)?)px/);
    if (m) min = Math.min(min, Number(m[1]));
  }
  return min;
}

const theme = { themeBg: "#f0efeb", themeText: "#141414", themeMuted: "#5a5a5a", themeBorder: "#c4c4be" };

describe("odd chart renderers", () => {
  const enc: Record<string, [number, number, number, number]> = {
    bump: [7, 2, 1, -1],
    stream: [7, 2, 1, -1],
    horizon: [7, 2, -1, -1],
    calendar: [7, 2, -1, -1],
    ecdf: [2, -1, 1, -1],
    sparkGrid: [7, 2, 1, -1],
    density: [2, -1, 1, -1],
    qq: [2, -1, -1, -1],
    connectedScatter: [2, 3, -1, 7],
    stripes: [7, 2, -1, -1],
    spiral: [7, 2, -1, -1],
    voronoi: [2, 3, 1, -1],
    contour: [2, 3, -1, -1],
    isoScatter: [2, 3, 1, 4],
    chord: [0, 2, 1, -1],
    mosaic: [0, 2, 1, -1],
    pyramid: [0, 2, -1, 3],
    slope: [0, 2, -1, 3],
    gantt: [0, 7, 1, 3],
    rangeBar: [0, 2, 1, 3],
    bullet: [0, 2, -1, 3],
    alluvial: [0, 2, 1, -1],
    dotPlot: [0, 2, 1, -1],
    combo: [7, 2, -1, 3],
    divergingBar: [0, 2, -1, 3],
    candlestick: [7, 2, -1, 3],
    fan: [7, 2, -1, 3],
    windRose: [2, 3, -1, -1],
    icicle: [0, 2, 1, -1],
    meadow: [0, 2, 1, 3],
    bakedPie: [0, 2, -1, -1],
    stainedGlass: [0, 2, -1, -1],
    constellation: [2, 3, 1, 4],
    treeRings: [7, 2, -1, -1],
    crossStitch: [0, 2, 1, -1],
    inkWash: [7, 2, 1, -1],
    skyline: [0, 2, -1, 3],
    solarSystem: [0, 2, -1, -1],
    bookshelf: [0, 2, -1, 3],
    gooClusters: [0, 2, 1, -1],
    voronoiTreemap: [0, 2, 1, -1],
    cellCulture: [0, 2, 1, 4],
    inkBlot: [0, 2, -1, -1],
    slimeMold: [0, 2, 1, -1],
    densityJelly: [2, 3, 1, -1],
    soapFoam: [0, 2, -1, -1],
    amoeba: [0, 2, 1, -1],
    pebbleCairn: [0, 2, -1, -1],
    lavaLamp: [7, 2, 1, -1],
  };
  for (const kind of ODD_CHART_KINDS) {
    it(`${kind} paints marks + legible text`, () => {
      const [xi, yi, ci, si] = enc[kind] ?? [0, 2, 1, 3];
      const { ctx, rec } = mockCtx();
      renderOddChart(kind, ctx, rows, columns, xi, yi, ci, si, 640, 420, 56, { colors: ["#3366cc", "#dc3912", "#ff9900"], fontFamily: "Lora", axisFontSize: 16, ...theme }, false);
      // Word clouds mark with text itself.
      expect(rec.fills + rec.strokes + (kind === "wordCloud" ? rec.texts.length : 0)).toBeGreaterThan(3);
      expect(minFontPx(rec.fonts)).toBeGreaterThanOrEqual(15);
      for (const font of rec.fonts) expect(font).toContain('"Lora"');
      const { ctx: mctx, rec: mrec } = mockCtx();
      renderOddChart(kind, mctx, rows, columns, xi, yi, ci, si, 180, 120, 6, { colors: ["#3366cc"] }, true);
      expect(mrec.fills + mrec.strokes + (kind === "wordCloud" ? mrec.texts.length : 0)).toBeGreaterThan(0);
    });
    it(`${kind} shows a message for empty data`, () => {
      const { ctx, rec } = mockCtx();
      renderOddChart(kind, ctx, [], columns, 0, 2, 1, 3, 640, 420, 56, { colors: ["#3366cc"], ...theme }, false);
      expect(rec.texts.length).toBeGreaterThan(0);
    });
  }
});

describe("geo map renderers", () => {
  for (const kind of [...GEO_MAP_KINDS, "choropleth" as const]) {
    it(`${kind} draws basemap + marks (regional data)`, () => {
      const { ctx, rec } = mockCtx();
      renderGeoMapCanvas(kind, ctx, rows, columns, {
        xField: kind === "choropleth" ? "region" : "longitude",
        yField: kind === "choropleth" ? "value" : "latitude",
        colorField: "group",
        sizeField: "value",
      }, 640, 420, 56, { colors: ["#3366cc", "#dc3912"], opacity: 0.85, fontFamily: "Lora", axisFontSize: 16, ...theme });
      expect(rec.fills).toBeGreaterThan(5);
      expect(minFontPx(rec.fonts)).toBeGreaterThanOrEqual(15);
      for (const font of rec.fonts) expect(font).toContain('"Lora"');
    });
  }
});

describe("gpu scene canvas fallbacks", () => {
  it("data cube honors the same family and text size as the scene renderers", () => {
    const cube = buildDataCube(rows, columns, { xField: "region", yField: "group", zField: "third", valueField: "value", aggregate: "sum" });
    expect(cube).not.toBeNull();
    const { ctx, rec } = mockCtx();
    renderDataCubeCanvas(ctx, cube!, 640, 420, { ramp: ["#f7fbff", "#08306b"], opacity: 0.85, camera: { yaw: 0.6, pitch: 0.4, zoom: 1 }, fontFamily: "Lora", axisFontSize: 16, ...theme });
    expect(rec.texts.length).toBeGreaterThan(0);
    expect(minFontPx(rec.fonts)).toBeGreaterThanOrEqual(14);
    for (const font of rec.fonts) expect(font).toContain('"Lora"');
  });
  for (const kind of GPU_SCENE_KINDS.filter((k) => k !== "dataCube")) {
    it(`${kind} paints and labels`, () => {
      const packed = extractGpuScenePoints(rows, columns, { xField: "value", yField: "other", zField: "third", colorField: "group", sizeField: "third" });
      expect(packed).not.toBeNull();
      const { ctx, rec } = mockCtx();
      renderGpuSceneCanvas(kind, ctx, packed!, 640, 420, 56, { colors: ["#3366cc", "#dc3912"], opacity: 0.85, fontFamily: "Lora", axisFontSize: 16, ...theme });
      expect(rec.fills + rec.strokes).toBeGreaterThan(5);
      expect(minFontPx(rec.fonts)).toBeGreaterThanOrEqual(15);
      for (const font of rec.fonts) expect(font).toContain('"Lora"');
    });
  }
});

describe("sequential ramps", () => {
  it("run from background-like to high contrast in both themes", () => {
    const blues = ["#f7fbff", "#c6dbef", "#6baed6", "#2171b5", "#08306b"];
    for (const bg of ["#0a0a0c", "#f0efeb"]) {
      const ink = resolveChartInk({ themeBg: bg, themeText: bg === "#0a0a0c" ? "#ececf1" : "#141414" });
      const stops = sequentialStops(ink, blues);
      const bgL = relativeLuminance(bg);
      expect(Math.abs(relativeLuminance(stops[0]!) - bgL)).toBeLessThan(Math.abs(relativeLuminance(stops[stops.length - 1]!) - bgL));
    }
  });
  it("ignores categorical palettes passed as continuous stops", () => {
    const ink = resolveChartInk({ themeBg: "#0a0a0c", themeText: "#ececf1" });
    const cat = ["#e41a1c", "#377eb8", "#4daf4a", "#984ea3", "#ff7f00"];
    expect(sequentialStops(ink, cat)).not.toEqual(cat);
  });
});
