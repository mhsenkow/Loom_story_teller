/**
 * QA (canvas marks lane): every Canvas renderer survives degenerate inputs
 * — empty, single row, all-zero, all-negative, NaN/null measures — without
 * throwing, without feeding non-finite geometry to the 2D context, and
 * without printing "NaN"/"Infinity" labels.
 */
import { describe, expect, it } from "vitest";
import type { ChartRenderOpts } from "../chartRenderTypes";
import type { HitTarget } from "../chartTooltip";
import { renderFullBar, renderFullHistogram } from "../canvasCharts/bar";
import { renderFullScatter } from "../canvasCharts/scatter";
import { renderFullLine, renderFullHeatmap } from "../canvasCharts/lineHeatmap";
import { renderFullStrip, renderFullBox, renderFullArea } from "../canvasCharts/distributions";
import { renderFullPie, renderFullBubble } from "../canvasCharts/pieBubble";
import { renderFullViolin, renderFullRadar, renderFullWaterfall, renderFullLollipop } from "../canvasCharts/violinRadar";
import { renderFullTreemap, renderFullForceBubble, renderFullSankey, renderFullNetwork, renderFullArcDiagram } from "../canvasCharts/flowCharts";
import { renderFullPareto, renderFullCorrMatrix, renderFullDumbbell, renderFullRidgeline, renderFullHexbin, renderFullFunnel, renderFullParallel } from "../canvasCharts/statCharts";
import { renderFullSunburst } from "../canvasCharts/sunburst";
import { ODD_CHART_KINDS, renderOddChart } from "../oddCharts";

const GEOM = new Set(["moveTo", "lineTo", "arc", "arcTo", "rect", "fillRect", "strokeRect", "quadraticCurveTo", "bezierCurveTo", "ellipse", "fillText", "strokeText", "translate", "roundRect", "clearRect", "createLinearGradient", "createRadialGradient"]);

