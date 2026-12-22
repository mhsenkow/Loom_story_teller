/**
 * Focused regression suite for odd & core Canvas 2D renderers:
 * - Degenerate / single-row / sparse safety (finite geometry, balanced save/restore, no NaN labels)
 * - `showDataLabels` ink/label delta on odd renderers
 * - `sortOrder` ordering effects across sortable added charts
 * - `#18` bug fixes: candlestick whiskers ignore unrelated numeric cols, gantt dates are readable,
 *   oddShared emits `HitTarget.reading`, alluvial respects `topN` and emits midpoint ribbon hits
 */
import { beforeAll, describe, expect, it } from "vitest";
import { renderOddChart } from "../oddCharts";
import type { OddChartKind, OddRenderOpts } from "../oddChartsRec";
import { renderFullDumbbell } from "../canvasCharts/statCharts";
import { renderFullWaterfall, renderFullLollipop } from "../canvasCharts/violinRadar";
import { recordChartPaint } from "./fixtures/chartRecording";
import type { HitTarget } from "../chartTooltip";

beforeAll(() => {
  if (!globalThis.Path2D) globalThis.Path2D = class {} as typeof Path2D;
});

function auditedCtx() {
  let depth = 0;
  const faults: string[] = [];
  const texts: string[] = [];
  const state: Record<string, unknown> = { font: "11px sans-serif" };
  const geo = new Set([
    "moveTo", "lineTo", "arc", "ellipse", "arcTo", "rect", "roundRect",
    "fillRect", "strokeRect", "translate", "rotate", "scale", "bezierCurveTo", "quadraticCurveTo",
  ]);
  const ctx = new Proxy(state, {
    get(t, key: string) {
      if (key in t) return t[key];
      if (key === "measureText") return (s: string) => ({ width: String(s).length * 6 });
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop() {} });
      if (key === "save") return () => { depth++; };
      if (key === "restore") return () => { depth--; if (depth < 0) faults.push("unmatched restore"); };
      return (...args: unknown[]) => {
        if (geo.has(key) && args.some((v) => typeof v === "number" && !Number.isFinite(v))) {
          faults.push(`${key}(${args.join(",")})`);
        }
        if (key === "fillText") {
          const text = String(args[0]);
          texts.push(text);
          if (/\bNaN\b|\bInfinity\b/.test(text)) faults.push(`bad label: ${text}`);
        }
      };
    },
    set(t, key: string, value) {
      if (typeof value === "number" && !Number.isFinite(value)) faults.push(`invalid ${key}: ${value}`);
      t[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, faults, texts, depth: () => depth };
}

const cols = ["cat", "series", "val", "endVal", "date", "id"];
const rows: unknown[][] = [
  ["Zebra", "A", 12, 30, "2024-01-05", 999999],
  ["Alpha", "B", 50, 20, "2024-02-10", 888888],
  ["Mango", "A", 25, 45, "2024-03-15", 777777],
  ["Delta", "B", 8, 18, "2024-04-20", 666666],
];

const singleRow: unknown[][] = [["Only", "A", 42, 60, "2024-05-01", 123456]];
const sparseRows: unknown[][] = [
  ["A", "X", null, 10, "2024-01-01", 1],
  ["B", "Y", 15, null, "", 2],
  ["C", "X", 20, 25, "2024-02-01", 3],
];

const enc: Partial<Record<OddChartKind, [number, number, number, number]>> = {
  pyramid: [0, 2, -1, 3],
  slope: [0, 2, -1, 3],
  divergingBar: [0, 2, -1, 3],
  dotPlot: [0, 2, 1, -1],
  bullet: [0, 2, -1, 3],
  candlestick: [4, 2, -1, 3],
  gantt: [0, 4, 1, -1],
  alluvial: [0, 2, 1, -1],
  chord: [0, 2, 1, -1],
  radialBar: [0, 2, -1, -1],
  rose: [0, 2, 1, -1],
  rangeBar: [0, 2, -1, 3],
  bump: [4, 2, 1, -1],
  stream: [4, 2, 1, -1],
  windRose: [2, 3, -1, -1],
  combo: [4, 2, -1, 3],
  fan: [4, 2, -1, 3],
  icicle: [0, 2, 1, -1],
  errorBars: [0, 2, 1, -1],
};

describe("degenerate / single-row / sparse renderer safety", () => {
  const kinds = Object.keys(enc) as OddChartKind[];
  for (const kind of kinds) {
    it(`${kind} renders single-row and sparse data with finite geometry`, () => {
      const [xi, yi, ci, si] = enc[kind]!;
      for (const data of [singleRow, sparseRows, []]) {
        const rec = auditedCtx();
        const hits: HitTarget[] = [];
        renderOddChart(kind, rec.ctx, data, cols, xi, yi, ci, si, 480, 320, 44, {
          colors: ["#2563eb", "#dc2626", "#16a34a"],
          showDataLabels: true,
          deltaDisplay: "pct",
          topN: 3,
          hits,
        });
        expect(rec.faults, `${kind}`).toEqual([]);
        expect(rec.depth(), `${kind} save/restore`).toBe(0);
        for (const h of hits) {
          if (h.shape === "rect") {
            expect(Number.isFinite(h.x) && Number.isFinite(h.y) && h.w > 0 && h.h > 0).toBe(true);
          }
        }
      }
    });
  }

  it("dumbbell, waterfall, and lollipop handle single-row safely", () => {
    const baseOpts = { colors: ["#2563eb", "#dc2626", "#16a34a"], opacity: 0.9, pointSize: 10, showDataLabels: true };
    for (const fn of [
      (ctx: CanvasRenderingContext2D, hits: HitTarget[]) =>
        renderFullDumbbell(ctx, singleRow, 0, 2, 3, -1, 480, 300, 44, { ...baseOpts, hits }),
      (ctx: CanvasRenderingContext2D, hits: HitTarget[]) =>
        renderFullWaterfall(ctx, singleRow, 0, 2, 480, 300, 44, { ...baseOpts, hits }),
      (ctx: CanvasRenderingContext2D, hits: HitTarget[]) =>
        renderFullLollipop(ctx, singleRow, 0, 2, -1, 480, 300, 44, { ...baseOpts, hits }),
    ]) {
      const rec = auditedCtx();
      const hits: HitTarget[] = [];
      fn(rec.ctx, hits);
      expect(rec.faults).toEqual([]);
      expect(rec.depth()).toBe(0);
      expect(hits.length).toBeGreaterThan(0);
    }
  });
});

describe("sortOrder adherence across sortable charts", () => {
  const oddSortable: { kind: OddChartKind; enc: [number, number, number, number] }[] = [
    { kind: "slope", enc: [0, 2, -1, 3] },
    { kind: "divergingBar", enc: [0, 2, -1, 3] },
    { kind: "dotPlot", enc: [0, 2, 1, -1] },
    { kind: "bullet", enc: [0, 2, -1, 3] },
    { kind: "gantt", enc: [0, 4, 1, -1] },
    { kind: "rangeBar", enc: [0, 2, -1, 3] },
    { kind: "radialBar", enc: [0, 2, -1, -1] },
    { kind: "rose", enc: [0, 2, 1, -1] },
    { kind: "alluvial", enc: [0, 2, 1, -1] },
    { kind: "chord", enc: [0, 2, 1, -1] },
    { kind: "errorBars", enc: [0, 2, 1, -1] },
  ];

  for (const { kind, enc: [xi, yi, ci, si] } of oddSortable) {
    it(`${kind} changes hit/ink order between label-asc and label-desc`, () => {
      const run = (sortOrder: OddRenderOpts["sortOrder"]) => {
        const rec = recordChartPaint();
        const hits: HitTarget[] = [];
        renderOddChart(kind, rec.ctx, rows, cols, xi, yi, ci, si, 640, 400, 48, {
          colors: ["#2563eb", "#dc2626", "#16a34a"],
          sortOrder,
          hits,
        });
        const filtered = kind === "alluvial" ? hits.filter((h) => h.match.length === 1 && h.match[0]![0] === xi) : hits;
        return { ink: rec.digest(), labels: filtered.map((h) => String(h.summary?.row[0] ?? "")) };
      };
      const asc = run("label-asc");
      const desc = run("label-desc");
      expect(asc.labels.length).toBeGreaterThan(0);
      expect(asc.labels[0]).not.toBe(desc.labels[0]);
      expect(asc.ink).not.toBe(desc.ink);
    });
  }

  it("dumbbell and waterfall honor label-asc vs label-desc", () => {
    const baseOpts = { colors: ["#2563eb", "#dc2626", "#16a34a"], opacity: 0.9, pointSize: 10 };
    const runDumbbell = (sortOrder: "label-asc" | "label-desc") => {
      const hits: HitTarget[] = [];
      renderFullDumbbell(recordChartPaint().ctx, rows, 0, 2, 3, -1, 640, 400, 48, { ...baseOpts, sortOrder, hits });
      return hits.map((h) => String(h.summary?.row[0] ?? ""));
    };
    expect(runDumbbell("label-asc")[0]).toBe("Alpha");
    expect(runDumbbell("label-desc")[0]).toBe("Zebra");

    const runWaterfall = (sortOrder: "label-asc" | "label-desc") => {
      const hits: HitTarget[] = [];
      renderFullWaterfall(recordChartPaint().ctx, rows, 0, 2, 640, 400, 48, { ...baseOpts, sortOrder, hits });
      return hits.map((h) => String(h.summary?.row[0] ?? ""));
    };
    expect(runWaterfall("label-asc")[0]).toBe("Alpha");
    expect(runWaterfall("label-desc")[0]).toBe("Zebra");
  });
});

describe("showDataLabels & HitTarget.reading fidelity", () => {
  const labeledKinds: { kind: OddChartKind; enc: [number, number, number, number] }[] = [
    { kind: "divergingBar", enc: [0, 2, -1, 3] },
    { kind: "dotPlot", enc: [0, 2, 1, -1] },
    { kind: "bullet", enc: [0, 2, -1, 3] },
    { kind: "candlestick", enc: [4, 2, -1, 3] },
    { kind: "slope", enc: [0, 2, -1, 3] },
    { kind: "rangeBar", enc: [0, 2, -1, 3] },
    { kind: "bump", enc: [4, 2, 1, -1] },
    { kind: "alluvial", enc: [0, 2, 1, -1] },
  ];

  for (const { kind, enc: [xi, yi, ci, si] } of labeledKinds) {
    it(`${kind} adds readable ink when showDataLabels is enabled`, () => {
      const paint = (showDataLabels: boolean) => {
        const rec = recordChartPaint();
        renderOddChart(kind, rec.ctx, rows, cols, xi, yi, ci, si, 640, 400, 48, {
          colors: ["#2563eb", "#dc2626", "#16a34a"],
          showDataLabels,
        });
        return rec.digest();
      };
      expect(paint(true)).not.toBe(paint(false));
    });
  }

  it("candlestick whiskers ignore unrelated numeric columns (id)", () => {
    const hits: HitTarget[] = [];
    renderOddChart("candlestick", auditedCtx().ctx, rows, cols, 4, 2, -1, 3, 640, 400, 48, {
      colors: ["#16a34a", "#dc2626"],
      hits,
    });
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const h of hits) {
      const high = h.summary?.row[4];
      if (high != null) expect(Number(String(high).replace(/[^0-9.-]/g, ""))).toBeLessThan(1000);
    }
  });

  it("gantt summary formats epoch timestamps as readable dates (never 1.74T)", () => {
    const rec = auditedCtx();
    const hits: HitTarget[] = [];
    renderOddChart("gantt", rec.ctx, rows, cols, 0, 4, 1, -1, 640, 400, 48, {
      colors: ["#2563eb", "#dc2626"],
      hits,
    });
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      const start = String(h.summary?.row[1] ?? "");
      expect(start).not.toMatch(/\dT$/);
      expect(start).toContain("2024");
      expect(h.reading).toBeDefined();
      expect(Number.isFinite(h.reading!.value)).toBe(true);
    }
  });

  it("oddShared emits HitTarget.reading on numeric odd chart hits", () => {
    for (const kind of ["pyramid", "slope", "radialBar", "rose", "alluvial", "chord", "windRose", "combo", "fan"] as OddChartKind[]) {
      const [xi, yi, ci, si] = enc[kind]!;
      const hits: HitTarget[] = [];
      renderOddChart(kind, auditedCtx().ctx, rows, cols, xi, yi, ci, si, 640, 400, 48, {
        colors: ["#2563eb", "#dc2626", "#16a34a"],
        hits,
      });
      expect(hits.length, kind).toBeGreaterThan(0);
      expect(hits.some((h) => h.reading != null && Number.isFinite(h.reading.value)), `${kind} reading`).toBe(true);
    }
  });

  it("alluvial respects topN and stays within short plot heights", () => {
    const rec = auditedCtx();
    const hits: HitTarget[] = [];
    renderOddChart("alluvial", rec.ctx, rows, cols, 0, 2, 1, -1, 320, 120, 20, {
      colors: ["#2563eb", "#dc2626"],
      topN: 2,
      hits,
    });
    expect(rec.faults).toEqual([]);
    for (const h of hits) {
      if (h.shape === "rect") {
        expect(h.y).toBeGreaterThanOrEqual(0);
        expect(h.y + h.h).toBeLessThanOrEqual(121);
      }
    }
    const sourceHits = hits.filter((h) => h.match.length === 1 && h.match[0]![0] === 0);
    expect(sourceHits.length).toBeLessThanOrEqual(2);
    const ribbonHits = hits.filter((h) => h.match.length === 2);
    expect(ribbonHits.length).toBeGreaterThan(0);
  });
});