function recCtx() {
  const bad: string[] = [];
  const labels: string[] = [];
  const target: Record<string, unknown> = {
    measureText: (s: string) => ({ width: String(s).length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    getLineDash: () => [],
    font: "10px sans-serif",
  };
  const ctx = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      return (...args: unknown[]) => {
        if (GEOM.has(prop)) {
          const nums = (prop === "fillText" || prop === "strokeText" ? args.slice(1, 3) : args).filter((a) => typeof a === "number") as number[];
          if (nums.some((n) => !Number.isFinite(n))) bad.push(`${prop}(${args.map(String).join(",")})`);
          if (prop === "fillText" || prop === "strokeText") labels.push(String(args[0]));
          if (prop === "arc" && typeof args[2] === "number" && args[2] < 0) bad.push(`arc negative radius ${args[2]}`);
          if (prop === "ellipse" && ((args[2] as number) < 0 || (args[3] as number) < 0)) bad.push(`ellipse negative radius`);
        }
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return { addColorStop() {} };
        return undefined;
      };
    },
    set(t, prop: string, v) {
      t[prop] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, bad, labels };
}

const W = 640, H = 400, PAD = 48;
const cols = ["region", "sales", "units", "other", "day", "a", "b"];
function opts(): ChartRenderOpts {
  return {
    colors: ["#6c5ce7", "#00d68f", "#ff6b6b"],
    opacity: 0.8,
    pointSize: 5,
    hits: [] as HitTarget[],
    fieldNames: cols,
    themeBg: "#101014",
    themeText: "#ececf1",
    themeMuted: "#9a9aa6",
    themeBorder: "#2a2a30",
    showDataLabels: true,
  };
}

type Draw = (ctx: CanvasRenderingContext2D, data: unknown[][], o: ChartRenderOpts) => void;
const renderers: [string, Draw][] = [
  ["bar", (c, d, o) => renderFullBar(c, d, 0, 1, -1, W, H, PAD, o)],
  ["barColor", (c, d, o) => renderFullBar(c, d, 0, 1, 3, W, H, PAD, o)],
  ["histogram", (c, d, o) => renderFullHistogram(c, d, 1, W, H, PAD, o)],
  ["scatter", (c, d, o) => renderFullScatter(c, d, 1, 2, 0, -1, W, H, PAD, o)],
  ["line", (c, d, o) => renderFullLine(c, d, 4, 1, -1, W, H, PAD, o)],
  ["lineSeries", (c, d, o) => renderFullLine(c, d, 4, 1, 0, W, H, PAD, o)],
  ["heatmap", (c, d, o) => renderFullHeatmap(c, d, 0, 3, W, H, PAD, o)],
  ["strip", (c, d, o) => renderFullStrip(c, d, 0, 1, -1, W, H, PAD, o)],
  ["box", (c, d, o) => renderFullBox(c, d, 0, 1, W, H, PAD, o)],
  ["area", (c, d, o) => renderFullArea(c, d, 4, 1, -1, W, H, PAD, o)],
  ["areaSeries", (c, d, o) => renderFullArea(c, d, 4, 1, 0, W, H, PAD, o)],
  ["pie", (c, d, o) => renderFullPie(c, d, 0, 1, W, H, PAD, o)],
  ["bubble", (c, d, o) => renderFullBubble(c, d, cols, 1, 2, 0, 2, W, H, PAD, o)],
  ["violin", (c, d, o) => renderFullViolin(c, d, 0, 1, -1, W, H, PAD, o)],
  ["radar", (c, d, o) => renderFullRadar(c, d, cols, 0, 1, 0, W, H, PAD, o)],
  ["waterfall", (c, d, o) => renderFullWaterfall(c, d, 0, 1, W, H, PAD, o)],
  ["lollipop", (c, d, o) => renderFullLollipop(c, d, 0, 1, -1, W, H, PAD, o)],
  ["treemap", (c, d, o) => renderFullTreemap(c, d, 0, 1, -1, W, H, PAD, o)],
  ["forceBubble", (c, d, o) => renderFullForceBubble(c, d, 0, 1, -1, W, H, PAD, o)],
  ["sankey", (c, d, o) => renderFullSankey(c, d, 0, 3, -1, W, H, PAD, o)],
  ["sankeyW", (c, d, o) => renderFullSankey(c, d, 0, 3, 1, W, H, PAD, o)],
  ["network", (c, d, o) => renderFullNetwork(c, d, 0, 1, 3, W, H, PAD, o)],
  ["arcDiagram", (c, d, o) => renderFullArcDiagram(c, d, 0, 1, 3, W, H, PAD, o)],
  ["pareto", (c, d, o) => renderFullPareto(c, d, 0, 1, W, H, PAD, o)],
  ["corrMatrix", (c, d, o) => renderFullCorrMatrix(c, d, ["sales", "units"], W, H, PAD, o)],
  ["dumbbell", (c, d, o) => renderFullDumbbell(c, d, 0, 1, 2, 3, W, H, PAD, o)],
  ["ridgeline", (c, d, o) => renderFullRidgeline(c, d, 1, 0, W, H, PAD, o)],
  ["hexbin", (c, d, o) => renderFullHexbin(c, d, 1, 2, W, H, PAD, o)],
  ["funnel", (c, d, o) => renderFullFunnel(c, d, 0, 1, -1, W, H, PAD, o)],
  ["parallel", (c, d, o) => renderFullParallel(c, d, cols, -1, W, H, PAD, o)],
  ["sunburst", (c, d, o) => renderFullSunburst(c, d, 0, 1, -1, W, H, PAD, o)],
];

const mk = (n: number, f: (i: number) => [unknown, unknown, unknown]) =>
  Array.from({ length: n }, (_, i) => {
    const [a, b, c] = f(i);
    return [["East", "West", "North"][i % 3], a, b, ["p", "q"][i % 2], `2024-0${(i % 9) + 1}-01`, c, i];
  });

const datasets: [string, unknown[][]][] = [
  ["empty", []],
  ["single row", mk(1, () => [5, 3, 2])],
  ["all zero", mk(9, () => [0, 0, 0])],
  ["all negative", mk(9, (i) => [-1 - i, -2 - i, -3])],
  ["all null", mk(9, () => [null, null, null])],
  ["all NaN strings", mk(9, () => ["n/a", "", "x"])],
  ["constant", mk(9, () => [7, 7, 7])],
  ["huge", mk(9, (i) => [1e300 * (i + 1), 1e300, 1e300])],
];

describe("canvas renderers on degenerate input", () => {
  for (const [dname, data] of datasets) {
    it.each(renderers)(`%s: ${dname}`, (name, render) => {
      const { ctx, bad, labels } = recCtx();
      expect(() => render(ctx, data.map((r) => [...r]), opts())).not.toThrow();
      expect(bad.slice(0, 5), `${name}/${dname}`).toEqual([]);
      expect(labels.filter((l) => /NaN|Infinity|undefined/.test(l)), `${name}/${dname}`).toEqual([]);
    });
  }
});

const oddCols = ["region", "group", "value", "other", "third", "longitude", "latitude", "when"];
const oddEnc: Record<string, [number, number, number, number]> = {
  bump: [7, 2, 1, -1], stream: [7, 2, 1, -1], horizon: [7, 2, -1, -1], calendar: [7, 2, -1, -1],
  ecdf: [2, -1, 1, -1], sparkGrid: [7, 2, 1, -1], density: [2, -1, 1, -1], qq: [2, -1, -1, -1],
  connectedScatter: [2, 3, -1, 7], stripes: [7, 2, -1, -1], spiral: [7, 2, -1, -1], voronoi: [2, 3, 1, -1],
  contour: [2, 3, -1, -1], isoScatter: [2, 3, 1, 4], chord: [0, 2, 1, -1], mosaic: [0, 2, 1, -1],
  pyramid: [0, 2, -1, 3], slope: [0, 2, -1, 3], gantt: [0, 7, 1, 3], rangeBar: [0, 2, 1, 3],
  bullet: [0, 2, -1, 3], alluvial: [0, 2, 1, -1], dotPlot: [0, 2, 1, -1], combo: [7, 2, -1, 3],
  divergingBar: [0, 2, -1, 3], candlestick: [7, 2, -1, 3], fan: [7, 2, -1, 3], windRose: [2, 3, -1, -1],
  icicle: [0, 2, 1, -1],
  meadow: [0, 2, 1, 3], bakedPie: [0, 2, -1, -1], stainedGlass: [0, 2, -1, -1], constellation: [2, 3, 1, 4],
  treeRings: [7, 2, -1, -1], crossStitch: [0, 2, 1, -1], inkWash: [7, 2, 1, -1], skyline: [0, 2, -1, 3],
  solarSystem: [0, 2, -1, -1], bookshelf: [0, 2, -1, 3],
  gooClusters: [0, 2, 1, -1], voronoiTreemap: [0, 2, 1, -1], cellCulture: [0, 2, 1, 4], inkBlot: [0, 2, -1, -1],
  slimeMold: [0, 2, 1, -1], densityJelly: [2, 3, 1, -1], soapFoam: [0, 2, -1, -1], amoeba: [0, 2, 1, -1],
  pebbleCairn: [0, 2, -1, -1], lavaLamp: [7, 2, 1, -1],
};
const mkOdd = (n: number, f: (i: number) => [unknown, unknown, unknown]) =>
  Array.from({ length: n }, (_, i) => {
    const [v, o, t] = f(i);
    return [["North", "South", "East"][i % 3], ["A", "B"][i % 2], v, o, t, -74 + i * 0.01, 40 + i * 0.01, `2024-${String((i % 12) + 1).padStart(2, "0")}-01`];
  });
const oddData: [string, unknown[][]][] = [
  ["empty", []],
  ["single row", mkOdd(1, () => [5, 3, 2])],
  ["all zero", mkOdd(12, () => [0, 0, 0])],
  ["all negative", mkOdd(12, (i) => [-1 - i, -2 - i, -3])],
  ["all null", mkOdd(12, () => [null, null, null])],
  ["constant", mkOdd(12, () => [7, 7, 7])],
];

describe("odd charts on degenerate input", () => {
  for (const [dname, data] of oddData) {
    it.each([...ODD_CHART_KINDS])(`%s: ${dname}`, (kind) => {
      const [xi, yi, ci, si] = oddEnc[kind] ?? [0, 2, 1, 3];
      const { ctx, bad, labels } = recCtx();
      const hits: HitTarget[] = [];
      expect(() => renderOddChart(kind, ctx, data.map((r) => [...r]), oddCols, xi, yi, ci, si, W, H, PAD, { hits, fieldNames: oddCols } as never)).not.toThrow();
      expect(bad.slice(0, 5), `${kind}/${dname}`).toEqual([]);
      expect(labels.filter((l) => /NaN|Infinity|undefined/.test(l)), `${kind}/${dname}`).toEqual([]);
    });
  }
});
